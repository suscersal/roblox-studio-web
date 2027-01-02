#!/usr/bin/env python3
# ---------------------------------------------------------------------------
# Crash diagnostics. Deliberately placed BEFORE the other imports and uses the
# standard library only, so that it also catches failures during import and
# startup (a bare "SystemExit: 1" from werkzeug says nothing on its own).
# The report goes to stderr AND to rsw_crash.log (appended), in this order of
# preference: $RSW_DATA_DIR, the folder next to app.py, the system temp dir.
# ---------------------------------------------------------------------------
import sys as _csys
import os as _cos
import platform as _cplatform
import traceback as _ctb
import datetime as _cdt
import tempfile as _ctmp
import faulthandler as _cfh


def _crash_open_log():
    for base in (_cos.environ.get('RSW_DATA_DIR'), _cos.path.dirname(_cos.path.abspath(__file__)), _ctmp.gettempdir()):
        if not base:
            continue
        path = _cos.path.join(base, 'rsw_crash.log')
        try:
            return path, open(path, 'a', encoding='utf-8', buffering=1)
        except OSError:
            continue
    return None, None


_CRASH_LOG_PATH, _CRASH_LOG_FH = _crash_open_log()


def _crash_env_lines():
    lines = [
        f'python    : {_csys.version.split()[0]} ({_cplatform.python_implementation()}) at {_csys.executable}',
        f'platform  : {_cplatform.platform()}',
        f'cwd       : {_cos.getcwd()}',
        f'argv      : {_csys.argv!r}',
        f'file      : {_cos.path.abspath(__file__)}',
    ]
    keys = [k for k in _cos.environ if k.startswith('RSW_') or k in ('TERMUX_VERSION', 'FLASK_DEBUG', 'VIRTUAL_ENV')]
    if keys:
        lines.append('env       : ' + ', '.join(f'{k}={_cos.environ[k]}' for k in sorted(keys)))
    try:
        from importlib import metadata as _md

        vers = []
        for pkg in ('flask', 'werkzeug'):
            try:
                vers.append(f'{pkg} {_md.version(pkg)}')
            except Exception:
                vers.append(f'{pkg} NOT INSTALLED')
        lines.append('packages  : ' + ', '.join(vers))
    except Exception:
        pass
    return lines


def _crash_report(title, exc_type=None, exc=None, tb=None, extra=None):
    """Write a detailed crash report. Never raises."""
    try:
        out = ['=' * 72, f'{_cdt.datetime.now().isoformat(timespec="seconds")}  {title}', '=' * 72]
        out += _crash_env_lines()
        if extra:
            out += list(extra)
        if exc is not None:
            if isinstance(exc, SystemExit):
                out.append(f'exit code : {exc.code!r}')
            out.append('traceback (incl. chained causes):')
            out.append(''.join(_ctb.format_exception(exc_type or type(exc), exc, tb)).rstrip())
        text = '\n'.join(out) + '\n'
        try:
            _csys.stderr.write(text)
            _csys.stderr.flush()
        except Exception:
            pass
        if _CRASH_LOG_FH:
            _CRASH_LOG_FH.write(text)
            _CRASH_LOG_FH.flush()
            try:
                _csys.stderr.write(f'[RbxStudio] Crash report saved to: {_CRASH_LOG_PATH}\n')
            except Exception:
                pass
    except Exception:
        pass


def _crash_excepthook(exc_type, exc, tb):
    if not issubclass(exc_type, KeyboardInterrupt):
        _crash_report('Uncaught exception', exc_type, exc, tb)
    _csys.__excepthook__(exc_type, exc, tb)


_csys.excepthook = _crash_excepthook
try:
    # Native crashes (segfault etc.) dump the Python stack into the same log.
    _cfh.enable(file=_CRASH_LOG_FH if _CRASH_LOG_FH else _csys.stderr, all_threads=True)
except Exception:
    pass


def _crash_cleanup():
    # Don't leave an empty rsw_crash.log behind after every clean run.
    try:
        _cfh.disable()
        if _CRASH_LOG_FH:
            _CRASH_LOG_FH.close()
            if _cos.path.getsize(_CRASH_LOG_PATH) == 0:
                _cos.remove(_CRASH_LOG_PATH)
    except Exception:
        pass


import atexit as _catexit

_catexit.register(_crash_cleanup)
# ---------------------------------------------------------------------------

import urllib.error as _urlerr
import urllib.parse as _urlparse
import urllib.request as _req
import re as _re
import base64 as _b64
import base64
import struct
import math
import traceback
import json
import time
from urllib.parse import quote
from rbxl_parser import parse_rbxl, save_rbxl, publish_place, export_rbxm, import_rbxm, scan_rbxm
from rbxl_parser import union_mesh_from_parsed as _union_mesh_solid, union_mesh_render_json

try:
    from class_metadata import CLASS_META
except Exception:  # a missing/old OTA bundle must not break startup: the Add dialog falls back to its built-in list
    CLASS_META = {}
from flask import Flask, request, jsonify, Response, send_from_directory
from pathlib import Path
import sys
import subprocess
import os
import io


# The .whl cache next to the script — after the first (only) install with
# network access pip puts the downloaded wheels here, and all later launches on
# Termux (including without internet — a plane, the subway, no SIM card) install
# dependencies from THIS folder via --no-index, instead of from PyPI again.
#
# RSW_VENDOR_DIR — the same logic as RSW_ICONS_DIR below: if app.py
# is started under the APK wrapper (bridge_launcher.py replaces __file__ with
# a path inside hotpatch, which is not writable), this variable
# points to a real writable folder (for example filesDir/vendor).
# On an ordinary launch (`python app.py` in Termux/on a PC) — a path next to
# the script, as before.
VENDOR_DIR = (
    Path(os.environ['RSW_VENDOR_DIR']) if os.environ.get('RSW_VENDOR_DIR') else Path(__file__).parent / 'vendor'
)
_WHEELS_DIR = VENDOR_DIR / 'wheels'


def _ensure(pkg, imp=None):
    try:
        __import__(imp or pkg)
        return
    except ImportError:
        pass

    _WHEELS_DIR.mkdir(parents=True, exist_ok=True)
    has_cached = any(_WHEELS_DIR.glob(f'{pkg.replace("-", "_")}*'))

    if has_cached:
        print(f'[RbxStudio] Installing {pkg} from the local cache (offline)...')
        try:
            subprocess.check_call(
                [
                    sys.executable,
                    '-m',
                    'pip',
                    'install',
                    pkg,
                    '--break-system-packages',
                    '-q',
                    '--no-index',
                    '--find-links',
                    str(_WHEELS_DIR),
                ]
            )
            return
        except subprocess.CalledProcessError:
            print(f'[RbxStudio] The offline cache for {pkg} did not fit, trying the network...')

    print(f'[RbxStudio] Installing {pkg} (and saving the .whl to the cache for offline runs)...')
    # First we download the wheel into the cache, then install from it — this way the cache
    # is refilled regardless of whether pip install has its own cache.
    try:
        subprocess.check_call(
            [
                sys.executable,
                '-m',
                'pip',
                'download',
                pkg,
                '-d',
                str(_WHEELS_DIR),
                '-q',
            ]
        )
    except subprocess.CalledProcessError:
        pass  # even without downloading the .whl the ordinary install below may work
    subprocess.check_call(
        [
            sys.executable,
            '-m',
            'pip',
            'install',
            pkg,
            '--break-system-packages',
            '-q',
            '--find-links',
            str(_WHEELS_DIR),
        ]
    )


_ensure('flask')


sys.path.insert(0, str(Path(__file__).parent))

# On Android the icons (icons/, icons.txt) NEVER go through the
# OTA hotfix (see OtaUpdater.kt) — only through a full APK rebuild.
# But when a hotfix is present, bridge_launcher.py replaces this module's __file__
# with a path inside filesDir/hotpatch, where icons/ and icons.txt
# physically don't exist. This used to silently zero out CLASS_ICONS and
# turn off all icons in Explorer/Properties. RSW_ICONS_DIR is an explicit path to the app's
# PERMANENT (baked-in) folder, which bridge_launcher.py
# passes through an environment variable precisely for this case; if
# it is absent (an ordinary `python app.py` launch from a PC), we use the previous
# behavior — a path next to this file.
_ICONS_BASE = Path(os.environ['RSW_ICONS_DIR']) if os.environ.get('RSW_ICONS_DIR') else Path(__file__).parent

ICONS_DIR = _ICONS_BASE / 'icons'
PORT = 47182  # a non-standard port — 8080 is often taken by other apps/ADB

CLASS_ICONS = {}
_icon_b64 = {}


def _load_icons():
    global CLASS_ICONS
    for p in [_ICONS_BASE / 'icons.json', _ICONS_BASE / 'icons.txt']:
        if not p.exists():
            continue
        try:
            txt = p.read_text(encoding='utf-8')
            if p.suffix == '.json':
                CLASS_ICONS = json.loads(txt)
            else:
                ns = {}
                exec(txt, {'__builtins__': {}}, ns)
                CLASS_ICONS = ns.get('CLASS_ICONS', {})
            break
        except Exception:
            pass
    if ICONS_DIR.exists():
        for f in ICONS_DIR.iterdir():
            if f.suffix.lower() == '.png':
                try:
                    _icon_b64[f.name] = 'data:image/png;base64,' + base64.b64encode(f.read_bytes()).decode()
                except Exception:
                    pass


_load_icons()


def icon_src(cls):
    # There never was an 'Instance.png' in icons/ — any class without an entry in
    # CLASS_ICONS used to silently stay without an icon. 'Unknown.png' is
    # really there.
    fn = CLASS_ICONS.get(cls, 'Unknown.png')
    return _icon_b64.get(fn, '')


state = {
    'parsed': None,
    'file_path': None,
    'static_cache': None,
}

HIDDEN = {
    'Debris',
    'CookiesService',
    'InsertService',
    'GamePassService',
    'VRService',
    'Selection',
    'ContextActionService',
    'Instance',
    'LuaWebService',
    'FilteredSelection',
    'LocalizationService',
    'PhysicsService',
    'TouchInputService',
    'AvatarSettings',
    'GuidRegistryService',
    'ProcessInstancePhysicsService',
    'HttpService',
    'UGCAvatarService',
    'VirtualInputManager',
    'VideoService',
    'CollectionService',
    'VideoCaptureService',
    'NonReplicatedCSGDictionaryService',
    'CSGDictionaryService',
    'TweenService',
    'PermissionsService',
}

# default sizes for new parts from the Add dialog (as in Roblox; the ladder is tall so there is something to climb)
_ADD_SIZE_DEFAULTS = {'Seat': (4, 1, 2), 'VehicleSeat': (4, 1, 2), 'TrussPart': (2, 10, 2), 'SpawnLocation': (6, 1, 6)}

PART_CLASSES = {
    'Part',
    'WedgePart',
    'CornerWedgePart',
    'TrussPart',
    'SpawnLocation',
    'Seat',
    'VehicleSeat',
    'SpherePart',
    # MeshPart used not to be included here — such objects were silently skipped
    # in build_all_scene_objects (see below) and didn't get into the scene at all,
    # although the parser sees them and the class is actively used in
    # the Lua sandbox/the "Add" dialog. We render it as an ordinary box (the real
    # .mesh geometry isn't parsed — see _extract_part_texture_id below
    # for the texture).
    'MeshPart',
    # UnionOperation (a CSG union) used not to be included here at all — such
    # objects were silently skipped and didn't get into the scene. Their real
    # geometry lies in the compressed binary blob MeshData2 (SharedString),
    # which we don't decode, so for now we draw a box by Size — with the
    # right CFrame/color/material (a union's Size is the dimension of the
    # finished body, so the box at least matches its bounding box).
    # We do NOT add NegateOperation: it is a "subtracted" part, it isn't
    # visible in the game.
    'UnionOperation',
}

# 2D interface classes (Roblox GUI) — rendered by a separate DOM overlay
# on top of the 3D viewport in Play (see index.html, buildGuiOverlay/#gui-overlay),
# and not as three.js/cannon.js scene objects, like PART_CLASSES.
GUI_ROOT_CLASSES = {'ScreenGui', 'BillboardGui', 'SurfaceGui'}
GUI_CONTAINER_CLASSES = {
    'Frame',
    'ScrollingFrame',
    'CanvasGroup',
}  # CanvasGroup: a container with a shared transparency (GroupTransparency)
GUI_LEAF_CLASSES = {
    'TextLabel',
    'TextButton',
    'TextBox',
    'ImageLabel',
    'ImageButton',
}
# UICorner/UIStroke aren't drawn as a separate DOM node — they are modifiers
# of the neighboring GUI object (border-radius / outline), see index.html
# applyGuiDecorationToParent. They used not to be in any of the class
# sets at all, so /api/gui_tree silently dropped them — the frontend
# never learned about the TopLeftRadius/.../Thickness stored in the
# .rbxl itself, and all GUI plates in Play were always drawn with square corners and
# without an outline, regardless of what is really configured in the file.
GUI_DECORATION_CLASSES = {
    'UICorner',
    'UIStroke',
    'UIScale',
    'UIListLayout',
    'UIGridLayout',
}  # layouts: the layout properties are needed by the client, they have no DOM node   # UIScale: the parent's scale (see applyGuiElementStyle)
GUI_CLASSES = GUI_ROOT_CLASSES | GUI_CONTAINER_CLASSES | GUI_LEAF_CLASSES | GUI_DECORATION_CLASSES

# The properties that the frontend really needs to draw the GUI overlay —
# a deliberately narrow list (like SCRIPT_CLASSES above in spirit), so as not to
# push arbitrary binary/rare properties over the network for the sake of one div.
GUI_PROPS = (
    'Name',
    'Position',
    'Size',
    'AnchorPoint',
    'Visible',
    'Enabled',
    'ZIndex',
    'BackgroundColor3',
    'BackgroundTransparency',
    'BorderSizePixel',
    'BorderColor3',
    'Text',
    'TextColor3',
    'TextTransparency',
    'TextSize',
    'TextScaled',
    'TextWrapped',
    'TextXAlignment',
    'TextYAlignment',
    'Font',
    'Image',
    'ScaleType',
    'ClipsDescendants',
    # UICorner: some files (this one included) store an independent radius
    # per corner (the newer UICorner variant in Roblox) instead of
    # one shared CornerRadius — the frontend understands both variants.
    'CornerRadius',
    'TopLeftRadius',
    'TopRightRadius',
    'BottomLeftRadius',
    'BottomRightRadius',
    # UIStroke
    'Color',
    'Thickness',
    'Transparency',
    # UIScale
    'Scale',
    # CanvasGroup
    'GroupTransparency',
    # SurfaceGui (an interface on a part's face)
    'Face',
    'SizingMode',
    'PixelsPerStud',
    'CanvasSize',
    'AlwaysOnTop',
    'Brightness',
    # BillboardGui (an interface in the world, facing the camera)
    'Adornee',
    'StudsOffset',
    'StudsOffsetWorldSpace',
    'SizeOffset',
    'ExtentsOffset',
    'MaxDistance',
    # UIListLayout / UIGridLayout (layout of descendants)
    'FillDirection',
    'Padding',
    'HorizontalAlignment',
    'AutomaticSize',
    'SizeConstraint',
    'VerticalAlignment',
    'SortOrder',
    'StartCorner',
    'CellSize',
    'CellPadding',
    'FillDirectionMaxCells',
    'LayoutOrder',
)

# Script/LocalScript run in DIFFERENT environments in real Roblox
# (server and client respectively) — 'side' is used by the frontend
# (index.html, /api/scripts) only to mark with a badge and in
# Output where the output came from; the engine itself keeps one shared Lua VM
# (there is no real client↔server network), see the comment at api_scripts below.
SCRIPT_SIDE = {'Script': 'server', 'LocalScript': 'client', 'ModuleScript': 'shared'}


def safe_float(v, default=0.0):
    try:
        f = float(v)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


def get_vec3(d, default=1.0):
    if not isinstance(d, dict):
        return default, default, default
    return (
        safe_float(d.get('x', default), default),
        safe_float(d.get('y', default), default),
        safe_float(d.get('z', default), default),
    )


def get_color(c):
    if not isinstance(c, dict):
        return '#a0a0a0'
    r = min(255, int(safe_float(c.get('r', 0.6)) * 255))
    g = min(255, int(safe_float(c.get('g', 0.6)) * 255))
    b = min(255, int(safe_float(c.get('b', 0.6)) * 255))
    return f'#{r:02x}{g:02x}{b:02x}'


def get_part_color(props):
    """BasePart color. In new .rbxl files (zstd, 2024+) the color lives in the
    Color3uint8 property (integers 0..255), NOT in Color3/Color (float 0..1) — previously
    only the latter were read, so all Parts from new files were
    gray (#a0a0a0): R6 Head/Torso/arms/legs without skin color, etc."""
    c8 = props.get('Color3uint8')
    if isinstance(c8, dict) and 'r' in c8:
        r = max(0, min(255, int(safe_float(c8.get('r', 160), 160))))
        g = max(0, min(255, int(safe_float(c8.get('g', 160), 160))))
        b = max(0, min(255, int(safe_float(c8.get('b', 160), 160))))
        return f'#{r:02x}{g:02x}{b:02x}'
    col = props.get('Color') or props.get('Color3') or props.get('BrickColor')
    return get_color(col) if isinstance(col, dict) else '#a0a0a0'


# Enum.MeshType (SpecialMesh.MeshType): Head=0, Torso=1, Wedge=2, Sphere=3,
# Cylinder=4, FileMesh=5, Brick=6, Prism=7, Pyramid=8, ParallelRamp=9,
# RightAngleRamp=10, CornerWedge=11. Previously 1 was read as a cylinder and 6
# (Brick) as a wedge — the numbers were mixed up.
MESHTYPE_TO_SHAPE = {
    0: 'head',
    1: 'box',
    2: 'wedge',
    3: 'sphere',
    4: 'cylinder',
    6: 'box',
    7: 'wedge',
    8: 'cone',
    9: 'wedge',
    10: 'wedge',
    11: 'wedge',
}


def find_special_mesh(ref, children_by_parent, all_props, referent_to_class):
    """Properties of a part's first SpecialMesh child (or None). Previously we
    looked it up by referent number (ref+1 / ref+2) — that worked only while the
    mesh lay in the file right after the part."""
    for child in children_by_parent.get(ref, ()):
        c = referent_to_class.get(child)
        if c == 'SpecialMesh':
            return all_props.get(child, {})
        if c in _LEGACY_MESH_TYPE:
            # BlockMesh/CylinderMesh — old classes of the same kind (Scale/Offset), the type is baked into the class
            return dict(all_props.get(child, {}), MeshType=_LEGACY_MESH_TYPE[c])
    return None


_LEGACY_MESH_TYPE = {'BlockMesh': 6, 'CylinderMesh': 4}


def get_pos(cf):
    if not isinstance(cf, dict):
        return 0.0, 0.0, 0.0
    pos = cf.get('position', {})
    if isinstance(pos, dict):
        return get_vec3(pos, 0.0)
    mat = cf.get('matrix')
    if isinstance(mat, (list, tuple)) and len(mat) >= 12:
        return (safe_float(mat[3]), safe_float(mat[7]), safe_float(mat[11]))
    return 0.0, 0.0, 0.0


def get_rot_matrix(cf):
    if not isinstance(cf, dict):
        return [1, 0, 0, 0, 1, 0, 0, 0, 1]
    mat = cf.get('matrix')
    if isinstance(mat, (list, tuple)) and len(mat) >= 9:
        return [safe_float(v) for v in mat[:9]]
    angles = cf.get('angles_deg')
    if angles:
        rx, ry, rz = [math.radians(a) for a in angles]
        cx, sx = math.cos(rx), math.sin(rx)
        cy, sy = math.cos(ry), math.sin(ry)
        cz, sz = math.cos(rz), math.sin(rz)
        return [
            cy * cz,
            -cy * sz,
            sy,
            sx * sy * cz + cx * sz,
            -sx * sy * sz + cx * cz,
            -sx * cy,
            -cx * sy * cz + sx * sz,
            cx * sy * sz + sx * cz,
            cx * cy,
        ]
    return [1, 0, 0, 0, 1, 0, 0, 0, 1]


# --- Union geometry from its SOURCE parts --------------------------------------------------------------
# The new union format stores the mesh in MeshData2 (compressed streams), and the old SolidMeshHolder is empty — then union_mesh_from_parsed
# returned None, and the union was drawn as a solid box by Size (the table in fnf.rbxl). But ChildData/ChildData2 hold a nested
# rbxm with the parts the union is made of (legs, tabletop...), in the union's LOCAL space. We build the mesh from them:
# real operands instead of a solid box. Limitations: subtracting operands (NegateOperation) are skipped, and the intersections of
# parts aren't merged — extra faces remain inside (it doesn't affect the look, since they are inside).
_UNION_CHILD_SHAPES_BOX = {
    None,
    1,
}  # Part.Shape: 1 = Block (default); other shapes are approximated by the operand's box


def _box_triangles(pos, rot, half):
    """Box (center pos, rotation rot as 3x3 by rows, half sizes half) -> (positions, normals, tri_index)."""
    positions, normals, index = [], [], []
    axes = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    for ax in axes:
        k = next(i for i in range(3) if ax[i] != 0)
        sgn = ax[k]
        u, v = [i for i in range(3) if i != k]
        base = len(positions)
        for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            loc = [0.0, 0.0, 0.0]
            loc[k] = sgn * half[k]
            loc[u] = su * half[u]
            loc[v] = sv * half[v]
            positions.append([pos[i] + sum(rot[i * 3 + j] * loc[j] for j in range(3)) for i in range(3)])
        nrm = [sum(rot[i * 3 + j] * ax[j] for j in range(3)) for i in range(3)]
        normals.append(nrm)
        # the traversal order depends on the sign and the parity of the axes — we take it so that the triangle's normal matches the face normal
        a, b, c, d = base, base + 1, base + 2, base + 3
        e1 = [positions[b][i] - positions[a][i] for i in range(3)]
        e2 = [positions[c][i] - positions[a][i] for i in range(3)]
        cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
        if sum(cr[i] * nrm[i] for i in range(3)) < 0:
            b, d = d, b
        index.append((len(normals) - 1, [a, b, c, a, c, d]))
    return positions, normals, index


def _collect_union_child_boxes(parsed, ref, depth=0, out=None):
    """Recursively collects the (pos, rot, half) operands of union ref in its local space. None — no data."""
    import os as _os, tempfile as _tmp
    from rbxl_parser import parse_rbxl as _parse

    out = [] if out is None else out
    ss = parsed.get('shared_strings') or []
    props = parsed['props'].get(ref, {})
    idx = props.get('ChildData2')
    if not isinstance(idx, (int, bytes, bytearray)):
        idx = props.get('ChildData')
    if depth > 4:
        return None
    if isinstance(idx, (bytes, bytearray)):
        # a PartOperationAsset from an rbxm container keeps ChildData as a raw nested rbxm, not a SharedString index
        blob = bytes(idx)
        if not blob:
            return None
        idx = ('raw', hash(blob))
    elif isinstance(idx, int) and 0 <= idx < len(ss) and ss[idx][1]:
        blob = ss[idx][1]
    else:
        return None
    cache = parsed.setdefault('_union_child_cache', {})
    child = cache.get(idx)
    if child is None:
        fd, path = _tmp.mkstemp(suffix='.rbxm')
        try:
            with _os.fdopen(fd, 'wb') as f:
                f.write(blob)
            child = _parse(path)
        except Exception:
            child = False
        finally:
            try:
                _os.unlink(path)
            except OSError:
                pass
        cache[idx] = child
    if not child:
        return None
    r2c, cp = child['referent_to_class'], child['props']
    got = False
    for cref, cls in r2c.items():
        if cls not in ('Part', 'MeshPart', 'UnionOperation', 'PartOperationAsset'):
            continue  # NegateOperation and the rest — we don't add
        pr = cp.get(cref, {})
        sz = pr.get('Size') or pr.get('InitialSize')
        cf = pr.get('CFrame')
        if not isinstance(sz, dict) or not isinstance(cf, dict):
            continue
        try:
            pos, rot = get_pos(cf), [float(v) for v in get_rot_matrix(cf)]
        except Exception:
            continue
        if cls in ('UnionOperation', 'PartOperationAsset'):
            # a nested union: we try its own operands (in its local space -> transfer into ours)
            sub = _collect_union_child_boxes(child, cref, depth + 1, [])
            if sub:
                for spos, srot, shalf in sub:
                    wp = [pos[i] + sum(rot[i * 3 + j] * spos[j] for j in range(3)) for i in range(3)]
                    wr = [sum(rot[i * 3 + k] * srot[k * 3 + j] for k in range(3)) for i in range(3) for j in range(3)]
                    out.append((wp, wr, shalf))
                    got = True
                continue
        out.append((pos, rot, (sz['x'] / 2, sz['y'] / 2, sz['z'] / 2)))
        got = True
    return out if got else None


def union_mesh_from_parsed(parsed, ref):
    """Union mesh: first the old format (SolidMeshHolder), otherwise one assembled from the source parts (ChildData/ChildData2)."""
    m = _union_mesh_solid(parsed, ref)
    if m is not None:
        return m
    cache = parsed.setdefault('_union_children_mesh', {})
    if ref in cache:
        return cache[ref]
    boxes = _collect_union_child_boxes(parsed, ref)
    result = None
    if boxes:
        positions, normals, index, normal_index = [], [], [], []
        for pos, rot, half in boxes:
            pts, nrms, faces = _box_triangles(pos, rot, half)
            base = len(positions)
            nbase = len(normals)
            positions.extend(pts)
            normals.extend(nrms)
            for ni, tri in faces:
                for t in tri:
                    index.append(base + t)
                    normal_index.append(nbase + ni)
        result = {
            'positions': positions,
            'normals': normals,
            'index': index,
            'normal_index': normal_index,
            'triangles': len(index) // 3,
        }
    cache[ref] = result
    return result


def serialize_prop(v):
    if isinstance(v, bytes):
        return v.decode('utf-8', 'replace')
    try:
        json.dumps(v)
        return v
    except Exception:
        return str(v)


CHUNK_SIZE = 48.0  # studs — the target side size of one fragment
CHUNK_MAX_GRID = 16  # a limit on both X and Z for the user's sake
# A threshold below which we don't cut an object — there is no point spawning fragments
# for a conventional 60x2x2 fence.
CHUNK_MIN_DIM = 64.0


def _rot_axis_world(rot, col):
    # rot — a row-wise 3x3 matrix (see get_rot_matrix); the world direction
    # of the local axis col is COLUMN col of the matrix (the multiplication R * e_col).
    return (rot[col], rot[3 + col], rot[6 + col])


def chunk_box_object(o):
    """Cuts a single box object into a grid of sub-fragments along the two largest
    dimensions (the third — usually the thickness — is left alone). Each fragment is a
    standalone object with an honest center and size, so that the distance
    to the player is computed per piece, not for the giant original."""
    dims = [('sx', o['sx']), ('sy', o['sy']), ('sz', o['sz'])]
    # dimension indexes from larger to smaller
    order = sorted(range(3), key=lambda i: -dims[i][1])
    big_a, big_b, keep = order[0], order[1], order[2]
    dim_names = ['sx', 'sy', 'sz']

    size_a = dims[big_a][1]
    size_b = dims[big_b][1]
    if max(size_a, size_b) < CHUNK_MIN_DIM:
        return [o]

    grid_a = max(1, min(CHUNK_MAX_GRID, math.ceil(size_a / CHUNK_SIZE)))
    grid_b = max(1, min(CHUNK_MAX_GRID, math.ceil(size_b / CHUNK_SIZE)))
    if grid_a == 1 and grid_b == 1:
        return [o]

    cell_a = size_a / grid_a
    cell_b = size_b / grid_b

    axis_a = _rot_axis_world(o['rot'], big_a)
    axis_b = _rot_axis_world(o['rot'], big_b)

    out = []
    for i in range(grid_a):
        # offset of fragment i's center along the local axis big_a from the center
        # of the original object (in studs, in local coordinates)
        off_a = -size_a * 0.5 + cell_a * (i + 0.5)
        for j in range(grid_b):
            off_b = -size_b * 0.5 + cell_b * (j + 0.5)
            wx = o['px'] + axis_a[0] * off_a + axis_b[0] * off_b
            wy = o['py'] + axis_a[1] * off_a + axis_b[1] * off_b
            wz = o['pz'] + axis_a[2] * off_a + axis_b[2] * off_b

            new_sizes = {dim_names[big_a]: cell_a, dim_names[big_b]: cell_b, dim_names[keep]: dims[keep][1]}

            chunk = dict(o)
            chunk.update(new_sizes)
            chunk['px'], chunk['py'], chunk['pz'] = wx, wy, wz
            # a synthetic but unique ref — the part's real ref is
            # encoded in the high bits, there must be no collisions with real
            # referents (usually < 10^6)
            chunk['ref'] = o['ref'] * 100000 + i * CHUNK_MAX_GRID + j
            chunk['source_ref'] = o['ref']
            out.append(chunk)
    return out


def chunk_large_objects(objs):
    out = []
    for o in objs:
        # meshId — real custom geometry (see _extract_real_mesh_id),
        # not a real bounding box: chunk_box_object cuts an object into
        # sub-boxes literally by its Size, which for a real mesh (the shape
        # almost never matches a rectangle) would break the
        # visible model into a set of wrong cubes instead of itself.
        # unionMesh — the same: a union has its own geometry (with cut-outs),
        # sub-boxes by Size would cover the cut-outs.
        if o.get('shape') == 'box' and not o.get('meshId') and not o.get('unionMesh'):
            out.extend(chunk_box_object(o))
        else:
            out.append(o)
    return out


# The scene version counter: edits in the editor (adding/deleting/changing
# an object's properties) mutate state['parsed'] IN PLACE, without recreating the
# dict itself — so id(parsed) doesn't change, and the caches below (build_all_scene_
# objects/get_chunk_index), keyed only by id(parsed), would keep
# silently serving data from before the edit.
# Every mutation point (see api_edit_prop/api_add_instance/api_delete)
# calls bump_scene_version() — caches are keyed on (id(parsed), version), so
# any edit honestly invalidates all of them at once.
_scene_version = {'v': 0}


def bump_scene_version():
    _scene_version['v'] += 1


# ---- Chunk-based streaming (like Minecraft / Unreal World Partition) ----
#
# All the previous iterations (one ray → a fan of rays → rays with a radius →
# rays of unlimited length) tried to solve "what to load" via
# the camera's view direction. That is NOT how it is usually done —
# no major open-world streaming engine ties geometry loading
# to the camera direction, only to the DISTANCE from the player: the world is
# cut once (when the map is opened) into a uniform 2D grid of cells
# along the X/Z axes (the Y height inside a cell isn't limited — the top of
# a tall tower stays in the same cell as its base), and on
# every tick we simply take all cells within loadRadius of the player.
# No raycasting, no camera direction — only position.
CHUNK_CELL_SIZE = 100.0  # studs per cell side

_chunk_index_cache = {'parsed_id': None, 'index': None}


def get_chunk_index():
    parsed = state.get('parsed')
    if not parsed:
        return {}
    pid = (id(parsed), _scene_version['v'])
    if _chunk_index_cache['parsed_id'] != pid:
        # We split large objects (chunk_large_objects, already present for the
        # .rbxl export) BEFORE laying them out into cells — otherwise a wall
        # 300 studs long lands in only one cell by its
        # center and won't be found when the player stands in a neighboring one, although
        # physically the wall is right in front of them.
        # Parts from ServerStorage/ReplicatedStorage/StarterPack (nw) don't exist in the world — they don't get into the scene;
        # their data for Clone() is served by a separate handler /api/scene?nw=1.
        objs = chunk_large_objects([o for o in build_all_scene_objects() if not o.get('nw')])
        index = {}
        for o in objs:
            # Half-size along X/Z (without accounting for rotation — a conservative
            # estimate slightly larger than the real OBB, but cheap and without
            # the risk of missing a cell the object really touches).
            half_x = math.sqrt(o['sx'] ** 2 + o['sz'] ** 2) * 0.5
            min_cx = int(math.floor((o['px'] - half_x) / CHUNK_CELL_SIZE))
            max_cx = int(math.floor((o['px'] + half_x) / CHUNK_CELL_SIZE))
            min_cz = int(math.floor((o['pz'] - half_x) / CHUNK_CELL_SIZE))
            max_cz = int(math.floor((o['pz'] + half_x) / CHUNK_CELL_SIZE))
            for ccx in range(min_cx, max_cx + 1):
                for ccz in range(min_cz, max_cz + 1):
                    index.setdefault((ccx, ccz), []).append(o)
        _chunk_index_cache.update(parsed_id=pid, index=index)
    return _chunk_index_cache['index']


def gather_objects_in_radius(cx, cy, cz, radius):
    # Circular (in the X/Z plan) selection of objects around the player — the cell grid
    # is used only as a fast way NOT to iterate over all objects
    # of the map (candidates are taken from the square of cells touching the circle of
    # radius radius), the "is it within the radius" filtering — by an honest
    # euclidean distance.
    index = get_chunk_index()
    if not index:
        return []
    min_cx = int(math.floor((cx - radius) / CHUNK_CELL_SIZE))
    max_cx = int(math.floor((cx + radius) / CHUNK_CELL_SIZE))
    min_cz = int(math.floor((cz - radius) / CHUNK_CELL_SIZE))
    max_cz = int(math.floor((cz + radius) / CHUNK_CELL_SIZE))
    seen_refs = set()
    result = []
    for ccx in range(min_cx, max_cx + 1):
        for ccz in range(min_cz, max_cz + 1):
            for o in index.get((ccx, ccz), ()):
                if o['ref'] in seen_refs:
                    continue  # an object could fall into several neighboring cells
                seen_refs.add(o['ref'])
                d = math.sqrt((o['px'] - cx) ** 2 + (o['py'] - cy) ** 2 + (o['pz'] - cz) ** 2)
                if d <= radius:
                    result.append((d, o))

    # We sort NOT by pure distance, but with a correction for the object's size.
    # Without this, when the overall budget (limit/streamCap in api_scene) is smaller
    # than the total number of objects in the radius, the top gets filled by nearby small parts
    # (grass, trash, decor right next to the player) — while a structurally important distant
    # wall or floor, which are really needed for the view, simply don't make
    # the cut. Large objects get a discount on their "effective"
    # distance (a logarithm — so that one giant terrain piece doesn't eat
    # the whole budget monopolistically, but an ordinary wall/floor noticeably beats
    # a scatter of small stuff at the same distance).
    def sort_key(pair):
        d, o = pair
        bounding_radius = math.sqrt(o['sx'] ** 2 + o['sy'] ** 2 + o['sz'] ** 2) * 0.5
        return max(0.0, d - bounding_radius) / (1.0 + math.log1p(bounding_radius))

    result.sort(key=sort_key)
    return result


_scene_build_cache = {'parsed_id': None, 'objs': None}


def _rbxassetid_num(value):
    """'rbxassetid://123' -> '123'. Filters out rbxasset://textures/... —
    those are files built into Studio, they have no numeric id and can't be
    pulled via /api/asset-proxy anyway (see the assetdelivery notes there)."""
    if not value:
        return None
    s = str(value)
    # Two asset link formats: 'rbxassetid://123' (new) and 'http://www.roblox.com/asset/?id=123'
    # (old; the classic R15 arms/legs 5487114xx and their textures are written this way). Previously only the
    # first was accepted — parts with the second lost both the mesh and the texture, and were drawn as a fallback cube.
    m = _re.search(r'(?:rbxassetid://|[?&]id=)(\d+)', s, _re.I)
    return m.group(1) if m else None


def _asset_url_num(value):
    """The numeric id from 'http://www.roblox.com/asset/?id=123' or 'rbxassetid://123'
    (ShirtTemplate/PantsTemplate are stored in the former form)."""
    if not value:
        return None
    s = str(value)
    if 'rbxasset://' in s and 'rbxassetid://' not in s:
        return None
    m = _re.search(r'\d+', s)
    return m.group() if m else None


_MATERIAL_LOCAL_MAP_RE = _re.compile(r'^localmat:[0-9a-f]{16}:(?:color|normal|metalness|roughness)$')


def _material_map_ref(value):
    """MaterialVariant texture: 'rbxassetid://123' -> '123', while a local fallback map
    'localmat:<token>:<kind>' stays a string (the hex token has digits, so _asset_url_num
    would cut a wrong numeric id out of it)."""
    if not value:
        return None
    s = str(value).strip()
    if _MATERIAL_LOCAL_MAP_RE.match(s):
        return s
    return _asset_url_num(s)


# The parts of an R6 character that clothing lies on (Shirt/Pants from sibling
# children of the same Model): shirt — torso and arms, pants — torso and legs
# (in the 585x559 template arms/legs lie in the same rectangles,
# so a shirt can't be put on the legs and pants on the arms).
R6_CLOTH_LIMBS = {
    'Torso': ('shirt', 'pants'),
    'Left Arm': ('shirt',),
    'Right Arm': ('shirt',),
    'Left Leg': ('pants',),
    'Right Leg': ('pants',),
}


def _extract_part_texture_id(ref, cls, props, children_by_parent, all_props, referent_to_class):
    """We look for ANY real (rbxassetid://) image source for a part:
    1) TextureID/Texture directly on the MeshPart,
    2) the Texture of a child Decal,
    3) the TextureId of a child SpecialMesh.
    The first one found wins — combining several textures on one
    box approximation won't work anyway, this is not a full UV mesh.

    Returns (texture_id, face) — face is taken ONLY from a Decal (its
    Face property — which face to apply it to, 'Front' by default,
    as in Roblox itself) and only for it: previously the texture was put as
    ONE material on the whole BoxGeometry — i.e. on ALL 6 faces at once
    (the default each-face-0..1 UV of Three.js), not on one, as in
    real Roblox — hence the "textures were laid out badly" (a stretched
    copy of the texture on all sides at once). For MeshPart.TextureID/
    SpecialMesh we don't return face — on a real mesh they wrap
    the whole surface, not one face, so "on all faces" is closer
    to the truth here (it is still only a box approximation, not a real mesh)."""
    if cls == 'MeshPart':
        # SurfaceAppearance.ColorMap — in Roblox it has priority over
        # MeshPart.TextureID (for such meshes TextureID is usually empty — as with
        # sharks, which for this reason had no texture).
        for child in children_by_parent.get(ref, ()):
            if referent_to_class.get(child) == 'SurfaceAppearance':
                tid = _rbxassetid_num(all_props.get(child, {}).get('ColorMap'))
                if tid:
                    return tid, None
        tid = _rbxassetid_num(props.get('TextureID') or props.get('Texture'))
        if tid:
            return tid, None
    for child in children_by_parent.get(ref, ()):
        child_cls = referent_to_class.get(child)
        if child_cls == 'Decal':
            child_props = all_props.get(child, {})
            tid = _rbxassetid_num(child_props.get('Texture'))
            if tid:
                # Face — a NormalId number; 0 (Right) is falsy under `or`, hence the explicit check for None
                _f = child_props.get('Face')
                return tid, (_f if _f is not None and _f != '' else 'Front')
        elif child_cls == 'SpecialMesh':
            tid = _rbxassetid_num(all_props.get(child, {}).get('TextureId'))
            if tid:
                return tid, None
    return None, None


_NORMAL_ID_NAMES = ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front']


def _normal_id_name(face):
    """Enum.NormalId (a number 0..5 or a name) -> the face name; unknown -> Front."""
    if isinstance(face, bool):
        return 'Front'
    if isinstance(face, (int, float)) and 0 <= int(face) <= 5:
        return _NORMAL_ID_NAMES[int(face)]
    if isinstance(face, str):
        if face.strip().isdigit() and 0 <= int(face) <= 5:
            return _NORMAL_ID_NAMES[int(face)]
        if face in _NORMAL_ID_NAMES:
            return face
    return 'Front'


def _extract_decals(ref, children_by_parent, all_props, referent_to_class):
    """ALL Decals of a part: [{tex, face, op}] — one per face (when there are several on
    one face, the one with the larger ZIndex wins, on a tie — the later one).
    Previously only the first one found was taken, and posters on other faces disappeared."""
    by_face = {}
    for order, child in enumerate(children_by_parent.get(ref, ())):
        if referent_to_class.get(child) != 'Decal':
            continue
        dp = all_props.get(child, {})
        tid = _rbxassetid_num(dp.get('Texture'))
        if not tid:
            continue
        face = _normal_id_name(dp.get('Face') if dp.get('Face') is not None else 'Front')
        try:
            op = max(0.0, min(1.0, 1.0 - float(dp.get('Transparency') or 0)))
        except (TypeError, ValueError):
            op = 1.0
        try:
            z = int(dp.get('ZIndex') or 1)
        except (TypeError, ValueError):
            z = 1
        key = (z, order)
        if face not in by_face or key >= by_face[face][0]:
            by_face[face] = (key, {'tex': tid, 'face': face, 'op': op})
    return [v[1] for v in by_face.values()]


def _surface_alpha_mode(ref, cls, children_by_parent, all_props, referent_to_class):
    """AlphaMode of the SurfaceAppearance whose ColorMap the MeshPart texture was taken from:
    0 = Overlay (alpha — «how much the texture covers the part's Color»), 1 = Transparency (alpha — transparency),
    2 = TintMask. None — the texture is not from a SurfaceAppearance (an ordinary TextureID: alpha = cutout)."""
    if cls != 'MeshPart':
        return None
    for child in children_by_parent.get(ref, ()):
        if referent_to_class.get(child) == 'SurfaceAppearance':
            cp = all_props.get(child, {})
            if not _rbxassetid_num(cp.get('ColorMap')):
                return None
            try:
                return int(cp.get('AlphaMode') or 0)
            except (TypeError, ValueError):
                return 0
    return None


def _extract_real_mesh_id(ref, cls, props, children_by_parent, all_props, referent_to_class):
    """MeshId for REAL geometry — unlike the shape heuristic in
    build_all_scene_objects (which merely picks the nearest of a FIXED
    SET of primitives: box/sphere/cylinder/cone/wedge), this is a separate
    custom mesh that previously wasn't loaded at all: MeshPart.MeshId
    and SpecialMesh.MeshId (with MeshType.FileMesh, the number 5 — the only
    type where MeshId points to real custom geometry from the server;
    Cylinder/Sphere/Wedge/Head etc. are built-in primitives, their
    MeshId is either empty or ignored by real Roblox too, so no
    real geometry needs to be loaded). Previously these MeshIds weren't
    read for geometry anywhere at all — FileMesh meshes (a BasePart with a child
    SpecialMesh, MeshType=5) and any MeshPart were rendered ONLY as a
    bounding box, hence "meshes don't load"/"crooked unwrap" — the texture
    was glued onto an approximation instead of the real shape and its real UVs."""
    if cls == 'MeshPart':
        mid = _rbxassetid_num(props.get('MeshId') or props.get('MeshID'))
        if mid:
            return mid
    for child in children_by_parent.get(ref, ()):
        if referent_to_class.get(child) == 'SpecialMesh':
            cp = all_props.get(child, {})
            mt = cp.get('MeshType', 0)
            if isinstance(mt, str):
                mt = int(mt) if mt.isdigit() else 0
            if mt == 5:
                mid = _rbxassetid_num(cp.get('MeshId'))
                if mid:
                    return mid
    return None


def build_all_scene_objects():
    # Previously this parsing (CFrame/rotation matrices, looking up a SpecialMesh for
    # the shape, color, Anchored/CanCollide) was run again over ALL map objects
    # on EVERY /api/scene call — and streaming calls it every
    # ~600 ms. On maps of several thousand parts (Castle Warfare) this
    # was the main cause of slowdowns: raycast/sorting themselves are in fact
    # fast, but every request first rebuilt the WHOLE object list
    # from scratch. The map doesn't change between openings — we cache the
    # built list by the id of the parsed map, like get_chunk_index.
    parsed = state.get('parsed')
    if not parsed:
        return []
    pid = (id(parsed), _scene_version['v'])
    if _scene_build_cache['parsed_id'] == pid:
        return _scene_build_cache['objs']

    # child ref -> parent ref from parent_map — we invert it once
    # for the whole scene build, instead of looking for children with a linear pass for every
    # part (on maps of thousands of objects that would be an O(n^2) build).
    children_by_parent = {}
    for child_ref, parent_ref in parsed['parent_map'].items():
        children_by_parent.setdefault(parent_ref, []).append(child_ref)

    # MaterialService/MaterialVariant: (name, BaseMaterial) -> maps. A part
    # refers to a variant by name in MaterialVariantSerialized (this is how the
    # gloveR/gloveL gloves get their own material 'main').
    material_variants = {}
    for vref, vcls in parsed['referent_to_class'].items():
        if vcls != 'MaterialVariant':
            continue
        vp = parsed['props'].get(vref, {})
        material_variants[(vp.get('Name'), vp.get('BaseMaterial'))] = {
            'name': vp.get('Name'),
            'colorMap': _material_map_ref(vp.get('ColorMap')),
            'normalMap': _material_map_ref(vp.get('NormalMap')),
            'roughnessMap': _material_map_ref(vp.get('RoughnessMap')),
            'metalnessMap': _material_map_ref(vp.get('MetalnessMap')),
            'studsPerTile': safe_float(vp.get('StudsPerTile', 10.0), 10.0) or 10.0,
        }

    objs = []
    for ref, cls in parsed['referent_to_class'].items():
        if cls not in PART_CLASSES:
            continue
        props = parsed['props'].get(ref, {})
        if props.get('Visible') is False:
            continue

        # Get the Position
        pos = props.get('Position', {})
        if isinstance(pos, dict):
            px = safe_float(pos.get('x', 0))
            py = safe_float(pos.get('y', 0))
            pz = safe_float(pos.get('z', 0))
        else:
            px = py = pz = 0

        # Get the CFrame (if present, it can override the position)
        cf = props.get('CFrame', {})
        # We use the CFrame only if it really contains a position or a matrix
        if isinstance(cf, dict) and ('position' in cf or 'matrix' in cf):
            cf_pos = get_pos(cf)
            # If get_pos returned non-(0,0,0) — we take the position from the CFrame
            if cf_pos != (0.0, 0.0, 0.0):
                px, py, pz = cf_pos
        rot_matrix = get_rot_matrix(cf)

        # Size
        sz = props.get('Size', props.get('size', {}))
        if isinstance(sz, dict):
            sx = max(0.05, safe_float(sz.get('x', 1), 1))
            sy = max(0.05, safe_float(sz.get('y', 1), 1))
            sz_ = max(0.05, safe_float(sz.get('z', 1), 1))
        elif isinstance(sz, (list, tuple)) and len(sz) >= 3:
            sx = max(0.05, safe_float(sz[0], 1))
            sy = max(0.05, safe_float(sz[1], 1))
            sz_ = max(0.05, safe_float(sz[2], 1))
        else:
            sx = sy = sz_ = 1.0

        # Color (Color3uint8 from new files, otherwise Color3/Color/BrickColor)
        color = get_part_color(props)

        # Transparency: previously not passed at all, and an invisible
        # HumanoidRootPart (Transparency=1, the size of the Torso) was drawn as
        # a solid gray block over the character.
        transp = safe_float(props.get('Transparency', 0.0), 0.0)
        opacity = max(0.0, min(1.0, 1.0 - transp))
        # A Head that is replaced by an accessory head (the Handle has its own
        # FaceCenterAttachment, like Baki_head): in Roblox the Head is hidden, otherwise
        # it covers the accessory's mesh (this is how it was: «the Head overlaps the texture»).
        if cls == 'Part' and props.get('Name') == 'Head':
            for sib in children_by_parent.get(parsed['parent_map'].get(ref), ()):
                if parsed['referent_to_class'].get(sib) != 'Accessory':
                    continue
                for handle in children_by_parent.get(sib, ()):
                    if parsed['referent_to_class'].get(handle) not in PART_CLASSES:
                        continue
                    if any(
                        parsed['referent_to_class'].get(a) == 'Attachment'
                        and parsed['props'].get(a, {}).get('Name') == 'FaceCenterAttachment'
                        for a in children_by_parent.get(handle, ())
                    ):
                        opacity = 0.0

        # Shape: Part.Shape (0=Ball, 1=Block, 2=Cylinder — axis along X),
        # class SpherePart, or a child SpecialMesh (Enum.MeshType).
        shape = 'sphere' if cls == 'SpherePart' else 'box'
        part_shape = props.get('shape', props.get('Shape'))
        if part_shape == 0:
            shape = 'sphere'
        elif part_shape == 2:
            shape = 'cylinderx'
        CONE_IDS = ['9756362', '1033714', '9887819', 'cone.mesh']
        mesh_scale = None
        mesh_offset = None
        sm = find_special_mesh(ref, children_by_parent, parsed['props'], parsed['referent_to_class'])
        if sm is not None:
            mt = sm.get('MeshType', 0)
            if isinstance(mt, str):
                mt = int(mt) if mt.isdigit() else 0
            mid = str(sm.get('MeshId', ''))
            sc = sm.get('Scale') or {}
            msx = safe_float(sc.get('x', 1), 1) if isinstance(sc, dict) else 1.0
            msy = safe_float(sc.get('y', 1), 1) if isinstance(sc, dict) else 1.0
            msz = safe_float(sc.get('z', 1), 1) if isinstance(sc, dict) else 1.0
            of = sm.get('Offset') or {}
            mox = safe_float(of.get('x', 0), 0) if isinstance(of, dict) else 0.0
            moy = safe_float(of.get('y', 0), 0) if isinstance(of, dict) else 0.0
            moz = safe_float(of.get('z', 0), 0) if isinstance(of, dict) else 0.0
            if any(cid in mid for cid in CONE_IDS):
                shape = 'cone'
            elif mt == 5:
                # FileMesh: the real size = the mesh's native size * Scale,
                # the part's Size does NOT take part — we pass Scale to the client.
                mesh_scale = [msx, msy, msz]
            elif mt in MESHTYPE_TO_SHAPE:
                shape = MESHTYPE_TO_SHAPE[mt]
                if shape == 'head':
                    # Head mesh — a rounded cylinder; the width = the depth
                    # (otherwise the R6 Head 2x1x1 would come out 2.5 wide).
                    sx, sy, sz_ = sz_ * msx, sy * msy, sz_ * msz
                else:
                    sx, sy, sz_ = sx * msx, sy * msy, sz_ * msz
            if mox or moy or moz:
                mesh_offset = [mox, moy, moz]
        name = props.get('Name', cls)

        # The part's Enum.Material and MaterialVariant
        material = props.get('Material')
        if not isinstance(material, int):
            material = 256
        mvar = None
        mv_name = props.get('MaterialVariantSerialized')
        if mv_name:
            mvar = material_variants.get((mv_name, material))

        # R6 clothing (Shirt/Pants next to the part in the same Model)
        cloth = None
        kinds = R6_CLOTH_LIMBS.get(name) if cls == 'Part' else None
        if kinds:
            shirt_id = pants_id = None
            for sib in children_by_parent.get(parsed['parent_map'].get(ref), ()):
                sc_cls = parsed['referent_to_class'].get(sib)
                if sc_cls == 'Shirt' and 'shirt' in kinds:
                    shirt_id = _asset_url_num(parsed['props'].get(sib, {}).get('ShirtTemplate'))
                elif sc_cls == 'Pants' and 'pants' in kinds:
                    pants_id = _asset_url_num(parsed['props'].get(sib, {}).get('PantsTemplate'))
            if shirt_id or pants_id:
                cloth = {'limb': name, 'shirt': shirt_id, 'pants': pants_id}

        texture_id, texture_face = _extract_part_texture_id(
            ref, cls, props, children_by_parent, parsed['props'], parsed['referent_to_class']
        )
        # The Decal's own transparency (0..1). A Decal on an invisible part (Transparency=1) is a common
        # trick for posters/signs: the part isn't visible, but the picture is. Previously the texture
        # was tinted with the PART's transparency, and such posters disappeared.
        texture_opacity = None
        if texture_id and texture_face is not None and texture_face != '':
            for _ch in children_by_parent.get(ref, ()):
                if parsed['referent_to_class'].get(_ch) == 'Decal':
                    _dp = parsed['props'].get(_ch, {})
                    if _rbxassetid_num(_dp.get('Texture')) == texture_id:
                        try:
                            texture_opacity = max(0.0, min(1.0, 1.0 - float(_dp.get('Transparency') or 0)))
                        except (TypeError, ValueError):
                            texture_opacity = 1.0
                        break
        decals = _extract_decals(ref, children_by_parent, parsed['props'], parsed['referent_to_class']) or None
        alpha_mode = _surface_alpha_mode(ref, cls, children_by_parent, parsed['props'], parsed['referent_to_class'])
        real_mesh_id = _extract_real_mesh_id(
            ref, cls, props, children_by_parent, parsed['props'], parsed['referent_to_class']
        )

        anchored = props.get('Anchored', False)
        if isinstance(anchored, str):
            anchored = anchored.lower() in ('true', '1')
        cancollide = props.get('CanCollide', True)
        if isinstance(cancollide, str):
            cancollide = cancollide.lower() in ('true', '1')

        # A union has a real mesh if SolidMeshHolder decodes.
        # We don't send the mesh itself over the network — the client fetches it via /api/union_mesh.
        union_mesh = cls == 'UnionOperation' and union_mesh_from_parsed(parsed, ref) is not None
        # Newer Studio saves a union WITHOUT embedded geometry (MeshData/MeshData2/ChildData are empty): only a link to its mesh
        # asset in Content («.../asset/?id=1999766009»). Such unions were drawn as a plain box (the TV's body, the screen frame…). The link
        # is fetched like a MeshPart's MeshId — the client fits the mesh into the union's Size.
        if cls == 'UnionOperation' and not union_mesh and not real_mesh_id:
            real_mesh_id = _rbxassetid_num(props.get('Content'))

        # The part's PivotOffset (an offset of the rotation point for GetPivot/PivotTo —
        # for example a door hinge): [x, y, z, R00..R22]; None if identity.
        pivot_offset = None
        _po = props.get('PivotOffset')
        if isinstance(_po, dict):
            _pp = list(get_pos(_po))
            _pr = [float(v) for v in get_rot_matrix(_po)]
            if any(abs(v) > 1e-6 for v in _pp) or any(
                abs(x - y) > 1e-6 for x, y in zip(_pr, [1, 0, 0, 0, 1, 0, 0, 0, 1])
            ):
                pivot_offset = _pp + _pr

        # The part lies in a container that doesn't exist in the world (ServerStorage/ReplicatedStorage — a template storage): the client doesn't draw it
        # and gives it no physics, but keeps the data — Clone() builds the copy's mesh in Workspace from it.
        _root = ref
        _pm = parsed['parent_map']
        _r2c = parsed['referent_to_class']
        _g = 0
        while _pm.get(_root) in _r2c and _g < 500:
            _root = _pm[_root]
            _g += 1
        not_in_world = _r2c.get(_root) in ('ServerStorage', 'ReplicatedStorage', 'StarterPack')

        objs.append(
            {
                'ref': ref,
                'class': cls,
                'name': name,
                'nw': bool(not_in_world),
                'shape': shape,
                'pivotOffset': pivot_offset,
                'px': px,
                'py': py,
                'pz': pz,
                'sx': sx,
                'sy': sy,
                'sz': sz_,
                'rot': rot_matrix,
                'color': color,
                'texture': texture_id,
                'textureFace': texture_face,
                'textureOpacity': texture_opacity,
                'decals': decals,
                'alphaMode': alpha_mode,
                'meshId': real_mesh_id,
                'opacity': opacity,
                'meshScale': mesh_scale,
                'meshOffset': mesh_offset,
                'cloth': cloth,
                'material': material,
                'mvar': mvar,
                'unionMesh': union_mesh,
                'anchored': bool(anchored),
                'cancollide': bool(cancollide),
                'disabled': bool(props.get('Disabled')) if cls in ('Seat', 'VehicleSeat') else False,
                'trussStyle': (
                    props.get('Style')
                    if isinstance(props.get('Style'), int) and not isinstance(props.get('Style'), bool)
                    else 0
                )
                if cls == 'TrussPart'
                else None,
            }
        )

    _scene_build_cache.update(parsed_id=pid, objs=objs)
    return objs


def make_scene_objects(cx=None, cy=None, cz=None, r=None, limit=None, chunk=False, points=None):
    parsed = state['parsed']
    if not parsed:
        return [], 0
    # nw parts (ServerStorage/ReplicatedStorage/StarterPack) aren't drawn and aren't counted in limit/total
    objs = [o for o in build_all_scene_objects() if not o.get('nw')]

    if chunk:
        objs = chunk_large_objects(objs)

    # Several points can be passed (not only cx,cy,cz) — the object's distance
    # is taken as the minimum to any of them. Used by the second,
    # points-based path in api_scene (the editor's ordinary scene load);
    # the main Play streaming now goes through the chunk-based
    # gather_objects_in_radius above and doesn't use this path.
    query_points = (
        list(points) if points else ([(cx, cy, cz)] if cx is not None and cy is not None and cz is not None else [])
    )

    if query_points:

        def dist_to_nearest_point(o):
            # The distance to the center understates the priority of large objects:
            # a long floor slab can have its center a hundred studs from
            # the player, while its edge is right under the feet. We approximate with a lower
            # bound of the distance to the object — we subtract the half-diagonal of
            # its dimensions (the radius of the circumscribed sphere) from the distance to
            # the center. The estimate is conservative (it may slightly understate
            # the real distance to the OBB), but is guaranteed not to discard
            # an object that is actually nearby.
            bounding_radius = math.sqrt(o['sx'] ** 2 + o['sy'] ** 2 + o['sz'] ** 2) * 0.5
            best = None
            for qx, qy, qz in query_points:
                center_d = math.sqrt((o['px'] - qx) ** 2 + (o['py'] - qy) ** 2 + (o['pz'] - qz) ** 2)
                d = max(0.0, center_d - bounding_radius)
                if best is None or d < best:
                    best = d
            return best

        if r is not None:
            objs = [o for o in objs if dist_to_nearest_point(o) <= r]
        objs.sort(key=dist_to_nearest_point)

    total = len(objs)
    if limit is not None:
        objs = objs[:limit]
    return objs, total


flask_app = Flask(__name__)

