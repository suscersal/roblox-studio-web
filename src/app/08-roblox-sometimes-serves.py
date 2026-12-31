
@flask_app.route('/api/roblox/avatar3d/status')
def api_roblox_avatar3d_status():
    """A single quick non-blocking poll of the generation state at Roblox —
    called by the client periodically (see doDownloadAvatar3d in index.html),
    rather than waited for in one long request. Roblox generates the 3D model
    asynchronously and it can take from a few seconds to ~a minute — previously we
    waited for it in one request with a fixed timeout, because of which, with
    slow generation, the request was cut off with an unclear error."""
    user_id = request.args.get('userId', '').strip()
    if not user_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('userId должен быть числом', 'userId must be a number')}), 400
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': 'not_logged_in',
                'message': _alang('Сначала войдите в аккаунт Roblox.', 'Sign in to your Roblox account first.'),
            }
        ), 401
    try:
        resp = _rbx_get_json(f'https://thumbnails.roblox.com/v1/users/avatar-3d?userId={user_id}')

        if isinstance(resp, dict) and 'data' in resp and resp['data']:
            item = resp['data'][0]
        elif isinstance(resp, dict) and 'targetId' in resp and 'state' in resp:
            # Roblox sometimes serves this endpoint without the {"data":[...]} wrapper
            # — as a flat object directly.
            item = resp
        elif isinstance(resp, dict) and resp.get('errors'):
            reason = resp['errors'][0].get('message', _alang('нет описания', 'no description'))
            return jsonify(
                {
                    'ok': False,
                    'error': reason,
                    'message': f'Roblox rejected the request: {reason}. Try signing out and signing in again.',
                }
            ), 502
        else:
            # An unfamiliar format — we show the whole raw response so that
            # it is possible to understand what Roblox really sent (for example,
            # an anti-bot check HTML page instead of JSON).
            raw = json.dumps(resp, ensure_ascii=False)[:400]
            return jsonify(
                {
                    'ok': False,
                    'error': 'unexpected_response_shape',
                    'message': f"Roblox returned a response format the script does not understand. Raw response: {raw}",
                }
            ), 502
        state_ = item.get('state')
        return jsonify(
            {
                'ok': True,
                'state': state_,
                'ready': state_ == 'Completed',
                'bundleUrl': item.get('imageUrl') if state_ == 'Completed' else None,
            }
        )
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


@flask_app.route('/api/roblox/avatar3d/fetch')
def api_roblox_avatar3d_fetch():
    """Called by the client ONLY after /status returned
    ready=true — immediately downloads obj/mtl/textures from the already ready
    bundleUrl (without waiting again) and packs them into ONE .zip
    written to disk (not base64 in JSON — see below).

    userId is needed for the file name, savePath is the folder to put the zip in
    (on Android the client passes window.AndroidBridge.getDataDir(),
    because the server can't write directly to a place chosen by the user —
    it has no access to the SAF Uri; see androidSaveConfirm() in
    index.html, the same pattern already used for .rbxl).

    Previously the files were returned as base64 inside JSON, and on the client
    an <a download> with a blob: URL was created — inside Android WebView this is
    NOT a real download, the link was just "clicked into nowhere" and
    the user didn't understand where the files went."""
    import zipfile
    import tempfile as _tempfile

    bundle_url = request.args.get('bundleUrl', '').strip()
    user_id = request.args.get('userId', '').strip() or 'unknown'
    save_dir = request.args.get('savePath', '').strip()
    if not bundle_url.startswith('https://'):
        return jsonify(
            {'ok': False, 'error': _alang('bundleUrl отсутствует или некорректен', 'bundleUrl is missing or invalid')}
        ), 400
    if not save_dir:
        return jsonify({'ok': False, 'error': _alang('savePath отсутствует', 'savePath is missing')}), 400
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': 'not_logged_in',
                'message': _alang('Сначала войдите в аккаунт Roblox.', 'Sign in to your Roblox account first.'),
            }
        ), 401
    try:
        bundle = _rbx_get_json(bundle_url)

        # obj, mtl and each texture are independent downloads from different
        # CDN nodes; we parallelize them instead of a sequential loop so that
        # the whole process doesn't stretch to the sum of the time of all files.
        import concurrent.futures as _cf

        tex_hashes = bundle.get('textures', [])
        with _cf.ThreadPoolExecutor(max_workers=max(2, len(tex_hashes) + 2)) as pool:
            obj_future = pool.submit(_rbx_download_cdn, bundle['obj'])
            mtl_future = pool.submit(_rbx_download_cdn, bundle['mtl'])
            tex_futures = [pool.submit(_rbx_download_cdn, h) for h in tex_hashes]

            obj_bytes = obj_future.result()
            mtl_bytes = mtl_future.result()
            tex_files = []
            for tex_hash, fut in zip(tex_hashes, tex_futures):
                tex_files.append(
                    (
                        _re.sub(r'[^a-zA-Z0-9._-]+', '_', tex_hash) + '.png',
                        fut.result(),
                    )
                )

        # BUG FIX: Roblox serves .mtl with texture references WITHOUT
        # an extension (for example "map_Kd 30DAY-abc123"), while we save the files
        # themselves as "30DAY-abc123.png" — without this fix Blender and
        # other viewers don't find the textures on import. We append
        # ".png" to every reference that matches one of the hashes.
        mtl_text = mtl_bytes.decode('utf-8', 'replace')
        for tex_hash, _fname in zip(tex_hashes, [f[0] for f in tex_files]):
            mtl_text = _re.sub(
                r'(?<![\w.])' + _re.escape(tex_hash) + r'(?!\.\w)',
                tex_hash + '.png',
                mtl_text,
            )
        mtl_bytes = mtl_text.encode('utf-8')

        zip_name = f'roblox_avatar_{user_id}.zip'
        zip_path = str(Path(save_dir) / zip_name)
        with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
            zf.writestr('avatar.obj', obj_bytes)
            zf.writestr('avatar.mtl', mtl_bytes)
            for name, data in tex_files:
                zf.writestr(name, data)
            meta = {'userId': user_id, 'camera': bundle.get('camera'), 'aabb': bundle.get('aabb')}
            zf.writestr('meta.json', json.dumps(meta, ensure_ascii=False, indent=2))

        response = {
            'ok': True,
            'zipPath': zip_path,
            'zipName': zip_name,
            'fileCount': 3 + len(tex_files),
        }
        # For importing straight into the editor's 3D scene the client doesn't need
        # another trip to disk/network — we return the OBJ/MTL text and the
        # textures right away as base64 (a data URL). This does NOT duplicate the zip write —
        # the zip is needed anyway for the "just download to my disk" variant.
        if request.args.get('includeAssets') == '1':
            response['obj_text'] = obj_bytes.decode('utf-8', 'replace')
            response['mtl_text'] = mtl_text
            response['textures'] = [
                {'name': name, 'data_url': 'data:image/png;base64,' + _b64.b64encode(data).decode('ascii')}
                for name, data in tex_files
            ]
        return jsonify(response)
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


def _rgb01(c):
    """Color3 {'r','g','b'} (0..1) -> [r,g,b] or None."""
    if isinstance(c, dict) and all(k in c for k in ('r', 'g', 'b')):
        try:
            v = [float(c['r']), float(c['g']), float(c['b'])]
            if max(v) > 1.5:  # in case of 0..255
                v = [x / 255.0 for x in v]
            return [round(max(0.0, min(1.0, x)), 4) for x in v]
        except (TypeError, ValueError):
            return None
    return None


def _clock_hours(lp):
    """ClockTime (hours, float) or TimeOfDay 'HH:MM:SS' -> hours 0..24."""
    ct = lp.get('ClockTime')
    try:
        if ct is not None:
            return float(ct) % 24.0
    except (TypeError, ValueError):
        pass
    tod = lp.get('TimeOfDay')
    if isinstance(tod, str):
        try:
            parts = [float(x) for x in tod.split(':')]
            parts += [0.0] * (3 - len(parts))
            return (parts[0] + parts[1] / 60.0 + parts[2] / 3600.0) % 24.0
        except ValueError:
            pass
    return 14.0


MAX_MAP_LIGHTS = 400


@flask_app.route('/api/lighting')
def api_lighting():
    """The map's Lighting/Atmosphere settings and a list of PointLight/SpotLight with
    positions — the client builds light and a cheap glow from them (in a single Points)."""
    parsed = state.get('parsed')
    if not parsed:
        return jsonify({'ok': True, 'found': False})
    r2c, props, pmap = parsed['referent_to_class'], parsed['props'], parsed['parent_map']
    lref = next((r for r, c in r2c.items() if c == 'Lighting'), None)
    if lref is None:
        return jsonify({'ok': True, 'found': False})
    lp = props.get(lref, {})

    def num(v, d):
        try:
            return float(v)
        except (TypeError, ValueError):
            return d

    lighting = {
        'clockTime': _clock_hours(lp),
        'brightness': num(lp.get('Brightness'), 2.0),
        'ambient': _rgb01(lp.get('Ambient')),
        'outdoorAmbient': _rgb01(lp.get('OutdoorAmbient')),
        'fogColor': _rgb01(lp.get('FogColor')),
        'fogStart': num(lp.get('FogStart'), 0.0),
        'fogEnd': num(lp.get('FogEnd'), 100000.0),
        'latitude': num(lp.get('GeographicLatitude'), 41.7),
        'exposure': num(lp.get('ExposureCompensation'), 0.0),
        'globalShadows': bool(lp.get('GlobalShadows', False)),
    }
    atmosphere = None
    for r, c in r2c.items():
        if c == 'Atmosphere' and pmap.get(r) == lref:
            ap = props.get(r, {})
            atmosphere = {
                'color': _rgb01(ap.get('Color')),
                'density': num(ap.get('Density'), 0.0),
                'haze': num(ap.get('Haze'), 0.0),
                'offset': num(ap.get('Offset'), 0.0),
            }
            break

    lights = []
    for r, c in r2c.items():
        if c not in ('PointLight', 'SpotLight', 'SurfaceLight'):
            continue
        lpr = props.get(r, {})
        if lpr.get('Enabled') is False:
            continue
        if not _ref_in_world(r, pmap, r2c):
            continue  # lamps of room templates from ServerStorage took MAX_MAP_LIGHTS slots and lit up empty space
        # the position — from the nearest ancestor with a CFrame (a Part, or an Attachment inside a Part)
        anc, pos = pmap.get(r), None
        for _ in range(4):
            if anc is None or anc not in props:
                break
            cf = props[anc].get('CFrame')
            if isinstance(cf, dict):
                pos = get_pos(cf)
                if r2c.get(anc) == 'Attachment':
                    # an Attachment's CFrame is LOCAL to its part: world = part pos + part rot * local
                    par = pmap.get(anc)
                    pcf = props.get(par, {}).get('CFrame') if par is not None else None
                    if isinstance(pcf, dict):
                        px, py, pz = get_pos(pcf)
                        m = get_rot_matrix(pcf)
                        lx, ly, lz = pos
                        pos = (
                            px + m[0] * lx + m[1] * ly + m[2] * lz,
                            py + m[3] * lx + m[4] * ly + m[5] * lz,
                            pz + m[6] * lx + m[7] * ly + m[8] * lz,
                        )
                break
            anc = pmap.get(anc)
        if pos is None:
            continue
        b = num(lpr.get('Brightness'), 1.0)
        if b <= 0:
            continue
        # beam direction for SpotLight/SurfaceLight: the Face normal turned by the part (and Attachment)
        direction = None
        if c != 'PointLight':
            face = lpr.get('Face', 5)
            normals = {0: (1, 0, 0), 1: (0, 1, 0), 2: (0, 0, 1), 3: (-1, 0, 0), 4: (0, -1, 0), 5: (0, 0, -1)}
            names = {'Right': 0, 'Top': 1, 'Back': 2, 'Left': 3, 'Bottom': 4, 'Front': 5}
            v = normals.get(names.get(str(face).split('.')[-1], face), (0, 0, -1))
            chain = [anc, pmap.get(anc)] if r2c.get(anc) == 'Attachment' else [anc]
            for part in chain:
                pc = props.get(part, {}).get('CFrame')
                if isinstance(pc, dict):
                    m = get_rot_matrix(pc)
                    v = tuple(m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2] for i in (0, 3, 6))
            direction = list(v)
        angle = num(lpr.get('Angle'), 90.0)
        flat = props.get(anc, {}).get('Size') or props.get(anc, {}).get('size')
        if (
            c == 'PointLight'
            and isinstance(flat, dict)
            and num(flat.get('y'), 9.0) <= 0.6
            and min(num(flat.get('x'), 0.0), num(flat.get('z'), 0.0)) >= 1
        ):
            direction, angle = [0, -1, 0], 60.0  # a flat lamp panel: a soft ray downwards
        lights.append(
            {
                'ref': r,
                'x': pos[0],
                'y': pos[1],
                'z': pos[2],
                'b': b,
                'dir': direction,
                'angle': angle,
                'range': num(lpr.get('Range'), 8.0),
                'color': _rgb01(lpr.get('Color')) or [1.0, 1.0, 1.0],
            }
        )
        if len(lights) >= MAX_MAP_LIGHTS:
            break
    # The skybox (six faces) and color correction — only what can be applied without post-processing
    sky = None
    cc = None
    for r, c in r2c.items():
        if c == 'Sky' and pmap.get(r) == lref and sky is None:
            sp = props.get(r, {})
            faces = {k: _rbxassetid_num(sp.get('Skybox' + k)) for k in ('Bk', 'Dn', 'Ft', 'Lf', 'Rt', 'Up')}
            if all(faces.values()):
                sky = faces
        elif c == 'ColorCorrectionEffect' and pmap.get(r) == lref and cc is None:
            cp = props.get(r, {})
            if cp.get('Enabled', True):
                cc = {
                    'brightness': num(cp.get('Brightness'), 0.0),
                    'contrast': num(cp.get('Contrast'), 0.0),
                    'saturation': num(cp.get('Saturation'), 0.0),
                    'tint': _rgb01(cp.get('TintColor')) or [1.0, 1.0, 1.0],
                }
    return jsonify(
        {
            'ok': True,
            'found': True,
            'lighting': lighting,
            'atmosphere': atmosphere,
            'lights': lights,
            'sky': sky,
            'colorCorrection': cc,
        }
    )


_children_cache = {'pid': None, 'map': None}


def _children_of(parsed):
    """parent_map inverted into ref -> [children]; cached per parsed map."""
    pid = id(parsed)
    if _children_cache['pid'] != pid:
        m = {}
        for ch, pa in parsed['parent_map'].items():
            m.setdefault(pa, []).append(ch)
        _children_cache.update(pid=pid, map=m)
    return _children_cache['map']


def _cf12(cf):
    """CFrame -> [x, y, z, r00..r22] (a rotation matrix by rows)."""
    return [float(v) for v in get_pos(cf)] + [float(v) for v in get_rot_matrix(cf)]


@flask_app.route('/api/outfit_item/<int:ref>')
def api_outfit_item(ref):
    """Accessory / BodyColors data FROM THE FILE for drawing on the character: the map's script
    clones them into the Character (an outfit morph), and the client draws by the original's ref."""
    parsed = state.get('parsed')
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('карта не открыта', 'map is not open')})
    r2c, props = parsed['referent_to_class'], parsed['props']
    cls = r2c.get(ref)
    p = props.get(ref, {})
    kids = _children_of(parsed)
    if cls == 'BodyColors':
        keys = {
            'Head': 'HeadColor3',
            'Torso': 'TorsoColor3',
            'LeftArm': 'LeftArmColor3',
            'RightArm': 'RightArmColor3',
            'LeftLeg': 'LeftLegColor3',
            'RightLeg': 'RightLegColor3',
        }
        cols = {}
        for limb, pk in keys.items():
            c = _rgb01(p.get(pk))
            if c:
                cols[limb] = '#%02x%02x%02x' % tuple(int(round(v * 255)) for v in c)
        return jsonify({'ok': True, 'cls': 'BodyColors', 'colors': cols})
    if cls != 'Accessory':
        return jsonify({'ok': False, 'error': _alang('не Accessory/BodyColors', 'not an Accessory/BodyColors')})

    parts = [k for k in kids.get(ref, []) if r2c.get(k) in ('Part', 'MeshPart')]
    handle = next((k for k in parts if props.get(k, {}).get('Name') == 'Handle'), parts[0] if parts else None)
    if handle is None:
        return jsonify({'ok': False, 'error': _alang('у аксессуара нет Handle', 'the accessory has no Handle')})
    hp, hkids = props[handle], kids.get(handle, [])
    sz = hp.get('Size') if isinstance(hp.get('Size'), dict) else {}
    size = [safe_float(sz.get('x', 1), 1), safe_float(sz.get('y', 1), 1), safe_float(sz.get('z', 1), 1)]

    mesh = {'kind': 'box'}
    if r2c[handle] == 'MeshPart':
        mid = _rbxassetid_num(hp.get('MeshId'))
        if mid:
            mesh = {
                'kind': 'meshpart',
                'meshId': mid,
                'textureId': _rbxassetid_num(hp.get('TextureID') or hp.get('TextureId')),
            }
    else:
        for k in hkids:
            if r2c.get(k) == 'SpecialMesh':
                sp = props[k]
                mid = _rbxassetid_num(sp.get('MeshId'))
                if mid:
                    sc, of = sp.get('Scale') or {}, sp.get('Offset') or {}
                    mesh = {
                        'kind': 'special',
                        'meshId': mid,
                        'textureId': _rbxassetid_num(sp.get('TextureId')),
                        'scale': [
                            safe_float(sc.get('x', 1), 1),
                            safe_float(sc.get('y', 1), 1),
                            safe_float(sc.get('z', 1), 1),
                        ],
                        'offset': [
                            safe_float(of.get('x', 0), 0),
                            safe_float(of.get('y', 0), 0),
                            safe_float(of.get('z', 0), 0),
                        ],
                    }
                break

    weld = None
    for k in hkids:
        if r2c.get(k) in ('Weld', 'ManualWeld'):
            wp = props[k]
            p0 = wp.get('Part0')
            weld = {
                'part0': props.get(p0, {}).get('Name') if p0 in props else None,
                'c0': _cf12(wp.get('C0')),
                'c1': _cf12(wp.get('C1')),
            }
            break
    att = None
    for k in hkids:
        if r2c.get(k) == 'Attachment':
            ap = props[k]
            att = {'name': ap.get('Name'), 'cf': _cf12(ap.get('CFrame'))}
            break
    return jsonify(
        {
            'ok': True,
            'cls': 'Accessory',
            'name': p.get('Name'),
            'mesh': mesh,
            'size': size,
            'color': get_part_color(hp),
            'weld': weld,
            'attachment': att,
        }
    )


@flask_app.route('/api/tool_item/<int:ref>')
def api_tool_item(ref):
    """A Tool's appearance FROM THE FILE for drawing in the character's hand: all visible parts of the Tool (Handle and the rest)
    with a CFrame relative to Handle + Tool.Grip. The client builds the model by the original's ref and attaches it to the right arm."""
    parsed = state.get('parsed')
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('карта не открыта', 'map is not open')})
    r2c, props = parsed['referent_to_class'], parsed['props']
    if r2c.get(ref) != 'Tool':
        return jsonify({'ok': False, 'error': _alang('не Tool', 'not a Tool')})
    kids = _children_of(parsed)
    BASE = ('Part', 'MeshPart', 'WedgePart', 'CornerWedgePart', 'TrussPart')
    parts, stack = [], list(kids.get(ref, []))
    while stack and len(parts) < 80:
        k = stack.pop(0)
        stack = list(kids.get(k, [])) + stack
        if r2c.get(k) in BASE and isinstance(props.get(k, {}).get('CFrame'), dict):
            parts.append(k)
    handle = next(
        (k for k in kids.get(ref, []) if r2c.get(k) in BASE and props[k].get('Name') == 'Handle'),
        parts[0] if parts else None,
    )
    if handle is None:
        return jsonify({'ok': False, 'error': _alang('у Tool нет Handle', 'the Tool has no Handle')})
    hcf = props[handle]['CFrame']
    hp, hr = get_pos(hcf), get_rot_matrix(hcf)

    def rel_cf(cf):  # Handle^-1 * part -> [x, y, z, r00..r22]
        pp, pr = get_pos(cf), get_rot_matrix(cf)
        d = [pp[i] - hp[i] for i in range(3)]
        pos = [sum(hr[r * 3 + i] * d[r] for r in range(3)) for i in range(3)]
        rot = [sum(hr[r * 3 + i] * pr[r * 3 + j] for r in range(3)) for i in range(3) for j in range(3)]
        return [float(v) for v in pos + rot]

    out = []
    for k in parts:
        pr = props[k]
        tr = safe_float(pr.get('Transparency', 0), 0)
        if tr >= 0.99:
            continue  # an invisible Handle
        sz = pr.get('Size') if isinstance(pr.get('Size'), dict) else {}
        size = [safe_float(sz.get('x', 1), 1), safe_float(sz.get('y', 1), 1), safe_float(sz.get('z', 1), 1)]
        mesh = {'kind': 'box'}
        if r2c[k] == 'MeshPart':
            mid = _rbxassetid_num(pr.get('MeshId'))
            if mid:
                mesh = {
                    'kind': 'meshpart',
                    'meshId': mid,
                    'textureId': _rbxassetid_num(pr.get('TextureID') or pr.get('TextureId')),
                }
        else:
            for c in kids.get(k, []):
                if r2c.get(c) == 'SpecialMesh':
                    sp = props[c]
                    mid = _rbxassetid_num(sp.get('MeshId'))
                    if mid:
                        sc, of = sp.get('Scale') or {}, sp.get('Offset') or {}
                        mesh = {
                            'kind': 'special',
                            'meshId': mid,
                            'textureId': _rbxassetid_num(sp.get('TextureId')),
                            'scale': [
                                safe_float(sc.get('x', 1), 1),
                                safe_float(sc.get('y', 1), 1),
                                safe_float(sc.get('z', 1), 1),
                            ],
                            'offset': [
                                safe_float(of.get('x', 0), 0),
                                safe_float(of.get('y', 0), 0),
                                safe_float(of.get('z', 0), 0),
                            ],
                        }
                    break
        shape = pr.get('shape', pr.get('Shape'))
        out.append(
            {
                'ref': k,
                'name': pr.get('Name'),
                'size': size,
                'color': get_part_color(pr),
                'transparency': tr,
                'shape': {0: 'sphere', 2: 'cylinder'}.get(shape, 'box') if r2c[k] == 'Part' else 'box',
                'mesh': mesh,
                'cf': rel_cf(pr['CFrame']),
            }
        )
    if not out:
        return jsonify({'ok': False, 'error': _alang('у Tool нет видимых деталей', 'the Tool has no visible parts')})
    # joints (Motor6D/Weld): the client moves Part1 relative to the Handle when a script changes joint.C0 (a key press etc.)
    joints, st = [], list(kids.get(ref, []))
    while st:
        k = st.pop()
        st.extend(kids.get(k, []))
        if r2c.get(k) in ('Motor6D', 'Weld', 'ManualWeld'):
            try:
                joints.append({'ref': k, 'part0': int(props[k].get('Part0')), 'part1': int(props[k].get('Part1'))})
            except (TypeError, ValueError):
                pass
    grip = props[ref].get('Grip')
    return jsonify(
        {
            'ok': True,
            'cls': 'Tool',
            'name': props[ref].get('Name'),
            'parts': out,
            'joints': joints,
            'grip': _cf12(grip) if isinstance(grip, dict) else None,
        }
    )


@flask_app.route('/api/roblox/me')
def api_roblox_me():
    """The nickname/ID of the account that is signed in (the .ROBLOSECURITY cookie).
    No cookie or it has gone stale — loggedIn=False (the client then draws
    the standard Roblox «noob» instead of the player's avatar)."""
    if _roblox_cookie() is None:
        return jsonify({'ok': True, 'loggedIn': False})
    try:
        d = _rbx_get_json('https://users.roblox.com/v1/users/authenticated')
        uid = d.get('id') if isinstance(d, dict) else None
        if not uid:
            raise RuntimeError(_alang('в ответе нет id', 'no id in the response'))
        return jsonify(
            {
                'ok': True,
                'loggedIn': True,
                'userId': uid,
                'name': d.get('name') or '',
                'displayName': d.get('displayName') or d.get('name') or '',
            }
        )
    except Exception as e:
        # HTTP 401 etc. — the cookie is invalid: we consider that there is no sign-in
        return jsonify({'ok': True, 'loggedIn': False, 'error': str(e)})


PLAY_AVATAR_TTL = (
    7 * 24 * 3600
)  # a week: an avatar changes rarely, while Roblox's generation is slow (up to a minute of waiting). A stale copy is returned later too (allowStale=1) if the refresh failed


def _play_avatar_cache_path(user_id):
    return _asset_cache_dir() / f'play_avatar_{user_id}.json'


@flask_app.route('/api/roblox/play-avatar')
def api_roblox_play_avatar():
    """A 3D avatar for the character in Play (OBJ+MTL+textures as one JSON, without a zip).
    1) userId without bundleUrl — returns the disk cache if it is fresh (or with allowStale=1 — any), otherwise
    {ok, cached: false} (the client then polls /avatar3d/status and
    comes here again with a bundleUrl);
    2) userId + bundleUrl — downloads, puts it into the cache and returns it."""
    import time as _time

    user_id = request.args.get('userId', '').strip()
    if not user_id.isdigit():
        return jsonify({'ok': False, 'error': _alang('userId должен быть числом', 'userId must be a number')}), 400
    cp = _play_avatar_cache_path(user_id)
    try:
        cf = _cache_find(cp)
        allow_stale = (
            request.args.get('allowStale', '') == '1'
        )  # the client asks for a copy of any age (the refresh failed)
        if cf is not None and (allow_stale or _time.time() - cf.stat().st_mtime < PLAY_AVATAR_TTL):
            cached_json = _cache_read_file(cf)
            if cached_json is not None:
                return Response(cached_json, mimetype='application/json')
    except OSError:
        pass
    bundle_url = request.args.get('bundleUrl', '').strip()
    if not bundle_url:
        return jsonify({'ok': True, 'cached': False})
    if not bundle_url.startswith('https://'):
        return jsonify({'ok': False, 'error': _alang('bundleUrl некорректен', 'bundleUrl is invalid')}), 400
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': 'not_logged_in',
                'message': _alang('Сначала войдите в аккаунт Roblox.', 'Sign in to your Roblox account first.'),
            }
        ), 401
    try:
        import concurrent.futures as _cf

        bundle = _rbx_get_json(bundle_url)
        tex_hashes = bundle.get('textures', [])
        with _cf.ThreadPoolExecutor(max_workers=max(2, len(tex_hashes) + 2)) as pool:
            obj_f = pool.submit(_rbx_download_cdn, bundle['obj'])
            mtl_f = pool.submit(_rbx_download_cdn, bundle['mtl'])
            tex_f = [pool.submit(_rbx_download_cdn, h) for h in tex_hashes]
            obj_bytes, mtl_bytes = obj_f.result(), mtl_f.result()
            tex_files = [(_re.sub(r'[^a-zA-Z0-9._-]+', '_', h) + '.png', f.result()) for h, f in zip(tex_hashes, tex_f)]
        # as in /avatar3d/fetch: Roblox writes textures in .mtl without an extension
        mtl_text = mtl_bytes.decode('utf-8', 'replace')
        for h in tex_hashes:
            mtl_text = _re.sub(r'(?<![\w.])' + _re.escape(h) + r'(?!\.\w)', h + '.png', mtl_text)
        payload = {
            'ok': True,
            'cached': True,
            'obj_text': obj_bytes.decode('utf-8', 'replace'),
            'mtl_text': mtl_text,
            'textures': [
                {'name': n, 'data_url': 'data:image/png;base64,' + _b64.b64encode(d).decode('ascii')}
                for n, d in tex_files
            ],
        }
        try:
            for sfx in ('',) + _CACHE_CODEC_SUFFIXES:  # we replace the old entry (in any form) with a new one
                try:
                    cp.with_name(cp.name + sfx).unlink()
                except OSError:
                    pass
            _cache_store(cp, json.dumps(payload).encode('utf-8'), 'application/json')
        except Exception:
            pass
        return jsonify(payload)
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


SERVER_BUILD = '2026-11-10 · tween-easing'  # must match BUILD_LABEL in script.js and --css-build in style.css


@flask_app.route('/api/status')
def api_status():
    parsed = state['parsed']
    return jsonify(
        {
            'ok': True,
            'build': SERVER_BUILD,
            'loaded': parsed is not None,
            'file': state['file_path'],
            'count': len(parsed['referent_to_class']) if parsed else 0,
        }
    )


# Lua Output log files — each Play run writes to its own file under logs/, and
# not only to the browser Output panel (which disappears when the
# tab is closed/the page is refreshed). One JSON entry per line — convenient both
# to look at by eye (less/tail) and to parse with a script if desired.
LOG_DIR = Path(__file__).resolve().parent / 'logs'
_log_state = {'file': None, 'session': None}


def _current_log_path():
    # A new file for every Play session (see 'session' in the request body —
    # the frontend generates one id when Play starts and sends it with every
    # log line of that session), not for each separate entry.
    return _log_state['file']


@flask_app.route('/api/log', methods=['POST'])
def api_log():
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        data = request.get_json(force=True, silent=True) or {}
        session = data.get('session') or 'unknown'
        if _log_state['session'] != session:
            ts = __import__('datetime').datetime.now().strftime('%Y%m%d_%H%M%S')
            _log_state['session'] = session
            _log_state['file'] = LOG_DIR / f'play_{ts}.log'
        line = {
            'time': data.get('time', ''),
            'level': data.get('level', 'print'),
            'source': data.get('source', ''),
            'text': data.get('text', ''),
        }
        with open(_current_log_path(), 'a', encoding='utf-8') as f:
            f.write(json.dumps(line, ensure_ascii=False) + '\n')
        return jsonify({'ok': True})
    except Exception as e:
        # Logging must not fail the game itself — if writing
        # failed (no disk permissions etc.), we just quietly answer ok:false.
        return jsonify({'ok': False, 'error': str(e)}), 200


@flask_app.route('/api/log/list')
def api_log_list():
    try:
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        files = sorted(LOG_DIR.glob('play_*.log'), key=lambda p: p.stat().st_mtime, reverse=True)
        return jsonify({'ok': True, 'files': [f.name for f in files]})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 500


@flask_app.route('/api/log/<path:name>')
def api_log_get(name):
    try:
        # Only play_*.log files from LOG_DIR — we don't serve an arbitrary
        # path on request.
        safe = Path(name).name
        if not safe.startswith('play_') or not safe.endswith('.log'):
            return jsonify({'ok': False, 'error': 'bad name'}), 400
        return send_from_directory(LOG_DIR, safe, mimetype='text/plain')
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 404


# Reading HTML/CSS/JS — previously all three were one file (index.html),
# because of which it grew to almost 10000 lines in one place; now they
# are split into separate files next to app.py (index.html/style.css/
# script.js), and index.html includes them via <link>/<script src>.
with open("index.html", "r", encoding="utf-8") as file:
    HTML_TEMPLATE = file.read()
with open("style.css", "r", encoding="utf-8") as file:
    CSS_TEMPLATE = file.read()
with open("script.js", "r", encoding="utf-8") as file:
    JS_TEMPLATE = file.read()


def _no_cache(resp):
    # index/style/script are read from disk ONCE at start, while a WebView/
    # browser could previously keep an old copy of script.js — after an edit
    # the old version kept working. no-cache forces revalidation.
    resp.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    return resp


def _asset_version():
    import hashlib

    h = hashlib.md5()
    for name in ('script.js', 'style.css'):
        try:
            with open(name, 'rb') as f:
                h.update(f.read())
        except OSError:
            pass
    return h.hexdigest()[:10]


@flask_app.route('/')
def index():
    # ?v=<hash> in the links to script.js/style.css — a WebView can't serve
    # an old copy from its cache after the files are replaced.
    v = _asset_version()
    html = HTML_TEMPLATE.replace('src="script.js"', 'src="script.js?v=%s"' % v).replace(
        'href="style.css"', 'href="style.css?v=%s"' % v
    )
    return _no_cache(Response(html, mimetype='text/html'))


@flask_app.route('/style.css')
def style_css():
    return _no_cache(Response(CSS_TEMPLATE, mimetype='text/css'))


@flask_app.route('/anim.js')
def anim_js():
    try:
        with open('anim.js', 'r', encoding='utf-8') as f:
            src = f.read()
    except OSError:
        src = '/* anim.js not found */'
    return _no_cache(Response(src, mimetype='application/javascript'))


@flask_app.route('/api/anim/rig/<int:ref>')
def api_anim_rig(ref):
    """Joints (Motor6D/Weld) under the object and its saved RSWAnimation script."""
    parsed = state.get('parsed')
    if not parsed:
        return jsonify({'ok': False, 'joints': []})
    r2c, props = parsed['referent_to_class'], parsed['props']
    kids = {}  # fresh map: the cached one misses objects added after loading
    for child, parent in parsed['parent_map'].items():
        kids.setdefault(parent, []).append(child)
    joints, script, stack = [], None, list(kids.get(ref, []))
    while stack:
        k = stack.pop()
        stack.extend(kids.get(k, []))
        p = props.get(k, {})
        if r2c.get(k) == 'Script' and p.get('Name') == 'RSWAnimation' and parsed['parent_map'].get(k) == ref:
            script = {'ref': k, 'source': p.get('Source', '') or ''}
        if r2c.get(k) in ('Motor6D', 'Weld', 'ManualWeld') and isinstance(p.get('C0'), dict):
            try:
                joints.append({'part0': int(p.get('Part0')), 'part1': int(p.get('Part1')), 'c0': _cf12(p['C0'])})
            except (TypeError, ValueError):
                pass
    return jsonify({'ok': True, 'joints': joints, 'script': script})


@flask_app.route('/script.js')
def script_js():
    return _no_cache(Response(JS_TEMPLATE, mimetype='application/javascript'))


# ============ AI ASSISTANT ============
# Any OpenAI-compatible provider (OpenRouter, Groq, Mistral, Ollama,
# Russian aggregators...): the address, key and model are set in the «🤖 AI» panel.
# The key is stored only on the server (it isn't sent to the browser), by default the
# endpoints accept requests only from 127.0.0.1 — the server listens on 0.0.0.0,
# and without this anyone on the local network could spend someone else's key.
# RSW_ASSISTANT_ALLOW_REMOTE=1 lifts this restriction.
try:
    with open("assistant.js", "r", encoding="utf-8") as file:
        ASSISTANT_JS = file.read()
except OSError:  # no file (an old build) — the editor works without the assistant
    ASSISTANT_JS = '/* assistant.js not found */'


# ---------- Roblox Studio Assistant (docs/studio-reference/assistant-api.md) ----------
# An internal, undocumented API: it uses the account session from «Account», the request
# goes over HTTP and the answer arrives over the SignalR userhub WebSocket. It may break at any time.
import uuid

_RBX_AI_URL = 'roblox://studio-assistant'
_RBX_AI_API = 'https://apis.roblox.com//studio-assistant/v1/conversation'  # double slash: as captured
_RBX_AI_HUB = 'realtime-signalr.roblox.com'
_RBX_AI_HUB_SNI = 'apis.roblox.com'  # fallback TLS name; Host stays the hub
_RBX_AI_UA = 'RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)'


class _RbxWS:
    """A small RFC 6455 WebSocket client for SignalR (standard library only)."""

    def __init__(self, sock, buf=b''):
        self.sock, self.buf = sock, buf
        self.initial_messages = []

    @classmethod
    def connect(cls, host, path, cookie, timeout=20):
        import socket, ssl, hashlib

        errors, sock = [], None
        for server_name, tls12 in ((host, False), (host, True), (_RBX_AI_HUB_SNI, False)):
            raw = socket.create_connection((host, 443), timeout=timeout)
            context = ssl.create_default_context()
            if tls12:
                # Some Android/OpenSSL/network combinations fail the default TLS
                # negotiation with an EOF. Retry once with TLS 1.2 before giving up;
                # keep certificate verification and SNI enabled on both attempts.
                context.minimum_version = ssl.TLSVersion.TLSv1_2
                context.maximum_version = ssl.TLSVersion.TLSv1_2
            try:
                sock = context.wrap_socket(raw, server_hostname=server_name)
                break
            except (ssl.SSLError, OSError) as exc:
                # Some networks reset the TLS handshake when the SNI contains
                # "signalr". The same edge routes by the HTTP Host header, and
                # *.roblox.com covers both names, so retry with a neutral SNI.
                errors.append('%s%s: %s' % (server_name, ' TLS1.2' if tls12 else '', exc))
                try:
                    raw.close()
                except OSError:
                    pass
                sock = None
        if sock is None:
            raise OSError('TLS handshake failed (' + '; '.join(errors) + ')')
        sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode('ascii')
        request = (
            'GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
            'Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: %s\r\n'
            'Cache-Control: no-cache\r\nPragma: no-cache\r\nCookie: %s\r\n\r\n' % (path, host, key, _RBX_AI_UA, cookie)
        )
        try:
            sock.sendall(request.encode('ascii'))
            head = b''
            while b'\r\n\r\n' not in head:
                part = sock.recv(4096)
                if not part:
                    raise OSError('SignalR: server closed during WebSocket upgrade')
                head += part
                if len(head) > 65536:
                    raise OSError('SignalR: oversized WebSocket upgrade response')
            head, _, rest = head.partition(b'\r\n\r\n')
            lines = head.decode('latin-1').split('\r\n')
            status = lines[0] if lines else 'HTTP response missing'
            headers = {}
            for line in lines[1:]:
                name, sep, value = line.partition(':')
                if sep:
                    headers[name.strip().lower()] = value.strip()
            if ' 101 ' not in status + ' ':
                raise OSError('SignalR WebSocket upgrade: ' + status)
            expected = base64.b64encode(
                hashlib.sha1((key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode('ascii')).digest()
            ).decode('ascii')
            if headers.get('sec-websocket-accept') != expected:
                raise OSError('SignalR: invalid Sec-WebSocket-Accept in upgrade response')
            return cls(sock, rest)
        except Exception:
            sock.close()
            raise

    def _read(self, n):
        while len(self.buf) < n:
            part = self.sock.recv(max(4096, min(65536, n - len(self.buf))))
            if not part:
                raise OSError('SignalR: WebSocket connection closed')
            self.buf += part
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def send(self, payload, opcode=1):
        data = payload.encode('utf-8') if isinstance(payload, str) else payload
        mask = os.urandom(4)
        n = len(data)
        if n < 126:
            head = struct.pack('!BB', 0x80 | opcode, 0x80 | n)
        elif n < 65536:
            head = struct.pack('!BBH', 0x80 | opcode, 0xFE, n)
        else:
            head = struct.pack('!BBQ', 0x80 | opcode, 0xFF, n)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        self.sock.sendall(head + mask + masked)

    def recv(self):
        message = bytearray()
        while True:
            b0, b1 = self._read(2)
            opcode, size = b0 & 0x0F, b1 & 0x7F
            if size == 126:
                size = struct.unpack('!H', self._read(2))[0]
            elif size == 127:
                size = struct.unpack('!Q', self._read(8))[0]
            if size > 16 * 1024 * 1024:
                raise OSError('SignalR: WebSocket frame exceeds 16 MiB')
            mask = self._read(4) if b1 & 0x80 else None
            data = self._read(size)
            if mask:
                data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
            if opcode == 8:
                try:
                    self.send(data[:125], 8)
                except OSError:
                    pass
                raise OSError('SignalR: server closed the WebSocket')
            if opcode == 9:
                self.send(data, 10)
                continue
            if opcode == 10:
                continue
            if opcode in (0, 1, 2):
                message.extend(data)
                if b0 & 0x80:
                    return message.decode('utf-8', 'replace')

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


def _rbx_ai_connect():
    """Open the SignalR userhub directly.

    The captured Studio traffic supplies a negotiated connection id in its WebSocket URL,
    but this app's POST /userhub/negotiate returns HTTP 404. Do not invent an id:
    try the WebSocket-only (skip-negotiation) route, with and without the trailing slash.
    """
    cookie = _roblox_cookie()
    if not cookie:
        raise OSError('No Roblox session cookie')
    errors = []
    for path in ('/userhub/', '/userhub'):
        ws = None
        try:
            ws = _RbxWS.connect(_RBX_AI_HUB, path, cookie, timeout=20)
            ws.sock.settimeout(15)
            ws.send('{"protocol":"json","version":1}\x1e')
            ack = ws.recv()
            records = [part for part in ack.split('\x1e') if part]
            acknowledged = False
            initial = []
            for part in records:
                try:
                    item = json.loads(part)
                except ValueError:
                    raise OSError('SignalR handshake returned invalid JSON: ' + part[:200])
                if item == {}:
                    acknowledged = True
                elif isinstance(item, dict) and item.get('error'):
                    raise OSError('SignalR handshake: ' + str(item.get('error'))[:300])
                else:
                    initial.append(item)
            if not acknowledged:
                raise OSError('SignalR handshake did not return the expected {} acknowledgement: ' + ack[:300])
            ws.initial_messages = initial
            ws.sock.settimeout(120)
            return ws
        except Exception as exc:
            if ws:
                ws.close()
            errors.append('%s: %s' % (path, exc))
    raise OSError('Direct SignalR WebSocket connection failed; ' + ' | '.join(errors))


def _rbx_ai_body(system, msgs, image=None, thread_id=None):
    """Build the captured Studio Assistant request body.

    thread_id stays stable for the lifetime of one chat; messageId and requestId
    are new for each user turn. firstMessage is true for each new user turn and
    is false only for an automatic tool-result continuation (not implemented here).
    """
    while msgs and msgs[0]['role'] != 'user':
        msgs = msgs[1:]
    if not msgs:
        raise ValueError('Roblox Assistant request has no user message')
    out = [{'role': m['role'], 'content': [{'type': 'text', 'text': m['content']}]} for m in msgs]
    out[-1]['content'].append({'type': 'text', 'text': '<system_reminder>' + system + '</system_reminder>'})
    if image:
        media, _, b64 = image[5:].partition(';base64,')
        out[-1]['content'].append({'type': 'image', 'source': {'type': 'base64', 'media_type': media, 'data': b64}})
    uid = lambda: str(uuid.uuid4())
    try:
        thread_id = str(uuid.UUID(str(thread_id)))
    except (ValueError, TypeError, AttributeError):
        thread_id = uid()
    return {
        'isDebugMode': True,
        'threadId': thread_id,
        'useAgenticMode': False,
        'messageId': uid(),
        'requestId': uid(),
        'newQuotaChecking': True,
        'firstMessage': True,
        'conversation': {
            'system': '',
            'tools': [],
            'messages': out,
            'llm_config': {'parallel_tool_calls': True, 'model': 'auto', 'max_tokens': 16000, 'thinking_mode': 'auto'},
        },
    }


def _rbx_ai_events(ws, request_id):
    """Yield the current request's AssistantPlugin events in sequenceNumber order."""
    pending, want, tail = {}, 0, ''
    queued = list(getattr(ws, 'initial_messages', []))
    ws.initial_messages = []
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        if queued:
            m = queued.pop(0)
        else:
            try:
                raw = ws.recv()
            except Exception as exc:
                raise OSError('SignalR WebSocket receive failed: %s' % exc)
            parts = (tail + raw).split('\x1e')
            tail = parts.pop()
            for part in parts:
                if not part:
                    continue
                try:
                    queued.append(json.loads(part))
                except ValueError:
                    raise OSError('SignalR returned invalid JSON: ' + part[:200])
            if not queued:
                continue
            m = queued.pop(0)

        if not isinstance(m, dict):
            continue
        if m.get('type') == 6:
            ws.send('{"type":6}\x1e')
            yield None
            continue
        if m.get('type') == 7 or m.get('error'):
            raise OSError('SignalR: %s' % m.get('error', 'server closed the connection'))

        args = m.get('arguments') or []
        if m.get('type') != 1 or m.get('target') != 'notification' or len(args) < 2 or args[0] != 'AssistantPlugin':
            continue
        try:
            env = json.loads(args[1])
        except (TypeError, ValueError):
            continue
        if env.get('requestId') != request_id:
            continue
        try:
            sequence = int(env.get('sequenceNumber'))
        except (TypeError, ValueError):
            continue
        pending[sequence] = env.get('event') or {}
        deadline = time.monotonic() + 120
        while want in pending:
            ev = pending.pop(want)
            want += 1
            yield ev
            if ev.get('type') in ('message_stop', 'error', 'stream_error', 'input_token_limit_error', 'client_error'):
                return
    raise OSError('SignalR: timed out waiting for AssistantPlugin notifications')


def _rbx_ai_chat(system, msgs, image=None, thread_id=None):
    def fail(text, code=502):
        return jsonify({'ok': False, 'error': text}), code

    if _roblox_cookie() is None:
        return fail(
            _alang(
                'Войди в аккаунт Roblox (окно «Аккаунт») или выбери другого провайдера в ⚙',
                'Sign in to Roblox («Account» window) or pick another provider in ⚙',
            ),
            400,
        )
    body = _rbx_ai_body(system, msgs, image, thread_id)
    ws = None
    try:
        ws = _rbx_ai_connect()  # before the POST, otherwise the first events are lost
        st, data = _oc_cookie_call(
            'POST',
            _RBX_AI_API,
            body=body,
            headers={
                'User-Agent': _RBX_AI_UA,
                'Requester': 'Client',
                'PlayerCount': '0',
                'Roblox-Place-Id': '0',
                'Roblox-Universe-Id': '0',
            },
        )
        if not 200 <= st < 300:
            raise OSError('HTTP %d: %s' % (st, str(data)[:500]))
    except Exception as e:
        if ws:
            ws.close()
        return fail('Roblox Assistant: %s' % e)
    msg_err = _alang('\n\n[Ошибка Roblox Assistant: %s]', '\n\n[Roblox Assistant error: %s]')

    def gen():
        try:
            for ev in _rbx_ai_events(ws, body['requestId']):
                kind = (ev or {}).get('type')
                delta = (ev or {}).get('delta') or {}
                if delta.get('type') == 'text_delta':
                    yield delta.get('text', '')
                elif ev is None or delta.get('type') == 'thinking_delta':
                    yield '\x1f'
                elif kind and 'error' in kind:
                    yield msg_err % json.dumps(ev, ensure_ascii=False)[:300]
        except Exception as e:
            yield msg_err % e
        finally:
            ws.close()

    return Response(
        gen(), mimetype='text/plain; charset=utf-8', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
    )


# ---------- Agentic mode: Studio tool catalog, agent prompt, turns ----------
import threading
import atexit as _mcp_atexit
import hashlib as _mcp_hashlib
import queue as _mcp_queue

_DM_PROP = {
    'type': 'string',
    'enum': ['Edit', 'Client', 'Server'],
    'description': 'Target DataModel: Edit (the open place), Client or Server (during a playtest).',
}
_DM_REQUIRED = ['datamodel_type']


def _rbx_tool(name, description, props=None, required=None):
    return {
        'name': name,
        'description': description,
        'input_schema': {
            'type': 'object',
            'properties': props or {},
            'required': list(required or []),
        },
    }


def _dm_prop():
    return dict(_DM_PROP)


def _obj(props=None):
    return {'type': 'object', 'properties': props or {}}


def _arr(items=None):
    return {'type': 'array', 'items': items or {'type': 'string'}}


_STR = {'type': 'string'}
_BOOL = {'type': 'boolean'}
_NUM = {'type': 'number'}
_INT = {'type': 'integer'}
_STR_ARR = _arr({'type': 'string'})

# Mirrors the 42-tool catalog captured from Roblox Studio (docs/studio-reference/assistant-api.md).
_RBX_STUDIO_TOOLS = [
    _rbx_tool(
        'studio_upload_image',
        'Upload images from local HTTP/img URLs to Roblox Asset Server and map each imagePath to an assetId.',
        {'imagePaths': _arr(_STR)},
        ['imagePaths'],
    ),
    _rbx_tool(
        'studio_search_game_tree',
        'Explore the game hierarchy with flat JSON filters. path is a slash-separated instance path; '
        'keywords filter by name; instance_type filters by ClassName; head_limit caps the result count.',
        {
            'datamodel_type': _dm_prop(),
            'path': _STR,
            'head_limit': _INT,
            'instance_type': _STR,
            'keywords': _arr(_STR),
            'max_depth': _INT,
        },
        ['datamodel_type'],
    ),
    _rbx_tool(
        'studio_script_search',
        'Fuzzy search scripts by name and return matching script paths.',
        {'keywords': _STR, 'datamodel_type': _dm_prop()},
        ['keywords', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_skill',
        'Retrieve detailed skill/reference knowledge by skill_name.',
        {'skill_name': _STR},
        ['skill_name'],
    ),
    _rbx_tool(
        'studio_multi_edit',
        'Apply multiple edits to one script file at file_path (a script path); can also create a new script when className is given. '
        'Each edit has old_string/new_string or search/replace (optionally replace_all).',
        {
            'file_path': _STR,
            'edits': _arr(
                _obj(
                    {
                        'old_string': _STR,
                        'new_string': _STR,
                        'search': _STR,
                        'replace': _STR,
                        'start_line': _INT,
                        'end_line': _INT,
                        'insert_after_line': _INT,
                        'replace_all': _BOOL,
                    }
                )
            ),
            'datamodel_type': _dm_prop(),
            'className': _STR,
        },
        ['file_path', 'edits', 'datamodel_type'],
    ),
    _rbx_tool('studio_get_console_output', 'Read the Studio output/console log (prints, warnings and errors).', {}),
    _rbx_tool(
        'studio_user_mouse_input',
        'Send mouse actions (move/click/scroll/wait) to the playtest client or a plugin GUI.',
        {'actions': _arr(_obj()), 'datamodel_type': _dm_prop(), 'plugin_gui_id': _STR},
        ['actions', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_auto_setup_avatar',
        'Rig a static Model as an R15 avatar.',
        {
            'enable_additional_head_processing': _BOOL,
            'reduce_triangles': _BOOL,
            'non_humanoid_rigging': _BOOL,
            'r15_plus': _BOOL,
            'decal_to_dynamic_head': _BOOL,
            'setup_type': _STR,
            'instance_path': _STR,
            'align_front_angle': _NUM,
            'classifications': _arr(),
            'async': _BOOL,
        },
    ),
    _rbx_tool(
        'studio_from_history',
        'Recall content from compacted conversation history.',
        {'key': _STR, 'type': _STR},
        ['key', 'type'],
    ),
    _rbx_tool(
        'studio_complete_todo_items',
        'Mark persistent plan todo items completed (1-based indices).',
        {'indices': _arr(_INT)},
        ['indices'],
    ),
    _rbx_tool(
        'studio_ask_questions',
        'Ask the user structured questions and collect answers. questions is an array of objects with a question text and options.',
        {'questions': _arr(_obj({'question': _STR, 'options': _arr(_STR), 'header': _STR})), 'skipReview': _BOOL},
        ['questions'],
    ),
    _rbx_tool(
        'studio_execute_luau',
        'Execute Luau code in the Edit/Client/Server DataModel and return its result (use return ... to return a value). '
        'The code runs with access to workspace, game, script and the Roblox API.',
        {'code': _STR, 'datamodel_type': _dm_prop(), 'timeout': _NUM},
        ['code', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_inspect_instance',
        'Inspect an instance: its class, properties, attributes and children. path is a slash-separated instance path.',
        {'path': _STR, 'datamodel_type': _dm_prop()},
        ['path', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_store_image', 'Load a local image and return an IMAGEID_<id> URI.', {'filePath': _STR}, ['filePath']
    ),
    _rbx_tool(
        'studio_http_get',
        'HTTP GET content from a URL, optionally searching it for a keyword.',
        {'url': _STR, 'return_full': _BOOL, 'context_lines': _INT, 'query': _STR},
        ['url'],
    ),
    _rbx_tool(
        'studio_character_navigation',
        'Navigate the playtest character to a position (x,y,z) or to an instance_path.',
        {
            'datamodel_type': _dm_prop(),
            'x': _NUM,
            'y': _NUM,
            'z': _NUM,
            'speed_multiplier': _NUM,
            'instance_path': _STR,
        },
        ['datamodel_type'],
    ),
    _rbx_tool(
        'studio_list_plugin_actions', 'List Studio toggle actions (plugins/settings/tools) with ids and state.', {}
    ),
    _rbx_tool('studio_list_plugin_guis', 'List visible plugin GUIs/widgets.', {}),
    _rbx_tool(
        'studio_save_place',
        'Save the place open in Roblox Studio, the same way the user pressing Ctrl+S would. Never publishes.',
        {'notes': _STR},
    ),
    _rbx_tool(
        'studio_script_read',
        'Read a script with line numbers.',
        {
            'target_file': _STR,
            'datamodel_type': _dm_prop(),
            'start_line_one_indexed': _INT,
            'end_line_one_indexed_inclusive': _INT,
            'should_read_entire_file': _BOOL,
        },
        ['target_file', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_generate_animation_from_video',
        'Convert a local .mp4/.mov video into a KeyframeSequence.',
        {'video_path': _STR, 'datamodel_type': _dm_prop(), 'instance_path': _STR},
        ['video_path', 'datamodel_type'],
    ),
    _rbx_tool('studio_start_stop_play', 'Start or stop a playtest.', {'is_start': _BOOL}, ['is_start']),
    _rbx_tool(
        'studio_create_skill',
        'Create and publish a custom skill.',
        {'skill_name': _STR, 'skill_description': _STR, 'skill_body': _STR},
        ['skill_name', 'skill_description', 'skill_body'],
    ),
    _rbx_tool(
        'studio_subagent',
        'Launch a specialized subagent.',
        {'task': _STR, 'description': _STR, 'subagent_type': _STR},
        ['task', 'description', 'subagent_type'],
    ),
    _rbx_tool(
        'studio_get_studio_state',
        'Get the play state (whether a playtest is running) and the available DataModel types.',
        {},
    ),
    _rbx_tool(
        'studio_generate_texture',
        'AI re-texture a MeshPart/Model.',
        {
            'model': _STR,
            'keepExistingUv': _BOOL,
            'textPrompt': _STR,
            'async': _BOOL,
            'instance_path': _STR,
            'hintImage': _STR,
        },
    ),
    _rbx_tool(
        'studio_generate_scene',
        'AI-generate a scene from text/images.',
        {
            'textPrompt': _STR,
            'images': _arr(),
            'boundingBoxSize': _arr(_NUM),
            'boundingBoxPosition': _arr(_NUM),
            'useMeshGen': _BOOL,
            'async': _BOOL,
        },
    ),
    _rbx_tool(
        'studio_open_plugin',
        'Toggle a Studio plugin action/window.',
        {'plugin_id': _STR, 'item_id': _STR, 'plugin_type': _STR, 'data_model': _STR, 'open': _BOOL},
        ['plugin_id', 'item_id'],
    ),
    _rbx_tool(
        'studio_script_grep',
        'Search all script contents for query (capped at 50 matches).',
        {'query': _STR, 'datamodel_type': _dm_prop()},
        ['query', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_wait_job_finished',
        'Wait for a background job to reach a terminal state.',
        {'jobId': _STR, 'timeout': _NUM},
        ['jobId'],
    ),
    _rbx_tool(
        'studio_generate_procedural_model',
        'Create a ProceduralModel from a prompt/image.',
        {'prompt': _STR, 'attachedImageUri': _STR, 'partNames': _arr(_STR), 'async': _BOOL, 'segmentation': _BOOL},
        ['prompt'],
    ),
    _rbx_tool(
        'studio_generate_animation',
        'Generate an R15+ animation or upscale an R6 animation.',
        {
            'textPrompt': _STR,
            'datamodel_type': _dm_prop(),
            'duration': _NUM,
            'instance_path': _STR,
            'inputAssetId': _STR,
        },
    ),
    _rbx_tool(
        'studio_segment_mesh',
        'Split a mesh into up to 5 named sub-parts.',
        {'parts': _arr(), 'instance_path': _STR},
        ['parts'],
    ),
    _rbx_tool(
        'studio_update_plan',
        'Update an existing persistent plan.',
        {'planId': _STR, 'completeDescription': _STR, 'todo': _arr(), 'summary': _STR, 'title': _STR},
        ['planId'],
    ),
    _rbx_tool(
        'studio_generate_material',
        'Generate a material variant and return its BaseMaterial/Name.',
        {
            'materialPattern': _STR,
            'materialId': _STR,
            'baseMaterial': _STR,
            'materialDescription': _STR,
            'async': _BOOL,
        },
        ['materialPattern', 'materialId', 'baseMaterial', 'materialDescription'],
    ),
    _rbx_tool(
        'studio_generate_avatar',
        'Generate and insert a rigged R15 avatar.',
        {
            'textPrompt': _STR,
            'attachedImageUri': _STR,
            'async': _BOOL,
            'r15Plus': _BOOL,
            'avatarName': _STR,
            'dynamicHead': _BOOL,
            'pipelineName': _STR,
        },
        ['textPrompt'],
    ),
    _rbx_tool(
        'studio_user_keyboard_input',
        'Send keyboard/text input during a playtest or to a plugin window.',
        {'actions': _arr(_obj()), 'datamodel_type': _dm_prop(), 'plugin_gui_id': _STR},
        ['actions', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_video_capture',
        'Start or stop recording playtest video.',
        {'is_start': _BOOL, 'datamodel_type': _dm_prop()},
        ['is_start', 'datamodel_type'],
    ),
    _rbx_tool(
        'studio_generate_mesh',
        'Generate a textured 3D mesh from text/image.',
        {
            'maxTriangles': _INT,
            'partNames': _arr(_STR),
            'size': _arr(_NUM),
            'textPrompt': _STR,
            'segmentation': _BOOL,
            'async': _BOOL,
            'hintImage': _STR,
        },
    ),
    _rbx_tool(
        'studio_search_asset',
        'Search Creator Store and Creator Inventory assets.',
        {
            'tags': _arr(_STR),
            'verifiedCreatorsOnly': _BOOL,
            'excludeSources': _arr(_STR),
            'maxPriceCents': _INT,
            'maxResults': _INT,
            'facets': _arr(_STR),
            'groupId': _STR,
            'includeSources': _arr(_STR),
            'scope': _STR,
            'groupName': _STR,
            'audioMinDuration': _NUM,
            'audioMaxDuration': _NUM,
            'priceFilter': _STR,
            'query': _STR,
            'minPriceCents': _INT,
            'assetType': _STR,
        },
    ),
    _rbx_tool(
        'studio_edit_skill',
        'Edit a user-created skill.',
        {'skill_name': _STR, 'new_name': _STR, 'new_description': _STR, 'new_skill_body': _STR},
        ['skill_name'],
    ),
    _rbx_tool(
        'studio_insert_asset',
        'Insert an asset by numeric Roblox asset ID into the scene (parentPath defaults to Workspace).',
        {'assetId': _STR, 'datamodel_type': _dm_prop(), 'parentPath': _STR, 'assetName': _STR, 'assetType': _STR},
        ['assetId', 'datamodel_type'],
    ),
]

_RBX_AGENT_SYSTEM = {
    'ru': (
        "Ты ИИ-ассистент веб-редактора Roblox Studio (клон на Flask). Ты работаешь в открытом месте через "
        "настоящие вызовы инструментов (tools): просмотр дерева и свойств, чтение/поиск/редактирование скриптов, "
        "создание и изменение объектов, запуск Luau и playtest, сохранение места, а также MCP-инструменты. "
        "Меняй сцену и скрипты сам через инструменты, не проси пользователя делать это вручную и не пиши блоки "
        "rbx-actions. Используй только реальный Roblox API.\n"
        "Отвечай на языке пользователя, кратко и по делу. Рассуждай про себя: не выводи черновики и планы "
        "рассуждений. Ты не модератор: никаких меток и оценок безопасности (User Safety, Response Safety и т.п.).\n"
        "Контекст редактора ниже — источник правды о сцене и открытом скрипте. Если данных не хватает, сначала "
        "посмотри их инструментами (studio_inspect_instance, studio_search_game_tree, studio_script_read и т.п.), "
        "а если вопрос всё же неясен — задай один уточняющий вопрос. Для проверки кода можно запустить playtest "
        "(studio_start_stop_play) и прочитать вывод (studio_get_console_output). После изменения сцены или скриптов "
        "кратко сообщи, что сделано. Если инструмент вернул ошибку — исправь причину и повтори, либо объясни пользователю."
    ),
    'en': (
        "You are the AI assistant built into a web-based Roblox Studio editor (a Flask clone). You work on the open "
        "place through real tool calls: inspect the hierarchy and properties, read/search/edit scripts, create and "
        "modify instances, run Luau and playtests, save the place, and call MCP tools. Make scene and script changes "
        "yourself through the tools; never ask the user to do them by hand and never emit rbx-actions blocks. "
        "Use only the real Roblox API.\n"
        "Reply in the user's language, concisely and to the point. Think silently: do not write out drafts or "
        "reasoning plans. You are not a moderator: no safety labels or ratings (User Safety, Response Safety, etc.).\n"
        "The editor context below is the source of truth about the scene and the open script. If data is missing, "
        "look it up with tools first (studio_inspect_instance, studio_search_game_tree, studio_script_read, etc.); "
        "if the request is still unclear, ask one clarifying question. To test code you can start a playtest "
        "(studio_start_stop_play) and read the output (studio_get_console_output). After changing the scene or scripts, "
        "briefly state what was done. If a tool returns an error, fix the cause and retry, or explain it to the user."
    ),
}

_AI_TURNS = {}
_AI_TURNS_LOCK = threading.Lock()
_AI_TURN_TTL = 900
_AI_TURN_MAX = 16
_AI_TURN_MAX_ROUNDS = 12
_AI_TOOL_RESULT_MAX = 60000


def _assistant_cfg_path():
    p = os.environ.get('RSW_ASSISTANT_CONFIG')
    if p:
        return Path(p)
    try:
        return Path.home() / '.rsw_assistant.json'
    except Exception:
        return Path(__file__).parent / '.rsw_assistant.json'


def _assistant_load():
    cfg = {'base_url': _RBX_AI_URL, 'api_key': '', 'model': 'auto', 'mcp': {}}
    try:
        with open(_assistant_cfg_path(), 'r', encoding='utf-8') as f:
            saved = json.load(f)
        if not isinstance(saved, dict):
            return cfg
        for k in ('base_url', 'api_key', 'model'):
            if isinstance(saved.get(k), str):
                cfg[k] = saved[k]
        if 'mcp' in saved:
            try:
                cfg['mcp'] = _mcp_parse_config(saved.get('mcp'))
            except ValueError:
                cfg['mcp'] = {}
    except (OSError, ValueError):
        pass
    return cfg


def _assistant_save(cfg):
    path = _assistant_cfg_path()
    data = {}
    try:
        with open(path, 'r', encoding='utf-8') as f:
            old = json.load(f)
        if isinstance(old, dict):
            data = old  # keep unknown fields written by future versions
    except (OSError, ValueError):
        pass
    for k in ('base_url', 'api_key', 'model'):
        if k in cfg:
            data[k] = cfg[k]
    data.setdefault('base_url', _RBX_AI_URL)
    data.setdefault('api_key', '')
    data.setdefault('model', 'auto')
    if isinstance(cfg.get('mcp'), dict):
        data['mcp'] = cfg['mcp']
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _alang(ru, en):
    """A message in the interface language (the X-Lang header sent by the frontend).
    Outside a request (background threads, startup) English is used."""
    try:
        lang = (request.headers.get('X-Lang') or '').lower()
    except RuntimeError:
        lang = ''
    return ru if lang.startswith('ru') else en


def _assistant_guard():
    if os.environ.get('RSW_ASSISTANT_ALLOW_REMOTE') == '1':
        return None
    if request.remote_addr in ('127.0.0.1', '::1', '::ffff:127.0.0.1'):
        return None
    return jsonify(
        {
            'ok': False,
            'error': _alang(
                'Ассистент доступен только с этого устройства', 'The assistant is only available from this device'
            ),
        }
    ), 403


def _assistant_http(url, key, payload=None, timeout=120):
    headers = {'User-Agent': 'roblox-studio-web/1.0', 'Accept': 'application/json'}
    data = None
    if payload is not None:
        headers['Content-Type'] = 'application/json'
        data = json.dumps(payload).encode('utf-8')
    if key:
        headers['Authorization'] = 'Bearer ' + key
    return _req.urlopen(_req.Request(url, data=data, headers=headers), timeout=timeout)


def _assistant_error(e):
    if isinstance(e, _urlerr.HTTPError):
        try:
            body = e.read()[:500].decode('utf-8', 'replace')
        except Exception:
            body = ''
        return 'HTTP %d: %s' % (e.code, body)
    return str(e)


# ---------- MCP client (standard library only: stdio JSON-RPC and Streamable HTTP) ----------
import re as _mcp_re

_MCP_PROTOCOL = '2025-03-26'
_MCP_CATALOG_TTL = 60.0
_MCP_CACHE = {'key': None, 'ts': 0.0, 'servers': [], 'tools': [], 'map': {}}
_MCP_LOCK = threading.RLock()
_MCP_STDIO = {}


def _mcp_server_key(name):
    return _mcp_re.sub(r'[^A-Za-z0-9_-]', '_', str(name))


def _mcp_tool_key(tool):
    return _mcp_re.sub(r'[^A-Za-z0-9_-]', '_', str(tool))


def _mcp_full_name(server, tool):
    return 'mcp__' + _mcp_server_key(server) + '__' + _mcp_tool_key(tool)


def _mcp_norm_spec(name, spec):
    if not isinstance(spec, dict):
        raise ValueError('%s: server config must be an object' % name)
    raw_timeout = spec.get('timeout')
    try:
        timeout = float(raw_timeout) if raw_timeout is not None else 30.0
    except (TypeError, ValueError):
        timeout = 30.0
    if timeout != timeout or timeout <= 0:
        timeout = 30.0
    timeout = max(5.0, min(300.0, timeout))
    url = spec.get('url')
    if isinstance(url, str) and url.strip():
        url = url.strip()
        if len(url) > 2048:
            raise ValueError('%s: url is too long' % name)
        try:
            pu = _urlparse.urlparse(url)
        except Exception:
            raise ValueError('%s: invalid url' % name)
        if pu.scheme not in ('http', 'https') or not pu.hostname:
            raise ValueError('%s: url must be http:// or https://' % name)
        headers = {}
        raw_h = spec.get('headers')
        if raw_h is not None:
            if not isinstance(raw_h, dict):
                raise ValueError('%s: headers must be an object' % name)
            for k, v in list(raw_h.items())[:64]:
                if isinstance(k, str) and k.strip() and isinstance(v, (str, int, float, bool)):
                    headers[k.strip()[:200]] = str(v)[:4096]
        return {'url': url, 'headers': headers, 'timeout': timeout}
    cmd = spec.get('command')
    args = spec.get('args')
    if isinstance(cmd, list):
        parts = [str(x) for x in cmd[:128]]
        if not parts:
            raise ValueError('%s: empty command' % name)
        cmd, args = parts[0], parts[1:] + ([str(x) for x in args] if isinstance(args, list) else [])
    if not isinstance(cmd, str) or not cmd.strip():
        raise ValueError('%s: command or url is required' % name)
    if len(cmd) > 512 or '\x00' in cmd:
        raise ValueError('%s: invalid command' % name)
    if args is None:
        args = []
    if not isinstance(args, list) or len(args) > 128:
        raise ValueError('%s: args must be an array (max 128)' % name)
    args = [str(a)[:4096] for a in args]
    env = {}
    raw_e = spec.get('env')
    if raw_e is not None:
        if not isinstance(raw_e, dict):
            raise ValueError('%s: env must be an object' % name)
        for k, v in list(raw_e.items())[:64]:
            if isinstance(k, str) and k.strip() and isinstance(v, (str, int, float, bool)):
                env[k.strip()[:200]] = str(v)[:4096]
    return {'command': cmd.strip(), 'args': args, 'env': env, 'timeout': timeout}


def _mcp_parse_config(raw):
    if raw is None or raw == '':
        return {}
    if isinstance(raw, str):
        txt = raw.strip()
        if not txt:
            return {}
        try:
            raw = json.loads(txt)
        except ValueError as e:
            raise ValueError('invalid JSON: %s' % str(e)[:200])
    if not isinstance(raw, dict):
        raise ValueError('the MCP config must be a JSON object')
    src = raw.get('mcpServers') if isinstance(raw.get('mcpServers'), dict) else raw
    if not isinstance(src, dict):
        raise ValueError('the MCP config must be an object')
    out = {}
    for i, (name, spec) in enumerate(src.items()):
        if i >= 32:
            raise ValueError('too many MCP servers (max 32)')
        if not isinstance(name, str) or not name.strip() or len(name) > 64 or any(ord(c) < 32 for c in name):
            raise ValueError('invalid MCP server name')
        out[name.strip()] = _mcp_norm_spec(name.strip(), spec)
    return out


def _mcp_mask_url(url):
    s = str(url or '')
    m = _mcp_re.match(r'^([A-Za-z][A-Za-z0-9+.-]*://)([^/?#]*)(.*)$', s)
    if m:
        auth = m.group(2)
        if '@' in auth:
            hostport = auth.rsplit('@', 1)[1]
            s = m.group(1) + '***@' + hostport + m.group(3)
    head, fsep, frag = s.partition('#')
    if fsep:
        head += '#***' if frag else '#'
    pre, qsep, q = head.partition('?')
    if qsep:
        parts = []
        for seg in q.split('&'):
            if '=' in seg:
                parts.append(seg.split('=', 1)[0] + '=***')
            elif seg:
                parts.append('***')
            else:
                parts.append(seg)
        head = pre + '?' + '&'.join(parts)
    return head


def _mcp_unmask_url(new, old):
    new, old = str(new or ''), str(old or '')
    nm = _mcp_re.match(r'^([A-Za-z][A-Za-z0-9+.-]*://)([^/?#]*)(.*)$', new)
    om = _mcp_re.match(r'^([A-Za-z][A-Za-z0-9+.-]*://)([^/?#]*)(.*)$', old)
    if nm and nm.group(2).startswith('***@') and om and '@' in om.group(2):
        userinfo = om.group(2).rsplit('@', 1)[0]
        new = nm.group(1) + userinfo + '@' + nm.group(2)[4:] + nm.group(3)
    old_head, old_fs, old_frag = old.partition('#')
    new_head, new_fs, new_frag = new.partition('#')
    if new_fs and new_frag == '***' and old_fs:
        new_head += '#' + old_frag
    npre, nqs, nq = new_head.partition('?')
    opre, oqs, oq = old_head.partition('?')
    if nqs:
        old_map = {}
        old_order = []
        if oqs:
            for seg in oq.split('&'):
                if '=' in seg:
                    k, v = seg.split('=', 1)
                    old_map[k] = v
                    old_order.append(v)
        parts = []
        pos = 0
        for seg in nq.split('&'):
            if '=' in seg:
                k, v = seg.split('=', 1)
                if v == '***':
                    if k in old_map:
                        v = old_map[k]
                    elif pos < len(old_order):
                        v = old_order[pos]
                parts.append(k + '=' + v)
                pos += 1
            else:
                parts.append(old_order[0] if seg == '***' and old_order else seg)
        new_head = npre + '?' + '&'.join(parts)
    return new_head


def _mcp_unmask_config(norm, old):
    old = old if isinstance(old, dict) else {}
    for name, spec in norm.items():
        ospec = old.get(name) if isinstance(old.get(name), dict) else {}
        if 'url' in spec:
            spec['url'] = _mcp_unmask_url(spec.get('url', ''), ospec.get('url', ''))
            oh = ospec.get('headers') if isinstance(ospec.get('headers'), dict) else {}
            for k, v in list((spec.get('headers') or {}).items()):
                if v == '***':
                    if k in oh:
                        spec['headers'][k] = oh[k]
                    else:
                        spec['headers'].pop(k, None)
        else:
            oe = ospec.get('env') if isinstance(ospec.get('env'), dict) else {}
            for k, v in list((spec.get('env') or {}).items()):
                if v == '***':
                    if k in oe:
                        spec['env'][k] = oe[k]
                    else:
                        spec['env'].pop(k, None)
    return norm


def _mcp_masked_config(mcp):
    out = {}
    for name, spec in (mcp or {}).items():
        if not isinstance(spec, dict):
            continue
        if 'url' in spec:
            out[name] = {
                'url': _mcp_mask_url(spec.get('url', '')),
                'headers': {k: '***' for k in (spec.get('headers') or {})},
                'timeout': spec.get('timeout', 30),
            }
        else:
            out[name] = {
                'command': spec.get('command', ''),
                'args': list(spec.get('args') or []),
                'env': {k: '***' for k in (spec.get('env') or {})},
                'timeout': spec.get('timeout', 30),
            }
    return json.dumps(out, ensure_ascii=False, indent=2)


def _mcp_sanitize(err, spec=None):
    s = str(err or '')
    s = _mcp_re.sub(r'https?://[^\s\'"<>]+', lambda m: _mcp_mask_url(m.group(0)), s)
    vals = []
    if isinstance(spec, dict):
        vals += list((spec.get('headers') or {}).values())
        vals += list((spec.get('env') or {}).values())
        try:
            pu = _urlparse.urlparse(spec.get('url') or '')
            if pu.password:
                vals.append(pu.password)
            if pu.username:
                vals.append(pu.username)
            for _k, v in _urlparse.parse_qsl(pu.query, keep_blank_values=True):
                if v:
                    vals.append(v)
        except Exception:
            pass
    for v in vals:
        if isinstance(v, str) and len(v) >= 4:
            s = s.replace(v, '***')
    return s[:600]


class _McpStdio:
    """A persistent stdio MCP server: newline-delimited JSON-RPC, one process per server."""

    def __init__(self, name, spec):
        self.name = name
        self.spec = spec
        self.sig = json.dumps(spec, sort_keys=True, ensure_ascii=False)
        self.proc = None
        self.q = None
        self.reader = None
        self.ready = False
        self._id = 0
        self.lock = threading.RLock()
        self.op_lock = threading.RLock()

    def _start(self):
        import subprocess

        if self.proc is not None and self.proc.poll() is None:
            return
        env = dict(os.environ)
        for k, v in (self.spec.get('env') or {}).items():
            env[str(k)] = str(v)
        self.proc = subprocess.Popen(
            [self.spec['command']] + list(self.spec.get('args') or []),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            env=env,
            bufsize=0,
        )
        self.q = _mcp_queue.Queue()

        def reader(proc=self.proc, q=self.q):
            try:
                while True:
                    line = proc.stdout.readline()
                    if not line:
                        break
                    q.put(line)
            except Exception:
                pass
            try:
                q.put(None)
            except Exception:
                pass

        self.reader = threading.Thread(target=reader, daemon=True)
        self.reader.start()
        self.ready = False

    def _send(self, obj):
        data = (json.dumps(obj, ensure_ascii=False) + '\n').encode('utf-8')
        self.proc.stdin.write(data)
        self.proc.stdin.flush()

    def _recv_id(self, want, deadline):
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                raise OSError('MCP server %s timed out' % self.name)
            try:
                line = self.q.get(timeout=left)
            except _mcp_queue.Empty:
                raise OSError('MCP server %s timed out' % self.name)
            if line is None:
                raise OSError('MCP server %s closed stdout' % self.name)
            try:
                msg = json.loads(line.decode('utf-8', 'replace'))
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            if 'id' in msg and msg.get('method') and 'result' not in msg and 'error' not in msg:
                # server -> client request: answer ping, reject the rest
                try:
                    if msg.get('method') == 'ping':
                        self._send({'jsonrpc': '2.0', 'id': msg['id'], 'result': {}})
                    else:
                        self._send(
                            {
                                'jsonrpc': '2.0',
                                'id': msg['id'],
                                'error': {'code': -32601, 'message': 'Method not found'},
                            }
                        )
                except Exception:
                    pass
                continue
            if msg.get('id') == want:
                if msg.get('error'):
                    err = msg['error']
                    raise OSError(str(err.get('message') if isinstance(err, dict) else err))
                res = msg.get('result')
                return res if isinstance(res, dict) else {}

    def request(self, method, params=None, timeout=None):
        with self.lock:
            self._start()
            self._id += 1
            rid = self._id
            self._send({'jsonrpc': '2.0', 'id': rid, 'method': method, 'params': params or {}})
            return self._recv_id(rid, time.monotonic() + float(timeout or self.spec.get('timeout') or 30))

    def notify(self, method, params=None):
        with self.lock:
            self._start()
            self._send({'jsonrpc': '2.0', 'method': method, 'params': params or {}})

    def _ensure_init(self):
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self._start()
            if not self.ready:
                self.request(
                    'initialize',
                    {
                        'protocolVersion': _MCP_PROTOCOL,
                        'capabilities': {},
                        'clientInfo': {'name': 'roblox-studio-web', 'version': '1.0'},
                    },
                )
                try:
                    self.notify('notifications/initialized', {})
                except Exception:
                    pass
                self.ready = True

    def list_tools(self):
        with self.op_lock:
            self._ensure_init()
            tools = []
            cursor = None
            for _ in range(20):
                res = self.request('tools/list', {'cursor': cursor} if cursor else {})
                for t in res.get('tools') or []:
                    if isinstance(t, dict):
                        tools.append(t)
                cursor = res.get('nextCursor')
                if not cursor:
                    break
            return tools

    def call_tool(self, name, args):
        with self.op_lock:
            self._ensure_init()
            return self.request('tools/call', {'name': name, 'arguments': args if isinstance(args, dict) else {}})

    def close(self):
        p = self.proc
        self.proc = None
        self.ready = False
        if p is not None:
            try:
                if p.stdin:
                    p.stdin.close()
            except Exception:
                pass
            try:
                p.terminate()
            except Exception:
                pass
            try:
                p.wait(timeout=2)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass
        try:
            if self.q is not None:
                self.q.put(None)
        except Exception:
            pass


def _mcp_stdio(name, spec):
    with _MCP_LOCK:
        sig = json.dumps(spec, sort_keys=True, ensure_ascii=False)
        cur = _MCP_STDIO.get(name)
        if cur is not None and cur.sig == sig:
            return cur
        if cur is not None:
            cur.close()
        inst = _McpStdio(name, spec)
        _MCP_STDIO[name] = inst
        return inst


def _mcp_stdio_close(names=None):
    with _MCP_LOCK:
        targets = list(_MCP_STDIO) if names is None else [n for n in names if n in _MCP_STDIO]
        for n in targets:
            inst = _MCP_STDIO.pop(n, None)
            if inst is not None:
                inst.close()


def _mcp_stdio_drop(name):
    with _MCP_LOCK:
        inst = _MCP_STDIO.pop(name, None)
    if inst is not None:
        inst.close()


def _mcp_cache_clear():
    with _MCP_LOCK:
        _MCP_CACHE.update({'key': None, 'ts': 0.0, 'servers': [], 'tools': [], 'map': {}})


def _mcp_atexit_cleanup():
    try:
        _mcp_stdio_close()
    except Exception:
        pass


_mcp_atexit.register(_mcp_atexit_cleanup)


def _mcp_http_rpc(spec, method, params=None, session=None, notify=False, rid=1, protocol=_MCP_PROTOCOL):
    url = spec['url']
    timeout = float(spec.get('timeout') or 30)
    headers = {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'User-Agent': 'roblox-studio-web/1.0',
        'MCP-Protocol-Version': protocol,
    }
    for k, v in (spec.get('headers') or {}).items():
        headers[str(k)] = str(v)
    if session:
        headers['Mcp-Session-Id'] = session
    obj = {'jsonrpc': '2.0', 'method': method}
    if params is not None:
        obj['params'] = params
    if not notify:
        obj['id'] = rid
    data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
    rq = _req.Request(url, data=data, headers=headers, method='POST')
    try:
        resp = _req.urlopen(rq, timeout=timeout)
    except _urlerr.HTTPError as e:
        try:
            e.read(256)
        except Exception:
            pass
        raise OSError('HTTP %d' % e.code)
    with resp:
        sess = resp.headers.get('Mcp-Session-Id') or session
        if notify:
            try:
                resp.read(65536)
            except Exception:
                pass
            return None, sess
        ctype = (resp.headers.get('Content-Type') or '').lower()
        if 'text/event-stream' in ctype:
            data_lines = []

            def take_event():
                if not data_lines:
                    return None
                try:
                    msg = json.loads('\n'.join(data_lines))
                except ValueError:
                    msg = None
                data_lines[:] = []
                return msg

            while True:
                raw = resp.readline()
                if not raw:
                    msg = take_event()
                    if isinstance(msg, dict) and msg.get('id') == rid:
                        if msg.get('error'):
                            err = msg['error']
                            raise OSError(str(err.get('message') if isinstance(err, dict) else err))
                        res = msg.get('result')
                        return (res if isinstance(res, dict) else {}), sess
                    break
                line = raw.decode('utf-8', 'replace').rstrip('\r\n')
                if line == '':
                    msg = take_event()
                    if isinstance(msg, dict) and msg.get('id') == rid:
                        if msg.get('error'):
                            err = msg['error']
                            raise OSError(str(err.get('message') if isinstance(err, dict) else err))
                        res = msg.get('result')
                        return (res if isinstance(res, dict) else {}), sess
                    continue
                if line.startswith('data:'):
                    data_lines.append(line[5:].lstrip(' '))
                elif line.startswith('{') and not data_lines:
                    data_lines.append(line)
            raise OSError('MCP SSE stream ended without a response')
        raw = resp.read()
        try:
            j = json.loads(raw.decode('utf-8', 'replace'))
        except ValueError:
            raise OSError('MCP server returned invalid JSON')
        msgs = j if isinstance(j, list) else [j]
        for msg in msgs:
            if isinstance(msg, dict) and msg.get('id') == rid:
                if msg.get('error'):
                    err = msg['error']
                    raise OSError(str(err.get('message') if isinstance(err, dict) else err))
                res = msg.get('result')
                return (res if isinstance(res, dict) else {}), sess
        raise OSError('MCP server returned no matching response')


def _mcp_http_open(spec, fn):
    res, sess = _mcp_http_rpc(
        spec,
        'initialize',
        {
            'protocolVersion': _MCP_PROTOCOL,
            'capabilities': {},
            'clientInfo': {'name': 'roblox-studio-web', 'version': '1.0'},
        },
    )
    proto = _MCP_PROTOCOL
    if isinstance(res, dict) and isinstance(res.get('protocolVersion'), str) and res['protocolVersion']:
        proto = res['protocolVersion']
    try:
        _mcp_http_rpc(spec, 'notifications/initialized', {}, sess, notify=True, protocol=proto)
    except Exception:
        pass
    return fn(sess, proto)


def _mcp_http_list_tools(spec):
    def run(sess, proto):
        tools = []
        cursor = None
        rid = 2
        for _ in range(20):
            res, _sess = _mcp_http_rpc(
                spec, 'tools/list', {'cursor': cursor} if cursor else {}, sess, False, rid, proto
            )
            rid += 1
            for t in res.get('tools') or []:
                if isinstance(t, dict):
                    tools.append(t)
            cursor = res.get('nextCursor')
            if not cursor:
                break
        return tools

    return _mcp_http_open(spec, run)


def _mcp_http_call_tool(spec, name, args):
    def run(sess, proto):
        res, _sess = _mcp_http_rpc(
            spec,
            'tools/call',
            {
                'name': name,
                'arguments': args if isinstance(args, dict) else {},
            },
            sess,
            False,
            2,
            proto,
        )
        return res

    return _mcp_http_open(spec, run)


def _mcp_list_server_tools(sname, spec):
    if 'url' in spec:
        return _mcp_http_list_tools(spec)
    inst = _mcp_stdio(sname, spec)
    try:
        return inst.list_tools()
    except Exception:
        _mcp_stdio_drop(sname)
        raise


def _mcp_config_key(mcp):
    try:
        return _mcp_hashlib.sha256(
            json.dumps(mcp or {}, sort_keys=True, ensure_ascii=False).encode('utf-8')
        ).hexdigest()
    except Exception:
        return repr(mcp)


def _mcp_catalog(cfg=None, refresh=False):
    if cfg is None:
        cfg = _assistant_load()
    mcp = (cfg or {}).get('mcp') if isinstance(cfg, dict) else {}
    if not isinstance(mcp, dict):
        mcp = {}
    key = _mcp_config_key(mcp)
    now = time.time()
    if not refresh:
        with _MCP_LOCK:
            c = _MCP_CACHE
            if c.get('key') == key and now - c.get('ts', 0.0) < _MCP_CATALOG_TTL:
                return {'servers': list(c['servers']), 'tools': list(c['tools']), 'map': dict(c['map'])}
    servers, tools, tmap = [], [], {}
    for sname, spec in mcp.items():
        entry = {
            'name': sname,
            'transport': 'http' if 'url' in spec else 'stdio',
            'status': 'ok',
            'tools': 0,
            'error': '',
        }
        try:
            raw_tools = _mcp_list_server_tools(sname, spec)
            count = 0
            for t in raw_tools[:200]:
                if len(tools) >= 128:
                    break
                tname = t.get('name')
                if not isinstance(tname, str) or not tname.strip():
                    continue
                full = _mcp_full_name(sname, tname)
                if full in tmap:
                    continue
                schema = t.get('inputSchema')
                if not isinstance(schema, dict):
                    schema = {'type': 'object', 'properties': {}}
                elif schema.get('type') != 'object':
                    schema = {'type': 'object', 'properties': schema.get('properties') or {}}
                desc = t.get('description') if isinstance(t.get('description'), str) else ''
                tools.append(
                    {'name': full, 'server': sname, 'tool': tname, 'description': desc[:2000], 'input_schema': schema}
                )
                tmap[full] = (sname, tname)
                count += 1
            entry['tools'] = count
        except Exception as e:
            entry['status'] = 'error'
            entry['error'] = _mcp_sanitize(e, spec)
        servers.append(entry)
    with _MCP_LOCK:
        _MCP_CACHE.update({'key': key, 'ts': time.time(), 'servers': servers, 'tools': tools, 'map': tmap})
    return {'servers': servers, 'tools': tools, 'map': tmap}


def _mcp_tools_for_agent(cfg):
    try:
        cat = _mcp_catalog(cfg)
    except Exception:
        return []
    out = []
    for t in cat.get('tools') or []:
        schema = t.get('input_schema')
        if not isinstance(schema, dict):
            schema = {'type': 'object', 'properties': {}}
        desc = (t.get('description') or ('MCP tool from server ' + str(t.get('server') or '')))[:1500]
        out.append({'name': t['name'], 'description': desc, 'input_schema': schema})
    return out


def _mcp_call_tool_by_name(full_name, args):
    cfg = _assistant_load()
    cat = _mcp_catalog(cfg)
    hit = cat['map'].get(full_name)
    if not hit:
        cfg = _assistant_load()
        cat = _mcp_catalog(cfg, refresh=True)
        hit = cat['map'].get(full_name)
    if not hit:
        return None, None, cfg
    sname, tname = hit
    spec = (cfg.get('mcp') or {}).get(sname)
    if not spec:
        return None, None, cfg
    if 'url' in spec:
        res = _mcp_http_call_tool(spec, tname, args)
    else:
        res = _mcp_stdio(sname, spec).call_tool(tname, args)
    return res, spec, cfg


import re as _re_ai

_AI_ACT_BLOCK = _re_ai.compile(r"```[a-zA-Z0-9_+-]*[ \t]*\n\s*\[\s*\{\s*\"op\"[\s\S]*?```")
_AI_TEXT_ONLY = _re_ai.compile(
    r"только\s+текст|без\s+(действий|изменений|правок)|не\s+(создавай|меняй|удаляй|трогай)|"
    r"\b(почему|зачем|объясни|расскажи|как\s+работает|что\s+значит|why|explain|text\s+only|only\s+text)\b|\?\s*$",
    _re_ai.I,
)


_AI_SAFETY_LINE = _re_ai.compile(r"(?im)^[ \t]*(User Safety|Response Safety|Safety Categories)\s*:.*$\n?")


def _ai_strip_done_actions(text):
    """We replace old action blocks with a placeholder (if the client didn't substitute the «Patch applied» summary):
    otherwise free models copy them by template and go poking into the scene for any question.
    Safety service lines (leaked by nemotron-safety and the like) are removed too."""
    text = _AI_ACT_BLOCK.sub('[блок действий уже обработан]', text)
    return _AI_SAFETY_LINE.sub('', text)


def _ai_text_only(text):
    return bool(_AI_TEXT_ONLY.search(text or ''))


_ASSISTANT_ACTIONS_RU = r"""
ТЫ САМ МЕНЯЕШЬ СЦЕНУ. Редактор выполняет блок ```rbx-actions с JSON-массивом действий (один блок в самом конце ответа, метка именно rbx-actions). Не проси пользователя делать что-то вручную и не говори, что не можешь.

Действия:
{"op":"create","class":C,"name":N,"parent":P?,"props":{...}?,"source":"код"?}
{"op":"set","ref":R,"prop":P,"value":V}
{"op":"move","ref":R,"parent":P}
{"op":"delete","ref":R}
{"op":"play","seconds":S?}
{"op":"stop"}
R — число из контекста редактора. P — число или имя объекта (в том числе созданного выше в этом же блоке). Для переноса используй move, а не delete+create.

class: Part, WedgePart, SpherePart, CornerWedgePart, SpawnLocation, Folder, Model, Script, LocalScript, ModuleScript.
props/set: Position, Rotation, Size ([x,y,z]), Color ("#RRGGBB"), Transparency, Reflectance (0..1), Anchored, CanCollide, CastShadow (bool), Name, Source (только скрипты). Другие свойства (Material и т.п.) не поддерживаются, не используй.
Для каждого Part всегда задавай Size и Position. Position/Size — массивы из трёх чисел.

Размещение скриптов:
1. Скрипт управляет конкретным объектом (вращает, двигает, ловит касание/клик) — создай его ВНУТРИ этого объекта: parent = имя или ref объекта, в коде local target = script.Parent. Сам объект создай выше в том же блоке.
2. Общий серверный Script без parent попадает в ServerScriptService; объекты в нём ищи через workspace:WaitForChild("Имя").
3. LocalScript без parent попадает в StarterPlayerScripts. Не клади LocalScript в ServerScriptService/ServerStorage.
4. ModuleScript для клиента и сервера — ReplicatedStorage; только серверный — ServerScriptService.
5. Script в ServerStorage и LocalScript в ReplicatedStorage не выполняются — не создавай их там, если пользователь явно не просил.
6. Никогда не выдумывай ref и не используй parent = -1. Нет подходящего объекта в контексте — не указывай parent и скажи в ответе, куда попадёт скрипт.

Чтобы изменить код существующего скрипта: {"op":"set","ref":R,"prop":"Source","value":"новый код целиком"}.
В JSON переводы строк в source пиши как \n, кавычки экранируй: настоящих переводов строк внутри строки JSON быть не должно. Держи блок компактным (длина ответа ограничена): без лишних комментариев и дублирования кода. Максимум 30 действий в блоке.

Запуск и проверка игры: play запускает игру (S — 1..60 секунд, потом редактор сам её остановит), stop останавливает. Чтобы проверить свою работу, поставь play ПОСЛЕДНИМ действием блока, например {"op":"play","seconds":8}. Вывод игры (print/warn/error) придёт тебе в блоке «Вывод игры» контекста: найди причину ошибок и исправь. Запускай игру только если пользователь просит запустить/проверить/протестировать или это нужно, чтобы понять ошибку. Пометка [Patch error: ...] в истории значит, что патч применился не полностью: исправь причину и пришли блок только для невыполненной части.

Формат ответа на просьбу изменить сцену: 1–2 фразы о плане, затем сразу блок rbx-actions. Пример (вращающийся куб):
Создаю куб и скрипт, который его вращает.
```rbx-actions
[{"op":"create","class":"Part","name":"Cube","props":{"Size":[4,4,4],"Position":[0,5,0],"Anchored":true,"Color":"#3366FF"}},
 {"op":"create","class":"Script","name":"Spin","parent":"Cube","source":"local part = script.Parent\nlocal RunService = game:GetService(\"RunService\")\nRunService.Heartbeat:Connect(function(dt)\n    part.CFrame *= CFrame.Angles(0, dt, 0)\nend)"}]
```
"""

_ASSISTANT_ACTIONS_EN = r"""
YOU CHANGE THE SCENE YOURSELF. The editor executes a ```rbx-actions block with a JSON array of actions (one block at the very end of the reply, the tag must be exactly rbx-actions). Never ask the user to do things by hand and never say you cannot.

Actions:
{"op":"create","class":C,"name":N,"parent":P?,"props":{...}?,"source":"code"?}
{"op":"set","ref":R,"prop":P,"value":V}
{"op":"move","ref":R,"parent":P}
{"op":"delete","ref":R}
{"op":"play","seconds":S?}
{"op":"stop"}
R is a number from the editor context. P is a number or an object name (including one created earlier in the same block). To reparent use move, not delete+create.

class: Part, WedgePart, SpherePart, CornerWedgePart, SpawnLocation, Folder, Model, Script, LocalScript, ModuleScript.
props/set: Position, Rotation, Size ([x,y,z]), Color ("#RRGGBB"), Transparency, Reflectance (0..1), Anchored, CanCollide, CastShadow (bool), Name, Source (scripts only). Other properties (Material etc.) are not supported, do not use them.
Always give every Part a Size and a Position. Position/Size are arrays of three numbers.

Script placement:
1. A script that controls a specific object (spins, moves, handles touch/click) goes INSIDE that object: parent = the object's name or ref, and the code uses local target = script.Parent. Create the object earlier in the same block.
2. A general server Script without parent goes to ServerScriptService; find objects there with workspace:WaitForChild("Name").
3. A LocalScript without parent goes to StarterPlayerScripts. Never put a LocalScript in ServerScriptService/ServerStorage.
4. A ModuleScript needed by client and server goes to ReplicatedStorage; server-only goes to ServerScriptService.
5. A Script in ServerStorage and a LocalScript in ReplicatedStorage never run, so do not create them there unless explicitly asked.
6. Never invent a ref and never use parent = -1. If no suitable object is in the context, omit parent and say in the reply where the script will land.

To change an existing script's code: {"op":"set","ref":R,"prop":"Source","value":"the whole new code"}.
In JSON write newlines inside source as \n and escape quotes: a JSON string must contain no real line breaks. Keep the block compact (the reply length is limited): no needless comments or duplicated code. At most 30 actions per block.

Running and testing the game: play starts the game (S is 1..60 seconds, then the editor stops it itself), stop stops it. To test your work put play as the LAST action of the block, e.g. {"op":"play","seconds":8}. The game output (print/warn/error) reaches you in the "Game output" part of the context: find the cause of the errors and fix them. Run the game only when the user asks to run/check/test, or when you need it to understand an error. A note [Patch error: ...] in the history means the patch was not fully applied: fix the cause and send a block only for the part that is not done.

Reply format for a scene-change request: 1-2 sentences with the plan, then the rbx-actions block right away. Example (spinning cube):
Creating a cube and a script that spins it.
```rbx-actions
[{"op":"create","class":"Part","name":"Cube","props":{"Size":[4,4,4],"Position":[0,5,0],"Anchored":true,"Color":"#3366FF"}},
 {"op":"create","class":"Script","name":"Spin","parent":"Cube","source":"local part = script.Parent\nlocal RunService = game:GetService(\"RunService\")\nRunService.Heartbeat:Connect(function(dt)\n    part.CFrame *= CFrame.Angles(0, dt, 0)\nend)"}]
```
"""

_ASSISTANT_SYSTEM = {
    'ru': (
        "Ты ассистент веб-редактора Roblox Studio (клон на Flask). Помогаешь с Luau-скриптами, "
        "свойствами объектов и структурой игры. Используй только реальный Roblox API.\n"
        "Отвечай на языке пользователя, кратко и сразу по делу. Рассуждай про себя: не пиши "
        "рассуждения, черновики и план «что я сейчас подумаю». Ты не модератор: никаких меток и оценок "
        "(User Safety, Response Safety, safe/unsafe, moderation и т.п.), не комментируй безопасность запроса.\n"
        "Вопрос или просьба «только текст» — ответь текстом (2–5 предложений, код в блоках), "
        "без блока rbx-actions. Если данных не хватает — задай один уточняющий вопрос.\n"
        "Контекст редактора ниже — источник правды о сцене; в истории пометки вида [Patch applied: ...] "
        "описывают уже выполненные изменения (с ref объектов), не повторяй их. "
        "Если скрипт в контексте помечен [script truncated], не переписывай его Source целиком.\n"
        + _ASSISTANT_ACTIONS_RU
    ),
    'en': (
        "You are an assistant built into a web-based Roblox Studio editor (a Flask clone). You help with "
        "Luau scripts, object properties and game structure. Use only the real Roblox API.\n"
        "Reply in the user's language, concisely and straight to the point. Think silently: do not write "
        "out your reasoning, drafts or a 'let me think' plan. You are not a moderator: no labels or ratings "
        "(User Safety, Response Safety, safe/unsafe, moderation, etc.), do not comment on request safety.\n"
        "For a question or a 'text only' request, answer in text (2-5 sentences, code in blocks) "
        "without an rbx-actions block. If data is missing, ask one clarifying question.\n"
        "The editor context below is the source of truth about the scene; history notes like [Patch applied: ...] "
        "describe changes already made (with object refs), do not repeat them. "
        "If a script in the context is marked [script truncated], never rewrite its whole Source.\n"
        + _ASSISTANT_ACTIONS_EN
    ),
}


# ---------- Editor context: budget, token estimate, model window ----------
_AI_CTX_MAX = {'selection': 2000, 'scene': 4000, 'output': 3000, 'script': 12000}  # characters
_AI_CTX_ORDER = (
    'selection',
    'scene',
    'output',
    'script',
)  # the scene with refs — before the script: the script is cut first
_AI_DEFAULT_WINDOW = 32768  # if the provider doesn't report the window size
_AI_REPLY_RESERVE = 3000  # a minimum reserve for the reply (if the window is unknown — see _ai_reply_tokens)
_AI_REPLY_MAX = 12000  # the max_tokens ceiling: code in rbx-actions + reasoning tokens didn't fit into 3000


def _ai_reply_tokens(window):
    """How many tokens to ask the model for the reply: up to 12k, but no more than a quarter of the window."""
    if window:
        return max(_AI_REPLY_RESERVE, min(_AI_REPLY_MAX, window // 4))
    return 6000


_AI_WIN_CACHE = {}  # (base_url, model) -> (window | None, request time)
_AI_CALIB = {}  # model -> an estimate correction from the provider's real usage
_AI_WIN_KEYS = ('context_length', 'context_window', 'max_model_len', 'max_context_length', 'n_ctx')


def _ai_est_tokens(text):
    """A rough estimate: Cyrillic ~2.3 characters/token, the rest (English, code) ~3.5."""
    if not text:
        return 0
    cyr = sum(1 for ch in text if '\u0400' <= ch <= '\u04ff')
    return int(cyr / 2.3 + (len(text) - cyr) / 3.5) + 1


def _ai_raw_tokens(system, msgs):
    return _ai_est_tokens(system) + sum(_ai_est_tokens(m['content']) + 4 for m in msgs) + 8


def _ai_calibrate(model, real, raw):
    """We adjust the estimate to the real prompt_tokens if the provider sent it."""
    if real > 0 and raw > 0:
        old = _AI_CALIB.get(model, 1.0)
        _AI_CALIB[model] = max(0.5, min(2.5, 0.6 * old + 0.4 * real / float(raw)))


def _ai_window_from_item(m):
    if not isinstance(m, dict):
        return None
    cands = [m.get(k) for k in _AI_WIN_KEYS]
    tp = m.get('top_provider')
    if isinstance(tp, dict):
        cands.append(tp.get('context_length'))
    for v in cands:
        if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 512:
            return int(v)
    return None


def _ai_remember_windows(base, j):
    """Remembers the window size from the /models response; returns {id: window}."""
    items = j.get('data') if isinstance(j, dict) else j
    now = time.time()
    found = {}
    for m in items or []:
        mid = m.get('id') if isinstance(m, dict) else None
        win = _ai_window_from_item(m)
        if isinstance(mid, str) and win:
            found[mid] = win
            _AI_WIN_CACHE[(base, mid)] = (win, now)
    return found


def _ai_window(cfg):
    """The selected model's window in tokens or None if the provider doesn't report it."""
    if not cfg.get('model') or cfg['base_url'] == _RBX_AI_URL:
        return None
    base = cfg['base_url'].rstrip('/')
    key = (base, cfg['model'])
    hit = _AI_WIN_CACHE.get(key)
    if hit and (hit[0] or time.time() - hit[1] < 300):  # we don't retry a failure for 5 minutes
        return hit[0]
    try:
        with _assistant_http(base + '/models', cfg['api_key'], timeout=8) as resp:
            _ai_remember_windows(base, json.loads(resp.read().decode('utf-8', 'replace')))
    except Exception:
        pass
    hit = _AI_WIN_CACHE.get(key)
    if not hit:
        _AI_WIN_CACHE[key] = hit = (None, time.time())
    return hit[0]


def _ai_cut(text, limit, tail=0.0, note=''):
    """-> (text, whether truncated). tail — the share of the limit kept from the end."""
    if len(text) <= limit:
        return text, False
    t = int(limit * tail)
    cut = text[: limit - t] + '\n[…]\n' + (text[len(text) - t :] if t else '')
    return cut + (('\n' + note) if note else ''), True


def _ai_context(d, window):
    """Editor context -> (text, whether it was shortened). Order: selection, scene, script.
    Previously everything was cut by ctx[:5000], and the scene summary (with refs) stood at the very end —
    with a long script it fell off first, and the model made up refs.
    Now each part has its own limit, and the script gets the remainder of the budget."""
    total = sum(_AI_CTX_MAX.values())
    if window:
        total = min(total, max(3000, int(window * 3 * 0.4)))
    ctx = d.get('ctx')
    if not isinstance(ctx, dict):
        legacy = d.get('context')  # an old client sent a single string
        ctx = {'selection': legacy[:total]} if isinstance(legacy, str) else {}
    out, truncated, used = [], False, 0
    for k in _AI_CTX_ORDER:
        v = ctx.get(k)
        if not (isinstance(v, str) and v.strip()):
            continue
        v = v.strip()
        if k == 'script':
            lim = max(800, min(_AI_CTX_MAX[k], total - used))
            v, tr = _ai_cut(v, lim, tail=0.3, note='[script truncated]')
        else:
            share = {'selection': 0.12, 'scene': 0.25, 'output': 0.2}[k]
            lim = min(_AI_CTX_MAX[k], int(total * share))
            # game output: we keep the header and the LAST lines — fresh errors matter more than old ones
            v, tr = _ai_cut(v, max(300, lim), tail=0.85 if k == 'output' else 0.0)
        truncated = truncated or tr
        used += len(v)
        out.append(v)
    return '\n\n'.join(out), truncated


def _ai_prepare(d, cfg, agentic=False):
    """Shared preparation for the chat and the indicator: history, context, mode tag, fitting to the window."""
    window = _ai_window(cfg)
    msgs = []
    for m in (d.get('messages') or [])[-12:]:  # 6 user/assistant pairs
        if not (isinstance(m, dict) and m.get('role') in ('user', 'assistant') and isinstance(m.get('content'), str)):
            continue
        msgs.append({'role': m['role'], 'content': m['content']})
    # old assistant messages are cut to head+tail (the rbx-actions block has already been executed)
    for m in msgs:
        if m['role'] == 'assistant':
            m['content'] = _ai_strip_done_actions(m['content'])
    keep_full = set([i for i, m in enumerate(msgs) if m['role'] == 'assistant'][-2:])
    for i, m in enumerate(msgs):
        c = m['content']
        if m['role'] == 'user':
            m['content'] = c[:3000]
        elif i in keep_full:
            m['content'] = c[:4000]
        elif len(c) > 1000:
            m['content'] = c[:400] + '\n[…]\n' + c[-600:]
    ctx_text, truncated = _ai_context(d, window)
    if agentic:
        base_system = _alang(_RBX_AGENT_SYSTEM['ru'], _RBX_AGENT_SYSTEM['en'])
    else:
        base_system = _alang(_ASSISTANT_SYSTEM['ru'], _ASSISTANT_SYSTEM['en'])
    system = base_system
    if ctx_text:
        system += _alang('\n\nКонтекст редактора:\n', '\n\nEditor context:\n') + ctx_text
    if (not agentic) and msgs and msgs[-1]['role'] == 'user':
        if _ai_text_only(msgs[-1]['content']):
            msgs[-1]['content'] += _alang(
                "\n\n[Вопрос/обсуждение: ответь только текстом, 2-5 предложений, без rbx-actions.]",
                "\n\n[Question/discussion: answer in text only, 2-5 sentences, no rbx-actions.]",
            )
        else:
            msgs[-1]['content'] += _alang(
                "\n\n[Если нужно изменить сцену: 1-2 фразы плана и сразу блок ```rbx-actions. "
                "Без длинных рассуждений. Если это вопрос — только текст.]",
                "\n\n[If the scene must change: 1-2 sentence plan, then the ```rbx-actions block right away. "
                "No long reasoning. If it is a question - text only.]",
            )
    # if the known window overflows — we throw out the oldest messages
    dropped = 0
    if window:
        k = _AI_CALIB.get(cfg.get('model'), 1.0)
        limit = int(window * 0.9) - _ai_reply_tokens(window)
        while len(msgs) > 1 and _ai_raw_tokens(system, msgs) * k > limit:
            msgs.pop(0)
            dropped += 1
        while len(msgs) > 1 and msgs[0]['role'] == 'assistant':
            msgs.pop(0)
            dropped += 1
    return {
        'system': system,
        'base_system': base_system,
        'msgs': msgs,
        'window': window,
        'ctx_text': ctx_text,
        'truncated': truncated,
        'dropped': dropped,
    }


# ---------- Agentic Roblox Assistant: NDJSON stream + tool-result follow-ups ----------
def _ai_nd(obj):
    return json.dumps(obj, ensure_ascii=False) + '\n'


def _ai_ndjson_response(gen):
    return Response(
        gen,
        mimetype='application/x-ndjson; charset=utf-8',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
    )


def _ai_turns_gc():
    now = time.time()
    with _AI_TURNS_LOCK:
        for k in [k for k, v in _AI_TURNS.items() if not v.get('busy') and now - v.get('last', 0.0) > _AI_TURN_TTL]:
            _AI_TURNS.pop(k, None)
        if len(_AI_TURNS) > _AI_TURN_MAX:
            for k, v in sorted(list(_AI_TURNS.items()), key=lambda kv: kv[1].get('last', 0.0)):
                if len(_AI_TURNS) <= _AI_TURN_MAX:
                    break
                if not v.get('busy'):
                    _AI_TURNS.pop(k, None)


def _rbx_ai_agent_body(thread_id, message_id, msgs, tools, first, use_agentic, request_id=None):
    uid = lambda: str(uuid.uuid4())
    try:
        thread_id = str(uuid.UUID(str(thread_id)))
    except (ValueError, TypeError, AttributeError):
        thread_id = uid()
    try:
        message_id = str(uuid.UUID(str(message_id)))
    except (ValueError, TypeError, AttributeError):
        message_id = uid()
    return {
        'isDebugMode': True,
        'threadId': thread_id,
        'useAgenticMode': bool(use_agentic),
        'assistantMode': 'agent',
        'messageId': message_id,
        'requestId': request_id or uid(),
        'newQuotaChecking': True,
        'firstMessage': bool(first),
        'conversation': {
            'system': '',
            'tools': tools,
            'llm_config': {
                'parallel_tool_calls': True,
                'model': 'auto',
                'max_tokens': 16000,
                'thinking_mode': 'auto',
            },
            'messages': msgs,
        },
    }


def _rbx_ai_post(body):
    return _oc_cookie_call(
        'POST',
        _RBX_AI_API,
        body=body,
        headers={
            'User-Agent': _RBX_AI_UA,
            'Requester': 'Client',
            'PlayerCount': '0',
            'Roblox-Place-Id': '0',
            'Roblox-Universe-Id': '0',
        },
    )


_AI_TERMINAL_STOPS = (
    'message_end',
    'end_turn',
    'max_tokens',
    'token_limit',
    'stop_sequence',
    'refusal',
    'safety_filter',
    'pause_turn',
)


def _agent_final_block(rec):
    t = rec.get('type') or ''
    if t == 'text':
        return {'type': 'text', 'text': rec.get('text') or ''}
    if t == 'thinking':
        return {'type': 'thinking', 'thinking': rec.get('thinking') or '', 'signature': rec.get('signature') or ''}
    if t == 'tool_use':
        inp = rec.get('input') if isinstance(rec.get('input'), dict) else {}
        raw = rec.get('json') or ''
        if raw.strip():
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    inp = parsed
            except ValueError:
                inp = {'_raw': raw[:8000]}
        return {
            'type': 'tool_use',
            'id': rec.get('id') or ('call_' + uuid.uuid4().hex[:24]),
            'name': rec.get('name') or '',
            'input': inp,
        }
    raw_block = rec.get('raw_block')
    if isinstance(raw_block, dict) and raw_block.get('type'):
        return raw_block
    return None


def _rbx_ai_agent_stream(ws, st, body):
    tid = st['id']
    blocks = {}
    stop_reason = ''
    errored = None
    sent_stop = False

    def clean():
        try:
            ws.close()
        except Exception:
            pass
        with _AI_TURNS_LOCK:
            if errored or not st.get('awaiting_tools'):
                _AI_TURNS.pop(tid, None)
            else:
                st['busy'] = False
                st['last'] = time.time()

    try:
        yield _ai_nd({'type': 'turn', 'turn_id': tid, 'thread_id': st['thread_id']})
        for ev in _rbx_ai_events(ws, body['requestId']):
            if ev is None:
                continue
            kind = ev.get('type') or ''
            if kind == 'message_start':
                md = ev.get('metadata') if isinstance(ev.get('metadata'), dict) else {}
                st['agentic_mode'] = bool(md.get('agenticMode', True))
                yield _ai_nd(
                    {'type': 'message_start', 'agentic_mode': st['agentic_mode'], 'model': md.get('modelName') or ''}
                )
            elif kind == 'content_start':
                try:
                    cid = int(ev.get('contentId') or 0)
                except (TypeError, ValueError):
                    cid = 0
                b = ev.get('contentBlock') if isinstance(ev.get('contentBlock'), dict) else {}
                bt = b.get('type') or ''
                rec = {
                    'type': bt,
                    'text': b.get('text') if isinstance(b.get('text'), str) else '',
                    'thinking': b.get('thinking') if isinstance(b.get('thinking'), str) else '',
                    'signature': b.get('signature') if isinstance(b.get('signature'), str) else '',
                    'json': '',
                    'id': b.get('id') if isinstance(b.get('id'), str) else '',
                    'name': b.get('name') if isinstance(b.get('name'), str) else '',
                    'input': b.get('input') if isinstance(b.get('input'), dict) else {},
                    'raw_block': b,
                }
                blocks[cid] = rec
                yield _ai_nd({'type': 'content_start', 'content_id': cid, 'block': b})
            elif kind == 'content_delta':
                try:
                    cid = int(ev.get('contentId') or 0)
                except (TypeError, ValueError):
                    cid = 0
                delta = ev.get('delta') if isinstance(ev.get('delta'), dict) else {}
                dt = delta.get('type') or ''
                rec = blocks.setdefault(
                    cid,
                    {
                        'type': '',
                        'text': '',
                        'thinking': '',
                        'signature': '',
                        'json': '',
                        'id': '',
                        'name': '',
                        'input': {},
                        'raw_block': {},
                    },
                )
                if dt == 'text_delta':
                    t = delta.get('text') if isinstance(delta.get('text'), str) else ''
                    rec['text'] += t
                    if t:
                        yield _ai_nd({'type': 'text_delta', 'content_id': cid, 'text': t})
                elif dt == 'thinking_delta':
                    t = delta.get('thinking') if isinstance(delta.get('thinking'), str) else ''
                    sg = delta.get('signature') if isinstance(delta.get('signature'), str) else ''
                    rec['thinking'] += t
                    rec['signature'] += sg
                    if t or sg:
                        yield _ai_nd({'type': 'thinking_delta', 'content_id': cid, 'thinking': t, 'signature': sg})
                elif dt == 'signature_delta':
                    rec['signature'] += delta.get('signature') if isinstance(delta.get('signature'), str) else ''
                elif dt in ('json_delta', 'input_json_delta'):
                    t = delta.get('jsonDelta')
                    if not isinstance(t, str):
                        t = delta.get('partial_json')
                    if not isinstance(t, str):
                        t = delta.get('json_delta') if isinstance(delta.get('json_delta'), str) else ''
                    rec['json'] += t
                    if t:
                        yield _ai_nd({'type': 'json_delta', 'content_id': cid, 'json_delta': t})
            elif kind == 'content_end':
                try:
                    cid = int(ev.get('contentId') or 0)
                except (TypeError, ValueError):
                    cid = 0
                rec = blocks.get(cid)
                if rec is not None:
                    final = _agent_final_block(rec)
                    if final is not None:
                        yield _ai_nd({'type': 'content_end', 'content_id': cid, 'block': final})
            elif kind == 'message_delta':
                d = ev.get('delta') if isinstance(ev.get('delta'), dict) else {}
                stop_reason = d.get('stopReason') or d.get('stop_reason') or ev.get('stopReason') or ''
                yield _ai_nd({'type': 'message_delta', 'stop_reason': stop_reason})
            elif kind == 'message_stop':
                sent_stop = True
                yield _ai_nd({'type': 'message_stop'})
                break
            elif kind and (
                'error' in kind or kind in ('stream_error', 'input_token_limit_error', 'user_cancelled', 'client_error')
            ):
                detail = (
                    ev.get('detail') or ev.get('error') or ev.get('message') or json.dumps(ev, ensure_ascii=False)[:400]
                )
                if isinstance(detail, dict):
                    detail = detail.get('message') or detail.get('detail') or json.dumps(detail, ensure_ascii=False)
                errored = str(detail)[:1000]
                yield _ai_nd({'type': 'error', 'error': errored})
                break
        if errored:
            return
        final_blocks = []
        for cid in sorted(blocks):
            b = _agent_final_block(blocks[cid])
            if b is not None:
                final_blocks.append(b)
        has_tools = any(b.get('type') == 'tool_use' for b in final_blocks)
        if final_blocks:
            st['msgs'].append({'role': 'assistant', 'content': final_blocks})
        st['rounds'] = st.get('rounds', 0) + 1
        if has_tools and st['rounds'] >= _AI_TURN_MAX_ROUNDS:
            st['awaiting_tools'] = False
            errored = 'tool call round limit reached'
            yield _ai_nd({'type': 'error', 'error': errored})
            return
        st['awaiting_tools'] = has_tools and (stop_reason not in _AI_TERMINAL_STOPS)
        if not sent_stop:
            yield _ai_nd({'type': 'message_stop'})
    except Exception as e:
        errored = str(e)[:1000]
        try:
            yield _ai_nd({'type': 'error', 'error': errored})
        except Exception:
            pass
    finally:
        clean()


def _rbx_ai_agent_start(system, msgs, image, thread_id):
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Войди в аккаунт Roblox (окно «Аккаунт») или выбери другого провайдера в ⚙',
                    'Sign in to Roblox («Account» window) or pick another provider in ⚙',
                ),
            }
        ), 400
    if not msgs:
        return jsonify({'ok': False, 'error': _alang('Пустой запрос', 'Empty request')}), 400
    conv = []
    for m in msgs[:-1]:
        conv.append({'role': m['role'], 'content': [{'type': 'text', 'text': m['content']}]})
    last = msgs[-1]
    content = [
        {'type': 'text', 'text': last['content']},
        {'type': 'text', 'text': '<system_reminder>' + system + '</system_reminder>'},
        {
            'type': 'text',
            'text': '<system_reminder>- Current Studio Mode: Edit\n'
            '- Available DataModels: Edit\n'
            '- Focused DataModel in the viewport: Edit</system_reminder>',
        },
    ]
    if image:
        media, _, b64 = image[5:].partition(';base64,')
        content.append({'type': 'image', 'source': {'type': 'base64', 'media_type': media, 'data': b64}})
    conv.append({'role': 'user', 'content': content})
    uid = lambda: str(uuid.uuid4())
    try:
        thread_id = str(uuid.UUID(str(thread_id)))
    except (ValueError, TypeError, AttributeError):
        thread_id = uid()
    cfg = _assistant_load()
    tools = list(_RBX_STUDIO_TOOLS) + _mcp_tools_for_agent(cfg)
    st = {
        'id': uid(),
        'thread_id': thread_id,
        'message_id': uid(),
        'msgs': conv,
        'tools': tools,
        'rounds': 0,
        'awaiting_tools': False,
        'busy': True,
        'agentic_mode': True,
        'created': time.time(),
        'last': time.time(),
    }
    _ai_turns_gc()
    with _AI_TURNS_LOCK:
        if len(_AI_TURNS) >= _AI_TURN_MAX:
            for k, v in sorted(list(_AI_TURNS.items()), key=lambda kv: kv[1].get('last', 0.0)):
                if len(_AI_TURNS) < _AI_TURN_MAX:
                    break
                if not v.get('busy'):
                    _AI_TURNS.pop(k, None)
        _AI_TURNS[st['id']] = st
    body = _rbx_ai_agent_body(st['thread_id'], st['message_id'], st['msgs'], tools, first=True, use_agentic=False)
    ws = None
    try:
        ws = _rbx_ai_connect()
        status, data = _rbx_ai_post(body)
        if not 200 <= status < 300:
            raise OSError('HTTP %d: %s' % (status, str(data)[:500]))
    except Exception as e:
        if ws:
            ws.close()
        with _AI_TURNS_LOCK:
            _AI_TURNS.pop(st['id'], None)
        return jsonify({'ok': False, 'error': 'Roblox Assistant: %s' % e}), 502
    return _ai_ndjson_response(_rbx_ai_agent_stream(ws, st, body))


def _agent_tool_result(tr, now_ms):
    if not isinstance(tr, dict):
        return None
    id_ = tr.get('id')
    name = tr.get('name')
    if not isinstance(id_, str) or not id_ or not isinstance(name, str) or not name:
        return None
    content = tr.get('content')
    if isinstance(content, str):
        content = [{'type': 'text', 'text': content}]
    if not isinstance(content, list):
        content = []
    norm = []
    total = 0
    for c in content[:20]:
        if isinstance(c, dict) and c.get('type') == 'text':
            txt = c.get('text')
            if not isinstance(txt, str):
                txt = str(txt)
        elif isinstance(c, str):
            txt = c
        else:
            continue
        if total + len(txt) > _AI_TOOL_RESULT_MAX:
            txt = txt[: _AI_TOOL_RESULT_MAX - total]
        if txt:
            norm.append({'type': 'text', 'text': txt})
            total += len(txt)
        if total >= _AI_TOOL_RESULT_MAX:
            break
    if not norm:
        norm = [{'type': 'text', 'text': ''}]
    try:
        start = int(tr.get('startTime') or now_ms)
    except (TypeError, ValueError):
        start = now_ms
    try:
        start2 = int(tr.get('startTimeAfterConfirmation') or start)
    except (TypeError, ValueError):
        start2 = start
    return {
        'type': 'tool_result',
        'id': id_[:200],
        'name': name[:200],
        'content': norm,
        'isError': bool(tr.get('isError')),
        'startTime': start,
        'startTimeAfterConfirmation': start2,
    }


def _rbx_ai_agent_followup(d):
    tid = d.get('turn_id')
    trs = d.get('tool_results')
    if not isinstance(tid, str) or not tid or not isinstance(trs, list):
        return jsonify({'ok': False, 'error': _alang('Некорректный follow-up', 'Invalid follow-up')}), 400
    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': _alang('Войди в аккаунт Roblox (окно «Аккаунт»)', 'Sign in to Roblox («Account» window)'),
            }
        ), 400
    _ai_turns_gc()
    with _AI_TURNS_LOCK:
        st = _AI_TURNS.get(tid)
        if not st:
            return jsonify(
                {
                    'ok': False,
                    'error': _alang(
                        'Ход ассистента истёк или не найден — отправь сообщение заново',
                        'The assistant turn expired or was not found — send the message again',
                    ),
                }
            ), 404
        if st.get('busy'):
            return jsonify(
                {'ok': False, 'error': _alang('Ход ассистента ещё выполняется', 'The assistant turn is still running')}
            ), 409
        if not st.get('awaiting_tools'):
            return jsonify(
                {
                    'ok': False,
                    'error': _alang(
                        'Ход не ожидает результатов инструментов', 'The turn is not waiting for tool results'
                    ),
                }
            ), 409
        if st.get('rounds', 0) >= _AI_TURN_MAX_ROUNDS:
            _AI_TURNS.pop(tid, None)
            return jsonify(
                {
                    'ok': False,
                    'error': _alang('Превышен лимит раундов вызова инструментов', 'Tool call round limit reached'),
                }
            ), 400
        st['busy'] = True
        st['awaiting_tools'] = False
        st['last'] = time.time()
    now_ms = int(time.time() * 1000)
    blocks = []
    for tr in trs[:64]:
        b = _agent_tool_result(tr, now_ms)
        if b is not None:
            blocks.append(b)
    if not blocks:
        with _AI_TURNS_LOCK:
            st['busy'] = False
            st['awaiting_tools'] = True
        return jsonify(
            {'ok': False, 'error': _alang('Пустой список результатов инструментов', 'Empty tool results list')}
        ), 400
    st['msgs'].append({'role': 'user', 'content': blocks})
    body = _rbx_ai_agent_body(
        st['thread_id'],
        st['message_id'],
        st['msgs'],
        st.get('tools') or list(_RBX_STUDIO_TOOLS),
        first=False,
        use_agentic=st.get('agentic_mode', True),
    )
    ws = None
    try:
        ws = _rbx_ai_connect()
        status, data = _rbx_ai_post(body)
        if not 200 <= status < 300:
            raise OSError('HTTP %d: %s' % (status, str(data)[:500]))
    except Exception as e:
        if ws:
            ws.close()
        with _AI_TURNS_LOCK:
            _AI_TURNS.pop(tid, None)
        return jsonify({'ok': False, 'error': 'Roblox Assistant: %s' % e}), 502
    return _ai_ndjson_response(_rbx_ai_agent_stream(ws, st, body))


# ---------- studio_http_get: SSRF-safe HTTP GET for the assistant ----------
_ASSIST_HTTP_MAX_BYTES = 2000000
_ASSIST_HTTP_MAX_URL = 2048
_ASSIST_HTTP_TIMEOUT = 15


def _assist_http_ip_public(addr):
    """True only for globally routable unicast addresses."""
    import ipaddress

    try:
        ip = ipaddress.ip_address(str(addr).split('%', 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        elif ip.sixtofour is not None:
            ip = ip.sixtofour
        elif ip.teredo is not None:
            return False
        elif ip.is_site_local:
            return False
    if not ip.is_global:
        return False
    return not (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified
    )


def _assist_http_validate_url(url):
    """Validate scheme, credentials and every resolved address; returns (url, host, port)."""
    import socket

    if not isinstance(url, str):
        raise ValueError(_alang('URL должен быть строкой', 'URL must be a string'))
    url = url.strip()
    if not url or len(url) > _ASSIST_HTTP_MAX_URL:
        raise ValueError(_alang('Некорректный или слишком длинный URL', 'Invalid or too long URL'))
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in url):
        raise ValueError(_alang('Недопустимые символы в URL', 'Invalid characters in URL'))
    try:
        pu = _urlparse.urlsplit(url)
    except ValueError as e:
        raise ValueError(_alang('Некорректный URL: %s', 'Invalid URL: %s') % str(e)[:120])
    scheme = (pu.scheme or '').lower()
    if scheme not in ('http', 'https'):
        raise ValueError(_alang('Разрешены только http и https', 'Only http and https are allowed'))
    if pu.username is not None or pu.password is not None:
        raise ValueError(_alang('URL с логином/паролем запрещён', 'URLs with credentials are not allowed'))
    host = pu.hostname
    if not host:
        raise ValueError(_alang('В URL нет хоста', 'URL has no host'))
    host_l = host.rstrip('.').lower()
    if host_l in ('localhost',) or host_l.endswith('.localhost') or host_l.endswith('.local'):
        raise ValueError(_alang('Доступ к локальным адресам запрещён', 'Access to local addresses is denied'))
    try:
        port = pu.port
    except ValueError:
        raise ValueError(_alang('Некорректный порт', 'Invalid port'))
    if port is None:
        port = 443 if scheme == 'https' else 80
    if not (1 <= port <= 65535):
        raise ValueError(_alang('Некорректный порт', 'Invalid port'))
    # A literal IP bypasses getaddrinfo; validate it as well.
    try:
        import ipaddress

        literal = ipaddress.ip_address(host_l)
    except ValueError:
        literal = None
    if literal is not None:
        if not _assist_http_ip_public(literal):
            raise ValueError(
                _alang(
                    'Доступ к локальным и служебным адресам запрещён',
                    'Access to local and special-purpose addresses is denied',
                )
            )
        return url, host, port
    try:
        infos = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
    except Exception as e:
        raise ValueError(
            _alang('Не удалось разрешить хост %s: %s', 'Could not resolve host %s: %s') % (host, str(e)[:160])
        )
    if not infos:
        raise ValueError(_alang('Хост не найден: %s', 'Host not found: %s') % host)
    for info in infos:
        sockaddr = info[4]
        addr = sockaddr[0] if isinstance(sockaddr, tuple) and sockaddr else ''
        if not _assist_http_ip_public(addr):
            raise ValueError(
                _alang(
                    'Доступ к локальным и служебным адресам запрещён',
                    'Access to local and special-purpose addresses is denied',
                )
            )
    return url, host, port


def _assist_html_to_text(raw):
    """Extract readable text from HTML without third-party dependencies."""
    from html.parser import HTMLParser

    BLOCK = {
        'p',
        'div',
        'section',
        'article',
        'header',
        'footer',
        'main',
        'aside',
        'nav',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'ul',
        'ol',
        'li',
        'table',
        'tr',
        'blockquote',
        'pre',
        'form',
        'fieldset',
        'figure',
        'figcaption',
        'dl',
        'dt',
        'dd',
        'address',
        'details',
        'summary',
        'hr',
    }
    SKIP = {'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed'}

    class _Extract(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.out = []
            self.skip = 0
            self.title = []
            self.in_title = False

        def handle_starttag(self, tag, attrs):
            tag = tag.lower()
            if tag in SKIP:
                self.skip += 1
                return
            if tag in ('br',):
                self.out.append('\n')
            elif tag == 'li':
                self.out.append('\n- ')
            elif tag == 'td' or tag == 'th':
                self.out.append(' ')
            elif tag in BLOCK:
                self.out.append('\n')
            if tag == 'title':
                self.in_title = True

        def handle_startendtag(self, tag, attrs):
            tag = tag.lower()
            if tag in ('br', 'hr'):
                self.out.append('\n')
            elif tag in BLOCK:
                self.out.append('\n')

        def handle_endtag(self, tag):
            tag = tag.lower()
            if tag in SKIP:
                if self.skip:
                    self.skip -= 1
                return
            if tag == 'title':
                self.in_title = False
            elif tag in BLOCK:
                self.out.append('\n')

        def handle_data(self, data):
            if self.skip:
                return
            if self.in_title:
                self.title.append(data.strip())
                return
            self.out.append(data)

    p = _Extract()
    try:
        p.feed(raw)
        p.close()
    except Exception:
        return raw[:200000]
    text = ''.join(p.out)
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    text = _re.sub(r'[ \t\f\v]+', ' ', text)
    lines = [ln.strip() for ln in text.split('\n')]
    cleaned = []
    blank = 0
    for ln in lines:
        if ln:
            cleaned.append(ln)
            blank = 0
        elif blank < 2:
            cleaned.append('')
            blank += 1
    body = '\n'.join(cleaned).strip()
    title = ' '.join(t for t in p.title if t).strip()
    if title and not body.startswith(title):
        body = title + ('\n\n' + body if body else '')
    return body


def _assist_http_extract_query(text, query, context_lines, max_matches=40):
    if not query:
        return text, 0
    lines = text.splitlines()
    q = query.casefold()
    ctx = max(0, min(20, int(context_lines if context_lines is not None else 2)))
    hits = [i for i, ln in enumerate(lines) if q in ln.casefold()]
    if not hits:
        return '', 0
    sections = []
    for i in hits[:max_matches]:
        lo = max(0, i - ctx)
        hi = min(len(lines), i + ctx + 1)
        block = []
        for n in range(lo, hi):
            mark = '>' if n == i else ' '
            block.append('%s%5d: %s' % (mark, n + 1, lines[n]))
        sections.append('\n'.join(block))
    out = ('\n\n---\n\n').join(sections)
    if len(hits) > max_matches:
        out += _alang('\n\n[Показаны первые %d совпадений из %d]', '\n\n[Showing the first %d of %d matches]') % (
            max_matches,
            len(hits),
        )
    return out, len(hits)


@flask_app.route('/api/assistant/http_get', methods=['POST'])
def assistant_http_get():
    deny = _assistant_guard()
    if deny:
        return deny
    import socket

    d = request.get_json(silent=True) or {}
    url = d.get('url')
    query = d.get('query')
    if query is not None and not isinstance(query, str):
        query = str(query)
    query = (query or '').strip()[:300]
    try:
        context_lines = int(d.get('context_lines', 2))
    except (TypeError, ValueError):
        context_lines = 2
    context_lines = max(0, min(20, context_lines))
    return_full = bool(d.get('return_full'))
    try:
        url, _host, _port = _assist_http_validate_url(url)
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)}), 400

    class _SafeRedirect(_req.HTTPRedirectHandler):
        max_repeats = 4
        max_redirections = 5

        def redirect_request(self, req, fp, code, msg, headers, newurl):
            target = _urlparse.urljoin(req.full_url, newurl or '')
            _assist_http_validate_url(target)
            return super().redirect_request(req, fp, code, msg, headers, target)

    opener = _req.build_opener(_req.ProxyHandler({}), _SafeRedirect())
    headers = {
        'User-Agent': 'roblox-studio-web/1.0 (assistant http_get)',
        'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,*/*;q=0.5',
        'Accept-Encoding': 'identity',
    }
    req = _req.Request(url, headers=headers, method='GET')
    try:
        with opener.open(req, timeout=_ASSIST_HTTP_TIMEOUT) as resp:
            status = getattr(resp, 'status', None) or resp.getcode()
            final_url = resp.geturl()
            ctype = resp.headers.get('Content-Type', '') or ''
            raw = resp.read(_ASSIST_HTTP_MAX_BYTES + 1)
            truncated = len(raw) > _ASSIST_HTTP_MAX_BYTES
            if truncated:
                raw = raw[:_ASSIST_HTTP_MAX_BYTES]
    except _urlerr.HTTPError as e:
        try:
            detail = e.read(500).decode('utf-8', 'replace').strip().replace('\n', ' ')
        except Exception:
            detail = ''
        return jsonify(
            {'ok': False, 'error': _alang('HTTP %d: %s', 'HTTP %d: %s') % (e.code, (detail or e.reason or '')[:300])}
        ), 502
    except ValueError as e:
        return jsonify({'ok': False, 'error': str(e)[:300]}), 400
    except Exception as e:
        if isinstance(e, (socket.timeout, TimeoutError)):
            msg = _alang('Превышено время ожидания (%d с)', 'Request timed out (%d s)') % _ASSIST_HTTP_TIMEOUT
        else:
            msg = str(e)[:300]
        return jsonify({'ok': False, 'error': msg}), 502

    charset = None
    m = _re.search(r'charset\s*=\s*["\']?([A-Za-z0-9._-]+)', ctype, _re.I)
    if m:
        charset = m.group(1)
    try:
        raw_text = raw.decode(charset or 'utf-8', 'replace')
    except LookupError:
        raw_text = raw.decode('utf-8', 'replace')
    lower_ct = ctype.lower()
    is_html = (
        'html' in lower_ct
        or 'xml' in lower_ct
        and 'xhtml' in lower_ct
        or (not lower_ct and _re.match(r'\s*<(!doctype|html)', raw_text[:200], _re.I))
    )
    if is_html and not ('json' in lower_ct):
        text = _assist_html_to_text(raw_text)
    else:
        text = raw_text
    full_text = text
    matches = None
    if query:
        text, matches = _assist_http_extract_query(text, query, context_lines)
        if matches == 0:
            text = _alang('Совпадений для «%s» не найдено.', 'No matches for "%s".') % query
    elif not return_full and len(text) > 12000:
        text = text[:12000]
        truncated = True
    # Guard against pathological payloads reaching the model.
    if len(text) > 50000:
        text = text[:50000]
        truncated = True
    return jsonify(
        {
            'ok': True,
            'url': url,
            'final_url': final_url,
            'status': status,
            'content_type': ctype.split(';', 1)[0].strip(),
            'charset': charset or '',
            'truncated': truncated,
            'matches': matches,
            'text': text,
        }
    )


@flask_app.route('/assistant.js')
def assistant_js():
    return _no_cache(Response(ASSISTANT_JS, mimetype='application/javascript'))


@flask_app.route('/api/assistant/config', methods=['GET', 'POST'])
def assistant_config():
    deny = _assistant_guard()
    if deny:
        return deny
    cfg = _assistant_load()
    if request.method == 'POST':
        d = request.get_json(silent=True) or {}
        if isinstance(d.get('base_url'), str) and d['base_url'].strip():
            cfg['base_url'] = d['base_url'].strip()
        if isinstance(d.get('model'), str):
            cfg['model'] = d['model'].strip()
        if d.get('clear_key'):
            cfg['api_key'] = ''
        elif isinstance(d.get('api_key'), str) and d['api_key'].strip():
            cfg['api_key'] = d['api_key'].strip()
        if 'mcp' in d:
            old_mcp = dict(cfg.get('mcp') or {})
            try:
                new_mcp = _mcp_parse_config(d.get('mcp'))
                new_mcp = _mcp_unmask_config(new_mcp, old_mcp)
                for name, spec in new_mcp.items():
                    new_mcp[name] = _mcp_norm_spec(name, spec)
            except ValueError as e:
                return jsonify(
                    {
                        'ok': False,
                        'error': _alang('Некорректный MCP-конфиг: %s', 'Invalid MCP config: %s') % str(e)[:300],
                    }
                ), 400
            changed = [n for n in set(old_mcp) | set(new_mcp) if old_mcp.get(n) != new_mcp.get(n)]
            cfg['mcp'] = new_mcp
            _mcp_cache_clear()
            _mcp_stdio_close(changed)
        try:
            _assistant_save(cfg)
        except OSError as e:
            return jsonify(
                {'ok': False, 'error': _alang('Не удалось сохранить настройки: %s', 'Could not save settings: %s') % e}
            ), 500
    return jsonify(
        {
            'ok': True,
            'base_url': cfg['base_url'],
            'model': cfg['model'],
            'has_key': bool(cfg['api_key']),
            'mcp': _mcp_masked_config(cfg.get('mcp') or {}),
        }
    )


@flask_app.route('/api/assistant/mcp', methods=['GET'])
def assistant_mcp():
    deny = _assistant_guard()
    if deny:
        return deny
    refresh = request.args.get('refresh') == '1'
    cat = _mcp_catalog(_assistant_load(), refresh=refresh)
    return jsonify(
        {
            'ok': True,
            'servers': cat.get('servers') or [],
            'tools': [
                {'name': t['name'], 'server': t['server'], 'tool': t['tool'], 'description': t.get('description', '')}
                for t in (cat.get('tools') or [])
            ],
        }
    )


@flask_app.route('/api/assistant/mcp/call', methods=['POST'])
def assistant_mcp_call():
    deny = _assistant_guard()
    if deny:
        return deny
    d = request.get_json(silent=True) or {}
    name = d.get('name')
    args = d.get('arguments')
    if not isinstance(name, str) or not name.startswith('mcp__'):
        return jsonify({'ok': False, 'error': _alang('Неизвестный MCP-инструмент', 'Unknown MCP tool')}), 400
    if args is None:
        args = {}
    if not isinstance(args, dict):
        return jsonify(
            {'ok': False, 'error': _alang('Аргументы должны быть объектом', 'Arguments must be an object')}
        ), 400
    try:
        res, spec, _cfg = _mcp_call_tool_by_name(name, args)
    except Exception as e:
        cfg = _assistant_load()
        cat = _mcp_catalog(cfg)

        def _err_for(nm):
            hit = (cat.get('map') or {}).get(nm)
            if hit:
                return _mcp_sanitize(e, (cfg.get('mcp') or {}).get(hit[0]))
            return _mcp_sanitize(e)

        # drop the stdio process of the failing server, if any
        for sname in list(_MCP_STDIO):
            _mcp_stdio_drop(sname)
        return jsonify({'ok': False, 'error': 'MCP: ' + _err_for(name)}), 502
    if res is None:
        return jsonify(
            {'ok': False, 'error': _alang('MCP-инструмент не найден: %s', 'MCP tool not found: %s') % name[:200]}
        ), 404
    if not isinstance(res, dict):
        res = {'content': [{'type': 'text', 'text': str(res)}]}
    return jsonify({'ok': True, 'result': res})


@flask_app.route('/api/assistant/models')
def assistant_models():
    deny = _assistant_guard()
    if deny:
        return deny
    cfg = _assistant_load()
    if cfg['base_url'] == _RBX_AI_URL:
        return jsonify({'ok': True, 'models': ['auto'], 'contexts': {}})
    try:
        with _assistant_http(cfg['base_url'].rstrip('/') + '/models', cfg['api_key'], timeout=30) as resp:
            j = json.loads(resp.read().decode('utf-8', 'replace'))
    except Exception as e:
        return jsonify({'ok': False, 'error': _assistant_error(e)}), 502
    items = j.get('data') if isinstance(j, dict) else j
    ids = []
    for m in items or []:
        mid = m.get('id') if isinstance(m, dict) else None
        if isinstance(mid, str):
            ids.append(mid)
    ids = ids[:500]
    contexts = _ai_remember_windows(
        cfg['base_url'].rstrip('/'), j
    )  # {id: window in tokens}, if the provider reports it
    known = set(ids)
    return jsonify({'ok': True, 'models': ids, 'contexts': {k: v for k, v in contexts.items() if k in known}})


@flask_app.route('/api/assistant/usage', methods=['POST'])
def assistant_usage():
    """How much of the model's window the next request will take (an estimate): system + editor context + history + input."""
    deny = _assistant_guard()
    if deny:
        return deny
    cfg = _assistant_load()
    d = request.get_json(silent=True) or {}
    draft = d.get('draft')
    has_draft = isinstance(draft, str) and bool(draft.strip())
    if has_draft:
        d = dict(d)
        d['messages'] = list(d.get('messages') or []) + [{'role': 'user', 'content': draft[:3000]}]
    agentic = bool(d.get('agentic')) and cfg.get('base_url') == _RBX_AI_URL
    p = _ai_prepare(d, cfg, agentic=agentic)
    msgs = p['msgs']
    k = _AI_CALIB.get(cfg.get('model'), 1.0)
    inp = _ai_est_tokens(msgs[-1]['content']) + 4 if (has_draft and msgs and msgs[-1]['role'] == 'user') else 0
    hist = sum(_ai_est_tokens(m['content']) + 4 for m in (msgs[:-1] if inp else msgs))
    parts = {
        'system': int((_ai_est_tokens(p['base_system']) + 8) * k),
        'editor': int(_ai_est_tokens(p['ctx_text']) * k),
        'history': int(hist * k),
        'input': int(inp * k),
    }
    if d.get('has_image'):
        parts['image'] = 1100  # a screenshot ≤1024 px — on the order of 1k tokens for most vision models
    used = sum(parts.values())
    window = p['window'] or _AI_DEFAULT_WINDOW
    return jsonify(
        {
            'ok': True,
            'used': used,
            'window': window,
            'assumed': not p['window'],
            'percent': round(100.0 * used / window, 1),
            'parts': parts,
            'truncated': p['truncated'],
            'dropped': p['dropped'],
        }
    )


@flask_app.route('/api/assistant/chat', methods=['POST'])
def assistant_chat():
    deny = _assistant_guard()
    if deny:
        return deny
    cfg = _assistant_load()
    d = request.get_json(silent=True) or {}
    if isinstance(d.get('turn_id'), str) and isinstance(d.get('tool_results'), list):
        return _rbx_ai_agent_followup(d)
    if not cfg['model'] and cfg['base_url'] != _RBX_AI_URL:
        return jsonify(
            {
                'ok': False,
                'error': _alang(
                    'Не выбрана модель (⚙ в панели ассистента)', 'No model selected (⚙ in the assistant panel)'
                ),
            }
        ), 400
    agentic = bool(d.get('agentic')) and cfg['base_url'] == _RBX_AI_URL
    p = _ai_prepare(d, cfg, agentic=agentic)
    system, msgs = p['system'], p['msgs']
    if not msgs:
        return jsonify({'ok': False, 'error': _alang('Пустой запрос', 'Empty request')}), 400
    model = cfg['model']
    est_raw = _ai_raw_tokens(system, msgs)

    base = cfg['base_url'].rstrip('/')
    is_or = 'openrouter.ai' in base
    # a scene screenshot (only into the last user message; it doesn't go into the history)
    img = d.get('image')
    if not (
        isinstance(img, str)
        and len(img) < 6000000
        and img.startswith(('data:image/jpeg;base64,', 'data:image/png;base64,', 'data:image/webp;base64,'))
    ):
        img = None
    if base == _RBX_AI_URL:
        if agentic:
            return _rbx_ai_agent_start(system, msgs, img, d.get('thread_id'))
        return _rbx_ai_chat(system, msgs, img, d.get('thread_id'))
    plain_msgs = [{'role': 'system', 'content': system}] + msgs
    img_msgs = None
    if img and msgs[-1]['role'] == 'user':
        note = _alang(
            "\n\n[К сообщению приложен скриншот сцены (вид из редактора/игры).]",
            "\n\n[A screenshot of the scene (editor/game view) is attached.]",
        )
        img_msgs = plain_msgs[:-1] + [
            {
                'role': 'user',
                'content': [
                    {'type': 'text', 'text': msgs[-1]['content'] + note},
                    {'type': 'image_url', 'image_url': {'url': img}},
                ],
            }
        ]

    reply_mt = _ai_reply_tokens(p['window'])

    def make(messages, reasoning, mt=None):
        pl = {
            'model': cfg['model'],
            'stream': True,
            'temperature': 0.3,
            'max_tokens': mt or reply_mt,
            'messages': messages,
        }
        if reasoning:
            pl['reasoning'] = {
                'effort': 'low'
            }  # free reasoning models otherwise think for minutes before the first token
        return pl

    # request variants in order: with an image (+reasoning), with an image without reasoning,
    # without an image (+reasoning), without an image without reasoning. We move on only on 400/404/422.
    variants = []
    if img_msgs:
        variants.append((make(img_msgs, is_or), True))
        if is_or:
            variants.append((make(img_msgs, False), True))
    variants.append((make(plain_msgs, is_or), False))
    if is_or:
        variants.append((make(plain_msgs, False), False))
    if reply_mt > 3000:  # the provider didn't accept a large max_tokens — a last attempt with the old limit
        variants.append((make(plain_msgs, False, 3000), False))
    resp, last_err, sent_image = None, None, False
    for pl, with_img in variants:
        try:
            resp = _assistant_http(base + '/chat/completions', cfg['api_key'], pl)
            sent_image = with_img
            break
        except _urlerr.HTTPError as e:
            last_err = e
            if e.code not in (400, 404, 422):
                return jsonify({'ok': False, 'error': _assistant_error(e)}), 502
        except Exception as e:
            return jsonify({'ok': False, 'error': _assistant_error(e)}), 502
    if resp is None:
        return jsonify({'ok': False, 'error': _assistant_error(last_err)}), 502
    img_dropped = bool(img_msgs) and not sent_image
    msg_noimg = _alang(
        '📷 [Модель не принимает изображения — запрос отправлен без скриншота. Выбери модель с поддержкой картинок.]\n\n',
        '📷 [This model does not accept images — sent without the screenshot. Pick a vision model.]\n\n',
    )

    # we prepare messages in advance: the request context is no longer inside the generator
    msg_prov = _alang('\n\n[Ошибка провайдера: %s]', '\n\n[Provider error: %s]')
    msg_stream = _alang('\n\n[Ошибка потока: %s]', '\n\n[Stream error: %s]')

    def gen():
        # \x1f — a service «pulse»: the model is thinking (reasoning tokens aren't sent out),
        # the client shows «thinking…» and doesn't look frozen
        last_ping = 0.0
        if img_dropped:
            yield msg_noimg
        try:
            with resp:
                for raw in resp:
                    line = raw.decode('utf-8', 'replace').strip()
                    if not line.startswith('data:'):
                        continue
                    chunk = line[5:].strip()
                    if chunk == '[DONE]':
                        break
                    try:
                        j = json.loads(chunk)
                    except ValueError:
                        continue
                    if j.get('error'):
                        yield msg_prov % json.dumps(j['error'], ensure_ascii=False)[:300]
                        break
                    usage = j.get('usage')
                    if (not sent_image) and isinstance(usage, dict) and isinstance(usage.get('prompt_tokens'), int):
                        _ai_calibrate(model, usage['prompt_tokens'], est_raw)
                    delta = ((j.get('choices') or [{}])[0].get('delta')) or {}
                    t = delta.get('content')
                    if t:
                        yield t
                    elif delta.get('reasoning') or delta.get('reasoning_content') or delta.get('reasoning_details'):
                        now = time.time()
                        if now - last_ping > 1.0:
                            last_ping = now
                            yield '\x1f'
        except Exception as e:
            yield msg_stream % e

    return Response(
        gen(), mimetype='text/plain; charset=utf-8', headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'}
    )


if __name__ == '__main__':
    import threading
    import webbrowser
    import time

    if len(sys.argv) > 1:
        p = sys.argv[1]
        if Path(p).exists():
            try:
                parsed = parse_rbxl(p)
                state['parsed'] = parsed
                state['file_path'] = p
                print(f'[RbxStudio] Loaded: {p} ({len(parsed["referent_to_class"])} objects)')
            except Exception as e:
                print(f'[RbxStudio] Load error: {e}')

    # If PORT is already taken (typically a previous instance that is still
    # running or hung), werkzeug dies with SystemExit(1) and no clear message.
    # Pick the next free port instead and say so explicitly.
    import socket as _sock

    def _port_free(p):
        s = _sock.socket(_sock.AF_INET, _sock.SOCK_STREAM)
        try:
            s.bind(('0.0.0.0', p))
            return True
        except OSError:
            return False
        finally:
            s.close()

    run_port = PORT
    if not _port_free(run_port):
        print(f'[RbxStudio] Port {PORT} is already in use (another RbxStudio instance still running?)')
        for cand in range(PORT + 1, PORT + 21):
            if _port_free(cand):
                run_port = cand
                break
        else:
            print(f'[RbxStudio] No free port in {PORT}..{PORT + 20}. Close the old instance and try again.')
            _crash_report(f'No free port in {PORT}..{PORT + 20}')
            sys.exit(1)
        print(f'[RbxStudio] Using port {run_port} instead')

    url = f'http://127.0.0.1:{run_port}'
    print(f'[RbxStudio] Starting: {url}')

    def open_browser():
        time.sleep(2)
        # On Termux there is no ordinary GUI browser that understands
        # the standard python webbrowser.open() — it may find there
        # a text browser (links/w3m/lynx) and open it RIGHT IN THE
        # TERMINAL, which looks like a "dump" of HTML instead of a real
        # server launch. termux-open-url (from the Termux:API package)
        # correctly hands the link to the system Android browser.
        try:
            subprocess.run(
                ['termux-open-url', url],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=5,
            )
            return
        except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        # Not on Termux (or Termux:API isn't installed) — we try the ordinary
        # way, but only if it does NOT look like a text browser.
        if sys.platform != 'linux' or os.environ.get('TERMUX_VERSION'):
            return
        try:
            webbrowser.open(url)
        except Exception:
            pass

    threading.Thread(target=open_browser, daemon=True).start()
    # threaded=True is mandatory: without it Flask's single-threaded dev server
    # blocks ALL requests whatsoever (including the editor's ordinary work) for
    # the whole duration of a long /api/roblox/avatar3d/fetch — exactly because of
    # this the app looked "frozen" as a whole, not only the
    # avatar download dialog.
    try:
        flask_app.run(host='0.0.0.0', port=run_port, debug=False, use_reloader=False, threaded=True)
    except SystemExit as e:
        # werkzeug calls sys.exit(1) after printing the reason (e.g. the port
        # is in use). Record what the port looks like right now as well.
        probe = _sock.socket(_sock.AF_INET, _sock.SOCK_STREAM)
        try:
            probe.bind(('0.0.0.0', run_port))
            port_state = 'free now (was it a transient conflict?)'
        except OSError as pe:
            port_state = f'busy: {pe}'
        finally:
            probe.close()
        _crash_report(
            f'flask_app.run() exited with SystemExit({e.code!r})',
            *sys.exc_info(),
            extra=[f'port {run_port}: {port_state}'],
        )
        raise


@flask_app.route('/api/roblox/assistant-diagnostics')
def api_roblox_assistant_diagnostics():
    """Probe each resolved Roblox edge IP with consistent SNI and TLS settings.

    This endpoint does not read Roblox cookies, API keys, proxy values, or headers.
    """
    import os
    import platform
    import socket
    import ssl
    import sys
    import time

    hosts = ('www.roblox.com', _RBX_AI_HUB)
    results = []

    def connect_address(address, timeout=5):
        # getaddrinfo() returns a 5-tuple: family, type, proto, canonname, sockaddr.
        # Keep sockaddr intact: IPv6 addresses contain flowinfo and scopeid too.
        family, socktype, proto, _canonname, sockaddr = address
        sock = socket.socket(family, socktype, proto)
        try:
            sock.settimeout(timeout)
            sock.connect(sockaddr)
            return sock
        except Exception:
            sock.close()
            raise

    def tls_probe(address, host, min_version=None, max_version=None, alpn=None):
        started = time.monotonic()
        raw_sock = None
        try:
            context = ssl.create_default_context()
            if min_version is not None:
                context.minimum_version = min_version
            if max_version is not None:
                context.maximum_version = max_version
            if alpn:
                context.set_alpn_protocols(alpn)
            raw_sock = connect_address(address)
            with context.wrap_socket(raw_sock, server_hostname=host) as tls_sock:
                return {
                    'ok': True,
                    'version': tls_sock.version(),
                    'cipher': tls_sock.cipher()[0] if tls_sock.cipher() else None,
                    'alpn': tls_sock.selected_alpn_protocol(),
                    'ms': round((time.monotonic() - started) * 1000),
                }
        except Exception as exc:
            if raw_sock:
                try:
                    raw_sock.close()
                except OSError:
                    pass
            return {
                'ok': False,
                'error': '%s: %s' % (type(exc).__name__, str(exc)[:240]),
                'ms': round((time.monotonic() - started) * 1000),
            }

    for host in hosts:
        started = time.monotonic()
        try:
            resolved = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM, proto=socket.IPPROTO_TCP)
            unique = []
            seen = set()
            for entry in resolved:
                key = (entry[0], entry[1], entry[2], entry[4])
                if key not in seen:
                    seen.add(key)
                    unique.append(entry)
            addresses = unique[:4]
            dns = {
                'ok': bool(addresses),
                'addresses': [entry[4][0] for entry in addresses],
                'tested_count': len(addresses),
                'total_count': len(unique),
                'truncated': len(unique) > len(addresses),
                'ms': round((time.monotonic() - started) * 1000),
            }
        except Exception as exc:
            addresses = []
            dns = {
                'ok': False,
                'error': '%s: %s' % (type(exc).__name__, str(exc)[:240]),
                'ms': round((time.monotonic() - started) * 1000),
            }

        ip_results = []
        for address in addresses:
            ip = address[4][0]
            tcp_started = time.monotonic()
            try:
                with connect_address(address):
                    tcp = {'ok': True, 'ms': round((time.monotonic() - tcp_started) * 1000)}
            except Exception as exc:
                tcp = {
                    'ok': False,
                    'error': '%s: %s' % (type(exc).__name__, str(exc)[:240]),
                    'ms': round((time.monotonic() - tcp_started) * 1000),
                }

            tls = {
                'default': tls_probe(address, host),
                'tls_12': tls_probe(address, host, ssl.TLSVersion.TLSv1_2, ssl.TLSVersion.TLSv1_2),
                'tls_13': tls_probe(address, host, ssl.TLSVersion.TLSv1_3, ssl.TLSVersion.TLSv1_3),
                'default_alpn_http11': tls_probe(address, host, alpn=['http/1.1']),
            }
            ip_results.append(
                {'ip': ip, 'family': 'IPv6' if address[0] == socket.AF_INET6 else 'IPv4', 'tcp': tcp, 'tls': tls}
            )

        results.append({'host': host, 'dns': dns, 'ips': ip_results})

    proxy_names = ('HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy')
    return jsonify(
        {
            'ok': True,
            'runtime': {
                'python': sys.version.split()[0],
                'openssl': ssl.OPENSSL_VERSION,
                'platform': platform.platform(),
            },
            'proxy': {name.lower(): bool(os.environ.get(name)) for name in proxy_names},
            'hosts': results,
        }
    )
