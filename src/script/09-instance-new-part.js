        // ============ Instance.new("Part") RENDERING ============
        // A Part created by a script (not Clone() of a part from the file) used to get NO mesh and NO collision at all: a map that
        // builds itself in Lua (the library maze: ~8000 parts, the entrance doorway cut into a wall) was simply invisible and
        // walk-through-able. Such parts are static decor in practice, so they are drawn in BATCHES — one InstancedMesh for lit
        // parts, one for Neon — and the colliding ones get a static cannon box. State is read at flush time (a script usually
        // sets Parent first and Size/CFrame/Color afterwards), the batch is rebuilt (cheap) when parts appear or are destroyed.
        // Known limit: later changes of such a part (moving, recolouring) do not move its drawn copy.
        let _vbAll = new Map();        // ref -> {x,y,z,qx,qy,qz,qw,sx,sy,sz,r,g,b,neon,vis}
        let _vbPending = new Set(), _vbBodies = {}, _vbMeshes = [], _vbTimer = null, _vbGeo = null, _vbDirty = false;
        function _vbOrigin() {
            let o = playObjData[-777000];
            if (!o) o = playObjData[-777000] = { ref: -777000, class: 'Part', name: 'Part', px: 0, py: 0, pz: 0, sx: 4, sy: 1.2, sz: 2, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], color: '#a3a2a5', material: 256, opacity: 1, cancollide: true, anchored: true, shape: 'box', nw: false, nvb: true };
            return o;
        }
        function _vbIsSynthetic(ref) {
            if (ref >= 0 || sceneObjs[ref] || physicsBodies[ref]) return false;
            const i = luaByRef[ref];
            return !!(i && i.cls === 'Part' && virtualInstanceProps[ref] && luaCloneOrigin[ref] === undefined);
        }
        function _vbAddItem(ref, it) {
            _vbAll.set(ref, it); _vbDirty = true;
            if (it.col && physicsWorld && !_vbBodies[ref]) {
                const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(it.sx / 2, it.sy / 2, it.sz / 2)),
                    position: new CANNON.Vec3(it.x, it.y, it.z), quaternion: new CANNON.Quaternion(it.qx, it.qy, it.qz, it.qw), allowSleep: true });
                if (luaPartGroup[ref]) body.__rbxGroup = luaPartGroup[ref];
                luaApplyGroup(body);
                physicsWorld.addBody(body);
                body.__ref = ref;
                _vbBodies[ref] = body;
            }
        }
        // The server cuts boxes of 64+ studs (walls, floors, roofs) into chunks with their own refs (see chunk_box_object in app.py)
        // and the client never learned that a script resizing/moving/destroying the ORIGINAL part must affect those chunks — a wall
        // cut for a doorway stayed whole. On the first such edit the chunks are dropped (mesh + collision), the part is redrawn
        // as one box in its current state, and chunks streamed in later are skipped.
        let _chunkSrc = {}, _chunkTaken = new Set(), _chunkNo = new Set(), _vbChunkPending = new Map();
        function _chunkNoteLoad(o) { if (o.source_ref !== undefined) (_chunkSrc[o.source_ref] = _chunkSrc[o.source_ref] || []).push(o.ref); }
        function _chunkEdit(ref) {
            if (!isPlaying || ref < 0 || _chunkTaken.has(ref) || _chunkNo.has(ref)) return;
            let chunks = _chunkSrc[ref];
            if (!chunks) {
                if (!sceneObjs[ref]) return;
                const sz = luaSizeOfRef(ref);   // the size BEFORE the edit (every caller runs this first)
                if (!sz || Math.max(sz.x, sz.y, sz.z) < 64) { _chunkNo.add(ref); return; }   // same threshold as CHUNK_MIN_DIM on the server
                chunks = [];
                for (const k in playObjData) { const d = playObjData[k]; if (d && d.source_ref === ref) chunks.push(d.ref); }
                if (!chunks.length && !(sceneObjs[ref].userData && sceneObjs[ref].userData.shape === 'box')) { /* not known to be chunked — still a big plain part */ }
            }
            _chunkTaken.add(ref);
            const od = chunks.length ? playObjData[chunks[0]] : null;
            const col = new THREE.Color(od && od.color ? od.color : (sceneObjs[ref] && sceneObjs[ref].material && sceneObjs[ref].material.color ? sceneObjs[ref].material.color : 0xa3a2a5));
            _vbChunkPending.set(ref, { r: col.r, g: col.g, b: col.b, col: !od || od.cancollide !== false, vis: !od || od.opacity === undefined || od.opacity > 0.5 });
            for (const c of chunks) {
                const m = sceneObjs[c];
                if (m) { scene.remove(m); delete sceneObjs[c]; playOnlyRefs.delete(c); }
                removePhysicsBodyForRef(c);
            }
            if (!_vbTimer) _vbTimer = setTimeout(_vbFlush, 60);
        }
        function _vbQueue(ref) {
            _vbPending.add(ref);
            if (!_vbTimer) _vbTimer = setTimeout(_vbFlush, 60);
        }
        function _vbRemove(ref) {
            if (_vbAll.delete(ref)) _vbDirty = true;
            _vbPending.delete(ref); _vbChunkPending.delete(ref);
            const b = _vbBodies[ref];
            if (b) { if (physicsWorld) physicsWorld.removeBody(b); delete _vbBodies[ref]; }
            if (_vbDirty && !_vbTimer && isPlaying) _vbTimer = setTimeout(_vbFlush, 60);
        }
        function _vbReset() {
            if (_vbTimer) { clearTimeout(_vbTimer); _vbTimer = null; }
            for (const m of _vbMeshes) { try { if (scene) scene.remove(m); m.dispose(); } catch (e) { } }
            _vbMeshes = []; _vbAll = new Map(); _vbPending = new Set(); _vbBodies = {}; _vbDirty = false;
            _chunkSrc = {}; _chunkTaken = new Set(); _chunkNo = new Set(); _vbChunkPending = new Map();
        }
        function _vbFlush() {
            _vbTimer = null;
            if (!isPlaying || !scene) return;
            for (const ref of _vbPending) {
                if (!luaByRef[ref] || !luaIsUnderWorkspace(ref) || _vbAll.has(ref)) continue;
                const vp = virtualInstanceProps[ref] || {};
                const xf = luaPartXform[ref], sz = loadedObjSize[ref] || { x: 4, y: 1.2, z: 2 };
                const c = vp.Color && typeof vp.Color.r === 'number' ? vp.Color : { r: 0.64, g: 0.635, b: 0.647 };
                _vbAddItem(ref, {
                    x: xf ? xf.p[0] : 0, y: xf ? xf.p[1] : 0, z: xf ? xf.p[2] : 0,
                    qx: xf ? xf.q[0] : 0, qy: xf ? xf.q[1] : 0, qz: xf ? xf.q[2] : 0, qw: xf ? xf.q[3] : 1,
                    sx: sz.x, sy: sz.y, sz: sz.z, r: c.r, g: c.g, b: c.b,
                    neon: vp.Material === 'Neon', vis: !(vp.Transparency >= 0.5), col: vp.CanCollide !== false,
                });
            }
            _vbPending.clear();
            // big file parts a script resized/moved (see _chunkEdit): drawn as one box in their CURRENT state
            for (const [ref, info] of _vbChunkPending) {
                if (_vbAll.has(ref) || !luaByRef[ref]) continue;
                const sz = luaSizeOfRef(ref);
                let xf = luaPartXform[ref], x = 0, y = 0, z = 0, q = [0, 0, 0, 1];
                if (xf) { x = xf.p[0]; y = xf.p[1]; z = xf.p[2]; q = xf.q; }
                else if (sceneObjs[ref]) {
                    const pv = new THREE.Vector3(), qv = new THREE.Quaternion();
                    sceneObjs[ref].matrix.decompose(pv, qv, new THREE.Vector3());
                    x = pv.x; y = pv.y; z = pv.z; q = [qv.x, qv.y, qv.z, qv.w];
                }
                if (!sz) continue;
                _vbAddItem(ref, { x, y, z, qx: q[0], qy: q[1], qz: q[2], qw: q[3], sx: sz.x, sy: sz.y, sz: sz.z,
                    r: info.r, g: info.g, b: info.b, neon: false, vis: info.vis, col: info.col });
            }
            _vbChunkPending.clear();
            if (!_vbDirty) return;
            _vbDirty = false;
            for (const m of _vbMeshes) { scene.remove(m); m.dispose(); }
            _vbMeshes = [];
            if (!_vbGeo) _vbGeo = new THREE.BoxGeometry(1, 1, 1);
            const lit = [], neon = [];
            for (const [ref, it] of _vbAll) { if (it.vis) (it.neon ? neon : lit).push([ref, it]); }
            const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), col = new THREE.Color();
            for (const [list, mat] of [[lit, new THREE.MeshLambertMaterial({ color: 0xffffff })], [neon, new THREE.MeshBasicMaterial({ color: 0xffffff })]]) {
                if (!list.length) continue;
                const im = new THREE.InstancedMesh(_vbGeo, mat, list.length);
                const refs = new Array(list.length);
                for (let i = 0; i < list.length; i++) {
                    const it = list[i][1];
                    q.set(it.qx, it.qy, it.qz, it.qw); pv.set(it.x, it.y, it.z); sv.set(it.sx, it.sy, it.sz);
                    im.setMatrixAt(i, m4.compose(pv, q, sv));
                    im.setColorAt(i, col.setRGB(it.r, it.g, it.b));
                    refs[i] = list[i][0];
                }
                im.instanceMatrix.needsUpdate = true;
                if (im.instanceColor) im.instanceColor.needsUpdate = true;
                im.frustumCulled = false;   // r128 bounds an InstancedMesh by ONE box geometry, not by its instances
                im.userData.vbRefs = refs;
                scene.add(im);
                _vbMeshes.push(im);
            }
        }
        function luaRealizeClonedParts(root) {
            if (!isPlaying || !luaIsUnderWorkspace(root)) return;
            const stack = [root];
            while (stack.length) {
                const r0 = stack.pop();
                // A Tool in the local player's hand is drawn by the separate «held item» model (refreshCharacterTool). Realizing its Handle
                // too left a second copy of the item at the clone's position (the map center) — and the ammo counter along with it.
                if (_isHeldToolRef(r0)) { _hideToolMeshes(r0); continue; }
                for (const c of (luaChildrenByRef[r0] || [])) stack.push(c);
                const origin = luaCloneOrigin[r0];
                if (origin === undefined && _vbIsSynthetic(r0)) { _vbQueue(r0); continue; }
                if (origin === undefined || sceneObjs[r0]) continue;
                const o = playObjData[origin];
                if (!o) continue;
                try { addPhysicsBodyForObj(Object.assign({}, o, { ref: r0 })); }
                catch (e) { console.warn('Clone: the clone\'s mesh/physics were not built:', e); }
            }
        }
        // A LocalScript runs on the client: in the player's Backpack/Character, PlayerGui, PlayerScripts
        function luaIsUnderClientContainer(ref) {
            let cur = ref, g = 0;
            while (cur !== undefined && cur !== -1 && g++ < 200) {
                if (cur === luaCharacterRef) return true;
                const i = luaByRef[cur];
                if (i && (i.cls === 'Backpack' || i.cls === 'PlayerGui' || i.cls === 'PlayerScripts')) return true;
                cur = luaParentByRef[cur];
            }
            return false;
        }
        // A clone's Scripts run in the server VM, a clone's LocalScripts — in the client VM. Previously a clone's LocalScripts didn't
        // start at all: a Tool's ClientActivate/ClientLogic from StarterPack at the start of Play were run on the ORIGINAL in
        // StarterPack (script.Parent = it), tool.Activated/Equipped were attached to it — and the clone in the Backpack/hand had no
        // listeners, and a tap on the screen with an item in hand did nothing.
        function luaStartClonedScripts(root) {
            const server = !!luaServerL && luaIsUnderServerContainer(root);
            const client = !!luaClientL && luaIsUnderClientContainer(root);
            if (!server && !client) return;
            const stack = [root];
            while (stack.length) {
                const r0 = stack.pop();
                for (const c of (luaChildrenByRef[r0] || [])) stack.push(c);
                const info = luaByRef[r0];
                if (!info || luaStartedClonedScripts.has(r0)) continue;
                const isLocal = info.cls === 'LocalScript';
                if (isLocal ? !client : !(info.cls === 'Script' && server)) continue;
                const origin = luaCloneOrigin[r0];
                const scr = origin !== undefined ? luaScriptsByRef[origin] : undefined;
                if (!scr || scr.disabled) continue;
                luaStartedClonedScripts.add(r0);
                const runAs = Object.assign({}, scr, { ref: r0, cls: info.cls });
                // deferred: as in Roblox, the clone's script starts after the current code has run to a yield
                setTimeout(() => {
                    const L = isLocal ? luaClientL : luaServerL;
                    if (!isPlaying || !L) return;
                    try { runLuaScript(runAs, L); }
                    catch (e) { logLuaOutput('error', scr.name + ': ' + e.message, scr.name, null, info.cls); }
                }, 0);
            }
        }
        function luaCloneRef(ref) {
            // Instance:Clone() — a new virtual ref with the same class/name
            const src = luaByRef[ref];
            const cls = src ? src.cls : 'Instance';
            const newRef = luaCreateVirtualInstance(cls);
            luaCloneOrigin[newRef] = luaCloneOrigin[ref] !== undefined ? luaCloneOrigin[ref] : ref; _cloneStreamForce = true;
            luaCloneSource[newRef] = ref;
            if (src) luaByRef[newRef].name = src.name;
            if (virtualInstanceProps[ref]) {
                virtualInstanceProps[newRef] = Object.assign({}, virtualInstanceProps[ref]);
            }
            // Clone() copies both attributes and tags (previously a fridge clone's GetAttribute("HideOffset"/"Yaw") was nil)
            if (luaAttrs[ref]) luaAttrs[newRef] = Object.assign({}, luaAttrs[ref]);
            if (luaTags[ref]) luaTags[newRef] = new Set(luaTags[ref]);
            // Sound: a clone previously had no audio element (SoundId was only on the original), so
            // sound:Clone():Play() was silent, and luaSoundControl quietly exited with «SoundId is not set yet».
            // «junk drawer» properties (Tool.TextureId/ToolTip from the file etc.) are copied for any class, not only for Sound
            if (luaGenericPropsByRef[ref]) luaGenericPropsByRef[newRef] = Object.assign({}, luaGenericPropsByRef[ref]);
            if (cls === 'Beam') {
                if (luaBeamColor[ref]) luaBeamColor[newRef] = luaBeamColor[ref];
                if (luaBeamTransp[ref] !== undefined) luaBeamTransp[newRef] = luaBeamTransp[ref];
                if (luaRefProps[ref]) luaRefProps[newRef] = Object.assign({}, luaRefProps[ref]);
            }
            if (cls === 'Sound' || cls === 'AudioPlayer') {
                const sa = soundElByRef[ref];
                if (sa) {
                    const na = getOrCreateSoundEl(newRef);
                    if (sa.src) na.src = sa.src;
                    na.volume = sa.volume;
                    na.loop = sa.loop;
                    if (_soundBaseSpeed[ref] != null) _soundBaseSpeed[newRef] = _soundBaseSpeed[ref];
                    if (_soundPitchOctave[ref] != null) _soundPitchOctave[newRef] = _soundPitchOctave[ref];
                    _applySoundRate(newRef);
                }
            }
            // A ProximityPrompt clone (a chest/room from a template) must inherit ALL settings: previously it came with
            // defaults (empty text, distance 10, Style not Custom) and the prompt «worked strangely». parentRef will be set by luaSetParent.
            if (cls === 'ProximityPrompt' && _promptRegistry[ref]) {
                _promptRegistry[newRef] = Object.assign({}, _promptRegistry[ref], { parentRef: -1 });
            }
            const p = luaPositionOfRef(ref);
            if (p) luaSetPositionOfRef(newRef, p.x, p.y, p.z);
            // A part clone must repeat the original's ROTATION too (previously only the position was copied —
            // clones of rotated elevators/doors stood «straight», and PivotTo was computed from the wrong matrix).
            if (luaIsPartRef(ref) && !luaIsCharRef(ref)) {
                try { luaApplyPartMatrix(newRef, luaPartMatrix(ref)); } catch (e) { console.warn('Clone: rotation was not copied:', e); }
            }
            // GUI (Frame/TextButton/...) wasn't copied here at all before —
            if (guiPropsByRef[ref]) {
                cloneGuiSubtreeInto(ref, newRef);
            } else {
                // Instance:Clone() copies ALL descendants too (Accessory -> Handle -> SpecialMesh/Weld ...):
                // previously the clone came empty, and FindFirstChild("Handle") of a cloned accessory was nil.
                for (const childRef of (luaChildrenByRef[ref] || [])) {
                    if (!luaByRef[childRef]) continue;
                    luaSetParent(luaCloneRef(childRef), newRef);
                }
            }
            // A cloned Model's PrimaryPart is a COPY of the same part inside the clone (if PrimaryPart lay outside the model, the clone has nil)
            const rpp0 = luaRefProps[ref];
            if (rpp0 && rpp0.PrimaryPart !== undefined && rpp0.PrimaryPart !== -1) {
                let found = -1;
                const stk = [newRef];
                while (stk.length) {
                    const x = stk.pop();
                    if (x !== newRef && luaCloneSource[x] === rpp0.PrimaryPart) { found = x; break; }
                    for (const c of (luaChildrenByRef[x] || [])) stk.push(c);
                }
                (luaRefProps[newRef] = luaRefProps[newRef] || {}).PrimaryPart = found;
            }
            // A container's pivot (Model/Folder): the clone inherits the original's pivot (WorldPivotData), otherwise
            // PivotTo(of the clone) would be computed from the bounds center and the clone would stand offset.
            if (!luaIsPartRef(ref) && !luaIsCharRef(ref) && !luaIsCameraRef(ref) && (_modelPivots[ref] || luaFilePivots[ref])) {
                _modelPivots[newRef] = luaGetPivotMatrix(ref).clone();
            }
            return newRef;
        }
        // A shared recursive copy of a GUI subtree — used by Clone() too
        function cloneGuiSubtreeInto(origRef, newRef) {
            guiPropsByRef[newRef] = Object.assign({}, guiPropsByRef[origRef], { cls: luaByRef[newRef].cls, ref: newRef, parent: luaParentByRef[newRef] });
            for (const childRef of (luaChildrenByRef[origRef] || [])) {
                const childInfo = luaByRef[childRef];
                if (!childInfo) continue;
                const newChildRef = luaCreateVirtualInstance(childInfo.cls);
                luaByRef[newChildRef].name = childInfo.name;
                if (virtualInstanceProps[childRef]) {
                    virtualInstanceProps[newChildRef] = Object.assign({}, virtualInstanceProps[childRef]);
                }
                if (guiPropsByRef[childRef]) {
                    guiPropsByRef[newChildRef] = Object.assign({}, guiPropsByRef[childRef], { cls: childInfo.cls, ref: newChildRef });
                }
                luaSetParent(newChildRef, newRef);
                if (guiPropsByRef[childRef]) cloneGuiSubtreeInto(childRef, newChildRef);
            }
        }
        // DescendantAdded: in Roblox fires on EVERY ancestor when a descendant appears (and for the whole subtree of the inserted
        // object). Previously only ChildAdded fired on the direct parent, so workspace.DescendantAdded never
        // fired: Druns_PP attached PromptShown only to prompts that existed at start (the first door), while the prompts
        // of the other doors and room clones stayed without a custom UI. We walk only if the ancestors have subscribers.
        function luaFireDescendantAdded(ref, parentRef) {
            const listeners = [];
            for (let c = parentRef, g = 0; c !== undefined && c !== -1 && g++ < 200; c = luaParentByRef[c]) {
                const l = luaSignalsByKey[c + '|DescendantAdded'];
                if (l && l.length) listeners.push(c);
            }
            if (!listeners.length) return;
            const nodes = [], stack = [ref];
            while (stack.length && nodes.length < 20000) {
                const r0 = stack.pop();
                nodes.push(r0);
                const ch = luaChildrenByRef[r0];
                if (ch) for (let i = ch.length - 1; i >= 0; i--) stack.push(ch[i]);   // reverse order -> forward tree traversal
            }
            for (const anc of listeners) {
                for (const n of nodes) fireLuaSignal(anc, 'DescendantAdded', [{ __instanceRef: n }]);
            }
        }
        function luaSetParent(ref, parentRef) {
            const oldParent = luaParentByRef[ref];
            if (oldParent !== undefined && luaChildrenByRef[oldParent]) {
                luaChildrenByRef[oldParent] = luaChildrenByRef[oldParent].filter(c => c !== ref);
            }
            luaParentByRef[ref] = parentRef;
            if (parentRef !== -1) {
                (luaChildrenByRef[parentRef] = luaChildrenByRef[parentRef] || []).push(ref);
            }
            // ProximityPrompt.Parent = somePart — the distance is measured from
            // the parent, so re-parenting must be tracked the same way as
            // creation (see luaCreateVirtualInstance).
            if (_promptRegistry[ref]) _promptRegistry[ref].parentRef = parentRef;
            // GUI re-parenting (for example, songCard.Parent = scroll after
            if (guiPropsByRef[ref]) {
                if (oldParent !== undefined && guiChildrenByRef[oldParent]) {
                    guiChildrenByRef[oldParent] = guiChildrenByRef[oldParent].filter(c => c !== ref);
                }
                if (parentRef !== -1) {
                    (guiChildrenByRef[parentRef] = guiChildrenByRef[parentRef] || []).push(ref);
                }
                const selfProps = guiPropsByRef[ref];
                const isDecoration = selfProps.cls === 'UICorner' || selfProps.cls === 'UIStroke' || selfProps.cls === 'UIPadding';
                const parentEl = guiDomByRef[parentRef];
                if (isDecoration) {
                    // Instance.new("UICorner"); corner.Parent = frame —
                    if (parentEl) applyGuiDecoration(parentEl, selfProps);
                } else if (selfProps.cls === 'ScreenGui') {
                    // A ScreenGui has no DOM parent: PlayerGui is not a node, the overlay itself plays its role. A script that does
                    // Instance.new("ScreenGui") + Parent = PlayerGui (the admin panel's «ADMIN» button, any script-built UI) used to be drawn
                    // only if it also set Enabled = true by hand — in Roblox Enabled is true by default.
                    const pinfo = luaByRef[parentRef];
                    const inPlayerGui = !!(pinfo && pinfo.cls === 'PlayerGui');
                    const ov = document.getElementById('gui-overlay');
                    const cur = guiDomByRef[ref];
                    if (inPlayerGui && ov && !cur && selfProps.Enabled !== false) {
                        guiRenderNode(ref, ov);
                        ov.classList.add('active');
                    } else if (!inPlayerGui && cur) {
                        cur.remove();            // taken out of PlayerGui (Parent = nil / another container) — it is not drawn any more
                        delete guiDomByRef[ref];
                    }
                } else {
                    let el = guiDomByRef[ref];
                    if (el && parentEl) {
                        parentEl.appendChild(el); // was already in the DOM (a rare but valid repeated re-parenting) — just move the node
                    } else if (!el && parentEl) {
                        guiRenderNode(ref, parentEl); // first appearance in the DOM — together with the whole subtree (recursively)
                    } else if (el && !parentEl) {
                        el.remove(); // the new parent isn't rendered yet (or it's Parent=nil) — hide until needed
                        delete guiDomByRef[ref];
                    }
                }
                // Re-layout of the list (see
                if (oldParent !== undefined) applyUIListLayout(oldParent);
                if (parentRef !== -1) applyUIListLayout(parentRef);
            }
            if (parentRef !== -1 && luaByRef[ref] && luaByRef[ref].cls === 'WeldConstraint') luaRegisterWeld(ref);
            if (luaCharacterRef !== -1 && (parentRef === luaCharacterRef || oldParent === luaCharacterRef)) {
                const _oc = luaByRef[ref] && luaByRef[ref].cls;
                if (_oc === 'Accessory' || _oc === 'BodyColors') scheduleCharacterOutfit();
            }
            // A real, not stub, firing — ChildAdded/ChildRemoved
            if (oldParent !== undefined && oldParent !== -1 && oldParent !== parentRef) {
                fireLuaSignal(oldParent, 'ChildRemoved', [{ __instanceRef: ref }]);
            }
            if (parentRef !== -1 && parentRef !== oldParent) {
                fireLuaSignal(parentRef, 'ChildAdded', [{ __instanceRef: ref }]);
            }
            if (parentRef !== -1 && parentRef !== oldParent) luaFireDescendantAdded(ref, parentRef);
            if (parentRef !== oldParent) luaFireAncestryChanged(ref, parentRef);
            // A Tool moved into/out of the character — Equipped / Unequipped (as in Roblox; the hotbar is built on this)
            if (luaByRef[ref] && luaByRef[ref].cls === 'Tool' && luaCharacterRef !== -1) {
                if (parentRef === luaCharacterRef && oldParent !== luaCharacterRef) fireLuaSignal(ref, 'Equipped', []);
                else if (oldParent === luaCharacterRef && parentRef !== luaCharacterRef) fireLuaSignal(ref, 'Unequipped', []);
                if (parentRef === luaCharacterRef || oldParent === luaCharacterRef) scheduleCharacterTool();   // the item in hand
            }
            if (parentRef !== -1) { luaRealizeClonedParts(ref); luaStartClonedScripts(ref); }
        }
        function luaDestroyRef(ref, _inner) {
            _chunkEdit(ref);
            _vbRemove(ref);
            if (!_inner) {
                fireLuaSignal(ref, 'Destroying', []);
                luaFireAncestryChanged(ref, -1);
            }
            const _wasHeldTool = luaCharacterRef !== -1 && luaParentByRef[ref] === luaCharacterRef && luaByRef[ref] && luaByRef[ref].cls === 'Tool';
            // Destroy in Roblox removes ALL descendants too. Previously only the ref itself was cleaned: after g:Destroy() of the «Z button» model
            // (picked up from a chest) its mesh part stayed in the scene, visible and with a physics body — the item «didn't disappear».
            for (const c of (luaChildrenByRef[ref] || []).slice()) luaDestroyRef(c, true);
            if (_promptRegistry[ref]) {   // the prompt is destroyed — don't leave it in the registry (otherwise it leaks and catches PromptShown/Hidden)
                if (_promptHeldRef === String(ref) || _promptHeldRef === ref) _promptHoldEnd();
                delete _promptRegistry[ref];
                if (_activePromptRef === String(ref) || _activePromptRef === ref) { _activePromptRef = null; _activePrompt = null; }
            }
            if (playOnlyRefs.has(ref)) {
                removePhysicsBodyForRef(ref);
            } else {
                const mesh = sceneObjs[ref];
                if (mesh) mesh.visible = false;
                const body = physicsBodies[ref];
                if (body && body !== charBody && physicsWorld) { physicsWorld.removeBody(body); delete physicsBodies[ref]; }
            }
            // GUI nodes (ScreenGui/Frame/TextLabel/...) are not at all
            const guiEl = guiDomByRef[ref];
            if (guiEl) {
                if (guiEl.parentNode) guiEl.parentNode.removeChild(guiEl);
                delete guiDomByRef[ref];
                delete guiPropsByRef[ref];
            }
            const guiParentRef = luaParentByRef[ref];
            if (guiParentRef !== undefined && guiChildrenByRef[guiParentRef]) {
                guiChildrenByRef[guiParentRef] = guiChildrenByRef[guiParentRef].filter(c => c !== ref);
                applyUIListLayout(guiParentRef); // orphaned places in the list (see applyUIListLayout)
            }
            delete guiChildrenByRef[ref];
            const parentRef = luaParentByRef[ref];
            if (parentRef !== undefined && luaChildrenByRef[parentRef]) {
                luaChildrenByRef[parentRef] = luaChildrenByRef[parentRef].filter(c => c !== ref);
            }
            delete luaByRef[ref]; luaByRefVer++;
            delete luaParentByRef[ref];
            delete luaChildrenByRef[ref];
            delete virtualInstanceProps[ref];
            if (_wasHeldTool) scheduleCharacterTool();   // tool:Destroy() in hand — remove the model in hand too (there is no parent change here)
        }

        function installLuaBridge(L) {
            const { lua } = window.fengari;
            function def(name, fn) {
                lua.lua_pushcfunction(L, fn);
                lua.lua_setglobal(L, name);
            }
            def('print', function (L2) {
                const n = lua.lua_gettop(L2), parts = [];
                for (let i = 1; i <= n; i++) parts.push(luaArgToDisplay(L2, i));
                logLuaOutput('print', parts.join('\t'), luaScriptNameByCo.get(L2), null, luaScriptSideByCo.get(L2));
                return 0;
            });
            def('warn', function (L2) {
                const n = lua.lua_gettop(L2), parts = [];
                for (let i = 1; i <= n; i++) parts.push(luaArgToDisplay(L2, i));
                logLuaOutput('warn', parts.join('\t'), luaScriptNameByCo.get(L2), null, luaScriptSideByCo.get(L2));
                return 0;
            });
            def('tick', function (L2) { lua.lua_pushnumber(L2, performance.now() / 1000); return 1; });
            // __raycast(mode, ox,oy,oz, dx,dy,dz, ...filterRefs) -> ref, px,py,pz, nx,ny,nz, dist | nil
            // mode 0 = Exclude (skip descendants of filterRefs), 1 = Include (only descendants of filterRefs).
            // The ray hits all scene meshes (as in Roblox: CanCollide/Transparency don't matter), take the nearest hit.
            // __fire_signal(ref, evName): fire an instance event from Lua (Tool.Equipped/Unequipped etc.)
            // __gui_at_pos(x, y) -> "ref,ref,..." — GUI nodes under the point (client coordinates), topmost first
            def('__gui_at_pos', function (L2) {
                const ovr = _guiOverlayRect();
                const x = ovr.left + lua.lua_tonumber(L2, 1) * guiScale, y = ovr.top + lua.lua_tonumber(L2, 2) * guiScale;
                const rev = new Map();
                for (const k in guiDomByRef) rev.set(guiDomByRef[k], Number(k));
                const out = [], seen = new Set();
                for (const el of document.elementsFromPoint(x, y)) {
                    let cur = el;
                    while (cur && cur !== document.body) {
                        const r = rev.get(cur);
                        if (r !== undefined) { if (!seen.has(r)) { seen.add(r); out.push(r); } break; }
                        cur = cur.parentElement;
                    }
                }
                lua.lua_pushstring(L2, out.join(','));
                return 1;
            });
            def('__fire_signal', function (L2) {
                try { fireLuaSignal(lua.lua_tointeger(L2, 1), lua.lua_tojsstring(L2, 2), []); } catch (e) { console.warn('__fire_signal:', e); }
                return 0;
            });
            def('__raycast', function (L2) {
                try {
                    const n = lua.lua_gettop(L2);
                    const mode = lua.lua_tointeger(L2, 1);
                    const num = (i) => lua.lua_tonumber(L2, i);
                    const o = new THREE.Vector3(num(2), num(3), num(4));
                    const d = new THREE.Vector3(num(5), num(6), num(7));
                    const len = d.length();
                    if (!(len > 1e-9)) { lua.lua_pushnil(L2); return 1; }
                    d.divideScalar(len);
                    const roots = new Set();
                    for (let i = 8; i <= n; i++) roots.add(lua.lua_tointeger(L2, i));
                    const inFilter = (ref) => {
                        let cur = ref, g = 0;
                        while (cur !== undefined && cur !== -1 && g++ < 200) {
                            if (roots.has(cur)) return true;
                            cur = luaParentByRef[cur];
                        }
                        return false;
                    };
                    const targets = [];
                    for (const k in sceneObjs) { const m = sceneObjs[k]; if (m) targets.push(m); }
                    for (const m of _vbMeshes) targets.push(m);   // script-built parts (batched, see _vbFlush)
                    const rc = new THREE.Raycaster(o, d, 0, len);
                    const hits = rc.intersectObjects(targets, true);
                    for (const h of hits) {
                        let obj = h.object, ref;
                        if (h.instanceId !== undefined && obj.userData && obj.userData.vbRefs) ref = obj.userData.vbRefs[h.instanceId];
                        else while (obj) { if (obj.userData && obj.userData.ref !== undefined) { ref = obj.userData.ref; break; } obj = obj.parent; }
                        if (ref === undefined || !luaIsUnderWorkspace(ref)) continue;
                        if (mode === 1 ? !inFilter(ref) : (roots.size > 0 && inFilter(ref))) continue;
                        const nrm = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize() : d.clone().negate();
                        lua.lua_pushinteger(L2, ref);
                        lua.lua_pushnumber(L2, h.point.x); lua.lua_pushnumber(L2, h.point.y); lua.lua_pushnumber(L2, h.point.z);
                        lua.lua_pushnumber(L2, nrm.x); lua.lua_pushnumber(L2, nrm.y); lua.lua_pushnumber(L2, nrm.z);
                        lua.lua_pushnumber(L2, h.distance);
                        return 8;
                    }
                } catch (e) { console.warn('Raycast:', e); }
                lua.lua_pushnil(L2);
                return 1;
            });
            // PathfindingService: A* on a grid rasterised from the colliding static bodies (see rswGridPath)
            def('__find_path', function (L2) {
                try {
                    const num = (i) => lua.lua_tonumber(L2, i);
                    const sx = num(1), sy = num(2), sz = num(3), fx = num(4), fy = num(5), fz = num(6);
                    const radius = num(7) || 2, height = num(8) || 5;
                    if (!physicsWorld) { lua.lua_pushnil(L2); return 1; }
                    // the floor under the agent (Roblox searches on the navmesh, which sits on the floor)
                    let floorY = sy - height * 0.6;
                    const targets = [];
                    for (const k in sceneObjs) { const m = sceneObjs[k]; if (m) targets.push(m); }
                    for (const m of _vbMeshes) targets.push(m);
                    const hit = new THREE.Raycaster(new THREE.Vector3(sx, sy + 0.5, sz), new THREE.Vector3(0, -1, 0), 0, height * 3 + 10).intersectObjects(targets, true)[0];
                    if (hit) floorY = hit.point.y;
                    const boxes = [];
                    for (const b of physicsWorld.bodies) {
                        if (b === charBody || b.mass !== 0 || b.__noCollide) continue;
                        const q = b.quaternion;
                        for (let i = 0; i < b.shapes.length; i++) {
                            const sh = b.shapes[i];
                            if (sh instanceof CANNON.Box) {
                                const off = b.shapeOffsets && b.shapeOffsets[i];
                                boxes.push({ x: b.position.x + (off ? off.x : 0), y: b.position.y + (off ? off.y : 0), z: b.position.z + (off ? off.z : 0),
                                    hx: sh.halfExtents.x, hy: sh.halfExtents.y, hz: sh.halfExtents.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
                            } else if (i === 0) {
                                // trimesh/unions/cylinders: their world bounding box is a safe over-approximation
                                b.computeAABB();
                                const lo = b.aabb.lowerBound, hi = b.aabb.upperBound;
                                boxes.push({ x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2, hx: (hi.x - lo.x) / 2, hy: (hi.y - lo.y) / 2, hz: (hi.z - lo.z) / 2, qx: 0, qy: 0, qz: 0, qw: 1 });
                            }
                        }
                    }
                    const flat = rswGridPath(boxes, sx, sz, fx, fz, floorY, height, radius);
                    if (!flat) { lua.lua_pushnil(L2); return 1; }
                    lua.lua_createtable(L2, flat.length, 0);
                    for (let i = 0; i < flat.length; i++) { lua.lua_pushnumber(L2, flat[i]); lua.lua_rawseti(L2, -2, i + 1); }
                    return 1;
                } catch (e) { console.warn('FindPath:', e); }
                lua.lua_pushnil(L2);
                return 1;
            });
            def('wait', function (L2) {
                const secs = lua.lua_isnumber(L2, 1) ? lua.lua_tonumber(L2, 1) : 0.03;
                luaWaits.push({ co: L2, resumeAt: performance.now() + Math.max(0, secs) * 1000 });
                return lua.lua_yield(L2, 0);
            });
            // JSONEncode/JSONDecode — HttpService:JSONDecode(...) previously did not
            function pushJsAsLua(L2, v) {
                if (v === null || v === undefined) { lua.lua_pushnil(L2); return; }
                if (typeof v === 'number') { lua.lua_pushnumber(L2, v); return; }
                if (typeof v === 'boolean') { lua.lua_pushboolean(L2, v); return; }
                if (typeof v === 'string') { lua.lua_pushstring(L2, v); return; }
                if (Array.isArray(v)) {
                    lua.lua_createtable(L2, v.length, 0);
                    for (let i = 0; i < v.length; i++) {
                        pushJsAsLua(L2, v[i]);
                        lua.lua_rawseti(L2, -2, i + 1);
                    }
                    return;
                }
                if (typeof v === 'object') {
                    lua.lua_createtable(L2, 0, Object.keys(v).length);
                    for (const k in v) {
                        lua.lua_pushstring(L2, k);
                        pushJsAsLua(L2, v[k]);
                        lua.lua_rawset(L2, -3);
                    }
                    return;
                }
                lua.lua_pushnil(L2);
            }
            function luaToJs(L2, idx) {
                const ty = lua.lua_type(L2, idx);
                if (ty === lua.LUA_TNIL) return null;
                if (ty === lua.LUA_TBOOLEAN) return !!lua.lua_toboolean(L2, idx);
                if (ty === lua.LUA_TNUMBER) return lua.lua_tonumber(L2, idx);
                if (ty === lua.LUA_TSTRING) return lua.lua_tojsstring(L2, idx);
                if (ty === lua.LUA_TTABLE) {
                    const n = lua.lua_rawlen(L2, idx);
                    if (n > 0) {
                        const arr = [];
                        for (let i = 1; i <= n; i++) {
                            lua.lua_rawgeti(L2, idx, i);
                            arr.push(luaToJs(L2, -1));
                            lua.lua_pop(L2, 1);
                        }
                        return arr;
                    }
                    const obj = {};
                    lua.lua_pushnil(L2);
                    while (lua.lua_next(L2, idx) !== 0) {
                        const kty = lua.lua_type(L2, -2);
                        let key = null;
                        if (kty === lua.LUA_TSTRING) key = lua.lua_tojsstring(L2, -2);
                        else if (kty === lua.LUA_TNUMBER) key = String(lua.lua_tonumber(L2, -2));
                        if (key !== null) obj[key] = luaToJs(L2, -1);
                        lua.lua_pop(L2, 1);
                    }
                    return obj;
                }
                return null;
            }
            // RemoteEvent:FireServer/FireClient(...): tables (nested ones too) and Instances are passed between VMs. Previously any
            // table argument turned into nil (else args.push(null)): AdminPanel received init without data -> attempt to index a nil
            // value (local 'data'). Metatables (Vector3/CFrame) are lost — they arrive as a table of fields, like with JSONEncode.
            function luaToRemote(L2, idx, depth) {
                idx = lua.lua_absindex(L2, idx);
                const ty = lua.lua_type(L2, idx);
                if (ty === lua.LUA_TBOOLEAN) return !!lua.lua_toboolean(L2, idx);
                if (ty === lua.LUA_TNUMBER) return lua.lua_tonumber(L2, idx);
                if (ty === lua.LUA_TSTRING) return lua.lua_tojsstring(L2, idx);
                if (ty !== lua.LUA_TTABLE || depth > 8) return null;
                lua.lua_pushstring(L2, '__ref');
                lua.lua_rawget(L2, idx);
                const isInst = lua.lua_type(L2, -1) === lua.LUA_TNUMBER;
                const instRef = isInst ? lua.lua_tonumber(L2, -1) : null;
                lua.lua_pop(L2, 1);
                if (isInst) return { __instanceRef: instRef };
                const n = lua.lua_rawlen(L2, idx);
                if (n > 0) {
                    const arr = [];
                    for (let i = 1; i <= n; i++) {
                        lua.lua_rawgeti(L2, idx, i);
                        arr.push(luaToRemote(L2, -1, depth + 1));
                        lua.lua_pop(L2, 1);
                    }
                    return arr;
                }
                const obj = {};
                lua.lua_pushnil(L2);
                while (lua.lua_next(L2, idx) !== 0) {
                    const kty = lua.lua_type(L2, -2);
                    let key = null;
                    if (kty === lua.LUA_TSTRING) key = lua.lua_tojsstring(L2, -2);
                    else if (kty === lua.LUA_TNUMBER) key = String(lua.lua_tonumber(L2, -2));
                    if (key !== null) obj[key] = luaToRemote(L2, -1, depth + 1);
                    lua.lua_pop(L2, 1);
                }
                return obj;
            }
            // DataStore persistence: one localStorage entry per store
            const dsLoad = name => {
                try { return JSON.parse(localStorage.getItem('rsw_ds:' + name)) || {}; } catch (e) { return {}; }
            };
            // «Real» mode: read-only, through app.py and Open Cloud. Synchronous, because GetAsync returns a value.
            const dsUniverse = () => {
                try { return localStorage.getItem('rsw_ds_universe') || ''; } catch (e) { return ''; }
            };
            def('__ds_real', function (L2) {
                lua.lua_pushboolean(L2, dsUniverse() !== '');
                return 1;
            });
            def('__ds_get', function (L2) {
                const universe = dsUniverse();
                if (universe) {
                    let res;
                    try {
                        const x = new XMLHttpRequest();
                        x.open('GET', '/api/cloud/datastore?' + new URLSearchParams({
                            universe, store: lua.lua_tojsstring(L2, 1), key: lua.lua_tojsstring(L2, 2) }), false);
                        x.send();
                        res = JSON.parse(x.responseText);
                    } catch (e) { res = { error: _errText(e) }; }
                    if (res.ok && res.found) lua.lua_pushstring(L2, JSON.stringify({ v: res.value }));
                    else lua.lua_pushnil(L2);
                    if (res.ok) return 1;
                    lua.lua_pushstring(L2, 'DataStore: ' + res.error);
                    return 2;
                }
                const v = dsLoad(lua.lua_tojsstring(L2, 1))[lua.lua_tojsstring(L2, 2)];
                if (typeof v === 'string') lua.lua_pushstring(L2, v); else lua.lua_pushnil(L2);
                return 1;
            });
            def('__ds_set', function (L2) {
                const name = lua.lua_tojsstring(L2, 1), all = dsLoad(name), key = lua.lua_tojsstring(L2, 2);
                if (lua.lua_isnoneornil(L2, 3)) delete all[key]; else all[key] = lua.lua_tojsstring(L2, 3);
                try { localStorage.setItem('rsw_ds:' + name, JSON.stringify(all)); }
                catch (e) { emuWarn('ds:save', 'DataStore: ' + _errText(e)); }
                return 0;
            });
            def('__ds_keys', function (L2) {
                lua.lua_pushstring(L2, JSON.stringify(Object.keys(dsLoad(lua.lua_tojsstring(L2, 1)))));
                return 1;
            });
            def('__json_encode', function (L2) {
                let out = '{}';
                try { out = JSON.stringify(luaToJs(L2, 1)); } catch (e) { emuWarn('swallow:out:8554', 'out: ' + _errText(e) + ' (circular reference etc. — return a safe fallback)'); }
                lua.lua_pushstring(L2, out === undefined ? 'null' : out);
                return 1;
            });
            def('__json_decode', function (L2) {
                let val = null;
                try { val = JSON.parse(lua.lua_tojsstring(L2, 1)); } catch (e) { emuWarn('swallow:val:8560', 'val: ' + _errText(e) + ' (invalid JSON — nil, as real Roblox would have failed via error(), but here it is safer to return nil)'); }
                pushJsAsLua(L2, val);
                return 1;
            });
            // Signal:Wait()/:wait() — used on the same principle as
            def('__wait_signal', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const evName = lua.lua_tojsstring(L2, 2);
                luaSignalWaits.push({ co: L2, ref, evName });
                return lua.lua_yield(L2, 0);
            });
            // require(moduleScriptInstance) — compiles the Source of the specific
            def('__compile_module', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                // A ModuleScript cloned at runtime (a copy of StarterGui in PlayerGui, a template's Clone()) — a virtual ref
                // with a negative number: the source lives with the original from the file. Previously require(clone) failed with «not a ModuleScript
                // of this map» (that is how InventoryController broke: require(script.Parent.<Module>) in PlayerGui).
                const srcRef = luaModuleSourceByRef[ref] !== undefined ? ref : luaCloneOrigin[ref];
                const src = srcRef !== undefined ? luaModuleSourceByRef[srcRef] : undefined;
                if (src === undefined) {
                    lua.lua_pushboolean(L2, false);
                    lua.lua_pushstring(L2, 'require(): reference #' + ref + ' — not a ModuleScript of this map');
                    return 2;
                }
                const chunkname = luaModuleNameByRef[ref] || luaModuleNameByRef[srcRef] || ('Module#' + ref);
                const wrapped = 'return function(script)\n' + src + '\nend';
                let status = loadLuaChunk(L2, wrapped, chunkname);
                if (status !== lua.LUA_OK) {
                    const msg = luaErrToString(L2);
                    lua.lua_pop(L2, 1);
                    lua.lua_pushboolean(L2, false);
                    lua.lua_pushstring(L2, 'module compilation error ' + chunkname + ': ' + msg);
                    return 2;
                }
                status = lua.lua_pcall(L2, 0, 1, 0); // we fetch the function(script)...end itself as a value
                if (status !== lua.LUA_OK) {
                    const msg = luaErrToString(L2);
                    lua.lua_pop(L2, 1);
                    lua.lua_pushboolean(L2, false);
                    lua.lua_pushstring(L2, msg);
                    return 2;
                }
                lua.lua_pushboolean(L2, true);
                lua.lua_insert(L2, -2); // the stack was [function, true] -> [true, function]
                return 2;
            });
            def('__emu_warn', function (L2) {
                emuWarn('lua:' + lua.lua_tojsstring(L2, 1), lua.lua_tojsstring(L2, 2));
                return 0;
            });
            def('__cam_info', function (L2) {
                const i = luaCamInfo();
                lua.lua_pushnumber(L2, i.w / guiScale); lua.lua_pushnumber(L2, i.h / guiScale); lua.lua_pushnumber(L2, i.fov);
                return 3;
            });
            def('__cam_project', function (L2) {
                const r = luaCamProject(lua.lua_tonumber(L2, 1), lua.lua_tonumber(L2, 2), lua.lua_tonumber(L2, 3));
                lua.lua_pushnumber(L2, r.x / guiScale); lua.lua_pushnumber(L2, r.y / guiScale); lua.lua_pushnumber(L2, r.depth);
                lua.lua_pushboolean(L2, r.on ? 1 : 0);
                return 4;
            });
            def('__cam_ray', function (L2) {
                const r = luaCamRay(lua.lua_tonumber(L2, 1) * guiScale, lua.lua_tonumber(L2, 2) * guiScale);
                for (const v of [r.o.x, r.o.y, r.o.z, r.d.x, r.d.y, r.d.z]) lua.lua_pushnumber(L2, v);
                return 6;
            });
            def('__teleport_place', function (L2) {
                lua.lua_pushboolean(L2, luaTeleportToPlace(lua.lua_tonumber(L2, 1)) ? 1 : 0);
                return 1;
            });
            def('__npc_move_to', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                if (lua.lua_isnumber(L2, 2)) luaNpcMoveTo(ref, lua.lua_tonumber(L2, 2), lua.lua_tonumber(L2, 3), lua.lua_tonumber(L2, 4));
                else delete _npcMoves[ref];
                return 0;
            });
            // properties of a script-created ParticleEmitter (JSON) -> the particle system (see __pe_note in the Lua prelude)
            def('__pe_define', function (L2) {
                try { psLuaDefine(lua.lua_tonumber(L2, 1), JSON.parse(lua.lua_tojsstring(L2, 2))); } catch (e) { console.error('__pe_define:', e); }
                return 0;
            });
            def('__particle_emit', function (L2) {
                try { psEmit(lua.lua_tonumber(L2, 1), Math.max(0, Math.min(500, lua.lua_tonumber(L2, 2) || 1))); } catch (e) { console.error('Emit:', e); }
                return 0;
            });
            def('__get_parent', function (L2) {
                const ref = luaParentByRef[lua.lua_tonumber(L2, 1)];
                lua.lua_pushnumber(L2, ref === undefined ? -1 : ref);
                return 1;
            });
            def('__get_name', function (L2) {
                const nref = lua.lua_tonumber(L2, 1);
                const inst = luaByRef[nref];
                // player.Name / tostring(player) of the local player — the Roblox account nickname (if logged in), as in real Roblox
                if (inst && nref === luaPlayerRef && playerAccount && playerAccount.name) {
                    lua.lua_pushstring(L2, playerAccount.name);
                    return 1;
                }
                lua.lua_pushstring(L2, inst ? String(inst.name) : ('ref' + nref));
                return 1;
            });
            def('__get_class', function (L2) {
                const inst = luaByRef[lua.lua_tonumber(L2, 1)];
                lua.lua_pushstring(L2, inst ? inst.cls : 'Instance');
                return 1;
            });
            def('__get_position', function (L2) {
                const p = luaPositionOfRef(lua.lua_tonumber(L2, 1));
                lua.lua_pushnumber(L2, p.x); lua.lua_pushnumber(L2, p.y); lua.lua_pushnumber(L2, p.z);
                return 3;
            });
            def('__refprop_get', function (L2) {   // -> ref | -1 (nil) | nothing (the property isn't set)
                const rp = luaRefProps[lua.lua_tonumber(L2, 1)];
                const key = lua.lua_tojsstring(L2, 2);
                if (!rp || !(key in rp)) return 0;
                lua.lua_pushnumber(L2, rp[key]);
                return 1;
            });
            def('__refprop_set', function (L2) {   // ref of a part/attachment or -1
                const ref = lua.lua_tonumber(L2, 1);
                (luaRefProps[ref] = luaRefProps[ref] || {})[lua.lua_tojsstring(L2, 2)] = lua.lua_tonumber(L2, 3);
                luaRegisterWeld(ref); // A WeldConstraint with both Part0/Part1 — the part starts following Part0
                return 0;
            });
            def('__att_get', function (L2) {      // Attachment.CFrame -> 12 numbers (or nothing)
                const a = luaAttCF[lua.lua_tonumber(L2, 1)];
                if (!a) return 0;
                for (let i = 0; i < 12; i++) lua.lua_pushnumber(L2, a[i]);
                return 12;
            });
            def('__att_set', function (L2) {      // Attachment.Position = Vector3
                const ref = lua.lua_tonumber(L2, 1);
                const a = luaAttCF[ref] || (luaAttCF[ref] = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
                a[0] = lua.lua_tonumber(L2, 2); a[1] = lua.lua_tonumber(L2, 3); a[2] = lua.lua_tonumber(L2, 4);
                return 0;
            });
            def('__att_set_cf', function (L2) {   // Attachment.CFrame = CFrame (12 components)
                const ref = lua.lua_tonumber(L2, 1);
                const a = [];
                for (let i = 0; i < 12; i++) a.push(lua.lua_tonumber(L2, 2 + i));
                luaAttCF[ref] = a;
                return 0;
            });
            def('__set_size', function (L2) {
                luaSetPartSize(lua.lua_tonumber(L2, 1), lua.lua_tonumber(L2, 2), lua.lua_tonumber(L2, 3), lua.lua_tonumber(L2, 4));
                return 0;
            });
            def('__get_size', function (L2) {
                const p = luaSizeOfRef(lua.lua_tonumber(L2, 1));
                lua.lua_pushnumber(L2, p.x); lua.lua_pushnumber(L2, p.y); lua.lua_pushnumber(L2, p.z);
                return 3;
            });
            // GUI objects (ScreenGui/Frame/...) store Position/Size as
            def('__is_gui_ref', function (L2) {
                lua.lua_pushboolean(L2, !!guiPropsByRef[lua.lua_tonumber(L2, 1)]);
                return 1;
            });
            def('__get_gui_position', function (L2) {
                const p = (guiPropsByRef[lua.lua_tonumber(L2, 1)] || {}).Position || {};
                const x = p.x || {}, y = p.y || {};
                lua.lua_pushnumber(L2, x.scale || 0); lua.lua_pushnumber(L2, x.offset || 0);
                lua.lua_pushnumber(L2, y.scale || 0); lua.lua_pushnumber(L2, y.offset || 0);
                return 4;
            });
            def('__get_gui_size', function (L2) {
                const p = (guiPropsByRef[lua.lua_tonumber(L2, 1)] || {}).Size || {};
                const x = p.x || {}, y = p.y || {};
                lua.lua_pushnumber(L2, x.scale || 0); lua.lua_pushnumber(L2, x.offset || 0);
                lua.lua_pushnumber(L2, y.scale || 0); lua.lua_pushnumber(L2, y.offset || 0);
                return 4;
            });
            // CFrame wasn't read by the bridge at all before — .CFrame fell into
            def('__get_cframe_vecs', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const mesh = sceneObjs[ref];
                let look = { x: 0, y: 0, z: -1 }, right = { x: 1, y: 0, z: 0 }, up = { x: 0, y: 1, z: 0 };
                if (mesh) {
                    const q = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
                    mesh.matrix.decompose(pos, q, sc);
                    look = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
                    right = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
                    up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
                }
                lua.lua_pushnumber(L2, look.x); lua.lua_pushnumber(L2, look.y); lua.lua_pushnumber(L2, look.z);
                lua.lua_pushnumber(L2, right.x); lua.lua_pushnumber(L2, right.y); lua.lua_pushnumber(L2, right.z);
                lua.lua_pushnumber(L2, up.x); lua.lua_pushnumber(L2, up.y); lua.lua_pushnumber(L2, up.z);
                return 9;
            });
            // ---- shared Attributes and Tags (for the server and client VMs) ----
            const _pushJsVal = (L2, v) => {
                if (v === null || v === undefined) lua.lua_pushnil(L2);
                else if (typeof v === 'number') lua.lua_pushnumber(L2, v);
                else if (typeof v === 'boolean') lua.lua_pushboolean(L2, v);
                else lua.lua_pushstring(L2, String(v));
            };
            def('__attr_set', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), name = lua.lua_tojsstring(L2, 2);
                const ty = lua.lua_type(L2, 3);
                let v = null;
                if (ty === lua.LUA_TNUMBER) v = lua.lua_tonumber(L2, 3);
                else if (ty === lua.LUA_TBOOLEAN) v = !!lua.lua_toboolean(L2, 3);
                else if (ty === lua.LUA_TSTRING) v = lua.lua_tojsstring(L2, 3);
                const bag = (luaAttrs[ref] = luaAttrs[ref] || {});
                const old = bag[name];
                if (v === null) delete bag[name]; else bag[name] = v;
                if (old !== v && !(old === undefined && v === null)) fireLuaSignal(ref, '__attr_' + name, []);
                return 0;
            });
            // Teams and collision groups (the Lua sides: Team.TeamColor, Player.Team, PhysicsService)
            def('__load_character', function (L2) {
                // Player:LoadCharacter() — asynchronous, as in Roblox (a script calls it via task.spawn and keeps working)
                setTimeout(() => luaRespawnCharacter(), 0);
                return 0;
            });
            def('__team_color', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                let ti = luaTeamInfo[ref];
                if (!ti && ref === luaPlayerRef && luaPlayerTeam !== -1) ti = luaTeamInfo[luaPlayerTeam];
                _pushJsVal(L2, ti && typeof ti.color === 'number' ? ti.color : null);
                return 1;
            });
            def('__team_auto', function (L2) {
                const ti = luaTeamInfo[lua.lua_tonumber(L2, 1)];
                lua.lua_pushboolean(L2, ti ? ti.auto : true);
                return 1;
            });
            def('__player_team', function (L2) {
                lua.lua_pushnumber(L2, lua.lua_tonumber(L2, 1) === luaPlayerRef ? luaPlayerTeam : -1);
                return 1;
            });
            def('__phys_register', function (L2) {
                const name = lua.lua_tojsstring(L2, 1);
                if (name && name !== 'Default' && !luaCollGroups[name] && luaNextGroupBit < 0x40000000) {
                    luaCollGroups[name] = { bit: luaNextGroupBit };
                    luaNextGroupBit *= 2;
                    luaRefreshAllGroupMasks();
                }
                return 0;
            });
            def('__phys_unregister', function (L2) {
                const name = lua.lua_tojsstring(L2, 1);
                if (luaCollGroups[name]) {
                    for (const b of Object.values(physicsBodies)) if (b.__rbxGroup === name) b.__rbxGroup = 'Default';
                    if (charBody && charBody.__rbxGroup === name) charBody.__rbxGroup = 'Default';
                    delete luaCollGroups[name];
                    for (const k of Object.keys(luaGroupCollide)) if (k.split('\u0000').indexOf(name) >= 0) delete luaGroupCollide[k];
                    luaRefreshAllGroupMasks();
                }
                return 0;
            });
            def('__phys_is_registered', function (L2) {
                const name = lua.lua_tojsstring(L2, 1);
                lua.lua_pushboolean(L2, name === 'Default' || !!luaCollGroups[name]);
                return 1;
            });
            def('__phys_set_collidable', function (L2) {
                const a = lua.lua_tojsstring(L2, 1), b = lua.lua_tojsstring(L2, 2), v = !!lua.lua_toboolean(L2, 3);
                luaGroupCollide[a < b ? a + '\u0000' + b : b + '\u0000' + a] = v;
                luaRefreshAllGroupMasks();
                return 0;
            });
            def('__phys_get_collidable', function (L2) {
                lua.lua_pushboolean(L2, luaGroupsCollide(lua.lua_tojsstring(L2, 1), lua.lua_tojsstring(L2, 2)));
                return 1;
            });
            def('__attr_get', function (L2) {
                const bag = luaAttrs[lua.lua_tonumber(L2, 1)];
                _pushJsVal(L2, bag ? bag[lua.lua_tojsstring(L2, 2)] : null);
                return 1;
            });
            def('__attr_all', function (L2) {
                const bag = luaAttrs[lua.lua_tonumber(L2, 1)] || {};
                lua.lua_createtable(L2, 0, 0);
                for (const k of Object.keys(bag)) { _pushJsVal(L2, bag[k]); lua.lua_setfield(L2, -2, k); }
                return 1;
            });
            def('__tag_add', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), tag = lua.lua_tojsstring(L2, 2);
                const set = (luaTags[ref] = luaTags[ref] || new Set());
                const isNew = !set.has(tag);
                set.add(tag);
                lua.lua_pushboolean(L2, isNew);
                return 1;
            });
            def('__tag_remove', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), tag = lua.lua_tojsstring(L2, 2);
                const set = luaTags[ref];
                lua.lua_pushboolean(L2, !!(set && set.delete(tag)));
                return 1;
            });
            def('__tag_has', function (L2) {
                const set = luaTags[lua.lua_tonumber(L2, 1)];
                lua.lua_pushboolean(L2, !!(set && set.has(lua.lua_tojsstring(L2, 2))));
                return 1;
            });
            def('__tag_list', function (L2) {
                const set = luaTags[lua.lua_tonumber(L2, 1)];
                lua.lua_createtable(L2, 0, 0);
                let i = 1;
                if (set) for (const t of set) { lua.lua_pushstring(L2, t); lua.lua_rawseti(L2, -2, i++); }
                return 1;
            });
            def('__tag_tagged', function (L2) {
                const tag = lua.lua_tojsstring(L2, 1);
                lua.lua_createtable(L2, 0, 0);
                let i = 1;
                for (const k of Object.keys(luaTags)) {
                    if (luaTags[k].has(tag)) { lua.lua_pushnumber(L2, Number(k)); lua.lua_rawseti(L2, -2, i++); }
                }
                return 1;
            });
            const _pushMatrix = (L2, M) => {
                const e = M.elements;
                const vals = [e[12], e[13], e[14], e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]];
                for (const v of vals) lua.lua_pushnumber(L2, v);
                return 12;
            };
            const _readMatrix = (L2, first) => {
                const n = (i) => lua.lua_tonumber(L2, first + i);
                return new THREE.Matrix4().set(
                    n(3), n(4), n(5), n(0),
                    n(6), n(7), n(8), n(1),
                    n(9), n(10), n(11), n(2),
                    0, 0, 0, 1);
            };
            // Motor6D/Weld: C0/C1. The property didn't exist before — the «Z button» script (joint.C0 * CFrame.new(...)) failed with
            // «attempt to index a nil value». CFrame.identity by default; a write moves the Part1 part in hand (see _heldJointPose).
            def('__joint_get', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), key = lua.lua_tojsstring(L2, 2);
                const rec = luaJointC[ref];
                return _pushMatrix(L2, (rec && rec[key]) || new THREE.Matrix4());
            });
            def('__joint_set', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), key = lua.lua_tojsstring(L2, 2);
                const rec = luaJointC[ref] = luaJointC[ref] || {};
                rec[key] = _readMatrix(L2, 3);
                _heldJointPose(ref);
                return 0;
            });
            def('__get_cframe', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const M = (luaIsPartRef(ref) && !luaIsCharRef(ref)) ? luaPartMatrix(ref) : luaGetPivotMatrix(ref);
                return _pushMatrix(L2, M);
            });
            def('__get_bbox', function (L2) {
                const b = luaBoundingBox(lua.lua_tonumber(L2, 1));
                for (const v of [b.cx, b.cy, b.cz, b.sx, b.sy, b.sz].concat(b.rot)) lua.lua_pushnumber(L2, v);
                return 15;
            });
            let _overlapPartCls = null, _overlapParts = null;
            def('__overlap', function (L2) {
                // (mode 0=Exclude/1=Include, maxParts, skipRef, cx,cy,cz, hx,hy,hz, filter refs...) -> "ref,ref,..."
                try {
                    const n = lua.lua_gettop(L2), num = (i) => lua.lua_tonumber(L2, i);
                    const mode = lua.lua_tointeger(L2, 1), maxParts = lua.lua_tointeger(L2, 2), skip = lua.lua_tointeger(L2, 3);
                    const cx = num(4), cy = num(5), cz = num(6), hx = num(7), hy = num(8), hz = num(9);
                    const roots = new Set();
                    const rx = num(10), ry = num(11), rz = num(12), ux = num(13), uy = num(14), uz = num(15), lx = num(16), ly = num(17), lz = num(18);
                    // the bounding world AABB of the rotated box — for quick rejection
                    const wx = Math.abs(rx) * hx + Math.abs(ux) * hy + Math.abs(lx) * hz;
                    const wy = Math.abs(ry) * hx + Math.abs(uy) * hy + Math.abs(ly) * hz;
                    const wz = Math.abs(rz) * hx + Math.abs(uz) * hy + Math.abs(lz) * hz;
                    for (let i = 19; i <= n; i++) roots.add(lua.lua_tointeger(L2, i));
                    const inFilter = (ref) => {
                        let cur = ref, g = 0;
                        while (cur !== undefined && cur !== -1 && g++ < 200) { if (roots.has(cur)) return true; cur = luaParentByRef[cur]; }
                        return false;
                    };
                    const out = [], c = new THREE.Vector3();
                    const PARTCLS = _overlapPartCls || (_overlapPartCls = new Set(['Part', 'MeshPart', 'WedgePart', 'CornerWedgePart', 'SpawnLocation',
                        'TrussPart', 'UnionOperation', 'NegateOperation', 'Seat', 'VehicleSeat', 'SpherePart', 'BallPart', 'CylinderPart']));
                    // cache the list of part refs until the number of objects in luaByRef changes (clones/deletions change it)
                    if (!_overlapParts || _overlapParts.n !== luaByRefVer) {
                        _overlapParts = { n: luaByRefVer, refs: Object.keys(luaByRef).filter(k => luaByRef[k] && PARTCLS.has(luaByRef[k].cls)).map(k => parseInt(k, 10)) };
                    }
                    for (const ref of _overlapParts.refs) {
                        if (ref === skip) continue;
                        const pp = luaPositionOfRef(ref);
                        if (!pp) continue;
                        // take the size from the cache; the heavy luaSizeOfRef (mesh geometry) — only for parts near the query
                        let sz = loadedObjSize[ref];
                        if (!sz) {
                            if (Math.abs(pp.x - cx) > wx + 100 || Math.abs(pp.y - cy) > wy + 100 || Math.abs(pp.z - cz) > wz + 100) continue;
                            sz = luaSizeOfRef(ref);
                        }
                        const rad = Math.hypot(sz.x, sz.y, sz.z) / 2;
                        if (Math.abs(pp.x - cx) > wx + rad || Math.abs(pp.y - cy) > wy + rad || Math.abs(pp.z - cz) > wz + rad) continue;
                        if (!luaIsUnderWorkspace(ref)) continue;
                        const M = luaPartMatrix(ref);
                        let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
                        for (let i = 0; i < 8; i++) {
                            c.set((i & 1 ? 0.5 : -0.5) * sz.x, (i & 2 ? 0.5 : -0.5) * sz.y, (i & 4 ? 0.5 : -0.5) * sz.z).applyMatrix4(M);
                            if (c.x < mnx) mnx = c.x; if (c.x > mxx) mxx = c.x;
                            if (c.y < mny) mny = c.y; if (c.y > mxy) mxy = c.y;
                            if (c.z < mnz) mnz = c.z; if (c.z > mxz) mxz = c.z;
                        }
                        if (mxx < cx - wx || mnx > cx + wx || mxy < cy - wy || mny > cy + wy || mxz < cz - wz || mnz > cz + wz) continue;
                        // axis by axis along the box's own basis: convert the part's corners into its local coordinates
                        let lmn = [Infinity, Infinity, Infinity], lmx = [-Infinity, -Infinity, -Infinity];
                        for (let i = 0; i < 8; i++) {
                            c.set((i & 1 ? 0.5 : -0.5) * sz.x, (i & 2 ? 0.5 : -0.5) * sz.y, (i & 4 ? 0.5 : -0.5) * sz.z).applyMatrix4(M);
                            const dx = c.x - cx, dy = c.y - cy, dz = c.z - cz;
                            const q0 = dx * rx + dy * ry + dz * rz, q1 = dx * ux + dy * uy + dz * uz, q2 = dx * lx + dy * ly + dz * lz;
                            if (q0 < lmn[0]) lmn[0] = q0; if (q0 > lmx[0]) lmx[0] = q0;
                            if (q1 < lmn[1]) lmn[1] = q1; if (q1 > lmx[1]) lmx[1] = q1;
                            if (q2 < lmn[2]) lmn[2] = q2; if (q2 > lmx[2]) lmx[2] = q2;
                        }
                        if (lmx[0] < -hx || lmn[0] > hx || lmx[1] < -hy || lmn[1] > hy || lmx[2] < -hz || lmn[2] > hz) continue;
                        if (mode === 1 ? !inFilter(ref) : (roots.size > 0 && inFilter(ref))) continue;
                        out.push(ref);
                        if (maxParts > 0 && out.length >= maxParts) break;
                    }
                    lua.lua_pushstring(L2, out.join(','));
                } catch (e) { console.warn('Overlap:', e); lua.lua_pushstring(L2, ''); }
                return 1;
            });
            def('__focused_textbox', function (L2) {
                lua.lua_pushnumber(L2, _focusedTextBoxRef);
                return 1;
            });
            def('__is_key_down', function (L2) {
                lua.lua_pushboolean(L2, luaKeyIsDown(lua.lua_tojsstring(L2, 1)) ? 1 : 0);
                return 1;
            });
            def('__keys_down', function (L2) {
                const names = Object.keys(luaKeySrc).filter(luaKeyIsDown);
                lua.lua_pushstring(L2, names.join(','));
                return 1;
            });
            def('__get_move_dir', function (L2) {
                lua.lua_pushnumber(L2, luaMoveDir.x);
                lua.lua_pushnumber(L2, 0);
                lua.lua_pushnumber(L2, luaMoveDir.z);
                return 3;
            });
            // UserInputService.TouchEnabled etc.: the on-screen joystick exists on
            // touch devices, WASD — on devices with a keyboard.
            def('__core_gui', function (L2) {
                const nm = lua.lua_tojsstring(L2, 1), en = !!lua.lua_toboolean(L2, 2);
                _coreGuiOff[nm] = !en; if (nm === 'All') _coreGuiOff.Backpack = !en;
                return 0;
            });
            def('__prompt_input', function (L2) {
                window.__promptInput(lua.lua_tonumber(L2, 1), !!lua.lua_toboolean(L2, 2));
                return 0;
            });
            def('__is_touch', function (L2) {
                const touch = (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
                lua.lua_pushboolean(L2, touch ? 1 : 0);
                return 1;
            });
            def('__get_pivot', function (L2) {
                return _pushMatrix(L2, luaGetPivotMatrix(lua.lua_tonumber(L2, 1)));
            });
            def('__set_cframe', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const M = _readMatrix(L2, 2);
                if (luaIsCameraRef(ref)) {
                    const e = M.elements;
                    applyCFrameValue(ref, e[12], e[13], e[14], -e[8], -e[9], -e[10]);
                    fireLuaSignal(ref, '__prop_CFrame', []);
                } else {
                    luaSetCFrameMatrix(ref, M);
                }
                return 0;
            });
            def('__set_world_pivot', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                if (!luaIsPartRef(ref)) _modelPivots[ref] = _readMatrix(L2, 2);   // for a Model — only the pivot, parts stay in place
                return 0;
            });
            def('__set_pivot', function (L2) {
                luaSetPivotMatrix(lua.lua_tonumber(L2, 1), _readMatrix(L2, 2));
                return 0;
            });
            // __set_velocity(ref, kind[0=linear,1=angular], x, y, z)
            def('__set_velocity', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), kind = lua.lua_tonumber(L2, 2);
                const x = lua.lua_tonumber(L2, 3), y = lua.lua_tonumber(L2, 4), z = lua.lua_tonumber(L2, 5);
                const body = physicsBodies[ref];
                if (!body) return 0;
                if (ref === luaHumanoidRootPartRef) {
                    if (kind === 0) {
                        body.velocity.y = y;
                        charPushX = x; charPushZ = z; charPushT = 0.4; // the horizontal push decays
                        body.wakeUp();
                    }
                    return 0;
                }
                if (kind === 0) body.velocity.set(x, y, z); else body.angularVelocity.set(x, y, z);
                if (body.type === CANNON.Body.DYNAMIC && body.wakeUp) body.wakeUp();
                return 0;
            });
            def('__get_velocity', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), kind = lua.lua_tonumber(L2, 2);
                const body = physicsBodies[ref];
                const v = body ? (kind === 0 ? body.velocity : body.angularVelocity) : { x: 0, y: 0, z: 0 };
                lua.lua_pushnumber(L2, v.x); lua.lua_pushnumber(L2, v.y); lua.lua_pushnumber(L2, v.z);
                return 3;
            });
            def('__set_position', function (L2) {
                luaSetPositionOfRef(lua.lua_tonumber(L2, 1), lua.lua_tonumber(L2, 2), lua.lua_tonumber(L2, 3), lua.lua_tonumber(L2, 4));
                return 0;
            });
            // AbsolutePosition/AbsoluteSize — we measure the real rendered
            def('__get_gui_rect', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const el = guiDomByRef[ref];
                let x = 0, y = 0, w = 0, h = 0;
                if (el) {
                    const r = el.getBoundingClientRect();
                    [x, y] = _clientToGui(r.left, r.top); w = r.width / guiScale; h = r.height / guiScale;
                }
                lua.lua_pushnumber(L2, x); lua.lua_pushnumber(L2, y);
                lua.lua_pushnumber(L2, w); lua.lua_pushnumber(L2, h);
                return 4;
            });
            // AbsoluteContentSize — a property of UIListLayout/UIGridLayout, not
            def('__get_gui_content_size', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const parentRef = luaParentByRef[ref];
                const el = guiDomByRef[parentRef];
                lua.lua_pushnumber(L2, el ? el.scrollWidth : 0);
                lua.lua_pushnumber(L2, el ? el.scrollHeight : 0);
                return 2;
            });
            // PlayerModule:GetControls():Disable()/:Enable() (see
            def('__set_controls_enabled', function (L2) {
                luaControlsDisabled = !lua.lua_toboolean(L2, 1);
                // This lock used to really disable walking/turning
                _updateTouchControlsVisibility();
                return 0;
            });
            def('__get_character_ref', function (L2) {
                lua.lua_pushnumber(L2, luaCharacterRef);
                return 1;
            });
            def('__find_first_child', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const name = lua.lua_tojsstring(L2, 2);
                let found = -1;
                for (const c of (luaChildrenByRef[ref] || [])) {
                    if (luaByRef[c] && luaByRef[c].name === name) { found = c; break; }
                }
                lua.lua_pushnumber(L2, found);
                return 1;
            });
            def('__child_count', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                lua.lua_pushnumber(L2, (luaChildrenByRef[ref] || []).length);
                return 1;
            });
            def('__child_at', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const i = lua.lua_tonumber(L2, 2);
                const kids = luaChildrenByRef[ref] || [];
                lua.lua_pushnumber(L2, kids[i] !== undefined ? kids[i] : -1);
                return 1;
            });
            def('__destroy', function (L2) { luaDestroyRef(lua.lua_tonumber(L2, 1)); return 0; });
            def('__sound_control', function (L2) {
                luaSoundControl(lua.lua_tonumber(L2, 1), lua.lua_tojsstring(L2, 2));
                return 0;
            });
            def('__get_color', function (L2) {   // part.Color -> r, g, b (0..1) or nothing
                const m = sceneObjs[lua.lua_tonumber(L2, 1)];
                if (!m || !m.material) return 0;
                const mat = Array.isArray(m.material) ? (m.material.find(x => x && !x.map) || m.material[0]) : m.material;
                if (!mat || !mat.color) return 0;
                lua.lua_pushnumber(L2, mat.color.r); lua.lua_pushnumber(L2, mat.color.g); lua.lua_pushnumber(L2, mat.color.b);
                return 3;
            });
            def('__get_prop', function (L2) {
                const v = luaGetGenericProp(lua.lua_tonumber(L2, 1), lua.lua_tojsstring(L2, 2));
                if (v === null || v === undefined) lua.lua_pushnil(L2);
                else if (typeof v === 'number') lua.lua_pushnumber(L2, v);
                else if (typeof v === 'boolean') lua.lua_pushboolean(L2, v);
                else lua.lua_pushstring(L2, String(v));
                return 1;
            });
            // Composite Roblox types (UDim2 for Position/Size, Color3 for
            function luaTableToJsPropValue(L2, idx) {
                const field = (parentKey, childKey) => {
                    lua.lua_getfield(L2, idx, parentKey);
                    lua.lua_getfield(L2, -1, childKey);
                    const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0;
                    lua.lua_pop(L2, 2); // childKey value + parentKey table
                    return v;
                };
                lua.lua_getfield(L2, idx, 'X');
                const isUDim2 = lua.lua_type(L2, -1) === lua.LUA_TTABLE;
                lua.lua_pop(L2, 1);
                if (isUDim2) {
                    return {
                        x: { scale: field('X', 'Scale'), offset: field('X', 'Offset') },
                        y: { scale: field('Y', 'Scale'), offset: field('Y', 'Offset') },
                    };
                }
                lua.lua_getfield(L2, idx, 'R');
                const isColor3 = lua.lua_isnumber(L2, -1);
                const r = isColor3 ? lua.lua_tonumber(L2, -1) : 0;
                lua.lua_pop(L2, 1);
                if (isColor3) {
                    lua.lua_getfield(L2, idx, 'G'); const g = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1);
                    lua.lua_getfield(L2, idx, 'B'); const b = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1);
                    return { r, g, b };
                }
                // Vector2 (AnchorPoint etc.) — flat numeric X/Y, without
                lua.lua_getfield(L2, idx, 'X');
                const isVector2 = lua.lua_isnumber(L2, -1);
                const vx = isVector2 ? lua.lua_tonumber(L2, -1) : 0;
                lua.lua_pop(L2, 1);
                if (isVector2) {
                    lua.lua_getfield(L2, idx, 'Y'); const vy = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1);
                    return { x: vx, y: vy };
                }
                // UDim (flat {Scale, Offset}, without nested X/Y) —
                lua.lua_getfield(L2, idx, 'Scale');
                const isUDim = lua.lua_isnumber(L2, -1);
                const uScale = isUDim ? lua.lua_tonumber(L2, -1) : 0;
                lua.lua_pop(L2, 1);
                if (isUDim) {
                    lua.lua_getfield(L2, idx, 'Offset'); const uOffset = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1);
                    return { scale: uScale, offset: uOffset };
                }
                return null;
            }
            def('__set_prop', function (L2) {
                const ref = lua.lua_tonumber(L2, 1), name = lua.lua_tojsstring(L2, 2);
                // part.CFrame = CFrame.new(...) — previously nothing at all
                if (name === 'CameraType') {
                    let enumName = null;
                    if (lua.lua_type(L2, 3) === lua.LUA_TTABLE) {
                        lua.lua_getfield(L2, 3, 'Name');
                        if (lua.lua_isstring(L2, -1)) enumName = lua.lua_tojsstring(L2, -1);
                        lua.lua_pop(L2, 1);
                    } else if (lua.lua_type(L2, 3) === lua.LUA_TSTRING) {
                        enumName = lua.lua_tojsstring(L2, 3);
                    }
                    if (luaByRef[ref] && luaByRef[ref].cls === 'Camera') {
                        const wasScriptable = cameraIsScriptable;
                        cameraIsScriptable = (enumName === 'Scriptable');
                        logLuaOutput('info', 'Camera: CameraType -> ' + enumName + ' (ref ' + ref + ')');
                        // Scriptable -> Custom (for example MenuCamera.lua when
                        // returning to the song menu): previously followCharacterCamera
                        // set target to charBody.position on the very NEXT frame —
                        // from the player's point of view the camera,
                        // which had been standing all that time somewhere at the song's 'camera'
                        // object, "teleported" back to the character in
                        // one frame. We ease it over smoothly instead of a jump.
                        if (wasScriptable && !cameraIsScriptable) _camReturnToCharT = 0;
                    }
                    luaSetGenericProp(ref, name, enumName);
                    fireLuaSignal(ref, '__prop_' + name, []);
                    return 0;
                }
                if (name === 'FieldOfView' && lua.lua_type(L2, 3) === lua.LUA_TNUMBER && luaIsCameraRef(ref)) {
                    camera.fov = Math.max(1, Math.min(120, lua.lua_tonumber(L2, 3)));
                    camera.updateProjectionMatrix();
                    fireLuaSignal(ref, '__prop_FieldOfView', []);
                    return 0;
                }
                if (name === 'CFrame' && lua.lua_type(L2, 3) === lua.LUA_TTABLE) {
                    lua.lua_getfield(L2, 3, 'Position');
                    if (lua.lua_type(L2, -1) === lua.LUA_TTABLE) {
                        const gx = (f) => { lua.lua_getfield(L2, -1, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                        const x = gx('X'), y = gx('Y'), z = gx('Z');
                        lua.lua_pop(L2, 1);
                        // Camera — a special case:
                        lua.lua_getfield(L2, 3, 'lookVector');
                        let lx = 0, ly = 0, lz = -1;
                        if (lua.lua_type(L2, -1) === lua.LUA_TTABLE) {
                            const gl = (f) => { lua.lua_getfield(L2, -1, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                            lx = gl('X'); ly = gl('Y'); lz = gl('Z');
                        }
                        lua.lua_pop(L2, 1);
                        applyCFrameValue(ref, x, y, z, lx, ly, lz);
                        fireLuaSignal(ref, '__prop_' + name, []);
                        return 0;
                    }
                    lua.lua_pop(L2, 1);
                }
                const ty = lua.lua_type(L2, 3);
                let value = null;
                if (ty === lua.LUA_TNUMBER) value = lua.lua_tonumber(L2, 3);
                else if (ty === lua.LUA_TBOOLEAN) value = !!lua.lua_toboolean(L2, 3);
                else if (ty === lua.LUA_TSTRING) value = lua.lua_tojsstring(L2, 3);
                else if (ty === lua.LUA_TTABLE) {
                    // EnumItem (prompt.Style = Enum.ProximityPromptStyle.Custom) -> name; an instance (gui.Adornee = part) -> ref.
                    // Previously both turned into null: Style was ignored, a BillboardGui's Adornee was lost.
                    // rawget — so as not to trigger the instance's __index (it writes «not a property» to Output).
                    const raw = (key) => { lua.lua_pushstring(L2, key); lua.lua_rawget(L2, 3); };
                    raw('EnumType');
                    const isEnum = lua.lua_isstring(L2, -1);
                    lua.lua_pop(L2, 1);
                    if (isEnum) {
                        raw('Name');
                        if (lua.lua_isstring(L2, -1)) value = lua.lua_tojsstring(L2, -1);
                        lua.lua_pop(L2, 1);
                    } else {
                        raw('__ref');
                        const isInst = lua.lua_isnumber(L2, -1);
                        const iref = isInst ? lua.lua_tonumber(L2, -1) : null;
                        lua.lua_pop(L2, 1);
                        if (isInst) value = (name === 'Adornee') ? iref : null;
                        else value = luaTableToJsPropValue(L2, 3);
                    }
                }
                luaSetGenericProp(ref, name, value);
                // GetPropertyChangedSignal(name) — fire AFTER applying
                fireLuaSignal(ref, '__prop_' + name, []);
                // NumberValue/IntValue/... .Changed(newValue)
                if (name === 'Value') fireLuaSignal(ref, 'Changed', [value]);
                return 0;
            });
            def('__workspace_ref', function (L2) { lua.lua_pushnumber(L2, luaWorkspaceRef()); return 1; });
            // __tween_register(completedKey, ref, propName, targetValue, duration)
            def('__tween_register', function (L2) {
                const completedKey = lua.lua_tonumber(L2, 1);
                const ref = lua.lua_tonumber(L2, 2);
                const propName = lua.lua_tojsstring(L2, 3);
                const duration = lua.lua_tonumber(L2, 5) || 0;
                // TweenInfo: easing style/direction, DelayTime, RepeatCount (-1 = infinite), Reverses
                const tinfo = {
                    style: lua.lua_isstring(L2, 6) ? lua.lua_tojsstring(L2, 6) : '',
                    dir: lua.lua_isstring(L2, 7) ? lua.lua_tojsstring(L2, 7) : '',
                    delay: lua.lua_isnumber(L2, 8) ? lua.lua_tonumber(L2, 8) : 0,
                    repeat: lua.lua_isnumber(L2, 9) ? lua.lua_tonumber(L2, 9) : 0,
                    reverses: !!lua.lua_toboolean(L2, 10),
                };
                // CFrame — a separate case BEFORE the general composite branch below:
                if (propName === 'CFrame' && lua.lua_type(L2, 4) === lua.LUA_TTABLE) {
                    const gx = (f) => { lua.lua_getfield(L2, 4, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                    const tx = gx('X'), ty = gx('Y'), tz = gx('Z');
                    lua.lua_getfield(L2, 4, 'lookVector');
                    let tlx = 0, tly = 0, tlz = -1;
                    if (lua.lua_type(L2, -1) === lua.LUA_TTABLE) {
                        const gl = (f) => { lua.lua_getfield(L2, -1, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                        tlx = gl('X'); tly = gl('Y'); tlz = gl('Z');
                    }
                    lua.lua_pop(L2, 1);
                    let fx = tx, fy = ty, fz = tz, flx = tlx, fly = tly, flz = tlz;
                    if (luaByRef[ref] && luaByRef[ref].cls === 'Camera' && typeof camera !== 'undefined') {
                        fx = camera.position.x; fy = camera.position.y; fz = camera.position.z;
                        const dir = camera.getWorldDirection(new THREE.Vector3());
                        flx = dir.x; fly = dir.y; flz = dir.z;
                    } else if (sceneObjs[ref]) {
                        const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
                        sceneObjs[ref].matrix.decompose(p, q, sc);
                        fx = p.x; fy = p.y; fz = p.z;
                        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
                        flx = dir.x; fly = dir.y; flz = dir.z;
                    }
                    // The target's full rotation (R00..R22 of our CFrame) — otherwise the part lost roll/tilt
                    let toQuat = null;
                    if (!(luaByRef[ref] && luaByRef[ref].cls === 'Camera')) {
                        const rr = [];
                        for (const f of ['R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22']) rr.push(gx(f));
                        if (rr.some(v => v !== 0)) {
                            const Rm = new THREE.Matrix4().set(rr[0], rr[1], rr[2], 0, rr[3], rr[4], rr[5], 0, rr[6], rr[7], rr[8], 0, 0, 0, 0, 1);
                            toQuat = new THREE.Quaternion().setFromRotationMatrix(Rm);
                        }
                    }
                    let fromQuat = null;
                    if (toQuat && sceneObjs[ref]) {
                        const p1 = new THREE.Vector3(), s1 = new THREE.Vector3(); fromQuat = new THREE.Quaternion();
                        luaPartMatrix(ref).decompose(p1, fromQuat, s1);
                    }
                    activeTweens.push({
                        ref, propName, cframe: true, fromQuat, toQuat,
                        fromPos: { x: fx, y: fy, z: fz }, toPos: { x: tx, y: ty, z: tz },
                        fromLook: { x: flx, y: fly, z: flz }, toLook: { x: tlx, y: tly, z: tlz },
                        duration, startTime: performance.now(), completedRef: completedKey, ...tinfo,
                    });
                    return 0;
                }
                // Position (Vector3) of a part — a smooth shift preserving rotation, like a CFrame tween
                // (previously it went through the general branch: no interpolation and the part didn't move at all).
                if (propName === 'Position' && lua.lua_type(L2, 4) === lua.LUA_TTABLE && luaIsPartRef(ref) && ref !== luaHumanoidRootPartRef) {
                    const gv = (f) => { lua.lua_getfield(L2, 4, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                    const cur = new THREE.Vector3(), cq = new THREE.Quaternion(), cs = new THREE.Vector3();
                    luaPartMatrix(ref).decompose(cur, cq, cs);
                    activeTweens.push({
                        ref, propName, partPos: true,
                        fromPos: { x: cur.x, y: cur.y, z: cur.z }, toPos: { x: gv('X'), y: gv('Y'), z: gv('Z') },
                        duration, startTime: performance.now(), completedRef: completedKey, ...tinfo,
                    });
                    return 0;
                }
                // Attachment.Position — smoothly change the local offset (previously a composite tween just jumped to the end)
                if (propName === 'Position' && lua.lua_type(L2, 4) === lua.LUA_TTABLE && luaByRef[ref] && luaByRef[ref].cls === 'Attachment') {
                    const gq = (f) => { lua.lua_getfield(L2, 4, f); const v = lua.lua_isnumber(L2, -1) ? lua.lua_tonumber(L2, -1) : 0; lua.lua_pop(L2, 1); return v; };
                    const a0 = luaAttCF[ref] || [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
                    activeTweens.push({
                        ref, attPos: true, from: [a0[0], a0[1], a0[2]], to: [gq('X'), gq('Y'), gq('Z')],
                        duration, startTime: performance.now(), completedRef: completedKey, ...tinfo,
                    });
                    return 0;
                }
                const ty = lua.lua_type(L2, 4);
                let composite = false, toVal;
                if (ty === lua.LUA_TTABLE) { toVal = luaTableToJsPropValue(L2, 4); composite = true; }
                else if (ty === lua.LUA_TNUMBER) { toVal = lua.lua_tonumber(L2, 4); }
                else { toVal = lua.lua_type(L2, 4) === lua.LUA_TBOOLEAN ? !!lua.lua_toboolean(L2, 4) : lua.lua_tojsstring(L2, 4); composite = true; }
                let fromVal = null;
                if (!composite) {
                    const cur = luaGetGenericProp(ref, propName);
                // NumberValue/IntValue without a written Value equal 0 in Roblox (previously the tween considered the current value unreadable and jumped straight to the target)
                const numDefault = (luaByRef[ref] && /^(NumberValue|IntValue)$/.test(luaByRef[ref].cls)) ? 0 : toVal;
                fromVal = (typeof cur === 'number') ? cur : numDefault; // couldn't read the current number — straight to the target, without animation
                }
                // A composite value (UDim2/Color3/Vector2/UDim) of a GUI object: take the current one from guiPropsByRef and move it frame by frame
                let fromComposite = null;
                if (composite && toVal && typeof toVal === 'object' && guiPropsByRef[ref] && _tweenCompatible(guiPropsByRef[ref][propName], toVal)) {
                    fromComposite = JSON.parse(JSON.stringify(guiPropsByRef[ref][propName]));
                }
                activeTweens.push({ ref, propName, from: fromVal, to: toVal, duration, startTime: performance.now(), composite, fromComposite, completedRef: completedKey, ...tinfo });
                return 0;
            });
            // Tween:Cancel() for JS tweens: remove from the active ones, Completed fires with PlaybackState.Cancelled (as in Roblox)
            def('__tween_cancel', function (L2) {
                const key = lua.lua_tonumber(L2, 1);
                const mine = activeTweens.filter(t => t.completedRef === key);
                if (mine.length) {
                    activeTweens = activeTweens.filter(t => t.completedRef !== key);
                    _tweenFinish(mine[0], 'Cancelled');
                }
                return 0;
            });
            // Easing for Lua tweens (Value/Motor6D): the same set of styles as for JS tweens
            def('__ease_js', function (L2) {
                lua.lua_pushnumber(L2, _tweenEase(lua.lua_tonumber(L2, 1), lua.lua_isstring(L2, 2) ? lua.lua_tojsstring(L2, 2) : '', lua.lua_isstring(L2, 3) ? lua.lua_tojsstring(L2, 3) : ''));
                return 1;
            });
            def('__set_parent', function (L2) {
                luaSetParent(lua.lua_tonumber(L2, 1), lua.lua_tonumber(L2, 2));
                return 0;
            });
            def('__instance_new', function (L2) {
                lua.lua_pushnumber(L2, luaCreateVirtualInstance(lua.lua_tojsstring(L2, 1)));
                return 1;
            });
            def('__clone', function (L2) {
                lua.lua_pushnumber(L2, luaCloneRef(lua.lua_tonumber(L2, 1)));
                return 1;
            });
            def('__find_service', function (L2) {
                lua.lua_pushnumber(L2, luaFindServiceRef(lua.lua_tojsstring(L2, 1)));
                return 1;
            });
            def('__root_count', function (L2) {
                lua.lua_pushnumber(L2, luaRootRefs().length);
                return 1;
            });
            def('__root_at', function (L2) {
                const roots = luaRootRefs();
                const i = lua.lua_tonumber(L2, 1);
                lua.lua_pushnumber(L2, roots[i] !== undefined ? roots[i] : -1);
                return 1;
            });
            // ============ Signals (:Connect) and RemoteEvent ============
            def('__register_conn', function (L2) {
                const id = lua.lua_tonumber(L2, 1);
                const ref = lua.lua_tonumber(L2, 2);
                const evName = lua.lua_tojsstring(L2, 3);
                luaSignalConns[id] = { L: L2, ref, evName };
                if (/^(Input(Began|Ended|Changed)|Mouse(Enter|Leave|Moved|Wheel|Button[12](Down|Up|Click)))$/.test(evName) &&
                    (guiPropsByRef[ref] || (luaByRef[ref] && guiClassSet.has(luaByRef[ref].cls)))) {
                    luaGuiInputRefs.add(ref);
                    const node = document.querySelector('#gui-overlay [data-ref="' + ref + '"]');
                    if (node) node.style.pointerEvents = 'auto';
                }
                const key = ref + '|' + evName;
                (luaSignalsByKey[key] = luaSignalsByKey[key] || []).push(id);
                if (evName === 'AncestryChanged') luaAncestryRefs.add(ref);
                return 0;
            });
            def('__unregister_conn', function (L2) {
                const id = lua.lua_tonumber(L2, 1);
                const conn = luaSignalConns[id];
                if (conn) {
                    const key = conn.ref + '|' + conn.evName;
                    luaSignalsByKey[key] = (luaSignalsByKey[key] || []).filter(x => x !== id);
                    delete luaSignalConns[id];
                }
                return 0;
            });
            // __fire_remote(ref, targetSide, ...) — RemoteEvent:FireServer()/
            def('__fire_remote', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const targetSide = lua.lua_tojsstring(L2, 2);
                const n = lua.lua_gettop(L2);
                const args = [];
                for (let i = 3; i <= n; i++) {
                    const ty = lua.lua_type(L2, i);
                    if (ty === lua.LUA_TNUMBER) args.push(lua.lua_tonumber(L2, i));
                    else if (ty === lua.LUA_TBOOLEAN) args.push(!!lua.lua_toboolean(L2, i));
                    else if (ty === lua.LUA_TSTRING) args.push(lua.lua_tojsstring(L2, i));
                    else if (ty === lua.LUA_TTABLE) args.push(luaToRemote(L2, i, 0));
                    else args.push(null);
                }
                remoteQueue.push({ ref, targetSide, args, dueAt: performance.now() + 16 });
                return 0;
            });
            // RemoteFunction: rf.OnServerInvoke = fn was assigned in the VM L2 — remember where the handler lives
            def('__register_rf', function (L2) {
                rfHandlers[lua.lua_tonumber(L2, 1) + '|' + lua.lua_tojsstring(L2, 2)] = L2;
                return 0;
            });
            // __invoke_remote(ref, side, ...) — RemoteFunction:InvokeServer/InvokeClient: runs the handler in the other VM and returns its results.
            // The handler runs in a fresh coroutine: if it yields (task.wait, a Yield-ing call) it cannot be waited for from here — nil + a warning.
            def('__invoke_remote', function (L2) {
                const ref = lua.lua_tonumber(L2, 1);
                const side = lua.lua_tojsstring(L2, 2);
                const key = side === 'server' ? 'OnServerInvoke' : 'OnClientInvoke';
                const n = lua.lua_gettop(L2);
                const args = [];
                if (side === 'server') args.push({ __instanceRef: luaPlayerRef });   // OnServerInvoke(player, ...)
                for (let i = 3; i <= n; i++) args.push(luaToRemote(L2, i, 0));
                const target = rfHandlers[ref + '|' + key];
                if (!target) {
                    emuWarn('rf:' + ref + key, 'RemoteFunction ' + ((luaByRef[ref] && luaByRef[ref].name) || ref) + ': no ' + key + ' handler (nobody assigned it) — ' + (side === 'server' ? 'InvokeServer' : 'InvokeClient') + ' returned nil');
                    return 0;
                }
                const co = lua.lua_newthread(target);
                lua.lua_getglobal(co, '__rf_call');
                lua.lua_pushnumber(co, ref);
                lua.lua_pushstring(co, key);
                const na = pushLuaSignalArgs(co, args);
                const status = lua.lua_resume(co, null, 2 + na);
                let results = [];
                let ok = false;
                if (status === lua.LUA_OK) {
                    const top = lua.lua_gettop(co);
                    ok = top >= 1 && !!lua.lua_toboolean(co, 1);
                    if (ok) for (let i = 2; i <= top; i++) results.push(luaToRemote(co, i, 0));
                    else logLuaOutput('error', 'RemoteFunction ' + ((luaByRef[ref] && luaByRef[ref].name) || ref) + ': ' + (top >= 2 ? lua.lua_tojsstring(co, 2) : 'error in the handler'), key, null, target === luaServerL ? 'Script' : 'LocalScript');
                } else if (status === lua.LUA_YIELD) {
                    emuWarn('rfy:' + ref + key, 'RemoteFunction ' + ((luaByRef[ref] && luaByRef[ref].name) || ref) + ': the ' + key + ' handler yielded (task.wait/WaitForChild...) — the emulator cannot wait for it, the call returned nil');
                } else {
                    logLuaOutput('error', luaErrToString(co), key, null, target === luaServerL ? 'Script' : 'LocalScript');
                }
                lua.lua_pop(target, 1);   // lua_newthread left the coroutine on the stack of the target VM
                return pushLuaSignalArgs(L2, results);
            });
            def('__fire_bindable', function (L2) {
                // BindableEvent:Fire(...) — synchronous, unlike
                const ref = lua.lua_tonumber(L2, 1);
                const n = lua.lua_gettop(L2);
                const args = [];
                for (let i = 2; i <= n; i++) {
                    const ty = lua.lua_type(L2, i);
                    if (ty === lua.LUA_TNUMBER) args.push(lua.lua_tonumber(L2, i));
                    else if (ty === lua.LUA_TBOOLEAN) args.push(!!lua.lua_toboolean(L2, i));
                    else if (ty === lua.LUA_TSTRING) args.push(lua.lua_tojsstring(L2, i));
                    else if (ty === lua.LUA_TTABLE) {
                        lua.lua_getfield(L2, i, '__ref');
                        if (lua.lua_isnumber(L2, -1)) args.push({ __instanceRef: lua.lua_tonumber(L2, -1) });
                        else args.push(null);
                        lua.lua_pop(L2, 1);
                    } else {
                        args.push(null);
                    }
                }
                fireLuaSignal(ref, 'Event', args);
                return 0;
            });
        }

