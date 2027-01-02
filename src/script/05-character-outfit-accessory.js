// ============ CHARACTER OUTFIT (Accessory / BodyColors in Character) ============
// A map script (a hazmat morph) clones Accessory and BodyColors into Character — previously the
// app didn't draw this, and the worn outfit was invisible. Now, by the ORIGINAL's ref
// (luaCloneOrigin) we take data from the server (/api/outfit_item) and draw the accessory's mesh
// on the body «anchor» (R6 layout: head 4.5, torso 3.0 above the ground, front -Z; height 5
// is the same for the noob and the avatar, so the anchors fit both). BodyColors paints
// only the noob (for an OBJ avatar the skin color is in the texture). Shirt/Pants aren't drawn yet.
const OUTFIT_ANCHORS = {
    'Head': [0, 4.5, 0],
    'Torso': [0, 3, 0],
    'UpperTorso': [0, 3.2, 0],
    'LowerTorso': [0, 2.4, 0],
    'HumanoidRootPart': [0, 3, 0],
    'Left Arm': [-1.5, 3, 0],
    'Right Arm': [1.5, 3, 0],
    'Left Leg': [-0.5, 1, 0],
    'Right Leg': [0.5, 1, 0],
};
const OUTFIT_ATTACH_TO_PART = {
    HatAttachment: 'Head',
    HairAttachment: 'Head',
    FaceFrontAttachment: 'Head',
    FaceCenterAttachment: 'Head',
    NeckAttachment: 'Torso',
    BodyFrontAttachment: 'Torso',
    BodyBackAttachment: 'Torso',
    LeftCollarAttachment: 'Torso',
    RightCollarAttachment: 'Torso',
    WaistFrontAttachment: 'Torso',
    WaistBackAttachment: 'Torso',
    WaistCenterAttachment: 'Torso',
    LeftShoulderAttachment: 'Left Arm',
    RightShoulderAttachment: 'Right Arm',
};
const _outfitInfoCache = {};
let _outfitTimer = null;

function _cf12ToMatrix(a) {
    // [x,y,z, r00..r22 row by row] -> Matrix4
    const m = new THREE.Matrix4();
    m.set(a[3], a[4], a[5], a[0], a[6], a[7], a[8], a[1], a[9], a[10], a[11], a[2], 0, 0, 0, 1);
    return m;
}
function _fetchOutfitInfo(originRef) {
    if (!_outfitInfoCache[originRef]) {
        _outfitInfoCache[originRef] = api('GET', '/api/outfit_item/' + originRef).catch(() => null);
    }
    return _outfitInfoCache[originRef];
}
function scheduleCharacterOutfit() {
    if (_outfitTimer) return;
    _outfitTimer = setTimeout(() => {
        _outfitTimer = null;
        refreshCharacterOutfit();
    }, 0);
}
function _clearOutfit(group) {
    const root = group && group.userData.outfitRoot;
    if (!root) return;
    // geometry and textures are shared (mesh/texture caches) — free only the materials
    root.traverse(n => {
        if (n.material) n.material.dispose();
    });
    group.remove(root);
    group.userData.outfitRoot = null;
}
function _applyBodyColors(group, colors) {
    const body = group.userData.body;
    if (!body) return;
    body.traverse(n => {
        const limb = n.userData && n.userData.limb;
        if (!limb || !n.material) return;
        if (colors && colors[limb]) n.material.color.set(colors[limb]);
        else n.material.color.set(n.userData.baseColor);
    });
}

async function refreshCharacterOutfit() {
    const group = charMesh;
    if (!isPlaying || !group || luaCharacterRef === -1) return;
    const acc = [],
        bcs = [];
    for (const k of luaChildrenByRef[luaCharacterRef] || []) {
        const cls = luaByRef[k] && luaByRef[k].cls;
        const origin = luaCloneOrigin[k] !== undefined ? luaCloneOrigin[k] : k;
        if (origin < 0) continue; // created by a script (not from the file) — no data on the server
        if (cls === 'Accessory') acc.push(origin);
        else if (cls === 'BodyColors') bcs.push(origin);
    }
    const sig = acc.join(',') + '|' + bcs.join(',');
    if (sig === group.userData.outfitSig) return;
    group.userData.outfitSig = sig;
    const token = (group.userData.outfitToken = (group.userData.outfitToken || 0) + 1);
    const [accInfos, bcInfos] = await Promise.all([
        Promise.all(acc.map(_fetchOutfitInfo)),
        Promise.all(bcs.map(_fetchOutfitInfo)),
    ]);
    if (charMesh !== group || group.userData.outfitToken !== token) return; // Play was stopped / the set has already changed
    const bc = bcInfos.find(i => i && i.ok && i.cls === 'BodyColors');
    _applyBodyColors(group, bc ? bc.colors : null);
    _clearOutfit(group);
    const root = new THREE.Group();
    root.position.y = -CHAR_RADIUS; // ground: the collider sphere's center at CHAR_RADIUS higher
    root.rotation.y = PLAY_AVATAR_YAW_OFFSET;
    group.add(root);
    group.userData.outfitRoot = root;
    for (const info of accInfos) {
        if (!info || !info.ok || info.cls !== 'Accessory') continue;
        try {
            const mesh = await _buildAccessoryMesh(info);
            if (charMesh !== group || group.userData.outfitToken !== token) {
                mesh && mesh.material.dispose();
                return;
            }
            if (mesh) root.add(mesh);
        } catch (e) {
            logLuaOutput('warn', 'Costume: ' + (info.name || '?') + ' — ' + ((e && e.message) || e));
        }
    }
    if (root.children.length) logLuaOutput('info', t('log_outfit_applied', { n: root.children.length }));
}

async function _buildAccessoryMesh(info) {
    const m = info.mesh || { kind: 'box' };
    let geo,
        scale = new THREE.Vector3(1, 1, 1),
        mat;
    const off = new THREE.Matrix4();
    if (m.kind === 'special' || m.kind === 'meshpart') {
        const res = await loadRealMeshGeometry(m.meshId);
        if (!res) return null; // the mesh didn't parse — don't draw a cube instead of the helmet
        geo = res.geometry;
        if (m.kind === 'special') {
            scale.set(m.scale[0], m.scale[1], m.scale[2]); // native size * Scale
            off.makeTranslation(m.offset[0], m.offset[1], m.offset[2]);
        } else {
            scale.set(info.size[0] / res.size.x, info.size[1] / res.size.y, info.size[2] / res.size.z);
        }
        mat = new THREE.MeshLambertMaterial({
            color: m.textureId ? '#ffffff' : info.color || '#a3a2a5',
            map: m.textureId ? getOrLoadPartTexture(m.textureId) : null,
            side: THREE.DoubleSide,
            alphaTest: m.textureId ? 0.5 : 0,
        });
    } else {
        geo = new THREE.BoxGeometry(info.size[0], info.size[1], info.size[2]);
        mat = new THREE.MeshLambertMaterial({ color: info.color || '#a3a2a5' });
    }
    // Handle = Part0(body) * C0 * C1^-1 (like AccessoryWeld); no weld — by the Attachment name
    let H;
    if (info.weld && info.weld.c0 && info.weld.c1) {
        const a = OUTFIT_ANCHORS[info.weld.part0] || OUTFIT_ANCHORS.Torso;
        H = new THREE.Matrix4()
            .makeTranslation(a[0], a[1], a[2])
            .multiply(_cf12ToMatrix(info.weld.c0))
            .multiply(_cf12ToMatrix(info.weld.c1).invert());
    } else {
        const a = OUTFIT_ANCHORS[OUTFIT_ATTACH_TO_PART[info.attachment && info.attachment.name] || 'Torso'];
        H = new THREE.Matrix4().makeTranslation(a[0], a[1], a[2]);
        if (info.attachment && info.attachment.cf) H.multiply(_cf12ToMatrix(info.attachment.cf).invert());
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix
        .copy(H)
        .multiply(off)
        .multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z));
    mesh.matrixWorldNeedsUpdate = true;
    mesh.userData.shared = true;
    return mesh;
}

// ============ TOOL IN HAND ============
// A Tool moved into Character (humanoid:EquipTool / hotbar) is drawn in the right hand: part data — from the server
// (/api/tool_item/<original's ref>), the grip — like RightGrip in Roblox (R6: C0 = (0,-1,0) + rotation, C1 = Tool.Grip).
// The arm is raised forward, as in the standard toolhold animation. Coordinates — as for the outfit (front -Z).
const _toolInfoCache = {};
let _toolHoldTimer = null;
const HOLD_ARM_ANGLE = Math.PI / 2; // arm forward
function _fetchToolInfo(originRef) {
    if (!_toolInfoCache[originRef])
        _toolInfoCache[originRef] = api('GET', '/api/tool_item/' + originRef).catch(() => null);
    return _toolInfoCache[originRef];
}
function scheduleCharacterTool() {
    if (_toolHoldTimer) return;
    _toolHoldTimer = setTimeout(() => {
        _toolHoldTimer = null;
        refreshCharacterTool();
    }, 0);
}
function _setRightArmRaised(group, raised) {
    const body = group && group.userData.body;
    if (!body) return;
    body.traverse(n => {
        if (!n.userData || n.userData.limb !== 'RightArm') return;
        if (!n.userData.armBase) n.userData.armBase = { y: n.position.y, z: n.position.z };
        const b = n.userData.armBase;
        if (raised) {
            // rotation around the shoulder (shoulder y = arm center + 1)
            n.rotation.x = HOLD_ARM_ANGLE;
            n.position.y = b.y + 1 - Math.cos(HOLD_ARM_ANGLE);
            n.position.z = b.z - Math.sin(HOLD_ARM_ANGLE);
        } else {
            n.rotation.x = 0;
            n.position.y = b.y;
            n.position.z = b.z;
        }
    });
}
function _clearHeldTool(group) {
    if (!group) return;
    const root = group.userData.toolRoot,
        heldG = group.userData.toolHeld;
    if (heldG) {
        heldG.traverse(n => {
            if (n.material) n.material.dispose();
        });
        if (heldG.parent) heldG.parent.remove(heldG);
        group.userData.toolHeld = null;
    }
    if (root) {
        root.traverse(n => {
            if (n.material) n.material.dispose();
        });
        group.remove(root);
        group.userData.toolRoot = null;
    }
    group.userData.toolSig = '';
    _setRightArmRaised(group, false);
}
async function _buildToolPartMesh(p) {
    const m = p.mesh || { kind: 'box' };
    let geo,
        scale = new THREE.Vector3(1, 1, 1),
        mat;
    const off = new THREE.Matrix4();
    const opac = 1 - (p.transparency || 0);
    let res = null;
    if (m.kind === 'special' || m.kind === 'meshpart') res = await loadRealMeshGeometry(m.meshId);
    if ((m.kind === 'special' || m.kind === 'meshpart') && res) {
        geo = res.geometry;
        if (m.kind === 'special') {
            scale.set(m.scale[0], m.scale[1], m.scale[2]);
            off.makeTranslation(m.offset[0], m.offset[1], m.offset[2]);
        } else {
            scale.set(p.size[0] / res.size.x, p.size[1] / res.size.y, p.size[2] / res.size.z);
        }
        mat = new THREE.MeshLambertMaterial({
            color: m.textureId ? '#ffffff' : p.color || '#a3a2a5',
            map: m.textureId ? getOrLoadPartTexture(m.textureId) : null,
            side: THREE.DoubleSide,
            alphaTest: m.textureId ? 0.5 : 0,
            transparent: opac < 1,
            opacity: opac,
        });
    } else {
        // a primitive — or the mesh didn't load (no network/asset unavailable): draw a box by the part's size
        if (p.shape === 'sphere') {
            geo = new THREE.SphereGeometry(0.5, 16, 12);
            scale.set(p.size[0], p.size[1], p.size[2]);
        } else if (p.shape === 'cylinder') {
            geo = makeCylinderXGeometry(p.size[0], p.size[1], p.size[2], 16);
        } else geo = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2]);
        mat = new THREE.MeshLambertMaterial({ color: p.color || '#a3a2a5', transparent: opac < 1, opacity: opac });
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.matrix
        .copy(_cf12ToMatrix(p.cf))
        .multiply(off)
        .multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z));
    mesh.matrixWorldNeedsUpdate = true;
    mesh.userData.shared = true; // geometry — from the mesh cache
    mesh.userData.ref = p.ref;
    mesh.userData.base = mesh.matrix.clone();
    return mesh;
}
async function refreshCharacterTool() {
    const group = charMesh;
    if (!isPlaying || !group || luaCharacterRef === -1) return;
    const tool = (luaChildrenByRef[luaCharacterRef] || []).find(k => luaByRef[k] && luaByRef[k].cls === 'Tool');
    const sig = tool === undefined ? '' : String(tool);
    if (sig === group.userData.toolSig && (sig === '' || group.userData.toolRoot)) return;
    _clearHeldTool(group);
    group.userData.toolSig = sig;
    const token = (group.userData.toolToken = (group.userData.toolToken || 0) + 1);
    if (tool === undefined) return;
    const origin = luaCloneOrigin[tool] !== undefined ? luaCloneOrigin[tool] : tool;
    if (origin < 0) return; // created by a script — no data in the file
    const info = await _fetchToolInfo(origin);
    if (charMesh !== group || group.userData.toolToken !== token || !info || !info.ok) return;
    const root = new THREE.Group();
    root.position.y = -CHAR_RADIUS;
    root.rotation.y = PLAY_AVATAR_YAW_OFFSET;
    // Handle = Arm * C0 * C1^-1; Arm — the arm raised forward around the shoulder (1.5, 4, 0)
    const C0 = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, -1, 0, -1, 0, 0, 0, 0, 0, 1);
    const grip = info.grip ? _cf12ToMatrix(info.grip) : new THREE.Matrix4();
    const arm = new THREE.Matrix4()
        .makeTranslation(1.5, 4, 0)
        .multiply(new THREE.Matrix4().makeRotationX(HOLD_ARM_ANGLE))
        .multiply(new THREE.Matrix4().makeTranslation(0, -1, 0));
    const H = arm.multiply(C0).multiply(grip.invert());
    const held = new THREE.Group();
    held.matrixAutoUpdate = false;
    held.matrix.copy(H);
    for (const p of info.parts) {
        try {
            const mesh = await _buildToolPartMesh(p);
            if (charMesh !== group || group.userData.toolToken !== token) {
                mesh && mesh.material.dispose();
                return;
            }
            if (mesh) {
                held.add(mesh);
                (held.userData.byRef = held.userData.byRef || {})[p.ref] = mesh;
            }
        } catch (e) {
            logLuaOutput('warn', 'Tool: ' + (p.name || '?') + ' — ' + ((e && e.message) || e));
        }
    }
    if (charMesh !== group || group.userData.toolToken !== token) return;
    held.userData.joints = {};
    for (const j of info.joints || []) held.userData.joints[j.ref] = j;
    // model size — for the «first-person view»: a large part (a 3×1.4 key) is scaled down so it doesn't cover the screen
    held.matrix.identity();
    const _bb = new THREE.Box3().setFromObject(held),
        _bs = new THREE.Vector3();
    _bb.getSize(_bs);
    held.userData.size = Math.max(_bs.x, _bs.y, _bs.z);
    held.matrix.copy(H);
    root.add(held);
    group.add(root);
    group.userData.toolRoot = root;
    group.userData.toolHeld = held;
    group.userData.toolH = H.clone();
    _setRightArmRaised(group, true);
    for (const jr of Object.keys(luaJointC)) _heldJointPose(Number(jr)); // Motor6D poses set before the model loaded
    _updateHeldTool();
}

// The item in hand: in third person — on the character's arm, in first person — a «viewmodel» in front of the camera at the bottom right
// (as in Roblox; previously nothing was visible in the hand in first person). Drawn over the world there so it doesn't clip into walls.
function _heldDepth(held, normal) {
    held.traverse(o => {
        if (o.material) {
            o.material.depthTest = normal;
        }
        if (o.isMesh) o.renderOrder = normal ? 0 : 998;
    });
}
function _updateHeldTool() {
    const g = charMesh,
        held = g && g.userData.toolHeld;
    if (!held || !isPlaying || !camera) return;
    const fp = !thirdPerson;
    const want = fp ? camera : g.userData.toolRoot;
    if (!want || held.parent === want) return;
    if (fp) {
        if (!camera.parent) scene.add(camera); // children of the camera are drawn only if the camera itself is in the scene
        const k = Math.min(1, 0.55 / Math.max(0.01, held.userData.size || 1));
        held.matrix
            .makeTranslation(0.55, -0.5, -1.25)
            .multiply(new THREE.Matrix4().makeRotationY(-0.3))
            .multiply(new THREE.Matrix4().makeRotationX(0.15))
            .multiply(new THREE.Matrix4().makeScale(k, k, k));
    } else {
        held.matrix.copy(g.userData.toolH);
    }
    _heldDepth(held, !fp);
    want.add(held);
}
// Motor6D.C0 is changed (the «Z button» script: a key press) -> move the Part1 part inside the model in the hand
function _heldJointPose(jointRef) {
    const g = charMesh,
        held = g && g.userData.toolHeld;
    if (!held || !held.userData.byRef) return;
    // a Motor6D clone has no Part0/Part1 in luaRefProps — take them from the file data (joints from /api/tool_item) by the original's ref
    const jo = luaCloneOrigin[jointRef] !== undefined ? luaCloneOrigin[jointRef] : jointRef;
    const j = held.userData.joints && held.userData.joints[jo];
    if (!j) return;
    const mesh = held.userData.byRef[j.part1];
    if (!mesh || !mesh.userData.base) return;
    const rec = luaJointC[jointRef];
    mesh.matrix.copy((rec && rec.C0) || new THREE.Matrix4()).multiply(mesh.userData.base);
}

async function setupPlayerAvatar(group) {
    let acc = null;
    try {
        const r = await api('GET', '/api/roblox/me');
        if (r && r.ok && r.loggedIn) acc = r;
    } catch (e) {
        emuWarn('swallow:setupPlayerAvatar:4457', 'setupPlayerAvatar: ' + _errText(e) + ' (no network — guest)');
    }
    if (charMesh !== group) return; // Play has already been stopped
    if (!acc) {
        logLuaOutput('info', t('log_play_guest'));
        return;
    }
    playerAccount = { userId: acc.userId, name: acc.name, displayName: acc.displayName };
    _applyPlayerAccountToLua();
    group.add(_makeNameTag(acc.displayName || acc.name));
    logLuaOutput('info', t('log_play_account', { name: acc.name, id: acc.userId }));
    try {
        const tpl = await _loadPlayAvatarTemplate(acc.userId);
        if (charMesh !== group) return;
        _setCharBody(group, tpl.clone(true));
        logLuaOutput('info', t('log_play_avatar_ok'));
    } catch (e) {
        if (charMesh === group) logLuaOutput('warn', t('log_play_avatar_fail', { msg: (e && e.message) || e }));
    }
}

async function startPlay() {
    if (typeof CANNON === 'undefined') {
        notify(t('notify_cannon_not_ready'), 'err');
        return;
    }

    // Otherwise Play would run Lua scripts by the last SAVED
    await saveCurrentScriptIfDirty();

    const spawn = await findSpawnPoint();
    playSpawnPos = { x: spawn.x, y: spawn.y, z: spawn.z };
    loadProximityPrompts(); // doesn't block the start — it will be pulled in a bit later if it doesn't make it

    // The geometry for physics is requested again, centered on
    const params = new URLSearchParams({
        cx: Math.round(spawn.x),
        cy: Math.round(spawn.y),
        cz: Math.round(spawn.z),
        limit: maxStreamedBodies(),
        chunk: 1,
    });
    const sceneResp = await api('GET', '/api/scene?' + params.toString());
    if (!sceneResp.ok || !sceneResp.objects.length) {
        notify(t('notify_no_geometry'), 'err');
        return;
    }

    physicsWorld = new CANNON.World();
    // cannon.js 0.6.2: ArrayCollisionMatrix.reset() on EVERY step zeroes N²/2 cells (N = all bodies of the world, and we put
    // all static geometry into the world). After rooms spawned (612 -> 1200+ objects) the physics step got several times more expensive
    // and FPS collapsed. A sparse matrix holds only pairs actually touching: reset = clear().
    {
        const mkSparse = () => {
            const set = new Set();
            const key = (a, b) => {
                let i = a.index,
                    j = b.index;
                if (j > i) {
                    const t = j;
                    j = i;
                    i = t;
                }
                return i * 1048576 + j;
            };
            return {
                matrix: set,
                get(a, b) {
                    return set.has(key(a, b)) ? 1 : 0;
                },
                set(a, b, v) {
                    if (v) set.add(key(a, b));
                    else set.delete(key(a, b));
                },
                reset() {
                    set.clear();
                },
                setNumObjects() {
                    /* the size doesn't depend on the number of bodies */
                },
            };
        };
        physicsWorld.collisionMatrix = mkSparse();
        physicsWorld.collisionMatrixPrevious = mkSparse();
    }
    physicsWorld.gravity.set(0, GRAVITY_STUDS, 0);
    // SAPBroadphase sorts and walks ALL the world's bodies every step — and almost all of them are static (the map), they don't
    // collide with each other. A physics step cost 2.9 ms on 481 bodies and 7–9 ms on 943 (after rooms spawned), and there are up to 20 per frame
    // (PHYSICS_MAX_TICKS × PHYSICS_SUBSTEPS) — FPS dropped from 60 to ~9. Here pairs are built only from moving bodies
    // (the character, dynamic parts) to the rest: the cost ~ (number of moving) × (number of bodies), 5–8 times cheaper.
    {
        const STATIC = CANNON.Body.STATIC;
        const DynStaticBroadphase = function (world) {
            CANNON.Broadphase.call(this);
            this.world = world;
            this.useBoundingBoxes = false;
        };
        DynStaticBroadphase.prototype = Object.create(CANNON.Broadphase.prototype);
        DynStaticBroadphase.prototype.constructor = DynStaticBroadphase;
        DynStaticBroadphase.prototype.collisionPairs = function (world, p1, p2) {
            const bs = world.bodies,
                n = bs.length;
            for (let i = 0; i < n; i++) {
                const bi = bs[i];
                if (bi.type === STATIC) continue;
                for (let j = 0; j < n; j++) {
                    const bj = bs[j];
                    if (bj === bi) continue;
                    if (j < i && bj.type !== STATIC) continue; // a pair of moving bodies — once
                    if (!this.needBroadphaseCollision(bi, bj)) continue;
                    this.intersectionTest(bi, bj, p1, p2);
                }
            }
        };
        DynStaticBroadphase.prototype.aabbQuery = function (world, aabb, result) {
            result = result || [];
            for (const b of world.bodies) {
                if (b.aabbNeedsUpdate) b.computeAABB();
                if (b.aabb.overlaps(aabb)) result.push(b);
            }
            return result;
        };
        physicsWorld.broadphase = CANNON.Broadphase
            ? new DynStaticBroadphase(physicsWorld)
            : new CANNON.SAPBroadphase(physicsWorld);
    }
    physicsWorld.solver.iterations = 10;
    physicsWorld.allowSleep = true;
    // friction = 0 is required:
    physicsWorld.defaultContactMaterial.friction = 0;
    physicsWorld.defaultContactMaterial.restitution = 0.05;

    // Touched — a real trigger on actual contact in cannon.js
    // (there is no beginContact event in cannon.js 0.6 — see updateContactTouches)
    touchContacts = new Map();

    physicsBodies = {};
    playSnapshot = {};
    playOnlyRefs = new Set();
    playObjData = {};

    // Meshes left in the scene by the editor (loaded earlier,
    for (const mesh of Object.values(sceneObjs)) {
        mesh.visible = false;
    }

    for (const o of sceneResp.objects) {
        if (o.nw) {
            playObjData[o.ref] = o;
            continue;
        } // a template from ServerStorage: only data for Clone()
        addPhysicsBodyForObj(o);
    }
    // Data of ALL templates (not only those within the distance limit) — for Clone() of rooms/enemies/elevators
    fetch('/api/scene?nw=1')
        .then(r => r.json())
        .then(tr => {
            if (!tr || !tr.ok || !isPlaying) return;
            for (const o of tr.objects) if (!playObjData[o.ref]) playObjData[o.ref] = o;
        })
        .catch(e => console.warn('template data:', e));

    {
        const cutoff = playRenderCutoff();
        for (const refStr of Object.keys(physicsBodies)) {
            const mesh = sceneObjs[refStr];
            if (!mesh) continue;
            const body = physicsBodies[refStr];
            const d =
                Math.hypot(body.position.x - spawn.x, body.position.y - spawn.y, body.position.z - spawn.z) -
                objRadiusOfRef(refStr);
            mesh.visible = d <= cutoff;
        }
    }

    // The character is a sphere (without rotation so that the camera doesn't spin),
    charBody = new CANNON.Body({
        mass: 5,
        shape: new CANNON.Sphere(CHAR_RADIUS),
        position: new CANNON.Vec3(spawn.x, spawn.y, spawn.z),
        fixedRotation: true,
        linearDamping: 0, // in Roblox the character has no «air resistance»: jumping/falling without slowing down
        allowSleep: false,
    });
    // The upper body is a column of spheres of the same radius stacked on each other (a capsule «made of spheres»),
    // from the center of the first sphere to the top of the R15 head. A single sphere covered only the lowest ~2 studs from the ground,
    // and everything higher (walls, beams, unions at chest/head level) the player walked through.
    // Spheres specifically, not a box: cannon.js 0.6 has no «box — trimesh» collision, and unions here
    // are exactly trimesh (applyUnionTrimesh) — a box would pass through them; a sphere collides with everything.
    for (let y = CHAR_RADIUS; y + CHAR_RADIUS <= R15_HEIGHT - CHAR_RADIUS + 1e-6; y += CHAR_RADIUS) {
        charBody.addShape(new CANNON.Sphere(CHAR_RADIUS), new CANNON.Vec3(0, y, 0));
    }
    // We do NOT change the body's group/mask: in cannon 0.6 a body's default mask = 1, and any other group
    // on the character would disable its collisions with the whole world. The character's rays start from inside
    // its spheres, but with skipBackfaces=true the exit faces (normal along the ray) are discarded.
    physicsWorld.addBody(charBody);

    // The cube character for the third-person view — visible only when
    _disposeCharMesh();
    charMesh = new THREE.Group();
    _setCharBody(charMesh, _buildNoobAvatar()); // immediately — the standard «noob»; the account's avatar replaces it when it loads
    charMesh.visible = false;
    scene.add(charMesh);
    _disposeBlobShadow();
    blobShadow = _makeBlobShadow();
    scene.add(blobShadow);
    setupPlayerAvatar(charMesh);

    prevCameraState = {
        spherical: { ...spherical },
        target: { ...target },
    };
    spherical.phi = Math.PI / 2; // look straight ahead, not at the floor/ceiling
    target = { x: spawn.x, y: spawn.y + EYE_HEIGHT, z: spawn.z };
    updateCamera();

    isPlaying = true;
    setEditorPanelsCollapsedForPlay(true);
    jumpQueued = false;
    lastStreamPos = { x: spawn.x, y: spawn.y, z: spawn.z, time: performance.now() };
    fallingSinceMs = null;
    streamInFlight = false;
    playGeoCache = {};
    playMatCache = {};
    // The real draw distance in Play — playRenderCutoff()
    prevFogFar = scene.fog ? scene.fog.far : null;
    if (scene.fog) scene.fog.far = STREAM_PRUNE_DIST;
    document.getElementById('play-btn').textContent = t('notify_stop');
    document.getElementById('play-btn').classList.add('red');
    document.getElementById('play-btn').classList.remove('green');
    const padE = document.getElementById('pad-e'),
        padQ = document.getElementById('pad-q');
    if (padE) {
        padE.textContent = '⤴';
        padE.title = t('pad_jump_title');
    }
    if (padQ) {
        padQ.style.visibility = 'hidden';
    }
    _updateTouchControlsVisibility(); // luaControlsDisabled is reset in stopLuaScripts/startLuaScriptsInner — at start the controls must be visible unless the script decides otherwise
    // The player model (head/torso/arms/legs/clothes — ordinary MeshParts
    // near the spawn) has already been listed above and has started loading
    // the real geometry and textures over the network
    // (scheduleRealMeshSwap/getOrLoadPartTexture/getClothTexture —
    // each asynchronous request registers itself in
    // _pendingModelLoads). Previously rendering was already running (requestAnimationFrame
    // doesn't wait for this await), so for the first seconds the player SAW
    // the character finish loading textures and meshes right during the game —
    // "downloading" piece by piece. We cover the screen with a modal (as when
    // downloading an avatar via "Import avatar") while waiting
    // — then the model appears all at once; no longer than 2.5 s,
    // so this doesn't turn into a hang on a heavy map.
    if (_pendingModelLoads > 0) {
        showModal('<h3>' + t('notify_loading_model') + '</h3>');
        await waitForPendingModelLoads(2500);
        closeModal();
    }
    if (!isPlaying) return; // Stop was pressed while waiting for the load
    notify(t('notify_play_started', { n: Object.keys(physicsBodies).length }));
    startLuaScripts(); // asynchronous — doesn't block the player's appearance at the spawn
}

// Real Roblox hides touch controls (the joystick, the jump button)
function _updateTouchControlsVisibility() {
    const pad = document.getElementById('mobile-pad');
    if (!pad) return;
    pad.style.display = isPlaying && luaControlsDisabled ? 'none' : '';
}

function stopPlay() {
    try {
        resetBeams();
    } catch (e) {
        /* the scene has already been torn down */
    }
    try {
        resetHighlights();
        restoreSmallCull();
    } catch (e) {
        /* the scene has already been torn down */
    }
    isPlaying = false;
    _updateTouchControlsVisibility(); // bring back the joystick/button — it could have stayed hidden if a script called Disable() and didn't or couldn't explicitly enable it again
    cameraIsScriptable = false;
    _scriptCam = null;
    setEditorPanelsCollapsedForPlay(false);
    stopLuaScripts();
    resetEditBillboards();
    setTimeout(refreshEditBillboards, 0);
    _vbReset();
    physicsWorld = null;
    physicsBodies = {};
    charBody = null;
    seatState = null;
    climbState = null;
    _seatCooldownUntil = 0;
    _climbCooldownUntil = 0;
    _scCache.t = -1e9;
    _scVirtN = -1;
    _scVirtT = -1e9; // don't carry the seat/ladder into the next Play
    _camReturnToCharT = null;
    luaHumanoidRootPartRef = -1;
    luaHumanoidRef = -1;
    charWalkSpeed = CHAR_SPEED;
    charJumpPower = JUMP_VELOCITY;
    _promptRegistry = {};
    _activePromptRef = null;
    _activePrompt = null;
    _promptHoldStart = null;
    _promptShownRef = null;
    _promptHeldRef = null;
    _promptTriggered = false;
    _ppsRefCache = null;
    _activatedTool = null;
    _toolTouch = null;
    _hotbarSig = '';
    if (_hotbarEl) _hotbarEl.style.display = 'none';
    for (const k in _coreGuiOff) delete _coreGuiOff[k];
    const _promptEl = document.getElementById('proximity-prompt');
    if (_promptEl) _promptEl.style.display = 'none';
    _disposeCharMesh();
    _disposeBlobShadow();
    playerAccount = null;
    canJump = false;
    jumpQueued = false;
    if (scene.fog && prevFogFar !== null) scene.fog.far = prevFogFar;
    prevFogFar = null;

    for (const [refStr, mesh] of Object.entries(sceneObjs)) {
        const ref = parseInt(refStr);
        if (!(ref in playSnapshot)) {
            // Was not loaded by streaming at all during Play
            mesh.visible = true;
            continue;
        }
        if (playOnlyRefs.has(ref)) {
            // Loaded only for Play — remove completely, otherwise
            scene.remove(mesh);
            if (mesh.geometry && !mesh.geometry.userData.sharedMesh) mesh.geometry.dispose();
            delete sceneObjs[ref];
        } else {
            mesh.matrix.copy(playSnapshot[ref]);
            // A Size set by a script during Play is rolled back after Stop (as in Studio)
            if (mesh.userData.partScale0 !== undefined) {
                if (mesh.userData.partScale0) mesh.userData.partScale = mesh.userData.partScale0.clone();
                else delete mesh.userData.partScale;
                delete mesh.userData.partScale0;
                delete loadedObjSize[ref]; // the next Play must read the original Size
            }
            if (mesh.userData.partScale) {
                // the geometry is already real (the mesh was replaced) — don't lose the scale
                const rp = new THREE.Vector3(),
                    rq = new THREE.Quaternion(),
                    rs = new THREE.Vector3();
                mesh.matrix.decompose(rp, rq, rs);
                mesh.matrix.compose(rp, rq, mesh.userData.partScale);
            } else {
                const rp = new THREE.Vector3(),
                    rq = new THREE.Quaternion(),
                    rs = new THREE.Vector3();
                mesh.matrix.decompose(rp, rq, rs);
                mesh.matrix.compose(rp, rq, new THREE.Vector3(1, 1, 1));
            }
            mesh.visible = true; // removed the far render clipping introduced during Play
        }
    }
    playSnapshot = {};
    playOnlyRefs = new Set();
    loadedObjPos = {};
    loadedObjSize = {};

    if (prevCameraState) {
        spherical = prevCameraState.spherical;
        target = prevCameraState.target;
        updateCamera();
        prevCameraState = null;
    }

    document.getElementById('play-btn').textContent = t('tb_play');
    document.getElementById('play-btn').classList.add('green');
    document.getElementById('play-btn').classList.remove('red');
    const padE = document.getElementById('pad-e'),
        padQ = document.getElementById('pad-q');
    if (padE) {
        padE.textContent = '⬆';
        padE.title = t('pad_up_title');
    }
    if (padQ) {
        padQ.style.visibility = 'visible';
    }
    notify(t('notify_stop'));
}

// ============ LUA (Script/LocalScript in Play) ============
let fengariLoadPromise = null;
function ensureFengariLoaded() {
    if (window.fengari) return Promise.resolve(true);
    if (fengariLoadPromise) return fengariLoadPromise;
    fengariLoadPromise = new Promise(resolve => {
        // Try in turn: the local copy (with a cache-bust so that the
        // WebView doesn't return a cached 404/failure from the previous attempt),
        // then the CDN mirrors. The reason for each failure is written to Output.
        const urls = [
            'vendor/fengari-web.js?_=' + Date.now(),
            'https://cdn.jsdelivr.net/npm/fengari-web@0.1.4/dist/fengari-web.js',
            'https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/vendor/fengari-web.js',
        ];
        const tryNext = i => {
            if (i >= urls.length) {
                console.error('[Lua] fengari failed to load from any address');
                resolve(false);
                return;
            }
            const s = document.createElement('script');
            s.src = urls[i];
            s.onload = () => {
                if (window.fengari) {
                    resolve(true);
                    return;
                }
                logLuaOutput('warn', 'fengari: ' + urls[i] + ' loaded, but window.fengari did not appear');
                s.remove();
                tryNext(i + 1);
            };
            s.onerror = () => {
                logLuaOutput('warn', 'fengari: failed to load ' + urls[i]);
                s.remove();
                tryNext(i + 1);
            };
            document.head.appendChild(s);
        };
        tryNext(0);
    });
    return fengariLoadPromise;
}

// Two INDEPENDENT lua_States — like the server and the client in real
let luaServerL = null;
let luaClientL = null;
let luaWaits = []; // [{co, resumeAt}] — coroutines sleeping in wait() (a shared scheduler for both VMs)
let activeTweens = []; // [{ref, propName, from, to, duration, startTime, composite, completedKey}] — see TweenService below
let luaSignalWaits = []; // [{co, ref, evName}] — coroutines sleeping in Event:Wait()/:wait(), see __wait_signal
let luaModuleSourceByRef = {}; // ModuleScript ref -> Source (for require(), see __compile_module)
let luaModuleNameByRef = {}; // ModuleScript ref -> name (for error messages/the chunk name)
let luaOutputLines = []; // {level, text} — for the #lua-output panel

const LUA_PRELUDE = `
-- getfenv/setfenv: Lua 5.1/Luau functions that Lua 5.3 (fengari) lacks (scripts failed with: attempt to call a nil value (global 'getfenv')).
-- 5.3 has no per-function environments, only the _ENV upvalue, so both work through it. getfenv() / getfenv(1) is the
-- environment of the CALLER, getfenv(0) the global one, getfenv(fn) the one of the function fn.
function getfenv(f)
    local fn = f
    if f == nil then
        f = 1
    end
    if type(f) == 'number' then
        if f == 0 then
            return _G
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

Vector3 = {}
Vector3.__index = Vector3
function Vector3.new(x, y, z)
    return setmetatable({ X = x or 0, Y = y or 0, Z = z or 0 }, Vector3)
end
Vector3.__add = function(a, b)
    return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z)
end
Vector3.__sub = function(a, b)
    return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z)
end
Vector3.__mul = function(a, b)
    if type(a) == 'number' then
        return Vector3.new(a * b.X, a * b.Y, a * b.Z)
    end -- 2 * v (used to fail on a.X of a number)
    if type(b) == 'number' then
        return Vector3.new(a.X * b, a.Y * b, a.Z * b)
    end
    return Vector3.new(a.X * b.X, a.Y * b.Y, a.Z * b.Z)
end
Vector3.__unm = function(a)
    return Vector3.new(-a.X, -a.Y, -a.Z)
end
Vector3.__tostring = function(v)
    return v.X .. ', ' .. v.Y .. ', ' .. v.Z
end
function Vector3.new_magnitude(v)
    return math.sqrt(v.X * v.X + v.Y * v.Y + v.Z * v.Z)
end
-- Magnitude/Unit/Dot/Cross/Lerp and division — there used to be only + - * and
-- new_magnitude, because of which v.Magnitude/v.Unit gave nil.
function Vector3.Dot(a, b)
    return a.X * b.X + a.Y * b.Y + a.Z * b.Z
end
function Vector3.Cross(a, b)
    return Vector3.new(a.Y * b.Z - a.Z * b.Y, a.Z * b.X - a.X * b.Z, a.X * b.Y - a.Y * b.X)
end
function Vector3.Lerp(a, b, t)
    return Vector3.new(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t, a.Z + (b.Z - a.Z) * t)
end
Vector3.__div = function(a, b)
    if type(a) == 'number' then
        return Vector3.new(a / b.X, a / b.Y, a / b.Z)
    end
    if type(b) == 'number' then
        return Vector3.new(a.X / b, a.Y / b, a.Z / b)
    end
    return Vector3.new(a.X / b.X, a.Y / b.Y, a.Z / b.Z)
end
Vector3.__eq = function(a, b)
    return a.X == b.X and a.Y == b.Y and a.Z == b.Z
end
Vector3.__index = function(t, k)
    if k == 'Magnitude' or k == 'magnitude' then
        return math.sqrt(t.X * t.X + t.Y * t.Y + t.Z * t.Z)
    end
    if k == 'Unit' or k == 'unit' then
        local m = math.sqrt(t.X * t.X + t.Y * t.Y + t.Z * t.Z)
        if m == 0 then
            return Vector3.new(0, 0, 0)
        end
        return Vector3.new(t.X / m, t.Y / m, t.Z / m)
    end
    return rawget(Vector3, k)
end
Vector3.zero = Vector3.new(0, 0, 0)
Vector3.one = Vector3.new(1, 1, 1)
Vector3.xAxis = Vector3.new(1, 0, 0)
Vector3.yAxis = Vector3.new(0, 1, 0)
Vector3.zAxis = Vector3.new(0, 0, 1)

-- BrickColor: a palette of common Roblox colors (number, name, sRGB). An unknown name/number -> Medium stone grey (as in Roblox).
local __BC_PALETTE = {
    { 1, 'White', 242, 243, 243 },
    { 5, 'Brick yellow', 215, 197, 154 },
    { 9, 'Light reddish violet', 232, 186, 200 },
    { 21, 'Bright red', 196, 40, 28 },
    { 23, 'Bright blue', 13, 105, 172 },
    { 24, 'Bright yellow', 245, 205, 48 },
    { 26, 'Black', 27, 42, 53 },
    { 28, 'Dark green', 40, 127, 71 },
    { 37, 'Bright green', 75, 151, 75 },
    { 38, 'Dark orange', 160, 95, 53 },
    { 45, 'Light blue', 180, 210, 228 },
    { 101, 'Medium red', 218, 134, 122 },
    { 102, 'Medium blue', 110, 153, 202 },
    { 104, 'Bright violet', 107, 50, 124 },
    { 105, 'Br. yellowish orange', 226, 155, 64 },
    { 106, 'Bright orange', 218, 133, 65 },
    { 119, 'Br. yellowish green', 164, 189, 71 },
    { 124, 'Bright reddish violet', 146, 57, 120 },
    { 125, 'Light orange', 234, 184, 146 },
    { 133, 'Neon orange', 213, 115, 61 },
    { 141, 'Earth green', 39, 70, 45 },
    { 192, 'Reddish brown', 105, 64, 40 },
    { 194, 'Medium stone grey', 163, 162, 165 },
    { 199, 'Dark stone grey', 99, 95, 98 },
    { 208, 'Light stone grey', 229, 228, 223 },
    { 217, 'Brown', 124, 92, 70 },
    { 226, 'Cool yellow', 253, 234, 141 },
    { 1001, 'Institutional white', 248, 248, 248 },
    { 1002, 'Mid gray', 205, 205, 205 },
    { 1003, 'Really black', 17, 17, 17 },
    { 1004, 'Really red', 255, 0, 0 },
    { 1005, 'Deep orange', 255, 175, 0 },
    { 1006, 'Alder', 180, 128, 255 },
    { 1007, 'Dusty Rose', 163, 75, 75 },
    { 1008, 'Olive', 193, 190, 66 },
    { 1009, 'New Yeller', 255, 255, 0 },
    { 1010, 'Really blue', 0, 0, 255 },
    { 1011, 'Navy blue', 0, 32, 96 },
    { 1012, 'Deep blue', 33, 84, 185 },
    { 1013, 'Cyan', 4, 175, 236 },
    { 1014, 'CGA brown', 170, 85, 0 },
    { 1015, 'Magenta', 170, 0, 170 },
    { 1016, 'Pink', 255, 102, 204 },
    { 1017, 'Deep orange', 255, 175, 0 },
    { 1018, 'Teal', 18, 238, 212 },
    { 1019, 'Toothpaste', 0, 255, 255 },
    { 1020, 'Lime green', 0, 255, 0 },
    { 1025, 'Pastel orange', 255, 201, 201 },
    { 1026, 'Pastel violet', 177, 167, 255 },
    { 1028, 'Pastel green', 204, 255, 204 },
    { 1029, 'Pastel yellow', 255, 255, 204 },
    { 1030, 'Pastel brown', 255, 204, 153 },
    { 1031, 'Royal purple', 98, 37, 209 },
    { 1032, 'Hot pink', 255, 0, 191 },
}
BrickColor = {}
BrickColor.__index = BrickColor
local function __bc_make(entry)
    local c = Color3.fromRGB(entry[3], entry[4], entry[5])
    return setmetatable({ Number = entry[1], Name = entry[2], Color = c, r = c.R, g = c.G, b = c.B }, BrickColor)
end
local function __bc_by_number(n)
    for i = 1, #__BC_PALETTE do
        local e = __BC_PALETTE[i]
        if e[1] == n then
            return __bc_make(e)
        end
    end
    return __bc_make({ 194, 'Medium stone grey', 163, 162, 165 })
end
local function __bc_by_name(name)
    local want = string.lower(tostring(name))
    for i = 1, #__BC_PALETTE do
        local e = __BC_PALETTE[i]
        if string.lower(e[2]) == want then
            return __bc_make(e)
        end
    end
    return __bc_make({ 194, 'Medium stone grey', 163, 162, 165 })
end
local function __bc_nearest(r, g, b) -- r,g,b in 0..1
    local best, bd = nil, math.huge
    for i = 1, #__BC_PALETTE do
        local e = __BC_PALETTE[i]
        local dr, dg, db = e[3] / 255 - r, e[4] / 255 - g, e[5] / 255 - b
        local d = dr * dr + dg * dg + db * db
        if d < bd then
            bd = d
            best = e
        end
    end
    return __bc_make(best)
end
function BrickColor.new(a, g, b)
    if type(a) == 'number' and g == nil then
        return __bc_by_number(a)
    end
    if type(a) == 'string' then
        return __bc_by_name(a)
    end
    if type(a) == 'table' and rawget(a, 'R') ~= nil then
        return __bc_nearest(a.R, a.G, a.B)
    end
    if type(a) == 'table' and rawget(a, 'Number') ~= nil then
        return a
    end
    if type(a) == 'number' and type(g) == 'number' and type(b) == 'number' then
        return __bc_nearest(a, g, b)
    end
    return __bc_by_number(194)
end
function BrickColor.Random()
    return __bc_make(__BC_PALETTE[math.random(1, #__BC_PALETTE)])
end
BrickColor.random = BrickColor.Random
function BrickColor.palette(i)
    return __bc_make(__BC_PALETTE[((tonumber(i) or 0) % #__BC_PALETTE) + 1])
end
-- BrickColor.Red(), BrickColor.White() ... — by name without spaces
for i = 1, #__BC_PALETTE do
    local e = __BC_PALETTE[i]
    local key = string.gsub(e[2], '[^%w]', '')
    if rawget(BrickColor, key) == nil then
        BrickColor[key] = function()
            return __bc_make(e)
        end
    end
end
BrickColor.Red = function()
    return __bc_by_name('Bright red')
end
BrickColor.Blue = function()
    return __bc_by_name('Bright blue')
end
BrickColor.Yellow = function()
    return __bc_by_name('Bright yellow')
end
BrickColor.Green = function()
    return __bc_by_name('Dark green')
end
BrickColor.Gray = function()
    return __bc_by_name('Medium stone grey')
end
BrickColor.Orange = function()
    return __bc_by_name('Bright orange')
end
BrickColor.__eq = function(x, y)
    return rawget(x, 'Number') == rawget(y, 'Number')
end
BrickColor.__tostring = function(x)
    return rawget(x, 'Name')
end

Color3 = {}
Color3.__index = Color3
function Color3.new(r, g, b)
    return setmetatable({ R = r or 0, G = g or 0, B = b or 0 }, Color3)
end
function Color3.fromRGB(r, g, b)
    return Color3.new((r or 0) / 255, (g or 0) / 255, (b or 0) / 255)
end
function Color3.fromHSV(h, s, v)
    -- The standard HSV->RGB formula (h,s,v in the range 0..1, as in Roblox).
    local i = math.floor(h * 6)
    local f = h * 6 - i
    local p = v * (1 - s)
    local q = v * (1 - f * s)
    local t = v * (1 - (1 - f) * s)
    i = i % 6
    if i == 0 then
        return Color3.new(v, t, p)
    elseif i == 1 then
        return Color3.new(q, v, p)
    elseif i == 2 then
        return Color3.new(p, v, t)
    elseif i == 3 then
        return Color3.new(p, q, v)
    elseif i == 4 then
        return Color3.new(t, p, v)
    else
        return Color3.new(v, p, q)
    end
end
Color3.__tostring = function(c)
    return c.R .. ', ' .. c.G .. ', ' .. c.B
end
Color3.__eq = function(a, b)
    return a.R == b.R and a.G == b.G and a.B == b.B
end
-- c:Lerp(goal, alpha) — linear interpolation of the channels (the method was missing: TVFogEffect failed on attempt to call a nil value (method 'Lerp'))
function Color3.Lerp(a, b, t)
    return Color3.new(a.R + (b.R - a.R) * t, a.G + (b.G - a.G) * t, a.B + (b.B - a.B) * t)
end

-- UDim/UDim2 — only constructors and arithmetic (+/-), enough for
-- the Position/Size of any GUI script. The visual application itself — via
-- __set_prop -> luaTableToJsPropValue on the JS side (see installLuaBridge):
-- it recognizes UDim2 by the shape {X={Scale,Offset}, Y={Scale,Offset}}, so
-- the fields here are named EXACTLY that (not scale/offset).
UDim = {}
UDim.__index = UDim
function UDim.new(scale, offset)
    return setmetatable({ Scale = scale or 0, Offset = offset or 0 }, UDim)
end
UDim.__add = function(a, b)
    return UDim.new(a.Scale + b.Scale, a.Offset + b.Offset)
end
UDim.__sub = function(a, b)
    return UDim.new(a.Scale - b.Scale, a.Offset - b.Offset)
end
UDim.__tostring = function(u)
    return u.Scale .. ', ' .. u.Offset
end

UDim2 = {}
-- UDim2.Width/Height — synonyms of X/Y (in Roblox these are the same UDim); without them scripts failed: attempt to index a nil value (field 'Width')
UDim2.__index = function(t, k)
    if k == 'Width' then
        return rawget(t, 'X')
    elseif k == 'Height' then
        return rawget(t, 'Y')
    end
    return UDim2[k]
end
function UDim2.new(xs, xo, ys, yo)
    return setmetatable({ X = UDim.new(xs or 0, xo or 0), Y = UDim.new(ys or 0, yo or 0) }, UDim2)
end
function UDim2.fromScale(xs, ys)
    return UDim2.new(xs, 0, ys, 0)
end
function UDim2.fromOffset(xo, yo)
    return UDim2.new(0, xo, 0, yo)
end
-- u:Lerp(goal, alpha) — componentwise (Scale and Offset separately)
function UDim2.Lerp(a, g, t)
    return UDim2.new(
        a.X.Scale + (g.X.Scale - a.X.Scale) * t,
        a.X.Offset + (g.X.Offset - a.X.Offset) * t,
        a.Y.Scale + (g.Y.Scale - a.Y.Scale) * t,
        a.Y.Offset + (g.Y.Offset - a.Y.Offset) * t
    )
end
UDim2.__add = function(a, b)
    return UDim2.new(a.X.Scale + b.X.Scale, a.X.Offset + b.X.Offset, a.Y.Scale + b.Y.Scale, a.Y.Offset + b.Y.Offset)
end
UDim2.__sub = function(a, b)
    return UDim2.new(a.X.Scale - b.X.Scale, a.X.Offset - b.X.Offset, a.Y.Scale - b.Y.Scale, a.Y.Offset - b.Y.Offset)
end
UDim2.__tostring = function(u)
    return '{' .. tostring(u.X) .. '}, {' .. tostring(u.Y) .. '}'
end

-- typeof(v) — a Roblox global function: the Lua type for simple values, and for Roblox types — their name
-- ("Instance", "Vector3", "CFrame", "EnumItem"...). It didn't exist at all before: any script with typeof() failed
-- with attempt to call a nil value (global 'typeof').
function typeof(v)
    local t = type(v)
    if t ~= 'table' then
        return t
    end
    local mt = getmetatable(v)
    if mt ~= nil then
        if mt == Vector3 then
            return 'Vector3'
        end
        if mt == Vector2 then
            return 'Vector2'
        end
        if mt == CFrame then
            return 'CFrame'
        end
        if mt == Color3 then
            return 'Color3'
        end
        if mt == UDim2 then
            return 'UDim2'
        end
        if mt == UDim then
            return 'UDim'
        end
        if mt == BrickColor then
            return 'BrickColor'
        end
        if mt == TweenInfo then
            return 'TweenInfo'
        end
        if mt == Random then
            return 'Random'
        end
    end
    if rawget(v, '__ref') ~= nil then
        return 'Instance'
    end
    if rawget(v, 'EnumType') ~= nil then
        return 'EnumItem'
    end
    return 'table'
end
-- RunService:BindToRenderStep keeps its connections here (by binding name)
__render_binds = {}
-- RaycastParams.new() — only a field container (FilterDescendantsInstances/FilterType/...): workspace:Raycast isn't in
-- the app yet, but scripts create the params before the call — without the global they failed on RaycastParams.new
RaycastParams = {}
function RaycastParams.new()
    return {
        FilterDescendantsInstances = {},
        FilterType = 'Exclude',
        IgnoreWater = false,
        RespectCanCollide = false,
        CollisionGroup = 'Default',
        BruteForceAllSlow = false,
    }
end
-- OverlapParams.new() — a field container for workspace:GetPartBoundsInBox/GetPartsInPart/GetPartBoundsInRadius
-- (without the global scripts failed: attempt to index a nil value (global 'OverlapParams')).
OverlapParams = {}
function OverlapParams.new()
    return {
        FilterDescendantsInstances = {},
        FilterType = 'Exclude',
        MaxParts = 0,
        CollisionGroup = 'Default',
        RespectCanCollide = false,
        BruteForceAllSlow = false,
    }
end
-- Random — a Luau class: Random.new(seed) + NextNumber/NextInteger/NextUnitVector/Shuffle/Clone.
-- Its own generator (xorshift32): the same seed gives the same sequence, as in Roblox.
-- Integers in fengari are signed 32-bit, so no 64-bit multipliers and 0xFFFFFFFF masks:
-- we work in signed int32 (left shifts truncate on their own), and take the result without the sign bit.
-- The Random global didn't exist at all before: attempt to index a nil value (global 'Random').
Random = {}
Random.__index = Random
local function __rnd_step(self)
    local x = self._s
    x = x ~ (x << 13)
    x = x ~ (x >> 17)
    x = x ~ (x << 5)
    self._s = x
    return (x & 0x7FFFFFFF) / 2147483648
end
function Random.new(seed)
    seed = math.floor(tonumber(seed) or (os.time() + math.random(0, 999999)))
    local st = seed % 2147483647
    if st == 0 then
        st = 1
    end
    local self = setmetatable({ _s = math.tointeger(st) or 1 }, Random)
    for _ = 1, 4 do
        __rnd_step(self)
    end -- warm-up: close seeds must not give close first numbers
    return self
end
function Random:NextNumber(min, max)
    local r = __rnd_step(self)
    if min == nil then
        return r
    end
    return min + r * (max - min)
end
function Random:NextInteger(min, max)
    return min + math.floor(__rnd_step(self) * (max - min + 1))
end
function Random:NextUnitVector()
    local z = self:NextNumber(-1, 1)
    local a = self:NextNumber(0, 2 * math.pi)
    local r = math.sqrt(1 - z * z)
    return Vector3.new(r * math.cos(a), r * math.sin(a), z)
end
function Random:Shuffle(t)
    for i = #t, 2, -1 do
        local j = self:NextInteger(1, i)
        t[i], t[j] = t[j], t[i]
    end
end
function Random:Clone()
    return setmetatable({ _s = self._s }, Random)
end

-- Luau generic for: "for k, v in tbl do" (without pairs/ipairs).
-- In Lua 5.3 this form tried to CALL the table as an iterator —
-- "attempt to call a table value". The preprocessor (expandGenericFor)
-- wraps the expression after "in" into __geniter(...): a table without
-- __call turns into a next-iteration, everything else (pairs(t),
-- ipairs(t), iterator functions) passes through as is.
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

-- math.clamp/round/sign — Luau extensions that plain Lua 5.3 lacks
-- (see math in fengari, the standard library). They were only in the syntax
-- highlighting list and didn't really exist — "attempt to call a nil
-- value (field 'clamp')" on the very first line of any slider/
-- promo code/whatever handler that uses them (and they are used VERY often —
-- in this map at least in SettingsMenuScript and Plugin.lua).
function math.clamp(x, min, max)
    if x < min then
        return min
    end
    if x > max then
        return max
    end
    return x
end
function math.round(x)
    return math.floor(x + 0.5)
end
function math.sign(x)
    if x > 0 then
        return 1
    elseif x < 0 then
        return -1
    else
        return 0
    end
end

-- Luau standard library extensions that Lua 5.3 (fengari) lacks. They were in the list of known names
-- but weren't implemented: table.find(...) failed with "attempt to call a nil value (field 'find')"
-- right in the elevator's Touched handler — so the lobby didn't open and the UI wasn't shown.
function table.find(t, value, init)
    for i = init or 1, #t do
        if t[i] == value then
            return i
        end
    end
    return nil
end
function table.clone(t)
    local c = {}
    for k, v in pairs(t) do
        c[k] = v
    end
    return setmetatable(c, getmetatable(t))
end
function table.clear(t)
    for k in pairs(t) do
        t[k] = nil
    end
end
function table.create(n, value)
    local t = {}
    if value ~= nil then
        for i = 1, n do
            t[i] = value
        end
    end
    return t
end
-- freeze only marks the table (write protection isn't emulated — the table would have to be swapped for that)
local __frozenTables = setmetatable({}, { __mode = 'k' })
function table.freeze(t)
    __frozenTables[t] = true
    return t
end
function table.isfrozen(t)
    return __frozenTables[t] == true
end
-- string.split(s, sep): the default separator is ",", as in Luau (the separator is a plain string, not a pattern)
function string.split(s, sep)
    sep = sep or ','
    local out, pos = {}, 1
    if sep == '' then
        for i = 1, #s do
            out[i] = s:sub(i, i)
        end
        return out
    end
    while true do
        local a, b = s:find(sep, pos, true)
        if not a then
            out[#out + 1] = s:sub(pos)
            break
        end
        out[#out + 1] = s:sub(pos, a - 1)
        pos = b + 1
    end
    return out
end
-- bit32 (Lua 5.3 has operators but not the library). Integers in fengari are signed 32-bit, while Roblox's bit32 works
-- with unsigned 0..2^32-1: we convert inputs to signed 32-bit (s32) and the result back to unsigned (u32).
local function __s32(x)
    x = x % 4294967296
    if x >= 2147483648 then
        x = x - 4294967296
    end
    return math.tointeger(x) or x
end
local function __u32(x)
    x = x % 4294967296
    return math.tointeger(x) or x
end
bit32 = bit32
    or {
        band = function(a, b, ...)
            local r = __s32(a) & __s32(b)
            for _, v in ipairs({ ... }) do
                r = r & __s32(v)
            end
            return __u32(r)
        end,
        bor = function(a, b, ...)
            local r = __s32(a) | __s32(b)
            for _, v in ipairs({ ... }) do
                r = r | __s32(v)
            end
            return __u32(r)
        end,
        bxor = function(a, b, ...)
            local r = __s32(a) ~ __s32(b)
            for _, v in ipairs({ ... }) do
                r = r ~ __s32(v)
            end
            return __u32(r)
        end,
        bnot = function(a)
            return __u32(~__s32(a))
        end,
        lshift = function(a, n)
            if n >= 32 or n <= -32 then
                return 0
            end
            if n < 0 then
                return __u32(__s32(a) >> -n)
            end
            return __u32(__s32(a) << n)
        end,
        rshift = function(a, n)
            if n >= 32 or n <= -32 then
                return 0
            end
            if n < 0 then
                return __u32(__s32(a) << -n)
            end
            return __u32(__s32(a) >> n)
        end,
        arshift = function(a, n)
            a = __s32(a)
            if n <= 0 then
                return __u32(a << -n)
            end
            if n >= 32 then
                return a < 0 and 4294967295 or 0
            end
            local r = a >> n -- logical shift
            if a < 0 then
                r = r | ~(-1 >> n)
            end -- fill in the high ones
            return __u32(r)
        end,
        btest = function(a, b)
            return (__s32(a) & __s32(b)) ~= 0
        end,
        extract = function(n, f, w)
            w = w or 1
            return __u32((__s32(n) >> f) & ((1 << w) - 1))
        end,
        replace = function(n, v, f, w)
            w = w or 1
            local mask = ((1 << w) - 1) << f
            return __u32((__s32(n) & ~mask) | ((__s32(v) << f) & mask))
        end,
    }

-- CFrame.new(...) — only a constructor + position, WITHOUT full rotation
-- algebra (no "*", no CFrame.Angles with a real effect) — as with
-- reading part.CFrame above (see __get_cframe_vecs), this is a deliberate
-- limitation. camera.CFrame/part.CFrame = CFrame.new(pos) at least
-- transfers the position (see __set_prop), CFrame.new(pos, lookAt) doesn't
-- compute rotation at all (that needs a proper look-at matrix, which isn't
-- here) — a known limitation, we don't pretend it isn't there.
-- Lua 5.3 (fengari) has no math.atan2 — but Roblox/Luau does.
if not math.atan2 then
    math.atan2 = function(y, x)
        return math.atan(y, x)
    end
end
-- Lua 5.3 (fengari): string.format("%d", 3.7) raises «number has no integer representation»; Luau (Roblox) truncates the number
-- (distance labels, timers: string.format("%d м", (a - b).Magnitude) is everywhere). The integer conversions take a float now.
do
    local __fmt = string.format
    string.format = function(f, ...)
        if type(f) ~= 'string' or not f:find('%%[%-%+ #0]*%d*%.?%d*[dixXuoc]') then
            return __fmt(f, ...)
        end
        local args = table.pack(...)
        local idx = 0
        for spec in f:gmatch('%%[%-%+ #0]*%d*%.?%d*(.)') do
            if spec ~= '%%' then
                idx = idx + 1
                local v = args[idx]
                if
                    (
                        spec == 'd'
                        or spec == 'i'
                        or spec == 'x'
                        or spec == 'X'
                        or spec == 'u'
                        or spec == 'o'
                        or spec == 'c'
                    )
                    and type(v) == 'number'
                    and v == v
                    and v ~= math.huge
                    and v ~= -math.huge
                    and math.tointeger(v) == nil
                then
                    args[idx] = v >= 0 and math.floor(v) or math.ceil(v)
                end
            end
        end
        return __fmt(f, table.unpack(args, 1, args.n))
    end
end
CFrame = {}
-- A full CFrame: position + a 3x3 rotation matrix (R00..R22, rows),
-- as in Roblox: RightVector = column 0, UpVector = column 1,
-- LookVector = -column 2. The fields X/Y/Z/Position/lookVector/... are left
-- «flat» because the JS bridge (camera, tweens) reads them directly.
local function _cfNew(x, y, z, a, b, c, d, e, f, g, h, i)
    local p = Vector3.new(x, y, z)
    local lv = Vector3.new(-c, -f, -i)
    local rv = Vector3.new(a, d, g)
    local uv = Vector3.new(b, e, h)
    return setmetatable({
        X = x,
        Y = y,
        Z = z,
        R00 = a,
        R01 = b,
        R02 = c,
        R10 = d,
        R11 = e,
        R12 = f,
        R20 = g,
        R21 = h,
        R22 = i,
        Position = p,
        p = p,
        lookVector = lv,
        LookVector = lv,
        rightVector = rv,
        RightVector = rv,
        upVector = uv,
        UpVector = uv,
        XVector = rv,
        YVector = uv,
        ZVector = Vector3.new(c, f, i), -- the columns of the rotation matrix (ZVector = -LookVector)
    }, CFrame)
end
local function _m3(A, B)
    return {
        A[1] * B[1] + A[2] * B[4] + A[3] * B[7],
        A[1] * B[2] + A[2] * B[5] + A[3] * B[8],
        A[1] * B[3] + A[2] * B[6] + A[3] * B[9],
        A[4] * B[1] + A[5] * B[4] + A[6] * B[7],
        A[4] * B[2] + A[5] * B[5] + A[6] * B[8],
        A[4] * B[3] + A[5] * B[6] + A[6] * B[9],
        A[7] * B[1] + A[8] * B[4] + A[9] * B[7],
        A[7] * B[2] + A[8] * B[5] + A[9] * B[8],
        A[7] * B[3] + A[8] * B[6] + A[9] * B[9],
    }
end
local function _rx(a)
    local c, s = math.cos(a), math.sin(a)
    return { 1, 0, 0, 0, c, -s, 0, s, c }
end
local function _ry(a)
    local c, s = math.cos(a), math.sin(a)
    return { c, 0, s, 0, 1, 0, -s, 0, c }
end
local function _rz(a)
    local c, s = math.cos(a), math.sin(a)
    return { c, -s, 0, s, c, 0, 0, 0, 1 }
end
local function _fromR(x, y, z, M)
    return _cfNew(x, y, z, M[1], M[2], M[3], M[4], M[5], M[6], M[7], M[8], M[9])
end
local function _lookAt(at, tg, up)
    local lx, ly, lz = tg.X - at.X, tg.Y - at.Y, tg.Z - at.Z
    local len = math.sqrt(lx * lx + ly * ly + lz * lz)
    if len < 1e-9 then
        return _cfNew(at.X, at.Y, at.Z, 1, 0, 0, 0, 1, 0, 0, 0, 1)
    end
    lx, ly, lz = lx / len, ly / len, lz / len
    local bx, by, bz = -lx, -ly, -lz
    local ux, uy, uz = 0, 1, 0
    if up then
        ux, uy, uz = up.X, up.Y, up.Z
    end
    local rx, ry, rz = uy * bz - uz * by, uz * bx - ux * bz, ux * by - uy * bx
    local rl = math.sqrt(rx * rx + ry * ry + rz * rz)
    if rl < 1e-6 then
        rx, ry, rz = 1, 0, 0
    else
        rx, ry, rz = rx / rl, ry / rl, rz / rl
    end
    local vx, vy, vz = by * rz - bz * ry, bz * rx - bx * rz, bx * ry - by * rx
    return _cfNew(at.X, at.Y, at.Z, rx, vx, bx, ry, vy, by, rz, vz, bz)
end
local function _isCF(v)
    return type(v) == 'table' and rawget(v, 'R00') ~= nil
end
function CFrame.new(a, b, c, qx, qy, qz, qw, ...)
    if a == nil then
        return _cfNew(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
    end
    if type(a) == 'table' then
        if type(b) == 'table' then
            return _lookAt(a, b)
        end
        return _cfNew(a.X, a.Y, a.Z, 1, 0, 0, 0, 1, 0, 0, 0, 1)
    end
    local rest = { ... }
    if qx ~= nil and qy == nil then -- (just in case) an incomplete set
        return _cfNew(a, b or 0, c or 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
    end
    if qw ~= nil and rest[1] == nil then -- x,y,z, qx,qy,qz,qw
        local n = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
        if n > 0 then
            qx, qy, qz, qw = qx / n, qy / n, qz / n, qw / n
        end
        return _cfNew(
            a,
            b,
            c,
            1 - 2 * (qy * qy + qz * qz),
            2 * (qx * qy - qz * qw),
            2 * (qx * qz + qy * qw),
            2 * (qx * qy + qz * qw),
            1 - 2 * (qx * qx + qz * qz),
            2 * (qy * qz - qx * qw),
            2 * (qx * qz - qy * qw),
            2 * (qy * qz + qx * qw),
            1 - 2 * (qx * qx + qy * qy)
        )
    end
    if rest[1] ~= nil then -- 12 components: x,y,z,R00,R01,R02,R10,R11,R12,R20,R21,R22
        return _cfNew(a, b, c, qx, qy, qz, qw, rest[1], rest[2], rest[3], rest[4], rest[5])
    end
    return _cfNew(a, b or 0, c or 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
end
CFrame.identity = _cfNew(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1)
function CFrame.Angles(rx, ry, rz)
    return _fromR(0, 0, 0, _m3(_m3(_rx(rx or 0), _ry(ry or 0)), _rz(rz or 0)))
end
CFrame.fromEulerAnglesXYZ = CFrame.Angles
function CFrame.fromOrientation(rx, ry, rz)
    return _fromR(0, 0, 0, _m3(_m3(_ry(ry or 0), _rx(rx or 0)), _rz(rz or 0)))
end
CFrame.fromEulerAnglesYXZ = CFrame.fromOrientation
function CFrame.fromAxisAngle(axis, angle)
    local l = math.sqrt(axis.X * axis.X + axis.Y * axis.Y + axis.Z * axis.Z)
    if l < 1e-9 then
        return CFrame.identity
    end
    local x, y, z = axis.X / l, axis.Y / l, axis.Z / l
    local c, s = math.cos(angle), math.sin(angle)
    local t = 1 - c
    return _fromR(0, 0, 0, {
        t * x * x + c,
        t * x * y - s * z,
        t * x * z + s * y,
        t * x * y + s * z,
        t * y * y + c,
        t * y * z - s * x,
        t * x * z - s * y,
        t * y * z + s * x,
        t * z * z + c,
    })
end
function CFrame.lookAt(at, target, up)
    return _lookAt(at, target, up)
end
function CFrame.fromMatrix(pos, vx, vy, vz)
    vz = vz or vx:Cross(vy)
    return _cfNew(pos.X, pos.Y, pos.Z, vx.X, vy.X, vz.X, vx.Y, vy.Y, vz.Y, vx.Z, vy.Z, vz.Z)
end
CFrame.__index = function(t, k)
    local v = rawget(CFrame, k)
    if v ~= nil then
        return v
    end
    if k == 'Rotation' then
        return _cfNew(0, 0, 0, t.R00, t.R01, t.R02, t.R10, t.R11, t.R12, t.R20, t.R21, t.R22)
    end
    return nil
end
CFrame.__mul = function(a, b)
    if _isCF(b) then
        local R = _m3(
            { a.R00, a.R01, a.R02, a.R10, a.R11, a.R12, a.R20, a.R21, a.R22 },
            { b.R00, b.R01, b.R02, b.R10, b.R11, b.R12, b.R20, b.R21, b.R22 }
        )
        return _fromR(
            a.R00 * b.X + a.R01 * b.Y + a.R02 * b.Z + a.X,
            a.R10 * b.X + a.R11 * b.Y + a.R12 * b.Z + a.Y,
            a.R20 * b.X + a.R21 * b.Y + a.R22 * b.Z + a.Z,
            R
        )
    end
    return Vector3.new(
        a.R00 * b.X + a.R01 * b.Y + a.R02 * b.Z + a.X,
        a.R10 * b.X + a.R11 * b.Y + a.R12 * b.Z + a.Y,
        a.R20 * b.X + a.R21 * b.Y + a.R22 * b.Z + a.Z
    )
end
CFrame.__add = function(a, b)
    return _cfNew(a.X + b.X, a.Y + b.Y, a.Z + b.Z, a.R00, a.R01, a.R02, a.R10, a.R11, a.R12, a.R20, a.R21, a.R22)
end
CFrame.__sub = function(a, b)
    return _cfNew(a.X - b.X, a.Y - b.Y, a.Z - b.Z, a.R00, a.R01, a.R02, a.R10, a.R11, a.R12, a.R20, a.R21, a.R22)
end
CFrame.__eq = function(a, b)
    return a.X == b.X
        and a.Y == b.Y
        and a.Z == b.Z
        and a.R00 == b.R00
        and a.R01 == b.R01
        and a.R02 == b.R02
        and a.R10 == b.R10
        and a.R11 == b.R11
        and a.R12 == b.R12
        and a.R20 == b.R20
        and a.R21 == b.R21
        and a.R22 == b.R22
end
CFrame.__tostring = function(c)
    return c.X
        .. ', '
        .. c.Y
        .. ', '
        .. c.Z
        .. ', '
        .. c.R00
        .. ', '
        .. c.R01
        .. ', '
        .. c.R02
        .. ', '
        .. c.R10
        .. ', '
        .. c.R11
        .. ', '
        .. c.R12
        .. ', '
        .. c.R20
        .. ', '
        .. c.R21
        .. ', '
        .. c.R22
end
function CFrame.Inverse(self)
    return _cfNew(
        -(self.R00 * self.X + self.R10 * self.Y + self.R20 * self.Z),
        -(self.R01 * self.X + self.R11 * self.Y + self.R21 * self.Z),
        -(self.R02 * self.X + self.R12 * self.Y + self.R22 * self.Z),
        self.R00,
        self.R10,
        self.R20,
        self.R01,
        self.R11,
        self.R21,
        self.R02,
        self.R12,
        self.R22
    )
end
function CFrame.GetComponents(self)
    return self.X,
        self.Y,
        self.Z,
        self.R00,
        self.R01,
        self.R02,
        self.R10,
        self.R11,
        self.R12,
        self.R20,
        self.R21,
        self.R22
end
CFrame.components = CFrame.GetComponents
function CFrame.ToWorldSpace(self, cf)
    return self * cf
end
function CFrame.ToObjectSpace(self, cf)
    return self:Inverse() * cf
end
function CFrame.PointToWorldSpace(self, v)
    return self * v
end
function CFrame.PointToObjectSpace(self, v)
    return self:Inverse() * v
end
function CFrame.VectorToWorldSpace(self, v)
    return Vector3.new(
        self.R00 * v.X + self.R01 * v.Y + self.R02 * v.Z,
        self.R10 * v.X + self.R11 * v.Y + self.R12 * v.Z,
        self.R20 * v.X + self.R21 * v.Y + self.R22 * v.Z
    )
end
function CFrame.VectorToObjectSpace(self, v)
    return Vector3.new(
        self.R00 * v.X + self.R10 * v.Y + self.R20 * v.Z,
        self.R01 * v.X + self.R11 * v.Y + self.R21 * v.Z,
        self.R02 * v.X + self.R12 * v.Y + self.R22 * v.Z
    )
end
function CFrame.ToEulerAnglesXYZ(self)
    local s = math.max(-1, math.min(1, self.R02))
    local ry = math.asin(s)
    if math.abs(s) < 0.99999 then
        return math.atan2(-self.R12, self.R22), ry, math.atan2(-self.R01, self.R00)
    end
    return math.atan2(self.R21, self.R11), ry, 0
end
function CFrame.ToOrientation(self)
    local s = math.max(-1, math.min(1, -self.R12))
    local rx = math.asin(s)
    if math.abs(s) < 0.99999 then
        return rx, math.atan2(self.R02, self.R22), math.atan2(self.R10, self.R11)
    end
    return rx, math.atan2(-self.R20, self.R00), 0
end
CFrame.ToEulerAnglesYXZ = CFrame.ToOrientation
function CFrame.Orthonormalize(self)
    return self
end
function CFrame.FuzzyEq(self, o, eps)
    eps = eps or 1e-5
    local a = { self:GetComponents() }
    local b = { o:GetComponents() }
    for i = 1, 12 do
        if math.abs(a[i] - b[i]) > eps then
            return false
        end
    end
    return true
end
local function _toQuat(M)
    local tr = M[1] + M[5] + M[9]
    local w, x, y, z
    if tr > 0 then
        local s = math.sqrt(tr + 1) * 2
        w = s / 4
        x = (M[8] - M[6]) / s
        y = (M[3] - M[7]) / s
        z = (M[4] - M[2]) / s
    elseif M[1] > M[5] and M[1] > M[9] then
        local s = math.sqrt(1 + M[1] - M[5] - M[9]) * 2
        w = (M[8] - M[6]) / s
        x = s / 4
        y = (M[2] + M[4]) / s
        z = (M[3] + M[7]) / s
    elseif M[5] > M[9] then
        local s = math.sqrt(1 + M[5] - M[1] - M[9]) * 2
        w = (M[3] - M[7]) / s
        x = (M[2] + M[4]) / s
        y = s / 4
        z = (M[6] + M[8]) / s
    else
        local s = math.sqrt(1 + M[9] - M[1] - M[5]) * 2
        w = (M[4] - M[2]) / s
        x = (M[3] + M[7]) / s
        y = (M[6] + M[8]) / s
        z = s / 4
    end
    return x, y, z, w
end
-- cf:Lerp(goal, alpha) — position linearly, rotation spherically (slerp)
function CFrame.Lerp(self, goal, alpha)
    local x = self.X + (goal.X - self.X) * alpha
    local y = self.Y + (goal.Y - self.Y) * alpha
    local z = self.Z + (goal.Z - self.Z) * alpha
    local ax, ay, az, aw =
        _toQuat({ self.R00, self.R01, self.R02, self.R10, self.R11, self.R12, self.R20, self.R21, self.R22 })
    local bx, by, bz, bw =
        _toQuat({ goal.R00, goal.R01, goal.R02, goal.R10, goal.R11, goal.R12, goal.R20, goal.R21, goal.R22 })
    local dot = ax * bx + ay * by + az * bz + aw * bw
    if dot < 0 then
        bx, by, bz, bw, dot = -bx, -by, -bz, -bw, -dot
    end
    local k0, k1
    if dot > 0.9995 then
        k0, k1 = 1 - alpha, alpha
    else
        local th = math.acos(dot)
        local sn = math.sin(th)
        k0, k1 = math.sin((1 - alpha) * th) / sn, math.sin(alpha * th) / sn
    end
    return CFrame.new(x, y, z, k0 * ax + k1 * bx, k0 * ay + k1 * by, k0 * az + k1 * bz, k0 * aw + k1 * bw)
end

-- NumberSequence/NumberSequenceKeypoint/ColorSequence(Keypoint) — just
-- data (most often for UIGradient/ParticleEmitter). UIGradient has no visual gradient
-- in this engine — these constructors are needed only so that
-- a script doesn't fail ON THE LINE THAT CREATES THEM, not so that the gradient
-- is really visible.
function NumberSequenceKeypoint_new(time, value, envelope)
    return { Time = time, Value = value, Envelope = envelope or 0 }
end
NumberSequenceKeypoint = { new = NumberSequenceKeypoint_new }
function NumberSequence_new(a, b)
    if type(a) == 'table' then
        return { Keypoints = a }
    end
    if b ~= nil then
        return { Keypoints = { NumberSequenceKeypoint_new(0, a), NumberSequenceKeypoint_new(1, b) } }
    end
    return { Keypoints = { NumberSequenceKeypoint_new(0, a), NumberSequenceKeypoint_new(1, a) } }
end
NumberSequence = { new = NumberSequence_new }
function ColorSequenceKeypoint_new(time, value)
    return { Time = time, Value = value }
end
ColorSequenceKeypoint = { new = ColorSequenceKeypoint_new }
function ColorSequence_new(a, b)
    if type(a) == 'table' then
        return { Keypoints = a }
    end
    if b ~= nil then
        return { Keypoints = { ColorSequenceKeypoint_new(0, a), ColorSequenceKeypoint_new(1, b) } }
    end
    return { Keypoints = { ColorSequenceKeypoint_new(0, a), ColorSequenceKeypoint_new(1, a) } }
end
ColorSequence = { new = ColorSequence_new }
-- NumberRange.new(min[, max]) — Min/Max (ParticleEmitter.Lifetime/Speed/..., no effect in the emulator)
function NumberRange_new(min, max)
    return { Min = min or 0, Max = max or min or 0 }
end
NumberRange = { new = NumberRange_new }

-- ===== ParticleEmitters created by scripts (Instance.new("ParticleEmitter")) =====
-- Particles used to be drawn only for emitters read from the place file (/api/particles); an emitter made by a script (the TV's
-- fog, hit sparks...) kept its properties in the Lua-side store and was never drawn. Here the property writes are collected
-- (__pe_note, called from InstanceMT.__newindex), converted to the same shape the file emitters have (ranges {min,max},
-- sequences [{time,value,envelope}] / [{time,r,g,b}], vectors {x,y,z}) and handed to the JS particle system once per frame
-- (__pe_define). ParticleEmitter:Emit() flushes first. Not covered: emitters cloned from file templates (their data is in the file), Orientation.
__PE_PROPS = {
    Enabled = true,
    Rate = true,
    Lifetime = true,
    Speed = true,
    SpreadAngle = true,
    Rotation = true,
    RotSpeed = true,
    Size = true,
    Transparency = true,
    Color = true,
    Squash = true,
    Acceleration = true,
    Drag = true,
    Texture = true,
    LightEmission = true,
    LightInfluence = true,
    Brightness = true,
    EmissionDirection = true,
    LockedToPart = true,
    TimeScale = true,
    ZOffset = true,
    Shape = true,
    VelocityInheritance = true,
    Parent = true,
}
do
    local vals, dirty, scheduled = {}, {}, false
    local NORMAL_ID = { Right = 0, Top = 1, Back = 2, Left = 3, Bottom = 4, Front = 5 }
    local SHAPE = { Box = 0, Sphere = 1, Cylinder = 2, Disc = 3 }
    local function enc(v)
        local t = type(v)
        if t == 'number' then
            if v ~= v or v == math.huge or v == -math.huge then
                return '0'
            end
            return tostring(v)
        end
        if t == 'boolean' then
            return tostring(v)
        end
        if t == 'string' then
            return '"'
                .. (string.gsub(v, '[%c"\\\\]', function(c)
                    return string.format('\\\\u%04x', string.byte(c))
                end))
                .. '"'
        end
        if t == 'table' then
            local out = {}
            if v[1] ~= nil or next(v) == nil then
                for i, x in ipairs(v) do
                    out[i] = enc(x)
                end
                return '[' .. table.concat(out, ',') .. ']'
            end
            for k, x in pairs(v) do
                out[#out + 1] = '"' .. tostring(k) .. '":' .. enc(x)
            end
            return '{' .. table.concat(out, ',') .. '}'
        end
        return 'null'
    end
    local function range(v)
        if type(v) == 'number' then
            return { min = v, max = v }
        end
        if type(v) == 'table' and v.Min ~= nil then
            return { min = v.Min, max = v.Max or v.Min }
        end
        return nil
    end
    local function nseq(v)
        if type(v) == 'number' then
            return v
        end
        if type(v) == 'table' and type(v.Keypoints) == 'table' then
            local o = {}
            for i, kp in ipairs(v.Keypoints) do
                o[i] = { time = kp.Time, value = kp.Value, envelope = kp.Envelope or 0 }
            end
            return o
        end
        return nil
    end
    local function cseq(v)
        if type(v) == 'table' and type(v.Keypoints) == 'table' then
            local o = {}
            for i, kp in ipairs(v.Keypoints) do
                local c = kp.Value
                o[i] = { time = kp.Time, r = c.R, g = c.G, b = c.B }
            end
            return o
        end
        if type(v) == 'table' and v.R ~= nil then
            return { { time = 0, r = v.R, g = v.G, b = v.B }, { time = 1, r = v.R, g = v.G, b = v.B } }
        end
        return nil
    end
    local function build(ref)
        local v = vals[ref] or {}
        -- Roblox defaults: Rate 20, Lifetime 5..10, Speed 5, Enabled
        local p = { Enabled = true, Rate = 20, Lifetime = { min = 5, max = 10 }, Speed = { min = 5, max = 5 } }
        for k, x in pairs(v) do
            if k == 'Enabled' or k == 'LockedToPart' then
                p[k] = x and true or false
            elseif
                k == 'Rate'
                or k == 'Drag'
                or k == 'LightEmission'
                or k == 'LightInfluence'
                or k == 'Brightness'
                or k == 'TimeScale'
                or k == 'ZOffset'
                or k == 'VelocityInheritance'
            then
                if type(x) == 'number' then
                    p[k] = x
                end
            elseif k == 'Texture' then
                if type(x) == 'string' then
                    p[k] = x
                end
            elseif k == 'Lifetime' or k == 'Speed' or k == 'Rotation' or k == 'RotSpeed' then
                local r = range(x)
                if r then
                    p[k] = r
                end
            elseif k == 'SpreadAngle' then
                if type(x) == 'table' and x.X ~= nil then
                    p[k] = { x = x.X, y = x.Y }
                end
            elseif k == 'Acceleration' then
                if type(x) == 'table' and x.X ~= nil then
                    p[k] = { x = x.X, y = x.Y, z = x.Z }
                end
            elseif k == 'Size' or k == 'Transparency' or k == 'Squash' then
                local sq = nseq(x)
                if sq ~= nil then
                    p[k] = sq
                end
            elseif k == 'Color' then
                local sq = cseq(x)
                if sq then
                    p[k] = sq
                end
            elseif k == 'EmissionDirection' then
                local n = type(x) == 'table' and NORMAL_ID[x.Name]
                if n then
                    p[k] = n
                end
            elseif k == 'Shape' then
                local n = type(x) == 'table' and SHAPE[x.Name]
                if n then
                    p[k] = n
                end
            end
        end
        return p
    end
    local function flushRef(ref)
        if not dirty[ref] then
            return
        end
        dirty[ref] = nil
        local ok, js = pcall(function()
            return enc(build(ref))
        end)
        if ok then
            __pe_define(ref, js)
        else
            __emu_warn(
                'pe-encode',
                'ParticleEmitter: could not pass the properties to the particle system: ' .. tostring(js)
            )
        end
    end
    function __pe_flush(ref)
        flushRef(ref)
    end
    function __pe_note(ref, k, v)
        local t = vals[ref]
        if not t then
            t = {}
            vals[ref] = t
        end
        if k ~= 'Parent' then
            t[k] = v
        end
        dirty[ref] = true
        if not scheduled then
            scheduled = true
            task.delay(0, function()
                scheduled = false
                local refs = {}
                for r in pairs(dirty) do
                    refs[#refs + 1] = r
                end
                for _, r in ipairs(refs) do
                    flushRef(r)
                end
            end)
        end
    end
end
