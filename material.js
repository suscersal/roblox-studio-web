/* Material Generator: a button in the top bar. Native Roblox Material Generator via Open Cloud
   Generative AI (material-generation/v2, API key first, then account cookie) with a local
   procedural fallback. Creates/updates a MaterialVariant under MaterialService and assigns
   it to the selected Part. The API key/cookie stay on the server; the server side is the
   /api/material/* block in app.py. A self-contained file modelled on cloud.js. */
(function () {
    'use strict';

    // toolbar icon: a brick wall and a magic wand
    const ICON =
        '<svg viewBox="0 0 64 64" width="20" height="20" aria-hidden="true" style="vertical-align:middle">' +
        '<rect x="3" y="15" width="46" height="46" rx="4" fill="#efe3d3"/><path fill="#c8593a" d="M5 17h20v12H5zm22 0h20v12H27zM5 31h9v13H5zm11 0h20v13H16zm22 0h9v13h-9zM5 46h20v13H5zm22 0h20v13H27z"/><path stroke="#fff" stroke-width="12" stroke-linecap="round" d="M26 40 49 17"/><path stroke="#2d2f36" stroke-width="7" stroke-linecap="round" d="M26 40 49 17"/><path stroke="#fff" stroke-width="7" stroke-linecap="round" d="M44 22l5-5"/><g fill="#ffcc33" stroke="#2d2f36" stroke-width="1.5" stroke-linejoin="round"><path d="M52 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/><path d="M32 3l2 4 4 2-4 2-2 4-2-4-4-2 4-2zM58 28l1.5 3.500 3.500 1.500-3.500 1.500L58 38l-1.500-3.500L53 33l3.500-1.500z"/></g></svg>';

    const DICT = {
        ru: {
            btn_title: 'Материалы (Material Generator)',
            title: '🎨 Материалы (Material Generator)',
            hint: 'Родной генератор Roblox (Open Cloud Generative AI): нужен API-ключ с правами asset-generation:write и asset-generation:read или вход в аккаунт. API экспериментальный и может быть не включён для аккаунта — тогда используйте локальную генерацию.',
            local_hint:
                'Локальные карты (localmat:…) сохраняются во временный кэш и работают только в этом редакторе — Roblox Studio их не отрисует.',
            quality_hint:
                'Текстуры MaterialVariant видны при включённом качестве High (текстуры в настройках качества).',
            part_sel: 'Выбранный Part: #{ref}',
            part_none: 'Выберите Part в сцене (в Explorer или кликом по сцене).',
            prompt: 'Описание материала (промпт)',
            prompt_ph: 'Например: старая деревянная доска с трещинами',
            samples: 'Сэмплы',
            name: 'Имя MaterialVariant',
            base: 'BaseMaterial',
            studs: 'StudsPerTile',
            gen: 'Сгенерировать (Roblox)',
            local: 'Локально',
            upload: 'Загрузить в Roblox',
            apply: 'Применить к выбранному Part',
            close: 'Закрыть',
            err: 'Ошибка',
            sample_n: 'Вариант {i}',
            sample_sel: 'Выбран вариант {i} из {n}. Загрузите его в Roblox, чтобы применить.',
            map_color: 'Color',
            map_normal: 'Normal',
            map_metalness: 'Metalness',
            map_roughness: 'Roughness',
            no_map: 'нет карты',
            gen_start: 'Запускаю генерацию в Roblox…',
            gen_wait: 'Генерация материала в Roblox… ({s} с)',
            gen_done: '✅ Готово: вариантов — {n}. Выберите вариант и загрузите его в Roblox.',
            gen_empty: 'Roblox не вернул материалы — попробуйте ещё раз.',
            gen_failed: 'Генерация материала не удалась.',
            gen_timeout: 'Roblox слишком долго не отвечает ({s} с) — попробуйте ещё раз или локальную генерацию.',
            gen_unknown: 'Roblox вернул неожиданный ответ генерации:',
            gen_pending_hint:
                'Roblox принял задачу, но держит её в Pending — сервис может быть недоступен; можно нажать «Локально».',
            call_timeout: 'Сервер редактора не ответил вовремя — попробуйте ещё раз.',
            local_start: 'Генерирую локальные карты…',
            local_done: '✅ Локальные карты готовы. Можно применить к выбранному Part.',
            local_failed: 'Локальная генерация не удалась.',
            upload_start: 'Загружаю материал в Roblox…',
            upload_wait: 'Загрузка в Roblox… ({s} с)',
            upload_done: '✅ Материал загружен в Roblox. Можно применить.',
            upload_failed: 'Не удалось загрузить материал в Roblox.',
            upload_timeout: 'Roblox слишком долго не отвечает на загрузку ({s} с) — попробуйте ещё раз.',
            upload_unknown: 'Roblox вернул неожиданный ответ загрузки:',
            upload_pending_hint: 'Roblox держит загрузку в Pending — можно нажать «Локально».',
            apply_start: 'Создаю MaterialVariant и применяю…',
            apply_done: '✅ MaterialVariant применён',
            apply_failed: 'Не удалось применить материал.',
            need_prompt: 'Введите промпт (до 1000 символов).',
            need_part: 'Сначала выберите Part в сцене.',
            need_upload: 'Сначала сгенерируйте и загрузите материал (или локальные карты).',
            need_studs: 'StudsPerTile должен быть числом от 0.1 до 1000.',
            need_name: 'Имя материала — до 100 символов.',
            via_api: 'через API-ключ',
            via_cookie: 'через вход в аккаунт (cookie)',
            sample_wait: 'Загружаю превью карт…',
        },
        en: {
            btn_title: 'Materials (Material Generator)',
            title: '🎨 Materials (Material Generator)',
            hint: 'Native Roblox generator (Open Cloud Generative AI): an API key with asset-generation:write and asset-generation:read or an account login is required. The API is experimental and may be disabled for an account — use local generation then.',
            local_hint:
                'Local maps (localmat:…) are saved in a temporary cache and work only in this editor — Roblox Studio will not render them.',
            quality_hint:
                'MaterialVariant textures are visible with High quality (textures enabled in quality settings).',
            part_sel: 'Selected Part: #{ref}',
            part_none: 'Select a Part in the scene (in Explorer or by clicking the scene).',
            prompt: 'Material description (prompt)',
            prompt_ph: 'For example: an old wooden plank with cracks',
            samples: 'Samples',
            name: 'MaterialVariant name',
            base: 'BaseMaterial',
            studs: 'StudsPerTile',
            gen: 'Generate (Roblox)',
            local: 'Local',
            upload: 'Upload to Roblox',
            apply: 'Apply to selected Part',
            close: 'Close',
            err: 'Error',
            sample_n: 'Variant {i}',
            sample_sel: 'Variant {i} of {n} selected. Upload it to Roblox to apply.',
            map_color: 'Color',
            map_normal: 'Normal',
            map_metalness: 'Metalness',
            map_roughness: 'Roughness',
            no_map: 'no map',
            gen_start: 'Starting generation in Roblox…',
            gen_wait: 'Generating material in Roblox… ({s} s)',
            gen_done: '✅ Done: {n} variant(s). Pick a variant and upload it to Roblox.',
            gen_empty: 'Roblox returned no materials — try again.',
            gen_failed: 'Material generation failed.',
            gen_timeout: 'Roblox is taking too long ({s} s) — try again or use local generation.',
            gen_unknown: 'Roblox returned an unexpected generation response:',
            gen_pending_hint:
                'Roblox accepted the task but keeps it Pending — the service may be unavailable; you can click «Local» now.',
            call_timeout: 'The editor server did not respond in time — try again.',
            local_start: 'Generating local maps…',
            local_done: '✅ Local maps are ready. You can apply them to the selected Part.',
            local_failed: 'Local generation failed.',
            upload_start: 'Uploading the material to Roblox…',
            upload_wait: 'Uploading to Roblox… ({s} s)',
            upload_done: '✅ Material uploaded to Roblox. Ready to apply.',
            upload_failed: 'Could not upload the material to Roblox.',
            upload_timeout: 'Roblox is taking too long to upload ({s} s) — try again.',
            upload_unknown: 'Roblox returned an unexpected upload response:',
            upload_pending_hint: 'Roblox keeps the upload Pending — you can click «Local» now.',
            apply_start: 'Creating MaterialVariant and applying…',
            apply_done: '✅ MaterialVariant applied',
            apply_failed: 'Could not apply the material.',
            need_prompt: 'Enter a prompt (up to 1000 characters).',
            need_part: 'Select a Part in the scene first.',
            need_upload: 'Generate and upload a material first (or use local maps).',
            need_studs: 'StudsPerTile must be a number from 0.1 to 1000.',
            need_name: 'The material name must be up to 100 characters.',
            via_api: 'via API key',
            via_cookie: 'via account login (cookie)',
            sample_wait: 'Loading map previews…',
        },
    };
    const BASES = [
        [256, 'Plastic'],
        [272, 'SmoothPlastic'],
        [288, 'Neon'],
        [512, 'Wood'],
        [528, 'WoodPlanks'],
        [784, 'Marble'],
        [788, 'Basalt'],
        [800, 'Slate'],
        [804, 'CrackedLava'],
        [816, 'Concrete'],
        [820, 'Limestone'],
        [832, 'Granite'],
        [836, 'Pavement'],
        [848, 'Brick'],
        [864, 'Pebble'],
        [880, 'Cobblestone'],
        [896, 'Rock'],
        [912, 'Sandstone'],
        [1040, 'CorrodedMetal'],
        [1056, 'DiamondPlate'],
        [1072, 'Foil'],
        [1088, 'Metal'],
        [1280, 'Grass'],
        [1284, 'LeafyGrass'],
        [1296, 'Sand'],
        [1312, 'Fabric'],
        [1328, 'Snow'],
        [1344, 'Mud'],
        [1360, 'Ground'],
        [1376, 'Asphalt'],
        [1392, 'Salt'],
        [1536, 'Ice'],
        [1552, 'Glacier'],
        [1568, 'Glass'],
        [1584, 'ForceField'],
    ];
    const KINDS = ['color', 'normal', 'metalness', 'roughness'];
    const MAP_FIELDS = [
        ['color', ['colorMapUrl', 'colorMap', 'ColorMap', 'color']],
        ['normal', ['normalMapUrl', 'normalMap', 'NormalMap', 'normal']],
        ['metalness', ['metalnessMapUrl', 'metalnessMap', 'MetalnessMap', 'metalness']],
        ['roughness', ['roughnessMapUrl', 'roughnessMap', 'RoughnessMap', 'roughness']],
    ];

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
    async function call(method, url, body, timeoutMs) {
        const limit = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : 25000;
        let timer = null;
        let ctl = null;
        try {
            const opts = { method: method, headers: { 'Content-Type': 'application/json', 'X-Lang': lang() } };
            if (typeof AbortController !== 'undefined') {
                ctl = new AbortController();
                opts.signal = ctl.signal;
                timer = setTimeout(() => {
                    try {
                        ctl.abort();
                    } catch (e) {
                        /* ok */
                    }
                }, limit);
            }
            if (body !== undefined) opts.body = JSON.stringify(body);
            const r = await fetch(url, opts);
            const txt = await r.text();
            let js = null;
            try {
                js = txt ? JSON.parse(txt) : null;
            } catch (e) {
                js = null;
            }
            if (!js || typeof js !== 'object') return { ok: false, status: r.status, error: r.status + ' ' + T('err') };
            return js;
        } catch (e) {
            const txt = String(e || '');
            if ((e && e.name === 'AbortError') || /abort/i.test(txt)) {
                return { ok: false, timeout: true, error: T('call_timeout') };
            }
            return { ok: false, error: txt };
        } finally {
            if (timer) clearTimeout(timer);
        }
    }
    const viaText = v => (v === 'api-key' ? T('via_api') : v === 'cookie' ? T('via_cookie') : '');
    const sleep = ms => new Promise(res => setTimeout(res, ms));

    const START_TIMEOUT_MS = 100000,
        POLL_TIMEOUT_MS = 35000;
    const GEN_WAIT_MS = 600000,
        UPLOAD_WAIT_MS = 180000;
    function pollBudget(deadline, maxMs) {
        const remain = deadline - Date.now();
        return remain <= 0 ? 0 : Math.max(2000, Math.min(maxMs, remain + 1000));
    }
    function normState(v) {
        if (v === null || v === undefined || typeof v === 'boolean') return '';
        if (typeof v === 'number') return v === 0 ? 'pending' : v === 1 ? 'complete' : v === 2 ? 'failed' : '';
        if (typeof v === 'object') {
            for (const k of ['status', 'state', 'name', 'value', 'type']) {
                if (v[k] !== undefined && v[k] !== null) {
                    const s = normState(v[k]);
                    if (s) return s;
                }
            }
            return '';
        }
        const s = String(v)
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, '_');
        if (!s) return '';
        if (
            s === '0' ||
            [
                'pending',
                'queued',
                'in_progress',
                'inprogress',
                'running',
                'processing',
                'started',
                'created',
                'waiting',
            ].includes(s)
        )
            return 'pending';
        if (s === '1' || ['complete', 'completed', 'done', 'success', 'succeeded', 'finished', 'ready'].includes(s))
            return 'complete';
        if (
            s === '2' ||
            ['failed', 'failure', 'error', 'errored', 'cancelled', 'canceled', 'rejected', 'expired'].includes(s)
        )
            return 'failed';
        return '';
    }
    function responseView(r) {
        const d = r && r.data && typeof r.data === 'object' ? r.data : {};
        let src = d;
        for (let i = 0; i < 3; i++) {
            if (!src || typeof src !== 'object' || Array.isArray(src)) break;
            let next = null;
            for (const k of ['data', 'result', 'response']) {
                const v = src[k];
                if (
                    v &&
                    typeof v === 'object' &&
                    !Array.isArray(v) &&
                    ('status' in v ||
                        'state' in v ||
                        'materials' in v ||
                        'operationId' in v ||
                        'operationid' in v ||
                        'error' in v ||
                        'errors' in v ||
                        'operation' in v)
                ) {
                    next = v;
                    break;
                }
            }
            if (!next) break;
            src = next;
        }
        const box = src && typeof src === 'object' && !Array.isArray(src) ? src : {};
        const state =
            normState(r && r.state) ||
            normState(box) ||
            (box.operation && typeof box.operation === 'object' ? normState(box.operation) : '');
        const opRaw =
            (r && r.operationId) ||
            box.operationId ||
            box.operationid ||
            box.operation_id ||
            (box.operation && typeof box.operation === 'object' ? box.operation.id : '') ||
            '';
        const op = typeof opRaw === 'string' || typeof opRaw === 'number' ? String(opRaw).trim() : '';
        let e = box.error;
        if (e === undefined || e === null || e === '') e = d.error;
        if ((e === undefined || e === null || e === '') && r && r.error) e = r.error;
        let err = '';
        if (e && typeof e === 'object') err = String(e.message || e.errorCode || e.code || '');
        else if (typeof e === 'string') err = e;
        if (!err) {
            const errs = box.errors !== undefined && box.errors !== null ? box.errors : d.errors;
            if (Array.isArray(errs) && errs.length) {
                const first = errs[0];
                if (first && typeof first === 'object')
                    err = String(first.message || first.errorCode || first.code || '');
                else if (first !== undefined && first !== null) err = String(first);
            }
        }
        if (!err && typeof box.message === 'string') err = box.message;
        const matsRaw = box.materials !== undefined && box.materials !== null ? box.materials : d.materials;
        let mats = [];
        if (Array.isArray(matsRaw)) mats = matsRaw.filter(x => x && typeof x === 'object' && !Array.isArray(x));
        else if (matsRaw && typeof matsRaw === 'object') {
            mats = Object.keys(matsRaw)
                .map(k => matsRaw[k])
                .filter(x => x && typeof x === 'object' && !Array.isArray(x));
        }
        const rawStatus = box.status !== undefined ? box.status : box.state !== undefined ? box.state : r && r.state;
        return {
            state: state,
            op: op,
            err: err,
            mats: mats,
            keys: Object.keys(box).slice(0, 12).join(','),
            rawStatus: rawStatus,
        };
    }
    function viewDiag(v) {
        let raw = '';
        if (
            v &&
            (typeof v.rawStatus === 'string' || typeof v.rawStatus === 'number' || typeof v.rawStatus === 'boolean')
        ) {
            raw = String(v.rawStatus).slice(0, 40);
        } else if (v && v.rawStatus && typeof v.rawStatus === 'object') {
            raw = '<' + (Array.isArray(v.rawStatus) ? 'array' : 'object') + '>';
        }
        return JSON.stringify({
            state: (v && v.state) || '',
            raw: raw,
            error: String((v && v.err) || '').slice(0, 160),
            keys: (v && v.keys) || '',
        }).slice(0, 320);
    }

    function selectedPartRef() {
        try {
            const r = typeof selectedRef !== 'undefined' ? selectedRef : null;
            if (r === null || r === undefined) return null;
            const n = parseInt(r, 10);
            return isFinite(n) && n >= 0 ? n : null;
        } catch (e) {
            return null;
        }
    }
    function updatePartLine() {
        const el = $('mt-part');
        if (!el) return;
        const ref = selectedPartRef();
        el.textContent = ref === null ? T('part_none') : T('part_sel', { ref: ref });
        el.style.color = ref === null ? '#fca5a5' : '#9ca3af';
    }
    function mapsFromMaterial(m) {
        let src = m && typeof m === 'object' ? m : {};
        for (let i = 0; i < 2; i++) {
            let inner = null;
            for (const k of ['material', 'generatedMaterial', 'data', 'result']) {
                const v = src[k];
                if (v && typeof v === 'object' && !Array.isArray(v)) {
                    inner = v;
                    break;
                }
            }
            if (!inner) break;
            src = Object.assign({}, src, inner);
        }
        const out = {};
        for (const pair of MAP_FIELDS) {
            const kind = pair[0];
            let v = '';
            for (const k of pair[1]) {
                if (src && src[k] !== null && src[k] !== undefined && src[k] !== '') {
                    v = String(src[k]);
                    break;
                }
            }
            out[kind] = v;
        }
        return out;
    }

    function shell() {
        const baseOpts = BASES.map(
            b =>
                '<option value="' +
                b[0] +
                '"' +
                (b[0] === 256 ? ' selected' : '') +
                '>' +
                esc(b[1]) +
                ' (' +
                b[0] +
                ')</option>'
        ).join('');
        const tiles = KINDS.map(
            k =>
                '<div style="min-width:0">' +
                '<div style="position:relative;aspect-ratio:1;background:#1d1d1f;border-radius:6px;overflow:hidden;display:flex;align-items:center;justify-content:center">' +
                '<img id="mt-img-' +
                k +
                '" data-nolog="1" alt="" style="width:100%;height:100%;object-fit:cover;display:none">' +
                '<span id="mt-ph-' +
                k +
                '" style="font-size:11px;opacity:.55;position:absolute;padding:4px;text-align:center">—</span>' +
                '</div><div style="font-size:11px;margin-top:3px;opacity:.8">' +
                T('map_' + k) +
                '</div></div>'
        ).join('');
        return (
            '<style>#modal-content:has(#mt-prompt){width:min(800px,96vw)!important;max-width:96vw!important;max-height:92vh;overflow:auto}' +
            '#mt-previews img{background:#111}#mt-msg{min-height:1.2em;margin:6px 0;font-size:13px}</style>' +
            '<h3>' +
            T('title') +
            '</h3>' +
            '<p style="opacity:.72;font-size:12px;margin:4px 0 8px">' +
            T('hint') +
            '</p>' +
            '<p id="mt-part" style="font-size:12px;margin:4px 0 8px"></p>' +
            '<label>' +
            T('prompt') +
            '<textarea id="mt-prompt" rows="2" maxlength="1000" placeholder="' +
            esc(T('prompt_ph')) +
            '" style="width:100%;box-sizing:border-box;resize:vertical;background:#1c1c1e;color:inherit;border:1px solid #3a3a3c;border-radius:6px;padding:6px"></textarea></label>' +
            '<div class="modal-row" style="gap:6px;flex-wrap:wrap;align-items:flex-end">' +
            '<label style="flex:0 0 auto">' +
            T('samples') +
            '<select id="mt-samples-count" style="width:auto"><option value="1">1</option>' +
            '<option value="2" selected>2</option><option value="3">3</option><option value="4">4</option></select></label>' +
            '<label style="flex:1;min-width:130px">' +
            T('base') +
            '<select id="mt-base" style="width:100%">' +
            baseOpts +
            '</select></label>' +
            '<label style="flex:0 0 95px">' +
            T('studs') +
            '<input id="mt-studs" type="number" min="0.1" max="1000" step="0.5" value="10" style="width:100%"></label>' +
            '<label style="flex:1;min-width:140px">' +
            T('name') +
            '<input id="mt-name" maxlength="100" value="GeneratedMaterial" style="width:100%"></label>' +
            '</div>' +
            '<div class="modal-row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' +
            '<button id="mt-gen" class="blue">' +
            T('gen') +
            '</button>' +
            '<button id="mt-local">' +
            T('local') +
            '</button>' +
            '<button id="mt-upload" class="blue">' +
            T('upload') +
            '</button>' +
            '</div>' +
            '<p id="mt-msg" style="color:#9ca3af"></p>' +
            '<div id="mt-samples" class="modal-row" style="gap:6px;flex-wrap:wrap;margin:4px 0 6px"></div>' +
            '<div id="mt-previews" style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">' +
            tiles +
            '</div>' +
            '<p id="mt-local-warn" style="display:none;font-size:12px;color:#fbbf24;margin:6px 0 0">' +
            T('local_hint') +
            '</p>' +
            '<p style="font-size:11px;opacity:.6;margin:4px 0 0">' +
            T('quality_hint') +
            '</p>' +
            '<div class="modal-row" style="margin-top:8px">' +
            '<button id="mt-apply" class="green">' +
            T('apply') +
            '</button>' +
            '<button id="mt-close">' +
            T('close') +
            '</button></div>'
        );
    }

    const S = {
        seq: 0,
        busy: false,
        mode: '',
        operationId: '',
        uploadOpId: '',
        via: '',
        materials: [],
        sampleIndex: 0,
        maps: null,
        local: false,
        uploaded: false,
    };
    const PREVIEW_CACHE = {};

    function alive(seq) {
        if (seq !== S.seq) return false;
        const ov = $('modal-overlay');
        return !!(ov && ov.classList.contains('show') && $('mt-msg'));
    }
    function sayMsg(text, ok) {
        const m = $('mt-msg');
        if (!m) return;
        m.style.color = ok ? '#9ca3af' : '#fca5a5';
        m.textContent = text || '';
    }
    function updateButtons() {
        if (!$('mt-msg')) return;
        const ref = selectedPartRef();
        const ready = !!(S.local || S.uploaded) && !!S.maps;
        const b = S.busy;
        $('mt-gen').disabled = b;
        // While Roblox generation/upload is stuck in Pending, local generation can preempt it.
        $('mt-local').disabled = b && S.mode !== 'gen' && S.mode !== 'upload';
        $('mt-upload').disabled = b || !S.materials.length || S.uploaded;
        $('mt-apply').disabled = b || !ready || ref === null;
        $('mt-close').disabled = false;
        const sc = $('mt-samples');
        if (sc)
            sc.querySelectorAll('button').forEach(x => {
                x.disabled = b;
            });
    }
    function endBusy() {
        S.busy = false;
        S.mode = '';
        updateButtons();
    }
    function failBusy(msg) {
        endBusy();
        sayMsg(msg || T('err'), false);
    }
    function localWarn() {
        const el = $('mt-local-warn');
        if (el) el.style.display = S.local ? 'block' : 'none';
    }
    function renderSamples() {
        const box = $('mt-samples');
        if (!box) return;
        box.innerHTML = S.materials
            .map(
                (m, i) =>
                    '<button data-i="' +
                    i +
                    '" class="' +
                    (i === S.sampleIndex ? 'blue' : '') +
                    '">' +
                    esc(T('sample_n', { i: i + 1 })) +
                    '</button>'
            )
            .join('');
    }

    function directMapUrl(raw) {
        const s = String(raw || '').trim();
        if (!s) return null;
        let m = /^localmat:[0-9a-f]{16}:(color|normal|metalness|roughness)$/.exec(s);
        if (m) return '/api/material/map-file/' + s.slice(9, 25) + '/' + m[1] + '.png';
        if (s.indexOf('/api/material/map-file/') === 0) return s;
        m = /^rbxassetid:\/\/(\d+)$/.exec(s);
        if (m) return '/api/asset-proxy?id=' + m[1];
        if (/^\d{1,30}$/.test(s)) return '/api/asset-proxy?id=' + s;
        return null;
    }
    async function resolvePreview(raw) {
        const direct = directMapUrl(raw);
        if (direct) return direct;
        const s = String(raw || '').trim();
        if (!/^https:\/\//i.test(s)) return null;
        if (!PREVIEW_CACHE[s]) {
            PREVIEW_CACHE[s] = (async () => {
                const r = await call('POST', '/api/material/preview', { url: s }, 60000);
                if (!r.ok || !r.url) {
                    delete PREVIEW_CACHE[s];
                    return null;
                }
                return r.url;
            })();
        }
        return await PREVIEW_CACHE[s];
    }
    async function renderPreviews(maps, seq) {
        for (const kind of KINDS) {
            const img = $('mt-img-' + kind),
                ph = $('mt-ph-' + kind);
            if (!img || !ph) continue;
            img.style.display = 'none';
            img.removeAttribute('src');
            ph.style.display = 'block';
            const raw = maps && maps[kind];
            ph.textContent = raw ? '…' : T('no_map');
            if (!raw) continue;
            const url = await resolvePreview(raw);
            if (seq !== S.seq) return;
            const img2 = $('mt-img-' + kind),
                ph2 = $('mt-ph-' + kind);
            if (!img2 || !ph2) return;
            if (!url) {
                ph2.textContent = T('no_map');
                continue;
            }
            img2.onload = () => {
                img2.style.display = 'block';
                ph2.style.display = 'none';
            };
            img2.onerror = () => {
                img2.style.display = 'none';
                img2.removeAttribute('src');
                ph2.style.display = 'block';
                ph2.textContent = T('no_map');
            };
            img2.src = url;
        }
    }

    function resetResult(seq) {
        S.operationId = '';
        S.uploadOpId = '';
        S.via = '';
        S.materials = [];
        S.sampleIndex = 0;
        S.maps = null;
        S.local = false;
        S.uploaded = false;
        if ($('mt-samples')) $('mt-samples').innerHTML = '';
        localWarn();
        renderPreviews(null, seq);
    }
    function selectSample(i) {
        if (i < 0 || i >= S.materials.length) return;
        S.sampleIndex = i;
        S.uploaded = false;
        S.local = false;
        S.maps = mapsFromMaterial(S.materials[i]);
        localWarn();
        renderSamples();
        updateButtons();
        const seq = S.seq;
        sayMsg(T('sample_sel', { i: i + 1, n: S.materials.length }) + (S.via ? ' · ' + viaText(S.via) : ''), true);
        renderPreviews(S.maps, seq);
    }
    function promptValue() {
        const el = $('mt-prompt');
        const p = el ? el.value.trim() : '';
        if (!p || p.length > 1000) {
            sayMsg(T('need_prompt'), false);
            return null;
        }
        return p;
    }

    async function pollGenerated(seq, op, started) {
        let last = '';
        const deadline = started + GEN_WAIT_MS;
        while (alive(seq)) {
            const elapsed = Date.now() - started;
            if (elapsed >= GEN_WAIT_MS) {
                failBusy(T('gen_timeout', { s: Math.round(elapsed / 1000) }) + (last ? ' ' + last : ''));
                return;
            }
            const sec = Math.max(0, Math.round(elapsed / 1000));
            const pendingHint = sec >= 30 ? ' · ' + T('gen_pending_hint') : '';
            sayMsg(T('gen_wait', { s: sec }) + (S.via ? ' · ' + viaText(S.via) : '') + pendingHint, true);
            await sleep(Math.min(10000, Math.max(0, deadline - Date.now())));
            if (!alive(seq)) return;
            const tmo = pollBudget(deadline, POLL_TIMEOUT_MS);
            if (!tmo) continue;
            const r = await call('POST', '/api/material/status', { operationId: op }, tmo);
            if (!alive(seq)) return;
            const v = responseView(r);
            last = viewDiag(v);
            if (!r.ok) {
                failBusy(r.error || T('gen_failed') + ' ' + last);
                return;
            }
            if (v.state === 'complete') {
                const mats = v.mats;
                if (!mats.length) {
                    failBusy(T('gen_empty') + ' ' + last);
                    return;
                }
                S.materials = mats;
                S.sampleIndex = 0;
                S.busy = false;
                S.mode = '';
                selectSample(0);
                sayMsg(T('gen_done', { n: mats.length }) + (S.via ? ' · ' + viaText(S.via) : ''), true);
                return;
            }
            if (v.state === 'failed') {
                failBusy(v.err || T('gen_failed') + ' ' + last);
                return;
            }
            if (v.state !== 'pending') {
                failBusy(T('gen_unknown') + ' ' + last);
                return;
            }
        }
    }
    async function doGenerate() {
        if (S.busy) return;
        const prompt = promptValue();
        if (!prompt) return;
        const countEl = $('mt-samples-count');
        const samples = countEl ? parseInt(countEl.value, 10) || 2 : 2;
        const seq = S.seq;
        resetResult(seq);
        S.busy = true;
        S.mode = 'gen';
        updateButtons();
        sayMsg(T('gen_start'), true);
        const started = Date.now();
        const r = await call('POST', '/api/material/generate', { prompt: prompt, samples: samples }, START_TIMEOUT_MS);
        if (!alive(seq)) return;
        const v = responseView(r);
        const op = v.op || '';
        if (!r.ok || !op) {
            const xtra = !r.ok && r.error ? '' : ' ' + viewDiag(v);
            failBusy((r.error || T('gen_failed')) + xtra);
            return;
        }
        S.operationId = op;
        S.via = r.via || '';
        await pollGenerated(seq, S.operationId, started);
    }
    async function doLocal() {
        if (S.busy && S.mode !== 'gen' && S.mode !== 'upload') return;
        const prompt = promptValue();
        if (!prompt) return;
        if (S.busy) S.seq++; // cancel the pending Roblox poll/start sequence in the UI
        const seq = S.seq;
        resetResult(seq);
        S.busy = true;
        S.mode = 'local';
        updateButtons();
        sayMsg(T('local_start'), true);
        const r = await call('POST', '/api/material/local', { prompt: prompt }, 60000);
        if (!alive(seq)) return;
        if (!r.ok || !r.data || !r.data.maps) {
            failBusy(r.error || T('local_failed'));
            return;
        }
        S.local = true;
        S.maps = r.data.maps;
        S.busy = false;
        S.mode = '';
        localWarn();
        updateButtons();
        sayMsg(T('local_done'), true);
        renderPreviews(S.maps, seq);
    }
    async function doUpload() {
        if (S.busy || S.uploaded || !S.operationId || !S.materials.length) return;
        const idx = S.sampleIndex;
        const seq = S.seq;
        S.busy = true;
        S.mode = 'upload';
        updateButtons();
        sayMsg(T('upload_start'), true);
        const started = Date.now();
        const r = await call(
            'POST',
            '/api/material/upload',
            { operationId: S.operationId, sampleIds: [idx] },
            START_TIMEOUT_MS
        );
        if (!alive(seq)) return;
        const rv = responseView(r);
        const upOp = rv.op || '';
        if (!r.ok || !upOp) {
            const xtra = !r.ok && r.error ? '' : ' ' + viewDiag(rv);
            failBusy((r.error || T('upload_failed')) + xtra);
            return;
        }
        S.uploadOpId = upOp;
        let last = '';
        const deadline = started + UPLOAD_WAIT_MS;
        while (alive(seq)) {
            const elapsed = Date.now() - started;
            if (elapsed >= UPLOAD_WAIT_MS) {
                failBusy(T('upload_timeout', { s: Math.round(elapsed / 1000) }) + (last ? ' ' + last : ''));
                return;
            }
            const sec = Math.max(0, Math.round(elapsed / 1000));
            const pendingHint = sec >= 30 ? ' · ' + T('upload_pending_hint') : '';
            sayMsg(T('upload_wait', { s: sec }) + pendingHint, true);
            await sleep(Math.min(10000, Math.max(0, deadline - Date.now())));
            if (!alive(seq)) return;
            const tmo = pollBudget(deadline, POLL_TIMEOUT_MS);
            if (!tmo) continue;
            const ur = await call('POST', '/api/material/upload-status', { operationId: S.uploadOpId }, tmo);
            if (!alive(seq)) return;
            const v = responseView(ur);
            last = viewDiag(v);
            if (!ur.ok) {
                failBusy(ur.error || T('upload_failed') + ' ' + last);
                return;
            }
            if (v.state === 'complete') {
                const mats = v.mats;
                if (!mats.length) {
                    failBusy(T('upload_failed') + ' ' + last);
                    return;
                }
                const maps = mapsFromMaterial(mats[0]);
                let bad = false,
                    any = false;
                for (const kind of KINDS) {
                    const val = String(maps[kind] || '').trim();
                    maps[kind] = val;
                    if (!val) continue;
                    any = true;
                    if (/^\d{1,30}$/.test(val)) maps[kind] = 'rbxassetid://' + val;
                    else if (!/^rbxassetid:\/\/\d+$/.test(val)) bad = true;
                }
                if (bad || !any) {
                    failBusy(T('upload_failed') + ' ' + last);
                    return;
                }
                S.uploaded = true;
                S.local = false;
                S.maps = maps;
                S.busy = false;
                S.mode = '';
                localWarn();
                updateButtons();
                sayMsg(T('upload_done') + (S.via ? ' · ' + viaText(S.via) : ''), true);
                renderPreviews(S.maps, seq);
                return;
            }
            if (v.state === 'failed') {
                failBusy(v.err || T('upload_failed') + ' ' + last);
                return;
            }
            if (v.state !== 'pending') {
                failBusy(T('upload_unknown') + ' ' + last);
                return;
            }
        }
    }
    async function doApply() {
        if (S.busy) return;
        const ref = selectedPartRef();
        if (ref === null) {
            updatePartLine();
            sayMsg(T('need_part'), false);
            return;
        }
        if (!(S.local || S.uploaded) || !S.maps) {
            sayMsg(T('need_upload'), false);
            return;
        }
        const nameEl = $('mt-name');
        const name = (nameEl ? nameEl.value : '').trim() || 'GeneratedMaterial';
        if (name.length > 100) {
            sayMsg(T('need_name'), false);
            return;
        }
        const baseEl = $('mt-base'),
            studsEl = $('mt-studs');
        const base = baseEl ? parseInt(baseEl.value, 10) : 256;
        const studs = studsEl ? parseFloat(studsEl.value) : NaN;
        if (!isFinite(studs) || studs < 0.1 || studs > 1000) {
            sayMsg(T('need_studs'), false);
            return;
        }
        const seq = S.seq;
        S.busy = true;
        S.mode = 'apply';
        updateButtons();
        sayMsg(T('apply_start'), true);
        const r = await call(
            'POST',
            '/api/material/apply',
            {
                ref: ref,
                name: name,
                baseMaterial: isFinite(base) ? base : 256,
                studsPerTile: studs,
                maps: S.maps,
            },
            60000
        );
        if (seq !== S.seq) return;
        if (!r.ok) {
            failBusy(r.error || T('apply_failed'));
            return;
        }
        S.busy = false;
        S.mode = '';
        S.seq++;
        try {
            if (typeof closeModal === 'function') closeModal();
        } catch (e) {
            /* ok */
        }
        say(T('apply_done') + (r.name ? ' (' + r.name + ')' : ''));
        try {
            if (typeof loadTree === 'function') await loadTree();
            else if (typeof reloadScene === 'function') await reloadScene();
            if (typeof selectRef === 'function') await selectRef(ref);
        } catch (e) {
            console.log('material refresh: ' + e);
        }
        try {
            if (typeof qualitySettings !== 'undefined' && !qualitySettings.textures) say(T('quality_hint'), 'warn');
        } catch (e) {
            /* ok */
        }
    }

    function openMaterialDialog() {
        S.seq++;
        S.busy = false;
        S.mode = '';
        S.operationId = '';
        S.uploadOpId = '';
        S.via = '';
        S.materials = [];
        S.sampleIndex = 0;
        S.maps = null;
        S.local = false;
        S.uploaded = false;
        showModal(shell());
        updatePartLine();
        localWarn();
        renderSamples();
        renderPreviews(null, S.seq);
        updateButtons();
        $('mt-close').onclick = () => {
            S.seq++;
            S.busy = false;
            try {
                closeModal();
            } catch (e) {
                /* ok */
            }
        };
        $('mt-gen').onclick = doGenerate;
        $('mt-local').onclick = doLocal;
        $('mt-upload').onclick = doUpload;
        $('mt-apply').onclick = doApply;
        $('mt-samples').onclick = e => {
            const b = e.target.closest('button[data-i]');
            if (b && !S.busy) selectSample(parseInt(b.dataset.i, 10));
        };
        $('mt-prompt').onkeydown = e => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') doGenerate();
        };
    }

    const bar = document.getElementById('toolbar-top');
    if (bar) {
        const b = document.createElement('button');
        b.className = 'm-keep';
        b.innerHTML = ICON;
        b.title = T('btn_title');
        b.setAttribute('aria-label', T('btn_title'));
        b.onclick = openMaterialDialog;
        const anchor =
            bar.querySelector('#account-btn') ||
            bar.querySelector('button[onclick^="showAccountDialog"]') ||
            bar.querySelector('button[onclick^="showPublishDialog"]');
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling);
        else bar.appendChild(b);
    }
})();
