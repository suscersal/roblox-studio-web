// ============ PATHFINDING (bounded grid A*) ============
// Standalone classic script with no DOM/THREE dependencies. The Lua bridge builds a
// snapshot of CanCollide colliders (world-space AABBs) and calls RSWPathfinding.findPath().
// It snapshots the floor around the start level, finds a route on an XZ grid with
// 8-neighbour A* (agent radius inflation, no corner cutting), smooths it by line of
// sight and slices the result by waypointSpacing. No jumps/links are supported.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.RSWPathfinding = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var FLOOR_PROBE_UP = 0.8;
    var FINISH_FLOOR_TOL = 2.5;
    var DEFAULT_STEP_HEIGHT = 1.2;
    var DEFAULT_AGENT_RADIUS = 2;
    var DEFAULT_AGENT_HEIGHT = 5;
    var DEFAULT_WAYPOINT_SPACING = 4;
    var MAX_CELLS = 300000;
    var EMPTY = [];

    function finite(v) {
        return typeof v === 'number' && isFinite(v);
    }

    function normalizeColliders(list) {
        var out = [];
        if (!Array.isArray(list)) return out;
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            if (!c) continue;
            var minX = Math.min(c.minX, c.maxX),
                maxX = Math.max(c.minX, c.maxX);
            var minY = Math.min(c.minY, c.maxY),
                maxY = Math.max(c.minY, c.maxY);
            var minZ = Math.min(c.minZ, c.maxZ),
                maxZ = Math.max(c.minZ, c.maxZ);
            if (!finite(minX) || !finite(maxX) || !finite(minY) || !finite(maxY) || !finite(minZ) || !finite(maxZ))
                continue;
            out.push({ minX: minX, minY: minY, minZ: minZ, maxX: maxX, maxY: maxY, maxZ: maxZ });
        }
        return out;
    }

    // Highest collider top at (x,z) that is not above refY + 0.8 (the floor under refY).
    function bruteFloor(cols, x, z, refY) {
        var limit = refY + FLOOR_PROBE_UP,
            best = -Infinity;
        for (var i = 0; i < cols.length; i++) {
            var c = cols[i];
            if (c.maxY > limit) continue;
            if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
            if (c.maxY > best) best = c.maxY;
        }
        return best === -Infinity ? null : best;
    }

    function floorIn(list, x, z, refY) {
        var limit = refY + FLOOR_PROBE_UP,
            best = -Infinity;
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            if (c.maxY > limit) continue;
            if (x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
            if (c.maxY > best) best = c.maxY;
        }
        return best === -Infinity ? null : best;
    }

    // Collider world Y range overlaps [floorY + stepHeight, floorY + height] and its
    // horizontal distance to (x,z) is within agentRadius.
    function blockedIn(list, x, z, floorY, radius, height, stepHeight) {
        var y0 = floorY + stepHeight;
        var y1 = floorY + (height > stepHeight ? height : stepHeight + 0.01);
        var r2 = radius * radius;
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            if (c.maxY <= y0 || c.minY >= y1) continue;
            var dx = x < c.minX ? c.minX - x : x > c.maxX ? x - c.maxX : 0;
            var dz = z < c.minZ ? c.minZ - z : z > c.maxZ ? z - c.maxZ : 0;
            if (dx * dx + dz * dz <= r2) return true;
        }
        return false;
    }

    function solidIn(cols, x, z, floorY, height, stepHeight) {
        var y0 = floorY + stepHeight;
        var y1 = floorY + (height > stepHeight ? height : stepHeight + 0.01);
        for (var i = 0; i < cols.length; i++) {
            var c = cols[i];
            if (c.maxY <= y0 || c.minY >= y1) continue;
            if (x >= c.minX - 1e-6 && x <= c.maxX + 1e-6 && z >= c.minZ - 1e-6 && z <= c.maxZ + 1e-6) return true;
        }
        return false;
    }

    function findPath(opts) {
        opts = opts || {};
        var start = opts.start,
            finish = opts.finish;
        function fail(reason) {
            return { status: 'NoPath', reason: reason, waypoints: [] };
        }
        if (
            !start ||
            !finish ||
            !finite(start.x) ||
            !finite(start.y) ||
            !finite(start.z) ||
            !finite(finish.x) ||
            !finite(finish.y) ||
            !finite(finish.z)
        )
            return fail('bad-input');

        var radius = Number(opts.agentRadius);
        if (!(radius > 0)) radius = DEFAULT_AGENT_RADIUS;
        var height = Number(opts.agentHeight);
        if (!(height > 0)) height = DEFAULT_AGENT_HEIGHT;
        var spacing = Number(opts.waypointSpacing);
        if (!(spacing > 0)) spacing = DEFAULT_WAYPOINT_SPACING;
        var stepHeight = Number(opts.stepHeight);
        if (!(stepHeight > 0)) stepHeight = DEFAULT_STEP_HEIGHT;
        var floorTol = stepHeight;

        var all = normalizeColliders(opts.colliders);
        var startFloor = bruteFloor(all, start.x, start.z, start.y);
        if (startFloor === null) return fail('no-start-floor');
        var finishFloor = bruteFloor(all, finish.x, finish.z, finish.y);
        if (finishFloor === null) return fail('no-finish-floor');
        if (Math.abs(finishFloor - startFloor) > FINISH_FLOOR_TOL) return fail('floor-mismatch');
        if (solidIn(all, start.x, start.z, startFloor, height, stepHeight)) return fail('solid-start');
        if (solidIn(all, finish.x, finish.z, finishFloor, height, stepHeight)) return fail('solid-finish');

        // Colliders that can be a floor or obstacle on the start level.
        var yLo = startFloor - Math.max(FINISH_FLOOR_TOL, stepHeight) - 0.5;
        var yHi = startFloor + height + 2.5;
        var cols = [];
        for (var ci = 0; ci < all.length; ci++) {
            var cc = all[ci];
            if (cc.maxY < yLo || cc.minY > yHi) continue;
            cols.push(cc);
        }

        var distXZ = Math.hypot(finish.x - start.x, finish.z - start.z);
        var margin = Math.max(24, Math.min(64, distXZ * 0.25 + 16));
        var minX = Math.min(start.x, finish.x) - margin;
        var maxX = Math.max(start.x, finish.x) + margin;
        var minZ = Math.min(start.z, finish.z) - margin;
        var maxZ = Math.max(start.z, finish.z) + margin;
        var cell = Math.max(0.5, Math.min(1.5, radius * 0.6));
        var w = Math.max(3, Math.ceil((maxX - minX) / cell));
        var h = Math.max(3, Math.ceil((maxZ - minZ) / cell));
        if (w * h > MAX_CELLS) {
            cell *= Math.sqrt((w * h) / MAX_CELLS);
            w = Math.max(3, Math.ceil((maxX - minX) / cell));
            h = Math.max(3, Math.ceil((maxZ - minZ) / cell));
        }

        // Spatial hash of the level colliders (cells are at most ~2 studs).
        var bucketSize = Math.max(4, cell * 4);
        var nbw = Math.max(1, Math.ceil((maxX - minX) / bucketSize));
        var nbh = Math.max(1, Math.ceil((maxZ - minZ) / bucketSize));
        var buckets = new Array(nbw * nbh);
        for (var bi = 0; bi < cols.length; bi++) {
            var bc = cols[bi];
            var bx0 = Math.floor((bc.minX - radius - minX) / bucketSize);
            var bx1 = Math.floor((bc.maxX + radius - minX) / bucketSize);
            var bz0 = Math.floor((bc.minZ - radius - minZ) / bucketSize);
            var bz1 = Math.floor((bc.maxZ + radius - minZ) / bucketSize);
            if (bx1 < 0 || bx0 >= nbw || bz1 < 0 || bz0 >= nbh) continue;
            if (bx0 < 0) bx0 = 0;
            if (bx1 >= nbw) bx1 = nbw - 1;
            if (bz0 < 0) bz0 = 0;
            if (bz1 >= nbh) bz1 = nbh - 1;
            for (var bz = bz0; bz <= bz1; bz++) {
                for (var bx = bx0; bx <= bx1; bx++) {
                    var key = bz * nbw + bx;
                    var arr = buckets[key];
                    if (!arr) buckets[key] = arr = [];
                    arr.push(bc);
                }
            }
        }
        function pointCols(x, z) {
            var bx = Math.floor((x - minX) / bucketSize);
            var bz = Math.floor((z - minZ) / bucketSize);
            if (bx < 0 || bz < 0 || bx >= nbw || bz >= nbh) return EMPTY;
            return buckets[bz * nbw + bx] || EMPTY;
        }

        var cellFloorProbe = startFloor + floorTol - FLOOR_PROBE_UP; // accept tops up to startFloor + floorTol
        var total = w * h;
        var cellState = new Uint8Array(total); // 0 unknown, 1 blocked, 2 open
        var cellFloor = new Float32Array(total);
        function getCell(ix, iz) {
            if (ix < 0 || iz < 0 || ix >= w || iz >= h) return 1;
            var idx = iz * w + ix;
            var s = cellState[idx];
            if (s) return s;
            var x = minX + (ix + 0.5) * cell;
            var z = minZ + (iz + 0.5) * cell;
            var list = pointCols(x, z);
            var f = floorIn(list, x, z, cellFloorProbe);
            if (f === null || Math.abs(f - startFloor) > floorTol + 1e-6) {
                cellState[idx] = 1;
                return 1;
            }
            if (blockedIn(list, x, z, f, radius, height, stepHeight)) {
                cellState[idx] = 1;
                return 1;
            }
            cellFloor[idx] = f;
            cellState[idx] = 2;
            return 2;
        }

        function cellIx(x) {
            var v = Math.floor((x - minX) / cell);
            return v < 0 ? 0 : v >= w ? w - 1 : v;
        }
        function cellIz(z) {
            var v = Math.floor((z - minZ) / cell);
            return v < 0 ? 0 : v >= h ? h - 1 : v;
        }
        function cellCenterX(ix) {
            return minX + (ix + 0.5) * cell;
        }
        function cellCenterZ(iz) {
            return minZ + (iz + 0.5) * cell;
        }

        var sIx = cellIx(start.x),
            sIz = cellIz(start.z);
        var fIx = cellIx(finish.x),
            fIz = cellIz(finish.z);
        var sIdx = sIz * w + sIx,
            fIdx = fIz * w + fIx;
        // A point standing next to geometry can be inside the inflated start/finish cell:
        // both exact points were validated above, so allow their cells as route endpoints.
        if (cellState[sIdx] !== 2) {
            cellState[sIdx] = 2;
            cellFloor[sIdx] = startFloor;
        }
        if (cellState[fIdx] !== 2) {
            cellState[fIdx] = 2;
            cellFloor[fIdx] = finishFloor;
        }

        function passable(ix, iz) {
            return getCell(ix, iz) === 2;
        }

        // A* 8-neighbour search (no diagonal corner cutting).
        var gScore = new Float32Array(total);
        for (var gi = 0; gi < total; gi++) gScore[gi] = Infinity;
        var cameFrom = new Int32Array(total);
        for (var pi = 0; pi < total; pi++) cameFrom[pi] = -1;
        var closed = new Uint8Array(total);
        var heapIdx = [],
            heapF = [];
        function heapPush(idx, f) {
            var i = heapIdx.length;
            heapIdx.push(idx);
            heapF.push(f);
            while (i > 0) {
                var p = (i - 1) >> 1;
                if (heapF[p] <= f) break;
                heapIdx[i] = heapIdx[p];
                heapF[i] = heapF[p];
                i = p;
            }
            heapIdx[i] = idx;
            heapF[i] = f;
        }
        function heapPop() {
            var top = heapIdx[0];
            var lastIdx = heapIdx.pop(),
                lastF = heapF.pop();
            if (heapIdx.length) {
                var i = 0,
                    n = heapIdx.length;
                while (true) {
                    var l = i * 2 + 1,
                        r = l + 1,
                        m = i;
                    var mf = lastF;
                    if (l < n && heapF[l] < mf) {
                        m = l;
                        mf = heapF[l];
                    }
                    if (r < n && heapF[r] < mf) {
                        m = r;
                        mf = heapF[r];
                    }
                    if (m === i) break;
                    heapIdx[i] = heapIdx[m];
                    heapF[i] = heapF[m];
                    i = m;
                }
                heapIdx[i] = lastIdx;
                heapF[i] = lastF;
            }
            return top;
        }
        function heuristic(ix, iz) {
            var dx = Math.abs(ix - fIx),
                dz = Math.abs(iz - fIz);
            return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
        }

        var found = false;
        if (sIdx === fIdx) {
            found = true;
        } else {
            gScore[sIdx] = 0;
            heapPush(sIdx, heuristic(sIx, sIz));
            var DIRS = [
                [1, 0, 1],
                [-1, 0, 1],
                [0, 1, 1],
                [0, -1, 1],
                [1, 1, Math.SQRT2],
                [1, -1, Math.SQRT2],
                [-1, 1, Math.SQRT2],
                [-1, -1, Math.SQRT2],
            ];
            while (heapIdx.length) {
                var cur = heapPop();
                if (closed[cur]) continue;
                closed[cur] = 1;
                if (cur === fIdx) {
                    found = true;
                    break;
                }
                var cix = cur % w,
                    ciz = (cur / w) | 0;
                var cg = gScore[cur];
                for (var di = 0; di < 8; di++) {
                    var dx = DIRS[di][0],
                        dz = DIRS[di][1],
                        cost = DIRS[di][2];
                    var nix = cix + dx,
                        niz = ciz + dz;
                    if (nix < 0 || niz < 0 || nix >= w || niz >= h) continue;
                    var nidx = niz * w + nix;
                    if (closed[nidx]) continue;
                    if (!passable(nix, niz)) continue;
                    if (dx !== 0 && dz !== 0) {
                        if (!passable(cix + dx, ciz) || !passable(cix, ciz + dz)) continue;
                    }
                    var ng = cg + cost;
                    if (ng + 1e-9 < gScore[nidx]) {
                        gScore[nidx] = ng;
                        cameFrom[nidx] = cur;
                        heapPush(nidx, ng + heuristic(nix, niz));
                    }
                }
            }
        }
        if (!found) return fail('no-route');

        // Collect the cell path (or a single cell start/finish).
        var cells = [];
        if (sIdx === fIdx) {
            cells.push(sIdx);
        } else {
            var walk = fIdx,
                guard = 0;
            while (walk !== -1 && guard++ < total + 2) {
                cells.push(walk);
                if (walk === sIdx) break;
                walk = cameFrom[walk];
            }
            cells.reverse();
            if (cells.length === 0 || cells[0] !== sIdx) return fail('no-route');
        }

        var raw = [{ x: start.x, y: startFloor, z: start.z }];
        for (var ri = 0; ri < cells.length; ri++) {
            var ridx = cells[ri];
            var rix = ridx % w,
                riz = (ridx / w) | 0;
            var cx = cellCenterX(rix),
                cz = cellCenterZ(riz);
            var cy = cellFloor[ridx];
            if (!finite(cy)) cy = startFloor;
            var prev = raw[raw.length - 1];
            if (Math.hypot(cx - prev.x, cz - prev.z) > 1e-4) raw.push({ x: cx, y: cy, z: cz });
        }
        var lastRaw = raw[raw.length - 1];
        if (Math.hypot(finish.x - lastRaw.x, finish.z - lastRaw.z) > 1e-4) {
            raw.push({ x: finish.x, y: finishFloor, z: finish.z });
        } else {
            lastRaw.x = finish.x;
            lastRaw.y = finishFloor;
            lastRaw.z = finish.z;
        }

        var losStep = Math.min(0.3, Math.max(0.12, radius * 0.25));
        function lineWalkable(a, b) {
            var dx = b.x - a.x,
                dz = b.z - a.z;
            var dist = Math.hypot(dx, dz);
            if (dist < 1e-6) return true;
            var n = Math.max(1, Math.ceil(dist / losStep));
            for (var k = 1; k < n; k++) {
                var t = k / n;
                var x = a.x + dx * t,
                    z = a.z + dz * t;
                var list = pointCols(x, z);
                var f = floorIn(list, x, z, cellFloorProbe);
                if (f === null || Math.abs(f - startFloor) > floorTol + 1e-6) return false;
                if (blockedIn(list, x, z, f, radius, height, stepHeight)) return false;
            }
            return true;
        }

        // Greedy line-of-sight smoothing of the cell-centre polyline.
        var smoothed = [raw[0]];
        var si = 0;
        while (si < raw.length - 1) {
            var sj = raw.length - 1;
            while (sj > si + 1 && !lineWalkable(raw[si], raw[sj])) sj--;
            // Validate the chosen hop too (when sj === si + 1 it is a direct cell step).
            if (sj > si + 1 && !lineWalkable(raw[si], raw[sj])) {
                // defensive: shouldn't happen
                sj = si + 1;
            }
            smoothed.push(raw[sj]);
            si = sj;
        }

        var wps = [];
        function pushWp(x, y, z) {
            var lp = wps[wps.length - 1];
            if (lp && Math.hypot(lp.x - x, lp.z - z) < 1e-4) {
                lp.x = x;
                lp.y = y;
                lp.z = z;
                return;
            }
            wps.push({ x: x, y: y, z: z });
        }
        pushWp(smoothed[0].x, smoothed[0].y, smoothed[0].z);
        for (var wi = 0; wi < smoothed.length - 1; wi++) {
            var wa = smoothed[wi],
                wb = smoothed[wi + 1];
            var wdx = wb.x - wa.x,
                wdy = wb.y - wa.y,
                wdz = wb.z - wa.z;
            var wlen = Math.hypot(wdx, wdz);
            if (wlen > 1e-6) {
                var count = Math.floor(wlen / spacing);
                for (var wk = 1; wk <= count; wk++) {
                    var d = wk * spacing;
                    if (d >= wlen - 1e-6) break;
                    var u = d / wlen;
                    pushWp(wa.x + wdx * u, wa.y + wdy * u, wa.z + wdz * u);
                }
            }
            pushWp(wb.x, wb.y, wb.z);
        }
        var lastWp = wps[wps.length - 1];
        lastWp.x = finish.x;
        lastWp.y = finishFloor;
        lastWp.z = finish.z;
        return { status: 'Success', waypoints: wps };
    }

    return { findPath: findPath };
});
