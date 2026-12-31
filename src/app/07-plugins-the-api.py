# ============ Plugins (the /api/plugins/* block, the browser side is plugins.js) ============
# A plugin is a file in <data dir>/plugins: .lua/.luau (a single Script) or .rbxm (a tree of Script/LocalScript/
# ModuleScript, as Studio plugins are distributed). The scripts are run IN THE BROWSER (fengari, edit mode, with the
# `plugin` API); the server only stores the files, remembers which ones are enabled, extracts the scripts from an
# .rbxm and gives plugins a light snapshot of the scene. Changes to the scene go through the ordinary /api/instance.
PLUGIN_EXTS = ('.lua', '.luau', '.rbxm')
PLUGIN_MAX_BYTES = 8 * 1024 * 1024
PLUGIN_MAX_ITEMS = 60000
PLUGIN_MAX_PROPS_BYTES = 8 * 1024 * 1024
_PLUGIN_NAME_RE = _re.compile(r'^[^\\/:*?"<>|\x00-\x1f]{1,100}$')
_SCRIPT_CLASSES_PLUGIN = ('Script', 'LocalScript', 'ModuleScript')
_plugin_source_cache = None


def _plugins_dir():
    return Path(os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent)) / 'plugins'


def _plugin_valid_id(pid):
    return (
        isinstance(pid, str)
        and bool(_PLUGIN_NAME_RE.match(pid))
        and not pid.startswith('.')
        and pid.lower().endswith(PLUGIN_EXTS)
    )


def _plugin_path(pid):
    """Path of a plugin file inside the plugins folder, or None for an invalid name (no path tricks)."""
    if not _plugin_valid_id(pid):
        return None
    base = _plugins_dir().resolve()
    p = (base / pid).resolve()
    return p if p.parent == base else None


def _plugins_state():
    try:
        d = json.loads((_plugins_dir() / 'plugins.json').read_text(encoding='utf-8'))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _plugins_state_save(d):
    folder = _plugins_dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / 'plugins.json.tmp'
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding='utf-8')
    os.replace(str(tmp), str(folder / 'plugins.json'))


def _plugin_entry(p, st):
    return {
        'id': p.name,
        'name': p.stem,
        'kind': 'rbxm' if p.suffix.lower() == '.rbxm' else 'lua',
        'size': p.stat().st_size,
        'enabled': bool(st.get(p.name, True)),
    }


def _plugin_string_size(s):
    if s.isascii() and s.isprintable() and '"' not in s and '\\' not in s:
        return len(s) + 2
    return len(json.encoder.encode_basestring_ascii(s))


def _plugin_value(v):
    """Sanitize a parser value and count its JSON budget in the same pass."""
    if isinstance(v, float):
        v = 0.0 if math.isnan(v) else max(-3.4e38, min(3.4e38, v))
        return v, len(repr(v))
    if v is None or isinstance(v, bool):
        return v, 5 if v is False else 4
    if isinstance(v, int):
        return v, len(str(v))
    if isinstance(v, str):
        return v, _plugin_string_size(v)
    if isinstance(v, dict):
        return _plugin_json_props(v, nested=True)
    if isinstance(v, (list, tuple)):
        values, size = [], 0
        for item in v:
            value, length = _plugin_value(item)
            values.append(value)
            size += length + 2
        return values, size or 2
    raise TypeError('Not a JSON property')


def _plugin_json_props(pp, nested=False):
    """Preserve the limits previously measured with len(json.dumps(...))."""
    out, size = {}, 0
    for key, value in pp.items():
        if not nested and (
            not isinstance(key, str) or key in ('Name', 'Source', 'AttributesSerialize', 'Tags', 'SourceAssetId')
        ):
            continue
        try:
            value, length = _plugin_value(value)
        except TypeError:
            if nested:
                raise
            value, length = _plugin_value(serialize_prop(value))
        if not nested and length > 2000:
            continue
        out[key] = value
        # With default separators each entry adds ": " and ", ". Braces replace the last comma and space.
        size += _plugin_string_size(key) + length + 4
    return out, size or 2


def _plugin_items(path):
    """The instances of a plugin file: ([{ref, cls, name, parent, source?|props?}], main, mains, truncated).
    Like Studio, every Script that is not inside another script runs (mains); main is the first of them."""
    if path.suffix.lower() in ('.lua', '.luau'):
        src = path.read_text(encoding='utf-8', errors='replace')
        return [{'ref': 1, 'cls': 'Script', 'name': path.stem, 'parent': -1, 'source': src}], 1, [1], False
    other = parse_rbxl(str(path))
    r2c, pmap, props = other['referent_to_class'], other['parent_map'], other['props']
    items, truncated, props_bytes = [], False, 0
    for r in sorted(r2c):
        if len(items) >= PLUGIN_MAX_ITEMS:
            truncated = True
            break
        cls = r2c[r]
        pp = props.get(r, {})
        name = pp.get('Name', cls)
        it = {
            'ref': r,
            'cls': cls,
            'name': name if isinstance(name, str) else str(serialize_prop(name)),
            'parent': pmap.get(r, -1),
        }
        if cls in _SCRIPT_CLASSES_PLUGIN:
            source = pp.get('Source', '')
            it['source'] = source if isinstance(source, str) else str(serialize_prop(source))
        elif props_bytes < PLUGIN_MAX_PROPS_BYTES:
            jp, size = _plugin_json_props(pp)
            if jp:
                it['props'] = jp
                props_bytes += size
        items.append(it)
    by_ref = {it['ref']: it for it in items}

    def in_script(it):
        p, g = it['parent'], 0
        while p in by_ref and g < 200:
            if by_ref[p]['cls'] in _SCRIPT_CLASSES_PLUGIN:
                return True
            p, g = by_ref[p]['parent'], g + 1
        return False

    tops = [it for it in items if it['cls'] == 'Script' and not in_script(it)]
    if not tops:
        tops = [it for it in items if it['cls'] == 'LocalScript' and not in_script(it)]
    mains = [it['ref'] for it in tops]
    return items, (mains[0] if mains else None), mains, truncated


@flask_app.route('/plugins.js')
def plugins_js():
    try:
        with open('plugins.js', 'r', encoding='utf-8') as f:
            src = f.read()
    except OSError:
        src = '/* plugins.js not found */'
    return _no_cache(Response(src, mimetype='application/javascript'))


@flask_app.route('/api/plugins')
def api_plugins_list():
    folder = _plugins_dir()
    st = _plugins_state()
    out = []
    if folder.is_dir():
        for p in sorted(folder.iterdir(), key=lambda x: x.name.lower()):
            if p.is_file() and _plugin_valid_id(p.name):
                out.append(_plugin_entry(p, st))
    return jsonify({'ok': True, 'plugins': out})


def _plugin_source_response(p, parsed, raw=None):
    """Keep only the most recent bounded model response, never a live plugin state."""
    global _plugin_source_cache
    items, main, mains, truncated = parsed
    response = jsonify(
        {'ok': True, 'id': p.name, 'name': p.stem, 'main': main, 'mains': mains, 'truncated': truncated, 'items': items}
    )
    if raw is not None and response.content_length <= PLUGIN_MAX_PROPS_BYTES:
        _plugin_source_cache = (p, raw, response.get_data())
    return response


def _plugin_store(name, raw):
    """Validates and saves a plugin file (the same name replaces the plugin = an update). Returns a Flask response."""
    p = _plugin_path(name)
    if p is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang('Нужен файл .lua, .luau или .rbxm', 'A .lua, .luau or .rbxm file is required'),
            }
        ), 400
    if not raw or len(raw) > PLUGIN_MAX_BYTES:
        return jsonify(
            {'ok': False, 'error': _alang('Файл пустой или больше 8 МБ', 'The file is empty or larger than 8 MB')}
        ), 400
    folder = _plugins_dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        # Concurrent uploads must not mix one file's bytes with another file's cached scripts.
        with _ctmp.NamedTemporaryFile(dir=folder, prefix='.upload', suffix=p.suffix, delete=False) as f:
            tmp = Path(f.name)
            f.write(raw)
        parsed = _plugin_items(tmp)  # also validates that an .rbxm parses
        if parsed[1] is None:
            return jsonify(
                {'ok': False, 'error': _alang('В файле нет Script/LocalScript', 'The file has no Script/LocalScript')}
            ), 400
        if p.suffix.lower() == '.rbxm':
            _plugin_source_response(p, parsed, raw)
        os.replace(str(tmp), str(p))
    except Exception as e:
        return jsonify(
            {'ok': False, 'error': _alang('Не удалось прочитать плагин: ', 'Could not read the plugin: ') + str(e)}
        ), 400
    finally:
        try:
            if tmp is not None and tmp.exists():
                tmp.unlink()
        except OSError:
            pass
    st = _plugins_state()
    st.setdefault(p.name, True)
    _plugins_state_save(st)
    return jsonify({'ok': True, 'plugin': _plugin_entry(p, st)})


def _plugin_name_with_ext(name, raw):
    """A file from a picker may come without an extension: a binary model is an .rbxm, anything else is Lua."""
    name = os.path.basename(str(name or '').replace('\\', '/')).strip() or 'plugin'
    if not name.lower().endswith(PLUGIN_EXTS):
        name += '.rbxm' if raw[:8] == b'<roblox!' else '.lua'
    return name


@flask_app.route('/api/plugins/upload', methods=['POST'])
def api_plugins_upload():
    """Body: {name: 'My.lua', data: <base64>}. The same name replaces the plugin (an update)."""
    d = request.json or {}
    try:
        raw = base64.b64decode(d.get('data') or '', validate=False)
    except Exception:
        return jsonify({'ok': False, 'error': _alang('Файл не прочитан', 'Could not read the file')}), 400
    return _plugin_store(os.path.basename(str(d.get('name') or '').replace('\\', '/')), raw)


@flask_app.route('/api/plugins/import_path', methods=['POST'])
def api_plugins_import_path():
    """Android: the native picker copies the chosen file into the app folder as imported_<ts>.rbxl (the extension is
    lost, the real name comes separately). Body: {path, name}. Only those picker copies may be read here."""
    d = request.json or {}
    path = str(d.get('path') or '')
    if not _re.match(r'^imported_\d+\.rbxl$', os.path.basename(path)) or not os.path.isfile(path):
        return jsonify({'ok': False, 'error': _alang('Файл не найден', 'File not found')}), 400
    try:
        with open(path, 'rb') as f:
            raw = f.read(PLUGIN_MAX_BYTES + 1)
    except OSError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400
    try:
        os.unlink(path)  # a temporary copy, not needed any more
    except OSError:
        pass
    return _plugin_store(_plugin_name_with_ext(d.get('name'), raw), raw)


@flask_app.route('/api/plugins/install_asset', methods=['POST'])
def api_plugins_install_asset():
    """Installs a plugin from the Creator Store (Toolbox, category Plugin). Body: {assetId, name}.
    The download is the same as for Toolbox models (Open Cloud key first, then the account session)."""
    d = request.get_json(silent=True) or {}
    asset_id = str(d.get('assetId', '')).strip()
    if not asset_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('ID ассета должен быть числом', 'Asset ID must be a number')}), 400
    raw, errors = None, []
    for label, fn in (('key', _rbx_get_bytes_opencloud), ('cookie', _rbx_get_place_bytes_cookie)):
        try:
            got = fn(asset_id)
        except _urlerr.HTTPError as e:
            errors.append(f'{label}: HTTP {e.code}')
            continue
        except Exception as e:
            errors.append(f'{label}: {e}')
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
        return jsonify(
            {
                'ok': False,
                'error': _alang('Не удалось скачать ассет — ', 'Could not download the asset — ') + '; '.join(errors),
            }
        ), 502
    if raw[:8] != b'<roblox!':
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Это не бинарная модель .rbxm (XML-формат не поддерживается)',
                    'This is not a binary .rbxm model (the XML format is not supported)',
                ),
            }
        ), 400
    title = _re.sub(r'[\\/:*?"<>|\x00-\x1f]', '', str(d.get('name') or '')).strip().lstrip('.')[:80] or 'Plugin'
    return _plugin_store(f'{title} ({asset_id}).rbxm', raw)


@flask_app.route('/api/plugins/<path:pid>/enabled', methods=['POST'])
def api_plugins_enabled(pid):
    p = _plugin_path(pid)
    if p is None or not p.is_file():
        return jsonify({'ok': False, 'error': _alang('Плагин не найден', 'Plugin not found')}), 404
    st = _plugins_state()
    st[p.name] = bool((request.json or {}).get('enabled'))
    _plugins_state_save(st)
    return jsonify({'ok': True, 'plugin': _plugin_entry(p, st)})


@flask_app.route('/api/plugins/<path:pid>/source')
def api_plugins_source(pid):
    p = _plugin_path(pid)
    if p is None or not p.is_file():
        return jsonify({'ok': False, 'error': _alang('Плагин не найден', 'Plugin not found')}), 404
    try:
        # Compare actual bytes: replacing an installed plugin can preserve both size and mtime.
        raw = p.read_bytes() if p.suffix.lower() == '.rbxm' and p.stat().st_size <= PLUGIN_MAX_BYTES else None
        cached = _plugin_source_cache
        if raw is not None and cached and cached[:2] == (p, raw):
            return Response(cached[2], mimetype='application/json')
        parsed = _plugin_items(p)
        if raw is not None and p.read_bytes() != raw:
            raw = None
        return _plugin_source_response(p, parsed, raw)
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 400


@flask_app.route('/api/plugins/<path:pid>/export', methods=['POST'])
def api_plugins_export(pid):
    """Export a plugin file. {inline: true} -> the bytes as base64 (the browser saves/shares them); otherwise the path of the
    file in the app folder, for the native «Save as» window of the Android app (it only copies the file)."""
    p = _plugin_path(pid)
    if p is None or not p.is_file():
        return jsonify({'ok': False, 'error': _alang('Плагин не найден', 'Plugin not found')}), 404
    if (request.get_json(silent=True) or {}).get('inline'):
        return jsonify({'ok': True, 'name': p.name, 'b64': base64.b64encode(p.read_bytes()).decode('ascii')})
    return jsonify({'ok': True, 'name': p.name, 'path': str(p)})


@flask_app.route('/api/plugins/<path:pid>', methods=['DELETE'])
def api_plugins_delete(pid):
    global _plugin_source_cache
    p = _plugin_path(pid)
    if p is None or not p.is_file():
        return jsonify({'ok': False, 'error': _alang('Плагин не найден', 'Plugin not found')}), 404
    p.unlink()
    _plugin_source_cache = None
    st = _plugins_state()
    if st.pop(p.name, None) is not None:
        _plugins_state_save(st)
    return jsonify({'ok': True})


@flask_app.route('/api/plugins_animation/<int:asset_id>', methods=['POST'])
def api_plugin_animation(asset_id):
    """Read an animation through the existing asset proxy without running downloaded scripts."""
    if not 0 < asset_id <= 9007199254740991:
        return jsonify(ok=False, error=_alang('Неверный ID', 'Invalid ID')), 400
    with flask_app.test_request_context('/api/asset-proxy?id=' + str(asset_id)):
        response = api_asset_proxy()
        raw = response.get_data() if response.status_code == 200 else b''
    if not raw.startswith(b'<roblox!') or len(raw) > PLUGIN_MAX_BYTES:
        return jsonify(ok=False, error=_alang('Анимация недоступна', 'Animation unavailable')), 404
    try:
        with _ctmp.TemporaryDirectory() as temp:
            path = Path(temp) / 'animation.rbxm'
            path.write_bytes(raw)
            items, _, _, truncated = _plugin_items(path)
    except Exception:
        return jsonify(ok=False, error=_alang('Ошибка чтения анимации', 'Could not read animation')), 400
    allowed = {
        'KeyframeSequence',
        'Keyframe',
        'KeyframeMarker',
        'Pose',
        'NumberPose',
        'Animation',
        'Folder',
        'Model',
        'StringValue',
        'BoolValue',
        'IntValue',
        'NumberValue',
    }
    classes = {item['cls'] for item in items}
    if truncated or not classes <= allowed or not classes.intersection({'KeyframeSequence', 'Animation'}):
        return jsonify(ok=False, error=_alang('Ожидалась анимация', 'Expected an animation')), 400
    return jsonify(ok=True, items=items)


# Type inference alone would save these as integers and break links on export.
def _plugin_prop_type(parsed, cls, key):
    if key in ('PrimaryPart', 'Part0', 'Part1', 'Attachment0', 'Attachment1', 'CameraSubject', 'Adornee') or (
        cls == 'ObjectValue' and key == 'Value'
    ):
        tid = 0x13
    elif key in ('RigType', 'DisplayDistanceType', 'EasingStyle', 'EasingDirection', 'Material', 'Shape') or (
        cls == 'KeyframeSequence' and key == 'Priority'
    ):
        tid = 0x12
    elif (cls, key) in (
        ('Keyframe', 'Time'),
        ('Pose', 'Weight'),
        ('NumberPose', 'Weight'),
        ('NumberPose', 'Value'),
        ('Humanoid', 'HipHeight'),
    ):
        tid = 0x04
    elif cls == 'NumberValue' and key == 'Value':
        tid = 0x05
    else:
        return
    parsed.setdefault('prop_types', {}).setdefault((cls, key), tid)


@flask_app.route('/api/plugins_scene', methods=['POST'])
@_collab_track('import')
def api_plugin_insert():
    """Insert a plugin subtree in parent-first order. Resolve sibling references before publishing it."""
    parsed = state['parsed']
    data = request.get_json(silent=True)
    if not parsed or not isinstance(data, dict):
        return jsonify(ok=False), 400
    items, parent = data.get('items'), data.get('parent')
    classes = parsed['referent_to_class']
    if (
        type(parent) is not int
        or (parent != -1 and parent not in classes)
        or not isinstance(items, list)
        or not 1 <= len(items) <= PLUGIN_MAX_ITEMS
    ):
        return jsonify(ok=False), 400
    first = max(classes, default=0) + 1
    refs, new_classes, parents, props = {}, {}, {}, {}
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            return jsonify(ok=False), 400
        old, cls, pp = item.get('ref'), item.get('cls'), item.get('props')
        if (
            type(old) is not int
            or old >= -1
            or old in refs
            or not isinstance(cls, str)
            or not cls
            or not isinstance(pp, dict)
            or not isinstance(pp.get('Name'), str)
            or (i and (type(item.get('parent')) is not int or item['parent'] not in refs))
        ):
            return jsonify(ok=False), 400
        ref = first + i
        parents[ref] = refs[item['parent']] if i else parent
        refs[old], new_classes[ref], props[ref] = ref, cls, pp
    for ref, pp in props.items():
        if new_classes[ref] in PART_CLASSES:
            try:
                _part_set_pose(pp, *_part_pose(pp))
            except (TypeError, ValueError, IndexError, KeyError, OverflowError):
                return jsonify(ok=False), 400
            if isinstance(pp.get('Size'), dict) and 'size' not in pp:
                _part_set_size(pp, _part_size(pp))
        for key, value in pp.items():
            if isinstance(value, dict) and '$ref' in value:
                target = value['$ref']
                if type(target) is not int:
                    return jsonify(ok=False), 400
                pp[key] = refs.get(target, target if target in classes else -1)
    for ref, pp in props.items():
        for key in pp:
            _plugin_prop_type(parsed, new_classes[ref], key)
    classes.update(new_classes)
    parsed['parent_map'].update(parents)
    parsed['props'].update(props)
    parsed['_modified'] = True
    bump_scene_version()
    return jsonify(ok=True, count=len(items), first=first)


@flask_app.route('/api/plugins_scene')
def api_plugins_scene():
    """A light snapshot of the hierarchy for plugins: [[ref, class, name, parent], ...] + the scene version.
    Every change to the scene bumps the version, so a plugin re-reads the snapshot only when it is stale."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Карта не открыта', 'No place is open')}), 400
    pm, pr = parsed['parent_map'], parsed['props']
    items = [
        [ref, cls, str(serialize_prop(pr.get(ref, {}).get('Name', cls))), pm.get(ref, -1)]
        for ref, cls in parsed['referent_to_class'].items()
    ]
    return jsonify({'ok': True, 'v': [id(parsed), _scene_version['v']], 'items': items})


@flask_app.route('/api/plugins_scene_version')
def api_plugins_scene_version():
    parsed = state['parsed']
    return jsonify({'ok': True, 'v': [id(parsed), _scene_version['v']] if parsed else None})


# The asset bytes cache — pictures/sounds in the game (SongIcon.Image, the song
# audio tracks) were loaded from this endpoint again EVERY time, including
# after the app itself was restarted: _ASSET_PROXY_CACHE was only
# in-memory and was reset on every process start — i.e. every
# new launch of the app again honestly went to Roblox over the network for the same
# pictures/tracks it had downloaded a minute ago in the previous
# launch. Now there is also a persistent disk cache under it (RSW_DATA_DIR/
# asset_cache — the same place where roblox_auth.json already lies), surviving a
# restart: the in-memory cache — for repeats WITHIN one launch
# (without even going to disk), the disk one — for repeats BETWEEN launches
# (without going to the network). We deliberately don't limit the disk size — it is
# essentially a local copy of what is already stored in the .rbxl itself
# as asset ids, not something growing uncontrollably with every new
# file; if it needs cleaning, it is just a folder that can be
# deleted by hand.
_ASSET_PROXY_CACHE = {}
_ASSET_PROXY_CACHE_MAX = 64


# --- Disk cache compression -------------------------------------------------
# Cache files come in three kinds (the kind is determined by name/signature, so nothing
# breaks if the folder holds a mix):
#   <name>        — raw bytes (the old format, before compression);
#   <name>.zst    — zstd (if the zstandard package is installed — it is already needed for .rbxl);
#   <name>.gz     — gzip (a fallback without zstandard).
# Reading understands all three, and also a raw file with a ready zstd/gzip
# stream inside (detected by signature), so caches already compressed by someone are picked up.
# Writing compresses only what really shrinks: JPEG/MP3/OGG/WEBP are already compressed, and
# a compressed copy is kept only with a gain of at least 10% — otherwise the raw file stays.
# Old uncompressed files are compressed by a background task (cache_compact), once per file.
import gzip as _cgzip
import threading as _cthreading

try:
    import zstandard as _czstd
except Exception:  # no package (for example, a trimmed build) — we work through gzip
    _czstd = None

_CACHE_ZSTD_MAGIC = b'\x28\xb5\x2f\xfd'
_CACHE_GZIP_MAGIC = b'\x1f\x8b'
_CACHE_CODEC_SUFFIXES = ('.zst', '.gz')
_CACHE_SKIP_COMPRESS_CT = {'image/jpeg', 'audio/mpeg', 'audio/ogg', 'image/webp', 'video/mp4'}
_CACHE_MIN_SIZE = 256  # smaller — no point
_CACHE_MIN_GAIN = 0.90  # the compressed copy must be ≤ 90% of the original
_CACHE_SKIP_INDEX = (
    'compact_skip.json'  # names that we have already tried and failed to compress (we don't retry on every launch)
)
_cache_compact_started = False
_cache_compact_lock = _cthreading.Lock()


def _cache_compress(raw):
    """-> (suffix, bytes): zstd if available, otherwise gzip."""
    if _czstd is not None:
        return '.zst', _czstd.ZstdCompressor(level=6).compress(raw)
    return '.gz', _cgzip.compress(raw, 6, mtime=0)


def _cache_decode(data):
    """Decompresses a zstd/gzip stream by signature. An exception if it can't be decompressed."""
    if data[:4] == _CACHE_ZSTD_MAGIC:
        if _czstd is None:
            raise RuntimeError(
                _alang(
                    'запись сжата zstd, а пакет zstandard не установлен',
                    'the entry is zstd-compressed, but the zstandard package is not installed',
                )
            )
        return _czstd.ZstdDecompressor().decompressobj().decompress(data)
    if data[:2] == _CACHE_GZIP_MAGIC:
        return _cgzip.decompress(data)
    raise ValueError(_alang('не сжатый поток', 'not a compressed stream'))


def _cache_read_file(f):
    """The bytes of a cache file with transparent decompression; None — can't read/decompress (= a cache miss)."""
    try:
        data = f.read_bytes()
    except OSError:
        return None
    coded = f.name.endswith(_CACHE_CODEC_SUFFIXES)
    if coded or data[:4] == _CACHE_ZSTD_MAGIC or data[:2] == _CACHE_GZIP_MAGIC:
        try:
            return _cache_decode(data)
        except Exception:
            # marked .zst/.gz but corrupted/undecompressable — a miss; a raw file that merely
            # looks like a stream by its first bytes is returned as is
            return None if coded else data
    return data


def _cache_find(base):
    """The cache file for <base> in any form (compressed is preferred — it is newer after compression) or None."""
    for sfx in _CACHE_CODEC_SUFFIXES + ('',):
        f = base.with_name(base.name + sfx)
        if f.is_file():
            return f
    return None


def _cache_store(base, raw, content_type):
    """Atomically writes <base>[.zst|.gz]. Returns the size of the written file or None on error."""
    data, suffix = raw, ''
    if content_type not in _CACHE_SKIP_COMPRESS_CT and len(raw) >= _CACHE_MIN_SIZE:
        try:
            sfx, comp = _cache_compress(raw)
            if len(comp) <= len(raw) * _CACHE_MIN_GAIN:
                data, suffix = comp, sfx
        except Exception:
            pass  # compression failed — we write as is
    target = base.with_name(base.name + suffix)
    tmp = target.with_name(target.name + '.tmp')
    try:
        tmp.write_bytes(data)
        os.replace(tmp, target)
        return len(data)
    except OSError:
        try:
            tmp.unlink()
        except OSError:
            pass
        return None


def _cache_name_ct(name):
    """'123__image_png.bin(.zst)' -> 'image/png'; for other files — application/octet-stream."""
    for sfx in _CACHE_CODEC_SUFFIXES:
        if name.endswith(sfx):
            name = name[: -len(sfx)]
    if name.endswith('.json'):
        return 'application/json'
    if '__' in name and name.endswith('.bin'):
        return name[:-4].split('__', 1)[1].replace('_', '/')
    return 'application/octet-stream'


def cache_stats():
    """Cache sizes: how many files/bytes raw and compressed (and how much they would take without compression — for compressed ones
    taking the decompressed content size from the zstd/gzip header is not cheap, so we show the actual one)."""
    d = _asset_cache_dir()
    st = {
        'codec': 'zstd' if _czstd is not None else 'gzip',
        'raw_files': 0,
        'raw_bytes': 0,
        'compressed_files': 0,
        'compressed_bytes': 0,
        'total_bytes': 0,
    }
    for f in d.iterdir():
        if not f.is_file() or f.name.endswith('.tmp') or f.name == _CACHE_SKIP_INDEX:
            continue
        n = f.stat().st_size
        if f.name.endswith(_CACHE_CODEC_SUFFIXES):
            st['compressed_files'] += 1
            st['compressed_bytes'] += n
        else:
            st['raw_files'] += 1
            st['raw_bytes'] += n
        st['total_bytes'] += n
    return st


def cache_compact():
    """Compresses old uncompressed cache files. Safe for parallel reading: the compressed copy is written first
    (atomically), then the raw original is deleted; the modification date is preserved (the avatar TTL is computed from it).
    -> {'compressed': N, 'saved_bytes': B, 'skipped': M}."""
    import json as _json

    d = _asset_cache_dir()
    idx_path = d / _CACHE_SKIP_INDEX
    try:
        skip = _json.loads(idx_path.read_text(encoding='utf-8'))
    except Exception:
        skip = {}
    done, saved, skipped, skip_changed = 0, 0, 0, False
    for f in list(d.iterdir()):
        name = f.name
        if (
            not f.is_file()
            or name == _CACHE_SKIP_INDEX
            or name.endswith('.tmp')
            or name.endswith(_CACHE_CODEC_SUFFIXES)
            or not (name.endswith('.bin') or name.endswith('.json'))
        ):
            continue
        try:
            stt = f.stat()
            if skip.get(name) == stt.st_size or _cache_name_ct(name) in _CACHE_SKIP_COMPRESS_CT:
                skipped += 1
                continue
            raw = f.read_bytes()
            if raw[:4] == _CACHE_ZSTD_MAGIC or raw[:2] == _CACHE_GZIP_MAGIC:
                # an «already compressed» file under the name .bin — we rename it to its real kind, recompressing nothing
                target = f.with_name(name + ('.zst' if raw[:4] == _CACHE_ZSTD_MAGIC else '.gz'))
                os.replace(f, target)
                done += 1
                continue
            if len(raw) < _CACHE_MIN_SIZE:
                skip[name] = stt.st_size
                skip_changed = True
                continue
            sfx, comp = _cache_compress(raw)
            if len(comp) > len(raw) * _CACHE_MIN_GAIN:
                skip[name] = stt.st_size
                skip_changed = True  # doesn't shrink — we don't try again
                skipped += 1
                continue
            target = f.with_name(name + sfx)
            tmp = target.with_name(target.name + '.tmp')
            tmp.write_bytes(comp)
            os.utime(tmp, (stt.st_atime, stt.st_mtime))
            os.replace(tmp, target)
            f.unlink()
            done += 1
            saved += len(raw) - len(comp)
        except Exception:
            continue  # one problematic file must not stop the others
    if skip_changed:
        try:
            idx_path.write_text(_json.dumps(skip), encoding='utf-8')
        except OSError:
            pass
    return {'compressed': done, 'saved_bytes': saved, 'skipped': skipped}


def _start_cache_compaction_once():
    """Once per launch: a background task compresses old cache files (disabled by RSW_CACHE_COMPACT=0)."""
    global _cache_compact_started
    with _cache_compact_lock:
        if _cache_compact_started or os.environ.get('RSW_CACHE_COMPACT') == '0':
            return
        _cache_compact_started = True

    def _run():
        import time as _t

        _t.sleep(10)  # we don't interfere with the app start and the first requests
        try:
            cache_compact()
        except Exception:
            pass

    _cthreading.Thread(target=_run, daemon=True, name='asset-cache-compact').start()


def _asset_cache_dir():
    data_dir = os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent)
    d = Path(data_dir) / 'asset_cache'
    d.mkdir(parents=True, exist_ok=True)
    _start_cache_compaction_once()
    return d


def _asset_cache_disk_get(asset_id):
    """Looks for an asset on disk — the file name encodes the content type, so as not to
    create a separate metadata file for every asset. Compressed entries
    (.zst/.gz) and raw ones are read the same way."""
    try:
        for f in _asset_cache_dir().glob(f'{asset_id}__*'):
            if f.name.endswith('.tmp'):
                continue
            data = _cache_read_file(f)
            if data is None:
                continue
            return _cache_name_ct(f.name), data
    except Exception:
        pass
    return None


def _asset_cache_disk_put(asset_id, content_type, raw_bytes):
    try:
        d = _asset_cache_dir()
        if any(not f.name.endswith('.tmp') for f in d.glob(f'{asset_id}__*')):
            return  # already exists (in any form)
        safe_ct = content_type.replace('/', '_')
        _cache_store(d / f'{asset_id}__{safe_ct}.bin', raw_bytes, content_type)
    except Exception:
        pass  # the disk cache is best-effort, it must not fail the request itself


@flask_app.route('/api/cache/stats')
def api_cache_stats():
    return jsonify({'ok': True, **cache_stats()})


@flask_app.route('/api/cache/compact', methods=['POST'])
def api_cache_compact():
    """Compress old cache files now (synchronously) and return the result + the new statistics."""
    return jsonify({'ok': True, **cache_compact(), 'stats': cache_stats()})


@flask_app.route('/api/union_mesh')
def api_union_mesh():
    """UnionOperation geometry: {'position': [...], 'normal': [...], 'triangles': N}.
    Coordinates are local (relative to the union's CFrame). 404 — no mesh or the
    format isn't supported (the client keeps the box)."""
    parsed = state.get('parsed')
    ref = request.args.get('ref', type=int)
    if not parsed or ref is None or parsed['referent_to_class'].get(ref) != 'UnionOperation':
        return jsonify({'ok': False, 'error': 'not a union'}), 404
    key = (id(parsed), ref, parsed['props'].get(ref, {}).get('SolidMeshHolder'))
    hit = _union_mesh_cache.get(key)
    if hit is None:
        m = union_mesh_from_parsed(parsed, ref)
        hit = union_mesh_render_json(m) if m else False
        if hit:
            # The mesh is stored in InitialSize, while the part's Size could have been changed (scaling) — in Roblox
            # the union's geometry is stretched by Size/InitialSize along each axis.
            _pp = parsed['props'].get(ref, {})
            _ini, _sz = _pp.get('InitialSize'), _pp.get('Size', _pp.get('size'))
            if isinstance(_ini, dict) and isinstance(_sz, dict):
                try:
                    k = [float(_sz[c]) / float(_ini[c]) if abs(float(_ini[c])) > 1e-6 else 1.0 for c in 'xyz']
                except (KeyError, TypeError, ValueError):
                    k = [1.0, 1.0, 1.0]
                if any(abs(v - 1.0) > 1e-3 for v in k):
                    pos, nrm = hit['position'], hit['normal']
                    hit = dict(hit)
                    hit['position'] = [pos[i] * k[i % 3] for i in range(len(pos))]
                    nn = []  # the normal under non-uniform scaling: divide by k and normalize
                    for i in range(0, len(nrm), 3):
                        x, y, z = nrm[i] / k[0], nrm[i + 1] / k[1], nrm[i + 2] / k[2]
                        ln = (x * x + y * y + z * z) ** 0.5 or 1.0
                        nn.extend((x / ln, y / ln, z / ln))
                    hit['normal'] = nn
        if len(_union_mesh_cache) > 512:
            _union_mesh_cache.clear()
        _union_mesh_cache[key] = hit
    if not hit:
        return jsonify({'ok': False, 'error': 'no solid mesh'}), 404
    return jsonify(hit)


_union_mesh_cache = {}


def _asset_response(raw_bytes, content_type):
    """Assets by id are immutable (rbxassetid:// doesn't change content under
    the same id) — previously the response went out with no Cache-Control at all, and the browser
    honestly re-requested the same picture/sound on every
    GUI redraw (for example song cards in the menu) through the same
    local server, although the bytes are guaranteed to be the same."""
    resp = Response(raw_bytes, mimetype=content_type)
    resp.headers['Cache-Control'] = 'public, max-age=31536000, immutable'
    return resp


@flask_app.route('/api/asset-export', methods=['POST'])
def api_asset_export():
    """Puts an asset (mesh/texture/sound) into a temporary file in the app's data folder — for the Android bridge
    AndroidBridge.exportRbxlFile (the system «Save as» dialog, the user picks the folder themselves).
    Takes the bytes the same way as /api/asset-proxy (memory -> disk -> network)."""
    body = request.get_json(silent=True) or {}
    data_dir = Path(os.environ.get('RSW_DATA_DIR') or str(Path(__file__).parent)).resolve()
    ids = []
    for x in body.get('ids') or []:
        mm = _re.search(r'\d+', str(x))
        if mm and mm.group() not in ids:
            ids.append(mm.group())
    if len(ids) > 1:
        # Several assets — one ZIP (convenient to deliver as a single file). Unavailable ones are skipped and listed.
        import io as _io, zipfile as _zipfile, base64 as _b64

        buf = _io.BytesIO()
        got, missing = [], []
        with _zipfile.ZipFile(buf, 'w', _zipfile.ZIP_DEFLATED) as zf:
            for aid in ids[:60]:
                with flask_app.test_request_context('/api/asset-proxy?id=' + aid):
                    resp = api_asset_proxy()
                    ok = getattr(resp, 'status_code', 200) == 200
                    raw = resp.get_data() if ok else b''
                if not raw:
                    missing.append(aid)
                    continue
                ext = (
                    '.mesh'
                    if raw.startswith(b'version ')
                    else '.png'
                    if raw[:4] == b'\x89PNG'
                    else '.ogg'
                    if raw[:4] == b'OggS'
                    else '.jpg'
                    if raw[:2] == b'\xff\xd8'
                    else '.bin'
                )
                zf.writestr('asset_%s%s' % (aid, ext), raw)
                got.append(aid)
        if not got:
            return jsonify(
                {
                    'ok': False,
                    'error': _alang('ни один ассет не получен: ', 'no asset was received: ') + ', '.join(missing),
                }
            ), 502
        zname = 'assets_%d.zip' % len(got)
        zbytes = buf.getvalue()
        res = {'ok': True, 'name': zname, 'size': len(zbytes), 'got': got, 'missing': missing}
        if body.get('inline'):
            res['b64'] = _b64.b64encode(zbytes).decode('ascii')
        else:
            zout = (data_dir / ('export_' + zname)).resolve()
            if data_dir not in zout.parents:
                return jsonify({'ok': False, 'error': 'bad path'}), 400
            zout.write_bytes(zbytes)
            res['path'] = str(zout)
        return jsonify(res)
    mm = _re.search(r'\d+', str(ids[0] if ids else body.get('id', '')))
    if not mm:
        return jsonify({'ok': False, 'error': 'bad asset id'}), 400
    asset_id = mm.group()
    with flask_app.test_request_context('/api/asset-proxy?id=' + asset_id):
        resp = api_asset_proxy()
        status = getattr(resp, 'status_code', 200)
        raw = resp.get_data() if status == 200 else b''
        err_text = resp.get_data(as_text=True)[:300] if status != 200 else ''
    if status != 200 or not raw:
        return jsonify({'ok': False, 'error': 'HTTP %s %s' % (status, err_text)}), 502
    if raw.startswith(b'version '):
        ext = '.mesh'
    elif raw[:4] == b'\x89PNG':
        ext = '.png'
    elif raw[:4] == b'OggS':
        ext = '.ogg'
    elif raw[:2] == b'\xff\xd8':
        ext = '.jpg'
    else:
        ext = '.bin'
    name = 'asset_%s%s' % (asset_id, ext)
    out = (data_dir / ('export_' + name)).resolve()
    if data_dir not in out.parents:
        return jsonify({'ok': False, 'error': 'bad path'}), 400
    out.write_bytes(raw)
    return jsonify({'ok': True, 'path': str(out), 'name': name, 'size': len(raw)})


_CSGMDL_KEY = bytes.fromhex('562e6e583120300434690c770c015e001a6037691d522b074f24596553047a')


def decode_csgmdl(blob):
    """PartOperationAsset.MeshData (a «CSGMDL» v2 blob XOR-ed with a 31-byte repeating key) -> the same dict as decode_solid_mesh
    ('positions','normals','index','normal_index','triangles') or None. Layout of the decrypted data: 'CSGMDL', u32 version (2),
    32 bytes of id/hash, u32 vertex count, u32 vertex stride (84), vertices (position = 3 floats at the start of a record),
    u32 index count, u32 indices (triangles)."""
    import struct as _st

    blob = bytes(blob)
    if len(blob) < 60:
        return None
    pt = bytes(b ^ _CSGMDL_KEY[i % 31] for i, b in enumerate(blob))
    if pt[:6] != b'CSGMDL' or _st.unpack_from('<I', pt, 6)[0] != 2:
        return None
    n, stride = _st.unpack_from('<2I', pt, 42)
    start = 50
    end = start + n * stride
    if not (0 < n < 1000000 and stride >= 12 and end + 4 <= len(pt)):
        return None
    cnt = _st.unpack_from('<I', pt, end)[0]
    if cnt % 3 or end + 4 + cnt * 4 > len(pt):
        return None
    pos = [_st.unpack_from('<3f', pt, start + i * stride) for i in range(n)]
    idx = list(_st.unpack_from('<%dI' % cnt, pt, end + 4))
    if not idx or max(idx) >= n:
        return None
    # flat normals; the winding is chosen so that the faces look outward (a vote against the bbox center)
    cx = [(min(p[i] for p in pos) + max(p[i] for p in pos)) / 2 for i in range(3)]
    normals, vote = [], 0.0
    for t in range(0, cnt, 3):
        a, b, c = pos[idx[t]], pos[idx[t + 1]], pos[idx[t + 2]]
        u = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
        v = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
        nx, ny, nz = u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]
        ln = (nx * nx + ny * ny + nz * nz) ** 0.5 or 1.0
        nx, ny, nz = nx / ln, ny / ln, nz / ln
        normals.append((nx, ny, nz))
        vote += nx * (a[0] - cx[0]) + ny * (a[1] - cx[1]) + nz * (a[2] - cx[2])
    if vote < 0:
        for t in range(0, cnt, 3):
            idx[t + 1], idx[t + 2] = idx[t + 2], idx[t + 1]
        normals = [(-x, -y, -z) for x, y, z in normals]
    # Smoothing: the vertices are split by UV seams, so the faces are joined by POSITION; a corner takes the (area-weighted)
    # average of the faces around it that deviate from its own face by less than ~40 degrees — rounded surfaces look smooth,
    # sharp edges (a box's rim, the screen's frame) stay sharp.
    try:
        areas, by_pos = [], {}
        for t in range(0, cnt, 3):
            a, b, c = pos[idx[t]], pos[idx[t + 1]], pos[idx[t + 2]]
            u = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
            v = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
            areas.append(
                ((u[1] * v[2] - u[2] * v[1]) ** 2 + (u[2] * v[0] - u[0] * v[2]) ** 2 + (u[0] * v[1] - u[1] * v[0]) ** 2)
                ** 0.5
            )
        for t in range(cnt // 3):
            for k in range(3):
                p = pos[idx[t * 3 + k]]
                by_pos.setdefault((round(p[0], 4), round(p[1], 4), round(p[2], 4)), []).append(t)
        smooth = []
        for t in range(cnt // 3):
            n0 = normals[t]
            for k in range(3):
                p = pos[idx[t * 3 + k]]
                sx = sy = sz = 0.0
                for f in by_pos[(round(p[0], 4), round(p[1], 4), round(p[2], 4))]:
                    nf = normals[f]
                    if nf[0] * n0[0] + nf[1] * n0[1] + nf[2] * n0[2] > 0.766:  # cos(40 deg)
                        sx += nf[0] * areas[f]
                        sy += nf[1] * areas[f]
                        sz += nf[2] * areas[f]
                ln = (sx * sx + sy * sy + sz * sz) ** 0.5
                smooth.append((sx / ln, sy / ln, sz / ln) if ln > 1e-12 else n0)
        return {
            'positions': pos,
            'normals': smooth,
            'index': idx,
            'normal_index': list(range(cnt)),
            'triangles': cnt // 3,
        }
    except Exception:
        pass
    return {
        'positions': pos,
        'normals': normals,
        'index': idx,
        'normal_index': [t // 3 for t in range(cnt)],
        'triangles': cnt // 3,
    }


def rbxm_mesh_from_bytes(raw):
    """A binary rbxm/rbxl container (starts with '<roblox!') -> (result, info).
    result: {'position','normal','triangles'} of the largest UnionOperation inside, or {'meshId': N} if it holds a MeshPart with a
    MeshId, or None. info: a short text describing the container (classes, union data sizes) for the log when there is no result."""
    import os as _os, tempfile as _tmp, collections as _col
    from rbxl_parser import parse_rbxl as _parse, decode_solid_mesh

    fd, path = _tmp.mkstemp(suffix='.rbxm')
    try:
        with _os.fdopen(fd, 'wb') as f:
            f.write(raw)
        sub = _parse(path)
    finally:
        try:
            _os.unlink(path)
        except OSError:
            pass
    ss = sub.get('shared_strings') or []

    def blen(v):
        if isinstance(v, int) and 0 <= v < len(ss):
            return len(ss[v][1])
        return len(v) if isinstance(v, (bytes, bytearray, str)) else 0

    classes = _col.Counter(sub['referent_to_class'].values())
    best, mesh_id, notes = None, None, []

    def blob_of(v):
        if isinstance(v, int) and 0 <= v < len(ss):
            return bytes(ss[v][1])
        return bytes(v) if isinstance(v, (bytes, bytearray)) else b''

    def solid_from_blob(b):
        # A SolidMesh blob as is, with a wrapper in front of it (we look for the b'SolidMesh' mark), or inside a zstd frame
        cands = [b]
        k = b.find(b'SolidMesh')
        if k >= 14:
            cands.append(b[k - 14 :])
        z = b.find(b'\x28\xb5\x2f\xfd')
        if z >= 0:
            try:
                import zstandard as _zs

                d = _zs.ZstdDecompressor().decompressobj().decompress(b[z:])
                cands.append(d)
                k = d.find(b'SolidMesh')
                if k >= 14:
                    cands.append(d[k - 14 :])
            except Exception:
                pass
        for c in cands:
            try:
                return decode_solid_mesh(c)
            except Exception:
                continue
        return None

    for ref, cls in sub['referent_to_class'].items():
        pr = sub['props'].get(ref, {})
        if cls == 'PartOperationAsset':
            m = None
            if blob_of(pr.get('MeshData')):
                try:
                    m = decode_csgmdl(blob_of(pr.get('MeshData')))  # the real render mesh
                except Exception:
                    m = None
            if not m:
                m = union_mesh_from_parsed(sub, ref)  # SolidMeshHolder / ChildData (boxes) as in a UnionOperation
            if not m:
                for k, v in pr.items():
                    b = blob_of(v)
                    if len(b) > 40 and (m := solid_from_blob(b)):
                        break
            if m and (best is None or m['triangles'] > best['triangles']):
                best = m
            elif not m and len(notes) < 2:
                notes.append(
                    'PartOperationAsset: '
                    + ', '.join(
                        '%s=%dB[%s]' % (k, len(b), b[:8].hex()) for k, v in pr.items() if len(b := blob_of(v)) > 0
                    )
                )
        elif cls == 'UnionOperation':
            m = union_mesh_from_parsed(sub, ref)
            if m and (best is None or m['triangles'] > best['triangles']):
                best = m
            elif not m and len(notes) < 3:
                notes.append(
                    'Union: '
                    + ', '.join(
                        '%s=%dB' % (k, blen(pr.get(k)))
                        for k in (
                            'SolidMeshHolder',
                            'ChildData',
                            'ChildData2',
                            'MeshData',
                            'MeshData2',
                            'PhysicalConfigData',
                        )
                    )
                )
        elif cls == 'MeshPart' and mesh_id is None:
            mm = _re.search(r'\d+', str(pr.get('MeshId') or ''))
            if mm:
                mesh_id = mm.group()
    info = (
        'classes: '
        + ', '.join('%s x%d' % kv for kv in classes.most_common(8))
        + ('; ' + '; '.join(notes) if notes else '')
    )
    if best:
        return union_mesh_render_json(best), info
    if mesh_id:
        return {'meshId': mesh_id}, info
    return None, info


_RBXM_MESH_MEM = {}
_RBXM_MESH_VER = 'v2'  # change it when decode_csgmdl / the normals change: the old disk entries are then ignored


def _rbxm_mesh_cache_get(asset_id):
    """The decoded mesh of an rbxm container: memory first, then the disk cache (asset_cache). None — not cached."""
    key = asset_id + _RBXM_MESH_VER
    if key in _RBXM_MESH_MEM:
        return _RBXM_MESH_MEM[key]
    try:
        hit = _asset_cache_disk_get('rbxmesh' + _RBXM_MESH_VER + asset_id)
        if hit:
            data = json.loads(bytes(hit[1]).decode('utf-8'))
            if isinstance(data, dict) and ('position' in data or 'meshId' in data):
                _RBXM_MESH_MEM[key] = data
                return data
    except Exception:
        pass
    return None


def _rbxm_mesh_cache_put(asset_id, res):
    _RBXM_MESH_MEM[asset_id + _RBXM_MESH_VER] = res
    try:
        _asset_cache_disk_put(
            'rbxmesh' + _RBXM_MESH_VER + asset_id,
            'application/json',
            json.dumps(res, separators=(',', ':')).encode('utf-8'),
        )
    except Exception:
        pass


@flask_app.route('/api/asset-rbxm-mesh')
def api_asset_rbxm_mesh():
    """Some mesh ids (union assets) are not a "version X.XX" mesh but an rbxm container. 404 — no geometry in it
    (the error text says what the container holds)."""
    m = _re.search(r'\d+', request.args.get('id', ''))
    if not m:
        return jsonify({'ok': False, 'error': 'bad asset id'}), 400
    cached = _rbxm_mesh_cache_get(m.group())
    if cached is not None:
        return jsonify(cached)
    with flask_app.test_request_context('/api/asset-proxy?id=' + m.group()):
        resp = api_asset_proxy()
        raw = resp.get_data() if getattr(resp, 'status_code', 200) == 200 else b''
    if not raw.startswith(b'<roblox!'):
        return jsonify({'ok': False, 'error': 'not an rbxm container'}), 404
    try:
        res, info = rbxm_mesh_from_bytes(raw)
    except Exception as e:
        return jsonify({'ok': False, 'error': 'rbxm parse failed: %s' % e}), 404
    if not res:
        return jsonify({'ok': False, 'error': 'no union geometry in the container (%s)' % info}), 404
    _rbxm_mesh_cache_put(m.group(), res)
    return jsonify(res)


_ASSET_THUMB_CACHE = {}


@flask_app.route('/api/asset-proxy')
def api_asset_proxy():
    """Proxy download of a Roblox asset by id — turns rbxassetid://N
    (what really lies in Image/SoundId of an ImageLabel/Sound in the file) into a
    real downloadable URL for the browser. A proxy is needed, not a
    direct fetch from the client to assetdelivery.roblox.com/apis.roblox.com,
    because of CORS — those domains don't send headers that allow the browser to
    read the response from an arbitrary origin.

    Order of attempts (both branches are really tried, not "either/or"):
    1) Open Cloud (x-api-key, see _rbx_get_bytes_opencloud) — the official
    path, if ROBLOX_API_KEY is configured.
    2) Cookie/anonymous GET on /v1/asset/?id= (_roblox_headers itself decides
    whether to send the cookie or not — see _roblox_cookie) — tried if step 1
    is not configured OR is configured but really failed (network, invalid key,
    an asset outside the key's permissions, etc.). Since April 2, 2025 Roblox requires
    authorization on ANY request to AssetDelivery, so without a key AND
    without a cookie this step will usually return 401 too — then we return
    BOTH errors so it is immediately visible what exactly didn't work."""
    raw_id = request.args.get('id', '').strip()
    m = _re.search(r'\d+', raw_id)
    if not m:
        return Response('bad asset id', status=400)
    asset_id = m.group()

    cached = _ASSET_PROXY_CACHE.get(asset_id)
    if cached:
        content_type, raw_bytes = cached
        return _asset_response(raw_bytes, content_type)

    disk_cached = _asset_cache_disk_get(asset_id)
    if disk_cached:
        content_type, raw_bytes = disk_cached
        # We pull into in-memory too — the next requests in THIS session
        # won't even read the file from disk.
        if len(_ASSET_PROXY_CACHE) >= _ASSET_PROXY_CACHE_MAX:
            _ASSET_PROXY_CACHE.pop(next(iter(_ASSET_PROXY_CACHE)))
        _ASSET_PROXY_CACHE[asset_id] = (content_type, raw_bytes)
        return _asset_response(raw_bytes, content_type)

    raw_bytes = None
    opencloud_error = None
    try:
        raw_bytes = _rbx_get_bytes_opencloud(asset_id)
    except Exception as e:
        opencloud_error = str(e)

    cookie_error = None
    if raw_bytes is None:
        try:
            raw_bytes = _rbx_get_bytes(f'https://assetdelivery.roblox.com/v1/asset/?id={asset_id}')
        except Exception as e:
            cookie_error = str(e)

    # An anonymous fallback path only for GUI icons (thumb=1): since 2025 AssetDelivery requires authorization, while
    # public thumbnails (thumbnails.roblox.com + CDN) are served without a cookie or key. We put them into a separate cache — otherwise a
    # PNG thumbnail would settle under an id that is later requested as a mesh/sound.
    if raw_bytes is None and request.args.get('thumb'):
        thumb = _ASSET_THUMB_CACHE.get(asset_id)
        if thumb is None:
            try:
                d = _rbx_get_json(
                    'https://thumbnails.roblox.com/v1/assets?assetIds='
                    + asset_id
                    + '&returnPolicy=PlaceHolder&size=420x420&format=Png&isCircular=false'
                )
                row = (d.get('data') or [{}])[0] if isinstance(d, dict) else {}
                if row.get('state') == 'Completed' and row.get('imageUrl'):
                    thumb = _rbx_get_bytes(row['imageUrl'])
                    if len(_ASSET_THUMB_CACHE) > 300:
                        _ASSET_THUMB_CACHE.pop(next(iter(_ASSET_THUMB_CACHE)))
                    _ASSET_THUMB_CACHE[asset_id] = thumb
            except Exception as e:
                cookie_error = (cookie_error or '') + f' | thumbnail: {e}'
        if thumb:
            return _asset_response(thumb, 'image/png' if thumb[:4] == b'\x89PNG' else 'image/jpeg')

    if raw_bytes is None:
        parts = []
        if opencloud_error:
            parts.append(f'Open Cloud: {opencloud_error}')
        if cookie_error:
            has_cookie = _roblox_cookie() is not None
            parts.append(f'{"cookie" if has_cookie else "anonymous (no cookie)"}: {cookie_error}')
        return Response('asset fetch failed — ' + '; '.join(parts), status=502)

    # An asset may turn out to be not an image but an XML wrapper (Decal, Shirt, Pants,
    # Texture): the id of the real image lies inside. We follow the link
    # (no deeper than two levels) — otherwise <img>/TextureLoader got XML and
    # couldn't show it (clothing textures didn't appear on the body).
    for _ in range(2):
        head = raw_bytes[:400].lstrip()
        if not (head.startswith(b'<roblox') and not head.startswith(b'<roblox!')) and not head.startswith(b'<?xml'):
            break
        m_in = _re.search(
            rb'<Content name="(?:ShirtTemplate|PantsTemplate|Texture|Graphic|Image|ColorMap)">\s*<url>[^<]*?(\d+)</url>',
            raw_bytes,
        )
        if not m_in or m_in.group(1).decode() == asset_id:
            break
        inner_id = m_in.group(1).decode()
        inner_bytes = None
        try:
            inner_bytes = _rbx_get_bytes_opencloud(inner_id)
        except Exception:
            try:
                inner_bytes = _rbx_get_bytes(f'https://assetdelivery.roblox.com/v1/asset/?id={inner_id}')
            except Exception:
                inner_bytes = None
        if not inner_bytes:
            break
        raw_bytes = inner_bytes

    # The content type — by the byte signature (see the same trick in the removed
    # asset/fetch feature): Roblox serves raw bytes of the picture/sound without
    # a header that could simply be carried over as is here.
    if raw_bytes.startswith(b'\x89PNG\r\n\x1a\n'):
        content_type = 'image/png'
    elif raw_bytes[:3] == b'\xff\xd8\xff':
        content_type = 'image/jpeg'
    elif raw_bytes[:4] == b'OggS':
        content_type = 'audio/ogg'
    elif raw_bytes[:3] == b'ID3' or (raw_bytes[:1] == b'\xff' and len(raw_bytes) > 1 and (raw_bytes[1] & 0xE0) == 0xE0):
        # An MP3 without an ID3 tag starts right with a frame: the 11-bit sync word
        # 0xFFE (the first byte FF, the second byte's top 3 bits are
        # ones too) — the low bits of the second byte encode the MPEG version/layer
        # and VARY from file to file (0xFB is just ONE particular
        # variant). Previously exactly this one variant was checked byte for byte,
        # so any track with another version/bitrate quietly went out as
        # application/octet-stream — a browser refuses to play that
        # ("Failed to load because no supported source was found").
        content_type = 'audio/mpeg'
    elif raw_bytes[:4] == b'RIFF' and raw_bytes[8:12] == b'WEBP':
        # RIFF — a common container format: WAV and WEBP BOTH start with
        # "RIFF", differing only by the 4-byte format tag at
        # offset 8 ("WAVE" versus "WEBP"). Previously only the
        # WAV case got here, while Roblox really serves some textures as WEBP —
        # such a picture went out with the type audio/wav, and TextureLoader/<img>
        # naturally couldn't decode it ("Failed to load part texture").
        content_type = 'image/webp'
    elif raw_bytes[:4] == b'RIFF':
        content_type = 'audio/wav'
    else:
        content_type = 'application/octet-stream'

    if len(_ASSET_PROXY_CACHE) >= _ASSET_PROXY_CACHE_MAX:
        _ASSET_PROXY_CACHE.pop(next(iter(_ASSET_PROXY_CACHE)))
    _ASSET_PROXY_CACHE[asset_id] = (content_type, raw_bytes)
    _asset_cache_disk_put(asset_id, content_type, raw_bytes)

    return _asset_response(raw_bytes, content_type)


def _rbx_download_cdn(hash_value):
    """Roblox's 8 CDN nodes are equivalent — here a short timeout per node
    (8 s), so that one hung node doesn't turn a download into minutes
    of waiting: the total worst case is 8×8 s = 64 s per file, which is
    acceptable, and in practice the very first live node answers almost at once."""
    last_err = None
    for n in range(8):
        try:
            return _rbx_get_bytes(f'https://t{n}.rbxcdn.com/{hash_value}')
        except Exception as e:
            last_err = str(e)
    raise RuntimeError(last_err or f'Could not download {hash_value}')

