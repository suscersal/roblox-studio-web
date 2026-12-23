        // ============ BillboardGui: UI in the world, always facing the camera ============
        // A BillboardGui used to be drawn like an ordinary ScreenGui — over the whole screen, not above the part/Attachment.
        // Anchor: Adornee, otherwise the parent (a part, Attachment, model). Size: Scale — in studs (px = Scale * px_per_stud
        // at the anchor's distance), Offset — in pixels. StudsOffsetWorldSpace — in the world, StudsOffset — in camera space (x,y).
        // MaxDistance — hide beyond it. AlwaysOnTop=false — hide if there is geometry between the camera and the anchor
        // (a ray, no more often than once per 5 frames; parts of the owner model itself don't occlude).
        let _focusedTextBoxRef = -1;   // the TextBox that has the focus (UserInputService:GetFocusedTextBox)
        const _bbOcc = {};   // ref -> { frame, hidden }
        let _bbFrame = 0;
        function _bbAnchorWorld(ref, out) {
            const info = luaByRef[ref];
            if (!info) return false;
            if (info.cls === 'Attachment') {
                const part = luaParentByRef[ref];
                const a = luaAttCF[ref];
                if (part === undefined || !luaIsPartRef(part)) return false;
                const m = luaPartMatrix(part);
                if (a) {
                    const l = new THREE.Matrix4().set(a[3], a[4], a[5], a[0], a[6], a[7], a[8], a[1], a[9], a[10], a[11], a[2], 0, 0, 0, 1);
                    m.multiply(l);
                }
                out.setFromMatrixPosition(m);
                return true;
            }
            // A part of the item in the player's hand (the ammo counter BillboardGui in the pistol's Handle): the part has no mesh in the
            // world, the item is drawn by the held model — anchor to it (otherwise the counter hung at (0,0,0), the map center)
            if (_heldToolOf(ref) !== -1 && charMesh) {
                const held = charMesh.userData && charMesh.userData.toolHeld;
                (held || charMesh).getWorldPosition(out);
                return true;
            }
            if (luaIsPartRef(ref)) {
                const p = luaPositionOfRef(ref);
                out.set(p.x, p.y, p.z);
                return true;
            }
            // Model/Folder etc.: the first part among the descendants
            const stack = [ref];
            while (stack.length) {
                const r0 = stack.shift();
                if (luaIsPartRef(r0)) { const p = luaPositionOfRef(r0); out.set(p.x, p.y, p.z); return true; }
                for (const c of (luaChildrenByRef[r0] || [])) stack.push(c);
            }
            // a scripted part without a mesh (FloatRoot of the «Z button»): position by the model's neighboring parts
            const anc = (info.cls === 'Part' || info.cls === 'MeshPart') ? _anchorFromAncestors(ref) : null;
            if (anc) { out.copy(anc); return true; }
            return false;
        }
        function _bbOccluded(ref, anchorRef, camPos, target) {
            const st = _bbOcc[ref] || (_bbOcc[ref] = { frame: -99, hidden: false });
            if (_bbFrame - st.frame < 5) return st.hidden;
            st.frame = _bbFrame;
            // parts of the anchor's owner model don't occlude (otherwise an Attachment inside the torso would always be «covered» by its own torso)
            // owner = the TOPMOST Model of the chain (the whole enemy/character), not the nearest nested one ('head')
            let owner = anchorRef, cur = anchorRef, g = 0;
            while (cur !== undefined && cur !== -1 && g++ < 50) {
                const i = luaByRef[cur];
                if (i && i.cls === 'Model') owner = cur;
                cur = luaParentByRef[cur];
            }
            const dir = target.clone().sub(camPos);
            const dist = dir.length();
            if (dist < 1e-3) { st.hidden = false; return false; }
            dir.divideScalar(dist);
            const inOwner = (r) => {
                let c = r, k = 0;
                while (c !== undefined && c !== -1 && k++ < 200) { if (c === owner) return true; c = luaParentByRef[c]; }
                return false;
            };
            const targets = [];
            for (const k in sceneObjs) { const m = sceneObjs[k]; if (m) targets.push(m); }
            const rc = new THREE.Raycaster(camPos, dir, 0, dist - 0.05);
            let hidden = false;
            try {
                for (const h of rc.intersectObjects(targets, true)) {
                    let o = h.object, r;
                    while (o) { if (o.userData && o.userData.ref !== undefined) { r = o.userData.ref; break; } o = o.parent; }
                    // ServerStorage templates are drawn in the scene over real objects, but in Roblox they aren't in the world
                    if (r === undefined || inOwner(r) || !luaIsUnderWorkspace(r)) continue;
                    hidden = true; break;
                }
            } catch (e) { hidden = false; }
            st.hidden = hidden;
            return hidden;
        }
        function updateBillboardGuis() {
            const overlay = document.getElementById('gui-overlay');
            if (!overlay || !camera) return;
            _bbFrame++;
            const cr = renderer.domElement.getBoundingClientRect(), orc = overlay.getBoundingClientRect();
            const W = cr.width, H = cr.height, offX = cr.left - orc.left, offY = cr.top - orc.top;
            if (!(W > 0 && H > 0)) return;
            camera.updateMatrixWorld();
            const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
            const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
            const world = new THREE.Vector3(), view = new THREE.Vector3();
            for (const refStr in guiDomByRef) {
                const props = guiPropsByRef[refStr];
                if (!props || props.cls !== 'BillboardGui') continue;
                const ref = Number(refStr), el = guiDomByRef[refStr];
                let anchor = (props.Adornee !== undefined && props.Adornee !== null && props.Adornee !== -1 && luaByRef[props.Adornee])
                    ? props.Adornee : luaParentByRef[ref];
                const hide = () => { el.style.display = 'none'; };
                // templates in ServerStorage/ReplicatedStorage etc. aren't drawn in the world — only what lies in Workspace
                if (props.Enabled === false || anchor === undefined || anchor === -1 || !luaIsUnderWorkspace(anchor) ||
                    !_bbAnchorWorld(anchor, world)) { hide(); continue; }
                const wo = props.StudsOffsetWorldSpace;
                if (wo) world.add(new THREE.Vector3(wo.x || 0, wo.y || 0, wo.z || 0));
                const dist = world.distanceTo(camPos);
                const maxD = Number(props.MaxDistance);
                if (Number.isFinite(maxD) && maxD > 0 && dist > maxD) { hide(); continue; }
                view.copy(world).applyMatrix4(camera.matrixWorldInverse);
                const so = props.StudsOffset;
                if (so) { view.x += so.x || 0; view.y += so.y || 0; }
                const depth = -view.z;
                if (depth < 0.1) { hide(); continue; }
                if (props.AlwaysOnTop !== true && _bbOccluded(ref, anchor, camPos, world)) { hide(); continue; }
                const pxPerStud = H / (2 * depth * tanHalf);
                const sz = props.Size || { x: { scale: 1, offset: 0 }, y: { scale: 1, offset: 0 } };
                const w = ((sz.x && sz.x.scale) || 0) * pxPerStud + ((sz.x && sz.x.offset) || 0);
                const h = ((sz.y && sz.y.scale) || 0) * pxPerStud + ((sz.y && sz.y.offset) || 0);
                if (!(w > 0.5 && h > 0.5)) { hide(); continue; }
                view.z = -depth;
                const ndc = view.clone().applyMatrix4(camera.projectionMatrix);
                const sx = offX + (ndc.x * 0.5 + 0.5) * W, sy = offY + (-ndc.y * 0.5 + 0.5) * H;
                const so2 = props.SizeOffset;
                const ax = (so2 && so2.x) || 0, ay = (so2 && so2.y) || 0;
                el.style.display = 'flex';
                el.style.position = 'absolute';
                el.style.right = 'auto'; el.style.bottom = 'auto';
                el.style.width = (w / guiScale) + 'px'; el.style.height = (h / guiScale) + 'px';
                el.style.left = (sx / guiScale) + 'px'; el.style.top = (sy / guiScale) + 'px';
                el.style.transform = 'translate(' + (-50 + ax * 100) + '%,' + (-50 - ay * 100) + '%)';
                el.style.transformOrigin = '50% 50%';
                el.style.zIndex = '5';
            }
        }

        // ============ BillboardGui outside Play (editor) ============
        // Billboards used to exist only in Play: their data (luaByRef/luaParentByRef/guiPropsByRef) is filled at Play start and
        // updateBillboardGuis ran only under isPlaying. Now, when the file has at least one BillboardGui, the editor loads the same
        // hierarchy once (no Lua), draws only the BillboardGui nodes and updates them every frame. Play start/stop resets all of this
        // (stopPlay -> refreshEditBillboards again). Edits to a BillboardGui in Properties show up after the next scene reload.
        let _editBbReady = false, _editBbBusy = false, _editBbLoaded = false, _editBbRev;
        async function refreshEditBillboards() {
            if (isPlaying || _editBbBusy || _editBbLoaded) return;
            _editBbBusy = true;
            try {
                const [allR, guiR] = await Promise.all([api('GET', '/api/all_instances'), api('GET', '/api/gui_tree')]);
                if (isPlaying) return;
                if (!(allR && allR.ok && allR.instances && guiR && guiR.ok && guiR.elements)) return;
                _editBbLoaded = true;
                if (!guiR.elements.some(e => e.cls === 'BillboardGui')) return;   // nothing to draw: don't touch the editor state
                luaByRef = {}; luaByRefVer++;
                luaParentByRef = {};
                luaChildrenByRef = {};
                luaAttCF = {};
                for (const inst of allR.instances) {
                    luaByRef[inst.ref] = { cls: inst.cls, name: inst.name };
                    luaParentByRef[inst.ref] = inst.parent;
                    if (inst.att) luaAttCF[inst.ref] = inst.att;
                }
                for (const inst of allR.instances) {
                    if (inst.parent !== undefined && inst.parent !== -1) (luaChildrenByRef[inst.parent] = luaChildrenByRef[inst.parent] || []).push(inst.ref);
                }
                guiPropsByRef = {};
                for (const item of guiR.elements) guiPropsByRef[item.ref] = item;
                renderGuiOverlayFromClient(true);
                _editBbReady = true;
            } catch (e) {
                console.warn('editor BillboardGui:', e);
            } finally {
                _editBbBusy = false;
            }
        }
        function resetEditBillboards() {
            _editBbReady = false; _editBbLoaded = false;
        }

        function guiRenderNode(ref, parentEl) {
            const props = guiPropsByRef[ref];
            if (!props) return;
            const el = guiCreateDomNode(ref, props);
            guiDomByRef[ref] = el;
            parentEl.appendChild(el);
            for (const childRef of (guiChildrenByRef[ref] || [])) {
                const childProps = guiPropsByRef[childRef];
                if (childProps && childProps.cls === 'UIScale') continue; // applied in the parent's applyGuiElementStyle
                if (childProps && (childProps.cls === 'UIListLayout' || childProps.cls === 'UIGridLayout')) continue; // layout: properties exist, no DOM node
                if (childProps && (childProps.cls === 'UICorner' || childProps.cls === 'UIStroke' || childProps.cls === 'UIPadding')) {
                    // A modifier, not a separate visual node — we paint
                    // el (the parent), and don't create a DOM element for it.
                    applyGuiDecoration(el, childProps);
                    continue;
                }
                guiRenderNode(childRef, el);
            }
            applyUIListLayout(ref);
        }

        // UIGridLayout: CellSize cells with a CellPadding gap, rows/columns by FillDirection (0 Horizontal), alignment by
        // Horizontal/VerticalAlignment (HA: 0 Center, 1 Left, 2 Right; VA: 0 Center, 1 Top, 2 Bottom). There was no layout before:
        // hotbar slots stretched to the full width in rows one under another. The cells' size/position are written straight into style
        // (we don't touch props — Lua reads the original Size), el._gridCell is re-applied in applyGuiElementStyle.
        // Layout SortOrder: 0 = Name (by name), 1 = Custom (descendant order), 2 = LayoutOrder (by number, then descendant order)
        function _sortLayoutKids(kids, lp) {
            const so = lp.SortOrder === undefined ? 2 : lp.SortOrder;
            const idx = new Map(kids.map((k, i) => [k, i]));
            const nm = (k) => String((luaByRef[k] && luaByRef[k].name !== undefined) ? luaByRef[k].name : ((guiPropsByRef[k] || {}).Name || ''));
            if (so === 0 || so === 'Name') return kids.slice().sort((a, b) => (nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : idx.get(a) - idx.get(b)));
            if (so === 2 || so === 'LayoutOrder') return kids.slice().sort((a, b) => (((guiPropsByRef[a] || {}).LayoutOrder || 0) - ((guiPropsByRef[b] || {}).LayoutOrder || 0)) || (idx.get(a) - idx.get(b)));
            return kids;
        }
        function applyUIGridLayout(containerRef, layoutRef, kids0) {
            const kids = _sortLayoutKids(kids0, guiPropsByRef[layoutRef] || {});
            const cel = guiDomByRef[containerRef];
            const lp = guiPropsByRef[layoutRef] || {};
            if (!cel) return;
            const cw = cel.clientWidth, ch = cel.clientHeight;
            const ud = (u, base) => u ? ((u.x && u.x.scale || 0) * base.x + (u.x && u.x.offset || 0)) : 0;
            const cs = lp.CellSize || { x: { scale: 0, offset: 100 }, y: { scale: 0, offset: 100 } };
            const cp = lp.CellPadding || { x: { scale: 0, offset: 0 }, y: { scale: 0, offset: 0 } };
            const cellW = (cs.x.scale || 0) * cw + (cs.x.offset || 0), cellH = (cs.y.scale || 0) * ch + (cs.y.offset || 0);
            const padX = (cp.x.scale || 0) * cw + (cp.x.offset || 0), padY = (cp.y.scale || 0) * ch + (cp.y.offset || 0);
            const horizontal = !(lp.FillDirection === 1 || lp.FillDirection === 'Vertical');
            const items = [];
            for (const k of kids) {
                const p = guiPropsByRef[k];
                if (!p || k === layoutRef || (p.cls && p.cls.indexOf('UI') === 0) || p.Visible === false) continue;
                if (guiDomByRef[k]) items.push(k);
            }
            const maxCells = lp.FillDirectionMaxCells > 0 ? lp.FillDirectionMaxCells
                : Math.max(1, Math.floor(((horizontal ? cw : ch) + (horizontal ? padX : padY)) / ((horizontal ? cellW + padX : cellH + padY) || 1)));
            const lines = Math.ceil(items.length / maxCells);
            const lineLen = (n) => n * (horizontal ? cellW : cellH) + Math.max(0, n - 1) * (horizontal ? padX : padY);
            const totalCross = lines * (horizontal ? cellH : cellW) + Math.max(0, lines - 1) * (horizontal ? padY : padX);
            // 0 Center, 1 Left/Top, 2 Right/Bottom; numbers or names. Roblox defaults: horizontally Center, vertically TOP (centring a
            // content taller than the frame pushed the first row of buttons out of the visible area)
            const _al = (v, dflt) => (v === undefined || v === null) ? dflt : (typeof v === 'string' ? ({ Center: 0, Left: 1, Top: 1, Right: 2, Bottom: 2 }[v] ?? dflt) : v);
            const HA = _al(lp.HorizontalAlignment, 0);
            const VA = _al(lp.VerticalAlignment, 1);
            items.forEach((k, idx) => {
                const line = Math.floor(idx / maxCells), pos = idx % maxCells;
                const inLine = Math.min(maxCells, items.length - line * maxCells);
                let x, y;
                if (horizontal) {
                    const rowW = lineLen(inLine);
                    const ox = HA === 1 ? 0 : HA === 2 ? cw - rowW : (cw - rowW) / 2;
                    const oy = VA === 1 ? 0 : VA === 2 ? ch - totalCross : (ch - totalCross) / 2;
                    x = ox + pos * (cellW + padX); y = oy + line * (cellH + padY);
                } else {
                    const colH = lineLen(inLine);
                    const oy = VA === 1 ? 0 : VA === 2 ? ch - colH : (ch - colH) / 2;
                    const ox = HA === 1 ? 0 : HA === 2 ? cw - totalCross : (cw - totalCross) / 2;
                    x = ox + line * (cellW + padX); y = oy + pos * (cellH + padY);
                }
                const el = guiDomByRef[k];
                el._gridCell = { x, y, w: cellW, h: cellH };
                _applyGridCell(el);
            });
        }
        function _applyGridCell(el) {
            const g = el._gridCell;
            if (!g) return;
            el.style.position = 'absolute';
            el.style.left = g.x + 'px'; el.style.top = g.y + 'px';
            el.style.width = g.w + 'px'; el.style.height = g.h + 'px';
            el.style.right = 'auto'; el.style.bottom = 'auto'; el.style.transform = 'none';
        }

        // UIListLayout — was only a number stub in GUI_CLASS_NAMES before.
        // An element's height/width was taken ONLY from the pixel part of Size
        // (Size.Y.offset), while in real menus the size is almost always given in
        // Scale ({0.08, 0} etc.) — the offset came out 0 for ALL elements,
        // the list didn't shift, and all items were drawn on top of each other at
        // one point (overlapping text in the song menu). We measure what is
        // ACTUALLY rendered in the DOM (offsetWidth/offsetHeight) — scale and offset are already
        // accounted for there, as in a real Roblox AbsoluteSize.
        function applyUIListLayout(containerRef) {
            const kids = (guiChildrenByRef[containerRef] || []).slice();
            let layoutRef = null;
            for (const k of kids) {
                if (guiPropsByRef[k] && (guiPropsByRef[k].cls === 'UIListLayout' || guiPropsByRef[k].cls === 'UIGridLayout')) { layoutRef = k; break; }
            }
            if (!layoutRef) return;
            const layoutProps = guiPropsByRef[layoutRef] || {};
            if (layoutProps.cls === 'UIGridLayout') { applyUIGridLayout(containerRef, layoutRef, kids); return; }
            const sortedKids = _sortLayoutKids(kids, layoutProps);
            kids.length = 0; sortedKids.forEach(k => kids.push(k));
            const paddingPx = (layoutProps.Padding && layoutProps.Padding.offset) || 0;
            // FillDirection in the file is an enum number (0 = Horizontal, 1 = Vertical), in a Lua assignment — a string
            const horizontal = layoutProps.FillDirection === 'Horizontal' || layoutProps.FillDirection === 0;
            let offset = 0;
            for (const k of kids) {
                const p = guiPropsByRef[k];
                if (!p || k === layoutRef) continue;
                if (p.cls && p.cls.indexOf('UI') === 0) continue; // UIPadding/UICorner/... — not list elements
                // Visible === false — this is exactly our case of a "hidden
                if (p.Visible === false) continue;
                const el = guiDomByRef[k];
                if (!el) continue;
                if (horizontal) {
                    const oldY = (p.Position && p.Position.y) || { scale: 0, offset: 0 };
                    p.Position = { x: { scale: 0, offset }, y: oldY };
                    applyGuiElementStyle(el, p);
                    offset += el.offsetWidth + paddingPx;
                } else {
                    const oldX = (p.Position && p.Position.x) || { scale: 0, offset: 0 };
                    p.Position = { x: oldX, y: { scale: 0, offset } };
                    applyGuiElementStyle(el, p);
                    offset += el.offsetHeight + paddingPx;
                }
            }
        }

        // Renders the DOM overlay from the already prepared guiPropsByRef (assembled
        function renderGuiOverlayFromClient(quiet) {
            const overlay = document.getElementById('gui-overlay');
            if (!overlay) { logLuaOutput('error', 'renderGuiOverlayFromClient: #gui-overlay not found in the DOM'); return; }
            overlay.innerHTML = '';
            _applyGuiZoom(overlay);
            guiDomByRef = {};
            guiChildrenByRef = {};
            for (const [refStr, props] of Object.entries(guiPropsByRef)) {
                const ref = Number(refStr);
                const parentRef = luaParentByRef[ref];
                if (parentRef !== undefined && parentRef !== -1) {
                    (guiChildrenByRef[parentRef] = guiChildrenByRef[parentRef] || []).push(ref);
                }
            }
            let renderedCount = 0;
            for (const [refStr, props] of Object.entries(guiPropsByRef)) {
                const ref = Number(refStr);
                if (props.cls !== 'ScreenGui' && props.cls !== 'BillboardGui') continue;
                const parentRef = luaParentByRef[ref];
                const parentInfo = parentRef !== undefined ? luaByRef[parentRef] : null;
                const isTemplateUnderStarterGui = parentInfo && parentInfo.cls === 'StarterGui';
                if (isTemplateUnderStarterGui) continue; // a template — don't render, render the clone in PlayerGui
                // A ScreenGui is drawn in Roblox ONLY inside PlayerGui. Templates lying in ReplicatedStorage / under a script /
                // in ServerStorage (RoundResultsGui etc. — the script clones them itself) used to be drawn over the game right away.
                if (props.cls === 'ScreenGui') {
                    let cur = parentRef, inPG = false, g = 0;
                    while (cur !== undefined && cur !== -1 && g++ < 60) {
                        const ci = luaByRef[cur];
                        if (ci && ci.cls === 'PlayerGui') { inPG = true; break; }
                        cur = luaParentByRef[cur];
                    }
                    if (!inPG) continue;
                }
                if (props.Enabled === false) continue; // it used to be props.enabled (lowercase e) — never matched, ScreenGui.Enabled=false from the place was ignored
                guiRenderNode(ref, overlay);
                renderedCount++;
            }
            overlay.classList.add('active');
            // Temporary diagnostic log:
            if (!quiet) logLuaOutput('info', 'GUI overlay: top-level screens drawn ' + renderedCount
                + ' of ' + Object.keys(guiPropsByRef).length + ' known GUI objects');
        }

        function clearGuiOverlay() {
            clearSurfaceGuis();
            const overlay = document.getElementById('gui-overlay');
            if (overlay) { overlay.innerHTML = ''; overlay.classList.remove('active'); }
            guiPropsByRef = {};
            guiChildrenByRef = {};
            guiDomByRef = {};
        }

        // Patches an already rendered DOM node after a Lua script
        // ============ SurfaceGui: UI on a part's face (3D) ============
        // We draw SurfaceGui's descendants onto a canvas -> a CanvasTexture on a plane glued
        // to the needed face of the part. Lua properties (TextLabel.Text etc.) mark the canvas
        // «dirty», repainting no more than once per frame. Supported: Frame/TextLabel/TextButton/
        // TextBox (background, border, text with TextScaled and alignment) and ImageLabel (background only).
        const surfaceGuis = {}; // ref SurfaceGui -> { partRef, mesh, canvas, ctx, tex, dw, dh, k, local, dirty }
        const _SG_FACES = {
            // NormalId: Right=0 Top=1 Back=2 Left=3 Bottom=4 Front=5 (Front = -Z of the part)
            0: { n: [1, 0, 0], ry: Math.PI / 2, rx: 0 },
            // Top/Bottom: the canvas in Roblox runs with its WIDTH along the part's Z, the «top» along +X (verified on A.rbxl: the «Roulette» on
            // the Bottom face of a 4x1x9.5 part standing on its end reads horizontally). basis = [right, up, normal] of the plane.
            1: { n: [0, 1, 0], basis: [[0, 0, 1], [1, 0, 0], [0, 1, 0]] },
            2: { n: [0, 0, 1], ry: 0, rx: 0 },
            3: { n: [-1, 0, 0], ry: -Math.PI / 2, rx: 0 },
            4: { n: [0, -1, 0], basis: [[0, 0, -1], [1, 0, 0], [0, -1, 0]] },
            5: { n: [0, 0, -1], ry: Math.PI, rx: 0 },
        };
        function surfaceGuiRootOf(ref) {
            let cur = ref, guard = 0;
            while (cur !== undefined && cur !== -1 && guard++ < 50) {
                if (surfaceGuis[cur]) return cur;
                cur = luaParentByRef[cur];
            }
            return null;
        }
        function surfaceGuiMarkDirty(ref) {
            const r = surfaceGuiRootOf(ref);
            if (r !== null) surfaceGuis[r].dirty = true;
        }
        function surfaceGuiChildren(ref) {
            return (luaChildrenByRef[ref] || []).filter(c => guiPropsByRef[c]);
        }
        function surfaceGuiDrawNode(ctx, ref, px, py, pw, ph) {
            const p = guiPropsByRef[ref];
            if (!p || p.Visible === false) return;
            if (p.cls === 'UICorner' || p.cls === 'UIStroke') return;
            const sz = p.Size || {}, ps = p.Position || {}, an = p.AnchorPoint || { x: 0, y: 0 };
            const w = ((sz.x && sz.x.scale) || 0) * pw + ((sz.x && sz.x.offset) || 0);
            const h = ((sz.y && sz.y.scale) || 0) * ph + ((sz.y && sz.y.offset) || 0);
            const x = px + ((ps.x && ps.x.scale) || 0) * pw + ((ps.x && ps.x.offset) || 0) - (an.x || 0) * w;
            const y = py + ((ps.y && ps.y.scale) || 0) * ph + ((ps.y && ps.y.offset) || 0) - (an.y || 0) * h;
            if (!(w > 0 && h > 0)) return;
            const bgT = typeof p.BackgroundTransparency === 'number' ? p.BackgroundTransparency : 0;
            if (bgT < 1 && p.cls !== 'ImageLabel' || (p.cls === 'ImageLabel' && bgT < 1)) {
                ctx.fillStyle = color3ToCss(p.BackgroundColor3, bgT);
                ctx.fillRect(x, y, w, h);
            }
            const bsp = (p.BorderSizePixel === undefined || p.BorderSizePixel === null) ? 1 : Number(p.BorderSizePixel);
            if (bsp > 0 && bgT < 1) {
                ctx.strokeStyle = color3ToCss(p.BorderColor3, 0);
                ctx.lineWidth = bsp;
                ctx.strokeRect(x + bsp / 2, y + bsp / 2, w - bsp, h - bsp);
            }
            if (typeof p.Text === 'string' && p.Text !== '' && (p.cls === 'TextLabel' || p.cls === 'TextButton' || p.cls === 'TextBox')) {
                const txtT = typeof p.TextTransparency === 'number' ? p.TextTransparency : 0;
                ctx.fillStyle = color3ToCss(p.TextColor3 || { r: 0, g: 0, b: 0 }, txtT);
                let size = Number(p.TextSize) || 14;
                const family = 'sans-serif';
                const lines = String(p.Text).split('\n');
                if (p.TextScaled) {
                    size = Math.max(4, h / Math.max(1, lines.length) * 0.95);
                    ctx.font = 'bold ' + size + 'px ' + family;
                    const widest = Math.max(...lines.map(l => ctx.measureText(l).width), 1);
                    if (widest > w) size = Math.max(4, size * (w / widest) * 0.98);
                }
                ctx.font = 'bold ' + size + 'px ' + family;
                const xa = p.TextXAlignment === undefined ? 2 : p.TextXAlignment;  // Left=0 Right=1 Center=2
                const ya = p.TextYAlignment === undefined ? 1 : p.TextYAlignment;  // Top=0 Center=1 Bottom=2
                ctx.textAlign = xa === 0 ? 'left' : (xa === 1 ? 'right' : 'center');
                ctx.textBaseline = 'middle';
                const tx = xa === 0 ? x + 2 : (xa === 1 ? x + w - 2 : x + w / 2);
                const lh = size * 1.15, total = lh * lines.length;
                let ty = ya === 0 ? y + total / 2 : (ya === 2 ? y + h - total / 2 : y + h / 2);
                ty -= total / 2 - lh / 2;
                lines.forEach((ln, i) => ctx.fillText(ln, tx, ty + i * lh, w));
            }
            const kids = surfaceGuiChildren(ref);
            if (kids.length) {
                ctx.save();
                if (p.ClipsDescendants) { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); }
                for (const c of kids) surfaceGuiDrawNode(ctx, c, x, y, w, h);
                ctx.restore();
            }
        }
        function surfaceGuiRedraw(sg) {
            const ctx = sg.ctx;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, sg.canvas.width, sg.canvas.height);
            ctx.setTransform(sg.k, 0, 0, sg.k, 0, 0);
            for (const c of surfaceGuiChildren(sg.ref)) surfaceGuiDrawNode(ctx, c, 0, 0, sg.dw, sg.dh);
            sg.tex.needsUpdate = true;
            sg.dirty = false;
        }
        function buildSurfaceGuis() {
            clearSurfaceGuis();
            ensureSurfaceGuis();
        }
        // Builds the missing SurfaceGuis. Map geometry is loaded in portions (streaming around
        // the player), so a part with a board/button often loads LATER than the start of Play — the
        // plane used to be built once at start, skipped parts not yet loaded and was never
        // created again (the elevator buttons stayed without digits).
        function ensureSurfaceGuis() {
            let made = 0;
            for (const [refStr, p] of Object.entries(guiPropsByRef)) {
                if (p.cls !== 'SurfaceGui' || p.Enabled === false) continue;
                const ref = Number(refStr);
                if (surfaceGuis[ref]) continue;
                const partRef = luaParentByRef[ref];
                const partMesh = sceneObjs[partRef], psz = loadedObjSize[partRef];
                if (!partMesh || !psz) continue;
                const face = _SG_FACES[Number(p.Face === undefined ? 5 : p.Face)] || _SG_FACES[5];
                const fnum = Number(p.Face === undefined ? 5 : p.Face);
                const sideZ = (fnum === 0 || fnum === 3);
                const topBottom = (fnum === 1 || fnum === 4);
                const fw = topBottom ? psz.z : ((fnum === 2 || fnum === 5) ? psz.x : psz.z);
                const fh = topBottom ? psz.x : psz.y;
                let dw, dh;
                if (Number(p.SizingMode) === 0 && p.CanvasSize) {          // FixedSize
                    dw = Number(p.CanvasSize.x) || 800; dh = Number(p.CanvasSize.y) || 600;
                } else {                                                   // PixelsPerStud
                    const pps = Number(p.PixelsPerStud) || 50;
                    dw = Math.max(1, fw * pps); dh = Math.max(1, fh * pps);
                }
                // texture resolution: the long side 128..512 px
                const longest = Math.max(dw, dh);
                const target = Math.min(512, Math.max(128, longest));
                const k = target / longest;
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(2, Math.round(dw * k)); canvas.height = Math.max(2, Math.round(dh * k));
                const tex = new THREE.CanvasTexture(canvas);
                tex.anisotropy = 4;
                const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.FrontSide,
                    depthTest: !p.AlwaysOnTop, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
                const mesh = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), mat);
                mesh.matrixAutoUpdate = false; mesh.matrixWorldAutoUpdate = false; mesh.frustumCulled = false;
                // the plane's local matrix relative to the part: 0.003 studs outward from the face
                const half = [psz.x / 2, psz.y / 2, psz.z / 2];
                const off = new THREE.Vector3(face.n[0] * (half[0] + 0.003), face.n[1] * (half[1] + 0.003), face.n[2] * (half[2] + 0.003));
                const q = face.basis
                    ? new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
                        new THREE.Vector3(...face.basis[0]), new THREE.Vector3(...face.basis[1]), new THREE.Vector3(...face.basis[2])))
                    : new THREE.Quaternion().setFromEuler(new THREE.Euler(face.rx, face.ry, 0, 'YXZ'));
                const local = new THREE.Matrix4().compose(off, q, new THREE.Vector3(1, 1, 1));
                scene.add(mesh);
                const sg = { ref, partRef, mesh, canvas, ctx: canvas.getContext('2d'), tex, dw, dh, k, local, dirty: true };
                surfaceGuis[ref] = sg;
                surfaceGuiRedraw(sg);
                made++;
            }
            return made;
        }
        let _sgEnsureT = 0, _sgFrustum = null, _sgMat = null, _sgSph = null;
        const SG_MAX_DIST = 90;
        function clearSurfaceGuis() {
            for (const ref of Object.keys(surfaceGuis)) {
                const sg = surfaceGuis[ref];
                scene.remove(sg.mesh);
                sg.mesh.geometry.dispose(); sg.mesh.material.dispose(); sg.tex.dispose();
                delete surfaceGuis[ref];
            }
        }
        // every frame: glue the plane to the part (it may move) and repaint if necessary
        function updateSurfaceGuis() {
            const nowT = performance.now();
            if (nowT - _sgEnsureT > 500) { _sgEnsureT = nowT; ensureSurfaceGuis(); }
            // 108 boards in one room = 108 transparent draw calls even behind a wall: cull by distance and the camera frustum
            if (!_sgFrustum) { _sgFrustum = new THREE.Frustum(); _sgMat = new THREE.Matrix4(); _sgSph = new THREE.Sphere(); }
            camera.updateMatrixWorld();
            _sgMat.multiplyMatrices(camera.projectionMatrix, _sgMat.copy(camera.matrixWorld).invert());
            _sgFrustum.setFromProjectionMatrix(_sgMat);
            for (const sg of Object.values(surfaceGuis)) {
                if (!sceneObjs[sg.partRef]) { sg.mesh.visible = false; continue; }
                // matrix (not only matrixWorld): in this three.js version the scene sets every frame
                // matrixWorld = parent.matrixWorld * matrix, and a plane with an identity matrix ended up at (0,0,0).
                sg.mesh.matrix.copy(luaPartMatrix(sg.partRef)).multiply(sg.local);
                sg.mesh.matrixWorld.copy(sg.mesh.matrix);
                sg.mesh.matrixWorldNeedsUpdate = true;
                let vis = sceneObjs[sg.partRef].visible !== false;
                if (vis) {
                    const e = sg.mesh.matrix.elements, gp = sg.mesh.geometry.parameters || {};
                    _sgSph.center.set(e[12], e[13], e[14]);
                    _sgSph.radius = 0.5 * Math.hypot(gp.width || 1, gp.height || 1) + 0.5;
                    vis = _sgSph.center.distanceTo(camera.position) - _sgSph.radius <= SG_MAX_DIST && _sgFrustum.intersectsSphere(_sgSph);
                }
                sg.mesh.visible = vis;
                if (vis && sg.dirty) surfaceGuiRedraw(sg);
            }
        }

        function guiPatchProp(ref, name, value) {
            const props = guiPropsByRef[ref];
            if (!props) return false;
            props[name] = value;
            if (props.cls === 'UIListLayout' || props.cls === 'UIGridLayout') {
                // Grid.CellSize = ... / list.Padding = ... — recompute the container's layout
                const parentRef = luaParentByRef[ref];
                if (parentRef !== undefined && parentRef !== -1) applyUIListLayout(parentRef);
                return true;
            }
            if (props.cls === 'UIPadding') {
                const parentRef = luaParentByRef[ref], pel = guiDomByRef[parentRef];
                if (pel) { applyGuiDecoration(pel, props); _guiRelayoutAround(parentRef); }
                return true;
            }
            if (props.cls === 'UIScale') {
                // UIScale has no DOM node of its own: we recompute the parent's style (GuiScale changes Scale on the fly)
                const parentRef = luaParentByRef[ref];
                const pel = guiDomByRef[parentRef], pprops = guiPropsByRef[parentRef];
                if (pel && pprops) applyGuiElementStyle(pel, pprops);
                return true;
            }
            let el = guiDomByRef[ref];
            if (!el) {
                // No node yet — that's normal for ScreenGui/BillboardGui,
                if (name === 'Enabled' && value === true && (props.cls === 'ScreenGui' || props.cls === 'BillboardGui')) {
                    const overlay = document.getElementById('gui-overlay');
                    if (overlay) {
                        guiRenderNode(ref, overlay);
                        overlay.classList.add('active');
                    }
                }
                return true;
            }
            applyGuiElementStyle(el, props);
            // The layouts (list/grid) measure the DOM: a hidden container has no size, an AutomaticSize button no width until its
            // text is known. So when Visible/Size/AutomaticSize (and Text of an auto-sized element) change, lay out again.
            if (name === 'Visible' || name === 'Size' || name === 'AutomaticSize' ||
                (props.AutomaticSize && props.AutomaticSize !== 'None' && props.AutomaticSize !== 0 &&
                 (name === 'Text' || name === 'TextSize' || name === 'Font'))) {
                if (name === 'Visible' || name === 'Size') _guiRelayoutSubtree(ref, 0);
                _guiRelayoutAround(ref);
            }
            return true;
        }
        // the containers inside ref (and ref itself) lay out again — for the case when ref has just become visible/changed its size
        function _guiRelayoutSubtree(ref, depth) {
            if (depth > 12) return;
            applyUIListLayout(ref);
            for (const c of (guiChildrenByRef[ref] || [])) if (guiDomByRef[c]) _guiRelayoutSubtree(c, depth + 1);
        }
        // the list/grid whose item is ref lays out again (its neighbours move)
        function _guiRelayoutAround(ref) {
            const pr = luaParentByRef[ref];
            if (pr !== undefined && pr !== -1 && guiDomByRef[pr]) applyUIListLayout(pr);
        }

        function updateLuaScheduler() {
            if (!luaServerL && !luaClientL) return;
            processRemoteQueue();
            updateRunServiceSignals();
            updateTweens();
            if (!luaWaits.length) return;
            const now = performance.now();
            const ready = luaWaits.filter(w => w.resumeAt <= now);
            if (!ready.length) return;
            luaWaits = luaWaits.filter(w => w.resumeAt > now);
            for (const w of ready) resumeLuaCoroutine(w.co, 'script', 0);
        }

        // TweenService:Create(...):Play() — TweenService didn't previously
        // Easing as in Roblox (Penner formulas): Linear, Sine, Quad, Cubic, Quart, Quint, Exponential, Circular, Back, Bounce, Elastic ×
        // In/Out/InOut. Previously JS tweens were linear, and the Lua side knew only Linear/Sine/Quad–Quint (the rest — Quad):
        // Back/Bounce/Elastic etc. didn't work. The Roblox default is Quad/Out.
        function _tweenEase(a, style, dir) {
            style = String(style || 'Quad').replace(/^Enum\.EasingStyle\./, '');
            dir = String(dir || 'Out').replace(/^Enum\.EasingDirection\./, '');
            if (a <= 0) return 0;
            if (a >= 1) return 1;
            if (style === 'Linear') return a;
            const pw = { Quad: 2, Cubic: 3, Quart: 4, Quint: 5 }[style];
            const bounceOut = (x) => {
                const n1 = 7.5625, d1 = 2.75;
                if (x < 1 / d1) return n1 * x * x;
                if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
                if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
                return n1 * (x -= 2.625 / d1) * x + 0.984375;
            };
            const inF = (x) => {
                switch (style) {
                    case 'Sine': return 1 - Math.cos(x * Math.PI / 2);
                    case 'Exponential': return x <= 0 ? 0 : Math.pow(2, 10 * x - 10);
                    case 'Circular': return 1 - Math.sqrt(1 - x * x);
                    case 'Back': { const c1 = 1.70158, c3 = c1 + 1; return c3 * x * x * x - c1 * x * x; }
                    case 'Bounce': return 1 - bounceOut(1 - x);
                    case 'Elastic': return -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * (2 * Math.PI / 3));
                    default: return Math.pow(x, pw || 2);
                }
            };
            if (dir === 'In') return inF(a);
            if (dir === 'InOut') return a < 0.5 ? inF(a * 2) / 2 : 1 - inF((1 - a) * 2) / 2;
            return 1 - inF(1 - a);   // Out
        }
        // Tween progress taking DelayTime/RepeatCount/Reverses into account -> { p (0..1 within a cycle), done, waiting }
        function _tweenProg(t, now) {
            const D = t.duration;
            const el = (now - t.startTime) / 1000 - (t.delay || 0);
            if (el < 0) return { p: 0, done: false, waiting: true };
            if (!(D > 0)) return { p: 1, done: true };
            const cycles = (t.repeat === -1) ? Infinity : (t.repeat || 0) + 1;
            const per = t.reverses ? D * 2 : D;
            if (el >= per * cycles) return { p: t.reverses ? 0 : 1, done: true };
            const c = el % per;
            let p = c / D;
            if (p > 1) p = 2 - p;    // reverse run
            return { p, done: false };
        }
        // Both values are nested objects with the same numeric fields (UDim2, Color3, Vector2, UDim) -> can be interpolated
        function _tweenCompatible(a, b) {
            if (typeof a === 'number' && typeof b === 'number') return true;
            if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
            for (const k in b) if (!(k in a) || !_tweenCompatible(a[k], b[k])) return false;
            return true;
        }
        function _tweenLerp(a, b, e) {
            if (typeof b === 'number') return a + (b - a) * e;
            const o = {};
            for (const k in b) o[k] = _tweenLerp(a[k], b[k], e);
            return o;
        }
        // Completed fires with a PlaybackState (Completed/Cancelled), as in Roblox: scripts check state == Enum.PlaybackState.Completed
        function _tweenFinish(t, state) { fireLuaSignal(t.completedRef, 'Event', [{ __enum: ['PlaybackState', state || 'Completed'] }]); }
        function updateTweens() {
            if (!activeTweens.length) return;
            const now = performance.now();
            const stillActive = [];
            for (const t of activeTweens) {
                const pr = _tweenProg(t, now);
                if (pr.waiting) { stillActive.push(t); continue; }           // DelayTime hasn't passed yet
                const pe = _tweenEase(pr.p, t.style, t.dir), done = pr.done;
                if (t.cframe) {
                    const x = t.fromPos.x + (t.toPos.x - t.fromPos.x) * pe;
                    const y = t.fromPos.y + (t.toPos.y - t.fromPos.y) * pe;
                    const z = t.fromPos.z + (t.toPos.z - t.fromPos.z) * pe;
                    let lx = t.fromLook.x + (t.toLook.x - t.fromLook.x) * pe;
                    let ly = t.fromLook.y + (t.toLook.y - t.fromLook.y) * pe;
                    let lz = t.fromLook.z + (t.toLook.z - t.fromLook.z) * pe;
                    const llen = Math.hypot(lx, ly, lz) || 1;
                    if (t.fromQuat && t.toQuat && luaIsPartRef(t.ref)) {
                        const qq = t.fromQuat.clone().slerp(t.toQuat, pe);
                        luaApplyPartMatrix(t.ref, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), qq, new THREE.Vector3(1, 1, 1)));
                        fireLuaSignal(t.ref, '__prop_CFrame', []); fireLuaSignal(t.ref, '__prop_Position', []);
                    } else {
                        applyCFrameValue(t.ref, x, y, z, lx / llen, ly / llen, lz / llen);
                    }
                    if (done) _tweenFinish(t); else stillActive.push(t);
                    continue;
                }
                if (t.partPos) {
                    const x = t.fromPos.x + (t.toPos.x - t.fromPos.x) * pe;
                    const y = t.fromPos.y + (t.toPos.y - t.fromPos.y) * pe;
                    const z = t.fromPos.z + (t.toPos.z - t.fromPos.z) * pe;
                    const cm = luaPartMatrix(t.ref), cp = new THREE.Vector3(), cq = new THREE.Quaternion(), cs = new THREE.Vector3();
                    cm.decompose(cp, cq, cs);
                    luaApplyPartMatrix(t.ref, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), cq, new THREE.Vector3(1, 1, 1)));
                    fireLuaSignal(t.ref, '__prop_CFrame', []); fireLuaSignal(t.ref, '__prop_Position', []);
                    if (done) _tweenFinish(t); else stillActive.push(t);
                    continue;
                }
                if (t.attPos) {
                    const a = luaAttCF[t.ref] || (luaAttCF[t.ref] = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
                    for (let i = 0; i < 3; i++) a[i] = t.from[i] + (t.to[i] - t.from[i]) * pe;
                    if (done) _tweenFinish(t); else stillActive.push(t);
                    continue;
                }
                if (t.composite) {
                    if (t.fromComposite) {
                        // UDim2/Color3/Vector2/UDim of GUI objects: smoothly frame by frame (previously the value just jumped at the end of the tween —
                        // the appearance of a custom ProximityPrompt and any GUI Size/Position/color tweens were a jump)
                        luaSetGenericProp(t.ref, t.propName, _tweenLerp(t.fromComposite, t.to, pe));
                        if (done) { fireLuaSignal(t.ref, '__prop_' + t.propName, []); _tweenFinish(t); } else stillActive.push(t);
                    } else if (done) {
                        luaSetGenericProp(t.ref, t.propName, t.to);
                        _tweenFinish(t);
                    } else {
                        stillActive.push(t);
                    }
                    continue;
                }
                const v = t.from + (t.to - t.from) * pe;
                luaSetGenericProp(t.ref, t.propName, v);
                if (t.propName === 'Value') fireLuaSignal(t.ref, 'Changed', [v]);
                fireLuaSignal(t.ref, '__prop_' + t.propName, []);
                if (done) _tweenFinish(t); else stillActive.push(t);
            }
            activeTweens = stillActive;
        }

        // ============ Virtual keyboard for UserInputService ============
        // Press sources: 'dom' — the real keyboard, 'virt' — the on-screen
        // joystick (W/A/S/D) and the jump button (Space). A key is «pressed» if
        // any source is active; InputBegan/InputEnded fire on transitions,
        // as in Roblox. This way client scripts on a phone see «WASD/space».
        const luaKeySrc = {}; // KeyCode name -> { dom: bool, virt: bool }
        function luaKeyIsDown(name) { const k = luaKeySrc[name]; return !!(k && (k.dom || k.virt)); }
        function luaSetKeySrc(name, src, down) {
            if (!luaServerL && !luaClientL) return;
            const k = luaKeySrc[name] || (luaKeySrc[name] = { dom: false, virt: false });
            const was = k.dom || k.virt;
            k[src] = !!down;
            const now = k.dom || k.virt;
            if (was === now) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, now ? 'InputBegan' : 'InputEnded', ['Keyboard', 0, 0, name]);
        }
        function luaReleaseAllKeys() { for (const k of Object.keys(luaKeySrc)) delete luaKeySrc[k]; }
        const _digitNames = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
        const _codeNames = {
            Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
            ShiftLeft: 'LeftShift', ShiftRight: 'RightShift', ControlLeft: 'LeftControl', ControlRight: 'RightControl',
            AltLeft: 'LeftAlt', AltRight: 'RightAlt', Enter: 'Return', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace',
        };
        // e.code is the physical key, so W/A/S/D work on a Russian layout too
        function luaKeyNameFromDom(e) {
            const c = e.code || '';
            if (/^Key[A-Z]$/.test(c)) return c[3];
            if (/^Digit[0-9]$/.test(c)) return _digitNames[+c[5]];
            return _codeNames[c] || null;
        }
        // On-screen joystick -> virtual W/A/S/D (threshold 0.3); called every frame
        function luaUpdateVirtualKeys() {
            if (!luaServerL && !luaClientL) return;
            const T = 0.3;
            luaSetKeySrc('W', 'virt', joyVector.y > T);
            luaSetKeySrc('S', 'virt', joyVector.y < -T);
            luaSetKeySrc('D', 'virt', joyVector.x > T);
            luaSetKeySrc('A', 'virt', joyVector.x < -T);
        }

        // UserInputService.InputBegan/InputChanged/InputEnded — global
        document.addEventListener('mousedown', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputBegan', [domInputTypeName(e, false), ...domInputXY(e)]);
        });
        document.addEventListener('mousemove', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputChanged', [domInputTypeName(e, true), ...domInputXY(e)]);
        });
        document.addEventListener('mouseup', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputEnded', [domInputTypeName(e, false), ...domInputXY(e)]);
        });
        // Touch equivalents — there were none at all before, only mouse ones.
        document.addEventListener('touchstart', () => {
            if (document.body.style.userSelect === 'none' && !currentResizer &&
                !document.querySelector('.resizer-h.active')) {
                document.body.style.userSelect = '';
                document.body.style.webkitUserSelect = '';
            }
        }, { passive: true, capture: true });
        document.addEventListener('touchstart', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputBegan', [domInputTypeName(e, false), ...domInputXY(e)]);
        }, { passive: true });
        document.addEventListener('touchmove', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputChanged', [domInputTypeName(e, true), ...domInputXY(e)]);
        }, { passive: true });
        document.addEventListener('touchend', (e) => {
            if (!luaServerL && !luaClientL) return;
            const ref = luaFindServiceRef('UserInputService');
            if (ref !== -1) fireLuaSignal(ref, 'InputEnded', [domInputTypeName(e, false), ...domInputXY(e)]);
        }, { passive: true });

        // RunService.Stepped/Heartbeat/RenderStepped — real, not
        let lastRunServiceTick = null;
        function updateRunServiceSignals() {
            const ref = luaFindServiceRef('RunService');
            if (ref === -1) return;
            const now = performance.now() / 1000;
            const dt = lastRunServiceTick === null ? 0 : now - lastRunServiceTick;
            lastRunServiceTick = now;
            fireLuaSignal(ref, 'Heartbeat', [dt]);
            fireLuaSignal(ref, 'Stepped', [now, dt]);
            fireLuaSignal(ref, 'RenderStepped', [dt]);
        }

        function buildCannonShape(mesh) {
            const shapeName = mesh.userData.shape;
            const sx = mesh.userData.sx || 1, sy = mesh.userData.sy || 1, sz = mesh.userData.sz || 1;
            // Real thin floor slabs (grass, baseplates etc.) with thickness
            const MIN_COLLIDER_THICKNESS = 1.0;
            switch (shapeName) {
                case 'sphere': {
                    const r = Math.max(sx, sy, sz) * 0.5;
                    return new CANNON.Sphere(r);
                }
                case 'cylinder':
                    return new CANNON.Cylinder(sx * 0.5, sz * 0.5, Math.max(sy, MIN_COLLIDER_THICKNESS), 8);
                // Wedge/Cone have no ready shape in cannon.js — approximate with a box
                // by the bounds. Exact ramps need a ConvexPolyhedron.
                case 'wedge':
                case 'cone':
                case 'box':
                default:
                    return new CANNON.Box(new CANNON.Vec3(
                        Math.max(sx * 0.5, MIN_COLLIDER_THICKNESS * 0.5),
                        Math.max(sy * 0.5, MIN_COLLIDER_THICKNESS * 0.5),
                        Math.max(sz * 0.5, MIN_COLLIDER_THICKNESS * 0.5)
                    ));
            }
        }

        const luaMoveDir = { x: 0, z: 0 };
        let charVelX = 0, charVelZ = 0; // the last horizontal speed set by the player
        // ============ Seat / VehicleSeat (seating) and TrussPart (ladder) ============
        // Seat: a touch from above seats the character (if not Disabled and free): Humanoid.Sit=true, Humanoid.SeatPart / Seat.Occupant,
        // the Humanoid.Seated(true, seat) event; the body follows the seat (including a moving one), walking input is disabled,
        // a jump — stand up (after that the seat won't pick you up again for 1.2 s). VehicleSeat additionally sets
        // Throttle/Steer from W/S and A/D (for car scripts).
        // TrussPart: bump into it and press forward — you climb (W up, S down; speed 0.7×WalkSpeed, as in Roblox), without gravity;
        // at the top — you hop onto the edge, a jump — jump off the ladder. Humanoid.Climbing(speed) fires at start/end.
        let seatState = null;      // {ref, yaw, pos: Vector3, rotated}   ref=-1 — «sitting» without a seat (Humanoid.Sit = true from a script)
        let climbState = null;     // {ref, vy}
        let _seatCooldownUntil = 0, _climbCooldownUntil = 0;
        const SIT_DROP = 1.2;      // how far we lower the model when seating (hips at seat level)
        let _scCache = { t: -1e9, ver: -1, seats: [], truss: [] };
        // A «rung ladder» (in maps like Castle Warfare — ordinary Parts, not TrussPart): ≥4 identical horizontal bars
        // one above another (one center in XZ and one direction, with a gap between them), total height ≥6. We climb it like a truss:
        // the collider sphere doesn't stand on a rung, while in the original such constructions are passable. Each ladder found is a
        // «virtual TrussPart» _scVirt[id] = {M, Minv, h}: a box for the whole height of the row along the rungs' local axes.
        let _scVirt = {}, _scVirtN = -1, _scVirtT = -1e9;
        function _scDetectRungLadders() {
            _scVirt = {};
            const groups = new Map();
            const col = (M, i) => new THREE.Vector3(M.elements[i * 4], M.elements[i * 4 + 1], M.elements[i * 4 + 2]);
            for (const k in sceneObjs) {
                const ud = sceneObjs[k] && sceneObjs[k].userData;
                if (!ud || ud.cls !== 'Part' || ud.cancollideFlag === false) continue;   // a lattice without collision doesn't count as a ladder
                const sz = luaSizeOfRef(+k);
                if (!sz) continue;
                const dims = [sz.x, sz.y, sz.z];
                const li = dims[0] >= dims[1] && dims[0] >= dims[2] ? 0 : (dims[1] >= dims[2] ? 1 : 2);
                const len = dims[li], o1 = dims[(li + 1) % 3], o2 = dims[(li + 2) % 3];
                if (len < 2 || o1 > 1.6 || o2 > 1.6) continue;                 // a thin bar
                const M = luaPartMatrix(+k);
                const axis = col(M, li).normalize();
                if (Math.abs(axis.y) > 0.15) continue;                          // the rung is horizontal
                const ja = (li + 1) % 3, ka = (li + 2) % 3;
                const jv = Math.abs(col(M, ja).y) >= Math.abs(col(M, ka).y) ? ja : ka;   // which of the other two axes is vertical
                const vDim = dims[jv], tDim = dims[jv === ja ? ka : ja];
                if (axis.x < 0 || (Math.abs(axis.x) < 1e-6 && axis.z < 0)) axis.negate();
                const q = (v, st) => Math.round(v / st) * st;
                const key = [q(M.elements[12], 0.25), q(M.elements[14], 0.25), q(Math.atan2(axis.z, axis.x), 0.05), q(len, 0.5), q(tDim, 0.25)].join('|');
                let g = groups.get(key);
                if (!g) groups.set(key, g = { axis: axis.clone(), len, tDim, items: [] });
                g.items.push({ y: M.elements[13], vDim, x: M.elements[12], z: M.elements[14] });
            }
            let n = 0;
            const flush = (g, run) => {
                if (run.length < 4) return;
                const yBot = Math.min(...run.map(r => r.y - r.vDim / 2)), yTop = Math.max(...run.map(r => r.y + r.vDim / 2));
                if (yTop - yBot < 6) return;
                const cx = run.reduce((a, r) => a + r.x, 0) / run.length, cz = run.reduce((a, r) => a + r.z, 0) / run.length;
                const X = g.axis.clone(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3().crossVectors(X, Y);
                const M = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(cx, (yBot + yTop) / 2, cz);
                _scVirt['rl' + (n++)] = { M, Minv: M.clone().invert(), h: new THREE.Vector3(g.len / 2, (yTop - yBot) / 2, g.tDim / 2) };
            };
            for (const g of groups.values()) {
                g.items.sort((a, b) => a.y - b.y);
                let run = [g.items[0]];
                for (let i = 1; i < g.items.length; i++) {
                    const prev = run[run.length - 1], it = g.items[i], step = it.y - prev.y;
                    if (step >= 0.6 && step <= 3.2 && step - Math.max(prev.vDim, it.vDim) >= 0.35) run.push(it);   // gap between rungs
                    else { flush(g, run); run = [it]; }
                }
                flush(g, run);
            }
            if (n) console.info('[climb] rung ladders found:', n);
        }
        function _scRefresh() {
            const now = performance.now();
            if (now - _scCache.t < 800 && _scCache.ver === luaByRefVer) return;
            _scCache.t = now; _scCache.ver = luaByRefVer;
            const seats = [], truss = [], seen = new Set();
            for (const k in luaByRef) {
                const c = luaByRef[k].cls;
                seen.add(+k);
                if (c === 'Seat' || c === 'VehicleSeat') seats.push(+k);
                else if (c === 'TrussPart') truss.push(+k);
            }
            // On a map without Script/LocalScript the Lua runtime doesn't start and luaByRef is empty — take seats and ladders straight from the scene
            for (const k in sceneObjs) {
                if (seen.has(+k)) continue;
                const c = sceneObjs[k] && sceneObjs[k].userData && sceneObjs[k].userData.cls;
                if (c === 'Seat' || c === 'VehicleSeat') seats.push(+k);
                else if (c === 'TrussPart') truss.push(+k);
            }
            const nObjs = Object.keys(sceneObjs).length;
            // The scene changed (new parts/clones) — search again, but no more than once per 10 s: walking thousands of parts on a phone is noticeable,
            // and projectiles and clones change the object count constantly
            if (nObjs !== _scVirtN && now - _scVirtT > 10000) { _scVirtN = nObjs; _scVirtT = now; _scDetectRungLadders(); }
            for (const id in _scVirt) truss.push(id);
            _scCache.seats = seats; _scCache.truss = truss;
        }
        // Is the part in the world? Without the Lua runtime there is no hierarchy (luaParentByRef), but sceneObjs only contains what is in Workspace
        function _scInWorld(ref) {
            if (luaParentByRef[ref] === undefined) return !!(sceneObjs[ref] || physicsBodies[ref]);
            return luaIsUnderWorkspace(ref);
        }
        // fireLuaSignal without fengari (a map without scripts) threw a TypeError — quietly do nothing here
        function _scFire(ref, evName, args) {
            if (!window.fengari) return;
            try { fireLuaSignal(ref, evName, args); } catch (e) { console.warn('[seat/climb] signal', evName, e); }
        }
        function _scSeatDisabled(ref) {
            const g = luaGenericPropsByRef[ref];
            if (g && g.Disabled !== undefined) return g.Disabled === true;
            const vp = virtualInstanceProps[ref];
            if (vp && vp.Disabled !== undefined) return vp.Disabled === true;
            const m = sceneObjs[ref];
            return !!(m && m.userData && m.userData.seatDisabled);
        }
        function _scLocal(ref, wp) {
            if (typeof ref === 'string') {               // virtual rung ladder
                const v = _scVirt[ref];
                return v ? { M: v.M, p: wp.clone().applyMatrix4(v.Minv), h: v.h.clone() } : null;
            }
            if (!(sceneObjs[ref] || physicsBodies[ref]) || !_scInWorld(ref)) return null;
            const M = luaPartMatrix(ref);
            const s = luaSizeOfRef(ref);
            return { M, p: wp.clone().applyMatrix4(M.clone().invert()), h: new THREE.Vector3(s.x / 2, s.y / 2, s.z / 2) };
        }
        // The box point nearest to the character (world XZ): for a wide ladder the center is far to the side, but you have to climb «into the face»
        function _scNearestXZ(l, c) {
            const q = l.p.clone();
            q.x = Math.max(-l.h.x, Math.min(l.h.x, q.x)); q.y = 0; q.z = Math.max(-l.h.z, Math.min(l.h.z, q.z));
            const w = q.applyMatrix4(l.M);
            return { x: w.x, z: w.z };
        }
        function _scIsVehicleSeat(ref) {
            if (luaByRef[ref]) return luaByRef[ref].cls === 'VehicleSeat';
            const m = sceneObjs[ref];
            return !!(m && m.userData && m.userData.cls === 'VehicleSeat');
        }
        function _seatSetHum(sitting, seatRef) {
            if (luaHumanoidRef === -1) return;
            virtualInstanceProps[luaHumanoidRef] = virtualInstanceProps[luaHumanoidRef] || {};
            virtualInstanceProps[luaHumanoidRef].Sit = sitting;
            (luaRefProps[luaHumanoidRef] = luaRefProps[luaHumanoidRef] || {}).SeatPart = sitting ? seatRef : -1;
            _scFire(luaHumanoidRef, '__prop_Sit', []);
            _scFire(luaHumanoidRef, '__prop_SeatPart', []);
            _scFire(luaHumanoidRef, 'Seated', [sitting, sitting && seatRef !== -1 ? { __instanceRef: seatRef } : null]);
        }
        function seatSit(ref) {
            if (seatState || !charBody) return;
            seatState = { ref, yaw: spherical.theta, pos: new THREE.Vector3() };
            charVelX = 0; charVelZ = 0;
            charBody.velocity.set(0, 0, 0);
            charBody.collisionResponse = false;   // the body follows the seat instead of pushing against it
            if (ref !== -1) {
                (luaRefProps[ref] = luaRefProps[ref] || {}).Occupant = luaHumanoidRef;
                _scFire(ref, '__prop_Occupant', []);
            }
            _seatSetHum(true, ref);
        }
        function seatStand(jump) {
            if (!seatState) return;
            const ref = seatState.ref;
            seatState = null;
            if (charBody) {
                charBody.collisionResponse = true;
                if (jump) { charBody.position.y += 1.6; charBody.velocity.y = charJumpPower * JUMP_POWER_TO_VELOCITY * 0.8; }
            }
            _seatCooldownUntil = performance.now() + 1200;
            if (ref !== -1 && luaRefProps[ref]) { luaRefProps[ref].Occupant = -1; _scFire(ref, '__prop_Occupant', []); }
            _seatSetHum(false, ref);
            if (ref !== -1 && luaByRef[ref] && _scIsVehicleSeat(ref)) {
                for (const k of ['Throttle', 'Steer']) { (virtualInstanceProps[ref] = virtualInstanceProps[ref] || {})[k] = 0; _scFire(ref, '__prop_' + k, []); }
            }
        }
        function climbStop(leap) {
            if (!climbState) return;
            climbState = null;
            _climbCooldownUntil = performance.now() + (leap ? 600 : 250);
            if (luaHumanoidRef !== -1) _scFire(luaHumanoidRef, 'Climbing', [0]);
        }
        // Returns true if the character is seated/climbing and normal controls must be skipped.
        function _seatClimbTick(forward, strafe, dirX, dirZ) {
            _scRefresh();
            const now = performance.now();
            const c = new THREE.Vector3(charBody.position.x, charBody.position.y, charBody.position.z);
            // ---- sitting ----
            if (seatState) {
                const ref = seatState.ref;
                if (ref !== -1) {
                    const l = _scLocal(ref, c);
                    if (!l) { seatStand(false); return false; }
                    const top = new THREE.Vector3(0, l.h.y + 0.4, 0).applyMatrix4(l.M);   // the body center is slightly above the surface
                    // the character was carried away (script teleport/respawn): instead of returning it to the seat, stand up
                    if (c.distanceTo(top) > 4) { seatStand(false); return false; }
                    charBody.position.set(top.x, top.y, top.z);
                    const q = new THREE.Quaternion(); l.M.decompose(new THREE.Vector3(), q, new THREE.Vector3());
                    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
                    seatState.yaw = Math.atan2(-f.x, -f.z);
                    if (_scIsVehicleSeat(ref)) {
                        const vp = (virtualInstanceProps[ref] = virtualInstanceProps[ref] || {});
                        const th = Math.round(forward), st = Math.round(strafe);
                        if (vp.Throttle !== th) { vp.Throttle = th; _scFire(ref, '__prop_Throttle', []); }
                        if (vp.Steer !== st) { vp.Steer = st; _scFire(ref, '__prop_Steer', []); }
                    }
                }
                charBody.velocity.set(0, 0, 0);
                charVelX = 0; charVelZ = 0;
                if (jumpQueued) { jumpQueued = false; seatStand(true); return true; }
                return true;
            }
            // ---- climbing ----
            if (climbState) {
                const l = _scLocal(climbState.ref, c);
                const e = 0.25 + CHAR_RADIUS;
                const near = l && Math.abs(l.p.x) < l.h.x + e && Math.abs(l.p.z) < l.h.z + e && l.p.y > -l.h.y - 0.3 && l.p.y < l.h.y + CHAR_RADIUS + 0.6;
                if (!near) { climbStop(false); return false; }
                // the direction «away from the ladder» (in world XZ) — for the jump and exiting at the top
                const nq = _scNearestXZ(l, c);
                const out = new THREE.Vector3(c.x - nq.x, 0, c.z - nq.z);
                if (out.lengthSq() < 1e-4) out.set(0, 0, 1); out.normalize();
                if (jumpQueued) {          // jump off the ladder
                    jumpQueued = false;
                    charBody.velocity.y = charJumpPower * JUMP_POWER_TO_VELOCITY * 0.6;
                    charPushX = out.x * 8; charPushZ = out.z * 8; charPushT = 0.4;
                    climbStop(true);
                    return false;
                }
                const feet = c.y - CHAR_RADIUS;
                const topWorld = new THREE.Vector3(0, l.h.y, 0).applyMatrix4(l.M).y;
                if (feet >= topWorld - 0.25 && forward >= 0) {   // reached the top: hop onto the edge
                    charBody.velocity.y = 9;
                    charPushX = -out.x * 6; charPushZ = -out.z * 6; charPushT = 0.45;
                    climbStop(true);
                    return false;
                }
                if (forward < 0 && canJump) { climbStop(false); return false; }   // came down to the ground
                const spd = charWalkSpeed * 0.7 * forward;
                climbState.vy = spd;
                charVelX = 0; charVelZ = 0;
                charBody.velocity.set(0, spd, 0);
                if (luaHumanoidRef !== -1 && Math.abs(spd - (climbState.lastSpd || 0)) > 0.5) { climbState.lastSpd = spd; _scFire(luaHumanoidRef, 'Climbing', [spd]); }
                return true;
            }
            // ---- candidates: seating / start of climbing ----
            if (!luaControlsDisabled && now > _seatCooldownUntil) {
                for (const ref of _scCache.seats) {
                    const l = _scLocal(ref, c);
                    if (!l) continue;
                    if (_scSeatDisabled(ref)) continue;
                    const rp = luaRefProps[ref];
                    if (rp && rp.Occupant !== undefined && rp.Occupant !== -1) continue;
                    const up = new THREE.Vector3(0, 1, 0).transformDirection(l.M);   // the seat is not upside down
                    if (up.y < 0.5) continue;
                    if (Math.abs(l.p.x) < l.h.x + 0.6 && Math.abs(l.p.z) < l.h.z + 0.6 && l.p.y > l.h.y - 0.3 && l.p.y < l.h.y + CHAR_RADIUS + 0.9) {
                        seatSit(ref);
                        return true;
                    }
                }
            }
            if (!luaControlsDisabled && now > _climbCooldownUntil && (dirX !== 0 || dirZ !== 0)) {
                for (const ref of _scCache.truss) {
                    const l = _scLocal(ref, c);
                    if (!l) continue;
                    const e = 0.25 + CHAR_RADIUS;
                    if (!(Math.abs(l.p.x) < l.h.x + e && Math.abs(l.p.z) < l.h.z + e && l.p.y > -l.h.y - 0.3 && l.p.y < l.h.y + CHAR_RADIUS + 0.6)) continue;
                    const nq = _scNearestXZ(l, c);
                    const to = new THREE.Vector3(nq.x - c.x, 0, nq.z - c.z);
                    if (to.lengthSq() < 1e-4) continue;
                    to.normalize();
                    if (to.x * dirX + to.z * dirZ > 0.2 && c.y - CHAR_RADIUS < new THREE.Vector3(0, l.h.y, 0).applyMatrix4(l.M).y - 0.3) {
                        climbState = { ref, vy: 0, lastSpd: 0 };
                        if (luaHumanoidRef !== -1) _scFire(luaHumanoidRef, 'Climbing', [charWalkSpeed * 0.7]);
                        return true;
                    }
                }
            }
            return false;
        }

        // Set by the real PlayerModule:GetControls():Disable()
        let luaControlsDisabled = false;

        function applyCharacterControl() {
            if (!charBody) return;
            charBody.wakeUp();
            luaUpdateVirtualKeys();

            const forward = luaControlsDisabled ? 0 : Math.max(-1, Math.min(1,
                (keysPressed['w'] ? 1 : 0) - (keysPressed['s'] ? 1 : 0) + joyVector.y));
            const strafe = luaControlsDisabled ? 0 : Math.max(-1, Math.min(1,
                (keysPressed['d'] ? 1 : 0) - (keysPressed['a'] ? 1 : 0) + joyVector.x));

            // Horizontal movement relative to the camera's view direction
            const theta = spherical.theta;
            const fwdX = -Math.sin(theta), fwdZ = -Math.cos(theta);
            const rightX = Math.cos(theta), rightZ = -Math.sin(theta);

            let vx = fwdX * forward + rightX * strafe;
            let vz = fwdZ * forward + rightZ * strafe;
            const len = Math.hypot(vx, vz);
            let dirX = 0, dirZ = 0;
            // Humanoid.MoveDirection: the desired input direction (joystick/WASD),
            // as in Roblox — independent of WalkSpeed (with WalkSpeed=0 it is still
            // nonzero, client scripts use it to see «the player is trying to walk»).
            {
                const mx = len > 0.001 ? vx / len : 0, mz = len > 0.001 ? vz / len : 0;
                if (mx !== luaMoveDir.x || mz !== luaMoveDir.z) {
                    luaMoveDir.x = mx; luaMoveDir.z = mz;
                    if (luaHumanoidRef !== -1) fireLuaSignal(luaHumanoidRef, '__prop_MoveDirection', []);
                }
            }
            if (len > 0.001) {
                dirX = vx / len; dirZ = vz / len;
                const mag = Math.min(1, len);   // analog stick: half deflection — half speed (keys give len>=1 → full)
                vx = dirX * charWalkSpeed * mag;
                vz = dirZ * charWalkSpeed * mag;
            } else {
                vx = 0; vz = 0;
            }

            // Ground check with a downward ray — determines whether we can jump and
            const from = new CANNON.Vec3(charBody.position.x, charBody.position.y, charBody.position.z);
            const to = new CANNON.Vec3(charBody.position.x, charBody.position.y - CHAR_RADIUS - 0.6, charBody.position.z);
            const result = new CANNON.RaycastResult();
            physicsWorld.raycastClosest(from, to, { collisionFilterMask: _charRayMask(), skipBackfaces: true }, result);
            canJump = result.hasHit;

            // Seat / ladder: while seated or climbing — normal walking and jumping are skipped
            if (_seatClimbTick(forward, strafe, dirX, dirZ)) return;

            // Falling and have not found support for some time — most likely
            if (!canJump && charBody.velocity.y < -5) {
                const now = performance.now();
                if (fallingSinceMs === null && !streamInFlight) {
                    fallingSinceMs = now;
                    refreshStreamedGeometry();
                } else if (fallingSinceMs !== null && now - fallingSinceMs > 200 && !streamInFlight) {
                    fallingSinceMs = now;
                    refreshStreamedGeometry();
                }
            } else {
                fallingSinceMs = null;
            }

            if (canJump && (dirX !== 0 || dirZ !== 0)) {
                tryStepUp(dirX, dirZ);
                // Auto-jump (Humanoid.AutoJumpEnabled): an obstacle ahead is higher than a step but lower than a jump
                if (!jumpQueued && charJumpPower > 0 && _autoJumpEnabled()) {
                    const nowAJ = performance.now();
                    if (nowAJ - _lastAutoJumpMs > 350 && needsAutoJump(dirX, dirZ)) {
                        jumpQueued = true;
                        _lastAutoJumpMs = nowAJ;
                    }
                }
            }

            if (charPushT > 0) { // push from HumanoidRootPart.AssemblyLinearVelocity
                const k = Math.min(1, charPushT / 0.4);
                vx += charPushX * k; vz += charPushZ * k;
                charPushT -= 1 / 60;
            }
            charVelX = vx;
            charVelZ = vz;
            charBody.velocity.x = vx;
            charBody.velocity.z = vz;

            if (jumpQueued && canJump && charJumpPower > 0) {
                charBody.velocity.y = charJumpPower * JUMP_POWER_TO_VELOCITY;
                canJump = false;
            }
            jumpQueued = jumpQueued && charJumpPower <= 0 ? false : jumpQueued;
            jumpQueued = false;

            // Safety net: the player's body must be in the physics world (once a second).
            const tNow = performance.now();
            if (tNow - _bodyCheckT > 1000) {
                _bodyCheckT = tNow;
                if (physicsWorld.bodies.indexOf(charBody) === -1) physicsWorld.addBody(charBody);
            }
        }
        let _bodyCheckT = 0;

        // A sphere climbs individual box steps poorly:
        // Auto-jump like Roblox on phones. tryStepUp itself takes low curbs (up to STEP_HEIGHT);
        // what is higher comes here: jump if the obstacle ahead is a WALL (not a gentle slope)
        // and its top is below the jump height (JumpHeight 7.2, with a margin for the sphere — 6.4 from the feet).
        const AUTO_JUMP_MAX_H = 6.4;
        let _lastAutoJumpMs = 0;
        function _autoJumpEnabled() {
            const hp = luaHumanoidRef !== -1 ? virtualInstanceProps[luaHumanoidRef] : null;
            return !hp || hp.AutoJumpEnabled !== false; // enabled by default; a script can turn it off
        }
        function needsAutoJump(dirX, dirZ) {
            const dist = CHAR_RADIUS + 1.2;
            const feetY = charBody.position.y - CHAR_RADIUS;
            const ray = (h, res) => physicsWorld.raycastClosest(
                new CANNON.Vec3(charBody.position.x, feetY + h, charBody.position.z),
                new CANNON.Vec3(charBody.position.x + dirX * dist, feetY + h, charBody.position.z + dirZ * dist),
                { collisionFilterMask: _charRayMask(), skipBackfaces: true }, res);
            const low = new CANNON.RaycastResult();
            ray(STEP_HEIGHT + 0.3, low);                 // higher than what tryStepUp takes
            if (!low.hasHit) return false;               // no obstacle above a step
            if (low.hitNormalWorld && low.hitNormalWorld.y > 0.6) return false; // a gentle slope — just walk
            const high = new CANNON.RaycastResult();
            ray(AUTO_JUMP_MAX_H, high);
            return !high.hasHit;                         // free above — we will jump over
        }

        function tryStepUp(dirX, dirZ) {
            const checkDist = CHAR_RADIUS + 1.0;
            const footY = charBody.position.y - CHAR_RADIUS + 0.15;
            const kneeY = charBody.position.y - CHAR_RADIUS + STEP_HEIGHT;

            const footFrom = new CANNON.Vec3(charBody.position.x, footY, charBody.position.z);
            const footTo = new CANNON.Vec3(charBody.position.x + dirX * checkDist, footY, charBody.position.z + dirZ * checkDist);
            const footResult = new CANNON.RaycastResult();
            physicsWorld.raycastClosest(footFrom, footTo, { collisionFilterMask: _charRayMask(), skipBackfaces: true }, footResult);
            if (!footResult.hasHit) return; // empty ahead at foot level — no step needed

            const kneeFrom = new CANNON.Vec3(charBody.position.x, kneeY, charBody.position.z);
            const kneeTo = new CANNON.Vec3(charBody.position.x + dirX * checkDist, kneeY, charBody.position.z + dirZ * checkDist);
            const kneeResult = new CANNON.RaycastResult();
            physicsWorld.raycastClosest(kneeFrom, kneeTo, { collisionFilterMask: _charRayMask(), skipBackfaces: true }, kneeResult);
            if (kneeResult.hasHit) return; // and the obstacle is higher still — it's a wall, not a step

            // A low threshold ahead, free above — lift smoothly,
            // in per-frame portions (not a teleport), until we are above it.
            charBody.position.y += 0.4;
            if (charBody.velocity.y < 0) charBody.velocity.y = 0;
        }

        // ============ ProximityPrompt — an interaction button at a part ============
        // The live registry: both prompts from the file (the server returns their initial
        // values once) and ones created by a script at runtime via
        // Instance.new (see luaCreateVirtualInstance/luaSetParent/
        // luaSetGenericProp) — the keys are the same as the property names in Roblox.
        let _promptRegistry = {};
        let _activePrompt = null;        // the nearest prompt within the radius right now (or null)
        let _promptHoldStart = null;     // performance.now() of the hold start, or null
        const KEYCODE_LABELS = { 69: 'E', 70: 'F', 71: 'G', 32: 'Space' }; // the most frequent; otherwise just "E"
        function _defaultPromptEntry(parentRef) {
            return {
                ActionText: 'Interact', ObjectText: '', KeyboardKeyCode: 69,
                HoldDuration: 0, MaxActivationDistance: 10, RequiresLineOfSight: true,
                Enabled: true, parentRef: parentRef !== undefined ? parentRef : -1,
                Style: 0, GamepadKeyCode: 1000,
            };
        }
        async function loadProximityPrompts() {
            try {
                const r = await api('GET', '/api/proximity_prompts');
                if (r && r.ok) {
                    for (const p of r.prompts) {
                        _promptRegistry[p.ref] = {
                            ActionText: p.actionText, ObjectText: p.objectText,
                            KeyboardKeyCode: p.keyCode, HoldDuration: p.holdDuration,
                            MaxActivationDistance: p.maxDistance, RequiresLineOfSight: p.requiresLineOfSight,
                            Enabled: p.enabled, parentRef: p.parentRef,
                            Style: (p.style === 1 || p.style === '1' || p.style === 'Custom') ? 'Custom' : 'Default', GamepadKeyCode: p.gamepadKeyCode !== undefined ? p.gamepadKeyCode : 1000,
                        };
                        if (!luaByRef[p.ref]) { luaByRef[p.ref] = { cls: 'ProximityPrompt', name: 'ProximityPrompt' }; luaByRefVer++; }
                    }
                }
            } catch (e) { emuWarn('swallow:for:11240', 'for: ' + _errText(e) + ' (no prompts from the file — runtime ones will still be picked up through hooks)'); }
        }
        function _promptKeyLabel(p) {
            if (typeof p.KeyboardKeyCode === 'number') return KEYCODE_LABELS[p.KeyboardKeyCode] || 'E';
            if (typeof p.KeyboardKeyCode === 'string' && p.KeyboardKeyCode) return p.KeyboardKeyCode.replace(/^KeyCode\.?/, '').slice(0, 3) || 'E';
            return 'E';
        }
        // A part's known position (without a 0,0,0 default): physics body, mesh, position from the file/clone. null — no position.
        function _promptKnownPos(ref) {
            const body = physicsBodies[ref];
            if (body) return new THREE.Vector3(body.position.x, body.position.y, body.position.z);
            const lp = loadedObjPos[ref];
            if (lp) return new THREE.Vector3(lp.x, lp.y, lp.z);
            const mesh = sceneObjs[ref];
            if (mesh) { const v = new THREE.Vector3(); mesh.matrix.decompose(v, new THREE.Quaternion(), new THREE.Vector3()); return v; }
            const dd = luaDormantData(ref);
            if (dd) return new THREE.Vector3(dd.px, dd.py, dd.pz);
            return null;
        }
        // Position for an object with none of its own (a scripted invisible part without a mesh/physics body): the average of the known parts of
        // the nearest ancestor. Used by both the prompt (ProximityPrompt) and a BillboardGui with an Adornee on such a part.
        function _anchorFromAncestors(ref) {
            for (let a = luaParentByRef[ref], g = 0; a !== undefined && a !== -1 && g++ < 40; a = luaParentByRef[a]) {
                const sum = new THREE.Vector3(); let n = 0;
                const stack = [a];
                while (stack.length && n < 200) {
                    const r = stack.pop();
                    const v = _promptKnownPos(r);
                    if (v) { sum.add(v); n++; }
                    for (const c of (luaChildrenByRef[r] || [])) stack.push(c);
                }
                if (n > 0) return sum.multiplyScalar(1 / n);
            }
            return null;
        }
        function _promptWorldPos(p) {
            // A prompt works only inside Workspace (ServerStorage templates and deleted rooms aren't shown —
            // «ghost» prompts used to hang at old places).
            const pr = p.parentRef;
            if (pr === undefined || pr === -1 || !luaIsUnderWorkspace(pr)) return null;
            // The parent's position: physics if present, otherwise the mesh matrix.
            const own = _promptKnownPos(pr);
            if (own) return own;
            // A script-created invisible part (Instance.new("Part") with Transparency=1, like FloatRoot of the «Z button» from
            // a chest) has neither a physics body nor a mesh — the position used to be taken as (0,0,0), the distance to the player was ~90 and the prompt
            // couldn't be picked up. We take the nearest ancestor (Model) with known parts: the average of their positions.
            const anc = _anchorFromAncestors(pr);
            if (anc) return anc;
            // Attachment/Model — via the shared luaPositionOfRef.
            try { const q = luaPositionOfRef(pr); if (q && isFinite(q.x)) return new THREE.Vector3(q.x, q.y, q.z); } catch (e) { /* no position — the prompt is unavailable */ }
            return null;
        }

