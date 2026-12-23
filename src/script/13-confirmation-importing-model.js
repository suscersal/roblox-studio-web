        // ===== Confirmation of importing a model with scripts =====
        // The server (/api/import/rbxm*, Toolbox) returns {needsConfirm, token, scan} instead of importing if the model has scripts.
        // «Don't show again» (localStorage) skips the window, BUT only when the scripts have no require/loadstring/
        // HttpService/Kick or other dangerous commands — otherwise the window is always shown.
        const _RBXM_RULES = {
            require_id: ['require(<ID/URL>) — загрузка стороннего кода по ID (типичный бэкдор)', 'require(<ID/URL>) — loads third-party code by ID (typical backdoor)'],
            require: ['require(…) — подключение модуля', 'require(…) — loads a module'],
            loadstring: ['loadstring — выполнение кода из строки', 'loadstring — runs code from a string'],
            fenv: ['getfenv/setfenv/getgenv — подмена окружения (частый признак обфускации)', 'getfenv/setfenv/getgenv — environment tampering (common in obfuscated code)'],
            http: ['HttpService — запросы в интернет', 'HttpService — internet requests'],
            insert: ['InsertService:LoadAsset — загрузка ассетов извне', 'InsertService:LoadAsset — loads outside assets'],
            market: ['MarketplaceService — запросы покупки', 'MarketplaceService — purchase prompts'],
            teleport: ['TeleportService — телепорт игроков', 'TeleportService — teleports players'],
            kick: [':Kick()/Shutdown — кик игроков/остановка сервера', ':Kick()/Shutdown — kicks players / shuts the server down'],
            obf: ['обфусцированный код (длинные строки/escape-последовательности)', 'obfuscated code (long strings / escape sequences)'],
        };
        async function rbxmScriptGate(r) {
            const sc = r.scan || {}, st = sc.scripts || {}, finds = sc.findings || [];
            const danger = finds.length > 0;
            let skip = false;
            try { skip = localStorage.getItem('rsw_skip_script_warn') === '1'; } catch (e) { /* ok */ }
            const confirmReq = () => api('POST', '/api/import/rbxm/confirm', { token: r.token });
            if (skip && !danger) { notify(_gzT('📜 Скриптов в модели: ', '📜 Scripts in the model: ') + st.total, 'warn'); return await confirmReq(); }
            const ru = LANG === 'ru';
            const rows = finds.map(f => '<li style="margin:3px 0"><b>' + esc(f.path || f.script) + '</b> <span style="color:#9ca3af">(' + esc(f.cls) + ', ' + _gzT('стр. ', 'line ') + f.line + ')</span><br>'
                + '<span style="color:#fca5a5">' + esc((_RBXM_RULES[f.rule] || [f.rule, f.rule])[ru ? 0 : 1]) + '</span><br>'
                + '<code style="font-size:11px;color:#d1d5db;word-break:break-all">' + esc(f.snippet) + '</code></li>').join('');
            const counts = ['Script', 'LocalScript', 'ModuleScript'].filter(k => st[k]).map(k => k + ': ' + st[k]).join(', ');
            const ov = document.createElement('div');
            ov.id = 'rbxm-gate';
            ov.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:12px';
            ov.innerHTML = '<div style="background:#2c2c2e;border:1px solid ' + (danger ? '#ef4444' : '#59595b') + ';border-radius:12px;max-width:560px;width:100%;max-height:88vh;overflow:auto;padding:16px;color:#f3f4f6;font-size:14px">'
                + '<div style="font-size:17px;font-weight:700;margin-bottom:8px">' + (danger ? '⚠️ ' : '📜 ') + _gzT('Модель содержит скрипты', 'This model contains scripts') + '</div>'
                + '<div style="margin-bottom:8px">' + _gzT('Скриптов: ', 'Scripts: ') + '<b>' + st.total + '</b>' + (counts ? ' <span style="color:#9ca3af">(' + counts + ')</span>' : '') + '</div>'
                + (danger ? '<div style="background:#450a0a;border:1px solid #991b1b;border-radius:8px;padding:8px 10px;margin-bottom:10px"><b>'
                    + _gzT('Найдены потенциально опасные команды — проверьте код перед запуском:', 'Potentially dangerous commands found — review the code before running:')
                    + '</b><ul style="margin:6px 0 0 16px;padding:0">' + rows + '</ul></div>'
                  : '<div style="color:#9ca3af;margin-bottom:10px">' + _gzT('Опасных команд (require, loadstring, HttpService…) не найдено.', 'No dangerous commands (require, loadstring, HttpService…) found.') + '</div>')
                + (danger ? '<div style="color:#fca5a5;font-size:12px;margin-bottom:10px">' + _gzT('Для моделей с такими командами окно показывается всегда.', 'This prompt is always shown for models with such commands.') + '</div>'
                  : '<label style="display:flex;align-items:center;gap:8px;margin-bottom:12px;cursor:pointer"><input type="checkbox" id="rbxm-gate-skip"> ' + _gzT('Больше не показывать (кроме моделей с опасными командами)', 'Don\'t show again (except models with dangerous commands)') + '</label>')
                + '<div style="display:flex;gap:8px;justify-content:flex-end">'
                + '<button data-cancel style="background:#454547;color:#fff;border:0;border-radius:6px;padding:8px 16px;cursor:pointer">' + _gzT('Отмена', 'Cancel') + '</button>'
                + '<button data-ok style="background:' + (danger ? '#b91c1c' : '#16a34a') + ';color:#fff;border:0;border-radius:6px;padding:8px 16px;cursor:pointer">' + (danger ? _gzT('Всё равно импортировать', 'Import anyway') : _gzT('Импортировать', 'Import')) + '</button></div></div>';
            document.body.appendChild(ov);
            return await new Promise(resolve => {
                const done = async (ok) => {
                    const chk = ov.querySelector('#rbxm-gate-skip');
                    if (ok && chk && chk.checked) { try { localStorage.setItem('rsw_skip_script_warn', '1'); } catch (e) { /* ok */ } }
                    ov.remove();
                    if (ok) resolve(await confirmReq());
                    else { api('POST', '/api/import/rbxm/cancel', { token: r.token }); resolve(null); }
                };
                ov.querySelector('[data-ok]').onclick = () => done(true);
                ov.querySelector('[data-cancel]').onclick = () => done(false);
            });
        }

        async function afterRbxmImport(r) {
            if (r && r.needsConfirm) {
                r = await rbxmScriptGate(r);
                if (!r) return;
            }
            if (!r.ok) { notify(r.error || t('notify_error'), 'err'); return; }
            await loadTree();
            const roots = r.roots || [];
            if (roots.length) {
                // expand the path to the new objects and select them all
                let par = parentByRef[roots[0]];
                while (par !== undefined && par !== null && par !== -1) { expanded.add(par); par = parentByRef[par]; }
                selectedRefs = new Set(roots);
                selectedRef = roots[roots.length - 1];
                selAnchorRef = selectedRef;
                highlightSelected(selectedRef);
                renderTree();
                updateInventoryCount();
                const pr = await api('GET', '/api/instance/' + selectedRef);
                if (pr.ok) renderProps(pr);
            }
            notify(t('notify_rbxm_imported', { n: r.count }));
            const lg = r.lighting || [];
            if (lg.length) notify(_gzT('🌅 Небо/свет перенесены в Lighting: ', '🌅 Sky/lighting moved to Lighting: ') + lg.map(x => x.cls + (x.replaced ? _gzT(' (заменён прежний)', ' (replaced the old one)') : '')).join(', '), 'warn');
            if (r.warnings && r.warnings.length) notify(t('notify_rbxm_warn', { msg: r.warnings[0] }), 'warn');
        }

        function importRbxm() {
            if (window.AndroidBridge && typeof window.AndroidBridge.pickRbxlFile === 'function') {
                // The same SAF picker (type */*), but the result goes to /api/import/rbxm — see onAndroidFileImported.
                window._rbxmImportPending = true;
                window.AndroidBridge.pickRbxlFile();
                return;
            }
            const fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = '.rbxm';
            fileInput.style.display = 'none';
            document.body.appendChild(fileInput);
            fileInput.addEventListener('change', async function (event) {
                const file = event.target.files[0];
                document.body.removeChild(fileInput);
                if (!file) return;
                const formData = new FormData();
                formData.append('file', file);
                const parent = rbxmImportParent();
                if (parent !== null) formData.append('parent', String(parent));
                try {
                    const resp = await fetch('/api/import/rbxm/upload', { method: 'POST', body: formData });
                    await afterRbxmImport(await resp.json());
                } catch (err) {
                    console.error('rbxm import:', err);
                    notify(t('notify_error'), 'err');
                }
            });
            fileInput.click();   // synchronously, within the click — otherwise the browser will refuse
        }

        // Opening .rbxl/.rbxlx the OS-native way instead of /api/browse.
        function pickRbxlFileForOpen() {
            // IMPORTANT: there used to be blocking alert()s here between the click
            console.log('pickRbxlFileForOpen called. AndroidBridge=' +
                (typeof window.AndroidBridge) +
                ', pickRbxlFile=' +
                (window.AndroidBridge ? typeof window.AndroidBridge.pickRbxlFile : 'n/a'));

            if (window.AndroidBridge && typeof window.AndroidBridge.pickRbxlFile === 'function') {
                window.AndroidBridge.pickRbxlFile();
                return;
            }

            const fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = '.rbxl,.rbxlx';
            fileInput.style.display = 'none';
            document.body.appendChild(fileInput);

            fileInput.addEventListener('change', function (event) {
                const file = event.target.files[0];
                if (!file) {
                    document.body.removeChild(fileInput);
                    return;
                }

                console.log('selected file ' + file.name + ', size ' + file.size + ' bytes. Sending to /api/open/upload...');

                const formData = new FormData();
                formData.append('file', file);

                fetch('/api/open/upload', { method: 'POST', body: formData })
                    .then(response => response.json())
                    .then(data => {
                        document.body.removeChild(fileInput);
                        if (data.ok) {
                            window._rbxOrigin = null;
                            window._startMode = false;
                            hideStartScreen();
                            notify(t('notify_loaded_count', { n: data.count }));
                            loadTree();
                        } else {
                            notify(data.error || t('notify_error'), 'err');
                        }
                    })
                    .catch(err => {
                        document.body.removeChild(fileInput);
                        console.error('File upload error:', err);
                        notify(t('notify_error'), 'err');
                    });
            });

            // Called right away, synchronously, within the same click — without
            // alert()/await between them, otherwise the browser silently refuses.
            fileInput.click();
        }

        // Called from Kotlin (MainActivity.AndroidBridge) after
        window.onAndroidFileImported = async function (path, errMsg, shownName) {
            const wasRbxmImport = !!window._rbxmImportPending;
            window._rbxmImportPending = false;
            if (!path) {
                notify(errMsg || t('notify_error'), 'err');
                return;
            }
            if (wasRbxmImport) {
                const parent = rbxmImportParent();
                await afterRbxmImport(await api('POST', '/api/import/rbxm', { path: path, parent: parent }));
                return;
            }
            const r = await api('POST', '/api/open', { path: path, name: shownName || '' });
            if (r.ok) {
                window._rbxOrigin = null;
                window._startMode = false;
                hideStartScreen();
                notify(t('notify_loaded_count', { n: r.count }));
                loadTree();
            } else {
                notify(r.error || t('notify_error'), 'err');
            }
        };

        async function doSave(path) {
            const r = await api('POST', '/api/save', { path: path });
            if (!r.ok) { notify(r.error || t('notify_error'), 'err'); return; }
            // Android: the open file is an internal copy (imported_*.rbxl). We also rewrite the original chosen in the picker.
            try {
                if (window.AndroidBridge && typeof window.AndroidBridge.writeBackToSource === 'function') {
                    const wb = String(window.AndroidBridge.writeBackToSource(r.path || path));
                    if (wb === 'ok') { notify(t('notify_saved_original')); return; }
                    if (wb.indexOf('err:') === 0) {
                        notify(t('notify_save_original_failed', { err: wb.slice(4) }), 'err');
                        openFileBrowser('save');   // the original can't be overwritten (no write permission) — offer «Save as»
                        return;
                    }
                }
            } catch (e) { console.error('writeBackToSource:', e); }
            notify('💾 ' + r.path);
        }

        async function newProject(template, fromStart) {
            // Creates an empty scene on the server (a set of standard services
            if (!fromStart && !window._startMode && !confirm(t('confirm_discard_unsaved'))) return;
            const r = await api('POST', '/api/new', { template: (template === 'empty' ? 'empty' : 'baseplate') });
            if (!r.ok) {
                notify(r.error || t('notify_error'), 'err');
                return;
            }
            window._startMode = false;
            hideStartScreen();
            window._rbxOrigin = null;
            selectedRef = null;
            selectedRefs = new Set();
            expanded.clear();
            window._avatarMeshCache = {};
            await loadTree();
            notify(t('notify_new_scene'));
        }

        async function saveFile() {
            const r = await api('GET', '/api/status');
            if (!r.file) {
                openFileBrowser('save');
                return;
            }
            doSave(r.file);
        }

        // ============ DIALOGS ============

        // === The «File» menu (like the macOS menu bar): file and place actions in a single dropdown.
        // Drawn position:fixed over the page — the toolbar scrolls horizontally
        // (overflow), and a dropdown inside it would be clipped.
        function closeFileMenu() {
            const m = document.getElementById('file-menu');
            if (m) m.remove();
            const b = document.getElementById('file-menu-btn');
            if (b) b.classList.remove('open');
            document.removeEventListener('pointerdown', _fileMenuOutside, true);
        }

        function _fileMenuOutside(e) {
            const m = document.getElementById('file-menu');
            const b = document.getElementById('file-menu-btn');
            if (m && !m.contains(e.target) && !(b && b.contains(e.target))) closeFileMenu();
        }

        function toggleFileMenu(ev) {
            if (ev) ev.stopPropagation();
            if (document.getElementById('file-menu')) { closeFileMenu(); return; }
            if (!document.getElementById('file-menu-css')) {
                const st = document.createElement('style');
                st.id = 'file-menu-css';
                st.textContent =
                    '#file-menu{position:fixed;z-index:150;min-width:260px;max-width:92vw;padding:6px;border-radius:12px;' +
                    'background:rgba(49,49,51,.92);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);' +
                    'border:1px solid rgba(255,255,255,.12);box-shadow:0 14px 40px rgba(0,0,0,.5);color:#e8ebf3;' +
                    'font:14px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;animation:fmpop .12s ease-out}' +
                    '@keyframes fmpop{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}' +
                    '#file-menu .fm-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:7px;cursor:pointer;white-space:nowrap}' +
                    '#file-menu .fm-item:hover,#file-menu .fm-item:active{background:#0a84ff;color:#fff}' +
                    '#file-menu .fm-item.dis{opacity:.4;cursor:default}' +
                    '#file-menu .fm-item.dis:hover{background:transparent;color:inherit}' +
                    '#file-menu .fm-ico{width:20px;text-align:center}' +
                    '#file-menu .fm-lbl{flex:1}' +
                    '#file-menu .fm-hint{opacity:.55;font-size:12px;margin-left:18px}' +
                    '#file-menu .fm-sep{height:1px;margin:5px 8px;background:rgba(255,255,255,.14)}' +
                    '#file-menu-btn.open{background:#0a84ff !important}';
                document.head.appendChild(st);
            }
            const fromRoblox = !!window._rbxOrigin;   // Save — for files only: a place from Roblox is saved via «Save as»
            const items = [
                { ico: '🆕', k: 'menu_new', act: () => newProject() },
                'sep',
                { ico: '📂', k: 'menu_open_file', hint: 'Ctrl+O', act: () => openFileBrowser('open') },
                { ico: '⬇', k: 'menu_open_roblox', act: () => showStartScreen(false) },
                'sep',
                { ico: '💾', k: 'menu_save', hint: fromRoblox ? t('menu_save_note') : 'Ctrl+S', dis: fromRoblox, act: () => saveFile() },
                { ico: '💾', k: 'menu_save_as', hint: '⇧Ctrl+S', act: () => openFileBrowser('save') },
                'sep',
                { ico: '📥', k: 'menu_import', act: () => importRbxm() },
                { ico: '📤', k: 'menu_export', act: () => exportSelectedRbxm() },
            ];
            const menu = document.createElement('div');
            menu.id = 'file-menu';
            menu.setAttribute('role', 'menu');
            for (const it of items) {
                if (it === 'sep') {
                    const s = document.createElement('div'); s.className = 'fm-sep'; menu.appendChild(s); continue;
                }
                const row = document.createElement('div');
                row.className = 'fm-item' + (it.dis ? ' dis' : '');
                row.setAttribute('role', 'menuitem');
                row.innerHTML = '<span class="fm-ico">' + it.ico + '</span><span class="fm-lbl">' + esc(t(it.k)) +
                    '</span>' + (it.hint ? '<span class="fm-hint">' + esc(it.hint) + '</span>' : '');
                if (!it.dis) row.addEventListener('click', () => { closeFileMenu(); it.act(); });
                menu.appendChild(row);
            }
            document.body.appendChild(menu);
            const btn = document.getElementById('file-menu-btn');
            if (btn) {
                btn.classList.add('open');
                const r = btn.getBoundingClientRect();
                const w = menu.offsetWidth;
                menu.style.top = (r.bottom + 6) + 'px';
                menu.style.left = Math.max(6, Math.min(r.left, window.innerWidth - w - 6)) + 'px';
            }
            document.addEventListener('pointerdown', _fileMenuOutside, true);
        }

        function showAddDialog() {
            // Built-in list: the fallback when /api/class_meta is unavailable (old server / no metadata) and the
            // source of emulator-specific entries (SpherePart, Fire, Smoke, ...) that Studio's metadata lacks.
            const LEGACY_CLS = [
                'Part', 'WedgePart', 'SpherePart', 'MeshPart', 'Seat', 'VehicleSeat', 'TrussPart', 'SpawnLocation', 'Model', 'Folder',
                'Script', 'LocalScript', 'ModuleScript', 'RemoteEvent', 'RemoteFunction',
                'BindableEvent', 'BindableFunction', 'ScreenGui', 'Frame', 'TextLabel',
                'TextButton', 'TextBox', 'ImageLabel', 'ImageButton', 'Sound',
                'ParticleEmitter', 'Attachment', 'Fire', 'Smoke', 'PointLight', 'SpotLight',
                'SurfaceLight', 'NumberValue', 'StringValue', 'BoolValue', 'IntValue',
                'Animation', 'Tool', 'Camera'
            ];
            if (!document.getElementById('add-grid-css')) {
                const st = document.createElement('style');
                st.id = 'add-grid-css';
                st.textContent =
                    '#add-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:6px;max-height:44vh;overflow-y:auto;padding:2px}' +
                    '#add-grid .add-cat{grid-column:1/-1;font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:.04em;padding:6px 2px 0}' +
                    '#add-grid .add-tile{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 4px;border-radius:8px;' +
                    'background:#454547;border:2px solid transparent;cursor:pointer;text-align:center;font-size:11px;line-height:1.15;word-break:break-word}' +
                    '#add-grid .add-tile:hover{background:#59595b}' +
                    '#add-grid .add-tile.sel{border-color:#0a84ff;background:#565658}' +
                    '#add-grid .add-tile img{width:28px;height:28px;image-rendering:auto}' +
                    '#add-grid .add-tile .ph{width:28px;height:28px}';
                document.head.appendChild(st);
            }
            showModal(
                '<h3>' + t('tb_add') + '</h3>' +
                '<input id="add-search" placeholder="' + _escAttr(t('add_search_ph')) + '" oninput="addFilterClasses()">' +
                '<div id="add-grid"></div>' +
                '<input id="add-cls" type="hidden" value="Part">' +
                '<input id="add-name" placeholder="' + t('add_name_ph') + '" value="NewPart" oninput="this.dataset.edited=1">' +
                '<p style="font-size:11px;color:#9ca3af;margin-top:4px">' + t('add_parent_label') + ' ' +
                (selectedRef !== null ? 'ref ' + selectedRef : 'Workspace') + '</p>' +
                '<div class="modal-row">' +
                '<button onclick="doAdd()" style="background:#065f46">' + t('btn_add') + '</button>' +
                '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                '</div>'
            );
            // groups: [{cat: 'Parts' | null, classes: [..]}]. Without metadata — one flat alphabetical group, as before.
            const buildGroups = (meta) => {
                if (!meta || !meta.length) return [{ cat: null, classes: LEGACY_CLS.slice().sort() }];
                const byCat = new Map();
                const seen = new Set();
                for (const m of meta) {
                    if (!byCat.has(m.category)) byCat.set(m.category, []);
                    byCat.get(m.category).push(m.name);
                    seen.add(m.name);
                }
                // entries of the built-in list that Studio's metadata does not offer stay available (no regression)
                const extra = LEGACY_CLS.filter(c => !seen.has(c));
                if (extra.length) byCat.set('Other', extra.sort());
                return Array.from(byCat, ([cat, classes]) => ({ cat, classes }));
            };
            const render = (groups) => {
                const grid = document.getElementById('add-grid');
                if (!grid) return;   // the window was closed while the metadata was loading
                const cur = document.getElementById('add-cls').value;
                grid.innerHTML = groups.map(g =>
                    (g.cat ? '<div class="add-cat" data-cat="' + _escAttr(g.cat) + '">' + esc(g.cat) + '</div>' : '') +
                    g.classes.map(c =>
                        '<div class="add-tile' + (c === cur ? ' sel' : '') + '" data-cls="' + c + '" onclick="addPickClass(\'' + c + '\')">' +
                        '<div class="ph"></div><span>' + c + '</span></div>').join('')).join('');
                addFilterClasses();
                // icons are loaded after the window is shown (one request; cached for the session)
                const names = groups.flatMap(g => g.classes);
                const fill = (icons) => {
                    document.querySelectorAll('#add-grid .add-tile').forEach(el => {
                        const src = icons[el.dataset.cls];
                        const ph = el.querySelector('.ph');
                        if (src && ph) {
                            const img = document.createElement('img');
                            img.src = src;
                            img.onerror = () => { img.style.visibility = 'hidden'; };
                            ph.replaceWith(img);
                        }
                    });
                };
                if (window._addIconsFor && names.every(n => n in window._addIconsFor)) fill(window._addIconsFor);
                else api('GET', '/api/class_icons?classes=' + names.join(',')).then(r => {
                    if (r && r.ok) { window._addIconsFor = Object.assign(window._addIconsFor || {}, r.icons); fill(window._addIconsFor); }
                }).catch(e => console.warn('class_icons:', e));
            };
            render(buildGroups(window._addMeta));   // immediately: cached metadata, or the built-in list
            if (!window._addMeta) {
                api('GET', '/api/class_meta').then(r => {
                    if (r && r.ok && r.classes && r.classes.length) { window._addMeta = r.classes; render(buildGroups(r.classes)); }
                }).catch(e => console.warn('class_meta:', e));
            }
        }

        function addPickClass(cls) {
            document.getElementById('add-cls').value = cls;
            document.querySelectorAll('#add-grid .add-tile').forEach(el => el.classList.toggle('sel', el.dataset.cls === cls));
            const nm = document.getElementById('add-name');
            if (nm && !nm.dataset.edited) nm.value = 'New' + cls;
        }

        function addFilterClasses() {
            const q = (document.getElementById('add-search').value || '').trim().toLowerCase();
            let lastCat = null, anyInCat = false;
            const flush = () => { if (lastCat) lastCat.style.display = (!q || anyInCat) ? '' : 'none'; };
            document.querySelectorAll('#add-grid > *').forEach(el => {
                if (el.classList.contains('add-cat')) { flush(); lastCat = el; anyInCat = false; return; }
                const show = !q || el.dataset.cls.toLowerCase().includes(q);
                el.style.display = show ? '' : 'none';
                if (show) anyInCat = true;
            });
            flush();
        }

        async function doAdd() {
            const cls = document.getElementById('add-cls').value;
            const name = document.getElementById('add-name').value || 'New' + cls;
            closeModal();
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
            const body = { class: cls, name: name, parent: parent };
            // Seat/VehicleSeat/TrussPart: without a position the server put them at (0,5,0) — a 2x10x2 ladder covered the spawn point
            // (the character appeared inside it), and the seat hung in the air. We place it in front of the camera, bottom on the ground.
            const _halfH = { Seat: 0.5, VehicleSeat: 0.5, TrussPart: 5 }[cls];
            if (_halfH !== undefined) {
                const lx = -Math.sin(spherical.theta), lz = -Math.cos(spherical.theta);   // where the camera looks horizontally
                // each next such part goes to the right of the previous one so that a Seat and a ladder don't end up inside each other
                const side = (window._addSpread = ((window._addSpread || 0) + 1)) - 1;
                const rx = lz * -1, rz = lx;   // to the right of the view
                const px = target.x + lx * 10 + rx * 6 * (side % 4), pz = target.z + lz * 10 + rz * 6 * (side % 4);
                // ground height at this point (on a baseplate the spawn pad under the feet is above the slab: a part at y=0.5 ended up inside it)
                let gy = 0;
                try {
                    const rc = new THREE.Raycaster(new THREE.Vector3(px, 1000, pz), new THREE.Vector3(0, -1, 0));
                    const hit = rc.intersectObjects(Object.values(sceneObjs).filter(o => o.userData && o.userData.ref !== undefined), true)[0];
                    if (hit) gy = hit.point.y;
                } catch (e) { /* no ground under the point — place at y=0 */ }
                body.px = Math.round(px * 10) / 10;
                body.pz = Math.round(pz * 10) / 10;
                body.py = Math.round((gy + _halfH) * 100) / 100;
            }
            const r = await api('PUT', '/api/instance', body);
            if (r.ok) {
                notify('✅ ' + cls);
                loadTree();
                _psSchedule();
            } else {
                notify(r.error || t('notify_error'), 'err');
            }
        }

        async function deleteSelected() {
            if (selectedRef === null) {
                notify(t('notify_not_selected'), 'warn');
                return;
            }
            const r = await api('DELETE', '/api/instance/' + selectedRef);
            _psSchedule();
            if (r.ok) {
                notify(t('notify_deleted'));
                selectedRef = null;
                selectedRefs = new Set();
                loadTree();
            }
        }

        // ===== Downloading places from Roblox — like Studio's start screen =====
        // The account's Experiences list (cards), click → the place is downloaded and
        // opened in the editor. Requires a login (Account). The fallback
        // path — by Place ID. After edits — ☁ Publish: Universe/Place ID
        // are filled in from what was opened.
        let _experiences = [];
        window._rbxOrigin = null;
        window._rbxPendingName = '';

        function _escAttr(s) { return esc(s).replace(/"/g, '&quot;'); }

        let _recents = [];
        window._startMode = false;   // true — the start screen at launch: no «lose the scene?» questions

        function _confirmDiscardForOpen() {
            return window._startMode || confirm(t('dl_discard'));
        }

        function _fmtDate(iso) {
            if (!iso) return '';
            const d = new Date(iso);
            return isNaN(d) ? '' : d.toLocaleString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        }

        // ---- Start screen (like Studio's): sections on the left, cards on the right ----
        let _stView = 'home', _stQuery = '';
        let _stExp = { ok: false };          // the /api/roblox/experiences response
        let _stArch = null;                  // the ...?archived=1 response (loaded on the first visit to Archive)
        let _stWho = '';
        let _stStudio = { ok: false, games: [] };   // the /api/studio/games response

        function _startVisible() {
            const el = document.getElementById('start-screen');
            return !!(el && el.classList.contains('show'));
        }

        function hideStartScreen() {
            const el = document.getElementById('start-screen');
            if (el) el.classList.remove('show');
        }

        function _stTileFail(img) {
            // The first failure is often temporary (slow DNS/CDN, the server answers 502): try once more, and only then a placeholder
            if (!img._retried) {
                img._retried = true;
                setTimeout(() => { if (img.isConnected) img.src = img.src.replace(/&_r=\d+$/, '') + '&_r=' + Date.now(); }, 1500);
                return;
            }
            if (!window._stThumbDiag) {   // the reason — once, not for every card
                window._stThumbDiag = true;
                fetch(img.src).then(r => r.text().then(tx =>
                    console.error('thumb HTTP ' + r.status + ': ' + tx.slice(0, 300))))
                    .catch(e => console.error('thumb fetch: ' + e));
            }
            const d = document.createElement('div');
            d.className = 'st-tile';
            d.textContent = img.getAttribute('data-glyph') || '🌐';
            img.replaceWith(d);
        }

        function _stTile(icon, glyph, extra) {
            return icon
                ? '<img class="st-tile" src="/api/roblox/thumb?u=' + encodeURIComponent(icon) + '" data-src="' + _escAttr(icon) +
                  '" data-glyph="' + _escAttr(glyph) + '" onerror="_stTileFail(this)" referrerpolicy="no-referrer">'
                : '<div class="st-tile' + (extra ? ' ' + extra : '') + '">' + glyph + '</div>';
        }

        function _stCard(onclick, tile, pill, name, sub1, sub2, dotsIdx) {
            return '<div class="st-card" onclick="' + onclick + '">' + tile +
                '<div class="st-meta"><span class="st-pill">' + pill + '</span>' +
                (dotsIdx !== undefined ? '<button class="st-dots" title="' + _escAttr(t('st_menu')) + '" onclick="event.stopPropagation(); removeRecent(' + dotsIdx + ')">⋮</button>' : '') +
                '</div>' +
                '<div class="st-name">' + esc(name) + '</div>' +
                (sub1 ? '<div class="st-sub">' + esc(sub1) + '</div>' : '') +
                (sub2 ? '<div class="st-sub">' + esc(sub2) + '</div>' : '') + '</div>';
        }

        function _stMatch(name) {
            return !_stQuery || String(name).toLowerCase().indexOf(_stQuery) >= 0;
        }

        function _stExpList() { return (_stExp && _stExp.ok && _stExp.experiences) || []; }

        function _stRecentCards(limit) {
            let html = '', n = 0;
            _recents.forEach((x, i) => {
                if (!_stMatch(x.name) || (limit && n >= limit)) return;
                n++;
                const sub1 = x.opened ? t('st_opened', { d: _fmtDate(x.opened) }) : '';
                if (x.kind === 'roblox') {
                    const e = _stExpList().find(y => String(y.placeId) === String(x.placeId));
                    const pill = e ? (e.private ? '🔒 ' + t('exp_private') : '🌐 ' + t('exp_public')) : '🌐 ' + t('start_roblox');
                    html += _stCard('openRecent(' + i + ')', _stTile(e && e.icon, '🌐'), pill, x.name, sub1, e ? e.owner : '', i);
                } else {
                    html += _stCard('openRecent(' + i + ')', _stTile(null, '📄'), '💾 ' + t('st_local'), x.name, sub1, '', i);
                }
            });
            return html;
        }

        function _stExpCards(list) {
            let html = '';
            list.forEach((x, i) => {
                if (!_stMatch(x.name)) return;
                html += _stCard('openExperience(' + i + ')', _stTile(x.icon, '🌐'), (x.group ? '👥 ' : '') + (x.private ? '🔒 ' + t('exp_private') : '🌐 ' + t('exp_public')),
                    x.name, x.updated ? t('st_modified', { d: _fmtDate(x.updated) }) : '', x.owner);
            });
            return html;
        }

        function _stStudioCards() {
            let html = '';
            ((_stStudio && _stStudio.games) || []).forEach((x, i) => {
                if (!_stMatch(x.name)) return;
                html += _stCard('openStudioGame(' + i + ')', _stTile(x.icon, '🎮'), '🎮 ' + t('st_studio_pill'),
                    x.name, x.updated ? t('st_modified', { d: _fmtDate(x.updated) }) : '', x.owner);
            });
            return html;
        }

        function _stStudioBlock() {
            const cards = _stStudioCards();
            const emptyKey = (_stStudio && _stStudio.needLogin) ? 'st_studio_login'
                : (_stStudio && _stStudio.auto) ? 'st_studio_none_auto' : 'st_studio_empty';
            let h = cards ? '<div class="st-grid">' + cards + '</div>'
                : '<p class="st-msg">' + t(emptyKey) + '</p>';
            if (_stStudio && _stStudio.groupError) h += '<p class="st-msg">' + t('st_studio_group_err', { err: esc(_stStudio.groupError) }) + '</p>';
            return h;
        }

        function openStudioGame(i) {
            const x = _stStudio && _stStudio.games && _stStudio.games[i];
            if (!x || !_confirmDiscardForOpen()) return;
            window._rbxPendingName = x.name;
            loadPlaceFromRoblox(x.placeId, x.universeId || '');
        }

        function _stTemplateCards() {
            return _stCard("startNew('baseplate')", _stTile(null, '🏠', 'tpl'), '🧩 ' + t('st_tpl_sub'), t('st_tpl_base'), '', '') +
                _stCard("startNew('empty')", _stTile(null, '⬜'), '🧩 ' + t('st_tpl_sub'), t('st_tpl_empty'), '', '');
        }

        function _stExpBlock(resp, isArchive) {
            if (resp && resp.ok) {
                const list = resp.experiences || [];
                const cards = isArchive ? _stArchCards() : _stExpCards(list);
                return cards ? '<div class="st-grid">' + cards + '</div>' : '<p class="st-msg">' + t('exp_empty') + '</p>';
            }
            if (resp && resp.needLogin) {
                return '<p class="st-msg">' + t('exp_login_needed') + '</p>' +
                    '<button class="st-btn" onclick="showAccountDialog()">' + t('tb_account') + '</button>';
            }
            return '<p class="st-msg">' + t('start_err', { err: esc((resp && resp.error) || '—') }) + '</p>';
        }

        function _stArchCards() {
            let html = '';
            ((_stArch && _stArch.experiences) || []).forEach((x, i) => {
                if (!_stMatch(x.name)) return;
                html += _stCard('openArchived(' + i + ')', _stTile(x.icon, '🗄'), x.private ? '🔒 ' + t('exp_private') : '🌐 ' + t('exp_public'),
                    x.name, x.updated ? t('st_modified', { d: _fmtDate(x.updated) }) : '', x.owner);
            });
            return html;
        }

        function _stRenderSide() {
            const nav = (v, ico, label) => '<button class="st-nav' + (_stView === v ? ' active' : '') + '" onclick="setStartView(\'' + v + '\')">' +
                '<span class="st-ico">' + ico + '</span><span class="st-lbl">' + label + '</span></button>';
            document.getElementById('st-side').innerHTML =
                '<div class="st-logo">Roblox Studio Web</div>' +
                '<button class="st-nav" onclick="startNew(\'baseplate\')"><span class="st-plus">+</span><span class="st-lbl">' + t('st_new') + '</span></button>' +
                nav('studio', '🎮', (_stStudio && _stStudio.title) || t('st_studio')) +
                nav('recents', '🕘', t('st_recents')) + nav('home', '🏠', t('st_home')) +
                nav('experiences', '📁', t('st_experiences')) + nav('templates', '🗂', t('st_templates')) +
                nav('archive', '🗄', t('st_archive'));
        }

        function _stRenderContent() {
            const c = document.getElementById('st-content');
            if (!c) return;
            let h = '';
            if (_stView === 'home') {
                h += '<div class="st-h1">' + (_stWho ? t('start_welcome', { name: esc(_stWho) }) : t('start_title')) + '</div>' +
                    '<div class="st-banner"><h3>' + t('st_banner_t') + '</h3><p>' + t('st_banner_p') + '</p><div class="st-row">' +
                    '<button class="st-btn" onclick="startOpenFile()">' + t('start_open') + '</button>' +
                    '<button class="st-btn sec" onclick="showDownloadPlaceDialog()">' + t('exp_by_id') + '</button></div></div>';
                if (_stStudio && _stStudio.configured) h += '<div class="st-h2">🎮 ' + esc(_stStudio.title || t('st_studio')) + '</div>' + _stStudioBlock();
                const rc = _stRecentCards(8);
                h += '<div class="st-h2">' + t('st_recent_h') + '</div>' + (rc ? '<div class="st-grid">' + rc + '</div>' : '<p class="st-msg">' + t('exp_empty') + '</p>');
                h += '<div class="st-h2">' + t('st_tpl_h') + '</div><div class="st-grid">' + _stTemplateCards() + '</div>';
            } else if (_stView === 'studio') {
                h += '<div class="st-h1">🎮 ' + esc((_stStudio && _stStudio.title) || t('st_studio')) + '</div>' + _stStudioBlock();
            } else if (_stView === 'recents') {
                const rc = _stRecentCards(0);
                h += '<div class="st-h1">' + t('st_recents') + '</div>' + (rc ? '<div class="st-grid">' + rc + '</div>' : '<p class="st-msg">' + t('exp_empty') + '</p>');
            } else if (_stView === 'experiences') {
                h += '<div class="st-h1">' + t('st_experiences') + '</div>' + _stExpBlock(_stExp, false);
            } else if (_stView === 'templates') {
                h += '<div class="st-h1">' + t('st_templates') + '</div><div class="st-grid">' + _stTemplateCards() + '</div>';
            } else if (_stView === 'archive') {
                h += '<div class="st-h1">' + t('st_archive') + '</div>' +
                    (_stArch ? _stExpBlock(_stArch, true) : '<p class="st-msg">' + t('exp_loading') + '</p>');
            }
            c.innerHTML = h;
        }

        function _stEnsureDom() {
            let el = document.getElementById('start-screen');
            if (el) return el;
            el = document.createElement('div');
            el.id = 'start-screen';
            el.innerHTML = '<div class="st-side" id="st-side"></div>' +
                '<div class="st-main"><div class="st-top">' +
                '<input class="st-search" id="st-search" placeholder="' + _escAttr(t('exp_search')) + '" oninput="_stQuery = this.value.trim().toLowerCase(); _stRenderContent()">' +
                '<button class="st-btn sec" title="' + _escAttr(t('st_refresh')) + '" onclick="_stLoad()">↻</button>' +
                '<button class="st-btn sec" onclick="startOpenFile()">' + t('start_open') + '</button>' +
                '<button class="st-btn sec" onclick="showDownloadPlaceDialog()">' + t('exp_by_id') + '</button>' +
                '<button class="st-btn sec" onclick="hideStartScreen()">✕ ' + t('st_close') + '</button>' +
                '</div><div id="st-content"></div></div>';
            document.body.appendChild(el);
            return el;
        }

        async function _stLoad() {
            const safe = (p, fallback) => p.catch(() => fallback);
            const c = document.getElementById('st-content');
            if (c) c.innerHTML = '<p class="st-msg">' + t('exp_loading') + '</p>';
            const [rec, exp, me, studio] = await Promise.all([
                safe(api('GET', '/api/recents'), {}),
                safe(api('GET', '/api/roblox/experiences'), { ok: false, error: '—' }),
                safe(api('GET', '/api/roblox/me'), {}),
                safe(api('GET', '/api/studio/games'), { ok: false, games: [] })
            ]);
            _stStudio = studio || { ok: false, games: [] };
            _recents = (rec && rec.ok && rec.recents) || [];
            _stExp = exp || { ok: false };
            _stWho = (me && me.ok && me.loggedIn) ? (me.displayName || me.name || '') : '';
            _stArch = null;
            _stRenderSide();
            _stRenderContent();
            if (_stView === 'archive') _stLoadArchive();
        }

        async function _stLoadArchive() {
            _stArch = await api('GET', '/api/roblox/experiences?archived=1').catch(() => ({ ok: false, error: '—' }));
            if (_stView === 'archive') _stRenderContent();
        }

        function setStartView(v) {
            _stView = v;
            _stRenderSide();
            _stRenderContent();
            if (v === 'archive' && !_stArch) _stLoadArchive();
            const m = document.querySelector('#start-screen .st-main');
            if (m) m.scrollTop = 0;
        }

        // isStartup=true — shown at launch (see DOMContentLoaded below).
        function showStartScreen(isStartup) {
            window._startMode = !!isStartup;
            const el = _stEnsureDom();
            closeModal();
            _stView = 'home';          // as in Studio: the screen always opens on Home
            _stQuery = '';
            const si = document.getElementById('st-search');
            if (si) si.value = '';
            el.classList.add('show');
            _stRenderSide();
            return _stLoad();
        }

        function startNew(tpl) {
            if (!_confirmDiscardForOpen()) return;
            newProject(tpl, true);
        }

        function startOpenFile() {
            // file selection must be called synchronously from a click; the screen is hidden after a successful open
            openFileBrowser('open');
        }

        async function removeRecent(i) {
            const x = _recents[i];
            if (!x || !confirm(t('st_remove'))) return;
            const r = await api('POST', '/api/recents/remove', x.kind === 'roblox'
                ? { kind: 'roblox', placeId: x.placeId } : { kind: 'file', path: x.path });
            if (r.ok) {
                _recents.splice(i, 1);
                _stRenderContent();
            } else {
                notify(r.error || t('notify_error'), 'err');
            }
        }

        function openArchived(i) {
            const x = _stArch && _stArch.experiences && _stArch.experiences[i];
            if (!x || !_confirmDiscardForOpen()) return;
            window._rbxPendingName = x.name;
            loadPlaceFromRoblox(x.placeId, x.universeId);
        }

        async function openRecent(i) {
            const x = _recents[i];
            if (!x) return;
            if (!_confirmDiscardForOpen()) return;
            if (x.kind === 'roblox') {
                window._rbxPendingName = x.name;
                loadPlaceFromRoblox(x.placeId, x.universeId || '');   // always a fresh version
                return;
            }
            const r = await api('POST', '/api/open', { path: x.path });
            if (r.ok) {
                hideStartScreen();
                window._rbxOrigin = null;
                window._startMode = false;
                selectedRef = null;
                selectedRefs = new Set();
                expanded.clear();
                window._avatarMeshCache = {};
                await loadTree();
                notify(t('notify_loaded_count', { n: r.count }));
            } else {
                notify(r.error || t('notify_error'), 'err');
            }
        }

        async function openExperience(i) {
            const x = _stExpList()[i];
            if (!x) { console.error('openExperience: no element #' + i); return; }
            if (!_confirmDiscardForOpen()) return;
            window._rbxPendingName = x.name;
            console.log('openExperience:', x.name, x.placeId, x.universeId);
            const pr = await api('GET', '/api/roblox/experience/places?universeId=' + x.universeId + '&rootPlaceId=' + x.placeId);
            if (pr.ok && pr.places && pr.places.length > 1) {
                let h = '<h3>' + esc(x.name) + '</h3><p style="opacity:.8">' + t('exp_pick_place') + '</p>' +
                    '<div style="display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow-y:auto">';
                pr.places.forEach((p) => {
                    h += '<button onclick="loadPlaceFromRoblox(' + Number(p.id) + ',' + Number(x.universeId) + ')" style="text-align:left">' +
                        (p.root ? '⭐ ' : '') + esc(p.name) + ' <span style="opacity:.6">(' + Number(p.id) + ')</span></button>';
                });
                h += '</div><div class="modal-row"><button onclick="closeModal()">←</button>' +
                    '<button onclick="closeModal()">' + t('btn_cancel') + '</button></div>';
                showModal(h);
                return;
            }
            loadPlaceFromRoblox(x.placeId, x.universeId);
        }

        // === A spinner while a place/file loads
        function showLoading(text) {
            if (!document.getElementById('rsw-loading-css')) {
                const st = document.createElement('style');
                st.id = 'rsw-loading-css';
                st.textContent =
                    '#rsw-loading{position:fixed;inset:0;z-index:5000;display:none;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:rgba(18,18,20,.72);color:#fff;font:600 15px/1.3 sans-serif;text-align:center;padding:20px;touch-action:none}' +
                    '#rsw-loading.show{display:flex}#rsw-loading .rsw-load-text{white-space:pre-line}' +
                    '#rsw-loading .rsw-spin{width:54px;height:54px;border-radius:50%;border:5px solid rgba(255,255,255,.25);border-top-color:#fff;animation:rswspin .8s linear infinite}' +
                    '@keyframes rswspin{to{transform:rotate(360deg)}}';
                document.head.appendChild(st);
            }
            let el = document.getElementById('rsw-loading');
            if (!el) {
                el = document.createElement('div');
                el.id = 'rsw-loading';
                el.innerHTML = '<div class="rsw-spin"></div><div class="rsw-load-text"></div>';
                document.body.appendChild(el);
            }
            el.querySelector('.rsw-load-text').textContent = text || '';
            el.classList.add('show');
        }

        function hideLoading() {
            const el = document.getElementById('rsw-loading');
            if (el) el.classList.remove('show');
        }

        // Places (worlds) of the open experience: a list from Roblox and switching for editing (like Game Explorer in Studio).
        async function showPlacesDialog() {
            const o = window._rbxOrigin;
            if (!o || !o.universeId) {
                showModal('<h3>' + t('pl_title') + '</h3><p style="opacity:.85">' + t('pl_none') + '</p>' +
                    '<div class="modal-row"><button onclick="closeModal()">OK</button></div>');
                return;
            }
            showModal('<h3>' + t('pl_title') + '</h3><p style="opacity:.8">' + t('pl_loading') + '</p>');
            const pr = await api('GET', '/api/roblox/experience/places?universeId=' + encodeURIComponent(o.universeId) +
                '&rootPlaceId=' + encodeURIComponent(o.placeId || ''));
            if (!pr.ok || !pr.places) {
                showModal('<h3>' + t('pl_title') + '</h3><p style="color:#f87171">' + esc(pr.error || t('notify_error')) + '</p>' +
                    '<div class="modal-row"><button onclick="closeModal()">OK</button></div>');
                return;
            }
            let h = '<h3>' + t('pl_title') + '</h3>' + (o.name ? '<p style="opacity:.8">' + esc(o.name) + '</p>' : '') +
                '<div style="display:flex;flex-direction:column;gap:6px;max-height:50vh;overflow-y:auto">';
            pr.places.forEach((p) => {
                const cur = String(p.id) === String(o.placeId);
                h += '<button ' + (cur ? 'disabled ' : '') + 'onclick="switchPlace(' + Number(p.id) + ')" style="text-align:left">' +
                    (cur ? '✔ ' : (p.root ? '⭐ ' : '')) + esc(p.name) + ' <span style="opacity:.6">(' + Number(p.id) + ')' +
                    (cur ? ' — ' + t('pl_current') : '') + '</span></button>';
            });
            h += '</div><p style="opacity:.7;font-size:12px">' + t('pl_note') + '</p>' +
                '<div class="modal-row"><button onclick="closeModal()">' + t('btn_cancel') + '</button></div>';
            showModal(h);
        }

        function switchPlace(placeId) {
            const o = window._rbxOrigin;
            if (!o) return;
            if (isPlaying) stopPlay();
            window._rbxPendingName = o.name || '';
            loadPlaceFromRoblox(placeId, o.universeId);
        }

        // TeleportService:Teleport(placeId) from Lua: stop the game, download another place (from the same universe as the
        // open one) and start again. stopPlay closes the Lua VM, so from a Lua call we do it deferred.
        let _teleporting = false;
        function luaTeleportToPlace(placeId) {
            placeId = Math.floor(Number(placeId));
            if (!placeId || placeId < 1 || _teleporting || !isPlaying) return false;
            _teleporting = true;
            const uni = (window._rbxOrigin && window._rbxOrigin.universeId) || '';
            setTimeout(async () => {
                try {
                    stopPlay();
                    window._rbxPendingName = '';
                    await loadPlaceFromRoblox(placeId, uni);
                    if (window._rbxOrigin && String(window._rbxOrigin.placeId) === String(placeId)) startPlay();
                } catch (e) {
                    console.error('teleport:', e);
                    notify(String(e), 'err');
                } finally {
                    _teleporting = false;
                }
            }, 0);
            return true;
        }

        async function loadPlaceFromRoblox(placeId, universeId, version) {
            closeModal();
            const _nm = window._rbxPendingName || '';
            showLoading(t('dl_loading') + (_nm ? '\n' + _nm : ''));
            try {
                const r = await api('POST', '/api/open/place', {
                    place_id: placeId, universe_id: universeId || '', version: version || '',
                    name: _nm
                });
                if (r.ok) {
                    hideStartScreen();
                    window._startMode = false;
                    window._rbxOrigin = {
                        placeId: r.place_id,
                        universeId: r.universe_id || universeId || '',
                        name: window._rbxPendingName || ''
                    };
                    window._rbxPendingName = '';
                    selectedRef = null;
                    selectedRefs = new Set();
                    expanded.clear();
                    window._avatarMeshCache = {};
                    await loadTree();
                    notify(t('dl_ok', { n: r.count }));
                } else {
                    notify(r.error || t('notify_error'), 'err');
                }
            } catch (e) {
                console.error('loadPlaceFromRoblox:', e);
                notify(String(e), 'err');
            } finally {
                hideLoading();
            }
        }


        // === The «Sign in to Roblox» panel at launch if the account isn't connected
        function _loginPromptVisible() {
            const el = document.getElementById('login-prompt');
            return !!(el && el.classList.contains('show'));
        }

        function hideLoginPrompt(never) {
            const el = document.getElementById('login-prompt');
            if (el) el.classList.remove('show');
            const cb = document.getElementById('lp-never');
            if (never || (cb && cb.checked)) {
                try { localStorage.setItem('rsw-login-never', '1'); } catch (e) { emuWarn('swallow:localStorage.setItem:13227', 'localStorage.setItem: ' + _errText(e) + ''); }
            }
            if (_pendingUpdateRelease) showUpdatePrompt();
        }

        function lpLoginAndroid() {
            try { window.AndroidBridge.loginToRoblox(); } catch (e) { console.error('loginToRoblox:', e); }
        }

        async function lpSaveCookie() {
            const el = document.getElementById('lp-cookie');
            const val = el ? el.value.trim() : '';
            if (!val) { notify(t('cookie_bad'), 'err'); return; }
            const r = await api('POST', '/api/roblox/cookie', { cookie: val });
            if (el) el.value = '';
            if (r.ok) {
                hideLoginPrompt();
                notify(t('cookie_ok', { name: r.name || '' }));
                if (_startVisible()) _stLoad();
            } else {
                notify(r.error || t('cookie_bad'), 'err');
            }
        }

        function showLoginPrompt() {
            if (!document.getElementById('login-prompt-css')) {
                const st = document.createElement('style');
                st.id = 'login-prompt-css';
                st.textContent =
                    '#login-prompt{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(16,16,18,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}' +
                    '#login-prompt.show{display:flex;animation:lpfade .25s ease}' +
                    '@keyframes lpfade{from{opacity:0}to{opacity:1}}' +
                    '@keyframes lppop{from{transform:translateY(14px) scale(.97);opacity:0}to{transform:none;opacity:1}}' +
                    '#login-prompt .lp-card{width:100%;max-width:400px;max-height:94vh;overflow-y:auto;border-radius:12px;background:#2c2c2e;color:#f3f4f6;border:1px solid #454547;box-shadow:0 24px 70px rgba(0,0,0,.55);animation:lppop .3s ease}' +
                    '#login-prompt .lp-hero{padding:26px 22px 20px;text-align:center;color:#fff;background:linear-gradient(135deg,#565658 0%,#0a84ff 100%);border-radius:12px 12px 0 0}' +
                    '#login-prompt .lp-logo{width:64px;height:64px;margin:0 auto 12px;border-radius:18px;background:rgba(255,255,255,.2);display:flex;align-items:center;justify-content:center;font-size:34px}' +
                    '#login-prompt .lp-title{font:800 21px/1.2 sans-serif;margin:0}' +
                    '#login-prompt .lp-body{padding:18px 22px 20px}' +
                    '#login-prompt .lp-text{margin:0 0 14px;font:14px/1.45 sans-serif;color:#d1d5db}' +
                    '#login-prompt .lp-feat{display:flex;flex-direction:column;gap:8px;margin:0 0 16px;font:600 14px/1.3 sans-serif}' +
                    '#login-prompt .lp-feat div{background:#1d1d1f;border-radius:8px;padding:9px 12px}' +
                    '#login-prompt .lp-input{width:100%;box-sizing:border-box;padding:11px 12px;margin-bottom:10px;border:1px solid #59595b;border-radius:6px;font:14px sans-serif;background:#454547;color:#f3f4f6}' +
                    '#login-prompt .lp-btn{display:block;width:100%;padding:13px;border:none;border-radius:6px;font:700 15px sans-serif;cursor:pointer;background:#0a84ff;color:#fff}' +
                    '#login-prompt .lp-btn.sec{margin-top:8px;background:transparent;color:#9ca3af;font-weight:600}' +
                    '#login-prompt .lp-never{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:10px;font:13px sans-serif;color:#9ca3af}' +
                    '#login-prompt .lp-note{margin-top:12px;text-align:center;font:12px sans-serif;color:#9ca3af}' +
                    '#login-prompt .lp-help{margin:0 0 10px;font:12px/1.4 sans-serif;color:#9ca3af}';
                document.head.appendChild(st);
            }
            let el = document.getElementById('login-prompt');
            if (!el) {
                el = document.createElement('div');
                el.id = 'login-prompt';
                el.addEventListener('click', (e) => { if (e.target === el) hideLoginPrompt(); });
                document.body.appendChild(el);
            }
            el.innerHTML =
                '<div class="lp-card">' +
                '<div class="lp-hero"><div class="lp-logo">🎮</div><h2 class="lp-title">' + esc(t('lp_title')) + '</h2></div>' +
                '<div class="lp-body">' +
                '<p class="lp-text">' + esc(t('lp_text')) + '</p>' +
                '<div class="lp-feat"><div>' + esc(t('lp_f1')) + '</div><div>' + esc(t('lp_f2')) + '</div><div>' + esc(t('lp_f3')) + '</div></div>' +
                (IS_ANDROID
                    ? '<button class="lp-btn" onclick="lpLoginAndroid()">' + esc(t('lp_btn')) + '</button>'
                    : '<p class="lp-help">' + esc(t('cookie_help')) + '</p>' +
                      '<input id="lp-cookie" class="lp-input" type="password" autocomplete="off" placeholder="' + _escAttr(t('cookie_ph')) + '" ' +
                      'onkeydown="if(event.key===\'Enter\')lpSaveCookie()">' +
                      '<button class="lp-btn" onclick="lpSaveCookie()">' + esc(t('cookie_btn')) + '</button>') +
                '<button class="lp-btn sec" onclick="hideLoginPrompt()">' + esc(t('lp_later')) + '</button>' +
                '<label class="lp-never"><input type="checkbox" id="lp-never"> ' + esc(t('lp_never')) + '</label>' +
                '<div class="lp-note">🔒 ' + esc(t('lp_note')) + '</div>' +
                '</div></div>';
            el.classList.add('show');
        }

        async function _maybeShowLoginPrompt() {
            try { if (localStorage.getItem('rsw-login-never') === '1') return; } catch (e) { emuWarn('swallow:L13302', 'block near script.js:13302: ' + _errText(e) + ''); }
            let ok = false;
            try {
                if (IS_ANDROID) ok = !!window.AndroidBridge.isRobloxLoggedIn();
                else { const st = await api('GET', '/api/roblox/auth-status'); ok = !!(st && st.ok && st.loggedIn); }
            } catch (e) { return; }
            if (!ok) showLoginPrompt();
        }

        // === The «New version available» menu (Android app only, stable releases v1.N only)
        // Hot-update releases (hot-N) are marked prerelease and don't get here — they install themselves.
        let _pendingUpdateRelease = null;

        function showUpdatePrompt() {
            const rel = _pendingUpdateRelease;
            if (!rel) return;
            _pendingUpdateRelease = null;
            showModal(
                '<h3>' + esc(t('upd_title')) + '</h3>' +
                '<p style="font-size:14px; line-height:1.45;">' + esc(t('upd_text', { ver: rel.tag })) + '</p>' +
                '<div class="modal-row">' +
                '<button onclick="goToUpdate(' + _escAttr(JSON.stringify(rel.url)) + ')" style="background:#0a84ff">' + esc(t('upd_go')) + '</button>' +
                '<button onclick="closeModal()">' + esc(t('upd_later')) + '</button>' +
                '</div>'
            );
        }

        function goToUpdate(url) {
            closeModal();
            try {
                if (window.AndroidBridge && typeof window.AndroidBridge.openUrl === 'function') {
                    window.AndroidBridge.openUrl(url);
                    return;
                }
            } catch (e) { console.error('openUrl:', e); }
            window.open(url, '_blank');
        }

        async function _maybeShowUpdatePrompt() {
            try {
                if (!IS_ANDROID || typeof window.AndroidBridge.getAppVersionCode !== 'function') return;
                const cur = Number(window.AndroidBridge.getAppVersionCode());
                if (!cur) return;
                const ctl = new AbortController();
                const timer = setTimeout(() => ctl.abort(), 7000);
                let list;
                try {
                    const r = await fetch('https://api.github.com/repos/suscersal/roblox-studio-web/releases?per_page=30',
                        { signal: ctl.signal, headers: { 'Accept': 'application/vnd.github+json' } });
                    if (!r.ok) return;
                    list = await r.json();
                } finally { clearTimeout(timer); }
                let best = null;
                for (const rel of (Array.isArray(list) ? list : [])) {
                    if (rel.prerelease || rel.draft) continue;
                    const m = /^v1\.(\d+)$/.exec(rel.tag_name || '');
                    if (!m) continue;
                    const n = Number(m[1]);
                    if (!best || n > best.n) best = { n: n, tag: rel.tag_name, url: rel.html_url };
                }
                if (!best || best.n <= cur) return;
                _pendingUpdateRelease = best;
                if (!_loginPromptVisible()) showUpdatePrompt();
            } catch (e) { /* no network — skip silently, the update is not critical */ }
        }

        function showDownloadPlaceDialog() {
            showModal(
                '<h3>' + t('dl_title') + '</h3>' +
                '<p style="opacity:.8; font-size:13px;">' + t('dl_hint') + '</p>' +
                '<input id="dlp" placeholder="' + t('dl_place') + '" inputmode="numeric">' +
                '<input id="dlv" placeholder="' + t('dl_version') + '" inputmode="numeric">' +
                '<div class="modal-row">' +
                '<button onclick="doDownloadPlace()" style="background:#0a84ff">' + t('dl_btn') + '</button>' +
                '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                '</div>'
            );
        }

        function doDownloadPlace() {
            const placeId = document.getElementById('dlp').value.trim();
            const version = document.getElementById('dlv').value.trim();
            if (!/^\d+$/.test(placeId)) { notify(t('notify_error'), 'err'); return; }
            if (version && !/^\d+$/.test(version)) { notify(t('notify_error'), 'err'); return; }
            if (!_confirmDiscardForOpen()) return;
            window._rbxPendingName = '';
            loadPlaceFromRoblox(placeId, '', version);
        }

        function showPublishDialog() {
            showModal(
                '<h3>☁ Open Cloud</h3>' +
                (window._rbxOrigin ? '<p style="opacity:.8; font-size:13px;">' + t('pub_origin', { name: esc(window._rbxOrigin.name || '—'), id: esc(window._rbxOrigin.placeId) }) + '</p>' : '') +
                '<input id="pu" placeholder="Universe ID" value="' + (window._rbxOrigin ? _escAttr(window._rbxOrigin.universeId) : '') + '">' +
                '<input id="pp" placeholder="Place ID" value="' + (window._rbxOrigin ? _escAttr(window._rbxOrigin.placeId) : '') + '">' +
                '<input id="pk" placeholder="API Key" type="password">' +
                '<select id="pv">' +
                '<option value="Published">' + t('pub_ver_published') + '</option>' +
                '<option value="Saved">' + t('pub_ver_saved') + '</option>' +
                '</select>' +
                '<div class="modal-row">' +
                '<button onclick="doPub()" style="background:#0a84ff">' + t('btn_publish') + '</button>' +
                '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                '</div>'
            );
        }

        // === Open Cloud API key + Roblox sign-in — now a single menu
        async function _apiKeySectionHtml() {
            const st = await api('GET', '/api/roblox/api-key');
            const has = st.ok && st.hasKey;
            const fromEnv = has && st.source === 'env';
            const statusLine = has
                ? (t('apikey_status_set', { last4: st.last4 }) + (fromEnv ? t('apikey_status_set_env') : ''))
                : t('apikey_status_unset');
            return '<h4 style="margin:14px 0 4px">' + t('account_section_apikey') + '</h4>' +
                '<p style="opacity:.8; font-size:13px;">' + t('apikey_desc') + '</p>' +
                '<p style="margin:6px 0;">' + statusLine + '</p>' +
                (fromEnv
                    ? ('<div class="modal-row" style="margin-top:6px;"><button onclick="validateRobloxApiKey()" style="background:#0a84ff">' + t('apikey_validate') + '</button></div>' +
                        '<p id="rbx-apikey-validate-result" style="margin:6px 0 0; font-size:13px;"></p>')
                    :
                    '<input id="rbx-apikey-input" type="password" placeholder="' + t('apikey_placeholder') + '" style="width:100%; padding:6px; box-sizing:border-box;">' +
                    '<div class="modal-row" style="margin-top:6px;">' +
                    '<button onclick="saveRobloxApiKey()" style="background:#0a84ff">' + t('apikey_save') + '</button>' +
                    (has ? '<button onclick="clearRobloxApiKey()" style="background:#b91c1c">' + t('apikey_delete') + '</button>' : '') +
                    (has ? '<button onclick="validateRobloxApiKey()" style="background:#0a84ff">' + t('apikey_validate') + '</button>' : '') +
                    '</div>' +
                    (has ? '<p id="rbx-apikey-validate-result" style="margin:6px 0 0; font-size:13px;"></p>' : ''));
        }

        async function saveRobloxApiKey() {
            const el = document.getElementById('rbx-apikey-input');
            const key = el ? el.value.trim() : '';
            if (!key) { notify(t('apikey_empty'), 'err'); return; }
            const r = await api('POST', '/api/roblox/api-key', { api_key: key });
            if (r.ok) {
                notify(t('apikey_saved_notify', { last4: r.last4 }));
                showAccountDialog();
            } else {
                notify(t('apikey_error', { msg: r.error || r.text }), 'err');
            }
        }

        async function clearRobloxApiKey() {
            const r = await api('DELETE', '/api/roblox/api-key');
            if (r.ok) {
                notify(t('apikey_deleted_notify'));
                showAccountDialog();
            } else {
                notify(t('apikey_error', { msg: r.error || r.text }), 'err');
            }
        }

        async function validateRobloxApiKey() {
            const resEl = document.getElementById('rbx-apikey-validate-result');
            if (resEl) resEl.textContent = t('apikey_validating');
            // We try a real asset from the scene if it is already loaded
            let testAssetId = null;
            for (const ref in (typeof soundElByRef !== 'undefined' ? soundElByRef : {})) {
                const src = soundElByRef[ref].src || '';
                const m = /[?&]id=(\d+)/.exec(src);
                if (m) { testAssetId = m[1]; break; }
            }
            const r = await api('POST', '/api/roblox/api-key/validate', testAssetId ? { assetId: testAssetId } : {});
            if (!r.ok) {
                if (resEl) resEl.textContent = '❌ ' + t('apikey_error', { msg: r.error || r.text });
                return;
            }
            if (r.valid) {
                if (resEl) resEl.textContent = t('apikey_valid');
            } else {
                if (resEl) resEl.textContent = t('apikey_invalid');
            }
        }

        async function doPub() {
            const b = {
                universe_id: document.getElementById('pu').value,
                place_id: document.getElementById('pp').value,
                api_key: document.getElementById('pk').value,
                version_type: document.getElementById('pv').value
            };
            closeModal();
            const r = await api('POST', '/api/publish', b);
            if (r.ok) notify(t('notify_published'));
            else notify('HTTP ' + r.status + ': ' + (r.text || r.error) + (r.hint ? '\n' + r.hint : ''), 'err');
        }

        async function fetchUserIdByUsername() {
            const username = document.getElementById('av-username').value.trim();
            if (!username) {
                notify(t('acc_enter_username'), 'warn');
                return;
            }
            try {
                const resp = await fetch(`/api/roblox/userid?username=${encodeURIComponent(username)}`);
                const json = await resp.json();
                if (json.ok) {
                    document.getElementById('av-uid').value = json.id;
                    const preview = document.getElementById('avatar-preview');
                    if (preview) {
                        preview.src = `https://www.roblox.com/headshot-thumbnail/image?userId=${json.id}&width=100&height=100&format=png`;
                        preview.style.display = 'block';
                    }
                    notify(t('acc_id_found', { id: json.id, name: json.displayName || json.name || '' }));
                } else {
                    notify(json.error || t('acc_user_not_found'), 'err');
                }
            } catch (e) {
                notify(t('acc_request_error', { msg: e.message }), 'err');
            }
        }

