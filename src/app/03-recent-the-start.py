# ============ Recent (the start screen) ============
# recent_files.json lies in the same data folder as roblox_auth.json
# (RSW_DATA_DIR on Android, otherwise next to app.py). Two kinds of entries:
#   {'kind': 'file',   'path', 'name', 'opened'}  — a local .rbxl/.rbxlx
#   {'kind': 'roblox', 'placeId', 'universeId', 'name', 'opened'} — a place from Roblox
# Files chosen via <input type=file> have no path on disk on the server, so
# their copy is put into recent_files/ (at most RECENTS_MAX of them, old ones are cleaned up).
RECENTS_MAX = 12
RECENTS_MAX_COPY = 100 * 1024 * 1024


def _recents_dir():
    return Path(os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent))


def _recents_copy_dir():
    return _recents_dir() / 'recent_files'


def _recents_load():
    try:
        d = json.loads((_recents_dir() / 'recent_files.json').read_text(encoding='utf-8'))
        return [e for e in d if isinstance(e, dict) and e.get('kind') in ('file', 'roblox')]
    except Exception:
        return []


def _recents_key(e):
    return (
        ('file', os.path.normcase(str(e.get('path', ''))))
        if e.get('kind') == 'file'
        else ('roblox', str(e.get('placeId', '')))
    )


def _recents_save(items):
    """Writes the list and cleans up copies of downloads that are no longer referenced."""
    d = _recents_dir()
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / 'recent_files.json.tmp'
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding='utf-8')
    os.replace(tmp, d / 'recent_files.json')
    cd = _recents_copy_dir()
    if cd.is_dir():
        keep = {
            os.path.normcase(os.path.realpath(e['path'])) for e in items if e.get('kind') == 'file' and e.get('path')
        }
        for f in cd.iterdir():
            if f.is_file() and os.path.normcase(os.path.realpath(f)) not in keep:
                try:
                    f.unlink()
                except Exception:
                    pass


def _recents_add(entry):
    """Must not break the main scenario: any errors are swallowed."""
    try:
        import datetime

        entry['opened'] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
        items = [e for e in _recents_load() if _recents_key(e) != _recents_key(entry)]
        items.insert(0, entry)
        _recents_save(items[:RECENTS_MAX])
    except Exception:
        traceback.print_exc()


def _recents_add_file(path, name=None):
    p = Path(path)
    if not name:  # reopening: we keep the previous (original) name of the entry
        key = ('file', os.path.normcase(str(p)))
        name = next((e.get('name') for e in _recents_load() if _recents_key(e) == key), None)
    _recents_add({'kind': 'file', 'path': str(p), 'name': name or p.name})


@flask_app.route('/api/recents/remove', methods=['POST'])
def api_recents_remove():
    """Remove an entry from «recent» (the ⋮ item on a card). The file itself is not deleted,
    except the internal copy of a download in recent_files/."""
    body = request.get_json(silent=True) or {}
    kind = body.get('kind')
    if kind not in ('file', 'roblox'):
        return jsonify(
            {'ok': False, 'error': _alang('kind должен быть file или roblox', 'kind must be file or roblox')}
        ), 400
    probe = {'kind': kind, 'path': body.get('path', ''), 'placeId': body.get('placeId', '')}
    key = _recents_key(probe)
    items = _recents_load()
    kept = [e for e in items if _recents_key(e) != key]
    try:
        _recents_save(kept)
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500
    return jsonify({'ok': True, 'removed': len(items) - len(kept)})


@flask_app.route('/api/recents')
def api_recents():
    """Recently opened: local files (existing ones only) and places from Roblox."""
    out = []
    for e in _recents_load():
        if e['kind'] == 'file' and not (e.get('path') and os.path.isfile(e['path'])):
            continue
        out.append(e)
    return jsonify({'ok': True, 'recents': out})


@flask_app.route('/api/open', methods=['POST'])
@_collab_track('reload')
def api_open():
    body = request.json or {}
    path = body.get('path', '')
    shown = (
        body.get('name') or ''
    ).strip() or None  # the real file name (Android hands over a copy imported_<digits>.rbxl)
    try:
        parsed = parse_rbxl(path)
        state['parsed'] = parsed
        state['file_path'] = path
        _recents_add_file(path, name=shown)
        return jsonify({'ok': True, 'count': len(parsed['referent_to_class'])})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 400


@flask_app.route('/api/open/upload', methods=['POST'])
@_collab_track('reload')
def api_open_upload():
    """Opening an .rbxl/.rbxlx chosen through an ORDINARY system file
    manager (<input type=file> on the frontend, see pickRbxlFileForOpen() in
    index.html) — used everywhere except the Android APK with the SAF bridge (there
    Kotlin already puts the file into the app's private storage and passes
    the ordinary /api/open a real path on disk).

    Unlike /api/open, a path on the SERVER's disk for a file chosen by
    the user doesn't exist here in principle — the browser hands over only
    BYTES (this applies to desktop too: the server and the browser tab are physically
    not required to be the same machine). So we save to a temporary file
    and parse it as usual."""
    import tempfile

    if 'file' not in request.files:
        return jsonify({'ok': False, 'error': _alang('Файл не передан', 'No file provided')}), 400

    file = request.files['file']
    if file.filename == '':
        return jsonify({'ok': False, 'error': _alang('Имя файла пустое', 'The file name is empty')}), 400

    suffix = Path(file.filename).suffix or '.rbxl'
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            file.save(tmp.name)
            tmp_path = tmp.name
    except Exception as e:
        return jsonify({'ok': False, 'error': f'Could not save the file: {e}'}), 500

    try:
        parsed = parse_rbxl(tmp_path)
        state['parsed'] = parsed
        # We have no real path on the user's disk (the temporary file
        # will be deleted now) — we leave file_path empty so that Ctrl+S/
        # saveFile() opens "Save as" itself instead of a silent write into a
        # vanished temp file.
        state['file_path'] = None
        try:  # a copy for the «recent» list (the upload has no path on disk)
            if os.path.getsize(tmp_path) <= RECENTS_MAX_COPY:
                import shutil

                safe = _re.sub(r'[^\w.\- ]', '_', Path(file.filename).name)[:120] or 'place.rbxl'
                cd = _recents_copy_dir()
                cd.mkdir(parents=True, exist_ok=True)
                dst = cd / safe
                shutil.copyfile(tmp_path, dst)
                _recents_add_file(dst, name=Path(file.filename).name)
        except Exception:
            traceback.print_exc()
        return jsonify(
            {
                'ok': True,
                'count': len(parsed['referent_to_class']),
                'name': file.filename,
            }
        )
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass


def _rbx_get_place_bytes_cookie(place_id, version=None):
    """As Studio itself does: AssetDelivery with the account session
    (.ROBLOSECURITY from sign-in). Works for places the account can
    edit (its own, groups, Team Create) and for copyable (uncopylocked) ones.
    Returns None if there is no sign-in."""
    if _roblox_cookie() is None:
        return None
    url = f'https://assetdelivery.roblox.com/v1/asset/?id={int(place_id)}'
    if version:
        url += f'&version={int(version)}'
    r = _req.Request(url, headers=_roblox_headers())
    with _req.urlopen(r, timeout=120) as resp:  # urllib follows the redirect to the CDN itself
        return _rbx_maybe_gunzip(resp.read())


def _rbx_get_place_bytes_key(place_id, version=None):
    """Fallback: Open Cloud Asset Delivery with x-api-key (the
    legacy-asset:manage permission). Returns None if no key is set."""
    api_key = _roblox_api_key()
    if not api_key:
        return None
    url = f'https://apis.roblox.com/asset-delivery-api/v1/assetId/{int(place_id)}'
    if version:
        url += f'/version/{int(version)}'
    meta_req = _req.Request(
        url, headers={'x-api-key': api_key, 'Accept': 'application/json', 'Accept-Encoding': 'identity'}
    )
    with _req.urlopen(meta_req, timeout=30) as resp:
        meta = json.loads(_rbx_maybe_gunzip(resp.read()).decode('utf-8', 'replace'))
    location = meta.get('location')
    if not location:
        raise RuntimeError(f'Open Cloud answered without a location: {meta}')
    cdn_req = _req.Request(location, headers={'Accept-Encoding': 'gzip'})
    with _req.urlopen(cdn_req, timeout=120) as resp:
        return _rbx_maybe_gunzip(resp.read())


def _rbx_get_place_bytes(place_id, version=None):
    """Downloads a place file. Order: account sign-in (as in Studio) →
    Open Cloud key. Returns (bytes, method) or (None, None) if neither
    is configured; if configured but everything failed, raises
    RuntimeError with the reasons for each method (+ .status from HTTPError)."""
    errors, status = [], None
    for name, fn in (('account sign-in', _rbx_get_place_bytes_cookie), ('Open Cloud key', _rbx_get_place_bytes_key)):
        try:
            data = fn(place_id, version)
        except _urlerr.HTTPError as e:
            status = status or e.code
            errors.append(f'{name}: HTTP {e.code}')
            continue
        except Exception as e:
            errors.append(f'{name}: {e}')
            continue
        if data is not None:
            return data, name
    if not errors:
        return None, None
    err = RuntimeError('; '.join(errors))
    err.status = status
    raise err


def _rbx_group_universes(archived='false', max_groups=30):
    """Experiences of the current account's groups. Groups: groups.roblox.com/v2/users/{id}/groups/roles; group games:
    develop.roblox.com/v1/groups/{id}/universes (edit rights are needed — for other groups Roblox answers
    403, we silently skip such groups). In parallel, up to max_groups groups and 3 pages per group."""
    me = _rbx_get_json('https://users.roblox.com/v1/users/authenticated')
    uid = me.get('id') if isinstance(me, dict) else None
    if not uid:
        return []
    d = _rbx_get_json(f'https://groups.roblox.com/v2/users/{int(uid)}/groups/roles')
    groups = []
    for row in (d.get('data') or []) if isinstance(d, dict) else []:
        g = row.get('group') or {}
        if g.get('id'):
            groups.append((int(g['id']), g.get('name') or ''))
    groups = groups[:max_groups]

    def one(g):
        gid, gname = g
        out, cursor = [], None
        for _ in range(3):
            url = f'https://develop.roblox.com/v1/groups/{gid}/universes?isArchived={archived}&limit=50&sortOrder=Desc'
            if cursor:
                url += '&cursor=' + _urlparse.quote(cursor)
            try:
                dd = _rbx_get_json(url)
            except Exception:
                return out  # no rights to the group / network — skip it
            for u in (dd.get('data') or []) if isinstance(dd, dict) else []:
                if not (u.get('id') and u.get('rootPlaceId')):
                    continue
                out.append(
                    {
                        'universeId': u['id'],
                        'placeId': u['rootPlaceId'],
                        'name': u.get('name') or str(u['id']),
                        'private': (u.get('privacyType') or 'Private') != 'Public',
                        'updated': u.get('updated') or u.get('created') or '',
                        'owner': gname or u.get('creatorName') or '',
                        'group': True,
                        'icon': None,
                    }
                )
            cursor = dd.get('nextPageCursor') if isinstance(dd, dict) else None
            if not cursor:
                break
        return out

    from concurrent.futures import ThreadPoolExecutor

    res = []
    with ThreadPoolExecutor(max_workers=6) as ex:
        for part in ex.map(one, groups):
            res.extend(part)
    return res


@flask_app.route('/api/roblox/experiences')
def api_roblox_experiences():
    """The account's Experiences list — like Studio's start screen (My Recent
    Experiences). develop.roblox.com/v1/user/universes (sign-in is required;
    an Open Cloud key doesn't work for it) + icons from
    thumbnails.roblox.com. We return up to 150, newest changes first.
    ?archived=1 — the Archive section (archived experiences)."""
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'needLogin': True,
                'error': _alang('Нужен вход в аккаунт Roblox', 'Roblox account sign-in is required'),
            }
        ), 401
    archived = 'true' if request.args.get('archived') in ('1', 'true') else 'false'
    items, cursor = [], None
    try:
        for _ in range(3):
            url = f'https://develop.roblox.com/v1/user/universes?isArchived={archived}&limit=50&sortOrder=Desc'
            if cursor:
                url += '&cursor=' + _urlparse.quote(cursor)
            d = _rbx_get_json(url)
            rows = d.get('data', []) if isinstance(d, dict) else (d or [])
            for u in rows:
                if not (u.get('id') and u.get('rootPlaceId')):
                    continue
                items.append(
                    {
                        'universeId': u['id'],
                        'placeId': u['rootPlaceId'],
                        'name': u.get('name') or str(u['id']),
                        'private': (u.get('privacyType') or 'Private') != 'Public',
                        'updated': u.get('updated') or u.get('created') or '',
                        'owner': u.get('creatorName') or '',
                        'icon': None,
                    }
                )
            cursor = d.get('nextPageCursor') if isinstance(d, dict) else None
            if not cursor:
                break
    except Exception as e:
        needs = 'HTTP 401' in str(e) or 'HTTP 403' in str(e)
        return jsonify({'ok': False, 'needLogin': needs, 'error': str(e)}), (401 if needs else 502)

    # Experiences of the GROUPS the user belongs to: /v1/user/universes returns only personal games, so
    # group games (like «Group Games» in Studio) are fetched separately. Per-group errors don't bring down the whole list.
    group_err = None
    try:
        seen = {x['universeId'] for x in items}
        for u in _rbx_group_universes(archived):
            if u['universeId'] not in seen:
                seen.add(u['universeId'])
                items.append(u)
    except Exception as e:
        group_err = str(e)

    # icons (optional: on error placeholders remain)
    try:
        for i in range(0, len(items), 50):
            chunk = items[i : i + 50]
            ids = ','.join(str(x['universeId']) for x in chunk)
            d = _rbx_get_json(
                'https://thumbnails.roblox.com/v1/games/icons'
                f'?universeIds={ids}&returnPolicy=PlaceHolder'
                '&size=256x256&format=Png&isCircular=false'
            )
            by_id = {r.get('targetId'): r for r in (d.get('data') or [])}
            for x in chunk:
                r = by_id.get(x['universeId'])
                if r and r.get('state') == 'Completed' and r.get('imageUrl'):
                    x['icon'] = r['imageUrl']
    except Exception:
        pass
    items.sort(key=lambda x: x['updated'], reverse=True)
    return jsonify({'ok': True, 'experiences': items, 'groupError': group_err})


# === Studio games on the start screen ===
# The list is taken from STUDIO_GAMES_DEFAULT below; it can be overridden by a studio_games.json file (in the app's data folder
# or next to app.py). groupId — a Roblox group id: its games are pulled in automatically (public API),
# games — manually pinned ({"name": "druns", "placeId": 123, "universeId": 456}; universeId is optional).
STUDIO_GAMES_DEFAULT = {
    'title': None,  # None — the title is taken from the interface translation (st_studio); a string — shown as is
    'groupId': 0,
    'games': [],
}
# The list is loaded FROM THE SERVER: a JSON in the repository (change the file, commit — everyone is updated without rebuilding the APK).
# RSW_STUDIO_URL — your own link; "url" in a local studio_games.json overrides it too. No network — the last
# successfully loaded copy (studio_games.cache.json in the data folder), then what is baked in above.
STUDIO_GAMES_URL = (
    os.environ.get('RSW_STUDIO_URL')
    or 'https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/studio_games.json'
)
_STUDIO_REMOTE = {'at': 0.0, 'cfg': None}


def _studio_remote_config(url):
    """Config from the server with a 5-minute cache and a backup copy on disk. Returns a dict or None."""
    now = time.time()
    if _STUDIO_REMOTE['cfg'] is not None and now - _STUDIO_REMOTE['at'] < 300:
        return _STUDIO_REMOTE['cfg']
    cache_file = _recents_dir() / 'studio_games.cache.json'
    cfg = None
    try:
        r = _req.Request(
            url, headers={'User-Agent': 'RbxStudioWeb', 'Accept': 'application/json', 'Cache-Control': 'no-cache'}
        )
        with _req.urlopen(r, timeout=6) as resp:
            data = json.loads(_rbx_maybe_gunzip(resp.read()).decode('utf-8', 'replace'))
        if isinstance(data, dict):
            cfg = data
            try:
                cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
            except Exception:
                pass
    except Exception:
        try:
            if cache_file.is_file():
                data = json.loads(cache_file.read_text(encoding='utf-8'))
                if isinstance(data, dict):
                    cfg = data
        except Exception:
            pass
    _STUDIO_REMOTE['at'] = now
    _STUDIO_REMOTE['cfg'] = cfg
    return cfg


def _studio_config():
    """Order (each next one overrides the previous): what is baked into app.py → studio_games.json next to app.py (from the repository)
    → the list from the server → a manual studio_games.json in the app's data folder (if it is set separately, RSW_DATA_DIR)."""

    def read(f):
        try:
            if f.is_file():
                d = json.loads(f.read_text(encoding='utf-8'))
                return d if isinstance(d, dict) else {}
        except Exception:
            traceback.print_exc()
        return {}

    cfg = dict(STUDIO_GAMES_DEFAULT)
    baked = read(Path(__file__).parent / 'studio_games.json')
    override = {}
    if os.environ.get('RSW_DATA_DIR'):
        override = read(Path(os.environ['RSW_DATA_DIR']) / 'studio_games.json')
    cfg.update(baked)
    remote = _studio_remote_config(override.get('url') or baked.get('url') or STUDIO_GAMES_URL)
    if remote:
        cfg.update(remote)
    cfg.update(override)
    return cfg


@flask_app.route('/api/studio/games')
def api_studio_games():
    cfg = _studio_config()
    items, seen = [], set()

    def add(name, place_id, universe_id=None, updated='', owner=''):
        try:
            place_id = int(place_id)
        except Exception:
            return
        key = ('u', int(universe_id)) if universe_id else ('p', place_id)
        if key in seen:
            return
        seen.add(key)
        items.append(
            {
                'name': str(name or place_id),
                'placeId': place_id,
                'universeId': int(universe_id) if universe_id else '',
                'updated': updated or '',
                'owner': owner or '',
                'icon': None,
            }
        )

    for g in cfg.get('games') or []:
        if isinstance(g, dict) and g.get('placeId'):
            add(g.get('name'), g.get('placeId'), g.get('universeId'))

    group_id = cfg.get('groupId') or 0
    group_err = None
    if group_id:
        try:
            cursor = None
            for _ in range(10):  # previously only the first 50 games of a group were taken
                url = f'https://games.roblox.com/v2/groups/{int(group_id)}/games?accessFilter=2&limit=50&sortOrder=Desc'
                if cursor:
                    url += '&cursor=' + _urlparse.quote(cursor)
                d = _rbx_get_json(url)
                for u in d.get('data') or []:
                    root = (u.get('rootPlace') or {}).get('id')
                    if u.get('id') and root:
                        add(
                            u.get('name'),
                            root,
                            u.get('id'),
                            u.get('updated') or u.get('created') or '',
                            (u.get('creator') or {}).get('name') or '',
                        )
                cursor = d.get('nextPageCursor') if isinstance(d, dict) else None
                if not cursor:
                    break
        except Exception as e:
            group_err = str(e)

    # No config set — automatic mode: games of the groups of the signed-in account (like «Group Games» in Studio)
    auto, need_login = False, False
    if not (group_id or cfg.get('games')):
        auto = True
        if _roblox_cookie() is None:
            need_login = True
        else:
            try:
                for u in _rbx_group_universes('false'):
                    add(u['name'], u['placeId'], u['universeId'], u['updated'], u['owner'])
            except Exception as e:
                group_err = str(e)

    # icons (optional)
    try:
        with_u = [x for x in items if x['universeId']]
        for i in range(0, len(with_u), 50):
            chunk = with_u[i : i + 50]
            ids = ','.join(str(x['universeId']) for x in chunk)
            d = _rbx_get_json(
                'https://thumbnails.roblox.com/v1/games/icons'
                f'?universeIds={ids}&returnPolicy=PlaceHolder'
                '&size=256x256&format=Png&isCircular=false'
            )
            by_id = {r.get('targetId'): r for r in (d.get('data') or [])}
            for x in chunk:
                r = by_id.get(x['universeId'])
                if r and r.get('state') == 'Completed' and r.get('imageUrl'):
                    x['icon'] = r['imageUrl']
    except Exception:
        pass
    return jsonify(
        {
            'ok': True,
            'title': cfg.get('title') or None,
            'games': items,
            'configured': bool(group_id or cfg.get('games')),
            'groupError': group_err,
            'auto': auto,
            'needLogin': need_login,
        }
    )


_DOH_CACHE = {}


def _doh_resolve(host):
    """An A record via DNS-over-HTTPS (bypasses a broken system DNS)."""
    if host in _DOH_CACHE:
        return _DOH_CACHE[host]
    last = None
    for url in (
        'https://1.1.1.1/dns-query?name=%s&type=A' % host,
        'https://8.8.8.8/resolve?name=%s&type=A' % host,
        'https://dns.google/resolve?name=%s&type=A' % host,
    ):
        try:
            rq = _req.Request(url, headers={'Accept': 'application/dns-json'})
            with _req.urlopen(rq, timeout=8) as resp:
                d = json.loads(resp.read().decode('utf-8', 'replace'))
            ips = [a['data'] for a in d.get('Answer', []) if a.get('type') == 1]
            if ips:
                _DOH_CACHE[host] = ips
                return ips
            last = _alang('нет A-записей', 'no A records')
        except Exception as e:
            last = repr(e)
    raise RuntimeError(_alang('DoH не сработал: ', 'DoH did not work: ') + str(last))


def _fetch_via_doh(pu, hdr):
    import socket as _sock, ssl as _ssl, http.client as _hc

    host = pu.hostname
    path = (pu.path or '/') + ('?' + pu.query if pu.query else '')
    err = None
    for ip in _doh_resolve(host):
        try:

            class _IPConn(_hc.HTTPSConnection):
                def connect(self_):
                    sk = _sock.create_connection((ip, 443), 15)
                    self_.sock = self_._context.wrap_socket(sk, server_hostname=host)

            conn = _IPConn(host, timeout=15, context=_ssl.create_default_context())
            h = dict(hdr)
            h['Host'] = host
            conn.request('GET', path, headers=h)
            r = conn.getresponse()
            data = r.read()
            if r.status != 200:
                raise RuntimeError('HTTP %d' % r.status)
            return r.getheader('Content-Type', 'image/png'), data
        except Exception as e:
            err = e
    raise RuntimeError(repr(err))


_THUMB_CACHE = {}
_THUMB_FAIL = {}  # url -> when the last fetch failed (see api_roblox_thumb)
_THUMB_CACHE_MAX = 400


@flask_app.route('/api/user-thumb')
def api_user_thumb():
    """A user's avatar picture for rbxthumb://type=Avatar...: looked up by UserId, served through /api/roblox/thumb."""
    kind = {'avatarheadshot': 'avatar-headshot', 'avatarbust': 'avatar-bust', 'avatar': 'avatar'}.get(
        request.args.get('type', '').lower()
    )
    uid = request.args.get('id', '')
    if not kind or not uid.isdigit():
        return Response('bad request', status=400)
    try:
        d = _rbx_get_json(f'https://thumbnails.roblox.com/v1/users/{kind}?userIds={uid}&size=420x420&format=Png')
        url = d['data'][0]['imageUrl']
    except Exception:
        return Response('no thumbnail', status=502)
    if not url:
        return Response('no thumbnail', status=404)
    return Response(status=302, headers={'Location': '/api/roblox/thumb?u=' + _urlparse.quote(url, safe='')})


@flask_app.route('/api/roblox/thumb')
def api_roblox_thumb():
    """Experience icon proxy. A WebView/browser often can't open
    tr.rbxcdn.com itself (blocking, the app has no VPN), although the server
    reaches Roblox — so we serve the picture from our own origin.
    Only https hosts *.rbxcdn.com are allowed (SSRF protection)."""
    u = request.args.get('u', '')
    try:
        pu = _urlparse.urlparse(u)
    except Exception:
        return Response('bad url', status=400)
    host = (pu.hostname or '').lower()
    if pu.scheme != 'https' or not (host == 'rbxcdn.com' or host.endswith('.rbxcdn.com')):
        return Response('host not allowed', status=400)
    hit = _THUMB_CACHE.get(u)
    if hit:
        ct, data = hit
    else:
        failed_at = _THUMB_FAIL.get(u)
        if failed_at and time.time() - failed_at < 30:
            # failed a moment ago (a VPN/network that cuts TLS): don't wait for the attempts again on every request
            return Response('thumb fetch failed recently, retrying later', status=502)
        hdr = dict(ROBLOX_HEADERS_BASE)  # without the cookie: the CDN doesn't need it
        hdr['Referer'] = 'https://www.roblox.com/'
        hdr['Accept'] = 'image/avif,image/webp,image/png,image/*;q=0.8'
        hdr.pop('Accept-Encoding', None)  # we return the image as is, without gzip
        data = None
        last = None
        # "SSL: UNEXPECTED_EOF" is usually a transient cut of the connection (VPN, mobile network): a couple of retries fix it
        for attempt in range(3):
            try:
                r = _req.Request(u, headers=hdr)
                with _req.urlopen(r, timeout=10) as resp:
                    data = resp.read()
                    ct = resp.headers.get('Content-Type', 'image/png')
                break
            except Exception as e1:
                # Often rbxcdn.com isn't resolved by the system DNS (gaierror) —
                # then we resolve it ourselves via DNS-over-HTTPS and go by IP.
                try:
                    ct, data = _fetch_via_doh(pu, hdr)
                    break
                except Exception as e2:
                    last = (e1, e2)
                    if attempt < 2:
                        time.sleep(0.5 * (attempt + 1))
        if data is None:
            _THUMB_FAIL[u] = time.time()
            print('[thumb] FAIL', u, '->', repr(last[0]), '| DoH:', repr(last[1]))
            return Response('thumb fetch failed: ' + repr(last[0]) + ' | DoH: ' + repr(last[1]), status=502)
        _THUMB_FAIL.pop(u, None)
        if len(_THUMB_CACHE) >= _THUMB_CACHE_MAX:
            _THUMB_CACHE.pop(next(iter(_THUMB_CACHE)))
        _THUMB_CACHE[u] = (ct, data)
    resp = Response(data, mimetype=ct)
    resp.headers['Cache-Control'] = 'public, max-age=86400'
    return resp


_TB_THUMB_CACHE = {}
_TB_THUMB_SEM = _threading.Semaphore(4)  # we don't flood the network with 24 simultaneous thumbnail requests
_TB_PLACEHOLDER = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 150"><rect width="150" height="150" fill="#111827"/>'
    '<text x="75" y="95" font-size="56" text-anchor="middle">\U0001f9f0</text></svg>'
)


@flask_app.route('/api/toolbox/thumb/<int:asset_id>')
def api_toolbox_thumb(asset_id):
    """An asset thumbnail for Toolbox cards. A direct www.roblox.com/asset-thumbnail often doesn't open in a WebView
    (blocking/DNS) and spewed an error for every card; here the server fetches the thumbnail (with a DoH fallback path).
    The response is always 200: if fetching failed — we return an SVG placeholder (uncached), and there is not a single error in the console."""
    key = str(asset_id)
    data = _TB_THUMB_CACHE.get(key)
    if data is None:
        with _TB_THUMB_SEM:
            data = _TB_THUMB_CACHE.get(key)
            if data is None:
                try:
                    d = _rbx_get_json(
                        'https://thumbnails.roblox.com/v1/assets?assetIds='
                        + key
                        + '&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false'
                    )
                    row = (d.get('data') or [{}])[0] if isinstance(d, dict) else {}
                    if row.get('state') == 'Completed' and row.get('imageUrl'):
                        data = _rbx_get_bytes(row['imageUrl'])
                        if len(_TB_THUMB_CACHE) >= 400:
                            _TB_THUMB_CACHE.pop(next(iter(_TB_THUMB_CACHE)))
                        _TB_THUMB_CACHE[key] = data
                except Exception as e:
                    print('[toolbox] thumb', key, _alang('не загрузилась:', 'did not load:'), repr(e)[:160])
                    data = None
    if data:
        resp = Response(data, mimetype='image/png' if data[:4] == b'\x89PNG' else 'image/jpeg')
        resp.headers['Cache-Control'] = 'public, max-age=86400'
        return resp
    resp = Response(_TB_PLACEHOLDER, mimetype='image/svg+xml')
    resp.headers['Cache-Control'] = 'no-store'
    return resp


@flask_app.route('/api/roblox/experience/places')
def api_roblox_experience_places():
    """Places inside an Experience (many have one — then the client opens it right away)."""
    um = _re.search(r'\d+', request.args.get('universeId', ''))
    if not um:
        return jsonify(
            {'ok': False, 'error': _alang('universeId должен быть числом', 'universeId must be a number')}
        ), 400
    root = request.args.get('rootPlaceId', '')
    try:
        d = _rbx_get_json(f'https://develop.roblox.com/v1/universes/{um.group()}/places?limit=100&sortOrder=Asc')
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502
    rows = d.get('data', []) if isinstance(d, dict) else (d or [])
    places = [
        {'id': r.get('id'), 'name': r.get('name') or str(r.get('id')), 'root': str(r.get('id')) == root}
        for r in rows
        if r.get('id')
    ]
    return jsonify({'ok': True, 'places': places})


@flask_app.route('/api/open/place', methods=['POST'])
@_collab_track('reload')
def api_open_place():
    """Download a place from Roblox by Place ID and open it in the editor.
    Body: {place_id, version?}. The account sign-in is used first
    (as in Studio), if there is none or it didn't work — the Open Cloud key.
    The result is opened the same way as /api/open/upload; publishing
    back is the ordinary /api/publish."""
    import tempfile

    body = request.get_json(silent=True) or {}
    m = _re.search(r'\d+', str(body.get('place_id', '')))
    if not m:
        return jsonify({'ok': False, 'error': _alang('Нужен числовой Place ID', 'A numeric Place ID is required')}), 400
    place_id = int(m.group())
    vm = _re.search(r'\d+', str(body.get('version', '') or ''))
    version = int(vm.group()) if vm else None

    try:
        data, via = _rbx_get_place_bytes(place_id, version)
    except Exception as e:
        hints = {
            401: _alang(
                'вход не принят или истёк — войди в аккаунт заново',
                'sign-in was not accepted or has expired — sign in to your account again',
            ),
            403: _alang(
                'нет доступа к месту: нужен аккаунт с правом редактирования '
                '(владелец, группа, Team Create) или копируемое место',
                'no access to the place: an account with edit rights is required (owner, group, Team Create) or a copyable place',
            ),
            404: _alang('место или версия не найдены', 'place or version not found'),
        }
        st = getattr(e, 'status', None)
        msg = str(e) + ((' — ' + hints[st]) if st in hints else '')
        return jsonify({'ok': False, 'status': st, 'error': msg}), 502
    if data is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Войди в аккаунт Roblox (кнопка Account) или сохрани Open Cloud API-ключ',
                    'Sign in to your Roblox account (the Account button) or save an Open Cloud API key',
                ),
            }
        ), 400

    # .rbxl is binary ('<roblox!'), .rbxlx is XML ('<roblox ' / '<?xml').
    # Everything else is not a place file (for example, JSON with an error): we don't touch state.
    if data[:8] == b'<roblox!':
        suffix = '.rbxl'
    elif data[:7] == b'<roblox' or data[:5] == b'<?xml':
        suffix = '.rbxlx'
    else:
        return jsonify(
            {
                'ok': False,
                'error': f'The response does not look like a place file ({len(data)} bytes, '
                f'starts with: {data[:40]!r})',
            }
        ), 502
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        parsed = parse_rbxl(tmp_path)
        state['parsed'] = parsed
        state['file_path'] = None  # as with upload: Ctrl+S will open «Save as»
        universe_id = None
        um = _re.search(r'\d+', str(body.get('universe_id', '') or ''))
        if um:
            universe_id = int(um.group())
        else:
            try:  # Place ID -> Universe ID (a public endpoint), needed for Publish
                d = _rbx_get_json(f'https://apis.roblox.com/universes/v1/places/{place_id}/universe')
                if isinstance(d, dict) and d.get('universeId'):
                    universe_id = int(d['universeId'])
            except Exception:
                pass
        _recents_add(
            {
                'kind': 'roblox',
                'placeId': place_id,
                'universeId': universe_id,
                'name': (str(body.get('name') or '').strip()[:100] or f'Place {place_id}'),
            }
        )
        return jsonify(
            {
                'ok': True,
                'count': len(parsed['referent_to_class']),
                'place_id': place_id,
                'universe_id': universe_id,
                'bytes': len(data),
                'via': via,
            }
        )
    except Exception as e:
        return jsonify(
            {'ok': False, 'error': f'Downloaded {len(data)} bytes, but could not parse it as .rbxl: {e}'}
        ), 400
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except Exception:
                pass


