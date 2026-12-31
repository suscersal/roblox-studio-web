
# ============ COLLABORATION (2+ people on one map) ============
# There is one server and it holds the single map state (state['parsed']); the second
# person opens the same address (http://<host-ip>:PORT) and enters the room code.
# All edits go through the same endpoints as before — each of them is wrapped in
# @_collab_track(...): under a shared lock the decorator takes a «before» snapshot, lets the
# edit through and writes an operation with the inverse action (undo) to the log — hence
# the «who changed what» history and rollback to a revision. The client (collab.js) long-polls
# /api/collab/poll every few seconds and re-reads the tree/scene.
# Off by default: until the host presses «Start» (/api/collab/start),
# the decorator writes nothing and the editor's behavior is as before. While the room
# is on, non-local write requests require the X-Collab-Token header.
import copy as _copy
import functools as _functools
import secrets as _secrets
import socket as _socket
import threading as _threading

COLLAB_MAX_OPS = 2000  # log length; old revisions drop out of the history
COLLAB_MAX_UNDO_BYTES = 65536  # We no longer snapshot a script's Source (such an edit isn't rolled back)
COLLAB_PEER_TTL = 15  # seconds without a poll — the person is considered gone

_collab = {
    'on': False,
    'token': None,
    'rev': 0,
    'base': 0,
    'ops': [],  # {rev,t,by,byId,type,ref,name,cls,prop,n,undo,redo}
    'peers': {},  # id -> {name, seen, sel}
    'pv': 0,  # «presence» version: changes when someone joined/changed their selected object
}
# One lock for everything: a map edit + a log write are atomic (while api_add without
# a lock could hand the same ref to two simultaneous PUTs); the Condition on
# it wakes the long-polls.
_collab_cond = _threading.Condition(_threading.RLock())
_MISSING = object()


def _collab_is_local():
    return request.remote_addr in ('127.0.0.1', '::1', '::ffff:127.0.0.1')


def _collab_who():
    cid = (request.headers.get('X-Collab-Id') or '')[:40]
    # the name arrives in a header via encodeURIComponent (Cyrillic isn't allowed in headers)
    name = _urlparse.unquote(request.headers.get('X-Collab-Name') or '').strip()[:32]
    if not name:
        name = 'host' if _collab_is_local() else (request.remote_addr or '?')
    return cid, name


def _collab_push(
    typ, ref=None, name='', cls='', prop='', n=1, undo=None, redo=None, who=None, remote=False, coalesce=True
):
    """Appends an operation to the log (call under _collab_cond). remote=True — the edit
    came through git from another author (who): we write it to our own log, but don't send it back."""
    c = _collab
    cid, me = _collab_who()
    if remote:
        cid, who = '', who or '?'
    else:
        who = me
    last = c['ops'][-1] if c['ops'] else None
    # consecutive edits of the SAME property by one person within 5 s — one entry
    # (an input field / script autosave): undo stays the very first old value
    if (
        coalesce
        and typ == 'set'
        and not remote
        and last
        and last['type'] == 'set'
        and cid
        and last['byId'] == cid
        and last['ref'] == ref
        and last['prop'] == prop
        and time.time() - last['t'] < 5
    ):
        c['rev'] += 1
        last.update(rev=c['rev'], t=time.time(), redo=redo)
        _cg_pending_add(last)
        _collab_cond.notify_all()
        return
    c['rev'] += 1
    op = {
        'rev': c['rev'],
        't': time.time(),
        'by': who,
        'byId': cid,
        'type': typ,
        'ref': ref,
        'name': name,
        'cls': cls,
        'prop': prop,
        'n': n,
        'undo': undo,
        'redo': redo,
    }
    c['ops'].append(op)
    if not remote:
        _cg_pending_add(op)
    if len(c['ops']) > COLLAB_MAX_OPS:
        drop = len(c['ops']) - COLLAB_MAX_OPS
        c['base'] = c['ops'][drop - 1]['rev']
        del c['ops'][:drop]
    _collab_cond.notify_all()


def _collab_reset(typ='reload'):
    """Another map was opened/created: the old map's history is meaningless."""
    c = _collab
    c['ops'] = []
    _collab_push(typ)
    c['base'] = c['rev']


# --- primitive actions that undo/redo are assembled from ---
# ('props', ref, {prop: value | _MISSING})  — restore property values
# ('put',   ref, cls, parent, props)           — create/restore an object
# ('rm',    ref)                               — delete an object
# ('parent', ref, parent)                      — change the parent


def _collab_apply(parsed, acts):
    for a in acts:
        k = a[0]
        if k == 'props':
            if a[1] not in parsed['referent_to_class']:
                continue
            p = parsed['props'].setdefault(a[1], {})
            for prop, val in a[2].items():
                if val is _MISSING:
                    p.pop(prop, None)
                else:
                    p[prop] = _copy.deepcopy(val)
        elif k == 'put':
            parsed['referent_to_class'][a[1]] = a[2]
            parsed['parent_map'][a[1]] = a[3]
            parsed['props'][a[1]] = _copy.deepcopy(a[4])
            if a[2] == 'MaterialService' and a[3] == -1:
                sr = parsed.get('service_refs')
                if not isinstance(sr, set):
                    sr = set(sr or ())
                    parsed['service_refs'] = sr
                sr.add(a[1])
            elif a[2] == 'MaterialVariant':
                types_map = globals().get('_MAT_VARIANT_TYPES')
                pt = parsed.get('prop_types')
                if isinstance(types_map, dict) and (pt is None or isinstance(pt, dict)):
                    if pt is None:
                        pt = parsed['prop_types'] = {}
                    for prop_name, type_id in types_map.items():
                        pt[('MaterialVariant', prop_name)] = type_id
        elif k == 'rm':
            for d in ('referent_to_class', 'parent_map', 'props'):
                parsed[d].pop(a[1], None)
            sr = parsed.get('service_refs')
            if isinstance(sr, set):
                sr.discard(a[1])
        elif k == 'parent':
            if a[1] in parsed['referent_to_class']:
                parsed['parent_map'][a[1]] = a[2]
    parsed['_modified'] = True
    bump_scene_version()


def _collab_obj(parsed, ref):
    """(class, name) of an object for the feed label."""
    cls = parsed['referent_to_class'].get(ref, '')
    return cls, str(parsed['props'].get(ref, {}).get('Name', ''))[:60]


def _collab_snapshot_props(parsed, ref, names):
    p = parsed['props'].get(ref, {})
    return {k: (_copy.deepcopy(p[k]) if k in p else _MISSING) for k in names}


def _collab_track(kind):
    """Decorator for editing endpoints. kind: set | add | del | move | reload | import."""

    def deco(fn):
        @_functools.wraps(fn)
        def wrapper(*args, **kwargs):
            with _collab_cond:
                if not (_collab['on'] or _cg['on']):
                    return fn(*args, **kwargs)
                if kind == 'reload' and _collab['on'] and not _collab_is_local():
                    return jsonify(
                        {'ok': False, 'error': _alang('Карту открывает только хост', 'Only the host can open a map')}
                    ), 403
                parsed = state['parsed']
                body = request.get_json(silent=True) if request.is_json else None
                body = body if isinstance(body, dict) else {}
                pre = None
                try:
                    if parsed and kind == 'set' and body.get('prop') is not None:
                        ref, prop = kwargs.get('ref'), body.get('prop')
                        names = [prop] + (['CFrame'] if prop in ('Position', 'Rotation') else [])
                        pre = _collab_snapshot_props(parsed, ref, names)
                        big = prop == 'Source' and len(str(pre.get('Source'))) > COLLAB_MAX_UNDO_BYTES
                        pre = None if big else (ref, prop, pre)
                    elif parsed and kind == 'del':
                        ref = kwargs.get('ref')
                        if ref in parsed['referent_to_class']:
                            cls, nm = _collab_obj(parsed, ref)
                            pre = (
                                ref,
                                cls,
                                nm,
                                parsed['parent_map'].get(ref, -1),
                                _copy.deepcopy(parsed['props'].get(ref, {})),
                            )
                    elif parsed and kind == 'move':
                        pm = parsed['parent_map']
                        pre = {r: pm.get(r, -1) for r in (body.get('refs') or []) if isinstance(r, int)}
                except Exception:  # a snapshot must not break the edit itself
                    traceback.print_exc()
                    pre = None
                rv = fn(*args, **kwargs)
                try:
                    resp = flask_app.make_response(rv)
                    js = resp.get_json(silent=True) if resp.status_code == 200 else None
                    if not (isinstance(js, dict) and js.get('ok')):
                        return rv
                    parsed = state['parsed']
                    if kind in ('reload',):
                        if _cg['on']:
                            _cg_disable(
                                _alang(
                                    'Открыта другая карта — git отключён, подключите заново',
                                    'Another map is open — git is disconnected, connect again',
                                )
                            )
                        _collab_reset('reload')
                    elif kind == 'import':
                        _collab_push('import', n=int(js.get('count') or 0))
                    elif kind == 'add':
                        ref = js.get('ref')
                        cls, nm = _collab_obj(parsed, ref)
                        snap = (
                            ref,
                            cls,
                            parsed['parent_map'].get(ref, -1),
                            _copy.deepcopy(parsed['props'].get(ref, {})),
                        )
                        _collab_push('add', ref, nm, cls, undo=[('rm', ref)], redo=[('put',) + snap])
                    elif kind == 'del' and pre:
                        ref, cls, nm, par, props = pre
                        _collab_push('del', ref, nm, cls, undo=[('put', ref, cls, par, props)], redo=[('rm', ref)])
                    elif kind == 'set' and pre:
                        ref, prop, old = pre
                        cls, nm = _collab_obj(parsed, ref)
                        new = _collab_snapshot_props(parsed, ref, list(old.keys()))
                        if ref not in parsed['referent_to_class'] or new == old:
                            return rv
                        _collab_push(
                            'set', ref, nm, cls, prop=prop or '', undo=[('props', ref, old)], redo=[('props', ref, new)]
                        )
                    elif kind == 'move' and pre:
                        moved = [r for r in (js.get('moved') or []) if r in pre]
                        if moved:
                            par = parsed['parent_map']
                            cls, nm = _collab_obj(parsed, moved[0])
                            _collab_push(
                                'move',
                                moved[0],
                                nm,
                                cls,
                                n=len(moved),
                                undo=[('parent', r, pre[r]) for r in moved],
                                redo=[('parent', r, par.get(r, -1)) for r in moved],
                            )
                except Exception:
                    traceback.print_exc()
                return rv

        return wrapper

    return deco


@flask_app.before_request
def _collab_gate():
    """Writing is allowed only from this device, or from the network with the code of an active room.
    RSW_ALLOW_REMOTE=1 lifts the restriction while no room is on."""
    c = _collab
    if not request.path.startswith('/api/'):
        return None
    if not c['on']:
        if (
            request.method in ('GET', 'HEAD', 'OPTIONS')
            or _collab_is_local()
            or os.environ.get('RSW_ALLOW_REMOTE') == '1'
        ):
            return None
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Изменения разрешены только с этого устройства. Включите комнату',
                    'Changes are allowed only from this device. Turn on a room',
                ),
            }
        ), 403
    is_collab = request.path.startswith('/api/collab/')
    if request.method in ('GET', 'HEAD', 'OPTIONS') and not (is_collab and request.path != '/api/collab/status'):
        return None
    if _collab_is_local():
        return None
    tok = request.headers.get('X-Collab-Token') or ''
    if c['token'] and _secrets.compare_digest(tok, c['token']):
        return None
    return jsonify(
        {'ok': False, 'error': _alang('Нужен код комнаты', 'A room code is required'), 'needToken': True}
    ), 403


def _collab_public(op):
    return {k: op[k] for k in ('rev', 't', 'by', 'byId', 'type', 'ref', 'name', 'cls', 'prop', 'n')}


def _collab_peers():
    now = time.time()
    return [
        {'id': i, 'name': p['name'], 'sel': p['sel']}
        for i, p in _collab['peers'].items()
        if now - p['seen'] < COLLAB_PEER_TTL
    ]


def _collab_touch():
    cid, who = _collab_who()
    if cid:
        sel = request.args.get('sel', type=int)
        old = _collab['peers'].get(cid)
        _collab['peers'][cid] = {'name': who, 'seen': time.time(), 'sel': sel}
        if old is None or old['sel'] != sel or old['name'] != who:
            _collab['pv'] += 1
            _collab_cond.notify_all()  # wake other people's polls — let them see it right away


def _collab_lan_urls():
    """ADDRESSES of THIS device on all networks. A guest needs the one from their network: at home it is
    usually 192.168.x.x, while 10.x is often a VPN/virtual adapter or a corporate network."""
    ips = set()
    # the default-route interface and one «probe» address from each private network:
    # no packet is sent — the OS just picks an interface (this is how virtual adapters are found too)
    for probe in ('8.8.8.8', '192.168.255.255', '172.16.255.255', '10.255.255.255'):
        try:
            s = _socket.socket(_socket.AF_INET, _socket.SOCK_DGRAM)
            s.connect((probe, 1))
            ips.add(s.getsockname()[0])
            s.close()
        except OSError:
            pass
    try:
        ips.update(i[4][0] for i in _socket.getaddrinfo(_socket.gethostname(), None, _socket.AF_INET))
    except OSError:
        pass
    ips = {ip for ip in ips if not ip.startswith(('127.', '169.254.', '0.'))}

    def rank(ip):
        if ip.startswith('192.168.'):
            return 0
        if _re.match(r'172\.(1[6-9]|2\d|3[01])\.', ip):
            return 1
        return 2 if ip.startswith('10.') else 3

    return ['http://%s:%d' % (ip, PORT) for ip in sorted(ips, key=lambda x: (rank(x), x))]


@flask_app.route('/api/collab/status')
def api_collab_status():
    c = _collab
    with _collab_cond:
        out = {
            'ok': True,
            'on': c['on'],
            'rev': c['rev'],
            'base': c['base'],
            'peers': _collab_peers(),
            'local': _collab_is_local(),
        }
        if c['on'] and _collab_is_local():  # the code and addresses are seen only by the host
            out['token'] = c['token']
            out['urls'] = _collab_lan_urls()
        return jsonify(out)


@flask_app.route('/api/collab/start', methods=['POST'])
def api_collab_start():
    if not _collab_is_local():
        return jsonify(
            {'ok': False, 'error': _alang('Комнату запускает только хост', 'Only the host can start the room')}
        ), 403
    with _collab_cond:
        if not _collab['on']:
            _collab['on'] = True
            # without look-alike characters (0/O, 1/I) — the code is dictated by voice
            _collab['token'] = ''.join(_secrets.choice('ABCDEFGHJKMNPQRSTUVWXYZ23456789') for _ in range(6))
            _collab_reset('reload')
        _collab_cond.notify_all()
    return api_collab_status()


@flask_app.route('/api/collab/stop', methods=['POST'])
def api_collab_stop():
    if not _collab_is_local():
        return jsonify(
            {'ok': False, 'error': _alang('Комнату закрывает только хост', 'Only the host can close the room')}
        ), 403
    with _collab_cond:
        _collab.update({'on': False, 'token': None, 'ops': [], 'peers': {}})
        _collab['base'] = _collab['rev']
        _collab_cond.notify_all()
    return jsonify({'ok': True})


@flask_app.route('/api/collab/join', methods=['POST'])
def api_collab_join():
    with _collab_cond:
        if not _collab['on']:
            return jsonify({'ok': False, 'error': _alang('Комната не запущена', 'The room is not running')}), 404
        _collab_touch()
        return jsonify({'ok': True, 'rev': _collab['rev'], 'peers': _collab_peers()})


@flask_app.route('/api/collab/poll')
def api_collab_poll():
    """Long-poll: waits for a revision newer than since (up to wait seconds). If since is greater than
    the current revision (the server was restarted) — reset=True, the client re-reads everything."""
    since = request.args.get('since', 0, type=int)
    wait = min(max(request.args.get('wait', 15, type=float), 0), 25)
    deadline = time.time() + wait
    with _collab_cond:
        _collab_touch()
        pv0 = _collab['pv']
        while _collab['on'] and _collab['rev'] <= since and _collab['pv'] == pv0:
            left = deadline - time.time()
            if left <= 0:
                break
            _collab_cond.wait(min(left, 5))
            _collab_touch()
        c = _collab
        if not c['on']:
            return jsonify({'ok': True, 'on': False, 'rev': c['rev'], 'ops': [], 'peers': []})
        reset = since > c['rev'] or since < c['base']
        ops = [] if reset else [_collab_public(o) for o in c['ops'] if o['rev'] > since]
        return jsonify({'ok': True, 'on': True, 'rev': c['rev'], 'reset': reset, 'ops': ops, 'peers': _collab_peers()})


@flask_app.route('/api/collab/ping')
def api_collab_ping():
    """A light presence mark: the client calls it when the selected object changes."""
    with _collab_cond:
        if _collab['on']:
            _collab_touch()
    return jsonify({'ok': True})


@flask_app.route('/api/collab/history')
def api_collab_history():
    limit = min(request.args.get('limit', 100, type=int), COLLAB_MAX_OPS)
    with _collab_cond:
        ops = _collab['ops'][-limit:][::-1]  # newest on top
        return jsonify(
            {
                'ok': True,
                'rev': _collab['rev'],
                'base': _collab['base'],
                'ops': [dict(_collab_public(o), undoable=o['undo'] is not None) for o in ops],
            }
        )


@flask_app.route('/api/collab/revert', methods=['POST'])
def api_collab_revert():
    """Rolls the map back to the state right AFTER revision `rev`: undoes all later
    operations from newest to oldest. History is not rewritten — the rollback itself becomes
    an operation (it can be rolled back too)."""
    body = request.get_json(silent=True) or {}
    try:
        target = int(body.get('rev'))
    except (TypeError, ValueError):
        return jsonify({'ok': False, 'error': _alang('Нужен rev', 'rev is required')}), 400
    with _collab_cond:
        c, parsed = _collab, state['parsed']
        if not c['on'] or not parsed:
            return jsonify({'ok': False, 'error': _alang('Нет открытой комнаты/карты', 'No open room/map')}), 400
        if target < c['base'] or target > c['rev']:
            return jsonify(
                {
                    'ok': False,
                    'error': _alang(
                        'Эта ревизия уже выпала из истории', 'This revision has already dropped out of the history'
                    ),
                }
            ), 400
        later = [o for o in c['ops'] if o['rev'] > target]
        if not later:
            return jsonify({'ok': True, 'reverted': 0, 'rev': c['rev']})
        bad = [o['rev'] for o in later if o['undo'] is None]
        if bad:
            return jsonify(
                {
                    'ok': False,
                    'error': _alang('Не откатываются операции: %s', 'These operations cannot be reverted: %s')
                    % bad[:5],
                }
            ), 409
        undo_all = [a for o in reversed(later) for a in o['undo']]
        redo_all = [a for o in later for a in o['redo']]
        _collab_apply(parsed, undo_all)
        _collab_push('revert', n=len(later), prop=str(target), undo=redo_all, redo=undo_all)
        return jsonify({'ok': True, 'reverted': len(later), 'rev': c['rev']})


# ---------- fallback: edits through a git server ----------
# When there is no direct connection (different networks, Wi-Fi client isolation, closed
# ports), edits travel through any git repository. The repository holds base.rbxl
# (the original map) and ops/<author>.jsonl — the edit log of EACH author in their
# own file, so git never sees a merge conflict. «Synchronize»
# = append own new edits → fetch+rebase → apply others' → push.
# New objects of two people can get the same ref (api_add takes max+1),
# so in the file objects are named by canonical names: a number — an object of the original
# map, [author, ref] — one created later; everyone maps them to their own refs.
import json as _json
import re as _re
import shutil as _shutil
import subprocess as _subprocess

_CG_DIR = os.environ.get('RSW_COLLAB_GIT_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'collab-git')
_cg = {'on': False, 'sync': None, 'err': '', 'last': ''}


def _cg_path(*p):
    return os.path.join(_CG_DIR, *p)


def _cg_save():
    d = dict(_cg['sync'])
    d['mine'] = sorted(d['mine'])
    with open(_cg_path('.git', 'rsw-sync.json'), 'w', encoding='utf-8') as f:
        _json.dump(d, f, ensure_ascii=False)


def _cg_restore():
    """After the editor restarts we pick up the already connected repository."""
    try:
        with open(_cg_path('.git', 'rsw-sync.json'), encoding='utf-8') as f:
            d = _json.load(f)
        d['mine'] = set(d.get('mine', []))
        _cg['sync'], _cg['on'] = d, True
    except (OSError, ValueError):
        pass


def _cg_disable(why=''):
    _cg['on'], _cg['err'] = False, why
    try:
        os.remove(_cg_path('.git', 'rsw-sync.json'))
    except OSError:
        pass


def _cg_git(*args, cwd=None, timeout=90):
    try:
        p = _subprocess.run(
            ['git'] + list(args),
            cwd=cwd or _CG_DIR,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=dict(os.environ, GIT_TERMINAL_PROMPT='0', LC_ALL='C'),
        )
    except FileNotFoundError:
        return 127, _alang(
            'git не найден: установите git и перезапустите редактор',
            'git not found: install git and restart the editor',
        )
    except _subprocess.TimeoutExpired:
        return 124, _alang(
            'git: нет ответа (сеть или запрос пароля). Настройте вход заранее: SSH-ключ или токен',
            'git: no response (network or a password prompt). Set up sign-in beforehand: an SSH key or a token',
        )
    return p.returncode, ((p.stdout or '') + (p.stderr or '')).strip()


# --- JSON representation of actions (tuples/«no property» don't live in JSON) ---
def _cg_enc(v):
    if v is _MISSING:
        return {'__m': 1}
    if isinstance(v, (bytes, bytearray)):  # binary properties (Terrain, attributes, etc.)
        return {'__b': _b64.b64encode(bytes(v)).decode('ascii')}
    if isinstance(v, tuple):
        return {'__t': [_cg_enc(x) for x in v]}
    if isinstance(v, list):
        return [_cg_enc(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _cg_enc(x) for k, x in v.items()}
    return v


def _cg_dec(v):
    if isinstance(v, dict):
        if '__m' in v:
            return _MISSING
        if '__b' in v:
            return _b64.b64decode(v['__b'])
        if '__t' in v:
            return tuple(_cg_dec(x) for x in v['__t'])
        return {k: _cg_dec(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_cg_dec(x) for x in v]
    return v


def _cg_acts_json(acts):
    out = []
    for a in acts:
        if a[0] == 'props':
            out.append(['props', a[1], {p: _cg_enc(v) for p, v in a[2].items()}])
        elif a[0] == 'put':
            out.append(['put', a[1], a[2], a[3], _cg_enc(a[4])])
        else:
            out.append(list(a))
    return out


def _cg_pending_add(op):
    """Each own edit is appended to disk immediately — it survives a restart before sending."""
    if not _cg['on'] or op['type'] not in ('set', 'add', 'del', 'move', 'revert', 'import'):
        return
    rec = {k: op[k] for k in ('t', 'type', 'name', 'cls', 'prop', 'n')}
    rec['acts'] = _cg_acts_json(op['redo']) if op.get('redo') else None
    try:
        with open(_cg_path('.git', 'rsw-pending.jsonl'), 'a', encoding='utf-8') as f:
            f.write(_json.dumps(rec, ensure_ascii=False) + '\n')
    except OSError:
        traceback.print_exc()


def _cg_pending_count():
    try:
        with open(_cg_path('.git', 'rsw-pending.jsonl'), encoding='utf-8') as f:
            return sum(1 for l in f if l.strip())
    except OSError:
        return 0


# --- refs: local <-> canonical ---
def _cg_cref(s, ref):
    if not isinstance(ref, int) or ref < 0:
        return ref
    if str(ref) in s['l2c']:
        return s['l2c'][str(ref)]
    if ref in s['mine']:
        return [s['slug'], ref]
    return ref


def _cg_lref(s, parsed, c, create=False):
    if isinstance(c, list):
        slug, r = c
        if slug == s['slug']:
            return r
        key = '%s:%s' % (slug, r)
        if key in s['c2l']:
            return s['c2l'][key]
        if create:
            new = max(parsed['referent_to_class'], default=0) + 1
            s['c2l'][key] = new
            s['l2c'][str(new)] = [slug, r]
            return new
        return None
    return c


def _cg_canon_act(s, a):
    k = a[0]
    if k == 'props':
        return ['props', _cg_cref(s, a[1]), a[2]]
    if k == 'put':
        return ['put', _cg_cref(s, a[1]), a[2], _cg_cref(s, a[3]), a[4]]
    if k == 'rm':
        return ['rm', _cg_cref(s, a[1])]
    return ['parent', _cg_cref(s, a[1]), _cg_cref(s, a[2])]


def _cg_local_act(s, parsed, a):
    """An action from a file -> an internal tuple with local refs (None — we don't have the object)."""
    k = a[0]
    if k == 'put':
        ref = _cg_lref(s, parsed, a[1], create=True)
        par = _cg_lref(s, parsed, a[3])
        return ('put', ref, a[2], -1 if par is None else par, _cg_dec(a[4]))
    ref = _cg_lref(s, parsed, a[1])
    if ref is None or ref not in parsed['referent_to_class']:
        return None
    if k == 'props':
        return ('props', ref, _cg_dec(a[2]))
    if k == 'rm':
        return ('rm', ref)
    par = _cg_lref(s, parsed, a[2])
    return ('parent', ref, -1 if par is None else par)


def _collab_inverse(parsed, a):
    """The inverse action for a single action — taken BEFORE it is applied."""
    k, ref = a[0], a[1]
    r2c = parsed['referent_to_class']
    if k == 'props':
        p = parsed['props'].get(ref, {})
        return [('props', ref, {n: (_copy.deepcopy(p[n]) if n in p else _MISSING) for n in a[2]})]
    if k in ('put', 'rm') and ref in r2c:
        return [('put', ref, r2c[ref], parsed['parent_map'].get(ref, -1), _copy.deepcopy(parsed['props'].get(ref, {})))]
    if k == 'put':
        return [('rm', ref)]
    if k == 'parent':
        return [('parent', ref, parsed['parent_map'].get(ref, -1))]
    return []


def _cg_mask(u):
    """A token/password inside an https address (https://TOKEN@… or user:pass@…) is never given out."""
    return _re.sub(r'(https?://)[^/@\s]+@', r'\1***@', u or '')


def _cg_lww(s, a, t, who, local=False):
    """«Last one wins» for props/parent: for each (object, property) pair we remember
    (time, author) of the last applied edit. The (time, author) order is common to everyone,
    so with simultaneous edits everyone converges on one value. local=True — only
    remember our own edit. Returns the action (possibly without stale properties) or None."""
    if a[0] not in ('props', 'parent'):
        return a
    stamp, st, ref = s.setdefault('stamp', {}), (t, who), _json.dumps(a[1])
    if a[0] == 'parent':
        k = ref + '|@parent'
        if not local and tuple(stamp.get(k) or (0, '')) > st:
            return None
        stamp[k] = list(st)
        return a
    keep = {}
    for p, v in a[2].items():
        k = ref + '|' + p
        if not local and tuple(stamp.get(k) or (0, '')) > st:
            continue
        stamp[k] = list(st)
        keep[p] = v
    return ['props', a[1], keep] if keep else None


def _cg_export():
    """Own new edits -> ops/<me>.jsonl (with canonical refs). Returns how many were written."""
    s, pf = _cg['sync'], _cg_path('.git', 'rsw-pending.jsonl')
    if not os.path.exists(pf):
        return 0
    with open(pf, encoding='utf-8') as f:
        raw = [_json.loads(l) for l in f if l.strip()]
    out = _cg_path('ops', s['slug'] + '.jsonl')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    try:
        with open(out, encoding='utf-8') as f:
            seq = sum(1 for l in f if l.strip())
    except OSError:
        seq = 0
    with open(out, 'a', encoding='utf-8') as f:
        for o in raw:
            acts = o.get('acts')
            if o['type'] == 'add' and acts:
                s['mine'].add(acts[0][1])  # from now on the object is «mine»
            if acts is not None:
                acts = [_cg_canon_act(s, a) for a in acts]
                for a in acts:
                    _cg_lww(s, a, o['t'], s['slug'], local=True)
            f.write(
                _json.dumps(
                    {
                        'seq': seq,
                        't': o['t'],
                        'by': s['name'],
                        'type': o['type'],
                        'name': o['name'],
                        'cls': o['cls'],
                        'prop': o['prop'],
                        'n': o['n'],
                        'acts': acts,
                    },
                    ensure_ascii=False,
                )
                + '\n'
            )
            seq += 1
    os.remove(pf)
    _cg_save()
    return len(raw)


def _cg_apply_remote():
    """Applies other people's edits from ops/*.jsonl that we haven't seen yet. -> (applied, skipped)."""
    s, parsed = _cg['sync'], state['parsed']
    ops_dir = _cg_path('ops')
    done = skipped = 0
    if not parsed or not os.path.isdir(ops_dir):
        return 0, 0
    batch, newcur = [], {}
    for fn in sorted(os.listdir(ops_dir)):
        slug = fn[:-6]
        if not fn.endswith('.jsonl') or slug == s['slug']:
            continue
        with open(os.path.join(ops_dir, fn), encoding='utf-8') as f:
            lines = [l for l in f.read().split('\n') if l.strip()]
        cur = s['cursor'].get(slug, 0)
        for i, l in enumerate(lines[cur:], cur):
            try:
                o = _json.loads(l)
            except ValueError:
                break  # an unfinished line — we'll pick it up next time
            batch.append((o.get('t', 0), slug, i, o))
            cur = i + 1
        newcur[slug] = cur
    # edits of different authors — in time order: so an object (put) comes before the edits that refer to it
    batch.sort(key=lambda x: (x[0], x[1], x[2]))
    for t, slug, _i, o in batch:
        if o.get('acts') is None:
            skipped += 1  # import etc.: can't be reproduced from a file
            continue
        undo, redo, first = [], [], None
        for a in o['acts']:
            a = _cg_lww(s, a, t, slug)
            if a is None:
                continue  # we already have a fresher edit
            la = _cg_local_act(s, parsed, a)
            if la is None:
                continue
            undo.append(_collab_inverse(parsed, la))
            _collab_apply(parsed, [la])
            redo.append(la)
            first = la[1] if first is None else first
        if redo:
            _collab_push(
                o['type'],
                first,
                o.get('name', ''),
                o.get('cls', ''),
                o.get('prop', ''),
                o.get('n', 1),
                undo=[x for u in reversed(undo) for x in u],
                redo=redo,
                who=o.get('by', slug),
                remote=True,
            )
            done += 1
    s['cursor'].update(newcur)
    _cg_save()
    return done, skipped


def _cg_branch():
    rc, out = _cg_git('rev-parse', '--abbrev-ref', 'HEAD')
    return out if rc == 0 and out != 'HEAD' else 'main'


def _cg_fail(msg, code=400):
    msg = _cg_mask(msg)
    _cg['err'] = msg
    return jsonify({'ok': False, 'error': msg}), code


def _cg_host_only():
    if not _collab_is_local():
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Git-синхронизацию настраивает только хост', 'Only the host configures git synchronization'
                ),
            }
        ), 403
    return None


# --- transport without git: directly through the GitHub API (for the APK, which has no git binary) ---
# The same files (meta.json, base.rbxl, ops/<author>.jsonl), only instead of clone/push/fetch —
# requests to the repository's REST API. A token with access to ONE repository is needed
# (fine-grained, Contents: Read and write); the repository must not be empty (at least a README).
import base64 as _b64
import hashlib as _hashlib
import urllib.error as _urlerr
import urllib.request as _urlreq

_GH_API = os.environ.get('RSW_GH_API') or 'https://api.github.com'


def _gh_parse(remote):
    """-> (owner, repository, token-from-address) or None if this is not a GitHub address."""
    m = _re.match(
        r'^(?:https?://(?:([^/@\s]+)@)?github\.com/|git@github\.com:|ssh://git@github\.com/|github\.com/)'
        r'([\w.-]+)/([\w.-]+?)(?:\.git)?/?$',
        remote.strip(),
    ) or _re.match(r'^()([\w.-]+)/([\w.-]+?)(?:\.git)?$', remote.strip())
    if not m:
        return None
    tok = (m.group(1) or '').split(':')[-1]
    return m.group(2), m.group(3), tok


def _gh_req(method, path, token, body=None, raw=False, timeout=60):
    """-> (http code, JSON | bytes | error text). Code 0 — no connection."""
    data = _json.dumps(body).encode('utf-8') if body is not None else None
    req = _urlreq.Request(_GH_API + path, data=data, method=method)
    req.add_header('Authorization', 'Bearer ' + token)
    req.add_header('Accept', 'application/vnd.github.raw+json' if raw else 'application/vnd.github+json')
    req.add_header('X-GitHub-Api-Version', '2022-11-28')
    req.add_header('User-Agent', 'roblox-studio-web')
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with _urlreq.urlopen(req, timeout=timeout) as r:
            payload = r.read()
            if raw:
                return r.status, payload
            return r.status, (_json.loads(payload) if payload else {})
    except _urlerr.HTTPError as e:
        try:
            msg = _json.loads(e.read()).get('message', '')
        except Exception:
            msg = ''
        return e.code, msg or str(e)
    except (_urlerr.URLError, OSError) as e:
        return 0, _alang('нет связи с GitHub (%s)', 'no connection to GitHub (%s)') % e


def _gh_err(st, msg):
    if st == 0:
        return msg
    if st == 401:
        return _alang(
            'GitHub не принял токен (401): он неверный или истёк',
            'GitHub rejected the token (401): it is invalid or expired',
        )
    if st in (403, 404):
        return _alang(
            'GitHub %d: нет доступа к репозиторию. Проверьте имя и что у токена выбран именно этот '
            'репозиторий с правом Contents: Read and write (%s)',
            'GitHub %d: no access to the repository. Check the name and that the token has exactly this repository selected with Contents: Read and write (%s)',
        ) % (st, msg)
    if st == 409 and 'empty' in str(msg).lower():
        return _alang(
            'Репозиторий пустой: создайте его с файлом README (Add a README file) и повторите',
            'The repository is empty: create it with a README file (Add a README file) and try again',
        )
    return 'GitHub %d: %s' % (st, msg)


def _gh_put(token, g, path, data, message, sha=None):
    body = {'message': message, 'content': _b64.b64encode(data).decode('ascii'), 'branch': g['branch']}
    if sha:
        body['sha'] = sha
    return _gh_req('PUT', '/repos/%s/%s/contents/%s' % (g['owner'], g['repo'], path), token, body=body, timeout=180)


def _gh_get(token, g, path, raw=False):
    return _gh_req(
        'GET',
        '/repos/%s/%s/contents/%s?ref=%s' % (g['owner'], g['repo'], path, g['branch']),
        token,
        raw=raw,
        timeout=120,
    )


def _cg_setup_api(owner, repo, token, name):
    if not _re.fullmatch(r'[A-Za-z0-9_\-]{10,255}', token):
        return _cg_fail(
            _alang(
                'Токен выглядит неверно: вставьте его целиком, без пробелов',
                'The token looks wrong: paste it in full, without spaces',
            )
        )
    with _collab_cond:
        st, info = _gh_req('GET', '/repos/%s/%s' % (owner, repo), token)
        if st != 200:
            return _cg_fail(_gh_err(st, info))
        if (info.get('permissions') or {}).get('push') is False:
            return _cg_fail(
                _alang(
                    'У токена нет права записи: нужен Contents: Read and write',
                    'The token has no write permission: Contents: Read and write is required',
                )
            )
        g = {'owner': owner, 'repo': repo, 'branch': info.get('default_branch') or 'main', 'sha': {}, 'mine': ''}
        st, meta = _gh_get(token, g, 'meta.json')
        if st not in (200, 404):
            return _cg_fail(_gh_err(st, meta))
        joining = st == 200
        slug = _re.sub(r'[^A-Za-z0-9_-]+', '_', name)[:20] + '-' + _secrets.token_hex(2)
        if joining:
            st, base = _gh_get(token, g, 'base.rbxl', raw=True)
            if st != 200:
                return _cg_fail(
                    _alang('Не удалось скачать base.rbxl: ', 'Could not download base.rbxl: ') + _gh_err(st, base)
                )
        else:
            parsed, src = state['parsed'], state['file_path']
            if not parsed or not src or not os.path.isfile(src):
                return _cg_fail(
                    _alang('Сначала откройте карту (с файла на диске)', 'Open a map first (from a file on disk)')
                )
            if parsed.get('_modified'):
                return _cg_fail(
                    _alang(
                        'В карте есть несохранённые изменения: сохраните её (Save) и повторите',
                        'The map has unsaved changes: save it (Save) and try again',
                    )
                )
        if os.path.exists(_CG_DIR):  # we don't delete the previous folder — we move it aside
            os.rename(_CG_DIR, _CG_DIR + '.old-%d' % int(time.time()))
        # an empty .git is needed only as a place for sync service files (rsw-sync/pending)
        os.makedirs(_cg_path('.git'))
        os.makedirs(_cg_path('ops'))
        if joining:
            work = _cg_path('work.rbxl')
            with open(work, 'wb') as f:
                f.write(base)
            try:
                parsed = parse_rbxl(work)
            except Exception as e:
                return _cg_fail(_alang('Не удалось открыть base.rbxl: %s', 'Could not open base.rbxl: %s') % e)
            state['parsed'], state['file_path'] = parsed, work
            _recents_add_file(work, name='work.rbxl (git)')
            if _collab['on']:
                _collab_reset('reload')
            bump_scene_version()
        else:
            with open(src, 'rb') as f:
                data = f.read()
            for path, blob in (
                ('base.rbxl', data),
                ('meta.json', _json.dumps({'format': 1, 'base': 'base.rbxl', 'created_by': name}).encode('utf-8')),
            ):
                st, r = _gh_put(
                    token, g, path, blob, _alang('Начало совместной работы: ', 'Collaboration started: ') + path
                )
                if st not in (200, 201):
                    return _cg_fail(_gh_err(st, r))
        _cg['sync'] = {
            'slug': slug,
            'name': name,
            'remote': 'github.com/%s/%s' % (owner, repo),
            'mode': 'api',
            'token': token,
            'gh': g,
            'cursor': {},
            'mine': set(),
            'c2l': {},
            'l2c': {},
        }
        _cg['on'], _cg['err'] = True, ''
        _cg_save()
        applied = skipped = 0
        if joining:
            bad = _cg_fetch_api(_cg['sync'])
            if bad:
                _cg_save()
                return _cg_fail(bad)
            applied, skipped = _cg_apply_remote()
        _cg['last'] = time.strftime('%H:%M:%S')
        _cg_save()
        return jsonify({'ok': True, 'joined': joining, 'applied': applied, 'skipped': skipped})


def _cg_fetch_api(s):
    """Downloads other people's ops files that changed since last time. -> error text or None."""
    g, token = s['gh'], s['token']
    mine = 'ops/%s.jsonl' % s['slug']
    st, lst = _gh_get(token, g, 'ops')
    if st == 404:
        lst = []  # nobody has sent anything yet
    elif st != 200 or not isinstance(lst, list):
        return _gh_err(st, lst)
    for e in lst:
        key = 'ops/' + e['name']
        if not e['name'].endswith('.jsonl') or key == mine or g['sha'].get(key) == e['sha']:
            continue
        st, raw = _gh_get(token, g, key, raw=True)
        if st != 200:
            return _gh_err(st, raw)
        with open(_cg_path(key), 'wb') as f:
            f.write(raw)
        g['sha'][key] = e['sha']
    return None


def _cg_sync_api():
    """Send our own ops file, download changed ones of others, apply (call under _collab_cond)."""
    s = _cg['sync']
    g, token = s['gh'], s['token']
    sent = _cg_export()  # own edits -> the local ops/<me>.jsonl (the sending below is idempotent)
    mine = 'ops/%s.jsonl' % s['slug']
    if os.path.exists(_cg_path(mine)):
        with open(_cg_path(mine), 'rb') as f:
            data = f.read()
        h = _hashlib.sha256(data).hexdigest()
        if h != g.get('mine'):
            for attempt in (1, 2):
                st, r = _gh_put(
                    token, g, mine, data, _alang('Правки: %s', 'Edits: %s') % s['name'], sha=g['sha'].get(mine)
                )
                if st in (200, 201):
                    g['sha'][mine], g['mine'] = r['content']['sha'], h
                    break
                if st in (409, 422) and attempt == 1:  # lost the sha (for example, the file already exists)
                    st2, meta = _gh_get(token, g, mine)
                    if st2 == 200 and isinstance(meta, dict):
                        g['sha'][mine] = meta.get('sha')
                        continue
                _cg_save()
                return _cg_fail(_gh_err(st, r))
    bad = _cg_fetch_api(s)
    if bad:
        _cg_save()
        return _cg_fail(bad)
    pulled, skipped = _cg_apply_remote()
    _cg['err'], _cg['last'] = '', time.strftime('%H:%M:%S')
    _cg_save()
    return jsonify({'ok': True, 'sent': sent, 'pulled': pulled, 'skipped': skipped})


@flask_app.route('/api/collab/git/status')
def api_cg_status():
    s = _cg['sync'] or {}
    return jsonify(
        {
            'ok': True,
            'git': bool(_shutil.which('git')),
            'on': _cg['on'],
            'api': s.get('mode') == 'api',
            'remote': _cg_mask(s.get('remote', '')),
            'name': s.get('name', ''),
            'pending': _cg_pending_count() if _cg['on'] else 0,
            'err': _cg['err'],
            'last': _cg['last'],
            'work': (state['file_path'] or '') if _cg['on'] else '',
        }
    )


@flask_app.route('/api/collab/git/setup', methods=['POST'])
def api_cg_setup():
    """Connects a repository. If empty — we start from the current map (base.rbxl);
    if it has base.rbxl inside — we join: the map from the repository is opened and the edits are applied."""
    bad = _cg_host_only()
    if bad:
        return bad
    body = request.get_json(silent=True) or {}
    remote = (body.get('remote') or '').strip()
    name = (body.get('name') or '').strip()[:32] or 'Host'
    if not remote:
        return _cg_fail(_alang('Укажите адрес репозитория', 'Enter the repository address'))
    if (
        remote.startswith('-')
        or any(c in remote for c in '\r\n\x00')
        or _re.match(r'[A-Za-z][A-Za-z0-9+.-]*::', remote)
    ):
        return _cg_fail(_alang('Некорректный адрес репозитория', 'Invalid repository address'))
    gh = _gh_parse(remote)
    token = (body.get('token') or '').strip() or (gh[2] if gh else '')
    if gh and token and (body.get('api') or not _shutil.which('git')):
        return _cg_setup_api(gh[0], gh[1], token, name)  # without git: via the GitHub API
    if not _shutil.which('git'):
        return _cg_fail(
            _alang(
                'git на этом устройстве нет (так в APK). Укажите токен GitHub — тогда синхронизация '
                'пойдёт напрямую через интернет, без git',
                'There is no git on this device (as in the APK). Enter a GitHub token — then synchronization will go directly over the internet, without git',
            )
        )
    with _collab_cond:
        if os.path.exists(_CG_DIR):  # we don't delete the previous folder — we move it aside
            os.rename(_CG_DIR, _CG_DIR + '.old-%d' % int(time.time()))
        rc, out = _cg_git('clone', '--', remote, _CG_DIR, cwd=os.path.dirname(_CG_DIR), timeout=180)
        if rc != 0:
            return _cg_fail('git clone: ' + out[-400:])
        joining = os.path.exists(_cg_path('base.rbxl'))
        slug = _re.sub(r'[^A-Za-z0-9_-]+', '_', name)[:20] + '-' + _secrets.token_hex(2)
        _cg_git('config', 'user.name', name)
        _cg_git('config', 'user.email', slug + '@rsw.local')
        if joining:
            work = _cg_path('work.rbxl')
            _shutil.copyfile(_cg_path('base.rbxl'), work)
            try:
                parsed = parse_rbxl(work)
            except Exception as e:
                return _cg_fail(_alang('Не удалось открыть base.rbxl: %s', 'Could not open base.rbxl: %s') % e)
            state['parsed'], state['file_path'] = parsed, work
            _recents_add_file(work, name='work.rbxl (git)')
            if _collab['on']:
                _collab_reset('reload')
            bump_scene_version()
        else:
            parsed, src = state['parsed'], state['file_path']
            if not parsed or not src or not os.path.isfile(src):
                return _cg_fail(
                    _alang('Сначала откройте карту (с файла на диске)', 'Open a map first (from a file on disk)')
                )
            if parsed.get('_modified'):
                return _cg_fail(
                    _alang(
                        'В карте есть несохранённые изменения: сохраните её (Save) и повторите',
                        'The map has unsaved changes: save it (Save) and try again',
                    )
                )
            _shutil.copyfile(src, _cg_path('base.rbxl'))
            with open(_cg_path('.gitignore'), 'w', encoding='utf-8') as f:
                f.write('work.rbxl\n')
            with open(_cg_path('meta.json'), 'w', encoding='utf-8') as f:
                _json.dump({'format': 1, 'base': 'base.rbxl', 'created_by': name}, f)
            _cg_git('checkout', '-B', 'main')
        _cg['sync'] = {'slug': slug, 'name': name, 'remote': remote, 'cursor': {}, 'mine': set(), 'c2l': {}, 'l2c': {}}
        _cg['on'], _cg['err'] = True, ''
        _cg_save()
        if not joining:
            _cg_git('add', '-A')
            rc, out = _cg_git(
                'commit',
                '-m',
                _alang('Начало совместной работы: исходная карта', 'Collaboration started: the original map'),
            )
            rc, out = _cg_git('push', '-u', 'origin', 'main', timeout=180)
            if rc != 0:
                return _cg_fail('git push: ' + out[-400:])
        applied = skipped = 0
        if joining:
            applied, skipped = _cg_apply_remote()
        _cg['last'] = time.strftime('%H:%M:%S')
        return jsonify({'ok': True, 'joined': joining, 'applied': applied, 'skipped': skipped})


@flask_app.route('/api/collab/git/sync', methods=['POST'])
def api_cg_sync():
    bad = _cg_host_only()
    if bad:
        return bad
    if not _cg['on']:
        return _cg_fail(_alang('Git не подключён', 'Git is not connected'))
    with _collab_cond:
        if not state['parsed']:
            return _cg_fail(
                _alang(
                    'Карта не открыта: откройте work.rbxl из папки collab-git',
                    'The map is not open: open work.rbxl from the collab-git folder',
                )
            )
        if _cg['sync'].get('mode') == 'api':
            return _cg_sync_api()
        sent = _cg_export()
        if sent:
            _cg_git('add', '-A')
            _cg_git('commit', '-m', _alang('Правки: %s (+%d)', 'Edits: %s (+%d)') % (_cg['sync']['name'], sent))
        branch = _cg_branch()
        pulled = skipped = 0
        for attempt in (1, 2):
            rc, out = _cg_git('fetch', 'origin', timeout=120)
            if rc != 0:
                return _cg_fail('git fetch: ' + out[-400:])
            if _cg_git('rev-parse', '--verify', 'origin/' + branch)[0] == 0:
                rc, out = _cg_git('rebase', 'origin/' + branch)
                if rc != 0:
                    _cg_git('rebase', '--abort')
                    return _cg_fail('git rebase: ' + out[-400:])
            d, k = _cg_apply_remote()
            pulled, skipped = pulled + d, skipped + k
            rc, out = _cg_git('push', '-u', 'origin', branch, timeout=180)
            if rc == 0:
                break
            if attempt == 2:
                return _cg_fail('git push: ' + out[-400:])  # the edits are already in the local repository
        _cg['err'], _cg['last'] = '', time.strftime('%H:%M:%S')
        return jsonify({'ok': True, 'sent': sent, 'pulled': pulled, 'skipped': skipped})


@flask_app.route('/api/collab/git/off', methods=['POST'])
def api_cg_off():
    bad = _cg_host_only()
    if bad:
        return bad
    with _collab_cond:
        _cg_disable('')
    return jsonify({'ok': True})


_cg_restore()


@flask_app.route('/collab.js')
def collab_js():
    try:
        with open('collab.js', 'r', encoding='utf-8') as f:
            src = f.read()
    except OSError:
        src = '/* collab.js not found */'
    return _no_cache(Response(src, mimetype='application/javascript'))


# Where to download from if there is no local file yet — the same list as in
# setup_termux.sh. The autoload below makes setup_termux.sh itself
# optional: the server downloads what's missing on demand by itself.
VENDOR_SOURCES = {
    # CodeMirror 5 (+ autocompletion addons) have been removed — the script editor
    # is now on CodeMirror 6, as a single bundle (see cm6-bundle.min.js below):
    # it also works properly with mobile keyboards, which CM5 couldn't do.
    'three.min.js': 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
    'MTLLoader.js': 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/MTLLoader.js',
    'OBJLoader.js': 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/OBJLoader.js',
    'cannon.min.js': 'https://cdnjs.cloudflare.com/ajax/libs/cannon.js/0.6.2/cannon.min.js',
    'fengari-web.js': 'https://cdn.jsdelivr.net/npm/fengari-web@0.1.4/dist/fengari-web.js',
    # cm6-bundle.min.js is NOT a public CDN library but our own
    # file built by rollup (see entry.mjs/rollup.config.mjs in the root
    # of the repository — it can be rebuilt from there: `npm install
    # @codemirror/state @codemirror/view @codemirror/commands
    # @codemirror/language @codemirror/autocomplete @codemirror/legacy-modes
    # @codemirror/theme-one-dark @codemirror/search @lezer/highlight rollup
    # @rollup/plugin-node-resolve @rollup/plugin-terser && npx rollup -c`).
    # Such a file has no ready public CDN — we download it from OUR OWN
    # repository on GitHub, with the same plain HTTP GET as all the other
    # vendor files here. For this the file itself must be committed to the repo
    # at the path vendor/cm6-bundle.min.js — if the link below doesn't fit
    # (for example, the repository was renamed/moved), fix the URL.
    'cm6-bundle.min.js': 'https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/vendor/cm6-bundle.min.js',
}


def _download_vendor_file(fn):
    """Downloads fn from the CDN straight into VENDOR_DIR. True — success (the file is on disk)."""
    url = VENDOR_SOURCES.get(fn)
    if not url:
        return False
    # Fallback mirrors: jsdelivr/cdnjs are often unavailable without a VPN, while
    # github raw with a copy from the repository itself is usually available.
    urls = [url]
    if (VENDOR_DIR / fn).suffix == '.js':
        urls.append('https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/vendor/' + fn)
    try:
        VENDOR_DIR.mkdir(parents=True, exist_ok=True)
        data = None
        last_err = None
        for u in urls:
            try:
                req = _req.Request(u, headers={'User-Agent': 'Mozilla/5.0'})
                with _req.urlopen(req, timeout=15) as resp:
                    data = resp.read()
                if data:
                    break
            except (_urlerr.URLError, _urlerr.HTTPError, OSError, TimeoutError) as e:
                last_err = e
        if not data:
            raise last_err or OSError(_alang('пустой ответ', 'empty response'))
        # We write to a temporary file and rename it — if a parallel
        # request for the same file arrives at the same time, nobody will see a
        # partially written .js/.css.
        tmp = VENDOR_DIR / (fn + '.part')
        tmp.write_bytes(data)
        tmp.replace(VENDOR_DIR / fn)
        print(f'[RbxStudio] vendor: downloaded {fn} ({len(data)} bytes)')
        return True
    except (_urlerr.URLError, _urlerr.HTTPError, OSError, TimeoutError) as e:
        print(f'[RbxStudio] vendor: could not download {fn}: {e}')
        return False


@flask_app.route('/vendor/<path:fn>')
def vendor_files(fn):
    # Local copies of CodeMirror/Three.js/Cannon.js/fengari.
    # index.html loads them by the relative path 'vendor/...'; if the file
    # isn't on disk yet (the first launch, setup_termux.sh wasn't run),
    # we download it here on demand — after that all launches are offline,
    # without a network at all, because the file already lies in VENDOR_DIR.
    path = VENDOR_DIR / fn
    if not path.exists():
        if not _download_vendor_file(fn):
            return '', 404
    return send_from_directory(str(VENDOR_DIR), fn)


# Abstract / internal / service classes that Studio's metadata still lists with a category but that cannot be
# created from Insert Object. Maintained by hand (the metadata has no "creatable" flag).
_ADD_NOT_CREATABLE = {
    'Light',
    'Constraint',
    'StyleBase',
    'TextSource',
    'SurfaceGuiBase',
    'ValueBase',
    'AvatarRules',
    'RenderingTest',
    'AuroraScript',
    'TextChatService',
}


@flask_app.route('/api/class_meta')
def api_class_meta():
    """Classes for the «Add» dialog, from Studio's ReflectionMetadata (class_metadata.py).
    Same filter as Studio's Insert Object: has a ClassCategory, not a service, not
    Insertable=false / Browsable=false / Deprecated, and not gated behind an FFlag
    (those are experimental and off in a regular Studio build).
    Returns {'ok', 'classes': [{name, category, order, parent}]} sorted by category then ExplorerOrder, name."""
    out = []
    for name, m in CLASS_META.items():
        if (
            name in _ADD_NOT_CREATABLE
            or not m.get('c')
            or m.get('s')
            or m.get('i') == 0
            or m.get('b') == 0
            or m.get('d')
            or m.get('f')
        ):
            continue
        out.append({'name': name, 'category': m['c'], 'order': m.get('o', 1000), 'parent': m.get('p', '')})
    out.sort(key=lambda x: (x['category'], x['order'], x['name']))
    return jsonify({'ok': True, 'classes': out})


@flask_app.route('/api/class_icons')
def api_class_icons():
    """Class icons (data-URI) for the «Add» dialog: ?classes=Part,Script,..."""
    names = [c for c in (request.args.get('classes') or '').split(',') if c][:400]
    return jsonify({'ok': True, 'icons': {c: icon_src(c) for c in names}})


@flask_app.route('/icons/<path:fn>')
def serve_icon(fn):
    if ICONS_DIR.exists():
        return send_from_directory(str(ICONS_DIR), fn)
    return '', 404


