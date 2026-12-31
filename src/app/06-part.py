
def _publish_hint(status, text=''):
    """A human explanation of an Open Cloud publish failure (HTTP status of POST .../versions).
    Hints are the usual causes, not a diagnosis: the server's own message is always shown too."""
    try:
        st = int(status)
    except (TypeError, ValueError):
        return ''
    if st == 401:
        return _alang(
            'Ключ не принят: неверный, отозван или просрочен. Создайте новый в Creator Dashboard → Open Cloud → API Keys.',
            'The key was not accepted: invalid, revoked or expired. Create a new one in Creator Dashboard → Open Cloud → API Keys.',
        )
    if st == 403:
        return _alang(
            'Нет прав: у ключа должна быть система universe-places с операцией Write именно для этой игры; '
            'ключ должен принадлежать владельцу игры (для группы — создан в группе); проверьте список разрешённых IP у ключа.',
            'No permission: the key needs the universe-places system with Write for exactly this experience; '
            'the key must belong to the experience owner (for a group — created in the group); check the key\'s allowed IP list.',
        )
    if st == 404:
        return _alang(
            'Не найдено: проверьте пару Universe ID и Place ID (это разные числа, плейс должен быть в этой игре).',
            'Not found: check the Universe ID / Place ID pair (they are different numbers and the place must belong to that experience).',
        )
    if st == 400:
        return _alang(
            'Roblox отклонил файл или запрос — подробности в тексте ответа ниже.',
            'Roblox rejected the file or the request — see the response text.',
        )
    if st == 429:
        return _alang(
            'Слишком много запросов: лимит публикации 10 в минуту на ключ. Подождите минуту.',
            'Too many requests: the publish limit is 10 per minute per key. Wait a minute.',
        )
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
    req_json = json.dumps(
        {'assetType': 'Place', 'assetId': int(place_id), 'published': bool(published), 'creationContext': {}},
        separators=(',', ':'),
    )
    bd = _COOKIE_PUBLISH_BOUNDARY.encode('ascii')
    body = (
        b'--' + bd + b'\r\n'
        b'Content-Disposition: form-data; name="request"\r\n\r\n' + req_json.encode('utf-8') + b'\r\n'
        b'--' + bd + b'\r\n'
        b'Content-Disposition: form-data; name="fileContent"; filename="contentToUpload"\r\n'
        b'Content-Type: application/octet-stream\r\n\r\n' + rbxl + b'\r\n'
        b'--' + bd + b'--\r\n'
    )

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
                same_published_rev = (
                    pre_published and bool(pre_revision) and str(asset.get('revisionId') or '') == pre_revision
                )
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
        return jsonify(
            {'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}
        ), 400
    if not api_key and not has_cookie:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Нет API-ключа и входа в аккаунт: введите ключ в окне или настройте их в «Аккаунт»',
                    'No API key and no account sign-in: enter a key in the window or set them up in «Account»',
                ),
            }
        ), 400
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
            ok2, st2, text2 = _cookie_publish_place(place_id, cookie_uid, raw, published=(version_type == 'Published'))
            if not ok2:
                parts = ([key_note] if key_note else []) + [f'cookie: HTTP {st2}']
                text2 = '; '.join(parts) + ': ' + text2[:500]
                print(f'[publish] cookie upload failed: HTTP {st2}: {text2[:300]}')
            return jsonify(
                {
                    'ok': ok2,
                    'status': st2,
                    'text': text2,
                    'via': 'cookie',
                    'hint': '' if ok2 else (key_hint or _publish_hint(st2)),
                }
            )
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


_PENDING_IMPORTS = {}  # token -> {'path', 'parent', 'ts'}: models with scripts wait for the user's confirmation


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
        api_new()  # nothing to open — we import into a new empty scene
    if not confirmed:
        scan = scan_rbxm(path)
        if scan['scripts']['total']:
            _pending_cleanup()
            fd, keep = tempfile.mkstemp(suffix='.rbxm')
            os.close(fd)
            shutil.copyfile(path, keep)  # the caller will delete the source temporary file right after the response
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
    return jsonify(
        {'ok': True, 'count': count, 'roots': roots, 'warnings': warnings, 'lighting': info.get('lighting', [])}
    )


@flask_app.route('/api/import/rbxm/confirm', methods=['POST'])
@_collab_track('import')
def api_import_rbxm_confirm():
    """Confirmation of importing a model with scripts: {token}. The file is already in _PENDING_IMPORTS."""
    tok = (request.get_json(silent=True) or {}).get('token')
    v = _PENDING_IMPORTS.get(tok)
    if not v:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Импорт устарел — повторите вставку модели', 'The import has expired — paste the model again'
                ),
            }
        ), 404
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
            entries.append({'name': '..', 'path': str(p.parent), 'type': 'dir', 'size': 0})
        for item in sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower())):
            try:
                is_dir = item.is_dir()
                ext = item.suffix.lower()
                entries.append(
                    {
                        'name': item.name,
                        'path': str(item),
                        'type': 'dir' if is_dir else ext.lstrip('.') or 'file',
                        'size': 0 if is_dir else item.stat().st_size,
                    }
                )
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
        return jsonify(
            {'ok': False, 'error': _alang('Только с локального устройства', 'Only from the local device')}
        ), 403
    body = request.get_json(silent=True) or {}
    val = str(body.get('cookie') or '').strip().strip('"\'')
    if val.upper().startswith('.ROBLOSECURITY='):
        val = val.split('=', 1)[1].strip().strip('"\'')
    if len(val) < 100 or any(c in val for c in ' ;\r\n'):
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Не похоже на значение .ROBLOSECURITY', 'This does not look like a .ROBLOSECURITY value'
                ),
            }
        ), 400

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
            obj_name = next((n for n in names if n.lower().endswith('.obj')), None)
            mtl_name = next((n for n in names if n.lower().endswith('.mtl')), None)
            if not obj_name or not mtl_name:
                return jsonify(
                    {
                        'ok': False,
                        'error': _alang(
                            'В архиве нет .obj или .mtl — это точно экспорт аватара?',
                            'There is no .obj or .mtl in the archive — is this really an avatar export?',
                        ),
                    }
                ), 400

            obj_text = zf.read(obj_name).decode('utf-8', 'replace')
            mtl_text = zf.read(mtl_name).decode('utf-8', 'replace')
            textures = []
            for n in names:
                if n.lower().endswith(('.png', '.jpg', '.jpeg')):
                    data = zf.read(n)
                    mime = 'image/png' if n.lower().endswith('.png') else 'image/jpeg'
                    textures.append(
                        {
                            'name': n.rsplit('/', 1)[-1],
                            'data_url': f'data:{mime};base64,' + _b64.b64encode(data).decode('ascii'),
                        }
                    )
        return jsonify({'ok': True, 'obj_text': obj_text, 'mtl_text': mtl_text, 'textures': textures})
    except zipfile.BadZipFile:
        return jsonify(
            {'ok': False, 'error': _alang('Файл повреждён или это не .zip', 'The file is corrupted or is not a .zip')}
        ), 400
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


def _rbx_maybe_gunzip(raw: bytes) -> bytes:
    """Safety net: if some node nevertheless ignores
    Accept-Encoding: identity and sends gzip (byte signature 1f 8b),
    we decompress it ourselves — otherwise the output is an unreadable binary mush
    instead of the real JSON/OBJ/PNG."""
    if len(raw) >= 2 and raw[0] == 0x1F and raw[1] == 0x8B:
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
        raise RuntimeError(f'Roblox returned a non-JSON response (looks like an anti-bot page): {snippet}')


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
        headers={'x-api-key': api_key, 'Accept': 'application/json', 'Accept-Encoding': 'identity'},
    )
    try:
        with _req.urlopen(meta_req, timeout=10) as resp:
            resp.read()
        return jsonify({'ok': True, 'valid': True})
    except _urlerr.HTTPError as e:
        if e.code in (401, 403):
            return jsonify({'ok': True, 'valid': False, 'reason': 'unauthorized', 'status': e.code})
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
        headers={'x-api-key': api_key, 'Accept': 'application/json', 'Accept-Encoding': 'identity'},
    )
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
    'displayName': str,
    'description': str,
    'visibility': str,
    'voiceChatEnabled': bool,
    'desktopEnabled': bool,
    'mobileEnabled': bool,
    'tabletEnabled': bool,
    'consoleEnabled': bool,
    'vrEnabled': bool,
    'privateServerPriceRobux': int,
}
# what the cookie path can do (develop.roblox.com v1): the other fields are skipped and returned in 'skipped'
_OC_COOKIE_DEVICES = {
    'desktopEnabled': 'Computer',
    'mobileEnabled': 'Phone',
    'tabletEnabled': 'Tablet',
    'consoleEnabled': 'Console',
}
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
        return 400, {
            'message': _alang(
                'Нет API-ключа: сохраните его в окне «Аккаунт»', 'No API key: save it in the «Account» window'
            )
        }
    url = _OC_BASE + path
    if query:
        q = {k: v for k, v in query.items() if v not in (None, '')}
        if q:
            url += '?' + _urlparse.urlencode(q)
    headers = {
        'x-api-key': key,
        'Accept': 'application/json',
        'Accept-Encoding': 'identity',
        'User-Agent': ROBLOX_HEADERS_BASE['User-Agent'],
    }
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
    We take it from auth.roblox.com/v2/logout — without a valid token this request can't sign the account out.
    A timeout/failure here is not fatal: the target request without a token will itself answer 403 with
    a fresh x-csrf-token header, which _oc_cookie_call picks up and retries with."""
    if _OC_CSRF['token'] and not force:
        return _OC_CSRF['token']
    try:
        rq = _req.Request('https://auth.roblox.com/v2/logout', data=b'', headers=_roblox_headers(), method='POST')
        with _req.urlopen(rq, timeout=8):
            pass
    except _urlerr.HTTPError as e:
        _OC_CSRF['token'] = e.headers.get('x-csrf-token') or ''
        try:
            e.read(1024)
        except Exception:
            pass
    except Exception:
        pass
    return _OC_CSRF['token']


def _oc_cookie_call(method, url, body=None, query=None, timeout=30, raw=None, headers=None):
    """A request with the account session. For non-GET it adds X-CSRF-TOKEN and retries once when the token changes.
    body is a JSON body, raw is ready-made bytes (a file upload). Returns (status, data)."""
    if _roblox_cookie() is None:
        return 400, {
            'message': _alang(
                'Нет входа в аккаунт Roblox (окно «Аккаунт»)', 'No Roblox account sign-in («Account» window)'
            )
        }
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
    """Key first, then cookie. key_fn/cookie_fn -> (status, data). The cookie is tried if there is no key,
    the key answered 401/403/408/429/5xx, or the key request failed with a network exception. Returns
    (status, data, via): via is 'api-key' | 'cookie' | None."""
    key_st = key_data = None
    key_exc = None
    if key_fn and _roblox_api_key():
        try:
            key_st, key_data = key_fn()
        except Exception as e:
            key_exc = e
        else:
            if key_st not in (401, 403, 408, 429) and key_st < 500:
                return key_st, key_data, 'api-key'
    if cookie_fn and _roblox_cookie() is not None:
        try:
            st, data = cookie_fn()
        except Exception:
            # A network error in the cookie path says nothing about the key's HTTP answer.
            if key_st is not None:
                return key_st, key_data, 'api-key'
            raise
        if not (200 <= st < 300):
            if key_exc is not None:
                m = data.get('message') if isinstance(data, dict) else data
                data = {'message': f'key: {type(key_exc).__name__}: {str(key_exc)[:160]}; cookie: HTTP {st}: {m}'}
            elif key_st is not None:
                m = data.get('message') if isinstance(data, dict) else data
                data = {'message': f'key: HTTP {key_st}; cookie: HTTP {st}: {m}'}
        return st, data, 'cookie'
    if key_exc is not None:
        raise key_exc
    if key_st is not None:
        return key_st, key_data, 'api-key'
    return (
        400,
        {
            'message': _alang(
                'Нет ни API-ключа, ни входа в аккаунт: настройте любой в окне «Аккаунт»',
                'Neither an API key nor an account sign-in: set up either in the «Account» window',
            )
        },
        None,
    )


def _oc_reply(status, data, via=None):
    ok = 200 <= status < 300
    out = {'ok': ok, 'status': status, 'data': data, 'via': via}
    if not ok:
        msg = data.get('message') if isinstance(data, dict) else None
        out['error'] = f'HTTP {status}: {msg or data}'
        if status in (401, 403) and via == 'api-key':
            out['error'] += _alang(' (проверьте API-ключ и его права)', ' (check the API key and its permissions)')
    return jsonify(out)


@flask_app.route('/api/cloud/datastore')
def api_cloud_datastore():
    """One entry of a real DataStore (Open Cloud v2), read-only. Player data: this device only."""
    bad = _assistant_guard()
    if bad:
        return bad
    universe = request.args.get('universe', '')
    store, key = request.args.get('store', ''), request.args.get('key', '')
    if not universe.isdigit() or not store or not key:
        return jsonify({'ok': False, 'error': 'universe, store, key'}), 400
    try:
        # 1) the account session (priority): the endpoint Studio itself uses, undocumented
        if _roblox_cookie() is not None:
            place = 0
            st, info = _oc_cookie_call('GET', 'https://develop.roblox.com/v1/universes/%s' % universe, timeout=10)
            if st == 200 and isinstance(info, dict):
                place = info.get('rootPlaceId') or 0
            st, data = _oc_cookie_call(
                'GET',
                'https://gamepersistence.roblox.com/v2/persistence/%s/datastores/objects/object' % universe,
                query={'datastore': store, 'objectKey': 'global/' + key},
                timeout=10,
                headers={
                    'User-Agent': _RBX_AI_UA,
                    'Requester': 'Client',
                    'Roblox-Place-Id': str(place),
                    'Roblox-Universe-Id': universe,
                },
            )
            if st in (200, 204, 404):
                return jsonify({'ok': True, 'found': st == 200, 'value': data if st == 200 else None, 'via': 'cookie'})
            if st not in (401, 403) or not _roblox_api_key():
                return jsonify({'ok': False, 'error': 'cookie: HTTP %d: %s' % (st, str(data)[:300])})
        # 2) fallback: Open Cloud with an API key
        st, data = _oc_call(
            'GET',
            '/cloud/v2/universes/%s/data-stores/%s/entries/%s'
            % (universe, _urlparse.quote(store, safe=''), _urlparse.quote(key, safe='')),
            timeout=10,
        )
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'})
    if st == 404:
        return jsonify({'ok': True, 'found': False})
    if st != 200:
        return jsonify(
            {'ok': False, 'error': 'HTTP %d: %s' % (st, data.get('message') if isinstance(data, dict) else data)}
        )
    return jsonify({'ok': True, 'found': True, 'value': data.get('value'), 'via': 'api-key'})


@flask_app.route('/api/cloud/toolbox/search')
def api_cloud_toolbox_search():
    """Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required)."""
    cat = request.args.get('category', 'Model')
    if cat not in _OC_TOOLBOX_CATEGORIES:
        return jsonify({'ok': False, 'error': _alang('Неизвестная категория', 'Unknown category')}), 400
    q = {
        'searchCategoryType': cat,
        'query': request.args.get('q', '').strip()[:200],
        'pageToken': request.args.get('pageToken', '')[:500],
        'maxPageSize': request.args.get('maxPageSize', '24'),
    }
    path = '/toolbox-service/v2/assets:search'
    try:
        st, data, via = _oc_dual(
            lambda: _oc_call('GET', path, query=q), lambda: _oc_cookie_call('GET', _OC_BASE + path, query=q)
        )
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
        st, data, via = _oc_dual(lambda: _oc_call('GET', path), lambda: _oc_cookie_call('GET', _OC_BASE + path))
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
            return jsonify(
                {
                    'ok': False,
                    'error': _alang(
                        'Нет ни API-ключа, ни входа в аккаунт: настройте любой в окне «Аккаунт»',
                        'Neither an API key nor an account sign-in: set up either in the «Account» window',
                    ),
                }
            ), 400
        hint = (
            _alang(
                ' (для ключа нужно право legacy-asset:manage)', ' (the key needs the legacy-asset:manage permission)'
            )
            if 'key: HTTP 40' in ' '.join(errors)
            else ''
        )
        return jsonify(
            {
                'ok': False,
                'error': _alang('Не удалось скачать ассет — ', 'Could not download the asset — ')
                + '; '.join(errors)
                + hint,
            }
        ), 502
    if raw[:8] != b'<roblox!':
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Это не бинарная модель .rbxm (XML-формат импорт не поддерживает)',
                    'This is not a binary .rbxm model (the XML format is not supported by import)',
                ),
            }
        ), 400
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
        'displayName': d.get('name') or '',
        'description': d.get('description') or '',
        'visibility': 'PUBLIC' if pt == 'public' else 'PRIVATE' if pt == 'private' else 'VISIBILITY_UNSPECIFIED',
        'desktopEnabled': 'Computer' in devs,
        'mobileEnabled': 'Phone' in devs,
        'tabletEnabled': 'Tablet' in devs,
        'consoleEnabled': 'Console' in devs,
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
        return jsonify(
            {'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}
        ), 400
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
            return jsonify(
                {'ok': False, 'error': _alang('visibility: PUBLIC или PRIVATE', 'visibility: PUBLIC or PRIVATE')}
            ), 400
        if not body:
            return jsonify({'ok': False, 'error': _alang('Нечего обновлять', 'Nothing to update')}), 400
        st, data, via = _oc_dual(
            lambda: _oc_call('PATCH', path, body=body, query={'updateMask': ','.join(body)}),
            lambda: _oc_cookie_universe_patch(universe_id, body),
        )
        return _oc_reply(st, data, via)
    except Exception as e:
        return jsonify({'ok': False, 'error': f'No connection to Roblox: {e}'}), 502


@flask_app.route('/api/cloud/universe/<universe_id>/restart', methods=['POST'])
def api_cloud_universe_restart(universe_id):
    """Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only —
    this method has no cookie analog)."""
    if not universe_id.isdigit():
        return jsonify(
            {'ok': False, 'error': _alang('Universe ID должен быть числом', 'Universe ID must be a number')}
        ), 400
    if not _roblox_api_key():
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Перезапуск серверов работает только с API-ключом (право universe:write)',
                    'Restarting servers works only with an API key (universe:write permission)',
                ),
            }
        ), 400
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


# ====================== Material Generator (Open Cloud Generative AI) + local fallback ======================
# Native Roblox Material Generator through the Material Generation API (API key first, then account
# cookie). The API is experimental and can be disabled for an account — the UI also offers a local
# procedural fallback that writes tileable PNG maps into a temporary cache outside the repository.
import hashlib as _mat_hashlib
import secrets as _mat_secrets
import struct as _mat_struct
import tempfile as _mat_tempfile
import zlib as _mat_zlib

_MAT_API = '/material-generation/v2'
_MAT_KINDS = ('color', 'normal', 'metalness', 'roughness')
_MAT_MAP_PROPS = (
    ('color', 'ColorMap'),
    ('normal', 'NormalMap'),
    ('metalness', 'MetalnessMap'),
    ('roughness', 'RoughnessMap'),
)
_MAT_PROMPT_MAX = 1000
# Generation/upload start calls on Roblox's side can be slower than an ordinary JSON call:
# give them a longer limit; polling status calls should stay short so a dead network is noticed.
_MAT_START_TIMEOUT = 45
_MAT_POLL_TIMEOUT = 15
# Upper bound for all attempts (API key + cookie fallback + safe retries) of one local request.
_MAT_START_BUDGET = 75
_MAT_POLL_BUDGET = 30
_MAT_PREVIEW_MAX_BYTES = 8 * 1024 * 1024
_MAT_PREVIEW_MAX_TOTAL = 48 * 1024 * 1024
_MAT_PREVIEW_CACHE = {}
_MAT_PREVIEW_ORDER = []
_MAT_PREVIEW_BYTES = [0]
_MAT_LOCAL_LOCK = _threading.Lock()
_MAT_LOCAL_TOKEN_RE = _re.compile(r'^[0-9a-f]{16}$')
_MAT_PREVIEW_TOKEN_RE = _re.compile(r'^[0-9a-f]{32}$')
_MAT_LOCAL_VALUE_RE = _re.compile(r'^localmat:([0-9a-f]{16}):(color|normal|metalness|roughness)$')

# Enum.Material values offered by the material dialog (default 256 = Plastic).
_MAT_BASE_VALUES = {
    256,
    272,
    288,
    512,
    528,
    784,
    788,
    800,
    804,
    816,
    820,
    832,
    836,
    848,
    864,
    880,
    896,
    912,
    1040,
    1056,
    1072,
    1088,
    1280,
    1284,
    1296,
    1312,
    1328,
    1344,
    1360,
    1376,
    1392,
    1536,
    1552,
    1568,
    1584,
}

# Explicit property types for MaterialVariant. Several of them (enum, int64,
# PhysicalProperties, SharedString, Content, Capabilities) cannot be inferred
# from a Python value, and Transparency is in _DERIVED_PROPS so it must be known.
_MAT_VARIANT_TYPES = {
    'Name': 0x01,
    'AttributesSerialize': 0x01,
    'ColorMap': 0x01,
    'NormalMap': 0x01,
    'RoughnessMap': 0x01,
    'MetalnessMap': 0x01,
    'TexturePack': 0x01,
    'EmissiveMaskContent': 0x22,
    'BaseMaterial': 0x12,
    'AlphaMode': 0x12,
    'MaterialPattern': 0x12,
    'StudsPerTile': 0x04,
    'EmissiveStrength': 0x04,
    'Transparency': 0x04,
    'EmissiveTint': 0x0C,
    'SourceAssetId': 0x1B,
    'Tags': 0x1C,
    'CustomPhysicalProperties': 0x19,
    'Capabilities': 0x21,
    'DefinesCapabilities': 0x02,
    'HistoryId': 0x1F,
    'UniqueId': 0x1F,
}


def _mat_int(v):
    """Strict-ish integer conversion for JSON values (booleans and fractions are rejected)."""
    if isinstance(v, bool):
        return None
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        return int(v) if v.is_integer() else None
    if isinstance(v, str):
        s = v.strip()
        if _re.fullmatch(r'[+-]?\d+', s):
            return int(s)
    return None


def _mat_float(v):
    if isinstance(v, bool) or v is None:
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _mat_prompt(v):
    if not isinstance(v, str):
        return None
    s = v.strip()
    if not s or len(s) > _MAT_PROMPT_MAX:
        return None
    return s


def _mat_op_id(v):
    if not isinstance(v, str):
        return None
    s = v.strip()
    if not s or len(s) > 300 or any(ord(c) < 32 or c.isspace() for c in s):
        return None
    return s


_MAT_STATE_PENDING = (
    'pending',
    'queued',
    'in_progress',
    'inprogress',
    'running',
    'processing',
    'started',
    'created',
    'waiting',
)
_MAT_STATE_COMPLETE = ('complete', 'completed', 'done', 'success', 'succeeded', 'finished', 'ready')
_MAT_STATE_FAILED = ('failed', 'failure', 'error', 'errored', 'cancelled', 'canceled', 'rejected', 'expired')
# Numeric enum order if an endpoint serializes OperationStatus as 0/1/2.
_MAT_STATE_NUM = {0: 'pending', 1: 'complete', 2: 'failed'}


def _mat_normalize_state(raw):
    """Maps a Material Generator status (string, numeric enum, nested object) to pending|complete|failed."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        if isinstance(raw, float) and not raw.is_integer():
            return None
        return _MAT_STATE_NUM.get(int(raw))
    if isinstance(raw, dict):
        for key in ('status', 'state', 'name', 'value', 'type'):
            if key in raw:
                st = _mat_normalize_state(raw[key])
                if st:
                    return st
        return None
    s = str(raw).strip().lower().replace('-', '_').replace(' ', '_')
    if not s:
        return None
    if s in _MAT_STATE_PENDING or s == '0':
        return 'pending'
    if s in _MAT_STATE_COMPLETE or s == '1':
        return 'complete'
    if s in _MAT_STATE_FAILED or s == '2':
        return 'failed'
    return None


def _mat_payload(data):
    """Unwraps data/result/response wrappers some gateways add around the Material Generator JSON."""
    cur = data
    for _ in range(3):
        if not isinstance(cur, dict):
            return cur
        nxt = None
        for key in ('data', 'result', 'response'):
            inner = cur.get(key)
            if isinstance(inner, dict) and any(
                k in inner
                for k in ('status', 'state', 'materials', 'operationId', 'operationid', 'error', 'errors', 'operation')
            ):
                nxt = inner
                break
        if nxt is None:
            return cur
        cur = nxt
    return cur


def _mat_state(data):
    src = _mat_payload(data)
    if not isinstance(src, dict):
        return None
    for key in ('status', 'state', 'operationStatus', 'operation_state'):
        if key in src:
            st = _mat_normalize_state(src[key])
            if st:
                return st
    for key in ('operation', 'operationInfo'):
        inner = src.get(key)
        if isinstance(inner, dict):
            for sk in ('status', 'state'):
                st = _mat_normalize_state(inner.get(sk))
                if st:
                    return st
    return None


def _mat_operation_id(data):
    src = _mat_payload(data)
    if not isinstance(src, dict):
        return ''
    for key in ('operationId', 'operationid', 'operation_id'):
        v = src.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()
    op = src.get('operation')
    if isinstance(op, dict):
        for key in ('operationId', 'operationid', 'id'):
            v = op.get(key)
            if isinstance(v, str) and v.strip():
                return v.strip()
    return ''


def _mat_diag(data, src=None):
    """Non-secret diagnostic for logs/errors: wrapper keys and raw status only (never URLs, prompts or creds)."""
    if not isinstance(data, dict):
        return 'body=' + type(data).__name__
    if src is None:
        src = _mat_payload(data)
    if not isinstance(src, dict):
        src = data
    bits = ['keys=' + (','.join(sorted(str(k) for k in src.keys()))[:140] or 'none')]
    for key in ('status', 'state'):
        if key in src:
            v = src[key]
            if v is None or isinstance(v, (str, int, float, bool)):
                bits.append(f'{key}=' + str(v)[:40])
            else:
                bits.append(f'{key}=<{type(v).__name__}>')
    return ' '.join(bits)


def _mat_error_text(data, status, via):
    """Turns a Material Generation error object/HTTP error into a localized message."""
    if isinstance(data, dict):
        data = _mat_payload(data)
    code, msg = '', ''
    if isinstance(data, dict):
        err = data.get('error')
        if isinstance(err, dict):
            code = str(err.get('errorCode') or err.get('code') or '')
            msg = str(err.get('message') or '')
        elif isinstance(err, str):
            msg = err
        if not msg:
            msg = str(data.get('message') or '')
        if isinstance(data.get('errors'), list) and data['errors']:
            first = data['errors'][0]
            if isinstance(first, dict):
                if not msg:
                    msg = str(first.get('message') or '')
                if not code:
                    code = str(first.get('errorCode') or first.get('code') or '')
            elif first and not msg:
                msg = str(first)
    if status == 400 and via is None and msg and not code:
        return msg, ''
    hints = {
        'GenerationNotEnabled': (
            'Генерация материалов не включена для этого аккаунта/ключа. Можно использовать локальную генерацию.',
            'Material generation is not enabled for this account/key. You can use local generation instead.',
        ),
        'NotAuthenticated': (
            'Roblox не принял вход: проверьте API-ключ или войдите в аккаунт.',
            'Roblox did not accept the credentials: check the API key or sign in to your account.',
        ),
        'BadRequestParamsOutOfRange': (
            'Промпт или число сэмплов вне допустимого диапазона.',
            'The prompt or sample count is outside the allowed range.',
        ),
        'TextToImageService': (
            'Сервис генерации изображений Roblox вернул ошибку. Попробуйте позже или локальную генерацию.',
            'Roblox text-to-image service failed. Try again later or use local generation.',
        ),
        'TextFullyFiltered': (
            'Текст промпта полностью отфильтрован модерацией Roblox — измените описание.',
            'The prompt was completely filtered by Roblox moderation — change the description.',
        ),
        'ImageModeration': (
            'Сгенерированное изображение не прошло модерацию Roblox — попробуйте другой промпт.',
            'The generated image failed Roblox moderation — try another prompt.',
        ),
        'ImageFiltered': (
            'Изображение отфильтровано модерацией Roblox — попробуйте другой промпт.',
            'The image was filtered by Roblox moderation — try another prompt.',
        ),
        'TextFilterFailed': (
            'Проверка текста модерацией не удалась — повторите позже.',
            'Text moderation check failed — try again later.',
        ),
        'InternalConfiguration': (
            'Внутренняя ошибка конфигурации генератора Roblox.',
            'Internal configuration error in Roblox material generation.',
        ),
        'AccountingUserHasNoBudget': (
            'У аккаунта закончился лимит/бюджет генерации материалов.',
            'The account has no remaining material-generation budget.',
        ),
        'AccountingFailed': (
            'Не удалось списать лимит генерации у аккаунта.',
            'Roblox could not charge the generation quota for the account.',
        ),
        'RefillFailed': ('Не удалось пополнить лимит генерации.', 'Roblox could not refill the generation quota.'),
        'MapGenerationFailed': (
            'Не удалось сгенерировать одну из карт материала. Попробуйте ещё раз.',
            'Failed to generate one of the material maps. Try again.',
        ),
        'UploadFailed': ('Не удалось загрузить материал в Roblox.', 'Failed to upload the material to Roblox.'),
        'BadMimeType': ('Недопустимый тип файла карты.', 'Unsupported map file type.'),
        'OperationDoesNotExist': (
            'Операция не найдена или устарела — запустите генерацию заново.',
            'The operation was not found or expired — start generation again.',
        ),
        'BadUploadSamples': ('Неверные номера выбранных сэмплов для загрузки.', 'Invalid sample IDs for upload.'),
        'OperationNotComplete': (
            'Операция ещё не завершена — подождите и повторите.',
            'The operation is not complete yet — wait and retry.',
        ),
        'QuotaExceeded': (
            'Превышена квота генерации материалов. Попробуйте позже.',
            'Material-generation quota exceeded. Try again later.',
        ),
        'Unknown': (
            'Roblox вернул неизвестную ошибку генерации материалов.',
            'Roblox returned an unknown material-generation error.',
        ),
    }
    hint = ''
    # Roblox's CSRF rejection is not a missing API-key scope
    if msg and 'xsrf' in msg.lower():
        hint = _alang(
            'Roblox не подтвердил сессию входа (CSRF). Войдите в аккаунт заново в окне «Аккаунт».',
            'Roblox did not accept the account session (CSRF). Sign in again in the «Account» window.',
        )
    if code in hints:
        hint = _alang(*hints[code])
    elif status == 401:
        hint = _alang(
            'Ключ или вход не принят Roblox: проверьте API-ключ/аккаунт.',
            'Roblox rejected the key or login: check the API key/account.',
        )
    elif status == 403 and not (msg and 'xsrf' in msg.lower()):
        hint = _alang(
            'Нет прав: ключу нужны права asset-generation:write и asset-generation:read.',
            'Permission denied: the key needs asset-generation:write and asset-generation:read.',
        )
    elif status == 408:
        hint = _alang(
            'Roblox не принял запрос за отведённое время. Повторите попытку.',
            'Roblox timed out receiving the request. Try again.',
        )
    elif status == 429:
        hint = _alang(
            'Слишком много запросов к Roblox: подождите минуту.', 'Too many requests to Roblox: wait a minute.'
        )
    elif status >= 500:
        hint = _alang('Ошибка на стороне Roblox — попробуйте позже.', 'Roblox-side error — try again later.')
    if status == 403 and via == 'api-key' and hint and not (msg and 'xsrf' in msg.lower()):
        hint = _alang(
            'Проверьте права API-ключа asset-generation:write/read.',
            'Check the API key permissions asset-generation:write/read.',
        )
    parts = [p for p in (hint, msg if msg and msg != hint else '') if p]
    if not parts:
        parts.append(
            _alang('Roblox отклонил запрос генерации материала.', 'Roblox rejected the material-generation request.')
        )
    text = '; '.join(parts)
    if status and not (200 <= status < 300):
        text = f'HTTP {status}: {text}'
    if code:
        text += f' [{code}]'
    return text, code


def _mat_reply(status, data, via=None, require_status=False, require_op=False):
    src = _mat_payload(data) if isinstance(data, dict) else data
    state = _mat_state(data) if isinstance(data, dict) else None
    op = _mat_operation_id(data) if isinstance(data, dict) else ''
    has_error = False
    if isinstance(data, dict):
        for box in (data, src):
            if isinstance(box, dict) and (box.get('error') or box.get('errors')):
                has_error = True
                break
    ok_http = 200 <= int(status or 0) < 300
    known = (
        'operationId',
        'operationid',
        'operation_id',
        'status',
        'state',
        'operationStatus',
        'materials',
        'error',
        'errors',
        'message',
        'data',
        'result',
        'response',
        'filteredText',
    )
    unexpected = ok_http and not has_error and (not isinstance(data, dict) or not any(k in data for k in known))
    missing_state = ok_http and require_status and not has_error and state is None
    missing_op = ok_http and require_op and not has_error and not op
    ok = ok_http and not has_error and not unexpected and not missing_state and not missing_op
    out = {'ok': ok, 'status': status, 'data': data, 'via': via}
    if state is not None:
        out['state'] = state
    if op:
        out['operationId'] = op
    if not ok:
        diag = _mat_diag(data, src)
        if missing_state:
            text, code = (
                _alang(
                    'Roblox вернул ответ Material Generator без понятного статуса (' + diag + ').',
                    'Roblox returned a Material Generator response without a recognizable status (' + diag + ').',
                ),
                '',
            )
        elif missing_op:
            text, code = (
                _alang(
                    'Roblox запустил операцию, но не вернул operationId (' + diag + ').',
                    'Roblox started the operation but returned no operationId (' + diag + ').',
                ),
                '',
            )
        else:
            text, code = _mat_error_text(data, status, via)
            if unexpected:
                text = _alang('Roblox вернул неожиданный ответ: ', 'Roblox returned an unexpected response: ') + text
        out['error'] = text
        if code:
            out['code'] = code
        if unexpected or missing_state or missing_op:
            out['diagnostic'] = diag
    return jsonify(out)


def _mat_error_from_exc(exc, timeout=None):
    raw = f'{type(exc).__name__}: {exc}'.strip()
    low = raw.lower()
    if isinstance(exc, TimeoutError) or 'timed out' in low or 'timeout' in low:
        return _alang(
            'Roblox не ответил вовремя (сетевой таймаут). Попробуйте ещё раз или локальную генерацию.',
            'Roblox did not respond in time (network timeout). Try again or use local generation.',
        )
    return _alang('Нет соединения с Roblox: ', 'No connection to Roblox: ') + raw[:240]


def _mat_error_response(exc, timeout):
    return jsonify({'ok': False, 'status': 502, 'error': _mat_error_from_exc(exc, timeout)}), 502


def _mat_log_summary(data):
    """Safe fields for server logs only: never status URLs, prompts or credentials."""
    if not isinstance(data, dict):
        return 'body=' + type(data).__name__
    src = _mat_payload(data)
    if not isinstance(src, dict):
        src = data
    bits = []
    st = _mat_state(data)
    if st:
        bits.append('state=' + st)
    if 'status' in src and _mat_normalize_state(src.get('status')) is None:
        v = src.get('status')
        if v is None or isinstance(v, (str, int, float, bool)):
            bits.append('rawStatus=' + str(v)[:40])
        else:
            bits.append('rawStatus=<' + type(v).__name__ + '>')
    err = src.get('error')
    if isinstance(err, dict):
        code = err.get('errorCode') or err.get('code')
        if code:
            bits.append('errorCode=' + str(code)[:60])
    elif isinstance(err, str) and err:
        bits.append('error=' + err[:80])
    if src.get('errors'):
        bits.append('errors=yes')
    bits.append('keys=' + ','.join(sorted(str(k) for k in src.keys()))[:150])
    return ' '.join(bits)


def _mat_call(path, body):
    full = _MAT_API + path
    is_poll = path in ('/get-generated-material', '/get-uploaded-material')
    timeout = _MAT_POLL_TIMEOUT if is_poll else _MAT_START_TIMEOUT
    budget = _MAT_POLL_BUDGET if is_poll else _MAT_START_BUDGET
    deadline = time.monotonic() + budget
    attempts = 0
    while True:
        attempts += 1
        started = time.monotonic()

        def timeout_now():
            return max(2.0, min(float(timeout), deadline - time.monotonic()))

        try:
            st, data, via = _oc_dual(
                lambda: _oc_call('POST', full, body=body, timeout=timeout_now()),
                lambda: _oc_cookie_call('POST', _OC_BASE + full, body=body, timeout=timeout_now()),
            )
        except Exception as e:
            ms = int((time.monotonic() - started) * 1000)
            print(f'[material] {path} attempt {attempts} failed: {type(e).__name__} after {ms} ms')
            # Polling is read-only, so a timed-out status request can safely be repeated.
            # A generate/upload start call might already have reached Roblox: don't duplicate it.
            if is_poll and attempts < 2 and deadline - time.monotonic() > 5:
                time.sleep(1.0)
                continue
            raise
        ms = int((time.monotonic() - started) * 1000)
        bad = (
            st != 200
            or not isinstance(data, dict)
            or bool(data.get('error'))
            or bool(data.get('errors'))
            or ('message' in data and len(data) == 1)
        )
        if not is_poll or bad:
            print(f'[material] {path} attempt {attempts}: HTTP {st} via={via} {ms} ms {_mat_log_summary(data)}')
        # 408: the server never got the whole request (flaky network or proxy), so it is safe to send again.
        # Keep the total time bounded by the call budget so a flaky network can't stall the UI forever.
        if st == 408 and attempts < (3 if is_poll else 2) and deadline - time.monotonic() > 5:
            time.sleep(1.0 if is_poll else 2.0)
            continue
        return st, data, via


@flask_app.route('/api/material/generate', methods=['POST'])
def api_material_generate():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    prompt = _mat_prompt(data.get('prompt', data.get('textPrompt')))
    if prompt is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang('Введите промпт (до 1000 символов)', 'Enter a prompt (up to 1000 characters)'),
            }
        ), 400
    samples = _mat_int(data.get('samples', 2))
    if samples is None or not (1 <= samples <= 4):
        return jsonify(
            {
                'ok': False,
                'error': _alang('Число сэмплов должно быть от 1 до 4', 'The number of samples must be 1 to 4'),
            }
        ), 400
    try:
        st, payload, via = _mat_call('/generate-material-async', {'textPrompt': prompt, 'samples': samples})
    except Exception as e:
        return _mat_error_response(e, _MAT_START_BUDGET)
    return _mat_reply(st, payload, via, require_op=True)


@flask_app.route('/api/material/status', methods=['POST'])
def api_material_status():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    op = _mat_op_id(data.get('operationId'))
    if op is None:
        return jsonify({'ok': False, 'error': _alang('Нужен operationId', 'operationId is required')}), 400
    try:
        st, payload, via = _mat_call('/get-generated-material', {'operationId': op})
    except Exception as e:
        return _mat_error_response(e, _MAT_POLL_BUDGET)
    return _mat_reply(st, payload, via, require_status=True)


@flask_app.route('/api/material/upload', methods=['POST'])
def api_material_upload():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    op = _mat_op_id(data.get('operationId'))
    if op is None:
        return jsonify({'ok': False, 'error': _alang('Нужен operationId', 'operationId is required')}), 400
    raw_ids = data.get('sampleIds')
    if not isinstance(raw_ids, list) or not (1 <= len(raw_ids) <= 16):
        return jsonify(
            {'ok': False, 'error': _alang('Нужен непустой список sampleIds', 'A non-empty sampleIds list is required')}
        ), 400
    sample_ids = []
    for x in raw_ids:
        iv = _mat_int(x)
        if iv is None or not (0 <= iv <= 1024):
            return jsonify({'ok': False, 'error': _alang('Неверный номер сэмпла', 'Invalid sample ID')}), 400
        sample_ids.append(iv)
    try:
        st, payload, via = _mat_call('/upload-material-async', {'operationId': op, 'sampleIds': sample_ids})
    except Exception as e:
        return _mat_error_response(e, _MAT_START_BUDGET)
    return _mat_reply(st, payload, via, require_op=True)


@flask_app.route('/api/material/upload-status', methods=['POST'])
def api_material_upload_status():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    op = _mat_op_id(data.get('operationId'))
    if op is None:
        return jsonify({'ok': False, 'error': _alang('Нужен operationId', 'operationId is required')}), 400
    try:
        st, payload, via = _mat_call('/get-uploaded-material', {'operationId': op})
    except Exception as e:
        return _mat_error_response(e, _MAT_POLL_BUDGET)
    return _mat_reply(st, payload, via, require_status=True)


# --- preview proxy for temporary generated map URLs (never log the signed URLs) ---


def _mat_preview_allowed(url):
    try:
        u = _urlparse.urlsplit(url)
    except Exception:
        return False
    if u.scheme.lower() != 'https' or not u.hostname:
        return False
    if u.username or u.password or u.port not in (None, 443):
        return False
    host = u.hostname.lower().rstrip('.')
    return host == 'rbxcdn.com' or host.endswith('.rbxcdn.com')


class _MatSafeRedirect(_req.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _mat_preview_allowed(newurl):
            raise _urlerr.HTTPError(newurl, code, 'redirect target is not an allowed Roblox CDN URL', headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _mat_guess_image_type(raw):
    if raw.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if raw.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if len(raw) >= 12 and raw[:4] == b'RIFF' and raw[8:12] == b'WEBP':
        return 'image/webp'
    return None


@flask_app.route('/api/material/preview', methods=['POST'])
def api_material_preview():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    url = data.get('url')
    if not isinstance(url, str) or not url or len(url) > 2048 or not _mat_preview_allowed(url):
        return jsonify(
            {'ok': False, 'error': _alang('Ссылка на карту не разрешена', 'The map URL is not allowed')}
        ), 400
    try:
        opener = _req.build_opener(_MatSafeRedirect)
        rq = _req.Request(
            url,
            headers={
                'Accept': 'image/png,image/jpeg,image/webp,image/*;q=0.8',
                'Accept-Encoding': 'identity',
                'User-Agent': 'Mozilla/5.0',
            },
        )
        with opener.open(rq, timeout=20) as resp:
            if not _mat_preview_allowed(resp.geturl()):
                return jsonify(
                    {'ok': False, 'error': _alang('Ссылка на карту не разрешена', 'The map URL is not allowed')}
                ), 400
            cl = resp.headers.get('Content-Length')
            if cl and cl.isdigit() and int(cl) > _MAT_PREVIEW_MAX_BYTES:
                return jsonify(
                    {'ok': False, 'error': _alang('Карта слишком большая', 'The map image is too large')}
                ), 400
            raw = resp.read(_MAT_PREVIEW_MAX_BYTES + 1)
    except Exception:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Не удалось получить превью карты у Roblox', 'Could not fetch the map preview from Roblox'
                ),
            }
        ), 502
    if len(raw) > _MAT_PREVIEW_MAX_BYTES:
        return jsonify({'ok': False, 'error': _alang('Карта слишком большая', 'The map image is too large')}), 400
    ctype = _mat_guess_image_type(raw)
    if not ctype:
        return jsonify(
            {'ok': False, 'error': _alang('Ответ не является изображением', 'The response is not an image')}
        ), 400
    token = _mat_secrets.token_hex(16)
    with _MAT_LOCAL_LOCK:
        _MAT_PREVIEW_CACHE[token] = (raw, ctype)
        _MAT_PREVIEW_ORDER.append(token)
        _MAT_PREVIEW_BYTES[0] += len(raw)
        while _MAT_PREVIEW_ORDER and (len(_MAT_PREVIEW_ORDER) > 32 or _MAT_PREVIEW_BYTES[0] > _MAT_PREVIEW_MAX_TOTAL):
            old = _MAT_PREVIEW_ORDER.pop(0)
            old_hit = _MAT_PREVIEW_CACHE.pop(old, None)
            if old_hit:
                _MAT_PREVIEW_BYTES[0] -= len(old_hit[0])
    return jsonify({'ok': True, 'token': token, 'url': '/api/material/map/' + token})


@flask_app.route('/api/material/map/<token>')
def api_material_preview_map(token):
    if not _MAT_PREVIEW_TOKEN_RE.match(token or ''):
        return Response('not found', status=404)
    with _MAT_LOCAL_LOCK:
        hit = _MAT_PREVIEW_CACHE.get(token)
    if not hit:
        return Response('not found', status=404)
    raw, ctype = hit
    resp = Response(raw, mimetype=ctype)
    resp.headers['Cache-Control'] = 'private, max-age=3600, immutable'
    return resp


# --- local procedural fallback (pure stdlib PNG maps, tileable and deterministic) ---


def _mat_cache_dir():
    base = Path(os.environ.get('RSW_DATA_DIR') or _mat_tempfile.gettempdir()) / 'rsw_material_cache'
    base.mkdir(parents=True, exist_ok=True)
    return base


def _mat_hash01(x, y, seed):
    n = (x * 374761393 + y * 668265263 + (seed & 0xFFFFFFFF) * 2246822519) & 0xFFFFFFFF
    n ^= n >> 15
    n = (n * 0x2C1B3C6D) & 0xFFFFFFFF
    n ^= n >> 12
    n = (n * 0x297A2D39) & 0xFFFFFFFF
    n ^= n >> 15
    return n / 4294967295.0


def _mat_vnoise(u, v, period, seed):
    x0 = int(math.floor(u))
    y0 = int(math.floor(v))
    fx = u - x0
    fy = v - y0
    sx = fx * fx * (3.0 - 2.0 * fx)
    sy = fy * fy * (3.0 - 2.0 * fy)
    xa = x0 % period
    xb = (x0 + 1) % period
    ya = y0 % period
    yb = (y0 + 1) % period
    a = _mat_hash01(xa, ya, seed)
    b = _mat_hash01(xb, ya, seed)
    c = _mat_hash01(xa, yb, seed)
    d = _mat_hash01(xb, yb, seed)
    return (a + (b - a) * sx) * (1.0 - sy) + (c + (d - c) * sx) * sy


def _mat_fbm(u, v, period, seed):
    val = 0.0
    amp = 1.0
    norm = 0.0
    p = period
    for o in range(3):
        val += amp * _mat_vnoise(u * p, v * p, p, seed + o * 1013)
        norm += amp
        amp *= 0.5
        p *= 2
    return val / norm


def _mat_hsv(h, s, v):
    h = h % 1.0
    i = int(h * 6.0)
    f = h * 6.0 - i
    p = v * (1.0 - s)
    q = v * (1.0 - f * s)
    t = v * (1.0 - (1.0 - f) * s)
    r, g, b = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)][i % 6]
    return (
        int(max(0, min(255, round(r * 255)))),
        int(max(0, min(255, round(g * 255)))),
        int(max(0, min(255, round(b * 255)))),
    )


def _mat_png(n, r, g, b):
    def chunk(tag, payload):
        return (
            _mat_struct.pack('>I', len(payload))
            + tag
            + payload
            + _mat_struct.pack('>I', _mat_zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    raw = bytearray()
    for y in range(n):
        raw.append(0)
        start = y * n
        for i in range(start, start + n):
            raw.extend((max(0, min(255, int(r[i]))), max(0, min(255, int(g[i]))), max(0, min(255, int(b[i])))))
    return (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', _mat_struct.pack('>IIBBBBB', n, n, 8, 2, 0, 0, 0))
        + chunk(b'IDAT', _mat_zlib.compress(bytes(raw), 6))
        + chunk(b'IEND', b'')
    )


def _mat_local_maps(prompt, seed_text=''):
    n = 128
    t = prompt.lower()
    if any(w in t for w in ('wood', 'tree', 'дерев', 'древес')):
        style = 'wood'
    elif any(w in t for w in ('brick', 'кирпич')):
        style = 'brick'
    elif any(w in t for w in ('metal', 'steel', 'iron', 'gold', 'brass', 'металл', 'желез', 'сталь', 'золот', 'бронз')):
        style = 'metal'
    elif any(w in t for w in ('grass', 'moss', 'leaf', 'трава', 'мох', 'лист')):
        style = 'grass'
    elif any(w in t for w in ('sand', 'песок', 'песч')):
        style = 'sand'
    elif any(w in t for w in ('marble', 'мрамор')):
        style = 'marble'
    elif any(w in t for w in ('lava', 'magma', 'лав', 'магм')):
        style = 'lava'
    elif any(w in t for w in ('ice', 'snow', 'frost', 'лёд', 'лед', 'снег', 'мороз')):
        style = 'ice'
    elif any(w in t for w in ('fabric', 'cloth', 'carpet', 'ткан', 'шерст', 'ковёр', 'ковер')):
        style = 'fabric'
    elif any(w in t for w in ('stone', 'rock', 'камень', 'скал', 'гранит', 'бетон', 'concrete')):
        style = 'stone'
    else:
        style = 'generic'
    digest = _mat_hashlib.sha256((prompt + '\n' + str(seed_text)).encode('utf-8')).digest()
    seed = int.from_bytes(digest[:4], 'big')
    hue = (seed % 360) / 360.0
    total = n * n
    cr = [0] * total
    cg = [0] * total
    cb = [0] * total
    height = [0.0] * total
    metal = [0] * total
    rough = [0] * total
    tau = 2.0 * math.pi
    warm_metal = any(w in t for w in ('gold', 'brass', 'bronze', 'copper', 'золот', 'бронз', 'медн'))
    for y in range(n):
        v = y / n
        for x in range(n):
            u = x / n
            i = y * n + x
            noise = _mat_fbm(u, v, 4, seed)
            fine = _mat_vnoise(u * 24, v * 24, 24, seed + 71)
            h = noise
            met = 0.0
            rg = 0.7
            if style == 'wood':
                plank = int(u * 4) % 4
                seam = 1.0 if abs((u * 4) - round(u * 4)) < 0.035 else 0.0
                grain = 0.5 + 0.5 * math.sin((u * 8.0 + 0.18 * math.sin(v * tau * 2 + noise * 3.0)) * tau)
                h = (0.45 + 0.35 * grain + 0.2 * noise) * (1.0 - 0.55 * seam)
                b = 0.7 + 0.3 * plank / 3.0
                cr[i] = int(min(255, (118 + 58 * grain) * b * (0.88 + 0.2 * noise)))
                cg[i] = int(min(255, (75 + 38 * grain) * b * (0.86 + 0.2 * noise)))
                cb[i] = int(min(255, (40 + 22 * grain) * b * (0.84 + 0.2 * noise)))
                if seam:
                    cr[i] = int(cr[i] * 0.55)
                    cg[i] = int(cg[i] * 0.55)
                    cb[i] = int(cb[i] * 0.55)
                met = 0.02
                rg = 0.68 + 0.2 * fine
            elif style == 'brick':
                rows = 8
                cols = 4
                rf = v * rows
                row = int(rf) % rows
                fy = rf - math.floor(rf)
                xf = u * cols + (0.5 if row % 2 else 0.0)
                fx = xf - math.floor(xf)
                mortar = fx < 0.045 or fx > 0.955 or fy < 0.09 or fy > 0.91
                bh = _mat_hash01(int(math.floor(xf)) % cols, row, seed)
                if mortar:
                    h = 0.18 + 0.08 * fine
                    col = int(122 + 24 * noise)
                    cr[i] = cg[i] = cb[i] = col
                    rg = 0.9
                else:
                    h = 0.62 + 0.22 * noise + 0.12 * fine
                    cr[i] = int(125 + 58 * bh + 20 * noise)
                    cg[i] = int(48 + 25 * bh + 15 * noise)
                    cb[i] = int(36 + 20 * bh + 12 * noise)
                    rg = 0.78 + 0.15 * fine
                met = 0.02
            elif style == 'metal':
                brushed = 0.5 + 0.5 * math.sin(v * tau * 28 + noise * 7.0)
                h = 0.35 + 0.35 * brushed + 0.3 * noise
                if warm_metal:
                    br, bg, bb = 205, 158, 74
                else:
                    br, bg, bb = 150, 160, 174
                f = 0.68 + 0.32 * brushed + 0.18 * (fine - 0.5)
                cr[i] = int(max(0, min(255, br * f)))
                cg[i] = int(max(0, min(255, bg * f)))
                cb[i] = int(max(0, min(255, bb * f)))
                met = 0.88 + 0.12 * noise
                rg = 0.22 + 0.28 * fine
            elif style == 'grass':
                h = 0.2 + 0.7 * noise + 0.1 * fine
                cr[i] = int(36 + 42 * fine + 18 * noise)
                cg[i] = int(92 + 76 * noise + 24 * fine)
                cb[i] = int(28 + 38 * fine + 12 * noise)
                met = 0.0
                rg = 0.82 + 0.13 * fine
            elif style == 'sand':
                ripple = 0.5 + 0.5 * math.sin((u * 6.0 + v * 2.0 + noise * 0.6) * tau)
                h = 0.35 + 0.4 * noise + 0.25 * ripple
                cr[i] = int(188 + 42 * noise + 12 * fine)
                cg[i] = int(158 + 42 * ripple + 12 * noise)
                cb[i] = int(102 + 30 * noise + 10 * fine)
                met = 0.0
                rg = 0.86 + 0.1 * fine
            elif style == 'marble':
                vein = 0.5 + 0.5 * math.sin((u * 3.0 + v * 2.0 + noise * 1.8) * tau)
                vein = min(1.0, abs(vein - 0.5) * 4.0)
                h = 0.45 + 0.3 * noise + 0.25 * vein
                base = 190 + 42 * noise
                cr[i] = int(base + 8 * vein)
                cg[i] = int(base + 5 * vein)
                cb[i] = int(base + 10 * vein)
                cr[i] = int(cr[i] * (0.78 + 0.22 * vein))
                cg[i] = int(cg[i] * (0.78 + 0.22 * vein))
                cb[i] = int(cb[i] * (0.78 + 0.22 * vein))
                met = 0.03
                rg = 0.22 + 0.2 * noise
            elif style == 'lava':
                split = abs(math.sin((u * 3.0 + v * 2.0 + noise * 1.4) * tau))
                hot = max(0.0, 1.0 - split * 3.2) ** 2
                h = 0.25 + 0.55 * noise + 0.2 * hot
                cr[i] = int(34 + 24 * noise + 221 * hot)
                cg[i] = int(26 + 18 * noise + 104 * hot)
                cb[i] = int(22 + 14 * noise + 18 * hot)
                met = 0.04
                rg = 0.72 + 0.18 * fine - 0.15 * hot
            elif style == 'ice':
                crack = min(1.0, abs(math.sin((u * 4.0 + v * 3.0 + noise * 1.5) * tau)) * 2.5)
                h = 0.4 + 0.35 * noise + 0.25 * crack
                cr[i] = int(150 + 60 * crack + 25 * noise)
                cg[i] = int(190 + 45 * crack + 25 * noise)
                cb[i] = int(215 + 32 * crack + 18 * noise)
                met = 0.06
                rg = 0.12 + 0.16 * noise
            elif style == 'fabric':
                weave = 0.5 + 0.5 * math.sin(u * tau * 16) * math.sin(v * tau * 16)
                h = 0.3 + 0.45 * weave + 0.25 * noise
                base = _mat_hsv(hue, 0.38, 0.62 + 0.16 * weave)
                cr[i], cg[i], cb[i] = base
                met = 0.0
                rg = 0.84 + 0.12 * fine
            elif style == 'stone':
                crack = min(1.0, abs(math.sin((u * 2.0 + v * 3.0 + noise * 2.0) * tau)) * 3.5)
                h = 0.25 + 0.55 * noise + 0.2 * crack
                base = int(92 + 68 * noise + 22 * fine)
                cr[i] = int(base + 6 * crack)
                cg[i] = int(base + 4 * crack)
                cb[i] = int(base + 2 * crack)
                met = 0.02
                rg = 0.76 + 0.16 * fine
            else:
                h = noise
                base = _mat_hsv(hue + 0.08 * (noise - 0.5), 0.45, 0.42 + 0.38 * noise + 0.15 * fine)
                cr[i], cg[i], cb[i] = base
                met = 0.08 + 0.08 * fine
                rg = 0.55 + 0.28 * noise
            height[i] = max(0.0, min(1.0, h))
            metal[i] = int(max(0, min(255, round(met * 255))))
            rough[i] = int(max(0, min(255, round(rg * 255))))
    nr = [0] * total
    ng = [0] * total
    nb = [0] * total
    for y in range(n):
        ym = ((y - 1) % n) * n
        yp = ((y + 1) % n) * n
        row = y * n
        for x in range(n):
            xm = (x - 1) % n
            xp = (x + 1) % n
            dx = height[row + xp] - height[row + xm]
            dy = height[yp + x] - height[ym + x]
            nx = -dx * 5.0
            ny = -dy * 5.0
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nr[row + x] = int(max(0, min(255, round((nx * inv * 0.5 + 0.5) * 255))))
            ng[row + x] = int(max(0, min(255, round((ny * inv * 0.5 + 0.5) * 255))))
            nb[row + x] = int(max(0, min(255, round((nz * inv * 0.5 + 0.5) * 255))))
    return {
        'color': _mat_png(n, cr, cg, cb),
        'normal': _mat_png(n, nr, ng, nb),
        'metalness': _mat_png(n, metal, metal, metal),
        'roughness': _mat_png(n, rough, rough, rough),
    }


@flask_app.route('/api/material/local', methods=['POST'])
def api_material_local():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    prompt = _mat_prompt(data.get('prompt'))
    if prompt is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang('Введите промпт (до 1000 символов)', 'Enter a prompt (up to 1000 characters)'),
            }
        ), 400
    raw_seed = data.get('seed')
    seed_text = '' if raw_seed is None else str(raw_seed)[:120]
    try:
        blobs = _mat_local_maps(prompt, seed_text)
    except Exception as e:
        return jsonify({'ok': False, 'error': f'Local generator failed: {e}'}), 500
    token = _mat_secrets.token_hex(8)
    folder = _mat_cache_dir() / token
    try:
        folder.mkdir(parents=True, exist_ok=True)
        for kind in _MAT_KINDS:
            (folder / (kind + '.png')).write_bytes(blobs[kind])
    except OSError as e:
        return jsonify({'ok': False, 'error': f'Material cache is not writable: {e}'}), 500
    maps = {k: f'localmat:{token}:{k}' for k in _MAT_KINDS}
    previews = {k: f'/api/material/map-file/{token}/{k}.png' for k in _MAT_KINDS}
    return jsonify({'ok': True, 'token': token, 'local': True, 'maps': maps, 'previews': previews})


@flask_app.route('/api/material/map-file/<token>/<kind>.png')
def api_material_map_file(token, kind):
    if not _MAT_LOCAL_TOKEN_RE.match(token or '') or kind not in _MAT_KINDS:
        return Response('not found', status=404)
    path = _mat_cache_dir() / token / (kind + '.png')
    try:
        raw = path.read_bytes()
    except OSError:
        return Response('not found', status=404)
    resp = Response(raw, mimetype='image/png')
    resp.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    return resp


# --- applying a MaterialVariant to a selected Part ---


def _mat_parse_map_value(raw, kind):
    """Normalizes one map property. Empty -> '', numeric id -> rbxassetid://N,
    localmat:<16 hex>:<kind> stays as-is. Returns None on an invalid value."""
    if raw is None:
        return ''
    if not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s:
        return ''
    if len(s) > 300:
        return None
    m = _MAT_LOCAL_VALUE_RE.match(s)
    if m:
        return s if m.group(2) == kind else None
    m = _re.fullmatch(r'rbxassetid://(\d{1,30})', s)
    if m:
        return 'rbxassetid://' + m.group(1)
    if _re.fullmatch(r'\d{1,30}', s):
        return 'rbxassetid://' + s
    return None


@flask_app.route('/api/material/apply', methods=['POST'])
def api_material_apply():
    """Creates/updates a MaterialVariant under MaterialService and assigns it to a Part.
    Runs under the collab lock and pushes a manual history operation with undo/redo actions."""
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    ref = _mat_int(data.get('ref'))
    base_material = _mat_int(data.get('baseMaterial', 256))
    studs = _mat_float(data.get('studsPerTile', 10.0))
    name_raw = data.get('name', 'GeneratedMaterial')
    if isinstance(name_raw, bool) or not isinstance(name_raw, str):
        return jsonify(
            {'ok': False, 'error': _alang('Имя материала должно быть строкой', 'The material name must be a string')}
        ), 400
    name = name_raw.strip() or 'GeneratedMaterial'
    name = name[:100]
    if base_material is None or base_material not in _MAT_BASE_VALUES:
        return jsonify({'ok': False, 'error': _alang('Неизвестный BaseMaterial', 'Unknown BaseMaterial')}), 400
    if studs is None or not (0.1 <= studs <= 1000.0):
        return jsonify(
            {
                'ok': False,
                'error': _alang('StudsPerTile должен быть от 0.1 до 1000', 'StudsPerTile must be from 0.1 to 1000'),
            }
        ), 400
    maps_in = data.get('maps')
    maps_in = maps_in if isinstance(maps_in, dict) else {}
    maps = {}
    for kind, prop in _MAT_MAP_PROPS:
        if kind in maps_in:
            raw = maps_in[kind]
        elif prop in maps_in:
            raw = maps_in[prop]
        elif kind + 'Map' in maps_in:
            raw = maps_in[kind + 'Map']
        elif prop in data:
            raw = data[prop]
        elif kind in data:
            raw = data[kind]
        else:
            raw = ''
        val = _mat_parse_map_value(raw, kind)
        if val is None:
            return jsonify(
                {'ok': False, 'error': _alang(f'Некорректная карта: {kind}', f'Invalid map value: {kind}')}
            ), 400
        maps[kind] = val

    with _collab_cond:
        parsed = state['parsed']
        if not parsed:
            return jsonify({'ok': False, 'error': _alang('Сцена не открыта', 'No scene is open')}), 400
        r2c = parsed['referent_to_class']
        pmap = parsed['parent_map']
        allp = parsed['props']
        if ref is None or r2c.get(ref) not in PART_CLASSES:
            return jsonify({'ok': False, 'error': _alang('Выберите Part в сцене', 'Select a Part in the scene')}), 400

        collab_on = bool(_collab['on'] or _cg['on'])
        part_old = _collab_snapshot_props(parsed, ref, ['MaterialVariantSerialized', 'Material']) if collab_on else None

        service_ref = None
        for r in sorted(r2c):
            if r2c[r] == 'MaterialService' and pmap.get(r, -1) == -1:
                service_ref = r
                break
        if service_ref is None:
            for r in sorted(r2c):
                if r2c[r] == 'MaterialService':
                    service_ref = r
                    break
        new_service = service_ref is None

        variant_ref = None
        if not new_service:
            for r in sorted(r2c):
                if (
                    r2c.get(r) == 'MaterialVariant'
                    and pmap.get(r) == service_ref
                    and str(allp.get(r, {}).get('Name', '')) == name
                ):
                    variant_ref = r
                    break
        new_variant = variant_ref is None

        names_snapshot = None
        old_variant = None
        if not new_variant and collab_on:
            existing = allp.get(variant_ref, {})
            names_snapshot = sorted(set(existing) | set(_MAT_VARIANT_TYPES))
            old_variant = _collab_snapshot_props(parsed, variant_ref, names_snapshot)

        used = set(r2c) | set(pmap) | set(allp)
        next_ref = (max(used) + 1) if used else 1
        if new_service:
            service_ref = next_ref
            next_ref += 1
            r2c[service_ref] = 'MaterialService'
            pmap[service_ref] = -1
            allp[service_ref] = {'Name': 'MaterialService'}
            sr = parsed.get('service_refs')
            if not isinstance(sr, set):
                sr = set(sr or ())
                parsed['service_refs'] = sr
            sr.add(service_ref)
        if new_variant:
            variant_ref = next_ref
            r2c[variant_ref] = 'MaterialVariant'
            pmap[variant_ref] = service_ref

        existing = allp.get(variant_ref, {}) if not new_variant else {}
        uniq = existing.get('UniqueId')
        if not isinstance(uniq, dict):
            uniq = {'index': variant_ref, 'time': int(time.time()), 'random': _mat_secrets.randbits(64)}
        hist = existing.get('HistoryId')
        if not isinstance(hist, dict):
            hist = {'index': variant_ref, 'time': int(time.time()), 'random': _mat_secrets.randbits(64)}
        full = {
            'Name': name,
            'BaseMaterial': base_material,
            'StudsPerTile': float(studs),
            'ColorMap': maps['color'],
            'NormalMap': maps['normal'],
            'MetalnessMap': maps['metalness'],
            'RoughnessMap': maps['roughness'],
            'AlphaMode': 3,
            'MaterialPattern': 0,
            'EmissiveStrength': 1.0,
            'EmissiveTint': {'r': 1.0, 'g': 1.0, 'b': 1.0},
            'EmissiveMaskContent': '',
            'CustomPhysicalProperties': None,
            'Transparency': 0.0,
            'TexturePack': '',
            'AttributesSerialize': '',
            'Capabilities': 0,
            'DefinesCapabilities': False,
            'SourceAssetId': -1,
            'Tags': 0,
            'HistoryId': _copy.deepcopy(hist),
            'UniqueId': _copy.deepcopy(uniq),
        }
        mv_props = dict(existing)
        mv_props.update(full)
        allp[variant_ref] = mv_props

        pt = parsed.get('prop_types')
        if not isinstance(pt, dict):
            pt = {}
            parsed['prop_types'] = pt
        for prop_name, type_id in _MAT_VARIANT_TYPES.items():
            pt[('MaterialVariant', prop_name)] = type_id

        part_cls = r2c[ref]
        part_props = allp.setdefault(ref, {})
        part_props['MaterialVariantSerialized'] = name
        part_props['Material'] = base_material
        pt[(part_cls, 'Material')] = 0x12
        pt[(part_cls, 'MaterialVariantSerialized')] = 0x01

        parsed['_modified'] = True
        bump_scene_version()

        if collab_on:
            try:
                undo = [('props', ref, part_old)]
                if new_variant:
                    undo.append(('rm', variant_ref))
                else:
                    undo.append(('props', variant_ref, old_variant))
                if new_service:
                    undo.append(('rm', service_ref))

                redo = []
                if new_service:
                    redo.append(('put', service_ref, 'MaterialService', -1, {'Name': 'MaterialService'}))
                if new_variant:
                    redo.append(('put', variant_ref, 'MaterialVariant', service_ref, _copy.deepcopy(mv_props)))
                else:
                    redo.append(('props', variant_ref, _collab_snapshot_props(parsed, variant_ref, names_snapshot)))
                redo.append(
                    ('props', ref, _collab_snapshot_props(parsed, ref, ['MaterialVariantSerialized', 'Material']))
                )
                cls, nm = _collab_obj(parsed, ref)
                _collab_push('set', ref, nm, cls, prop='Material', undo=undo, redo=redo, coalesce=False)
            except Exception:
                traceback.print_exc()

    return jsonify(
        {
            'ok': True,
            'ref': ref,
            'name': name,
            'baseMaterial': base_material,
            'studsPerTile': float(studs),
            'maps': maps,
            'service': {'ref': service_ref, 'created': new_service},
            'materialVariant': {'ref': variant_ref, 'created': new_variant},
        }
    )


@flask_app.route('/material.js')
def material_js():
    try:
        with open('material.js', 'r', encoding='utf-8') as f:
            src = f.read()
    except OSError:
        src = '/* material.js not found */'
    return _no_cache(Response(src, mimetype='application/javascript'))


