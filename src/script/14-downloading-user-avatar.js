        // === Downloading a user's 3D avatar by Roblox User ID ===
        window.onRobloxAuthUpdated = function (loggedIn) {
            const fromPrompt = _loginPromptVisible();
            hideLoginPrompt();
            closeModal();
            if (loggedIn) {
                notify(t('acc_login_done'));
                if (_startVisible()) _stLoad();
                if (!fromPrompt) showAccountDialog();
            } else {
                notify(t('acc_login_failed'), 'err');
            }
        };

        // showAvatar3dDialog — the old name, kept as an alias (it is called by
        function showAvatar3dDialog() { return showAccountDialog(); }

        // The logout button used to call ONLY window.AndroidBridge.logoutRoblox()
        async function logoutRoblox() {
            if (IS_ANDROID && window.AndroidBridge && window.AndroidBridge.logoutRoblox) {
                window.AndroidBridge.logoutRoblox();
            } else {
                await api('POST', '/api/roblox/logout');
            }
            closeModal();
            showAccountDialog();
        }

        // Download an asset by ID from the Account dialog: mesh / texture / sound. Then — the same path as the long
        // press on MeshId: in the app the system «Save as» window, in the browser «Share»/download.
        function downloadAssetFromAccount() {
            const inp = document.getElementById('acc-asset-id');
            const ids = Array.from(new Set(((inp ? inp.value : '').match(/\d{4,}/g)) || []));
            if (!ids.length) { notify(t('acc_asset_bad'), 'warn'); return; }
            if (ids.length === 1) { exportAssetById(ids[0], 'Asset'); return; }
            exportAssetsZip(ids);
        }
        function fillFailedMeshIds() {
            const inp = document.getElementById('acc-asset-id');
            if (!inp) return;
            inp.value = Array.from(failedMeshIds).join(' ');
            notify(failedMeshIds.size ? t('mesh_failed_n', { n: failedMeshIds.size }) : t('mesh_failed_none'));
        }
        // Several assets as one ZIP: in the app — the «Save as» window, in the browser — «Share»/download.
        async function exportAssetsZip(ids) {
            try {
                notify(t('exp_assets_start', { n: ids.length }));
                const bridge = window.AndroidBridge && typeof window.AndroidBridge.exportRbxlFile === 'function' &&
                    typeof window.AndroidBridge.getDataDir === 'function';
                const er = await api('POST', '/api/asset-export', { ids, inline: !bridge });
                if (!er || !er.ok) { notify(t('exp_assets_fail', { err: (er && er.error) || t('exp_generic_err') }), 'warn'); return; }
                if (er.missing && er.missing.length) notify(t('exp_assets_missing', { list: er.missing.join(', ') }), 'warn');
                if (bridge) { window.AndroidBridge.exportRbxlFile(er.path, er.name); return; }
                const blob = _b64ToBlob(er.b64, 'application/zip');
                const file = new File([blob], er.name, { type: 'application/zip' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    try { await navigator.share({ files: [file], title: er.name }); return; }
                    catch (e) { if (e && e.name === 'AbortError') return; }
                }
                _downloadBlob(blob, er.name);
                notify(t('exp_assets_saved', { name: er.name, kb: Math.round(er.size / 1024), n: er.got.length }));
            } catch (e) {
                notify(t('exp_error', { msg: (e && e.message ? e.message : e) }), 'warn');
            }
        }
        async function saveRobloxCookie() {
            const el = document.getElementById('rbx-cookie-input');
            const val = el ? el.value.trim() : '';
            if (!val) { notify(t('cookie_bad'), 'err'); return; }
            const r = await api('POST', '/api/roblox/cookie', { cookie: val });
            if (el) el.value = '';
            if (r.ok) {
                notify(t('cookie_ok', { name: r.name || '' }));
                if (_startVisible()) _stLoad();
                showAccountDialog();
            } else {
                notify(r.error || t('cookie_bad'), 'err');
            }
        }

        async function showAccountDialog() {
            let loggedIn = false;
            if (IS_ANDROID) {
                loggedIn = window.AndroidBridge.isRobloxLoggedIn();
            } else {
                const st = await api('GET', '/api/roblox/auth-status');
                loggedIn = !!(st.ok && st.loggedIn);
            }

            // The ZIP import button is now always available, without the IS_ANDROID check
            const localImportRow = '<div class="modal-row"><button onclick="pickAvatarFileForImport()">' + t('avatar_import_file') + '</button></div>';
            const apiKeyHtml = await _apiKeySectionHtml();
            const hr = '<hr style="border-color:#454547;border-style:solid;margin:12px 0 4px">';
            const assetHtml =
                '<h4 style="margin:4px 0">' + t('acc_asset_title') + '</h4>' +
                '<div style="display:flex; gap:6px; margin-bottom:8px;">' +
                '<input id="acc-asset-id" inputmode="numeric" placeholder="' + t('acc_asset_ph') + '" style="flex:1; padding:6px;" ' +
                'onkeydown="if(event.key===\'Enter\')downloadAssetFromAccount()">' +
                '<button onclick="downloadAssetFromAccount()" style="background:#0a84ff; padding:4px 12px;">' + t('acc_asset_btn') + '</button>' +
                '</div>' +
                '<div class="modal-row" style="margin-bottom:6px"><button onclick="fillFailedMeshIds()" style="padding:4px 10px;">' + t('acc_asset_failed') + '</button></div>';

            if (!loggedIn) {
                showModal(
                    '<h3>' + t('account_title') + '</h3>' +
                    '<h4 style="margin:4px 0">' + t('account_section_login') + '</h4>' +
                    localImportRow +
                    '<p style="margin-top:10px">' + t('avatar_login_needed') + '</p>' +
                    '<div class="modal-row">' +
                    (IS_ANDROID
                        ? '<button onclick="window.AndroidBridge.loginToRoblox()" style="background:#0a84ff">' + t('avatar_login_btn') + '</button>'
                        : '<p style="opacity:.7; font-size:13px;">' + t('cookie_help') + '</p>' +
                          '<input id="rbx-cookie-input" type="password" autocomplete="off" placeholder="' + t('cookie_ph') + '" style="width:100%; padding:6px; box-sizing:border-box;">' +
                          '<div class="modal-row" style="margin-top:6px;"><button onclick="saveRobloxCookie()" style="background:#0a84ff">' + t('cookie_btn') + '</button></div>') +
                    '</div>' +
                    hr + assetHtml + hr + apiKeyHtml +
                    '<div class="modal-row" style="margin-top:10px">' +
                    '<button onclick="closeModal()">' + t('btn_cancel') + '</button>' +
                    '</div>'
                );
                return;
            }

            showModal(`
        <h3>${t('account_title')}</h3>
        <h4 style="margin:4px 0">${t('account_section_login')}</h4>
        <div style="display:flex; gap:6px; margin-bottom:8px;">
            <input id="av-username" placeholder="${t('acc_username_ph')}" style="flex:1; padding:6px;">
            <button onclick="fetchUserIdByUsername()" style="background:#0a84ff; padding:4px 12px;">${t('acc_get_id_btn')}</button>
        </div>
        <input id="av-uid" placeholder="${t('acc_uid_ph')}">
        <img id="avatar-preview" style="width:80px; height:80px; border-radius:50%; display:none; margin:6px auto; background:#2c2c2e;">
        <div class="modal-row">
            <button onclick="doDownloadAvatar3d('import')" style="background:#0a84ff">${t('avatar_import_scene')}</button>
            <button onclick="doDownloadAvatar3d('save')">${t('avatar_download_zip')}</button>
        </div>
        ${localImportRow}
        <div class="modal-row">
            <button onclick="logoutRoblox()">${t('avatar_logout')}</button>
        </div>
        ${hr}${assetHtml}${hr}${apiKeyHtml}
        <div class="modal-row" style="margin-top:10px">
            <button onclick="closeModal()">${t('btn_cancel')}</button>
        </div>
    `);
        }

        function _b64ToBlob(b64, mime) {
            const bytes = atob(b64);
            const arr = new Uint8Array(bytes.length);
            for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
            return new Blob([arr], { type: mime });
        }

        function _downloadBlob(blob, name) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        }

        function _avatarProgressHtml(steps, activeIndex, errorText) {
            const rows = steps.map((label, i) => {
                let icon = '⚪';
                let style = 'opacity:.5';
                if (i < activeIndex) { icon = '✅'; style = ''; }
                else if (i === activeIndex && !errorText) { icon = '⏳'; style = 'font-weight:600'; }
                else if (i === activeIndex && errorText) { icon = '❌'; style = 'font-weight:600;color:#f87171'; }
                return '<div style="display:flex;gap:8px;align-items:center;padding:4px 0;' + style + '">' +
                    '<span>' + icon + '</span><span>' + label + '</span></div>';
            }).join('');
            const errBlock = errorText
                ? '<div style="margin-top:10px;padding:8px;background:#3f1d1d;border-radius:6px;color:#fca5a5;font-size:13px;white-space:pre-wrap;word-break:break-word">' + errorText + '</div>'
                : '';
            return '<h3>' + t('avatar_progress_title') + '</h3>' + rows + errBlock +
                '<div class="modal-row" style="margin-top:12px">' +
                (errorText
                    ? '<button onclick="showAccountDialog()">' + t('avatar_progress_back') + '</button>'
                    : '<button onclick="cancelAvatar3dDownload()">' + t('avatar_progress_cancel') + '</button>') +
                '</div>';
        }

        // AbortController of the current download — available outside doDownloadAvatar3d,
        let _avatar3dAbort = null;
        let _avatar3dCancelled = false;

        function cancelAvatar3dDownload() {
            _avatar3dCancelled = true;
            if (_avatar3dAbort) _avatar3dAbort.abort();
            closeModal();
            notify(t('notify_download_cancelled'));
        }

        async function _apiAbortable(url, signal) {
            const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, signal });
            return r.json();
        }

        function pickAvatarFileForImport() {
            // If there is an Android bridge — use the native file picker
            if (window.AndroidBridge && typeof window.AndroidBridge.pickAvatarZipFile === 'function') {
                window.AndroidBridge.pickAvatarZipFile();
                return;
            }

            // Web version: create a hidden input for choosing the ZIP
            const fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = '.zip,application/zip';
            fileInput.style.display = 'none';
            document.body.appendChild(fileInput);

            fileInput.addEventListener('change', function (event) {
                const file = event.target.files[0];
                if (!file) {
                    document.body.removeChild(fileInput);
                    return;
                }

                // Send the file to the server (multipart/form-data)
                const formData = new FormData();
                formData.append('file', file);

                fetch('/api/roblox/avatar3d/import-local-upload', {
                    method: 'POST',
                    body: formData
                })
                    .then(response => response.json())
                    .then(data => {
                        document.body.removeChild(fileInput);
                        if (data.ok) {
                            // Call the real scene import function
                            importAvatarIntoScene(data.obj_text, data.mtl_text, data.textures, 'local')
                                .then(() => notify(t('avatar_added_to_scene')))
                                .catch(e => notify(t('notify_import_failed') + e.message, 'err'));
                        } else {
                            notify(data.error || t('notify_import_error'), 'err');
                        }
                    })
                    .catch(err => {
                        document.body.removeChild(fileInput);
                        console.error('File upload error:', err);
                        notify(t('notify_import_net'), 'err');
                    });
            });

            fileInput.click();
        }


        window.onAvatarFilePicked = async function (path) {
            if (!path) return; // the user cancelled the selection
            closeModal();
            notify(t('notify_reading_file'));
            let r;
            try {
                r = await api('GET', '/api/roblox/avatar3d/import-local?path=' + encodeURIComponent(path));
            } catch (e) {
                notify(t('notify_read_error') + (e && e.message || e), 'err');
                return;
            }
            if (!r.ok) {
                notify(r.error || t('notify_archive_failed'), 'err');
                return;
            }
            try {
                await importAvatarIntoScene(r.obj_text, r.mtl_text, r.textures, 'local');
                notify(t('avatar_added_to_scene'));
            } catch (e) {
                notify(t('notify_import_failed') + (e && e.message || e), 'err');
            }
        };


        async function doDownloadAvatar3d(mode) {
            const userId = (document.getElementById('av-uid').value || '').trim();
            if (!/^[0-9]+$/.test(userId)) {
                notify(t('avatar_enter_uid'), 'err');
                return;
            }

            _avatar3dCancelled = false;
            _avatar3dAbort = new AbortController();
            const signal = _avatar3dAbort.signal;

            const steps = [t('av_step_status'), t('av_step_wait'), t('av_step_download'),
                mode === 'import' ? t('av_step_add') : t('av_step_save')];
            let step = 0;
            showModal(_avatarProgressHtml(steps, step));

            const maxWaitMs = 120000;
            const pollEveryMs = 1500;
            const startedAt = Date.now();
            let bundleUrl = null;
            let sawGenerating = false;

            while (Date.now() - startedAt < maxWaitMs) {
                if (_avatar3dCancelled) return;
                let st;
                try {
                    st = await _apiAbortable('/api/roblox/avatar3d/status?userId=' + encodeURIComponent(userId), signal);
                } catch (e) {
                    if (_avatar3dCancelled || e.name === 'AbortError') return;
                    showModal(_avatarProgressHtml(steps, step, t('av_net_error') + (e && e.message || e)));
                    return;
                }
                if (!st.ok) {
                    showModal(_avatarProgressHtml(steps, step, st.message || st.error || t('av_status_failed')));
                    return;
                }
                if (st.ready) {
                    bundleUrl = st.bundleUrl;
                    break;
                }
                if (st.state === 'Error') {
                    showModal(_avatarProgressHtml(steps, step, t('av_roblox_failed')));
                    return;
                }
                if (!sawGenerating) {
                    sawGenerating = true;
                    step = 1;
                    showModal(_avatarProgressHtml(steps, step));
                }
                await new Promise(res => setTimeout(res, pollEveryMs));
            }

            if (_avatar3dCancelled) return;

            if (!bundleUrl) {
                showModal(_avatarProgressHtml(steps, step, t('av_timeout')));
                return;
            }

            step = 2;
            showModal(_avatarProgressHtml(steps, step));

            // savePath: on Android — the app's private folder (for SAF-
            const dataDir = (typeof IS_ANDROID !== 'undefined' && IS_ANDROID)
                ? window.AndroidBridge.getDataDir() : '.';

            let fetchUrl = '/api/roblox/avatar3d/fetch?bundleUrl=' + encodeURIComponent(bundleUrl) +
                '&userId=' + encodeURIComponent(userId) +
                '&savePath=' + encodeURIComponent(dataDir);
            if (mode === 'import') fetchUrl += '&includeAssets=1';

            let r;
            try {
                r = await _apiAbortable(fetchUrl, signal);
            } catch (e) {
                if (_avatar3dCancelled || e.name === 'AbortError') return;
                showModal(_avatarProgressHtml(steps, step, t('av_download_error') + (e && e.message || e)));
                return;
            }
            if (_avatar3dCancelled) return;
            if (!r.ok) {
                showModal(_avatarProgressHtml(steps, step, r.message || r.error || t('av_download_failed')));
                return;
            }

            step = 3;
            showModal(_avatarProgressHtml(steps, step));

            if (mode === 'import') {
                try {
                    await importAvatarIntoScene(r.obj_text, r.mtl_text, r.textures, userId);
                } catch (e) {
                    showModal(_avatarProgressHtml(steps, step, t('av_import_failed') + (e && e.message || e)));
                    return;
                }
                closeModal();
                notify(t('avatar_added_to_scene'));
                return;
            }

            if (!IS_ANDROID) {
                showModal(_avatarProgressHtml(steps, step, t('av_zip_android', { path: r.zipPath })));
                return;
            }
            // The same flow that already works for saving .rbxl:
            window.AndroidBridge.exportRbxlFile(r.zipPath, r.zipName);
        }

        // Loads OBJ+MTL+textures (already downloaded from the server as text/
        async function importAvatarIntoScene(objText, mtlText, textures, userId) {
            await ensureObjMtlLoaders();

            // CRITICAL FIX: Roblox serves a NON-standard .obj — the vertex lines
            const fixedObjText = objText.replace(
                /^v(\s+-?[\d.eE+-]+\s+-?[\d.eE+-]+\s+-?[\d.eE+-]+)(?:\s+-?[\d.eE+-]+)*\s*$/gm,
                'v$1'
            );

            const texByName = {};
            (textures || []).forEach(t => { texByName[t.name] = t.data_url; });

            const manager = new THREE.LoadingManager();
            manager.setURLModifier((url) => {
                const clean = url.split('/').pop();
                return texByName[clean] || url;
            });

            // TRANSPARENCY FIX: THREE.MTLLoader (r128) treats the "Tr" tag
            const mtlLoader = new THREE.MTLLoader(manager);
            mtlLoader.setMaterialOptions({ invertTrProperty: true });
            const materials = mtlLoader.parse(mtlText, '');
            materials.preload();
            // QUALITY FIX 1/2: MTLLoader by default makes materials
            for (const key in materials.materials) {
                const m = materials.materials[key];
                m.side = THREE.DoubleSide;
                // Force it opaque: a wrongly parsed
                // d/Tr is the most common cause of a "semi-transparent" avatar.
                m.transparent = false;
                m.opacity = 1;
                m.alphaTest = 0;
                _fixAvatarNormalMap(m);
                m.needsUpdate = true;
            }

            const objLoader = new THREE.OBJLoader(manager);
            objLoader.setMaterials(materials);
            const object = objLoader.parse(fixedObjText);

            // QUALITY FIX 2/2: textures from data:
            object.traverse(n => {
                if (n.isMesh) {
                    n.castShadow = true;
                    n.receiveShadow = true;
                    // "FACETED" LOOK FIX:
                    if (n.geometry) n.geometry.computeVertexNormals();
                    const mats = Array.isArray(n.material) ? n.material : [n.material];
                    mats.forEach(m => {
                        if (m && m.map) {
                            m.map.encoding = THREE.sRGBEncoding;
                            // TEXTURE GRAININESS FIX ON PHONES:
                            m.map.anisotropy = renderer.capabilities.getMaxAnisotropy();
                            m.map.needsUpdate = true;
                        }
                    });
                }
            });

            let vertCount = 0;
            object.traverse(n => { if (n.isMesh && n.geometry && n.geometry.attributes.position) vertCount += n.geometry.attributes.position.count; });
            if (vertCount === 0) {
                throw new Error(t('av_err_empty_geom'));
            }

            object.name = 'RobloxAvatar_' + userId;

            if (!(typeof scene !== 'undefined' && scene)) {
                throw new Error(t('av_err_scene_not_ready'));
            }
            scene.add(object);

            // IMPORTANT: vertex coordinates in Roblox's OBJ are absolute — they
            const box = new THREE.Box3().setFromObject(object);
            const center = box.getCenter(new THREE.Vector3());

            let targetPos = new THREE.Vector3(0, 0, 0);
            if (typeof camera !== 'undefined' && camera) {
                const dir = new THREE.Vector3();
                camera.getWorldDirection(dir);
                targetPos.copy(camera.position).add(dir.multiplyScalar(15));
            }
            object.position.copy(targetPos).sub(center);

            // We keep the center offset to use on reloadScene
            const centerOffset = center.clone();

            // So that the avatar appears in Explorer, is selectable/deletable
            let ref = null;
            if (typeof api === 'function') {
                const findWs = ns => {
                    for (const n of ns) {
                        if (n.cls === 'Workspace') return n.ref;
                        const c = findWs(n.children);
                        if (c !== null) return c;
                    }
                    return null;
                };
                const parent = findWs(treeData) ?? -1;
                const r = await api('PUT', '/api/instance', {
                    class: 'Part',
                    name: object.name,
                    parent: parent,
                });
                if (r.ok) {
                    ref = r.ref;
                } else {
                    // IMPORTANT: PUT /api/instance silently returns {ok:false},
                    throw new Error(t('av_err_not_saved'));
                }
                if (ref !== null) {
                    // CRITICAL FIX #2: /api/scene on the server (make_scene_objects)
                    const p = object.position;
                    const size = box.getSize(new THREE.Vector3());
                    // The CFrame format the server actually understands (see
                    await api('POST', '/api/instance/' + ref, {
                        prop: 'CFrame',
                        value: {
                            position: { x: p.x, y: p.y, z: p.z },
                            matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
                        },
                    });
                    await api('POST', '/api/instance/' + ref, {
                        prop: 'Position',
                        value: { x: p.x, y: p.y, z: p.z },
                    });
                    await api('POST', '/api/instance/' + ref, {
                        prop: 'Size',
                        value: { x: size.x || 1, y: size.y || 1, z: size.z || 1 },
                    });
                    await api('POST', '/api/instance/' + ref, { prop: 'Anchored', value: true });
                }
            }
            if (ref !== null) {
                // Without userData.ref the ray in pick() can't determine which
                object.userData.ref = ref;
                window._avatarMeshCache = window._avatarMeshCache || {};
                window._avatarMeshCache[ref] = { object, centerOffset: centerOffset };
                sceneObjs[ref] = object;
                await loadTree();
            }

            // The app's render loop doesn't always draw every frame by
            if (typeof renderer !== 'undefined' && renderer && typeof camera !== 'undefined') {
                try { renderer.render(scene, camera); } catch (e) { emuWarn('swallow:renderer.render:13989', 'renderer.render: ' + _errText(e) + ''); }
            }

            return { vertCount, ref };
        }

        // The same callback is already used for saving .rbxl — here
        // we just close the avatar progress modal if it is open.
        const _prevOnAndroidFileExported = window.onAndroidFileExported;
        window.onAndroidFileExported = function (ok) {
            if (_prevOnAndroidFileExported) _prevOnAndroidFileExported(ok);
            const overlay = document.getElementById('modal-overlay');
            if (overlay && overlay.classList.contains('show')) {
                closeModal();
            }
            notify(ok ? t('avatar_saved') : t('avatar_save_cancelled'), ok ? undefined : 'err');
        };

        function showModal(html) {
            document.getElementById('modal-content').innerHTML = html;
            document.getElementById('modal-overlay').classList.add('show');
        }

        function closeModal() {
            document.getElementById('modal-overlay').classList.remove('show');
        }

        // ============ KEYS ============
        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' ||
                e.target.classList.contains('CodeMirror') || e.target.closest('.CodeMirror')) {
                return;
            }

            keysPressed[e.key.toLowerCase()] = true;
            if (!e.repeat) { const kn = luaKeyNameFromDom(e); if (kn) luaSetKeySrc(kn, 'dom', true); }

            if (isPlaying && !luaControlsDisabled && (e.key === ' ' || e.key.toLowerCase() === 'e')) {
                e.preventDefault();
                jumpQueued = true;
            }

            if (e.ctrlKey && e.key === 'o') {
                e.preventDefault();
                openFileBrowser('open');
            } else if (e.ctrlKey && e.shiftKey && e.key === 'S') {
                e.preventDefault();
                openFileBrowser('save');
            } else if (e.ctrlKey && e.key === 's') {
                e.preventDefault();
                saveFile();
            } else if (e.key === 'Delete') {
                deleteSelected();
            } else if (e.key === 'Escape') {
                closeFileMenu();
                closeModal();
                deselect();
            } else if (e.key === 'F5') {
                e.preventDefault();
                reloadScene();
            } else if (e.key === 'f' && !e.ctrlKey) {
                if (selectedRef && sceneObjs[selectedRef]) {
                    const p = sceneObjs[selectedRef].position;
                    target = { x: p.x, y: p.y, z: p.z };
                    updateCamera();
                    notify(t('notify_focus'));
                }
            }
        });

        document.addEventListener('keyup', (e) => {
            keysPressed[e.key.toLowerCase()] = false;
            const kn = luaKeyNameFromDom(e); if (kn) luaSetKeySrc(kn, 'dom', false);
        });
        window.addEventListener('blur', () => { for (const n of Object.keys(luaKeySrc)) luaSetKeySrc(n, 'dom', false); });

        document.getElementById('modal-overlay').onclick = e => {
            if (e.target.id === 'modal-overlay') closeModal();
        };

        // ============ INITIALIZATION ============
        // script.js, app.py and style.css are three files of one build. If only some were updated, bugs «aren't fixed»
        // (for example, transparent textures on High are fixed by the script.js + app.py pair) — we say so directly in Output.
        async function checkBuildConsistency() {
            try {
                const st = await api('GET', '/api/status');
                const cssBuild = (getComputedStyle(document.documentElement).getPropertyValue('--css-build') || '').trim().replace(/^["']|["']$/g, '');
                const problems = [];
                if (!st || st.build === undefined) problems.push('app.py is outdated (no build label)');
                else if (st.build !== BUILD_LABEL) problems.push('app.py: ' + st.build);
                if (cssBuild !== BUILD_LABEL) problems.push('style.css: ' + (cssBuild || 'no label'));
                if (problems.length) {
                    logLuaOutput('warn', 'Files from different builds! script.js: ' + BUILD_LABEL + ' | ' + problems.join(' | ')
                        + ' — replace ALL three files (script.js, app.py, style.css) and restart the app.');
                } else {
                    logLuaOutput('info', 'script.js, app.py and style.css are from one build ✓');
                }
            } catch (e) { emuWarn('swallow:L14086', 'block near script.js:14086: ' + _errText(e) + ' (nothing to compare without a server)'); }
        }

        window.addEventListener('DOMContentLoaded', () => {
            loadLayout();
            initResizers();

            refreshCM();
            console.log('Build: ' + BUILD_LABEL);
            try { logLuaOutput('info', 'Build: ' + BUILD_LABEL); } catch (e) { /* Output is not ready yet */ }
            checkBuildConsistency();
            // The start screen at launch — only if the server has no open scene yet
            // (a page refresh in the middle of work doesn't trigger it).
            api('GET', '/api/status').then(st => {
                if (st && st.ok && !st.loaded) showStartScreen(true);
            }).catch(() => { /* the server is unavailable — nothing to show */ })
                .then(() => _maybeShowLoginPrompt())
                .then(() => _maybeShowUpdatePrompt());
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && _loginPromptVisible()) { hideLoginPrompt(); return; }
            if (e.key === 'Escape' && _startVisible() &&
                !document.getElementById('modal-overlay').classList.contains('show')) hideStartScreen();
        });

        window.addEventListener('resize', refreshCM);
        // The ordinary window 'resize' on many mobile browsers/WebViews does NOT
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', () => {
                refreshCM();
                if (cmEditor && cmEditor.state && cmEditor.state.completionActive) {
                    cmEditor.closeCompletion(); // the old position is wrong anyway — don't show it as «stuck»
                }
            });
        }

        // ============ Line icons instead of emoji (Design v2) ============
        // The interface strings (and the i18n tables) contain emoji; here they are swapped for one set of 24px line icons, drawn as a CSS
        // mask so they take the text colour. Only the interface chrome is touched: never the tree, the output, the code, the game GUI.
        const _IC_SVG = {
            menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
            save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
            play: '<path d="M7 4.5v15l12-7.5z" fill="black"/>',
            pause: '<path d="M8 5v14M16 5v14"/>',
            folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
            plus: '<path d="M5 12h14M12 5v14"/>',
            trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
            refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
            globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
            upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
            download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
            user: '<circle cx="12" cy="8" r="4"/><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>',
            home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
            up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
            down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
            right: '<path d="M5 12h14M12 5l7 7-7 7"/>',
            camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
            target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
            grid: '<path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18"/>',
            panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
            checksq: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
            chevdown2: '<path d="m7 6 5 5 5-5M7 13l5 5 5-5"/>',
            chevup2: '<path d="m17 11-5-5-5 5M17 18l-5-5-5 5"/>',
            chevdown: '<path d="m6 9 6 6 6-6"/>',
            search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
            box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5M12 22V12"/>',
            tree: '<path d="M21 12h-8M21 6H8M21 18h-8M3 6v4a2 2 0 0 0 2 2h3M3 10v6a2 2 0 0 0 2 2h3"/>',
            sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
            script: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M10 13l-2 2 2 2M14 13l2 2-2 2"/>',
            terminal: '<path d="M4 17l6-6-6-6M12 19h8"/>',
            pointer: '<path d="M4 4l7 17 2.5-7.5L21 11z"/>',
            select: '<rect x="3.5" y="3.5" width="17" height="17" rx="1" stroke-dasharray="3 3"/>',
            move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
            rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
            scale: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
            pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
            magnet: '<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/><path d="m5 8 4 4M12 15l4 4"/>',
            undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
            redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
            gamepad: '<path d="M6 12h4M8 10v4M15 13h.01M18 11h.01"/><rect x="2" y="6" width="20" height="12" rx="4"/>',
            lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
            palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2 2 2 0 0 1 2-2h2a4 4 0 0 0 4-4c0-5-4.5-10-10-10z"/>',
            volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
            x: '<path d="M18 6 6 18M6 6l12 12"/>',
            check: '<path d="M20 6 9 17l-5-5"/>',
            alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
            keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M7 15h10"/>',
            monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
            sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
            users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
            wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
            sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>',
        };
        const _IC_EMOJI = {
            '💾': 'save', '📁': 'folder', '📂': 'folder', '➕': 'plus', '🗑': 'trash', '🔄': 'refresh', '🌍': 'globe', '🌐': 'globe', '☁': 'upload',
            '👤': 'user', '🧍': 'user', '▶': 'play', '⏸': 'pause', '🏠': 'home', '⬆': 'up', '⬇': 'down', '➡': 'right', '📷': 'camera', '🎯': 'target',
            '📏': 'grid', '📐': 'panel', '☑': 'checksq', '◢': 'chevup2', '◣': 'chevdown2', '▾': 'chevdown', '🔍': 'search', '🔎': 'search',
            '🎬': 'box', '📋': 'panel', '🌳': 'tree', '🧩': 'sliders', '📜': 'script', '📟': 'terminal', '🖱': 'pointer', '⬚': 'select',
            '✥': 'move', '⟳': 'rotate', '⤢': 'scale', '📍': 'pin', '🧲': 'magnet', '↶': 'undo', '↷': 'redo', '⚙': 'sliders', '🎮': 'gamepad',
            '🔒': 'lock', '🎨': 'palette', '🔊': 'volume', '✕': 'x', '✖': 'x', '❌': 'x', '✓': 'check', '✔': 'check', '⚠': 'alert', '⌨': 'keyboard',
            '🖥': 'monitor', '💻': 'monitor', '🌅': 'sun', '👥': 'users', '🤖': 'sparkle', '📥': 'download', '📤': 'upload', '🆕': 'plus', '🧰': 'wrench',
            '🎚': 'sliders', '📦': 'box', '🚀': 'play',
        };
        const _icRe = new RegExp('(' + Object.keys(_IC_EMOJI).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')[\\uFE0E\\uFE0F]?', 'u');
        const _icReG = new RegExp(_icRe.source, 'gu');
        const _icUrlCache = {};
        function _icUrl(name) {
            if (!_icUrlCache[name]) {
                const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + _IC_SVG[name] + '</svg>';
                _icUrlCache[name] = 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
            }
            return _icUrlCache[name];
        }
        const _IC_CHROME = 'button, summary, .st-nav, .tab, .notif, #explorer-header, #output-header, #toolbar-top .title, .modal h3, #m-nav, #m-subtabs';
        const _IC_SKIP = '#tree, #tree-scroll, .tree-node, #gui-overlay, #output-content, #output-log, .cm-editor, textarea, input, select, #joy-base, #debug-console, [data-no-icons]';
        function iconifyNode(root) {
            if (!root) return;
            const base = root.nodeType === 1 ? root : root.parentElement;
            if (!base || !base.closest || base.closest(_IC_SKIP)) return;
            const walker = document.createTreeWalker(root.nodeType === 1 ? root : root.parentNode, NodeFilter.SHOW_TEXT);
            const hits = [];
            let n;
            while ((n = walker.nextNode())) {
                if (!_icRe.test(n.nodeValue)) continue;
                const el = n.parentElement;
                if (el && el.closest(_IC_CHROME) && !el.closest(_IC_SKIP)) hits.push(n);
            }
            for (const t of hits) {
                const frag = document.createDocumentFragment();
                const txt = t.nodeValue;
                let last = 0, m;
                _icReG.lastIndex = 0;
                while ((m = _icReG.exec(txt))) {
                    if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
                    const sp = document.createElement('span');
                    sp.className = 'ic';
                    sp.setAttribute('aria-hidden', 'true');
                    sp.style.setProperty('--ic', _icUrl(_IC_EMOJI[m[1]]));
                    frag.appendChild(sp);
                    last = m.index + m[0].length;
                }
                if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
                t.parentNode.replaceChild(frag, t);
            }
        }
        function _icFixPlaceholders() {
            const sb = document.getElementById('search-box');
            if (sb && /^[🔍🔎]/u.test(sb.placeholder || '')) sb.placeholder = sb.placeholder.replace(/^[🔍🔎]\uFE0F?\s*/u, '');
        }
        {
            // the search field gets its magnifier as a background (a placeholder cannot hold an icon)
            const mag = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6E7584" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>') + '")';
            document.documentElement.style.setProperty('--ic-search', mag);
            const pending = new Set();
            let raf = 0;
            const flush = () => { raf = 0; const items = [...pending]; pending.clear(); for (const it of items) { try { iconifyNode(it); } catch (e) { /* the icons are decoration */ } } _icFixPlaceholders(); };
            const mo = new MutationObserver((muts) => {
                for (const m of muts) {
                    if (m.type === 'characterData') pending.add(m.target);
                    else if (m.type === 'attributes') pending.add(m.target);
                    else for (const a of m.addedNodes) if (a.nodeType === 1 || a.nodeType === 3) pending.add(a);
                }
                if (pending.size && !raf) raf = requestAnimationFrame(flush);
            });
            iconifyNode(document.body);
            _icFixPlaceholders();
            mo.observe(document.body, { childList: true, subtree: true, characterData: true });
        }

// Phone: short captions for icon-only buttons, taken from their (already translated) title
function labelPhoneButtons() {
    document.querySelectorAll('#toolbar-top > button, #tf-bar button').forEach(b => {
        const bare = b.closest('#tf-bar') || !/[A-Za-zА-Яа-я]{2}/.test(b.textContent);
        if (bare && b.title && b.id !== 'm-menu-btn') b.dataset.l = b.title.split(/[:(]/)[0].trim();
    });
}
window.addEventListener('load', () => setTimeout(labelPhoneButtons, 1500));
document.addEventListener('click', () => setTimeout(labelPhoneButtons, 50), true);

// Phone landscape menu: rows by meaning (main actions, camera, account and settings)
function groupPhoneMenu() {
    const seen = new Set();
    document.querySelectorAll('#toolbar-top > button').forEach(b => {
        const k = b.id + ' ' + (b.getAttribute('onclick') || '');
        const g = /m-menu|file-menu|saveFile|showAddDialog|delete|reload|places|Publish|play-btn/i.test(k) ? 1
            : /ThirdPerson|resetCamera|topView|frontView|rightView|teleport|Helpers|resetLayout/.test(k) ? 2 : 3;
        b.dataset.g = g;
        b.toggleAttribute('data-first', !seen.has(g));
        seen.add(g);
    });
}
document.addEventListener('click', () => setTimeout(groupPhoneMenu, 60), true);

// Glass effect: on by default only on strong devices; the toolbar button overrides and remembers the choice
(function () {
    const strong = (navigator.deviceMemory || 0) >= 6 && (navigator.hardwareConcurrency || 0) >= 8;
    let saved = null;
    try { saved = localStorage.getItem('rsw_glass'); } catch (e) { }
    let on = saved === null ? strong : saved === '1';
    const btn = document.createElement('button');
    const paint = () => {
        document.body.classList.toggle('glass', on);
        const ru = document.documentElement.lang === 'ru';
        btn.title = ru ? 'Эффект стекла' : 'Glass effect';
        btn.textContent = (ru ? 'Стекло: ' : 'Glass: ') + (on ? (ru ? 'вкл' : 'on') : (ru ? 'выкл' : 'off'));
    };
    btn.id = 'glass-btn';
    btn.onclick = () => { on = !on; try { localStorage.setItem('rsw_glass', on ? '1' : '0'); } catch (e) { } paint(); };
    document.getElementById('toolbar-top').appendChild(btn);
    paint();
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();

// DataStore switch in the top bar: «Тест» (local) / «Реальная» (the game's data, read-only)
(function () {
    const bar = document.getElementById('toolbar-top');
    if (!bar) return;
    const KEY = 'rsw_ds_universe';
    const get = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
    const b = document.createElement('button');
    const paint = () => { b.textContent = get() ? 'DS: Реальная' : 'DS: Тест'; };
    const input = document.createElement('input');
    input.placeholder = 'Universe ID + Enter';
    input.inputMode = 'numeric';
    input.style.display = 'none';
    b.onclick = () => {
        if (get()) { try { localStorage.removeItem(KEY); } catch (e) { /* storage is off */ } paint(); }
        else input.style.display = input.style.display ? '' : 'none';
    };
    input.onkeydown = e => {
        const id = input.value.trim();
        if (e.key !== 'Enter' || !/^[0-9]+$/.test(id)) return;
        try { localStorage.setItem(KEY, id); } catch (err) { /* storage is off */ }
        input.style.display = 'none';
        paint();
    };
    b.title = 'DataStore: Тест / Реальная (только чтение, вход в аккаунт или API-ключ)';
    paint();
    bar.append(b, input);
})();

// Last line on purpose: OtaGuard.kt checks it to decide that an update works
window.rswReady = true;
