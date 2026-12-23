
def _publish_hint(status, text=''):
    """A human explanation of an Open Cloud publish failure (HTTP status of POST .../versions).
    Hints are the usual causes, not a diagnosis: the server's own message is always shown too."""
    try:
        st = int(status)
    except (TypeError, ValueError):
        return ''
    if st == 401:
        return _alang('Ключ не принят: неверный, отозван или просрочен. Создайте новый в Creator Dashboard → Open Cloud → API Keys.',
                      'The key was not accepted: invalid, revoked or expired. Create a new one in Creator Dashboard → Open Cloud → API Keys.')
    if st == 403:
        return _alang('Нет прав: у ключа должна быть система universe-places с операцией Write именно для этой игры; '
                      'ключ должен принадлежать владельцу игры (для группы — создан в группе); проверьте список разрешённых IP у ключа.',
                      'No permission: the key needs the universe-places system with Write for exactly this experience; '
                      'the key must belong to the experience owner (for a group — created in the group); check the key\'s allowed IP list.')
    if st == 404:
        return _alang('Не найдено: проверьте пару Universe ID и Place ID (это разные числа, плейс должен быть в этой игре).',
                      'Not found: check the Universe ID / Place ID pair (they are different numbers and the place must belong to that experience).')
    if st == 400:
        return _alang('Roblox отклонил файл или запрос — подробности в тексте ответа ниже.',
                      'Roblox rejected the file or the request — see the response text.')
    if st == 429:
        return _alang('Слишком много запросов: лимит публикации 10 в минуту на ключ. Подождите минуту.',
                      'Too many requests: the publish limit is 10 per minute per key. Wait a minute.')
    if st >= 500:
        return _alang('Ошибка на стороне Roblox — повторите позже.', 'Roblox-side error — try again later.')
    return ''


_COOKIE_PUBLISH_BOUNDARY = '-------PublishServiceCreateAsset'


def _resolve_place_universe(place_id):
    """Place ID -> Universe ID (public endpoint, used for Roblox-* headers when the caller left it blank)."""
    try:
        d = _rbx_get_json(f'https://apis.roblox.com/universes/v1/places/{place_id}/universe')
        uid = str(d.get('universeId') or '') if isinstance(d, dict) else ''
        return uid if uid.isdigit() else ''
    except Exception:
        return ''


def _cookie_publish_place(place_id, universe_id, rbxl, published=True):
    """Publishes or saves a place through the same session endpoint as Roblox Studio:
    PATCH apis.roblox.com/assets/user-auth/v1/assets/{placeId} with multipart form data
    (request JSON + fileContent), then polls the returned operation until it is done.
    `published=False` is Studio's «Save» (request flag `published:false`, response `isPublished:false`);
    `published=True` is «Publish» (`published:true`, response `isPublished:true`).
    Roblox answers a byte-identical Save with the existing published revision (`isPublished:true`) instead
    of creating a new saved version, so Saved accepts `isPublished:true` only when the revision is the same
    published revision the place had before this request (a no-op).
    Returns (ok, status, text). Success requires the final operation result to contain the place asset
    with the publication state matching the request."""
    url = f'https://apis.roblox.com/assets/user-auth/v1/assets/{place_id}'
    headers = {
        'User-Agent': 'RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)',
        'Accept': '*/*',
        'Cache-Control': 'no-cache',
        'Requester': 'Client',
        'PlayerCount': '0',
        'Content-Type': f'multipart/form-data; boundary={_COOKIE_PUBLISH_BOUNDARY}',
        'Roblox-Place-Id': str(place_id),
    }
    if universe_id and universe_id.isdigit():
        headers['Roblox-Universe-Id'] = str(universe_id)
    req_json = json.dumps({'assetType': 'Place', 'assetId': int(place_id),
                           'published': bool(published), 'creationContext': {}}, separators=(',', ':'))
    bd = _COOKIE_PUBLISH_BOUNDARY.encode('ascii')
    body = (b'--' + bd + b'\r\n'
            b'Content-Disposition: form-data; name="request"\r\n\r\n' +
            req_json.encode('utf-8') + b'\r\n'
            b'--' + bd + b'\r\n'
            b'Content-Disposition: form-data; name="fileContent"; filename="contentToUpload"\r\n'
            b'Content-Type: application/octet-stream\r\n\r\n' +
            rbxl + b'\r\n'
            b'--' + bd + b'--\r\n')

    def as_text(d):
        return d if isinstance(d, str) else json.dumps(d, ensure_ascii=False)

    poll_headers = {k: v for k, v in headers.items() if k != 'Content-Type'}
    pre_revision, pre_published = '', False
    if not published:
        # Needed to tell a byte-identical Save (returns the already-published revision) from an unwanted
        # publication of new content (isPublished:true on a different revision).
        st0, pre = _oc_cookie_call('GET', url, headers=poll_headers, timeout=30)
        if 200 <= st0 < 300 and isinstance(pre, dict):
            pre_revision = str(pre.get('revisionId') or '')
            pre_published = pre.get('isPublished') is True

    st, data = _oc_cookie_call('PATCH', url, raw=body, headers=headers, timeout=300)
    if not (200 <= st < 300):
        return False, st, as_text(data)
    if not isinstance(data, dict):
        return False, st, as_text(data)
    op_id = str(data.get('operationId') or '').strip()
    if not op_id:
        return False, 502, 'Roblox did not return a publish operation: ' + as_text(data)
    poll_url = f'https://apis.roblox.com/assets/user-auth/v1/operations/{op_id}'
    deadline = time.monotonic() + 180
    while True:
        st, data = _oc_cookie_call('GET', poll_url, headers=poll_headers, timeout=30)
        if not (200 <= st < 300):
            return False, st, as_text(data)
        if not isinstance(data, dict):
            return False, 502, as_text(data)
        if data.get('done'):
            if data.get('error'):
                return False, 400, as_text(data['error'])
            asset = data.get('response')
            if not isinstance(asset, dict) or str(asset.get('assetId')) != str(place_id):
                return False, 502, 'Publish operation finished without the published place: ' + as_text(data)
            if published and asset.get('isPublished') is False:
                return False, 502, as_text(asset)
            if not published and asset.get('isPublished') is True:
                same_published_rev = (pre_published and bool(pre_revision) and
                                      str(asset.get('revisionId') or '') == pre_revision)
                if not same_published_rev:
                    return False, 502, as_text(asset)
            return True, 200, as_text(asset)
        if time.monotonic() >= deadline:
            return False, 504, f'Publish operation {op_id} did not finish in time: ' + as_text(data)
        time.sleep(2)


@flask_app.route('/api/publish', methods=['POST'])
def api_publish():
    """Publishing to Roblox. Open Cloud first (POST universes/{id}/places/{id}/versions, an API key is needed),
    then the fallback through the account session (the same PATCH assets/user-auth/v1/assets/{placeId}
    multipart upload + operation polling that Roblox Studio uses). The cookie path is unofficial
    (Roblox asks to move to Open Cloud) and works for both Published (`published:true`) and Saved
    (`published:false`, not rolled out to players); a Universe ID is not required from the caller
    (it is resolved for headers when omitted).
    Previously the file lying on DISK (state['file_path']) was sent: edits not saved with the «Save» button
    didn't get into the publication, and for a new project without a file publishing didn't work at all. Now
    the CURRENT scene is sent: it is serialized into a temporary .rbxl (the local file is not touched)."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Файл не загружен', 'No file loaded')}), 400
    data = request.json or {}
    universe_id = str(data.get('universe_id', '')).strip()
    place_id = str(data.get('place_id', '')).strip()
    api_key = (data.get('api_key') or '').strip() or _roblox_api_key() or ''
    version_type = data.get('version_type', 'Published')
    if version_type not in ('Published', 'Saved'):
        version_type = 'Published'
    has_cookie = _roblox_cookie() is not None
    if not place_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('Place ID должен быть числом', 'Place ID must be a number')}), 400
    if api_key and not universe_id.isdigit() and not has_cookie:
        return jsonify({'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}), 400
    if not api_key and not has_cookie:
        return jsonify({'ok': False, 'error': _alang('Нет API-ключа и входа в аккаунт: введите ключ в окне или настройте их в «Аккаунт»', 'No API key and no account sign-in: enter a key in the window or set them up in «Account»')}), 400
    import tempfile
    fd, tmp_path = tempfile.mkstemp(suffix='.rbxl')
    os.close(fd)
    try:
        save_rbxl(parsed, tmp_path)
        status, text, via, key_note, key_hint = None, '', None, '', ''
        if api_key and universe_id.isdigit():
            status, text = publish_place(tmp_path, universe_id, place_id, api_key, version_type)
            via = 'api-key'
            if status == 200:
                return jsonify({'ok': True, 'status': status, 'text': text, 'via': via})
            key_note = f'key: HTTP {status}'
            key_hint = _publish_hint(status, text)
            print(f'[publish] key failed: HTTP {status}: {str(text)[:300]}')
        # fallback path: no key or it wasn't accepted (any non-200) — Published and Saved
        if has_cookie and status != 200:
            with open(tmp_path, 'rb') as f:
                raw = f.read()
            cookie_uid = universe_id if universe_id.isdigit() else _resolve_place_universe(place_id)
            ok2, st2, text2 = _cookie_publish_place(place_id, cookie_uid, raw,
                                                    published=(version_type == 'Published'))
            if not ok2:
                parts = ([key_note] if key_note else []) + [f'cookie: HTTP {st2}']
                text2 = '; '.join(parts) + ': ' + text2[:500]
                print(f'[publish] cookie upload failed: HTTP {st2}: {text2[:300]}')
            return jsonify({'ok': ok2, 'status': st2, 'text': text2, 'via': 'cookie',
                            'hint': '' if ok2 else (key_hint or _publish_hint(st2))})
        return jsonify({'ok': False, 'status': status, 'text': text, 'via': via, 'hint': key_hint})
    except Exception as e:
        traceback.print_exc()
        return jsonify({'ok': False, 'error': str(e)}), 500
    finally:
        try:
            os.remove(tmp_path)
        except OSError:
            pass


@flask_app.route('/api/save/download')
def api_save_download():
    """Saving "as" through an ordinary browser download (the native
    download manager of the OS/browser) instead of a home-grown explorer over the
    SERVER's file system (see /api/browse below) — that path made no sense at all
    whenever the server and the browser tab are physically not
    one machine (primarily the mobile case). We write to a
    temporary file on the server's disk (as the Android branch of
    saving via SAF already does), read the bytes into memory and return them as an
    attachment, deleting the temporary file immediately."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Нет данных', 'No data')}), 400

    name = os.path.basename(request.args.get('name') or 'place.rbxl') or 'place.rbxl'
    ext = Path(name).suffix.lower()
    if ext not in ('.rbxl', '.rbxlx'):
        name += '.rbxl'
        ext = '.rbxl'

    import tempfile
    fd, tmp_path = tempfile.mkstemp(suffix=ext)
    os.close(fd)
    try:
        save_rbxl(parsed, tmp_path)
        with open(tmp_path, 'rb') as f:
            data = f.read()
    except Exception as e:
        traceback.print_exc()
        return jsonify({'ok': False, 'error': str(e)}), 500
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass

    return Response(
        data,
        mimetype='application/octet-stream',
        headers={'Content-Disposition': f'attachment; filename="{name}"'},
    )


def _rbxm_name(raw):
    name = os.path.basename(raw or '') or 'model.rbxm'
    if Path(name).suffix.lower() != '.rbxm':
        name += '.rbxm'
    return name


@flask_app.route('/api/export/rbxm', methods=['GET', 'POST'])
def api_export_rbxm():
    """Export of selected objects (with all descendants) to a binary .rbxm.
    
    GET  ?refs=1,2,3&name=model.rbxm — an ordinary browser download (like
    /api/save/download: blob URLs don't work in Android WebView).
    POST {refs: [...], path: "..."} — writes the file to the server's disk; this is how
    Android puts the file into the private folder before exporting via SAF."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Нет данных', 'No data')}), 400
    if request.method == 'POST':
        body = request.json or {}
        raw_refs = body.get('refs') or []
    else:
        raw_refs = [x for x in (request.args.get('refs') or '').split(',') if x.strip()]
    try:
        refs = [int(x) for x in raw_refs][:20000]
    except (TypeError, ValueError):
        return jsonify({'ok': False, 'error': _alang('Некорректный список объектов', 'Invalid list of objects')}), 400
    try:
        data, count, warnings = export_rbxm(parsed, refs)
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    except Exception as e:
        traceback.print_exc()
        return jsonify({'ok': False, 'error': str(e)}), 500

    if request.method == 'POST':
        path = (request.json or {}).get('path')
        if not path:
            return jsonify({'ok': False, 'error': _alang('Нет пути', 'No path')}), 400
        try:
            with open(path, 'wb') as f:
                f.write(data)
        except Exception as e:
            return jsonify({'ok': False, 'error': str(e)}), 500
        return jsonify({'ok': True, 'path': path, 'count': count, 'warnings': warnings})

    name = _rbxm_name(request.args.get('name'))
    return Response(
        data,
        mimetype='application/octet-stream',
        headers={
            'Content-Disposition': f'attachment; filename="{name}"',
            'X-Rbxm-Count': str(count),
            'X-Rbxm-Warnings': quote(json.dumps(warnings, ensure_ascii=False)),
        },
    )


_PENDING_IMPORTS = {}   # token -> {'path', 'parent', 'ts'}: models with scripts wait for the user's confirmation


def _pending_cleanup():
    now = time.time()
    for tok in [t for t, v in _PENDING_IMPORTS.items() if now - v['ts'] > 1800]:
        _pending_drop(tok)
    while len(_PENDING_IMPORTS) > 8:
        _pending_drop(next(iter(_PENDING_IMPORTS)))


def _pending_drop(tok):
    v = _PENDING_IMPORTS.pop(tok, None)
    if v:
        try:
            os.unlink(v['path'])
        except OSError:
            pass


def _finish_rbxm_import(path, parent, confirmed=False):
    """Import of an .rbxm into the scene. If the model has scripts and the user hasn't confirmed yet — we import NOTHING and
    return a summary (how many scripts, dangerous commands found such as require/loadstring/HttpService) and a token: the client
    shows a window and calls /api/import/rbxm/confirm (or /cancel). Toolbox, an .rbxm from disk and Android all work the same way."""
    import shutil
    import tempfile
    if not state['parsed']:
        api_new()   # nothing to open — we import into a new empty scene
    if not confirmed:
        scan = scan_rbxm(path)
        if scan['scripts']['total']:
            _pending_cleanup()
            fd, keep = tempfile.mkstemp(suffix='.rbxm')
            os.close(fd)
            shutil.copyfile(path, keep)   # the caller will delete the source temporary file right after the response
            tok = _secrets.token_hex(8)
            _PENDING_IMPORTS[tok] = {'path': keep, 'parent': parent, 'ts': time.time()}
            return jsonify({'ok': False, 'needsConfirm': True, 'token': tok, 'scan': scan})
    info = {}
    try:
        roots, count, warnings = import_rbxm(state['parsed'], path, parent, info)
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    except Exception as e:
        traceback.print_exc()
        return jsonify({'ok': False, 'error': str(e)}), 500
    bump_scene_version()
    return jsonify({'ok': True, 'count': count, 'roots': roots, 'warnings': warnings, 'lighting': info.get('lighting', [])})


@flask_app.route('/api/import/rbxm/confirm', methods=['POST'])
@_collab_track('import')
def api_import_rbxm_confirm():
    """Confirmation of importing a model with scripts: {token}. The file is already in _PENDING_IMPORTS."""
    tok = (request.get_json(silent=True) or {}).get('token')
    v = _PENDING_IMPORTS.get(tok)
    if not v:
        return jsonify({'ok': False, 'error': _alang('Импорт устарел — повторите вставку модели', 'The import has expired — paste the model again')}), 404
    try:
        return _finish_rbxm_import(v['path'], v['parent'], confirmed=True)
    finally:
        _pending_drop(tok)


@flask_app.route('/api/import/rbxm/cancel', methods=['POST'])
def api_import_rbxm_cancel():
    _pending_drop((request.get_json(silent=True) or {}).get('token'))
    return jsonify({'ok': True})


@flask_app.route('/api/import/rbxm', methods=['POST'])
@_collab_track('import')
def api_import_rbxm():
    """Import of an .rbxm by a path on the server's disk (Android: Kotlin has already copied
    the file chosen via SAF into the app's private folder)."""
    data = request.json or {}
    path = data.get('path')
    if not path or not os.path.isfile(path):
        return jsonify({'ok': False, 'error': _alang('Файл не найден', 'File not found')}), 400
    parent = data.get('parent')
    return _finish_rbxm_import(path, int(parent) if parent is not None else None)


@flask_app.route('/api/import/rbxm/upload', methods=['POST'])
@_collab_track('import')
def api_import_rbxm_upload():
    """Import of an .rbxm chosen with an ordinary <input type=file> (see /api/open/upload)."""
    import tempfile
    if 'file' not in request.files or not request.files['file'].filename:
        return jsonify({'ok': False, 'error': _alang('Файл не передан', 'No file provided')}), 400
    parent = request.form.get('parent')
    try:
        parent = int(parent) if parent not in (None, '', 'null') else None
    except ValueError:
        return jsonify({'ok': False, 'error': _alang('Некорректный родитель', 'Invalid parent')}), 400
    try:
        with tempfile.NamedTemporaryFile(suffix='.rbxm', delete=False) as tmp:
            request.files['file'].save(tmp.name)
            tmp_path = tmp.name
    except Exception as e:
        return jsonify({'ok': False, 'error': f'Could not save the file: {e}'}), 500
    try:
        return _finish_rbxm_import(tmp_path, parent)
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass


@flask_app.route('/api/browse')
def api_browse():
    path = request.args.get('path', str(Path.home()))
    try:
        p = Path(path)
        if not p.exists():
            p = Path.home()
        entries = []
        if p.parent != p:
            entries.append({'name': '..', 'path': str(
                p.parent), 'type': 'dir', 'size': 0})
        for item in sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
            try:
                is_dir = item.is_dir()
                ext = item.suffix.lower()
                entries.append({
                    'name': item.name,
                    'path': str(item),
                    'type': 'dir' if is_dir else ext.lstrip('.') or 'file',
                    'size': 0 if is_dir else item.stat().st_size,
                })
            except Exception:
                pass
        return jsonify({'ok': True, 'path': str(p), 'entries': entries})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 400


def _roblox_auth_file():
    """The path to the file with the saved .ROBLOSECURITY. On Android this is
    RSW_DATA_DIR/roblox_auth.json (see bridge_launcher.py and
    MainActivity.kt: RobloxLoginActivity writes there after login). Outside
    Android (an ordinary python app.py run) we use a local folder —
    so the desktop version can also pick up the cookie if it is placed there
    by hand."""
    data_dir = os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent)
    return Path(data_dir) / 'roblox_auth.json'


def _roblox_cookie():
    """Returns the cookie string '.ROBLOSECURITY=...' or None if there has been no login
    yet / the file is corrupted."""
    p = _roblox_auth_file()
    if not p.exists():
        return None
    try:
        data = json.loads(p.read_text(encoding='utf-8'))
        cookie = data.get('cookie')
        return cookie if cookie else None
    except Exception:
        return None


ROBLOX_HEADERS_BASE = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    ),
    'Accept': 'application/json, text/plain, */*',
    # CRITICAL: without this the server may send the body gzipped, and urllib
    # does NOT decompress it automatically (only requests/
    # browsers do) — the result: JSON and even the model files themselves were read as raw
    # compressed bytes and turned into unreadable "binary mush" instead of
    # text/pictures. The simplest is to ask the server not to compress at all.
    'Accept-Encoding': 'identity',
}


def _roblox_headers():
    headers = dict(ROBLOX_HEADERS_BASE)
    cookie = _roblox_cookie()
    if cookie:
        headers['Cookie'] = cookie
    return headers


@flask_app.route('/api/roblox/auth-status')
def api_roblox_auth_status():
    return jsonify({'ok': True, 'loggedIn': _roblox_cookie() is not None})


@flask_app.route('/api/roblox/cookie', methods=['POST'])
def api_roblox_cookie_save():
    """Sign-in on desktop (on Android the WebView signs in, see RobloxLoginActivity).
    Body: {cookie}: the .ROBLOSECURITY value (with or without the prefix). The cookie is
    verified with a request to Roblox and saved to roblox_auth.json (0600);
    it is NOT returned in the response. Only from the local machine: the cookie gives
    full access to the account, and the server listens on 0.0.0.0."""
    if request.remote_addr not in ('127.0.0.1', '::1'):
        return jsonify({'ok': False, 'error': _alang('Только с локального устройства', 'Only from the local device')}), 403
    body = request.get_json(silent=True) or {}
    val = str(body.get('cookie') or '').strip().strip('"\'')
    if val.upper().startswith('.ROBLOSECURITY='):
        val = val.split('=', 1)[1].strip().strip('"\'')
    if len(val) < 100 or any(c in val for c in ' ;\r\n'):
        return jsonify({'ok': False, 'error': _alang('Не похоже на значение .ROBLOSECURITY', 'This does not look like a .ROBLOSECURITY value')}), 400

    p = _roblox_auth_file()
    old = p.read_text(encoding='utf-8') if p.exists() else None
    try:
        p.write_text(json.dumps({'cookie': '.ROBLOSECURITY=' + val}), encoding='utf-8')
        try:
            os.chmod(p, 0o600)
        except Exception:
            pass
        d = _rbx_get_json('https://users.roblox.com/v1/users/authenticated')
        if not (isinstance(d, dict) and d.get('id')):
            raise RuntimeError(_alang('в ответе нет id', 'no id in the response'))
    except Exception as e:
        # validation failed — we return the previous state
        try:
            if old is None:
                p.unlink()
            else:
                p.write_text(old, encoding='utf-8')
        except Exception:
            pass
        return jsonify({'ok': False, 'error': f'Roblox did not accept the cookie: {e}'}), 400
    return jsonify({'ok': True, 'name': d.get('name') or '', 'userId': d.get('id')})


@flask_app.route('/api/roblox/logout', methods=['POST'])
def api_roblox_logout():
    p = _roblox_auth_file()
    try:
        if p.exists():
            p.unlink()
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


@flask_app.route('/api/roblox/avatar3d/import-local-upload', methods=['POST'])
def api_roblox_avatar3d_import_local_upload():
    import zipfile
    import base64 as _b64

    if 'file' not in request.files:
        return jsonify({'ok': False, 'error': _alang('Файл не передан', 'No file provided')}), 400

    file = request.files['file']
    if file.filename == '':
        return jsonify({'ok': False, 'error': _alang('Имя файла пустое', 'The file name is empty')}), 400

    try:
        # We read the contents of the uploaded file into memory
        zip_bytes = file.read()
        with zipfile.ZipFile(io.BytesIO(zip_bytes), 'r') as zf:
            names = zf.namelist()
            obj_name = next(
                (n for n in names if n.lower().endswith('.obj')), None)
            mtl_name = next(
                (n for n in names if n.lower().endswith('.mtl')), None)
            if not obj_name or not mtl_name:
                return jsonify({'ok': False, 'error': _alang('В архиве нет .obj или .mtl — это точно экспорт аватара?', 'There is no .obj or .mtl in the archive — is this really an avatar export?')}), 400

            obj_text = zf.read(obj_name).decode('utf-8', 'replace')
            mtl_text = zf.read(mtl_name).decode('utf-8', 'replace')
            textures = []
            for n in names:
                if n.lower().endswith(('.png', '.jpg', '.jpeg')):
                    data = zf.read(n)
                    mime = 'image/png' if n.lower().endswith('.png') else 'image/jpeg'
                    textures.append({
                        'name': n.rsplit('/', 1)[-1],
                        'data_url': f'data:{mime};base64,' + _b64.b64encode(data).decode('ascii'),
                    })
        return jsonify({'ok': True, 'obj_text': obj_text, 'mtl_text': mtl_text, 'textures': textures})
    except zipfile.BadZipFile:
        return jsonify({'ok': False, 'error': _alang('Файл повреждён или это не .zip', 'The file is corrupted or is not a .zip')}), 400
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


def _rbx_maybe_gunzip(raw: bytes) -> bytes:
    """Safety net: if some node nevertheless ignores
    Accept-Encoding: identity and sends gzip (byte signature 1f 8b),
    we decompress it ourselves — otherwise the output is an unreadable binary mush
    instead of the real JSON/OBJ/PNG."""
    if len(raw) >= 2 and raw[0] == 0x1f and raw[1] == 0x8b:
        import gzip as _gzip
        return _gzip.decompress(raw)
    return raw


def _rbx_get_json(url):
    r = _req.Request(url, headers=_roblox_headers())
    try:
        with _req.urlopen(r, timeout=20) as resp:
            raw_bytes = _rbx_maybe_gunzip(resp.read())
            raw_text = raw_bytes.decode('utf-8', 'replace')
    except _urlerr.HTTPError as e:
        body = _rbx_maybe_gunzip(e.read()).decode('utf-8', 'replace')[:300]
        raise RuntimeError(f'HTTP {e.code} from Roblox: {body}')
    try:
        return json.loads(raw_text)
    except json.JSONDecodeError:
        # Not JSON — almost always means that an HTML page came instead of an API response
        # (a Cloudflare/PerimeterX anti-bot check, a redirect
        # to login, etc.). We show the start of the body as is — this makes it immediately
        # visible that it's not our bug but a block on Roblox's side.
        snippet = raw_text[:300].replace('\n', ' ')
        raise RuntimeError(
            f'Roblox returned a non-JSON response (looks like an anti-bot page): {snippet}')


def _roblox_apikey_file():
    """The path to the file with the saved Open Cloud API key — the same place and
    the same principle as _roblox_auth_file() for the cookie (see nearby):
    RSW_DATA_DIR on Android, a local folder otherwise. A separate file, not
    inside roblox_auth.json — a key and a cookie are different credentials with
    different life cycles (a key isn't tied to a particular login)."""
    data_dir = os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent)
    return Path(data_dir) / 'roblox_apikey.json'


def _roblox_api_key():
    """The Open Cloud API key — the official replacement for the session cookie for
    AssetDelivery. Since April 2, 2025 Roblox closed anonymous access to
    assetdelivery.roblox.com (see devforum "New Asset Delivery API
    Endpoints for Community Tools") — without authorization it is now a 401 on
    ANY request, not only for private assets. The key is created in
    Creator Dashboard → Open Cloud → API Keys, with a read-only permission on
    assets.
    
    Lookup order: the ROBLOX_API_KEY environment variable (for server
    deployments where the key is set at launch) — if not set, we read the
    key the user entered themselves via the UI (/api/roblox/api-key,
    see below) and which lies in _roblox_apikey_file(). The key is NOT stored
    in code/the repository in either variant."""
    env_key = os.environ.get('ROBLOX_API_KEY', '').strip()
    if env_key:
        return env_key
    p = _roblox_apikey_file()
    if not p.exists():
        return None
    try:
        data = json.loads(p.read_text(encoding='utf-8'))
        key = (data.get('api_key') or '').strip()
        return key or None
    except Exception:
        return None


@flask_app.route('/api/roblox/api-key', methods=['GET', 'POST', 'DELETE'])
def api_roblox_api_key():
    """Managing the Open Cloud API key from the UI — the user enters it
    themselves (see showRobloxApiKeyDialog in index.html), the key is saved to
    disk locally (the same folder as roblox_auth.json) and never
    goes anywhere except direct requests to apis.roblox.com in
    _rbx_get_bytes_opencloud. GET returns only the fact that a key exists and its
    last 4 characters for recognition — the key itself is not returned."""
    p = _roblox_apikey_file()

    if request.method == 'GET':
        env_key = os.environ.get('ROBLOX_API_KEY', '').strip()
        if env_key:
            return jsonify({'ok': True, 'hasKey': True, 'source': 'env', 'last4': env_key[-4:]})
        key = _roblox_api_key()
        if not key:
            return jsonify({'ok': True, 'hasKey': False})
        return jsonify({'ok': True, 'hasKey': True, 'source': 'ui', 'last4': key[-4:]})

    if request.method == 'DELETE':
        try:
            if p.exists():
                p.unlink()
            return jsonify({'ok': True})
        except Exception as e:
            return jsonify({'ok': False, 'error': str(e)}), 500

    # POST — save a new key
    body = request.get_json(silent=True) or {}
    key = (body.get('api_key') or '').strip()
    if not key:
        return jsonify({'ok': False, 'error': _alang('api_key пустой', 'api_key is empty')}), 400
    try:
        p.write_text(json.dumps({'api_key': key}), encoding='utf-8')
        return jsonify({'ok': True, 'last4': key[-4:]})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


@flask_app.route('/api/roblox/api-key/validate', methods=['POST'])
def api_roblox_api_key_validate():
    """A real check of the saved key — previously the only way to
    find out that a key is broken/lacks the needed scope was to wait until
    something in the game stopped loading, and read 502 from
    /api/asset-proxy after the fact. We fire the same Open Cloud metadata request
    (without downloading the CDN file itself — no point moving bytes just for
    a check), with the test ID from the request body if there is one (we usually take
    the first real asset found in the scene on the frontend — so the
    check covers what will really be needed in the game), otherwise just
    the number 1 (the main thing is to tell a 401/403 about the KEY apart from an error about a
    specific asset)."""
    api_key = _roblox_api_key()
    if not api_key:
        return jsonify({'ok': True, 'valid': False, 'reason': 'no_key'})

    body = request.get_json(silent=True) or {}
    m = _re.search(r'\d+', str(body.get('assetId', '')))
    test_id = m.group() if m else '1'

    meta_req = _req.Request(
        f'https://apis.roblox.com/asset-delivery-api/v1/assetId/{test_id}',
        headers={'x-api-key': api_key, 'Accept': 'application/json',
                 'Accept-Encoding': 'identity'})
    try:
        with _req.urlopen(meta_req, timeout=10) as resp:
            resp.read()
        return jsonify({'ok': True, 'valid': True})
    except _urlerr.HTTPError as e:
        if e.code in (401, 403):
            return jsonify({'ok': True, 'valid': False, 'reason': 'unauthorized',
                            'status': e.code})
        # Any OTHER error (a 404 on a specific test asset, a 5xx at
        # Roblox, etc.) does NOT mean the key is bad — the very fact that the
        # server answered (rather than rejecting by x-api-key) already means
        # the key authorized normally.
        return jsonify({'ok': True, 'valid': True, 'note': f'HTTP {e.code} on the test asset, but the key authorized'})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


def _rbx_get_bytes_opencloud(asset_id):
    """GET /asset-delivery-api/v1/assetId/{id} with x-api-key → JSON with
    a location field (a temporary signed CDN link, TTL of a few
    minutes) → an ordinary GET on that link, without authorization headers.
    Returns None if no key is configured (then the calling code
    falls back to the anonymous path below), and raises an exception on
    a real request error — to tell "there is simply no key" apart from
    "there is a key, but it doesn't work"."""
    api_key = _roblox_api_key()
    if not api_key:
        return None

    meta_req = _req.Request(
        f'https://apis.roblox.com/asset-delivery-api/v1/assetId/{asset_id}',
        headers={'x-api-key': api_key, 'Accept': 'application/json',
                 'Accept-Encoding': 'identity'})
    with _req.urlopen(meta_req, timeout=20) as resp:
        meta = json.loads(_rbx_maybe_gunzip(resp.read()).decode('utf-8', 'replace'))

    location = meta.get('location')
    if not location:
        raise RuntimeError(f'Open Cloud answered without a location: {meta}')

    # The CDN link itself is already signed (signature+expiry in the query, see the
    # archiveteam wiki about AWS CloudFront) — there is no need to send x-api-key a second time and it won't help, this is just
    # an ordinary HTTPS GET.
    cdn_req = _req.Request(location, headers={'Accept-Encoding': 'gzip'})
    with _req.urlopen(cdn_req, timeout=20) as resp:
        return _rbx_maybe_gunzip(resp.read())


def _rbx_get_bytes(url):
    r = _req.Request(url, headers=_roblox_headers())
    with _req.urlopen(r, timeout=8) as resp:
        return _rbx_maybe_gunzip(resp.read())


# ====================== Open Cloud: Toolbox (Creator Store) and experience settings ======================
# The server part of cloud.js (the /api/cloud/* block). The order of methods is the same everywhere: FIRST the Open Cloud
# API key (_roblox_api_key()), and if there is no key or Roblox answered 401/403 — the fallback through the
# account session (.ROBLOSECURITY from «Account»; writing needs X-CSRF-TOKEN). The cookie endpoints at
# Roblox are unofficial/legacy and may change without notice. The key and the cookie go only to
# Roblox and are not returned to the browser. Key permissions: creator-store-product:read (search and details),
# legacy-asset:manage (model download), universe:read / universe:write (settings).
_OC_BASE = 'https://apis.roblox.com'
_OC_TOOLBOX_CATEGORIES = ('Audio', 'Model', 'Decal', 'Plugin', 'MeshPart', 'Video', 'FontFamily')
# Universe fields (cloud/v2) that we allow to be changed from the UI: name -> type
_OC_UNIVERSE_FIELDS = {
    'displayName': str, 'description': str, 'visibility': str,
    'voiceChatEnabled': bool, 'desktopEnabled': bool, 'mobileEnabled': bool,
    'tabletEnabled': bool, 'consoleEnabled': bool, 'vrEnabled': bool,
    'privateServerPriceRobux': int,
}
# what the cookie path can do (develop.roblox.com v1): the other fields are skipped and returned in 'skipped'
_OC_COOKIE_DEVICES = {'desktopEnabled': 'Computer', 'mobileEnabled': 'Phone',
                      'tabletEnabled': 'Tablet', 'consoleEnabled': 'Console'}
_OC_COOKIE_UNIVERSE_FIELDS = ('displayName', 'description', 'visibility') + tuple(_OC_COOKIE_DEVICES)
_OC_CSRF = {'token': ''}


def _oc_parse(status, raw):
    text = _rbx_maybe_gunzip(raw).decode('utf-8', 'replace')
    try:
        return status, json.loads(text) if text.strip() else {}
    except json.JSONDecodeError:
        return status, {'message': text[:300]}


def _oc_call(method, path, body=None, query=None, timeout=30):
    """A request to Open Cloud with x-api-key. Returns (status, data); data is JSON or {'message': text}."""
    key = _roblox_api_key()
    if not key:
        return 400, {'message': _alang('Нет API-ключа: сохраните его в окне «Аккаунт»', 'No API key: save it in the «Account» window')}
    url = _OC_BASE + path
    if query:
        q = {k: v for k, v in query.items() if v not in (None, '')}
        if q:
            url += '?' + _urlparse.urlencode(q)
    headers = {'x-api-key': key, 'Accept': 'application/json', 'Accept-Encoding': 'identity'}
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    rq = _req.Request(url, data=data, headers=headers, method=method)
    try:
        with _req.urlopen(rq, timeout=timeout) as resp:
            return _oc_parse(resp.status, resp.read())
    except _urlerr.HTTPError as e:
        return _oc_parse(e.code, e.read())


def _oc_csrf_token(force=False):
    """X-CSRF-TOKEN for cookie-based writes: Roblox returns it in the header of a 403 response to a request without a token.
    We take it from auth.roblox.com/v2/logout — without a valid token this request can't sign the account out."""
    if _OC_CSRF['token'] and not force:
        return _OC_CSRF['token']
    rq = _req.Request('https://auth.roblox.com/v2/logout', data=b'', headers=_roblox_headers(), method='POST')
    try:
        with _req.urlopen(rq, timeout=15):
            pass
    except _urlerr.HTTPError as e:
        _OC_CSRF['token'] = e.headers.get('x-csrf-token') or ''
    return _OC_CSRF['token']


def _oc_cookie_call(method, url, body=None, query=None, timeout=30, raw=None, headers=None):
    """A request with the account session. For non-GET it adds X-CSRF-TOKEN and retries once when the token changes.
    body is a JSON body, raw is ready-made bytes (a file upload). Returns (status, data)."""
    if _roblox_cookie() is None:
        return 400, {'message': _alang('Нет входа в аккаунт Roblox (окно «Аккаунт»)', 'No Roblox account sign-in («Account» window)')}
    if query:
        q = {k: v for k, v in query.items() if v not in (None, '')}
        if q:
            url += ('&' if '?' in url else '?') + _urlparse.urlencode(q)
    for attempt in (0, 1):
        h = _roblox_headers()
        data = raw
        if body is not None:
            data = json.dumps(body).encode('utf-8')
            h['Content-Type'] = 'application/json'
        if headers:
            h.update(headers)
        if method != 'GET':
            h['X-CSRF-TOKEN'] = _oc_csrf_token(force=attempt == 1)
            if data is None:
                data = b''
        rq = _req.Request(url, data=data, headers=h, method=method)
        try:
            with _req.urlopen(rq, timeout=timeout) as resp:
                return _oc_parse(resp.status, resp.read())
        except _urlerr.HTTPError as e:
            new_tok = e.headers.get('x-csrf-token')
            if e.code == 403 and method != 'GET' and new_tok and attempt == 0 and new_tok != h.get('X-CSRF-TOKEN'):
                _OC_CSRF['token'] = new_tok
                continue
            return _oc_parse(e.code, e.read())
    return 403, {'message': _alang('CSRF-токен не принят', 'CSRF token was not accepted')}


def _oc_dual(key_fn, cookie_fn):
    """Key first, then cookie. key_fn/cookie_fn -> (status, data). The cookie is tried if there is no key or
    the key returned 401/403. Returns (status, data, via): via is 'api-key' | 'cookie' | None."""
    key_st = key_data = None
    if key_fn and _roblox_api_key():
        key_st, key_data = key_fn()
        if key_st not in (401, 403):
            return key_st, key_data, 'api-key'
    if cookie_fn and _roblox_cookie() is not None:
        st, data = cookie_fn()
        if key_st is not None and not (200 <= st < 300):
            m = data.get('message') if isinstance(data, dict) else data
            data = {'message': f'key: HTTP {key_st}; cookie: HTTP {st}: {m}'}
        return st, data, 'cookie'
    if key_st is not None:
        return key_st, key_data, 'api-key'
    return 400, {'message': _alang('Нет ни API-ключа, ни входа в аккаунт: настройте любой в окне «Аккаунт»', 'Neither an API key nor an account sign-in: set up either in the «Account» window')}, None


def _oc_reply(status, data, via=None):
    ok = 200 <= status < 300
    out = {'ok': ok, 'status': status, 'data': data, 'via': via}
    if not ok:
        msg = data.get('message') if isinstance(data, dict) else None
        out['error'] = f'HTTP {status}: {msg or data}'
        if status in (401, 403) and via == 'api-key':
            out['error'] += _alang(' (проверьте API-ключ и его права)', ' (check the API key and its permissions)')
    return jsonify(out)


@flask_app.route('/api/cloud/toolbox/search')
def api_cloud_toolbox_search():
    """Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required)."""
    cat = request.args.get('category', 'Model')
    if cat not in _OC_TOOLBOX_CATEGORIES:
        return jsonify({'ok': False, 'error': _alang('Неизвестная категория', 'Unknown category')}), 400
    q = {'searchCategoryType': cat, 'query': request.args.get('q', '').strip()[:200],
         'pageToken': request.args.get('pageToken', '')[:500],
         'maxPageSize': request.args.get('maxPageSize', '24')}
    path = '/toolbox-service/v2/assets:search'
    try:
        st, data, via = _oc_dual(lambda: _oc_call('GET', path, query=q),
                                 lambda: _oc_cookie_call('GET', _OC_BASE + path, query=q))
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'}), 502
    return _oc_reply(st, data, via)


@flask_app.route('/api/cloud/toolbox/asset/<asset_id>')
def api_cloud_toolbox_asset(asset_id):
    """Creator Store asset details: GET toolbox-service/v2/assets/{id}."""
    if not asset_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('ID ассета должен быть числом', 'Asset ID must be a number')}), 400
    path = f'/toolbox-service/v2/assets/{asset_id}'
    try:
        st, data, via = _oc_dual(lambda: _oc_call('GET', path),
                                 lambda: _oc_cookie_call('GET', _OC_BASE + path))
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'}), 502
    return _oc_reply(st, data, via)


@flask_app.route('/api/cloud/toolbox/insert', methods=['POST'])
@_collab_track('import')
def api_cloud_toolbox_insert():
    """Inserting a model from the Creator Store into the scene: download (Open Cloud Asset Delivery by key first,
    then AssetDelivery with the account session) -> a binary .rbxm -> import_rbxm (like «Import .rbxm»).
    Body: {assetId, parent}."""
    import tempfile
    data = request.get_json(silent=True) or {}
    asset_id = str(data.get('assetId', '')).strip()
    if not asset_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('ID ассета должен быть числом', 'Asset ID must be a number')}), 400
    parent = data.get('parent')
    try:
        parent = int(parent) if parent not in (None, '') else None
    except (TypeError, ValueError):
        return jsonify({'ok': False, 'error': _alang('Некорректный родитель', 'Invalid parent')}), 400
    raw, errors = None, []
    for name, fn in (('key', _rbx_get_bytes_opencloud), ('cookie', _rbx_get_place_bytes_cookie)):
        try:
            got = fn(asset_id)
        except _urlerr.HTTPError as e:
            errors.append(f'{name}: HTTP {e.code}')
            continue
        except Exception as e:
            errors.append(f'{name}: {e}')
            continue
        if got is not None:
            raw = got
            break
    if raw is None:
        if not errors:
            return jsonify({'ok': False, 'error': _alang('Нет ни API-ключа, ни входа в аккаунт: настройте любой в окне «Аккаунт»', 'Neither an API key nor an account sign-in: set up either in the «Account» window')}), 400
        hint = _alang(' (для ключа нужно право legacy-asset:manage)', ' (the key needs the legacy-asset:manage permission)') if 'key: HTTP 40' in ' '.join(errors) else ''
        return jsonify({'ok': False, 'error': _alang('Не удалось скачать ассет — ', 'Could not download the asset — ') + '; '.join(errors) + hint}), 502
    if raw[:8] != b'<roblox!':
        return jsonify({'ok': False, 'error': _alang('Это не бинарная модель .rbxm (XML-формат импорт не поддерживает)', 'This is not a binary .rbxm model (the XML format is not supported by import)')}), 400
    with tempfile.NamedTemporaryFile(suffix='.rbxm', delete=False) as tmp:
        tmp.write(raw)
        tmp_path = tmp.name
    try:
        return _finish_rbxm_import(tmp_path, parent)
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def _oc_cookie_universe_get(uid):
    """Cookie path: develop.roblox.com/v1/universes/{id}/configuration -> the Universe shape from cloud/v2.
    Fields that aren't there (voiceChat, VR, private server price) are simply absent from the response."""
    st, d = _oc_cookie_call('GET', f'https://develop.roblox.com/v1/universes/{uid}/configuration')
    if not (200 <= st < 300) or not isinstance(d, dict):
        return st, d
    devs = d.get('playableDevices') or []
    pt = str(d.get('privacyType') or '').lower()
    return 200, {
        'displayName': d.get('name') or '', 'description': d.get('description') or '',
        'visibility': 'PUBLIC' if pt == 'public' else 'PRIVATE' if pt == 'private' else 'VISIBILITY_UNSPECIFIED',
        'desktopEnabled': 'Computer' in devs, 'mobileEnabled': 'Phone' in devs,
        'tabletEnabled': 'Tablet' in devs, 'consoleEnabled': 'Console' in devs,
    }


def _oc_cookie_universe_patch(uid, body):
    """Cookie path for PATCH: name/description/devices — PATCH develop.roblox.com/v1/universes/{id}/configuration
    (devices: we first read the current list and change only the ones sent), access — POST .../activate|deactivate.
    The other fields are skipped (returned in 'skipped')."""
    base = f'https://develop.roblox.com/v1/universes/{uid}'
    skipped = [k for k in body if k not in _OC_COOKIE_UNIVERSE_FIELDS]
    cfg = {}
    if 'displayName' in body:
        cfg['name'] = body['displayName']
    if 'description' in body:
        cfg['description'] = body['description']
    if any(k in body for k in _OC_COOKIE_DEVICES):
        st, d = _oc_cookie_call('GET', base + '/configuration')
        if not (200 <= st < 300) or not isinstance(d, dict):
            return st, d
        devs = set(d.get('playableDevices') or [])
        for k, name in _OC_COOKIE_DEVICES.items():
            if k in body:
                (devs.add if body[k] else devs.discard)(name)
        cfg['playableDevices'] = [n for n in _OC_COOKIE_DEVICES.values() if n in devs]
    last = (200, {})
    if cfg:
        last = _oc_cookie_call('PATCH', base + '/configuration', body=cfg)
        if not (200 <= last[0] < 300):
            return last
    if 'visibility' in body:
        last = _oc_cookie_call('POST', base + ('/activate' if body['visibility'] == 'PUBLIC' else '/deactivate'))
        if not (200 <= last[0] < 300):
            return last
    out = last[1] if isinstance(last[1], dict) else {}
    out['skipped'] = skipped
    return 200, out


@flask_app.route('/api/cloud/universe/<universe_id>', methods=['GET', 'PATCH'])
def api_cloud_universe(universe_id):
    """Experience settings. Open Cloud cloud/v2/universes/{id} first (key), then develop.roblox.com v1
    (cookie; it can't do all fields — the rest go to 'skipped'). PATCH accepts only fields from _OC_UNIVERSE_FIELDS;
    updateMask is assembled from the fields sent."""
    if not universe_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}), 400
    path = f'/cloud/v2/universes/{universe_id}'
    try:
        if request.method == 'GET':
            st, data, via = _oc_dual(lambda: _oc_call('GET', path), lambda: _oc_cookie_universe_get(universe_id))
            return _oc_reply(st, data, via)
        src = request.get_json(silent=True) or {}
        body = {}
        for k, typ in _OC_UNIVERSE_FIELDS.items():
            if k not in src:
                continue
            v = src[k]
            if typ is int:
                try:
                    v = int(v)
                except (TypeError, ValueError):
                    return jsonify({'ok': False, 'error': f'{k}: an integer is required'}), 400
            elif not isinstance(v, typ):
                return jsonify({'ok': False, 'error': f'{k}: wrong type'}), 400
            body[k] = v
        if body.get('visibility') not in (None, 'PUBLIC', 'PRIVATE'):
            return jsonify({'ok': False, 'error': _alang('visibility: PUBLIC или PRIVATE', 'visibility: PUBLIC or PRIVATE')}), 400
        if not body:
            return jsonify({'ok': False, 'error': _alang('Нечего обновлять', 'Nothing to update')}), 400
        st, data, via = _oc_dual(
            lambda: _oc_call('PATCH', path, body=body, query={'updateMask': ','.join(body)}),
            lambda: _oc_cookie_universe_patch(universe_id, body))
        return _oc_reply(st, data, via)
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'}), 502


@flask_app.route('/api/cloud/universe/<universe_id>/restart', methods=['POST'])
def api_cloud_universe_restart(universe_id):
    """Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only —
    this method has no cookie analog)."""
    if not universe_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}), 400
    if not _roblox_api_key():
        return jsonify({'ok': False, 'error': _alang('Перезапуск серверов работает только с API-ключом (право universe:write)', 'Restarting servers works only with an API key (universe:write permission)')}), 400
    try:
        st, data = _oc_call('POST', f'/cloud/v2/universes/{universe_id}:restartServers', body={})
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'}), 502
    return _oc_reply(st, data, 'api-key')


@flask_app.route('/cloud.js')
def cloud_js():
    try:
        with open('cloud.js', 'r', encoding='utf-8') as f:
            src = f.read()
    except OSError:
        src = '/* cloud.js not found */'
    return _no_cache(Response(src, mimetype='application/javascript'))


