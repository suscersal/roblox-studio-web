/* Plugins: Studio-style plugins (.lua / .luau / .rbxm) run in edit mode. «🧩» in the top bar opens the manager
   (install, enable, reload, remove); the buttons a plugin creates with plugin:CreateToolbar():CreateButton() appear
   in the top bar, plugin:CreateDockWidgetPluginGui() opens a floating window with a basic GUI (Frame, ScrollingFrame,
   TextLabel, TextButton, TextBox + UIListLayout/UIPadding/UICorner/UIStroke).
   A self-contained file modelled on cloud.js/collab.js/assistant.js; the server side is the /api/plugins/* block in app.py
   and /api/plugins_scene. Every plugin gets its OWN fengari state (see LUA_PRELUDE) with `plugin`, `game`/`workspace`
   over the open place, Selection, ChangeHistoryService, RunService, HttpService (JSON only), `task`, `require`.
   The scene is edited through /api/instance and subtree inserts through /api/plugins_scene (synchronously), so every
   change is also seen by collaboration and saved with the place. Not supported: network requests, undo recording,
   attributes/tags persistence, events fired by changes made outside the plugin (only Selection.SelectionChanged). */
(function () {
    'use strict';

    // ---------- language ----------
    const DICT = {
        en: {
            btn_title: 'Plugins',
            h: '🧩 Plugins',
            empty: 'No plugins installed. Install a .lua, .luau or .rbxm file.',
            install: '➕ Install plugin',
            example: '⭐ Add example plugin',
            installed: 'Plugin installed: {name}',
            removed: 'Plugin removed: {name}',
            reload: '↻ Reload',
            export: 'Export the plugin file',
            exported: 'Saved: {name}',
            remove: '🗑',
            remove_q: 'Remove the plugin «{name}»?',
            on: 'on',
            close: 'Close',
            hint: 'Plugins run in edit mode. Roblox assets and avatar colors can be loaded through the editor. Output goes to the Output panel.',
            animation_id: '{name} — Roblox animation ID',
            animation_error: 'Could not load the animation',
            err: 'Error',
            no_place: 'No place is open',
            fengari: 'Lua VM (fengari) failed to load — plugins are not started',
            started: 'Plugin started: {name}',
            start_fail: 'Plugin «{name}» did not start: {msg}',
            tip_close: 'Close',
            main_missing: 'The plugin has no Script to run',
        },
        ru: {
            btn_title: 'Плагины',
            h: '🧩 Плагины',
            empty: 'Плагинов нет. Установите файл .lua, .luau или .rbxm.',
            install: '➕ Установить плагин',
            example: '⭐ Добавить пример плагина',
            installed: 'Плагин установлен: {name}',
            removed: 'Плагин удалён: {name}',
            reload: '↻ Перезапустить',
            export: 'Экспортировать файл плагина',
            exported: 'Сохранено: {name}',
            remove: '🗑',
            remove_q: 'Удалить плагин «{name}»?',
            on: 'вкл',
            close: 'Закрыть',
            hint: 'Плагины работают в режиме правки. Через редактор можно загрузить ресурсы Roblox и цвета аватара. Сообщения появляются в панели Output.',
            animation_id: '{name} — ID анимации Roblox',
            animation_error: 'Не удалось загрузить анимацию',
            err: 'Ошибка',
            no_place: 'Карта не открыта',
            fengari: 'Lua VM (fengari) не загрузилась — плагины не запущены',
            started: 'Плагин запущен: {name}',
            start_fail: 'Плагин «{name}» не запустился: {msg}',
            tip_close: 'Закрыть',
            main_missing: 'В плагине нет Script для запуска',
        },
    };
    function lang() {
        try {
            if (typeof LANG !== 'undefined' && DICT[LANG]) return LANG;
        } catch (e) {
            /* LANG is not declared yet */
        }
        return 'en';
    }
    function T(k, v) {
        let s = (DICT[lang()] || DICT.en)[k] || DICT.en[k] || k;
        if (v) for (const x in v) s = s.split('{' + x + '}').join(v[x]);
        return s;
    }
    const esc = s =>
        String(s == null ? '' : s).replace(
            /[&<>"']/g,
            c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
        );
    const $ = id => document.getElementById(id);
    function say(msg, type) {
        try {
            notify(msg, type);
        } catch (e) {
            console.log(msg);
        }
    }
    async function call(method, url, body) {
        try {
            const opts = { method: method, headers: { 'Content-Type': 'application/json', 'X-Lang': lang() } };
            if (body !== undefined) opts.body = JSON.stringify(body);
            const r = await fetch(url, opts);
            return await r.json();
        } catch (e) {
            return { ok: false, error: String(e) };
        }
    }
    // The Roblox API is synchronous (part.Position = ...), so the bridge talks to the server synchronously too.
    function sj(method, url, body) {
        const x = new XMLHttpRequest();
        x.open(method, url, false);
        x.setRequestHeader('Content-Type', 'application/json');
        x.setRequestHeader('X-Lang', lang());
        x.send(body === undefined ? null : JSON.stringify(body));
        try {
            return JSON.parse(x.responseText);
        } catch (e) {
            return { ok: false, error: 'HTTP ' + x.status };
        }
    }
    function logOut(level, text, P) {
        try {
            logLuaOutput(level, text, 'Plugin:' + (P ? P.name : '?'));
        } catch (e) {
            console.log('[Plugin] ' + text);
        }
    }

    // ---------- the scene (a snapshot of the hierarchy + properties of the objects a plugin touches) ----------
    // ref -1 is `game` (DataModel), refs >= 0 are the open place, refs <= -10 are plugin-local objects (VS): the scripts
    // of the plugin itself, window GUI and Instance.new(...) objects that have no parent yet. As in Roblox, a new
    // object lives only in the plugin until it gets a Parent inside the place — then it is created in the place.
    const SC = { loaded: false, v: '', tok: -1, cls: new Map(), name: new Map(), parent: new Map(), kids: new Map() };
    const PC = new Map(); // ref -> props until a write or a new scene version
    const VS = new Map(); // plugin-local objects: ref -> {cls, name, parent, kids[], props{}, P}
    let TOK = 0,
        tokTimer = false,
        vNext = -10;
    const sceneDebugIds = new Map();
    let nextDebugId = 0,
        debugPlace = null;
    const NONE = { none: true };
    const isV = r => typeof r === 'number' && r <= -10;
    const refOf = x => (x && typeof x === 'object' && x['$ref'] !== undefined ? x['$ref'] : x);

    function touch() {
        if (tokTimer) return;
        tokTimer = true;
        setTimeout(() => {
            tokTimer = false;
            TOK++;
        }, 0);
    }
    function clearScene() {
        SC.loaded = false;
        SC.v = '';
        SC.cls.clear();
        SC.name.clear();
        SC.parent.clear();
        SC.kids.clear();
        PC.clear();
    }
    function addSceneNode(ref, cls, name, parent) {
        SC.cls.set(ref, cls);
        SC.name.set(ref, name);
        SC.parent.set(ref, parent);
        if (!SC.kids.has(parent)) SC.kids.set(parent, []);
        SC.kids.get(parent).push(ref);
    }
    // Re-reads the hierarchy only when the server's scene version changed (any edit bumps it).
    function ensureScene() {
        touch();
        if (SC.loaded && SC.tok === TOK) return;
        SC.tok = TOK;
        const v = sj('GET', '/api/plugins_scene_version');
        if (!v.ok || !v.v) {
            clearScene();
            throw new Error(T('no_place'));
        }
        if (SC.loaded && SC.v === v.v.join(':')) return;
        const r = sj('GET', '/api/plugins_scene');
        if (!r.ok) {
            clearScene();
            throw new Error(r.error || T('no_place'));
        }
        clearScene();
        for (const row of r.items) addSceneNode(...row);
        if (debugPlace !== r.v[0]) {
            sceneDebugIds.clear();
            debugPlace = r.v[0];
        } else for (const ref of sceneDebugIds.keys()) if (!SC.cls.has(ref)) sceneDebugIds.delete(ref);
        SC.v = r.v.join(':');
        SC.loaded = true;
    }
    function sceneHas(ref) {
        ensureScene();
        return SC.cls.has(ref);
    }
    function clsOf(ref) {
        if (ref === -1) return 'DataModel';
        if (isV(ref)) return VS.get(ref)?.cls;
        ensureScene();
        return SC.cls.get(ref);
    }
    function nameOf(ref) {
        if (ref === -1) return 'Game';
        if (isV(ref)) return VS.get(ref)?.name;
        ensureScene();
        return SC.name.get(ref);
    }
    function parentOf(ref) {
        // -1 = game, null = no parent
        if (ref === -1) return null;
        if (isV(ref)) return VS.get(ref)?.parent ?? null;
        ensureScene();
        return SC.parent.get(ref) ?? null;
    }
    function kidsOf(ref) {
        if (isV(ref)) return VS.get(ref)?.kids || [];
        ensureScene();
        return SC.kids.get(ref) || [];
    }
    function exists(ref) {
        return ref === -1 || (isV(ref) ? VS.has(ref) : sceneHas(ref));
    }
    function mustExist(ref) {
        if (!exists(ref)) throw new Error('The object has been destroyed or does not exist');
    }

    function getDebugId(ref) {
        mustExist(ref);
        let id = 0;
        if (isV(ref)) {
            const o = VS.get(ref);
            if (o.debugId === undefined) o.debugId = ++nextDebugId;
            id = o.debugId;
        } else if (ref !== -1) {
            if (!sceneDebugIds.has(ref)) sceneDebugIds.set(ref, ++nextDebugId);
            id = sceneDebugIds.get(ref);
        }
        return id.toString(16).toUpperCase();
    }

    const IS_A = {
        BasePart: [
            'Part',
            'MeshPart',
            'WedgePart',
            'CornerWedgePart',
            'TrussPart',
            'UnionOperation',
            'NegateOperation',
            'SpawnLocation',
            'Seat',
            'VehicleSeat',
        ],
        PVInstance: ['BasePart', 'Model', 'Actor'],
        Model: ['Actor'],
        GuiObject: [
            'Frame',
            'ScrollingFrame',
            'TextLabel',
            'TextButton',
            'TextBox',
            'ImageLabel',
            'ImageButton',
            'ViewportFrame',
            'CanvasGroup',
        ],
        GuiButton: ['TextButton', 'ImageButton'],
        GuiBase2d: ['GuiObject', 'LayerCollector'],
        LayerCollector: ['ScreenGui', 'SurfaceGui', 'BillboardGui', 'DockWidgetPluginGui'],
        LuaSourceContainer: ['Script', 'LocalScript', 'ModuleScript'],
        BaseScript: ['Script', 'LocalScript'],
        HandleAdornment: [
            'BoxHandleAdornment',
            'SphereHandleAdornment',
            'CylinderHandleAdornment',
            'ConeHandleAdornment',
            'LineHandleAdornment',
        ],
        JointInstance: ['Motor6D', 'Motor', 'Weld', 'Snap'],
        DataModelMesh: ['SpecialMesh', 'BlockMesh', 'CylinderMesh'],
        UIComponent: [
            'UIListLayout',
            'UIGridLayout',
            'UIPadding',
            'UICorner',
            'UIStroke',
            'UIScale',
            'UIAspectRatioConstraint',
        ],
        UILayout: ['UIListLayout', 'UIGridLayout'],
        Light: ['PointLight', 'SpotLight', 'SurfaceLight'],
        ValueBase: [
            'IntValue',
            'NumberValue',
            'StringValue',
            'BoolValue',
            'ObjectValue',
            'Color3Value',
            'Vector3Value',
            'CFrameValue',
        ],
    };
    function isA(cls, target) {
        if (!cls) return false;
        if (cls === target || target === 'Instance') return true;
        const subs = IS_A[target];
        return !!subs && subs.some(s => isA(cls, s));
    }

    // ---------- reading / writing properties of the place's objects ----------
    const DEFAULTS = {
        Transparency: 0,
        Reflectance: 0,
        Anchored: false,
        CanCollide: true,
        CanQuery: true,
        CanTouch: true,
        Massless: false,
        Locked: false,
        Archivable: true,
        Enabled: true,
        Material: 256,
        CastShadow: true,
    };
    const SKIP_CLONE = new Set(['AttributesSerialize', 'Tags', 'Name']);
    // Plugin GUI lives over the 3D view: positions given to Lua start at its corner, the same origin as Position
    function guiPoint(x, y) {
        const v = document.getElementById('viewport'),
            o = v ? v.getBoundingClientRect() : { left: 0, top: 0 };
        return { x: x - o.left, y: y - o.top };
    }
    const HOVERED = new Map(); // elements a finger touched: still "under the mouse"
    // the current camera is the editor's viewport camera
    function viewCF() {
        if (typeof camera === 'undefined' || !camera) return identityCF({ x: 0, y: 10, z: 20 });
        camera.updateMatrixWorld();
        return matrixCF(camera.matrixWorld);
    }
    function sceneProps(ref) {
        let p = PC.get(ref);
        if (p) return p;
        const r = sj('GET', '/api/instance/' + ref);
        p = (r && r.ok && r.props) || {};
        for (const k in p) p[k] = typed(p[k], k);
        PC.set(ref, p);
        return p;
    }
    function identityCF(pos) {
        return { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], position: pos };
    }
    const REF_PROPS = new Set([
        'CurrentCamera',
        'PrimaryPart',
        'Adornee',
        'Part0',
        'Part1',
        'Attachment0',
        'Attachment1',
        'CameraSubject',
    ]);
    const isReference = (cls, key) => REF_PROPS.has(key) || (cls === 'ObjectValue' && key === 'Value');
    function partColor(p) {
        const c = p.Color3uint8;
        return p.Color || p.Color3 || (c ? col(c.r / 255, c.g / 255, c.b / 255) : col(0.64, 0.64, 0.65));
    }
    function editorCamera(ref) {
        return (
            clsOf(ref) === 'Camera' &&
            (!isV(ref) ? SC.cls.get(SC.parent.get(ref)) === 'Workspace' : VS.get(ref).P.camera === ref)
        );
    }
    function readProp(ref, name) {
        mustExist(ref);
        if (name === 'ClassName') return clsOf(ref);
        if (name === 'Name') return nameOf(ref);
        if (name === 'Parent') {
            const p = parentOf(ref);
            return p === null ? null : { '$ref': p };
        }
        if (ref === -1) return NONE;
        if (editorCamera(ref)) {
            if (name === 'CFrame' || name === 'Focus') return viewCF();
            if (name === 'FieldOfView' && typeof camera !== 'undefined' && camera) return camera.fov;
            if (name === 'ViewportSize') {
                const r = $('viewport').getBoundingClientRect();
                return { '$t': 'V2', x: r.width, y: r.height };
            }
        }
        const o = VS.get(ref),
            cls = clsOf(ref);
        const p = o ? o.props : sceneProps(ref);
        if ((name === 'C0' || name === 'C1') && isA(cls, 'JointInstance'))
            return p[name] || identityCF({ x: 0, y: 0, z: 0 });
        if (name === 'Position' && p.CFrame) return p.CFrame.position;
        if (name === 'Color' && isA(cls, 'BasePart')) return partColor(p);
        if (name === 'PrimaryPart' && cls === 'Model' && !(name in p)) return null;
        if (o) {
            if (name === 'AbsoluteSize' || name === 'AbsolutePosition') {
                renderNow();
                const el = GEL.get(ref),
                    r = el ? measure(el) : { width: 0, height: 0, left: 0, top: 0 };
                const at = guiPoint(r.left, r.top);
                return name === 'AbsoluteSize'
                    ? { '$t': 'V2', x: r.width, y: r.height }
                    : { '$t': 'V2', x: at.x, y: at.y };
            }
            if (name === 'AbsoluteContentSize' && (o.cls === 'UIListLayout' || o.cls === 'UIGridLayout'))
                return contentSize(o);
            if (name in p) return p[name];
            if (isA(cls, 'BasePart')) {
                if (name in DEFAULTS) return DEFAULTS[name];
                if (name === 'CFrame') return identityCF(p.Position || { x: 0, y: 0, z: 0 });
                if (name === 'Position') return { x: 0, y: 0, z: 0 };
                if (name === 'Size') return { x: 4, y: 1, z: 2 };
            }
            return guiDefault(cls, name) ?? NONE;
        }
        if (name === 'ViewportSize') return { '$t': 'V2', x: window.innerWidth, y: window.innerHeight };
        if (name === 'CFrame') {
            if (p.CFrame && p.CFrame.matrix && p.CFrame.position) return p.CFrame;
            if (p.Position) return identityCF(p.Position);
            return cls === 'Pose' ? GD.Pose.CFrame : NONE;
        }
        if (name === 'Orientation') return p.Rotation || NONE;
        if (name === 'Color') return p.Color || p.Color3 || NONE;
        if (isReference(cls, name)) {
            if (!(name in p)) return NONE;
            const v = p[name];
            return typeof v === 'number' && v >= 0 && SC.cls.has(v) ? { '$ref': v } : null;
        }
        if (name in p) return p[name];
        if (name in DEFAULTS && (isA(cls, 'BasePart') || name === 'Enabled' || name === 'Archivable'))
            return DEFAULTS[name];
        if (cls === 'Pose' || cls === 'Keyframe' || cls === 'KeyframeSequence') return GD[cls][name] ?? NONE;
        if (name === 'Shape' && cls === 'Part') return 1;
        if (name === 'Source' && isA(cls, 'LuaSourceContainer')) return '';
        return NONE;
    }
    function getMember(P, ref, name) {
        const value = readProp(ref, name);
        if (name === 'CurrentCamera' && !isV(ref) && clsOf(ref) === 'Workspace' && (!value || value === NONE)) {
            if (!P.camera) {
                P.camera = newVirtual('Camera', P);
                VS.get(P.camera).props.FieldOfView = 70;
            }
            return { '$ref': P.camera };
        }
        if (value !== NONE) return value;
        const kids = kidsOf(ref);
        const child = kids.find(id => nameOf(id) === name);
        if (child !== undefined) return { '$ref': child };
        if (ref === -1 && name === 'CoreGui') return { '$ref': coreGuiOf(P) };
        let message = name + ' is not a valid member of ' + clsOf(ref);
        if (isV(ref)) {
            message += ' "' + nameOf(ref) + '"';
            message += kids.length ? ' (children: ' + kids.slice(0, 12).map(nameOf).join(', ') + ')' : ' (no children)';
        }
        throw new Error(message);
    }
    function enumNumber(v) {
        if (v && v['$t'] === 'Enum') {
            // the camera type only matters to the running game: accept it and keep the number
            if (!v.k && v.e === 'CameraType')
                return ['Fixed', 'Attach', 'Watch', 'Track', 'Follow', 'Custom', 'Scriptable', 'Orbital'].indexOf(v.n);
            if (!v.k && v.e === 'HumanoidDisplayDistanceType') return ['Viewer', 'Subject', 'None'].indexOf(v.n);
            // an enum whose numbers are not known here: leave the property as it was instead of stopping the plugin
            if (!v.k) {
                console.warn('[plugins] not saved: Enum.' + v.e + '.' + v.n);
                return undefined;
            }
            return v.v;
        }
        return v;
    }
    function post(ref, prop, value) {
        const r = sj('POST', '/api/instance/' + ref, { prop, value: refOf(value), plugin: true });
        if (!r || !r.ok) throw new Error((r && r.error) || 'Could not set ' + prop);
        for (const [id, cf] of Object.entries(r.poses || {})) {
            PC.delete(Number(id));
            const mesh = typeof sceneObjs !== 'undefined' && sceneObjs[id];
            if (!mesh || !cf.matrix) continue;
            const m = cfM4(cf);
            mesh.position.setFromMatrixPosition(m);
            mesh.quaternion.setFromRotationMatrix(m);
            mesh.updateMatrix();
        }
    }
    function writeScene(ref, name, value) {
        value = enumNumber(value);
        if (value === undefined) return;
        if (name === 'Name') {
            post(ref, 'Name', String(value));
            SC.name.set(ref, String(value));
        } else if (name === 'Orientation') post(ref, 'Rotation', value);
        else if (name === 'Color') {
            post(ref, 'Color', value);
            if ('Color3' in sceneProps(ref)) post(ref, 'Color3', value);
        } else post(ref, name, value);
        PC.delete(ref);
    }
    function setProp(ref, name, value) {
        mustExist(ref);
        if (ref === -1) throw new Error('Cannot set a property of game');
        if (name === 'ClassName') throw new Error('Unable to assign property ClassName. Property is read-only');
        if (editorCamera(ref) && typeof camera !== 'undefined' && camera && !isPlaying) {
            if (name === 'CFrame') {
                Object.assign(target, value.position);
                spherical.theta = Math.atan2(value.matrix[2], value.matrix[8]);
                spherical.phi = Math.acos(Math.max(-1, Math.min(1, value.matrix[5])));
                updateCamera();
                camera.quaternion.setFromRotationMatrix(cfM4(value));
                camera.updateMatrixWorld();
                return;
            }
            if (name === 'FieldOfView') {
                camera.fov = Math.max(1, Math.min(120, value));
                camera.updateProjectionMatrix();
                return;
            }
            if (name === 'CameraType' || name === 'Focus') return;
        }
        if (isV(ref)) {
            const o = VS.get(ref);
            const old = o.props[name];
            if (
                old?.$t === 'UDim2' &&
                value?.$t === 'UDim2' &&
                old.xs === value.xs &&
                old.xo === value.xo &&
                old.ys === value.ys &&
                old.yo === value.yo
            )
                return;
            if (name === 'Name') o.name = String(value);
            else if (name === 'Position' && isA(o.cls, 'BasePart'))
                o.props.CFrame = { ...readProp(ref, 'CFrame'), position: value };
            else o.props[name] = value;
            vChanged(ref, name);
            return;
        }
        writeScene(ref, name, value);
        markDirty();
    }

    // ---------- creating / moving / deleting ----------
    let dirtyTimer = null;
    // After the plugin edited the place the viewport and Explorer are refreshed (once, a moment after the last edit).
    function markDirty() {
        if (dirtyTimer) clearTimeout(dirtyTimer);
        dirtyTimer = setTimeout(async () => {
            dirtyTimer = null;
            try {
                if (typeof isPlaying !== 'undefined' && isPlaying) return;
                await loadTree();
                window.rswQuietReload = true;
                try {
                    await reloadScene();
                } finally {
                    window.rswQuietReload = false;
                }
            } catch (e) {
                console.warn('[plugins] refresh', e);
            }
        }, 120);
    }
    // A cloned rig may contain thousands of properties and forward references.
    function materialize(root, parent) {
        const items = subtree(root).map(ref => {
            const o = VS.get(ref),
                props = { Name: o.name };
            if (isA(o.cls, 'BasePart')) {
                props.CFrame = readProp(ref, 'CFrame');
                props.Size = readProp(ref, 'Size');
            }
            for (const [k, v] of Object.entries(o.props)) {
                if (k === 'UniqueId' || k === 'HistoryId' || k.startsWith('_')) continue;
                props[k] = enumNumber(v);
            }
            return { ref, cls: o.cls, parent: o.parent, props };
        });
        const result =
            items.length === 1 && Object.keys(items[0].props).length === 1
                ? sj('PUT', '/api/instance', { class: items[0].cls, name: items[0].props.Name, parent })
                : sj('POST', '/api/plugins_scene', { parent, items });
        if (!result.ok || !Number.isInteger(result.first ?? result.ref))
            throw new Error(result.error || 'Could not insert plugin objects');
        const first = result.first ?? result.ref;
        const moved = new Map(items.map((item, i) => [item.ref, first + i]));
        detach(root);
        for (const item of items) {
            const ref = moved.get(item.ref),
                o = VS.get(item.ref);
            const p = item.ref === root ? parent : moved.get(item.parent);
            addSceneNode(ref, o.cls, o.name, p);
            PC.delete(ref);
            sceneDebugIds.delete(ref);
            if (o.debugId !== undefined) sceneDebugIds.set(ref, o.debugId);
            if (o.P.attrs.has(item.ref)) {
                o.P.attrs.set(ref, o.P.attrs.get(item.ref));
                o.P.attrs.delete(item.ref);
            }
            VS.delete(item.ref);
        }
        return Array.from(moved);
    }
    function detach(ref) {
        const p = parentOf(ref);
        if (p === null) return;
        if (isV(ref)) {
            const po = VS.get(p);
            if (po) po.kids = po.kids.filter(k => k !== ref);
            VS.get(ref).parent = undefined;
        }
    }
    function coreGuiOf(P) {
        if (!P.coreGui) P.coreGui = newVirtual('CoreGui', P);
        return P.coreGui;
    }
    // Size of what a UIListLayout / UIGridLayout arranges inside its parent
    function contentSize(o) {
        renderNow();
        const par = VS.get(o.parent),
            el = GEL.get(o.parent);
        const items = par
            ? par.kids.filter(c => {
                  const k = VS.get(c);
                  return k && !k.cls.startsWith('UI') && !/Script/.test(k.cls) && k.props.Visible !== false;
              })
            : [];
        const size = el ? el.getBoundingClientRect() : { width: 0, height: 0 };
        if (o.cls === 'UIGridLayout') {
            const cell = gv(o, 'CellSize'),
                pad = gv(o, 'CellPadding');
            const cw = cell.xs * size.width + cell.xo,
                ch = cell.ys * size.height + cell.yo;
            const px = pad.xs * size.width + pad.xo,
                py = pad.ys * size.height + pad.yo;
            const cols = Math.max(1, Math.min(items.length, Math.floor((size.width + px) / Math.max(1, cw + px)))),
                rows = Math.ceil(items.length / cols);
            return { '$t': 'V2', x: items.length ? cols * (cw + px) - px : 0, y: rows ? rows * (ch + py) - py : 0 };
        }
        const rects = items
            .map(c => GEL.get(c))
            .filter(Boolean)
            .map(e => e.getBoundingClientRect());
        if (!rects.length) return { '$t': 'V2', x: 0, y: 0 };
        return {
            '$t': 'V2',
            x: Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left)),
            y: Math.max(...rects.map(r => r.bottom)) - Math.min(...rects.map(r => r.top)),
        };
    }
    // The file stores UDim/UDim2/Vector2 without a type tag; the Lua side and the GUI renderer need one
    // Enum properties are plain numbers in a model file; names by number
    const FILE_ENUMS = {
        FillDirection: ['FillDirection', ['Horizontal', 'Vertical']],
        SortOrder: ['SortOrder', ['Name', 'Custom', 'LayoutOrder']],
        HorizontalAlignment: ['HorizontalAlignment', ['Center', 'Left', 'Right']],
        VerticalAlignment: ['VerticalAlignment', ['Center', 'Top', 'Bottom']],
        TextXAlignment: ['TextXAlignment', ['Left', 'Right', 'Center']],
        TextYAlignment: ['TextYAlignment', ['Top', 'Center', 'Bottom']],
        AutomaticSize: ['AutomaticSize', ['None', 'X', 'Y', 'XY']],
        ScaleType: ['ScaleType', ['Stretch', 'Slice', 'Tile', 'Fit', 'Crop']],
    };
    function typed(v, key) {
        const en_ = typeof v === 'number' && FILE_ENUMS[key];
        if (en_ && en_[1][v] !== undefined) return { '$t': 'Enum', e: en_[0], n: en_[1][v], v: v, k: true };
        if (!v || typeof v !== 'object' || v['$t']) return v;
        const keys = Object.keys(v).sort().join();
        if (v.angles_deg && v.position) {
            // compact rotations can also carry a special_id
            const [x, y, z] = v.angles_deg.map(a => (a * Math.PI) / 180);
            const cx = Math.cos(x),
                sx = Math.sin(x),
                cy = Math.cos(y),
                sy = Math.sin(y),
                cz = Math.cos(z),
                sz = Math.sin(z);
            return {
                '$t': 'CF',
                position: v.position,
                matrix: [
                    cy * cz,
                    -cy * sz,
                    sy,
                    sx * sy * cz + cx * sz,
                    -sx * sy * sz + cx * cz,
                    -sx * cy,
                    -cx * sy * cz + sx * sz,
                    cx * sy * sz + sx * cz,
                    cx * cy,
                ],
            };
        }
        if (keys === 'x,y' && v.x && typeof v.x === 'object')
            return { '$t': 'UDim2', xs: v.x.scale, xo: v.x.offset, ys: v.y.scale, yo: v.y.offset };
        if (keys === 'x,y') return { '$t': 'V2', x: v.x, y: v.y };
        if (keys === 'matrix,position') return { '$t': 'CF', matrix: v.matrix, position: v.position };
        if (keys === 'x,y,z') return { '$t': 'V3', x: v.x, y: v.y, z: v.z };
        if (keys === 'b,g,r') return { '$t': 'C3', r: v.r, g: v.g, b: v.b };
        if (keys === 'offset,scale') return { '$t': 'UDim', s: v.scale, o: v.offset };
        return v;
    }
    function newVirtual(cls, P) {
        const ref = vNext--;
        VS.set(ref, { cls, name: cls, parent: undefined, kids: [], props: {}, P });
        if (EDITOR_ONLY.has(cls)) adornKick();
        return ref;
    }
    function attachVirtual(ref, parent) {
        VS.get(ref).parent = parent ?? undefined;
        if (isV(parent)) VS.get(parent).kids.push(ref);
    }
    function setParent(ref, parent, P) {
        mustExist(ref);
        if (parent != null) {
            mustExist(parent);
            // a cycle: a descendant cannot become the parent
            for (let a = parent, g = 0; a !== null && g < 200; a = parentOf(a), g++)
                if (a === ref) throw new Error('Attempt to set ' + nameOf(ref) + ' as its own descendant');
        }
        if (isV(ref)) {
            const o = VS.get(ref);
            const sceneParent = parent != null && !isV(parent);
            const onCamera = sceneParent && clsOf(parent) === 'Camera';
            // Adornments stay in the editor even when parented to a scene object.
            if (sceneParent && !onCamera && EDITOR_ONLY.has(o.cls)) parent = coreGuiOf(o.P);
            if (
                parent == null ||
                isV(parent) ||
                (onCamera && (o.props.Archivable === false || o.cls === 'Model' || EDITOR_ONLY.has(o.cls)))
            ) {
                detach(ref);
                attachVirtual(ref, parent);
                vChanged(ref, 'Parent');
                return;
            }
            if (isA(o.cls, 'GuiBase2d')) throw new Error('A GUI object cannot be put into the place');
            const moved = materialize(ref, parent);
            markDirty();
            return moved;
        }
        // an object of the place
        if (isV(parent)) throw new Error('An object of the place cannot be put into a plugin window');
        if (parent == null && isA(clsOf(ref), 'JointInstance') && !kidsOf(ref).length) {
            const copy = cloneTree(ref, P);
            VS.get(copy).debugId = parseInt(getDebugId(ref), 16);
            destroy(ref);
            return [[ref, copy]];
        }
        // plugins park their empty helper containers with Parent = nil and put them back later: leave such a one where it is
        if (parent == null && ['Model', 'Folder'].includes(clsOf(ref)) && !kidsOf(ref).length) return;
        if (parent == null)
            throw new Error('Moving an object out of the place (Parent = nil) is not supported; use :Destroy()');
        const r = sj('POST', '/api/reparent', { refs: [ref], parent: parent });
        if (!r || !r.ok) throw new Error((r && r.error) || 'Could not change the parent');
        const old = SC.parent.get(ref);
        if (SC.kids.has(old))
            SC.kids.set(
                old,
                SC.kids.get(old).filter(k => k !== ref)
            );
        SC.parent.set(ref, parent);
        if (!SC.kids.has(parent)) SC.kids.set(parent, []);
        SC.kids.get(parent).push(ref);
        PC.delete(ref);
        markDirty();
    }
    function destroy(ref) {
        if (!exists(ref) || ref === -1) return;
        if (isV(ref)) {
            for (const c of kidsOf(ref)) destroy(c);
            detach(ref);
            vDestroyed(ref);
            VS.delete(ref);
            return;
        }
        const del = r => {
            // children first, so no orphans stay in the file
            for (const c of kidsOf(r)) del(c);
            const result = sj('DELETE', '/api/instance/' + r);
            if (!result.ok) throw new Error(result.error || 'Could not remove object');
            const p = SC.parent.get(r);
            if (SC.kids.has(p))
                SC.kids.set(
                    p,
                    SC.kids.get(p).filter(k => k !== r)
                );
            SC.cls.delete(r);
            SC.name.delete(r);
            SC.parent.delete(r);
            SC.kids.delete(r);
            PC.delete(r);
            sceneDebugIds.delete(r);
        };
        del(ref);
        if (typeof selectedRefs !== 'undefined' && selectedRefs.has(ref)) {
            selectedRefs.delete(ref);
            if (selectedRef === ref) selectedRef = null;
        }
        markDirty();
    }
    // Allocate all copies first so forward references (such as PrimaryPart) can be remapped.
    function cloneTree(root, P) {
        mustExist(root);
        const copies = new Map(subtree(root).map(id => [id, newVirtual(clsOf(id), P)]));
        for (const [id, copy] of copies) {
            const o = VS.get(copy),
                source = VS.get(id);
            o.name = nameOf(id);
            attachVirtual(copy, copies.get(parentOf(id)));
            if (P.attrs.has(id)) P.attrs.set(copy, { ...P.attrs.get(id) });
            // Property values are replaced on write and copied into Lua on read.
            const props = source ? source.props : sceneProps(id);
            for (const key in props) {
                if (!source && SKIP_CLONE.has(key)) continue;
                const v = !source && isReference(o.cls, key) ? readProp(id, key) : props[key];
                o.props[key] = copies.has(v?.$ref) ? { '$ref': copies.get(v.$ref) } : v;
            }
        }
        return copies.get(root);
    }
    function fullName(ref) {
        const parts = [];
        for (let r = ref, g = 0; r !== null && r !== undefined && g < 200; r = parentOf(r), g++) {
            if (r === -1) {
                parts.unshift('game');
                break;
            }
            parts.unshift(nameOf(r));
        }
        return parts.join('.');
    }
    // Keep parent-first order for both insertion and Lua iteration.
    function subtree(ref, out = []) {
        out.push(ref);
        for (const child of kidsOf(ref)) subtree(child, out);
        return out;
    }
    function query(ref, method, arg, recursive) {
        mustExist(ref);
        switch (method) {
            case 'GetChildren':
                return kidsOf(ref).map(c => ({ '$ref': c }));
            case 'GetDescendants':
                return subtree(ref)
                    .slice(1)
                    .map(c => ({ '$ref': c }));
            case 'GetJoints': {
                const joints = [];
                const check = (id, props) => {
                    if (refOf(props.Part0) === ref || refOf(props.Part1) === ref) joints.push({ '$ref': id });
                };
                if (isV(ref)) {
                    for (const [id, o] of VS)
                        if (o.P === VS.get(ref).P && o.parent != null && isA(o.cls, 'JointInstance'))
                            check(id, o.props);
                } else {
                    for (const [id, cls] of SC.cls) if (isA(cls, 'JointInstance')) check(id, sceneProps(id));
                }
                return joints;
            }
            case 'FindFirstChild':
            case 'FindFirstChildOfClass':
            case 'FindFirstChildWhichIsA': {
                const test =
                    method === 'FindFirstChild'
                        ? c => nameOf(c) === arg
                        : method === 'FindFirstChildOfClass'
                          ? c => clsOf(c) === arg
                          : c => isA(clsOf(c), arg);
                const search = r => {
                    const ks = kidsOf(r);
                    for (const c of ks) if (test(c)) return c;
                    if (recursive)
                        for (const c of ks) {
                            const f = search(c);
                            if (f !== undefined) return f;
                        }
                    return undefined;
                };
                const f = search(ref);
                return f === undefined ? null : { '$ref': f };
            }
            case 'FindFirstAncestor':
            case 'FindFirstAncestorOfClass':
            case 'FindFirstAncestorWhichIsA': {
                for (let p = parentOf(ref), g = 0; p !== null && g < 200; p = parentOf(p), g++) {
                    if (p === -1) break;
                    if (
                        method === 'FindFirstAncestor'
                            ? nameOf(p) === arg
                            : method === 'FindFirstAncestorOfClass'
                              ? clsOf(p) === arg
                              : isA(clsOf(p), arg)
                    )
                        return { '$ref': p };
                }
                return null;
            }
            case 'IsA':
                return isA(clsOf(ref), arg);
            case 'IsDescendantOf': {
                for (let p = parentOf(ref), g = 0; p !== null && g < 200; p = parentOf(p), g++)
                    if (p === arg) return true;
                return false;
            }
            case 'GetFullName':
                return fullName(ref);
        }
        throw new Error('Unknown query ' + method);
    }

    // ---------- plugin windows (DockWidgetPluginGui) and their GUI ----------
    const GUI_OBJ = new Set(IS_A.GuiObject);
    const ud2 = (xs, xo, ys, yo) => ({ '$t': 'UDim2', xs: xs, xo: xo, ys: ys, yo: yo });
    const ud = (s, o) => ({ '$t': 'UDim', s: s, o: o });
    const en = (e, n) => ({ '$t': 'Enum', e: e, n: n, v: 0, k: false });
    const col = (r, g, b) => ({ r: r, g: g, b: b });
    const TXT = col(0.106, 0.165, 0.208);
    const GD = {
        base: {
            Size: ud2(0, 100, 0, 100),
            Position: ud2(0, 0, 0, 0),
            AnchorPoint: { '$t': 'V2', x: 0, y: 0 },
            BackgroundColor3: col(0.639, 0.635, 0.647),
            BackgroundTransparency: 0,
            BorderSizePixel: 1,
            BorderColor3: TXT,
            Visible: true,
            LayoutOrder: 0,
            ClipsDescendants: false,
            Active: false,
            ZIndex: 1,
            AutomaticSize: en('AutomaticSize', 'None'),
        },
        TextLabel: {
            BackgroundColor3: col(1, 1, 1),
            Text: 'Label',
            TextColor3: TXT,
            TextSize: 14,
            TextWrapped: false,
            TextXAlignment: en('TextXAlignment', 'Center'),
            TextYAlignment: en('TextYAlignment', 'Center'),
        },
        TextButton: {
            Text: 'Button',
            TextColor3: TXT,
            TextSize: 14,
            TextWrapped: false,
            TextXAlignment: en('TextXAlignment', 'Center'),
            TextYAlignment: en('TextYAlignment', 'Center'),
        },
        TextBox: {
            BackgroundColor3: col(1, 1, 1),
            Text: '',
            PlaceholderText: '',
            TextColor3: TXT,
            TextSize: 14,
            ClearTextOnFocus: true,
            MultiLine: false,
            TextEditable: true,
            TextXAlignment: en('TextXAlignment', 'Center'),
        },
        ImageLabel: { BackgroundColor3: col(1, 1, 1), Image: '' },
        ImageButton: { Image: '' },
        UIFlexItem: { FlexMode: en('UIFlexMode', 'None') },
        ScrollingFrame: { CanvasSize: ud2(0, 0, 2, 0), ScrollBarThickness: 12 },
        UIListLayout: {
            FillDirection: en('FillDirection', 'Vertical'),
            Padding: ud(0, 0),
            SortOrder: en('SortOrder', 'LayoutOrder'),
            HorizontalAlignment: en('HorizontalAlignment', 'Left'),
            VerticalAlignment: en('VerticalAlignment', 'Top'),
        },
        UIPadding: { PaddingTop: ud(0, 0), PaddingBottom: ud(0, 0), PaddingLeft: ud(0, 0), PaddingRight: ud(0, 0) },
        UICorner: { CornerRadius: ud(0, 8) },
        UIStroke: { Color: col(0, 0, 0), Thickness: 1 },
        DockWidgetPluginGui: { Title: '', Enabled: false },
        UIGridLayout: {
            CellSize: ud2(0, 100, 0, 100),
            CellPadding: ud2(0, 5, 0, 5),
            SortOrder: en('SortOrder', 'LayoutOrder'),
        },
        Pose: { EasingStyle: 0, EasingDirection: 0, Weight: 1, CFrame: identityCF({ x: 0, y: 0, z: 0 }) },
        KeyframeSequence: { Priority: 2, Loop: false },
        Keyframe: { Time: 0 },
    };
    for (const c of ['TextLabel', 'TextButton', 'TextBox'])
        Object.assign(GD[c], {
            Font: en('Font', 'Legacy'),
            TextScaled: false,
            TextTransparency: 0,
            TextStrokeTransparency: 1,
            TextStrokeColor3: col(0, 0, 0),
            RichText: false,
            LineHeight: 1,
            TextTruncate: en('TextTruncate', 'None'),
        });
    const assetId = s => {
        const m = /(?:id=|rbxassetid:\/\/|^)(\d{3,})/.exec(String(s || ''));
        return m ? m[1] : null;
    };
    // RichText: only the safe subset (b, i, u, s, br, font color/size); everything else is shown as text
    function richHtml(t) {
        let h = esc(t);
        h = h.replace(/&lt;(\/?)(b|i|u|s)&gt;/g, '<$1$2>').replace(/&lt;br\s*\/?&gt;/g, '<br>');
        h = h
            .replace(/&lt;font\s+([^&]*?(?:&quot;[^&]*?&quot;[^&]*?)*)&gt;/g, (m, attrs) => {
                const c = /color\s*=\s*&quot;(#[0-9a-fA-F]{3,8}|rgb\([\d,\s]*\))&quot;/.exec(attrs),
                    z = /size\s*=\s*&quot;(\d+)&quot;/.exec(attrs);
                return (
                    '<span style="' + (c ? 'color:' + c[1] + ';' : '') + (z ? 'font-size:' + z[1] + 'px;' : '') + '">'
                );
            })
            .replace(/&lt;\/font&gt;/g, '</span>');
        return h;
    }
    function guiDefault(cls, name) {
        const c = GD[cls];
        if (c && name in c) return c[name];
        return GUI_OBJ.has(cls) && name in GD.base ? GD.base[name] : undefined;
    }
    const gv = (o, n) => (n in o.props ? o.props[n] : guiDefault(o.cls, n));
    const enName = v => (v && v['$t'] === 'Enum' ? v.n : v);
    // a zero scale part must be plain px: calc(0% + 24px) is treated as `auto` when the parent has no definite size
    const calc = (s, o) => (s ? 'calc(' + s * 100 + '% + ' + o + 'px)' : o + 'px');
    const rgb = (c, a) =>
        'rgba(' +
        Math.round(c.r * 255) +
        ',' +
        Math.round(c.g * 255) +
        ',' +
        Math.round(c.b * 255) +
        ',' +
        (a === undefined ? 1 : a) +
        ')';
    const udCss = u => (u.s ? calc(u.s, u.o) : (u.o || 0) + 'px');

    const WIN = new Map(); // DockWidgetPluginGui ref -> {el, body, title}
    const GEL = new Map(); // GUI object ref -> element
    let renderPending = false,
        layoutDirty = false;

    function scheduleRender(previewOnly = false) {
        if (!previewOnly) layoutDirty = true;
        if (renderPending) return;
        renderPending = true;
        requestAnimationFrame(() => {
            renderPending = false;
            if (layoutDirty) renderNow();
            for (const [ref, el] of GEL) {
                if (!el._view || !el.offsetWidth) continue;
                try {
                    drawViewport(el._view, ref, VS.get(ref));
                } catch (e) {
                    console.warn('[plugins] preview', e);
                }
            }
        });
    }
    // A ScreenGui a plugin puts into CoreGui is drawn over the 3D view (Studio shows it over the viewport)
    const OVL = new Map(); // ScreenGui ref -> overlay element
    function underCoreGui(ref) {
        for (let r = VS.get(ref).parent, g = 0; r !== undefined && g < 50; r = (VS.get(r) || {}).parent, g++) {
            const o = VS.get(r);
            if ((o && (o.cls === 'CoreGui' || o.P.camera === r)) || (!o && SC.cls.get(r) === 'Camera')) return true;
        }
        return false;
    }
    function renderOverlays() {
        const live = new Set(),
            vp = $('viewport');
        if (vp)
            for (const [ref, o] of VS) {
                if (o.cls !== 'ScreenGui' || !underCoreGui(ref)) continue;
                live.add(ref);
                let el = OVL.get(ref);
                if (!el) {
                    el = document.createElement('div');
                    el.className = 'rsw-plg-ovl';
                    document.body.appendChild(el);
                    OVL.set(ref, el);
                }
                const r = vp.getBoundingClientRect();
                el.style.cssText =
                    'position:fixed;left:' +
                    r.left +
                    'px;top:' +
                    r.top +
                    'px;width:' +
                    r.width +
                    'px;height:' +
                    r.height +
                    'px;overflow:hidden;display:' +
                    (o.props.Enabled === false ? 'none' : 'block');
                syncChildren(ref, el);
            }
        for (const [ref, el] of OVL)
            if (!live.has(ref)) {
                el.remove();
                OVL.delete(ref);
            }
    }
    // AutomaticSize for a container whose children are placed by Position (no UIListLayout): CSS cannot size it by absolutely
    // positioned children, Roblox does — so after the layout its size is taken from the children's extents (deepest first).
    function fixAutoSizes(root) {
        const walk = el => {
            for (const k of Array.from(el.children)) {
                if (!k._gui) continue;
                const c = contentOf(k);
                walk(c);
                if ((k._autoX || k._autoY) && !c._layout && k.style.display !== 'none') {
                    const r = k.getBoundingClientRect();
                    let w = 0,
                        h = 0;
                    for (const x of Array.from(c.children)) {
                        if (!x._gui || x.style.display === 'none') continue;
                        const xr = x.getBoundingClientRect();
                        w = Math.max(w, xr.right - r.left);
                        h = Math.max(h, xr.bottom - r.top);
                    }
                    if (k._autoY && h) k.style.height = Math.max(h, k._minH) + 'px';
                    if (k._autoX && w) k.style.width = Math.max(w, k._minW) + 'px';
                }
            }
        };
        walk(root);
    }
    function fixAllAutoSizes() {
        for (const [, w] of WIN) fixAutoSizes(w.body);
        for (const [, el] of OVL) fixAutoSizes(el);
    }
    // Roblox reports the size of hidden GUI too (menus size themselves before showing), a display:none element has none
    function measure(el) {
        const hidden = [];
        for (let e = el; e && e._gui; e = e.parentElement) {
            if (e.style.display !== 'none') continue;
            hidden.push([e, e.style.visibility]);
            e.style.display = '';
            e.style.visibility = 'hidden';
        }
        // content-sized children could not be measured while hidden: do it now
        if (hidden.length && el.parentElement) fixAutoSizes(el.parentElement);
        const r = el.getBoundingClientRect();
        for (const [e, visibility] of hidden) {
            e.style.display = 'none';
            e.style.visibility = visibility;
        }
        return r;
    }
    function renderNow() {
        layoutDirty = false;
        for (const [ref, w] of WIN) {
            try {
                syncChildren(ref, w.body);
            } catch (e) {
                console.warn('[plugins] render', e);
            }
        }
        try {
            renderOverlays();
        } catch (e) {
            console.warn('[plugins] overlay', e);
        }
        try {
            fixAllAutoSizes();
        } catch (e) {
            console.warn('[plugins] autosize', e);
        }
        for (const [, w] of WIN) fixAutoSizes(w.body);    // a script reading a size right now needs these too
        for (const [, el] of OVL) fixAutoSizes(el);
    }
    function vChanged(ref, name) {
        const o = VS.get(ref);
        if (!o) return;
        if (name === 'Parent') adornKick();
        if (o.cls === 'DockWidgetPluginGui') winUpdate(ref);
        // Moving joints changes the 3D preview, not the surrounding controls.
        scheduleRender(
            name !== 'Parent' &&
                (isA(o.cls, 'BasePart') || o.cls === 'Camera' || o.cls === 'Motor6D' || EDITOR_ONLY.has(o.cls))
        );
    }
    function vDestroyed(ref) {
        const el = GEL.get(ref);
        if (el) {
            el.remove();
            GEL.delete(ref);
        }
        const w = WIN.get(ref);
        if (w) {
            w.el.remove();
            WIN.delete(ref);
        }
        scheduleRender();
    }
    function winUpdate(ref) {
        const w = WIN.get(ref),
            o = VS.get(ref);
        if (!w || !o) return;
        w.el.style.display = o.props.Enabled ? 'flex' : 'none';
        w.title.textContent = o.props.Title || o.name;
    }
    function makeWindow(ref) {
        const o = VS.get(ref),
            info = o.info || {};
        const el = document.createElement('div');
        el.className = 'rsw-plg-win';
        el.style.display = 'none';
        el.innerHTML =
            '<div class="rsw-plg-hd"><span class="rsw-plg-t"></span><span class="rsw-plg-x" title="' +
            esc(T('tip_close')) +
            '">✕</span></div><div class="rsw-plg-body"></div>';
        const w = Math.max(160, info.fw || 300),
            h = Math.max(100, info.fh || 250);
        el.style.width = 'min(' + w + 'px, 94vw)';
        el.style.height = 'min(' + h + 'px, 70vh)';
        const st = info.state || 'Float';
        el.style.top = '56px';
        if (st === 'Left') el.style.left = '6px';
        else if (st === 'Bottom') {
            el.style.top = '';
            el.style.bottom = '6px';
            el.style.left = '6px';
        } else if (st === 'Float') el.style.left = 'calc(50% - min(' + w / 2 + 'px, 47vw))';
        else el.style.right = '6px';
        document.body.appendChild(el);
        const hd = el.querySelector('.rsw-plg-hd');
        const rec = { el: el, body: el.querySelector('.rsw-plg-body'), title: el.querySelector('.rsw-plg-t') };
        WIN.set(ref, rec);
        el.querySelector('.rsw-plg-x').onclick = () => callLua(o.P, '__close_widget', ref); // BindToClose or Enabled = false
        let drag = null;
        hd.addEventListener('pointerdown', e => {
            if (e.target.classList.contains('rsw-plg-x')) return;
            const r = el.getBoundingClientRect();
            drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
            el.style.left = r.left + 'px';
            el.style.top = r.top + 'px';
            el.style.right = '';
            el.style.bottom = '';
            hd.setPointerCapture(e.pointerId);
        });
        hd.addEventListener('pointermove', e => {
            if (!drag) return;
            el.style.left = Math.max(0, Math.min(window.innerWidth - 60, e.clientX - drag.dx)) + 'px';
            el.style.top = Math.max(0, Math.min(window.innerHeight - 30, e.clientY - drag.dy)) + 'px';
        });
        const end = () => {
            drag = null;
        };
        hd.addEventListener('pointerup', end);
        hd.addEventListener('pointercancel', end);
        winUpdate(ref);
        return rec;
    }

    function createGuiEl(ref, o) {
        const P = o.P;
        let el;
        if (o.cls === 'TextBox') {
            el = document.createElement(gv(o, 'MultiLine') ? 'textarea' : 'input');
            if (el.tagName === 'INPUT') el.type = 'text';
            el._ref = ref;
            el.addEventListener('focus', () => {
                uisFire('TextBoxFocused', { '$ref': ref });
                if (gv(o, 'ClearTextOnFocus') && el.value) {
                    el.value = '';
                    o.props.Text = '';
                    firePropChanged(P, ref, 'Text');
                }
                fireEv(P, ref, 'FocusGained', []);
            });
            el.addEventListener('blur', () => {
                const enter = !!el._enter;
                el._enter = false;
                fireEv(P, ref, 'FocusLost', [enter]);
                uisFire('TextBoxFocusReleased', { '$ref': ref });
            });
            el.addEventListener('keydown', e => {
                e.stopPropagation();
                if (e.key === 'Enter' && el.tagName === 'INPUT') {
                    el._enter = true;
                    el.blur();
                }
            });
            el.addEventListener('input', () => {
                o.props.Text = el.value;
                firePropChanged(P, ref, 'Text');
            });
        } else {
            el = document.createElement('div');
            if (o.cls === 'TextLabel' || o.cls === 'TextButton') {
                el._t = document.createElement('span');
                el._t.style.cssText =
                    'position:absolute;inset:0;display:flex;pointer-events:none;overflow:hidden;padding:0 3px;box-sizing:border-box';
                el.appendChild(el._t);
            }
            if (o.cls === 'ImageLabel' || o.cls === 'ImageButton') {
                el._i = document.createElement('div'); // the picture layer (tinted / faded separately from the background)
                el.appendChild(el._i);
            }
            if (o.cls === 'ViewportFrame') {
                el._view = document.createElement('canvas');
                el._view.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
                el.appendChild(el._view);
            }
            if (o.cls === 'ScrollingFrame') {
                // A finger that starts on a button inside a list must still scroll the list
                if (!document.getElementById('rsw-plg-scroll-css')) {
                    const css = document.createElement('style');
                    css.id = 'rsw-plg-scroll-css';
                    css.textContent = '.rsw-plg-scroll, .rsw-plg-scroll [data-i] { touch-action: pan-x pan-y !important; overscroll-behavior: contain; }';
                    document.head.appendChild(css);
                }
                el.classList.add('rsw-plg-scroll');
                el._c = document.createElement('div');
                el._c.style.cssText = 'position:relative;min-width:100%;min-height:100%;box-sizing:border-box';
                el.appendChild(el._c);
            }
            if (o.cls === 'TextButton' || o.cls === 'ImageButton') {
                el.style.cursor = 'pointer';
                el.style.userSelect = 'none';
                // A nested button must not also activate its background button.
                el.addEventListener('click', e => {
                    if (e.target.closest('[data-i]') !== el) return;
                    fireEv(P, ref, 'Activated', []);
                    fireEv(P, ref, 'MouseButton1Click', []);
                });
                const buttonEvent = suffix => e => {
                    if (e.target.closest('[data-i]') !== el) return;
                    const at = guiPoint(e.clientX, e.clientY);
                    fireEv(P, ref, (e.button === 2 ? 'MouseButton2' : 'MouseButton1') + suffix, [at.x, at.y]);
                };
                el.addEventListener('pointerdown', buttonEvent('Down'));
                el.addEventListener('pointerup', buttonEvent('Up'));
            }
            el.addEventListener('pointerenter', () => {
                // leave what was hovered by touch and is not an ancestor of the new element
                for (const [old, leave] of HOVERED)
                    if (old !== el && !old.contains(el)) {
                        HOVERED.delete(old);
                        leave();
                    }
                if (!HOVERED.delete(el)) fireEv(P, ref, 'MouseEnter', []);
            });
            el.addEventListener('pointerleave', e => {
                const leave = () => fireEv(P, ref, 'MouseLeave', []);
                if (e.pointerType === 'touch') HOVERED.set(el, leave);
                else leave();
            });
            el.addEventListener('pointermove', e => {
                const at = guiPoint(e.clientX, e.clientY);
                fireEv(P, ref, 'MouseMoved', [at.x, at.y]);
            });
            el.addEventListener(
                'wheel',
                e => fireEv(P, ref, e.deltaY < 0 ? 'MouseWheelForward' : 'MouseWheelBackward', [e.clientX, e.clientY]),
                { passive: true }
            );
            // No wheel on a phone: a vertical finger drag sends the same events, one step per 30 px
            let fingerY = null;
            el.addEventListener('pointerdown', e => (fingerY = e.pointerType === 'touch' ? e.clientY : null));
            el.addEventListener('pointermove', e => {
                if (fingerY === null || e.pointerType !== 'touch' || Math.abs(e.clientY - fingerY) < 30) return;
                const up = e.clientY > fingerY; // finger down = content down = wheel forward
                fingerY = e.clientY;
                fireEv(P, ref, up ? 'MouseWheelForward' : 'MouseWheelBackward', [e.clientX, e.clientY]);
            });
            el.addEventListener('pointerup', () => (fingerY = null));
            el.addEventListener('pointercancel', () => (fingerY = null));
            el.style.touchAction = 'none'; // or the browser cancels the drag to pan the page
        }
        const inp = (state, e) => ({
            UserInputType: en(
                'UserInputType',
                e.button === 2 ? 'MouseButton2' : e.button === 1 ? 'MouseButton3' : 'MouseButton1'
            ),
            UserInputState: en('UserInputState', state),
            Position: { x: lastMouse.x, y: lastMouse.y, z: 0 },
        });
        el.addEventListener('pointerdown', e => fireEv(P, ref, 'InputBegan', [inp('Begin', e)]));
        el.addEventListener('pointerup', e => fireEv(P, ref, 'InputEnded', [inp('End', e)]));
        if (
            o.cls === 'TextButton' ||
            o.cls === 'ImageButton' ||
            o.cls === 'TextBox' ||
            o.cls === 'ScrollingFrame' ||
            o.cls === 'ViewportFrame'
        )
            el.dataset.i = '1';
        // Buttons keep a finger drag for the plugin, but inside a ScrollingFrame the drag must scroll the list
        if (!document.getElementById('rsw-plg-touch')) {
            const css = document.createElement('style');
            css.id = 'rsw-plg-touch';
            css.textContent = '[data-scroller] *{touch-action:pan-x pan-y!important;overscroll-behavior:contain}';
            document.head.appendChild(css);
        }
        if (o.cls === 'ScrollingFrame') el.dataset.scroller = '1';
        if (o.cls === 'TextButton' || o.cls === 'ImageButton') el.style.touchAction = 'none';
        el._gui = true;
        return el;
    }
    const contentOf = el => el._c || el;

    function applyGui(el, ref, o) {
        const st = el.style,
            sz = gv(o, 'Size'),
            ps = gv(o, 'Position'),
            ap = gv(o, 'AnchorPoint');
        st.boxSizing = 'border-box';
        st.width = calc(sz.xs, sz.xo);
        st.height = calc(sz.ys, sz.yo);
        const au = enName(gv(o, 'AutomaticSize')),
            autoX = au === 'X' || au === 'XY',
            autoY = au === 'Y' || au === 'XY'; // sized by the content
        el._autoX = autoX;
        el._autoY = autoY;
        el._minW = sz.xo || 0;
        el._minH = sz.yo || 0;
        if (autoX) {
            st.width = 'max-content'; // 'auto' shrinks to nothing off screen, where menus are measured
            st.minWidth = calc(sz.xs, sz.xo);
        } else st.minWidth = '';
        if (autoY) {
            st.height = 'auto';
            st.minHeight = calc(sz.ys, sz.yo);
        } else st.minHeight = '';
        if (el._t) {
            el._t.style.position = autoX || autoY ? 'relative' : 'absolute';
            el._t.style.inset = autoX || autoY ? '' : '0';
        }
        if (el._inFlow) {
            st.position = 'relative';
            st.left = st.top = '';
            st.transform = '';
            st.flex = '0 0 auto';
        } else {
            st.position = 'absolute';
            st.flex = '';
            st.left = calc(ps.xs, ps.xo);
            st.top = calc(ps.ys, ps.yo);
            st.transform = ap.x || ap.y ? 'translate(' + -ap.x * 100 + '%,' + -ap.y * 100 + '%)' : '';
        }
        if (el._inFlow) {
            // UIFlexItem: FlexMode.Fill takes the space that is left along the layout
            const flex = o.kids.map(k => VS.get(k)).find(k => k && k.cls === 'UIFlexItem');
            const mode = flex ? enName(gv(flex, 'FlexMode')) : 'None';
            if (mode === 'Fill') {
                st.flex = '1 1 0';
                st.minWidth = '0';
                st.minHeight = '0';
            } else if (mode === 'Grow') st.flex = '1 0 auto';
            else if (mode === 'Shrink') st.flex = '0 1 auto';
        }
        const bt = gv(o, 'BackgroundTransparency');
        st.background = bt >= 1 ? 'transparent' : rgb(gv(o, 'BackgroundColor3'), 1 - bt);
        st.border =
            gv(o, 'BorderSizePixel') > 0 ? gv(o, 'BorderSizePixel') + 'px solid ' + rgb(gv(o, 'BorderColor3')) : 'none';
        st.display = gv(o, 'Visible') ? '' : 'none';
        st.overflow = o.cls === 'ScrollingFrame' ? 'auto' : gv(o, 'ClipsDescendants') ? 'hidden' : '';
        const z = gv(o, 'ZIndex') || 1;
        let gui = o;
        for (let g = 0; gui && gui.cls !== 'ScreenGui' && g < 100; g++) gui = VS.get(gui.parent);
        const behavior = gui && gui.props.ZIndexBehavior;
        const global = behavior === 0 || (behavior && behavior.n === 'Global');
        st.zIndex = global && z === 1 ? 'auto' : String(z);
        if (o.cls === 'ScrollingFrame') {
            const cs = gv(o, 'CanvasSize'),
                c = el._c;
            c.style.width = cs.xs || cs.xo ? calc(cs.xs, cs.xo) : '100%';
            c.style.height = cs.ys || cs.yo ? calc(cs.ys, cs.yo) : 'auto';
        }
        if (el._i) {
            const id = assetId(gv(o, 'Image')),
                ic = gv(o, 'ImageColor3') || col(1, 1, 1),
                scale = String(enName(gv(o, 'ScaleType')) || 'Stretch');
            const url = id ? "url('/api/asset-proxy?id=" + id + "')" : 'none';
            const size =
                scale === 'Fit' ? 'contain' : scale === 'Crop' ? 'cover' : scale === 'Tile' ? 'auto' : '100% 100%';
            const white = ic.r >= 0.99 && ic.g >= 0.99 && ic.b >= 0.99;
            const rep_ = scale === 'Tile' ? 'repeat' : 'no-repeat';
            const imageStyle =
                'position:absolute;inset:0;pointer-events:none;opacity:' +
                (1 - (gv(o, 'ImageTransparency') || 0)) +
                ';background-size:' +
                size +
                ';background-position:center;background-repeat:' +
                rep_ +
                (white
                    ? ';background-image:' + url
                    : ';background-color:' +
                      rgb(ic) +
                      ';-webkit-mask-image:' +
                      url +
                      ';mask-image:' +
                      url +
                      ';-webkit-mask-size:' +
                      size +
                      ';mask-size:' +
                      size +
                      ';-webkit-mask-position:center;mask-position:center;-webkit-mask-repeat:' +
                      rep_ +
                      ';mask-repeat:' +
                      rep_);
            if (el._imageStyle !== imageStyle) {
                el._i.style.cssText = imageStyle;
                el._imageStyle = imageStyle;
            }
        }
        if (o.cls === 'TextLabel' || o.cls === 'TextButton' || o.cls === 'TextBox') {
            st.color = rgb(gv(o, 'TextColor3'));
            // Roblox TextSize is about the height of a line, a CSS font-size gives taller lines: shrink to match
            let size = (gv(o, 'TextSize') || 14) * 0.85;
            if (gv(o, 'TextScaled') === true && el.clientHeight) {
                const chars = Math.max(1, String(gv(o, 'Text')).length);
                size = Math.max(6, Math.min(el.clientHeight * 0.85, el.clientWidth / (chars * 0.55)));
            }
            st.fontSize = size + 'px';
            st.lineHeight = '1.1';
            const fnt = String(enName(gv(o, 'Font')) || '');
            st.fontWeight = /Bold|Black|Heavy/.test(fnt) ? '700' : '';
            st.fontStyle = /Italic/.test(fnt) ? 'italic' : '';
            st.fontFamily = /Code|Mono|Inconsolata/.test(fnt) ? 'monospace' : '';
            const xa = enName(gv(o, 'TextXAlignment')),
                ya = enName(gv(o, 'TextYAlignment'));
            const jc = xa === 'Left' ? 'flex-start' : xa === 'Right' ? 'flex-end' : 'center';
            if (o.cls === 'TextBox') {
                st.textAlign = xa === 'Left' ? 'left' : xa === 'Right' ? 'right' : 'center';
                st.padding = '0 4px';
                if (el.placeholder !== gv(o, 'PlaceholderText')) el.placeholder = gv(o, 'PlaceholderText');
                el.readOnly = gv(o, 'TextEditable') === false;
                const tx = String(gv(o, 'Text'));
                if (el.value !== tx) el.value = tx;
            } else {
                const t = el._t,
                    tx = String(gv(o, 'Text'));
                if (gv(o, 'RichText') === true) {
                    const html = richHtml(tx);
                    if (t._h !== html) {
                        t.innerHTML = html;
                        t._h = html;
                    }
                } else if (t._h) {
                    t.textContent = tx;
                    t._h = null;
                } else if (t.textContent !== tx) t.textContent = tx;
                t.style.justifyContent = jc;
                t.style.textAlign = xa === 'Left' ? 'left' : xa === 'Right' ? 'right' : 'center';
                t.style.alignItems = ya === 'Top' ? 'flex-start' : ya === 'Bottom' ? 'flex-end' : 'center';
                t.style.whiteSpace = gv(o, 'TextWrapped') ? 'pre-wrap' : 'pre';
                t.style.overflow = 'visible'; // Roblox never cuts text at the edge of its own label
            }
        }
    }

    function syncChildren(parentRef, cont) {
        const po = VS.get(parentRef);
        if (!po) return;
        let layout = null,
            padding = null,
            corner = null,
            stroke = null;
        const gui = [];
        // GUI objects inside a Folder are drawn as if they were in the folder's parent (menu backgrounds live like that)
        const inFolders = (kids, depth) => {
            for (const k of kids) {
                const o = VS.get(k);
                if (!o) continue;
                if (o.cls === 'Folder' && depth < 8) inFolders(o.kids, depth + 1);
                else if (GUI_OBJ.has(o.cls)) gui.push([k, o, true]); // true: a layout does not arrange it
            }
        };
        for (const k of po.kids) {
            const o = VS.get(k);
            if (!o) continue;
            if (o.cls === 'UIListLayout' || o.cls === 'UIGridLayout') {
                layout = o;
                layout.ref = k;
            } else if (o.cls === 'UIPadding') padding = o;
            else if (o.cls === 'UICorner') corner = o;
            else if (o.cls === 'UIStroke') stroke = o;
            else if (GUI_OBJ.has(o.cls)) gui.push([k, o]);
            else if (o.cls === 'Folder') inFolders(o.kids, 0);
        }
        // the container's own layout (UIListLayout -> flex) and padding
        const cs = cont.style;
        cont._layout = !!layout;
        const grid = layout && layout.cls === 'UIGridLayout';
        if (layout && enName(gv(layout, 'SortOrder')) === 'LayoutOrder') {
            gui.sort((a, b) => gv(a[1], 'LayoutOrder') - gv(b[1], 'LayoutOrder'));
        }
        if (grid) {
            const cell = gv(layout, 'CellSize'),
                pad = gv(layout, 'CellPadding');
            if (cs.display !== 'none') cs.display = 'grid';
            cs.gridTemplateColumns = 'repeat(auto-fill, ' + calc(cell.xs, cell.xo) + ')';
            cs.gridAutoRows = calc(cell.ys, cell.yo);
            cs.gap = calc(pad.ys, pad.yo) + ' ' + calc(pad.xs, pad.xo);
            cs.alignContent = 'start';
        } else if (layout) {
            const vertical = enName(gv(layout, 'FillDirection')) !== 'Horizontal';
            const ha = enName(gv(layout, 'HorizontalAlignment')),
                va = enName(gv(layout, 'VerticalAlignment'));
            const al = x => (x === 'Center' ? 'center' : x === 'Right' || x === 'Bottom' ? 'flex-end' : 'flex-start');
            if (cs.display !== 'none') cs.display = 'flex';
            cs.flexDirection = vertical ? 'column' : 'row';
            cs.gap = udCss(gv(layout, 'Padding'));
            cs.alignItems = al(vertical ? ha : va);
            cs.justifyContent = al(vertical ? va : ha);
        } else if (cs.display === 'flex' || cs.display === 'grid') {
            cs.display = '';
            cs.flexDirection = cs.gap = cs.alignItems = cs.justifyContent = '';
        }
        if (padding) {
            cs.paddingTop = udCss(gv(padding, 'PaddingTop'));
            cs.paddingBottom = udCss(gv(padding, 'PaddingBottom'));
            cs.paddingLeft = udCss(gv(padding, 'PaddingLeft'));
            cs.paddingRight = udCss(gv(padding, 'PaddingRight'));
        } else cs.padding = '';
        const owner = cont._gui ? cont : cont.parentNode && cont.parentNode._c === cont ? cont.parentNode : cont;
        if (owner._gui) {
            owner.style.borderRadius = corner ? udCss(gv(corner, 'CornerRadius')) : '';
            if (stroke) owner.style.border = gv(stroke, 'Thickness') + 'px solid ' + rgb(gv(stroke, 'Color'));
        }
        const want = [];
        for (const [k, o, fromFolder] of gui) {
            let el = GEL.get(k);
            if (!el) {
                el = createGuiEl(k, o);
                GEL.set(k, el);
            }
            el._inFlow = !!layout && !fromFolder;
            applyGui(el, k, o);
            if (grid) el.style.width = el.style.height = '100%';
            want.push(el);
            syncChildren(k, contentOf(el));
        }
        for (const c of Array.from(cont.children)) if (c._gui && !want.includes(c)) c.remove();
        const base = cont._t || cont._i || cont._view ? 1 : 0;
        want.forEach((el, i) => {
            if (cont.children[base + i] !== el) cont.insertBefore(el, cont.children[base + i] || null);
        });
        if (grid && cont.offsetWidth) {
            const key = [cont.offsetWidth, gui.length, cs.gridTemplateColumns, cs.gridAutoRows, cs.gap].join(':');
            if (layout.lastGrid !== key) {
                layout.lastGrid = key;
                queueMicrotask(() => {
                    if (VS.has(layout.ref)) firePropChanged(layout.P, layout.ref, 'AbsoluteContentSize');
                });
            }
        }
    }

    // ---------- 3D adornments: *HandleAdornment, SelectionBox, Handles, ArcHandles ----------
    const HANDLES = ['Handles', 'ArcHandles'];
    const EDITOR_ONLY = new Set([...IS_A.HandleAdornment, 'SelectionBox', ...HANDLES]);
    const AD = { objs: new Map(), raf: 0, drag: null, hover: null };
    const cfM4 = cf => {
        const m = cf.matrix,
            q = cf.position;
        return new THREE.Matrix4().set(m[0], m[1], m[2], q.x, m[3], m[4], m[5], q.y, m[6], m[7], m[8], q.z, 0, 0, 0, 1);
    };
    function matrixCF(matrix) {
        const m = matrix.elements;
        return {
            matrix: [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]],
            position: { x: m[12], y: m[13], z: m[14] },
        };
    }
    // Pivot the whole local model in one bridge call. Inverting the actual matrix avoids
    // amplifying rounding errors when an animation sets the primary part every frame.
    function pivotLocal(ref, cf) {
        const primary = refOf(VS.get(ref).props.PrimaryPart),
            root = VS.get(primary);
        if (!root || !root.props.CFrame || typeof THREE === 'undefined') return false;
        const delta = cfM4(cf).multiply(cfM4(root.props.CFrame).invert());
        for (const id of subtree(ref)) {
            const o = VS.get(id);
            if (isA(o.cls, 'BasePart') && o.props.CFrame) {
                o.props.CFrame = id === primary ? cf : matrixCF(delta.clone().multiply(cfM4(o.props.CFrame)));
            }
        }
        scheduleRender(true);
        return true;
    }
    // Share one WebGL context across all plugin previews.
    let preview;
    function drawViewport(canvas, ref, o) {
        const cam = VS.get(refOf(o.props.CurrentCamera));
        if (!cam || !cam.props.CFrame || typeof THREE === 'undefined') return;
        const width = Math.min(1024, canvas.clientWidth),
            height = Math.min(1024, canvas.clientHeight);
        if (!width || !height) return;
        if (!preview) {
            const world = new THREE.Scene(),
                light = new THREE.DirectionalLight(0xffffff, 0.85);
            light.position.set(3, 5, -4);
            world.add(light, new THREE.AmbientLight(0xffffff, 0.65));
            preview = {
                world,
                renderer: new THREE.WebGLRenderer({ alpha: true, antialias: true }),
                box: new THREE.BoxGeometry(),
                meshes: [],
            };
        }
        const { world, renderer, box, meshes } = preview;
        const camera = new THREE.PerspectiveCamera(cam.props.FieldOfView || 70, width / height, 0.01, 10000);
        camera.applyMatrix4(cfM4(cam.props.CFrame));
        const all = subtree(ref),
            joints = new Map(),
            poses = new Map();
        for (const id of all) {
            const obj = VS.get(id),
                p = obj.props;
            if (obj.cls === 'Motor6D' && p.Enabled !== false && p.C0 && p.C1) joints.set(refOf(p.Part1), p);
        }
        function pose(id) {
            if (poses.has(id)) return poses.get(id);
            const part = VS.get(id),
                j = joints.get(id);
            const matrix = cfM4(part.props.CFrame);
            poses.set(id, matrix);
            if (j && VS.get(refOf(j.Part0))?.props.CFrame) {
                matrix
                    .copy(pose(refOf(j.Part0)))
                    .multiply(cfM4(j.C0))
                    .multiply(cfM4(j.C1).invert());
            }
            return matrix;
        }
        let count = 0;
        for (const id of all) {
            const obj = VS.get(id),
                p = obj.props;
            if (!isA(obj.cls, 'BasePart') || !p.CFrame || !p.Size || p.Transparency >= 1) continue;
            // shortcut: use part bounds for meshes until the plugin renderer supports mesh assets.
            if (!meshes[count]) {
                const mesh = new THREE.Mesh(box, new THREE.MeshLambertMaterial());
                mesh.matrixAutoUpdate = false;
                world.add(mesh);
                meshes.push(mesh);
            }
            const mesh = meshes[count++],
                c = partColor(p);
            mesh.material.color.setRGB(c.r, c.g, c.b);
            mesh.matrix.copy(pose(id)).scale(new THREE.Vector3(p.Size.x, p.Size.y, p.Size.z));
            mesh.matrixWorldNeedsUpdate = mesh.visible = true;
        }
        for (let i = count; i < meshes.length; i++) meshes[i].visible = false;
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        if (renderer.domElement.width !== width || renderer.domElement.height !== height)
            renderer.setSize(width, height);
        renderer.render(world, camera);
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(renderer.domElement, 0, 0);
    }
    const NORMALS = {
        Right: [1, 0, 0],
        Top: [0, 1, 0],
        Back: [0, 0, 1],
        Left: [-1, 0, 0],
        Bottom: [0, -1, 0],
        Front: [0, 0, -1],
    };
    // the world matrix and size of what the adornment is attached to (a part, or the bounding box of a model)
    function adorneeInfo(o) {
        const ad = o.props.Adornee,
            ref = ad ? refOf(ad) : null;
        if (ref === null || ref === undefined || !exists(ref)) return null;
        if (isA(clsOf(ref), 'BasePart')) {
            const cf = readProp(ref, 'CFrame'),
                sz = readProp(ref, 'Size');
            return cf === NONE || sz === NONE ? null : { m: cfM4(cf), size: sz };
        }
        const min = [1e30, 1e30, 1e30],
            max = [-1e30, -1e30, -1e30];
        let n = 0;
        const walk = r => {
            for (const c of kidsOf(r)) {
                if (n > 400) return;
                if (isA(clsOf(c), 'BasePart')) {
                    const cf = readProp(c, 'CFrame'),
                        sz = readProp(c, 'Size');
                    if (cf === NONE || sz === NONE) continue;
                    n++;
                    const R = cf.matrix,
                        h = [sz.x / 2, sz.y / 2, sz.z / 2];
                    for (let i = 0; i < 3; i++) {
                        const e =
                                Math.abs(R[i * 3]) * h[0] +
                                Math.abs(R[i * 3 + 1]) * h[1] +
                                Math.abs(R[i * 3 + 2]) * h[2],
                            pos = [cf.position.x, cf.position.y, cf.position.z][i];
                        min[i] = Math.min(min[i], pos - e);
                        max[i] = Math.max(max[i], pos + e);
                    }
                }
                walk(c);
            }
        };
        walk(ref);
        if (!n) return null;
        return {
            m: new THREE.Matrix4().makeTranslation((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2),
            size: { x: max[0] - min[0], y: max[1] - min[1], z: max[2] - min[2] },
        };
    }
    function adornMaterial(o, line) {
        const c = o.props.Color3 || o.props.Color || { r: 1, g: 1, b: 1 },
            always = !!o.props.AlwaysOnTop;
        const m = line
            ? new THREE.LineBasicMaterial({ color: new THREE.Color(c.r, c.g, c.b) })
            : new THREE.MeshBasicMaterial({ color: new THREE.Color(c.r, c.g, c.b), side: THREE.DoubleSide });
        m.transparent = true;
        m.opacity = 1 - (o.props.Transparency || 0);
        m.depthTest = !always;
        return m;
    }
    function buildAdorn(o, info) {
        const g = new THREE.Group(),
            cls = o.cls,
            pr = o.props;
        const add = (geo, line, face) => {
            const m = line
                ? new THREE.LineSegments(geo, adornMaterial(o, true))
                : new THREE.Mesh(geo, adornMaterial(o, false));
            m.renderOrder = pr.AlwaysOnTop ? 999 : 0;
            if (face) m.userData.face = face;
            g.add(m);
            return m;
        };
        if (cls === 'BoxHandleAdornment') {
            const s = pr.Size || { x: 1, y: 1, z: 1 };
            add(new THREE.BoxGeometry(s.x, s.y, s.z));
        } else if (cls === 'SphereHandleAdornment') add(new THREE.SphereGeometry(pr.Radius ?? 1, 16, 12));
        else if (cls === 'CylinderHandleAdornment' && pr.InnerRadius > 0)
            add(new THREE.RingGeometry(pr.InnerRadius, pr.Radius, 64));
        else if (cls === 'CylinderHandleAdornment')
            add(new THREE.CylinderGeometry(pr.Radius || 1, pr.Radius || 1, pr.Height || 1, 20).rotateX(Math.PI / 2));
        else if (cls === 'ConeHandleAdornment')
            add(new THREE.ConeGeometry(pr.Radius || 1, pr.Height || 1, 20).rotateX(Math.PI / 2));
        else if (cls === 'LineHandleAdornment') {
            const t = pr.Thickness || 1,
                l = pr.Length || 5;
            add(new THREE.BoxGeometry(t * 0.05, t * 0.05, l).translate(0, 0, l / 2));
        } else if (cls === 'SelectionBox' && info)
            add(new THREE.EdgesGeometry(new THREE.BoxGeometry(info.size.x, info.size.y, info.size.z)), true);
        else if (cls === 'Handles' && info) {
            const sz = info.size,
                half = [sz.x / 2, sz.y / 2, sz.z / 2];
            for (const [f, n] of Object.entries(NORMALS)) {
                const m = add(new THREE.BoxGeometry(1, 1, 1), false, f);
                const i = n.findIndex(v => v !== 0);
                m.userData.base = new THREE.Vector3(
                    n[0] * (half[0] + 0.6),
                    n[1] * (half[1] + 0.6),
                    n[2] * (half[2] + 0.6)
                );
                m.userData.dir = new THREE.Vector3(n[0], n[1], n[2]);
                m.userData.axis = i;
                m.userData.handle = true;
            }
        } else if (cls === 'ArcHandles' && info) {
            const r = Math.max(0.6, Math.hypot(info.size.x, info.size.y, info.size.z) / 2 + 0.4);
            [
                ['X', 0],
                ['Y', 1],
                ['Z', 2],
            ].forEach(([ax, i]) => {
                const t = add(new THREE.TorusGeometry(r, r * 0.04, 8, 48), false, ax);
                t.userData.arc = true;
                t.userData.axis = i;
                if (i === 0) t.rotation.y = Math.PI / 2;
                else if (i === 1) t.rotation.x = Math.PI / 2;
            });
        }
        return g;
    }
    function removeAdorn(rec) {
        scene.remove(rec.g);
        rec.g.children.forEach(m => {
            m.geometry.dispose();
            m.material.dispose();
        });
    }
    function updateAdorn(ref, o) {
        const info =
            o.cls === 'Handles' || o.cls === 'ArcHandles' || o.cls === 'SelectionBox'
                ? adorneeInfo(o)
                : o.props.Adornee
                  ? adorneeInfo(o)
                  : { m: new THREE.Matrix4(), size: null };
        let rec = AD.objs.get(ref);
        const sig =
            o.cls +
            JSON.stringify([
                o.props.Size,
                o.props.Radius,
                o.props.InnerRadius,
                o.props.Height,
                o.props.Length,
                o.props.Thickness,
                o.props.Color3,
                o.props.Color,
                o.props.Transparency,
                o.props.AlwaysOnTop,
                info && info.size,
            ]);
        if (!info || o.props.Visible === false || (o.props.Adornee && !info)) {
            if (rec) rec.g.visible = false;
            return;
        }
        if (!rec || rec.sig !== sig) {
            if (rec) removeAdorn(rec);
            rec = { g: buildAdorn(o, info), sig: sig };
            AD.objs.set(ref, rec);
            rec.g.matrixAutoUpdate = false;
            scene.add(rec.g);
        }
        rec.g.visible = true;
        const base = info.m.clone(),
            off = o.props.CFrame && o.props.CFrame.matrix ? cfM4(o.props.CFrame) : new THREE.Matrix4();
        rec.g.matrix.copy(base.multiply(off));
        rec.g.matrixWorldNeedsUpdate = true;
        if (o.cls === 'Handles' || o.cls === 'ArcHandles') {
            // handles keep a constant size on screen
            const wp = new THREE.Vector3().setFromMatrixPosition(rec.g.matrix),
                d = camera.position.distanceTo(wp),
                s = Math.max(0.15, d * 0.035);
            rec.g.children.forEach(m => {
                if (m.userData.handle) {
                    m.position.copy(m.userData.base);
                    m.position.add(m.userData.dir.clone().multiplyScalar(s * 0.6));
                    m.scale.set(s, s, s);
                }
            });
        }
        rec.g.updateMatrixWorld(true);
    }
    function adornLoop() {
        AD.raf = 0;
        if (typeof scene === 'undefined' || !scene || typeof THREE === 'undefined') return;
        const live = new Set();
        for (const [ref, o] of VS) {
            if (!EDITOR_ONLY.has(o.cls) || !underCoreGui(ref)) continue;
            live.add(ref);
            try {
                updateAdorn(ref, o);
            } catch (e) {
                console.warn('[plugins] adornment', e);
            }
        }
        for (const [ref, rec] of AD.objs)
            if (!live.has(ref)) {
                removeAdorn(rec);
                AD.objs.delete(ref);
            }
        if (live.size || AD.objs.size) AD.raf = requestAnimationFrame(adornLoop);
    }
    function adornKick() {
        if (!AD.raf) AD.raf = requestAnimationFrame(adornLoop);
    }
    // dragging Handles / ArcHandles: the pointer is taken before the editor's own selection sees it
    function viewportRaycaster(e) {
        const rect = $('viewport').getBoundingClientRect();
        return cameraRaycaster(e.clientX - rect.left, e.clientY - rect.top, rect);
    }
    function cameraRaycaster(x, y, rect) {
        camera.updateMatrixWorld();
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera({ x: (2 * x) / rect.width - 1, y: 1 - (2 * y) / rect.height }, camera);
        return raycaster;
    }
    function inViewport(e) {
        const r = $('viewport').getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return false;
        const t = e.target;
        return !(t && t.closest && t.closest('.rsw-plg-win, [data-i]'));
    }
    function hitAdorn(rc, classes) {
        let best = null;
        for (const [ref, rec] of AD.objs) {
            const o = VS.get(ref);
            if (!rec.g.visible || !o || !classes.includes(o.cls)) continue;
            const hit = rc.intersectObjects(rec.g.children, false)[0];
            if (hit && (!best || hit.distance < best.hit.distance)) best = { ref, rec, o, hit };
        }
        return best;
    }
    function hoverAdorn(e, inside) {
        const next = inside && AD.objs.size ? hitAdorn(viewportRaycaster(e), IS_A.HandleAdornment)?.ref : null;
        if (AD.hover === next) return;
        const old = AD.hover;
        AD.hover = next;
        if (VS.has(old)) fireEv(VS.get(old).P, old, 'MouseLeave', []);
        if (VS.has(next)) fireEv(VS.get(next).P, next, 'MouseEnter', []);
    }
    function axisParam(ray, origin, dir) {
        // the parameter t of the point origin + dir * t closest to the ray
        const w = origin.clone().sub(ray.origin),
            b = ray.direction.dot(dir),
            d = ray.direction.dot(w),
            e = dir.dot(w),
            den = 1 - b * b;
        return Math.abs(den) < 1e-6 ? 0 : (b * d - e) / den;
    }
    function dragStart(e) {
        if (!AD.objs.size || e.button > 0 || !inViewport(e)) return;
        const rc = viewportRaycaster(e),
            ray = rc.ray;
        rc.far = 1e5;
        const best = hitAdorn(rc, HANDLES);
        if (!best) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        const m = best.rec.g.matrixWorld,
            c = new THREE.Vector3().setFromMatrixPosition(m),
            u = best.hit.object.userData;
        const d = { ref: best.ref, o: best.o, face: u.face, c, m, arc: !!u.arc, axis: u.axis };
        if (d.arc) {
            const n = new THREE.Vector3().setFromMatrixColumn(m, d.axis).normalize();
            d.n = n;
            const q = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, c), new THREE.Vector3());
            d.a0 = q
                ? Math.atan2(
                      q
                          .clone()
                          .sub(c)
                          .dot(new THREE.Vector3().setFromMatrixColumn(m, (d.axis + 2) % 3).normalize()),
                      q
                          .clone()
                          .sub(c)
                          .dot(new THREE.Vector3().setFromMatrixColumn(m, (d.axis + 1) % 3).normalize())
                  )
                : 0;
            d.ax = en('Axis', u.face);
        } else {
            d.dir = new THREE.Vector3().setFromMatrixColumn(m, u.axis).normalize();
            const sign = NORMALS[u.face][u.axis];
            d.dir.multiplyScalar(sign);
            d.t0 = axisParam(ray, c, d.dir);
            d.nf = en('NormalId', u.face);
        }
        AD.drag = d;
        fireEv(d.o.P, d.ref, 'MouseButton1Down', [d.arc ? d.ax : d.nf]);
    }
    function dragMove(e) {
        const d = AD.drag;
        if (!d) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        const ray = viewportRaycaster(e).ray;
        if (d.arc) {
            const q = ray.intersectPlane(
                new THREE.Plane().setFromNormalAndCoplanarPoint(d.n, d.c),
                new THREE.Vector3()
            );
            if (!q) return;
            const u = new THREE.Vector3().setFromMatrixColumn(d.m, (d.axis + 1) % 3).normalize(),
                v = new THREE.Vector3().setFromMatrixColumn(d.m, (d.axis + 2) % 3).normalize();
            const a = Math.atan2(q.clone().sub(d.c).dot(v), q.clone().sub(d.c).dot(u));
            let rel = a - d.a0;
            while (rel > Math.PI) rel -= 2 * Math.PI;
            while (rel < -Math.PI) rel += 2 * Math.PI;
            fireEv(d.o.P, d.ref, 'MouseDrag', [d.ax, rel, 0]);
        } else fireEv(d.o.P, d.ref, 'MouseDrag', [d.nf, axisParam(ray, d.c, d.dir) - d.t0]);
    }
    function dragEnd(e) {
        const d = AD.drag;
        if (!d) return;
        AD.drag = null;
        e.stopImmediatePropagation();
        fireEv(d.o.P, d.ref, 'MouseButton1Up', [d.arc ? d.ax : d.nf]);
    }
    window.addEventListener('pointerdown', dragStart, true);
    window.addEventListener('pointermove', dragMove, true);
    window.addEventListener('pointerup', dragEnd, true);
    window.addEventListener('pointercancel', dragEnd, true);

    function injectCss() {
        if ($('rsw-plg-css')) return;
        const s = document.createElement('style');
        s.id = 'rsw-plg-css';
        s.textContent =
            '.rsw-plg-win{position:fixed;z-index:80;display:flex;flex-direction:column;background:var(--bg-surface,#2c2c2e);color:var(--text-primary,#e5e7eb);border:1px solid var(--border-strong,#59595b);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.5);overflow:hidden}' +
            '.rsw-plg-hd{display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:var(--bg-hover,#454547);cursor:move;touch-action:none;user-select:none;font-size:13px}' +
            '.rsw-plg-x{cursor:pointer;padding:0 4px}' +
            '.rsw-plg-body{flex:1;position:relative;overflow:hidden}' +
            '.rsw-plg-ovl{z-index:79;pointer-events:none}.rsw-plg-ovl *{pointer-events:none}.rsw-plg-ovl [data-i]{pointer-events:auto}' +
            '#toolbar-top button.rsw-plg-btn.active{background:var(--accent-muted,#0a84ff);color:var(--text-primary,#fff)}' +
            '#toolbar-top button.rsw-plg-btn:disabled{opacity:.4}' +
            '.rsw-plg-row{display:flex;align-items:center;gap:6px;margin:4px 0}.rsw-plg-row .n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
        document.head.appendChild(s);
    }

    // ---------- the Lua side (one fengari state per plugin) ----------
    // Structured requests use JSON. Results and events come back as native Lua values.
    const LUA_PRELUDE = String.raw`
local __call, __load = __call, __load
local PLUGIN_NAME = __PLUGIN_NAME
local unpack = table.unpack
local wrap, encode
local ESC = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
local function escch(c)
    return ESC[c] or string.format('\\u%04x', c:byte())
end
local format = string.format
local function num(v)
    if v ~= v or v == math.huge or v == -math.huge then
        return 'null'
    end
    return format('%.14g', v)
end
local function nkeys(t)
    local n = 0
    for _ in pairs(t) do
        n = n + 1
    end
    return n
end

function encode(v, out)
    local t = type(v)
    if t == 'nil' then
        out[#out + 1] = 'null'
    elseif t == 'boolean' then
        out[#out + 1] = v and 'true' or 'false'
    elseif t == 'number' then
        out[#out + 1] = num(v)
    elseif t == 'string' then
        out[#out + 1] = '"' .. v:gsub('[%c"\\]', escch) .. '"'
    elseif t == 'table' then
        local mt = getmetatable(v)
        if mt and mt.__type then
            out[#out + 1] = mt.__enc and mt.__enc(v) or 'null'
        else
            local n = #v
            if nkeys(v) == n then
                out[#out + 1] = '['
                for i = 1, n do
                    if i > 1 then
                        out[#out + 1] = ','
                    end
                    encode(v[i], out)
                end
                out[#out + 1] = ']'
            else
                out[#out + 1] = '{'
                local first = true
                for k, x in pairs(v) do
                    if not first then
                        out[#out + 1] = ','
                    end
                    first = false
                    out[#out + 1] = '"' .. tostring(k):gsub('[%c"\\]', escch) .. '":'
                    encode(x, out)
                end
                out[#out + 1] = '}'
            end
        end
    else
        out[#out + 1] = 'null'
    end
end
local function jstr(s)
    local o = {}
    encode(tostring(s), o)
    return o[1]
end

-- ---------- datatypes ----------
local V3m, V3mt = {}, { __type = 'Vector3' }
local function v3(x, y, z)
    return setmetatable({ X = x, Y = y, Z = z }, V3mt)
end
V3mt.__enc = function(v)
    return '{"x":' .. num(v.X) .. ',"y":' .. num(v.Y) .. ',"z":' .. num(v.Z) .. '}'
end
V3mt.__index = function(t, k)
    if k == 'x' then
        return t.X
    elseif k == 'y' then
        return t.Y
    elseif k == 'z' then
        return t.Z
    elseif k == 'Magnitude' or k == 'magnitude' then
        return math.sqrt(t.X * t.X + t.Y * t.Y + t.Z * t.Z)
    elseif k == 'Unit' then
        local m = math.sqrt(t.X * t.X + t.Y * t.Y + t.Z * t.Z)
        if m == 0 then
            return t
        end
        return v3(t.X / m, t.Y / m, t.Z / m)
    end
    return V3m[k]
end
V3mt.__add = function(a, b)
    return v3(a.X + b.X, a.Y + b.Y, a.Z + b.Z)
end
V3mt.__sub = function(a, b)
    return v3(a.X - b.X, a.Y - b.Y, a.Z - b.Z)
end
V3mt.__mul = function(a, b)
    if type(a) == 'number' then
        return v3(a * b.X, a * b.Y, a * b.Z)
    end
    if type(b) == 'number' then
        return v3(a.X * b, a.Y * b, a.Z * b)
    end
    return v3(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
V3mt.__div = function(a, b)
    if type(b) == 'number' then
        return v3(a.X / b, a.Y / b, a.Z / b)
    end
    return v3(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
V3mt.__unm = function(a)
    return v3(-a.X, -a.Y, -a.Z)
end
V3mt.__eq = function(a, b)
    return a.X == b.X and a.Y == b.Y and a.Z == b.Z
end
V3mt.__tostring = function(v)
    return v.X .. ', ' .. v.Y .. ', ' .. v.Z
end
function V3m.Dot(a, b)
    return a.X * b.X + a.Y * b.Y + a.Z * b.Z
end
function V3m.Cross(a, b)
    return v3(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X)
end
function V3m.Lerp(a, b, t)
    return a + (b - a) * t
end
V3m.lerp = V3m.Lerp
Vector3 = {
    new = function(x, y, z)
        return v3(x or 0, y or 0, z or 0)
    end,
}
Vector3.zero, Vector3.one = v3(0, 0, 0), v3(1, 1, 1)
Vector3.xAxis, Vector3.yAxis, Vector3.zAxis = v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)
function Vector3.FromAxis(axis)
    return Vector3[axis.Name:lower() .. 'Axis']
end
local normals = {
    Right = Vector3.xAxis,
    Top = Vector3.yAxis,
    Back = Vector3.zAxis,
    Left = -Vector3.xAxis,
    Bottom = -Vector3.yAxis,
    Front = -Vector3.zAxis,
}
function Vector3.FromNormalId(face)
    return normals[face.Name]
end
local function directions(...)
    local result = {}
    for _, item in ipairs({ ... }) do
        result[item.Name] = true
    end
    return setmetatable(result, {
        __index = function()
            return false
        end,
    })
end
Axes, Faces = { new = directions }, { new = directions }

-- The interpreter rejects the '#' flag (it throws just "1"), e.g. "%#.3f". For f/e it changes nothing once a precision is given.
string.format = function(f, ...)
    if type(f) == 'string' and f:find('#', 1, true) then
        f = f:gsub('%%([-+ 0]*)#(%d*%.%d+[fFeE])', '%%%1%2')
    end
    return format(f, ...)
end
local C3mt = { __type = 'Color3' }
function C3mt.ToHSV(c)
    local hi, lo = math.max(c.R, c.G, c.B), math.min(c.R, c.G, c.B)
    local d, h = hi - lo, 0
    if d > 0 then
        if hi == c.R then
            h = ((c.G - c.B) / d) % 6
        elseif hi == c.G then
            h = (c.B - c.R) / d + 2
        else
            h = (c.R - c.G) / d + 4
        end
    end
    return h / 6, hi > 0 and d / hi or 0, hi
end
C3mt.__index = function(c, k)
    if k == 'r' then
        return c.R
    elseif k == 'g' then
        return c.G
    elseif k == 'b' then
        return c.B
    end
    return C3mt[k]
end
local function c3(r, g, b)
    return setmetatable({ R = r, G = g, B = b }, C3mt)
end
function C3mt.Lerp(a, b, t)
    return c3(a.R + (b.R - a.R) * t, a.G + (b.G - a.G) * t, a.B + (b.B - a.B) * t)
end
C3mt.lerp = C3mt.Lerp
C3mt.__enc = function(c)
    return '{"r":' .. num(c.R) .. ',"g":' .. num(c.G) .. ',"b":' .. num(c.B) .. '}'
end
C3mt.__eq = function(a, b)
    return a.R == b.R and a.G == b.G and a.B == b.B
end
C3mt.__tostring = function(c)
    return c.R .. ', ' .. c.G .. ', ' .. c.B
end
Color3 = {
    new = function(r, g, b)
        return c3(r or 0, g or 0, b or 0)
    end,
    fromRGB = function(r, g, b)
        return c3((tonumber(r) or 0) / 255, (tonumber(g) or 0) / 255, (tonumber(b) or 0) / 255)
    end, -- Roblox accepts numeric strings
    fromHex = function(h)
        h = h:gsub('#', '')
        return c3(tonumber(h:sub(1, 2), 16) / 255, tonumber(h:sub(3, 4), 16) / 255, tonumber(h:sub(5, 6), 16) / 255)
    end,
    fromHSV = function(h, s, v)
        local i = math.floor(h * 6)
        local f = h * 6 - i
        local p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
        i = i % 6
        if i == 0 then
            return c3(v, t, p)
        elseif i == 1 then
            return c3(q, v, p)
        elseif i == 2 then
            return c3(p, v, t)
        elseif i == 3 then
            return c3(p, q, v)
        elseif i == 4 then
            return c3(t, p, v)
        end
        return c3(v, p, q)
    end,
}

local CFm, CFmt = {}, { __type = 'CFrame' }
local function cf(x, y, z, m)
    return setmetatable({ X = x, Y = y, Z = z, m = m or { 1, 0, 0, 0, 1, 0, 0, 0, 1 } }, CFmt)
end
CFmt.__enc = function(c)
    local m = {}
    for i = 1, 9 do
        m[i] = num(c.m[i])
    end
    return '{"matrix":['
        .. table.concat(m, ',')
        .. '],"position":{"x":'
        .. num(c.X)
        .. ',"y":'
        .. num(c.Y)
        .. ',"z":'
        .. num(c.Z)
        .. '}}'
end
local function mulm(a, b)
    local r = {}
    for i = 0, 2 do
        for j = 0, 2 do
            local s = 0
            for k = 0, 2 do
                s = s + a[i * 3 + k + 1] * b[k * 3 + j + 1]
            end
            r[i * 3 + j + 1] = s
        end
    end
    return r
end
CFmt.__index = function(t, k)
    local m = rawget(t, 'm')
    if k == 'Position' or k == 'p' then
        return v3(t.X, t.Y, t.Z)
    elseif k == 'Rotation' then
        return cf(0, 0, 0, m)
    elseif k == 'x' then
        return t.X
    elseif k == 'y' then
        return t.Y
    elseif k == 'z' then
        return t.Z
    elseif k == 'RightVector' then
        return v3(m[1], m[4], m[7])
    elseif k == 'UpVector' then
        return v3(m[2], m[5], m[8])
    elseif k == 'LookVector' or k == 'lookVector' then
        return v3(-m[3], -m[6], -m[9])
    end
    return CFm[k]
end
CFmt.__mul = function(a, b)
    local mt = getmetatable(b)
    local am = a.m
    if mt == CFmt then
        return cf(
            am[1] * b.X + am[2] * b.Y + am[3] * b.Z + a.X,
            am[4] * b.X + am[5] * b.Y + am[6] * b.Z + a.Y,
            am[7] * b.X + am[8] * b.Y + am[9] * b.Z + a.Z,
            mulm(am, b.m)
        )
    elseif mt == V3mt then
        return v3(
            am[1] * b.X + am[2] * b.Y + am[3] * b.Z + a.X,
            am[4] * b.X + am[5] * b.Y + am[6] * b.Z + a.Y,
            am[7] * b.X + am[8] * b.Y + am[9] * b.Z + a.Z
        )
    end
    error(
        'CFrame * expects a CFrame or Vector3, got '
            .. (type(b) == 'table' and ('table ' .. tostring(b['$t'] or next(b))) or type(b)),
        2
    )
end
CFmt.__add = function(a, v)
    return cf(a.X + v.X, a.Y + v.Y, a.Z + v.Z, a.m)
end
CFmt.__sub = function(a, v)
    return cf(a.X - v.X, a.Y - v.Y, a.Z - v.Z, a.m)
end
CFmt.__eq = function(a, b)
    if a.X ~= b.X or a.Y ~= b.Y or a.Z ~= b.Z then
        return false
    end
    for i = 1, 9 do
        if a.m[i] ~= b.m[i] then
            return false
        end
    end
    return true
end
CFmt.__tostring = function(c)
    return c.X .. ', ' .. c.Y .. ', ' .. c.Z
end
function CFm.Inverse(c)
    local m = c.m
    local t = { m[1], m[4], m[7], m[2], m[5], m[8], m[3], m[6], m[9] }
    return cf(
        -(t[1] * c.X + t[2] * c.Y + t[3] * c.Z),
        -(t[4] * c.X + t[5] * c.Y + t[6] * c.Z),
        -(t[7] * c.X + t[8] * c.Y + t[9] * c.Z),
        t
    )
end
function CFm.ToWorldSpace(a, b)
    return a * b
end
function CFm.ToObjectSpace(a, b)
    return a:Inverse() * b
end
function CFm.PointToWorldSpace(a, v)
    return a * v
end
function CFm.PointToObjectSpace(a, v)
    return a:Inverse() * v
end
function CFm.VectorToWorldSpace(a, v)
    local m = a.m
    return v3(
        m[1] * v.X + m[2] * v.Y + m[3] * v.Z,
        m[4] * v.X + m[5] * v.Y + m[6] * v.Z,
        m[7] * v.X + m[8] * v.Y + m[9] * v.Z
    )
end
function CFm.GetComponents(c)
    return c.X, c.Y, c.Z, unpack(c.m)
end
function CFm.ToEulerAnglesXYZ(c)
    local m = c.m
    return math.atan(-m[6], m[9]), math.asin(math.max(-1, math.min(1, m[3]))), math.atan(-m[2], m[1])
end
function CFm.ToOrientation(c) -- YXZ order, the inverse of CFrame.fromOrientation
    local m = c.m
    return math.asin(math.max(-1, math.min(1, -m[6]))), math.atan(m[3], m[9]), math.atan(m[4], m[5])
end
CFm.ToEulerAnglesYXZ = CFm.ToOrientation
function CFm.ToEulerAngles(c, order)
    if order ~= nil and tostring(order):find('YXZ') then
        return CFm.ToOrientation(c)
    end
    return CFm.ToEulerAnglesXYZ(c)
end
CFm.components = CFm.GetComponents
function CFm.ToAxisAngle(c)
    local m = c.m
    local an = math.acos(math.max(-1, math.min(1, (m[1] + m[5] + m[9] - 1) / 2)))
    if an < 1e-6 then
        return v3(1, 0, 0), 0
    end
    if math.pi - an < 1e-4 then
        local x, y, z =
            math.sqrt(math.max(0, (m[1] + 1) / 2)),
            math.sqrt(math.max(0, (m[5] + 1) / 2)),
            math.sqrt(math.max(0, (m[9] + 1) / 2))
        if x >= y and x >= z then
            if m[2] < 0 then
                y = -y
            end
            if m[3] < 0 then
                z = -z
            end
        elseif y >= z then
            if m[2] < 0 then
                x = -x
            end
            if m[6] < 0 then
                z = -z
            end
        else
            if m[3] < 0 then
                x = -x
            end
            if m[6] < 0 then
                y = -y
            end
        end
        return v3(x, y, z), an
    end
    local k = 2 * math.sin(an)
    return v3((m[8] - m[6]) / k, (m[3] - m[7]) / k, (m[4] - m[2]) / k), an
end
function CFm.Lerp(a, b, t)
    local axis, an = (a:Inverse() * b):ToAxisAngle()
    local x, y, z = axis.X, axis.Y, axis.Z
    local co, si = math.cos(an * t), math.sin(an * t)
    local u = 1 - co
    local r = {
        co + x * x * u,
        x * y * u - z * si,
        x * z * u + y * si,
        y * x * u + z * si,
        co + y * y * u,
        y * z * u - x * si,
        z * x * u - y * si,
        z * y * u + x * si,
        co + z * z * u,
    }
    return cf(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t, a.Z + (b.Z - a.Z) * t, mulm(a.m, r))
end
CFm.lerp, CFm.inverse = CFm.Lerp, CFm.Inverse
CFm.toObjectSpace, CFm.toWorldSpace = CFm.ToObjectSpace, CFm.ToWorldSpace
local function rx(a)
    local c, s = math.cos(a), math.sin(a)
    return { 1, 0, 0, 0, c, -s, 0, s, c }
end
local function ry(a)
    local c, s = math.cos(a), math.sin(a)
    return { c, 0, s, 0, 1, 0, -s, 0, c }
end
local function rz(a)
    local c, s = math.cos(a), math.sin(a)
    return { c, -s, 0, s, c, 0, 0, 0, 1 }
end
CFrame = {}
function CFrame.lookAt(pos, target, up)
    local look = (target - pos).Unit
    local right = look:Cross(up or v3(0, 1, 0)).Unit
    local u = right:Cross(look)
    return cf(pos.X, pos.Y, pos.Z, { right.X, u.X, -look.X, right.Y, u.Y, -look.Y, right.Z, u.Z, -look.Z })
end
function CFrame.new(a, b, c, ...)
    if a == nil then
        return cf(0, 0, 0)
    end
    if getmetatable(a) == V3mt then
        if b ~= nil and getmetatable(b) == V3mt then
            return CFrame.lookAt(a, b)
        end
        return cf(a.X, a.Y, a.Z)
    end
    if select('#', ...) >= 9 then
        return cf(a, b, c, { ... })
    end
    return cf(a, b or 0, c or 0)
end
function CFrame.Angles(x, y, z)
    return cf(0, 0, 0, mulm(mulm(rx(x), ry(y)), rz(z)))
end
CFrame.fromEulerAnglesXYZ = CFrame.Angles
function CFrame.fromOrientation(x, y, z)
    return cf(0, 0, 0, mulm(mulm(ry(y), rx(x)), rz(z)))
end
CFrame.identity = cf(0, 0, 0)
local function cffromjson(o)
    local m = o.matrix
    if #m ~= 9 then
        m = nil
    end
    return cf(o.position.x, o.position.y, o.position.z, m)
end

local UDmt = { __type = 'UDim' }
UDmt.__enc = function(u)
    return '{"$t":"UDim","s":' .. num(u.Scale) .. ',"o":' .. num(u.Offset) .. '}'
end
UDim = {
    new = function(s, o)
        return setmetatable({ Scale = s or 0, Offset = o or 0 }, UDmt)
    end,
}
local UD2mt = { __type = 'UDim2' }
UD2mt.__enc = function(u)
    return '{"$t":"UDim2","xs":'
        .. num(u.X.Scale)
        .. ',"xo":'
        .. num(u.X.Offset)
        .. ',"ys":'
        .. num(u.Y.Scale)
        .. ',"yo":'
        .. num(u.Y.Offset)
        .. '}'
end
UD2mt.__index = function(t, k)
    if k == 'Width' then
        return t.X
    elseif k == 'Height' then
        return t.Y
    end
end
UDim2 = {
    new = function(xs, xo, ys, yo)
        return setmetatable({ X = UDim.new(xs, xo), Y = UDim.new(ys, yo) }, UD2mt)
    end,
    fromScale = function(x, y)
        return UDim2.new(x, 0, y, 0)
    end,
    fromOffset = function(x, y)
        return UDim2.new(0, x, 0, y)
    end,
}
UDmt.__add = function(a, b)
    return UDim.new(a.Scale + b.Scale, a.Offset + b.Offset)
end
UDmt.__sub = function(a, b)
    return UDim.new(a.Scale - b.Scale, a.Offset - b.Offset)
end
UD2mt.__add = function(a, b)
    return setmetatable({ X = a.X + b.X, Y = a.Y + b.Y }, UD2mt)
end
UD2mt.__sub = function(a, b)
    return setmetatable({ X = a.X - b.X, Y = a.Y - b.Y }, UD2mt)
end
local V2mt = { __type = 'Vector2' }
local function v2(x, y)
    return setmetatable({ X = x, Y = y }, V2mt)
end
V2mt.__enc = function(v)
    return '{"$t":"V2","x":' .. num(v.X) .. ',"y":' .. num(v.Y) .. '}'
end
V2mt.__index = function(t, k)
    if k == 'Magnitude' then
        return math.sqrt(t.X * t.X + t.Y * t.Y)
    end
end
V2mt.__add = function(a, b)
    return v2(a.X + b.X, a.Y + b.Y)
end
V2mt.__sub = function(a, b)
    return v2(a.X - b.X, a.Y - b.Y)
end
V2mt.__mul = function(a, b)
    if type(a) == 'number' then
        return v2(a * b.X, a * b.Y)
    end
    if type(b) == 'number' then
        return v2(a.X * b, a.Y * b)
    end
    return v2(a.X * b.X, a.Y * b.Y)
end
V2mt.__eq = function(a, b)
    return a.X == b.X and a.Y == b.Y
end
V2mt.__tostring = function(v)
    return v.X .. ', ' .. v.Y
end
Vector2 = {
    new = function(x, y)
        return v2(x or 0, y or 0)
    end,
    zero = v2(0, 0),
}

local ENUMV = {
    Material = {
        Plastic = 256,
        SmoothPlastic = 272,
        Neon = 288,
        Wood = 512,
        WoodPlanks = 528,
        Marble = 784,
        Basalt = 788,
        Slate = 800,
        CrackedLava = 804,
        Concrete = 816,
        Limestone = 820,
        Granite = 832,
        Pavement = 836,
        Brick = 848,
        Pebble = 864,
        Cobblestone = 880,
        Rock = 896,
        Sandstone = 912,
        CorrodedMetal = 1040,
        DiamondPlate = 1056,
        Foil = 1072,
        Metal = 1088,
        Grass = 1280,
        LeafyGrass = 1284,
        Sand = 1296,
        Fabric = 1312,
        Snow = 1328,
        Mud = 1344,
        Ground = 1360,
        Asphalt = 1376,
        Salt = 1392,
        Ice = 1536,
        Glacier = 1552,
        Glass = 1568,
        ForceField = 1584,
        Air = 1792,
        Water = 2048,
    },
    PartType = { Ball = 0, Block = 1, Cylinder = 2 },
    PoseEasingStyle = { Linear = 0, Constant = 1, Elastic = 2, Cubic = 3, Bounce = 4, CubicV2 = 5 },
    PoseEasingDirection = { In = 0, Out = 1, InOut = 2 },
    AnimationPriority = { Core = 1000, Idle = 0, Movement = 1, Action = 2, Action2 = 3, Action3 = 4, Action4 = 5 },
    HumanoidRigType = { R6 = 0, R15 = 1 },
    Axis = { X = 0, Y = 1, Z = 2 },
    NormalId = { Right = 0, Top = 1, Back = 2, Left = 3, Bottom = 4, Front = 5 },
}
local ITm = { __type = 'EnumItem' }
ITm.__enc = function(i)
    return '{"$t":"Enum","e":'
        .. jstr(i.EnumType)
        .. ',"n":'
        .. jstr(i.Name)
        .. ',"v":'
        .. num(i.Value)
        .. ',"k":'
        .. (i.known and 'true' or 'false')
        .. '}'
end
ITm.__tostring = function(i)
    return 'Enum.' .. i.EnumType .. '.' .. i.Name
end
Enum = setmetatable({}, {
    __index = function(t, name)
        local vals = ENUMV[name]
        local et = setmetatable({}, {
            __index = function(e, item)
                if item == 'GetEnumItems' then
                    return function()
                        local items = {}
                        for k in pairs(vals or e) do
                            items[#items + 1] = e[k]
                        end
                        table.sort(items, function(a, b)
                            return a.Value < b.Value
                        end)
                        return items
                    end
                end
                local v = vals and vals[item]
                local it = setmetatable({ Name = item, Value = v or 0, EnumType = name, known = v ~= nil }, ITm)
                rawset(e, item, it)
                return it
            end,
        })
        rawset(t, name, et)
        return et
    end,
})
local function enumFromValue(name, n)
    for k, v in pairs(ENUMV[name] or {}) do
        if v == n then
            return Enum[name][k]
        end
    end
end
local DWmt = { __type = 'DockWidgetPluginGuiInfo' }
DWmt.__enc = function(i)
    return '{"state":'
        .. jstr(i.state)
        .. ',"enabled":'
        .. tostring(i.enabled)
        .. ',"fw":'
        .. num(i.fw)
        .. ',"fh":'
        .. num(i.fh)
        .. ',"mw":'
        .. num(i.mw)
        .. ',"mh":'
        .. num(i.mh)
        .. '}'
end
DockWidgetPluginGuiInfo = {
    new = function(state, enabled, override, fw, fh, mw, mh)
        return setmetatable(
            {
                state = state and state.Name or 'Float',
                enabled = enabled and true or false,
                fw = fw or 300,
                fh = fh or 250,
                mw = mw or 150,
                mh = mh or 150,
            },
            DWmt
        )
    end,
}
-- ---------- sequences and TweenInfo (kept as plain Lua values) ----------
local function keypointType(tname, mk)
    local mt = { __type = tname }
    return {
        new = function(a, b)
            if type(a) == 'table' and not getmetatable(a) then
                return setmetatable({ Keypoints = a }, mt)
            end
            if b == nil then
                b = a
            end
            return setmetatable({ Keypoints = { mk(0, a), mk(1, b) } }, mt)
        end,
    }
end
NumberSequenceKeypoint = {
    new = function(t, v, e)
        return { Time = t, Value = v, Envelope = e or 0 }
    end,
}
ColorSequenceKeypoint = {
    new = function(t, v)
        return { Time = t, Value = v }
    end,
}
NumberSequence = keypointType('NumberSequence', NumberSequenceKeypoint.new)
ColorSequence = keypointType('ColorSequence', ColorSequenceKeypoint.new)
NumberRange = {
    new = function(a, b)
        return setmetatable({ Min = a, Max = b or a }, { __type = 'NumberRange' })
    end,
}
TweenInfo = {
    new = function(time, style, dir, rep, rev, dly)
        return setmetatable(
            {
                Time = time or 1,
                EasingStyle = style or Enum.EasingStyle.Quad,
                EasingDirection = dir or Enum.EasingDirection.Out,
                RepeatCount = rep or 0,
                Reverses = rev or false,
                DelayTime = dly or 0,
            },
            { __type = 'TweenInfo' }
        )
    end,
}

Random = {
    new = function(seed)
        if seed then
            math.randomseed(seed)
        end
        local o = {}
        function o:NextNumber(a, b)
            if a then
                return a + math.random() * (b - a)
            end
            return math.random()
        end
        function o:NextInteger(a, b)
            return math.random(a, b)
        end
        return o
    end,
}

local function revive(o, shape)
    if type(o) ~= 'table' then
        return o
    end
    local r = o['$ref']
    if r ~= nil then
        return wrap(r)
    end
    for k, v in pairs(o) do
        if type(v) == 'table' then
            o[k] = revive(v, shape)
        end
    end
    local t = o['$t']
    if t then
        if t == 'UDim2' then
            return UDim2.new(o.xs, o.xo, o.ys, o.yo)
        elseif t == 'UDim' then
            return UDim.new(o.s, o.o)
        elseif t == 'V2' then
            return v2(o.x, o.y)
        elseif t == 'C3' then
            return c3(o.r, o.g, o.b)
        elseif t == 'CF' then
            return cffromjson(o)
        elseif t == 'V3' then
            return v3(o.x, o.y, o.z)
        elseif t == 'Enum' then
            return Enum[o.e][o.n]
        end
        return o
    end
    -- the server's angle form of a CFrame, whichever way it arrived
    if o.angles_deg and o.position then
        local a, p = o.angles_deg, o.position
        return CFrame.new(p.x, p.y, p.z) * CFrame.Angles(math.rad(a[1]), math.rad(a[2]), math.rad(a[3]))
    end
    if shape then
        if o.matrix and o.position then
            return cffromjson(o)
        end
        if o.x ~= nil and o.y ~= nil and o.z ~= nil and nkeys(o) == 3 then
            return v3(o.x, o.y, o.z)
        end
        if o.r ~= nil and o.g ~= nil and o.b ~= nil and nkeys(o) == 3 then
            return c3(o.r, o.g, o.b)
        end
    end
    return o
end

local function instance(op, ref, ...)
    local value, isRef = __call(op, ref, ...)
    if isRef then
        return wrap(value)
    end
    if type(value) == 'table' then
        return revive(value, true)
    end
    return value
end
local function call(op, args)
    if type(args) == 'table' then
        local out = {}
        encode(args, out)
        args = table.concat(out)
    end
    return revive(__call(op, args), op ~= 'json')
end
local function logmsg(level, msg)
    call('log', { l = level, m = tostring(msg) })
end

function CFrame.fromEulerAngles(x, y, z, order)
    if order ~= nil and tostring(order):find('YXZ') then
        return CFrame.fromOrientation(x, y, z)
    end
    return CFrame.Angles(x, y, z)
end
function CFrame.fromAxisAngle(axis, angle)
    local u = axis.Unit
    local x, y, z, c, s = u.X, u.Y, u.Z, math.cos(angle), math.sin(angle)
    local t = 1 - c
    return CFrame.new(
        0,
        0,
        0,
        t * x * x + c,
        t * x * y - s * z,
        t * x * z + s * y,
        t * x * y + s * z,
        t * y * y + c,
        t * y * z - s * x,
        t * x * z - s * y,
        t * y * z + s * x,
        t * z * z + c
    )
end
function CFrame.fromMatrix(p, vx, vy, vz)
    vz = vz or vx:Cross(vy).Unit
    return CFrame.new(p.X, p.Y, p.Z, vx.X, vy.X, vz.X, vx.Y, vy.Y, vz.Y, vx.Z, vy.Z, vz.Z)
end

-- ---------- threads and signals ----------
local sleepers, cancelled, nextSleep = {}, setmetatable({}, { __mode = 'k' }), 0
local function runco(co, ...)
    local ok, err = coroutine.resume(co, ...)
    if not ok then
        logmsg('error', debug.traceback(co, tostring(err)))
    end
end
local function spawnco(fn, ...)
    local co = coroutine.create(fn)
    runco(co, ...)
    return co
end
task = {}
local function suspend(t, deferred)
    local co, ismain = coroutine.running()
    if ismain then
        error('task.wait must be called from a thread', 2)
    end
    nextSleep = nextSleep + 1
    sleepers[nextSleep] = co
    call('sleep', { id = nextSleep, t = t or 0.03, deferred = deferred })
    return coroutine.yield()
end
function task.wait(t)
    return suspend(t, false)
end
function task.spawn(fn, ...)
    if type(fn) == 'thread' then
        runco(fn, ...)
        return fn
    end
    return spawnco(fn, ...)
end
function task.delay(t, fn, ...)
    return spawnco(function(...)
        suspend(t, t == 0)
        fn(...)
    end, ...)
end
function task.defer(fn, ...)
    return task.delay(0, fn, ...)
end
function task.cancel(co)
    cancelled[co] = true
end
wait, delay = task.wait, task.delay
spawn = task.spawn
function __wake(id, elapsed)
    local co = sleepers[id]
    sleepers[id] = nil
    if co and not cancelled[co] then
        runco(co, elapsed)
    end
end
function tick()
    return os.time() + (os.clock() % 1)
end
function time()
    return os.clock()
end

local SigM, ConnM = {}, {}
SigM.__index = SigM
ConnM.__index = ConnM
local function Signal()
    return setmetatable({ h = {} }, SigM)
end
function SigM:Connect(fn)
    local c = setmetatable({ Connected = true, fn = fn, sig = self }, ConnM)
    self.h[#self.h + 1] = c
    if self.onconnect then
        self.onconnect(self)
    end
    return c
end
SigM.connect = SigM.Connect
function SigM:Once(fn)
    local c
    c = self:Connect(function(...)
        c:Disconnect()
        fn(...)
    end)
    return c
end
function SigM:Wait()
    local co = coroutine.running()
    self:Once(function(...)
        runco(co, ...)
    end)
    return coroutine.yield()
end
function SigM:Fire(...)
    local handlers = table.move(self.h, 1, #self.h, 1, {})
    for _, c in ipairs(handlers) do
        if c.Connected then
            spawnco(c.fn, ...)
        end
    end
end
function ConnM:Disconnect()
    self.Connected = false
    local h = self.sig.h
    for i = #h, 1, -1 do
        if h[i] == self then
            table.remove(h, i)
        end
    end
    if self.sig.ondisconnect then
        self.sig.ondisconnect(self.sig)
    end
end

ConnM.disconnect = ConnM.Disconnect
-- Luau generic-for ("for k, v in t do") is rewritten by preprocessLuau into __geniter(t), as in Play mode
function __geniter(f, s, c)
    if type(f) == 'table' and s == nil and c == nil then
        local mt = getmetatable(f)
        if not (mt and mt.__call) then
            if #f > 0 then
                local n = #f
                return function(_, i)
                    i = i + 1
                    if i <= n then
                        return i, f[i]
                    end
                end,
                    f,
                    0
            end
            return next, f, nil
        end
    end
    return f, s, c
end

-- ---------- instances ----------
local IM, IMT = {}, { __type = 'Instance' }
local proxies = setmetatable({}, { __mode = 'v' })
local sigs = {}
function wrap(ref)
    if ref == nil then
        return nil
    end
    local p = proxies[ref]
    if p == nil then
        p = setmetatable({ __ref = ref }, IMT)
        proxies[ref] = p
    end
    return p
end
IMT.__enc = function(p)
    return '{"$ref":' .. num(rawget(p, '__ref')) .. '}'
end
IMT.__tostring = function(p)
    return tostring(p.Name)
end
local function getsig(ref, name)
    local s = sigs[ref]
    if not s then
        s = {}
        sigs[ref] = s
    end
    local g = s[name]
    if not g then
        g = Signal()
        s[name] = g
    end
    return g
end
local function fire(ref, name, ...)
    local s = sigs[ref]
    local g = s and s[name]
    if g then
        g:Fire(...)
    end
end
local function fireOn(p, name, ...)
    if p then
        fire(rawget(p, '__ref'), name, ...)
    end
end
local function remap(v, s)
    local p = proxies[v]
    if p then
        rawset(p, '__ref', s)
        proxies[s] = p
        proxies[v] = nil
    end
    if sigs[v] then
        sigs[s] = sigs[v]
        sigs[v] = nil
    end
end
local EVENTS = {}
for _, n in ipairs({
    'Changed',
    'ChildAdded',
    'ChildRemoved',
    'DescendantAdded',
    'DescendantRemoving',
    'AncestryChanged',
    'Destroying',
    'Activated',
    'MouseButton1Click',
    'MouseButton1Down',
    'MouseButton1Up',
    'MouseEnter',
    'MouseLeave',
    'MouseMoved',
    'MouseWheelForward',
    'MouseWheelBackward',
    'MouseButton2Click',
    'MouseButton2Down',
    'MouseButton2Up',
    'FocusLost',
    'FocusGained',
    'WindowFocused',
    'WindowFocusReleased',
    'InputBegan',
    'InputEnded',
    'InputChanged',
    'MouseDrag',
}) do
    EVENTS[n] = true
end
local ENUM_PROPS = {
    Material = 'Material',
    Shape = 'PartType',
    EasingStyle = 'PoseEasingStyle',
    EasingDirection = 'PoseEasingDirection',
    RigType = 'HumanoidRigType',
}
local KF_METHODS = {
    AddPose = { Keyframe = true },
    RemovePose = { Keyframe = true },
    AddSubPose = { Pose = true },
    RemoveSubPose = { Pose = true },
    AddKeyframe = { KeyframeSequence = true },
    RemoveKeyframe = { KeyframeSequence = true },
    AddMarker = { Keyframe = true },
    RemoveMarker = { Keyframe = true },
}
IMT.__index = function(self, k)
    local m = IM[k]
    if m then
        -- AddPose and friends exist only on keyframe classes; elsewhere the name may be a child (e.g. a GUI called AddPose)
        local only = KF_METHODS[k]
        if not only or only[self.ClassName] then
            return m
        end
    end
    local ref = self.__ref
    if k == 'Event' and self.ClassName == 'BindableEvent' then
        return getsig(ref, 'Event')
    end
    -- game.Selection must be the service with events, not a tree node.
    if ref == -1 and k == 'Selection' then
        return IM.GetService(self, k)
    end
    if EVENTS[k] then
        return getsig(ref, k)
    end
    local v = instance('get', ref, k)
    local ep = ENUM_PROPS[k]
    if k == 'Priority' and self.ClassName == 'KeyframeSequence' then
        ep = 'AnimationPriority'
    end
    if ep and type(v) == 'number' then
        v = enumFromValue(ep, v) or v
    end
    return v
end
IMT.__newindex = function(self, k, v)
    local ref = self.__ref
    if k == 'Parent' then
        local old = self.Parent
        if v ~= nil and (type(v) ~= 'table' or not rawget(v, '__ref')) then
            error('Parent must be an Instance or nil', 2)
        end
        local res = __call('setparent', ref, v and v.__ref)
        if res then
            for _, p in ipairs(res) do
                remap(p[1], p[2])
            end
        end
        ref = self.__ref
        fireOn(old, 'ChildRemoved', self)
        fireOn(v, 'ChildAdded', self)
        fire(ref, 'AncestryChanged', self, v)
        fire(ref, 'prop:Parent')
        fire(ref, 'Changed', 'Parent')
        return
    end
    local mt = getmetatable(v)
    if mt == C3mt then
        __call('color', ref, k, v.R, v.G, v.B)
    elseif mt == UD2mt then
        __call('udim2', ref, k, v.X.Scale, v.X.Offset, v.Y.Scale, v.Y.Offset)
    elseif type(v) == 'table' then
        local out = {}
        encode(v, out)
        __call('setjson', ref, k, table.concat(out))
    else
        __call('set', ref, k, v)
    end
    if sigs[ref] then
        fire(ref, 'prop:' .. k)
        fire(ref, 'Changed', k)
    end
end
for _, m in ipairs({
    'GetChildren',
    'GetDescendants',
    'GetJoints',
    'FindFirstChild',
    'FindFirstChildOfClass',
    'FindFirstChildWhichIsA',
    'FindFirstAncestor',
    'FindFirstAncestorOfClass',
    'FindFirstAncestorWhichIsA',
    'IsA',
    'GetFullName',
}) do
    IM[m] = function(self, ...)
        return instance('q', self.__ref, m, ...)
    end
end
function IM.IsDescendantOf(self, other)
    return __call('q', self.__ref, 'IsDescendantOf', type(other) == 'table' and other.__ref or other)
end
function IM.Fire(self, ...)
    fireOn(self, 'Event', ...)
end
function IM.IsAncestorOf(self, other)
    return other:IsDescendantOf(self)
end
function IM.GetDebugId(self, scopeLength)
    return __call('debugid', self.__ref, scopeLength)
end
function IM.WaitForChild(self, name, timeout)
    local waited = 0
    while true do
        local c = self:FindFirstChild(name)
        if c then
            return c
        end
        if timeout and waited >= timeout then
            return nil
        end
        task.wait(0.1)
        waited = waited + 0.1
    end
end
function IM.Clone(self)
    return instance('clone', self.__ref)
end
function IM.Destroy(self)
    local ref = rawget(self, '__ref')
    fire(ref, 'Destroying')
    __call('destroy', ref)
end
function IM.GetRenderCFrame(self)
    return self.CFrame
end
function IM.GetPivot(self)
    if self:IsA('BasePart') then
        return self.CFrame
    end
    if self:IsA('Model') and self.PrimaryPart then
        return self.PrimaryPart.CFrame
    end
    local sum, n = Vector3.new(0, 0, 0), 0
    for _, d in ipairs(self:GetDescendants()) do
        if d:IsA('BasePart') then
            sum = sum + d.Position
            n = n + 1
        end
    end
    if n == 0 then
        return CFrame.new()
    end
    return CFrame.new(sum / n)
end
function IM.PivotTo(self, cf)
    if self:IsA('BasePart') then
        self.CFrame = cf
        return
    end
    if self.__ref < -1 and call('pivot', { ref = self.__ref, cf = cf }) then
        return
    end
    local delta = cf * self:GetPivot():Inverse()
    for _, d in ipairs(self:GetDescendants()) do
        if d:IsA('BasePart') then
            d.CFrame = delta * d.CFrame
        end
    end
end
local Raymt = { __type = 'Ray' }
local function mkray(o, d)
    return setmetatable({ Origin = o, Direction = d, Unit = nil }, Raymt)
end
Raymt.__index = function(t, k)
    if k == 'Unit' then
        return t
    end
end
Ray = { new = mkray }
function IM.ScreenPointToRay(self, x, y)
    local r = call('cam', { m = 'r', x = x, y = y })
    return mkray(r.o, r.d)
end
IM.ViewportPointToRay = IM.ScreenPointToRay
function IM.WorldToViewportPoint(self, v)
    local r = call('cam', { m = 'w', v = v })
    return v3(r.x, r.y, r.z), r.on
end
IM.WorldToScreenPoint = IM.WorldToViewportPoint
RaycastParams = {
    new = function()
        return {
            FilterDescendantsInstances = {},
            FilterType = Enum.RaycastFilterType.Exclude,
            IgnoreWater = false,
            CollisionGroup = 'Default',
        }
    end,
}
function IM.Raycast(self, o, d, params)
    local f, mode = {}, 'Exclude'
    if params then
        for _, x in ipairs(params.FilterDescendantsInstances or {}) do
            f[#f + 1] = x
        end
        mode = params.FilterType and params.FilterType.Name or 'Exclude'
    end
    local r = call('raycast', { o = o, d = d, f = f, mode = mode })
    if not r then
        return nil
    end
    return { Instance = r.inst, Position = r.p, Normal = r.n, Distance = r.dist, Material = Enum.Material.Plastic }
end
function IM.FindPartOnRayWithWhitelist(self, ray, list)
    local hit = self:Raycast(
        ray.Origin,
        ray.Direction,
        { FilterType = Enum.RaycastFilterType.Include, FilterDescendantsInstances = list }
    )
    if hit then
        return hit.Instance, hit.Position, hit.Normal, hit.Material
    end
    return nil, ray.Origin + ray.Direction, Vector3.zero, Enum.Material.Air
end
function IM.ClearAllChildren(self)
    for _, c in ipairs(self:GetChildren()) do
        c:Destroy()
    end
end
function IM.GetPropertyChangedSignal(self, name)
    return getsig(rawget(self, '__ref'), 'prop:' .. name)
end
function IM.GetAttribute(self, n)
    return call('attr', { ref = rawget(self, '__ref'), n = n })
end
function IM.SetAttribute(self, n, v)
    call('attr', { ref = rawget(self, '__ref'), n = n, set = true, v = v })
end
function IM.GetAttributes(self)
    return call('attr', { ref = rawget(self, '__ref'), all = true })
end
-- ---------- animation containers ----------
local function childrenOfClass(self, cls)
    local r = {}
    for _, c in ipairs(self:GetChildren()) do
        if c:IsA(cls) then
            r[#r + 1] = c
        end
    end
    return r
end
function IM.GetKeyframes(self)
    return childrenOfClass(self, 'Keyframe')
end
function IM.GetPoses(self)
    return childrenOfClass(self, 'Pose')
end
IM.GetSubPoses = IM.GetPoses
local function addChild(self, child)
    child.Parent = self
end
local function removeChild(self, child)
    child.Parent = nil
end
IM.AddKeyframe, IM.AddPose, IM.AddSubPose, IM.AddMarker = addChild, addChild, addChild, addChild
IM.RemoveKeyframe, IM.RemovePose, IM.RemoveSubPose, IM.RemoveMarker = removeChild, removeChild, removeChild, removeChild
function IM.GetMarkers(self)
    return childrenOfClass(self, 'KeyframeMarker')
end

local closers = {}
function IM.BindToClose(self, fn)
    closers[rawget(self, '__ref')] = fn
end
function __close_widget(ref)
    if closers[ref] then
        spawnco(closers[ref])
    else
        wrap(ref).Enabled = false
    end
end

local services = {}
local function getService(self, name, strict)
    if services[name] then
        return services[name]
    end
    local r = call('service', { n = name })
    if r then
        return r
    end
    if strict then
        error(tostring(name) .. ' is not available as a service here', 3)
    end
end
function IM.GetService(self, name)
    return getService(self, name, true)
end
local function rbxuser(q)
    local d = call('rbxuser', q).v
    if not (d and d.ok) then
        error('Roblox: ' .. tostring(d and (d.message or d.error) or 'no answer'), 3)
    end
    return d
end
function IM.GetNameFromUserIdAsync(self, userId)
    if (tonumber(userId) or 0) < 1 then
        return 'Player'
    end
    return rbxuser({ id = string.format('%.0f', tonumber(userId)) }).name -- Lua would print 3348974714.0
end
function IM.GetUserIdFromNameAsync(self, name)
    return rbxuser({ name = tostring(name) }).id
end
function IM.CaptureFocus(self)
    call('focus', { ref = self.__ref, action = 'capture' })
end
function IM.ReleaseFocus(self, enter)
    call('focus', { ref = self.__ref, action = 'release', enter = enter })
end
function IM.IsFocused(self)
    return call('focus', { ref = self.__ref })
end
function IM.Emit() end
function IM.BreakJoints(self)
    for _, joint in ipairs(self:GetJoints()) do
        joint.Parent = nil
    end
end
function IM.ChangeState() end
function IM.TakeDamage() end
function IM.PlayEmote()
    return false
end
function IM.EquipTool() end
function IM.UnequipTools() end
function IM.MoveTo(self, pos)
    local cf = self:GetPivot()
    self:PivotTo(cf + (pos - cf.Position))
end
function IM.SetPrimaryPartCFrame(self, cf)
    self:PivotTo(cf)
end
-- Offline block rigs with Motor6D joints in the user's body colours.
function IM.GetHumanoidDescriptionFromUserId(self, userId)
    return { UserId = userId }
end
local function bodyColors(userId)
    if (tonumber(userId) or 0) < 1 then -- no user chosen: the default grey character
        local g = 'A3A2A5'
        return {
            headColor3 = g,
            torsoColor3 = g,
            rightArmColor3 = g,
            leftArmColor3 = g,
            rightLegColor3 = g,
            leftLegColor3 = g,
        }
    end
    local d = call('rbxcolors', { id = string.format('%.0f', tonumber(userId)) }).v
    if not (d and d.ok) then
        error('Roblox: ' .. tostring(d and d.error or 'no answer'), 3)
    end
    return d.colors
end
local function buildRig(userId, rigType)
    local r15 = rigType == Enum.HumanoidRigType.R15
    local colors = bodyColors(userId)
    local model = Instance.new('Model')
    model.Name = 'Player' .. tostring(userId)
    local base, parts = Vector3.new(0, r15 and 2.35 or 3, 0), {}
    local function part(name, size, offset, color)
        local p = Instance.new('Part')
        p.Name, p.Size, p.Anchored = name, size, name == 'HumanoidRootPart'
        p.CFrame = CFrame.new(base + offset)
        if color then
            p.Color = Color3.fromHex(colors[color])
        else
            p.Transparency = 1
        end
        p.Parent, parts[name] = model, p
    end
    part('HumanoidRootPart', Vector3.new(2, 2, 1), Vector3.new(0, 0, 0))
    local humanoid = Instance.new('Humanoid', model)
    humanoid.RigType = r15 and Enum.HumanoidRigType.R15 or Enum.HumanoidRigType.R6
    model.PrimaryPart = parts.HumanoidRootPart
    local function joint(name, parent, child, x, y, rotation)
        local a, b = parts[parent], parts[child]
        local motor = Instance.new('Motor6D', r15 and b or a)
        motor.Name, motor.Part0, motor.Part1 = name, a, b
        motor.C0 = CFrame.new(x, y, 0, table.unpack(rotation or {}))
        motor.C1 = b.CFrame:ToObjectSpace(a.CFrame * motor.C0)
    end
    if r15 then
        -- Rounded bind positions and dimensions from content/avatar/characterR15.rbxm.
        humanoid.HipHeight = 1.35
        local function limb(name, width, height, x, y, color, parent, jointName, px, py)
            part(name, Vector3.new(width, height, 1), Vector3.new(x, y, 0), color)
            joint(jointName, parent, name, px, py)
        end
        limb('LowerTorso', 2, 0.4, 0, -0.15, 'torsoColor3', 'HumanoidRootPart', 'Root', 0, -0.35)
        limb('UpperTorso', 2, 1.6, 0, 0.85, 'torsoColor3', 'LowerTorso', 'Waist', 0, 0.2)
        limb('Head', 2, 1, 0, 2.15, 'headColor3', 'UpperTorso', 'Neck', 0, 0.8)
        for _, side in ipairs({ 'Left', 'Right' }) do
            local sign = side == 'Left' and -1 or 1
            local arm, leg = side:lower() .. 'ArmColor3', side:lower() .. 'LegColor3'
            local x = sign * 1.5
            limb(side .. 'UpperArm', 1, 1.169, x, 1.019, arm, 'UpperTorso', side .. 'Shoulder', sign, 0.563)
            limb(side .. 'LowerArm', 1, 1.052, x, 0.426, arm, side .. 'UpperArm', side .. 'Elbow', 0, -0.334)
            limb(side .. 'Hand', 1, 0.3, x, -0.2, arm, side .. 'LowerArm', side .. 'Wrist', 0, -0.501)
            x = sign * 0.5
            limb(side .. 'UpperLeg', 1, 1.217, x, -0.771, leg, 'LowerTorso', side .. 'Hip', x, -0.2)
            limb(side .. 'LowerLeg', 1, 1.193, x, -1.551, leg, side .. 'UpperLeg', side .. 'Knee', 0, -0.401)
            limb(side .. 'Foot', 1, 0.3, x, -2.2, leg, side .. 'LowerLeg', side .. 'Ankle', 0, -0.547)
        end
        return model
    end
    part('Torso', Vector3.new(2, 2, 1), Vector3.new(0, 0, 0), 'torsoColor3')
    part('Head', Vector3.new(2, 1, 1), Vector3.new(0, 1.5, 0), 'headColor3')
    part('Right Arm', Vector3.new(1, 2, 1), Vector3.new(1.5, 0, 0), 'rightArmColor3')
    part('Left Arm', Vector3.new(1, 2, 1), Vector3.new(-1.5, 0, 0), 'leftArmColor3')
    part('Right Leg', Vector3.new(1, 2, 1), Vector3.new(0.5, -2, 0), 'rightLegColor3')
    part('Left Leg', Vector3.new(1, 2, 1), Vector3.new(-0.5, -2, 0), 'leftLegColor3')
    local UP = { -1, 0, 0, 0, 0, 1, 0, 1, 0 }
    local R = { 0, 0, 1, 0, 1, 0, -1, 0, 0 }
    local L = { 0, 0, -1, 0, 1, 0, 1, 0, 0 }
    joint('RootJoint', 'HumanoidRootPart', 'Torso', 0, 0, UP)
    joint('Neck', 'Torso', 'Head', 0, 1, UP)
    joint('Right Shoulder', 'Torso', 'Right Arm', 1, 0.5, R)
    joint('Left Shoulder', 'Torso', 'Left Arm', -1, 0.5, L)
    joint('Right Hip', 'Torso', 'Right Leg', 1, -1, R)
    joint('Left Hip', 'Torso', 'Left Leg', -1, -1, L)
    return model
end
function IM.CreateHumanoidModelFromUserId(self, userId)
    return buildRig(userId)
end
function IM.CreateHumanoidModelFromDescription(self, desc, rigType)
    return buildRig(desc.UserId, rigType)
end
IM.CreateHumanoidModelFromDescriptionAsync = IM.CreateHumanoidModelFromDescription
IM.CreateHumanoidModelFromUserIdAsync = IM.CreateHumanoidModelFromUserId
IM.GetHumanoidDescriptionFromUserIdAsync = IM.GetHumanoidDescriptionFromUserId
function IM.GetCharacterAppearanceAsync(self, userId)
    local colors = bodyColors(userId)
    local model = Instance.new('Model')
    local body = Instance.new('BodyColors', model)
    for key, hex in pairs(colors) do
        body[key:sub(1, 1):upper() .. key:sub(2)] = Color3.fromHex(hex)
    end
    return model
end
function IM.GetHumanoidDescriptionFromOutfitId()
    error('Outfits are not supported here yet', 2)
end
math.pow = math.pow or function(a, b)
    return a ^ b
end
math.lerp = math.lerp or function(a, b, t)
    return a + (b - a) * t
end
function IM.GetUserThumbnailAsync(self, userId)
    return 'rbxthumb://type=AvatarHeadShot&id=' .. tostring(userId) .. '&w=100&h=100', true
end
function IM.FindService(self, name)
    return getService(self, name, false)
end
Instance = {
    new = function(cls, parent)
        local inst = call('new', { cls = tostring(cls), parent = parent })
        fireOn(parent, 'ChildAdded', inst)
        return inst
    end,
}
game = wrap(-1)
setmetatable(_G, {
    __index = function(_, k)
        if k == 'workspace' then
            return game:GetService('Workspace')
        end
    end,
})
function typeof(v)
    if type(v) == 'table' then
        local mt = getmetatable(v)
        if mt and mt.__type then
            return mt.__type
        end
    end
    return type(v)
end
-- Scripts distinguish a single Roblox value from an array of keyframe values.
local function scriptType(v)
    local mt = type(v) == 'table' and getmetatable(v)
    if type(mt) == 'table' and mt.__type then
        return 'userdata'
    end
    return type(v)
end

local modcache = {}
function require(m)
    local ref = type(m) == 'table' and rawget(m, '__ref')
    if not ref then
        error('require expects a ModuleScript', 2)
    end
    if modcache[ref] ~= nil then
        return modcache[ref].v
    end
    local src = m.Source
    if type(src) ~= 'string' then
        error('require: not a ModuleScript', 2)
    end
    local fn, err = __loadscript(m, src, tostring(m))
    if not fn then
        error(err, 2)
    end
    local res = fn()
    modcache[ref] = { v = res }
    return res
end

-- Luau string requires: require("./Sibling"), require("../Dir/Module"): relative to the parent of the requiring script
local function resolveRequire(scr, path)
    local node = scr.Parent
    for seg in path:gmatch('[^/]+') do
        if seg == '..' then
            node = node.Parent
        elseif seg ~= '.' then
            seg = seg:gsub('%.luau?$', '')
            local nxt = node and node:FindFirstChild(seg)
            if not nxt then
                error('Could not resolve require("' .. path .. '") from ' .. scr:GetFullName(), 3)
            end
            node = nxt
        end
    end
    if node and node.ClassName ~= 'ModuleScript' then
        node = node:FindFirstChild('init') or node
    end -- a folder: its init module
    return node
end
function __loadscript(scr, src, name) -- script/require come from the chunk's environment: no extra locals (Lua allows 200 per function)
    local fn, err = __load(src, '=' .. name)
    if not fn then
        return nil, err
    end
    debug.setupvalue(
        fn,
        1,
        setmetatable({ script = scr, type = scriptType, require = __mkrequire(scr) }, { __index = _G })
    )
    return fn
end
function __mkrequire(scr)
    return function(m)
        if type(m) == 'string' then
            m = resolveRequire(scr, m)
        end
        return require(m)
    end
end
local function fmt(...)
    local t, p = table.pack(...), {}
    for i = 1, t.n do
        p[i] = tostring(t[i])
    end
    return table.concat(p, '\t')
end
function print(...)
    logmsg('print', fmt(...))
end
function warn(...)
    logmsg('warn', fmt(...))
end

math.clamp = math.clamp or function(x, a, b)
    return math.max(a, math.min(b, x))
end
math.round = math.round or function(x)
    return x >= 0 and math.floor(x + 0.5) or math.ceil(x - 0.5)
end
math.sign = math.sign or function(x)
    return x > 0 and 1 or (x < 0 and -1 or 0)
end
table.find = table.find or function(t, v, init)
    for i = init or 1, #t do
        if t[i] == v then
            return i
        end
    end
end
table.clear = table.clear or function(t)
    for k in pairs(t) do
        t[k] = nil
    end
end
table.create = table.create
    or function(n, v)
        local t = {}
        if v ~= nil then
            for i = 1, n do
                t[i] = v
            end
        end
        return t
    end
table.freeze = table.freeze or function(t)
    return t
end -- not enforced here
table.isfrozen = table.isfrozen or function()
    return false
end
table.getn = table.getn or function(t)
    return #t
end
table.clone = table.clone
    or function(t)
        local r = {}
        for k, v in pairs(t) do
            r[k] = v
        end
        return setmetatable(r, getmetatable(t))
    end
string.split = string.split
    or function(s, sep)
        sep = sep or ','
        local out, i = {}, 1
        if sep == '' then
            for c in s:gmatch('.') do
                out[#out + 1] = c
            end
            return out
        end
        while true do
            local a, b = s:find(sep, i, true)
            if not a then
                out[#out + 1] = s:sub(i)
                break
            end
            out[#out + 1] = s:sub(i, a - 1)
            i = b + 1
        end
        return out
    end

-- ---------- services ----------
local Sel = { SelectionChanged = Signal() }
function Sel:Get()
    return call('selget')
end
function Sel:Set(t)
    if call('selset', { list = t }) then
        self.SelectionChanged:Fire()
    end
end
function Sel:Add(t)
    local cur = call('selget')
    for _, x in ipairs(t) do
        cur[#cur + 1] = x
    end
    call('selset', { list = cur })
end
function Sel:Remove(t)
    local drop, keep = {}, {}
    for _, x in ipairs(t) do
        drop[x] = true
    end
    for _, x in ipairs(call('selget')) do
        if not drop[x] then
            keep[#keep + 1] = x
        end
    end
    call('selset', { list = keep })
end
services.Selection = Sel
function __selection_changed()
    Sel.SelectionChanged:Fire()
end

local warned = {}
local function once(key, text)
    if not warned[key] then
        warned[key] = true
        logmsg('warn', text)
    end
end
services.ChangeHistoryService = {
    OnUndo = Signal(),
    OnRedo = Signal(), -- never fired: there is no undo history here
    SetWaypoint = function() end,
    TryBeginRecording = function(_, name)
        return name
    end,
    FinishRecording = function() end,
    ResetWaypoints = function() end,
    GetCanUndo = function()
        return false
    end,
    GetCanRedo = function()
        return false
    end,
    Undo = function()
        once('undo', 'ChangeHistoryService:Undo is not supported in RbxStudio')
    end,
    Redo = function()
        once('redo', 'ChangeHistoryService:Redo is not supported in RbxStudio')
    end,
}
local RS = { Heartbeat = Signal(), RenderStepped = Signal(), Stepped = Signal() }
local function hbwatch()
    call('tick', { on = #RS.Heartbeat.h + #RS.RenderStepped.h + #RS.Stepped.h > 0 })
end
for _, s in ipairs({ RS.Heartbeat, RS.RenderStepped, RS.Stepped }) do
    s.onconnect, s.ondisconnect = hbwatch, hbwatch
end
function RS:IsEdit()
    return true
end
function RS:IsRunning()
    return false
end
function RS:IsRunMode()
    return false
end
function RS:IsStudio()
    return true
end
-- getfenv/setfenv: Lua 5.1/Luau functions that Lua 5.3 (fengari) lacks (scripts failed with: attempt to call a nil value (global 'getfenv')).
-- 5.3 has no per-function environments, only the _ENV upvalue, so both work through it. getfenv() / getfenv(1) is the
-- environment of the CALLER, getfenv(0) the global one, getfenv(fn) the one of the function fn.
function getfenv(f)
    local fn = f
    if f == nil then
        f = 1
    end
    if type(f) == 'number' then
        if f == 0 then -- the thread's environment: that of the innermost script whose main chunk is running
            for level = 2, 200 do
                local info = debug.getinfo(level, 'Sf')
                if not info then
                    break
                end
                if info.what == 'main' then
                    local env = getfenv(info.func)
                    if env ~= _G then
                        return env
                    end
                end
            end
            f = 1 -- in a callback there is no main chunk: use the caller's
        end
        local info = debug.getinfo(f + 1, 'f')
        fn = info and info.func
    end
    if type(fn) == 'function' then
        local i = 1
        while true do
            local name, val = debug.getupvalue(fn, i)
            if not name then
                break
            end
            if name == '_ENV' then
                return val
            end
            i = i + 1
        end
    end
    return _G
end
function setfenv(f, env)
    local fn = f
    if type(f) == 'number' then
        local info = debug.getinfo(f + 1, 'f')
        fn = info and info.func
    end
    if type(fn) == 'function' and type(env) == 'table' then
        local i = 1
        while true do
            local name = debug.getupvalue(fn, i)
            if not name then
                break
            end
            if name == '_ENV' then
                debug.upvaluejoin(fn, i, function()
                    return env
                end, 1)
                break
            end
            i = i + 1
        end
    end
    return fn
end

local rsBinds = {}
-- RunService:BindToRenderStep(name, priority, fn): fn(dt) every frame (priority is ignored); Moon Animator calls it
function RS:BindToRenderStep(name, priority, fn)
    local old = rsBinds[name]
    if old then
        old:Disconnect()
    end
    rsBinds[name] = RS.RenderStepped:Connect(fn)
end
function RS:UnbindFromRenderStep(name)
    local c = rsBinds[name]
    if c then
        c:Disconnect()
        rsBinds[name] = nil
    end
end
services.RunService = RS
function __heartbeat(dt)
    RS.Stepped:Fire(os.clock(), dt)
    RS.RenderStepped:Fire(dt)
    RS.Heartbeat:Fire(dt)
end
local UIS = {
    InputBegan = Signal(),
    InputChanged = Signal(),
    InputEnded = Signal(),
    WindowFocused = Signal(),
    WindowFocusReleased = Signal(),
    TextBoxFocused = Signal(),
    TextBoxFocusReleased = Signal(),
    KeyboardEnabled = true,
    MouseEnabled = true,
    TouchEnabled = false,
    MouseIconEnabled = true,
    ModalEnabled = false,
}
UIS.MouseBehavior = Enum.MouseBehavior.Default
local uisSignals = {
    UIS.InputBegan,
    UIS.InputChanged,
    UIS.InputEnded,
    UIS.WindowFocused,
    UIS.WindowFocusReleased,
    UIS.TextBoxFocused,
    UIS.TextBoxFocusReleased,
}
local function uiswatch()
    local n = 0
    for _, s in ipairs(uisSignals) do
        n = n + #s.h
    end
    call('uis', { on = n > 0 })
end
for _, s in ipairs(uisSignals) do
    s.onconnect, s.ondisconnect = uiswatch, uiswatch
end
function UIS:GetMouseLocation()
    return call('mouse')
end
function UIS:IsKeyDown(k)
    return call('iskey', { n = k.Name })
end
function UIS:IsMouseButtonPressed()
    return call('iskey', { n = 'MouseButton1' })
end
function UIS:GetFocusedTextBox()
    return call('focusedtb')
end
function UIS:GetMouseDelta()
    return Vector2.new(0, 0)
end
function UIS:GetMouseButtonsPressed()
    return {}
end
function UIS:GetKeysPressed()
    local r = {}
    for _, n in ipairs(call('keys')) do
        r[#r + 1] = {
            KeyCode = Enum.KeyCode[n],
            UserInputType = Enum.UserInputType.Keyboard,
            UserInputState = Enum.UserInputState.Begin,
        }
    end
    return r
end
function __uis(name, input)
    if name == 'WindowFocused' or name == 'WindowFocusReleased' then
        UIS[name]:Fire()
    elseif name == 'TextBoxFocused' or name == 'TextBoxFocusReleased' then
        UIS[name]:Fire(revive(input, true))
    else
        UIS[name]:Fire(revive(input, true), false)
    end
end
services.UserInputService = UIS
local Theme = { Name = 'Dark' }
function Theme:GetColor()
    return Color3.fromRGB(46, 46, 46)
end
local SS = {
    ActiveScript = nil,
    Theme = Theme,
    UseLocalSpace = false,
    GridSize = 1,
    RotateIncrement = 15,
    ShowConstraintDetails = false,
    StudioLocaleId = 'en-us',
    ThemeChanged = Signal(),
}
function SS:GetUserId()
    return 0
end -- the account id is deliberately not exposed to plugins
function SS:GetClassIcon(cls)
    return { Image = '', ImageRectOffset = Vector2.new(0, 0), ImageRectSize = Vector2.new(16, 16) }
end
services.StudioService = SS
function settings()
    return { Studio = { Theme = Theme, ThemeChanged = SS.ThemeChanged } }
end
_G.unpack = _G.unpack or table.unpack -- Luau still has the global unpack
function newproxy(addmeta)
    return setmetatable({}, addmeta and {} or nil)
end -- a unique token (a table here, not userdata)
-- bit32 (Luau library) over 32-bit unsigned values
local function toi(n)
    n = math.floor(n) % 4294967296
    if n >= 2147483648 then
        n = n - 4294967296
    end
    return math.tointeger(n) or n
end
local function tou(n)
    if n < 0 then
        n = n + 4294967296
    end
    return n
end
bit32 = {}
function bit32.band(...)
    local r = -1
    for _, v in ipairs({ ... }) do
        r = r & toi(v)
    end
    return tou(r)
end
function bit32.bor(...)
    local r = 0
    for _, v in ipairs({ ... }) do
        r = r | toi(v)
    end
    return tou(r)
end
function bit32.bxor(...)
    local r = 0
    for _, v in ipairs({ ... }) do
        r = r ~ toi(v)
    end
    return tou(r)
end
function bit32.bnot(a)
    return tou(~toi(a))
end
function bit32.btest(...)
    return bit32.band(...) ~= 0
end
function bit32.rshift(a, n)
    if n < 0 then
        return bit32.lshift(a, -n)
    end
    if n >= 32 then
        return 0
    end
    return math.floor(tou(toi(a)) / 2 ^ n)
end
function bit32.lshift(a, n)
    if n < 0 then
        return bit32.rshift(a, -n)
    end
    if n >= 32 then
        return 0
    end
    return math.floor(tou(toi(a)) * 2 ^ n % 4294967296)
end
function bit32.arshift(a, n)
    local x = toi(a)
    if n < 0 then
        return bit32.lshift(a, -n)
    end
    if n >= 32 then
        return x < 0 and 4294967295 or 0
    end
    return tou(math.floor(x / 2 ^ n))
end
function bit32.lrotate(a, n)
    n = n % 32
    return bit32.bor(bit32.lshift(a, n), bit32.rshift(a, 32 - n))
end
function bit32.rrotate(a, n)
    return bit32.lrotate(a, -n)
end
function bit32.extract(n, f, w)
    w = w or 1
    return bit32.band(bit32.rshift(n, f), 2 ^ w - 1)
end
function bit32.replace(n, v, f, w)
    w = w or 1
    local mask = 2 ^ w - 1
    return bit32.bor(bit32.band(n, bit32.bnot(bit32.lshift(mask, f))), bit32.lshift(bit32.band(v, mask), f))
end
function bit32.countlz(a)
    a = tou(toi(a)) + 0.0
    if a == 0 then
        return 32
    end
    local n = 0
    while a < 2147483648 do
        a = a * 2
        n = n + 1
    end
    return n
end
function bit32.countrz(a)
    a = tou(toi(a)) + 0.0
    if a == 0 then
        return 32
    end
    local n = 0
    while a % 2 == 0 do
        a = a / 2
        n = n + 1
    end
    return n
end
-- small services that are harmless to emulate
local function noopService()
    return setmetatable({}, {
        __index = function()
            return function() end
        end,
    })
end
services.RbxAnalyticsService = noopService() -- analytics are dropped
services.AnalyticsService = noopService()
-- Cloud services: present so that plugins can start; calls that need Roblox servers fail with a clear message
local function cloudOnly(what)
    return function()
        error(what .. ' is not supported here (needs Roblox servers)', 2)
    end
end
services.InsertService = {
    LoadAsset = function(_, id)
        if type(id) == 'number' and id % 1 == 0 then
            id = string.format('%.0f', id)
        end
        return call('animation', { id = id })
    end,
    LoadAssetVersion = cloudOnly('InsertService:LoadAssetVersion'),
}
services.AssetService = { CreatePlaceAsync = cloudOnly('AssetService:CreatePlaceAsync') }
services.MarketplaceService = {
    GetProductInfo = cloudOnly('MarketplaceService:GetProductInfo'),
    UserOwnsGamePassAsync = function()
        return false
    end,
    PlayerOwnsAsset = function()
        return false
    end,
    PromptPurchase = function() end,
    PromptGamePassPurchase = function() end,
}
services.KeyframeSequenceProvider = {
    RegisterKeyframeSequence = cloudOnly('RegisterKeyframeSequence'),
    RegisterActiveKeyframeSequence = cloudOnly('RegisterActiveKeyframeSequence'),
    GetKeyframeSequenceAsync = function(_, url)
        local model = services.InsertService:LoadAsset(tostring(url):match('%d+'))
        local seq = model:FindFirstChildWhichIsA('KeyframeSequence', true)
        if seq then
            seq.Parent = nil
        end
        model:Destroy()
        if not seq then
            error('No KeyframeSequence found', 2)
        end
        return seq
    end,
}
services.TestService = noopService()
services.ContentProvider = {
    PreloadAsync = function(_, _, cb)
        if cb then
            cb()
        end
    end,
}
services.Debris = {
    AddItem = function(_, item, t)
        task.delay(t or 10, function()
            pcall(function()
                item:Destroy()
            end)
        end)
    end,
}
services.TextService = {
    GetTextSize = function(_, text, size) -- an estimate: no font metrics here
        return Vector2.new(#tostring(text) * (size or 14) * 0.5, size or 14)
    end,
}
services.GuiService = {
    GetGuiInset = function()
        return Vector2.new(0, 36), Vector2.new(0, 0)
    end,
    IsTenFootInterface = function()
        return false
    end,
    GetScreenResolution = function()
        return call('mouse') and Vector2.new(1280, 720)
    end,
    SelectedObject = nil,
}
local tags = {}
services.CollectionService = {
    AddTag = function(_, inst, tag)
        once('tags', 'CollectionService tags are kept only while the plugin runs and are not saved in the place')
        tags[tag] = tags[tag] or {}
        tags[tag][inst] = true
    end,
    RemoveTag = function(_, inst, tag)
        if tags[tag] then
            tags[tag][inst] = nil
        end
    end,
    HasTag = function(_, inst, tag)
        return tags[tag] ~= nil and tags[tag][inst] == true
    end,
    GetTagged = function(_, tag)
        local r = {}
        for i in pairs(tags[tag] or {}) do
            r[#r + 1] = i
        end
        return r
    end,
    GetTags = function(_, inst)
        local r = {}
        for t, set in pairs(tags) do
            if set[inst] then
                r[#r + 1] = t
            end
        end
        return r
    end,
}
do -- TweenService
    local ease = {}
    ease.Linear = function(t)
        return t
    end
    ease.Sine = function(t)
        return 1 - math.cos(t * math.pi / 2)
    end
    ease.Quad = function(t)
        return t ^ 2
    end
    ease.Cubic = function(t)
        return t ^ 3
    end
    ease.Quart = function(t)
        return t ^ 4
    end
    ease.Quint = function(t)
        return t ^ 5
    end
    ease.Exponential = function(t)
        return t == 0 and 0 or 2 ^ (10 * (t - 1))
    end
    ease.Circular = function(t)
        return 1 - math.sqrt(1 - t * t)
    end
    ease.Back = function(t)
        return t * t * (2.70158 * t - 1.70158)
    end
    ease.Elastic = function(t)
        if t == 0 or t == 1 then
            return t
        end
        return -(2 ^ (10 * (t - 1))) * math.sin((t - 1.075) * 2 * math.pi / 0.3)
    end
    local function bounceOut(t)
        if t < 1 / 2.75 then
            return 7.5625 * t * t
        elseif t < 2 / 2.75 then
            t = t - 1.5 / 2.75
            return 7.5625 * t * t + 0.75
        elseif t < 2.5 / 2.75 then
            t = t - 2.25 / 2.75
            return 7.5625 * t * t + 0.9375
        end
        t = t - 2.625 / 2.75
        return 7.5625 * t * t + 0.984375
    end
    ease.Bounce = function(t)
        return 1 - bounceOut(1 - t)
    end
    local function value(alpha, style, dir)
        local f = ease[style and style.Name or 'Quad'] or ease.Quad
        local d = dir and dir.Name or 'Out'
        alpha = math.max(0, math.min(1, alpha))
        if d == 'In' then
            return f(alpha)
        elseif d == 'Out' then
            return 1 - f(1 - alpha)
        elseif alpha < 0.5 then
            return f(alpha * 2) / 2
        end
        return 1 - f(2 - alpha * 2) / 2
    end
    local function mix(a, b, t)
        local ty = typeof(a)
        if ty == 'number' then
            return a + (b - a) * t
        elseif ty == 'boolean' then
            if t < 1 then
                return a
            end
            return b
        elseif ty == 'CFrame' then
            return a:Lerp(b, t)
        elseif ty == 'Color3' then
            return Color3.new(mix(a.R, b.R, t), mix(a.G, b.G, t), mix(a.B, b.B, t))
        elseif ty == 'UDim' then
            return UDim.new(mix(a.Scale, b.Scale, t), mix(a.Offset, b.Offset, t))
        elseif ty == 'UDim2' then
            return UDim2.new(
                mix(a.X.Scale, b.X.Scale, t),
                mix(a.X.Offset, b.X.Offset, t),
                mix(a.Y.Scale, b.Y.Scale, t),
                mix(a.Y.Offset, b.Y.Offset, t)
            )
        end
        return a + (b - a) * t
    end
    local TweenService = {
        GetValue = function(_, alpha, style, dir)
            return value(alpha, style, dir)
        end,
    }
    function TweenService:Create(inst, info, goal)
        local tween =
            { Instance = inst, TweenInfo = info, Completed = Signal(), PlaybackState = Enum.PlaybackState.Begin }
        local run, elapsed, start = 0, 0, nil
        local function finish(state)
            tween.PlaybackState = state
            tween.Completed:Fire(state)
        end
        function tween:Play()
            if self.PlaybackState ~= Enum.PlaybackState.Paused then
                start, elapsed = {}, 0
                for k in pairs(goal) do
                    start[k] = inst[k]
                end
            end
            run = run + 1
            local mine = run
            self.PlaybackState = Enum.PlaybackState.Playing
            spawnco(function()
                local one = info.Time * (info.Reverses and 2 or 1) + info.DelayTime
                local total = info.RepeatCount < 0 and math.huge or one * (info.RepeatCount + 1)
                while elapsed < total do
                    task.wait(0.03)
                    if mine ~= run then
                        return
                    end
                    elapsed = math.min(total, elapsed + 0.03)
                    local t = one > 0 and elapsed % one or 0
                    if t == 0 and elapsed > 0 then
                        t = one
                    end
                    t = t - info.DelayTime
                    if t >= 0 then
                        local a = info.Time > 0 and t / info.Time or 1
                        if a > 1 then
                            a = info.Reverses and 2 - a or 1
                        end
                        a = value(a, info.EasingStyle, info.EasingDirection)
                        for k, v in pairs(goal) do
                            inst[k] = mix(start[k], v, a)
                        end
                    end
                end
                finish(Enum.PlaybackState.Completed)
            end)
        end
        function tween:Pause()
            if self.PlaybackState == Enum.PlaybackState.Playing then
                run = run + 1
                self.PlaybackState = Enum.PlaybackState.Paused
            end
        end
        function tween:Cancel()
            run = run + 1
            finish(Enum.PlaybackState.Cancelled)
        end
        return tween
    end
    services.TweenService = TweenService
end
local function noHttp()
    error('HttpService requests are not supported in RbxStudio plugins', 2)
end
services.HttpService = {
    JSONEncode = function(_, v)
        local o = {}
        encode(v, o)
        return table.concat(o)
    end,
    JSONDecode = function(_, s)
        return call('json', s)
    end,
    GenerateGUID = function(_, wrapb)
        local g = string.gsub('xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx', '[xy]', function(c)
            local v = c == 'x' and math.random(0, 15) or math.random(8, 11)
            return string.format('%x', v)
        end)
        if wrapb == false then
            return g
        end
        return '{' .. g .. '}'
    end,
    UrlEncode = function(_, s)
        return (s:gsub('[^%w%-_%.~]', function(c)
            return string.format('%%%02X', c:byte())
        end))
    end,
    GetAsync = noHttp,
    PostAsync = noHttp,
    RequestAsync = noHttp,
}

-- ---------- the plugin object ----------
local btnsig = {}
local function makeButton(bid)
    local state = { Enabled = true, Active = false, ClickableWhenViewportHidden = true }
    local click = Signal()
    btnsig[bid] = click
    local methods = {
        SetActive = function(_, v)
            state.Active = v and true or false
            call('btn', { id = bid, active = state.Active })
        end,
    }
    return setmetatable({}, {
        __type = 'PluginToolbarButton',
        __index = function(_, k)
            if k == 'Click' then
                return click
            end
            return methods[k] or state[k]
        end,
        __newindex = function(_, k, v)
            state[k] = v
            if k == 'Enabled' then
                call('btn', { id = bid, enabled = v and true or false })
            end
        end,
    })
end
function __btn_click(bid)
    local s = btnsig[bid]
    if s then
        s:Fire()
    end
end
function __ev(ref, name, args)
    local s = sigs[ref]
    local g = s and s[name]
    if g then
        g:Fire(unpack(revive(args, true)))
    end
end
local pluginRoot = Instance.new('Plugin')
plugin = setmetatable({ Name = PLUGIN_NAME, __ref = pluginRoot.__ref, Unloading = Signal(), Deactivation = Signal() }, {
    __type = 'Instance',
    __enc = IMT.__enc,
    __index = function(_, k)
        return function()
            error('plugin:' .. tostring(k) .. ' is not supported in RbxStudio yet', 2)
        end
    end,
})
proxies[pluginRoot.__ref] = plugin
function plugin:CreateToolbar(name)
    local tid = call('toolbar', { name = tostring(name) })
    local tb = {}
    function tb:CreateButton(id, tip, icon, text)
        local bid = call(
            'button',
            {
                tb = tid,
                id = tostring(id),
                tip = tostring(tip or ''),
                icon = tostring(icon or ''),
                text = tostring(text or ''),
            }
        )
        return makeButton(bid)
    end
    return setmetatable(tb, { __type = 'PluginToolbar' })
end
function plugin:CreateDockWidgetPluginGui(id, info)
    return call('widget', { id = tostring(id), info = info })
end
plugin.CreateDockWidgetPluginGuiAsync = plugin.CreateDockWidgetPluginGui -- the newer name of the same call
function plugin:CreatePluginAction()
    return { Triggered = Signal() }
end
function plugin:GetSetting(k)
    return call('getsetting', { k = tostring(k) })
end
function plugin:SetSetting(k, v)
    call('setsetting', { k = tostring(k), v = v })
end
local active, mouse = false, nil
function plugin:Activate(exclusive)
    active = true
    call('activate', { exclusive = exclusive })
end
function plugin:Deactivate()
    if active then
        active = false
        call('activate', { exclusive = false })
        self.Deactivation:Fire()
    end
end
function plugin:IsActivated()
    return active
end
function plugin:PromptForExistingAssetId(kind)
    if tostring(kind) ~= 'Animation' then
        error('Expected Animation', 2)
    end
    return call('animationid')
end
function plugin:GetMouse()
    if not mouse then
        mouse = {
            X = 0,
            Y = 0,
            Move = Signal(),
            Button1Down = Signal(),
            Button1Up = Signal(),
            Button2Down = Signal(),
            Button2Up = Signal(),
        }
        setmetatable(mouse, {
            __index = function(t, k)
                if k == 'UnitRay' or k == 'Hit' or k == 'Target' then
                    local ray = workspace.CurrentCamera:ScreenPointToRay(t.X, t.Y)
                    if k == 'UnitRay' then
                        return ray
                    end
                    local hit = workspace:Raycast(
                        ray.Origin,
                        ray.Direction * 1000,
                        { FilterDescendantsInstances = { rawget(t, 'TargetFilter') } }
                    )
                    if k == 'Target' then
                        return hit and hit.Instance
                    end
                    return CFrame.new(hit and hit.Position or ray.Origin + ray.Direction * 1000)
                end
                local s = Signal()
                rawset(t, k, s)
                return s
            end,
        })
        call('watchmouse')
    end
    return mouse
end
function __mouse(x, y, event)
    mouse.X, mouse.Y = x, y
    if event then
        mouse[event]:Fire()
    end
end
function __unload()
    plugin.Unloading:Fire()
end
function __run_main(ref)
    local scr = wrap(ref)
    local fn, err = __loadscript(scr, tostring(scr.Source), tostring(scr))
    if not fn then
        logmsg('error', err)
        return
    end
    spawnco(fn)
end
`;

    // ---------- the host: starting / stopping plugins, the JS side of the bridge ----------
    const RUN = new Map(); // plugin id -> P
    let hbRaf = 0,
        hbLast = 0,
        lastSel = '',
        lastPlace = null,
        pollTimer = null,
        pollN = 0;
    const SETTINGS_KEY = 'rsw_plugin_settings:';

    function loadFengari() {
        return typeof ensureFengariLoaded === 'function' ? ensureFengariLoaded() : Promise.resolve(!!window.fengari);
    }
    function callLua(P, fname, ...args) {
        if (!P.L || P.stopped) return;
        const { lua } = window.fengari,
            L = P.L;
        lua.lua_getglobal(L, fname);
        for (const a of args) pushJsAsLua(L, a, true);
        if (lua.lua_pcall(L, args.length, 0, 0) !== lua.LUA_OK) {
            let msg = 'error';
            try {
                msg = lua.lua_tojsstring(L, -1);
            } catch (e) {
                /* keep */
            }
            lua.lua_pop(L, 1);
            logOut('error', msg, P);
        }
    }
    function fireEv(P, ref, name, args) {
        callLua(P, '__ev', ref, name, args || []);
    }
    function firePropChanged(P, ref, prop) {
        fireEv(P, ref, 'prop:' + prop, []);
        fireEv(P, ref, 'Changed', [prop]);
    }

    function selectionSet(refs) {
        refs = refs.filter(r => typeof r === 'number' && r >= 0 && sceneHas(r));
        if (!refs.length) {
            deselect();
            return;
        }
        selectedRefs = new Set(refs);
        selectedRef = refs[refs.length - 1];
        selAnchorRef = selectedRef;
        try {
            revealRefs(refs, selectedRef);
        } catch (e) {
            /* tree not ready */
        }
        highlightSelected(selectedRef);
        renderTree();
        updateInventoryCount();
        api('GET', '/api/instance/' + selectedRef).then(pr => {
            if (pr && pr.ok) renderProps(pr);
        });
    }
    const selSig = () => (typeof selectedRefs === 'undefined' ? '' : [...selectedRefs].sort((a, b) => a - b).join(','));

    function getSetting(P, k) {
        try {
            const all = JSON.parse(localStorage.getItem(SETTINGS_KEY + P.id) || '{}');
            return all[k];
        } catch (e) {
            return undefined;
        }
    }
    function setSetting(P, k, v) {
        try {
            const all = JSON.parse(localStorage.getItem(SETTINGS_KEY + P.id) || '{}');
            if (v === undefined || v === null) delete all[k];
            else all[k] = v;
            localStorage.setItem(SETTINGS_KEY + P.id, JSON.stringify(all));
        } catch (e) {
            /* storage unavailable: the setting just does not persist */
        }
    }

    function addToolbarButton(P, a) {
        const tb = P.toolbars.get(a.tb);
        const bar = $('toolbar-top'),
            end = $('rsw-plg-end');
        if (!tb || !bar) throw new Error('Toolbar not found');
        if (!tb.sep) {
            tb.sep = document.createElement('div');
            tb.sep.className = 'sep';
            bar.insertBefore(tb.sep, end);
            P.els.push(tb.sep);
        }
        const id = P.nextBtn++;
        const b = document.createElement('button');
        b.className = 'rsw-plg-btn m-keep';
        // the button's icon (rbxassetid://...), loaded through the same proxy as other plugin pictures
        const picture = /(?:id=|rbxassetid:\/\/|^)(\d{3,})/.exec(String(a.icon || ''));
        // a button without its own text is named by the first lines of its tooltip ("Easy / Weld / ----")
        b.textContent =
            a.text ||
            String(a.tip || '')
                .split(/\n-{3,}/)[0]
                .replace(/\s+/g, ' ')
                .trim() ||
            a.id;
        b.title = tb.name + ': ' + (a.tip || a.text || a.id);
        if (picture) {
            const img = document.createElement('img');
            img.alt = '';
            img.src = '/api/asset-proxy?id=' + picture[1];
            img.style.cssText =
                'width:20px;height:20px;object-fit:contain;margin-right:6px;vertical-align:middle;flex:none';
            img.onerror = () => {
                img.remove();
                console.warn('[plugins] icon not loaded: ' + picture[1]);
            };
            b.prepend(img);
        }
        b.onclick = () => callLua(P, '__btn_click', id);
        bar.insertBefore(b, end);
        P.els.push(b);
        P.buttons.set(id, b);
        return id;
    }

    // UserInputService: window-level pointer/keyboard listeners, attached once and only while a plugin listens
    const KEYS = new Set();
    const DIGITS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    let lastMouse = { x: 0, y: 0 },
        uisOn = false;
    function keyName(e) {
        const c = e.code || '';
        if (/^Key[A-Z]$/.test(c)) return c.slice(3);
        const digit = /^(Digit|Numpad)(\d)$/.exec(c);
        if (digit) return (digit[1] === 'Numpad' ? 'Keypad' : '') + DIGITS[digit[2]];
        const m = {
            Enter: 'Return',
            Equal: 'Equals',
            NumpadAdd: 'KeypadPlus',
            NumpadSubtract: 'KeypadMinus',
            NumpadEnter: 'KeypadEnter',
            NumpadDivide: 'KeypadDivide',
            ArrowLeft: 'Left',
            ArrowRight: 'Right',
            ArrowUp: 'Up',
            ArrowDown: 'Down',
            ShiftLeft: 'LeftShift',
            ShiftRight: 'RightShift',
            ControlLeft: 'LeftControl',
            ControlRight: 'RightControl',
            AltLeft: 'LeftAlt',
            AltRight: 'RightAlt',
        };
        return m[c] || c;
    }
    function uisFire(name, input) {
        for (const P of Array.from(RUN.values())) if (P.uis) callLua(P, '__uis', name, input);
    }
    function uisAttach() {
        if (uisOn) return;
        uisOn = true;
        const ptr = state => e => {
            lastMouse = guiPoint(e.clientX, e.clientY);
            const button = e.button === 2 ? 'Button2' : e.button === 1 ? 'Button3' : 'Button1';
            const mouseType = state === 'Change' ? 'MouseMovement' : 'Mouse' + button;
            if (state === 'Begin') KEYS.add(mouseType);
            else if (state === 'End') KEYS.delete(mouseType);
            const inside = inViewport(e);
            if (state !== 'End') hoverAdorn(e, inside);
            const event = state === 'Change' ? 'Move' : button + (state === 'Begin' ? 'Down' : 'Up');
            let capture = false;
            for (const P of RUN.values())
                if (P.mouse) {
                    callLua(P, '__mouse', lastMouse.x, lastMouse.y, inside ? event : null);
                    if (inside && P.exclusive && button === 'Button1' && state === 'Begin') capture = true;
                }
            if (capture) {
                e.stopImmediatePropagation();
                e.preventDefault();
            }
            uisFire(state === 'Begin' ? 'InputBegan' : state === 'End' ? 'InputEnded' : 'InputChanged', {
                UserInputType: en('UserInputType', mouseType),
                UserInputState: en('UserInputState', state),
                Position: { x: lastMouse.x, y: lastMouse.y, z: 0 },
            });
        };
        window.addEventListener('pointerdown', ptr('Begin'), true);
        window.addEventListener('pointerup', ptr('End'), true);
        window.addEventListener('pointercancel', ptr('End'), true);
        window.addEventListener('pointermove', ptr('Change'), true);
        const key = state => e => {
            const n = keyName(e);
            if (state === 'Begin') KEYS.add(n);
            else KEYS.delete(n);
            uisFire(state === 'Begin' ? 'InputBegan' : 'InputEnded', {
                UserInputType: en('UserInputType', 'Keyboard'),
                UserInputState: en('UserInputState', state),
                KeyCode: en('KeyCode', n),
            });
        };
        window.addEventListener(
            'keydown',
            e => {
                if (!e.repeat) key('Begin')(e);
            },
            true
        );
        window.addEventListener('keyup', key('End'), true);
        window.addEventListener('focus', () => uisFire('WindowFocused', null));
        window.addEventListener('blur', () => {
            KEYS.clear();
            uisFire('WindowFocusReleased', null);
        });
    }
    function hbLoop(ts) {
        hbRaf = 0;
        const dt = hbLast ? Math.min(0.1, (ts - hbLast) / 1000) : 0.016;
        hbLast = ts;
        let any = false;
        for (const P of RUN.values())
            if (P.hb) {
                any = true;
                callLua(P, '__heartbeat', dt);
            }
        if (any) hbRaf = requestAnimationFrame(hbLoop);
        else hbLast = 0;
    }

    // Both the plugin mouse and GUI coordinates are relative to the viewport.
    function cameraOp(a) {
        const r = $('viewport').getBoundingClientRect();
        if (a.m === 'w') {
            // WorldToViewportPoint
            camera.updateMatrixWorld();
            const v = new THREE.Vector3(a.v.x, a.v.y, a.v.z),
                ndc = v.clone().project(camera);
            const depth = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
            return {
                x: (ndc.x * 0.5 + 0.5) * r.width,
                y: (-ndc.y * 0.5 + 0.5) * r.height,
                z: depth,
                on: depth > 0 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1,
            };
        }
        const ray = cameraRaycaster(a.x, a.y, r).ray;
        return { o: ray.origin, d: ray.direction };
    }
    // workspace:Raycast over the meshes the editor draws (sceneObjs: ref -> mesh); the filter list and its descendants
    function raycastOp(a) {
        ensureScene();
        const dir = new THREE.Vector3(a.d.x, a.d.y, a.d.z),
            len = dir.length();
        if (!len) return null;
        dir.normalize();
        const rc = new THREE.Raycaster(new THREE.Vector3(a.o.x, a.o.y, a.o.z), dir, 0, len);
        const filt = new Set((a.f || []).map(refOf));
        const inFilter = ref => {
            for (let c = ref, g = 0; c !== undefined && c !== null && g < 200; c = SC.parent.get(c), g++)
                if (filt.has(c)) return true;
            return false;
        };
        const include = a.mode === 'Include' || a.mode === 'Whitelist';
        let nearest = null;
        if (include)
            for (const ref of filt) {
                const o = VS.get(ref);
                if (!o || !isA(o.cls, 'BasePart') || !o.props.CFrame || !o.props.Size) continue;
                const m = cfM4(o.props.CFrame),
                    s = o.props.Size;
                const half = new THREE.Vector3(s.x, s.y, s.z).multiplyScalar(0.5);
                const box = new THREE.Box3(half.clone().negate(), half);
                const pt = rc.ray.clone().applyMatrix4(m.clone().invert()).intersectBox(box, new THREE.Vector3());
                if (!pt) continue;
                const normal = new THREE.Vector3();
                for (const axis of ['x', 'y', 'z'])
                    if (Math.abs(Math.abs(pt[axis]) - half[axis]) < 1e-5) normal[axis] = Math.sign(pt[axis]);
                pt.applyMatrix4(m);
                const dist = pt.distanceTo(rc.ray.origin);
                if (dist <= len && (!nearest || dist < nearest.dist))
                    nearest = { inst: { '$ref': ref }, p: pt, n: normal.transformDirection(m), dist };
            }
        if (include && [...filt].every(isV)) return nearest;
        for (const h of rc.intersectObjects(Object.values(sceneObjs).filter(Boolean), true)) {
            let obj = h.object,
                ref;
            while (obj) {
                if (obj.userData && obj.userData.ref !== undefined) {
                    ref = Number(obj.userData.ref);
                    break;
                }
                obj = obj.parent;
            }
            if (ref === undefined || !SC.cls.has(ref)) continue;
            if (include ? !inFilter(ref) : filt.size && inFilter(ref)) continue;
            if (nearest && nearest.dist <= h.distance) return nearest;
            const n = h.face
                ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize()
                : dir.clone().negate();
            return {
                inst: { '$ref': ref },
                p: { x: h.point.x, y: h.point.y, z: h.point.z },
                n: { x: n.x, y: n.y, z: n.z },
                dist: h.distance,
            };
        }
        return nearest;
    }
    function bridgeOp(P, op, a) {
        switch (op) {
            case 'log':
                logOut(a.l, a.m, P);
                return;
            case 'pivot':
                return pivotLocal(a.ref, a.cf);
            case 'animationid': {
                const id = (window.prompt(T('animation_id', { name: P.name })) || '').trim();
                return /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : -1;
            }
            case 'animation': {
                if (!/^\d{1,16}$/.test(a.id)) throw new Error(T('animation_error'));
                const result = sj('POST', '/api/plugins_animation/' + a.id, {});
                if (!result.ok) {
                    say(result.error || T('animation_error'), 'err');
                    throw new Error(result.error || T('animation_error'));
                }
                const root = newVirtual('Model', P);
                loadItems(P, result.items, root);
                return { '$ref': root };
            }
            case 'watchmouse':
                P.mouse = true;
                uisAttach();
                return;
            case 'activate':
                P.exclusive = !!a.exclusive;
                return;
            case 'focus': {
                if (a.action === 'capture') renderNow();
                const el = GEL.get(a.ref);
                if (!el) return false;
                if (a.action === 'capture') el.focus();
                if (a.action === 'release') {
                    el._enter = !!a.enter;
                    el.blur();
                }
                return document.activeElement === el;
            }
            case 'rbxcolors':
                return { v: sj('GET', '/api/roblox/bodycolors?id=' + encodeURIComponent(a.id)) };
            case 'rbxuser': {
                const d = sj(
                    'GET',
                    a.id
                        ? '/api/roblox/username?id=' + encodeURIComponent(a.id)
                        : '/api/roblox/userid?username=' + encodeURIComponent(a.name)
                );
                // plugins hide the reason behind "User Not Found": keep it in the log
                if (!d || !d.ok) logOut('warn', 'Roblox user lookup failed: ' + ((d && (d.error || d.message)) || 'no answer'), P);
                return { v: d };
            }
            case 'sleep': {
                const start = performance.now();
                const wake = () => callLua(P, '__wake', a.id, (performance.now() - start) / 1000);
                // Finish deferred UI callbacks before the next click. Nested defers yield to the browser.
                if (a.deferred && !P.waking) {
                    queueMicrotask(() => {
                        P.waking = true;
                        try {
                            wake();
                        } finally {
                            P.waking = false;
                        }
                    });
                    return;
                }
                const h = setTimeout(
                    () => {
                        P.timers.delete(h);
                        wake();
                    },
                    Math.max(0, a.t) * 1000
                );
                P.timers.add(h);
                return;
            }
            case 'json':
                return a;
            case 'new': {
                const vr = newVirtual(String(a.cls), P);
                const moved = a.parent == null ? null : setParent(vr, refOf(a.parent), P);
                return { '$ref': moved ? moved[0][1] : vr };
            }
            case 'service': {
                if (a.n === 'CoreGui') return { '$ref': coreGuiOf(P) };
                for (const r of kidsOf(-1)) if (clsOf(r) === a.n) return { '$ref': r };
                return null;
            }
            case 'selget':
                return (typeof selectedRefs === 'undefined' ? [] : [...selectedRefs])
                    .filter(r => sceneHas(r))
                    .map(r => ({ '$ref': r }));
            case 'selset': {
                const before = selSig();
                selectionSet((a.list || []).map(refOf));
                lastSel = selSig();
                if (before === lastSel) return false;
                for (const other of RUN.values()) if (other !== P) callLua(other, '__selection_changed');
                return true;
            }
            case 'toolbar': {
                const id = P.nextTb++;
                P.toolbars.set(id, { name: a.name, sep: null });
                return id;
            }
            case 'button':
                return addToolbarButton(P, a);
            case 'btn': {
                const b = P.buttons.get(a.id);
                if (b) {
                    if (a.active !== undefined) b.classList.toggle('active', !!a.active);
                    if (a.enabled !== undefined) b.disabled = !a.enabled;
                }
                return;
            }
            case 'widget': {
                const vr = newVirtual('DockWidgetPluginGui', P);
                const o = VS.get(vr);
                o.name = a.id;
                o.info = a.info || {};
                o.props.Enabled = !!o.info.enabled;
                o.props.Title = a.id;
                makeWindow(vr);
                return { '$ref': vr };
            }
            case 'uis':
                P.uis = !!a.on;
                if (P.uis) uisAttach();
                return;
            case 'mouse':
                return { '$t': 'V2', x: lastMouse.x, y: lastMouse.y };
            case 'iskey':
                return KEYS.has(a.n);
            case 'keys':
                return Array.from(KEYS).filter(k => !k.startsWith('MouseButton'));
            case 'focusedtb': {
                const el = document.activeElement;
                return el && el._gui && el._ref !== undefined ? { '$ref': el._ref } : null;
            }
            case 'cam':
                return cameraOp(a);
            case 'raycast':
                return raycastOp(a);
            case 'tick':
                P.hb = !!a.on;
                if (P.hb && !hbRaf) hbRaf = requestAnimationFrame(hbLoop);
                return;
            case 'getsetting':
                return getSetting(P, a.k);
            case 'setsetting':
                setSetting(P, a.k, a.v);
                return;
            case 'attr': {
                const ref = refOf(a.ref);
                if (!isV(ref) && a.set && !P.warned.has('attr')) {
                    P.warned.add('attr');
                    logOut(
                        'warn',
                        'Attributes are kept only while the plugin runs; they are not saved in the place',
                        P
                    );
                }
                if (!P.attrs.has(ref)) P.attrs.set(ref, {});
                const m = P.attrs.get(ref);
                if (a.all) return m;
                if (a.set) {
                    if (a.v === undefined || a.v === null) delete m[a.n];
                    else m[a.n] = a.v;
                    return;
                }
                return m[a.n];
            }
        }
        throw new Error('Unknown bridge call ' + op);
    }

    // Use the Lua stack for frequent instance operations. Only compound values need JSON.
    function instanceOp(P, op, L) {
        const { lua } = window.fengari;
        const ref = lua.lua_tonumber(L, 2);
        function scalar(index) {
            switch (lua.lua_type(L, index)) {
                case lua.LUA_TSTRING:
                    return lua.lua_tojsstring(L, index);
                case lua.LUA_TBOOLEAN:
                    return lua.lua_toboolean(L, index);
                case lua.LUA_TNUMBER: {
                    const n = lua.lua_tonumber(L, index);
                    if (!Number.isFinite(n)) return null;
                    return Number.isInteger(n) ? n : Number(n.toPrecision(14)); // match the Lua encoder
                }
                default:
                    return undefined;
            }
        }
        switch (op) {
            case 'get':
                return getMember(P, ref, scalar(3));
            case 'set':
                return setProp(ref, scalar(3), scalar(4));
            case 'setjson':
                return setProp(ref, scalar(3), JSON.parse(scalar(4)));
            case 'color':
                return setProp(ref, scalar(3), col(scalar(4), scalar(5), scalar(6)));
            case 'udim2':
                return setProp(ref, scalar(3), ud2(scalar(4), scalar(5), scalar(6), scalar(7)));
            case 'setparent':
                return setParent(ref, scalar(3), P);
            case 'q':
                return query(ref, scalar(3), scalar(4), scalar(5));
            case 'debugid': {
                let length = 4;
                if (!lua.lua_isnoneornil(L, 3)) {
                    length = lua.lua_tonumber(L, 3);
                    if (lua.lua_type(L, 3) !== lua.LUA_TNUMBER || Number.isNaN(length))
                        throw new Error('GetDebugId expects a numeric scopeLength');
                }
                const id = getDebugId(ref);
                const scope = length > 0 && Number.isFinite(length) ? '5253570000'.slice(0, length) : '';
                return scope ? scope + '_' + id : id;
            }
            case 'destroy':
                return destroy(ref);
            case 'clone':
                return { '$ref': cloneTree(ref, P) };
        }
        throw new Error('Unknown instance call ' + op);
    }

    function loadItems(P, items, parent) {
        const map = new Map(items.map(it => [it.ref, newVirtual(it.cls, P)]));
        for (const it of items) {
            const ref = map.get(it.ref),
                o = VS.get(ref);
            attachVirtual(ref, map.get(it.parent) ?? parent);
            o.name = it.name;
            if (it.source !== undefined) o.props.Source = it.source;
            for (const [key, value] of Object.entries(it.props || {})) {
                if (isReference(it.cls, key)) o.props[key] = map.has(value) ? { '$ref': map.get(value) } : null;
                else o.props[key] = typed(value, key);
            }
        }
        return map;
    }

    // Some plugins use Lua 5.1 escapes. Leave comments, long strings and valid escape pairs intact.
    function fixPluginEscapes(source) {
        return splitLuaSegments(source)
            .map(({ text }) => {
                if (text[0] !== '"' && text[0] !== "'") return text;
                return text.replace(/\\([\s\S])/g, (pair, ch) => (/[abfnrtv\\"'\nxzu\d\r]/.test(ch) ? pair : ch));
            })
            .join('');
    }

    async function startPlugin(entry) {
        if (RUN.has(entry.id)) return true;
        const P = {
            id: entry.id,
            name: entry.name,
            L: null,
            stopped: false,
            timers: new Set(),
            toolbars: new Map(),
            buttons: new Map(),
            els: [],
            nextTb: 1,
            nextBtn: 1,
            hb: false,
            warned: new Set(),
            attrs: new Map(),
        };
        RUN.set(entry.id, P);
        try {
            const [loaded, src] = await Promise.all([
                loadFengari(),
                call('GET', '/api/plugins/' + encodeURIComponent(entry.id) + '/source'),
            ]);
            if (P.stopped) return false;
            if (!loaded) throw new Error(T('fengari'));
            if (!src.ok) throw new Error(src.error || T('err'));
            if (src.main === null || src.main === undefined) throw new Error(T('main_missing'));
            // the plugin's own scripts become plugin-local objects: script.Parent, require(script.Module), ...
            const map = loadItems(P, src.items);
            const { lua, lauxlib, lualib, to_luastring } = window.fengari;
            const L = lauxlib.luaL_newstate();
            lualib.luaL_openlibs(L);
            P.L = L;
            lua.lua_pushcfunction(L, L2 => {
                const op = lua.lua_tojsstring(L2, 1);
                try {
                    const native = lua.lua_type(L2, 2) === lua.LUA_TNUMBER;
                    const result = native
                        ? instanceOp(P, op, L2)
                        : bridgeOp(P, op, JSON.parse(lua.lua_tojsstring(L2, 2) ?? '{}'));
                    // A single instance needs only its id, not a Lua table with a single field.
                    if (native && result?.$ref !== undefined) {
                        pushJsAsLua(L2, result.$ref, true);
                        lua.lua_pushboolean(L2, true);
                        return 2;
                    }
                    pushJsAsLua(L2, result, true);
                    return 1;
                } catch (e) {
                    lua.lua_pushstring(L2, e.message || String(e));
                    return lua.lua_error(L2);
                }
            });
            lua.lua_setglobal(L, '__call');
            lua.lua_pushcfunction(L, L2 => {
                const code = lua.lua_tojsstring(L2, 1),
                    name = lua.lua_tojsstring(L2, 2);
                if (loadLuaChunk(L2, code, name) === lua.LUA_OK) return 1; // Luau syntax is converted like in Play mode
                if (lua.lua_tojsstring(L2, -1).includes('invalid escape sequence')) {
                    lua.lua_pop(L2, 1);
                    if (loadLuaChunk(L2, fixPluginEscapes(code), name) === lua.LUA_OK) return 1;
                }
                lua.lua_pushnil(L2);
                lua.lua_insert(L2, -2);
                return 2;
            });
            lua.lua_setglobal(L, '__load');
            lua.lua_pushstring(L, to_luastring(P.name));
            lua.lua_setglobal(L, '__PLUGIN_NAME');
            const buf = to_luastring(LUA_PRELUDE);
            let st = lauxlib.luaL_loadbuffer(L, buf, buf.length, to_luastring('=plugin-prelude'));
            if (st === lua.LUA_OK) st = lua.lua_pcall(L, 0, 0, 0);
            if (st !== lua.LUA_OK) throw new Error('prelude: ' + lua.lua_tojsstring(L, -1));
            if (src.truncated)
                logOut('warn', 'The plugin file has more objects than can be loaded; the rest are skipped', P);
            // like Studio: every Script that is not inside another script runs, each in its own thread
            for (const r of src.mains && src.mains.length ? src.mains : [src.main])
                callLua(P, '__run_main', map.get(r));
            ensurePoll();
            return true;
        } catch (e) {
            const msg = e && e.message ? e.message : String(e);
            say(T('start_fail', { name: entry.name, msg: msg }), 'err');
            logOut('error', msg, P);
            stopPlugin(entry.id);
            return false;
        }
    }
    function stopPlugin(id) {
        const P = RUN.get(id);
        if (!P) return;
        try {
            callLua(P, '__unload');
        } catch (e) {
            /* the plugin is going away anyway */
        }
        P.stopped = true;
        for (const h of P.timers) clearTimeout(h);
        P.els.forEach(e => e.remove());
        for (const [vr, o] of Array.from(VS))
            if (o.P === P) {
                vDestroyed(vr);
                VS.delete(vr);
            }
        RUN.delete(id);
        P.L = null;
        if (!RUN.size && pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
    }
    function ensurePoll() {
        if (pollTimer) return;
        lastSel = selSig();
        pollTimer = setInterval(async () => {
            if (!RUN.size) return;
            const s = selSig();
            if (s !== lastSel) {
                lastSel = s;
                for (const P of Array.from(RUN.values())) callLua(P, '__selection_changed');
            }
            if (++pollN % 5) return; // every ~2 s: was another place opened? then plugins restart on it
            try {
                const r = await (await fetch('/api/plugins_scene_version')).json();
                const id = r && r.v ? r.v[0] : null;
                if (id !== null) {
                    if (lastPlace !== null && id !== lastPlace) {
                        lastPlace = id;
                        restartAll();
                    } else lastPlace = id;
                }
            } catch (e) {
                /* offline: ignore */
            }
        }, 400);
    }
    async function restartAll() {
        const ids = Array.from(RUN.keys());
        ids.forEach(stopPlugin);
        clearScene();
        const r = await call('GET', '/api/plugins');
        for (const p of r.plugins || []) if (p.enabled && ids.includes(p.id)) await startPlugin(p);
    }

    // ---------- the manager ----------
    const EXAMPLE_NAME = 'Selection Info (example).lua';
    const EXAMPLE_LUA = [
        'local toolbar = plugin:CreateToolbar("Example")',
        'local button = toolbar:CreateButton("SelInfo", "Show the selection", "", "Selection")',
        'local info = DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Float, false, false, 260, 220, 200, 120)',
        'local widget = plugin:CreateDockWidgetPluginGui("SelInfoWidget", info)',
        'widget.Title = "Selection info"',
        'local Selection = game:GetService("Selection")',
        'local list = Instance.new("TextLabel")',
        'list.Size = UDim2.new(1, -16, 1, -64); list.Position = UDim2.new(0, 8, 0, 8)',
        'list.BackgroundTransparency = 1; list.TextWrapped = true; list.Text = ""',
        'list.TextXAlignment = Enum.TextXAlignment.Left; list.TextYAlignment = Enum.TextYAlignment.Top',
        'list.TextColor3 = Color3.new(1, 1, 1); list.Parent = widget',
        'local btn = Instance.new("TextButton")',
        'btn.Size = UDim2.new(1, -16, 0, 40); btn.Position = UDim2.new(0, 8, 1, -48)',
        'btn.Text = "Anchor selected parts"; btn.Parent = widget',
        'local function refresh()',
        '  local lines = {}',
        '  for _, o in ipairs(Selection:Get()) do lines[#lines + 1] = o.ClassName .. "  " .. o.Name end',
        '  list.Text = #lines > 0 and table.concat(lines, "\\n") or "Nothing selected"',
        'end',
        'Selection.SelectionChanged:Connect(refresh)',
        'btn.Activated:Connect(function()',
        '  for _, o in ipairs(Selection:Get()) do if o:IsA("BasePart") then o.Anchored = true end end',
        '  refresh()',
        'end)',
        'button.Click:Connect(function()',
        '  widget.Enabled = not widget.Enabled',
        '  button:SetActive(widget.Enabled)',
        '  refresh()',
        'end)',
        'print("Selection info plugin loaded")',
    ].join('\n');

    function b64(buf) {
        const u = new Uint8Array(buf);
        let s = '';
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        return btoa(s);
    }
    async function afterInstall(r, reopen) {
        if (!r.ok) {
            say(r.error || T('err'), 'err');
            return;
        }
        stopPlugin(r.plugin.id);
        say(T('installed', { name: r.plugin.name }));
        if (r.plugin.enabled) await startPlugin(r.plugin);
        if (reopen) openManager();
    }
    async function upload(name, buf) {
        await afterInstall(await call('POST', '/api/plugins/upload', { name: name, data: b64(buf) }), true);
    }
    // The Android WebView has no <input type=file> chooser: the app's own picker (the one used for .rbxl) copies the file
    // and calls window.onAndroidFileImported(path, err, shownName). We route that one call here while a plugin is awaited.
    function pickNative() {
        const cur = window.onAndroidFileImported;
        if (typeof cur === 'function' && !cur.__plg) {
            const wrapped = async function (path, err, shownName) {
                if (!window._pluginImportPending) return cur.apply(this, arguments);
                window._pluginImportPending = false;
                if (!path) {
                    say(err || T('err'), 'err');
                    return;
                }
                await afterInstall(
                    await call('POST', '/api/plugins/import_path', { path: path, name: shownName || '' }),
                    true
                );
            };
            wrapped.__plg = true;
            window.onAndroidFileImported = wrapped;
        }
        window._pluginImportPending = true;
        window.AndroidBridge.pickRbxlFile();
    }
    // Toolbox (cloud.js), category Plugin: «Install» downloads the asset and installs it as a plugin
    window.rswInstallPluginAsset = async function (assetId, name) {
        say('…');
        await afterInstall(await call('POST', '/api/plugins/install_asset', { assetId: assetId, name: name }), false);
    };
    function row(p) {
        return (
            '<div class="rsw-plg-row"><input type="checkbox" data-en="' +
            esc(p.id) +
            '"' +
            (p.enabled ? ' checked' : '') +
            ' style="width:auto" title="' +
            esc(T('on')) +
            '">' +
            '<span class="n" title="' +
            esc(p.id) +
            '">' +
            esc(p.name) +
            '</span>' +
            '<span style="opacity:.6;font-size:12px">' +
            p.kind +
            ' · ' +
            Math.max(1, Math.round(p.size / 1024)) +
            ' KB</span>' +
            '<button data-rl="' +
            esc(p.id) +
            '">' +
            T('reload') +
            '</button><button data-ex="' +
            esc(p.id) +
            '" title="' +
            esc(T('export')) +
            '">⬇</button><button data-rm="' +
            esc(p.id) +
            '">' +
            T('remove') +
            '</button></div>'
        );
    }
    // Export: in the app the native «Save as» window, in a browser — «Share» or a download
    async function exportPlugin(id) {
        const bridge = window.AndroidBridge && typeof window.AndroidBridge.exportRbxlFile === 'function';
        const r = await call('POST', '/api/plugins/' + encodeURIComponent(id) + '/export', { inline: !bridge });
        if (!r.ok) {
            say(r.error || T('err'), 'err');
            return;
        }
        if (bridge) {
            window.AndroidBridge.exportRbxlFile(r.path, r.name);
            return;
        }
        const bin = atob(r.b64),
            u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const blob = new Blob([u], { type: 'application/octet-stream' });
        const file = new File([blob], r.name, { type: 'application/octet-stream' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            try {
                await navigator.share({ files: [file], title: r.name });
                return;
            } catch (e) {
                if (e && e.name === 'AbortError') return;
            }
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = r.name;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            URL.revokeObjectURL(a.href);
            a.remove();
        }, 1000);
        say(T('exported', { name: r.name }));
    }
    async function openManager() {
        const r = await call('GET', '/api/plugins');
        const list = r.plugins || [];
        showModal(
            '<h3>' +
                T('h') +
                '</h3>' +
                '<div id="plg-list" style="max-height:50vh;overflow:auto">' +
                (list.length ? list.map(row).join('') : '<p style="opacity:.7">' + T('empty') + '</p>') +
                '</div>' +
                '<div class="modal-row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><button id="plg-add" style="background:#0a84ff">' +
                T('install') +
                '</button>' +
                '<button id="plg-ex">' +
                T('example') +
                '</button><button id="plg-x">' +
                T('close') +
                '</button></div>' +
                '<p style="opacity:.7;font-size:12px;margin:8px 0 0">' +
                T('hint') +
                '</p>'
        );
        $('plg-x').onclick = closeModal;
        $('plg-add').onclick = () => {
            if (window.AndroidBridge && typeof window.AndroidBridge.pickRbxlFile === 'function') {
                pickNative();
                return;
            }
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.style.display = 'none'; // like the other pickers: attached to the page, no extension filter (Android pickers grey out unknown ones such as .lua)
            document.body.appendChild(inp);
            inp.onchange = async () => {
                const f = inp.files && inp.files[0];
                inp.remove();
                if (f) await upload(f.name, await f.arrayBuffer());
            };
            inp.click();
        };
        $('plg-ex').onclick = () => upload(EXAMPLE_NAME, new TextEncoder().encode(EXAMPLE_LUA).buffer);
        const byId = id => list.find(p => p.id === id);
        $('plg-list').onclick = async e => {
            const t = (e.target.closest && e.target.closest('button')) || e.target; // emoji on buttons become <span class="ic">
            if (t.dataset.rl) {
                stopPlugin(t.dataset.rl);
                await startPlugin(byId(t.dataset.rl));
            } else if (t.dataset.ex) await exportPlugin(t.dataset.ex);
            else if (t.dataset.rm) {
                const p = byId(t.dataset.rm);
                if (!confirm(T('remove_q', { name: p.name }))) return;
                stopPlugin(p.id);
                await call('DELETE', '/api/plugins/' + encodeURIComponent(p.id));
                say(T('removed', { name: p.name }));
                openManager();
            }
        };
        $('plg-list').onchange = async e => {
            const id = e.target.dataset.en;
            if (!id) return;
            const rr = await call('POST', '/api/plugins/' + encodeURIComponent(id) + '/enabled', {
                enabled: e.target.checked,
            });
            if (!rr.ok) return;
            if (rr.plugin.enabled) await startPlugin(rr.plugin);
            else stopPlugin(id);
        };
    }

    // ---------- startup ----------
    async function init() {
        injectCss();
        const bar = $('toolbar-top');
        if (bar) {
            const b = document.createElement('button');
            b.textContent = '🧩';
            b.title = T('btn_title');
            b.className = 'm-keep';
            b.onclick = openManager;
            const anchor = bar.querySelector('#account-btn');
            if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling);
            else bar.appendChild(b);
            const end = document.createElement('span');
            end.id = 'rsw-plg-end';
            end.style.display = 'none';
            b.parentNode.insertBefore(end, b.nextSibling);
        }
        const r = await call('GET', '/api/plugins');
        const on = (r.plugins || []).filter(p => p.enabled);
        if (!on.length) return;
        // Plugins may use the viewport and workspace as soon as their main script starts.
        if (document.readyState !== 'complete' && !camera) {
            await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
        }
        while (!(await call('GET', '/api/plugins_scene_version')).v) {
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
        for (const p of on) await startPlugin(p);
    }
    init();
})();
