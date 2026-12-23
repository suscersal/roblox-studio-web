        // ============ WEB AUDIO OLA TIME-STRETCH (pitch preservation) ============
        let _sharedAudioCtx = null;
        function _getAudioCtx() {
            if (!_sharedAudioCtx) {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                _sharedAudioCtx = new Ctx();
            }
            return _sharedAudioCtx;
        }
        // Mobile browsers allow sound to play only after a real
        // touch/click — and the AudioContext for sounds with PlaybackSpeed/Octave
        // (a phase vocoder) used to be created and get .resume() only
        // DEEP INSIDE an asynchronous chain (fetch → decodeAudioData →
        // worker → ...), when the browser no longer considers it a "direct response"
        // to a user gesture. .resume() in such a situation can stay
        // hanging forever — the context stays paused and the sound simply DOES NOT
        // PLAY (silence), although all the code around works without errors.
        // Ordinary <audio> (without PlaybackSpeed/Octave) didn't have this problem —
        // they have their own, softer autoplay policy,
        // hence the "disappears only for sounds with pitch effects".
        // Fixed the standard way: create and unlock the AudioContext right
        // on the first touch/click on the page, in advance, before it
        // is really needed by any song.
        let _audioUnlockDone = false;
        function _unlockAudioContext() {
            if (_audioUnlockDone) return;
            const ctx = _getAudioCtx();
            const finish = () => { if (ctx.state === 'running') _audioUnlockDone = true; };
            if (ctx.state === 'suspended') { ctx.resume().then(finish).catch(() => { }); } else { finish(); }
            // A silent zero-volume blip — on iOS a single resume() is sometimes
            // not enough, a real (even if silent) source.start() helps.
            try {
                const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
                const src = ctx.createBufferSource();
                src.buffer = buf; src.connect(ctx.destination); src.start(0);
            } catch (e) { emuWarn('swallow:L7432', 'block near script.js:7432: ' + _errText(e) + ' (not critical)'); }
        }
        ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'keydown'].forEach((ev) => {
            document.addEventListener(ev, _unlockAudioContext, { passive: true });
        });
        const _stretchedBufferCache = {}; // "src|rate" -> AudioBuffer, so as not to recompute on a repeated Play/scene rebuild

        // Phase vocoder — there used to be WSOLA (a time-domain search
        const _STRETCH_WORKER_CODE = `
            function _fft(re, im, inverse) {
                const n = re.length;
                for (let i = 1, j = 0; i < n; i++) {
                    let bit = n >> 1;
                    for (; j & bit; bit >>= 1) j ^= bit;
                    j ^= bit;
                    if (i < j) {
                        let t = re[i]; re[i] = re[j]; re[j] = t;
                        t = im[i]; im[i] = im[j]; im[j] = t;
                    }
                }
                for (let len = 2; len <= n; len <<= 1) {
                    const ang = (inverse ? 1 : -1) * 2 * Math.PI / len;
                    const wR = Math.cos(ang), wI = Math.sin(ang);
                    for (let i = 0; i < n; i += len) {
                        let curR = 1, curI = 0;
                        const half = len >> 1;
                        for (let j = 0; j < half; j++) {
                            const uR = re[i + j], uI = im[i + j];
                            const vR = re[i + j + half] * curR - im[i + j + half] * curI;
                            const vI = re[i + j + half] * curI + im[i + j + half] * curR;
                            re[i + j] = uR + vR; im[i + j] = uI + vI;
                            re[i + j + half] = uR - vR; im[i + j + half] = uI - vI;
                            const nextR = curR * wR - curI * wI;
                            const nextI = curR * wI + curI * wR;
                            curR = nextR; curI = nextI;
                        }
                    }
                }
                if (inverse) { for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; } }
            }
            function _princarg(x) { return x - 2 * Math.PI * Math.round(x / (2 * Math.PI)); }
            function _stretchChannel(input, speed, frameSize) {
                const synthHop = frameSize / 4;
                const analysisHop = Math.round(synthHop * speed);
                const inLen = input.length;
                const outLen = Math.max(1, Math.floor(inLen / speed));
                const output = new Float32Array(outLen);
                const normArr = new Float32Array(outLen);
                const win = new Float32Array(frameSize);
                for (let i = 0; i < frameSize; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frameSize - 1));
                const omega = new Float32Array(frameSize);
                for (let k = 0; k < frameSize; k++) omega[k] = 2 * Math.PI * k * analysisHop / frameSize;
                const re = new Float32Array(frameSize), im = new Float32Array(frameSize);
                const prevPhase = new Float32Array(frameSize), synthPhase = new Float32Array(frameSize);
                let firstFrame = true;
                let inPos = 0, outPos = 0;
                while (outPos < outLen) {
                    const start = Math.round(inPos);
                    for (let k = 0; k < frameSize; k++) {
                        const idx = start + k;
                        re[k] = (idx >= 0 && idx < inLen ? input[idx] : 0) * win[k];
                        im[k] = 0;
                    }
                    _fft(re, im, false);
                    const half = frameSize / 2;
                    for (let k = 0; k <= half; k++) {
                        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
                        const phase = Math.atan2(im[k], re[k]);
                        let newPhase;
                        if (firstFrame) { newPhase = phase; }
                        else {
                            const delta = phase - prevPhase[k];
                            const deltaUnwrapped = _princarg(delta - omega[k]) + omega[k];
                            const trueFreq = deltaUnwrapped / analysisHop;
                            newPhase = synthPhase[k] + trueFreq * synthHop;
                        }
                        prevPhase[k] = phase;
                        synthPhase[k] = newPhase;
                        re[k] = mag * Math.cos(newPhase);
                        im[k] = mag * Math.sin(newPhase);
                        if (k > 0 && k < half) { re[frameSize - k] = re[k]; im[frameSize - k] = -im[k]; }
                    }
                    firstFrame = false;
                    _fft(re, im, true);
                    for (let k = 0; k < frameSize; k++) {
                        const di = outPos + k;
                        if (di >= outLen) continue;
                        const w = win[k];
                        output[di] += re[k] * w;
                        normArr[di] += w * w;
                    }
                    inPos += analysisHop;
                    outPos += synthHop;
                }
                for (let i = 0; i < outLen; i++) if (normArr[i] > 1e-6) output[i] /= normArr[i];
                return output;
            }
            // A simple linear resampling — NOT a phase vocoder, on the contrary:
            function _resampleChannel(input, factor) {
                const outLen = Math.max(1, Math.floor(input.length / factor));
                const output = new Float32Array(outLen);
                for (let i = 0; i < outLen; i++) {
                    const srcPos = i * factor;
                    const i0 = Math.floor(srcPos);
                    const frac = srcPos - i0;
                    const a = input[i0] || 0;
                    const b = input[i0 + 1] !== undefined ? input[i0 + 1] : a;
                    output[i] = a + (b - a) * frac;
                }
                return output;
            }
            self.onmessage = function (e) {
                const { jobId, channels, speed, mode } = e.data;
                const frameSize = 2048; // a power of two — a mandatory requirement for _fft; ~46 ms at 44.1 kHz
                const outChannels = mode === 'resample'
                    ? channels.map((ch) => _resampleChannel(ch, speed))
                    : channels.map((ch) => _stretchChannel(ch, speed, frameSize));
                self.postMessage({ jobId, channels: outChannels }, outChannels.map((c) => c.buffer));
            };
        `;
        let _stretchWorker = null;
        const _stretchPending = {};
        let _stretchJobId = 0;
        function _getStretchWorker() {
            if (!_stretchWorker) {
                const blob = new Blob([_STRETCH_WORKER_CODE], { type: 'application/javascript' });
                _stretchWorker = new Worker(URL.createObjectURL(blob));
                _stretchWorker.onmessage = (e) => {
                    const { jobId, channels } = e.data;
                    const cb = _stretchPending[jobId];
                    if (cb) { delete _stretchPending[jobId]; cb(channels); }
                };
            }
            return _stretchWorker;
        }
        // Returns a Promise<AudioBuffer> — the computation itself runs in a worker
        function _postStretchJob(buffer, speed, mode, audioCtx) {
            return new Promise((resolve) => {
                if (Math.abs(speed - 1) < 0.001) { resolve(buffer); return; }
                const worker = _getStretchWorker();
                const jobId = ++_stretchJobId;
                const channels = [];
                const transferables = [];
                for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
                    const data = buffer.getChannelData(ch).slice(); // a copy — the original AudioBuffer can't be "handed over" to the worker (detaching would spoil the source buffer)
                    channels.push(data);
                    transferables.push(data.buffer);
                }
                _stretchPending[jobId] = (resultChannels) => {
                    const outBuf = audioCtx.createBuffer(resultChannels.length, resultChannels[0].length, buffer.sampleRate);
                    for (let ch = 0; ch < resultChannels.length; ch++) outBuf.copyToChannel(resultChannels[ch], ch);
                    resolve(outBuf);
                };
                worker.postMessage({ jobId, channels, speed, mode }, transferables);
            });
        }
        function _phaseVocoderStretchAsync(buffer, speed, audioCtx) {
            return _postStretchJob(buffer, speed, 'stretch', audioCtx);
        }
        function _resampleAsync(buffer, factor, audioCtx) {
            return _postStretchJob(buffer, factor, 'resample', audioCtx);
        }
        // PitchShiftSoundEffect.Octave — a REAL pitch-only effect
        async function _pitchShiftAsync(buffer, octave, audioCtx) {
            if (Math.abs(octave) < 0.001) return buffer;
            const p = Math.pow(2, octave);
            const lengthened = await _phaseVocoderStretchAsync(buffer, 1 / p, audioCtx);
            return _resampleAsync(lengthened, p, audioCtx);
        }

        // ============ PERSISTENT RESULT CACHE (IndexedDB) ============
        let _stretchDbPromise = null;
        function _openStretchDb() {
            if (!_stretchDbPromise) {
                _stretchDbPromise = new Promise((resolve, reject) => {
                    const req = indexedDB.open('rsw-sound-cache', 1);
                    req.onupgradeneeded = () => req.result.createObjectStore('stretched');
                    req.onsuccess = () => resolve(req.result);
                    req.onerror = () => reject(req.error);
                });
            }
            return _stretchDbPromise;
        }
        async function _stretchDbGet(key) {
            try {
                const db = await _openStretchDb();
                return await new Promise((resolve) => {
                    const tx = db.transaction('stretched', 'readonly');
                    const req = tx.objectStore('stretched').get(key);
                    req.onsuccess = () => resolve(req.result || null);
                    req.onerror = () => resolve(null);
                });
            } catch (e) { return null; } // the cache is best-effort, it must not break playback
        }
        async function _stretchDbPut(key, value) {
            try {
                const db = await _openStretchDb();
                const tx = db.transaction('stretched', 'readwrite');
                tx.objectStore('stretched').put(value, key);
            } catch (e) { emuWarn('swallow:_stretchDbPut:7631', '_stretchDbPut: ' + _errText(e) + ' (best-effort)'); }
        }

        // A real sound engine on top of Sound instances.
        class RobloxSoundElement {
            constructor() {
                this._native = new Audio();
                this._native.preload = 'auto';
                this._mode = 'native';
                this._rate = 1;
                this._pitchOctave = 0; // PitchShiftSoundEffect.Octave — a pitch-only shift independent of _rate, see _rebuildProcessedBuffer
                this._src = '';
                this._listeners = {};
                this._volume = 0.5;
                this._loop = false;
                // The Web Audio part — created lazily in _upgrade(), so that
                this._ctx = null;
                this._gain = null;
                this._rawBuffer = null;
                this._processedBuffer = null;
                this._sourceNode = null;
                this._playing = false;
                this._startCtxTime = 0;
                this._startOffset = 0;
                this._ended = false;
                this._loadToken = 0;
                this._loadedFired = false;

                this._native.addEventListener('ended', () => { if (this._mode === 'native') this._fire('ended'); });
                this._native.addEventListener('canplaythrough', () => { if (this._mode === 'native' && !this._loadedFired) { this._loadedFired = true; this._fire('canplaythrough'); } });
                this._native.addEventListener('error', () => { if (this._mode === 'native') this._fire('error'); });
                let _lastNativeT = 0;
                this._native.addEventListener('timeupdate', () => {
                    if (this._mode !== 'native') return;
                    if (this._native.loop && this._native.currentTime < _lastNativeT - 0.5) this._fire('timeupdate');
                    _lastNativeT = this._native.currentTime;
                });
            }
            addEventListener(type, cb) { (this._listeners[type] = this._listeners[type] || []).push(cb); }
            _fire(type) { (this._listeners[type] || []).forEach((cb) => { try { cb(); } catch (e) { emuWarn('swallow:cb:7670', 'cb: ' + _errText(e) + ''); } }); }

            get src() { return this._src; }
            set src(url) {
                this._src = url;
                this._loadedFired = false;
                if (this._mode === 'native') { this._native.src = url; return; }
                this._loadFromSrcForStretch();
            }
            get volume() { return this._mode === 'native' ? this._native.volume : (this._gain ? this._gain.gain.value : this._volume); }
            set volume(v) {
                this._volume = v;
                this._native.volume = v;
                if (this._gain) this._gain.gain.value = v;
            }
            get loop() { return this._loop; }
            set loop(v) { this._loop = v; this._native.loop = v; }
            get paused() { return this._mode === 'native' ? this._native.paused : !this._playing; }
            get ended() { return this._mode === 'native' ? this._native.ended : this._ended; }
            get duration() {
                if (this._mode === 'native') return this._native.duration;
                return this._processedBuffer ? this._processedBuffer.duration : NaN;
            }
            get currentTime() {
                if (this._mode === 'native') return this._native.currentTime;
                if (!this._playing || !this._processedBuffer) return this._startOffset;
                return Math.min(this._startOffset + (this._ctx.currentTime - this._startCtxTime), this._processedBuffer.duration);
            }
            set currentTime(t) {
                if (this._mode === 'native') { this._native.currentTime = t; return; }
                const wasPlaying = this._playing;
                this._stopSourceNode();
                this._startOffset = Math.max(0, t);
                if (wasPlaying) this._startPlayback(this._startOffset);
            }
            get playbackRate() { return this._rate; }
            set playbackRate(v) {
                v = Number(v) || 1;
                if (Math.abs(v - this._rate) < 0.001) return;
                this._rate = v;
                if (Math.abs(v - 1) < 0.001 && Math.abs(this._pitchOctave) < 0.001) {
                    // Return to 1x WITHOUT an active pitch effect — the native
                    // <audio> is enough, no upgrade needed.
                    return;
                }
                this._upgrade();
            }
            // PitchShiftSoundEffect.Octave — a pitch-only effect independent of
            // playbackRate (see _rebuildProcessedBuffer/_pitchShiftAsync).
            get pitchOctave() { return this._pitchOctave; }
            set pitchOctave(v) {
                v = Number(v) || 0;
                if (Math.abs(v - this._pitchOctave) < 0.001) return;
                this._pitchOctave = v;
                if (Math.abs(this._rate - 1) < 0.001 && Math.abs(v) < 0.001) return;
                this._upgrade();
            }
            _upgrade() {
                if (this._mode === 'stretched') { this._rebuildProcessedBuffer(); return; }
                this._mode = 'stretched';
                this._ctx = _getAudioCtx();
                this._gain = this._ctx.createGain();
                this._gain.gain.value = this._volume;
                this._gain.connect(this._ctx.destination);
                const wasPlayingNative = !this._native.paused;
                const nativeTime = this._native.currentTime || 0;
                this._native.pause();
                this._loadFromSrcForStretch(wasPlayingNative, nativeTime);
            }
            _loadFromSrcForStretch(resumePlaying, resumeAt) {
                if (!this._src) return;
                const token = ++this._loadToken;
                fetch(this._src).then((r) => {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.arrayBuffer();
                }).then((buf) => this._ctx.decodeAudioData(buf)).then((decoded) => {
                    if (token !== this._loadToken) return; // src/mode changed while loading — this result is no longer relevant
                    this._rawBuffer = decoded;
                    // The phase vocoder computation itself (seconds per track, see
                    if (!this._loadedFired) { this._loadedFired = true; this._fire('canplaythrough'); }
                    if (resumePlaying) {
                        this._rebuildProcessedBuffer().then(() => {
                            this._startPlayback(Math.min(resumeAt, this._processedBuffer.duration));
                        });
                    }
                }).catch(() => { if (token === this._loadToken) this._fire('error'); });
            }
            async _rebuildProcessedBuffer() {
                if (!this._rawBuffer) return;
                // The version in the cache key (in memory AND in IndexedDB — the latter
                // survives a page reload): if at some earlier point
                // a result was computed and saved under an old/different
                // version of the stretching algorithm, it would silently keep
                // being served from the cache and sound wrong (a squeaky voice)
                // even after the code was fixed — the code itself was never rerun,
                // a ready file was just read from IndexedDB. Bump the version
                // so that previously cached results are guaranteed not
                // to be picked up.
                const key = 'v2|' + this._src + '|' + this._rate.toFixed(3) + '|' + this._pitchOctave.toFixed(3);
                if (_stretchedBufferCache[key]) { this._processedBuffer = _stretchedBufferCache[key]; return; }
                // The disk (IndexedDB) cache — check BEFORE going to the worker:
                const cached = await _stretchDbGet(key);
                if (cached) {
                    const outBuf = this._ctx.createBuffer(cached.channels.length, cached.channels[0].length, cached.sampleRate);
                    for (let ch = 0; ch < cached.channels.length; ch++) outBuf.copyToChannel(cached.channels[ch], ch);
                    this._processedBuffer = outBuf;
                    _stretchedBufferCache[key] = outBuf;
                    return;
                }
                // IMPORTANT: in real Roblox Sound.PlaybackSpeed is NOT
                // a pitch-preserving time stretch, but an ordinary
                // read-speed multiplier (like audio.playbackRate in HTML5): it changes
                // BOTH tempo AND pitch at once (this is documented and
                // well-known Roblox behavior). Previously PlaybackSpeed
                // went here through the phase vocoder (preserving pitch) — i.e. it
                // sounded DIFFERENT from real Roblox, while map makers tune the
                // Octave of PitchShiftSoundEffect PRECISELY to the natural
                // pitch rise/fall from PlaybackSpeed (as in the examples
                // of this map: song previews have different PlaybackSpeeds and different
                // compensating Octaves). Our "pitch-preserving" stretch
                // broke this balance — hence the squeakiness even where
                // in real Roblox everything sounds fine.
                // PitchShiftSoundEffect.Octave — a REAL separate effect:
                // it honestly changes pitch WITHOUT changing duration (unlike
                // PlaybackSpeed) — this is also documented
                // behavior, and we keep it as is.
                const t0 = performance.now();
                logLuaOutput('info', 'Sound: processing ' + this._src + ' — PlaybackSpeed=' + this._rate.toFixed(3) + ', Octave=' + this._pitchOctave.toFixed(3) + ' (duration ' + this._rawBuffer.duration.toFixed(2) + 's, ' + this._rawBuffer.sampleRate + 'Hz)');
                const p = Math.pow(2, this._pitchOctave);
                // PlaybackSpeed — naive resampling (changes pitch, as in Roblox).
                const speedApplied = Math.abs(this._rate - 1) < 0.001
                    ? this._rawBuffer
                    : await _resampleAsync(this._rawBuffer, this._rate, this._ctx);
                // PitchShiftSoundEffect — an honest pitch shift without changing tempo.
                this._processedBuffer = Math.abs(p - 1) < 0.001 ? speedApplied : await _pitchShiftAsync(speedApplied, this._pitchOctave, this._ctx);
                _stretchedBufferCache[key] = this._processedBuffer;
                logLuaOutput('info', 'Sound: done in ' + ((performance.now() - t0) / 1000).toFixed(1) + 's — new duration ' + this._processedBuffer.duration.toFixed(2) + 's, ' + this._processedBuffer.sampleRate + 'Hz (AudioContext=' + this._ctx.sampleRate + 'Hz)');
                const channels = [];
                for (let ch = 0; ch < this._processedBuffer.numberOfChannels; ch++) {
                    channels.push(this._processedBuffer.getChannelData(ch));
                }
                _stretchDbPut(key, { channels, sampleRate: this._processedBuffer.sampleRate });
            }
            _stopSourceNode() {
                if (this._sourceNode) {
                    try { this._sourceNode.onended = null; this._sourceNode.stop(); } catch (e) { emuWarn('swallow:this._sourceNode.onended:7815', 'this._sourceNode.onended: ' + _errText(e) + ''); }
                    this._sourceNode = null;
                }
                this._playing = false;
            }
            _startPlayback(offset) {
                if (!this._processedBuffer) return;
                if (this._ctx.state === 'suspended') {
                    // Just in case (if for some reason the unlock
                    // on the first tap didn't work) — try again at
                    // the launch itself; log it so it is visible in Output
                    // if the sound is still inaudible for exactly this reason.
                    this._ctx.resume().then(() => {
                        if (this._ctx.state !== 'running') {
                            logLuaOutput('warn', 'AudioContext was not unlocked (state=' + this._ctx.state + ') — the sound may be inaudible');
                        }
                    }).catch(() => { });
                }
                const node = this._ctx.createBufferSource();
                node.buffer = this._processedBuffer;
                node.connect(this._gain);
                node.onended = () => {
                    if (this._sourceNode !== node) return; // this was the previous source (replaced earlier by an offset/tempo change) — ignore
                    this._sourceNode = null;
                    this._playing = false;
                    if (this._loop) {
                        this._startOffset = 0;
                        this._startPlayback(0);
                        this._fire('timeupdate'); // signal for the DidLoop detector (see the registration in getOrCreateSoundEl)
                    } else {
                        this._ended = true;
                        this._fire('ended');
                    }
                };
                node.start(0, offset);
                this._sourceNode = node;
                this._startCtxTime = this._ctx.currentTime;
                this._startOffset = offset;
                this._playing = true;
                this._ended = false;
            }
            play() {
                if (this._mode === 'native') return this._native.play();
                return new Promise((resolve, reject) => {
                    const tryStart = () => {
                        if (this._rawBuffer && !this._processedBuffer && !this._stretchInFlight) {
                            // The first real Play for this track — precisely
                            this._stretchInFlight = true;
                            this._rebuildProcessedBuffer().finally(() => { this._stretchInFlight = false; });
                        }
                        if (this._processedBuffer) {
                            if (!this._playing) {
                                const restart = this._startOffset >= this._processedBuffer.duration - 0.01;
                                this._startPlayback(restart ? 0 : this._startOffset);
                            }
                            resolve();
                        } else if (this._loadToken > 0) {
                            setTimeout(tryStart, 50); // still loading/decoding/being computed in the worker — wait
                        } else {
                            reject(new Error('no source'));
                        }
                    };
                    tryStart();
                });
            }
            pause() {
                if (this._mode === 'native') { this._native.pause(); return; }
                if (!this._playing) return;
                this._startOffset = this.currentTime;
                this._stopSourceNode();
            }
        }

        function getOrCreateSoundEl(ref) {
            if (!soundElByRef[ref]) {
                const a = new RobloxSoundElement();
                // Sound.Ended — a real Roblox signal, on which
                a.addEventListener('ended', () => fireLuaSignal(ref, 'Ended', []));
                // Loaded — previously there was no way to tell that a sound was ready at all
                a.addEventListener('canplaythrough', () => fireLuaSignal(ref, 'Loaded', []));
                // DidLoop — the native 'ended' of a looped <audio> (loop=true)
                let _lastT = 0;
                a.addEventListener('timeupdate', () => {
                    if (a.loop && a.currentTime < _lastT - 0.5) fireLuaSignal(ref, 'DidLoop', []);
                    _lastT = a.currentTime;
                });
                // Previously a sound load error (a bad/expired
                a.addEventListener('error', () => {
                    const nm = (luaByRef[ref] && luaByRef[ref].name) || ref;
                    logLuaOutput('warn', t('warn_sound_failed', { name: nm, src: a.src || '?' }));
                    // The <audio> error itself doesn't say WHY loading failed —
                    // we re-query /api/asset-proxy directly and show
                    // what the server answered (the same trick as for textures:
                    // reportAssetFailure). Without it "Failed to load sound"
                    // says nothing about the cause (401 from Roblox, a broken file,
                    // the network) — and in this map the "Time: X.XX" timer in ChartPlayer
                    // is computed from sound.TimePosition, so an unloaded
                    // sound looks like "game time isn't moving", although the cause
                    // is actually the track loading.
                    const m = a.src && a.src.match(/[?&]id=(\d+)/);
                    if (m) reportAssetFailure(m[1]);
                });
                soundElByRef[ref] = a;
            }
            return soundElByRef[ref];
        }
        function luaSoundControl(ref, action) {
            const a = soundElByRef[ref];
            if (!a) return; // SoundId is not set yet — nothing to play
            if (action === 'play') {
                // we don't reset currentTime — Roblox Sound:Play() on an already
                a.play().catch(() => { }); // autoplay is sometimes blocked by the browser until the first user gesture — we don't count this as a script error
            } else if (action === 'stop') {
                a.pause();
                a.currentTime = 0;
            } else if (action === 'pause') {
                a.pause();
            } else if (action === 'resume') {
                a.play().catch(() => { });
            }
        }

        // Reasonable Roblox defaults for properties this engine doesn't have
        const GENERIC_PROP_DEFAULTS = {
            Volume: 0.5, PlaybackSpeed: 1, Pitch: 1, TimePosition: 0, SoundId: '',
            Looped: false, Playing: false, PlayOnRemove: false,
        };
        let playSpawnPos = null;   // where the character appears at the start of Play and after death
        let luaCharDead = false;   // Humanoid.Health reached 0, waiting for respawn
        let luaCharSavedMove = null;
        let luaRefProps = {};   // ref -> {Part0|Part1|Attachment0|Attachment1: ref (-1 = nil)} for welds and constraints
        let luaWelds = [];      // active WeldConstraints created by a SCRIPT: {ref, p0, p1, off: Matrix4, prev}
        let luaCloneOrigin = {}; // clone ref -> original ref from the file (Clone() of accessories etc.)
        let luaCloneSource = {}; // clone ref -> ref of what was cloned (the immediate source)
        let luaAttCF = {};   // attachment ref -> [x,y,z,R00..R22]: Position/CFrame, including ones written by scripts
        let luaInitProps = [];  // [{ref, name, kind, a, b, c}] — typed properties from the file (Color3/Vector3), poured into Lua after the prelude
        let luaInitValues = []; // [{ref, value:{k,v}}] — table Values from the file, poured into Lua after the prelude
        let luaGenericPropsByRef = {}; // ref -> {propName: value} — a general "junk drawer" for properties without special handling, so that at least write-then-read works honestly

        // AudioPlayer (the new Audio API) plays through the same <audio> as Sound; only the property names differ
        function luaSoundLikeCls(ref) { const c = luaByRef[ref] && luaByRef[ref].cls; return (c === 'Sound' || c === 'AudioPlayer') ? c : null; }
        function luaSoundPropAlias(ref, name) {
            if (luaByRef[ref] && luaByRef[ref].cls === 'AudioPlayer') {
                if (name === 'AssetId') return 'SoundId';
                if (name === 'Looping') return 'Looped';
            }
            return name;
        }
        function luaGetGenericProp(ref, name) {
            if (name === 'Name' && luaByRef[ref]) return luaByRef[ref].name;
            // An NPC Humanoid from the file: Health defaults to MaxHealth (Roblox does the same), so scripts like
            // `while hum.Health > 0` no longer fail with «attempt to compare number with nil»
            if (luaByRef[ref] && luaByRef[ref].cls === 'Humanoid' && ref !== luaHumanoidRef) {
                const gp = luaGenericPropsByRef[ref] || {};
                const mh = typeof gp.MaxHealth === 'number' ? gp.MaxHealth : 100;
                const defs = { MaxHealth: 100, Health: mh, WalkSpeed: 16, JumpPower: 50, JumpHeight: 7.2, HipHeight: 0, AutoRotate: true };
                if (name in gp) return gp[name];
                if (name in defs) return defs[name];
            }
            // Sound — the live state of the real <audio>, not what
            if (luaSoundLikeCls(ref) && soundElByRef[ref]) {
                const a = soundElByRef[ref];
                if (name === 'TimePosition') return a.currentTime || 0;
                if (name === 'IsPlaying' || name === 'Playing') return !a.paused && !a.ended;
                if (name === 'TimeLength' || name === 'Length') return a.duration || 0;
                // Pitch — deprecated (long since replaced in real Roblox
                if (name === 'PlaybackSpeed' || name === 'Pitch') return _soundBaseSpeed[ref] != null ? _soundBaseSpeed[ref] : 1;
            }
            // A Sound whose asset didn't load (no network/cookie) — still «not playing», not nil (scripts read IsPlaying/TimeLength)
            if (luaSoundLikeCls(ref) && !soundElByRef[ref]) {
                if (name === 'IsPlaying' || name === 'Playing') return false;
                if (name === 'TimePosition' || name === 'TimeLength' || name === 'Length') return 0;
            }
            // GUI objects — BEFORE virtualInstanceProps:
            if (guiPropsByRef[ref] && name in guiPropsByRef[ref]) {
                const v = guiPropsByRef[ref][name];
                // Position/Size — composite UDim2 objects, the bridge may
                return (v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
            }
            // Instance.new() — no mesh/body at all, all properties just
            // live in a plain JS object created at creation.
            if (virtualInstanceProps[ref]) {
                if (_promptRegistry[ref] && name in _promptRegistry[ref] && name !== 'parentRef' && _promptRegistry[ref][name] !== undefined) return _promptRegistry[ref][name];
                const v = virtualInstanceProps[ref][name];
                if (v !== undefined) return v;
                // Player before the account has loaded: UserId = -1 (like the local test player in Studio), not nil — otherwise
                // scripts like states[plr.UserId] failed (AdminPanelServer: table index is nil) while /api/roblox/me is still loading
                if (luaByRef[ref] && luaByRef[ref].cls === 'Player') {
                    if (name === 'UserId') return -1;
                    if (name === 'DisplayName') return 'LocalPlayer';
                    if (name === 'AccountAge') return 0;
                }
                // a clone/Instance.new part without a written property — Roblox default values, not nil
                if (name === 'CanCollide' || name === 'CanTouch' || name === 'CanQuery') return true;
                if (name === 'Anchored' || name === 'Massless') return false;
                if (name === 'Material' && luaByRef[ref] && /Part|UnionOperation/.test(luaByRef[ref].cls)) return 'Plastic';
                const vcls = luaByRef[ref] && luaByRef[ref].cls;
                if (vcls === 'Decal' && luaGenericPropsByRef[ref] && name in luaGenericPropsByRef[ref]) return luaGenericPropsByRef[ref][name];
                if (name === 'Transparency' || name === 'Reflectance') {
                    if (vcls && /Part$|^Part$|MeshPart|UnionOperation|WedgePart|TrussPart|SpawnLocation|Decal|Texture/.test(vcls)) return 0;
                }
                if (vcls === 'ProximityPrompt') {
                    const rp = _promptRegistry[ref];   // the live registry — the source of truth (a clone from the file, properties from a script)
                    if (rp && name in rp && rp[name] !== undefined && name !== 'parentRef') return rp[name];
                    const PD = { HoldDuration: 0, MaxActivationDistance: 10, ActionText: '', ObjectText: '', RequiresLineOfSight: true, Enabled: true, ClickablePrompt: true };
                    if (name in PD) return PD[name];
                }
                // properties copied by Clone() from the file original (Beam.Enabled, AudioPlayer.AssetId, ...)
                if (luaGenericPropsByRef[ref] && name in luaGenericPropsByRef[ref]) return luaGenericPropsByRef[ref][name];
                return null;
            }
            // A ProximityPrompt from the file: properties live in the prompt registry (JS), not in generic props
            if (_promptRegistry[ref]) {
                const pr = _promptRegistry[ref];
                if (name in pr && pr[name] !== undefined && name !== 'parentRef') return pr[name];
                const PD = { HoldDuration: 0, MaxActivationDistance: 10, ActionText: '', ObjectText: '', RequiresLineOfSight: true, Enabled: true, ClickablePrompt: true };
                if (name in PD) return PD[name];
            }
            const mesh = sceneObjs[ref];
            if (name === 'Transparency') {
                return mesh && mesh.material ? 1 - (mesh.material.opacity !== undefined ? mesh.material.opacity : 1) : 0;
            }
            if (name === 'CanCollide') {
                const body = physicsBodies[ref];
                return body ? body.collisionFilterMask !== 0 : true;
            }
            if (luaGenericPropsByRef[ref] && name in luaGenericPropsByRef[ref]) return luaGenericPropsByRef[ref][name];
            if (name in GENERIC_PROP_DEFAULTS) return GENERIC_PROP_DEFAULTS[name];
            return null;
        }
        const VALUE_BASE_CLASSES = new Set(['StringValue', 'NumberValue', 'BoolValue',
            'IntValue', 'ObjectValue', 'Vector3Value', 'CFrameValue', 'Color3Value', 'BrickColorValue']);
        // Character death: Humanoid.Died, after Players.RespawnTime (5 s) — a new spawn at the old
        // place with MaxHealth health; Player.CharacterRemoving / CharacterAdded fire as in Roblox.
        function luaKillCharacter() {
            luaCharDead = true;
            luaCharSavedMove = { walk: charWalkSpeed, jump: charJumpPower };
            charWalkSpeed = 0; charJumpPower = 0;
            logLuaOutput('info', 'Humanoid: Health = 0 — the character died');
            fireLuaSignal(luaHumanoidRef, 'Died', []);
            const hum = luaHumanoidRef;
            setTimeout(() => {
                if (!isPlaying || hum !== luaHumanoidRef || !luaCharDead) return;
                luaRespawnCharacter();
            }, 5000);
        }
        // Respawn: CharacterRemoving -> the character at its team's spawn point with health and speed -> CharacterAdded.
        // Called by both the death timer and Player:LoadCharacter() (Blaster rounds recreate characters exactly this way).
        function luaRespawnCharacter() {
            if (!isPlaying || luaHumanoidRef === -1) return;
            const hum = luaHumanoidRef;
            fireLuaSignal(luaPlayerRef, 'CharacterRemoving', [{ __instanceRef: luaCharacterRef }]);
            if (charBody && playSpawnPos) {
                charBody.position.set(playSpawnPos.x, playSpawnPos.y, playSpawnPos.z);
                charBody.velocity.set(0, 0, 0);
                charBody.wakeUp();
            }
            const hp = virtualInstanceProps[hum];
            hp.Health = hp.MaxHealth != null ? hp.MaxHealth : 100;
            if (luaCharSavedMove) { charWalkSpeed = luaCharSavedMove.walk; charJumpPower = luaCharSavedMove.jump; luaCharSavedMove = null; }
            luaCharDead = false;
            fireLuaSignal(hum, 'HealthChanged', [hp.Health]);
            fireLuaSignal(luaPlayerRef, 'CharacterAdded', [{ __instanceRef: luaCharacterRef }]);
        }
        // part.CollisionGroup = "Pink": the body gets the group's bit (team force fields: own pass, others don't).
        // Called BEFORE the virtualInstanceProps branch — otherwise for the character's virtual parts (HumanoidRootPart) the value
        // just settled in the dictionary and the player's body stayed in the Default group.
        function luaSetCollisionGroup(ref, value) {
            luaPartGroup[ref] = value;
            if (virtualInstanceProps[ref]) virtualInstanceProps[ref].CollisionGroup = value;
            else (luaGenericPropsByRef[ref] = luaGenericPropsByRef[ref] || {}).CollisionGroup = value;
            const body = physicsBodies[ref];
            if (body) { body.__rbxGroup = value; luaApplyGroup(body); }
            // a character part -> the player's body group (in the app the whole character is a single charBody)
            if (charBody && luaIsCharRef(ref)) { charBody.__rbxGroup = value; luaApplyGroup(charBody); }
        }
        // Decal from Lua: decal.Texture = "rbxassetid://…" / Transparency / Face / ZIndex — changes the picture on a part's face.
        // Decal properties used not to exist in the emulator (decal.Texture == nil), and scripts like «virus on the TV screen» failed.
        const _DECAL_FACE_NAMES = ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'];
        const _DECAL_BOX_GROUP = { Right: 0, Left: 1, Top: 2, Bottom: 3, Back: 4, Front: 5 };
        function luaDecalChanged(decalRef) {
            const partRef = luaParentByRef[decalRef];
            const mesh = partRef !== undefined ? sceneObjs[partRef] : null;
            if (!mesh || !mesh.geometry || !mesh.geometry.groups || mesh.geometry.groups.length !== 6) return;   // decals are drawn only on boxes
            const by = {};
            (luaChildrenByRef[partRef] || []).forEach((c, order) => {
                if (!luaByRef[c] || luaByRef[c].cls !== 'Decal') return;
                const gp = luaGenericPropsByRef[c] || {};
                const m = /(\d+)\s*$/.exec(String(gp.Texture || '')) || /[?&]id=(\d+)/.exec(String(gp.Texture || ''));
                if (!m) return;
                let f = gp.Face;
                f = typeof f === 'number' ? _DECAL_FACE_NAMES[f] : (f && f.Name) || f || 'Front';
                if (_DECAL_BOX_GROUP[f] === undefined) return;
                const key = (Number(gp.ZIndex) || 1) * 1000 + order;
                if (!by[f] || key >= by[f].key) by[f] = { key, tex: m[1], op: 1 - Math.max(0, Math.min(1, Number(gp.Transparency) || 0)) };
            });
            const cur = mesh.material;
            const base = Array.isArray(cur) ? (cur.find(x => x && !x.map) || cur[0]) : cur;
            const arr = [base, base, base, base, base, base];
            for (const f of Object.keys(by)) {
                const d = by[f];
                arr[_DECAL_BOX_GROUP[f]] = _applyDecalBias(new THREE.MeshLambertMaterial({
                    ...DECAL_FACE_OPTS, transparent: true, opacity: d.op, depthWrite: d.op >= 0.99, color: '#ffffff', map: getOrLoadPartTexture(d.tex),
                }));
            }
            mesh.material = arr;
        }

        function luaSetGenericProp(ref, name, value) {
            if (luaByRef[ref] && luaByRef[ref].cls === 'Decal' && (name === 'Texture' || name === 'Transparency' || name === 'Face' || name === 'ZIndex')) {
                (luaGenericPropsByRef[ref] = luaGenericPropsByRef[ref] || {})[name] = (name === 'Texture') ? String(value) : value;
                try { luaDecalChanged(ref); } catch (e) { console.error('decal:', e); }
                return;
            }
            if (ref === luaHumanoidRef && name === 'Sit' && ref !== -1) {   // humanoid.Sit = true/false from a script
                if (value && !seatState) seatSit(-1); else if (!value && seatState) seatStand(false);
                return;
            }
            if (name === 'Name' && luaByRef[ref]) {
                luaByRef[ref].name = String(value);
                if (guiPropsByRef[ref]) {
                    guiPropsByRef[ref].Name = String(value);
                    // SortOrder = Name: a name change changes the order in the parent's UIListLayout/UIGridLayout (hotbar slots: frame.Name = position)
                    const gp = luaParentByRef[ref];
                    if (gp !== undefined && gp !== -1) { try { applyUIListLayout(gp); } catch (e) { /* no DOM yet */ } }
                }
                return;
            }
            if (name === 'CollisionGroup') { luaSetCollisionGroup(ref, value); return; }
            // ValueBase.Value — previously a write was just put into the general
            // "junk drawer" of properties and that was it: the .Changed signal
            // never fired. This is an extremely common pattern in real
            // games (a StringValue as a communication channel between scripts,
            // for example CurrentSong in this map) — "obj.Changed:Connect(...)"
            // simply never fired, and all the code inside (in this map
            // — enabling the song camera, MenuCamera.lua) didn't run AT ALL,
            // without a single error — it looked like "teleport doesn't work",
            // although the camera computation itself (already verified) had nothing to do with it.
            if (name === 'Value' && luaByRef[ref] && VALUE_BASE_CLASSES.has(luaByRef[ref].cls)) {
                (luaGenericPropsByRef[ref] = luaGenericPropsByRef[ref] || {}).Value = value;
                fireLuaSignal(ref, 'Changed', [value]);
                return;
            }
            // Sound — before the GUI/virtualInstanceProps branches:
            if (luaSoundLikeCls(ref)) {
                const pn = luaSoundPropAlias(ref, name);
                if (pn === 'SoundId') {
                    const url = rbxAssetIdToProxyUrl(value);
                    const a = getOrCreateSoundEl(ref);
                    if (url) a.src = url;
                } else if (pn === 'Volume') {
                    getOrCreateSoundEl(ref).volume = Math.max(0, Math.min(1, Number(value) || 0));
                } else if (pn === 'Looped') {
                    getOrCreateSoundEl(ref).loop = !!value;
                } else if (pn === 'PlaybackSpeed' || pn === 'Pitch') {
                    // Both properties are the same multiplier (see
                    _soundBaseSpeed[ref] = Number(value) || 1;
                    _applySoundRate(ref);
                } else if (pn === 'TimePosition') {
                    getOrCreateSoundEl(ref).currentTime = Number(value) || 0;
                }
                // We fall THROUGH (not return) — the value is still stored in
            }
            // PitchShiftSoundEffect.Octave/.Enabled — a REAL Roblox
            if (luaByRef[ref] && luaByRef[ref].cls === 'PitchShiftSoundEffect' && (name === 'Octave' || name === 'Enabled')) {
                const soundRef = luaParentByRef[ref];
                if (soundRef !== undefined && luaByRef[soundRef] && luaByRef[soundRef].cls === 'Sound') {
                    const enabled = name === 'Enabled' ? !!value : (luaGenericPropsByRef[ref] ? luaGenericPropsByRef[ref].Enabled !== false : true);
                    const octave = name === 'Octave' ? Number(value) || 0 : (luaGenericPropsByRef[ref] ? Number(luaGenericPropsByRef[ref].Octave) || 0 : 0);
                    _soundPitchOctave[soundRef] = enabled ? octave : 0;
                    _applySoundRate(soundRef);
                }
            }
            // GUI — BEFORE virtualInstanceProps, for the same reason as in
            if (guiPropsByRef[ref]) {
                if (guiPatchProp(ref, name, value)) { surfaceGuiMarkDirty(ref); return; }
            }
            if (_promptRegistry[ref] && name in _promptRegistry[ref]) {
                _promptRegistry[ref][name] = value;
            }
            if (name === 'Anchored' && ref !== luaHumanoidRootPartRef) {
                // Anchored=false — the part becomes dynamic (falls, flies,
                // gets AssemblyLinearVelocity); true — static again.
                const abody = physicsBodies[ref];
                if (abody && typeof CANNON !== 'undefined') {
                    if (!value) {
                        if (!(abody.mass > 0)) abody.mass = 1;
                        abody.type = CANNON.Body.DYNAMIC;
                        abody.updateMassProperties();
                        abody.allowSleep = true;
                        abody.wakeUp();
                        luaPromoteResting(abody);
                    } else {
                        abody.type = CANNON.Body.STATIC;
                        abody.mass = 0;
                        abody.updateMassProperties();
                        abody.velocity.set(0, 0, 0);
                        abody.angularVelocity.set(0, 0, 0);
                    }
                    abody.aabbNeedsUpdate = true;
                }
            }
            if (luaByRef[ref] && luaByRef[ref].cls === 'Humanoid' && ref !== luaHumanoidRef && name === 'Health') {
                // NPC health is clamped to [0, MaxHealth]; HealthChanged fires, and reaching 0 fires Died once
                const gp = luaGenericPropsByRef[ref] = luaGenericPropsByRef[ref] || {};
                const mh = typeof gp.MaxHealth === 'number' ? gp.MaxHealth : 100;
                let nv = Number(value);
                if (!Number.isFinite(nv)) return;
                nv = Math.max(0, Math.min(nv, mh));
                const old = typeof gp.Health === 'number' ? gp.Health : mh;
                gp.Health = nv;
                if (nv !== old) fireLuaSignal(ref, 'HealthChanged', [nv]);
                if (nv <= 0 && old > 0) fireLuaSignal(ref, 'Died', []);
                return;
            }
            if (ref === luaHumanoidRef && name === 'Health') {
                // Health is clamped to [0, MaxHealth]; reaching 0 — Died, then respawn (as in Roblox)
                const hp = virtualInstanceProps[ref];
                let nv = Number(value);
                if (!Number.isFinite(nv)) return;
                nv = Math.max(0, Math.min(nv, hp.MaxHealth != null ? hp.MaxHealth : 100));
                const old = hp.Health;
                hp.Health = nv;
                if (nv !== old) fireLuaSignal(ref, 'HealthChanged', [nv]);
                if (nv <= 0 && !luaCharDead) luaKillCharacter();
                return;
            }
            if (ref === luaHumanoidRef && name === 'JumpHeight' && Number(value) <= 0) charJumpPower = 0;
            if (ref === luaHumanoidRef && (name === 'WalkSpeed' || name === 'JumpPower')) {
                // A script changed speed/jump — write to Output who and to what
                // (previously "the character doesn't move" was impossible to trace).
                const nv = Number(value);
                if (!Number.isFinite(nv)) {
                    logLuaOutput('warn', 'Humanoid.' + name + ': value is not a number (' + String(value) + ') — ignored');
                } else if (name === 'WalkSpeed') charWalkSpeed = nv;
                else charJumpPower = nv;
            }
            if (virtualInstanceProps[ref]) { virtualInstanceProps[ref][name] = value; return; }
            const mesh = sceneObjs[ref];
            if (name === 'Color' && mesh && mesh.material && value && typeof value === 'object' && 'r' in value) {
                // The part's color: materials are shared (cached by color), so we paint OUR OWN copy; textured faces
                // (Decal) aren't touched — the part's color doesn't affect them.
                const col = new THREE.Color(value.r, value.g, value.b);
                const tint = (m) => {
                    if (m.map) return m;
                    if (m.userData && m.userData.ownColor) { m.color.copy(col); return m; }
                    const c = m.clone(); c.userData = Object.assign({}, m.userData, { ownColor: true }); c.color.copy(col); return c;
                };
                mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
                return;
            }
            if (name === 'Transparency' && mesh && mesh.material) {
                // Part materials are SHARED (cached by color/transparency): previously opacity was changed directly on the shared
                // material, and when a boss script did setVisibility(0), ALL parts of the same color disappeared
                // (gray walls etc.). Now a part has its own copy of the material (created once).
                const tr = Math.max(0, Math.min(1, Number(value) || 0));
                const own = (m) => {
                    if (m.map) return m;                       // a face with a texture (Decal) — don't touch
                    if (m.userData && m.userData.ownMat) return m;
                    const c = m.clone(); c.userData = Object.assign({}, m.userData, { ownMat: true }); return c;
                };
                mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
                for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material])) {
                    if (m.map) continue;
                    m.transparent = tr > 0;
                    m.opacity = 1 - tr;
                }
                return;
            }
            if (name === 'CanCollide') {
                const body = physicsBodies[ref];
                if (body) {
                    body.__noCollide = !value;
                    if (value) luaApplyGroup(body); else body.collisionFilterMask = 0;
                }
                return;
            }
            (luaGenericPropsByRef[ref] = luaGenericPropsByRef[ref] || {})[name] = value;
        }
        // A separate, RAW hierarchy index for the Lua bridge — deliberately does NOT
        let luaByRef = {};          // ref -> {cls, name}
        let luaByRefVer = 0;        // grow on every record addition/removal (part list caches)
        let luaParentByRef = {};    // ref -> parentRef
        let luaChildrenByRef = {};  // ref -> [childRef, ...]
        // Instance.new() creates objects without a mesh/physics — their arbitrary
        let virtualInstanceProps = {}; // ref -> {propName: value}
        let luaNextVirtualRef = -1000; // a counter going down — doesn't intersect with
        // the real map refs (positive) or with the "no
        // instance" sentinel (-1, see wrap() in LUA_PRELUDE).

        // ============ Signals/RemoteEvent — state shared by both VMs ============
        let luaSignalConns = {};   // id -> {L, fnRef, ref, evName}
        let luaSignalsByKey = {};  // "ref|evName" -> [id, ...]
        let luaNextSignalId = 1;
        let remoteQueue = [];      // [{ref, targetSide, args, dueAt}] — see __fire_remote
        let rfHandlers = {};       // 'ref|OnServerInvoke' -> the Lua state (server/client VM) that holds the handler — see __register_rf

        // A RemoteEvent value (null/number/string/boolean/array/object/Instance) -> Lua, nested tables recursively
        function pushRemoteValue(L, a) {
            const { lua } = window.fengari;
            if (a === null || a === undefined) lua.lua_pushnil(L);
            else if (typeof a === 'number') lua.lua_pushnumber(L, a);
            else if (typeof a === 'boolean') lua.lua_pushboolean(L, a);
            else if (typeof a === 'string') lua.lua_pushstring(L, a);
            else if (Array.isArray(a)) {
                lua.lua_createtable(L, a.length, 0);
                a.forEach((v, i) => { pushRemoteValue(L, v); lua.lua_rawseti(L, -2, i + 1); });
            } else if (typeof a === 'object' && '__instanceRef' in a) {
                lua.lua_getglobal(L, '__wrap');
                lua.lua_pushnumber(L, a.__instanceRef);
                lua.lua_call(L, 1, 1);
            } else if (typeof a === 'object') {
                lua.lua_createtable(L, 0, 0);
                for (const k of Object.keys(a)) { lua.lua_pushstring(L, k); pushRemoteValue(L, a[k]); lua.lua_rawset(L, -3); }
            } else lua.lua_pushnil(L);
        }

        // Resolves and invokes all Connect callbacks for (ref, evName) — shared
        function pushLuaSignalArgs(L, args) {
            const { lua } = window.fengari;
            let n = 0;
            for (const a of (args || [])) {
                if (Array.isArray(a) || (a && typeof a === 'object' && !('__instanceRef' in a) && !a.__enum)) {
                    pushRemoteValue(L, a);
                } else if (a && typeof a === 'object' && '__instanceRef' in a) {
                    lua.lua_getglobal(L, '__wrap');
                    lua.lua_pushnumber(L, a.__instanceRef);
                    lua.lua_call(L, 1, 1);
                } else if (a && typeof a === 'object' && a.__enum) {
                    // Enum.<Type>.<Name> — the same cached object the script sees
                    // (comparing inputType == Enum.ProximityPromptInputType.Touch — by reference)
                    lua.lua_getglobal(L, 'Enum');
                    lua.lua_getfield(L, -1, a.__enum[0]);
                    lua.lua_getfield(L, -1, a.__enum[1]);
                    lua.lua_remove(L, -2);
                    lua.lua_remove(L, -2);
                } else if (typeof a === 'number') lua.lua_pushnumber(L, a);
                else if (typeof a === 'boolean') lua.lua_pushboolean(L, a);
                else if (a === null || a === undefined) lua.lua_pushnil(L);
                else lua.lua_pushstring(L, String(a));
                n++;
            }
            return n;
        }

        function fireLuaSignal(ref, evName, args) {
            const { lua } = window.fengari;
            const ids = (luaSignalsByKey[ref + '|' + evName] || []).slice();
            for (const id of ids) {
                const conn = luaSignalConns[id];
                if (!conn) continue;
                const L = conn.L;
                // Previously the Lua function itself was fetched here directly through
                const co = lua.lua_newthread(L);
                lua.lua_getglobal(co, '__invoke_conn');
                lua.lua_pushnumber(co, id);
                const n = 1 + pushLuaSignalArgs(co, args);
                const status = lua.lua_resume(co, null, n);
                // lua_newthread put co on the L stack (a side effect) —
                lua.lua_pop(L, 1);
                if (status !== lua.LUA_OK && status !== lua.LUA_YIELD) {
                    logLuaOutput('error', luaErrToString(co), evName, null, L === luaServerL ? 'Script' : 'LocalScript');
                }
            }
            // Wake those sleeping in Event:Wait()/:wait() on exactly this
            if (luaSignalWaits.length) {
                const ready = luaSignalWaits.filter(w => w.ref === ref && w.evName === evName);
                if (ready.length) {
                    luaSignalWaits = luaSignalWaits.filter(w => !(w.ref === ref && w.evName === evName));
                    for (const w of ready) {
                        const n = pushLuaSignalArgs(w.co, args);
                        resumeLuaCoroutine(w.co, evName, n);
                    }
                }
            }
        }

        // Processes the __fire_remote queue — called from the same tick
        function processRemoteQueue() {
            if (!remoteQueue.length) return;
            const now = performance.now();
            const ready = remoteQueue.filter(x => x.dueAt <= now);
            if (!ready.length) return;
            remoteQueue = remoteQueue.filter(x => x.dueAt > now);
            for (const item of ready) {
                const evName = item.targetSide === 'server' ? 'OnServerEvent' : 'OnClientEvent';
                // RemoteEvent.OnServerEvent(player, ...) — player FIRST
                const args = evName === 'OnServerEvent'
                    ? [{ __instanceRef: luaPlayerRef }, ...item.args]
                    : item.args;
                fireLuaSignal(item.ref, evName, args);
            }
        }

        function luaResetSignals() {
            luaAttrs = {}; luaTags = {};
            for (const r in luaFileAttrs) luaAttrs[r] = Object.assign({}, luaFileAttrs[r]);
            for (const r in luaFileTags) luaTags[r] = new Set(luaFileTags[r]);
            luaSignalConns = {};
            luaSignalsByKey = {};
            luaNextSignalId = 1;
            remoteQueue = [];
            rfHandlers = {};
            lastRunServiceTick = null; // otherwise the first Heartbeat/Stepped after
            // the next Play would give a huge dt — the difference from the moment
            // the game was stopped last time.
        }

        function luaWorkspaceRef() {
            for (const ref in luaByRef) {
                if (luaByRef[ref].cls === 'Workspace') return parseInt(ref);
            }
            return -1;
        }
        // A linear scan of luaByRef (after cloning rooms — tens of thousands of entries) was called from every game:GetService() and from
        // input handlers. We remember the found ref and check before use that it is the same service and still a root.
        const _svcRefCache = {};
        function luaFindServiceRef(name) {
            const c = _svcRefCache[name];
            if (c !== undefined && luaByRef[c] && luaByRef[c].cls === name && luaParentByRef[c] === -1) return c;
            for (const ref in luaByRef) {
                if (luaByRef[ref].cls === name && luaParentByRef[ref] === -1) return (_svcRefCache[name] = parseInt(ref));
            }
            return -1;
        }
        // Root services (Workspace/Players/ReplicatedStorage/...) — their
        function luaRootRefs() {
            const out = [];
            for (const ref in luaParentByRef) {
                if (luaParentByRef[ref] === -1) out.push(parseInt(ref));
            }
            return out;
        }
        // Classes that have a visual GUI representation in the DOM overlay
        const GUI_CLASS_NAMES = new Set([
            'ScreenGui', 'BillboardGui', 'SurfaceGui', 'Frame', 'ScrollingFrame', 'CanvasGroup',
            'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ImageButton',
            'UIListLayout', 'UIGridLayout', 'UIPadding', 'UICorner', 'UIStroke',
            'UIAspectRatioConstraint', 'UIGradient', 'UIScale',
        ]);
        function luaCreateVirtualInstance(className) {
            const ref = luaNextVirtualRef--;
            luaByRef[ref] = { cls: className, name: className }; luaByRefVer++;
            luaParentByRef[ref] = -1;
            virtualInstanceProps[ref] = {};
            if (className === 'Beam') luaBeamRefs.add(ref);
            // Instance.new("TextButton") etc.
            if (GUI_CLASS_NAMES.has(className)) {
                guiPropsByRef[ref] = { ref, cls: className, Name: className, parent: -1 };
            }
            // A ProximityPrompt is almost always created by a SCRIPT at runtime
            // (Instance.new("ProximityPrompt")), and not stored in the file —
            // for example, in the fridge from this conversation the
            // "Hide"/"Throw out shelves" prompt is created by the map's Script itself. Previously the
            // prompt list was taken ONLY from the file once at the start of
            // Play — such prompts never appeared at all. We create
            // a registry entry right at creation; .Parent and properties
            // are filled in via luaSetParent/luaSetGenericProp below.
            if (className === 'ProximityPrompt') {
                _promptRegistry[ref] = _defaultPromptEntry(); // parent is set via luaSetParent
            }
            return ref;
        }
        // A Script cloned via :Clone() DURING the game (fridges/doors/elevators that
        // the map multiplies from a template) used to not run at all: scripts start ONCE from
        // the file when Play is pressed, and a virtual clone has neither Source nor a launch — the copy had
        // neither a ProximityPrompt nor a door. As in Roblox: when a clone ends up in Workspace /
        // ServerScriptService — its Scripts are started (script.Parent = the cloned container).
        let luaScriptsByRef = {};            // ref of a script from the file -> {ref,name,cls,source,...} (from /api/scripts)
        let luaStartedClonedScripts = new Set();
        // AncestryChanged subscribers (ref -> has a connection). Previously AncestryChanged was declared but never fired, and
        // the custom inventory (tool.AncestryChanged) didn't learn that a Tool was destroyed/removed from the Backpack — the slot stayed in the hotbar.
        let luaAncestryRefs = new Set();
        let luaJointC = {};   // joint ref -> {C0, C1}: Matrix4 (Motor6D/Weld)
        function luaFireAncestryChanged(ref, newParentRef) {
            if (!luaAncestryRefs.size) return;
            const arg = [{ __instanceRef: ref }, (newParentRef === undefined || newParentRef === -1) ? null : { __instanceRef: newParentRef }];
            for (const r of Array.from(luaAncestryRefs)) {
                let cur = r, hit = false, g = 0;
                while (cur !== undefined && cur !== -1 && g++ < 200) { if (cur === ref) { hit = true; break; } cur = luaParentByRef[cur]; }
                if (hit) fireLuaSignal(r, 'AncestryChanged', arg);
            }
        }
        function luaIsUnderServerContainer(ref) {
            let cur = ref, g = 0, viaBackpack = false;
            while (cur !== undefined && cur !== -1 && g++ < 200) {
                const i = luaByRef[cur];
                if (i && i.cls === 'Backpack') viaBackpack = true;
                if (i && luaParentByRef[cur] === -1) {
                    // A Script inside a Tool in the player's Backpack (Players/<Player>/Backpack) runs in Roblox
                    return i.cls === 'Workspace' || i.cls === 'ServerScriptService' || (i.cls === 'Players' && viaBackpack);
                }
                cur = luaParentByRef[cur];
            }
            return false;
        }
        function luaIsUnderWorkspace(ref) {
            let cur = ref, g = 0;
            while (cur !== undefined && cur !== -1 && g++ < 200) {
                if (luaParentByRef[cur] === -1) return !!(luaByRef[cur] && luaByRef[cur].cls === 'Workspace');
                cur = luaParentByRef[cur];
            }
            return false;
        }
        // A clone of a part from the file (UnionOperation/MeshPart/Part of the fridge) is an empty virtual instance: without a mesh and physics
        // it stood at (0,0,0) as an invisible thing. When a clone gets into Workspace — we build a mesh and a body from the original's data,
        // at the position that Clone()/PivotTo set for the clone (luaPartXform).
        function _isHeldToolRef(ref) {
            const i = luaByRef[ref];
            return !!(i && i.cls === 'Tool' && luaCharacterRef !== -1 && luaParentByRef[ref] === luaCharacterRef);
        }
        // hide the world meshes of an item's parts (it was lying in the world before the player picked it up)
        function _hideToolMeshes(tool) {
            const st = [tool];
            while (st.length) {
                const r = st.pop();
                for (const c of (luaChildrenByRef[r] || [])) st.push(c);
                const m = sceneObjs[r];
                if (m) m.visible = false;
            }
        }
        // the Tool (equipped by the local player) that a part/attachment belongs to, or -1
        function _heldToolOf(ref) {
            let cur = ref, g = 0;
            while (cur !== undefined && cur !== -1 && g++ < 50) {
                if (_isHeldToolRef(cur)) return cur;
                cur = luaParentByRef[cur];
            }
            return -1;
        }
        // ============ PathfindingService: grid A* ============
        // There is no navmesh, so a path is searched on a 2D grid rasterised from the COLLIDING static boxes whose vertical extent
        // intersects the agent's body band [floor + 0.8, floor + height]. Boxes are inflated by the agent radius, 8-neighbour A*
        // with no corner cutting, then the result is string-pulled into a few corner points. boxes: [{x,y,z,hx,hy,hz,qx,qy,qz,qw}]
        // Returns a flat [x,z, x,z, ...] list of corner points (first = start, last = finish) or null (no path).
        // Work buffers are allocated once and reused: a fresh Float32Array(90000)+arrays-of-pairs per call used to cost more in GC than the search.
        const _gp = { cap: 0, blocked: null, g: null, from: null, seen: null, closed: null, hk: null, hv: null, stamp: 0 };
        function _gpEnsure(n) {
            if (_gp.cap >= n) return;
            _gp.cap = n;
            _gp.blocked = new Uint8Array(n); _gp.g = new Float32Array(n); _gp.from = new Int32Array(n);
            _gp.seen = new Int32Array(n); _gp.closed = new Int32Array(n);
            _gp.hk = new Float32Array(n * 6); _gp.hv = new Int32Array(n * 6); _gp.stamp = 0;
        }
        function rswGridPath(boxes, sx, sz, fx, fz, floorY, height, radius, opts) {
            return rswGridPathIn(boxes, sx, sz, fx, fz, floorY, height, radius, opts || {});
        }
        function rswGridPathIn(boxes, sx, sz, fx, fz, floorY, height, radius, opts) {
            opts = opts || {};
            // radius is capped: a 5.5-stud corridor minus 2*1.6 leaves ~2 cells and whether it stays open then depends on the grid alignment
            const r = Math.max(0.3, Math.min(radius, opts.maxRadius || 1.25));
            const maxCells = opts.maxCells || 200000, maxNodes = opts.maxNodes || 260000, reach = opts.reach || 300;
            // The search area = start/finish padded, UNION the extent of the colliders in the agent's band around them: a maze path
            // detours across the whole maze, far outside the start-finish rectangle (a fixed pad either missed those detours or blew up the cell count).
            const yLo0 = floorY + 1.2, yHi0 = floorY + height;
            let x0 = Math.min(sx, fx) - 40, z0 = Math.min(sz, fz) - 40, x1 = Math.max(sx, fx) + 40, z1 = Math.max(sz, fz) + 40;
            const cx = (sx + fx) / 2, cz = (sz + fz) / 2, half = Math.hypot(sx - fx, sz - fz) / 2 + reach;
            for (const b of boxes) {
                if (b.y - b.hy > yHi0 || b.y + b.hy < yLo0) continue;
                if (Math.abs(b.x - cx) > half || Math.abs(b.z - cz) > half) continue;
                const e = Math.max(b.hx, b.hz) * 1.5;   // loose: also covers a rotated box
                if (b.x - e < x0) x0 = b.x - e; if (b.x + e > x1) x1 = b.x + e;
                if (b.z - e < z0) z0 = b.z - e; if (b.z + e > z1) z1 = b.z + e;
            }
            x0 -= 4; z0 -= 4; x1 += 4; z1 += 4;
            let cell = Math.max(0.5, opts.cell || 1.0);
            while (Math.ceil((x1 - x0) / cell) * Math.ceil((z1 - z0) / cell) > maxCells) cell *= 1.15;   // huge region -> coarser grid
            const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((z1 - z0) / cell), N = W * H;
            _gpEnsure(maxCells + 64);
            const blocked = _gp.blocked; blocked.fill(0, 0, N);
            const yLo = floorY + 1.2, yHi = floorY + height, yMid = (yLo + yHi) / 2, yHalf = (yHi - yLo) / 2;   // a step up to ~1 stud is walked over
            for (const b of boxes) {
                const ext = Math.abs(b.hx) + Math.abs(b.hy) + Math.abs(b.hz);   // loose world AABB radius
                if (b.y - ext > yHi || b.y + ext < yLo) continue;
                if (b.x + ext < x0 || b.x - ext > x1 || b.z + ext < z0 || b.z - ext > z1) continue;
                const qx = b.qx, qy = b.qy, qz = b.qz, qw = b.qw;
                const axisAligned = Math.abs(qx) + Math.abs(qz) < 1e-6 && (Math.abs(qy) < 1e-6 || Math.abs(Math.abs(qy) - 0.70710678) < 1e-4 || Math.abs(Math.abs(qy) - 1) < 1e-6);
                // rotation matrix of the INVERSE quaternion (world -> local)
                const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
                const m00 = 1 - 2 * (yy + zz), m01 = 2 * (xy + wz), m02 = 2 * (xz - wy);
                const m10 = 2 * (xy - wz), m11 = 1 - 2 * (xx + zz), m12 = 2 * (yz + wx);
                const m20 = 2 * (xz + wy), m21 = 2 * (yz - wx), m22 = 1 - 2 * (xx + yy);
                // tight world extent of the box in X/Z (|R| * half extents) instead of the loose ext
                const ex = Math.abs(m00) * b.hx + Math.abs(m10) * b.hy + Math.abs(m20) * b.hz;
                const ez = Math.abs(m02) * b.hx + Math.abs(m12) * b.hy + Math.abs(m22) * b.hz;
                const i0 = Math.max(0, Math.floor((b.x - ex - r - x0) / cell)), i1 = Math.min(W - 1, Math.floor((b.x + ex + r - x0) / cell));
                const j0 = Math.max(0, Math.floor((b.z - ez - r - z0) / cell)), j1 = Math.min(H - 1, Math.floor((b.z + ez + r - z0) / cell));
                if (axisAligned && Math.abs(m00) > 0.5) {   // the common case (shelves, walls): every cell in the extent is inside, no matrix per cell
                    if (Math.abs(b.y - yMid) > b.hy + yHalf) continue;
                    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) blocked[j * W + i] = 1;
                    continue;
                }
                for (let j = j0; j <= j1; j++) {
                    const wz_ = z0 + (j + 0.5) * cell - b.z;
                    for (let i = i0; i <= i1; i++) {
                        const wx_ = x0 + (i + 0.5) * cell - b.x, wy_ = yMid - b.y;
                        const lx = m00 * wx_ + m10 * wy_ + m20 * wz_;
                        const ly = m01 * wx_ + m11 * wy_ + m21 * wz_;
                        const lz = m02 * wx_ + m12 * wy_ + m22 * wz_;
                        if (Math.abs(lx) <= b.hx + r && Math.abs(lz) <= b.hz + r && Math.abs(ly) <= b.hy + yHalf) blocked[j * W + i] = 1;
                    }
                }
            }
            const free = (i, j) => i >= 0 && j >= 0 && i < W && j < H && blocked[j * W + i] === 0;
            const nearestFree = (i, j) => {
                if (free(i, j)) return [i, j];
                for (let rad = 1; rad <= 4; rad++) {
                    let best = null, bd = 1e9;
                    for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
                        if (Math.max(Math.abs(di), Math.abs(dj)) !== rad || !free(i + di, j + dj)) continue;
                        const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; }
                    }
                    if (best) return best;
                }
                return null;
            };
            const s = nearestFree(Math.floor((sx - x0) / cell), Math.floor((sz - z0) / cell));
            const f = nearestFree(Math.floor((fx - x0) / cell), Math.floor((fz - z0) / cell));
            if (!s || !f) return null;
            // A*: typed-array binary heap, stamp-based visited marks (no clearing of big arrays)
            const g = _gp.g, from = _gp.from, seen = _gp.seen, closed = _gp.closed, hk = _gp.hk, hv = _gp.hv;
            const stamp = ++_gp.stamp;
            let hn = 0;
            const push = (id, key) => { let k = hn++; while (k > 0) { const p = (k - 1) >> 1; if (hk[p] <= key) break; hk[k] = hk[p]; hv[k] = hv[p]; k = p; } hk[k] = key; hv[k] = id; };
            const pop = () => {
                const top = hv[0], key = hk[--hn];
                if (hn > 0) { const id = hv[hn]; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= hn) break; if (c + 1 < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= key) break; hk[k] = hk[c]; hv[k] = hv[c]; k = c; } hk[k] = key; hv[k] = id; }
                return top;
            };
            const sid = s[1] * W + s[0], fid = f[1] * W + f[0], fi0 = f[0], fj0 = f[1];
            const hfn = (i, j) => { const dx = Math.abs(i - fi0), dz = Math.abs(j - fj0); return (dx + dz) + (1.41421356 - 2) * Math.min(dx, dz); };
            g[sid] = 0; seen[sid] = stamp; from[sid] = -1; push(sid, hfn(s[0], s[1]));
            let nodes = 0, found = false;
            const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1];
            while (hn > 0 && nodes < maxNodes && hn < hk.length - 9) {
                const id = pop();
                if (closed[id] === stamp) continue;
                closed[id] = stamp; nodes++;
                if (id === fid) { found = true; break; }
                const ci = id % W, cj = (id / W) | 0, gc = g[id];
                for (let k = 0; k < 8; k++) {
                    const ni = ci + DI[k], nj = cj + DJ[k];
                    if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
                    const nid = nj * W + ni;
                    if (blocked[nid] || closed[nid] === stamp) continue;
                    if (k >= 4 && (blocked[cj * W + ni] || blocked[nj * W + ci])) continue;   // no corner cutting
                    const ng = gc + (k >= 4 ? 1.41421356 : 1);
                    if (seen[nid] !== stamp || ng < g[nid]) { seen[nid] = stamp; g[nid] = ng; from[nid] = id; push(nid, ng + hfn(ni, nj)); }
                }
            }
            if (!found) return null;
            const cells = [];
            for (let id = fid; id !== -1; id = from[id]) cells.push([id % W, (id / W) | 0]);
            cells.reverse();
            // string pulling: keep a cell only when the straight segment to the next kept one is not free
            const lineFree = (a, b) => {
                const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.max(Math.abs(dx), Math.abs(dz)) * 2;
                for (let t = 0; t <= n; t++) {
                    const i = Math.round(a[0] + dx * t / (n || 1)), j = Math.round(a[1] + dz * t / (n || 1));
                    if (!free(i, j)) return false;
                    const i2 = Math.floor(a[0] + 0.5 + dx * t / (n || 1)), j2 = Math.floor(a[1] + 0.5 + dz * t / (n || 1));
                    if (!free(i2, j2)) return false;
                }
                return true;
            };
            const keep = [cells[0]];
            let anchor = 0;
            for (let k = 2; k < cells.length; k++) {
                if (!lineFree(cells[anchor], cells[k])) { keep.push(cells[k - 1]); anchor = k - 1; }
            }
            keep.push(cells[cells.length - 1]);
            const out = [sx, sz];
            for (let k = 1; k < keep.length - 1; k++) out.push(x0 + (keep[k][0] + 0.5) * cell, z0 + (keep[k][1] + 0.5) * cell);
            out.push(fx, fz);
            return out;
        }

