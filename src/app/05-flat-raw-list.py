
@flask_app.route('/api/all_instances')
def api_all_instances():
    # A flat RAW list of ALL instances of the map — ref/class/name/parent, without
    # filtering HIDDEN classes, without a depth limit and without a nested
    # children structure (unlike /api/tree, which builds exactly what
    # Explorer draws and is deliberately trimmed for that).
    #
    # The Lua bridge (see index.html, startLuaScripts) needs the FULL picture of
    # the hierarchy — script.Parent must work for any script, even
    # if it is nested inside something Explorer hides. Lua used to take the
    # parent from the same tree as Explorer (/api/tree), and any
    # script under a filtered branch got Parent=nil with no
    # real reason on the script's own side.
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    r2c = parsed['referent_to_class']
    pm = parsed['parent_map']
    pr = parsed['props']
    children_by_parent = {}
    for ref, parent_ref in pm.items():
        children_by_parent.setdefault(parent_ref, []).append(ref)
    out = []
    for ref, cls in r2c.items():
        name = pr.get(ref, {}).get('Name', cls)
        item = {'ref': ref, 'cls': cls, 'name': name, 'parent': pm.get(ref, -1)}
        # Attributes and tags of an object from the file (Tool: viewModel/damage/..., force fields: PinkForcefield tags etc.) —
        # used not to be read at all, so GetAttribute/GetTagged on map objects always returned nil/empty.
        _pp = pr.get(ref, {})
        _ab = _pp.get('AttributesSerialize')
        if isinstance(_ab, (bytes, bytearray)) and _ab:
            _attrs = _decode_attributes(bytes(_ab))
            if _attrs:
                item['attrs'] = _attrs
        # Tool properties from the file (TextureId — the hotbar icon, ToolTip, CanBeDropped, ...): without them tool.TextureId was empty
        # and the hotbar drew slots without pictures.
        if cls == 'Tool':
            _tp = {}
            for _k in ('TextureId', 'ToolTip', 'CanBeDropped', 'RequiresHandle', 'Enabled', 'ManualActivationOnly'):
                _v = _pp.get(_k)
                if isinstance(_v, (str, bool)):
                    _tp[_k] = _v
            if _tp:
                item['gprops'] = _tp
        _tg = _decode_tags(_pp.get('Tags'), parsed.get('shared_strings') or [])
        if _tg:
            item['tags'] = _tg
        # Model.WorldPivotData (OptionalCFrame, world): without it Model.WorldPivot/GetPivot were computed
        # from the center of the bounds, and scripts like ElevatorSpawner (ELEV1.WorldPivot) failed on nil.
        _wp = _pp.get('WorldPivotData')
        if isinstance(_wp, dict):
            _wx, _wy, _wz = get_pos(_wp)
            item['pivot'] = {'p': [_wx, _wy, _wz], 'r': get_rot_matrix(_wp)}
        # Model.PrimaryPart (a reference to a part): the model's pivot = this part's pivot. Without it scripts like room spawning
        # (room.PrimaryPart = a door marker; room:PivotTo(...)) placed the room not by the marker but by the center of the bounds.
        if cls == 'Model':
            _ppr = _pp.get('PrimaryPart')
            if isinstance(_ppr, int) and not isinstance(_ppr, bool) and _ppr in r2c:
                item['refs'] = {'PrimaryPart': _ppr}
        if cls == 'Team':
            item['teamColor'] = _pp.get('TeamColor')
            item['autoAssignable'] = _pp.get('AutoAssignable', True)
        if cls == 'Sound':
            # SoundId/Volume/Looped — sounds set DIRECTLY IN THE FILE (rather than via
            # Instance.new(...).SoundId = ... from Lua). They used not to
            # reach here: the Lua bridge saw only cls/name/parent, so
            # the real HTMLAudioElement (see getOrCreateSoundEl in
            # index.html) never received a src for sounds already lying
            # in the map at load — audio.src stayed empty even
            # if Sound:Play() was honestly called.
            sp = pr.get(ref, {})
            item['soundId'] = sp.get('SoundId', '')
            item['volume'] = sp.get('Volume', 0.5)
            item['looped'] = sp.get('Looped', False)
            # PlaybackSpeed — the same "set right in the file, no script
            # touches it" as Octave below: FNF maps with a
            # ready-made "sped up" variant of a track (PlaybackSpeed=2.0 on
            # several of your Sounds) played at normal speed, because
            # only soundId/volume/looped used to get here.
            ps = sp.get('PlaybackSpeed', 1.0)
            if ps != 1.0:
                item['playbackSpeed'] = ps
            # PitchShiftSoundEffect — the REAL Roblox pitch mechanism (not the
            # deprecated scalar Sound.Pitch): a separate child
            # instance with Octave (speed multiplier = 2^Octave). It used to be
            # read nowhere at all — FNF maps with "sped up"/slowed
            # variants of a track (Octave set RIGHT in the file, without a single
            # line of script) played at normal speed, because the
            # effect simply wasn't connected to the real <audio> in any way.
            for child_ref in children_by_parent.get(ref, ()):
                if r2c.get(child_ref) == 'PitchShiftSoundEffect':
                    cp = pr.get(child_ref, {})
                    if cp.get('Enabled', True):
                        item['pitchOctave'] = cp.get('Octave', 0.0)
                    break
        elif cls == 'Attachment':
            item['att'] = _attachment_cf(pr.get(ref, {}))
        elif cls in _REF_PROP_CLASSES:
            # The Part0/Part1/Attachment0/Attachment1 references (welds and constraints): scripts use them to find what
            # is attached to what (for example, an accessory to the head via a RigidConstraint).
            qq = pr.get(ref, {})
            refs = {}
            for key in ('Part0', 'Part1', 'Attachment0', 'Attachment1'):
                if key in qq:
                    vv = qq.get(key)
                    refs[key] = vv if (isinstance(vv, int) and not isinstance(vv, bool) and vv in r2c) else -1
            if refs:
                item['refs'] = refs
        elif cls in _VALUE_CLASSES:
            # A ValueBase.Value lying IN THE FILE (IntValue/CFrameValue/...) — otherwise
            # Lua sees nil until a script writes something to .Value itself.
            val = _value_for_client(cls, pr.get(ref, {}).get('Value'))
            if val is not None:
                item['value'] = val
        if cls == 'Beam':
            # Color — a ColorSequence: for a ribbon we take the color of the first keypoint
            _bc = _pp.get('Color')
            if isinstance(_bc, list) and _bc and isinstance(_bc[0], dict):
                item['beamColor'] = [float(_bc[0].get('r', 1)), float(_bc[0].get('g', 1)), float(_bc[0].get('b', 1))]
            # Transparency — a NumberSequence: the ribbon is drawn with the average value (the TV's noise: 0.8 -> a faint overlay;
            # before, transparency was ignored and the beam showed up as opaque white bars)
            _bt = _pp.get('Transparency')
            if isinstance(_bt, list) and _bt and isinstance(_bt[0], dict):
                _vals = [float(k.get('value', 0)) for k in _bt if isinstance(k, dict)]
                if _vals:
                    item['beamTransparency'] = sum(_vals) / len(_vals)
        if cls in _FILE_PROP_CLASSES or cls == 'Terrain':
            _g, _t = _file_props_for_client(cls, pr.get(ref, {}), r2c)
            if cls == 'Highlight':
                # colors as numbers: the client draws the fill/outline and for clones as well (gprops are copied on Clone())
                _hq = pr.get(ref, {})
                for _pn, _gn in (('FillColor', 'HL_Fill'), ('OutlineColor', 'HL_Out')):
                    _c = _hq.get(_pn)
                    if isinstance(_c, dict) and all(k in _c for k in ('r', 'g', 'b')):
                        _g[_gn] = [float(_c['r']), float(_c['g']), float(_c['b'])]
                    else:
                        _g[_gn] = [1.0, 0.0, 0.0] if _pn == 'FillColor' else [1.0, 1.0, 1.0]
            if _g:
                item.setdefault('gprops', {}).update(_g)
            if _t:
                item['tprops'] = _t
        out.append(item)
    return jsonify({'ok': True, 'instances': out})


@flask_app.route('/api/scripts')
def api_scripts():
    # Returns all Scripts/LocalScripts with their source — used by the Lua runtime
    # in Play (see index.html, startLuaScripts/fengari) to start the scripts
    # with one request, rather than one by one via /api/instance/<ref> for each.
    # We return ModuleScripts too (the field 'runnable': False) — they do NOT
    # start automatically themselves (as in real Roblox), but the frontend
    # needs their source in advance so that require(moduleScriptInstance) can
    # compile/execute them on demand (see __require_module in
    # index.html). ModuleScript used not to be included here at all, and require()
    # was not implemented — the bare require() from the standard
    # Lua library was used ("bad argument #1 to 'require' (string expected, got
    # table)", because scripts call require(instance), not
    # require("module_name")).
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    r2c = parsed['referent_to_class']
    pm = parsed['parent_map']
    pr = parsed['props']
    out = []
    for ref, cls in r2c.items():
        if cls not in ('Script', 'LocalScript', 'ModuleScript'):
            continue
        props = pr.get(ref, {})
        enabled = props.get('Enabled', True)
        if isinstance(enabled, str):
            enabled = enabled.lower() in ('true', '1')
        # In .rbxl the disabled-script flag is stored as Disabled (not Enabled) — it used to be ignored,
        # and a Script with Disabled=true still ran in Play.
        disabled = props.get('Disabled', False)
        if isinstance(disabled, str):
            disabled = disabled.lower() in ('true', '1')
        if cls != 'ModuleScript' and (not enabled or disabled):
            continue
        out.append(
            {
                'ref': ref,
                'cls': cls,
                'name': props.get('Name', cls),
                'source': props.get('Source', '') or '',
                'parent': pm.get(ref, -1),
                'runnable': cls in ('Script', 'LocalScript'),
                # 'server' for Script, 'client' for LocalScript — see
                # SCRIPT_SIDE above. The frontend uses this only for
                # display (a badge in Output/Properties), not for real
                # network isolation.
                'side': (
                    'client' if (cls == 'Script' and props.get('RunContext') == 2) else SCRIPT_SIDE.get(cls, 'server')
                ),
                # Script.RunContext: 0 = Legacy (server), 1 = Server, 2 = Client — a Script with Client
                # runs on the client (Players.LocalPlayer exists there), not on the server
                'runContext': props.get('RunContext'),
            }
        )
    return jsonify({'ok': True, 'scripts': out})


@flask_app.route('/api/gui_tree')
def api_gui_tree():
    # A flat list of all GUI instances (ScreenGui and its descendants —
    # Frame/TextLabel/TextButton/TextBox/ImageLabel/ImageButton) with a narrow
    # set of properties (GUI_PROPS), which is enough for the frontend
    # (buildGuiOverlay in index.html) to assemble the overlay's DOM tree on top of the
    # 3D viewport in Play. In spirit — the same as what /api/scripts does
    # for Script/LocalScript: one request instead of N calls to
    # /api/instance/<ref> for each GUI object.
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    r2c = parsed['referent_to_class']
    pm = parsed['parent_map']
    pr = parsed['props']

    out = []
    for ref, cls in r2c.items():
        if cls not in GUI_CLASSES:
            continue
        props = pr.get(ref, {})
        enabled = props.get('Enabled', True)
        if isinstance(enabled, str):
            enabled = enabled.lower() in ('true', '1')
        item = {
            'ref': ref,
            'cls': cls,
            'parent': pm.get(ref, -1),
            'enabled': enabled,
        }
        for pname in GUI_PROPS:
            if pname in props:
                v = props[pname]
                # MaxDistance = inf (the default for BillboardGui) can't be sent in JSON: Infinity is invalid,
                # fetch().json() fails and the whole of Play with it. No field = no distance limit.
                if isinstance(v, float) and (v != v or v in (float('inf'), float('-inf'))):
                    continue
                item[pname] = v
        out.append(item)
    return jsonify({'ok': True, 'elements': out})


@flask_app.route('/api/tree')
def api_tree():
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Файл не загружен', 'No file loaded')}), 400
    r2c = parsed['referent_to_class']
    pm = parsed['parent_map']
    pr = parsed['props']
    children_of = {}
    for child, parent in pm.items():
        children_of.setdefault(parent, []).append(child)

    def node(ref, depth=0, vis=None):
        if vis is None:
            vis = set()
        if ref in vis or depth > 60:
            return None
        vis.add(ref)
        cls = r2c.get(ref, '?')

        # Skip hidden classes
        if cls in HIDDEN:
            return None

        name = pr.get(ref, {}).get('Name', cls)

        # Collect children (recursively)
        kids = []
        for c in sorted(children_of.get(ref, [])):
            # Create a vis copy for each branch
            child_node = node(c, depth + 1, vis.copy())
            if child_node:
                kids.append(child_node)

        return {'ref': ref, 'cls': cls, 'name': name, 'icon': icon_src(cls), 'children': kids}

    # Root elements (parent = -1 or missing from parent_map)
    roots = []
    # Find all refs whose parent = -1 or whose parent is missing from r2c
    root_refs = set()
    for ref in r2c:
        parent = pm.get(ref, -1)
        if parent == -1 or parent not in r2c:
            root_refs.add(ref)

    # Also add explicitly specified children of -1
    for ref in children_of.get(-1, []):
        root_refs.add(ref)

    for ref in sorted(root_refs):
        cls = r2c.get(ref, '?')
        if cls not in HIDDEN:
            n = node(ref)
            if n:
                roots.append(n)

    return jsonify({'ok': True, 'tree': roots})


@flask_app.route('/api/scene', methods=['GET', 'POST'])
def api_scene():
    # Templates (ServerStorage/ReplicatedStorage): the client doesn't draw them in Play, but Clone() needs the data — we return ALL at once,
    # without a distance limit (otherwise clones of distant room/enemy templates remain without a mesh).
    if request.args.get('nw') == '1':
        if not state['parsed']:
            return jsonify({'ok': True, 'objects': []})
        return jsonify({'ok': True, 'objects': [o for o in build_all_scene_objects() if o.get('nw')]})
    # POST with the body {cx,cy,cz,load_radius,limit,chunk} — used by
    # Play streaming (see index.html, refreshStreamedGeometry): simply
    # "all objects within load_radius of the player", without raycasting and without
    # the camera direction (see get_chunk_index/gather_objects_in_radius
    # above — the chunk-based approach, as in Minecraft/UE5 World Partition).
    # GET with query parameters stays as it was for the other calls
    # (the editor's ordinary scene load) and for pts= from older versions.
    body = request.get_json(silent=True) if request.method == 'POST' else None
    body = body or {}

    def num(name, cast=float):
        if name in body:
            try:
                return cast(body[name])
            except (TypeError, ValueError):
                return None
        return request.args.get(name, type=cast)

    cx = num('cx')
    cy = num('cy')
    cz = num('cz')
    r = num('r')
    limit = num('limit', int)
    if 'chunk' in body:
        chunk = bool(body['chunk'])
    else:
        chunk = request.args.get('chunk', type=int, default=0) == 1

    load_radius = num('load_radius')
    if load_radius is not None and cx is not None and cy is not None and cz is not None:
        # Chunk-based path: fast candidate selection via the cell grid
        # (gather_objects_in_radius), already sorted by distance —
        # we just take the nearest limit.
        by_dist = gather_objects_in_radius(cx, cy, cz, load_radius)
        objs = [o for _, o in by_dist]
        total = len(objs)
        if chunk:
            objs = chunk_large_objects(objs)
            # chunk_large_objects splits large objects only AFTER the selection
            # by radius here (unlike get_chunk_index, where the splitting
            # happens before laying out into cells) — the distance order isn't
            # spoiled by this: parts of one big object stay next
            # to each other in the list.
        if limit is not None:
            objs = objs[:limit]
        return jsonify({'ok': True, 'objects': objs, 'total': total})

    # The old points-based path (used by the other calls —
    # the ordinary scene load in the editor, where raycast/radius aren't needed).
    points = []
    if cx is not None and cy is not None and cz is not None:
        points.append((cx, cy, cz))

    # pts=x,y,z;x,y,z;... — backward compatibility.
    pts_raw = body.get('pts') if 'pts' in body else request.args.get('pts')
    if pts_raw:
        groups = pts_raw if isinstance(pts_raw, list) else pts_raw.split(';')
        for group in groups:
            parts = group.split(',') if isinstance(group, str) else group
            if len(parts) == 3:
                try:
                    points.append((float(parts[0]), float(parts[1]), float(parts[2])))
                except (ValueError, TypeError):
                    pass

    objs, total = make_scene_objects(cx, cy, cz, r, limit, chunk=chunk, points=points or None)
    return jsonify({'ok': True, 'objects': objs, 'total': total, 'rev': id(state.get('parsed'))})


@flask_app.route('/api/proximity_prompts')
def api_proximity_prompts():
    """All ProximityPrompts on the map — all at once and once only (the list is usually
    small, not tied to radius-based streaming, and the object itself
    may be needed by the player before it gets into the camera's LOD radius). The client measures the distance to parentRef itself every frame — here
    only the static data from the file."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': 'nothing open'}), 400
    out = []
    for ref, cls in parsed['referent_to_class'].items():
        if cls != 'ProximityPrompt':
            continue
        props = parsed['props'].get(ref, {})
        parent_ref = parsed['parent_map'].get(ref, -1)
        parent_cls = parsed['referent_to_class'].get(parent_ref)
        if parent_cls not in PART_CLASSES and parent_cls != 'Model':
            continue  # the prompt isn't on a part/model — there is nothing to measure the distance from
        enabled = props.get('Enabled', True)
        if isinstance(enabled, str):
            enabled = enabled.lower() in ('true', '1')
        requires_los = props.get('RequiresLineOfSight', True)
        if isinstance(requires_los, str):
            requires_los = requires_los.lower() in ('true', '1')
        out.append(
            {
                'ref': ref,
                'parentRef': parent_ref,
                'actionText': props.get('ActionText', 'Interact'),
                'objectText': props.get('ObjectText', ''),
                'keyCode': props.get('KeyboardKeyCode', 'E'),
                'holdDuration': safe_float(props.get('HoldDuration', 0.0), 0.0),
                'maxDistance': safe_float(props.get('MaxActivationDistance', 10.0), 10.0),
                'requiresLineOfSight': bool(requires_los),
                'enabled': bool(enabled),
                'style': props.get('Style', 0),
                'gamepadKeyCode': props.get('GamepadKeyCode', 1000),
            }
        )
    return jsonify({'ok': True, 'prompts': out})


@flask_app.route('/api/spawn')
def api_spawn_point():
    # A separate handler, independent of which piece of the scene is currently
    # loaded in the editor — needed so that Play always finds the spawn
    # point, even if it didn't fall into the camera's current LOD radius.
    #
    # A map may have several SpawnLocations (team spawns and
    # the like). We prefer Anchored=true — an unanchored spawn often
    # hangs in the air (decorative/on a moving platform) and drops the
    # player into the void if it is chosen first just by file order.
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': 'nothing open'}), 400

    candidates = []
    for ref, cls in parsed['referent_to_class'].items():
        if cls != 'SpawnLocation':
            continue
        props = parsed['props'].get(ref, {})
        if props.get('Visible') is False:
            continue
        cf = props.get('CFrame', {})
        px, py, pz = get_pos(cf)
        sz = props.get('Size', props.get('size', {}))
        sy = safe_float(sz.get('y', 1), 1) if isinstance(sz, dict) else 1
        anchored = props.get('Anchored', False)
        if isinstance(anchored, str):
            anchored = anchored.lower() in ('true', '1')
        neutral = props.get('Neutral', True)
        if isinstance(neutral, str):
            neutral = neutral.lower() in ('true', '1')
        candidates.append((bool(anchored), px, py + sy * 0.5, pz, props.get('TeamColor'), bool(neutral)))

    if not candidates:
        return jsonify({'ok': False, 'error': 'no SpawnLocation in scene'})

    # team=auto: as in Roblox, on joining the player goes to the first AutoAssignable team and appears at the SpawnLocation
    # of THEIR team (TeamColor matches, Neutral=false); if there is none — at a neutral one. Previously just the first spawn was taken,
    # and a Pink player ended up in the green zone, on the other side of an enemy force field.
    if request.args.get('team') == 'auto':
        team_color = None
        for ref, cls in parsed['referent_to_class'].items():
            if cls == 'Team' and parsed['props'].get(ref, {}).get('AutoAssignable', True):
                team_color = parsed['props'].get(ref, {}).get('TeamColor')
                break
        if team_color is not None:
            exact = [c for c in candidates if c[4] == team_color and not c[5]]
            neutral_c = [c for c in candidates if c[5]]
            if exact:
                candidates = exact
            elif neutral_c:
                candidates = neutral_c

    candidates.sort(key=lambda c: not c[0])  # anchored=True first
    x, y, z = candidates[0][1], candidates[0][2], candidates[0][3]
    return jsonify({'ok': True, 'x': x, 'y': y, 'z': z, 'anchored': candidates[0][0]})


@flask_app.route('/api/instance/<int:ref>')
def api_get_instance(ref):
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    cls = parsed['referent_to_class'].get(ref, '?')
    props = {k: serialize_prop(v) for k, v in parsed['props'].get(ref, {}).items()}
    # Listening to a sound right from Explorer (buildSoundPreviewRow) used to
    # play it "as is", without PlaybackSpeed/PitchShiftSoundEffect —
    # it sounded different from the real game. Octave lies not in the Sound itself but
    # in the child PitchShiftSoundEffect, so we look for it separately, as in
    # /api/all_instances.
    pitch_octave = None
    if cls == 'Sound':
        for child_ref, parent_ref in parsed['parent_map'].items():
            if parent_ref != ref:
                continue
            if parsed['referent_to_class'].get(child_ref) == 'PitchShiftSoundEffect':
                cp = parsed['props'].get(child_ref, {})
                if cp.get('Enabled', True):
                    pitch_octave = safe_float(cp.get('Octave', 0.0), 0.0)
                break
    return jsonify(
        {
            'ok': True,
            'ref': ref,
            'cls': cls,
            'icon': icon_src(cls),
            'props': props,
            'parent': parsed['parent_map'].get(ref, -1),
            'pitchOctave': pitch_octave,
        }
    )


def _rbx_post_json(url, data):
    """Sends a POST request with a JSON body and returns the parsed JSON."""
    req = _req.Request(url, data=data, headers=_roblox_headers())
    req.add_header('Content-Type', 'application/json')
    try:
        with _req.urlopen(req, timeout=20) as resp:
            raw = _rbx_maybe_gunzip(resp.read())
            raw_text = raw.decode('utf-8', 'replace')
        return json.loads(raw_text)
    except _urlerr.HTTPError as e:
        body = _rbx_maybe_gunzip(e.read()).decode('utf-8', 'replace')[:300]
        raise RuntimeError(f'HTTP {e.code} from Roblox: {body}')
    except Exception as e:
        raise RuntimeError(str(e))


@flask_app.route('/api/roblox/bodycolors', methods=['GET'])
def api_roblox_bodycolors():
    """Body colours of a user's avatar, for building a character rig in plugins."""
    try:
        d = _rbx_get_json('https://avatar.roblox.com/v2/avatar/users/%d/avatar' % int(request.args.get('id', '')))
        return jsonify({'ok': True, 'colors': d['bodyColor3s']})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


@flask_app.route('/api/roblox/username', methods=['GET'])
def api_roblox_username():
    """Nickname by user ID (for plugins: Players:GetNameFromUserIdAsync)."""
    try:
        d = _rbx_get_json('https://users.roblox.com/v1/users/%d' % int(request.args.get('id', '')))
        return jsonify({'ok': True, 'name': d['name']})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502


@flask_app.route('/api/roblox/userid', methods=['GET'])
def api_roblox_userid():
    """Get a User ID by nickname via the official Roblox API.
    Requires .ROBLOSECURITY (authorization)."""
    username = request.args.get('username', '').strip()
    if not username:
        return jsonify({'ok': False, 'error': 'Missing username'}), 400

    if _roblox_cookie() is None:
        return jsonify(
            {
                'ok': False,
                'error': 'not_logged_in',
                'message': _alang('Сначала войдите в аккаунт Roblox.', 'Sign in to your Roblox account first.'),
            }
        ), 401

    try:
        # We use the official Roblox endpoint
        resp = _rbx_post_json(
            'https://users.roblox.com/v1/usernames/users',
            json.dumps({'usernames': [username], 'excludeBannedUsers': False}).encode('utf-8'),
        )
        # _rbx_get_json does a GET by default. We need a POST.
        # We'll have to change _rbx_get_json a little or write a separate function.
        # Let's rewrite _rbx_get_json to support POST.
        # Or create a new function _rbx_post_json.
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)}), 502

    # Response handling
    if isinstance(resp, dict) and resp.get('data') and len(resp['data']) > 0:
        user_data = resp['data'][0]
        return jsonify(
            {
                'ok': True,
                'id': user_data['id'],
                'displayName': user_data.get('displayName', ''),
                'name': user_data.get('name', ''),
            }
        )
    else:
        return jsonify({'ok': False, 'error': _alang('Пользователь не найден', 'User not found')}), 404


def build_rot_matrix_from_deg(rx_deg, ry_deg, rz_deg):
    """Builds a 3x3 rotation matrix (row-major, 9 elements) from angles in
    degrees — with the same convention as get_rot_matrix() and the decomposition in
    rbxl_parser.py (R = Rx(rx) * Ry(ry) * Rz(rz)), so that Rotation and CFrame
    stay consistent in both directions."""
    rx, ry, rz = math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)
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


# ---- Transforms (the Move/Rotate/Scale/Pivot tools) --------------------------------------------------
# The canonical CFrame understood by both the scene (get_pos/get_rot_matrix) and saving (s_cframe):
# {'matrix': [R00..R22 by rows], 'position': {x,y,z}}. Editing Position/Rotation used to write a 12-element
# matrix with the position inside — s_cframe read only the first 9 numbers from it and lost the position on save.
_IDENT3 = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]


def _m3_to_euler_deg(m):
    """The inverse of build_rot_matrix_from_deg (R = Rx*Ry*Rz) -> (rx, ry, rz) in degrees."""
    r00, r01, r02, r10, r11, r12, r20, r21, r22 = m
    ry = math.asin(max(-1.0, min(1.0, r02)))
    if abs(r02) < 0.99999:
        rx = math.atan2(-r12, r22)
        rz = math.atan2(-r01, r00)
    else:
        rx = math.atan2(r21, r11)
        rz = 0.0
    return math.degrees(rx), math.degrees(ry), math.degrees(rz)


def _cf_read(cf, fallback_pos=None):
    """CFrame dict -> (pos[3], rot[9])."""
    if isinstance(cf, dict) and ('position' in cf or 'matrix' in cf):
        pos = list(get_pos(cf))
        if fallback_pos is not None and pos == [0.0, 0.0, 0.0]:
            pos = list(fallback_pos)
        return pos, [float(v) for v in get_rot_matrix(cf)]
    return list(fallback_pos or (0.0, 0.0, 0.0)), list(_IDENT3)


def _cf_make(pos, rot):
    return {'matrix': [float(v) for v in rot], 'position': {'x': float(pos[0]), 'y': float(pos[1]), 'z': float(pos[2])}}


def _part_pose(props):
    p = props.get('Position')
    fb = (
        (safe_float(p.get('x', 0)), safe_float(p.get('y', 0)), safe_float(p.get('z', 0)))
        if isinstance(p, dict)
        else None
    )
    return _cf_read(props.get('CFrame'), fb)


def _part_set_size(props, size):
    """Size is stored in the file under the binary name 'size' (the serializer writes it), 'Size' is a derived
    field for the panel: editing only 'Size' was lost on save."""
    v = {'x': float(size[0]), 'y': float(size[1]), 'z': float(size[2])}
    props['Size'] = v
    props['size'] = dict(v)


def _part_set_pose(props, pos, rot):
    """A unified write of a part's pose: CFrame + the auxiliary Position/Rotation (read by the Properties panel)."""
    props['CFrame'] = _cf_make(pos, rot)
    props['Position'] = {'x': float(pos[0]), 'y': float(pos[1]), 'z': float(pos[2])}
    rx, ry, rz = _m3_to_euler_deg(rot)
    props['Rotation'] = {'x': rx, 'y': ry, 'z': rz}


_TRANSFORM_PROP_NAMES = ['CFrame', 'Position', 'Rotation', 'Size', 'PivotOffset', 'WorldPivotData']


def _subtree_refs(parsed, root):
    kids = {}
    for c, p in parsed['parent_map'].items():
        kids.setdefault(p, []).append(c)
    out, stack = [], [root]
    while stack:
        r = stack.pop()
        out.append(r)
        stack.extend(kids.get(r, ()))
    return out


def _vec3(v, default=(0.0, 0.0, 0.0)):
    try:
        return [float(v[0]), float(v[1]), float(v[2])]
    except (TypeError, ValueError, IndexError, KeyError):
        return list(default)


def _mat9(v):
    try:
        m = [float(x) for x in v]
        return m if len(m) == 9 else list(_IDENT3)
    except (TypeError, ValueError):
        return list(_IDENT3)


def _obb_corners(pos, rot, size):
    hx, hy, hz = size[0] / 2.0, size[1] / 2.0, size[2] / 2.0
    out = []
    for sx in (-hx, hx):
        for sy in (-hy, hy):
            for sz in (-hz, hz):
                v = _m3_vec(rot, [sx, sy, sz])
                out.append([pos[0] + v[0], pos[1] + v[1], pos[2] + v[2]])
    return out


def _part_size(props):
    sz = props.get('Size', props.get('size'))
    if isinstance(sz, dict):
        return [max(0.05, safe_float(sz.get(a, 1), 1)) for a in ('x', 'y', 'z')]
    return [1.0, 1.0, 1.0]


def _part_pivot(props):
    """A part's world pivot = CFrame * PivotOffset -> (pos, rot)."""
    pos, rot = _part_pose(props)
    po = props.get('PivotOffset')
    if isinstance(po, dict):
        pp, pr = _cf_read(po)
        off = _m3_vec(rot, pp)
        return [pos[0] + off[0], pos[1] + off[1], pos[2] + off[2]], _m3_mul(rot, pr)
    return pos, rot


@flask_app.route('/api/transform_info')
def api_transform_info():
    """For the gizmo: the pivot, dimensions and (for a part) the size/pose of the selected objects."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    r2c = parsed['referent_to_class']
    out = {}
    for tok in (request.args.get('refs') or '').split(','):
        try:
            ref = int(tok)
        except ValueError:
            continue
        if ref not in r2c:
            continue
        lo, hi, n = [1e30] * 3, [-1e30] * 3, 0
        for r in _subtree_refs(parsed, ref):
            if r2c.get(r) not in PART_CLASSES:
                continue
            pr = parsed['props'].get(r, {})
            if pr.get('Visible') is False:
                pass
            pos, rot = _part_pose(pr)
            for c in _obb_corners(pos, rot, _part_size(pr)):
                for i in range(3):
                    lo[i] = min(lo[i], c[i])
                    hi[i] = max(hi[i], c[i])
            n += 1
        item = {'cls': r2c[ref], 'n': n}
        if n:
            item['min'], item['max'] = lo, hi
        props = parsed['props'].get(ref, {})
        if r2c[ref] in PART_CLASSES:
            pos, rot = _part_pose(props)
            ppos, prot = _part_pivot(props)
            item.update(
                {
                    'pivot': {'p': ppos, 'r': prot},
                    'cf': {'p': pos, 'r': rot},
                    'size': _part_size(props),
                    'hasPivotOffset': isinstance(props.get('PivotOffset'), dict),
                }
            )
        else:
            wp = props.get('WorldPivotData')
            pp = props.get('PrimaryPart')
            if isinstance(wp, dict):
                p, r = _cf_read(wp)
                item['pivot'] = {'p': p, 'r': r}
                item['explicitPivot'] = True
            elif isinstance(pp, int) and not isinstance(pp, bool) and pp in r2c and r2c[pp] in PART_CLASSES:
                p, r = _part_pivot(parsed['props'].get(pp, {}))
                item['pivot'] = {'p': p, 'r': r}
            elif n:
                item['pivot'] = {'p': [(lo[i] + hi[i]) / 2.0 for i in range(3)], 'r': list(_IDENT3)}
        out[str(ref)] = item
    return jsonify({'ok': True, 'refs': out})


@flask_app.route('/api/transform', methods=['POST'])
def api_transform():
    """Batch transform editing (one request for the whole gesture in the editor).
    ops: [{ref, delta:{r:[9], t:[3], pivot:[3], k}}           — a rigid shift/rotation/uniform scale of ref and ALL its descendant parts,
    {ref, cframe:{p:[3], r:[9]}, size:[3]}              — the absolute pose/size of one part,
    {ref, pivotOffset:{p,r}|null}                        — a part's PivotOffset (null = reset),
    {ref, worldPivot:{p,r}}                              — a model's WorldPivot}"""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    ops = (request.json or {}).get('ops')
    if not isinstance(ops, list) or not ops:
        return jsonify({'ok': False, 'error': 'ops'}), 400
    r2c = parsed['referent_to_class']
    changed = {}  # ref -> the «before» snapshot

    def touch(ref):
        if ref not in changed:
            changed[ref] = (
                _collab_snapshot_props(parsed, ref, _TRANSFORM_PROP_NAMES) if _collab['on'] or _cg['on'] else None
            )
        return parsed['props'].setdefault(ref, {})

    with _collab_cond:
        for op in ops:
            ref = op.get('ref') if isinstance(op, dict) else None
            if ref not in r2c:
                continue
            d = op.get('delta')
            if isinstance(d, dict):
                R = _mat9(d.get('r'))
                T = _vec3(d.get('t'))
                C = _vec3(d.get('pivot'))
                k = float(d.get('k', 1.0) or 1.0)
                for r in _subtree_refs(parsed, ref):
                    cls = r2c.get(r)
                    if cls in PART_CLASSES:
                        pr = touch(r)
                        pos, rot = _part_pose(pr)
                        rel = [pos[i] - C[i] for i in range(3)]
                        rr = _m3_vec(R, rel)
                        npos = [C[i] + k * rr[i] + T[i] for i in range(3)]
                        _part_set_pose(pr, npos, _m3_mul(R, rot))
                        if k != 1.0:
                            sz = pr.get('Size')
                            if isinstance(sz, dict):
                                _part_set_size(pr, [safe_float(sz.get(a, 1), 1) * k for a in ('x', 'y', 'z')])
                            po = pr.get('PivotOffset')
                            if isinstance(po, dict):
                                pp, prr = _cf_read(po)
                                pr['PivotOffset'] = _cf_make([v * k for v in pp], prr)
                    wp = parsed['props'].get(r, {}).get('WorldPivotData')
                    if isinstance(wp, dict):
                        pr = touch(r)
                        pos, rot = _cf_read(wp)
                        rel = [pos[i] - C[i] for i in range(3)]
                        rr = _m3_vec(R, rel)
                        pr['WorldPivotData'] = _cf_make([C[i] + k * rr[i] + T[i] for i in range(3)], _m3_mul(R, rot))
                continue
            pr = None
            cf = op.get('cframe')
            if isinstance(cf, dict) and r2c.get(ref) in PART_CLASSES:
                pr = touch(ref)
                _part_set_pose(pr, _vec3(cf.get('p')), _mat9(cf.get('r')))
            sz = op.get('size')
            if sz is not None and r2c.get(ref) in PART_CLASSES:
                pr = touch(ref)
                v = _vec3(sz, (1.0, 1.0, 1.0))
                _part_set_size(pr, [max(0.05, v[0]), max(0.05, v[1]), max(0.05, v[2])])
            if 'pivotOffset' in op and r2c.get(ref) in PART_CLASSES:
                pr = touch(ref)
                po = op.get('pivotOffset')
                if po is None:
                    pr.pop('PivotOffset', None)
                else:
                    pr['PivotOffset'] = _cf_make(_vec3(po.get('p')), _mat9(po.get('r')))
            wpv = op.get('worldPivot')
            if isinstance(wpv, dict):
                pr = touch(ref)
                pr['WorldPivotData'] = _cf_make(_vec3(wpv.get('p')), _mat9(wpv.get('r')))
        if not changed:
            return jsonify({'ok': True, 'changed': []})
        parsed['_modified'] = True
        bump_scene_version()
        if _collab['on'] or _cg['on']:
            try:
                refs = list(changed)
                undo = [('props', r, changed[r]) for r in refs if changed[r] is not None]
                redo = [
                    ('props', r, _collab_snapshot_props(parsed, r, _TRANSFORM_PROP_NAMES))
                    for r in refs
                    if changed[r] is not None
                ]
                cls, nm = _collab_obj(parsed, refs[0])
                _collab_push('set', refs[0], nm, cls, prop='Transform', n=len(refs), undo=undo, redo=redo)
            except Exception:
                traceback.print_exc()
    return jsonify({'ok': True, 'changed': list(changed)})


def _plugin_joint_poses(parsed, start):
    """Follow Motor6D chains from the edited part, using Part0*C0 = Part1*C1."""
    classes, props = parsed['referent_to_class'], parsed['props']
    if classes.get(start) == 'Motor6D':
        start = props[start].get('Part0')
    if type(start) is not int or classes.get(start) not in PART_CLASSES:
        return {}
    edges = {}
    for ref, cls in classes.items():
        if cls != 'Motor6D':
            continue
        joint = props.get(ref, {})
        a, b = joint.get('Part0'), joint.get('Part1')
        if type(a) is int and type(b) is int and classes.get(b) in PART_CLASSES and joint.get('Enabled', True):
            edges.setdefault(a, []).append((b, joint))
    changed, queue = {start: _cf_make(*_part_pose(props.get(start, {})))}, [start]
    for part in queue:
        pos, rot = _cf_read(changed[part])
        for child, joint in edges.get(part, []):
            if child in changed:
                continue
            p0, r0 = _cf_read(joint.get('C0'))
            p1, r1 = _cf_read(joint.get('C1'))
            child_rot = _m3_mul(_m3_mul(rot, r0), [r1[i] for i in (0, 3, 6, 1, 4, 7, 2, 5, 8)])
            child_pos = [p + a - b for p, a, b in zip(pos, _m3_vec(rot, p0), _m3_vec(child_rot, p1))]
            _part_set_pose(props.setdefault(child, {}), child_pos, child_rot)
            changed[child] = props[child]['CFrame']
            queue.append(child)
    return changed


@flask_app.route('/api/instance/<int:ref>', methods=['POST'])
@_collab_track('set')
def api_set_prop(ref):
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    data = request.json or {}
    prop = data.get('prop')
    val = data.get('value')
    if prop is not None and ref in parsed['referent_to_class']:
        props = parsed['props'].setdefault(ref, {})
        props[prop] = val
        parsed['_modified'] = True
        bump_scene_version()
        if data.get('plugin'):
            cls = parsed['referent_to_class'][ref]
            _plugin_prop_type(parsed, cls, prop)
            if prop == 'CFrame' and cls in PART_CLASSES and isinstance(val, dict):
                _part_set_pose(props, *_cf_read(val))
            if (prop == 'CFrame' and cls in PART_CLASSES) or (prop in ('C0', 'C1') and cls == 'Motor6D'):
                return jsonify(ok=True, poses=_plugin_joint_poses(parsed, ref))

        # CFrame in make_scene_objects has priority over Position/Rotation — we synchronize,
        # and write in canonical form (see _part_set_pose), otherwise the position was lost on save.
        if prop == 'Size' and isinstance(val, dict):
            _part_set_size(
                props, [safe_float(val.get('x', 1), 1), safe_float(val.get('y', 1), 1), safe_float(val.get('z', 1), 1)]
            )
        if prop == 'Position' and isinstance(val, dict):
            _pos, _rot = _part_pose(props)
            _part_set_pose(
                props, [safe_float(val.get('x', 0)), safe_float(val.get('y', 0)), safe_float(val.get('z', 0))], _rot
            )
        elif prop == 'Rotation' and isinstance(val, dict):
            _pos, _rot = _part_pose(props)
            _part_set_pose(
                props,
                _pos,
                build_rot_matrix_from_deg(
                    safe_float(val.get('x', 0)), safe_float(val.get('y', 0)), safe_float(val.get('z', 0))
                ),
            )
    return jsonify({'ok': True})


def _m3_mul(a, b):
    """3x3 (by rows, 9 numbers) * 3x3."""
    return [sum(a[i * 3 + k] * b[k * 3 + j] for k in range(3)) for i in range(3) for j in range(3)]


def _m3_vec(m, v):
    return [m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2] for i in range(3)]


_PARTICLE_PROPS = (
    'Enabled',
    'Rate',
    'Lifetime',
    'Speed',
    'SpreadAngle',
    'Rotation',
    'RotSpeed',
    'Size',
    'Transparency',
    'Color',
    'Squash',
    'Acceleration',
    'Drag',
    'Texture',
    'LightEmission',
    'LightInfluence',
    'Brightness',
    'EmissionDirection',
    'LockedToPart',
    'TimeScale',
    'ZOffset',
    'Shape',
    'ShapeStyle',
    'ShapeInOut',
    'ShapePartial',
    'Orientation',
    'VelocityInheritance',
    'WindAffectsDrag',
)


# Template-storage containers: the objects inside don't exist in the world (they appear only when a script does Clone() into Workspace)
_NOT_IN_WORLD_ROOTS = ('ServerStorage', 'ReplicatedStorage', 'StarterPack')


def _ref_in_world(ref, pmap, r2c):
    """False if the object lies in ServerStorage/ReplicatedStorage/StarterPack (a template, not part of the world)."""
    root, g = ref, 0
    while pmap.get(root) in r2c and g < 500:
        root = pmap[root]
        g += 1
    return r2c.get(root) not in _NOT_IN_WORLD_ROOTS


@flask_app.route('/api/particles')
def api_particles():
    """All ParticleEmitters of the scene: where they stand (the emitter's world position/rotation
    and the one relative to the part) and their properties. They are drawn by the client
    (script.js, the «PARTICLES» block). The emitter's parent is an Attachment (a point) or
    the part itself (then particles appear within the part's volume)."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': True, 'emitters': []})
    r2c, pmap, allp = parsed['referent_to_class'], parsed['parent_map'], parsed['props']
    out = []
    for ref, cls in r2c.items():
        if cls != 'ParticleEmitter':
            continue
        if not _ref_in_world(ref, pmap, r2c):
            continue  # emitters of ServerStorage templates used to «burn» in the air at the template's place
        parent = pmap.get(ref, -1)
        pcls = r2c.get(parent)
        if pcls == 'Attachment':
            att_cf = allp.get(parent, {}).get('CFrame')
            part = pmap.get(parent, -1)
            on_part = False
        elif pcls in PART_CLASSES:
            att_cf, part, on_part = None, parent, True
        else:
            continue
        if r2c.get(part) not in PART_CLASSES:
            continue
        pp = allp.get(part, {})
        pcf = pp.get('CFrame', {})
        px, py, pz = get_pos(pcf)
        prot = get_rot_matrix(pcf)
        ax, ay, az = get_pos(att_cf) if att_cf else (0.0, 0.0, 0.0)
        arot = get_rot_matrix(att_cf) if att_cf else [1, 0, 0, 0, 1, 0, 0, 0, 1]
        wpos = [a + b for a, b in zip(_m3_vec(prot, [ax, ay, az]), [px, py, pz])]
        wrot = _m3_mul(prot, arot)
        sz = pp.get('Size', {})
        size = (
            [safe_float(sz.get('x', 1), 1), safe_float(sz.get('y', 1), 1), safe_float(sz.get('z', 1), 1)]
            if isinstance(sz, dict)
            else [1, 1, 1]
        )
        props = allp.get(ref, {})
        out.append(
            {
                'ref': ref,
                'name': props.get('Name', 'ParticleEmitter'),
                'part': part,
                'onPart': on_part,
                'partSize': size,
                'att': {'p': [ax, ay, az], 'r': arot},
                'world': {'p': wpos, 'r': wrot},
                'p': {k: props[k] for k in _PARTICLE_PROPS if k in props},
            }
        )
    return jsonify({'ok': True, 'emitters': out})


@flask_app.route('/api/instance', methods=['PUT'])
@_collab_track('add')
def api_add():
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    data = request.json or {}
    cls = data.get('class', 'Part')
    name = data.get('name', 'New' + cls)
    parent = data.get('parent', -1)
    new_ref = max(parsed['referent_to_class'].keys(), default=0) + 1
    parsed['referent_to_class'][new_ref] = cls
    parsed['parent_map'][new_ref] = parent

    props = {'Name': name}
    if cls in PART_CLASSES:
        # Without initial Position/Size/CFrame a new object ends up
        # at (0,0,0) with a zero/default size and overlaps
        # other parts — it visually looks like "it didn't appear".
        px, py, pz = data.get('px', 0), data.get('py', 5), data.get('pz', 0)
        dsx, dsy, dsz = _ADD_SIZE_DEFAULTS.get(cls, (4, 1, 2))
        sx, sy, sz = data.get('sx', dsx), data.get('sy', dsy), data.get('sz', dsz)
        props['Position'] = {'x': safe_float(px), 'y': safe_float(py), 'z': safe_float(pz)}
        props['Rotation'] = {'x': 0.0, 'y': 0.0, 'z': 0.0}
        props['Size'] = {'x': safe_float(sx, 4), 'y': safe_float(sy, 1), 'z': safe_float(sz, 2)}
        # The CFrame format in props is 9 rotation numbers (by rows) + a separate position. Previously 12 numbers were written here with the position
        # inside matrix: the position got into the rotation elements, and the new part's physics body received a garbage (non-identity) rotation.
        props['CFrame'] = {
            'matrix': [1, 0, 0, 0, 1, 0, 0, 0, 1],
            'position': {'x': safe_float(px), 'y': safe_float(py, 5), 'z': safe_float(pz)},
        }
        props['Anchored'] = data.get('anchored', True)
        props['CanCollide'] = data.get('cancollide', True)
        props['Color'] = data.get('color', {'r': 0.63, 'g': 0.63, 'b': 0.63})

    parsed['props'][new_ref] = props
    parsed['_modified'] = True
    bump_scene_version()
    return jsonify({'ok': True, 'ref': new_ref})


@flask_app.route('/api/reparent', methods=['POST'])
@_collab_track('move')
def api_reparent():
    """Moving objects to another parent (drag & drop in Explorer).
    Body: {"refs": [..], "parent": ref}. World coordinates don't change —
    as in Roblox, only the tree changes."""
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Файл не загружен', 'No file loaded')}), 400
    data = request.json or {}
    try:
        refs = [int(r) for r in (data.get('refs') or [])]
        parent = int(data.get('parent'))
    except (TypeError, ValueError):
        return jsonify({'ok': False, 'error': _alang('Некорректные refs/parent', 'Invalid refs/parent')}), 400
    r2c, pm = parsed['referent_to_class'], parsed['parent_map']
    if parent not in r2c:
        return jsonify({'ok': False, 'error': _alang('Родитель не найден', 'Parent not found')}), 400

    def ancestors(ref):
        seen, cur = set(), ref
        while cur in pm and cur not in seen:
            seen.add(cur)
            cur = pm[cur]
            if cur == -1 or cur not in r2c:
                break
            seen.add(cur)
        return seen

    parent_chain = ancestors(parent) | {parent}
    moved, skipped = [], []
    for ref in refs:
        if ref not in r2c or ref == parent:
            skipped.append(ref)
            continue
        # you can't put an object into itself or into its descendant
        if ref in parent_chain:
            skipped.append(ref)
            continue
        # we don't move services (roots without a parent) and Terrain/Camera
        if pm.get(ref, -1) in (-1, None) or pm.get(ref) not in r2c or r2c[ref] in ('Terrain', 'Camera'):
            skipped.append(ref)
            continue
        if pm.get(ref) == parent:
            skipped.append(ref)
            continue
        pm[ref] = parent
        moved.append(ref)
    if moved:
        parsed['_modified'] = True
        bump_scene_version()
    return jsonify({'ok': True, 'moved': moved, 'skipped': skipped})


@flask_app.route('/api/instance/<int:ref>', methods=['DELETE'])
@_collab_track('del')
def api_delete(ref):
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False}), 400
    for d in ('referent_to_class', 'parent_map', 'props'):
        parsed[d].pop(ref, None)
    parsed['_modified'] = True
    bump_scene_version()
    return jsonify({'ok': True})


@flask_app.route('/api/save', methods=['POST'])
def api_save():
    parsed = state['parsed']
    if not parsed:
        return jsonify({'ok': False, 'error': _alang('Нет данных', 'No data')}), 400
    data = request.json or {}
    path = data.get('path') or state['file_path']
    if not path:
        return jsonify({'ok': False, 'error': _alang('Нет пути', 'No path')}), 400
    try:
        p = Path(path)
        ext = p.suffix.lower()
        if ext in ('.rbxl', '.rbxlx'):
            save_rbxl(parsed, str(p))
            state['file_path'] = str(p)
            _recents_add_file(p)
            return jsonify({'ok': True, 'path': str(p)})
        else:
            out = {}
            for ref, props in parsed['props'].items():
                out[str(ref)] = {k: serialize_prop(v) for k, v in props.items()}
            with open(p, 'w', encoding='utf-8') as f:
                json.dump(
                    {
                        'referent_to_class': {str(k): v for k, v in parsed['referent_to_class'].items()},
                        'parent_map': {str(k): v for k, v in parsed['parent_map'].items()},
                        'props': out,
                    },
                    f,
                    indent=2,
                    ensure_ascii=False,
                )
            state['file_path'] = str(p)
            return jsonify({'ok': True, 'path': str(p)})
    except Exception as e:
        traceback.print_exc()
        return jsonify({'ok': False, 'error': str(e)}), 500

