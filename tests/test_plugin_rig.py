"""Exercise the plugin bridge with forward references and real binary export."""
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

os.chdir(Path(__file__).resolve().parents[1])
sys.path.insert(0, '.')
import app
from rbxl_parser import build_rbx_binary


def frame(x):
    return app._cf_make([x, 0, 0], app._IDENT3)


def test_plugin_rig():
    client = app.flask_app.test_client()
    assert client.post('/api/new', json={}).json['ok']
    parsed = app.state['parsed']
    workspace = next(r for r, cls in parsed['referent_to_class'].items() if cls == 'Workspace')
    items = [
        dict(ref=-10, cls='Model', props=dict(Name='Rig', PrimaryPart={'$ref': -11})),
        dict(ref=-11, parent=-10, cls='Part', props=dict(Name='Root', CFrame=frame(0))),
        dict(ref=-12, parent=-11, cls='Motor6D', props=dict(
            Name='Joint', Part0={'$ref': -11}, Part1={'$ref': -13}, C0=frame(2), C1=frame(1))),
        dict(ref=-13, parent=-10, cls='Part', props=dict(Name='Tip', CFrame=frame(1))),
        dict(ref=-14, parent=-10, cls='KeyframeSequence', props=dict(Name='Sequence', Priority=2)),
        dict(ref=-15, parent=-14, cls='Keyframe', props=dict(Name='Keyframe', Time=0)),
        dict(ref=-16, parent=-15, cls='Pose', props=dict(Name='Tip', EasingStyle=3, CFrame=frame(0))),
    ]
    body = dict(parent=workspace, items=items)
    before = len(parsed['props'])
    invalid = dict(parent=workspace, items=items + [items[-1]])
    assert client.post('/api/plugins_scene', json=invalid).status_code == 400
    assert len(parsed['props']) == before
    assert client.post('/api/plugins_scene', json=body, environ_base={'REMOTE_ADDR': '192.168.1.50'}).status_code == 403
    root = client.post('/api/plugins_scene', json=body).json['first']
    for offset, prop, value, expected in [(1, 'CFrame', 10, 11), (2, 'C1', 3, 9)]:
        result = client.post(f'/api/instance/{root + offset}', json=dict(prop=prop, value=frame(value), plugin=True))
        assert result.json['poses'][str(root + 3)]['position']['x'] == expected

    data, count, warnings = app.export_rbxm(parsed, [root])
    assert count == len(items) and not warnings, warnings
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / 'rig.rbxm'
        path.write_bytes(data)
        saved = app.parse_rbxl(str(path))
    props = saved['props']
    ids = {v['Name']: r for r, v in props.items() if saved['referent_to_class'][r] != 'Pose'}
    assert props[ids['Rig']]['PrimaryPart'] == ids['Root']
    assert props[ids['Joint']]['Part0'] == ids['Root']
    assert props[ids['Joint']]['Part1'] == ids['Tip']
    assert props[ids['Tip']]['Position']['x'] == 9
    assert saved['prop_types']['Keyframe', 'Time'] == 0x04
    assert saved['prop_types']['Pose', 'EasingStyle'] == 0x12
    assert saved['prop_types']['KeyframeSequence', 'Priority'] == 0x12

    animation, count, warnings = app.export_rbxm(parsed, [root + 4])
    assert count == 3 and not warnings
    url = '/api/plugins_animation/123456789012345'
    with patch.dict(app._ASSET_PROXY_CACHE, {'123456789012345': ('application/octet-stream', animation)}):
        response = client.post(url, json={})
        assert response.json['ok']
        assert {it['cls'] for it in response.json['items']} == {'KeyframeSequence', 'Keyframe', 'Pose'}
        assert client.post(url, json={}, environ_base={'REMOTE_ADDR': '192.168.1.50'}).status_code == 403
    with patch.dict(app._ASSET_PROXY_CACHE, {'123456789012345': ('application/octet-stream', data)}):
        assert client.post(url, json={}).status_code == 400


if __name__ == '__main__':
    test_plugin_rig()
    print('PASS: rig insertion, movement and binary export')
