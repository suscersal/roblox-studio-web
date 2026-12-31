/* Animation editor (touch friendly). Preview only moves meshes; the map changes only on «Save». */
(() => {
    let T; // three.js may load after this file
    const ZERO = [0, 0, 0, 0, 0, 0],
        MARK = '--RSWANIM:';
    const EASE = { smooth: a => a * a * (3 - 2 * a), linear: a => a, step: () => 0 };
    let S = null,
        ui = null;

    const mat = a =>
        new T.Matrix4().set(a[3], a[4], a[5], a[0], a[6], a[7], a[8], a[1], a[9], a[10], a[11], a[2], 0, 0, 0, 1);
    const inv = m => (m.invert ? m.clone().invert() : new T.Matrix4().getInverse(m));
    const flat = (n, out = []) => {
        out.push(n);
        (n.children || []).forEach(c => flat(c, out));
        return out;
    };
    const $ = id => ui.querySelector('#an-' + id);

    function valueAt(ref, t) {
        const k = S.data.tracks[S.parts[ref].name] || [];
        if (!k.length) return ZERO;
        let i = k.findIndex(x => x.t > t);
        if (i === 0) return k[0].v;
        if (i < 0) return k[k.length - 1].v;
        const a = k[i - 1],
            b = k[i],
            f = EASE[a.e]((t - a.t) / (b.t - a.t));
        return a.v.map((v, n) => v + (b.v[n] - v) * f);
    }

    function pose() {
        const done = {};
        const delta = ref => {
            if (done[ref]) return done[ref];
            const p = S.parts[ref],
                v = valueAt(ref, S.t),
                r = Math.PI / 180;
            done[ref] = new T.Matrix4(); // guards against joint loops
            const local = new T.Matrix4().makeRotationFromEuler(new T.Euler(v[0] * r, v[1] * r, v[2] * r, 'XYZ'));
            local.setPosition(v[3], v[4], v[5]);
            let P = p.pivot;
            if (!p.joint) {
                const off = new T.Vector3(0, S.data.pivots[p.name] || 0, 0).multiply(p.size).applyQuaternion(p.q);
                P = new T.Matrix4().compose(p.pos.clone().add(off), p.q, new T.Vector3(1, 1, 1));
            }
            const d = p.joint && S.parts[p.joint.part0] ? delta(p.joint.part0).clone() : new T.Matrix4();
            S.frames[ref] = d.clone().multiply(P);
            return (done[ref] = d.multiply(P).multiply(local).multiply(inv(P)));
        };
        for (const ref in S.parts) {
            const p = S.parts[ref],
                m = sceneObjs[ref];
            if (!m) continue;
            const w = delta(ref)
                .clone()
                .multiply(new T.Matrix4().compose(p.pos, p.q, new T.Vector3(1, 1, 1)));
            w.decompose(m.position, m.quaternion, new T.Vector3());
            m.updateMatrix();
            m.matrixWorldNeedsUpdate = true;
        }
    }

    // ---- on-screen tools: move arrows / rotate rings around the selected part's pivot ----
    const COL = ['#ff5a4f', '#46d36a', '#4c8dff'],
        RAD = Math.PI / 180;
    let gz = null;
    const history = dir => {
        // -1 undo, +1 redo
        const from = dir < 0 ? S.undo : S.redo,
            to = dir < 0 ? S.redo : S.undo;
        if (!from.length) return;
        to.push(JSON.stringify(S.data.tracks));
        S.data.tracks = JSON.parse(from.pop());
        S.dirty = true;
        render();
    };
    const remember = () => {
        S.undo.push(JSON.stringify(S.data.tracks));
        if (S.undo.length > 60) S.undo.shift();
        S.redo = [];
    };

    function screen(v) {
        const p = v.clone().project(camera),
            r = renderer.domElement.getBoundingClientRect();
        return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height, z: p.z };
    }
    function basis() {
        const F = S.frames[S.ref],
            v = valueAt(S.ref, S.t);
        if (!F) return null;
        const R = new T.Matrix4().makeRotationFromEuler(new T.Euler(v[0] * RAD, v[1] * RAD, v[2] * RAD, 'XYZ'));
        const o = new T.Vector3(v[3], v[4], v[5]).applyMatrix4(F);
        const M = S.tool === 'move' ? F : F.clone().multiply(R);
        const axes = [0, 1, 2].map(i => new T.Vector3().setFromMatrixColumn(M, i).normalize());
        const r = renderer.domElement.clientHeight;
        const size = (camera.position.distanceTo(o) * Math.tan((camera.fov * RAD) / 2) * 2 * 65) / r; // ~65 px
        return { o, axes, size, R, v };
    }
    function draw() {
        if (!S) return;
        const b = basis();
        gz.querySelectorAll('g').forEach((g, i) => {
            let d = '';
            if (b && screen(b.o).z < 1) {
                const a = b.axes[i];
                if (S.tool === 'move') {
                    const p = screen(b.o),
                        q = screen(b.o.clone().addScaledVector(a, b.size * 1.3));
                    const n = Math.atan2(q.y - p.y, q.x - p.x),
                        head = k => `L${q.x - 14 * Math.cos(n + k)} ${q.y - 14 * Math.sin(n + k)}`;
                    d = `M${p.x} ${p.y}L${q.x} ${q.y}${head(0.5)}M${q.x} ${q.y}${head(-0.5)}`;
                } else {
                    const u = b.axes[(i + 1) % 3],
                        w = b.axes[(i + 2) % 3];
                    for (let k = 0; k <= 40; k++) {
                        const t = (k / 40) * 2 * Math.PI,
                            p = screen(
                                b.o
                                    .clone()
                                    .addScaledVector(u, Math.cos(t) * b.size)
                                    .addScaledVector(w, Math.sin(t) * b.size)
                            );
                        d += (k ? 'L' : 'M') + p.x + ' ' + p.y;
                    }
                }
            }
            g.childNodes.forEach(p => p.setAttribute('d', d));
        });
        S.raf = requestAnimationFrame(draw);
    }
    function grab(e, i) {
        const b = basis();
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        play();
        remember();
        const el = e.currentTarget,
            c = screen(b.o),
            tip = screen(b.o.clone().add(b.axes[i]));
        const sx = tip.x - c.x,
            sy = tip.y - c.y,
            len = sx * sx + sy * sy;
        const sign = b.axes[i].dot(camera.position.clone().sub(b.o)) > 0 ? -1 : 1;
        let last = Math.atan2(e.clientY - c.y, e.clientX - c.x),
            turn = 0,
            fresh = !near();
        const move = ev => {
            const v = [...b.v];
            if (S.tool === 'move') {
                let d = len > 4 ? ((ev.clientX - e.clientX) * sx + (ev.clientY - e.clientY) * sy) / len : 0;
                if (S.snap) d = Math.round(d * 2) / 2;
                v[3 + i] = +(b.v[3 + i] + d).toFixed(3);
            } else {
                const now = Math.atan2(ev.clientY - c.y, ev.clientX - c.x);
                turn += Math.atan2(Math.sin(now - last), Math.cos(now - last)) * sign;
                last = now;
                const a = S.snap ? Math.round(turn / RAD / 15) * 15 * RAD : turn;
                const axis = new T.Vector3(+(i === 0), +(i === 1), +(i === 2));
                const E = new T.Euler().setFromRotationMatrix(
                    b.R.clone().multiply(new T.Matrix4().makeRotationAxis(axis, a)),
                    'XYZ'
                );
                [E.x, E.y, E.z].forEach((x, n) => {
                    x /= RAD;
                    v[n] = +(x + 360 * Math.round((b.v[n] - x) / 360)).toFixed(2);
                });
            }
            setKey(v);
            fresh ? ((fresh = false), render()) : refresh();
        };
        const end = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', end);
            el.removeEventListener('pointercancel', end);
        };
        el.setPointerCapture(e.pointerId);
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
    }
    // A short tap on a part of the rig selects its track.
    let down = null;
    const tapDown = e => {
        down = [e.clientX, e.clientY];
    };
    const tapUp = e => {
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
        const r = renderer.domElement.getBoundingClientRect(),
            ray = new T.Raycaster();
        ray.setFromCamera(
            new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
            camera
        );
        const refs = Object.keys(S.parts).filter(k => sceneObjs[k]);
        const hit = ray.intersectObjects(
            refs.map(k => sceneObjs[k]),
            true
        )[0];
        if (!hit) return;
        let o = hit.object,
            ref;
        while (o && !(ref = refs.find(k => sceneObjs[k] === o))) o = o.parent;
        if (ref) {
            S.ref = +ref;
            render();
            ui.querySelector('.row.on').scrollIntoView({ block: 'nearest' });
        }
    };
    function tools() {
        gz = document.createElement('div');
        gz.id = 'an-gizmo';
        gz.innerHTML = `<style>#an-gizmo svg{position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147482000}
#an-gizmo path{fill:none;stroke-linecap:round;touch-action:none}
#an-tools{position:fixed;left:8px;top:calc(8px + env(safe-area-inset-top));display:flex;gap:4px;z-index:2147482500}
#an-tools button{height:40px;min-width:44px;border:0;border-radius:8px;background:#25282fee;color:#fff;font:13px system-ui}#an-tools .on{background:#2f7de1}</style>
<svg>${COL.map(c => `<g><path stroke="${c}" stroke-width="4"/><path stroke="transparent" stroke-width="30" style="pointer-events:stroke"/></g>`).join('')}</svg>
<div id="an-tools"><button data-tool="move">✥ Сдвиг</button><button data-tool="rotate">↻ Поворот</button><button data-snap>Шаг</button><button data-h="-1">↶</button><button data-h="1">↷</button></div>`;
        document.body.appendChild(gz);
        const mark = () =>
            gz
                .querySelectorAll('[data-tool],[data-snap]')
                .forEach(b => b.classList.toggle('on', b.dataset.tool ? b.dataset.tool === S.tool : S.snap));
        gz.querySelectorAll('[data-tool]').forEach(
            b =>
                (b.onclick = () => {
                    S.tool = b.dataset.tool;
                    mark();
                })
        );
        gz.querySelector('[data-snap]').onclick = () => {
            S.snap = !S.snap;
            mark();
        };
        gz.querySelectorAll('[data-h]').forEach(
            b =>
                (b.onclick = () => {
                    play();
                    history(+b.dataset.h);
                })
        );
        gz.querySelectorAll('g').forEach((g, i) => {
            g.lastChild.onpointerdown = e => grab(e, i);
        });
        const sel = document.getElementById('tf-select');
        if (sel) sel.click(); // the map's own Move tool must not catch drags
        renderer.domElement.addEventListener('pointerdown', tapDown);
        renderer.domElement.addEventListener('pointerup', tapUp);
        Object.assign(S, { undo: [], redo: [], tool: 'rotate', snap: false });
        mark();
        draw();
    }

    async function open() {
        if (S) return;
        T = THREE;
        const node = selectedRef !== null && findNodeByRef(treeData, selectedRef);
        if (!node) return notify('Выберите модель или деталь', 'err');
        const parts = {},
            names = new Set();
        let dup = false;
        for (const n of flat(node)) {
            const m = sceneObjs[n.ref];
            if (!m) continue;
            if (names.has(n.name)) dup = true;
            names.add(n.name);
            m.updateMatrix();
            const bb =
                m.geometry && (m.geometry.boundingBox || (m.geometry.computeBoundingBox(), m.geometry.boundingBox));
            const size = bb ? bb.getSize(new T.Vector3()).multiply(m.scale) : new T.Vector3(1, 1, 1);
            parts[n.ref] = { name: n.name, pos: m.position.clone(), q: m.quaternion.clone(), size };
        }
        if (!names.size) return notify('В выбранном нет деталей', 'err');
        const rig = await api('GET', '/api/anim/rig/' + node.ref);
        for (const j of rig.joints || []) {
            const a = parts[j.part0],
                b = parts[j.part1];
            if (!a || !b) continue;
            b.joint = j;
            b.pivot = new T.Matrix4().compose(a.pos, a.q, new T.Vector3(1, 1, 1)).multiply(mat(j.c0));
        }
        let data = { length: 2, loop: true, tracks: {}, pivots: {} };
        const src = (rig.script && rig.script.source) || '';
        if (src.startsWith(MARK))
            try {
                data = JSON.parse(src.slice(MARK.length, src.indexOf('\n')));
            } catch (e) {
                notify('Старая анимация повреждена', 'err');
            }
        S = {
            frames: {},
            root: node.ref,
            parts,
            data,
            t: 0,
            ref: +Object.keys(parts)[0],
            mode: 0,
            script: rig.script && rig.script.ref,
            play: 0,
            dirty: false,
        };
        build();
        tools();
        if (dup) notify('Есть детали с одинаковыми именами — дайте им разные', 'err');
    }

    function close() {
        if (S.dirty && !S.ask) {
            S.ask = true;
            $('close').textContent = 'Выйти без сохранения?';
            return;
        }
        S.data = { tracks: {}, pivots: {} };
        pose(); // back to the rest pose
        cancelAnimationFrame(S.raf);
        gz.remove();
        renderer.domElement.removeEventListener('pointerdown', tapDown);
        renderer.domElement.removeEventListener('pointerup', tapUp);
        ui.remove();
        S = ui = gz = null;
        removeEventListener('resize', frame);
        document.body.classList.remove('an-open');
        camera.clearViewOffset();
    }

    function setKey(v) {
        const name = S.parts[S.ref].name,
            k = S.data.tracks[name] || (S.data.tracks[name] = []);
        const old = k.find(x => Math.abs(x.t - S.t) < 0.03);
        if (old) old.v = v;
        else {
            k.push({ t: S.t, v, e: $('ease').value });
            k.sort((a, b) => a.t - b.t);
        }
        S.dirty = true;
        S.ask = false;
    }

    const FPS = 30,
        AX = ['X', 'Y', 'Z'],
        snap = t => Math.round(Math.max(0, Math.min(S.data.length, t)) * FPS) / FPS;
    const fmt = t => {
        const f = Math.round(t * FPS);
        return Math.floor(f / FPS) + ':' + String(f % FPS).padStart(2, '0');
    };
    const keysOf = ref => S.data.tracks[S.parts[ref].name] || [];
    const near = () => keysOf(S.ref).find(k => Math.abs(k.t - S.t) < 0.03);
    const left = t => `left:calc(10px + (100% - 20px)*${t / S.data.length})`;

    function refresh() {
        pose();
        $('rows').style.setProperty('--p', S.t / S.data.length);
        if (document.activeElement !== $('now')) $('now').value = fmt(S.t);
        const v = valueAt(S.ref, S.t);
        ui.querySelectorAll('[data-i]').forEach(e => {
            if (document.activeElement !== e) e.value = +v[e.dataset.i].toFixed(2);
        });
        if (near()) $('ease').value = near().e;
    }

    // Rows: [track name | lane with key diamonds]
    function render() {
        const lane = ref =>
            `<div class="lane">${(ref
                ? keysOf(ref).map(k => k.t)
                : [
                      ...new Set(
                          Object.values(S.data.tracks)
                              .flat()
                              .map(k => k.t)
                      ),
                  ]
            )
                .map(t => `<i style="${left(t)}" data-t="${t}" data-k="${ref || ''}"></i>`)
                .join('')}</div>`;
        const step = Math.max(1, Math.ceil(S.data.length / 6)) * (S.data.length <= 3 ? 0.5 : 1);
        let ruler = '';
        for (let t = 0; t <= S.data.length + 1e-6; t += step) ruler += `<b style="${left(t)}">${fmt(t)}</b>`;
        let h = `<div class="row top"><div class="name">Риг</div><div class="lane">${ruler}</div></div><div class="row"><div class="name">Все ключи</div>${lane(0)}</div>`;
        for (const ref in S.parts) {
            const p = S.parts[ref],
                on = +ref === S.ref;
            h += `<div class="row${on ? ' on' : ''}"><div class="name" data-ref="${ref}"></div>${lane(ref)}</div>`;
            if (on)
                h +=
                    [
                        ['Позиция', 3],
                        ['Поворот', 0],
                    ]
                        .map(
                            ([title, o]) =>
                                `<div class="row sub"><div class="name"><span>${title}</span>${AX.map(
                                    (a, i) =>
                                        `<label><u data-s="${o + i}">${a}</u><input type="number" inputmode="decimal" step="any" data-i="${o + i}"></label>`
                                ).join('')}</div>${lane(ref)}</div>`
                        )
                        .join('') +
                    (p.joint
                        ? ''
                        : `<div class="row sub"><div class="name"><span>Ось</span><select id="an-pivot"><option value="0">центр</option><option value="0.5">верх</option><option value="-0.5">низ</option></select></div><div class="lane"></div></div>`);
        }
        $('rows').innerHTML = h;
        ui.querySelectorAll('[data-ref]').forEach(e => {
            e.textContent = (+e.dataset.ref === S.ref ? '▼ ' : '▶ ') + S.parts[e.dataset.ref].name;
        });
        if ($('pivot')) $('pivot').value = S.data.pivots[S.parts[S.ref].name] || 0;
        refresh();
    }

    function play(dir) {
        if (S.play) {
            cancelAnimationFrame(S.play);
            S.play = 0;
            $('play').textContent = '▶';
            $('back').textContent = '◀';
            if (!dir || dir === S.dir) return;
        }
        if (!dir) return;
        S.dir = dir;
        let last = performance.now();
        $(dir > 0 ? 'play' : 'back').textContent = '❚❚';
        if (dir > 0 && S.t >= S.data.length) S.t = 0;
        if (dir < 0 && S.t <= 0) S.t = S.data.length;
        const tick = now => {
            S.t += (dir * (now - last)) / 1000;
            last = now;
            if (S.t > S.data.length || S.t < 0) {
                if (S.data.loop) S.t = (S.t + S.data.length) % S.data.length;
                else {
                    S.t = snap(S.t);
                    play();
                    return refresh();
                }
            }
            refresh();
            S.play = requestAnimationFrame(tick);
        };
        S.play = requestAnimationFrame(tick);
    }

    const setAxis = (i, x) => {
        if (!isFinite(x)) return;
        const v = [...valueAt(S.ref, S.t)],
            fresh = !near();
        remember();
        v[i] = x;
        setKey(v);
        fresh ? render() : refresh();
    };

    async function save() {
        const json = JSON.stringify(S.data);
        const source = MARK + json + '\nlocal RAW = [==[' + json + ']==]\n' + LUA;
        if (!S.script) {
            const r = await api('PUT', '/api/instance', { class: 'Script', name: 'RSWAnimation', parent: S.root });
            if (!r.ok) return notify(r.error || 'Не удалось создать скрипт', 'err');
            S.script = r.ref;
        }
        const r = await api('POST', '/api/instance/' + S.script, { prop: 'Source', value: source });
        if (r.ok === false) return notify(r.error || 'Не сохранено', 'err');
        S.dirty = false;
        loadTree();
        notify('Анимация сохранена в скрипт RSWAnimation');
    }

    // Accepts exported JSON or the whole RSWAnimation script; rejects anything malformed.
    function readData(text) {
        const d = JSON.parse(text.startsWith(MARK) ? text.slice(MARK.length).split('\n')[0] : text);
        const num = Number.isFinite;
        if (!d || !(d.length > 0) || !d.tracks || Array.isArray(d.tracks)) throw new Error('нет дорожек или длины');
        for (const k of Object.values(d.tracks))
            if (
                !Array.isArray(k) ||
                !k.every(x => num(x.t) && EASE[x.e] && Array.isArray(x.v) && x.v.length === 6 && x.v.every(num))
            )
                throw new Error('испорченный ключ');
        for (const k of Object.values(d.tracks)) k.sort((a, b) => a.t - b.t);
        return { length: +d.length, loop: !!d.loop, tracks: d.tracks, pivots: d.pivots || {} };
    }

    function build() {
        ui = document.createElement('div');
        ui.id = 'anim-panel';
        ui.innerHTML = `<style>
#anim-panel{position:fixed;left:0;right:0;bottom:0;height:46vh;user-select:none;-webkit-user-select:none;display:flex;flex-direction:column;z-index:2147483000;background:#1b1d22;color:#ddd;font:13px system-ui;padding-bottom:env(safe-area-inset-bottom)}
#anim-panel *{box-sizing:border-box}
#an-bar{display:flex;flex-wrap:wrap;gap:2px;padding:4px;background:#25282f;align-items:center}
#anim-panel button,#anim-panel select,#an-bar input{height:36px;min-width:36px;border:0;border-radius:6px;background:#343843;color:#fff;font:inherit}
#an-bar input{width:52px;text-align:center}
#an-bar .on{background:#2f7de1}
#an-rows{flex:1;overflow:auto}
#an-box{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;gap:6px;padding:6px;background:#1b1d22}#an-box[hidden]{display:none}
#an-box textarea{flex:1;min-height:0;background:#111;color:#ddd;border:0;user-select:text;-webkit-user-select:text}#an-box div{display:flex;flex-wrap:wrap;gap:4px}
#anim-panel.min{height:auto}#anim-panel.min #an-rows{display:none}
body.an-open #toolbar-top,body.an-open #tf-bar{visibility:hidden}
.row{display:grid;grid-template-columns:minmax(150px,42%) 1fr;min-height:30px;border-bottom:1px solid #2c2f37}
.row.top{position:sticky;top:0;z-index:3;flex:none;height:30px;background:#25282f}
.row.on{background:#263449}.row.on:not(.sub){position:sticky;top:30px;z-index:2}
.name{display:flex;align-items:center;gap:4px;padding:0 6px;border-right:2px solid #3a3f4b;min-width:0}
.sub .name{flex-wrap:wrap;padding-left:14px}.sub span{width:56px}
.name label{flex:1;display:flex;min-width:56px;margin:2px 0}
.name u{text-decoration:none;width:20px;line-height:30px;text-align:center;font-weight:700;color:#ff6b5e;background:#2c2f37;touch-action:none;cursor:ew-resize}
.name label:nth-of-type(2) u{color:#5fd07a}.name label:nth-of-type(3) u{color:#6ea8ff}
.name input{width:100%;min-width:0;height:30px;border:0;background:#343843;color:#fff;font:inherit;padding:0 4px}
.lane{position:relative;touch-action:pan-y;overflow:hidden}
.lane::after{content:"";position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;left:calc(10px + (100% - 20px)*var(--p));background:#4c8dff;pointer-events:none}
.lane b{position:absolute;top:10px;font-weight:400;border-left:1px solid #666;padding-left:3px}
.lane i{position:absolute;top:50%;width:13px;height:13px;margin:-7px 0 0 -7px;background:#ddd;transform:rotate(45deg);z-index:1}
.lane i::before{content:"";position:absolute;inset:-10px}</style>
<div id="an-bar"><button id="an-first">⏮</button><button id="an-prev">|◀</button><button id="an-back">◀</button><button id="an-play">▶</button><button id="an-next">▶|</button><button id="an-end">⏭</button><button id="an-loop">⟳</button>
<input id="an-now"> / <input id="an-len" type="number" min="0.1" step="0.5" title="Длина, с">
<button id="an-add">+ ключ</button><button id="an-del">− ключ</button><select id="an-ease"><option value="smooth">плавно</option><option value="linear">ровно</option><option value="step">скачком</option></select>
<span style="flex:1"></span><button id="an-save">Сохранить</button><button id="an-io">⇅</button><button id="an-min">▾</button><button id="an-close">✕</button></div><div id="an-rows"></div>
<div id="an-box" hidden><textarea id="an-text" spellcheck="false"></textarea><div><button id="an-copy">Копировать</button><button id="an-down">Скачать</button><button id="an-file">Открыть файл</button><button id="an-load">Импортировать</button><button id="an-hide">Назад</button><input id="an-pick" type="file" accept=".json,application/json" hidden></div></div>`;
        document.body.appendChild(ui);
        document.body.classList.add('an-open');
        $('min').onclick = () => {
            $('min').textContent = ui.classList.toggle('min') ? '▴' : '▾';
            frame();
        };
        addEventListener('resize', frame);
        const go = t => {
            play();
            S.t = snap(t);
            refresh();
        };
        const jump = d => {
            const k = [...keysOf(S.ref)].sort((a, b) => d * (a.t - b.t)).find(k => d * (k.t - S.t) > 0.02);
            go(k ? k.t : d > 0 ? S.data.length : 0);
        };
        $('first').onclick = () => go(0);
        $('end').onclick = () => go(S.data.length);
        $('prev').onclick = () => jump(-1);
        $('next').onclick = () => jump(1);
        $('play').onclick = () => play(1);
        $('back').onclick = () => play(-1);
        $('save').onclick = save;
        $('close').onclick = () => {
            play();
            close();
        };
        $('loop').classList.toggle('on', S.data.loop);
        $('loop').onclick = () => {
            S.data.loop = !S.data.loop;
            S.dirty = true;
            $('loop').classList.toggle('on', S.data.loop);
        };
        $('now').onchange = e => {
            const [a, f] = e.target.value.split(':');
            go(+a + (+f || 0) / FPS || 0);
            e.target.blur();
        };
        $('len').value = S.data.length;
        $('len').onchange = e => {
            const last = Math.max(
                0.1,
                ...Object.values(S.data.tracks)
                    .flat()
                    .map(k => k.t)
            ); // never cut off keys
            S.data.length = e.target.value = Math.max(last, +e.target.value || 2);
            S.t = snap(S.t);
            S.dirty = true;
            render();
        };
        $('add').onclick = () => {
            remember();
            setKey([...valueAt(S.ref, S.t)]);
            render();
        };
        $('del').onclick = () => {
            remember();
            S.data.tracks[S.parts[S.ref].name] = keysOf(S.ref).filter(k => k !== near());
            S.dirty = true;
            render();
        };
        $('ease').onchange = e => {
            const k = near();
            if (k) {
                k.e = e.target.value;
                S.dirty = true;
                refresh();
            }
        };

        $('io').onclick = () => {
            play();
            ui.classList.remove('min');
            $('min').textContent = '▾';
            frame();
            $('text').value = JSON.stringify(S.data);
            $('box').hidden = false;
        };
        $('hide').onclick = () => {
            $('box').hidden = true;
        };
        $('copy').onclick = () => {
            $('text').select();
            if (document.execCommand('copy')) notify('Скопировано');
        };
        $('down').onclick = () => {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([$('text').value], { type: 'application/json' }));
            a.download = 'animation.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        };
        $('file').onclick = () => $('pick').click();
        $('pick').onchange = e => {
            const f = e.target.files[0];
            if (f)
                f.text().then(t => {
                    $('text').value = t;
                });
            e.target.value = '';
        };
        $('load').onclick = () => {
            try {
                const d = readData($('text').value);
                S.data = d;
                S.t = 0;
                S.dirty = true;
                $('len').value = d.length;
                $('loop').classList.toggle('on', d.loop);
                $('box').hidden = true;
                render();
                const have = new Set(Object.values(S.parts).map(p => p.name)),
                    miss = Object.keys(d.tracks).filter(n => !have.has(n));
                notify(
                    miss.length ? 'Нет деталей: ' + miss.join(', ') : 'Импортировано, нажмите «Сохранить»',
                    miss.length ? 'err' : undefined
                );
            } catch (e) {
                notify('Это не анимация: ' + e.message, 'err');
            }
        };

        const rows = $('rows');
        let drag = null;
        const timeAt = (x, lane) => {
            const r = lane.getBoundingClientRect();
            return snap(((x - r.left - 10) / (r.width - 20)) * S.data.length);
        };
        rows.onclick = e => {
            const n = e.target.closest('[data-ref]');
            if (n) {
                S.ref = +n.dataset.ref;
                render();
            }
        };
        rows.onchange = e => {
            if (e.target.dataset.i) setAxis(+e.target.dataset.i, parseFloat(e.target.value));
            if (e.target.id === 'an-pivot') {
                S.data.pivots[S.parts[S.ref].name] = +e.target.value;
                S.dirty = true;
                refresh();
            }
        };
        rows.onpointerdown = e => {
            const d = e.target.dataset,
                lane = e.target.closest('.lane');
            if (d.s) drag = { axis: +d.s, x: e.clientX, v: valueAt(S.ref, S.t)[d.s] };
            else if (lane) {
                play();
                const r = lane.getBoundingClientRect(),
                    ref = +d.k;
                drag = { lane: { getBoundingClientRect: () => r } };
                if (d.t !== undefined) {
                    if (ref) {
                        remember();
                        S.ref = ref;
                        drag.key = keysOf(ref).find(k => k.t === +d.t);
                    }
                    S.t = +d.t;
                    render();
                } else {
                    S.t = timeAt(e.clientX, lane);
                    refresh();
                }
            } else return;
            rows.setPointerCapture(e.pointerId);
        };
        rows.onpointermove = e => {
            if (!drag) return;
            if (drag.lane) {
                const t = timeAt(e.clientX, drag.lane);
                if (t === S.t) return;
                S.t = t;
                if (drag.key && !keysOf(S.ref).some(k => k !== drag.key && Math.abs(k.t - t) < 0.03)) {
                    // move a key, never onto another
                    drag.key.t = t;
                    keysOf(S.ref).sort((a, b) => a.t - b.t);
                    S.dirty = true;
                    return render();
                }
                refresh();
            } else {
                const k = drag.axis < 3 ? 1 : 0.05;
                if (Math.abs(e.clientX - drag.x) > 3)
                    setAxis(drag.axis, +(drag.v + (e.clientX - drag.x) * k).toFixed(2));
            }
        };
        rows.onpointerup = rows.onpointercancel = () => {
            drag = null;
        };
        render();
        frame();
        ui.querySelector('.row.on').scrollIntoView({ block: 'nearest' });
    }

    // Shift the picture up so the middle of the view stays visible above the panel.
    function frame() {
        const c = renderer.domElement,
            w = c.clientWidth,
            h = c.clientHeight;
        const hidden = Math.max(0, c.getBoundingClientRect().bottom - ui.getBoundingClientRect().top);
        camera.setViewOffset(w, h, 0, hidden / 2, w, h);
    }

    // Runtime stored in the place. Same maths as pose(): joints via C0, loose parts around their pivot.
    const LUA = `
local data = game:GetService('HttpService'):JSONDecode(RAW)
local n = 0
for _, d in ipairs(script.Parent:GetDescendants()) do
    if d:IsA('BasePart') then
        n = n + 1
    end
end
local parts, joints = {}, {}
for _, d in ipairs(script.Parent:GetDescendants()) do
    if d:IsA('BasePart') then
        parts[d.Name] = { p = d, cf = d.CFrame, s = d.Size }
    elseif d:IsA('Motor6D') or d:IsA('Weld') then
        if d.Part1 then
            joints[d.Part1.Name] = { j = d, c0 = d.C0 }
        end
    end
end
if script.Parent:IsA('BasePart') then
    local d = script.Parent
    parts[d.Name] = { p = d, cf = d.CFrame, s = d.Size }
end
local function at(k, t)
    local a, b
    for _, x in ipairs(k) do
        if x.t <= t then
            a = x
        else
            b = x
            break
        end
    end
    if not a then
        return b.v
    end
    if not b then
        return a.v
    end
    local f = (t - a.t) / (b.t - a.t)
    if a.e == 'smooth' then
        f = f * f * (3 - 2 * f)
    elseif a.e == 'step' then
        f = 0
    end
    local v = {}
    for i = 1, 6 do
        v[i] = a.v[i] + (b.v[i] - a.v[i]) * f
    end
    return v
end
local t = 0
while true do
    for name, info in pairs(parts) do
        local k = data.tracks[name]
        if k and #k > 0 then
            local v = at(k, t)
            local m = CFrame.new(v[4], v[5], v[6]) * CFrame.Angles(math.rad(v[1]), math.rad(v[2]), math.rad(v[3]))
            if joints[name] then
                joints[name].j.C0 = joints[name].c0 * m
            else
                local piv = info.cf * CFrame.new(0, (data.pivots[name] or 0) * info.s.Y, 0)
                info.p.CFrame = piv * m * piv:Inverse() * info.cf
            end
        end
    end
    if t >= data.length then
        if not data.loop then
            break
        end
        t = 0
    end
    t = math.min(data.length, t + task.wait())
end
`;

    const btn = document.createElement('button');
    btn.id = 'an-open-btn';
    btn.textContent = '🎬';
    btn.title = 'Анимация';
    btn.onclick = () => open().catch(e => notify(String(e), 'err'));
    // The tool bar is created later by script.js, so wait for it. It goes first to stay on screen.
    const attach = () => {
        const bar = document.getElementById('tf-bar');
        if (bar) bar.prepend(btn);
        else setTimeout(attach, 500);
    };
    attach();
})();
