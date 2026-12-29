        // ============ Highlight (fill + outline of a part/model) ============
        // Adornee (or Parent if Adornee is empty) -> for every part of the target we attach child meshes: a fill
        // (the same geometry, MeshBasicMaterial) and an outline (EdgesGeometry). DepthMode: 0 AlwaysOnTop, 1 Occluded.
        // Works on the Lua tree (luaByRef), so it also sees Highlights in room clones. We re-check the set every 400 ms.
        const _hlState = {};            // ref Highlight -> { objs: {partRef: {mesh, fill, line}}, sig }
        let _hlT = 0;
        const _hlEdgeCache = new WeakMap();
        function _hlParts(ref) {
            const rp = luaRefProps[ref], ad = rp && rp.Adornee !== undefined && rp.Adornee !== -1 ? rp.Adornee : luaParentByRef[ref];
            const out = [];
            const stack = [ad];
            while (stack.length && out.length < 150) {
                const r = stack.pop();
                if (r === undefined || r === -1) continue;
                if (sceneObjs[r] && sceneObjs[r].geometry) out.push(r);
                const kids = luaChildrenByRef[r];
                if (kids) for (const k of kids) stack.push(k);
            }
            return out;
        }
        function _hlDisposeObj(o) {
            if (o.fill) { o.mesh.remove(o.fill); o.fill.material.dispose(); }
            if (o.line) { o.mesh.remove(o.line); o.line.material.dispose(); }
        }
        function _hlDispose(ref) {
            const st = _hlState[ref]; if (!st) return;
            for (const k of Object.keys(st.objs)) _hlDisposeObj(st.objs[k]);
            delete _hlState[ref];
        }
        function resetHighlights() { for (const r of Object.keys(_hlState)) _hlDispose(r); }
        function updateHighlights(nowMs) {
            if (!scene || nowMs - _hlT < 400) return;
            _hlT = nowMs;
            if (_beamWsRef === -1 || !luaByRef[_beamWsRef]) _beamWsRef = luaWorkspaceRef();
            const seen = new Set();
            for (const k in luaByRef) {
                const inst = luaByRef[k];
                if (!inst || inst.cls !== 'Highlight') continue;
                const ref = Number(k);
                seen.add(ref);
                const gp = luaGenericPropsByRef[ref] || {};
                const on = gp.Enabled !== false && _beamUnderWorkspace(ref);
                if (!on) { _hlDispose(ref); continue; }
                let st = _hlState[ref];
                if (!st) st = _hlState[ref] = { objs: {} };
                const fc = gp.HL_Fill || [1, 0, 0], oc = gp.HL_Out || [1, 1, 1];
                const fillT = typeof gp.FillTransparency === 'number' ? gp.FillTransparency : 0.5;
                const outT = typeof gp.OutlineTransparency === 'number' ? gp.OutlineTransparency : 0;
                const onTop = Number(gp.DepthMode) === 0;
                const targets = new Set(_hlParts(ref));
                for (const pr of Object.keys(st.objs)) {
                    if (!targets.has(Number(pr)) || st.objs[pr].mesh !== sceneObjs[pr]) { _hlDisposeObj(st.objs[pr]); delete st.objs[pr]; }
                }
                for (const pr of targets) {
                    const mesh = sceneObjs[pr];
                    let o = st.objs[pr];
                    if (!o) {
                        o = st.objs[pr] = { mesh, fill: null, line: null };
                        const geo = mesh.geometry;
                        o.fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide,
                            polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
                        o.fill.renderOrder = 998; o.fill.castShadow = false;
                        mesh.add(o.fill);
                        const pos = geo.attributes && geo.attributes.position;
                        if (pos && pos.count <= 6000) {
                            let eg = _hlEdgeCache.get(geo);
                            if (!eg) { eg = new THREE.EdgesGeometry(geo, 35); _hlEdgeCache.set(geo, eg); }
                            o.line = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, fog: false }));
                            o.line.renderOrder = 999;
                            mesh.add(o.line);
                        }
                    }
                    const fm = o.fill.material;
                    fm.color.setRGB(fc[0], fc[1], fc[2]); fm.opacity = 1 - fillT; fm.depthTest = !onTop; fm.visible = fillT < 1;
                    if (o.line) {
                        const lm = o.line.material;
                        lm.color.setRGB(oc[0], oc[1], oc[2]); lm.opacity = 1 - outT; lm.depthTest = !onTop; lm.visible = outT < 1;
                    }
                }
            }
            for (const r of Object.keys(_hlState)) if (!seen.has(Number(r))) _hlDispose(r);
        }

        // ============ Culling small things by screen size ============
        // A room of hundreds of small parts (lamps, bolts, decor) produced hundreds of draw calls although each is a couple of pixels far away.
        // Hide a part if its angular size is < ~0.6% at a distance > 40 studs. mesh.visible is set by streaming itself,
        // so we mark our own hidden meshes (_sc) and restore them ourselves.
        let _scT = 0;
        const _SC_RATIO = 0.006, _SC_MIN_DIST = 40, _SC_CLONE_DIST = 110;
        function updateSmallCull(nowMs) {
            if (nowMs - _scT < 200 || !camera) return;
            _scT = nowMs;
            const cp = camera.position, cutoff = playRenderCutoff();
            for (const k in sceneObjs) {
                const m = sceneObjs[k], sz = loadedObjSize[k];
                if (!m || !sz || m.children.length) continue;
                const e = m.matrix.elements;
                const d = Math.hypot(e[12] - cp.x, e[13] - cp.y, e[14] - cp.z);
                const r = 0.5 * Math.hypot(sz.x, sz.y, sz.z);
                // clones (rooms from ROOMS 2-20 etc.) farther than _SC_CLONE_DIST aren't drawn: passed rooms stay in the scene
                const small = (d > _SC_MIN_DIST && r / d < _SC_RATIO) || (luaCloneOrigin[k] !== undefined && d - r > _SC_CLONE_DIST);
                if (small) { if (m.visible) { m.visible = false; m.userData._sc = 1; } }
                else if (m.userData._sc) { m.userData._sc = 0; m.visible = d - r <= cutoff; }
            }
        }
        function restoreSmallCull() {
            for (const k in sceneObjs) { const m = sceneObjs[k]; if (m && m.userData._sc) { m.userData._sc = 0; m.visible = true; } }
        }

        // ============ PARTICLES (ParticleEmitter) ============
        // The server returns emitters (/api/particles), here they are simulated on the CPU
        // and drawn as one THREE.Points per emitter (its own ShaderMaterial: size in
        // studs, rotation, color/transparency over lifetime).
        const PS = { list: [], key: '', texCache: {}, soft: null, lastT: 0, timer: null, loading: false };
        const PS_MAX_PER = 1500;
        const PS_MAX_TOTAL = 8000;
        const PS_AXES = { 0: [1, 0, 0], 1: [0, 1, 0], 2: [0, 0, 1], 3: [0, -1, 0], 4: [0, 0, -1], 5: [-1, 0, 0] };

        function _psSoftTexture() {
            if (PS.soft) return PS.soft;
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const g = c.getContext('2d');
            const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            gr.addColorStop(0, 'rgba(255,255,255,1)');
            gr.addColorStop(0.4, 'rgba(255,255,255,.55)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.fillRect(0, 0, 64, 64);
            PS.soft = new THREE.CanvasTexture(c);
            return PS.soft;
        }

        // Emitter texture: rbxassetid://N / a link with id= / a number -> via the asset-proxy,
        // everything else (rbxasset://... built-in .dds) -> a soft round sprite.
        function _psLoadTexture(uniforms, url) {
            const m = /(?:id=|rbxassetid:\/\/|^)(\d{3,})/.exec(String(url || ''));
            if (!m) { uniforms.map.value = _psSoftTexture(); return; }
            const id = m[1];
            if (PS.texCache[id]) {
                const c = PS.texCache[id];
                uniforms.map.value = c.tex || _psSoftTexture();
                if (!c.tex && !c.failed) c.waiters.push(uniforms);
                return;
            }
            const entry = PS.texCache[id] = { tex: null, failed: false, waiters: [uniforms] };
            uniforms.map.value = _psSoftTexture();
            new THREE.TextureLoader().load('/api/asset-proxy?id=' + id, (tex) => {
                entry.tex = tex;
                entry.waiters.forEach(u => { u.map.value = tex; });
                entry.waiters = [];
            }, undefined, () => {
                entry.failed = true;
                console.warn('Particle texture ' + id + ' failed to load — a soft sprite instead');
            });
        }

        function _psSeqNum(seq, t, dflt) {
            // In the file the value can be a plain number (a constant) or even
            // missing (then the parser substitutes a default number) — this is not an «empty»
            // sequence: previously 0 was taken for «no data» and particles were
            // completely transparent.
            if (typeof seq === 'number') return [seq, 0];
            if (!seq || !seq.length) return [dflt === undefined ? 1 : dflt, 0];
            if (t <= seq[0].time) return [seq[0].value, seq[0].envelope || 0];
            for (let i = 1; i < seq.length; i++) {
                if (t <= seq[i].time) {
                    const a = seq[i - 1], b = seq[i];
                    const k = (t - a.time) / Math.max(1e-6, b.time - a.time);
                    return [a.value + (b.value - a.value) * k, (a.envelope || 0) + ((b.envelope || 0) - (a.envelope || 0)) * k];
                }
            }
            const l = seq[seq.length - 1];
            return [l.value, l.envelope || 0];
        }

        function _psSeqColor(seq, t, out) {
            if (!seq || !seq.length) { out[0] = out[1] = out[2] = 1; return; }
            if (t <= seq[0].time) { out[0] = seq[0].r; out[1] = seq[0].g; out[2] = seq[0].b; return; }
            for (let i = 1; i < seq.length; i++) {
                if (t <= seq[i].time) {
                    const a = seq[i - 1], b = seq[i];
                    const k = (t - a.time) / Math.max(1e-6, b.time - a.time);
                    out[0] = a.r + (b.r - a.r) * k; out[1] = a.g + (b.g - a.g) * k; out[2] = a.b + (b.b - a.b) * k;
                    return;
                }
            }
            const l = seq[seq.length - 1];
            out[0] = l.r; out[1] = l.g; out[2] = l.b;
        }

        function _psRange(r, dmin, dmax) {
            const lo = (r && typeof r.min === 'number') ? r.min : dmin;
            const hi = (r && typeof r.max === 'number') ? r.max : dmax;
            return lo + Math.random() * (hi - lo);
        }

        function _psMat4(r, p) {
            const m = new THREE.Matrix4();
            m.set(r[0], r[1], r[2], p[0], r[3], r[4], r[5], p[1], r[6], r[7], r[8], p[2], 0, 0, 0, 1);
            return m;
        }

        function _psDispose() {
            // the emitters read from the file are rebuilt on every /api/particles reload; the ones made by scripts (d.lua) live
            // until the game stops (psLuaReset) and are not touched here
            const keep = [];
            for (const e of PS.list) {
                if (e.d.lua) { keep.push(e); continue; }
                if (scene) scene.remove(e.points);
                e.geo.dispose();
                e.mat.dispose();
            }
            PS.list = keep;
        }

        // ---- ParticleEmitters made by scripts (props arrive from Lua as JSON in the file-emitter format) ----
        function _psNeedN(p) {   // the same buffer-size formula as in _psBuild
            const rate = typeof p.Rate === 'number' ? p.Rate : 20;
            const life = p.Lifetime || { min: 5, max: 5 };
            const ts = typeof p.TimeScale === 'number' ? p.TimeScale : 1;
            return Math.max(8, Math.min(PS_MAX_PER, Math.ceil(rate * Math.max(life.max || 0, life.min || 0) * Math.max(ts, 0.1) * 1.25) + 8));
        }
        function _psRemove(e) {
            if (scene) scene.remove(e.points);
            e.geo.dispose();
            e.mat.dispose();
            PS.list = PS.list.filter(x => x !== e);
        }
        function psLuaDefine(ref, p) {
            if (typeof scene === 'undefined' || !scene || typeof THREE === 'undefined') return;
            let e = PS.list.find(x => x.d.lua && x.d.ref === ref);
            if (e && _psNeedN(p) > e.n) { _psRemove(e); e = null; }   // Rate/Lifetime grew: the buffers must be bigger
            if (!e) {
                const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
                PS.list.push(_psBuild({ ref: ref, name: 'ParticleEmitter#' + ref, lua: true, part: -1, onPart: false,
                    partSize: [1, 1, 1], att: { p: [0, 0, 0], r: I3 }, world: { p: [0, 0, 0], r: I3 }, p: p }));
                return;
            }
            const prev = e.p;
            e.p = p; e.d.p = p;
            if (prev.Texture !== p.Texture) _psLoadTexture(e.mat.uniforms, p.Texture);
            const blend = (typeof p.LightEmission === 'number' ? p.LightEmission : 0) >= 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;
            if (e.mat.blending !== blend) { e.mat.blending = blend; e.mat.needsUpdate = true; }
            e.dir = PS_AXES[p.EmissionDirection !== undefined ? p.EmissionDirection : 1] || PS_AXES[1];
        }
        function psLuaReset() {
            for (const e of PS.list.filter(x => x.d.lua)) _psRemove(e);
        }
        // the world matrix of a script emitter: follows its parent (an Attachment = a point, a part = its volume); the
        // part's/attachment's own transform is read every frame, so a moving TV drags its fog along
        function _psLuaWorldMat(e) {
            const par = luaParentByRef[e.d.ref];
            if (par !== undefined && luaByRef[par]) {
                if (luaByRef[par].cls === 'Attachment') {
                    e.d.onPart = false;
                    if (_attWorldMatrix(par, e.mat4)) return e.mat4;
                } else if (luaIsPartRef(par)) {
                    e.d.onPart = true;
                    const sz = luaSizeOfRef(par);
                    if (sz) e.d.partSize = [sz.x, sz.y, sz.z];
                    e.mat4.copy(luaPartMatrix(par));
                    return e.mat4;
                }
            }
            return e.staticMat;
        }

        function _psBuild(d) {
            const p = d.p || {};
            const rate = typeof p.Rate === 'number' ? p.Rate : 20;
            const life = p.Lifetime || { min: 5, max: 5 };
            const ts = typeof p.TimeScale === 'number' ? p.TimeScale : 1;
            const n = Math.max(8, Math.min(PS_MAX_PER, Math.ceil(rate * Math.max(life.max || 0, life.min || 0) * Math.max(ts, 0.1) * 1.25) + 8));
            const geo = new THREE.BufferGeometry();
            const pos = new Float32Array(n * 3), size = new Float32Array(n), rot = new Float32Array(n), col = new Float32Array(n * 4);
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
            geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
            geo.setAttribute('aRot', new THREE.BufferAttribute(rot, 1).setUsage(THREE.DynamicDrawUsage));
            geo.setAttribute('aColor', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
            geo.setDrawRange(0, 0);
            const additive = (typeof p.LightEmission === 'number' ? p.LightEmission : 0) >= 0.5;
            const uniforms = { map: { value: null }, uScale: { value: 600 } };
            _psLoadTexture(uniforms, p.Texture);
            const mat = new THREE.ShaderMaterial({
                uniforms: uniforms,
                vertexShader:
                    'attribute float aSize; attribute float aRot; attribute vec4 aColor;' +
                    'varying vec4 vColor; varying float vRot; uniform float uScale;' +
                    'void main(){ vColor = aColor; vRot = aRot;' +
                    ' vec4 mv = modelViewMatrix * vec4(position, 1.0);' +
                    ' gl_PointSize = clamp(aSize * uScale / max(0.001, -mv.z), 0.0, 512.0);' +
                    ' gl_Position = projectionMatrix * mv; }',
                fragmentShader:
                    'uniform sampler2D map; varying vec4 vColor; varying float vRot;' +
                    'void main(){ vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), co = cos(vRot);' +
                    ' c = vec2(co * c.x - s * c.y, s * c.x + co * c.y) + 0.5;' +
                    ' if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0) discard;' +
                    ' vec4 col = texture2D(map, c) * vColor; if (col.a < 0.01) discard; gl_FragColor = col; }',
                transparent: true, depthWrite: false,
                blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            });
            const points = new THREE.Points(geo, mat);
            points.frustumCulled = false;
            points.renderOrder = 10;
            scene.add(points);
            const att = d.att || { p: [0, 0, 0], r: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
            const w = d.world || att;
            return {
                d: d, p: p, n: n, count: 0, acc: 0, geo: geo, mat: mat, points: points,
                pos: pos, size: size, rot: rot, col: col,
                vel: new Float32Array(n * 3), age: new Float32Array(n), life: new Float32Array(n),
                rnd: new Float32Array(n * 2), spin: new Float32Array(n), rot0: new Float32Array(n),
                attMat: _psMat4(att.r, att.p), staticMat: _psMat4(w.r, w.p), mat4: new THREE.Matrix4(),
                dir: PS_AXES[p.EmissionDirection !== undefined ? p.EmissionDirection : 1] || PS_AXES[1],
            };
        }

        async function loadParticles() {
            if (typeof scene === 'undefined' || !scene || typeof THREE === 'undefined') return;
            if (PS.loading) return;
            PS.loading = true;
            try {
                const r = await api('GET', '/api/particles');
                if (!r || !r.ok) return;
                const key = JSON.stringify(r.emitters);
                if (key === PS.key) return;       // nothing changed — don't reset live particles
                PS.key = key;
                _psDispose();
                for (const d of r.emitters) {
                    try { PS.list.push(_psBuild(d)); } catch (e) { console.error('particle build:', e); }
                }
                const _msg = 'Particles: emitters ' + PS.list.length +
                    PS.list.map(e => '\n  • ' + e.d.name + ' @ ' + e.d.world.p.map(v => v.toFixed(1)).join(', ') +
                        ' | Enabled=' + (e.p.Enabled !== false) + ' Rate=' + e.p.Rate + ' tex=' + (e.p.Texture || '—')).join('');
                console.log(_msg);
                try { logLuaOutput('info', _msg); } catch (e) { /* Output is not ready yet */ }
                setTimeout(() => {
                    const m2 = 'Particles alive: ' + PS.list.map(e => e.d.name + '=' + e.count + (e.points.visible ? '' : '(hidden: far away)')).join(', ');
                    console.log(m2);
                    try { logLuaOutput('info', m2); } catch (e) { /* Output is not ready yet */ }
                }, 1500);
            } catch (e) {
                console.error('loadParticles:', e);
            } finally {
                PS.loading = false;
            }
        }

        function _psSchedule() {
            clearTimeout(PS.timer);
            PS.timer = setTimeout(loadParticles, 300);
        }

        function _psSpawn(e, mat) {
            if (e.count >= e.n) return;
            const p = e.p, i = e.count++;
            const o = e.d.onPart ? 1 : 0;
            // spawn point: in an Attachment — a point; in a part — inside the volume (Box/Sphere)
            let lx = 0, ly = 0, lz = 0;
            if (o) {
                const sz = e.d.partSize || [1, 1, 1];
                if (p.Shape === 1) {           // Sphere
                    let x, y, z;
                    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; } while (x * x + y * y + z * z > 1);
                    lx = x * sz[0] / 2; ly = y * sz[1] / 2; lz = z * sz[2] / 2;
                } else {
                    lx = (Math.random() - 0.5) * sz[0]; ly = (Math.random() - 0.5) * sz[1]; lz = (Math.random() - 0.5) * sz[2];
                }
            }
            // direction: the emitter axis + a random SpreadAngle deviation (degrees)
            const sa = p.SpreadAngle || { x: 0, y: 0 };
            const ax = Math.abs(sa.x || 0), ay = Math.abs(sa.y || 0);
            let dx, dy, dz;
            const A = e.dir;
            if (Math.max(ax, ay) >= 180) {
                let x, y, z, l;
                do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-4);
                l = Math.sqrt(l); dx = x / l; dy = y / l; dz = z / l;
            } else {
                const u = Math.abs(A[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
                // v1 = A x u, v2 = A x v1
                let v1 = [A[1] * u[2] - A[2] * u[1], A[2] * u[0] - A[0] * u[2], A[0] * u[1] - A[1] * u[0]];
                const l1 = Math.hypot(v1[0], v1[1], v1[2]) || 1; v1 = [v1[0] / l1, v1[1] / l1, v1[2] / l1];
                const v2 = [A[1] * v1[2] - A[2] * v1[1], A[2] * v1[0] - A[0] * v1[2], A[0] * v1[1] - A[1] * v1[0]];
                const t1 = (Math.random() * 2 - 1) * ax * Math.PI / 180, t2 = (Math.random() * 2 - 1) * ay * Math.PI / 180;
                const s1 = Math.sin(t1), c1 = Math.cos(t1), s2 = Math.sin(t2), c2 = Math.cos(t2);
                // first rotate around v1 (in the A-v2 plane), then around v2
                const bx = A[0] * c1 + v2[0] * s1, by = A[1] * c1 + v2[1] * s1, bz = A[2] * c1 + v2[2] * s1;
                dx = bx * c2 + v1[0] * s2; dy = by * c2 + v1[1] * s2; dz = bz * c2 + v1[2] * s2;
                const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
            }
            const speed = _psRange(p.Speed, 5, 5);
            const k = i * 3;
            const m = mat.elements;       // column-major
            const locked = !!p.LockedToPart;
            // local -> world coordinates (if not LockedToPart); LockedToPart keeps local ones
            if (locked) {
                e.pos[k] = lx; e.pos[k + 1] = ly; e.pos[k + 2] = lz;
                e.vel[k] = dx * speed; e.vel[k + 1] = dy * speed; e.vel[k + 2] = dz * speed;
            } else {
                e.pos[k] = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
                e.pos[k + 1] = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
                e.pos[k + 2] = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
                e.vel[k] = (m[0] * dx + m[4] * dy + m[8] * dz) * speed;
                e.vel[k + 1] = (m[1] * dx + m[5] * dy + m[9] * dz) * speed;
                e.vel[k + 2] = (m[2] * dx + m[6] * dy + m[10] * dz) * speed;
            }
            e.age[i] = 0;
            e.life[i] = Math.max(0.02, _psRange(p.Lifetime, 5, 5));
            e.rnd[i * 2] = Math.random() * 2 - 1;
            e.rnd[i * 2 + 1] = Math.random() * 2 - 1;
            e.rot0[i] = _psRange(p.Rotation, 0, 0) * Math.PI / 180;
            e.spin[i] = _psRange(p.RotSpeed, 0, 0) * Math.PI / 180;
        }

        function psEmit(ref, count) {
            for (const e of PS.list) {
                if (e.d.ref !== ref) continue;
                const mat = _psWorldMat(e);
                for (let i = 0; i < count; i++) _psSpawn(e, mat);
            }
        }

        function _psWorldMat(e) {
            if (e.d.lua) return _psLuaWorldMat(e);
            const part = sceneObjs[e.d.part];
            if (part) {
                e.mat4.compose(part.position, part.quaternion, new THREE.Vector3(1, 1, 1));
                return e.mat4.multiply(e.attMat);
            }
            return e.staticMat;
        }

        const _psTmpC = [1, 1, 1];

        // ============ BEAM: a ribbon between two Attachments ============
        // The shot laser in Laser Tag (laserBeamEffect): a LaserBeam clone with a Beam + a Tween of the Attachment position.
        // We draw a colored additive ribbon toward the camera; the Beam texture isn't applied.
        const luaBeamRefs = new Set();
        const luaBeamColor = {};      // ref -> [r,g,b] (the first point of the ColorSequence)
        const luaBeamTransp = {};     // ref -> 0..1 (the average of the NumberSequence Transparency)
        const _beamMeshes = {};       // ref -> THREE.Mesh
        let _beamTmpA = null, _beamTmpB = null;   // THREE isn't loaded yet when the script initializes — create lazily
        let _beamWsRef = -1;
        function _beamUnderWorkspace(ref) {
            let r = ref, n = 0;
            while (r !== undefined && r !== -1 && n++ < 64) {
                if (r === _beamWsRef) return true;
                r = luaParentByRef[r];
            }
            return false;
        }
        function _beamResolveAtt(ref, key) {
            const rp = luaRefProps[ref];
            let a = rp ? rp[key] : undefined;
            if (a === undefined || a === -1) return -1;
            // A Beam clone refers to the original's Attachment — take the same-named clone among the siblings
            if (luaCloneSource[ref] !== undefined) {
                const sibs = luaChildrenByRef[luaParentByRef[ref]] || [];
                for (const x of sibs) if (luaCloneSource[x] === a) { a = x; rp[key] = x; break; }
            }
            return a;
        }
        function _beamDispose(ref) {
            const m = _beamMeshes[ref];
            if (!m) return;
            scene.remove(m); m.geometry.dispose(); m.material.dispose();
            delete _beamMeshes[ref];
        }
        function resetBeams() {
            for (const r of Object.keys(_beamMeshes)) _beamDispose(r);
            luaBeamRefs.clear();
            for (const k of Object.keys(luaBeamColor)) delete luaBeamColor[k];
            for (const k of Object.keys(luaBeamTransp)) delete luaBeamTransp[k];
            try { psLuaReset(); } catch (e) { /* the scene has already been torn down */ }
        }
        function updateBeams() {
            if (!luaBeamRefs.size || !scene || !camera) return;
            if (!_beamTmpA) { _beamTmpA = new THREE.Vector3(); _beamTmpB = new THREE.Vector3(); }
            if (_beamWsRef === -1 || !luaByRef[_beamWsRef]) _beamWsRef = luaWorkspaceRef();
            for (const ref of luaBeamRefs) {
                const info = luaByRef[ref];
                if (!info) { luaBeamRefs.delete(ref); _beamDispose(ref); continue; }
                const gp = luaGenericPropsByRef[ref] || {};
                let show = gp.Enabled !== false && _beamUnderWorkspace(ref);
                let a0 = -1, a1 = -1;
                if (show) {
                    a0 = _beamResolveAtt(ref, 'Attachment0'); a1 = _beamResolveAtt(ref, 'Attachment1');
                    show = a0 !== -1 && a1 !== -1 && _bbAnchorWorld(a0, _beamTmpA) && _bbAnchorWorld(a1, _beamTmpB);
                }
                if (!show) { if (_beamMeshes[ref]) _beamMeshes[ref].visible = false; continue; }
                // The ribbon follows the Roblox Beam: Segments along a Bezier curve (CurveSize0/1 along the attachments' axes), width
                // Width0->Width1, FaceCamera (false: the width goes along the attachments' Y axes — the TV's noise panel stays on the
                // screen), the Texture is scrolled (TextureSpeed), stretched (TextureMode 0) or tiled (1), Transparency, LightEmission.
                const segs = Math.max(1, Math.min(32, Math.floor(typeof gp.Segments === 'number' ? gp.Segments : 10)));
                let m = _beamMeshes[ref];
                if (m && m.userData.segs !== segs) { _beamDispose(ref); m = null; }
                const texId = _beamTexId(gp.Texture || gp.TextureContent);
                if (!m) {
                    const g = new THREE.BufferGeometry();
                    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segs + 1) * 2 * 3), 3));
                    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((segs + 1) * 2 * 2), 2));
                    const idx = [];
                    for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
                    g.setIndex(idx);
                    const mat = new THREE.MeshBasicMaterial({
                        side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false,
                        blending: (gp.LightEmission || 0) > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending,
                    });
                    m = new THREE.Mesh(g, mat);
                    m.frustumCulled = false;
                    m.userData.segs = segs;
                    scene.add(m);
                    _beamMeshes[ref] = m;
                }
                const col = luaBeamColor[ref] || [1, 1, 1];
                m.material.color.setRGB(col[0], col[1], col[2]);
                const tr = Math.max(0, Math.min(1, luaBeamTransp[ref] || 0));
                m.material.opacity = 1 - tr;
                if (texId) {
                    if (m.userData.texId !== texId) {
                        const tx = getOrLoadPartTexture(texId);
                        tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
                        m.material.map = tx; m.material.needsUpdate = true; m.userData.texId = texId;
                    }
                } else if (m.material.map) { m.material.map = null; m.material.needsUpdate = true; m.userData.texId = null; }
                // while the texture has not loaded (or failed to) a textured beam is hidden: otherwise the noise would show up as a flat
                // faint white sheet over the TV
                m.visible = !texId || !!(m.material.map && m.material.map.image);
                _beamBuild(m, _beamTmpA, _beamTmpB, a0, a1, gp, segs);
            }
        }
        function _beamTexId(v) {
            if (!v) return null;
            const mm = /(?:rbxassetid:\/\/|[?&]id=)(\d+)/i.exec(String(v));
            return mm ? mm[1] : null;
        }
        const _beamQ = { m0: null, m1: null };
        // fills the ribbon geometry: positions along the Bezier, width, side vector and UVs (with the TextureSpeed scroll)
        function _beamBuild(m, A, B, att0, att1, gp, segs) {
            if (!_beamQ.m0) { _beamQ.m0 = new THREE.Matrix4(); _beamQ.m1 = new THREE.Matrix4(); }
            const ax0 = new THREE.Vector3(1, 0, 0), ax1 = new THREE.Vector3(1, 0, 0), y0 = new THREE.Vector3(0, 1, 0), y1 = new THREE.Vector3(0, 1, 0);
            if (_attWorldMatrix(att0, _beamQ.m0)) { const e = _beamQ.m0.elements; ax0.set(e[0], e[1], e[2]).normalize(); y0.set(e[4], e[5], e[6]).normalize(); }
            if (_attWorldMatrix(att1, _beamQ.m1)) { const e = _beamQ.m1.elements; ax1.set(e[0], e[1], e[2]).normalize(); y1.set(e[4], e[5], e[6]).normalize(); }
            const c0 = typeof gp.CurveSize0 === 'number' ? gp.CurveSize0 : 0, c1 = typeof gp.CurveSize1 === 'number' ? gp.CurveSize1 : 0;
            const P0 = A.clone(), P3 = B.clone();
            const P1 = P0.clone().addScaledVector(ax0, c0), P2 = P3.clone().addScaledVector(ax1, c1);
            const w0 = typeof gp.Width0 === 'number' ? gp.Width0 : 1, w1 = typeof gp.Width1 === 'number' ? gp.Width1 : w0;
            const texLen = Math.max(0.01, typeof gp.TextureLength === 'number' ? gp.TextureLength : 1);
            const speed = typeof gp.TextureSpeed === 'number' ? gp.TextureSpeed : 0;
            const wrapMode = gp.TextureMode === 1;                    // 0 Stretch, 1 Wrap
            const off = (performance.now() / 1000) * speed;
            const face = gp.FaceCamera === true;
            const P = m.geometry.attributes.position.array, UV = m.geometry.attributes.uv.array;
            const pts = [];
            for (let i = 0; i <= segs; i++) {
                const t = i / segs, u = 1 - t;
                pts.push(new THREE.Vector3(
                    u * u * u * P0.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * P3.x,
                    u * u * u * P0.y + 3 * u * u * t * P1.y + 3 * u * t * t * P2.y + t * t * t * P3.y,
                    u * u * u * P0.z + 3 * u * u * t * P1.z + 3 * u * t * t * P2.z + t * t * t * P3.z));
            }
            let run = 0;
            for (let i = 0; i <= segs; i++) {
                const t = i / segs;
                const p = pts[i];
                const tan = (pts[Math.min(segs, i + 1)].clone().sub(pts[Math.max(0, i - 1)]));
                const side = new THREE.Vector3();
                if (face) {
                    const toCam = camera.position.clone().sub(p);
                    side.crossVectors(tan, toCam);
                    if (side.lengthSq() < 1e-10) side.set(0, 1, 0).cross(tan);
                } else {
                    side.copy(y0).lerp(y1, t);
                }
                side.normalize();
                const hw = (w0 + (w1 - w0) * t) / 2;
                const k = i * 2;
                P[k * 3] = p.x - side.x * hw; P[k * 3 + 1] = p.y - side.y * hw; P[k * 3 + 2] = p.z - side.z * hw;
                P[k * 3 + 3] = p.x + side.x * hw; P[k * 3 + 4] = p.y + side.y * hw; P[k * 3 + 5] = p.z + side.z * hw;
                if (i > 0) run += pts[i].distanceTo(pts[i - 1]);
                const v = (wrapMode ? run / texLen : t * texLen) - off;
                UV[k * 2] = 0; UV[k * 2 + 1] = v; UV[k * 2 + 2] = 1; UV[k * 2 + 3] = v;
            }
            m.geometry.attributes.position.needsUpdate = true;
            m.geometry.attributes.uv.needsUpdate = true;
        }
        // the world matrix of an Attachment (the part's matrix * the attachment's local CFrame)
        function _attWorldMatrix(ref, out) {
            const part = luaParentByRef[ref];
            if (part === undefined || !luaIsPartRef(part)) return false;
            out.copy(luaPartMatrix(part));
            const a = luaAttCF[ref];
            if (a) out.multiply(new THREE.Matrix4().set(a[3], a[4], a[5], a[0], a[6], a[7], a[8], a[1], a[9], a[10], a[11], a[2], 0, 0, 0, 1));
            return true;
        }
        function updateParticles(nowMs) {
            if (!PS.list.length) { PS.lastT = nowMs; return; }
            let dt = (nowMs - PS.lastT) / 1000;
            PS.lastT = nowMs;
            if (!(dt > 0)) return;
            dt = Math.min(dt, 0.05);
            // conversion of size in studs -> point pixels
            let scale = 600;
            if (renderer && camera) {
                const hpx = renderer.getDrawingBufferSize(new THREE.Vector2()).y;
                scale = hpx / (2 * Math.tan(camera.fov * Math.PI / 360));
            }
            const qf = currentQuality === 'low' ? 0.5 : (currentQuality === 'medium' ? 0.8 : 1);
            const maxDist = (qualitySettings && qualitySettings.renderDistance ? qualitySettings.renderDistance : 300) * 1.5;
            let total = 0;
            for (const e of PS.list) total += e.count;
            const psDead = [];
            // luaWorkspaceRef() scans all of luaByRef: only when script emitters exist, and cached (the same _beamWsRef the beams use)
            if (_beamWsRef === -1 || !luaByRef[_beamWsRef]) { if (PS.list.some(x => x.d.lua)) _beamWsRef = luaWorkspaceRef(); }
            for (const e of PS.list) {
                // an emitter made by a script: destroyed -> removed, outside the Workspace (parent nil / ServerStorage) -> silent
                if (e.d.lua) {
                    if (!luaByRef[e.d.ref]) { psDead.push(e); continue; }
                    if (!_beamUnderWorkspace(e.d.ref)) { e.points.visible = false; e.count = 0; e.acc = 0; continue; }
                }
                const p = e.p;
                const mat = _psWorldMat(e);
                const me = mat.elements;
                // distant emitters aren't computed (or drawn)
                const ddx = me[12] - camera.position.x, ddy = me[13] - camera.position.y, ddz = me[14] - camera.position.z;
                if (ddx * ddx + ddy * ddy + ddz * ddz > maxDist * maxDist) { e.points.visible = false; e.count = 0; continue; }
                e.points.visible = true;
                e.mat.uniforms.uScale.value = scale;
                const ts = (typeof p.TimeScale === 'number' ? p.TimeScale : 1);
                const sdt = dt * ts;
                // emission
                if (p.Enabled !== false && total < PS_MAX_TOTAL) {
                    e.acc += (typeof p.Rate === 'number' ? p.Rate : 20) * sdt * qf;
                    let n = Math.floor(e.acc);
                    e.acc -= n;
                    if (n > 200) n = 200;
                    for (let i = 0; i < n; i++) _psSpawn(e, mat);
                } else {
                    e.acc = 0;
                }
                // simulation
                const acc = p.Acceleration || { x: 0, y: 0, z: 0 };
                const drag = Math.max(0, p.Drag || 0);
                const dk = drag > 0 ? Math.exp(-drag * sdt) : 1;
                const locked = !!p.LockedToPart;
                const bright = typeof p.Brightness === 'number' ? p.Brightness : 1;
                let i = 0;
                while (i < e.count) {
                    e.age[i] += sdt;
                    if (e.age[i] >= e.life[i]) {
                        // swap-remove: the last one takes the dead one's place
                        const last = --e.count;
                        if (i !== last) {
                            const a = i * 3, b = last * 3;
                            e.pos[a] = e.pos[b]; e.pos[a + 1] = e.pos[b + 1]; e.pos[a + 2] = e.pos[b + 2];
                            e.vel[a] = e.vel[b]; e.vel[a + 1] = e.vel[b + 1]; e.vel[a + 2] = e.vel[b + 2];
                            e.age[i] = e.age[last]; e.life[i] = e.life[last];
                            e.rnd[i * 2] = e.rnd[last * 2]; e.rnd[i * 2 + 1] = e.rnd[last * 2 + 1];
                            e.rot0[i] = e.rot0[last]; e.spin[i] = e.spin[last];
                        }
                        continue;
                    }
                    const k = i * 3;
                    e.vel[k] += acc.x * sdt; e.vel[k + 1] += acc.y * sdt; e.vel[k + 2] += acc.z * sdt;
                    if (dk !== 1) { e.vel[k] *= dk; e.vel[k + 1] *= dk; e.vel[k + 2] *= dk; }
                    e.pos[k] += e.vel[k] * sdt; e.pos[k + 1] += e.vel[k + 1] * sdt; e.pos[k + 2] += e.vel[k + 2] * sdt;
                    i++;
                }
                // dump into attributes
                const P = e.geo.attributes.position.array;
                for (let j = 0; j < e.count; j++) {
                    const t = e.age[j] / e.life[j];
                    const k = j * 3;
                    if (locked) {
                        const x = e.pos[k], y = e.pos[k + 1], z = e.pos[k + 2];
                        P[k] = me[0] * x + me[4] * y + me[8] * z + me[12];
                        P[k + 1] = me[1] * x + me[5] * y + me[9] * z + me[13];
                        P[k + 2] = me[2] * x + me[6] * y + me[10] * z + me[14];
                    } else { P[k] = e.pos[k]; P[k + 1] = e.pos[k + 1]; P[k + 2] = e.pos[k + 2]; }
                    const sv = _psSeqNum(p.Size, t, 1);
                    e.size[j] = Math.max(0, sv[0] + sv[1] * e.rnd[j * 2]);
                    const tv = _psSeqNum(p.Transparency, t, 0);
                    const alpha = 1 - Math.min(1, Math.max(0, tv[0] + tv[1] * e.rnd[j * 2 + 1]));
                    _psSeqColor(p.Color, t, _psTmpC);
                    const c4 = j * 4;
                    e.col[c4] = _psTmpC[0] * bright; e.col[c4 + 1] = _psTmpC[1] * bright; e.col[c4 + 2] = _psTmpC[2] * bright;
                    e.col[c4 + 3] = alpha;
                    e.rot[j] = e.rot0[j] + e.spin[j] * e.age[j];
                }
                e.geo.setDrawRange(0, e.count);
                e.geo.attributes.position.needsUpdate = true;
                e.geo.attributes.aSize.needsUpdate = true;
                e.geo.attributes.aRot.needsUpdate = true;
                e.geo.attributes.aColor.needsUpdate = true;
            }
            for (const e of psDead) _psRemove(e);
        }

        async function reloadScene() {
            // three.js is loaded asynchronously and can arrive after the first call here
            for (let i = 0; i < 150 && (typeof THREE === 'undefined' || !scene); i++) await new Promise(r => setTimeout(r, 100));
            if (typeof THREE === 'undefined' || !scene) return;
            if (isPlaying) {
                notify(t('notify_stop_play_first'), 'warn');
                return;
            }
            lastCameraUpdate = performance.now();
            lastReloadTarget = { x: target.x, y: target.y, z: target.z };
            const params = new URLSearchParams({
                cx: Math.round(target.x),
                cy: Math.round(target.y),
                cz: Math.round(target.z),
                r: qualitySettings.renderDistance,
                quality: currentQuality
            });

            const r = await api('GET', '/api/scene?' + params.toString());
            if (!r.ok) return;
            if (r.rev !== undefined && r.rev !== _editBbRev) {   // another file was opened: the old billboards (other refs) must go
                _editBbRev = r.rev; resetEditBillboards();
                const ov0 = document.getElementById('gui-overlay');
                if (ov0) { ov0.innerHTML = ''; ov0.classList.remove('active'); }
                guiDomByRef = {}; guiPropsByRef = {};
            }

            // Clearing old objects
            for (const mesh of Object.values(sceneObjs)) {
                scene.remove(mesh);
                // sharedMesh (see loadRealMeshGeometry/_buildGeometryFromParsed)
                if (mesh.geometry && !mesh.geometry.userData.sharedMesh) mesh.geometry.dispose();
                if (mesh.material) {
                    if (Array.isArray(mesh.material)) {
                        mesh.material.forEach(m => {
                            if (m.map) m.map.dispose();
                            m.dispose();
                        });
                    } else {
                        if (mesh.material.map) mesh.material.map.dispose();
                        mesh.material.dispose();
                    }
                }
            }
            sceneObjs = {};
            _unionGeoCache = {}; // another file — the same refs, different geometry

            // Reset the raycasting cache
            raycasterCache.objects = [];
            raycasterCache.lastUpdate = 0;

            if (window._selBox) {
                scene.remove(window._selBox);
                window._selBox = null;
            }

            // Geometry and material caches
            const geoCache = {};
            const matCache = {};

            let objects = r.objects;
            let totalAvailable = r.total || objects.length;

            // Apply quality limits
            if (qualitySettings.maxObjects && objects.length > qualitySettings.maxObjects) {
                if (currentQuality === 'high') {
                    const maxHighObjects = Math.min(objects.length, 10000);
                    objects = objects.slice(0, maxHighObjects);
                } else {
                    objects = objects.slice(0, qualitySettings.maxObjects);
                }
            }

            for (const o of objects) {
                // Imported 3D avatars are not ordinary Part/MeshPart,
                const cached = window._avatarMeshCache && window._avatarMeshCache[o.ref];
                const mesh = cached ? cached.object : buildMeshFromObj(o, geoCache, matCache);
                if (cached) {
                    // The geometry is cached and isn't rebuilt, but
                    mesh.position.set(o.px || 0, o.py || 0, o.pz || 0);
                    if (o.rot && o.rot.length >= 9) {
                        const rm = new THREE.Matrix4();
                        rm.set(
                            o.rot[0], o.rot[1], o.rot[2], 0,
                            o.rot[3], o.rot[4], o.rot[5], 0,
                            o.rot[6], o.rot[7], o.rot[8], 0,
                            0, 0, 0, 1
                        );
                        mesh.quaternion.setFromRotationMatrix(rm);
                    }
                    mesh.userData.ref = o.ref;
                }
                scene.add(mesh);
                sceneObjs[o.ref] = mesh;
            }

            // Clean the cache of avatars whose Instances were deleted via the regular
            // Explorer/Delete — the server will no longer send such a ref in objects.
            if (window._avatarMeshCache) {
                const liveRefs = new Set(objects.map(o => o.ref));
                for (const ref of Object.keys(window._avatarMeshCache)) {
                    if (!liveRefs.has(Number(ref))) {
                        const entry = window._avatarMeshCache[ref];
                        entry.object.traverse(n => {
                            if (n.isMesh) {
                                if (n.geometry) n.geometry.dispose();
                                const mats = Array.isArray(n.material) ? n.material : [n.material];
                                mats.forEach(m => { if (m) { if (m.map) m.map.dispose(); m.dispose(); } });
                            }
                        });
                        delete window._avatarMeshCache[ref];
                    }
                }
            }

            const shown = Object.keys(sceneObjs).length;
            if (!window.rswQuietReload) notify(t('notify_scene_loaded', { n: shown }) + (totalAvailable > shown ? t('notify_scene_of', { total: totalAvailable }) : ''));
            updateInventoryCount();

            // Update the selection if there was one
            if (selectedRefs.size || (selectedRef && sceneObjs[selectedRef])) {
                highlightSelected(selectedRef);
            }
            loadParticles();
            refreshEditBillboards();
        }

        function highlightSelected(ref) {
            const selSet = new Set(selectedRefs);
            if (ref) selSet.add(ref);
            for (const [r, mesh] of Object.entries(sceneObjs)) {
                // FIX: imported 3D avatars (importAvatarIntoScene)
                const isSelected = selSet.has(parseInt(r));
                const applyEmissive = (m) => {
                    if (!m || !m.material) return;
                    const mats = Array.isArray(m.material) ? m.material : [m.material];
                    mats.forEach(mat => {
                        if (!mat) return;
                        mat.emissive = new THREE.Color(isSelected ? 0xff6600 : 0);
                        mat.emissiveIntensity = isSelected ? 0.4 : 0;
                    });
                };
                if (mesh.isMesh) {
                    applyEmissive(mesh);
                } else if (typeof mesh.traverse === 'function') {
                    mesh.traverse(n => { if (n.isMesh) applyEmissive(n); });
                }
            }
            if (window._selBox) {
                scene.remove(window._selBox);
                window._selBox = null;
            }
            // Frames — only for the first 100 selected, otherwise selecting a whole map is slow.
            const boxRefs = [...selSet].filter(r => sceneObjs[r]).slice(0, 100);
            if (boxRefs.length) {
                const group = new THREE.Group();
                boxRefs.forEach(r => group.add(new THREE.BoxHelper(sceneObjs[r], 0xff6600)));
                scene.add(group);
                window._selBox = group;
            }
        }

        // ============ PLAY MODE (PHYSICS + CHARACTER) ============
        let isPlaying = false;
        let prevFogFar = null; // scene.fog.far at the moment Play starts — restored in stopPlay()
        let physicsWorld = null;
        let physicsBodies = {};   // ref -> CANNON.Body
        let playSnapshot = {};    // ref -> THREE.Matrix4 before launch
        let playOnlyRefs = new Set(); // refs of meshes loaded only for Play
        // The position of every object loaded (in Play) — independently of
        let loadedObjPos = {}; // ref -> {x,y,z}
        // Previously part.Size for an ORDINARY (non-GUI) BasePart in Lua scripts
        // was read FROM NOWHERE and was always nil — .Size wasn't a
        // special case in the bridge at all (unlike Position/CFrame), and the general
        // "junk drawer" of properties (luaGenericPropsByRef) is filled only by
        // WRITES, never from the file data. Any script like
        // "part.Size.Z" on a part it never touched itself failed
        // with an error (in MenuCamera.lua this stopped enableSongCamera
        // BEFORE the camera.CFrame = ... line — the song camera was never
        // moved at all). See __get_size below.
        let loadedObjSize = {}; // ref -> {x,y,z}
        let charPushX = 0, charPushZ = 0, charPushT = 0;
        let charBody = null;
        let charMesh = null; // cube for the third-person view, see toggleThirdPerson

        function updateCharMeshVisibility() {
            if (charMesh) charMesh.visible = isPlaying && thirdPerson;
        }
        let jumpQueued = false;
        let canJump = false;
        let prevCameraState = null;
        const GRAVITY_STUDS = -196.2; // workspace.Gravity in real Roblox
        // Real Roblox R15 dimensions — taken from content/avatar/characterR15.rbxm:
        // HumanoidRootPart 2x2x1, Humanoid.HipHeight 1.35 (the feet are 2.35 below the HRP center),
        // the top of the head is 2.65 above the HRP center => height 5.0 studs, torso width 2.0.
        // Eyes (the center of the head) — at 4.5 above the ground.
        const R15_HEIGHT = 5.0;
        const R15_EYE_ABOVE_GROUND = 4.5;
        const R15_HRP_ABOVE_GROUND = 2.35;   // HipHeight 1.35 + half the HRP height (1.0): the HRP center in real Roblox
        const CHAR_RADIUS = 1.0;      // half the R15 width (2 studs); the collider is a sphere, its center at CHAR_RADIUS above the ground
        // (was 2.2 — with a standard Roblox character ~2 studs wide
        const CHAR_SPEED = 16;        // studs/sec — the default Humanoid.WalkSpeed
        // The real WalkSpeed/JumpPower of the virtual Humanoid (see
        // bootstrapClientPlayer) — the map can change them (for example,
        // MenuCamera.lua sets WalkSpeed=0 during the song camera); previously the
        // player had no Humanoid at all, and such calls were
        // no-ops — the player kept walking while the scripted camera ran.
        let charWalkSpeed = CHAR_SPEED;
        const STEP_HEIGHT = 3.2;      // studs — a low curb is stepped over automatically
        const JUMP_VELOCITY = 50;     // Humanoid.JumpPower (as scripts see it)
        // In Roblox JumpPower 50 == JumpHeight 7.2; a plain v=50 at g=196.2 gives only 6.37,
        // so we take the real initial velocity from the height: v = sqrt(2*g*7.2) ≈ 53.15.
        const JUMP_POWER_TO_VELOCITY = Math.sqrt(2 * -GRAVITY_STUDS * 7.2) / 50;
        let charJumpPower = JUMP_VELOCITY;
        const EYE_HEIGHT = R15_EYE_ABOVE_GROUND - CHAR_RADIUS; // from the collider sphere's center to the eyes
        // We don't compute physics for the whole loaded scene (at Quality=High this
        function maxStreamedBodies() { return qualitySettings.playBodies; }
        function maxVisualBodies() { return qualitySettings.visualBodies || qualitySettings.playBodies; }
        // Previously the geometry for physics was requested ONCE at start
        let lastStreamPos = { x: null, y: null, z: null };
        let streamInFlight = false;
        let fallingSinceMs = null; // when the character started falling with no support under its feet
        const STREAM_REFRESH_DIST = 20;   // studs have shifted — time to load more
        const STREAM_REFRESH_MS = 600;    // no more often than this, even when standing still
        const STREAM_PRUNE_DIST = 5000;    // the general "far" limit (fog/initial view) — NOT the load radius, see qualitySettings.loadRadius
        const UNLOAD_MARGIN = 150;   // studs beyond loadRadius — hysteresis so that an object
        // right at the load/unload boundary doesn't blink every refresh cycle
        // Radius of the object's bounding sphere: distances for streaming/culling are computed to the NEAREST edge,
        // otherwise long walls (the center far away, one end nearby) disappear and lose physics.
        function objRadiusOfRef(ref) {
            const sz = loadedObjSize[ref];
            return sz ? 0.5 * Math.hypot(sz.x || 0, sz.y || 0, sz.z || 0) : 0;
        }
        function playRenderCutoff() {
            const loadMargin = 100;
            const visualRadius = qualitySettings.visualRadius || qualitySettings.loadRadius || 350;
            return Math.min(qualitySettings.renderDistance, STREAM_PRUNE_DIST * 0.6, visualRadius - loadMargin);
        }

        function togglePlay() {
            if (isPlaying) stopPlay(); else startPlay();
        }

        // The system «Back» button (Android: MainActivity.kt calls window.__handleBack()). It used to close the
        // app right away. Now it closes the topmost UI layer and returns true; if there's nothing to close — false, and
        // the app itself asks to press «Back» once more to exit.
        window.__handleBack = function () {
            try {
                const cl = document.body.classList;
                const gate = document.getElementById('rbxm-gate');
                if (gate) { gate.querySelector('[data-cancel]').click(); return true; }              // script confirmation
                const ov = document.getElementById('modal-overlay');
                if (ov && ov.classList.contains('show')) { closeModal(); return true; }            // dialogs (Add, Toolbox, Experience…)
                if (document.getElementById('file-menu')) { closeFileMenu(); return true; }        // the «File» menu
                if (_startVisible() && document.querySelector('#tree-scroll')?.children.length) { hideStartScreen(); return true; }
                if (isPlaying) { stopPlay(); return true; }                                          // Play → editor
                if (cl.contains('m-menu-open')) { cl.remove('m-menu-open'); return true; }          // the expanded ☰
                if (cl.contains('m-out-open')) { cl.remove('m-out-open'); return true; }            // the floating Output
                if (MUI.on && MUI.mode === 'panels') { muiSetMode('scene'); return true; }          // «Panels» → «Scene»
                if (selectedRef !== null && selectedRef !== undefined) { deselect(); return true; }            // clear the selection
            } catch (e) { console.warn('back: ' + e); }
            return false;
        };

        // The spawn used to be looked up among meshes already loaded in the editor —
        async function findSpawnPoint() {
            const r = await api('GET', '/api/spawn?team=auto');
            if (r && r.ok) {
                return { x: r.x, y: r.y + CHAR_RADIUS + 1, z: r.z };
            }
            notify(t('notify_spawn_not_found'), 'warn');
            return { x: target.x, y: target.y + 10, z: target.z };
        }

        // Geometry/material caches for meshes that Play loads on
        let playGeoCache = {}, playMatCache = {};

        // The last CFrame that a SCRIPT set on a part (PivotTo/CFrame/Position/tween). Streaming unloads and
        // rebuilds parts from the map's original data — without this a moved boss «rolled back» to its old
        // place, and culling distances were computed from the original point and not the current one.
        let luaPartXform = {};   // ref -> {p:[x,y,z], q:[x,y,z,w]}
        function objPosFor(o) {
            const t = luaPartXform[o.ref];
            return t ? { x: t.p[0], y: t.p[1], z: t.p[2] } : { x: o.px, y: o.py, z: o.pz };
        }
        function applyMovedXform(ref, mesh) {
            const t = luaPartXform[ref];
            if (!t || !mesh) return;
            const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), s0 = new THREE.Vector3();
            mesh.matrix.decompose(p0, q0, s0);
            mesh.matrix.compose(new THREE.Vector3(t.p[0], t.p[1], t.p[2]), new THREE.Quaternion(t.q[0], t.q[1], t.q[2], t.q[3]), s0);
        }
        // Map part data (/api/scene responses) by ref — needed so that Instance:Clone() of a part from the file
        // gets a mesh and physics (see luaRealizeClonedParts): a virtual clone has no geometry of its own.
        let playObjData = {};
        function addPhysicsBodyForObj(o) {
            playObjData[o.ref] = o;
            _chunkNoteLoad(o);
            if (o.source_ref !== undefined && _chunkTaken.has(o.source_ref)) return;
            if (physicsBodies[o.ref]) return; // already physically represented
            let mesh = sceneObjs[o.ref];
            if (!mesh) {
                // This object wasn't in the editor's current view —
                // load it specifically for physics and add it to the scene.
                mesh = buildMeshFromObj(o, playGeoCache, playMatCache);
                if (!(o.ref in playSnapshot)) playSnapshot[o.ref] = mesh.matrix.clone();   // snapshot — the ORIGINAL position
                applyMovedXform(o.ref, mesh);
                scene.add(mesh);
                sceneObjs[o.ref] = mesh;
                playOnlyRefs.add(o.ref);
            }
            if (!(o.ref in playSnapshot)) {
                playSnapshot[o.ref] = mesh.matrix.clone();
            }
            loadedObjPos[o.ref] = objPosFor(o);
            loadedObjSize[o.ref] = { x: o.sx, y: o.sy, z: o.sz };

            const pos = new THREE.Vector3();
            const quat = new THREE.Quaternion();
            mesh.matrix.decompose(pos, quat, new THREE.Vector3());

            const shape = buildCannonShape(mesh);
            if (!shape) return;

            const canCollide = mesh.userData.cancollideFlag !== false;

            // By default all loaded geometry is static (mass=0),
            const body = new CANNON.Body({
                mass: 0,
                shape: shape,
                position: new CANNON.Vec3(pos.x, pos.y, pos.z),
                quaternion: new CANNON.Quaternion(quat.x, quat.y, quat.z, quat.w),
                allowSleep: true,
            });

            if (!canCollide) {
                body.collisionFilterGroup = 2;
                body.collisionFilterMask = 0;
                body.__noCollide = true;
            } else {
                if (luaPartGroup[o.ref]) body.__rbxGroup = luaPartGroup[o.ref];
                luaApplyGroup(body);
            }

            applyUnionTrimesh(body, mesh);
            physicsWorld.addBody(body);
            physicsBodies[o.ref] = body;
            body.__ref = o.ref; // for the Touched event (see beginContact below) — otherwise
            // from the cannon.js contact callback you can't tell which game
            // object the colliding body belongs to.
        }

        // Mesh only, without a CANNON.Body — for objects that are visible but until
        function addVisualMeshForObj(o) {
            playObjData[o.ref] = o;
            _chunkNoteLoad(o);
            if (o.source_ref !== undefined && _chunkTaken.has(o.source_ref)) return;
            if (sceneObjs[o.ref]) {
                loadedObjPos[o.ref] = objPosFor(o);
                loadedObjSize[o.ref] = { x: o.sx, y: o.sy, z: o.sz };
                return; // already loaded (visually or physically) — no need to touch it
            }
            const mesh = buildMeshFromObj(o, playGeoCache, playMatCache);
            if (!(o.ref in playSnapshot)) {
                playSnapshot[o.ref] = mesh.matrix.clone();
            }
            applyMovedXform(o.ref, mesh);
            scene.add(mesh);
            sceneObjs[o.ref] = mesh;
            playOnlyRefs.add(o.ref);
            loadedObjPos[o.ref] = objPosFor(o);
            loadedObjSize[o.ref] = { x: o.sx, y: o.sy, z: o.sz };
        }

        // Demotion from physics to a purely visual mesh:
        function demoteToVisualOnly(ref) {
            const body = physicsBodies[ref];
            // The player's body (also physicsBodies[HumanoidRootPart]) must not be unloaded:
            // previously, when loading geometry it flew out of the physics world, and the character
            // couldn't move (there's speed, the position stands still).
            if (body && body === charBody) return;
            if (body) {
                physicsWorld.removeBody(body);
                delete physicsBodies[ref];
            }
        }

        // Removes the physics body (if there was one) and, if the mesh was loaded
        function removePhysicsBodyForRef(ref) {
            const body = physicsBodies[ref];
            if (body && body === charBody) return;
            if (body) {
                physicsWorld.removeBody(body);
                delete physicsBodies[ref];
            }
            delete loadedObjPos[ref];
            delete loadedObjSize[ref];
            if (playOnlyRefs.has(ref)) {
                const mesh = sceneObjs[ref];
                if (mesh) {
                    scene.remove(mesh);
                }
                delete sceneObjs[ref];
                delete playSnapshot[ref];
                playOnlyRefs.delete(ref);
            } else {
                // The object was in the scene even before Play (loaded by the editor,
                const mesh = sceneObjs[ref];
                if (mesh) mesh.visible = false;
            }
        }

        // Loads geometry around the character's position, unloads what
        async function refreshStreamedGeometry() {
            if (!isPlaying || !charBody || streamInFlight) return;
            const cx = charBody.position.x, cy = charBody.position.y, cz = charBody.position.z;
            streamInFlight = true;
            try {
                const loadRadius = Math.min(qualitySettings.loadRadius || 350, PHYS_STATIC_RADIUS);     // physics — up to this distance (beyond it static geometry isn't needed by the character)
                const visualRadius = qualitySettings.visualRadius || 2000; // rendering — up to this (without physics)
                const visualCap = maxVisualBodies(); // emergency ceiling on the count, see the presets
                const sceneResp = await api('POST', '/api/scene', {
                    cx: Math.round(cx), cy: Math.round(cy), cz: Math.round(cz),
                    load_radius: visualRadius,
                    limit: visualCap, chunk: true
                });
                if (!isPlaying || !sceneResp || !sceneResp.ok) return; // Play could have been stopped while the request was in flight

                // The server sorts the response adjusting for the object's size
                const physicsCap = maxStreamedBodies();
                for (const o of sceneResp.objects) { if (o.nw) playObjData[o.ref] = o; }
                sceneResp.objects = sceneResp.objects.filter(o => !o.nw);   // ServerStorage templates: the data is saved, no mesh/physics
                const withDist = sceneResp.objects.map(o => { const op = objPosFor(o); return [o, Math.max(0, Math.hypot(op.x - cx, op.y - cy, op.z - cz) - 0.5 * Math.hypot(o.sx || 0, o.sy || 0, o.sz || 0))]; });
                withDist.sort((a, b) => a[1] - b[1]);

                const nearRefs = new Set();
                let physicsAssigned = 0;
                for (let i = 0; i < withDist.length; i++) {
                    const [o, d] = withDist[i];
                    if (physicsAssigned < physicsCap && d <= loadRadius) {
                        nearRefs.add(o.ref);
                        physicsAssigned++;
                        addPhysicsBodyForObj(o);
                    } else {
                        // Visible, but physically still far away (or the budget
                        addVisualMeshForObj(o);
                    }
                }
                // The object used to be among the nearest physicsCap, and now
                for (const refStr of Object.keys(physicsBodies)) {
                    if (!nearRefs.has(parseInt(refStr)) && luaCloneOrigin[refStr] === undefined) {
                        demoteToVisualOnly(parseInt(refStr));
                    }
                }

                // Full unload (both physics and mesh) — with a margin
                const unloadDist = visualRadius + UNLOAD_MARGIN;
                for (const ref of Array.from(playOnlyRefs)) {
                    const p = loadedObjPos[ref];
                    if (!p || luaCloneOrigin[ref] !== undefined) continue;
                    const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz) - objRadiusOfRef(ref);
                    if (d > unloadDist) {
                        removePhysicsBodyForRef(ref);
                    }
                }

                // The body physically holds the floor/walls in place and beyond this
                const renderCutoff = playRenderCutoff();
                for (const ref of Object.keys(loadedObjPos)) {
                    const mesh = sceneObjs[ref];
                    if (!mesh) continue;
                    const p = loadedObjPos[ref];
                    const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz) - objRadiusOfRef(ref);
                    mesh.visible = d <= renderCutoff;
                }
            } finally {
                streamInFlight = false;
            }
        }

        // Clones (rooms from ROOMS 2-20, enemies, elevators…) aren't touched by server streaming: it has no data to recreate the body
        // (luaCloneOrigin). So their static bodies used to stay in the physics world FOREVER, outside the playBodies budget:
        // after ~10 opened doors the world had 2–4 thousand bodies, the cannon step (it walks ALL the world's bodies: clearForces, internalStep,
        // sleepTick…) grew from 2.5 to ~50 ms, and FPS dropped from 60 to ~9. Here clones get the same budget and radius as
        // ordinary map parts: the world keeps playBodies of the nearest static bodies within loadRadius, the rest are
        // taken out of the world. The body object stays in physicsBodies — Lua still moves it (PivotTo writes to body.position),
        // and when it comes near the body returns to the world. Moving (DYNAMIC/KINEMATIC) bodies are not touched.
        const CLONE_PHYS_RADIUS = 100;
        const PHYS_STATIC_RADIUS = 140;   // static map bodies are in the world only within this radius of the character: the cannon step grows with the number of bodies
        let _cloneStreamT = 0, _cloneStreamForce = true, _cloneStreamPos = { x: NaN, y: 0, z: 0 };
        function streamCloneBodies() {
            if (!isPlaying || !charBody || !physicsWorld) return;
            const now = performance.now();
            const cx = charBody.position.x, cy = charBody.position.y, cz = charBody.position.z;
            const moved = Math.hypot(cx - _cloneStreamPos.x, cy - _cloneStreamPos.y, cz - _cloneStreamPos.z);   // NaN at the start → not «less»
            if (!_cloneStreamForce && !(moved >= 12) && now - _cloneStreamT < 500) return;
            if (!_cloneStreamForce && now - _cloneStreamT < 150) return;
            _cloneStreamForce = false; _cloneStreamT = now; _cloneStreamPos = { x: cx, y: cy, z: cz };
            const R = Math.min(qualitySettings.loadRadius || 350, CLONE_PHYS_RADIUS), cap = Math.max(1, maxStreamedBodies());   // clones (rooms) need physics only nearby
            const STATIC = CANNON.Body.STATIC;
            const items = [];
            for (const k in luaCloneOrigin) {
                const b = physicsBodies[k];
                if (!b || b === charBody || b.type !== STATIC) continue;
                items.push({ b, d: Math.hypot(b.position.x - cx, b.position.y - cy, b.position.z - cz) - objRadiusOfRef(k) });
            }
            if (!items.length) return;
            items.sort((a, c) => a.d - c.d);
            let added = 0, removed = 0;
            for (let i = 0; i < items.length; i++) {
                const it = items[i], inWorld = it.b.world === physicsWorld;
                if (!inWorld && i < cap && it.d <= R) { physicsWorld.addBody(it.b); it.b.aabbNeedsUpdate = true; added++; }
                else if (inWorld && !(i < cap * 1.25 && it.d <= R + 40)) { physicsWorld.removeBody(it.b); removed++; }   // hysteresis: don't jerk at the boundary
            }
        }
        function maybeStreamGeometry() {
            // IMPORTANT: we check streamInFlight BEFORE the timer, not inside
            if (!isPlaying || !charBody || streamInFlight) return;
            const now = performance.now();
            const moved = lastStreamPos.x === null ? Infinity :
                Math.hypot(charBody.position.x - lastStreamPos.x,
                    charBody.position.y - lastStreamPos.y,
                    charBody.position.z - lastStreamPos.z);
            if (moved < STREAM_REFRESH_DIST && now - (lastStreamPos.time || 0) < STREAM_REFRESH_MS) return;
            lastStreamPos = { x: charBody.position.x, y: charBody.position.y, z: charBody.position.z, time: now };
            refreshStreamedGeometry();
        }

        // Explorer/Properties take a noticeable part of the screen width (by
        let _savedExplorerWidth = null;
        let _savedRightpanelWidth = null;
        let _savedBottomPanelStyle = null;
        let _outputDragInited = false;
        // Dragging Output by its header when it is "floating" (Play, see
        function initOutputDrag() {
            if (_outputDragInited) return;
            _outputDragInited = true;
            const header = document.getElementById('output-header');
            const panel = document.getElementById('bottom-panel');
            if (!header || !panel) return;
            let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
            function onDown(e) {
                if (!panel.classList.contains('output-floating')) return;
                // Don't drag if the tap landed on the buttons themselves
                if (e.target.closest('button, select')) return;
                dragging = true;
                const p = e.touches ? e.touches[0] : e;
                startX = p.clientX; startY = p.clientY;
                const r = panel.getBoundingClientRect();
                startLeft = r.left; startTop = r.top;
                e.preventDefault();
            }
            function onMove(e) {
                if (!dragging) return;
                const p = e.touches ? e.touches[0] : e;
                const dx = p.clientX - startX, dy = p.clientY - startY;
                const w = panel.offsetWidth, h = panel.offsetHeight;
                let nl = startLeft + dx, nt = startTop + dy;
                // Don't let it be dragged entirely off the screen — otherwise
                nl = Math.max(-w + 40, Math.min(window.innerWidth - 40, nl));
                nt = Math.max(0, Math.min(window.innerHeight - 40, nt));
                panel.style.left = nl + 'px';
                panel.style.top = nt + 'px';
            }
            function onUp() { dragging = false; }
            header.addEventListener('mousedown', onDown);
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
            header.addEventListener('touchstart', onDown, { passive: false });
            document.addEventListener('touchmove', onMove, { passive: true });
            document.addEventListener('touchend', onUp);
        }

        function setEditorPanelsCollapsedForPlay(collapsed) {
            const explorerEl = document.getElementById('explorer');
            const rightpanelEl = document.getElementById('rightpanel');
            const bottomPanelEl = document.getElementById('bottom-panel');
            const toolbarTopEl = document.getElementById('toolbar-top');
            const viewportEl = document.getElementById('viewport');
            const playStopFab = document.getElementById('play-stop-fab');
            const resizer1 = document.getElementById('resizer-1') || document.querySelector('#explorer + .resizer');
            const resizer2 = document.getElementById('resizer-2');
            const resizerH = document.getElementById('resizer-h');
            if (!explorerEl || !rightpanelEl) return;
            // Panels used to hide COMPLETELY (display:none) — the viewport
            const FLOAT_WIDTH = '360px';
            const FLOAT_HEIGHT = '200px';
            const COLLAPSED_WIDTH = '42px';
            if (collapsed) {
                _savedExplorerWidth = explorerEl.style.width || getComputedStyle(explorerEl).width;
                _savedRightpanelWidth = rightpanelEl.style.width || getComputedStyle(rightpanelEl).width;
                explorerEl.style.width = COLLAPSED_WIDTH;
                explorerEl.style.minWidth = COLLAPSED_WIDTH;
                rightpanelEl.style.width = COLLAPSED_WIDTH;
                rightpanelEl.style.minWidth = COLLAPSED_WIDTH;
                if (resizer1) resizer1.style.display = 'none';
                if (resizer2) resizer2.style.display = 'none';
                if (bottomPanelEl) {
                    _savedBottomPanelStyle = bottomPanelEl.getAttribute('style') || '';
                    bottomPanelEl.style.position = 'fixed';
                    bottomPanelEl.style.left = '';
                    bottomPanelEl.style.right = '8px';
                    bottomPanelEl.style.bottom = '8px';
                    bottomPanelEl.style.top = '';
                    bottomPanelEl.style.width = FLOAT_WIDTH;
                    bottomPanelEl.style.height = FLOAT_HEIGHT;
                    bottomPanelEl.style.maxHeight = FLOAT_HEIGHT;
                    bottomPanelEl.style.zIndex = '50';
                    bottomPanelEl.style.boxShadow = '0 4px 18px rgba(0,0,0,.5)';
                    bottomPanelEl.style.borderRadius = '8px';
                    bottomPanelEl.classList.add('output-floating');
                    initOutputDrag();
                }
                if (resizerH) resizerH.style.display = 'none';
                // The top toolbar (New/Open/Save/Add/Delete/...) in Play isn't
                if (toolbarTopEl) toolbarTopEl.style.display = 'none';
                if (playStopFab) playStopFab.classList.add('visible');
                if (viewportEl) viewportEl.classList.add('play-active');
            } else {
                explorerEl.style.minWidth = '';
                rightpanelEl.style.minWidth = '';
                if (_savedExplorerWidth) explorerEl.style.width = _savedExplorerWidth;
                if (_savedRightpanelWidth) rightpanelEl.style.width = _savedRightpanelWidth;
                if (resizer1) resizer1.style.display = '';
                if (resizer2) resizer2.style.display = '';
                if (bottomPanelEl) {
                    bottomPanelEl.classList.remove('output-floating');
                    bottomPanelEl.setAttribute('style', _savedBottomPanelStyle || '');
                }
                if (resizerH) resizerH.style.display = '';
                if (toolbarTopEl) toolbarTopEl.style.display = '';
                if (playStopFab) playStopFab.classList.remove('visible');
                if (viewportEl) viewportEl.classList.remove('play-active');
            }
            // renderer.setSize depends on the actual DOM sizes
            requestAnimationFrame(() => { if (typeof resize === 'function') resize(); });
        }

        // ============ PLAYER AVATAR IN PLAY ============
        // No Roblox cookie — the standard «noob» (drawn in code, no network).
        // With a cookie — the account's nickname (/api/roblox/me) and a 3D avatar
        // (/api/roblox/play-avatar, cached on disk) instead of a cube.
        // If the avatar faces backward — set PLAY_AVATAR_YAW_OFFSET = Math.PI;
        // if it stands above/below the ground — adjust PLAY_AVATAR_Y_OFFSET.
        const PLAY_AVATAR_YAW_OFFSET = 0;
        const PLAY_AVATAR_Y_OFFSET = R15_HEIGHT / 2 - CHAR_RADIUS; // feet on the ground (the sphere's center is at CHAR_RADIUS above it)
        let playerAccount = null; // {userId, name, displayName} or null (guest)
        const _playAvatarTemplates = {};

        function _applyPlayerAccountToLua() {
            if (!playerAccount || luaPlayerRef === -1 || !luaByRef[luaPlayerRef]) return;
            // The instance's internal name STAYS 'LocalPlayer': scripts use it to find Players.LocalPlayer (previously here
            // it was renamed to the nickname — and for everyone logged into an account LocalPlayer became nil). The nickname is returned by __get_name.
            const pr = virtualInstanceProps[luaPlayerRef] || (virtualInstanceProps[luaPlayerRef] = {});
            pr.UserId = playerAccount.userId;
            pr.DisplayName = playerAccount.displayName || playerAccount.name;
        }

        function _disposeObj(o) {
            if (o.userData && o.userData.shared) return; // the shared avatar template — don't touch
            o.children.slice().forEach(_disposeObj);
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
                (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
                    if (m.map) m.map.dispose();
                    m.dispose();
                });
            }
        }
        function _disposeCharMesh() {
            if (!charMesh) return;
            _clearOutfit(charMesh);
            _clearHeldTool(charMesh);
            scene.remove(charMesh);
            _disposeObj(charMesh);
            charMesh = null;
        }
        function _setCharBody(group, body) {
            const old = group.userData.body;
            if (old) { group.remove(old); _disposeObj(old); }
            group.userData.body = body;
            group.add(body);
        }

        // The classic R6 «noob» in studs (5 tall): yellow head and arms,
        // blue torso, green legs. The face is on -Z (the same way the character walks).
        function _buildNoobAvatar() {
            const g = new THREE.Group();
            const box = (w, h, d, color, x, y, z, basic, limb) => {
                const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
                    basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color }));
                m.position.set(x, y, z);
                if (limb) { m.userData.limb = limb; m.userData.baseColor = color; } // for the outfit's BodyColors
                g.add(m);
            };
            const Y = 0xF5CD30, B = 0x0D69AC, G = 0xA4BD47;
            box(1, 2, 1, G, -0.5, 1, 0, false, 'LeftLeg'); box(1, 2, 1, G, 0.5, 1, 0, false, 'RightLeg'); // legs
            box(2, 2, 1, B, 0, 3, 0, false, 'Torso');                                                    // torso
            box(1, 2, 1, Y, -1.5, 3, 0, false, 'LeftArm'); box(1, 2, 1, Y, 1.5, 3, 0, false, 'RightArm'); // arms
            box(2, 1, 1, Y, 0, 4.5, 0, false, 'Head');                                                   // head
            box(0.2, 0.3, 0.02, 0x000000, -0.4, 4.6, -0.51, true);         // eyes
            box(0.2, 0.3, 0.02, 0x000000, 0.4, 4.6, -0.51, true);
            box(0.9, 0.1, 0.02, 0x000000, 0, 4.25, -0.51, true);           // mouth
            return _fitToCharHeight(g);
        }

        // Centers the object and scales it to the R15 height (5 studs).
        function _fitToCharHeight(obj) {
            const box = new THREE.Box3().setFromObject(obj);
            const c = box.getCenter(new THREE.Vector3());
            const s = box.getSize(new THREE.Vector3());
            obj.position.sub(c);
            const inner = new THREE.Group();
            inner.add(obj);
            inner.scale.setScalar(R15_HEIGHT / Math.max(s.y, 1e-3));
            const outer = new THREE.Group();
            outer.add(inner);
            outer.rotation.y = PLAY_AVATAR_YAW_OFFSET;
            outer.position.y = PLAY_AVATAR_Y_OFFSET;
            return outer;
        }

        function _makeNameTag(text) {
            const c = document.createElement('canvas');
            c.width = 256; c.height = 64;
            const g = c.getContext('2d');
            g.font = 'bold 30px sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.8)';
            g.strokeText(text, 128, 32);
            g.fillStyle = '#fff';
            g.fillText(text, 128, 32);
            const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
            sp.scale.set(4, 1, 1);
            sp.position.y = R15_HEIGHT - CHAR_RADIUS + 0.9; // above the top of the head
            sp.renderOrder = 10;
            return sp;
        }

        // REAL avatar SIZE (as in Roblox). Previously every avatar was stretched so that its WHOLE bbox (with the hat,
        // hairstyle, wings) became 5 studs — so avatars with tall accessories had a shrunken body, and «bare» ones an inflated one,
        // and sizes/«hitboxes» differed for everyone. Now ONE scale is taken per OBJ unit, not per a particular avatar's height:
        // the order of magnitude is determined from the bbox height (R15 with accessories = ~4.2–9 studs): studs, meters (1 stud = 0.28 m) or
        // powers of ten of those. Feet are placed exactly on the ground (bbox bottom), X/Z — the bbox center.
        // If the units couldn't be determined — the old normalization by height (_fitToCharHeight).
        const _AVATAR_UNIT_CANDIDATES = [1, 1 / 0.28, 10, 10 / 0.28, 100, 100 / 0.28, 0.1, 0.01]; // the «OBJ units → studs» multiplier
        function _fitAvatarRealSize(obj) {
            const box = new THREE.Box3().setFromObject(obj);
            const size = box.getSize(new THREE.Vector3());
            let scale = null;
            for (const k of _AVATAR_UNIT_CANDIDATES) {
                const h = size.y * k;
                if (h >= 4.2 && h <= 9) { scale = k; break; }   // the ranges of different k don't overlap
            }
            if (scale === null) {
                logLuaOutput('info', 'Avatar: OBJ units not determined (bbox ' + size.x.toFixed(3) + ' x ' + size.y.toFixed(3) + ' x ' + size.z.toFixed(3) + ') — scaling to the character height (normal for avatars with tall accessories)');
                return _fitToCharHeight(obj);
            }
            const c = box.getCenter(new THREE.Vector3());
            obj.position.set(-c.x, -box.min.y, -c.z);            // feet at y=0, X/Z — at the center
            const inner = new THREE.Group();
            inner.add(obj);
            inner.scale.setScalar(scale);
            const outer = new THREE.Group();
            outer.add(inner);
            outer.rotation.y = PLAY_AVATAR_YAW_OFFSET;
            outer.position.y = -CHAR_RADIUS;                      // the collider sphere's center at CHAR_RADIUS above the ground
            logLuaOutput('info', 'Avatar: bbox ' + size.y.toFixed(3) + ' units × ' + scale.toFixed(3) + ' = ' + (size.y * scale).toFixed(2) + ' studs (real size)');
            return outer;
        }

        // OBJ+MTL → THREE object (the same Roblox-format fixes as in importAvatarIntoScene)
        async function _buildPlayAvatarFromAssets(data) {
            await ensureObjMtlLoaders();
            const fixedObjText = data.obj_text.replace(
                /^v(\s+-?[\d.eE+-]+\s+-?[\d.eE+-]+\s+-?[\d.eE+-]+)(?:\s+-?[\d.eE+-]+)*\s*$/gm,
                'v$1'
            );
            const texByName = {};
            (data.textures || []).forEach(x => { texByName[x.name] = x.data_url; });
            const manager = new THREE.LoadingManager();
            manager.setURLModifier((url) => texByName[url.split('/').pop()] || url);
            const mtlLoader = new THREE.MTLLoader(manager);
            mtlLoader.setMaterialOptions({ invertTrProperty: true });
            const materials = mtlLoader.parse(data.mtl_text, '');
            materials.preload();
            for (const key in materials.materials) {
                const m = materials.materials[key];
                m.side = THREE.DoubleSide;
                m.transparent = false; m.opacity = 1; m.alphaTest = 0;
                _fixAvatarNormalMap(m);
                m.needsUpdate = true;
            }
            const objLoader = new THREE.OBJLoader(manager);
            objLoader.setMaterials(materials);
            const object = objLoader.parse(fixedObjText);
            let verts = 0;
            object.traverse(n => {
                if (!n.isMesh) return;
                if (n.geometry) { n.geometry.computeVertexNormals(); if (n.geometry.attributes.position) verts += n.geometry.attributes.position.count; }
                (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => {
                    if (m && m.map) {
                        m.map.encoding = THREE.sRGBEncoding;
                        m.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
                        m.map.needsUpdate = true;
                    }
                });
            });
            if (!verts) throw new Error('empty avatar geometry');
            const fitted = _fitAvatarRealSize(object);
            fitted.userData.shared = true; // the template is shared by all Play sessions — don't dispose it
            return fitted;
        }

        // AVATAR GRAININESS FIX: Roblox puts a NORMAL map into `map_Bump` (bluish, mean ~128,128,245),
        // while MTLLoader (three r128) loads it as bumpMap — a height map. Derivatives of the normal map's
        // brightness give a noisy «relief» with flickering highlights. We move it to normalMap.
        function _fixAvatarNormalMap(m) {
            if (!m || !m.bumpMap) return;
            m.normalMap = m.bumpMap;
            m.normalMap.encoding = THREE.LinearEncoding;
            m.normalMap.anisotropy = renderer.capabilities.getMaxAnisotropy();
            m.normalMap.needsUpdate = true;
            m.bumpMap = null;
            m.bumpScale = 1;
            if (m.normalScale) m.normalScale.set(1, 1);
            m.needsUpdate = true;
        }

        function _loadPlayAvatarTemplate(userId) {
            if (_playAvatarTemplates[userId]) return _playAvatarTemplates[userId];
            const p = (async () => {
                let r = await api('GET', '/api/roblox/play-avatar?userId=' + userId);
                if (!r || !r.ok) throw new Error((r && (r.message || r.error)) || 'play-avatar');
                if (!r.cached) try {
                    let bundleUrl = null;
                    for (let i = 0; i < 45 && isPlaying; i++) { // Roblox generates the model asynchronously
                        const st = await api('GET', '/api/roblox/avatar3d/status?userId=' + userId);
                        if (!st || !st.ok) throw new Error((st && (st.message || st.error)) || 'status');
                        if (st.ready) { bundleUrl = st.bundleUrl; break; }
                        if (st.state === 'Error') throw new Error('Roblox: generation error');
                        await new Promise(res => setTimeout(res, 1500));
                    }
                    if (!bundleUrl) throw new Error('generation timeout');
                    r = await api('GET', '/api/roblox/play-avatar?userId=' + userId + '&bundleUrl=' + encodeURIComponent(bundleUrl));
                    if (!r || !r.ok) throw new Error((r && (r.message || r.error)) || 'play-avatar');
                } catch (e) {
                    // Refresh failed (no network, no cookie, Roblox isn't responding) — an old downloaded avatar is better than a «noob»
                    const old = await api('GET', '/api/roblox/play-avatar?userId=' + userId + '&allowStale=1');
                    if (!old || !old.ok || !old.cached) throw e;
                    emuWarn('avatar:stale', 'Avatar: failed to refresh (' + _errText(e) + ') — using the saved copy');
                    r = old;
                }
                return _buildPlayAvatarFromAssets(r);
            })();
            _playAvatarTemplates[userId] = p;
            p.catch(() => { delete _playAvatarTemplates[userId]; });
            return p;
        }

