        // ============ 3D QUALITY ============
        const QUALITY_PRESETS = {
            low: {
                antialias: false,
                shadows: false,
                resolutionScale: 0.3,
                sphereSegments: 4,
                textures: false,
                helpers: false,
                ambientLight: 1.0,
                dirLight: 0.0,
                fog: true,
                skipSmallObjects: true,
                maxObjects: 1000,
                lodDistance: 50,
                renderDistance: 250,
                playBodies: 500, // a single Play-object ceiling for all presets — see medium/high below
                // There used to be a ray fan density (rayGrid) here —
                loadRadius: 350,
                // Physics (playBodies) and rendering used to be one and the same
                visualRadius: 2000,
                visualBodies: 3000,
            },
            medium: {
                antialias: false,
                shadows: false,
                resolutionScale: 0.5,
                sphereSegments: 8,
                textures: false,
                helpers: false,
                ambientLight: 0.8,
                dirLight: 0.2,
                fog: true,
                skipSmallObjects: false,
                maxObjects: 3000,
                lodDistance: 100,
                renderDistance: 500,
                playBodies: 500, // was 900 — on 4-6k-part maps (Castle Warfare)
                // even that noticeably dropped FPS on a mobile GPU; a single
                // ceiling of 500 keeps Play light on all presets,
                loadRadius: 550,
                visualRadius: 2000,
                visualBodies: 3000,
            },
            high: {
                antialias: true,
                shadows: false,
                resolutionScale: 1.0,
                sphereSegments: 16,
                textures: true,
                helpers: true,
                ambientLight: 0.5,
                dirLight: 0.6,
                fog: false,
                skipSmallObjects: false,
                maxObjects: 99999,
                lodDistance: 200,
                renderDistance: 1200,
                playBodies: 500, // was 1600 — exactly the case from the screenshot
                // (High, 10 FPS, 4000+ objects):
                loadRadius: 900,
                visualRadius: 2000,
                visualBodies: 3000,
            }
        }

        let currentQuality = 'low';
        let currentSkyColor = SKY_COLOR; // changed by applyMapLighting() from the map's ClockTime
        let qualitySettings = QUALITY_PRESETS.low;

        function setQuality(level) {
            currentQuality = level;
            qualitySettings = QUALITY_PRESETS[level];
            document.querySelectorAll('#quality-selector button[id^="q-"]').forEach(b => b.classList.remove('active'));
            document.getElementById('q-' + level).classList.add('active');
            if (renderer) {
                renderer.shadowMap.enabled = qualitySettings.shadows;
                applyPixelRatio();
                resize();
            }
            if (scene) {
                // See the comment at the scene.fog initialization — when switching
                const far = isPlaying ? STREAM_PRUNE_DIST : (qualitySettings.fog ? 400 : qualitySettings.renderDistance);
                scene.fog = new THREE.Fog(currentSkyColor, 50, far);
                buildSceneLights(); // lights depend on the preset (number of sources) — rebuild them
            }
            updateHelpers();
            reloadScene();
            notify(t('notify_quality') + level.toUpperCase());
        }

        // ============ PANEL DIVIDERS ============
        function initResizers() {
            const resizers = document.querySelectorAll('.resizer');
            let currentResizer = null, startX = 0, startWidth = 0, startRightWidth = 0;

            // === Vertical resizers (mouse) ===
            resizers.forEach(resizer => {
                resizer.addEventListener('mousedown', (e) => {
                    currentResizer = resizer;
                    resizer.classList.add('active');
                    if (resizer.id === 'resizer-1') {
                        startWidth = document.getElementById('explorer').offsetWidth;
                        startX = e.clientX;
                    } else if (resizer.id === 'resizer-2') {
                        startRightWidth = document.getElementById('rightpanel').offsetWidth;
                        startX = e.clientX;
                    }
                    document.body.style.cursor = 'col-resize';
                    document.body.style.userSelect = 'none';
                });
            });

            // === Horizontal resizer (mouse) ===
            const hResizer = document.getElementById('resizer-h');
            if (hResizer) {
                let startY = 0, startHeight = 0;
                hResizer.addEventListener('mousedown', (e) => {
                    hResizer.classList.add('active');
                    startY = e.clientY;
                    startHeight = document.getElementById('bottom-panel').offsetHeight;
                    document.body.style.cursor = 'row-resize';
                    document.body.style.userSelect = 'none';
                });

                document.addEventListener('mousemove', (e) => {
                    if (!hResizer.classList.contains('active')) return;
                    const panel = document.getElementById('bottom-panel');
                    let newH = startHeight + (startY - e.clientY);
                    newH = Math.max(80, Math.min(window.innerHeight * 0.6, newH));
                    panel.style.height = newH + 'px';
                });

                document.addEventListener('mouseup', () => {
                    if (hResizer.classList.contains('active')) {
                        hResizer.classList.remove('active');
                        document.body.style.cursor = '';
                        document.body.style.userSelect = '';
                        try {
                            localStorage.setItem('rbxstudio-bottom-height', document.getElementById('bottom-panel').offsetHeight);
                        } catch (e) { emuWarn('swallow:L910', 'block near script.js:910: ' + _errText(e) + ''); }
                    }
                });

                // === Horizontal resizer (touch) ===
                hResizer.addEventListener('touchstart', (e) => {
                    hResizer.classList.add('active');
                    startY = e.touches[0].clientY;
                    startHeight = document.getElementById('bottom-panel').offsetHeight;
                    document.body.style.userSelect = 'none';
                }, { passive: true });

                document.addEventListener('touchmove', (e) => {
                    if (!hResizer.classList.contains('active')) return;
                    const panel = document.getElementById('bottom-panel');
                    let newH = startHeight + (startY - e.touches[0].clientY);
                    newH = Math.max(80, Math.min(window.innerHeight * 0.6, newH));
                    panel.style.height = newH + 'px';
                }, { passive: true });

                // touchend OR touchcancel — the browser sometimes sends cancel instead of end
                // (the gesture was interrupted by the system), and without this userSelect:none
                // got stuck on body forever — after which ANY
                // text fields on the page stopped working (promo code, scripts, etc.) until
                // the page was reloaded.
                const endHResize = () => {
                    if (hResizer.classList.contains('active')) {
                        hResizer.classList.remove('active');
                        document.body.style.userSelect = '';
                        document.body.style.webkitUserSelect = '';
                        try {
                            localStorage.setItem('rbxstudio-bottom-height', document.getElementById('bottom-panel').offsetHeight);
                        } catch (e) { emuWarn('swallow:L942', 'block near script.js:942: ' + _errText(e) + ''); }
                    }
                };
                document.addEventListener('touchend', endHResize);
                document.addEventListener('touchcancel', endHResize);
            }

            // === Shared handlers for vertical resizers (mousemove/mouseup) ===
            document.addEventListener('mousemove', (e) => {
                if (!currentResizer) return;
                if (currentResizer.id === 'resizer-1') {
                    let w = Math.max(150, Math.min(window.innerWidth * 0.6, startWidth + e.clientX - startX));
                    document.getElementById('explorer').style.width = w + 'px';
                } else if (currentResizer.id === 'resizer-2') {
                    let w = Math.max(200, Math.min(window.innerWidth * 0.7, startRightWidth + startX - e.clientX));
                    document.getElementById('rightpanel').style.width = w + 'px';
                }
                refreshCM();
                resize();
            });

            const endVResize = () => {
                if (currentResizer) {
                    currentResizer.classList.remove('active');
                    currentResizer = null;
                    document.body.style.cursor = '';
                    document.body.style.userSelect = '';
                    document.body.style.webkitUserSelect = '';
                    saveLayout();
                }
            };
            document.addEventListener('mouseup', endVResize);

            // === Touch support for vertical resizers ===
            resizers.forEach(resizer => {
                resizer.addEventListener('touchstart', (e) => {
                    currentResizer = resizer;
                    resizer.classList.add('active');
                    if (resizer.id === 'resizer-1') {
                        startWidth = document.getElementById('explorer').offsetWidth;
                        startX = e.touches[0].clientX;
                    } else if (resizer.id === 'resizer-2') {
                        startRightWidth = document.getElementById('rightpanel').offsetWidth;
                        startX = e.touches[0].clientX;
                    }
                    document.body.style.userSelect = 'none';
                }, { passive: true });
            });

            document.addEventListener('touchmove', (e) => {
                if (!currentResizer) return;
                if (currentResizer.id === 'resizer-1') {
                    let w = Math.max(150, Math.min(window.innerWidth * 0.6, startWidth + e.touches[0].clientX - startX));
                    document.getElementById('explorer').style.width = w + 'px';
                } else if (currentResizer.id === 'resizer-2') {
                    let w = Math.max(200, Math.min(window.innerWidth * 0.7, startRightWidth + startX - e.touches[0].clientX));
                    document.getElementById('rightpanel').style.width = w + 'px';
                }
                refreshCM();
                resize();
            }, { passive: true });

            document.addEventListener('touchend', endVResize);
            document.addEventListener('touchcancel', endVResize);
        }

        // ============ INTERFACE SETTINGS (text/button size, divider sliders) ============
        const UI_DEFAULTS = { fs: 1, bs: 1, rz: 0, sb: 0 }; // rz/sb = 0 → the default value from CSS
        let uiCfg = { ...UI_DEFAULTS };
        function applyUiSettings() {
            const st = document.documentElement.style;
            st.setProperty('--fs', uiCfg.fs);
            st.setProperty('--bs', uiCfg.bs);
            if (uiCfg.rz) st.setProperty('--rz', uiCfg.rz + 'px'); else st.removeProperty('--rz');
            if (uiCfg.sb) st.setProperty('--sb', uiCfg.sb + 'px'); else st.removeProperty('--sb');
            try { localStorage.setItem('rbxstudio-ui', JSON.stringify(uiCfg)); } catch (e) { emuWarn('swallow:localStorage.setItem:1017', 'localStorage.setItem: ' + _errText(e) + ''); }
            try { refreshCM(); resize(); } catch (e) { emuWarn('swallow:refreshCM:1018', 'refreshCM: ' + _errText(e) + ''); }
        }
        function initUiSettings() {
            try { uiCfg = { ...UI_DEFAULTS, ...JSON.parse(localStorage.getItem('rbxstudio-ui') || '{}') }; } catch (e) { emuWarn('swallow:uiCfg:1021', 'uiCfg: ' + _errText(e) + ''); }
            applyUiSettings();
            const lang = document.getElementById('lang-btn');
            if (!lang || !lang.parentNode) return;
            const btn = document.createElement('button');
            btn.id = 'ui-btn';
            btn.textContent = '🎚 UI';
            btn.title = t('ui_btn_title');
            lang.parentNode.insertBefore(btn, lang);
            const panel = document.createElement('div');
            panel.id = 'ui-settings';
            panel.style.display = 'none';
            const rows = [
                ['fs', t('ui_text'), 0.7, 2.2, 0.05, '', 1],
                ['bs', t('ui_buttons'), 0.7, 2.2, 0.05, '', 1],
                ['rz', t('ui_splitters'), 4, 40, 1, 'px', 16],
                ['sb', t('ui_scrollbars'), 4, 30, 1, 'px', 10],
            ];
            const syncers = [];
            for (const [key, label, min, max, step, unit, dflt] of rows) {
                const row = document.createElement('label');
                row.className = 'ui-row';
                const cap = document.createElement('span');
                const rng = document.createElement('input');
                rng.type = 'range'; rng.min = min; rng.max = max; rng.step = step;
                const sync = () => {
                    rng.value = uiCfg[key] || dflt;
                    cap.textContent = label + ': ' + (uiCfg[key] ? uiCfg[key] + unit : t('ui_auto'));
                };
                rng.oninput = () => { uiCfg[key] = parseFloat(rng.value); sync(); applyUiSettings(); };
                sync(); syncers.push(sync);
                row.appendChild(cap); row.appendChild(rng);
                panel.appendChild(row);
            }
            const reset = document.createElement('button');
            reset.textContent = t('ui_reset');
            reset.onclick = () => { uiCfg = { ...UI_DEFAULTS }; applyUiSettings(); syncers.forEach(f => f()); };
            const close = document.createElement('button');
            close.textContent = t('ui_close');
            close.onclick = () => { panel.style.display = 'none'; };
            const btns = document.createElement('div');
            btns.className = 'ui-btns';
            btns.appendChild(reset); btns.appendChild(close);
            panel.appendChild(btns);
            document.body.appendChild(panel);
            btn.onclick = () => { panel.style.display = panel.style.display === 'none' ? 'flex' : 'none'; };
        }
        window.addEventListener('load', initUiSettings);

        function saveLayout() {
            const layout = {
                explorer: document.getElementById('explorer').style.width || '220px',
                rightpanel: document.getElementById('rightpanel').style.width || '260px'
            };
            localStorage.setItem('rbxstudio-layout', JSON.stringify(layout));
        }

        function loadLayout() {
            try {
                const saved = localStorage.getItem('rbxstudio-layout');
                if (saved) {
                    const layout = JSON.parse(saved);
                    document.getElementById('explorer').style.width = layout.explorer || '220px';
                    document.getElementById('rightpanel').style.width = layout.rightpanel || '260px';
                }
                // Restore the bottom panel height
                const h = localStorage.getItem('rbxstudio-bottom-height');
                if (h) {
                    document.getElementById('bottom-panel').style.height = h + 'px';
                }
            } catch (e) { emuWarn('swallow:L1091', 'block near script.js:1091: ' + _errText(e) + ''); }
        }

        function resetLayout() {
            document.getElementById('explorer').style.width = '220px';
            document.getElementById('rightpanel').style.width = '260px';
            // Reset the bottom panel height to the default
            document.getElementById('bottom-panel').style.height = '180px';
            localStorage.removeItem('rbxstudio-layout');
            localStorage.removeItem('rbxstudio-bottom-height');
            refreshCM();
            resize();
            notify(t('notify_layout_reset'));
        }

        // ============ THREE.JS VARIABLES ============
        let selectedRef = null;          // the «main» selected object: its properties are in the Properties panel
        let selectedRefs = new Set();     // all selected (multi-selection); selectedRef is always included
        let selAnchorRef = null;          // what the Shift+click range is computed from
        let multiSelectMode = false;      // a tap adds/removes from the selection (for screens without Ctrl/Shift)
        // Ref of the script currently open in CodeMirror and its last
        let currentScriptRef = null;
        let currentScriptOrigSource = null;
        async function saveCurrentScriptIfDirty() {
            if (currentScriptRef === null || !cmEditor) return;
            const src = cmEditor.getValue();
            if (src === currentScriptOrigSource) return; // nothing changed — no extra request needed
            await api('POST', '/api/instance/' + currentScriptRef, { prop: 'Source', value: src });
            currentScriptOrigSource = src;
        }
        let expanded = new Set();
        let treeData = [];
        let searchText = '';
        let sceneObjs = {};
        let camera;
        let renderer;
        let scene;
        let raycaster;
        let mouse;
        let isDragging = false;
        let prevMouse = { x: 0, y: 0 };
        let spherical = { theta: Math.PI / 4, phi: Math.PI / 3, r: 30 };
        let target = { x: 0, y: 2, z: 0 };
        let keysPressed = {};
        let joyVector = { x: 0, y: 0 }; // analog stick: x — left/right, y — forward/back
        let moveSpeed = 1.0;
        let fpsFrames = 0;
        acseration = 0;
        speed = 0;
        time_move = 0;
        let fpsTime = performance.now();
        let currentFPS = 0;
        let lastCameraUpdate = 0;
        const CAMERA_UPDATE_INTERVAL = 2000;
        let lastReloadTarget = { x: null, y: null, z: null };

        // Loading used to be triggered only by WASD movement, and with
        function maybeReloadNearby(now) {
            if (isPlaying) return; // Play has its own separate loading around the character
            if (now - lastCameraUpdate < CAMERA_UPDATE_INTERVAL) return;
            const moved = lastReloadTarget.x === null
                ? Infinity
                : Math.hypot(target.x - lastReloadTarget.x, target.y - lastReloadTarget.y, target.z - lastReloadTarget.z);
            const threshold = (qualitySettings.renderDistance || 300) * 0.25;
            if (moved < threshold) return;
            reloadScene();
        }

        // Cache for raycasting
        let raycasterCache = {
            lastUpdate: 0,
            objects: [],
            updateInterval: 100
        };

        // ============ NOTIFICATIONS ============
        function notify(msg, type = 'ok') {
            const d = document.createElement('div');
            d.className = 'notif' + (type === 'err' ? ' err' : type === 'warn' ? ' warn' : '');
            d.textContent = msg;
            document.getElementById('notify').appendChild(d);
            setTimeout(() => d.remove(), 3000);
        }

        async function api(method, url, body) {
            const opts = {
                method: method,
                // X-Lang lets the server localize its error messages (see _alang in app.py)
                headers: { 'Content-Type': 'application/json', 'X-Lang': (typeof LANG !== 'undefined' ? LANG : 'en') }
            };
            if (body) {
                opts.body = JSON.stringify(body);
            }
            const r = await fetch(url, opts);
            return r.json();
        }

        // ============ LIGHTING (cheap by design) ============
        // Why it doesn't lag: NO shadow maps and NO real point
        // lights. MeshLambertMaterial in three r128 computes lighting per vertex,
        // so a PointLight on large boxes would look wrong anyway, and
        // every such light also means recompiling the shaders of all materials.
        // Instead: Hemisphere (+ a Directional «sun» on medium/high) —
        // the number of lights depends only on the preset and doesn't change during play;
        // lighting from the map settings (ClockTime, Brightness, Ambient) is computed ONCE
        // when the map loads, not every frame; the map's lamps (PointLight/SpotLight)
        // are drawn as a glow — ALL in one THREE.Points (1 draw call).
        let hemiLight = null, sunLight = null;
        let mapLighting = null;       // the /api/lighting response (or null — the map has no Lighting)
        let _glowTex = null;
        let _dayFactor = 1;           // 0 night .. 1 day — from the map's ClockTime

        function _lerpN(a, b, t) { return a + (b - a) * t; }

        function buildSceneLights() {
            if (!scene) return;
            _lampInit();
            if (hemiLight) scene.remove(hemiLight);
            if (sunLight) scene.remove(sunLight);
            hemiLight = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, qualitySettings.ambientLight);
            scene.add(hemiLight);
            sunLight = null;
            if (qualitySettings.dirLight > 0) {
                sunLight = new THREE.DirectionalLight(0xffffff, qualitySettings.dirLight);
                sunLight.position.set(20, 40, 20);
                scene.add(sunLight);
            }
            applyMapLighting();
            applyMapSky();   // low — no skybox, medium/high — with it
        }

        function applyMapLighting() {
            if (!scene || !hemiLight) return;
            const ml = mapLighting && mapLighting.lighting;
            const sky = new THREE.Color(SKY_COLOR);
            const skyCol = new THREE.Color(0xffffff), gndCol = new THREE.Color(0x8a8a8a);
            const sunCol = new THREE.Color(1, 1, 1);
            const sunDir = new THREE.Vector3(20, 40, 20).normalize();
            let bright = 1;
            _dayFactor = 1;
            if (ml) {
                const ang = (ml.clockTime - 6) / 12 * Math.PI;        // 6h sunrise, 12h zenith, 18h sunset
                const elev = Math.sin(ang);
                let day = Math.max(0, Math.min(1, (elev + 0.1) / 0.4));
                day = day * day * (3 - 2 * day);                       // smooth dawn/dusk
                _dayFactor = day;
                sunDir.set(-Math.cos(ang), Math.max(elev, 0.05), 0.35).normalize();
                const warm = Math.max(0, Math.min(1, 1 - elev / 0.45)); // low sun — warm
                sunCol.setRGB(1, _lerpN(1, 0.72, warm), _lerpN(1, 0.5, warm));
                // Ambient in Roblox is dark (it also has sky light) — pull it toward white,
                // but not below the floor, otherwise the scene on a phone will go black.
                const oa = ml.outdoorAmbient || [0.5, 0.5, 0.5], am = ml.ambient || oa;
                const floorSky = sunLight ? 0.45 : 0.7, floorGnd = sunLight ? 0.25 : 0.4;
                skyCol.setRGB(Math.max(floorSky, _lerpN(oa[0], 1, 0.5)), Math.max(floorSky, _lerpN(oa[1], 1, 0.5)), Math.max(floorSky, _lerpN(oa[2], 1, 0.5)));
                gndCol.setRGB(Math.max(floorGnd, am[0] * 0.9), Math.max(floorGnd, am[1] * 0.9), Math.max(floorGnd, am[2] * 0.9));
                skyCol.lerp(new THREE.Color(0.22, 0.26, 0.42), (1 - day) * 0.8);   // at night — blue half-darkness
                gndCol.lerp(new THREE.Color(0.08, 0.09, 0.15), (1 - day) * 0.8);
                sky.lerp(new THREE.Color(0x0a1030), 1 - day);
                // Roblox adds Lighting.Ambient everywhere, day or night: the night blend must not go darker than it
                // (otherwise an interior with Ambient 0.35 lit only by lamps turned pitch black)
                if (ml.ambient) {
                    skyCol.setRGB(Math.max(skyCol.r, ml.ambient[0] * 0.9), Math.max(skyCol.g, ml.ambient[1] * 0.9), Math.max(skyCol.b, ml.ambient[2] * 0.9));
                    gndCol.setRGB(Math.max(gndCol.r, ml.ambient[0] * 0.8), Math.max(gndCol.g, ml.ambient[1] * 0.8), Math.max(gndCol.b, ml.ambient[2] * 0.8));
                }
                bright = Math.max(0.4, Math.min(1.6, ml.brightness / 2));
            }
            // The map's ColorCorrectionEffect — no post-processing (it's expensive on a phone): tone and brightness
            // are baked into the light colors; contrast/saturation are not reproduced.
            const cc = mapLighting && mapLighting.colorCorrection;
            if (cc) {
                const k = Math.max(0.5, 1 + cc.brightness);
                skyCol.multiply(new THREE.Color(cc.tint[0] * k, cc.tint[1] * k, cc.tint[2] * k));
                gndCol.multiply(new THREE.Color(cc.tint[0] * k, cc.tint[1] * k, cc.tint[2] * k));
                sunCol.multiply(new THREE.Color(cc.tint[0], cc.tint[1], cc.tint[2]));
            }
            hemiLight.color.copy(skyCol);
            hemiLight.groundColor.copy(gndCol);
            hemiLight.intensity = qualitySettings.ambientLight;
            if (sunLight) {
                sunLight.color.copy(sunCol);
                sunLight.position.copy(sunDir).multiplyScalar(100);
                sunLight.intensity = qualitySettings.dirLight * bright * _dayFactor;
            }
            // Sky/fog. The map's fog distance is applied only outside Play (in Play fog.far = streaming distance).
            currentSkyColor = sky.getHex();
            if (!_skyCube) {   // the map has a skybox — don't touch the background
                if (scene.background && scene.background.isColor) scene.background.copy(sky);
                else scene.background = new THREE.Color(sky);
            }
            if (scene.fog) {
                scene.fog.color.copy(sky);
                if (ml && !isPlaying && ml.fogEnd < 50000 && ml.fogEnd > ml.fogStart) {
                    if (ml.fogColor) scene.fog.color.setRGB(ml.fogColor[0], ml.fogColor[1], ml.fogColor[2]);
                    scene.fog.near = Math.max(0, ml.fogStart);
                    scene.fog.far = Math.max(60, ml.fogEnd);
                }
            }
            rebuildMapGlow();
            rebuildLampField();
        }

        // Map lamps: one glow sprite per lamp. Lamps are split into three buckets by Range (spot size),
        // each bucket is ONE THREE.Points: no more than 3 draw calls at any number of lamps.
        let glowObjs = [];
        // Light beams of SpotLight/SurfaceLight: see-through cones, all merged into one mesh (1 draw call).
        // Additive blending, so the fade to black at the far end reads as fading to nothing.
        function addLampBeams(L) {
            if (currentQuality === 'low') return;
            const pos = [], col = [], SEG = 14;
            const vis = 0.035 + 0.06 * (1 - _dayFactor);
            for (const l of L) {
                if (!l.dir) continue;
                const d = new THREE.Vector3().fromArray(l.dir).normalize();
                const u = new THREE.Vector3(0, 1, 0);
                if (Math.abs(d.y) > 0.9) u.set(1, 0, 0);
                u.cross(d).normalize();
                const w = new THREE.Vector3().crossVectors(d, u);
                const len = Math.min(l.range, 14);
                const rad = len * Math.tan(Math.min(l.angle, 120) * Math.PI / 360);
                const k = vis * Math.max(0.4, Math.min(1.5, l.b / 2));
                const rim = i => {
                    const a = i / SEG * Math.PI * 2, c = Math.cos(a) * rad, s = Math.sin(a) * rad;
                    return [l.x + d.x * len + u.x * c + w.x * s, l.y + d.y * len + u.y * c + w.y * s, l.z + d.z * len + u.z * c + w.z * s];
                };
                for (let i = 0; i < SEG; i++) {
                    pos.push(l.x, l.y, l.z, ...rim(i), ...rim(i + 1));
                    col.push(l.color[0] * k, l.color[1] * k, l.color[2] * k, 0, 0, 0, 0, 0, 0);
                }
            }
            if (!pos.length) return;
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
            const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
                vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending, fog: false,
            }));
            mesh.renderOrder = 4;
            mesh.raycast = () => { };   // a beam must not catch taps meant for parts
            scene.add(mesh);
            glowObjs.push(mesh);
        }

        function rebuildMapGlow() {
            for (const g of glowObjs) { scene.remove(g); g.geometry.dispose(); g.material.dispose(); }
            glowObjs = [];
            const L = mapLighting && mapLighting.lights;
            if (!L || !L.length) return;
            addLampBeams(L);   // 3 draw calls at most, so it is drawn on every preset (on low the lamps used to be invisible)
            if (!_glowTex) {
                const c = document.createElement('canvas');
                c.width = c.height = 64;
                const g = c.getContext('2d');
                const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
                grad.addColorStop(0, 'rgba(255,255,255,1)');
                grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
                grad.addColorStop(1, 'rgba(255,255,255,0)');
                g.fillStyle = grad;
                g.fillRect(0, 0, 64, 64);
                _glowTex = new THREE.CanvasTexture(c);
            }
            const vis = 0.45 + 0.55 * (1 - _dayFactor);   // the glow is more noticeable at night
            const buckets = [{ size: 6, items: [] }, { size: 12, items: [] }, { size: 20, items: [] }];
            for (const l of L) buckets[l.range <= 10 ? 0 : (l.range <= 25 ? 1 : 2)].items.push(l);
            for (const bk of buckets) {
                if (!bk.items.length) continue;
                const pos = new Float32Array(bk.items.length * 3), col = new Float32Array(bk.items.length * 3);
                bk.items.forEach((l, i) => {
                    pos[i * 3] = l.x; pos[i * 3 + 1] = l.y; pos[i * 3 + 2] = l.z;
                    const k = Math.max(0.3, Math.min(1, 0.3 + l.b * 0.07)) * vis;
                    col[i * 3] = l.color[0] * k; col[i * 3 + 1] = l.color[1] * k; col[i * 3 + 2] = l.color[2] * k;
                });
                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
                geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
                const pts = new THREE.Points(geo, new THREE.PointsMaterial({
                    size: bk.size, sizeAttenuation: true, map: _glowTex, vertexColors: true,
                    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
                }));
                pts.renderOrder = 5;
                scene.add(pts);
                glowObjs.push(pts);
            }
        }

        // ============ LAMP LIGHT FIELD ============
        // Real point lights are off the table (per-vertex Lambert on big boxes + shader recompiles), so before this the
        // map's lamps lit NOTHING: a lamp-lit interior was just a flat dark box. Instead ALL the map's lamps are baked into
        // ONE small RGBA texture over the XZ plane, and the Lambert fragment shader adds one texture fetch per pixel:
        // warm pools of light under each lamp for the price of a single sample. Rebuilt only when the map's lights change.
        let _lampU = null, _lampTex = null;
        function _lampInit() {   // THREE is loaded after this file starts, so nothing here may run at the top level
            if (_lampU) return;
            _lampU = { lampMap: { value: null }, lampRect: { value: new THREE.Vector4(0, 0, 1, 1) }, lampK: { value: 0 } };
            // every Lambert material (the map's parts, avatars, clones) gets the lamp field; the key is shared, so it is one extra program
            THREE.Material.prototype.onBeforeCompile = function (shader) { if (this.isMeshLambertMaterial) _patchLampShader(shader); };
        }
        function _patchLampShader(shader) {
            _lampInit();
            shader.uniforms.lampMap = _lampU.lampMap;
            shader.uniforms.lampRect = _lampU.lampRect;
            shader.uniforms.lampK = _lampU.lampK;
            shader.vertexShader = 'varying vec3 vLampWP;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
                '#include <worldpos_vertex>\n vec4 lampWP = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\n lampWP = instanceMatrix * lampWP;\n#endif\n vLampWP = ( modelMatrix * lampWP ).xyz;');
            shader.fragmentShader = 'uniform sampler2D lampMap;\nuniform vec4 lampRect;\nuniform float lampK;\nvarying vec3 vLampWP;\n' +
                shader.fragmentShader.replace('reflectedLight.indirectDiffuse *= BRDF_Diffuse_Lambert( diffuseColor.rgb );',
                    'vec2 lampUv = ( vLampWP.xz - lampRect.xy ) / lampRect.zw;\n' +
                    ' vec3 lampLight = ( lampUv.x >= 0.0 && lampUv.x <= 1.0 && lampUv.y >= 0.0 && lampUv.y <= 1.0 ) ? texture2D( lampMap, lampUv ).rgb * lampK : vec3( 0.0 );\n' +
                    ' reflectedLight.indirectDiffuse += lampLight * PI;\n' +
                    ' reflectedLight.indirectDiffuse *= BRDF_Diffuse_Lambert( diffuseColor.rgb );');
        }
        function rebuildLampField() {
            _lampInit();
            const L = mapLighting && mapLighting.lights;
            if (!L || !L.length) { _lampU.lampK.value = 0; return; }
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
            for (const l of L) {
                x0 = Math.min(x0, l.x - l.range); x1 = Math.max(x1, l.x + l.range);
                z0 = Math.min(z0, l.z - l.range); z1 = Math.max(z1, l.z + l.range);
            }
            const cell = Math.max(2, Math.max(x1 - x0, z1 - z0) / 200);
            const w = Math.ceil((x1 - x0) / cell) + 1, h = Math.ceil((z1 - z0) / cell) + 1;
            const acc = new Float32Array(w * h * 3);
            for (const l of L) {
                const R = Math.max(1, l.range), vh = 0.3 * R, gain = l.b * 0.1;   // vh: a lamp hung high still reaches the floor
                const ix0 = Math.max(0, Math.floor((l.x - R - x0) / cell)), ix1 = Math.min(w - 1, Math.ceil((l.x + R - x0) / cell));
                const iz0 = Math.max(0, Math.floor((l.z - R - z0) / cell)), iz1 = Math.min(h - 1, Math.ceil((l.z + R - z0) / cell));
                for (let iz = iz0; iz <= iz1; iz++) {
                    for (let ix = ix0; ix <= ix1; ix++) {
                        const d = Math.hypot(x0 + (ix + 0.5) * cell - l.x, z0 + (iz + 0.5) * cell - l.z);
                        const f = 1 - Math.hypot(d, vh) / R;
                        if (f <= 0) continue;
                        const k = f * f * gain, o = (iz * w + ix) * 3;
                        acc[o] += l.color[0] * k; acc[o + 1] += l.color[1] * k; acc[o + 2] += l.color[2] * k;
                    }
                }
            }
            const data = new Uint8Array(w * h * 4);
            for (let i = 0, n = w * h; i < n; i++) {
                for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(acc[i * 3 + c] / 2 * 255)));
                data[i * 4 + 3] = 255;
            }
            if (_lampTex) _lampTex.dispose();
            _lampTex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
            _lampTex.magFilter = _lampTex.minFilter = THREE.LinearFilter;
            _lampTex.wrapS = _lampTex.wrapT = THREE.ClampToEdgeWrapping;
            _lampTex.needsUpdate = true;
            _lampU.lampMap.value = _lampTex;
            _lampU.lampRect.value.set(x0, z0, w * cell, h * cell);
            _lampU.lampK.value = 2.0 * (0.6 + 0.4 * (1 - _dayFactor));   // lamps matter more at night
        }

        // Map skybox (Sky): a cube of six faces, loaded once when the map opens — costs nothing per frame.
        // Only medium/high. three face order: +X,-X,+Y,-Y,+Z,-Z = Rt,Lf,Up,Dn,Bk,Ft
        // (in Roblox Front looks along -Z, Back along +Z). No network/failed to load — the sky color stays.
        let _skyCube = null, _skySig = '';
        function applyMapSky() {
            const sk = mapLighting && mapLighting.sky;
            const sig = (sk && currentQuality !== 'low') ? [sk.Rt, sk.Lf, sk.Up, sk.Dn, sk.Bk, sk.Ft].join(',') : '';
            if (sig === _skySig) return;
            _skySig = sig;
            if (_skyCube) { _skyCube.dispose(); _skyCube = null; }
            if (!sig) { applyMapLighting(); return; }
            const urls = [sk.Rt, sk.Lf, sk.Up, sk.Dn, sk.Bk, sk.Ft].map(id => '/api/asset-proxy?id=' + id);
            new THREE.CubeTextureLoader().load(urls, (cube) => {
                if (_skySig !== sig) { cube.dispose(); return; }  // the map was changed while loading
                cube.encoding = THREE.sRGBEncoding;
                _skyCube = cube;
                scene.background = cube;
            }, undefined, () => { logLuaOutput('warn', t('warn_sky_failed')); });
        }

        async function refreshMapLighting() {
            let r = null;
            try { r = await api('GET', '/api/lighting'); } catch (e) { emuWarn('swallow:L1349', 'block near script.js:1349: ' + _errText(e) + ' (no network/server — default lighting)'); }
            mapLighting = (r && r.ok && r.found) ? r : null;
            applyMapLighting();
            applyMapSky();
        }

        // A round «shadow» under the player (third-person view) — instead of shadow maps: 1 draw call,
        // 1 downward ray every 2 frames.
        let blobShadow = null, _blobFrame = 0;
        function _makeBlobShadow() {
            const geo = new THREE.CircleGeometry(1, 24);
            geo.rotateX(-Math.PI / 2);
            const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
                color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, fog: false,
                polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
            }));
            m.renderOrder = 2;
            m.visible = false;
            return m;
        }
        function _disposeBlobShadow() {
            if (!blobShadow) return;
            scene.remove(blobShadow);
            blobShadow.geometry.dispose();
            blobShadow.material.dispose();
            blobShadow = null;
        }
        function updateBlobShadow() {
            if (!blobShadow || !charBody || !physicsWorld) return;
            if (!thirdPerson) { blobShadow.visible = false; return; }
            const x = charBody.position.x, y = charBody.position.y, z = charBody.position.z;
            if ((_blobFrame++ & 1) === 0) {
                const res = new CANNON.RaycastResult();
                physicsWorld.raycastClosest(new CANNON.Vec3(x, y, z), new CANNON.Vec3(x, y - 60, z),
                    { collisionFilterMask: _charRayMask(), skipBackfaces: true }, res);
                if (res.hasHit) {
                    const k = Math.max(0.35, 1 - (y - res.hitPointWorld.y) / 25); // higher above the ground — smaller and paler
                    blobShadow.position.y = res.hitPointWorld.y + 0.06;
                    blobShadow.scale.setScalar(CHAR_RADIUS * 1.5 * k);
                    blobShadow.material.opacity = 0.38 * k;
                    blobShadow.visible = true;
                } else blobShadow.visible = false;
            }
            blobShadow.position.x = x;
            blobShadow.position.z = z;
        }

        // Snapshot of the current viewport frame for the AI assistant (editor and Play). Render and read the canvas in one
        // task — without preserveDrawingBuffer the buffer would already be cleared. Downscale to maxSide, return a JPEG data URL.
        window.rswCaptureScene = function (maxSide, quality) {
            try {
                if (!renderer || !scene || !camera) return null;
                renderer.render(scene, camera);
                const src = renderer.domElement;
                if (!src.width || !src.height) return null;
                const k = Math.min(1, (maxSide || 1024) / Math.max(src.width, src.height));
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(src.width * k));
                c.height = Math.max(1, Math.round(src.height * k));
                const g = c.getContext('2d');
                g.fillStyle = '#000';
                g.fillRect(0, 0, c.width, c.height);
                g.drawImage(src, 0, 0, c.width, c.height);
                return c.toDataURL('image/jpeg', quality || 0.8);
            } catch (e) { return null; }
        };

        // ============ THREE.JS INIT ============
        function initThree() {
            const vp = document.getElementById('viewport');

            renderer = new THREE.WebGLRenderer({
                antialias: qualitySettings.antialias,
                powerPreference: currentQuality === 'high' ? "high-performance" : "low-power",
                // highp on all presets: mediump (16-bit) on mobile GPUs causes flicker/«noise»
                // on animated and textured models (the avatar), and there's almost no FPS gain.
                // If the GPU can't do highp in shaders, three falls back to mediump on its own.
                precision: "highp"
            });
            // SHARPNESS FIX ON PHONES:
            applyPixelRatio();
            renderer.shadowMap.enabled = qualitySettings.shadows;
            vp.appendChild(renderer.domElement);

            // TEMPORARY DIAGNOSTICS:
            try {
                const dbgExt = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
                const gpuInfo = dbgExt
                    ? renderer.getContext().getParameter(dbgExt.UNMASKED_RENDERER_WEBGL)
                    : 'n/a (extension unavailable)';
                notify('GPU: ' + gpuInfo, 'warn');
                console.log('WebGL renderer:', gpuInfo);
                // The same as one line in Output (stays on screen, doesn't vanish like a toast): it shows
                // what precision/depth/WebView version the phone really runs with.
                const gl = renderer.getContext();
                const wv = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '?';
                const gfxLine = 'GPU: ' + gpuInfo + ' | ' + (renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1')
                    + ' | precision ' + renderer.capabilities.precision + ' | depth ' + gl.getParameter(gl.DEPTH_BITS) + ' bit'
                    + ' | AA ' + (gl.getContextAttributes().antialias ? 'on' : 'off') + ' | DPR ' + window.devicePixelRatio
                    + ' | quality ' + currentQuality + ' | WebView ' + wv;
                console.log(gfxLine);
                setTimeout(() => { try { logLuaOutput('info', gfxLine); } catch (e) { /* Output is not ready */ } }, 3000);
            } catch (e) {
                console.log('Failed to get GPU info:', e);
            }

            scene = new THREE.Scene();
            scene.background = new THREE.Color(currentSkyColor); // light blue sky instead of a dark blue/black background
            // qualitySettings.fog is disabled on High (fog:false) — that's fine for
            scene.fog = new THREE.Fog(currentSkyColor, 50, qualitySettings.fog ? 400 : qualitySettings.renderDistance);

            camera = new THREE.PerspectiveCamera(60, 1, 0.5, 500);

            // Initialize the raycaster with the right settings
            raycaster = new THREE.Raycaster();
            raycaster.params.Points.threshold = 0.1;
            raycaster.params.Line.threshold = 0.1;

            mouse = new THREE.Vector2();

            // Lighting
            buildSceneLights();

            updateHelpers();
            window._selBox = null;
            resize();
            window.addEventListener('resize', resize);

            // Mouse
            renderer.domElement.addEventListener('mousedown', onMD);
            renderer.domElement.addEventListener('mousemove', onMM);
            renderer.domElement.addEventListener('mouseup', onMU);
            renderer.domElement.addEventListener('wheel', onWh, { passive: false });
            renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

            // Touch
            renderer.domElement.addEventListener('touchstart', onTS, { passive: false });
            renderer.domElement.addEventListener('touchmove', onTM, { passive: false });
            renderer.domElement.addEventListener('touchend', onTE);

            updateCamera();
            animate();
            // Tree — only if the map is already loaded (the server was started with a file); otherwise /api/tree answered 400 and that landed in the log.
            // The tree picks up a new/opened map by itself (loadTree after open/create).
            api('GET', '/api/status').then(st => { if (st && st.loaded) loadTree(); }).catch(() => {});

            // Viewport focus for WASD
            vp.addEventListener('click', () => vp.focus());
            vp.focus();

            // Mobile gamepad: up/down buttons
            document.querySelectorAll('.pad-btn').forEach(btn => {
                const key = btn.dataset.key;
                btn.addEventListener('touchstart', e => {
                    e.preventDefault();
                    e.stopPropagation();
                    keysPressed[key] = true;
                    if (key === 'e') luaSetKeySrc('Space', 'virt', true);
                    if (isPlaying && key === 'e' && !luaControlsDisabled) jumpQueued = true;
                    btn.classList.add('active');
                }, { passive: false });
                ['touchend', 'touchcancel'].forEach(ev =>
                    btn.addEventListener(ev, e => {
                        e.preventDefault();
                        keysPressed[key] = false;
                        if (key === 'e') luaSetKeySrc('Space', 'virt', false);
                        btn.classList.remove('active');
                    }, { passive: false })
                );
            });

            // Mobile gamepad: analog movement stick
            initJoystick();
        }

        function initJoystick() {
            const zone = document.getElementById('joy-zone');
            const base = document.getElementById('joy-base');
            const thumb = document.getElementById('joy-thumb');
            const pad = document.getElementById('mobile-pad');
            const vp = document.getElementById('viewport');
            if (!zone || !base || !thumb || !pad || !vp) return;
            let maxR = 30;       // px, the maximum stick knob travel from the center of base
            let deadZone = 6;    // px — a small trembling finger shift must not produce movement
            let touchId = null;

            // The stick size depends on the viewport: in a narrow phone window a 112px circle + a 240px zone covered
            // half the screen and the game buttons under them. Range 56..112 px, everything else (knob, travel, E/Q buttons) — proportionally.
            function layout() {
                const r = vp.getBoundingClientRect();
                const size = Math.max(72, Math.min(140, Math.round(Math.min(r.width, r.height) * 0.42)));
                pad.style.setProperty('--joy', size + 'px');
                // Knob travel almost to the edge of the circle (it used to be 0.27 — full deflection in ~20px, the stick was «jerky»)
                maxR = size * 0.45;
                deadZone = size * 0.1;
            }
            layout();
            if (typeof ResizeObserver !== 'undefined') new ResizeObserver(layout).observe(vp);
            window.addEventListener('resize', layout);

            function setThumb(dx, dy) {
                thumb.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
            }

            // A «floating» stick: on touchstart the base circle itself moves
            function placeBase(clientX, clientY) {
                const zr = zone.getBoundingClientRect();
                const half = base.offsetWidth / 2;
                let localCX = clientX - zr.left;
                let localCY = clientY - zr.top;
                localCX = Math.max(half, Math.min(zr.width - half, localCX));
                localCY = Math.max(half, Math.min(zr.height - half, localCY));
                base.style.left = (localCX - half) + 'px';
                base.style.bottom = (zr.height - localCY - half) + 'px';
            }

            function handleMove(clientX, clientY) {
                const rect = base.getBoundingClientRect();
                const cx = rect.left + rect.width / 2;
                const cy = rect.top + rect.height / 2;
                let dx = clientX - cx;
                let dy = clientY - cy;
                const dist = Math.hypot(dx, dy);
                if (dist < deadZone) {
                    setThumb(0, 0);
                    joyVector.x = 0;
                    joyVector.y = 0;
                    return;
                }
                if (dist > maxR) {
                    dx = dx / dist * maxR;
                    dy = dy / dist * maxR;
                }
                setThumb(dx, dy);
                // Deflection 0..1 after the dead zone + a light curve (m^1.5): precise direction/speed control near the center,
                // full travel at the edge. Direction is taken from the finger so that jitter near the center doesn't spin the character.
                const m = Math.min(1, (Math.min(dist, maxR) - deadZone) / (maxR - deadZone));
                const k = Math.pow(m, 1.5) / Math.max(1e-6, Math.hypot(dx, dy));
                joyVector.x = dx * k;
                joyVector.y = -dy * k; // drag up the screen — move forward
            }

            function resetJoy() {
                touchId = joyTouchId = null;
                base.classList.remove('active');
                joyVector.x = 0;
                joyVector.y = 0;
                setThumb(0, 0);
                // return the base to the zone's original corner for the next touch
                base.style.left = '0px';
                base.style.bottom = '0px';
            }

            // A game button/field/list under the finger is its own touch, the stick doesn't intercept it (an invisible zone
            // with pointer-events:all used to cover any GUI button in the bottom-left corner). The zone itself is pointer-events:none,
            // so the press reaches the button anyway; here we only decide whether to start the stick.
            // true — it is NOT a stick under the finger: a game button/field/list, E/Q buttons or something outside the viewport (a dialog, Explorer).
            // The floating Output panel (in portrait it lies over the zone) is «transparent» for this decision: the stick
            // still wins over it, as before when the zone was above the panel by z-index.
            function guiControlAt(x, y) {
                for (const el of document.elementsFromPoint(x, y)) {
                    if (el.closest('#bottom-panel')) continue;
                    if (el.closest('.pad-btn')) return true;
                    if (!el.closest('#viewport')) return true;
                    // The editor's own buttons and fields inside the viewport (toolbar ✥ ⟳ ⤢, Play/Stop, quality, snap steps).
                    // They used to fall under the general rule «inside #viewport — not a button», and in landscape, where the stick zone
                    // (up to 2×--joy tall) reaches the toolbar, the stick intercepted the touch before the button itself.
                    if (el.closest('#tf-bar, #tf-steps, #quality-selector, #play-stop-fab, button, input, select, textarea, label, a[href], [role="button"]')) return true;
                    // elementsFromPoint already excludes pointer-events:none, i.e. everything left inside #gui-overlay is
                    // a button, TextBox, ScrollingFrame, Active Frame or a Frame with a script on InputBegan, etc.
                    if (el.closest('#gui-overlay') && el.id !== 'gui-overlay') return true;
                    if (el.closest('#joy-zone, #mobile-pad, #gui-overlay, canvas, #viewport')) return false;
                }
                return false;
            }
            function inZone(x, y) {
                const zr = zone.getBoundingClientRect();
                return zr.width > 0 && x >= zr.left && x <= zr.right && y >= zr.top && y <= zr.bottom;
            }

            document.addEventListener('touchstart', e => {
                if (touchId !== null) return;
                for (const t of e.changedTouches) {
                    if (!inZone(t.clientX, t.clientY) || guiControlAt(t.clientX, t.clientY)) continue;
                    if (typeof gzHit === 'function' && gzHit(t.clientX, t.clientY)) continue;   // a gizmo handle is more important than the stick
                    e.preventDefault();
                    e.stopPropagation();
                    touchId = joyTouchId = t.identifier;
                    base.classList.add('active');
                    placeBase(t.clientX, t.clientY);
                    handleMove(t.clientX, t.clientY);
                    break;
                }
            }, { capture: true, passive: false });

            // The browser sends ONE touchmove for all fingers that moved on one element. The stick used to call
            // stopPropagation always, and the camera (a finger on the canvas) didn't get the event while the stick finger moved too.
            // Now we swallow the event only if it has no foreign fingers; foreign ones pass the stick finger through joyTouchId.
            document.addEventListener('touchmove', e => {
                if (touchId === null) return;
                for (const t of e.changedTouches) {
                    if (t.identifier === touchId) {
                        e.preventDefault();
                        if (e.changedTouches.length === 1) e.stopPropagation();
                        handleMove(t.clientX, t.clientY);
                        break;
                    }
                }
            }, { capture: true, passive: false });

            ['touchend', 'touchcancel'].forEach(ev => document.addEventListener(ev, e => {
                if (touchId === null) return;
                for (const t of e.changedTouches) {
                    if (t.identifier === touchId) {
                        if (e.changedTouches.length === 1) e.stopPropagation();
                        // the stick finger is still counted as «its own» until the end of this event (the camera/tap inside it skip it)
                        joyEndingId = t.identifier;
                        setTimeout(() => { joyEndingId = null; }, 0);
                        resetJoy();
                        break;
                    }
                }
            }, true));
        }

        function updateHelpers() {
            if (window._gridHelper) {
                scene.remove(window._gridHelper);
                window._gridHelper = null;
            }
            if (window._axesHelper) {
                scene.remove(window._axesHelper);
                window._axesHelper = null;
            }
            if (qualitySettings.helpers) {
                window._gridHelper = new THREE.GridHelper(200, 40, 0x374151, 0x1f2937);
                window._axesHelper = new THREE.AxesHelper(5);
                scene.add(window._gridHelper);
                scene.add(window._axesHelper);
            }
        }

        function toggleHelpers() {
            qualitySettings.helpers = !qualitySettings.helpers;
            updateHelpers();
            notify(qualitySettings.helpers ? t('notify_helpers_on') : t('notify_helpers_off'));
        }

        // The maximum DPR we actually use.
        function applyPixelRatio() {
            if (!renderer) return;
            const cap = currentQuality === 'high' ? 3 : currentQuality === 'medium' ? 1.5 : 1;
            const dpr = Math.min(window.devicePixelRatio || 1, cap);
            renderer.setPixelRatio(dpr);
        }

        function resize() {
            const vp = document.getElementById('viewport');
            const scale = qualitySettings.resolutionScale;
            const guiOverlayEl = document.getElementById('gui-overlay');
            // In Play the viewport is clamped to 16:9 (letterboxed with black bars
            let cssW = vp.clientWidth, cssH = vp.clientHeight, offX = 0, offY = 0;
            // On a phone (m-ui) letterboxing isn't needed: Roblox on mobile also takes the whole screen, and a 16:9 strip
            // in portrait left the game ~393×221 and shifted the GUI layout (the hotbar wrapped onto 2 rows).
            if (typeof isPlaying !== 'undefined' && isPlaying && !document.body.classList.contains('m-ui')) {
                const targetAspect = 16 / 9;
                const boxAspect = vp.clientWidth / Math.max(vp.clientHeight, 1);
                if (boxAspect > targetAspect) {
                    cssH = vp.clientHeight;
                    cssW = Math.floor(cssH * targetAspect);
                } else {
                    cssW = vp.clientWidth;
                    cssH = Math.floor(cssW / targetAspect);
                }
                offX = Math.floor((vp.clientWidth - cssW) / 2);
                offY = Math.floor((vp.clientHeight - cssH) / 2);
            }
            const w = Math.floor(cssW * scale);
            const h = Math.floor(cssH * scale);
            // IMPORTANT: setSize takes a CSS size (the third argument false —
            renderer.setSize(w, h, false);
            renderer.domElement.style.position = 'absolute';
            renderer.domElement.style.left = offX + 'px';
            renderer.domElement.style.top = offY + 'px';
            renderer.domElement.style.width = cssW + 'px';
            renderer.domElement.style.height = cssH + 'px';
            // #gui-overlay must cover EXACTLY the same area as
            if (guiOverlayEl) {
                guiOverlayEl.style.left = offX + 'px';
                guiOverlayEl.style.top = offY + 'px';
                guiOverlayEl.style.width = cssW + 'px';
                guiOverlayEl.style.height = cssH + 'px';
                guiOverlayEl.style.right = '';
                guiOverlayEl.style.bottom = '';
            }
            if (camera) {
                camera.aspect = w / Math.max(h, 1);
                camera.updateProjectionMatrix();
            }
        }

        // ============ ANIMATION ============

        // ============ Frame profiler (the line under the FPS counter) ============
        // Shows where the frame's ms go: the cannon step, the Lua scheduler, mesh sync, etc.
        const _PROF = { acc: {}, frames: 0, wrapped: false, el: null };
        function _profWrap(name, fn) {
            return function () {
                const t = performance.now();
                try { return fn.apply(this, arguments); }
                finally { _PROF.acc[name] = (_PROF.acc[name] || 0) + performance.now() - t; }
            };
        }
        function _profInstall() {
            if (_PROF.wrapped) return;
            _PROF.wrapped = true;
            const names = ['applyCharacterControl', 'updateHollowUnionGhosts', 'updateSurfaceGuis', 'luaStepWelds', 'updateTouchTriggers',
                'updateContactTouches', 'followCharacterCamera', 'updateProximityPrompts', 'maybeStreamGeometry', 'streamCloneBodies',
                'updateLuaScheduler', 'updateParticles', 'updateBeams', 'updateHighlights', 'updateSmallCull', 'updateBillboardGuis'];
            for (const n of names) { try { const f = eval(n); if (typeof f === 'function') eval(n + ' = _profWrap(n, f)'); } catch (e) { /* no such function */ } }
            const r = renderer.render.bind(renderer);
            renderer.render = function (a, b) { const t = performance.now(); r(a, b); _PROF.acc.render = (_PROF.acc.render || 0) + performance.now() - t; };
        }
        function _profWrapWorld() {
            if (!physicsWorld || physicsWorld._profd) return;
            physicsWorld._profd = true;
            const st = physicsWorld.step.bind(physicsWorld);
            physicsWorld.step = function (dt) { const t = performance.now(); st(dt); _PROF.acc.cannon = (_PROF.acc.cannon || 0) + performance.now() - t; };
        }
        function _profReport(frames) {
            const c = document.getElementById('fps-counter');
            if (!c) return;
            if (!_PROF.el) {
                _PROF.el = document.createElement('div');
                _PROF.el.style.cssText = 'position:fixed;z-index:99999;font:12px monospace;color:#fc6;background:rgba(0,0,0,.6);padding:2px 6px;pointer-events:none;max-width:70vw';
                document.body.appendChild(_PROF.el);
            }
            const rc = c.getBoundingClientRect();
            _PROF.el.style.left = rc.left + 'px'; _PROF.el.style.top = (rc.bottom + 2) + 'px';
            const rows = Object.entries(_PROF.acc).map(([k, v]) => [k, v / Math.max(1, frames)]).filter(r => r[1] >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 7);
            _PROF.el.textContent = 'ms/frame: ' + rows.map(r => r[0] + ' ' + r[1].toFixed(1)).join(' | ') + ' || bodies ' + (physicsWorld ? physicsWorld.bodies.length : 0) + ', step ' + _physStepEma.toFixed(1) + ' ms';
            _PROF.acc = {};
        }

        function animate() {
            requestAnimationFrame(animate);
            _updateHeldTool();

            fpsFrames++;
            const now = performance.now();
            if (now - fpsTime >= 1000) {
                currentFPS = Math.round(fpsFrames / ((now - fpsTime) / 1000));
                // TEMPORARY DIAGNOSTICS:
                const _dbgPR = renderer ? renderer.getPixelRatio() : '?';
                const _dbgSize = renderer ? renderer.getSize(new THREE.Vector2()) : { x: '?', y: '?' };
                const _dbgAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : '?';
                // There used to be Object.keys(sceneObjs).length here — a total
                let _visibleObjCount = 0;
                for (const _m of Object.values(sceneObjs)) {
                    if (_m.visible) _visibleObjCount++;
                }
                document.getElementById('fps-counter').textContent = 'FPS: ' + currentFPS + ' | ' + _visibleObjCount + ' obj' +
                    ' | PR:' + _dbgPR + ' | buf:' + Math.round(_dbgSize.x * _dbgPR) + 'x' + Math.round(_dbgSize.y * _dbgPR) +
                    ' | aniso:' + _dbgAniso + (isPlaying ? (' | loaded:' + Object.keys(physicsBodies).length) : '') +
                    ((_meshStats.ok + _meshStats.fail + _meshStats.pending) ? (' | mesh:' + _meshStats.ok + (_meshStats.fail ? ' ✗' + _meshStats.fail : '') + (_meshStats.pending ? ' …' + _meshStats.pending : '')) : '');
                fpsFrames = 0;
                fpsTime = now;
            }

            // WASD + analog stick — free camera flight (only in
            // edit mode; during Play movement is driven by the character's 'body')
            if (!isPlaying) {
                const forward = Math.max(-1, Math.min(1,
                    (keysPressed['w'] ? 1 : 0) - (keysPressed['s'] ? 1 : 0) + joyVector.y));
                const strafe = Math.max(-1, Math.min(1,
                    (keysPressed['d'] ? 1 : 0) - (keysPressed['a'] ? 1 : 0) + joyVector.x));
                const vertical = (keysPressed['e'] ? 1 : 0) - (keysPressed['q'] ? 1 : 0);

                const anyMove = forward !== 0 || strafe !== 0 || vertical !== 0;


                if (anyMove) {


                    const direction = new THREE.Vector3();
                    camera.getWorldDirection(direction);
                    const right = new THREE.Vector3();
                    right.crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();
                    speed = moveSpeed * (spherical.r / 30) * 0.25;
                    //acseration needs to be renamed correctly;
                    if (forward) {
                        acseration = acseration + 0.1;
                        if (acseration > 1) {
                            speed = speed + acseration / 50
                        }
                    }
                    if (now - time_move > 100) {
                        acseration = 0;
                    }
                    time_move = now



                    target.x += direction.x * speed * forward + right.x * speed * strafe;
                    target.z += direction.z * speed * forward + right.z * speed * strafe;
                    target.y += speed * vertical;

                    updateCamera();
                    maybeReloadNearby(now);
                }
            }

            // Previously an exception inside stepPhysics() (for example, because of bad
            // data from the map's Lua script) escaped from animate() unhandled.
            // requestAnimationFrame(animate) had already been called on the line above, so
            // the next frame was still scheduled and the loop didn't stop — but
            // if the error repeated EVERY frame (for example, something on the map
            // steadily corrupts the same object), physics and rendering of that same
            // scene silently never ran AT ALL: the screen froze ("game time
            // isn't moving"), and the error itself was only visible in the
            // browser console, which is unreachable on a phone. Now it
            // lands in Output — and doesn't spam: the same message
            // is printed at most once every 2 seconds, and we still try
            // to render separately so that a physics failure alone doesn't
            // freeze the whole picture.
            try {
                stepPhysics();
            } catch (e) {
                _reportFrameError('stepPhysics', e);
            }
            try {
                updateParticles(now);
            } catch (e) {
                _reportFrameError('particles', e);
            }
            try {
                updateBeams();
            } catch (e) {
                _reportFrameError('beams', e);
            }
            if (isPlaying) { try { updateNpcMoves(now); } catch (e) { _reportFrameError('npc-moves', e); } }
            if (isPlaying) {
                try { updateHighlights(now); } catch (e) { _reportFrameError('highlight', e); }
                try { updateSmallCull(now); } catch (e) { _reportFrameError('smallcull', e); }
            }
            try {
                gzTick();
            } catch (e) {
                _reportFrameError('transformTools', e);
            }
            try {
                renderer.render(scene, camera);
            } catch (e) {
                _reportFrameError('render', e);
            }
            if (isPlaying || _editBbReady) {
                try { updateBillboardGuis(); } catch (e) { _reportFrameError('billboard', e); }
            }
        }
        let _lastFrameErrorMsg = null, _lastFrameErrorAt = 0;
        function _reportFrameError(where, e) {
            const msg = where + ': ' + (e && e.message || e);
            const now = performance.now();
            if (msg === _lastFrameErrorMsg && now - _lastFrameErrorAt < 2000) return;
            _lastFrameErrorMsg = msg;
            _lastFrameErrorAt = now;
            logLuaOutput('error', msg, null, e && e.stack || null);
        }

        let thirdPerson = false; // true — the camera is behind the character cube, not in the eyes
        const THIRD_PERSON_DIST = 12;
        // Camera distance in Play — like Roblox: from 0.5 to 128 studs (CameraMaxZoomDistance by default).
        let playCamDist = THIRD_PERSON_DIST;
        const PLAY_CAM_MIN = 0.5, PLAY_CAM_MAX = 128;
        // Two-finger pinch: true — spreading the fingers brings the camera CLOSER, pinching zooms out;
        // false — the opposite. (The mouse wheel is unaffected: down — zooms out.)
        const PINCH_SPREAD_ZOOMS_IN = true;
        function applyPlayZoom(factor) {   // factor > 1 — zoom out, < 1 — zoom in
            if (!isFinite(factor) || factor <= 0) return;
            if (!thirdPerson) {
                if (factor <= 1) return;               // already at point-blank range (first person)
                thirdPerson = true; playCamDist = 1.5; // zooming out from first person — switch to third
                if (charMesh) charMesh.visible = true;
            }
            playCamDist = Math.max(PLAY_CAM_MIN, Math.min(PLAY_CAM_MAX, playCamDist * factor));
            if (playCamDist <= 0.8 && factor < 1) {    // point-blank again — first person once more, like in Roblox
                thirdPerson = false;
                if (charMesh) charMesh.visible = false;
            }
            updateCamera();
        }

        function updateCamera() {
            const { theta, phi } = spherical;
            const dirX = Math.sin(phi) * Math.sin(theta);
            const dirY = Math.cos(phi);
            const dirZ = Math.sin(phi) * Math.cos(theta);
            if (isPlaying && thirdPerson) {
                // dir — the "backward" direction (see
                camera.position.set(target.x + dirX * playCamDist, target.y + dirY * playCamDist, target.z + dirZ * playCamDist);
                camera.lookAt(target.x, target.y, target.z);
            } else {
                // First-person camera: eye position = target,
                // look in the direction given by theta/phi (without the radius r offset)
                camera.position.set(target.x, target.y, target.z);
                camera.lookAt(target.x - dirX, target.y - dirY, target.z - dirZ);
            }
            updateCharMeshVisibility();
        }

        function toggleThirdPerson() {
            thirdPerson = !thirdPerson;
            if (thirdPerson && playCamDist < 1) playCamDist = THIRD_PERSON_DIST;
            updateCamera();
            notify(thirdPerson ? t('cam_third') : t('cam_first'));
        }

        // ============ CAMERA PRESETS ============
        function resetCamera() {
            spherical = { theta: Math.PI / 4, phi: Math.PI / 3, r: 30 };
            target = { x: 0, y: 2, z: 0 };
            updateCamera();
            notify(t('notify_camera_reset'));
        }

        function topView() {
            spherical = { theta: 0, phi: 0.01, r: spherical.r };
            updateCamera();
            notify(t('notify_topview'));
        }

        function frontView() {
            spherical = { theta: 0, phi: Math.PI / 2, r: spherical.r };
            updateCamera();
            notify(t('notify_frontview'));
        }

        function rightView() {
            spherical = { theta: Math.PI / 2, phi: Math.PI / 2, r: spherical.r };
            updateCamera();
            notify(t('notify_rightview'));
        }

        // Teleport the editor camera to the object selected in Explorer —
        function teleportCameraToSelected() {
            if (selectedRef === null || !sceneObjs[selectedRef]) {
                notify(t('notify_teleport_no_selection'), 'warn');
                return;
            }
            const pos = sceneObjs[selectedRef].position;
            target = { x: pos.x, y: pos.y, z: pos.z };
            if (spherical.r > 25) spherical.r = 20;
            updateCamera();
            notify(t('notify_teleported'));
        }

        // ============ MOUSE ============
        function onMD(e) {
            isDragging = false;
            prevMouse = { x: e.clientX, y: e.clientY };
        }

        function onMM(e) {
            if (!e.buttons) return;
            if (isPlaying && luaControlsDisabled) return; // PlayerModule:GetControls():Disable() — the camera must not rotate either
            if (isPlaying && cameraIsScriptable) return; // as in Roblox: the player doesn't rotate a Scriptable camera — the script controls it

            const dx = e.clientX - prevMouse.x;
            const dy = e.clientY - prevMouse.y;
            prevMouse = { x: e.clientX, y: e.clientY };

            if (Math.abs(dx) + Math.abs(dy) > 3) {
                isDragging = true;
            }

            if (e.buttons === 1) {
                spherical.theta -= dx * .005;
                spherical.phi = Math.max(.05, Math.min(Math.PI - .05, spherical.phi - dy * .005));
            } else if (e.buttons === 2 || e.buttons === 4) {
                const direction = new THREE.Vector3();
                camera.getWorldDirection(direction);
                const right = new THREE.Vector3();
                right.crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();
                const up = new THREE.Vector3();
                up.crossVectors(right, direction).normalize();

                const panSpeed = spherical.r * 0.002;
                target.x -= right.x * dx * panSpeed + up.x * dy * panSpeed;
                target.y -= up.y * dy * panSpeed;
                target.z -= right.z * dx * panSpeed + up.z * dy * panSpeed;
                maybeReloadNearby(performance.now());
            }

            updateCamera();
        }

        // After a tap the browser still sends «synthetic» mousedown/mouseup/click — without this
        // guard the same tap was handled twice (ClickDetector fired and the object was selected right away).
        let _lastTouchEndT = -1e9;
        function onMU(e) {
            if (performance.now() - _lastTouchEndT < 700) return;
            if (!isDragging && (e.button === 0 || e.button === 2) && isPlaying && luaClickDetectorAt(e.clientX, e.clientY, e.button === 2, false)) return;
            // In Play objects are not selected with the mouse (as in the real game): otherwise a click on the screen/inventory selected the part behind it
            if (!isDragging && e.button === 0 && !isPlaying) {
                pick(e.clientX, e.clientY, { additive: e.ctrlKey || e.metaKey || multiSelectMode, exact: e.altKey });
            }
        }

        function onWh(e) {
            e.preventDefault();

            if (e.shiftKey) {
                moveSpeed = Math.max(0.1, Math.min(10, moveSpeed - e.deltaY * 0.01));
                const indicator = document.getElementById('speed-indicator');
                indicator.textContent = '🚀 x' + moveSpeed.toFixed(1);
                indicator.style.display = 'block';
                clearTimeout(window._speedTimeout);
                window._speedTimeout = setTimeout(() => {
                    indicator.style.display = 'none';
                }, 1500);
                return;
            }

            if (isPlaying && !luaControlsDisabled && !cameraIsScriptable) {
                applyPlayZoom(Math.pow(1.1, (PINCH_SPREAD_ZOOMS_IN ? 1 : 1) * e.deltaY / 100));
                return;
            }
            // r no longer moves the camera (first-person view), but still
            // sets the scene streaming distance and the panning speed
            spherical.r = Math.max(1, Math.min(500, spherical.r + e.deltaY * .05));
        }

        // ============ TOUCH ============
        let _tch = [];
        let _td = 0;
        let _ts = null;
        // id of the finger currently holding the joystick (initJoystick). The stick zone doesn't own the touch (pointer-events:none),
        // so this finger is also listed in the canvas's targetTouches — the camera must skip it, otherwise the stick
        // and camera rotation don't work simultaneously (the camera sees «two fingers» and treats it as a pinch).
        let joyTouchId = null;
        let joyEndingId = null;   // the stick finger that ended in the current touchend (joyTouchId has already been reset by then)
        const isJoyTouch = t => t.identifier === joyTouchId || t.identifier === joyEndingId;
        function camTouches(e) { return Array.from(e.targetTouches).filter(t => !isJoyTouch(t)); }

        function onTS(e) {
            e.preventDefault();
            // targetTouches — only touches ON THIS element (the viewport), without the joystick finger.
            const ct = camTouches(e);
            _tch = ct;
            _ts = _tch[0] ? { x: _tch[0].clientX, y: _tch[0].clientY } : null;
            if (ct.length === 2) {
                const dx = ct[0].clientX - ct[1].clientX;
                const dy = ct[0].clientY - ct[1].clientY;
                _td = Math.sqrt(dx * dx + dy * dy);
            }
        }

        function onTM(e) {
            e.preventDefault();
            if (isPlaying && luaControlsDisabled) return; // PlayerModule:GetControls():Disable() — the same lock as for the mouse (onMM)
            if (isPlaying && cameraIsScriptable) return; // the same for touches (we don't rotate a Scriptable camera)
            const ct = camTouches(e);
            if (ct.length === 1) {
                const t = ct[0];
                if (!_tch[0]) { _tch = [t]; return; }
                const dx = t.clientX - _tch[0].clientX;
                const dy = t.clientY - _tch[0].clientY;
                _tch = ct;
                spherical.theta -= dx * .005;
                spherical.phi = Math.max(.05, Math.min(Math.PI - .05, spherical.phi - dy * .005));
                updateCamera();
            } else if (ct.length === 2) {
                const dx = ct[0].clientX - ct[1].clientX;
                const dy = ct[0].clientY - ct[1].clientY;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (isPlaying) {
                    if (_td > 0 && dist > 0) applyPlayZoom(PINCH_SPREAD_ZOOMS_IN ? _td / dist : dist / _td);
                    _td = dist;
                    _tch = ct;
                    return;
                }
                spherical.r = Math.max(1, Math.min(500, spherical.r + (dist - _td) * .05));
                _td = dist;
                _tch = ct;
                updateCamera();
            }
        }

        function onTE(e) {
            _lastTouchEndT = performance.now();
            const _ended = Array.from(e.changedTouches).filter(t => !isJoyTouch(t));
            if (_ended.length === 1 && _ts) {
                const t = _ended[0];
                if (Math.abs(t.clientX - _ts.x) < 8 && Math.abs(t.clientY - _ts.y) < 8) {
                    if (isPlaying && luaClickDetectorAt(t.clientX, t.clientY, false, true)) return;
                    if (!isPlaying) pick(t.clientX, t.clientY, { additive: multiSelectMode });
                }
            }
        }

