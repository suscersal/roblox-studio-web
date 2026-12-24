        // ============ SELECTION IN THE VIEWPORT: TOP PARENT ============
        // As in Roblox Studio: clicking a part inside a Model selects the topmost Model under Workspace, not the part itself.
        // Clicking again on a part inside an already selected Model goes one level deeper; Alt+click selects the part right away.
        // Folder/Workspace don't count as «groups» (otherwise clicking a part would select the whole folder with hundreds of parts).
        // false — restore the old behavior (exactly the part that was clicked is selected).
        let viewportSelectTopModel = true;
        const _SELECT_GROUP_CLASSES = new Set(['Model', 'Actor', 'Tool', 'Accessory', 'Hat', 'WorldModel']);
        function viewportSelectTarget(hitRef, opts) {
            if (!viewportSelectTopModel || (opts && opts.exact)) return hitRef;
            if (!treeByRef[hitRef] || parentByRef[hitRef] === undefined) return hitRef;   // not in the tree (the avatar etc.)
            if (selectedRefs.has(hitRef)) return hitRef;                                    // this part is already selected explicitly (Explorer / drill-down)
            // chain: [part, parent, ..., root service]
            const chain = [hitRef];
            let p = parentByRef[hitRef], guard = 0;
            while (p !== undefined && p !== null && p !== -1 && guard++ < 200) { chain.push(p); p = parentByRef[p]; }
            const isGroup = (r) => r === hitRef || (treeByRef[r] && _SELECT_GROUP_CLASSES.has(treeByRef[r].cls));
            // clicking again inside a selected Model — one level deeper (without Ctrl/multi-select: there we pick the top)
            if (!(opts && opts.additive) && selectedRef !== null) {
                const i = chain.indexOf(selectedRef);
                if (i > 0) {
                    for (let j = i - 1; j >= 0; j--) if (isGroup(chain[j])) return chain[j];
                }
            }
            // the topmost group under the service (the last element of chain is the service itself, Workspace etc., we don't take it)
            for (let j = chain.length - 2; j >= 0; j--) if (isGroup(chain[j])) return chain[j];
            return hitRef;
        }

        // ============ FIXED PICK ============
        function pick(cx, cy, opts) {
            const vp = document.getElementById('viewport');
            const rect = vp.getBoundingClientRect();
            mouse.x = ((cx - rect.left) / rect.width) * 2 - 1;
            mouse.y = -((cy - rect.top) / rect.height) * 2 + 1;

            // Recreate the raycaster if needed
            if (!raycaster) {
                raycaster = new THREE.Raycaster();
                raycaster.params.Points.threshold = 0.1;
                raycaster.params.Line.threshold = 0.1;
            }

            raycaster.setFromCamera(mouse, camera);

            // Update the object cache for raycasting
            const now = performance.now();
            let objectsToCheck;

            if (now - raycasterCache.lastUpdate > raycasterCache.updateInterval) {
                raycasterCache.objects = Object.values(sceneObjs);
                raycasterCache.lastUpdate = now;
            }
            objectsToCheck = raycasterCache.objects;

            // For low/medium with many objects — an optimization
            if (currentQuality !== 'high' && objectsToCheck.length > 2000) {
                objectsToCheck = objectsToCheck
                    .map(obj => ({
                        obj: obj,
                        dist: obj.position.distanceToSquared(camera.position)
                    }))
                    .sort((a, b) => a.dist - b.dist)
                    .slice(0, 2000)
                    .map(item => item.obj);
            }

            // recursive: true — for plain Meshes without children this does nothing
            const hits = raycaster.intersectObjects(objectsToCheck, true);

            if (hits.length) {
                // The avatar has userData.ref only on the root Group —
                let obj = hits[0].object;
                while (obj && !(obj.userData && obj.userData.ref)) {
                    obj = obj.parent;
                }
                if (obj && obj.userData && obj.userData.ref) {
                    selectRef(viewportSelectTarget(parseInt(obj.userData.ref), opts), opts);
                    return;
                }
            }

            // Missing the object with Ctrl held / in multi-select mode we don't clear the selection.
            if (!(opts && opts.additive)) deselect();
        }

        // WedgePart geometry (wedge/ramp). Roblox convention: BackSurface is +Z
        // (the full rectangular face), FrontSurface is -Z (the height converges to an edge).
        function makeWedgeGeometry(sx, sy, sz) {
            const hx = sx / 2, hy = sy / 2, hz = sz / 2;
            const BBL = [-hx, -hy, hz], BBR = [hx, -hy, hz];
            const BTL = [-hx, hy, hz], BTR = [hx, hy, hz];
            const FBL = [-hx, -hy, -hz], FBR = [hx, -hy, -hz];
            const tris = [
                BBL, BTR, BTL,   // back face (full, +Z)
                BBL, BBR, BTR,
                BBL, FBL, FBR,   // bottom
                BBL, FBR, BBR,
                BBL, BTL, FBL,   // left triangular face
                BBR, FBR, BTR,   // right triangular face
                BTL, FBR, FBL,   // slope
                BTL, BTR, FBR,
            ];
            const positions = new Float32Array(tris.length * 3);
            tris.forEach((v, i) => positions.set(v, i * 3));
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geo.computeVertexNormals();
            return geo;
        }

        // SpecialMesh MeshType.Head — a rounded cylinder (the R6 head), Y axis.
        function makeHeadGeometry(sx, sy, sz, seg) {
            const R = 0.5, rc = 0.22; // edge rounding radius (as a fraction of the size)
            const pts = [new THREE.Vector2(0, -0.5), new THREE.Vector2(R - rc, -0.5)];
            const arcN = 5;
            for (let i = 1; i <= arcN; i++) { // bottom rounding
                const a = -Math.PI / 2 + (i / arcN) * (Math.PI / 2);
                pts.push(new THREE.Vector2(R - rc + Math.cos(a) * rc, -0.5 + rc + Math.sin(a) * rc));
            }
            for (let i = 0; i <= arcN; i++) { // top rounding
                const a = (i / arcN) * (Math.PI / 2);
                pts.push(new THREE.Vector2(R - rc + Math.cos(a) * rc, 0.5 - rc + Math.sin(a) * rc));
            }
            pts.push(new THREE.Vector2(0, 0.5));
            const geo = new THREE.LatheGeometry(pts, Math.max(8, seg));
            geo.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz)); // applyMatrix4 fixes the normals itself
            return geo;
        }
        // Part.Shape = Cylinder: the cylinder axis runs along X (not Y, as with MeshType.Cylinder).
        function makeCylinderXGeometry(sx, sy, sz, seg) {
            const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, Math.max(8, seg));
            geo.rotateZ(Math.PI / 2);
            geo.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz));
            return geo;
        }

        // ============ LOADING REAL MeshPart/SpecialMesh(FileMesh) GEOMETRY ============
        const _meshGeometryCache = {}; // meshId -> Promise<{geometry, size}|null>

        function _parseRobloxMeshV1(text) {
            // v1.00 stores positions at twice the real size, v1.01 stores them as is
            const scale = /^\s*version\s*1\.00/i.test(text) ? 0.5 : 1;
            // BUG that broke at least 514528468 (old
            const body = text.replace(/^\s*version[^\n]*\n?/i, '');
            const nums = body.match(/-?[\d.]+(?:[eE][-+]?\d+)?/g);
            if (!nums || nums.length < 2) return null;
            const numFaces = parseInt(nums[0], 10);
            if (!numFaces) return null;
            const coords = nums.slice(1).map(Number);
            const need = numFaces * 3 * 9; // 3 vertices/face × (pos3+norm3+uv3)
            if (coords.length < need) return null;
            const positions = new Float32Array(numFaces * 9);
            const normals = new Float32Array(numFaces * 9);
            const uvs = new Float32Array(numFaces * 6);
            let ci = 0, pi = 0, ni = 0, ui = 0;
            for (let f = 0; f < numFaces; f++) {
                for (let v = 0; v < 3; v++) {
                    positions[pi++] = coords[ci++] * scale; positions[pi++] = coords[ci++] * scale; positions[pi++] = coords[ci++] * scale;
                    normals[ni++] = coords[ci++]; normals[ni++] = coords[ci++]; normals[ni++] = coords[ci++];
                    uvs[ui++] = coords[ci++]; uvs[ui++] = coords[ci++]; ci++; // the third number of the UV triple is unused. V is NO LONGER flipped — the flip was never confirmed on a real Roblox file (it was only checked against my own synthetic data), and on a real mesh the UV layout came out wrong precisely with it
                }
            }
            return { positions, normals, uvs, indices: null };
        }

        // Exact v2.00 structure (obtained by reverse engineering
        function _tryParseV2At(dv, buf, stub, vertSizeArg, vertOffArg) {
            const numVerts = dv.getUint32(stub, true);
            const numFaces = dv.getUint32(stub + 4, true);
            const vertSize = vertSizeArg || 36, faceSize = 12;
            const vertOff = vertOffArg != null ? vertOffArg : stub + 8;
            if (!numVerts || !numFaces || numVerts > 2_000_000 || numFaces > 2_000_000) return null;
            const needBytes = vertOff + numVerts * vertSize + numFaces * faceSize;
            if (needBytes > buf.byteLength) return null;
            const positions = new Float32Array(numVerts * 3);
            const normals = new Float32Array(numVerts * 3);
            const uvs = new Float32Array(numVerts * 2);
            for (let i = 0; i < numVerts; i++) {
                const base = vertOff + i * vertSize;
                positions[i * 3] = dv.getFloat32(base, true);
                positions[i * 3 + 1] = dv.getFloat32(base + 4, true);
                positions[i * 3 + 2] = dv.getFloat32(base + 8, true);
                normals[i * 3] = dv.getFloat32(base + 12, true);
                normals[i * 3 + 1] = dv.getFloat32(base + 16, true);
                normals[i * 3 + 2] = dv.getFloat32(base + 20, true);
                uvs[i * 2] = dv.getFloat32(base + 24, true);
                uvs[i * 2 + 1] = dv.getFloat32(base + 28, true);
                // base+32..35 — the third number of the UV triple (W), unused.
            }
            const faceOff = vertOff + numVerts * vertSize;
            const indices = new Uint32Array(numFaces * 3);
            for (let i = 0; i < numFaces; i++) {
                const base = faceOff + i * faceSize;
                indices[i * 3] = dv.getUint32(base, true);
                indices[i * 3 + 1] = dv.getUint32(base + 4, true);
                indices[i * 3 + 2] = dv.getUint32(base + 8, true);
            }
            for (let i = 0; i < indices.length; i++) {
                if (indices[i] >= numVerts) return null;
            }
            return { positions, normals, uvs, indices };
        }
        function _tryParseV3(dv, buf, hdrSize, vertSize, nLod) {
            const numVerts = dv.getUint32(8, true), numFaces = dv.getUint32(12, true);
            if (!numVerts || !numFaces || numVerts > 2_000_000 || numFaces > 2_000_000) return null;
            const faceOff = hdrSize + numVerts * vertSize;
            const lodOff = faceOff + numFaces * 12;
            if (lodOff + nLod * 4 > buf.byteLength) return null;
            const positions = new Float32Array(numVerts * 3);
            const normals = new Float32Array(numVerts * 3);
            const uvs = new Float32Array(numVerts * 2);
            for (let i = 0; i < numVerts; i++) {
                const base = hdrSize + i * vertSize;
                for (let k = 0; k < 3; k++) {
                    positions[i * 3 + k] = dv.getFloat32(base + k * 4, true);
                    normals[i * 3 + k] = dv.getFloat32(base + 12 + k * 4, true);
                }
                uvs[i * 2] = dv.getFloat32(base + 24, true);
                uvs[i * 2 + 1] = dv.getFloat32(base + 28, true);
            }
            let f0 = 0, f1 = numFaces;
            if (nLod >= 2) {
                const a = dv.getUint32(lodOff, true), b = dv.getUint32(lodOff + 4, true);
                if (a < b && b <= numFaces) { f0 = a; f1 = b; }
            }
            const indices = new Uint32Array((f1 - f0) * 3);
            for (let i = 0; i < indices.length; i++) {
                indices[i] = dv.getUint32(faceOff + f0 * 12 + i * 4, true);
                if (indices[i] >= numVerts) return null;
            }
            return { positions, normals, uvs, indices };
        }
        function _parseRobloxMeshBinary(buf) {
            const dv = new DataView(buf);
            // 5 bytes — the size confirmed by real documentation
            const dbg = 'bufLen=' + buf.byteLength;
            if (buf.byteLength < 13) { _lastMeshParseFailReason = 'buffer shorter than the minimum v2.00 header (' + dbg + ')'; return null; }
            // v2.00 header: u16 sizeof_Header (=12), u8 sizeof_Vertex (36, or 40 — with a vertex color),
            // u8 sizeof_Face (=12), u32 numVerts, u32 numFaces; vertex data starts at sizeof_Header.
            if (buf.byteLength >= 16) {
                // v3.00 header (16 bytes): u16 sizeof_Header, u8 sizeof_Vertex (40), u8 sizeof_Face (12),
                // u16 sizeof_LodOffset (4), u16 numLodOffsets, u32 numVerts, u32 numFaces. The counters sit at offset 8,
                // not 4 as in v2 — previously v3 went through v2 parsing and failed with «none of the stub variants fit».
                // After the faces come numLodOffsets LOD offsets (face indices): we draw only LOD0 = [lod[0], lod[1]).
                const hs = dv.getUint16(0, true), vs = dv.getUint8(2), fs = dv.getUint8(3);
                const lodSz = dv.getUint16(4, true), nLod = dv.getUint16(6, true);
                if (hs === 16 && vs >= 32 && vs <= 64 && fs === 12 && lodSz === 4) {
                    const r3 = _tryParseV3(dv, buf, hs, vs, nLod);
                    if (r3) return r3;
                }
            }
            if (buf.byteLength >= 12) {
                const hdrSize = dv.getUint16(0, true), vSize = dv.getUint8(2), fSize = dv.getUint8(3);
                if (hdrSize >= 12 && hdrSize <= 64 && vSize >= 32 && vSize <= 64 && fSize === 12) {
                    const result = _tryParseV2At(dv, buf, 4, vSize, hdrSize);
                    if (result) return result;
                }
            }
            for (const stub of [5, 0, 4, 6]) {
                if (stub + 8 > buf.byteLength) continue;
                const result = _tryParseV2At(dv, buf, stub);
                if (result) return result;
            }
            _lastMeshParseFailReason = 'none of the stub variants (5/0/4/6 bytes) fit (' + dbg + ')';
            return null;
        }

        // Formats 4.00/4.01 (and, by the same structure, 5.00/6.00) — with this
        let _lastMeshParseFailReason = '';
        const failedMeshIds = new Set();   // meshes that failed to parse (for the button in Account)
        function _tryParseV4Layout(dv, buf, vertOff, vertSize, numVerts, numFaces, dbg) {
            const faceOff = vertOff + numVerts * vertSize;
            const needBytes = faceOff + numFaces * 12;
            if (needBytes > buf.byteLength) return null; // doesn't fit — definitely not that variant
            const positions = new Float32Array(numVerts * 3);
            const normals = new Float32Array(numVerts * 3);
            const uvs = new Float32Array(numVerts * 2);
            for (let i = 0; i < numVerts; i++) {
                const base = vertOff + i * vertSize;
                positions[i * 3] = dv.getFloat32(base, true);
                positions[i * 3 + 1] = dv.getFloat32(base + 4, true);
                positions[i * 3 + 2] = dv.getFloat32(base + 8, true);
                normals[i * 3] = dv.getFloat32(base + 12, true);
                normals[i * 3 + 1] = dv.getFloat32(base + 16, true);
                normals[i * 3 + 2] = dv.getFloat32(base + 20, true);
                uvs[i * 2] = dv.getFloat32(base + 24, true);
                // ONLY for v4.00+ the V flip is restored:
                uvs[i * 2 + 1] = 1 - dv.getFloat32(base + 28, true);
            }
            const indices = new Uint32Array(numFaces * 3);
            for (let i = 0; i < numFaces; i++) {
                const base = faceOff + i * 12;
                indices[i * 3] = dv.getUint32(base, true);
                indices[i * 3 + 1] = dv.getUint32(base + 4, true);
                indices[i * 3 + 2] = dv.getUint32(base + 8, true);
            }
            // Consistency check:
            for (let i = 0; i < indices.length; i++) {
                if (indices[i] >= numVerts) return null;
            }
            // This check alone turned out NOT to be enough:
            let normalOk = 0, uvOk = 0;
            for (let i = 0; i < numVerts; i++) {
                const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
                const nlen = Math.sqrt(nx * nx + ny * ny + nz * nz);
                if (nlen > 0.5 && nlen < 1.5) normalOk++;
                const u = uvs[i * 2], v = uvs[i * 2 + 1];
                if (u > -0.5 && u < 1.5 && v > -0.5 && v < 1.5) uvOk++;
            }
            if (normalOk / numVerts < 0.7 || uvOk / numVerts < 0.7) return null;
            return { positions, normals, uvs, indices };
        }
        // Exact v4.00/v4.01 layout (verified on real files):
        //   header(24) | vertices numVerts*40 | [envelope numVerts*8, if there are bones] |
        //   faces numFaces*12 | LOD offsets numLODs*u32 | ...
        // Vertex = 40 bytes: pos(12) norm(12) uv(8) tangent(4) color(4).
        // IMPORTANT: numFaces covers the faces of ALL levels of detail one after another, and
        // lods[i]..lods[i+1] is the face range of the i-th LOD. Previously all
        // LODs were drawn at once (coarse copies over LOD0) — hence the «ragged»
        // heads/hats with stripes and texture layering.
        function _tryParseV4Exact(dv, buf, sizeofHeader, numVerts, numFaces, numLODs, numBones) {
            const vertSize = 40;
            const vertOff = sizeofHeader;
            const faceOff = vertOff + numVerts * vertSize + (numBones > 0 ? numVerts * 8 : 0);
            const lodOff = faceOff + numFaces * 12;
            if (lodOff > buf.byteLength) return null;
            let faceStart = 0, faceEnd = numFaces;
            if (numLODs >= 2 && lodOff + numLODs * 4 <= buf.byteLength) {
                const l0 = dv.getUint32(lodOff, true), l1 = dv.getUint32(lodOff + 4, true);
                if (l0 === 0 && l1 > 0 && l1 <= numFaces) { faceStart = l0; faceEnd = l1; }
            }
            const positions = new Float32Array(numVerts * 3);
            const normals = new Float32Array(numVerts * 3);
            const uvs = new Float32Array(numVerts * 2);
            for (let i = 0; i < numVerts; i++) {
                const base = vertOff + i * vertSize;
                positions[i * 3] = dv.getFloat32(base, true);
                positions[i * 3 + 1] = dv.getFloat32(base + 4, true);
                positions[i * 3 + 2] = dv.getFloat32(base + 8, true);
                normals[i * 3] = dv.getFloat32(base + 12, true);
                normals[i * 3 + 1] = dv.getFloat32(base + 16, true);
                normals[i * 3 + 2] = dv.getFloat32(base + 20, true);
                uvs[i * 2] = dv.getFloat32(base + 24, true);
                uvs[i * 2 + 1] = 1 - dv.getFloat32(base + 28, true);
            }
            const n = faceEnd - faceStart;
            const indices = new Uint32Array(n * 3);
            for (let i = 0; i < n; i++) {
                const base = faceOff + (faceStart + i) * 12;
                indices[i * 3] = dv.getUint32(base, true);
                indices[i * 3 + 1] = dv.getUint32(base + 4, true);
                indices[i * 3 + 2] = dv.getUint32(base + 8, true);
            }
            for (let i = 0; i < indices.length; i++) if (indices[i] >= numVerts) return null;
            return { positions, normals, uvs, indices };
        }
        function _parseRobloxMeshV4(buf) {
            if (buf.byteLength < 24) { _lastMeshParseFailReason = 'buffer shorter than 24 bytes (' + buf.byteLength + ')'; return null; }
            const dv = new DataView(buf);
            const sizeofHeader = dv.getUint16(0, true);
            const lodType = dv.getUint16(2, true);
            const numVerts = dv.getUint32(4, true);
            const numFaces = dv.getUint32(8, true);
            const numLODs = dv.getUint16(12, true);
            const numBones = dv.getUint16(14, true);
            const dbg = 'sizeofHeader=' + sizeofHeader + ' lodType=' + lodType + ' numVerts=' + numVerts +
                ' numFaces=' + numFaces + ' numLODs=' + numLODs + ' numBones=' + numBones + ' bufLen=' + buf.byteLength;
            if (sizeofHeader < 24 || sizeofHeader > 64) { _lastMeshParseFailReason = 'sizeofHeader out of range 24-64 (' + dbg + ')'; return null; }
            if (!numVerts || !numFaces || numVerts > 2_000_000 || numFaces > 2_000_000) { _lastMeshParseFailReason = 'numVerts/numFaces are zero or huge (' + dbg + ')'; return null; }
            const exact = _tryParseV4Exact(dv, buf, sizeofHeader, numVerts, numFaces, numLODs, numBones);
            if (exact) return exact;
            // The exact layout didn't fit — the old variant brute force as a fallback.
            // Real diagnostic data from a phone (see
            const vertOffCandidates = numLODs > 0
                ? [sizeofHeader + numLODs * 4, sizeofHeader + numLODs * 8, sizeofHeader]
                : [sizeofHeader];
            const vertSizeCandidates = numBones > 0 ? [44, 48] : [36, 40];
            for (const vertOff of vertOffCandidates) {
                for (const vertSize of vertSizeCandidates) {
                    const result = _tryParseV4Layout(dv, buf, vertOff, vertSize, numVerts, numFaces, dbg);
                    if (result) return result;
                }
            }
            _lastMeshParseFailReason = 'none of the offset/vertex size variants matched (' + dbg +
                ' tried vertOff=[' + vertOffCandidates.join(',') + '] vertSize=[' + vertSizeCandidates.join(',') + '])';
            return null;
        }

        // Zero/NaN normals: normalize(0) is undefined in GLSL. Desktop GPUs usually give 0
        // (the part is just slightly darker), while Mali gives NaN: black triangles and «noise» only on the phone.
        // If a mesh has even one bad normal — recompute them all.
        function _sanitizeNormals(geo) {
            const a = geo.attributes.normal;
            if (!a) { geo.computeVertexNormals(); return; }
            const n = a.array;
            for (let i = 0; i + 2 < n.length; i += 3) {
                if (!(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2] > 1e-6)) {   // catches both 0 and NaN
                    geo.computeVertexNormals();
                    return;
                }
            }
        }

        function _buildGeometryFromParsed(parsed) {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(parsed.positions, 3));
            geo.setAttribute('normal', new THREE.BufferAttribute(parsed.normals, 3));
            geo.setAttribute('uv', new THREE.BufferAttribute(parsed.uvs, 2));
            if (parsed.indices) geo.setIndex(new THREE.BufferAttribute(parsed.indices, 1));
            _sanitizeNormals(geo);
            geo.computeBoundingBox();
            const bb = geo.boundingBox;
            const size = {
                x: Math.max(0.001, bb.max.x - bb.min.x),
                y: Math.max(0.001, bb.max.y - bb.min.y),
                z: Math.max(0.001, bb.max.z - bb.min.z),
            };
            // Mark as shared between several parts with one
            geo.userData.sharedMesh = true;
            return { geometry: geo, size };
        }

        // ============ v7.00 — Draco compression ============
        let _dracoModulePromise = null;
        function _loadDracoModule() {
            if (!_dracoModulePromise) {
                _dracoModulePromise = new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = 'https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_decoder.js';
                    script.onload = () => {
                        if (typeof DracoDecoderModule !== 'function') { reject(new Error('DracoDecoderModule did not appear after the script loaded')); return; }
                        DracoDecoderModule().then(resolve).catch(reject);
                    };
                    script.onerror = () => reject(new Error('failed to load draco_decoder.js from the CDN'));
                    document.head.appendChild(script);
                });
            }
            return _dracoModulePromise;
        }
        function _tryDecodeDracoAt(decoderModule, bytes, offset, length) {
            const decoder = new decoderModule.Decoder();
            const dracoBuffer = new decoderModule.DecoderBuffer();
            try {
                // length — the exact length of the Draco stream from the COREMESH header
                // (see _parseRobloxMeshDraco), if known: previously the "rest of the buffer"
                // was always passed here, so Draco also read
                // the bytes of the next chunk (LODS) as if they were still part of the
                // stream — now we pass exactly as much as specified.
                const end = length != null ? offset + length : bytes.length;
                dracoBuffer.Init(bytes.subarray(offset, end), end - offset);
                const geomType = decoder.GetEncodedGeometryType(dracoBuffer);
                if (geomType !== decoderModule.TRIANGULAR_MESH) return null;
                const mesh = new decoderModule.Mesh();
                const status = decoder.DecodeBufferToMesh(dracoBuffer, mesh);
                if (!status.ok() || mesh.num_faces() <= 0 || mesh.num_points() <= 0) {
                    decoderModule.destroy(mesh);
                    return null;
                }
                const numPoints = mesh.num_points();
                const numFaces = mesh.num_faces();
                function readAttr(attrType, numComponents) {
                    const attrId = decoder.GetAttributeId(mesh, attrType);
                    if (attrId < 0) return null;
                    const attr = decoder.GetAttribute(mesh, attrId);
                    const out = new decoderModule.DracoFloat32Array();
                    decoder.GetAttributeFloatForAllPoints(mesh, attr, out);
                    const arr = new Float32Array(numPoints * numComponents);
                    for (let i = 0; i < arr.length; i++) arr[i] = out.GetValue(i);
                    decoderModule.destroy(out);
                    return arr;
                }
                const positions = readAttr(decoderModule.POSITION, 3);
                const normalsRaw = readAttr(decoderModule.NORMAL, 3);
                const uvsRaw = readAttr(decoderModule.TEX_COORD, 2);
                if (!positions) { decoderModule.destroy(mesh); return null; }
                const normals = normalsRaw || new Float32Array(numPoints * 3);
                const uvs = uvsRaw || new Float32Array(numPoints * 2);
                // As in v4.x: in Roblox the V origin is at the top, in three.js (flipY=true
                // in TextureLoader) — at the bottom. v4 had the flip, Draco (v7)
                // didn't — hence the wrong UV layout on v7 meshes.
                if (uvsRaw) for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i];
                const faceBuf = new decoderModule.DracoInt32Array();
                const indices = new Uint32Array(numFaces * 3);
                for (let i = 0; i < numFaces; i++) {
                    decoder.GetFaceFromMesh(mesh, i, faceBuf);
                    indices[i * 3] = faceBuf.GetValue(0);
                    indices[i * 3 + 1] = faceBuf.GetValue(1);
                    indices[i * 3 + 2] = faceBuf.GetValue(2);
                }
                decoderModule.destroy(faceBuf);
                decoderModule.destroy(mesh);
                return { positions, normals, uvs, indices };
            } finally {
                decoderModule.destroy(decoder);
                decoderModule.destroy(dracoBuffer);
            }
        }
        // v7.00 is NOT simply "a header + a pure Draco stream", as I used to
        // guess: it is a chunked format (like Roblox's other binary formats),
        // the Draco data lies inside the COREMESH chunk, and a separate
        // LODS chunk sets the face range of a particular level of detail.
        // The «ragged» geometry edges in the screenshots most likely come from
        // ALL levels of detail being decoded and drawn at once, on top of
        // each other, because LODS is ignored — not from the vertex traversal order
        // (DoubleSide in the previous edit masked part of the symptom, not
        // the cause). The exact chunk structure is not confirmed — we look for
        // the real "DRACO" signature and chunk names by bytes instead of
        // blind offset brute force, and log what was found to Output: that is
        // enough to get exact numbers with one message for
        // the next step (LODS parsing), instead of guessing blindly.
        function _findBytes(haystack, needle, from) {
            outer: for (let i = from || 0; i <= haystack.length - needle.length; i++) {
                for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
                return i;
            }
            return -1;
        }
        function _findAllBytes(haystack, needle) {
            const out = [];
            let from = 0;
            while (true) {
                const i = _findBytes(haystack, needle, from);
                if (i < 0) break;
                out.push(i);
                from = i + 1;
            }
            return out;
        }
        // The LODS chunk comes right after COREMESH: 8 bytes name, u32 version, u32 size,
        // then the data. The exact format is not confirmed, so we look in the data
        // for an increasing u32 sequence that starts with 0 and
        // ends with the mesh's face count — those are the LOD offsets. Returns
        // the LOD0 face count or null (then all faces are drawn, as before).
        function _findLod0FaceCount(bytes, chunkStart, numFaces) {
            if (chunkStart < 0 || chunkStart + 16 > bytes.length) return null;
            const name = new TextDecoder('latin1').decode(bytes.subarray(chunkStart, chunkStart + 4));
            if (name !== 'LODS') return null;
            const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const size = dv.getUint32(chunkStart + 12, true);
            const dataStart = chunkStart + 16;
            const dataEnd = Math.min(bytes.length, dataStart + size);
            for (let p = dataStart; p + 8 <= dataEnd; p++) {
                if (dv.getUint32(p, true) !== 0) continue;
                const seq = [0];
                let q = p + 4, prev = 0;
                while (q + 4 <= dataEnd && seq.length < 16) {
                    const v = dv.getUint32(q, true);
                    if (v < prev || v > numFaces) break;
                    seq.push(v); prev = v; q += 4;
                    if (v === numFaces) break;
                }
                if (seq.length >= 2 && seq[seq.length - 1] === numFaces && seq[1] > 0) return seq[1];
            }
            return null;
        }
        // v7.00, COREMESH version 1 — an UNCOMPRESSED chunk (Draco is version 2).
        // Layout (confirmed on a real file): "COREMESH"(8) +
        // u32 version + u32 size + u32 numVerts, then numVerts vertices of 40 bytes
        // (pos f32x3, normal f32x3, uv f32x2, tangent 4 bytes, color 4 bytes),
        // then u32 numFaces and numFaces*3 u32 indices. Chunk size =
        // 4 + numVerts*40 + 4 + numFaces*12. The LODS chunk follows.
        function _parseRobloxMeshV7Raw(bodyBytes) {
            const dv = new DataView(bodyBytes.buffer, bodyBytes.byteOffset, bodyBytes.byteLength);
            const chunkSize = dv.getUint32(12, true);
            const numVerts = dv.getUint32(16, true);
            const vertStart = 20;
            const facesStart = vertStart + numVerts * 40;
            if (!numVerts || numVerts > 2_000_000 || facesStart + 4 > bodyBytes.length) {
                _lastMeshParseFailReason = 'v7 raw: invalid numVerts=' + numVerts + ' (bufLen=' + bodyBytes.length + ')';
                return null;
            }
            const numFaces = dv.getUint32(facesStart, true);
            const idxStart = facesStart + 4;
            if (!numFaces || numFaces > 2_000_000 || idxStart + numFaces * 12 > bodyBytes.length) {
                _lastMeshParseFailReason = 'v7 raw: invalid numFaces=' + numFaces + ' (bufLen=' + bodyBytes.length + ')';
                return null;
            }
            const positions = new Float32Array(numVerts * 3);
            const normals = new Float32Array(numVerts * 3);
            const uvs = new Float32Array(numVerts * 2);
            for (let i = 0; i < numVerts; i++) {
                const o = vertStart + i * 40;
                positions[i * 3] = dv.getFloat32(o, true);
                positions[i * 3 + 1] = dv.getFloat32(o + 4, true);
                positions[i * 3 + 2] = dv.getFloat32(o + 8, true);
                normals[i * 3] = dv.getFloat32(o + 12, true);
                normals[i * 3 + 1] = dv.getFloat32(o + 16, true);
                normals[i * 3 + 2] = dv.getFloat32(o + 20, true);
                uvs[i * 2] = dv.getFloat32(o + 24, true);
                // As in v4/Draco: V is at the top in Roblox, at the bottom in three.js.
                uvs[i * 2 + 1] = 1 - dv.getFloat32(o + 28, true);
            }
            const indices = new Uint32Array(numFaces * 3);
            for (let i = 0; i < indices.length; i++) {
                const v = dv.getUint32(idxStart + i * 4, true);
                if (v >= numVerts) { _lastMeshParseFailReason = 'v7 raw: index ' + v + ' >= numVerts ' + numVerts; return null; }
                indices[i] = v;
            }
            const lod0 = _findLod0FaceCount(bodyBytes, 16 + chunkSize, numFaces);
            const out = (lod0 && lod0 < numFaces) ? indices.subarray(0, lod0 * 3) : indices;
            return { positions, normals, uvs, indices: out };
        }
        async function _parseRobloxMeshDraco(bodyBytes) {
            if (bodyBytes.length >= 20 && new TextDecoder('latin1').decode(bodyBytes.subarray(0, 8)) === 'COREMESH' &&
                new DataView(bodyBytes.buffer, bodyBytes.byteOffset, bodyBytes.byteLength).getUint32(8, true) === 1) {
                return _parseRobloxMeshV7Raw(bodyBytes);
            }
            let decoderModule;
            try {
                decoderModule = await _loadDracoModule();
            } catch (e) {
                _lastMeshParseFailReason = 'failed to load the Draco decoder (' + e.message + ')';
                return null;
            }
            const dv = new DataView(bodyBytes.buffer, bodyBytes.byteOffset, bodyBytes.byteLength);
            // COREMESH chunk header — confirmed live on two
            // real files (see diagnostics): 8 bytes name "COREMESH",
            // then 3×uint32 — [flag/version=2, Draco_length+4, Draco_length].
            // The Draco stream itself starts RIGHT after this 20-byte
            // header and lasts exactly the third field's number of bytes — previously there
            // was no exact length, the decoder got the "rest of the buffer" and could
            // read bytes of the next chunk (LODS) as part of the stream.
            const ascii = new TextDecoder('latin1').decode(bodyBytes.subarray(0, Math.min(64, bodyBytes.length)));
            let dracoOffset = 20, dracoLength = null;
            if (ascii.startsWith('COREMESH') && bodyBytes.length >= 20) {
                dracoLength = dv.getUint32(16, true);
            } else {
                // The structure wasn't confirmed for this particular file —
                // look for the "DRACO" signature by bytes as a fallback,
                // without an exact length (the decoder will get the "rest of the buffer").
                const found = _findBytes(bodyBytes, [0x44, 0x52, 0x41, 0x43, 0x4F], 0);
                if (found < 0) {
                    _lastMeshParseFailReason = 'found neither the COREMESH header nor the DRACO signature';
                    return null;
                }
                dracoOffset = found;
            }
            try {
                const result = _tryDecodeDracoAt(decoderModule, bodyBytes, dracoOffset, dracoLength);
                if (result) {
                    // Keep only the LOD0 faces — otherwise the coarse LODs are drawn on top.
                    if (dracoLength != null) {
                        const totalFaces = result.indices.length / 3;
                        const lod0 = _findLod0FaceCount(bodyBytes, dracoOffset + dracoLength, totalFaces);
                        if (lod0 && lod0 < totalFaces) {
                            result.indices = result.indices.subarray(0, lod0 * 3);
                            logLuaOutput('info', t('log_draco_lod0', { n: lod0, total: totalFaces }));
                        }
                    }
                    return result;
                }
            } catch (e) {
                _lastMeshParseFailReason = 'Draco decoder threw an exception: ' + e.message;
                return null;
            }
            // The declared length/offset didn't fit (e.g. length 4 for a service chunk) — look for the
            // "DRACO" signature in the body and try to decode from it, without an exact length.
            try {
                let from = 0;
                for (;;) {
                    const found = _findBytes(bodyBytes, [0x44, 0x52, 0x41, 0x43, 0x4F], from);
                    if (found < 0) break;
                    if (found !== dracoOffset) {
                        const result = _tryDecodeDracoAt(decoderModule, bodyBytes, found, null);
                        if (result) return result;
                    }
                    from = found + 1;
                }
            } catch (e) { emuWarn('swallow:L2558', 'block near script.js:2558: ' + _errText(e) + ' (falling back to the message below)'); }
            _lastMeshParseFailReason = 'Draco decoder could not parse the stream at offset ' + dracoOffset +
                (dracoLength != null ? (', length ' + dracoLength) : '') + ' (the DRACO signature search didn\'t help either)';
            return null;
        }

        // Real meshes: loaded / failed / in flight — shown at the end of the FPS line
        const _meshStats = { ok: 0, fail: 0, pending: 0 };
        async function loadRealMeshGeometry(meshId) {
            if (_meshGeometryCache[meshId]) return _meshGeometryCache[meshId];
            const p = (async () => {
                try {
                    const resp = await fetch('/api/asset-proxy?id=' + meshId);
                    if (!resp.ok) throw new Error('HTTP ' + resp.status);
                    const buf = await resp.arrayBuffer();
                    const head = new TextDecoder('ascii').decode(buf.slice(0, 16));
                    const m = /version[ ]?([\d.]+)/i.exec(head);
                    const version = m ? m[1] : null;
                    let parsed = null;
                    if (version === '1.00' || version === '1.01') {
                        parsed = _parseRobloxMeshV1(new TextDecoder('utf-8').decode(buf));
                    } else if (version === '2.00' || version === '3.00' || version === '4.00' || version === '4.01' || version === '5.00' || version === '6.00') {
                        // Text header "version X.XX\n" (or "\r\n")
                        const bytes = new Uint8Array(buf);
                        let nl = bytes.indexOf(10);
                        let bodyStart = nl + 1;
                        const body = buf.slice(bodyStart);
                        parsed = (version === '2.00' || version === '3.00')
                            ? _parseRobloxMeshBinary(body)
                            : _parseRobloxMeshV4(body);
                    } else if (version === '7.00') {
                        const bytes = new Uint8Array(buf);
                        const nl = bytes.indexOf(10);
                        parsed = await _parseRobloxMeshDraco(bytes.subarray(nl + 1));
                    } else if (new TextDecoder('ascii').decode(buf.slice(0, 8)) === '<roblox!') {
                        // The asset is an rbxm container (a union uploaded as a model): the server pulls the union geometry out of it
                        const rr = await fetch('/api/asset-rbxm-mesh?id=' + meshId);
                        const d = await rr.json().catch(() => ({}));
                        if (!rr.ok) throw new Error('rbxm container: ' + (d.error || ('HTTP ' + rr.status)));
                        if (d.meshId) {   // the container holds a MeshPart: its mesh is a separate asset
                            const inner = await loadRealMeshGeometry(d.meshId);
                            if (!inner) throw new Error('rbxm container -> MeshPart mesh ' + d.meshId + ' failed to load');
                            return inner;
                        }
                        const n = d.position.length / 3;
                        parsed = { positions: new Float32Array(d.position), normals: new Float32Array(d.normal), uvs: new Float32Array(n * 2), indices: null };
                    } else {
                        failedMeshIds.add(String(meshId));
                        // version == null: the body has no "version X.XX" header (a CSGMDL union asset, an HTML error page, ...) - we show
                        // the first bytes so that the log says what actually arrived, instead of a bare "?"
                        const _hb = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
                        const _magic = Array.from(_hb).map(b => (b >= 32 && b < 127) ? String.fromCharCode(b) : '.').join('');
                        const _hex = Array.from(_hb).map(b => b.toString(16).padStart(2, '0')).join(' ');
                        logLuaOutput('warn', 'Mesh ' + meshId + ': format "' + (version || '?') + '" is not supported yet (' + buf.byteLength + ' bytes, starts with "' + _magic + '" / ' + _hex + '), using an approximation');
                        return null;
                    }
                    if (!parsed) {
                        failedMeshIds.add(String(meshId));
                        logLuaOutput('warn', 'Mesh ' + meshId + ' (version "' + version + '"): could not parse — ' + (_lastMeshParseFailReason || 'unknown reason') + ', using an approximation');
                        return null;
                    }
                    return _buildGeometryFromParsed(parsed);
                } catch (e) {
                    logLuaOutput('warn', t('log_mesh_load_failed', { id: meshId, msg: e.message }));
                    return null;
                }
            })();
            _meshGeometryCache[meshId] = p;
            _meshStats.pending++;
            p.then((r) => { _meshStats.pending--; if (r) _meshStats.ok++; else _meshStats.fail++; }, () => { _meshStats.pending--; _meshStats.fail++; });
            return p;
        }

        // Asynchronously replaces the box approximation with the real geometry when
        // How many real meshes/textures are currently loading over the network — Play
        // waits until the counter is empty (see waitForPendingModelLoads),
        // so that the player model (and the rest of the scene) appears all at once,
        // like when downloading an avatar, and not in pieces during
        // the game.
        let _pendingModelLoads = 0;
        function _trackLoad(promiseLike) {
            _pendingModelLoads++;
            const done = () => { _pendingModelLoads = Math.max(0, _pendingModelLoads - 1); };
            promiseLike.then(done, done);
        }
        function waitForPendingModelLoads(maxMs) {
            const start = performance.now();
            return new Promise((resolve) => {
                (function poll() {
                    if (_pendingModelLoads <= 0 || performance.now() - start > maxMs) { resolve(); return; }
                    setTimeout(poll, 50);
                })();
            });
        }
        // ============ UnionOperation: real geometry (the part minus Negate) ============
        // The server returns a ready mesh from SolidMeshHolder (see /api/union_mesh);
        // coordinates are local, at real size (Size is already "baked in"), so
        // no scaling is needed — just replace the geometry of the box approximation.
        // No mesh / format not parsed (404) — the box by Size remains.
        function applyUnionTrimesh(body, mesh) {
            const verts = mesh && mesh.userData && mesh.userData.unionTrimeshVerts;
            if (!verts || !body || body.__unionTrimesh || body.mass !== 0 || !body.shapes.length) return;
            const inds = new Array(verts.length / 3);
            for (let q = 0; q < inds.length; q++) inds[q] = q;
            body.shapes.length = 0; body.shapeOffsets.length = 0; body.shapeOrientations.length = 0;
            body.addShape(new CANNON.Trimesh(verts, inds));
            body.updateBoundingRadius();
            body.aabbNeedsUpdate = true;
            body.__unionTrimesh = true;
        }
        let _unionGeoCache = {}; // ref -> Promise<BufferGeometry|null>; reset in reloadScene
        function loadUnionGeometry(ref) {
            // a union clone (room/fridge from a template) — a virtual ref, not on the server: take the original's mesh
            if (typeof luaCloneOrigin !== 'undefined' && luaCloneOrigin[ref] !== undefined) ref = luaCloneOrigin[ref];
            if (_unionGeoCache[ref]) return _unionGeoCache[ref];
            const p = (async () => {
                try {
                    const resp = await fetch('/api/union_mesh?ref=' + ref);
                    if (!resp.ok) return null;
                    const d = await resp.json();
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(d.position), 3));
                    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(d.normal), 3));
                    _sanitizeNormals(geo);
                    geo.computeBoundingBox();
                    geo.computeBoundingSphere();
                    geo.userData.sharedMesh = true; // not disposed when the scene is cleared (shared cache)
                    return geo;
                } catch (e) {
                    return null;
                }
            })();
            _unionGeoCache[ref] = p;
            return p;
        }
        function scheduleUnionMeshSwap(o, mesh) {
            const p = loadUnionGeometry(o.ref).then((geo) => {
                if (!geo) return;
                if (sceneObjs[o.ref] !== mesh) return; // the object has already been replaced/deleted
                mesh.geometry = geo;
                // A material array (a Decal on one box face) without groups won't render on union geometry:
                // triangles facing the decal's face get planar UVs and the texture
                // material (group 1), the rest get the base one (group 0).
                if (Array.isArray(mesh.material) && mesh.material.length === 6) {
                    const mats = mesh.material;
                    const ti = mats.findIndex(m => m && m.map);
                    const base = mats.find(m => m && !m.map) || mats[0];
                    if (ti < 0) {
                        mesh.material = base;
                    } else {
                        const AX = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]][ti];
                        const src = geo.attributes.position.array, nsrc = geo.attributes.normal ? geo.attributes.normal.array : null;
                        const triN = src.length / 9, hit = [], rest = [];
                        for (let t = 0; t < triN; t++) {
                            const o9 = t * 9;
                            const ux = src[o9 + 3] - src[o9], uy = src[o9 + 4] - src[o9 + 1], uz = src[o9 + 5] - src[o9 + 2];
                            const vx = src[o9 + 6] - src[o9], vy = src[o9 + 7] - src[o9 + 1], vz = src[o9 + 8] - src[o9 + 2];
                            let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                            const ln = Math.hypot(nx, ny, nz) || 1;
                            (((nx * AX[0] + ny * AX[1] + nz * AX[2]) / ln) > 0.9 ? hit : rest).push(t);
                        }
                        const order = hit.concat(rest);
                        const P = new Float32Array(src.length), N = new Float32Array(src.length), UV = new Float32Array(triN * 6);
                        const sx = o.sx || 1, sy = o.sy || 1, sz = o.sz || 1;
                        order.forEach((t, k) => {
                            for (let c = 0; c < 3; c++) {
                                const si = t * 9 + c * 3, di = k * 9 + c * 3;
                                P[di] = src[si]; P[di + 1] = src[si + 1]; P[di + 2] = src[si + 2];
                                if (nsrc) { N[di] = nsrc[si]; N[di + 1] = nsrc[si + 1]; N[di + 2] = nsrc[si + 2]; }
                                const x = P[di], y = P[di + 1], z = P[di + 2];
                                let u, v;   // same as THREE.BoxGeometry for the corresponding face
                                if (ti === 0) { u = -z / sz + 0.5; v = y / sy + 0.5; }
                                else if (ti === 1) { u = z / sz + 0.5; v = y / sy + 0.5; }
                                else if (ti === 2) { u = x / sx + 0.5; v = -z / sz + 0.5; }
                                else if (ti === 3) { u = x / sx + 0.5; v = z / sz + 0.5; }
                                else if (ti === 4) { u = x / sx + 0.5; v = y / sy + 0.5; }
                                else { u = -x / sx + 0.5; v = y / sy + 0.5; }
                                UV[k * 6 + c * 2] = u; UV[k * 6 + c * 2 + 1] = v;
                            }
                        });
                        const g2 = new THREE.BufferGeometry();
                        g2.setAttribute('position', new THREE.BufferAttribute(P, 3));
                        g2.setAttribute('normal', new THREE.BufferAttribute(nsrc ? N : P.slice(), 3));
                        g2.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
                        if (hit.length) g2.addGroup(0, hit.length * 3, 1);
                        if (rest.length) g2.addGroup(hit.length * 3, rest.length * 3, 0);
                        if (!nsrc) g2.computeVertexNormals();
                        mesh.geometry = g2;
                        mesh.material = [base, mats[ti]];
                    }
                }
                // The inner surface of the cut-out (the one that «looks» into
                // the cavity) is visible ONLY if the material draws both sides —
                // the box placeholder's material is shared (matCache) and by default
                // single-sided: from outside the notch/hole didn't read (a solid
                // part), although the geometry inside was already correct. Clone
                // the material (the shared cache must not be touched) and enable DoubleSide
                // only for real union meshes.
                const applyDoubleSide = (m) => {
                    if (m.side === THREE.DoubleSide) return m;
                    const c = m.clone();
                    c.side = THREE.DoubleSide;
                    return c;
                };
                mesh.material = Array.isArray(mesh.material)
                    ? mesh.material.map(applyDoubleSide)
                    : applyDoubleSide(mesh.material);
                // Whether the union is hollow (fridge, wardrobe, room): the mesh volume is noticeably smaller than the
                // volume of the bounding box. A union's physics is a solid box, and a player
                // teleported inside was pushed outside.
                try {
                    const pa = geo.attributes && geo.attributes.position;
                    if (pa && pa.count >= 12) {
                        let vol = 0;
                        const idx = geo.index;
                        const tri = idx ? idx.count / 3 : pa.count / 3;
                        for (let t = 0; t < tri; t++) {
                            const ia = idx ? idx.getX(t * 3) : t * 3, ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
                            const ax = pa.getX(ia), ay = pa.getY(ia), az = pa.getZ(ia);
                            const bx = pa.getX(ib), by = pa.getY(ib), bz = pa.getZ(ib);
                            const cx = pa.getX(ic), cy = pa.getY(ic), cz = pa.getZ(ic);
                            vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
                        }
                        geo.computeBoundingBox();
                        const bb = geo.boundingBox;
                        const boxVol = (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z);
                        const ratio = boxVol > 0 ? Math.abs(vol) / boxVol : 1;
                        // Any cut-out (a wall opening, a room): a solid box doesn't let you through the hole —
                        // the real geometry becomes the collider (see applyUnionTrimesh).
                        // Trimesh in cannon.js stores indices as Int16, hence the limit of ~10,000 triangles.
                        if (ratio < 0.98 && tri <= 10000 && !idx) {
                            mesh.userData.unionTrimeshVerts = Array.from(pa.array);
                            applyUnionTrimesh(physicsBodies[o.ref], mesh);
                        } else if (ratio < 0.75) luaHollowUnions.add(o.ref);
                    }
                } catch (e) { emuWarn('swallow:L2769', 'block near script.js:2769: ' + _errText(e) + ''); }
            });
            _trackLoad(p);
        }

        // A MeshPart with an opening (door frame, arch, ring): physics by default is a solid box by Size, and you
        // can't get through the opening. If the real geometry has a through hole (a ray through the center along some axis
        // hits nothing), a static part gets a Trimesh collider from the mesh itself — as with unions.
        // Dynamic parts (mass>0) keep the box: cannon.js 0.6 has no «box — trimesh» collision.
        function _meshPartHasHole(geo) {
            geo.computeBoundingBox();
            const bb = geo.boundingBox, size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
            const tmp = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
            tmp.updateMatrixWorld(true);
            const rc = new THREE.Raycaster();
            const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
            try {
                for (let i = 0; i < 3; i++) {
                    const len = size.length() + 2;
                    rc.set(c.clone().addScaledVector(axes[i], -len), axes[i]);
                    rc.far = len * 2;
                    if (!rc.intersectObject(tmp, false).length) return true;
                }
            } finally { tmp.material.dispose(); }
            return false;
        }
        function maybeMeshPartTrimesh(o, mesh, geo, scale) {
            try {
                if (!geo || !geo.attributes || !geo.attributes.position || mesh.userData.anchoredFlag === false) return;
                const pa = geo.attributes.position, idx = geo.index;
                const tri = idx ? idx.count / 3 : pa.count / 3;
                if (tri < 4 || tri > 10000) return;      // Trimesh indices in cannon — Int16
                if (geo.userData.hasHole === undefined) geo.userData.hasHole = _meshPartHasHole(geo);   // geometry shared by many parts — compute once
                if (!geo.userData.hasHole) return;
                const verts = new Array(tri * 9);
                for (let t = 0; t < tri * 3; t++) {
                    const i = idx ? idx.getX(t) : t;
                    verts[t * 3] = pa.getX(i) * scale.x; verts[t * 3 + 1] = pa.getY(i) * scale.y; verts[t * 3 + 2] = pa.getZ(i) * scale.z;
                }
                mesh.userData.unionTrimeshVerts = verts;        // addPhysicsBodyForObj will pick it up too if there is no body yet
                applyUnionTrimesh(physicsBodies[o.ref], mesh);
            } catch (e) { emuWarn('swallow:meshpart-trimesh', 'MeshPart trimesh: ' + _errText(e)); }
        }

        // refs of hollow unions + a «ghost»: while the player's center is inside the union's bounds,
        // its body doesn't collide with the character (otherwise the player's sphere is thrown out of the cavity).
        const luaHollowUnions = new Set();
        const luaGhostedUnions = new Set();
        function updateHollowUnionGhosts() {
            if (!charBody || !luaHollowUnions.size) return;
            for (const ref of luaHollowUnions) {
                const body = physicsBodies[ref], sz = loadedObjSize[ref];
                if (!body || !sz) continue;
                const dx = charBody.position.x - body.position.x, dy = charBody.position.y - body.position.y, dz = charBody.position.z - body.position.z;
                const v = new CANNON.Vec3(dx, dy, dz);
                const inv = new CANNON.Quaternion(-body.quaternion.x, -body.quaternion.y, -body.quaternion.z, body.quaternion.w);
                const l = inv.vmult(v);
                const m = 0.8;
                const inside = Math.abs(l.x) <= sz.x * 0.5 + m && Math.abs(l.y) <= sz.y * 0.5 + m && Math.abs(l.z) <= sz.z * 0.5 + m;
                if (inside && !luaGhostedUnions.has(ref)) {
                    luaGhostedUnions.add(ref);
                    body.__savedMask = body.collisionFilterMask;
                    body.collisionFilterMask = 0;
                } else if (!inside && luaGhostedUnions.has(ref)) {
                    luaGhostedUnions.delete(ref);
                    body.collisionFilterMask = body.__savedMask === undefined ? 1 : body.__savedMask;
                }
            }
        }

        // A Decal on a part with a real mesh (a union/MeshPart with a MeshId). Such parts aren't boxes, so the box material array
        // (one material per face) doesn't fit: triangles whose normal looks along the Decal's face get planar UVs (as for
        // BoxGeometry, from the geometry's bounding box) and the texture material, the rest keep the part's material.
        const _RM_DECAL_FACE_NAMES = ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'];
        const _RM_DECAL_FACE_AXIS = { Right: [1, 0, 0], Left: [-1, 0, 0], Top: [0, 1, 0], Bottom: [0, -1, 0], Back: [0, 0, 1], Front: [0, 0, -1] };
        function applyDecalsToRealMesh(o, mesh, geoIn) {
            const list = (qualitySettings.textures && Array.isArray(o.decals)) ? o.decals.filter(d => d && d.tex) : [];
            if (!list.length || !geoIn || !geoIn.attributes || !geoIn.attributes.position) return;
            const geo = geoIn.index ? geoIn.toNonIndexed() : geoIn;
            const src = geo.attributes.position.array, nsrc = geo.attributes.normal ? geo.attributes.normal.array : null;
            geo.computeBoundingBox();
            const bb = geo.boundingBox;
            const W = (bb.max.x - bb.min.x) || 1, H = (bb.max.y - bb.min.y) || 1, D = (bb.max.z - bb.min.z) || 1;
            const cx = (bb.max.x + bb.min.x) / 2, cy = (bb.max.y + bb.min.y) / 2, cz = (bb.max.z + bb.min.z) / 2;
            const faces = list.map(d => typeof d.face === 'number' ? _RM_DECAL_FACE_NAMES[d.face] : d.face).map(f => _RM_DECAL_FACE_AXIS[f] ? f : 'Front');
            const triN = src.length / 9;
            const buckets = [[]];                       // 0 — the part's own material, 1..n — the Decals' materials
            for (let i = 0; i < list.length; i++) buckets.push([]);
            for (let t = 0; t < triN; t++) {
                const o9 = t * 9;
                // the geometric (flat) normal of the triangle — smoothed vertex normals would drop the rim triangles out of the Decal's face;
                // its sign (the winding of real meshes isn't reliable) comes from the vertex normals when there are any
                const ux = src[o9 + 3] - src[o9], uy = src[o9 + 4] - src[o9 + 1], uz = src[o9 + 5] - src[o9 + 2];
                const vx = src[o9 + 6] - src[o9], vy = src[o9 + 7] - src[o9 + 1], vz = src[o9 + 8] - src[o9 + 2];
                let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                if (nsrc) {
                    const sx = nsrc[o9] + nsrc[o9 + 3] + nsrc[o9 + 6], sy = nsrc[o9 + 1] + nsrc[o9 + 4] + nsrc[o9 + 7], sz = nsrc[o9 + 2] + nsrc[o9 + 5] + nsrc[o9 + 8];
                    if (nx * sx + ny * sy + nz * sz < 0) { nx = -nx; ny = -ny; nz = -nz; }
                }
                const ln = Math.hypot(nx, ny, nz) || 1;
                let g = 0;
                for (let i = 0; i < faces.length; i++) {
                    const ax = _RM_DECAL_FACE_AXIS[faces[i]];
                    if ((nx * ax[0] + ny * ax[1] + nz * ax[2]) / ln > 0.9) { g = i + 1; break; }
                }
                buckets[g].push(t);
            }
            if (buckets.slice(1).every(b => !b.length)) {   // no triangle faces the Decal's side: the picture would silently disappear
                if (!applyDecalsToRealMesh._warned) applyDecalsToRealMesh._warned = new Set();
                if (!applyDecalsToRealMesh._warned.has(o.ref)) {
                    applyDecalsToRealMesh._warned.add(o.ref);
                    logLuaOutput('warn', 'Decal on "' + (o.name || o.ref) + '": the mesh ' + o.meshId + ' has no flat face on the side ' + faces.join('/') + ' — the picture is not drawn');
                }
                return;
            }
            const P = new Float32Array(src.length), N = new Float32Array(src.length), UV = new Float32Array(triN * 6);
            const g2 = new THREE.BufferGeometry();
            let k = 0;
            buckets.forEach((b, gi) => {
                const first = k;
                for (const t of b) {
                    for (let c = 0; c < 3; c++) {
                        const si = t * 9 + c * 3, di = k * 9 + c * 3;
                        P[di] = src[si]; P[di + 1] = src[si + 1]; P[di + 2] = src[si + 2];
                        if (nsrc) { N[di] = nsrc[si]; N[di + 1] = nsrc[si + 1]; N[di + 2] = nsrc[si + 2]; }
                        const x = P[di] - cx, y = P[di + 1] - cy, z = P[di + 2] - cz;
                        let u = 0, v = 0;
                        const f = gi ? faces[gi - 1] : 'Front';
                        if (f === 'Right') { u = -z / D + 0.5; v = y / H + 0.5; }
                        else if (f === 'Left') { u = z / D + 0.5; v = y / H + 0.5; }
                        else if (f === 'Top') { u = x / W + 0.5; v = -z / D + 0.5; }
                        else if (f === 'Bottom') { u = x / W + 0.5; v = z / D + 0.5; }
                        else if (f === 'Back') { u = x / W + 0.5; v = y / H + 0.5; }
                        else { u = -x / W + 0.5; v = y / H + 0.5; }
                        UV[k * 6 + c * 2] = u; UV[k * 6 + c * 2 + 1] = v;
                    }
                    k++;
                }
                if (b.length) g2.addGroup(first * 3, b.length * 3, gi);
            });
            g2.setAttribute('position', new THREE.BufferAttribute(P, 3));
            g2.setAttribute('normal', new THREE.BufferAttribute(nsrc ? N : P.slice(), 3));
            g2.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
            if (!nsrc) g2.computeVertexNormals();
            const base = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            const op = (typeof o.opacity === 'number') ? o.opacity : 1;
            const mats = [base];
            for (const d of list) {
                const dop = (typeof d.op === 'number') ? d.op : 1;
                mats.push(_applyDecalBias(new THREE.MeshLambertMaterial({
                    ...DECAL_FACE_OPTS, color: '#ffffff', transparent: true, opacity: dop, depthWrite: dop >= 0.99,
                    side: THREE.DoubleSide, map: getOrLoadPartTexture(d.tex),
                })));
            }
            mesh.geometry = g2;
            mesh.material = mats;
        }

        function scheduleRealMeshSwap(o, mesh) {
            const p = loadRealMeshGeometry(o.meshId).then((result) => {
                if (!result) return;
                if (sceneObjs[o.ref] !== mesh) return; // the object has already been replaced/deleted
                mesh.geometry = result.geometry;
                const _realGeo = result.geometry;
                // DoubleSide — real geometry (especially from Draco, v7.00)
                // may have come with a vertex winding order of faces
                // opposite to what three.js expects by default;
                // a FrontSide material then discards roughly
                // half of the triangles (backface culling) — that is exactly how
                // the ragged/holey silhouette looked in the screenshots. DoubleSide
                // draws both sides regardless of winding —
                // slightly more expensive to render, but guaranteed not "holey".
                if (mesh.material) mesh.material.side = THREE.DoubleSide;
                try { applyDecalsToRealMesh(o, mesh, _realGeo); } catch (e) { console.warn('decal on a mesh:', e); }
                const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
                mesh.matrix.decompose(pos, quat, scale);
                if (o.meshScale) {
                    // SpecialMesh(FileMesh): size = the mesh's native size * Scale,
                    // the part's own Size doesn't take part (as in Roblox).
                    scale.set(o.meshScale[0], o.meshScale[1], o.meshScale[2]);
                } else {
                    // MeshPart: the mesh is fitted into the part's Size.
                    const cur = loadedObjSize[o.ref] || { x: o.sx || 1, y: o.sy || 1, z: o.sz || 1 };
                    scale.set(cur.x / result.size.x, cur.y / result.size.y, cur.z / result.size.z);
                    // original scale (by the size from the file) — we return to it after Stop
                    mesh.userData.partScale0 = new THREE.Vector3((o.sx || 1) / result.size.x, (o.sy || 1) / result.size.y, (o.sz || 1) / result.size.z);
                }
                mesh.matrix.compose(pos, quat, scale);
                // We remember the mesh scale (fitting into Size for MeshPart / Scale for SpecialMesh): the physics sync loop
                // rebuilds the matrix every frame and used to reset it to (1,1,1), because of which meshes
                // with native size != Size (torso, hats and other accessories) were drawn «very large».
                mesh.userData.partScale = scale.clone();
                if (!o.meshScale) maybeMeshPartTrimesh(o, mesh, result.geometry, scale);
                // matrixAutoUpdate=false → three.js will NOT recompute
                // matrixWorld on its own after the first frame; without this flag the new
                // scale (and in general any edit of mesh.matrix) wasn't applied.
                mesh.matrixWorldNeedsUpdate = true;
            });
            _trackLoad(p);
        }

        // ============ TEXTURES OF ORDINARY PARTS (Decal/MeshPart/SpecialMesh) ============
        // A Decal lies ON the part's surface — often flush against a wall/another part. polygonOffset shifts it
        // toward the camera in the depth buffer so it doesn't flicker or vanish at an angle (z-fighting); visible=true
        // overrides visible:false of the «invisible» part the poster hangs on.
        const DECAL_FACE_OPTS = { visible: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
        // polygonOffset at near=0.5/far=500 gives a shift of a fraction of a thousandth of a stud — a wall standing flush in front
        // (the poster is «sunk» into the wall by 0.02–0.1) still covers the Decal. So we additionally shift
        // the vertices of the Decal's face TOWARD THE CAMERA by a fixed DECAL_BIAS studs (in view space, independent of distance):
        // as in Roblox, a Decal is drawn over neighboring geometry lying in almost the same plane.
        const DECAL_BIAS = 0.12;
        function _applyDecalBias(mat) {
            mat.customProgramCacheKey = () => 'decal-bias';
            mat.onBeforeCompile = (shader) => {
                shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
                    '#include <project_vertex>\n mvPosition.z += ' + DECAL_BIAS.toFixed(3) + ';\n gl_Position = projectionMatrix * mvPosition;');
                _patchLampShader(shader);   // an instance-level onBeforeCompile hides the prototype one — chain it
            };
            return mat;
        }
        const _partTexCache = {};
        // THREE.TextureLoader used to be created right here, at the top level
        let _partTexLoader = null;
        // Why the asset failed to load: TextureLoader/Image don't give a reason, so
        // we ask the proxy again and show its response (401/403, XML instead of an image...).
        const _assetReported = new Set();
        function reportAssetFailure(id) {
            if (_assetReported.has(id)) return;
            _assetReported.add(id);
            fetch('/api/asset-proxy?id=' + id).then(async r => {
                if (!r.ok) {
                    const txt = (await r.text()).replace(/\s+/g, ' ').slice(0, 300);
                    logLuaOutput('warn', t('asset_fail_reason', { id, reason: r.status + ' ' + txt }));
                } else {
                    const ct = r.headers.get('content-type') || '?';
                    logLuaOutput('warn', t(ct.startsWith('image/') ? 'asset_decode_failed' : 'asset_not_image', { id, type: ct }));
                }
            }).catch(e => logLuaOutput('warn', t('asset_fail_reason', { id, reason: e.message })));
        }
        // SurfaceAppearance Overlay mode: result = mix(part Color, ColorMap.rgb, ColorMap.a). We patch one fragment
        // of the standard shader (map_fragment), a separate program — via customProgramCacheKey.
        function _applyOverlayAlpha(mat) {
            mat.customProgramCacheKey = () => 'overlay-alpha';
            mat.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
                    `#ifdef USE_MAP
                        vec4 texelColor = mapTexelToLinear( texture2D( map, vUv ) );
                        diffuseColor.rgb = mix( diffuse, texelColor.rgb, texelColor.a );
                    #endif`);
            };
        }

        function getOrLoadPartTexture(assetId) {
            if (_partTexCache[assetId]) return _partTexCache[assetId];
            if (!_partTexLoader) _partTexLoader = new THREE.TextureLoader();
            let resolveLoad;
            _trackLoad(new Promise((res) => { resolveLoad = res; }));
            const tex = _partTexLoader.load('/api/asset-proxy?id=' + assetId, (loaded) => {
                // The same r128 saturation fix as for avatars (see
                // importAvatarIntoScene) — otherwise the texture looks washed out.
                loaded.encoding = THREE.sRGBEncoding;
                loaded.anisotropy = renderer.capabilities.getMaxAnisotropy();
                loaded.needsUpdate = true;
                resolveLoad();
            }, undefined, () => {
                // The 3rd TextureLoader.load callback is onError, previously not
                logLuaOutput('warn', t('warn_texture_failed', { id: assetId }));
                reportAssetFailure(assetId);
                resolveLoad();
            });
            _partTexCache[assetId] = tex;
            return tex;
        }

        // ============ MATERIALS (Enum.Material + MaterialVariant) ============
        // Phong instead of Lambert gives a specular highlight without an environment map (for three r128
        // without RoomEnvironment, metalness would look black).
        const MATERIAL_STYLE = {
            272: { shininess: 40, specular: 0x444444 },   // SmoothPlastic
            288: { neon: true },                          // Neon
            1040: { shininess: 30, specular: 0x666666 },  // CorrodedMetal
            1056: { shininess: 90, specular: 0xaaaaaa },  // DiamondPlate
            1072: { shininess: 120, specular: 0xffffff }, // Foil
            1088: { shininess: 80, specular: 0xbbbbbb },  // Metal
        };
        const _tiledTexCache = {};
        function getTiledTexture(id, rx, ry, srgb) {
            const key = id + '_' + rx.toFixed(2) + '_' + ry.toFixed(2) + (srgb ? 's' : 'l');
            if (_tiledTexCache[key]) return _tiledTexCache[key];
            const localMap = /^localmat:([0-9a-f]{16}):(color|normal|metalness|roughness)$/.exec(String(id || ''));
            const url = localMap
                ? '/api/material/map-file/' + localMap[1] + '/' + localMap[2] + '.png'
                : '/api/asset-proxy?id=' + encodeURIComponent(id);
            let resolveTiled;
            _trackLoad(new Promise((res) => { resolveTiled = res; }));
            const tex = new THREE.TextureLoader().load(url, (l) => {
                l.wrapS = l.wrapT = THREE.RepeatWrapping;
                l.repeat.set(rx, ry);
                if (srgb) l.encoding = THREE.sRGBEncoding;
                l.anisotropy = renderer.capabilities.getMaxAnisotropy();
                l.needsUpdate = true;
                resolveTiled();
            }, undefined, () => {
                logLuaOutput('warn', t('warn_texture_failed', { id }));
                if (!localMap) reportAssetFailure(id);
                resolveTiled();
            });
            _tiledTexCache[key] = tex;
            return tex;
        }
        function makeStyledMaterial(o, op) {
            const st = MATERIAL_STYLE[o.material] || {};
            const mv = o.mvar;
            const base = {
                transparent: op < 1.0, opacity: op,
                color: (mv && mv.colorMap) ? '#ffffff' : (o.color || '#a0a0a0'),
                shininess: st.shininess || 20,
                specular: st.specular !== undefined ? st.specular : 0x222222,
            };
            if (st.neon) { base.emissive = new THREE.Color(o.color || '#ffffff'); }
            if (mv && qualitySettings.textures) {
                // A MaterialVariant tile is specified in studs (StudsPerTile), while the mesh
                // has UVs over the whole part — take it approximately by the average size.
                const tiles = Math.max(1, ((o.sx || 1) + (o.sz || 1)) / 2 / (mv.studsPerTile || 10));
                if (mv.colorMap) base.map = getTiledTexture(mv.colorMap, tiles, tiles, true);
                if (mv.normalMap) base.normalMap = getTiledTexture(mv.normalMap, tiles, tiles, false);
                if (mv.metalnessMap) base.specularMap = getTiledTexture(mv.metalnessMap, tiles, tiles, false);
            }
            return new THREE.MeshPhongMaterial(base);
        }

        // ============ R6 CLOTHING (Shirt/Pants) ============
        // The classic 585x559 template: rectangles [x, y, w, h] of the faces.
        // BoxGeometry face order: +x, -x, +y, -y, +z, -z
        // (Roblox: Right, Left, Top, Bottom, Back, Front). The torso
        // coordinates are known exactly; for arms/legs the side faces follow the symmetric
        // template layout (the front face and top/bottom are exact).
        const CLOTH_W = 585, CLOTH_H = 559;
        const CLOTH_FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
        const CLOTH_REGIONS = {
            'Torso': { px: [165, 74, 64, 128], nx: [361, 74, 64, 128], py: [231, 8, 128, 64], ny: [231, 204, 128, 64], pz: [427, 74, 128, 128], nz: [231, 74, 128, 128] },
            'Right Arm': { px: [151, 355, 64, 128], nx: [19, 355, 64, 128], py: [217, 289, 64, 64], ny: [217, 483, 64, 64], pz: [85, 355, 64, 128], nz: [217, 355, 64, 128] },
            'Left Arm': { px: [506, 355, 64, 128], nx: [374, 355, 64, 128], py: [308, 289, 64, 64], ny: [308, 483, 64, 64], pz: [440, 355, 64, 128], nz: [308, 355, 64, 128] },
        };
        CLOTH_REGIONS['Right Leg'] = CLOTH_REGIONS['Right Arm'];
        CLOTH_REGIONS['Left Leg'] = CLOTH_REGIONS['Left Arm'];

        function makeClothGeometry(o, baseGeo) {
            const reg = CLOTH_REGIONS[o.cloth.limb];
            if (!reg) return baseGeo;
            const g = baseGeo.clone(); // each part has its own UVs, the shared geometry cache must not be touched
            const uv = g.attributes.uv;
            CLOTH_FACES.forEach((f, gi) => {
                const [x, y, w, h] = reg[f];
                const u0 = x / CLOTH_W, u1 = (x + w) / CLOTH_W;
                const vt = 1 - y / CLOTH_H, vb = 1 - (y + h) / CLOTH_H;
                const b = gi * 4;
                uv.setXY(b, u0, vt); uv.setXY(b + 1, u1, vt);
                uv.setXY(b + 2, u0, vb); uv.setXY(b + 3, u1, vb);
            });
            uv.needsUpdate = true;
            return g;
        }

        const _clothTexCache = {};
        function getClothTexture(color, shirtId, pantsId) {
            const key = (color || '') + '_' + (shirtId || '') + '_' + (pantsId || '');
            if (_clothTexCache[key]) return _clothTexCache[key];
            const c = document.createElement('canvas');
            c.width = CLOTH_W; c.height = CLOTH_H;
            const ctx = c.getContext('2d');
            ctx.fillStyle = color || '#ffcc99';
            ctx.fillRect(0, 0, CLOTH_W, CLOTH_H);
            const tex = new THREE.CanvasTexture(c);
            tex.encoding = THREE.sRGBEncoding;
            tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
            // pants under the shirt; the draw order doesn't depend on the load order
            const layers = [pantsId, shirtId].filter(Boolean);
            const p = Promise.all(layers.map(id => new Promise(res => {
                const im = new Image();
                im.onload = () => res(im);
                im.onerror = () => { logLuaOutput('warn', t('warn_texture_failed', { id })); reportAssetFailure(id); res(null); };
                im.src = '/api/asset-proxy?id=' + id;
            }))).then(imgs => {
                imgs.forEach(im => { if (im) ctx.drawImage(im, 0, 0, CLOTH_W, CLOTH_H); });
                tex.needsUpdate = true;
                logLuaOutput('info', t('log_cloth_loaded', { n: imgs.filter(Boolean).length, total: layers.length }));
            });
            _trackLoad(p);
            _clothTexCache[key] = tex;
            return tex;
        }

        // ============ FIXED SCENE ============
        // A TrussPart in Roblox is not a texture but real lattice geometry: a hollow post of 4 corner struts,
        // with a horizontal ring and diagonals on the faces at every cell (≈2 studs tall).
        // Style (enum Style): 0 = AlternatingSupports (a diagonal per face, direction alternating from cell to cell),
        // 1 = BridgeStyleSupports (X — both diagonals), 2 = NoSupports (only struts and rings).
        // Drawn as one merged mesh; the collider stays a box (see buildCannonShape), climbing doesn't depend on the shape.
        function makeTrussGeometry(sx, sy, sz, style) {
            const T = Math.max(0.05, Math.min(0.35, Math.min(sx, sz) * 0.14));   // beam thickness (~14% of the width, as in the Roblox reference)
            const cells = Math.max(1, Math.round(sy / 2));
            const ch = sy / cells;
            const hx = sx / 2, hy = sy / 2, hz = sz / 2;
            const pos = [], nor = [], idx = [];
            const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1);
            function beam(cx, cy, cz, w, h, d, qx, qy, qz, qw) {
                const g = new THREE.BoxGeometry(w, h, d);
                tmpQ.set(qx || 0, qy || 0, qz || 0, qw === undefined ? 1 : qw);
                tmpM.compose(tmpV.set(cx, cy, cz), tmpQ, tmpS);
                g.applyMatrix4(tmpM);
                const base = pos.length / 3;
                const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
                for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); }
                for (let i = 0; i < ix.length; i++) idx.push(base + ix[i]);
                g.dispose();
            }
            // corner struts
            for (const ix of [-1, 1]) for (const iz of [-1, 1]) beam(ix * (hx - T / 2), 0, iz * (hz - T / 2), T, sy, T);
            // rings at cell boundaries (bottom and top — inside the bounds)
            for (let k = 0; k <= cells; k++) {
                const y = -hy + k * ch + (k === 0 ? T / 2 : k === cells ? -T / 2 : 0);
                beam(0, y, hz - T / 2, sx - 2 * T, T, T);
                beam(0, y, -hz + T / 2, sx - 2 * T, T, T);
                beam(hx - T / 2, y, 0, T, T, sz - 2 * T);
                beam(-hx + T / 2, y, 0, T, T, sz - 2 * T);
            }
            if (style !== 2) {
                for (let k = 0; k < cells; k++) {
                    const y0 = -hy + k * ch + T, y1 = -hy + (k + 1) * ch - T;
                    const x0 = -hx + T, x1 = hx - T, z0 = -hz + T, z1 = hz - T;
                    const flip = (style === 0) && (k % 2 === 1);
                    for (const sg of [-1, 1]) {
                        // ±Z faces (XY plane)
                        const dz = (a, b, c, d) => {
                            const L = Math.hypot(c - a, d - b), ang = Math.atan2(d - b, c - a);
                            const q = Math.sin(ang / 2), w = Math.cos(ang / 2);
                            beam((a + c) / 2, (b + d) / 2, sg * (hz - T / 2), L, T, T, 0, 0, q, w);
                        };
                        // ±X faces (ZY plane): a 90° rotation around Y moves the length from X to Z, then tilt around it
                        const dx = (a, b, c, d) => {
                            const L = Math.hypot(c - a, d - b), ang = Math.atan2(d - b, c - a);
                            const qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang);
                            const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
                            const q = qy.multiply(qz);
                            beam(sg * (hx - T / 2), (b + d) / 2, (a + c) / 2, L, T, T, q.x, q.y, q.z, q.w);
                        };
                        if (style === 1) {            // X
                            dz(x0, y0, x1, y1); dz(x0, y1, x1, y0);
                            dx(z0, y0, z1, y1); dx(z0, y1, z1, y0);
                        } else if (!flip) {           // /
                            dz(x0, y0, x1, y1); dx(z0, y0, z1, y1);
                        } else {                      // \
                            dz(x0, y1, x1, y0); dx(z0, y1, z1, y0);
                        }
                    }
                }
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
            geo.setIndex(idx);
            geo.computeBoundingBox(); geo.computeBoundingSphere();
            return geo;
        }

        function buildMeshFromObj(o, geoCache, matCache) {
            const isTruss = o.class === 'TrussPart' && !o.meshId;
            const trussStyle = (typeof o.trussStyle === 'number') ? o.trussStyle : 0;   // no property — AlternatingSupports
            const geoKey = (isTruss ? 'truss' + trussStyle : o.shape) + '_' + (o.sx || 1).toFixed(2) + '_' + (o.sy || 1).toFixed(2) + '_' + (o.sz || 1).toFixed(2);
            if (!geoCache[geoKey]) {
                if (isTruss) {
                    geoCache[geoKey] = makeTrussGeometry(o.sx || 1, o.sy || 1, o.sz || 1, trussStyle);
                } else if (o.shape === 'sphere') {
                    const seg = Math.max(4, qualitySettings.sphereSegments);
                    const radius = Math.max(o.sx || 1, o.sy || 1, o.sz || 1) * 0.5;
                    geoCache[geoKey] = new THREE.SphereGeometry(radius, seg, Math.round(seg * 0.75));
                } else if (o.shape === 'cylinder') {
                    const seg = Math.max(6, qualitySettings.sphereSegments);
                    geoCache[geoKey] = new THREE.CylinderGeometry((o.sx || 1) * 0.5, (o.sz || 1) * 0.5, o.sy || 1, seg);
                } else if (o.shape === 'cone') {
                    const seg = Math.max(6, qualitySettings.sphereSegments);
                    const radius = Math.max(o.sx || 1, o.sz || 1) * 0.5;
                    geoCache[geoKey] = new THREE.ConeGeometry(radius, o.sy || 1, seg);
                } else if (o.shape === 'wedge') {
                    geoCache[geoKey] = makeWedgeGeometry(o.sx || 1, o.sy || 1, o.sz || 1);
                } else if (o.shape === 'head') {
                    geoCache[geoKey] = makeHeadGeometry(o.sx || 1, o.sy || 1, o.sz || 1, Math.max(8, qualitySettings.sphereSegments));
                } else if (o.shape === 'cylinderx') {
                    geoCache[geoKey] = makeCylinderXGeometry(o.sx || 1, o.sy || 1, o.sz || 1, Math.max(8, qualitySettings.sphereSegments));
                } else {
                    geoCache[geoKey] = new THREE.BoxGeometry(o.sx || 1, o.sy || 1, o.sz || 1, 1, 1, 1);
                }
            }
            const geo = geoCache[geoKey];
            // opacity=0 (Transparency=1) is a valid value; previously `o.opacity || 1`
            // turned it into 1, and invisible parts were drawn opaque.
            const op = (o.opacity === undefined || o.opacity === null) ? 1 : o.opacity;

            // Texture — only on "high", like the other quality flags
            const texId = qualitySettings.textures ? o.texture : null;

            // A Decal is applied to EXACTLY one face (o.textureFace —
            const FACE_TO_BOX_GROUP = {
                Right: 0, Left: 1, Top: 2, Bottom: 3, Back: 4, Front: 5,
            };
            // meshId (real custom geometry, see
            const isBoxShape = !o.meshId && !isTruss && (!o.shape || o.shape === 'block' || o.shape === 'box');
            // All the part's Decals (o.decals, one per face) — only for boxes and only with textures
            const decalList = (qualitySettings.textures && isBoxShape && Array.isArray(o.decals) && o.decals.length) ? o.decals : null;
            // A Decal has its own explicit face (Face), already computed correctly
            let implicitFaceIdx = null;
            if (texId && (o.textureFace === null || o.textureFace === undefined || o.textureFace === '') && isBoxShape) {
                const sx = o.sx || 1, sy = o.sy || 1, sz = o.sz || 1;
                const areaX = sy * sz, areaY = sx * sz, areaZ = sx * sy;
                implicitFaceIdx = (areaX >= areaY && areaX >= areaZ) ? 0
                    : (areaY >= areaZ) ? 2 : 4;
            }
            // A Decal's Face in the file is a NormalId number (Right=0, Top=1, Back=2, Left=3, Bottom=4, Front=5),
            // not a name: previously the number wasn't found in the table and ALWAYS turned into Front.
            const _faceName = (typeof o.textureFace === 'number')
                ? ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'][o.textureFace]
                : o.textureFace;
            const faceIdx = (texId && o.textureFace !== null && o.textureFace !== undefined && o.textureFace !== '' && isBoxShape)
                ? (FACE_TO_BOX_GROUP[_faceName] ?? FACE_TO_BOX_GROUP.Front)
                : implicitFaceIdx;

            // SurfaceAppearance with AlphaMode=Overlay (o.alphaMode===0): the part's color shows through where the texture's alpha
            // is low. Previously such pixels were cut out by alphaTest («only lines» remain on High) or were black.
            const overlayAlpha = !!(texId && o.meshId && faceIdx === null && o.alphaMode === 0);
            const baseColor = (texId && faceIdx === null && !overlayAlpha) ? '#ffffff' : (o.color || '#a0a0a0');
            // A Decal on a face: its own opacity level (see textureOpacity on the server), not the
            // part's transparency — otherwise a poster on an invisible part (Transparency=1) disappears.
            const decalOp = (faceIdx !== null && o.textureFace !== null && o.textureFace !== undefined && typeof o.textureOpacity === 'number') ? o.textureOpacity : op;
            const matKey = (o.color || '#a0a0a0') + '_' + op.toFixed(1) + '_' + decalOp.toFixed(1) + '_' +
                (faceIdx === null ? (texId || '') : (texId + '_face' + faceIdx)) + (overlayAlpha ? '_ovl' : '');
            if (!decalList && !matCache[matKey]) {
                // Transparent materials do NOT write depth, and fully invisible ones (Transparency=1) aren't drawn at all:
                // otherwise such a part (sorting goes by the object's center, not its surface) at some
                // angles covered the Decal and everything else behind it.
                const baseOpts = {
                    transparent: op < 1.0,
                    opacity: op,
                    depthWrite: op >= 1.0,
                    visible: op > 0.01,
                    // we don't pass flatShading here: MeshLambertMaterial in this three version has no such property, the parameter was ignored,
                    // and the console got «'flatShading' is not a property of this material» for every material
                };
                if (faceIdx !== null) {
                    // Material array by BoxGeometry face groups:
                    const plain = new THREE.MeshLambertMaterial({ ...baseOpts, color: o.color || '#a0a0a0' });
                    const textured = _applyDecalBias(new THREE.MeshLambertMaterial({
                        ...baseOpts, ...DECAL_FACE_OPTS, transparent: true, opacity: decalOp, depthWrite: decalOp >= 0.99,
                        color: '#ffffff', map: getOrLoadPartTexture(texId),
                    }));
                    const arr = [plain, plain, plain, plain, plain, plain];
                    arr[faceIdx] = textured;
                    matCache[matKey] = arr;
                } else {
                    matCache[matKey] = new THREE.MeshLambertMaterial({
                        ...baseOpts,
                        // We tint the texture to the o.color tone — it would almost always
                        color: baseColor,
                        map: texId ? getOrLoadPartTexture(texId) : null,
                        // alphaTest — real meshes (o.meshId) often use
                        // an atlas texture with transparent areas (PNG alpha);
                        // without it transparent pixels are drawn as opaque
                        // black (RGB under alpha=0 in most PNGs is (0,0,0)),
                        // not transparent, so where the layout
                        // should have a "hole"/an unused part of the atlas, a solid black
                        // piece was visible. Doesn't affect fully
                        // opaque textures — alpha=1 everywhere passes
                        // the check trivially.
                        alphaTest: (texId && o.meshId && !overlayAlpha) ? 0.5 : 0,
                    });
                    if (overlayAlpha) _applyOverlayAlpha(matCache[matKey]);
                }
            }
            let mat = matCache[matKey];
            if (decalList) {
                const dk = 'decals_' + (o.color || '#a0a0a0') + '_' + op.toFixed(1) + '_' +
                    decalList.map(d => d.face + ':' + d.tex + ':' + d.op.toFixed(1)).join('|');
                if (!matCache[dk]) {
                    const dBase = { transparent: op < 1.0, opacity: op, depthWrite: op >= 1.0, visible: op > 0.01 };
                    const plainM = new THREE.MeshLambertMaterial({ ...dBase, color: o.color || '#a0a0a0' });
                    const arrM = [plainM, plainM, plainM, plainM, plainM, plainM];
                    const NAMES = ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'];
                    for (const d of decalList) {
                        const g = FACE_TO_BOX_GROUP[typeof d.face === 'number' ? NAMES[d.face] : d.face];
                        if (g === undefined) continue;
                        // the Decal's own opacity (Decal Transparency), not the part's transparency — a poster on an invisible part is visible
                        arrM[g] = _applyDecalBias(new THREE.MeshLambertMaterial({ ...dBase, ...DECAL_FACE_OPTS, transparent: true, opacity: d.op, depthWrite: d.op >= 0.99, color: '#ffffff', map: getOrLoadPartTexture(d.tex) }));
                    }
                    matCache[dk] = arrM;
                }
                mat = matCache[dk];
            }
            // Special materials (metals, Neon) and MaterialVariant — only for solid meshes
            if (!Array.isArray(mat) && !texId && (o.mvar || MATERIAL_STYLE[o.material])) {
                const mk = 'mat_' + o.material + '_' + (o.mvar ? o.mvar.name : '') + '_' + (o.color || '') + '_' + op.toFixed(1)
                    + '_' + Math.round(((o.sx || 1) + (o.sz || 1)) * 4);
                if (!matCache[mk]) matCache[mk] = makeStyledMaterial(o, op);
                mat = matCache[mk];
            }

            let meshGeo = geo, meshMat = mat;
            if (o.cloth && qualitySettings.textures && isBoxShape && CLOTH_REGIONS[o.cloth.limb]) {
                meshGeo = makeClothGeometry(o, geo);
                const ck = 'cloth_' + (o.color || '') + '_' + (o.cloth.shirt || '') + '_' + (o.cloth.pants || '') + '_' + op.toFixed(1);
                if (!matCache[ck]) {
                    matCache[ck] = new THREE.MeshLambertMaterial({
                        color: '#ffffff', transparent: op < 1.0, opacity: op,
                        map: getClothTexture(o.color, o.cloth.shirt, o.cloth.pants),
                    });
                }
                meshMat = matCache[ck];
            }
            const mesh = new THREE.Mesh(meshGeo, meshMat);
            // SpecialMesh.Offset — a mesh shift in the part's LOCAL axes
            let bpx = o.px || 0, bpy = o.py || 0, bpz = o.pz || 0;
            if (o.meshOffset) {
                const [ox, oy, oz] = o.meshOffset;
                if (o.rot && o.rot.length >= 9) {
                    bpx += o.rot[0] * ox + o.rot[1] * oy + o.rot[2] * oz;
                    bpy += o.rot[3] * ox + o.rot[4] * oy + o.rot[5] * oz;
                    bpz += o.rot[6] * ox + o.rot[7] * oy + o.rot[8] * oz;
                } else { bpx += ox; bpy += oy; bpz += oz; }
            }
            mesh.position.set(bpx, bpy, bpz);

            if (o.rot && o.rot.length >= 9) {
                const rm = new THREE.Matrix4();
                // o.rot — row-major [R00,R01,R02, R10,R11,R12, R20,R21,R22],
                rm.set(
                    o.rot[0], o.rot[1], o.rot[2], bpx,
                    o.rot[3], o.rot[4], o.rot[5], bpy,
                    o.rot[6], o.rot[7], o.rot[8], bpz,
                    0, 0, 0, 1
                );
                mesh.matrix.copy(rm);
                mesh.matrixAutoUpdate = false;
            } else {
                mesh.matrixAutoUpdate = false;
                mesh.updateMatrix();
            }

            mesh.castShadow = qualitySettings.shadows;
            mesh.receiveShadow = qualitySettings.shadows;
            mesh.userData.ref = o.ref;
            mesh.userData.cls = o.class;
            mesh.userData.seatDisabled = !!o.disabled;   // Seat/VehicleSeat.Disabled from the file (works without Lua too)
            mesh.userData.shape = o.shape;
            mesh.userData.pivotOffset = o.pivotOffset || null; // The part's PivotOffset (GetPivot/PivotTo)
            // The pose of the part itself (without SpecialMesh.Offset) — the transform tools compute gestures from it
            mesh.userData.cfPos = [o.px || 0, o.py || 0, o.pz || 0];
            mesh.userData.cfRot = (o.rot && o.rot.length >= 9) ? o.rot.slice(0, 9) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
            mesh.userData.sx = o.sx || 1;
            mesh.userData.sy = o.sy || 1;
            mesh.userData.sz = o.sz || 1;
            mesh.userData.anchoredFlag = !!o.anchored;
            mesh.userData.cancollideFlag = o.cancollide !== false;
            mesh.frustumCulled = true;

            if (op < 1.0) {
                const dw = op > 0.7;
                if (Array.isArray(mesh.material)) mesh.material.forEach(m => { m.depthWrite = dw; });
                else mesh.material.depthWrite = dw;
            }
            if (o.meshId) scheduleRealMeshSwap(o, mesh);
            if (o.unionMesh) scheduleUnionMeshSwap(o, mesh);
            return mesh;
        }

