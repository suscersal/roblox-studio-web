        // ===== The standard Roblox hotbar (CoreGui Backpack) + Tool.Activated =====
        const _coreGuiOff = {};
        let _hotbarEl = null, _hotbarLast = 0, _hotbarSig = '';
        function _toolsOf(parentRef) {
            return (luaChildrenByRef[parentRef] || []).filter(r => luaByRef[r] && luaByRef[r].cls === 'Tool');
        }
        function _backpackRef() {
            for (const k in luaByRef) if (luaByRef[k] && luaByRef[k].cls === 'Backpack') return Number(k);
            return -1;
        }
        function _toggleTool(ref) {
            const bp = _backpackRef();
            if (bp === -1 || luaCharacterRef === -1) return;
            const equipped = luaParentByRef[ref] === luaCharacterRef;
            for (const t of _toolsOf(luaCharacterRef)) luaSetParent(t, bp);   // simultaneously — one Tool in hand
            if (!equipped) luaSetParent(ref, luaCharacterRef);
            _hotbarLast = 0;
        }
        function _updateDefaultHotbar() {
            const now = performance.now();
            if (now - _hotbarLast < 250) return;
            _hotbarLast = now;
            const bp = _backpackRef();
            const tools = (isPlaying && bp !== -1 && luaCharacterRef !== -1 && !_coreGuiOff.Backpack)
                ? _toolsOf(bp).concat(_toolsOf(luaCharacterRef)).sort((x, y) => x - y) : [];
            if (!_hotbarEl) {
                _hotbarEl = document.createElement('div');
                _hotbarEl.id = 'default-hotbar';
                _hotbarEl.style.cssText = 'position:absolute;left:50%;bottom:8px;transform:translateX(-50%);display:flex;gap:6px;z-index:60;pointer-events:auto;';
                const vp = document.getElementById('viewport'); if (!vp) return;
                vp.appendChild(_hotbarEl);
            }
            // The hotbar could end up outside the DOM (viewport rebuild on quality/size change) — put it back and redraw
            if (!_hotbarEl.isConnected) {
                const vp = document.getElementById('viewport'); if (!vp) return;
                vp.appendChild(_hotbarEl); _hotbarSig = '';
            }
            const sig = tools.map(t => t + ':' + (luaParentByRef[t] === luaCharacterRef ? 1 : 0) + ':' + luaByRef[t].name).join('|');
            if (sig === _hotbarSig && (_hotbarEl.childElementCount > 0 || !tools.length)) return;
            _hotbarSig = sig;
            _hotbarEl.innerHTML = '';
            tools.forEach((t, i) => {
                const b = document.createElement('div');
                const on = luaParentByRef[t] === luaCharacterRef;
                b.style.cssText = 'min-width:56px;height:56px;padding:2px 6px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;'
                    + 'background:' + (on ? 'rgba(255,255,255,.35)' : 'rgba(28,28,30,.75)') + ';border:2px solid ' + (on ? '#fff' : 'rgba(255,255,255,.3)') + ';border-radius:6px;color:#fff;font:12px sans-serif;user-select:none;cursor:pointer;text-align:center;';
                b.innerHTML = '<span style="opacity:.7;font-size:10px">' + (i + 1) + '</span><span>' + String(luaByRef[t].name).replace(/</g, '&lt;') + '</span>';
                const act = (e) => { e.preventDefault(); e.stopPropagation(); _toggleTool(t); };
                b.addEventListener('mousedown', act); b.addEventListener('touchstart', act, { passive: false });
                _hotbarEl.appendChild(b);
            });
            _hotbarEl.style.display = tools.length ? 'flex' : 'none';
        }
        window.addEventListener('keydown', (e) => {
            if (!isPlaying || _coreGuiOff.Backpack || e.repeat) return;
            const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            const m = /^Digit([1-9])$/.exec(e.code || ''); if (!m) return;
            const bp = _backpackRef(); if (bp === -1 || luaCharacterRef === -1) return;
            const list = _toolsOf(bp).concat(_toolsOf(luaCharacterRef)).sort((x, y) => x - y);
            const tool = list[Number(m[1]) - 1]; if (tool !== undefined) _toggleTool(tool);
        });
        // Tool.Activated / Deactivated: a click or tap on the scene (not the GUI) with an equipped Tool.Enabled ~= false
        let _activatedTool = null;
        let _toolTouch = null;   // {id, x, y} — a finger that may still turn out to be a tap on the scene (not a camera drag)
        function _toolForScenePointer(tg) {
            if (!isPlaying || luaCharacterRef === -1) return undefined;
            if (!tg || !tg.closest || !tg.closest('#viewport')) return undefined;
            if (tg.closest('#gui-overlay') && tg !== document.getElementById('gui-overlay')) return undefined;
            if (tg.closest('#default-hotbar') || tg.closest('#proximity-prompt') || tg.closest('.mobile-pad, #mobile-pad, #joy-zone, #joystick-zone')) return undefined;
            const tool = _toolsOf(luaCharacterRef)[0];
            if (tool === undefined) return undefined;
            if (luaGetGenericProp(tool, 'Enabled') === false) return undefined;
            return tool;
        }
        function _toolPointerDown(e) {   // mouse only
            if (_activatedTool !== null || e.button !== 0) return;
            if (performance.now() - _lastTouchEndT < 700) return;   // the mousedown emulated after a tap
            const tool = _toolForScenePointer(e.target);
            if (tool === undefined) return;
            _activatedTool = tool;
            fireLuaSignal(tool, 'Activated', []);
        }
        function _toolPointerUp() {
            if (_activatedTool === null) return;
            const t = _activatedTool; _activatedTool = null;
            fireLuaSignal(t, 'Deactivated', []);
        }
        document.addEventListener('mousedown', _toolPointerDown);
        document.addEventListener('mouseup', _toolPointerUp);
        // Touch: Activated fires on a TAP (the finger didn't move further than ~12px). This way a camera swipe doesn't «shoot» with the item,
        // and a second finger (a tap) works with the joystick held — each finger has its own id.
        document.addEventListener('touchstart', (e) => {
            if (!isPlaying || luaCharacterRef === -1 || _toolTouch) return;
            for (const t of e.changedTouches) {
                if (isJoyTouch(t)) continue;
                if (_toolForScenePointer(t.target) === undefined) continue;
                _toolTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
                break;
            }
        }, { passive: true });
        document.addEventListener('touchmove', (e) => {
            if (!_toolTouch) return;
            for (const t of e.changedTouches) {
                if (t.identifier === _toolTouch.id && Math.hypot(t.clientX - _toolTouch.x, t.clientY - _toolTouch.y) > 12) { _toolTouch = null; break; }
            }
        }, { passive: true });
        function _toolTouchEnd(e, ok) {
            if (!_toolTouch) return;
            for (const t of e.changedTouches) {
                if (t.identifier !== _toolTouch.id) continue;
                _toolTouch = null;
                if (!ok || !isPlaying || luaCharacterRef === -1 || _activatedTool !== null) return;
                const tool = _toolsOf(luaCharacterRef)[0];
                if (tool === undefined || luaGetGenericProp(tool, 'Enabled') === false) return;
                _activatedTool = tool;
                fireLuaSignal(tool, 'Activated', []);
                setTimeout(_toolPointerUp, 120);   // a tap = a short press: let the «press → release» animation finish
                return;
            }
        }
        document.addEventListener('touchend', (e) => _toolTouchEnd(e, true), { passive: true });
        document.addEventListener('touchcancel', (e) => _toolTouchEnd(e, false), { passive: true });

        let _activePromptRef = null;
        let _promptShownRef = null;      // a prompt for which PromptShown has already fired
        let _promptHeldRef = null;       // a prompt whose «button is held» right now
        let _promptTriggered = false;    // Triggered has already fired for the current hold
        let _ppsRefCache = null;
        // Style: from the file it comes as a number (1 = Custom), from a script — as an Enum name
        function _promptIsCustom(p) {
            const v = p && p.Style;
            return v === 1 || v === '1' || v === 'Custom' || (v && v.Name === 'Custom') || /Custom$/.test(String(v));
        }
        function _promptInputType() {
            const touch = (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
            return { __enum: ['ProximityPromptInputType', touch ? 'Touch' : 'Keyboard'] };
        }
        // Signals of ProximityPromptService itself (PromptShown/Hidden/Triggered/...): the service's ref appears only
        // after game:GetService("ProximityPromptService") — until then there is nobody to listen.
        function _ppsRef() {
            if (_ppsRefCache !== null && luaByRef[_ppsRefCache] && luaByRef[_ppsRefCache].cls === 'ProximityPromptService') return _ppsRefCache;
            for (const k in luaByRef) { if (luaByRef[k] && luaByRef[k].cls === 'ProximityPromptService') { _ppsRefCache = Number(k); return _ppsRefCache; } }
            return null;
        }
        const _PPS_EV = { Triggered: 'PromptTriggered', TriggerEnded: 'PromptTriggerEnded' };
        function _promptFire(ref, ev, extra) {
            // the signal on the prompt itself + a same-named one on the service (there the prompt is the first argument, Triggered is called PromptTriggered)
            fireLuaSignal(Number(ref), ev, extra || []);
            const pps = _ppsRef();
            if (pps !== null) fireLuaSignal(pps, _PPS_EV[ev] || ev, [{ __instanceRef: Number(ref) }].concat(extra || []));
        }
        function _promptHoldBegin(ref) {
            const p = _promptRegistry[ref];
            if (!p || _promptHeldRef === ref) return;
            _promptHeldRef = ref; _promptTriggered = false;
            _promptHoldStart = performance.now();
            _promptFire(ref, 'PromptButtonHoldBegan', [{ __instanceRef: luaPlayerRef }]);
            if (!(p.HoldDuration > 0)) _promptComplete(ref);
        }
        function _promptComplete(ref) {
            if (_promptTriggered) return;
            _promptTriggered = true;
            _promptFire(ref, 'Triggered', [{ __instanceRef: luaPlayerRef }]);
        }
        function _promptHoldEnd(ref) {
            if (_promptHeldRef === null || (ref !== undefined && _promptHeldRef !== ref)) return;
            const r = _promptHeldRef;
            _promptHeldRef = null; _promptHoldStart = null;
            _promptFire(r, 'PromptButtonHoldEnded', [{ __instanceRef: luaPlayerRef }]);
            if (_promptTriggered) _promptFire(r, 'TriggerEnded', [{ __instanceRef: luaPlayerRef }]);
            _promptTriggered = false;
            const ring = document.getElementById('proximity-prompt-ring');
            if (ring) ring.classList.remove('held');
            const fill = document.getElementById('proximity-prompt-fill');
            if (fill) fill.style.height = '0%';
        }
        window.__promptInput = function (ref, down) { if (down) _promptHoldBegin(ref); else _promptHoldEnd(ref); };
        function _promptSetShown(ref) {
            if (_promptShownRef === ref) return;
            const old = _promptShownRef;
            _promptShownRef = ref;
            if (old !== null) {
                if (_promptHeldRef === old) _promptHoldEnd(old);
                if (_promptIsCustom(_promptRegistry[old])) _promptFire(old, 'PromptHidden', []);
            }
            if (ref !== null && _promptIsCustom(_promptRegistry[ref])) _promptFire(ref, 'PromptShown', [_promptInputType()]);
        }
        function updateProximityPrompts() {
            _updateDefaultHotbar();
            const el = document.getElementById('proximity-prompt');
            if (!el) return;
            const refs = Object.keys(_promptRegistry);
            if (!charBody || !refs.length) { el.style.display = 'none'; _activePromptRef = null; _activePrompt = null; _promptSetShown(null); return; }
            let bestRef = null, best = null, bestDist = Infinity;
            for (const refStr of refs) {
                const p = _promptRegistry[refStr];
                if (!p.Enabled || p.parentRef === -1 || p.parentRef === undefined) continue;
                const wp = _promptWorldPos(p);
                if (!wp) continue;
                // distance — from the HumanoidRootPart of a real R15 (R15_HRP_ABOVE_GROUND above the ground), not from the collider sphere's center
                const d = Math.hypot(wp.x - charBody.position.x, wp.y - (charBody.position.y + (R15_HRP_ABOVE_GROUND - CHAR_RADIUS)), wp.z - charBody.position.z);
                if (d <= p.MaxActivationDistance && d < bestDist) { best = p; bestRef = refStr; bestDist = d; }
            }
            _activePromptRef = bestRef;
            _activePrompt = best;
            _promptSetShown(bestRef);   // Hidden for the old one / Shown for the new one (Custom only), reset the hold
            // Style=Custom: we do NOT draw the standard Roblox button — the map's script shows the prompt on PromptShown
            if (!best || _promptIsCustom(best)) { el.style.display = 'none'; }
            else {
                el.style.display = 'flex';
                document.getElementById('proximity-prompt-key').textContent = _promptKeyLabel(best);
                document.getElementById('proximity-prompt-action').textContent = best.ActionText || 'Interact';
                document.getElementById('proximity-prompt-object').textContent = best.ObjectText || '';
            }
            const fill = document.getElementById('proximity-prompt-fill');
            const heldP = _promptHeldRef !== null ? _promptRegistry[_promptHeldRef] : null;
            if (heldP && _promptHoldStart !== null && heldP.HoldDuration > 0) {
                const frac = Math.min(1, (performance.now() - _promptHoldStart) / (heldP.HoldDuration * 1000));
                if (fill) fill.style.height = (frac * 100) + '%';
                if (frac >= 1) _promptComplete(_promptHeldRef);
            } else if (fill) {
                fill.style.height = '0%';
            }
        }
        function _triggerActivePrompt() {
            if (_activePromptRef === null) return;
            _promptHoldBegin(_activePromptRef);
            if (!(_activePrompt && _activePrompt.HoldDuration > 0)) _promptHoldEnd(_activePromptRef);
        }
        function _promptKeyMatches(e, p) {
            let kc = p.KeyboardKeyCode;
            if (typeof kc === 'string') { const n = kc.replace(/^KeyCode\.?/, ''); return n.length === 1 ? e.key.toUpperCase() === n.toUpperCase() : e.code === n || e.key === n; }
            if (kc >= 97 && kc <= 122) kc -= 32;
            return e.keyCode === kc;
        }
        window.addEventListener('keydown', (e) => {
            if (!isPlaying || e.repeat || _activePromptRef === null || !_activePrompt) return;
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            if (_promptKeyMatches(e, _activePrompt)) { _promptHoldBegin(_activePromptRef); }
        });
        window.addEventListener('keyup', (e) => {
            if (_promptHeldRef === null) return;
            const p = _promptRegistry[_promptHeldRef];
            if (p && _promptKeyMatches(e, p)) _promptHoldEnd(_promptHeldRef);
        });
        window.addEventListener('load', () => {
            const ring = document.getElementById('proximity-prompt-ring');
            const onUp = () => _promptHoldEnd();
            if (ring) {
                const onDown = (e) => { e.preventDefault(); if (_activePrompt) _promptHoldBegin(_activePromptRef); };
                ring.addEventListener('touchstart', onDown, { passive: false });
                ring.addEventListener('mousedown', onDown);
            }
            // Custom: a tap/click on the prompt's BillboardGui (like ClickablePrompt in Roblox). Druns_PP elements have Active=false, i.e.
            // pointer-events:none — event.target doesn't get there, so we check whether the point falls into the billboard's rectangle.
            const _inRelated = (a, b) => {   // a is a descendant of b or b is a descendant of a (the Adornee may be a part inside a model with the prompt)
                for (let c = a, g = 0; c !== undefined && c !== -1 && g++ < 80; c = luaParentByRef[c]) if (c === b) return true;
                for (let c = b, g = 0; c !== undefined && c !== -1 && g++ < 80; c = luaParentByRef[c]) if (c === a) return true;
                return false;
            };
            document.addEventListener('pointerdown', (e) => {
                if (!isPlaying || _activePromptRef === null || !_activePrompt || !_promptIsCustom(_activePrompt) || _activePrompt.ClickablePrompt === false) return;
                if (_promptHeldRef !== null) return;
                const tg = e.target;
                if (!tg || !tg.closest || !tg.closest('#viewport')) return;
                if (tg.closest('#mobile-pad, #default-hotbar, #proximity-prompt, button')) return;
                if (tg.closest('#gui-overlay') && tg !== document.getElementById('gui-overlay')) return;   // a real GUI button of the map
                for (const ref in guiPropsByRef) {
                    const gp = guiPropsByRef[ref];
                    if (!gp || gp.cls !== 'BillboardGui' || gp.Enabled === false) continue;
                    const bel = guiDomByRef[ref];
                    if (!bel || !bel.isConnected || bel.style.display === 'none') continue;
                    const ad = gp.Adornee;
                    if (ad === undefined || ad === null || ad === -1 || !_inRelated(Number(ad), Number(_activePrompt.parentRef))) continue;
                    const r = bel.getBoundingClientRect();
                    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
                        _promptHoldBegin(_activePromptRef);
                        return;
                    }
                }
            }, true);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            window.addEventListener('touchend', onUp);
            window.addEventListener('mouseup', onUp);
        });

        // A long press on a custom prompt/GUI in Play selected text and opened the system menu — suppress it.
        document.addEventListener('selectstart', (e) => {
            const t = e.target && (e.target.nodeType === 1 ? e.target : e.target.parentElement);
            if (isPlaying && t && t.closest && t.closest('#viewport') && !t.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
        });
        document.addEventListener('contextmenu', (e) => {
            if (isPlaying && e.target && e.target.closest && e.target.closest('#viewport')) e.preventDefault();
        });

        // Enum.CameraType.Scriptable — real Roblox completely by it
        let cameraIsScriptable = false;

        // 0..1 — progress of the camera's smooth return to the character after
        // CameraType.Scriptable; null when it is the ordinary (instant) follow.
        let _camReturnToCharT = null;
        const CAM_RETURN_DURATION = 0.35; // seconds
        // The last CFrame a script set on the camera. While the camera is Scriptable,
        // we re-apply it every frame so that nothing else disturbs the view
        // (previously the camera inside the fridge stayed at an «editor» angle).
        let _scriptCam = null;
        function followCharacterCamera() {
            if (charBody && cameraIsScriptable) {
                if (_scriptCam) { camera.position.copy(_scriptCam.p); camera.quaternion.copy(_scriptCam.q); }
                return;
            }
            if (!charBody || cameraIsScriptable) return;
            const desiredX = charBody.position.x;
            const desiredY = charBody.position.y + EYE_HEIGHT;
            const desiredZ = charBody.position.z;
            if (_camReturnToCharT !== null) {
                _camReturnToCharT += (1 / 60) / CAM_RETURN_DURATION;
                if (_camReturnToCharT >= 1) {
                    _camReturnToCharT = null;
                    target.x = desiredX; target.y = desiredY; target.z = desiredZ;
                } else {
                    // ease-out — a fast start, a smooth approach to the target
                    const a = 1 - Math.pow(1 - _camReturnToCharT, 3);
                    target.x += (desiredX - target.x) * a * 0.3;
                    target.y += (desiredY - target.y) * a * 0.3;
                    target.z += (desiredZ - target.z) * a * 0.3;
                }
            } else {
                target.x = desiredX;
                target.y = desiredY;
                target.z = desiredZ;
            }
            if (charMesh) {
                _animateCharBody(charMesh);
                charMesh.position.set(charBody.position.x, charBody.position.y - (seatState ? SIT_DROP : 0), charBody.position.z);
                charMesh.rotation.y = seatState && seatState.ref !== -1 ? seatState.yaw : spherical.theta; // the cube is turned the same way the camera looks (when seated — by the seat)
            }
            updateBlobShadow();
            updateCamera();
        }

        // The avatar is one rigid mesh (no skeleton), so the run is faked: bounce twice per step cycle, a forward lean and a little
        // sway. It fades in/out smoothly with the speed, and only on the ground (not while jumping/falling/sitting).
        let _runPhase = 0, _runAmt = 0, _runLastT = 0;
        function _animateCharBody(group) {
            const body = group.userData && group.userData.body;
            if (!body) return;
            const now = performance.now();
            const dt = Math.min(0.1, _runLastT ? (now - _runLastT) / 1000 : 0);
            _runLastT = now;
            if (body.userData._baseY === undefined) body.userData._baseY = body.position.y;
            const v = charBody.velocity;
            const speed = Math.hypot(v.x, v.z);
            const target = (canJump && !seatState && speed > 1.5) ? Math.min(1, speed / 16) : 0;
            _runAmt += (target - _runAmt) * Math.min(1, dt * 10);
            if (_runAmt < 0.01) {
                _runAmt = 0;
                body.position.y = body.userData._baseY; body.rotation.x = 0; body.rotation.z = 0;
                return;
            }
            _runPhase += dt * (5 + speed * 0.45);
            body.position.y = body.userData._baseY + Math.abs(Math.sin(_runPhase)) * 0.2 * _runAmt;
            body.rotation.x = -0.13 * _runAmt;                      // forward is -Z: the top of the body leans toward it
            body.rotation.z = Math.sin(_runPhase) * 0.05 * _runAmt;
        }

        let _physLastT = 0, _physAcc = 0;
        let _syncP = null, _syncQ = null, _syncOne = null;   // created lazily: THREE is loaded later than the script
        const PHYS_BUDGET_MS = 30;
        let _physStepEma = 1;   // ms per one physicsWorld.step
        const PHYSICS_MAX_TICKS = 5;   // no more than 5 steps (1/12 s) per frame
        const PHYSICS_SUBSTEPS = 4; // split the step — cannon.js 0.6.2 has no CCD,
        // a fast-falling sphere can pass through a thin floor in one big step
        // ("I'm falling through"). A smaller step — a smaller displacement per step.
        const MAX_FALL_SPEED = 300; // studs/sec — a safety net in case of
        // acceleration to an unreal speed (for example, until the floor has loaded).

        // Touched/TouchEnded for parts with CanCollide=false (triggers): they have collisionFilterMask=0, so
        // cannon creates no contacts, while in Roblox such parts still receive Touched (if CanTouch).
        let touchingTriggers = new Set();
        // Touched/TouchEnded from ordinary body contacts. cannon.js 0.6 doesn't send beginContact, so
        // after a step we look at physicsWorld.contacts: a new pair -> Touched, a vanished pair -> TouchEnded.
        let touchContacts = new Map();   // "a|b" -> {a, b, frame}
        let touchFrame = 0;
        function updateContactTouches() {
            if (!physicsWorld) return;
            touchFrame++;
            const listened = (ref) => {
                const l1 = luaSignalsByKey[ref + '|Touched'], l2 = luaSignalsByKey[ref + '|TouchEnded'];
                return (l1 && l1.length) || (l2 && l2.length);
            };
            for (const c of physicsWorld.contacts) {
                const a = c.bi.__ref, b = c.bj.__ref;
                if (a === undefined || b === undefined || a === b) continue;
                const key = a < b ? a + '|' + b : b + '|' + a;
                const rec = touchContacts.get(key);
                if (rec) { rec.frame = touchFrame; continue; }
                if (!listened(a) && !listened(b)) continue;
                touchContacts.set(key, { a, b, frame: touchFrame });
                fireLuaSignal(a, 'Touched', [{ __instanceRef: b }]);
                fireLuaSignal(b, 'Touched', [{ __instanceRef: a }]);
            }
            for (const [key, rec] of touchContacts) {
                if (touchFrame - rec.frame > 3) {   // a small hysteresis so it doesn't flicker on contact jitter
                    touchContacts.delete(key);
                    fireLuaSignal(rec.a, 'TouchEnded', [{ __instanceRef: rec.b }]);
                    fireLuaSignal(rec.b, 'TouchEnded', [{ __instanceRef: rec.a }]);
                }
            }
        }
        function updateTouchTriggers() {
            if (!charBody || luaHumanoidRootPartRef === -1) return;
            const refs = new Set();
            for (const key of Object.keys(luaSignalsByKey)) {
                const bar = key.indexOf('|');
                const ev = key.slice(bar + 1);
                if ((ev === 'Touched' || ev === 'TouchEnded') && luaSignalsByKey[key] && luaSignalsByKey[key].length) refs.add(key.slice(0, bar));
            }
            const c = charBody.position, r = CHAR_RADIUS;
            for (const refStr of refs) {
                const body = physicsBodies[refStr];
                if (!body || body === charBody || body.collisionFilterMask !== 0 || !body.shapes.length) continue;
                const sh = body.shapes[0];
                let inside = false;
                if (sh instanceof CANNON.Box) {
                    const local = body.quaternion.inverse().vmult(new CANNON.Vec3(c.x - body.position.x, c.y - body.position.y, c.z - body.position.z));
                    const h = sh.halfExtents;
                    const dx = Math.max(Math.abs(local.x) - h.x, 0), dy = Math.max(Math.abs(local.y) - h.y, 0), dz = Math.max(Math.abs(local.z) - h.z, 0);
                    inside = dx * dx + dy * dy + dz * dz <= r * r;
                } else if (sh instanceof CANNON.Sphere) {
                    inside = Math.hypot(c.x - body.position.x, c.y - body.position.y, c.z - body.position.z) <= sh.radius + r;
                } else {
                    body.computeAABB();
                    const a = body.aabb;
                    inside = c.x >= a.lowerBound.x - r && c.x <= a.upperBound.x + r && c.y >= a.lowerBound.y - r && c.y <= a.upperBound.y + r && c.z >= a.lowerBound.z - r && c.z <= a.upperBound.z + r;
                }
                const was = touchingTriggers.has(refStr);
                if (inside && !was) {
                    touchingTriggers.add(refStr);
                    fireLuaSignal(Number(refStr), 'Touched', [{ __instanceRef: luaHumanoidRootPartRef }]);
                    fireLuaSignal(luaHumanoidRootPartRef, 'Touched', [{ __instanceRef: Number(refStr) }]);
                } else if (!inside && was) {
                    touchingTriggers.delete(refStr);
                    fireLuaSignal(Number(refStr), 'TouchEnded', [{ __instanceRef: luaHumanoidRootPartRef }]);
                    fireLuaSignal(luaHumanoidRootPartRef, 'TouchEnded', [{ __instanceRef: Number(refStr) }]);
                }
            }
        }

        // Globally friction=0 (so the character doesn't stick to walls), therefore free bodies (meat pieces in the fridge,
        // thrown-out shelves, any Anchored=false) once they start sliding on the floor NEVER stopped or fell asleep:
        // after opening the fridge 36 «Meat» moved at up to 20 studs/s, cannon.step grew ~6 times (FPS dropped).
        // For non-character dynamic bodies: speed damping (like floor friction) and a faster sleep.
        let _bodyTuneTick = 0;
        function _tuneLooseBodies() {
            if ((_bodyTuneTick++ % 20) !== 0 || typeof CANNON === 'undefined') return;
            for (const b of physicsWorld.bodies) {
                if (b._tuned || b === charBody || b.type !== CANNON.Body.DYNAMIC) continue;
                b._tuned = true;
                b.linearDamping = 0.6;
                b.angularDamping = 0.6;
                b.sleepSpeedLimit = 0.5;
                b.sleepTimeLimit = 0.4;
            }
        }
        function stepPhysics() {
            if (!isPlaying || !physicsWorld) return;
            _tuneLooseBodies();
            // Physics runs in REAL time, as in Roblox (WalkSpeed 16 studs/s — exactly per second, not
            // «per frame»): an accumulator + a fixed 1/60 step. Previously exactly one step was made per frame,
            // and at 7 FPS the world ran ~8 times slower. No more than PHYSICS_MAX_TICKS steps per frame, otherwise on
            // a weak phone every heavy frame would spawn an even heavier one (a spiral).
            const nowT = performance.now();
            const dtReal = _physLastT ? (nowT - _physLastT) / 1000 : 1 / 60;
            _physLastT = nowT;
            _physAcc = Math.min(_physAcc + dtReal, PHYSICS_MAX_TICKS / 60);
            // Physics budget per frame: a cannon world step on a phone with a thousand bodies costs ~10 ms, and 5 ticks × 4 substeps = 20 steps
            // gave 190 ms/frame and a spiral (a slow frame -> more ticks -> even slower). We measure the step cost (EMA) and
            // pick substeps (not fewer than 2 — no CCD) and the number of ticks so as to fit into PHYS_BUDGET_MS; the rest is time slowdown.
            const subN = Math.max(2, Math.min(PHYSICS_SUBSTEPS, Math.floor(PHYS_BUDGET_MS / Math.max(0.1, _physStepEma))));
            const maxTicks = Math.max(1, Math.min(PHYSICS_MAX_TICKS, Math.floor(PHYS_BUDGET_MS / Math.max(0.1, _physStepEma * subN))));
            let ticks = 0;
            while (_physAcc >= 1 / 60 - 1e-6 && ticks < maxTicks) {
                _physAcc -= 1 / 60; ticks++;
                applyCharacterControl();
                if (charBody && charBody.velocity.y < -MAX_FALL_SPEED) {
                    charBody.velocity.y = -MAX_FALL_SPEED;
                }
                const subDt = (1 / 60) / subN;
                for (let i = 0; i < subN; i++) {
                    const _t0 = performance.now();
                    physicsWorld.step(subDt);
                    _physStepEma += (performance.now() - _t0 - _physStepEma) * 0.1;
                    // Ladder steps are separate boxes with vertical
                    if (charBody) {
                        charBody.velocity.x = charVelX;
                        charBody.velocity.z = charVelZ;
                        if (climbState) charBody.velocity.y = climbState.vy;   // no gravity on the ladder
                    }
                }
            }
            updateHollowUnionGhosts();
            updateSurfaceGuis();
            if (ticks === 0) return;   // the screen is faster than 60 Hz: no new steps, the picture hasn't changed
            luaStepWelds();

            if (!_syncP) { _syncP = new THREE.Vector3(); _syncQ = new THREE.Quaternion(); _syncOne = new THREE.Vector3(1, 1, 1); }
            for (const [refStr, body] of Object.entries(physicsBodies)) {
                const mesh = sceneObjs[refStr];
                if (!mesh) continue;
                mesh.matrix.compose(
                    _syncP.set(body.position.x, body.position.y, body.position.z),
                    _syncQ.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w),
                    mesh.userData.partScale || _syncOne
                );
            }
            updateTouchTriggers();
            updateContactTouches();
            followCharacterCamera();
            updateProximityPrompts();
            maybeStreamGeometry();
            streamCloneBodies();
            updateLuaScheduler();
        }

        // ============ TREE ============
        async function loadTree() {
            const r = await api('GET', '/api/tree');
            if (!r.ok) return;
            treeData = r.tree;
            for (const n of treeData) {
                expanded.add(n.ref);
            }
            rebuildTreeIndex();
            renderTree();
            reloadScene();
            refreshMapLighting();
        }

        // ref -> node and ref -> parentRef — flat indexes over the nested
        let treeByRef = {};
        let parentByRef = {};
        function rebuildTreeIndex() {
            treeByRef = {};
            parentByRef = {};
            function walk(nodes, parentRef) {
                for (const n of nodes) {
                    treeByRef[n.ref] = n;
                    parentByRef[n.ref] = parentRef;
                    if (n.children && n.children.length) walk(n.children, n.ref);
                }
            }
            walk(treeData, -1);
        }

        function updateInventoryCount() {
            // This used to write text into #inv-selected-info — an element from
        }

        function findNodeByRef(nodes, ref) {
            for (const n of nodes) {
                if (n.ref === ref) return n;
                if (n.children) {
                    const found = findNodeByRef(n.children, ref);
                    if (found) return found;
                }
            }
            return null;
        }

        function onSearch(v) {
            searchText = v.trim().toLowerCase();
            if (searchText) {
                for (const n of treeData) {
                    expandAll(n);
                }
            }
            renderTree();
        }

        function expandAll(n) {
            expanded.add(n.ref);
            for (const c of n.children) {
                expandAll(c);
            }
        }

        function collapseAll() {
            expanded.clear();
            renderTree();
        }

        function expandAllVisible() {
            for (const n of treeData) {
                expandAll(n);
            }
            renderTree();
        }

        function renderTree() {
            const et = document.getElementById('explorer-title');
            if (et) et.textContent = t('ui_explorer') + (selectedRefs.size > 1 ? ' (' + selectedRefs.size + ')' : '');
            const c = document.getElementById('tree');
            c.innerHTML = '';
            for (const n of treeData) {
                renderNode(c, n, 0);
            }
        }

        function renderNode(parentEl, node, depth) {
            const matchesSearch = !searchText ||
                node.name.toLowerCase().includes(searchText) ||
                node.cls.toLowerCase().includes(searchText);
            const hasMatchingChildren = searchText ? node.children.some(child => anyMatch(child)) : false;
            const isVisible = matchesSearch || hasMatchingChildren;

            if (!isVisible) return;

            const row = document.createElement('div');
            row.className = 'tree-node' + (selectedRefs.has(node.ref) ? ' selected' : '');
            row.style.paddingLeft = (depth * 14 + 2) + 'px';
            row.dataset.ref = node.ref;
            row.style.webkitTouchCallout = 'none';

            const arrow = document.createElement('span');
            arrow.className = 'tree-arrow';
            if (node.children.length) {
                arrow.textContent = expanded.has(node.ref) ? '▼' : '▶';
                arrow.onclick = (e) => {
                    e.stopPropagation();
                    toggleExpand(node.ref);
                };
            }
            row.appendChild(arrow);

            if (node.icon) {
                const img = document.createElement('img');
                img.className = 'tree-icon';
                img.src = node.icon;
                img.onerror = () => { img.style.display = 'none'; };
                row.appendChild(img);
            }

            const label = document.createElement('span');
            label.className = 'tree-label';
            if (searchText && node.name.toLowerCase().includes(searchText)) {
                const idx = node.name.toLowerCase().indexOf(searchText);
                label.innerHTML = esc(node.name.slice(0, idx)) +
                    '<mark>' + esc(node.name.slice(idx, idx + searchText.length)) + '</mark>' +
                    esc(node.name.slice(idx + searchText.length));
            } else {
                label.textContent = node.name;
            }
            label.title = node.cls;

            row.onclick = (e) => {
                if (performance.now() < _treeSuppressClickUntil) return; // a click after release during dragging
                selectRef(node.ref, {
                    additive: e.ctrlKey || e.metaKey || multiSelectMode,
                    range: e.shiftKey
                });
            };
            row.appendChild(label);

            parentEl.appendChild(row);

            if (expanded.has(node.ref)) {
                for (const child of node.children) {
                    renderNode(parentEl, child, depth + 1);
                }
            }
        }

        // ============ EXPLORER: dragging objects (changing Parent) ============
        // Mouse: drag a row. Phone: hold a row for ~0.35 s, then move the
        // finger (while you hold, list scrolling doesn't happen). If you hover over a
        // row with descendants and hold for ~0.6 s, the branch expands. Releasing on a
        // row = make it the parent (on the server /api/reparent).
        const TREE_LONGPRESS_MS = 350;
        const TREE_HOVER_EXPAND_MS = 600;
        const TREE_MOVE_CANCEL_PX = 8;      // movement before the long press = this is scrolling, not dragging
        const TREE_MOUSE_START_PX = 6;
        let _tdrag = null;
        let _treeSuppressClickUntil = 0;

        function treeCanDrag(ref) {
            if (isPlaying) return false;
            const n = treeByRef[ref];
            if (!n) return false;
            const par = parentByRef[ref];
            if (par === undefined || par === -1) return false;       // services/roots
            if (n.cls === 'Terrain' || n.cls === 'Camera') return false;
            return true;
        }
        function treeInside(ref, ancestorRef) { // ref lies inside ancestorRef (or it is it itself)
            let cur = ref, guard = 0;
            while (cur !== undefined && cur !== null && cur !== -1 && guard++ < 500) {
                if (cur === ancestorRef) return true;
                cur = parentByRef[cur];
            }
            return false;
        }
        function treeDropValid(targetRef) {
            if (targetRef === null || !_tdrag) return false;
            if (!treeByRef[targetRef]) return false;
            for (const r of _tdrag.refs) {
                if (treeInside(targetRef, r)) return false;           // into itself or into its descendant
            }
            return _tdrag.refs.some(r => parentByRef[r] !== targetRef); // everything is already there — nothing to do
        }
        function treeRowAt(x, y) {
            const el = document.elementFromPoint(x, y);
            return el && el.closest ? el.closest('#tree .tree-node') : null;
        }
        function treeDragMarkRows() {
            if (!_tdrag || !_tdrag.active) return;
            const treeEl = document.getElementById('tree');
            for (const row of treeEl.querySelectorAll('.tree-node')) {
                const ref = Number(row.dataset.ref);
                row.classList.toggle('dragging-src', _tdrag.refs.indexOf(ref) !== -1);
                const isHover = _tdrag.hoverRef === ref;
                row.classList.toggle('drop-target', isHover && treeDropValid(ref));
                row.classList.toggle('drop-invalid', isHover && !treeDropValid(ref));
            }
        }
        function treeScrollParent(el) {
            let cur = el;
            while (cur && cur !== document.body) {
                const oy = getComputedStyle(cur).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 1) return cur;
                cur = cur.parentElement;
            }
            return null;
        }
        function treeDragStart() {
            const d = _tdrag;
            if (!d || d.active) return;
            // what we drag: all selected (if we drag a selected one), otherwise a single row
            let refs = (selectedRefs.has(d.srcRef) && selectedRefs.size > 1) ? [...selectedRefs] : [d.srcRef];
            refs = refs.filter(treeCanDrag);
            refs = refs.filter(r => !refs.some(o => o !== r && treeInside(r, o)));  // nested ones aren't needed — they travel with the parent
            if (!refs.length) { treeDragEnd(false); return; }
            d.refs = refs;
            d.active = true;
            document.body.classList.add('tree-dragging');
            const treeEl = document.getElementById('tree');
            try { treeEl.setPointerCapture(d.pointerId); } catch (e) { emuWarn('swallow:treeEl.setPointerCapture:11730', 'treeEl.setPointerCapture: ' + _errText(e) + ''); }
            const ghost = document.createElement('div');
            ghost.id = 'tree-drag-ghost';
            const first = treeByRef[refs[0]];
            ghost.textContent = (refs.length > 1 ? t('mv_ghost_n', { n: refs.length }) : '↕ ' + (first ? first.name : ''));
            document.body.appendChild(ghost);
            d.ghost = ghost;
            d.scrollEl = treeScrollParent(treeEl);
            if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) { emuWarn('swallow:navigator.vibrate:11738', 'navigator.vibrate: ' + _errText(e) + ''); } }
            treeDragUpdate(d.lastX, d.lastY);
            const tick = () => {
                if (!_tdrag || !_tdrag.active) return;
                const sc = _tdrag.scrollEl;
                if (sc) {
                    const r = sc.getBoundingClientRect();
                    const EDGE = 44;
                    if (_tdrag.lastY < r.top + EDGE) sc.scrollTop -= Math.ceil((r.top + EDGE - _tdrag.lastY) / 4);
                    else if (_tdrag.lastY > r.bottom - EDGE) sc.scrollTop += Math.ceil((_tdrag.lastY - (r.bottom - EDGE)) / 4);
                }
                _tdrag.raf = requestAnimationFrame(tick);
            };
            d.raf = requestAnimationFrame(tick);
        }
        function treeDragUpdate(x, y) {
            const d = _tdrag;
            if (!d || !d.active) return;
            d.lastX = x; d.lastY = y;
            if (d.ghost) { d.ghost.style.left = (x + 14) + 'px'; d.ghost.style.top = (y - 14) + 'px'; }
            const row = treeRowAt(x, y);
            const ref = row ? Number(row.dataset.ref) : null;
            if (ref !== d.hoverRef) {
                d.hoverRef = ref;
                clearTimeout(d.hoverTimer);
                d.hoverTimer = null;
                const n = ref !== null ? treeByRef[ref] : null;
                // hovering over a row with descendants: expand the branch after a pause
                if (n && n.children && n.children.length && !expanded.has(ref)) {
                    d.hoverTimer = setTimeout(() => {
                        if (!_tdrag || !_tdrag.active || _tdrag.hoverRef !== ref) return;
                        expanded.add(ref);
                        renderTree();
                        treeDragMarkRows();
                    }, TREE_HOVER_EXPAND_MS);
                }
            }
            treeDragMarkRows();
        }
        function treeDragEnd(commit) {
            const d = _tdrag;
            if (!d) return;
            clearTimeout(d.timer);
            clearTimeout(d.hoverTimer);
            if (d.raf) cancelAnimationFrame(d.raf);
            if (d.ghost) d.ghost.remove();
            document.body.classList.remove('tree-dragging');
            const treeEl = document.getElementById('tree');
            try { treeEl.releasePointerCapture(d.pointerId); } catch (e) { emuWarn('swallow:treeEl.releasePointerCapture:11786', 'treeEl.releasePointerCapture: ' + _errText(e) + ''); }
            for (const row of treeEl.querySelectorAll('.drop-target,.drop-invalid,.dragging-src')) {
                row.classList.remove('drop-target', 'drop-invalid', 'dragging-src');
            }
            const wasActive = d.active;
            const target = d.hoverRef;
            const refs = d.refs;
            _tdrag = null;
            if (wasActive) _treeSuppressClickUntil = performance.now() + 500;
            if (wasActive && commit && target !== null && target !== undefined) {
                // check with the same rules (d is already reset — restore temporarily)
                _tdrag = { refs };
                const ok = treeDropValid(target);
                _tdrag = null;
                if (ok) treeReparent(refs, target);
            }
        }
        async function treeReparent(refs, targetRef) {
            const r = await api('POST', '/api/reparent', { refs, parent: targetRef });
            if (!r || !r.ok) { notify((r && r.error) || t('mv_failed'), 'err'); return; }
            if (r.moved.length) {
                expanded.add(targetRef);
                const tr = await api('GET', '/api/tree');
                if (tr && tr.ok) {
                    treeData = tr.tree;
                    rebuildTreeIndex();
                    renderTree();
                }
                notify(t('mv_done', { n: r.moved.length }) + (r.skipped.length ? t('mv_skipped', { n: r.skipped.length }) : ''));
            } else {
                notify(t('mv_none'), 'err');
            }
        }
        function initTreeDragDrop() {
            const treeEl = document.getElementById('tree');
            if (!treeEl || treeEl._dndInit) return;
            treeEl._dndInit = true;
            treeEl.addEventListener('pointerdown', (e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                if (e.target.closest && e.target.closest('.tree-arrow')) return;
                const row = e.target.closest ? e.target.closest('.tree-node') : null;
                if (!row) return;
                const ref = Number(row.dataset.ref);
                if (!treeCanDrag(ref)) return;
                if (_tdrag) treeDragEnd(false);
                _tdrag = { pointerId: e.pointerId, pointerType: e.pointerType, startX: e.clientX, startY: e.clientY,
                           lastX: e.clientX, lastY: e.clientY, srcRef: ref, active: false, refs: [], hoverRef: null };
                if (e.pointerType !== 'mouse') {
                    _tdrag.timer = setTimeout(() => { if (_tdrag && !_tdrag.active) treeDragStart(); }, TREE_LONGPRESS_MS);
                }
            });
            treeEl.addEventListener('pointermove', (e) => {
                const d = _tdrag;
                if (!d || e.pointerId !== d.pointerId) return;
                d.lastX = e.clientX; d.lastY = e.clientY;
                if (!d.active) {
                    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
                    if (d.pointerType === 'mouse') {
                        if (dist > TREE_MOUSE_START_PX) treeDragStart();
                    } else if (dist > TREE_MOVE_CANCEL_PX) {
                        treeDragEnd(false);            // the finger moved before the long press — this is scrolling
                    }
                    return;
                }
                e.preventDefault();
                treeDragUpdate(e.clientX, e.clientY);
            });
            const finish = (commit) => (e) => {
                const d = _tdrag;
                if (!d || e.pointerId !== d.pointerId) return;
                if (d.active && commit) { d.lastX = e.clientX; d.lastY = e.clientY; treeDragUpdate(e.clientX, e.clientY); }
                treeDragEnd(commit);
            };
            treeEl.addEventListener('pointerup', finish(true));
            treeEl.addEventListener('pointercancel', finish(false));
            // While dragging — don't let the browser scroll the list/open a menu
            treeEl.addEventListener('touchmove', (e) => { if (_tdrag && _tdrag.active && e.cancelable) e.preventDefault(); }, { passive: false });
            treeEl.addEventListener('contextmenu', (e) => { if (_tdrag) e.preventDefault(); });
            window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && _tdrag) treeDragEnd(false); });
        }
        if (document.getElementById('tree')) initTreeDragDrop();
        else document.addEventListener('DOMContentLoaded', initTreeDragDrop);

        function anyMatch(n) {
            if (!searchText) return true;
            if (n.name.toLowerCase().includes(searchText)) return true;
            return n.children.some(child => anyMatch(child));
        }

        function toggleExpand(ref) {
            if (expanded.has(ref)) {
                expanded.delete(ref);
            } else {
                expanded.add(ref);
            }
            renderTree();
        }

        function esc(s) {
            // It used to fail on null/undefined — a TypeError here aborts
            if (s === null || s === undefined) return '';
            return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        }

        // ============ OBJECT SELECTION ============
        // Explorer rows in display order (for the Shift+click range).
        function visibleRefs() {
            const out = [];
            const walk = (n) => {
                const matches = !searchText || n.name.toLowerCase().includes(searchText) ||
                    n.cls.toLowerCase().includes(searchText);
                if (!(matches || (searchText && n.children.some(anyMatch)))) return;
                out.push(n.ref);
                if (expanded.has(n.ref)) n.children.forEach(walk);
            };
            treeData.forEach(walk);
            return out;
        }

        // opts.additive (Ctrl/⌘/multi-select mode) — add or remove an object from the selection,
        // opts.range (Shift) — select everything from the anchor to the object in Explorer order.
        async function selectRef(ref, opts) {
            opts = opts || {};
            await saveCurrentScriptIfDirty(); // otherwise unsaved edits were lost when switching the object
            if (opts.range && selAnchorRef !== null && selAnchorRef !== ref) {
                const order = visibleRefs();
                const a = order.indexOf(selAnchorRef), b = order.indexOf(ref);
                if (a >= 0 && b >= 0) {
                    selectedRefs = new Set(order.slice(Math.min(a, b), Math.max(a, b) + 1));
                    selectedRef = ref;
                } else {
                    selectedRefs = new Set([ref]); selectedRef = ref; selAnchorRef = ref;
                }
            } else if (opts.additive) {
                if (selectedRefs.has(ref)) {
                    selectedRefs.delete(ref);
                    if (selectedRef === ref) selectedRef = selectedRefs.size ? [...selectedRefs].pop() : null;
                } else {
                    selectedRefs.add(ref);
                    selectedRef = ref;
                }
                selAnchorRef = ref;
                if (selectedRef === null) { deselect(); return; }
            } else {
                selectedRefs = new Set([ref]);
                selectedRef = ref;
                selAnchorRef = ref;
            }
            highlightSelected(selectedRef);
            renderTree();
            updateInventoryCount();
            const r = await api('GET', '/api/instance/' + selectedRef);
            if (!r.ok) return;
            renderProps(r);
        }

        // Expand ancestors and scroll Explorer to the object: new objects (assistant, Add) are appended to the END of the parent's list,
        // and child scripts lie in a collapsed parent — without this they aren't visible.
        function revealRefs(refs, scrollTo) {
            for (const ref of refs) {
                let p = parentByRef[ref], guard = 0;
                while (p !== undefined && p !== null && p !== -1 && guard++ < 100) { expanded.add(p); p = parentByRef[p]; }
            }
            renderTree();
            const tgt = scrollTo !== undefined ? scrollTo : refs[0];
            const row = document.querySelector('#tree .tree-node[data-ref="' + tgt + '"]');
            if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
        }

        function deselect() {
            saveCurrentScriptIfDirty(); // fire-and-forget — otherwise a click that missed an object also lost edits
            selectedRef = null;
            selectedRefs = new Set();
            selAnchorRef = null;
            currentScriptRef = null;
            currentScriptOrigSource = null;
            highlightSelected(null);
            renderTree();
            updateInventoryCount();
            document.getElementById('tab-props').innerHTML = '<p style="color:#6b7280;font-size:12px;padding:8px">' + t('props_placeholder') + '</p>';
        }

        function toggleMultiSelect() {
            multiSelectMode = !multiSelectMode;
            const b = document.getElementById('multisel-btn');
            if (b) b.classList.toggle('active', multiSelectMode);
        }

        // ============ LISTEN TO A SOUND FROM EXPLORER (outside Play) ============
        let _editorPreviewAudio = null;
        let _editorPreviewBtn = null;
        let _editorPreviewSoundId = null;
        function _stopEditorPreview() {
            if (_editorPreviewAudio) { _editorPreviewAudio.pause(); _editorPreviewAudio.currentTime = 0; }
            if (_editorPreviewBtn) _editorPreviewBtn.textContent = '🔊 ' + t('preview_listen');
            _editorPreviewBtn = null;
            _editorPreviewSoundId = null;
        }
        function buildSoundPreviewRow(soundId, playbackSpeed, pitchOctave) {
            playbackSpeed = playbackSpeed || 1;
            pitchOctave = pitchOctave || 0;
            const row = document.createElement('div');
            row.style.cssText = 'margin-bottom:4px;padding:4px;background:#1d1d1f;border-radius:4px';
            const btn = document.createElement('button');
            btn.textContent = '🔊 ' + t('preview_listen');
            btn.style.cssText = 'width:100%;padding:6px;font-size:12px;background:#0a84ff;color:#fff;border:none;border-radius:4px';
            const url = rbxAssetIdToProxyUrl(soundId);
            btn.onclick = () => {
                if (!url) { notify(t('notify_error'), 'err'); return; }
                // Pressing the SAME sound again while it plays is
                // "Stop", not a restart from the beginning.
                if (_editorPreviewSoundId === soundId && _editorPreviewAudio && !_editorPreviewAudio.paused) {
                    _stopEditorPreview();
                    return;
                }
                _stopEditorPreview();
                // There used to be a bare <audio> here without PlaybackSpeed/Octave —
                // listening from Explorer sounded different from in the
                // game itself (for example, sped-up/pitched tracks played
                // with a normal voice). RobloxSoundElement is the same engine
                // as in Play, with the same combined stretch+resample.
                if (!_editorPreviewAudio) _editorPreviewAudio = new RobloxSoundElement();
                _editorPreviewAudio.src = url;
                _editorPreviewAudio.playbackRate = playbackSpeed;
                _editorPreviewAudio.pitchOctave = pitchOctave;
                // RobloxSoundElement is not a real <audio>, it has no
                // IDL property onended, only addEventListener (like the
                // other Sound wrappers in this file) — a direct
                // "audio.onended = fn" silently does nothing here.
                _editorPreviewAudio.addEventListener('ended', () => _stopEditorPreview());
                _editorPreviewAudio.play().catch((e) => { notify(String(e.message || e), 'err'); _stopEditorPreview(); });
                _editorPreviewBtn = btn;
                _editorPreviewSoundId = soundId;
                btn.textContent = '⏸ ' + t('preview_stop');
            };
            row.appendChild(btn);
            return row;
        }

        // ============ PROPERTIES ============
        function renderProps(r) {
            const SCLS = ['Script', 'LocalScript', 'ModuleScript'];
            const panel = document.getElementById('tab-props');
            panel.innerHTML = '';

            const hdr = document.createElement('div');
            hdr.className = 'prop-header';
            if (r.icon) {
                const img = document.createElement('img');
                img.style.cssText = 'width:32px;height:32px;object-fit:contain;background:#454547;border-radius:4px;margin-bottom:4px;display:block';
                img.src = r.icon;
                hdr.appendChild(img);
            }
            const cls = document.createElement('div');
            cls.className = 'prop-cls';
            cls.textContent = r.cls;
            // The instance name — the Properties header used to show ONLY the class
            if (r.props && r.props.Name && r.props.Name !== r.cls) {
                const nameEl = document.createElement('div');
                nameEl.className = 'prop-name-title';
                nameEl.style.cssText = 'font-weight:bold;font-size:13px;color:#e5e7eb;word-break:break-word';
                nameEl.textContent = r.props.Name;
                hdr.appendChild(nameEl);
                cls.style.cssText = 'font-size:11px;color:#9ca3af';
            }
            const ref = document.createElement('div');
            ref.className = 'prop-ref';
            ref.textContent = 'ref ' + r.ref;
            hdr.appendChild(cls);
            hdr.appendChild(ref);
            panel.appendChild(hdr);

            // Listen to a sound right from Explorer, outside Play — previously this
            if (r.cls === 'Sound' && r.props.SoundId) {
                const rawSpeed = r.props.PlaybackSpeed != null ? r.props.PlaybackSpeed
                    : (r.props.Pitch != null ? r.props.Pitch : 1);
                panel.appendChild(buildSoundPreviewRow(r.props.SoundId, rawSpeed, r.pitchOctave || 0));
            }

            // Position, Rotation, Size
            const specialProps = ['Position', 'Rotation', 'Size'];
            for (const propName of specialProps) {
                if (r.props[propName]) {
                    addVector3Prop(panel, r.ref, propName, r.props[propName]);
                }
            }

            // Other properties
            for (const [k, v] of Object.entries(r.props).sort()) {
                if (k === 'Source' || k === 'CFrame' || specialProps.includes(k) || k === '_assets') {
                    continue;
                }
                addPropRow(panel, r.ref, k, v);
            }

            if (SCLS.includes(r.cls)) {
                // A Script runs on the server, a LocalScript — on the client,
                const badge = SCRIPT_BADGES[r.cls] || SCRIPT_BADGES.Script;
                document.getElementById('script-name').innerHTML =
                    '<span style="color:' + badge.color + '">' + badge.icon + ' ' + badge.label + '</span>'
                    + ' — ' + esc(r.cls) + ': ' + esc(r.props.Name || '?');
                if (cmEditor) cmEditor.setValue(r.props.Source || '');
                currentScriptRef = r.ref;
                currentScriptOrigSource = r.props.Source || '';
                switchTab('script');
                refreshCM();
            } else {
                currentScriptRef = null;
                currentScriptOrigSource = null;
                switchTab('props');
            }
        }

        function addVector3Prop(panel, ref, propName, value) {
            const container = document.createElement('div');
            container.style.cssText = 'margin-bottom:4px;padding:4px;background:#1d1d1f;border-radius:4px';

            const label = document.createElement('div');
            label.style.cssText = 'font-size:calc(11px*var(--fs));color:#9ca3af;margin-bottom:4px;font-weight:bold';
            label.textContent = propName;
            container.appendChild(label);

            const coords = ['x', 'y', 'z'];
            const colors = ['#ef4444', '#22c55e', '#0a84ff'];

            const row = document.createElement('div');
            row.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(calc(96px*var(--fs)),1fr));gap:4px';

            coords.forEach((coord, i) => {
                const inputGroup = document.createElement('div');
                inputGroup.style.cssText = 'flex:1;display:flex;align-items:center;gap:2px';

                const coordLabel = document.createElement('span');
                coordLabel.style.cssText = 'font-size:calc(11px*var(--fs));color:' + colors[i] + ';font-weight:bold;min-width:12px';
                coordLabel.textContent = coord.toUpperCase();

                const input = document.createElement('input');
                input.className = 'prop-val';
                input.type = 'number';
                input.step = propName === 'Rotation' ? '1' : '0.1';
                input.value = typeof value === 'object' ? (Math.round((value[coord] || 0) * 10000) / 10000) : 0; // without the float tail — fits into the field
                input.inputMode = 'decimal';
                input.style.cssText = 'min-width:0';

                input.onchange = async () => {
                    const newValue = { ...value };
                    newValue[coord] = parseFloat(input.value) || 0;
                    // IMPORTANT: value is a shared object for all three inputs
                    value[coord] = newValue[coord];
                    await api('POST', '/api/instance/' + ref, {
                        prop: propName,
                        value: newValue
                    });
                    reloadScene();
                };

                inputGroup.appendChild(coordLabel);
                inputGroup.appendChild(input);
                row.appendChild(inputGroup);
            });

            container.appendChild(row);
            panel.appendChild(container);
        }

        // Asset export (mesh/texture/sound) by long-pressing a property row: we take the same file the
        // game uses (/api/asset-proxy, it is cached on disk) and hand it over via «Share» or an ordinary download.
        const ASSET_PROP_RE = /(mesh\s*id|texture\s*id|sound\s*id|animation\s*id|image|colormap|normalmap|texture)$/i;
        async function exportAssetById(id, label) {
            try {
                notify(t('exp_asset_start', { label: label, id: id }));
                // Android app: the system «Save as» dialog (you pick the folder yourself) through the bridge —
                // the same scheme as the .rbxl export. A WebView can't download/share a file on its own.
                if (window.AndroidBridge && typeof window.AndroidBridge.getDataDir === 'function' &&
                    typeof window.AndroidBridge.exportRbxlFile === 'function') {
                    const er = await api('POST', '/api/asset-export', { id });
                    if (!er || !er.ok) { notify(t('exp_asset_fail', { id: id, err: (er && er.error) || t('exp_generic_err') }), 'warn'); return; }
                    window.AndroidBridge.exportRbxlFile(er.path, er.name);
                    return;
                }
                const r = await fetch('/api/asset-proxy?id=' + id);
                if (!r.ok) { notify(t('exp_asset_fail_http', { id: id, status: r.status }), 'warn'); return; }
                const blob = await r.blob();
                const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
                const txt = String.fromCharCode.apply(null, head);
                let ext = '.bin';
                if (txt.startsWith('version ')) ext = '.mesh';
                else if (head[0] === 0x89 && txt.slice(1, 4) === 'PNG') ext = '.png';
                else if (txt.startsWith('OggS')) ext = '.ogg';
                else if (head[0] === 0xFF && head[1] === 0xD8) ext = '.jpg';
                const name = 'asset_' + id + ext;
                const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    try { await navigator.share({ files: [file], title: name }); notify(t('exp_shared', { name: name, kb: Math.round(blob.size / 1024) })); return; }
                    catch (e) { if (e && e.name === 'AbortError') return; /* otherwise — an ordinary download */ }
                }
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob); a.download = name;
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(a.href), 10000);
                notify(t('exp_saved', { name: name, kb: Math.round(blob.size / 1024) }));
            } catch (e) {
                notify(t('exp_error', { msg: (e && e.message ? e.message : e) }), 'warn');
            }
        }
        function attachAssetExport(row, k, v) {
            if (typeof v !== 'string' || !ASSET_PROP_RE.test(k)) return;
            const m = /(\d{5,})/.exec(v);
            if (!m) return;
            let timer = null, sx = 0, sy = 0;
            const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
            const start = (e) => {
                const p = e.touches ? e.touches[0] : e;
                sx = p.clientX; sy = p.clientY; cancel();
                timer = setTimeout(() => { timer = null; exportAssetById(m[1], k); }, 700);
            };
            const move = (e) => {
                const p = e.touches ? e.touches[0] : e;
                if (Math.abs(p.clientX - sx) > 10 || Math.abs(p.clientY - sy) > 10) cancel();
            };
            row.addEventListener('touchstart', start, { passive: true });
            row.addEventListener('touchmove', move, { passive: true });
            row.addEventListener('touchend', cancel); row.addEventListener('touchcancel', cancel);
            row.addEventListener('mousedown', start); row.addEventListener('mousemove', move);
            row.addEventListener('mouseup', cancel); row.addEventListener('mouseleave', cancel);
            row.title = (row.title ? row.title + ' — ' : '') + t('exp_longpress', { id: m[1] });
        }

        function addPropRow(panel, ref, k, v) {
            const row = document.createElement('div');
            row.className = 'prop-row';
            attachAssetExport(row, k, v);

            const nm = document.createElement('span');
            nm.className = 'prop-name';
            nm.textContent = k;
            nm.title = k;
            row.appendChild(nm);

            if (typeof v === 'boolean') {
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.className = 'prop-bool';
                cb.checked = v;
                cb.onchange = () => setProp(ref, k, cb.checked);
                row.appendChild(cb);
            } else if (v && typeof v === 'object' && 'r' in v && 'g' in v && 'b' in v) {
                const pr = document.createElement('div');
                pr.className = 'prop-color-preview';
                const hex = '#' + [v.r, v.g, v.b].map(x =>
                    Math.min(255, Math.max(0, Math.round(x * 255))).toString(16).padStart(2, '0')
                ).join('');
                pr.style.background = hex;
                pr.onclick = () => {
                    const inp = document.createElement('input');
                    inp.type = 'color';
                    inp.value = hex;
                    inp.onchange = () => {
                        const color = {
                            r: parseInt(inp.value.slice(1, 3), 16) / 255,
                            g: parseInt(inp.value.slice(3, 5), 16) / 255,
                            b: parseInt(inp.value.slice(5, 7), 16) / 255
                        };
                        setProp(ref, k, color);
                        pr.style.background = inp.value;
                        reloadScene();
                    };
                    inp.click();
                };
                row.appendChild(pr);
            } else if (typeof v === 'number' && ['Transparency', 'Reflectance', 'BackgroundTransparency', 'TextTransparency', 'ImageTransparency'].includes(k)) {
                // A 0..1 slider + a numeric field
                const rng = document.createElement('input');
                rng.type = 'range'; rng.min = 0; rng.max = 1; rng.step = 0.01;
                rng.value = v; rng.className = 'prop-range';
                const num = document.createElement('input');
                num.className = 'prop-val prop-num';
                num.type = 'number'; num.step = '0.01'; num.inputMode = 'decimal';
                num.value = Math.round(v * 1000) / 1000;
                const commit = () => {
                    let x = parseFloat(num.value);
                    if (isNaN(x)) return;
                    x = Math.max(0, Math.min(1, x));
                    rng.value = x; num.value = x;
                    setProp(ref, k, x).then(() => { if (k === 'Transparency' || k === 'Reflectance') reloadScene(); });
                };
                rng.oninput = () => { num.value = rng.value; };
                rng.onchange = () => { num.value = rng.value; commit(); };
                num.onchange = commit;
                row.appendChild(rng);
                row.appendChild(num);
            } else {
                const inp = document.createElement('input');
                inp.className = 'prop-val';
                inp.value = typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v ?? '');
                inp.onchange = () => {
                    let val = inp.value;
                    try { val = JSON.parse(val); } catch (e) { emuWarn('swallow:val:12270', 'val: ' + _errText(e) + ''); }
                    setProp(ref, k, val);
                };
                row.appendChild(inp);
            }
            panel.appendChild(row);
        }

        async function setProp(ref, prop, val) {
            await api('POST', '/api/instance/' + ref, {
                prop: prop,
                value: val
            });
            if (prop !== 'Source') _psSchedule();
            // A BillboardGui (or its child) was edited in the editor: reload the billboards so the change is visible at once
            try {
                if (!isPlaying && (_editBbReady || _editBbLoaded) && typeof guiPropsByRef !== 'undefined' && guiPropsByRef[ref]) {
                    resetEditBillboards();
                    setTimeout(refreshEditBillboards, 150);
                }
            } catch (e) { /* the billboards are a convenience, the edit itself has already been applied */ }
        }

        async function saveScript() {
            if (selectedRef === null) {
                notify(t('notify_script_none'), 'warn');
                return;
            }
            if (!cmEditor) {
                notify(t('notify_editor_unavailable'), 'err');
                return;
            }
            const src = cmEditor.getValue();
            await api('POST', '/api/instance/' + selectedRef, {
                prop: 'Source',
                value: src
            });
            currentScriptOrigSource = src; // sync the "dirtiness" tracker — see saveCurrentScriptIfDirty
            notify(t('notify_script_saved'));
        }

        function switchTab(t) {
            document.querySelectorAll('.tab').forEach((el, i) => {
                const tabNames = ['props', 'script'];
                el.classList.toggle('active', tabNames[i] === t);
            });
            document.getElementById('tab-props').style.display = t === 'props' ? '' : 'none';
            document.getElementById('tab-script').style.display = t === 'script' ? 'flex' : 'none';
            if (t === 'script') refreshCM();
        }

        // ============ QUICK ADD ============
        async function quickAdd(cls) {
            const name = 'New' + cls;
            let parent = selectedRef;
            if (parent === null) {
                const findWs = ns => {
                    for (const n of ns) {
                        if (n.cls === 'Workspace') return n.ref;
                        const c = findWs(n.children);
                        if (c !== null) return c;
                    }
                    return null;
                };
                parent = findWs(treeData) ?? -1;
            }
            const r = await api('PUT', '/api/instance', {
                class: cls,
                name: name,
                parent: parent
            });
            if (r.ok) {
                notify(t('notify_quickadd', { cls: cls }));
                loadTree();
                _psSchedule();
            } else {
                notify(r.error || t('notify_error'), 'err');
            }
        }

        // ============ FILE BROWSER ============
        let _fbMode = 'open';
        let _fbPath = '';

        // ============ SAVE "AS" ============
        async function openFileBrowser(mode) {
            _fbMode = mode;

            // OPENING — see pickRbxlFileForOpen().
            if (mode === 'open') {
                pickRbxlFileForOpen();
                return;
            }

            showModal(saveAsModal());
        }

        function saveAsModal() {
            return '<h3>' + t('fb_saveas_title') + '</h3>' +
                '<input id="fb-name" placeholder="' + t('fb_name_ph') + '" value="place.rbxl">' +
                '<div class="modal-row">' +
                '<button onclick="confirmSaveAs()" style="background:#065f46">' + t('btn_save') + '</button>' +
                '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                '</div>';
        }

        async function confirmSaveAs() {
            const nm = document.getElementById('fb-name');
            const name = (nm && nm.value.trim()) || 'place.rbxl';
            closeModal();

            if (window.AndroidBridge && typeof window.AndroidBridge.getDataDir === 'function' &&
                typeof window.AndroidBridge.exportRbxlFile === 'function') {
                // Android: the server first writes the .rbxl to a temporary file in
                const dataDir = window.AndroidBridge.getDataDir();
                const tempPath = dataDir + '/export_' + name.replace(/[^A-Za-z0-9._-]/g, '_');
                const r = await api('POST', '/api/save', { path: tempPath });
                if (!r.ok) {
                    notify(r.error || t('notify_error'), 'err');
                    return;
                }
                window.AndroidBridge.exportRbxlFile(tempPath, name);
                return;
            }

            // Browser: an ordinary native file download — called right
            const a = document.createElement('a');
            a.href = '/api/save/download?name=' + encodeURIComponent(name);
            a.download = name;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            notify('💾 ' + name);
        }

        // Called from Kotlin after the user chose a location
        // via SAF and the file was copied (or cancelled the dialog / an error occurred).
        window.onAndroidFileExported = function (ok) {
            notify(ok ? t('notify_saved_simple') : t('notify_save_cancelled'), ok ? undefined : 'err');
        };

        // ============ RBXM: EXPORT OF SELECTED OBJECTS / MODEL IMPORT ============
        // Selected objects in Explorer order (the server drops nested duplicates itself).
        function selectedRefsInTreeOrder() {
            const order = new Map();
            (function walk(nodes) { nodes.forEach(n => { order.set(n.ref, order.size); walk(n.children || []); }); })(treeData);
            return [...selectedRefs].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        }

        function exportSelectedRbxm() {
            if (!selectedRefs.size) { notify(t('notify_not_selected'), 'warn'); return; }
            let base = 'model';
            if (selectedRefs.size === 1 && treeByRef[selectedRef]) base = treeByRef[selectedRef].name || base;
            base = base.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'model';
            showModal('<h3>' + t('rbxm_export_title', { n: selectedRefs.size }) + '</h3>' +
                '<input id="rbxm-name" placeholder="' + t('fb_name_ph') + '" value="' + esc(base) + '.rbxm">' +
                '<div class="modal-row">' +
                '<button onclick="confirmExportRbxm()" style="background:#065f46">' + t('btn_save') + '</button>' +
                '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                '</div>');
        }

        async function confirmExportRbxm() {
            const nm = document.getElementById('rbxm-name');
            let name = (nm && nm.value.trim()) || 'model.rbxm';
            if (!/\.rbxm$/i.test(name)) name += '.rbxm';
            closeModal();
            const refs = selectedRefsInTreeOrder();

            if (window.AndroidBridge && typeof window.AndroidBridge.getDataDir === 'function' &&
                typeof window.AndroidBridge.exportRbxlFile === 'function') {
                // Android: as in confirmSaveAs — the file into the app's temp folder, then SAF.
                const tempPath = window.AndroidBridge.getDataDir() + '/export_' + name.replace(/[^A-Za-z0-9._-]/g, '_');
                const r = await api('POST', '/api/export/rbxm', { refs: refs, path: tempPath });
                if (!r.ok) { notify(r.error || t('notify_error'), 'err'); return; }
                if (r.warnings && r.warnings.length) notify(t('notify_rbxm_warn', { msg: r.warnings[0] }), 'warn');
                window.AndroidBridge.exportRbxlFile(tempPath, name);
                return;
            }

            // Browser: fetch first (to show an error instead of downloading JSON as .rbxm), then the download.
            try {
                const resp = await fetch('/api/export/rbxm?refs=' + refs.join(',') + '&name=' + encodeURIComponent(name));
                if (!resp.ok) {
                    let msg = t('notify_error');
                    try { msg = (await resp.json()).error || msg; } catch (e) { emuWarn('swallow:msg:12448', 'msg: ' + _errText(e) + ''); }
                    notify(msg, 'err');
                    return;
                }
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = name;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 10000);
                notify(t('notify_rbxm_exported', { n: resp.headers.get('X-Rbxm-Count') || refs.length }));
                let warns = [];
                try { warns = JSON.parse(decodeURIComponent(resp.headers.get('X-Rbxm-Warnings') || '[]')); } catch (e) { emuWarn('swallow:warns:12463', 'warns: ' + _errText(e) + ''); }
                if (warns.length) notify(t('notify_rbxm_warn', { msg: warns[0] }), 'warn');
            } catch (err) {
                console.error('rbxm export:', err);
                notify(t('notify_error'), 'err');
            }
        }

        // Where to insert: into the selected container (Model/Folder/an object with children), otherwise the server takes Workspace.
        function rbxmImportParent() {
            const n = selectedRef !== null ? treeByRef[selectedRef] : null;
            if (n && ((n.children && n.children.length) || ['Model', 'Folder', 'Workspace'].includes(n.cls))) return n.ref;
            return null;
        }

