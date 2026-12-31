import os, sys

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, '.')
import app

c = app.flask_app.test_client()
lan = {'REMOTE_ADDR': '192.168.1.50'}
for url in ('/api/publish', '/api/save', '/api/plugins/upload'):
    assert c.post(url, json={}, environ_base=lan).status_code == 403, url
    assert c.post(url, json={}).status_code != 403, url
assert c.get('/api/plugins', environ_base=lan).status_code == 200
app._collab.update(on=True, token='abc')
assert c.post('/api/save', json={}, environ_base=lan).status_code == 403
assert c.post('/api/save', json={}, environ_base=lan, headers={'X-Collab-Token': 'abc'}).status_code != 403
print('PASS: remote gate')
