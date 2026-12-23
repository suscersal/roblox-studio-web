        // ============ TRANSFORM TOOLS: Move / Rotate / Scale / Pivot ============
        // As in Roblox Studio: arrows (move along axes), rings (rotate), face handles (size), Pivot mode
        // (editing a part's PivotOffset / a model's WorldPivot), World/Local and step snapping. During a gesture the meshes
        // move live (without reloading the scene), and on release ONE /api/transform request is sent.
        const _gzT = (ru, en) => (LANG === 'ru' ? ru : en);
        const GZ = {
            tool: 'select', pivotMode: false, local: false, snap: true, centered: false,
            step: { move: 1, rot: 45, scale: 1 },
            info: {}, anchor: null, single: null, sig: '', ui: false,
            built: false, root: null, scl: null, pivotMark: null, hitsMove: [], hitsRot: [], hitsScl: [],
            drag: null, undo: [], redo: [], busy: false,
        };
        try { Object.assign(GZ.step, JSON.parse(localStorage.getItem('rbxstudio-gz-step') || '{}')); } catch (e) { emuWarn('swallow:gz-step', 'gz step: ' + _errText(e)); }

        const _GZ_COLORS = [0xef4444, 0x22c55e, 0x3b82f6];
        function gzM3Quat(r) {
            const m = new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
            return new THREE.Quaternion().setFromRotationMatrix(m);
        }
        function gzQuatM3(q) {
            const e = new THREE.Matrix4().makeRotationFromQuaternion(q).elements;
            return [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
        }
        function gzSnapV(v, step) { return GZ.snap && step > 0 ? Math.round(v / step) * step : v; }

        function gzBuild() {
            if (GZ.built || typeof THREE === 'undefined' || !scene) return;
            GZ.built = true;
            const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
            const mk = (c, op) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: op === undefined ? 0.95 : op });
            const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false });
            const root = new THREE.Group();
            root.visible = false; root.renderOrder = 1000;
            const addVis = (grp, geo, mat, pos, quat) => {
                const m = new THREE.Mesh(geo, mat);
                if (pos) m.position.copy(pos);
                if (quat) m.quaternion.copy(quat);
                m.renderOrder = 1000; m.frustumCulled = false;
                grp.add(m); return m;
            };
            // --- move arrows (Y axis by default -> rotate to the needed one) ---
            const mvG = new THREE.Group(), rtG = new THREE.Group();
            for (let i = 0; i < 3; i++) {
                const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axes[i]);
                const g = new THREE.Group(); g.quaternion.copy(q);
                const mat = mk(_GZ_COLORS[i]);
                addVis(g, new THREE.CylinderGeometry(0.022, 0.022, 0.74, 8), mat, new THREE.Vector3(0, 0.37, 0));
                addVis(g, new THREE.ConeGeometry(0.075, 0.24, 14), mat, new THREE.Vector3(0, 0.86, 0));
                const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.1, 6), hitMat);
                hit.position.set(0, 0.58, 0); hit.userData.h = { type: 'move', axis: i };
                g.add(hit); GZ.hitsMove.push(hit);
                mvG.add(g);
                // --- rotation ring (the torus lies in the XY plane, Z axis) ---
                const qr = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axes[i]);
                const rg = new THREE.Group(); rg.quaternion.copy(qr);
                addVis(rg, new THREE.TorusGeometry(0.9, 0.016, 6, 72), mk(_GZ_COLORS[i]));
                const rh = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.085, 6, 36), hitMat);
                rh.userData.h = { type: 'rot', axis: i };
                rg.add(rh); GZ.hitsRot.push(rh);
                rtG.add(rg);
            }
            root.add(mvG); root.add(rtG);
            GZ.mvG = mvG; GZ.rtG = rtG;
            scene.add(root);
            GZ.root = root;
            // --- pivot marker ---
            const pm = new THREE.Group(); pm.visible = false;
            addVis(pm, new THREE.SphereGeometry(0.07, 12, 8), mk(0xfacc15, 1));
            GZ.pivotMark = pm; root.add(pm);
            // --- size handles: 6 faces + center (positions are set every frame) ---
            const scl = new THREE.Group(); scl.visible = false;
            GZ.sclFaces = [];
            for (let i = 0; i < 3; i++) for (const sg of [1, -1]) {
                const h = new THREE.Group();
                addVis(h, new THREE.BoxGeometry(0.11, 0.11, 0.11), mk(_GZ_COLORS[i]));
                const hit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), hitMat);
                hit.userData.h = { type: 'scale', axis: i, sign: sg };
                h.add(hit); GZ.hitsScl.push(hit);
                scl.add(h); GZ.sclFaces.push({ g: h, axis: i, sign: sg });
            }
            const cen = new THREE.Group();
            addVis(cen, new THREE.BoxGeometry(0.15, 0.15, 0.15), mk(0xf3f4f6));
            const ch = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), hitMat);
            ch.userData.h = { type: 'uscale' };
            cen.add(ch); GZ.hitsScl.push(ch);
            scl.add(cen); GZ.sclCenter = cen;
            scene.add(scl);
            GZ.scl = scl;
        }

        // ---- UI ----
        function gzBuildUI() {
            const vp = document.getElementById('viewport');
            if (!vp || GZ.ui) return;
            GZ.ui = true;
            const bar = document.createElement('div');
            bar.id = 'tf-bar';
            const btn = (id, label, title, fn) => {
                const b = document.createElement('button');
                b.id = id; b.textContent = label; b.title = title;
                b.addEventListener('click', (e) => { e.stopPropagation(); fn(); gzSyncUI(); });
                b.addEventListener('mousedown', (e) => e.stopPropagation());
                b.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
                bar.appendChild(b); return b;
            };
            btn('tf-select', '⬚', _gzT('Выбор', 'Select'), () => gzSetTool('select'));
            btn('tf-move', '✥', _gzT('Перемещение (Move)', 'Move'), () => gzSetTool('move'));
            btn('tf-rotate', '⟳', _gzT('Поворот (Rotate)', 'Rotate'), () => gzSetTool('rotate'));
            btn('tf-scale', '⤢', _gzT('Размер (Scale)', 'Scale'), () => gzSetTool('scale'));
            btn('tf-pivot', '📍', _gzT('Правка pivot', 'Edit pivot'), () => {
                GZ.pivotMode = !GZ.pivotMode;
                if (GZ.pivotMode && (GZ.tool === 'select' || GZ.tool === 'scale')) GZ.tool = 'move';
            });
            btn('tf-space', '🌐', _gzT('Оси: мировые / локальные', 'Axes: World / Local'), () => { GZ.local = !GZ.local; });
            btn('tf-snap', '🧲', _gzT('Привязка к шагу', 'Snap to step'), () => { GZ.snap = !GZ.snap; });
            btn('tf-center', '⟷', _gzT('Размер от центра', 'Scale from center'), () => { GZ.centered = !GZ.centered; });
            btn('tf-undo', '↶', _gzT('Отменить (Ctrl+Z)', 'Undo (Ctrl+Z)'), () => gzUndo());
            btn('tf-redo', '↷', _gzT('Повторить (Ctrl+Y)', 'Redo (Ctrl+Y)'), () => gzRedo());
            btn('tf-resetpivot', '↺📍', _gzT('Сбросить pivot', 'Reset pivot'), () => gzResetPivot());
            btn('tf-gear', '⚙', _gzT('Шаги привязки', 'Snap steps'), () => { GZ.stepsOpen = !GZ.stepsOpen; });
            const steps = document.createElement('div');
            steps.id = 'tf-steps';
            const mkStep = (key, label, title) => {
                const w = document.createElement('label'); w.title = title; w.textContent = label;
                const inp = document.createElement('input');
                inp.type = 'number'; inp.min = '0'; inp.step = 'any'; inp.value = GZ.step[key]; inp.inputMode = 'decimal';
                inp.addEventListener('change', () => {
                    const v = parseFloat(inp.value);
                    GZ.step[key] = isFinite(v) && v >= 0 ? v : GZ.step[key];
                    try { localStorage.setItem('rbxstudio-gz-step', JSON.stringify(GZ.step)); } catch (e) { emuWarn('swallow:gz-step-save', 'gz step: ' + _errText(e)); }
                });
                ['mousedown', 'touchstart', 'click', 'keydown'].forEach(ev => inp.addEventListener(ev, (e) => e.stopPropagation()));
                w.appendChild(inp); steps.appendChild(w);
            };
            mkStep('move', '✥', _gzT('Шаг перемещения, стад', 'Move step, studs'));
            mkStep('rot', '⟳', _gzT('Шаг поворота, °', 'Rotate step, °'));
            mkStep('scale', '⤢', _gzT('Шаг размера, стад', 'Scale step, studs'));
            bar.appendChild(steps);
            vp.appendChild(bar);
            // Handle gestures run in the viewport's capture phase, before camera orbit and tap selection.
            vp.addEventListener('mousedown', gzOnMouseDown, true);
            vp.addEventListener('touchstart', gzOnTouchStart, { capture: true, passive: false });
            window.addEventListener('keydown', gzOnKey);
            gzSyncUI();
        }
        function gzSyncUI() {
            const on = (id, v) => { const el = document.getElementById(id); if (el) el.classList.toggle('active', !!v); };
            on('tf-select', GZ.tool === 'select'); on('tf-move', GZ.tool === 'move');
            on('tf-rotate', GZ.tool === 'rotate'); on('tf-scale', GZ.tool === 'scale');
            on('tf-pivot', GZ.pivotMode); on('tf-snap', GZ.snap); on('tf-center', GZ.centered); on('tf-space', GZ.local);
            const sp = document.getElementById('tf-space'); if (sp) sp.textContent = GZ.local ? '📦' : '🌐';
            const stp = document.getElementById('tf-steps'); if (stp) stp.style.display = GZ.stepsOpen ? 'flex' : 'none';
            on('tf-gear', GZ.stepsOpen);
            const rp = document.getElementById('tf-resetpivot'); if (rp) rp.style.display = GZ.pivotMode ? '' : 'none';
            const ce = document.getElementById('tf-center'); if (ce) ce.style.display = GZ.tool === 'scale' ? '' : 'none';
            const un = document.getElementById('tf-undo'); if (un) un.disabled = !GZ.undo.length;
            const re = document.getElementById('tf-redo'); if (re) re.disabled = !GZ.redo.length;
        }
        function gzSetTool(t) {
            GZ.tool = t;
            if (t === 'select' || t === 'scale') GZ.pivotMode = false;
        }

        // ---- selection and data ----
        function gzTopRefs() {
            const sel = new Set(selectedRefs);
            return [...sel].filter(r => {
                let p = parentByRef[r], g = 0;
                while (p !== undefined && p !== null && p !== -1 && g++ < 200) { if (sel.has(p)) return false; p = parentByRef[p]; }
                return true;
            });
        }
        function gzFindNode(ref, nodes) {
            for (const n of (nodes || treeData)) {
                if (n.ref === ref) return n;
                const c = gzFindNode(ref, n.children || []);
                if (c) return c;
            }
            return null;
        }
        // Selected parts that currently exist in the scene (descendants of models too).
        function gzParts() {
            const out = [];
            const walk = (n) => {
                const m = sceneObjs[n.ref];
                if (m && m.userData && m.userData.cfRot) out.push({ ref: n.ref, mesh: m });
                for (const c of (n.children || [])) walk(c);
            };
            for (const r of gzTopRefs()) { const n = gzFindNode(r); if (n) walk(n); }
            return out;
        }
        async function gzRefreshInfo() {
            const refs = gzTopRefs();
            if (!refs.length || isPlaying) { GZ.anchor = null; GZ.single = null; return; }
            const sig = GZ.sig;
            const r = await api('GET', '/api/transform_info?refs=' + refs.join(','));
            if (!r.ok || sig !== GZ.sig) return;
            GZ.info = r.refs || {};
            gzComputeAnchor();
        }
        function gzComputeAnchor() {
            const refs = gzTopRefs().filter(r => GZ.info[r]);
            GZ.anchor = null; GZ.single = null;
            if (!refs.length) return;
            const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
            const mainRef = GZ.info[selectedRef] && refs.includes(selectedRef) ? selectedRef : refs[0];
            const main = GZ.info[mainRef];
            if (refs.length === 1) {
                if (main.pivot) GZ.anchor = { p: V(main.pivot.p), q: gzM3Quat(main.pivot.r) };
                if (main.cf) GZ.single = { ref: refs[0], cf: main.cf, size: main.size, hasPO: !!main.hasPivotOffset, pivot: main.pivot };
                else if (main.pivot) GZ.single = { ref: refs[0], model: true, explicit: !!main.explicitPivot, pivot: main.pivot };
                return;
            }
            const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30];
            let any = false;
            for (const r of refs) {
                const it = GZ.info[r];
                if (!it || !it.min) continue;
                any = true;
                for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], it.min[i]); hi[i] = Math.max(hi[i], it.max[i]); }
            }
            if (!any) return;
            GZ.anchor = { p: new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), q: main.pivot ? gzM3Quat(main.pivot.r) : new THREE.Quaternion() };
        }

        // ---- per-frame update (from animate) ----
        function gzTick() {
            if (!GZ.ui) gzBuildUI();
            if (typeof THREE === 'undefined' || !scene || !camera) return;
            const bar = document.getElementById('tf-bar');
            if (bar) bar.style.display = isPlaying ? 'none' : 'flex';
            const selKey = [...selectedRefs].join(',');
            if (selKey !== GZ.selKey) { GZ.selKey = selKey; GZ.anchor = null; GZ.single = null; }
            if (selKey !== GZ.sig) { GZ.sig = selKey; if (!GZ.drag) gzRefreshInfo(); }
            gzBuild();
            if (!GZ.root) return;
            const a = GZ.drag && GZ.drag.anchorLive ? GZ.drag.anchorLive : GZ.anchor;
            const show = !isPlaying && GZ.tool !== 'select' && a && selectedRefs.size > 0;
            const isMR = GZ.tool === 'move' || GZ.tool === 'rotate';
            GZ.root.visible = !!(show && isMR);
            GZ.scl.visible = !!(show && GZ.tool === 'scale');
            if (!show) return;
            const s = Math.max(0.05, camera.position.distanceTo(a.p) * 0.17);
            GZ.root.position.copy(a.p);
            if (GZ.local) GZ.root.quaternion.copy(a.q); else GZ.root.quaternion.identity();
            GZ.root.scale.set(s, s, s);
            GZ.mvG.visible = GZ.tool === 'move';
            GZ.rtG.visible = GZ.tool === 'rotate';
            GZ.pivotMark.visible = GZ.pivotMode;
            GZ.root.updateMatrixWorld(true);
            if (GZ.tool === 'scale') {
                const sg = GZ.single && GZ.single.cf && !GZ.pivotMode ? GZ.single : null;
                const live = GZ.drag && GZ.drag.sclLive ? GZ.drag.sclLive : null;
                for (const f of GZ.sclFaces) {
                    f.g.visible = !!sg;
                    if (!sg) continue;
                    const cfp = live ? live.p : sg.cf.p, cfr = live ? live.r : sg.cf.r, size = live ? live.size : sg.size;
                    const col = new THREE.Vector3(cfr[f.axis], cfr[3 + f.axis], cfr[6 + f.axis]);
                    f.g.position.set(cfp[0], cfp[1], cfp[2]).addScaledVector(col, f.sign * (size[f.axis] / 2 + s * 0.09));
                    f.g.scale.set(s, s, s);
                }
                GZ.sclCenter.position.copy(a.p);
                GZ.sclCenter.scale.set(s, s, s);
                GZ.scl.updateMatrixWorld(true);
            }
        }

        // ---- input ----
        const _gzRC = { rc: null, v: null };
        function gzRay(cx, cy) {
            const vp = document.getElementById('viewport');
            const rect = vp.getBoundingClientRect();
            if (!_gzRC.rc) { _gzRC.rc = new THREE.Raycaster(); _gzRC.v = new THREE.Vector2(); }
            _gzRC.v.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
            _gzRC.rc.setFromCamera(_gzRC.v, camera);
            return _gzRC.rc.ray;
        }
        function gzHit(cx, cy) {
            if (isPlaying || GZ.tool === 'select' || !GZ.anchor || !GZ.root || GZ.drag) return null;
            const list = GZ.tool === 'move' ? GZ.hitsMove : GZ.tool === 'rotate' ? GZ.hitsRot
                : (GZ.single && GZ.single.cf && !GZ.pivotMode ? GZ.hitsScl : GZ.hitsScl.filter(h => h.userData.h.type === 'uscale'));
            gzRay(cx, cy);
            const hits = _gzRC.rc.intersectObjects(list, false);
            return hits.length ? hits[0].object.userData.h : null;
        }
        function gzAxisParam(ray, o, dir) {
            const w0 = o.clone().sub(ray.origin);
            const b = dir.dot(ray.direction), d = dir.dot(w0), e = ray.direction.dot(w0);
            const den = 1 - b * b;
            if (Math.abs(den) < 1e-5) return null;
            return (b * e - d) / den;
        }
        function gzOnMouseDown(e) {
            if (e.button !== 0) return;
            const h = gzHit(e.clientX, e.clientY);
            if (!h) return;
            e.stopPropagation(); e.preventDefault();
            gzBegin(h, e.clientX, e.clientY);
            const mm = (ev) => { ev.stopPropagation(); gzUpdate(ev.clientX, ev.clientY); };
            const mu = (ev) => {
                ev.stopPropagation();
                window.removeEventListener('mousemove', mm, true); window.removeEventListener('mouseup', mu, true);
                gzEnd();
            };
            window.addEventListener('mousemove', mm, true);
            window.addEventListener('mouseup', mu, true);
        }
        function gzOnTouchStart(e) {
            if (e.targetTouches.length !== 1) return;
            const t0 = e.targetTouches[0];
            const h = gzHit(t0.clientX, t0.clientY);
            if (!h) return;
            e.stopPropagation(); e.preventDefault();
            const id = t0.identifier;
            gzBegin(h, t0.clientX, t0.clientY);
            const find = (ev) => Array.from(ev.touches).find(t => t.identifier === id);
            const tm = (ev) => { const t = find(ev); if (!t) return; ev.preventDefault(); ev.stopPropagation(); gzUpdate(t.clientX, t.clientY); };
            const te = (ev) => {
                if (find(ev)) return;     // a finger is still on the screen (the other one was lifted)
                ev.stopPropagation();
                window.removeEventListener('touchmove', tm, true); window.removeEventListener('touchend', te, true); window.removeEventListener('touchcancel', te, true);
                _lastTouchEndT = performance.now();    // don't treat the tail of the gesture as a selection tap
                gzEnd();
            };
            window.addEventListener('touchmove', tm, { capture: true, passive: false });
            window.addEventListener('touchend', te, true);
            window.addEventListener('touchcancel', te, true);
        }

        function gzBegin(h, cx, cy) {
            const a = GZ.anchor;
            const frameQ = GZ.local ? a.q.clone() : new THREE.Quaternion();
            const parts = GZ.pivotMode ? [] : gzParts().map(p => ({ ref: p.ref, mesh: p.mesh, M0: p.mesh.matrix.clone(), cf0: { p: p.mesh.userData.cfPos.slice(), r: p.mesh.userData.cfRot.slice() } }));
            const d = { h, tool: h.type, o: a.p.clone(), frameQ, parts, x0: cx, cur: { T: new THREE.Vector3(), Q: new THREE.Quaternion(), k: 1 }, anchorLive: { p: a.p.clone(), q: a.q.clone() } };
            const ray = gzRay(cx, cy);
            if (h.type === 'move') {
                d.dir = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)][h.axis].applyQuaternion(frameQ);
                d.t0 = gzAxisParam(ray, d.o, d.dir);
            } else if (h.type === 'rot') {
                d.dir = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)][h.axis].applyQuaternion(frameQ);
                const ref = Math.abs(d.dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
                d.b1 = new THREE.Vector3().crossVectors(d.dir, ref).normalize();
                d.b2 = new THREE.Vector3().crossVectors(d.dir, d.b1);
                d.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(d.dir, d.o);
                d.last = null; d.acc = 0;
                gzRotAngle(d, ray);
            } else if (h.type === 'scale') {
                const sg = GZ.single;
                const r = sg.cf.r;
                d.axisDir = new THREE.Vector3(r[h.axis], r[3 + h.axis], r[6 + h.axis]).multiplyScalar(h.sign);
                d.size0 = sg.size.slice();
                d.c0 = new THREE.Vector3(sg.cf.p[0], sg.cf.p[1], sg.cf.p[2]);
                d.faceP = d.c0.clone().addScaledVector(d.axisDir, sg.size[h.axis] / 2);
                d.t0 = gzAxisParam(ray, d.faceP, d.axisDir);
            }
            GZ.drag = d;
        }
        function gzRotAngle(d, ray) {
            const q = ray.intersectPlane(d.plane, new THREE.Vector3());
            if (!q) return;
            q.sub(d.o);
            const ang = Math.atan2(q.dot(d.b2), q.dot(d.b1));
            if (d.last === null) { d.last = ang; return; }
            let dl = ang - d.last;
            while (dl > Math.PI) dl -= 2 * Math.PI;
            while (dl < -Math.PI) dl += 2 * Math.PI;
            d.acc += dl; d.last = ang;
        }
        function gzDeltaMatrix(o, Q, T, k) {
            return new THREE.Matrix4().makeTranslation(o.x + T.x, o.y + T.y, o.z + T.z)
                .multiply(new THREE.Matrix4().makeRotationFromQuaternion(Q))
                .multiply(new THREE.Matrix4().makeScale(k, k, k))
                .multiply(new THREE.Matrix4().makeTranslation(-o.x, -o.y, -o.z));
        }
        function gzSetMesh(mesh, M) {
            mesh.matrix.copy(M);
            mesh.position.set(M.elements[12], M.elements[13], M.elements[14]);
            mesh.matrixWorldNeedsUpdate = true;
        }
        function gzUpdate(cx, cy) {
            const d = GZ.drag;
            if (!d) return;
            const ray = gzRay(cx, cy);
            const cur = d.cur;
            if (d.tool === 'move') {
                const t = gzAxisParam(ray, d.o, d.dir);
                if (t === null || d.t0 === null) return;
                cur.T.copy(d.dir).multiplyScalar(gzSnapV(t - d.t0, GZ.step.move));
            } else if (d.tool === 'rot') {
                gzRotAngle(d, ray);
                const stepRad = GZ.step.rot * Math.PI / 180;
                cur.Q.setFromAxisAngle(d.dir, gzSnapV(d.acc, stepRad));
            } else if (d.tool === 'uscale') {
                cur.k = Math.max(0.05, 1 + (cx - d.x0) / 160);
            } else if (d.tool === 'scale') {
                const t = gzAxisParam(ray, d.faceP, d.axisDir);
                if (t === null || d.t0 === null) return;
                const i = d.h.axis;
                let dl = t - d.t0;
                let ns = d.size0[i] + dl * (GZ.centered ? 2 : 1);
                ns = Math.max(0.05, GZ.snap && GZ.step.scale > 0 ? Math.round(ns / GZ.step.scale) * GZ.step.scale : ns);
                if (ns < 0.05) ns = 0.05;
                d.newSize = d.size0.slice(); d.newSize[i] = ns;
                d.shift = GZ.centered ? 0 : (ns - d.size0[i]) / 2;
                const sg = GZ.single, r = sg.cf.r;
                const c = d.c0.clone().addScaledVector(d.axisDir, d.shift);
                d.sclLive = { p: [c.x, c.y, c.z], r, size: d.newSize };
                const part = d.parts[0];
                if (part) {
                    const S = new THREE.Matrix4().makeScale(i === 0 ? ns / d.size0[0] : 1, i === 1 ? ns / d.size0[1] : 1, i === 2 ? ns / d.size0[2] : 1);
                    const Mn = new THREE.Matrix4().makeTranslation(d.axisDir.x * d.shift, d.axisDir.y * d.shift, d.axisDir.z * d.shift).multiply(part.M0).multiply(S);
                    gzSetMesh(part.mesh, Mn);
                }
                gzUpdateSelBox();
                return;
            }
            if (GZ.pivotMode) {
                d.anchorLive.p.copy(d.o).add(cur.T);
                d.anchorLive.q.copy(cur.Q).multiply(GZ.anchor.q);
                return;
            }
            const D = gzDeltaMatrix(d.o, cur.Q, cur.T, cur.k);
            for (const p of d.parts) gzSetMesh(p.mesh, D.clone().multiply(p.M0));
            d.anchorLive.p.copy(d.o).add(cur.T);
            if (d.tool === 'rot') d.anchorLive.q.copy(cur.Q).multiply(GZ.anchor.q);
            gzUpdateSelBox();
        }
        function gzUpdateSelBox() {
            if (window._selBox) for (const b of window._selBox.children) { try { b.update(); } catch (e) { emuWarn('swallow:gz-selbox', 'selbox: ' + _errText(e)); } }
        }

        // ---- commit ----
        const _gzNear = (v) => Math.abs(v) < 1e-9;
        async function gzEnd() {
            const d = GZ.drag;
            GZ.drag = null;
            if (!d) return;
            const cur = d.cur;
            let ops = null, inv = null, needReload = false;
            const tl = cur.T.toArray();
            if (GZ.pivotMode && d.tool !== 'uscale') {
                if (_gzNear(cur.T.lengthSq()) && Math.abs(cur.Q.w) > 0.999999999) return;
                const sg = GZ.single;
                if (!sg) return;
                const newP = d.anchorLive.p, newR = gzQuatM3(d.anchorLive.q);
                const oldP = GZ.anchor.p, oldR = gzQuatM3(GZ.anchor.q);
                if (sg.cf) {
                    const toOff = (pw, rw) => {
                        const R = sg.cf.r, rel = [pw.x - sg.cf.p[0], pw.y - sg.cf.p[1], pw.z - sg.cf.p[2]];
                        const lp = [R[0] * rel[0] + R[3] * rel[1] + R[6] * rel[2], R[1] * rel[0] + R[4] * rel[1] + R[7] * rel[2], R[2] * rel[0] + R[5] * rel[1] + R[8] * rel[2]];
                        const lr = [0, 0, 0, 0, 0, 0, 0, 0, 0];
                        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) lr[i * 3 + j] += R[k * 3 + i] * rw[k * 3 + j];
                        return { p: lp, r: lr };
                    };
                    ops = [{ ref: sg.ref, pivotOffset: toOff(newP, newR) }];
                    inv = [{ ref: sg.ref, pivotOffset: sg.hasPO ? toOff(oldP, oldR) : null }];
                } else {
                    ops = [{ ref: sg.ref, worldPivot: { p: newP.toArray(), r: newR } }];
                    inv = [{ ref: sg.ref, worldPivot: { p: oldP.toArray(), r: oldR } }];
                }
            } else if (d.tool === 'scale') {
                if (!d.newSize) return;
                const sg = GZ.single, c = d.sclLive.p;
                ops = [{ ref: sg.ref, cframe: { p: c, r: sg.cf.r }, size: d.newSize }];
                inv = [{ ref: sg.ref, cframe: { p: sg.cf.p, r: sg.cf.r }, size: sg.size }];
                needReload = true;
            } else {
                const trivial = _gzNear(cur.T.lengthSq()) && Math.abs(cur.Q.w) > 0.999999999 && Math.abs(cur.k - 1) < 1e-9;
                if (trivial) return;
                const R = gzQuatM3(cur.Q);
                const Rt = [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
                const tops = gzTopRefs();
                ops = tops.map(ref => ({ ref, delta: { r: R, t: tl, pivot: d.o.toArray(), k: cur.k } }));
                const o2 = d.o.clone().add(cur.T);
                inv = tops.map(ref => ({ ref, delta: { r: Rt, t: [-tl[0], -tl[1], -tl[2]], pivot: o2.toArray(), k: 1 / cur.k } }));
                needReload = cur.k !== 1;
                // cache of mesh poses — for the next gesture without reloading the scene
                if (!needReload) {
                    for (const p of d.parts) {
                        const D = p.mesh.matrix.clone().multiply(p.M0.clone().invert());
                        const cf = new THREE.Matrix4().set(p.cf0.r[0], p.cf0.r[1], p.cf0.r[2], p.cf0.p[0], p.cf0.r[3], p.cf0.r[4], p.cf0.r[5], p.cf0.p[1], p.cf0.r[6], p.cf0.r[7], p.cf0.r[8], p.cf0.p[2], 0, 0, 0, 1);
                        const e = D.multiply(cf).elements;
                        p.mesh.userData.cfPos = [e[12], e[13], e[14]];
                        p.mesh.userData.cfRot = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
                    }
                }
            }
            if (!ops) return;
            const ok = await gzPost(ops);
            if (!ok) { await reloadScene(); gzRefreshInfo(); return; }
            GZ.undo.push({ ops, inv }); if (GZ.undo.length > 100) GZ.undo.shift();
            GZ.redo = [];
            gzSyncUI();
            if (needReload) await reloadScene();
            highlightSelected(selectedRef);
            GZ.sig += '*';              // force re-reading the pivot/bounds
            gzRefreshPanel();
        }
        async function gzPost(ops) {
            const r = await api('POST', '/api/transform', { ops });
            if (!r.ok) notify(r.error || t('notify_error'), 'err');
            return !!r.ok;
        }
        async function gzRefreshPanel() {
            if (selectedRef === null) return;
            const r = await api('GET', '/api/instance/' + selectedRef);
            if (r.ok && r.props && r.props.Position) renderProps(r);
        }
        async function gzUndo() {
            if (GZ.busy || !GZ.undo.length || isPlaying) return;
            GZ.busy = true;
            const e = GZ.undo.pop();
            if (await gzPost(e.inv)) { GZ.redo.push(e); await reloadScene(); highlightSelected(selectedRef); GZ.sig += '*'; gzRefreshPanel(); }
            GZ.busy = false; gzSyncUI();
        }
        async function gzRedo() {
            if (GZ.busy || !GZ.redo.length || isPlaying) return;
            GZ.busy = true;
            const e = GZ.redo.pop();
            if (await gzPost(e.ops)) { GZ.undo.push(e); await reloadScene(); highlightSelected(selectedRef); GZ.sig += '*'; gzRefreshPanel(); }
            GZ.busy = false; gzSyncUI();
        }
        async function gzResetPivot() {
            const sg = GZ.single;
            if (!sg || !sg.cf || !GZ.anchor) { notify(_gzT('Pivot сбрасывается у одной детали', 'Reset works on a single part'), 'warn'); return; }
            const R = sg.cf.r, a = GZ.anchor;
            const rel = [a.p.x - sg.cf.p[0], a.p.y - sg.cf.p[1], a.p.z - sg.cf.p[2]];
            const q = gzQuatM3(a.q);
            const lr = [0, 0, 0, 0, 0, 0, 0, 0, 0];
            for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) lr[i * 3 + j] += R[k * 3 + i] * q[k * 3 + j];
            const old = { p: [R[0] * rel[0] + R[3] * rel[1] + R[6] * rel[2], R[1] * rel[0] + R[4] * rel[1] + R[7] * rel[2], R[2] * rel[0] + R[5] * rel[1] + R[8] * rel[2]], r: lr };
            const ops = [{ ref: sg.ref, pivotOffset: null }], inv = [{ ref: sg.ref, pivotOffset: sg.hasPO ? old : null }];
            if (await gzPost(ops)) { GZ.undo.push({ ops, inv }); GZ.redo = []; GZ.sig += '*'; await reloadScene(); highlightSelected(selectedRef); }
            gzSyncUI();
        }
        function gzOnKey(e) {
            const tg = e.target;
            if (tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || (tg.closest && tg.closest('.cm-editor')) || tg.isContentEditable)) return;
            if (!(e.ctrlKey || e.metaKey) || isPlaying) return;
            const k = (e.key || '').toLowerCase();
            if (k === 'z' && !e.shiftKey) { if (GZ.undo.length) { e.preventDefault(); gzUndo(); } }
            else if (k === 'y' || (k === 'z' && e.shiftKey)) { if (GZ.redo.length) { e.preventDefault(); gzRedo(); } }
        }

        // ============ MOBILE UI: two modes — «Scene» and «Panels» ============
        // The desktop layout (3 columns + Output) left the 3D viewport ~17% of the screen on a phone, and Properties
        // slid off the edge. On a phone (touch + short screen side ≤ 700px) the body.m-ui class is enabled:
        // «Scene» — the viewport fullscreen, «Panels» — Objects / Properties / Script / Output fullscreen.
        // All existing buttons and handlers are the same, only the layout changes. ?mobile=1 / ?mobile=0 — force it.
        const MUI = { on: false, mode: 'scene', panel: 'explorer', fullH: 0, fullW: 0, built: false, lang: '' };
        function muiIsPhone() {
            const q = new URLSearchParams(location.search).get('mobile');
            if (q === '1') return true;
            if (q === '0') return false;
            return matchMedia('(pointer: coarse)').matches && Math.min(screen.width || innerWidth, screen.height || innerHeight) <= 700;
        }
        function muiBuild() {
            if (MUI.built) return;
            MUI.built = true;
            const tb = document.getElementById('toolbar-top');
            const main = document.getElementById('main');
            // ☰ — expands all the other top bar buttons
            const menu = document.createElement('button');
            menu.id = 'm-menu-btn'; menu.className = 'm-keep'; menu.textContent = '☰';
            menu.addEventListener('click', (e) => { e.stopPropagation(); document.body.classList.toggle('m-menu-open'); });
            tb.insertBefore(menu, tb.firstChild);
            for (const el of [document.getElementById('play-btn'), tb.querySelector('button[onclick="saveFile()"]')]) if (el) el.classList.add('m-keep');
            // pressing any button in the expanded menu closes it (except «File» — it has its own dropdown)
            tb.addEventListener('click', (e) => {
                const b = e.target.closest('button');
                if (!b || b.id === 'm-menu-btn' || b.id === 'file-menu-btn') return;
                setTimeout(() => document.body.classList.remove('m-menu-open'), 0);
            });
            document.addEventListener('click', (e) => {
                if (document.body.classList.contains('m-menu-open') && !e.target.closest('#toolbar-top, #file-menu')) document.body.classList.remove('m-menu-open');
            }, true);
            // sub-tabs of the «Panels» mode
            const sub = document.createElement('div');
            sub.id = 'm-subtabs';
            for (const p of ['explorer', 'props', 'script', 'output']) {
                const b = document.createElement('button'); b.dataset.p = p;
                b.addEventListener('click', () => muiSetPanel(p));
                sub.appendChild(b);
            }
            main.appendChild(sub);
            // bottom navigation: Scene / Panels
            const nav = document.createElement('div');
            nav.id = 'm-nav';
            for (const m of ['scene', 'panels']) {
                const b = document.createElement('button'); b.dataset.m = m;
                b.addEventListener('click', () => muiSetMode(m));
                nav.appendChild(b);
            }
            document.body.appendChild(nav);
            // panels are unavailable in Play — a separate button shows/hides the floating Output
            const out = document.createElement('button');
            out.id = 'm-out-toggle';
            out.addEventListener('click', () => document.body.classList.toggle('m-out-open'));
            document.body.appendChild(out);
            muiRelabel();
        }
        function muiRelabel() {
            MUI.lang = LANG;
            const nm = { scene: _gzT('🎬 Сцена', '🎬 Scene'), panels: _gzT('📋 Панели', '📋 Panels') };
            const pn = { explorer: _gzT('🌳 Объекты', '🌳 Objects'), props: _gzT('🧩 Свойства', '🧩 Properties'), script: _gzT('📜 Скрипт', '📜 Script'), output: _gzT('📟 Вывод', '📟 Output') };
            const ot = document.getElementById('m-out-toggle'); if (ot) { ot.textContent = _gzT('Лог', 'Log'); ot.title = _gzT('Показать/скрыть вывод (Output)', 'Show/hide Output'); }
            document.querySelectorAll('#m-nav button').forEach(b => { b.textContent = nm[b.dataset.m]; });
            document.querySelectorAll('#m-subtabs button').forEach(b => { b.textContent = pn[b.dataset.p]; });
        }
        function muiApply() {
            const c = document.body.classList;
            c.toggle('m-ui', MUI.on);
            c.toggle('m-scene', MUI.on && MUI.mode === 'scene');
            c.toggle('m-panels', MUI.on && MUI.mode === 'panels');
            for (const p of ['explorer', 'props', 'script', 'output']) c.toggle('m-p-' + p, MUI.on && MUI.panel === p);
            document.querySelectorAll('#m-nav button').forEach(b => b.classList.toggle('active', b.dataset.m === MUI.mode));
            document.querySelectorAll('#m-subtabs button').forEach(b => b.classList.toggle('active', b.dataset.p === MUI.panel));
            if (!MUI.on) { c.remove('m-menu-open', 'm-kb', 'm-playing', 'm-out-open'); document.body.style.removeProperty('--m-vh'); document.body.style.removeProperty('--m-top'); }
        }
        function muiSetMode(m) {
            if (MUI.mode === m) return;
            MUI.mode = m;
            document.body.classList.remove('m-menu-open');
            muiApply();
            if (m === 'panels') muiSetPanel(MUI.panel);
            else window.dispatchEvent(new Event('resize'));        // the viewport is visible again — let it recompute the canvas size
            muiMeasure();
        }
        function muiSetPanel(p) {
            MUI.panel = p;
            if (p === 'props' || p === 'script') switchTab(p);     // rightpanel itself is one — it shows the needed one of the two tabs
            muiApply();
            if (p === 'script') refreshCM();
            if (p === 'output') renderLuaOutput();
            muiMeasure();
        }
        // Keyboard: everything used to «shift» — the browser pans the visual viewport while the fixed/100dvh layout stays.
        // Bind the page body to visualViewport: in «Panels» it shrinks to the visible area (property/script fields
        // stay above the keyboard), in «Scene»/Play the height doesn't change (the keyboard just covers the bottom, 3D isn't squashed).
        function muiMeasure() {
            if (!MUI.on) return;
            const vv = window.visualViewport;
            const h = vv ? vv.height : innerHeight, w = vv ? vv.width : innerWidth, top = vv ? vv.offsetTop : 0;
            const ae = document.activeElement;
            const editing = !!(ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable || (ae.closest && ae.closest('.cm-editor'))));
            if (!editing || !MUI.fullH || Math.abs(w - MUI.fullW) > 40) { MUI.fullH = Math.round(h); MUI.fullW = Math.round(w); }
            const kb = editing && h < MUI.fullH - 100;
            const shrink = kb && MUI.mode === 'panels';
            document.body.classList.toggle('m-kb', !!kb);
            document.body.style.setProperty('--m-vh', (shrink ? Math.round(h) : MUI.fullH) + 'px');
            document.body.style.setProperty('--m-top', Math.round(top) + 'px');
            if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
        }
        function muiDetect() {
            const on = muiIsPhone();
            if (on) muiBuild();
            if (on !== MUI.on) { MUI.on = on; muiApply(); }
            muiMeasure();
        }
        function muiTick() {
            if (!MUI.on) return;
            const was = document.body.classList.contains('m-playing');
            document.body.classList.toggle('m-playing', !!isPlaying);
            // panels hid/came back — the viewport changed size without a resize event: recompute the canvas and the GUI
            if (was !== !!isPlaying) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
            if (isPlaying && MUI.mode !== 'scene') muiSetMode('scene');
            if (MUI.lang !== LANG) muiRelabel();
        }
        // switchTab (including from selectRef(script)) remembers the selected sub-tab and switches it in «Panels» mode
        const _muiSwitchTab = switchTab;
        switchTab = function (n) {
            _muiSwitchTab.apply(this, arguments);
            if (MUI.on && (n === 'props' || n === 'script')) { MUI.panel = n; if (MUI.mode === 'panels') muiApply(); }
        };
        // Start — after the whole script has run (LANG and other consts are not declared yet further down the file)
        setTimeout(() => {
            muiDetect();
            window.addEventListener('resize', muiDetect);
            window.addEventListener('orientationchange', () => {
                const ae = document.activeElement;
                if (!(ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) MUI.fullH = 0;   // with the keyboard open we don't lose the «without it» height
                setTimeout(muiDetect, 300);
            });
            if (window.visualViewport) { window.visualViewport.addEventListener('resize', muiMeasure); window.visualViewport.addEventListener('scroll', muiMeasure); }
            document.addEventListener('focusin', () => { muiMeasure(); setTimeout(muiMeasure, 350); });
            document.addEventListener('focusout', () => setTimeout(muiMeasure, 150));
            setInterval(muiTick, 250);
        }, 0);

        // ============ BUILD LABEL ============
        // Change the string on every edit — it shows in Output that the WebView
        // loaded the fresh script.js and not a cached one.
        const BUILD_LABEL = '2026-11-10 · tween-easing';
        window.BUILD_LABEL = BUILD_LABEL;

        // ============ I18N ============
        const I18N = {
            en: {
                tb_lang_title: 'Switch language',
                gui_scale: 'GUI scale',
                gui_scale_auto: 'GUI scale: auto-fit to the screen',
                stop_title: 'Stop',
                no_output: '(no output)',
                pub_ver_published: 'Published',
                pub_ver_saved: 'Saved',
                add_search_ph: 'Search class…',
                menu_file: '📁 File',
                menu_new: 'New',
                menu_open_file: 'Open from file…',
                menu_open_roblox: 'Open from Roblox…',
                menu_save: 'Save',
                menu_save_note: 'files only',
                menu_save_as: 'Save as .rbxl…',
                menu_import: 'Import model (.rbxm)…',
                menu_export: 'Export selection (.rbxm)…',
                ui_explorer: 'Explorer',
                ui_properties: 'Properties',
                ui_script_tab: 'Script',
                ui_output: 'Output',
                ui_out_all: 'All',
                ui_out_server: '🖥️ Server',
                ui_out_client: '💻 Client',
                ui_out_filter_title: 'Filter by runtime',
                ui_out_clear: 'Clear',
                tb_view: '👤 View',
                tb_view_title: 'First / third person',
                q_low: 'Low',
                q_med: 'Med',
                q_high: 'High',
                mv_ghost_n: '📦 {n} objects',
                mv_failed: 'Could not move',
                mv_done: 'Moved objects: {n}',
                mv_skipped: ' (skipped {n})',
                mv_none: 'Nothing moved',
                exp_asset_start: 'Exporting {label} {id}…',
                exp_asset_fail: 'Could not fetch asset {id}: {err}',
                exp_asset_fail_http: 'Could not fetch asset {id} (HTTP {status})',
                exp_shared: 'Sent: {name} ({kb} KB)',
                exp_saved: 'Saved: {name} ({kb} KB)',
                exp_error: 'Export error: {msg}',
                exp_generic_err: 'error',
                exp_longpress: 'long press: export file {id}',
                mesh_failed_n: 'Unparsed meshes: {n}',
                mesh_failed_none: 'No unparsed meshes yet (run Play first)',
                exp_assets_start: 'Exporting {n} assets…',
                exp_assets_fail: 'Could not fetch assets: {err}',
                exp_assets_missing: 'Not received: {list}',
                exp_assets_saved: 'Saved: {name} ({kb} KB, assets: {n})',
                av_step_status: 'Asking Roblox for the model status',
                av_step_wait: 'Waiting for Roblox to generate the model',
                av_step_download: 'Downloading obj/mtl/textures',
                av_step_add: 'Adding to the scene',
                av_step_save: 'Choose where to save',
                av_err_empty_geom: 'The model was parsed but the geometry is empty (0 vertices) — Roblox may have changed the OBJ format',
                av_err_scene_not_ready: 'The 3D scene is not ready yet, try again in a second',
                av_err_not_saved: 'The model was added to the viewport only (visually) and was NOT saved as a scene object: no project is open (.rbxl/.rbxlx). Open or create a project file, then import the avatar again.',
                lp_title: 'Sign in to Roblox',
                lp_text: 'Sign in to open your experiences, download places and publish changes right from the app.',
                lp_f1: '📁 All your experiences in one list',
                lp_f2: '⬇ Download places in one tap',
                lp_f3: '☁ Publish from the editor',
                lp_btn: 'Sign in with Roblox',
                lp_later: 'Not now',
                lp_never: 'Don\'t show this again',
                lp_note: 'Your sign-in is stored on this device only.',
                err_3d: '3D: error',
                ui_btn_title: 'Text, button and splitter sizes',
                ui_text: 'Text',
                ui_buttons: 'Buttons and fields',
                ui_splitters: 'Panel splitters',
                ui_scrollbars: 'Scrollbars',
                ui_auto: 'auto',
                ui_reset: 'Reset',
                ui_close: 'Close',
                cam_third: 'Third person',
                cam_first: 'First person (eyes)',
                log_draco_lod0: 'Draco: using LOD0 ({n} of {total} faces)',
                log_play_account: 'Account: {name} (id {id})',
                log_play_guest: 'No Roblox account — default avatar',
                log_play_avatar_ok: 'Player avatar loaded',
                log_play_avatar_fail: 'Could not load player avatar ({msg}) — default avatar',
                log_outfit_applied: 'Costume: {n} item(s) shown on the character',
                warn_sky_failed: 'Could not load the map skybox — using sky color',
                log_mesh_load_failed: 'Mesh {id}: load failed ({msg}), using approximation',
                log_cloth_loaded: 'Clothing: loaded {n} of {total} layer(s)',
                asset_fail_reason: 'Asset {id} did not load: {reason}',
                asset_not_image: 'Asset {id}: the server returned "{type}", not an image',
                asset_decode_failed: 'Asset {id}: the browser could not decode the image ({type})',
                lua_compile_error: 'compile error: ',
                lua_run_aborted: 'Lua run aborted: ',
                lua_scripts_no_reply: '/api/scripts did not respond',
                lua_no_scripts: 'No enabled Script/LocalScript in the map',
                lua_fengari_fail: 'fengari failed to load — check your internet',
                lua_vm_fail_notify: 'Lua VM (fengari) failed to load — check your internet',
                lua_instances_no_reply: '/api/all_instances did not respond',
                notify_editor_unavailable: 'Script editor unavailable (CodeMirror failed to load)',
                confirm_discard_unsaved: 'The current scene (if unsaved) will be replaced with an empty one. Continue?',
                notify_new_scene: 'New Baseplate scene created',
                notify_download_cancelled: 'Download cancelled',
                notify_loading_model: 'Loading model…',
                notify_import_failed: 'Import failed: ',
                notify_import_error: 'Import error',
                notify_import_net: 'Network error during import',
                notify_reading_file: 'Reading file…',
                notify_read_error: 'File read error: ',
                notify_archive_failed: 'Could not read the archive',
                av_net_error: 'Network/server: ',
                av_status_failed: 'Could not request the status',
                av_roblox_failed: 'Roblox could not generate a model for this User ID',
                av_timeout: 'Roblox is taking too long to prepare the model — try again a bit later',
                av_download_error: 'Download error: ',
                av_download_failed: 'Could not download the files',
                av_import_failed: 'Import failed: ',
                av_zip_android: 'Saving .zip is only available in the Android app (in desktop mode the file is already written next to app.py: {path})',
                tb_new: '🆕 New', tb_new_title: 'New scene (Baseplate)',
                tb_open: '📂 Open', tb_open_title: 'Open file (Ctrl+O)',
                tb_save: '💾 Save', tb_save_title: 'Save (Ctrl+S)',
                tb_saveas: '💾 As...', tb_saveas_title: 'Save as',
                tb_import: '📥 Import', tb_import_title: 'Import a model (.rbxm) into the scene',
                tb_export: '📤 Export', tb_export_title: 'Export the selected objects to a model (.rbxm)',
                exp_multisel_title: 'Multi-select mode: tap adds/removes objects (Ctrl+click and Shift+click also work)',
                rbxm_export_title: 'Export {n} object(s) to .rbxm',
                notify_rbxm_exported: '📤 Exported: {n} object(s)',
                notify_rbxm_imported: '📥 Imported: {n} object(s)',
                notify_rbxm_warn: '⚠ {msg}',
                tb_add: '➕ Add', tb_addobj_title: 'Add object',
                tb_delete: '🗑 Delete', tb_delete_title: 'Delete (Delete)',
                tb_refresh: '🔄 Refresh', tb_refresh_title: 'Refresh scene (F5)',
                tb_publish: '☁ Publish', tb_publish_title: 'Publish', tb_places: '🌍 Places', tb_places_title: 'Places (worlds) of this experience', pl_title: '🌍 Places of this experience', pl_none: 'Open the experience through “Open from Roblox” first — then you can switch between its places here.', pl_current: 'open now', pl_note: 'Unsaved changes in the current place will be lost.', pl_loading: 'Loading places…',
                tb_download: '🏠 Start', tb_download_title: 'Start screen: recent files and your Roblox experiences',
                dl_hint: 'Uses your Roblox sign-in (Account), like Studio. You need edit access to the place or it must be copyable.', cookie_ph: '.ROBLOSECURITY value', cookie_btn: 'Sign in with cookie', cookie_help: 'Desktop sign-in: in your browser, signed in to roblox.com, open DevTools → Application → Cookies → .ROBLOSECURITY and paste the value. Treat it like a password: it gives full account access. It is stored only on this device.', cookie_ok: '✅ Signed in as {name}', cookie_bad: 'Sign-in failed',
                st_new: 'New Experience', st_recents: 'Recents', st_home: 'Home', st_experiences: 'Experiences', st_templates: 'Templates', st_archive: 'Archive', st_recent_h: 'My Recent Experiences', st_tpl_h: 'Open a Template', st_banner_t: 'Pick up where you left off', st_banner_p: 'Open a file, download one of your experiences from Roblox, or start from a template.', st_modified: 'Modified {d}', st_opened: 'Opened {d}', st_local: 'Local', st_refresh: 'Refresh', st_close: 'Close', st_remove: 'Remove from recents?', st_tpl_base: 'Baseplate', st_tpl_empty: 'Empty scene', st_tpl_sub: 'Template', st_menu: 'Remove from recents', st_studio: 'Studio games', st_studio_pill: 'Studio', st_studio_empty: 'The studio game list is empty. Add games to studio_games.json in the repository (groupId or games).', st_studio_group_err: 'Could not load group games: {err}', st_studio_login: 'Sign in to your Roblox account (Experiences tab) — the games of your groups will appear here automatically.', st_studio_none_auto: 'No games found in your groups. Only groups where you can edit games are shown.',
                start_title: 'Start', start_welcome: 'Welcome, {name}', start_recent: 'Recent', start_new: 'New scene', start_open: 'Open file…', start_file: 'File', start_roblox: 'Roblox', start_err: 'Could not load your experiences: {err}',
                exp_title: 'My Experiences', exp_loading: 'Loading experiences…', exp_search: 'Search…', exp_empty: 'Nothing found', exp_login_needed: 'Sign in to Roblox first (Account) to see your experiences.', exp_private: 'Private', exp_public: 'Public', exp_by_id: 'By Place ID…', exp_pick_place: 'This experience has several places. Pick one:', pub_origin: 'Opened from Roblox: {name} (Place {id}). IDs are prefilled.',
                dl_title: '⬇ Download place', dl_place: 'Place ID', dl_version: 'Version (optional)', dl_btn: 'Download', dl_discard: 'Unsaved changes in the current scene will be lost. Continue?', dl_ok: '✅ Place loaded: {n} objects', dl_loading: 'Downloading the latest version…',
                tb_account: '👤 Account', tb_account_title: 'Roblox account and Open Cloud API key',
                tb_grid: '📏 Grid',
                tb_panels: '📐 Panels',
                tb_play: '▶ Play', tb_play_title: 'Run physics simulation',
                tb_resetcam: '🏠 Reset', tb_resetcam_title: 'Reset camera',
                tb_topview: '⬆ Top', tb_topview_title: 'Top view',
                tb_frontview: '📷 Front', tb_frontview_title: 'Front view',
                tb_rightview: '➡ Right', tb_rightview_title: 'Right view',
                tb_teleport: '🎯 Go to', tb_teleport_title: 'Teleport camera to selected object',
                tb_helpers_title: 'Grid and axes',
                tb_resetlayout_title: 'Reset panel sizes',
                exp_collapse_title: 'Collapse all',
                exp_expand_title: 'Expand all',
                exp_search_ph: '🔍 Search...',
                vp_hint: '🖱️ LMB — rotate | 🖱️ RMB — pan | 🖱️ Wheel — render distance<br>⌨️ WASD — move | F — focus | Esc — deselect',
                pad_up_title: 'Up',
                pad_down_title: 'Down',
                pad_jump_title: 'Jump',
                props_placeholder: '← Select an object',
                script_none_selected: 'No script selected',
                script_save_btn: '💾 Save script',
                notify_quality: '🎨 Quality: ',
                notify_layout_reset: '📐 Panel sizes reset',
                notify_camera_reset: '🏠 Camera reset',
                notify_topview: '⬆ Top view',
                notify_frontview: '📷 Front view',
                notify_rightview: '➡ Right view',
                notify_teleport_no_selection: 'Select an object in Explorer first',
                notify_teleported: '🎯 Teleported to selected object',
                notify_stop_play_first: 'Stop Play first, then refresh the scene',
                notify_scene_loaded: '🔄 Scene: {n} objects',
                notify_scene_of: ' (of {total})',
                notify_helpers_on: '📏 Grid and axes: ON',
                notify_helpers_off: '📏 Grid and axes: OFF',
                notify_spawn_not_found: 'SpawnLocation not found in file — spawning near current camera',
                notify_cannon_not_ready: "Cannon.js hasn't loaded yet, wait a second and try again",
                notify_no_geometry: 'No geometry near the spawn — nothing to run',
                notify_play_started: '▶ Play: {n} physics bodies',
                notify_stop: '⏹ Stop',
                notify_script_none: 'No script selected',
                notify_script_saved: '✅ Script saved',
                notify_focus: '🎯 Focused on object',
                notify_loaded_count: '✅ {n} objects',
                notify_error: 'Error',
                fb_saveas_title: '💾 Save as',
                fb_open_title: '📂 Open',
                fb_name_ph: 'file.rbxl',
                btn_save: 'Save',
                btn_cancel: 'Cancel',
                btn_publish: 'Publish',
                notify_saved_simple: '💾 Saved',
                notify_save_cancelled: 'Save cancelled or failed',
                notify_enter_name: 'Enter a name',
                add_name_ph: 'Name',
                add_parent_label: 'Parent:',
                btn_add: 'Add',
                notify_not_selected: 'Nothing selected',
                notify_deleted: '🗑 Deleted',
                notify_published: '✅ Published!',
                notify_saved_original: '💾 Saved to the original file',
                notify_save_original_failed: '⚠️ Could not write to the original file: {err}. Use “Save As”.',
                upd_title: '🚀 New version available',
                upd_text: 'Version {ver} has been released. Update the app to get the latest features and fixes.',
                upd_go: 'Go',
                upd_later: 'Later',
                notify_quickadd: '✅ {cls} added',
                avatar_title: '🧍 3D Avatar',
                avatar_title_uid: '🧍 3D Avatar by User ID',
                avatar_login_needed: 'To download a NEW avatar by User ID, you need to sign in to your Roblox account.',
                avatar_login_btn: 'Sign in via Roblox',
                avatar_login_android_only: 'Sign-in is only available in the Android app.',
                avatar_import_scene: '🎬 Import to scene',
                avatar_download_zip: '💾 Download .zip',
                avatar_import_file: '📁 Import from file (.zip)',
                avatar_logout: 'Log out',
                avatar_uid_ph: 'Roblox User ID',
                avatar_enter_uid: 'Enter a numeric Roblox User ID',
                avatar_added_to_scene: '✅ Avatar added to scene',
                avatar_saved: '✅ Avatar saved',
                avatar_save_cancelled: 'Save cancelled',
                account_title: '👤 Roblox Account',
                acc_asset_title: 'Download asset by ID (mesh, texture, sound)',
                acc_asset_ph: 'MeshId / Asset ID (e.g. 80841113310862)',
                acc_asset_btn: '⬇ Download',
                acc_asset_bad: 'Enter a numeric asset ID',
                acc_asset_failed: '↯ Insert unparsed meshes (IDs can be separated by spaces)',
                account_section_login: 'Roblox login (cookie)',
                account_section_apikey: 'Open Cloud API key',
                apikey_desc: 'Create a key at <a href="https://create.roblox.com/dashboard/credentials" target="_blank">create.roblox.com/dashboard/credentials</a> with read-only Asset Delivery access and paste it here — needed for sounds/images in Play (Roblox requires auth for AssetDelivery since April 2025).',
                apikey_status_set: '✅ Key saved (…{last4})',
                apikey_status_set_env: ' — set via ROBLOX_API_KEY environment variable on the server',
                apikey_status_unset: '⚠️ Key not set — sounds/images from the server won\'t load.',
                apikey_placeholder: 'Paste API key',
                apikey_save: '💾 Save',
                apikey_delete: '🗑 Delete',
                apikey_validate: '🔎 Check',
                apikey_validating: 'Checking…',
                apikey_valid: '✅ Key works',
                apikey_invalid: '❌ Key rejected (401/403) — check it was created with Asset Delivery read access and hasn\'t expired.',
                warn_texture_failed: 'Failed to load part texture (assetId={id})',
                warn_sound_failed: 'Failed to load sound "{name}" ({src})',
                warn_image_failed: 'Failed to load image "{name}" ({src})',
                apikey_empty: 'Key is empty',
                apikey_saved_notify: '✅ Key saved (…{last4})',
                apikey_deleted_notify: 'Key deleted',
                apikey_error: 'Error: {msg}',
                acc_username_ph: 'Roblox nickname',
                acc_get_id_btn: '🔍 Get ID',
                acc_uid_ph: 'Roblox User ID (filled in automatically)',
                acc_enter_username: 'Enter a nickname',
                acc_id_found: '✅ ID found: {id} ({name})',
                acc_user_not_found: 'User not found',
                acc_request_error: 'Request error: {msg}',
                avatar_progress_title: '🧍 Downloading 3D avatar',
                avatar_progress_back: 'Back',
                avatar_progress_cancel: 'Cancel',
                acc_login_done: '✅ Signed in',
                acc_login_failed: 'Sign-in failed',
                preview_listen: 'Listen',
                preview_stop: 'Stop',
            },
            ru: {
                tb_lang_title: 'Сменить язык',
                gui_scale: 'Масштаб интерфейса',
                gui_scale_auto: 'Масштаб интерфейса: авто по размеру экрана',
                stop_title: 'Стоп',
                no_output: '(нет вывода)',
                pub_ver_published: 'Опубликовать (Published)',
                pub_ver_saved: 'Только сохранить (Saved)',
                add_search_ph: 'Поиск класса…',
                menu_file: '📁 Файл',
                menu_new: 'Новый',
                menu_open_file: 'Открыть из файла…',
                menu_open_roblox: 'Открыть из Roblox…',
                menu_save: 'Сохранить',
                menu_save_note: 'только файлы',
                menu_save_as: 'Сохранить как .rbxl…',
                menu_import: 'Импорт модели (.rbxm)…',
                menu_export: 'Экспорт выделенного (.rbxm)…',
                ui_explorer: 'Проводник',
                ui_properties: 'Свойства',
                ui_script_tab: 'Скрипт',
                ui_output: 'Вывод',
                ui_out_all: 'Все',
                ui_out_server: '🖥️ Сервер',
                ui_out_client: '💻 Клиент',
                ui_out_filter_title: 'Фильтр по среде выполнения',
                ui_out_clear: 'Очистить',
                tb_view: '👤 Вид',
                tb_view_title: 'Вид от 1-го / 3-го лица',
                q_low: 'Низ.',
                q_med: 'Сред.',
                q_high: 'Выс.',
                mv_ghost_n: '📦 {n} объектов',
                mv_failed: 'Не удалось перенести',
                mv_done: 'Перенесено объектов: {n}',
                mv_skipped: ' (пропущено {n})',
                mv_none: 'Ничего не перенесено',
                exp_asset_start: 'Экспорт {label} {id}…',
                exp_asset_fail: 'Не удалось получить ассет {id}: {err}',
                exp_asset_fail_http: 'Не удалось получить ассет {id} (HTTP {status})',
                exp_shared: 'Отправлено: {name} ({kb} КБ)',
                exp_saved: 'Сохранено: {name} ({kb} КБ)',
                exp_error: 'Ошибка экспорта: {msg}',
                exp_generic_err: 'ошибка',
                exp_longpress: 'долгое нажатие: экспорт файла {id}',
                mesh_failed_n: 'Неразобранных мешей: {n}',
                mesh_failed_none: 'Неразобранных мешей пока нет (сначала запусти Play)',
                exp_assets_start: 'Экспорт {n} ассетов…',
                exp_assets_fail: 'Не удалось получить ассеты: {err}',
                exp_assets_missing: 'Не получены: {list}',
                exp_assets_saved: 'Сохранено: {name} ({kb} КБ, ассетов: {n})',
                av_step_status: 'Запрашиваю статус модели у Roblox',
                av_step_wait: 'Жду, пока Roblox сгенерирует модель',
                av_step_download: 'Скачиваю obj/mtl/текстуры',
                av_step_add: 'Добавляю на сцену',
                av_step_save: 'Выберите, куда сохранить',
                av_err_empty_geom: 'Модель распарсилась, но геометрия пустая (0 вершин) — формат OBJ мог измениться на стороне Roblox',
                av_err_scene_not_ready: '3D-сцена ещё не готова, попробуйте через секунду',
                av_err_not_saved: 'Модель добавлена только в вьюпорт (визуально), но НЕ сохранена как объект сцены: нет открытого проекта (.rbxl/.rbxlx). Откройте или создайте файл проекта, затем импортируйте аватар заново.',
                lp_title: 'Войдите в Roblox',
                lp_text: 'Войдите, чтобы открывать свои experiences, скачивать плейсы и публиковать изменения прямо из приложения.',
                lp_f1: '📁 Все твои experiences одним списком',
                lp_f2: '⬇ Скачивание плейсов в одно касание',
                lp_f3: '☁ Публикация из редактора',
                lp_btn: 'Войти через Roblox',
                lp_later: 'Не сейчас',
                lp_never: 'Больше не показывать',
                lp_note: 'Вход хранится только на этом устройстве.',
                err_3d: '3D: ошибка',
                ui_btn_title: 'Размер текста, кнопок и разделителей',
                ui_text: 'Текст',
                ui_buttons: 'Кнопки и поля',
                ui_splitters: 'Разделители панелей',
                ui_scrollbars: 'Полосы прокрутки',
                ui_auto: 'авто',
                ui_reset: 'Сбросить',
                ui_close: 'Закрыть',
                cam_third: '3-е лицо',
                cam_first: '1-е лицо (от глаз)',
                log_draco_lod0: 'Draco: использую LOD0 ({n} из {total} граней)',
                log_play_account: 'Аккаунт: {name} (id {id})',
                log_play_guest: 'Нет входа в Roblox — стандартный аватар',
                log_play_avatar_ok: 'Аватар игрока загружен',
                log_play_avatar_fail: 'Не удалось загрузить аватар игрока ({msg}) — стандартный аватар',
                log_outfit_applied: 'Костюм: на персонаже показано предметов — {n}',
                warn_sky_failed: 'Не удалось загрузить скайбокс карты — оставляю цвет неба',
                log_mesh_load_failed: 'Mesh {id}: загрузка не удалась ({msg}), использую приближение',
                log_cloth_loaded: 'Одежда: загружено слоёв {n} из {total}',
                asset_fail_reason: 'Ассет {id} не загрузился: {reason}',
                asset_not_image: 'Ассет {id}: сервер вернул «{type}», а не картинку',
                asset_decode_failed: 'Ассет {id}: браузер не смог декодировать картинку ({type})',
                lua_compile_error: 'ошибка компиляции: ',
                lua_run_aborted: 'Запуск Lua прерван: ',
                lua_scripts_no_reply: '/api/scripts не ответил',
                lua_no_scripts: 'Нет включённых Script/LocalScript на карте',
                lua_fengari_fail: 'fengari не загрузилась — проверь интернет',
                lua_vm_fail_notify: 'Lua VM (fengari) не загрузилась — проверь интернет',
                lua_instances_no_reply: '/api/all_instances не ответил',
                notify_editor_unavailable: 'Редактор скриптов недоступен (CodeMirror не загрузился)',
                confirm_discard_unsaved: 'Текущая сцена (если не сохранена) будет заменена пустой. Продолжить?',
                notify_new_scene: 'Создана новая сцена Baseplate',
                notify_download_cancelled: 'Скачивание отменено',
                notify_loading_model: 'Загружаю модель…',
                notify_import_failed: 'Не удалось импортировать: ',
                notify_import_error: 'Ошибка импорта',
                notify_import_net: 'Ошибка сети при импорте',
                notify_reading_file: 'Читаю файл…',
                notify_read_error: 'Ошибка чтения файла: ',
                notify_archive_failed: 'Не удалось прочитать архив',
                av_net_error: 'Сеть/сервер: ',
                av_status_failed: 'Не удалось запросить статус',
                av_roblox_failed: 'Roblox не смог сгенерировать модель для этого User ID',
                av_timeout: 'Roblox слишком долго готовит модель — попробуйте ещё раз чуть позже',
                av_download_error: 'Ошибка скачивания: ',
                av_download_failed: 'Не удалось скачать файлы',
                av_import_failed: 'Не удалось импортировать: ',
                av_zip_android: 'Сохранение .zip доступно только в Android-приложении (в десктоп-режиме файл уже записан рядом с app.py: {path})',
                tb_new: '🆕 Новый', tb_new_title: 'Новая сцена (Baseplate)',
                tb_open: '📂 Открыть', tb_open_title: 'Открыть файл (Ctrl+O)',
                tb_save: '💾 Сохранить', tb_save_title: 'Сохранить (Ctrl+S)',
                tb_saveas: '💾 Как...', tb_saveas_title: 'Сохранить как',
                tb_import: '📥 Импорт', tb_import_title: 'Импортировать модель (.rbxm) в сцену',
                tb_export: '📤 Экспорт', tb_export_title: 'Экспортировать выбранные объекты в модель (.rbxm)',
                exp_multisel_title: 'Режим мультивыбора: тап добавляет/убирает объекты (Ctrl+клик и Shift+клик тоже работают)',
                rbxm_export_title: 'Экспорт объектов: {n} → .rbxm',
                notify_rbxm_exported: '📤 Экспортировано объектов: {n}',
                notify_rbxm_imported: '📥 Импортировано объектов: {n}',
                notify_rbxm_warn: '⚠ {msg}',
                tb_add: '➕ Добавить', tb_addobj_title: 'Добавить объект',
                tb_delete: '🗑 Удалить', tb_delete_title: 'Удалить (Delete)',
                tb_refresh: '🔄 Обновить', tb_refresh_title: 'Обновить сцену (F5)',
                tb_publish: '☁ Публикация', tb_publish_title: 'Опубликовать', tb_places: '🌍 Места', tb_places_title: 'Места (миры) этого experience', pl_title: '🌍 Места этого experience', pl_none: 'Сначала откройте игру через «Открыть из Roblox» — тогда здесь можно переключаться между её местами.', pl_current: 'открыто сейчас', pl_note: 'Несохранённые изменения текущего места пропадут.', pl_loading: 'Загружаю места…',
                tb_download: '🏠 Старт', tb_download_title: 'Стартовый экран: недавние файлы и твои experiences с Roblox',
                dl_hint: 'Используется твой вход в Roblox (Account), как в Studio. Нужен доступ на редактирование места или оно должно быть копируемым.', cookie_ph: 'Значение .ROBLOSECURITY', cookie_btn: 'Войти по куке', cookie_help: 'Вход на десктопе: в браузере, где ты вошёл на roblox.com, открой DevTools → Application → Cookies → .ROBLOSECURITY и вставь значение. Относись как к паролю: оно даёт полный доступ к аккаунту. Хранится только на этом устройстве.', cookie_ok: '✅ Вход выполнен: {name}', cookie_bad: 'Вход не выполнен',
                st_new: 'Новый experience', st_recents: 'Недавние', st_home: 'Главная', st_experiences: 'Experiences', st_templates: 'Шаблоны', st_archive: 'Архив', st_recent_h: 'Мои недавние Experiences', st_tpl_h: 'Открыть шаблон', st_banner_t: 'Продолжи с того же места', st_banner_p: 'Открой файл, скачай одно из своих experiences с Roblox или начни с шаблона.', st_modified: 'Изменено {d}', st_opened: 'Открыто {d}', st_local: 'Локально', st_refresh: 'Обновить', st_close: 'Закрыть', st_remove: 'Убрать из недавних?', st_tpl_base: 'Baseplate', st_tpl_empty: 'Пустая сцена', st_tpl_sub: 'Шаблон', st_menu: 'Убрать из недавних', st_studio: 'Игры студии', st_studio_pill: 'Студия', st_studio_empty: 'Список игр студии пуст. Добавьте игры в studio_games.json в репозитории (groupId или games).', st_studio_group_err: 'Не удалось загрузить игры группы: {err}', st_studio_login: 'Войдите в аккаунт Roblox (вкладка Experiences) — игры ваших групп появятся здесь автоматически.', st_studio_none_auto: 'В ваших группах не найдено игр. Показываются только группы, где у вас есть права редактировать игры.',
                start_title: 'Старт', start_welcome: 'Привет, {name}', start_recent: 'Недавние', start_new: 'Новая сцена', start_open: 'Открыть файл…', start_file: 'Файл', start_roblox: 'Roblox', start_err: 'Не удалось загрузить experiences: {err}',
                exp_title: 'Мои Experiences', exp_loading: 'Загружаю список…', exp_search: 'Поиск…', exp_empty: 'Ничего не найдено', exp_login_needed: 'Сначала войди в Roblox (Аккаунт), чтобы увидеть свои experiences.', exp_private: 'Private', exp_public: 'Public', exp_by_id: 'По Place ID…', exp_pick_place: 'В этом experience несколько мест. Выбери:', pub_origin: 'Открыто с Roblox: {name} (Place {id}). ID подставлены.',
                dl_title: '⬇ Скачать место', dl_place: 'Place ID', dl_version: 'Версия (необязательно)', dl_btn: 'Скачать', dl_discard: 'Несохранённые изменения в текущей сцене пропадут. Продолжить?', dl_ok: '✅ Место загружено: {n} объектов', dl_loading: 'Скачиваю свежую версию…',
                tb_account: '👤 Аккаунт', tb_account_title: 'Аккаунт Roblox и Open Cloud API-ключ',
                tb_grid: '📏 Сетка',
                tb_panels: '📐 Панели',
                tb_play: '▶ Play', tb_play_title: 'Запустить симуляцию физики',
                tb_resetcam: '🏠 Сброс', tb_resetcam_title: 'Сбросить камеру',
                tb_topview: '⬆ Верх', tb_topview_title: 'Вид сверху',
                tb_frontview: '📷 Фронт', tb_frontview_title: 'Вид спереди',
                tb_rightview: '➡ Право', tb_rightview_title: 'Вид справа',
                tb_teleport: '🎯 К объекту', tb_teleport_title: 'Телепортировать камеру к выбранному объекту',
                tb_helpers_title: 'Сетка и оси',
                tb_resetlayout_title: 'Сбросить размеры панелей',
                exp_collapse_title: 'Свернуть всё',
                exp_expand_title: 'Развернуть всё',
                exp_search_ph: '🔍 Поиск...',
                vp_hint: '🖱️ ЛКМ — вращение | 🖱️ ПКМ — панорама | 🖱️ Колесо — дальность прорисовки<br>⌨️ WASD — движение | F — фокус | Esc — снять',
                pad_up_title: 'Вверх',
                pad_down_title: 'Вниз',
                pad_jump_title: 'Прыжок',
                props_placeholder: '← Выбери объект',
                script_none_selected: 'Скрипт не выбран',
                script_save_btn: '💾 Сохранить скрипт',
                notify_quality: '🎨 Качество: ',
                notify_layout_reset: '📐 Размеры панелей сброшены',
                notify_camera_reset: '🏠 Камера сброшена',
                notify_topview: '⬆ Вид сверху',
                notify_frontview: '📷 Вид спереди',
                notify_rightview: '➡ Вид справа',
                notify_teleport_no_selection: 'Сначала выберите объект в Explorer',
                notify_teleported: '🎯 Телепортировано к выбранному объекту',
                notify_stop_play_first: 'Сначала останови Play, потом обновляй сцену',
                notify_scene_loaded: '🔄 Сцена: {n} объектов',
                notify_scene_of: ' (из {total})',
                notify_helpers_on: '📏 Сетка и оси: ВКЛ',
                notify_helpers_off: '📏 Сетка и оси: ВЫКЛ',
                notify_spawn_not_found: 'SpawnLocation не найден в файле — спавню у текущей камеры',
                notify_cannon_not_ready: 'Cannon.js ещё не загрузился, подожди секунду и попробуй снова',
                notify_no_geometry: 'Рядом со спавном нет геометрии — нечего запускать',
                notify_play_started: '▶ Play: {n} тел физики',
                notify_stop: '⏹ Stop',
                notify_script_none: 'Скрипт не выбран',
                notify_script_saved: '✅ Скрипт сохранён',
                notify_focus: '🎯 Фокус на объекте',
                notify_loaded_count: '✅ {n} объектов',
                notify_error: 'Ошибка',
                fb_saveas_title: '💾 Сохранить как',
                fb_open_title: '📂 Открыть',
                fb_name_ph: 'файл.rbxl',
                btn_save: 'Сохранить',
                btn_cancel: 'Отмена',
                btn_publish: 'Опубликовать',
                notify_saved_simple: '💾 Сохранено',
                notify_save_cancelled: 'Сохранение отменено или не удалось',
                notify_enter_name: 'Введи имя',
                add_name_ph: 'Имя',
                add_parent_label: 'Родитель:',
                btn_add: 'Добавить',
                notify_not_selected: 'Не выбран',
                notify_deleted: '🗑 Удалён',
                notify_published: '✅ Опубликовано!',
                notify_saved_original: '💾 Сохранено в исходный файл',
                notify_save_original_failed: '⚠️ Не удалось записать в исходный файл: {err}. Сохраните через «Сохранить как».',
                upd_title: '🚀 Вышла новая версия',
                upd_text: 'Вышла версия {ver}. Обновите приложение, чтобы получить новые функции и исправления.',
                upd_go: 'Перейти',
                upd_later: 'Позже',
                notify_quickadd: '✅ {cls} добавлен',
                avatar_title: '🧍 3D-аватар',
                avatar_title_uid: '🧍 3D-аватар по User ID',
                avatar_login_needed: 'Чтобы скачать НОВЫЙ аватар по User ID, нужен вход в аккаунт Roblox.',
                avatar_login_btn: 'Войти через Roblox',
                avatar_login_android_only: 'Вход доступен только в Android-приложении.',
                avatar_import_scene: '🎬 Импортировать на сцену',
                avatar_download_zip: '💾 Скачать .zip',
                avatar_import_file: '📁 Импортировать из файла (.zip)',
                avatar_logout: 'Выйти из аккаунта',
                avatar_uid_ph: 'Roblox User ID',
                avatar_enter_uid: 'Введите числовой Roblox User ID',
                avatar_added_to_scene: '✅ Аватар добавлен на сцену',
                avatar_saved: '✅ Аватар сохранён',
                avatar_save_cancelled: 'Сохранение отменено',
                account_title: '👤 Аккаунт Roblox',
                acc_asset_title: 'Скачать ассет по ID (меш, текстура, звук)',
                acc_asset_ph: 'MeshId / Asset ID (например, 80841113310862)',
                acc_asset_btn: '⬇ Скачать',
                acc_asset_bad: 'Введи числовой ID ассета',
                acc_asset_failed: '↯ Вставить неразобранные меши (ID можно через пробел)',
                account_section_login: 'Вход в Roblox (кука)',
                account_section_apikey: 'Open Cloud API key',
                apikey_desc: 'Создайте ключ на <a href="https://create.roblox.com/dashboard/credentials" target="_blank">create.roblox.com/dashboard/credentials</a> с правом только на чтение ассетов (Asset Delivery) и вставьте сюда — нужен для звуков/картинок в Play (Roblox требует авторизацию на AssetDelivery с апреля 2025).',
                apikey_status_set: '✅ Ключ сохранён (…{last4})',
                apikey_status_set_env: ' — задан через переменную окружения ROBLOX_API_KEY на сервере',
                apikey_status_unset: '⚠️ Ключ не задан — звуки/картинки с сервера грузиться не будут.',
                apikey_placeholder: 'Вставьте API-ключ',
                apikey_save: '💾 Сохранить',
                apikey_delete: '🗑 Удалить',
                apikey_validate: '🔎 Проверить',
                apikey_validating: 'Проверяю…',
                apikey_valid: '✅ Ключ работает',
                apikey_invalid: '❌ Ключ отклонён (401/403) — проверьте, что он создан с правом на чтение Asset Delivery и не истёк.',
                warn_texture_failed: 'Не удалось загрузить текстуру part\'а (assetId={id})',
                warn_sound_failed: 'Не удалось загрузить звук "{name}" ({src})',
                warn_image_failed: 'Не удалось загрузить картинку "{name}" ({src})',
                apikey_empty: 'Ключ пустой',
                apikey_saved_notify: '✅ Ключ сохранён (…{last4})',
                apikey_deleted_notify: 'Ключ удалён',
                apikey_error: 'Ошибка: {msg}',
                acc_username_ph: 'Ник в Roblox',
                acc_get_id_btn: '🔍 Получить ID',
                acc_uid_ph: 'Roblox User ID (заполнится автоматически)',
                acc_enter_username: 'Введите никнейм',
                acc_id_found: '✅ ID найден: {id} ({name})',
                acc_user_not_found: 'Пользователь не найден',
                acc_request_error: 'Ошибка запроса: {msg}',
                avatar_progress_title: '🧍 Скачивание 3D-аватара',
                avatar_progress_back: 'Назад',
                avatar_progress_cancel: 'Отменить',
                acc_login_done: '✅ Вход выполнен',
                acc_login_failed: 'Вход не выполнен',
                preview_listen: 'Прослушать',
                preview_stop: 'Стоп',
            },
        };

        // Language selection (saved choice, otherwise English):
        function detectLang() {
            try {
                const saved = localStorage.getItem('rbxstudio-lang');
                if (saved && I18N[saved]) return saved;
            } catch (e) { emuWarn('swallow:detectLang:504', 'detectLang: ' + _errText(e) + ''); }
            // First visit: always English. The browser language is intentionally
            // not used; the user switches with the 🌐 button and the choice is remembered.
            return 'en';
        }
        const LANG = detectLang();

        function t(key, vars) {
            let s = (I18N[LANG] && I18N[LANG][key] != null) ? I18N[LANG][key] : (I18N.en[key] != null ? I18N.en[key] : key);
            if (vars) {
                for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
            }
            return s;
        }

        function applyStaticI18n() {
            document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
            document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.getAttribute('data-i18n-title')); });
            document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.getAttribute('data-i18n-placeholder')); });
            document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.getAttribute('data-i18n-html')); });
            document.documentElement.lang = LANG;
            const langBtn = document.getElementById('lang-btn');
            if (langBtn) {
                // The button shows the language it will switch TO (not the current one) —
                // more intuitive, like language switchers in most apps.
                langBtn.textContent = LANG === 'ru' ? '🌐 EN' : '🌐 RU';
            }
        }
        applyStaticI18n();

        // A simple switch between two languages (en/ru).
        function toggleLang() {
            const next = LANG === 'ru' ? 'en' : 'ru';
            try { localStorage.setItem('rbxstudio-lang', next); } catch (e) { emuWarn('swallow:localStorage.setItem:540', 'localStorage.setItem: ' + _errText(e) + ''); }
            location.reload();
        }

        // Three.js loading
        (function () {
            const scripts = [
                'vendor/three.min.js',
                'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'
            ];
            let loaded = false;
            function tryLoad(i) {
                if (i >= scripts.length) {
                    console.error('Three.js failed to load');
                    document.getElementById('fps-counter').textContent = t('err_3d');
                    return;
                }
                const s = document.createElement('script');
                s.src = scripts[i];
                s.onload = () => {
                    if (!loaded) {
                        loaded = true;
                        console.log('Three.js loaded from: ' + scripts[i]);
                        initThree();
                    }
                };
                s.onerror = () => {
                    console.warn('Failed to load: ' + scripts[i]);
                    tryLoad(i + 1);
                };
                document.head.appendChild(s);
            }
            tryLoad(0);
        })();

        // OBJLoader/MTLLoader are loaded LAZILY, only when really needed
        let _objMtlLoadersPromise = null;
        function ensureObjMtlLoaders() {
            if (_objMtlLoadersPromise) return _objMtlLoadersPromise;
            _objMtlLoadersPromise = new Promise((resolve, reject) => {
                const pairs = [
                    ['vendor/MTLLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/MTLLoader.js'],
                    ['vendor/OBJLoader.js', 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/OBJLoader.js'],
                ];
                let remaining = pairs.length;
                pairs.forEach(([local, cdn]) => {
                    const s = document.createElement('script');
                    s.src = local;
                    s.onload = () => { if (--remaining === 0) resolve(); };
                    s.onerror = () => {
                        const fb = document.createElement('script');
                        fb.src = cdn;
                        fb.onload = () => { if (--remaining === 0) resolve(); };
                        fb.onerror = () => reject(new Error('Failed to load ' + cdn));
                        document.head.appendChild(fb);
                    };
                    document.head.appendChild(s);
                });
            });
            return _objMtlLoadersPromise;
        }

        // Cannon.js loading (physics for Play mode)
        (function () {
            const scripts = [
                'vendor/cannon.min.js',
                'https://cdnjs.cloudflare.com/ajax/libs/cannon.js/0.6.2/cannon.min.js'
            ];
            let loaded = false;
            function tryLoad(i) {
                if (i >= scripts.length) {
                    console.error('Cannon.js failed to load — Play mode is unavailable');
                    return;
                }
                const s = document.createElement('script');
                s.src = scripts[i];
                s.onload = () => {
                    if (!loaded) {
                        loaded = true;
                        console.log('Cannon.js loaded from: ' + scripts[i]);
                    }
                };
                s.onerror = () => tryLoad(i + 1);
                document.head.appendChild(s);
            }
            tryLoad(0);
        })();

        // ============ ANDROID (SAF) ============
        const IS_ANDROID = typeof window.AndroidBridge !== 'undefined';

        // Sky color (scene background + fog) — a single constant so both places
        const SKY_COLOR = 0x87ceeb;

        // ============ CODEMIRROR ============

        const ROBLOX_LUA_KEYWORDS = [
            // Global functions / Lua standard library
            'print', 'warn', 'error', 'assert', 'tick', 'wait', 'require',
            'typeof', 'type', 'pairs', 'ipairs', 'next', 'select', 'unpack',
            'collectgarbage', 'tonumber', 'tostring', 'pcall', 'xpcall',
            'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal',
            'rawlen', 'spawn', 'delay',
            'task', 'task.wait', 'task.spawn', 'task.delay', 'task.cancel',
            'task.defer',
            'math', 'math.abs', 'math.ceil', 'math.floor', 'math.max',
            'math.min', 'math.random', 'math.randomseed', 'math.sqrt',
            'math.sin', 'math.cos', 'math.tan', 'math.pi', 'math.huge',
            'math.clamp', 'math.sign', 'math.round', 'math.rad', 'math.deg',
            'table', 'table.insert', 'table.remove', 'table.concat',
            'table.sort', 'table.find', 'table.clear', 'table.clone',
            'table.pack', 'table.unpack',
            'string', 'string.find', 'string.format', 'string.gmatch',
            'string.gsub', 'string.len', 'string.lower', 'string.upper',
            'string.match', 'string.rep', 'string.sub', 'string.split',
            'string.byte', 'string.char',
            'os', 'os.time', 'os.clock', 'os.date',
            'coroutine', 'coroutine.create', 'coroutine.resume',
            'coroutine.yield', 'coroutine.wrap', 'coroutine.status',

            // Global objects of the script environment
            'game', 'workspace', 'script', 'shared', '_G',

            // Services (game:GetService('...'))
            'Workspace', 'Lighting', 'ReplicatedStorage', 'ReplicatedFirst',
            'ServerScriptService', 'ServerStorage', 'StarterGui',
            'StarterPack', 'StarterPlayer', 'SoundService', 'Players',
            'Teams', 'Chat', 'TextChatService', 'RunService', 'HttpService',
            'TweenService', 'CollectionService', 'UserInputService',
            'ContextActionService', 'MarketplaceService', 'DataStoreService',
            'TeleportService', 'PhysicsService', 'PathfindingService',
            'ProximityPromptService', 'BadgeService', 'InsertService',
            'GetService',

            // Datatype constructors
            'Instance', 'Instance.new', 'Vector3', 'Vector3.new', 'Vector2',
            'Vector2.new', 'CFrame', 'CFrame.new', 'CFrame.Angles',
            'CFrame.lookAt', 'Color3', 'Color3.new', 'Color3.fromRGB',
            'Color3.fromHSV', 'BrickColor', 'BrickColor.new', 'UDim2',
            'UDim2.new', 'UDim2.fromScale', 'UDim2.fromOffset', 'UDim',
            'UDim.new', 'Rect', 'Rect.new', 'Ray', 'Ray.new', 'Region3',
            'Random', 'Random.new', 'NumberSequence', 'ColorSequence',
            'NumberRange', 'TweenInfo', 'TweenInfo.new',
            'Enum', 'EnumItem',

            // Instance classes
            'BasePart', 'Part', 'MeshPart', 'WedgePart', 'CornerWedgePart',
            'TrussPart', 'SpawnLocation', 'Model', 'Folder', 'Humanoid',
            'HumanoidDescription', 'Tool', 'Accessory', 'Weld', 'WeldConstraint',
            'Motor6D', 'Attachment', 'BodyPosition', 'BodyVelocity',
            'BodyGyro', 'BodyForce', 'BodyAngularVelocity', 'AlignPosition',
            'AlignOrientation', 'LinearVelocity', 'VectorForce',
            'RemoteEvent', 'RemoteFunction', 'BindableEvent', 'BindableFunction',
            'NumberValue', 'StringValue', 'BoolValue', 'IntValue', 'ObjectValue',
            'Vector3Value', 'CFrameValue', 'Color3Value', 'BrickColorValue',
            'ParticleEmitter', 'Fire', 'Smoke', 'Sparkles', 'Explosion',
            'Sound', 'SoundGroup', 'PointLight', 'SpotLight', 'SurfaceLight',
            'Camera', 'Animation', 'AnimationController', 'Animator',
            'AnimationTrack', 'Player', 'PlayerGui', 'Backpack',
            'ProximityPrompt', 'Highlight', 'SelectionBox',

            // GUI
            'ScreenGui', 'BillboardGui', 'SurfaceGui', 'Frame',
            'ScrollingFrame', 'CanvasGroup', 'TextLabel', 'TextButton',
            'TextBox', 'ImageLabel', 'ImageButton', 'ViewportFrame',
            'UIListLayout', 'UIGridLayout', 'UIPadding', 'UICorner',
            'UIStroke', 'UIGradient', 'UIAspectRatioConstraint',
            'UISizeConstraint', 'UITextSizeConstraint',

            // Commonly used Instance methods
            'FindFirstChild', 'FindFirstChildOfClass', 'FindFirstChildWhichIsA',
            'FindFirstAncestor', 'FindFirstAncestorOfClass', 'WaitForChild',
            'GetChildren', 'GetDescendants', 'GetFullName', 'IsA',
            'IsDescendantOf', 'IsAncestorOf', 'Clone', 'Destroy',
            'ClearAllChildren', 'SetAttribute', 'GetAttribute',
            'GetAttributes', 'AddTag', 'RemoveTag', 'HasTag', 'GetTags',
            'GetPropertyChangedSignal', 'GetPivot', 'PivotTo',
            'MoveTo', 'BreakJoints', 'GetMass', 'ApplyImpulse',
            'ToWorldSpace', 'ToObjectSpace', 'PointToWorldSpace',

            // Commonly used properties
            'Name', 'Parent', 'ClassName', 'Position', 'Orientation',
            'Rotation', 'Size', 'Anchored', 'CanCollide', 'CanTouch',
            'Transparency', 'Reflectance', 'Color', 'BrickColor', 'Material',
            'Shape', 'Massless', 'Velocity', 'AssemblyLinearVelocity',
            'AssemblyAngularVelocity', 'Mass', 'Health', 'MaxHealth',
            'WalkSpeed', 'JumpPower', 'JumpHeight', 'HipHeight', 'Text',
            'TextColor3', 'TextSize', 'BackgroundColor3', 'BackgroundTransparency',
            'BorderSizePixel', 'Visible', 'Image', 'Enabled', 'Value',
            'PlayerToHideFrom', 'Character', 'CharacterAdded', 'UserId',
            'DisplayName', 'Team',

            // Commonly used events
            'Changed', 'ChildAdded', 'ChildRemoved', 'DescendantAdded',
            'DescendantRemoving', 'Touched', 'TouchEnded', 'Died',
            'MouseEnter', 'MouseLeave', 'MouseButton1Click',
            'MouseButton1Down', 'MouseButton1Up', 'InputBegan', 'InputEnded',
            'InputChanged', 'RenderStepped', 'Stepped', 'Heartbeat',
            'PlayerAdded', 'PlayerRemoving', 'OnServerEvent', 'OnClientEvent',
            'FireServer', 'FireClient', 'FireAllClients', 'InvokeServer',
            'InvokeClient', 'Connect', 'Disconnect', 'Once', 'Wait',
        ];


        // There used to be a separate robloxSubstringHint function here for

        // ---- CodeMirror 6 instead of CodeMirror 5 ----
        let cmEditor = null;
        window.addEventListener('DOMContentLoaded', function () {
            try {
                if (!window.CM6) {
                    console.error('CM6 not found — vendor/cm6-bundle.min.js failed to load (check the path/file on the server)');
                    return;
                }
                cmEditor = window.CM6.fromTextArea(document.getElementById('script-editor'), {
                    words: ROBLOX_LUA_KEYWORDS,
                });
            } catch (e) {
                console.error('CodeMirror 6 failed to load:', e);
            }
        });

        function refreshCM() {
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    if (cmEditor) cmEditor.refresh();
                });
            });
        }

