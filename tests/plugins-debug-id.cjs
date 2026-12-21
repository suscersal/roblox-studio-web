const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = {};
const fengari = require('../vendor/fengari-web.js');
delete global.window;

const luaSource = `
local frame = Instance.new('Frame', game:GetService('CoreGui'))
frame.Name = 'MenuBar'
local id = frame:GetDebugId()
assert(id:match('^%x%x%x%x_%x+$'))
assert(frame:GetDebugId(4) == id)
assert(#frame:GetDebugId(10):match('^%x+') == 10)
assert(frame:GetDebugId(math.huge) == id:match('_(.+)$'))
assert(frame:Clone():GetDebugId() ~= id)
frame.Name = 'Renamed'
assert(game:GetService('CoreGui'):FindFirstChild('Renamed'):GetDebugId() == id)
assert(game:GetDebugId() ~= workspace:GetDebugId())

local part = Instance.new('Part')
local child = Instance.new('Folder', part)
local partId, childId = part:GetDebugId(), child:GetDebugId()
part.Parent = workspace
assert(part:GetDebugId() == partId)
assert(child:GetDebugId() == childId)
assert(workspace:FindFirstChild('Part'):GetDebugId() == partId)
part:Destroy()
assert(Instance.new('Part', workspace):GetDebugId() ~= partId)
print('GetDebugId OK')
`;

let place = 1, version = 0;
const rows = new Map([[1, [1, 'Workspace', 'Workspace', -1]]]);
class SceneXHR {
    open(method, url) { Object.assign(this, { method, url }); }
    setRequestHeader() {}
    send(body) {
        let result;
        if (this.url === '/api/plugins_scene_version') result = { ok: true, v: [place, version] };
        else if (this.url === '/api/plugins_scene') result = { ok: true, v: [place, version], items: [...rows.values()] };
        else if (this.method === 'PUT' && this.url === '/api/instance') {
            const { class: cls, name, parent } = JSON.parse(body);
            const ref = Math.max(...rows.keys()) + 1;
            rows.set(ref, [ref, cls, name, parent]);
            version++;
            result = { ok: true, ref };
        } else if (this.method === 'DELETE' && this.url.startsWith('/api/instance/')) {
            rows.delete(Number(this.url.split('/').pop()));
            version++;
            result = { ok: true };
        } else throw new Error(`Unexpected ${this.method} ${this.url}`);
        this.responseText = JSON.stringify(result);
    }
}

const logs = [];
const sceneTimers = [];
const context = {
    window: { fengari, addEventListener() {} }, XMLHttpRequest: SceneXHR, console,
    setTimeout(fn, delay) { if (delay === 0) sceneTimers.push(fn); },
    clearTimeout() {}, setInterval() {}, requestAnimationFrame() {},
    logLuaOutput: (level, msg) => logs.push([level, msg]),
    loadLuaChunk(L, src, name) {
        const buf = fengari.to_luastring(src);
        return fengari.lauxlib.luaL_loadbuffer(L, buf, buf.length, fengari.to_luastring(name));
    },
    async fetch(url) {
        assert.equal(url, '/api/plugins/synthetic/source');
        const items = [{ ref: 1, cls: 'Script', name: 'Synthetic', source: luaSource }];
        return { json: async () => ({ ok: true, main: 1, items }) };
    },
};

const source = fs.readFileSync(path.join(__dirname, '../plugins.js'), 'utf8');
// Use the real plugin startup and bridge, but skip UI boot and plugin discovery.
vm.runInNewContext(source.replace(/    init\(\);\s*\}\)\(\);\s*$/, '    globalThis.testHooks = { startPlugin, getDebugId };\n})();'), context);
(async () => {
    const { startPlugin, getDebugId } = context.testHooks;
    assert.equal(await startPlugin({ id: 'synthetic', name: 'Synthetic' }), true);
    assert.equal(logs.some(([level]) => level === 'error'), false, JSON.stringify(logs));
    assert.equal(logs.some(([, msg]) => msg === 'GetDebugId OK'), true, JSON.stringify(logs));

    const workspaceId = getDebugId(1);
    sceneTimers.splice(0).forEach(fn => fn());
    assert.equal(getDebugId(1), workspaceId);
    sceneTimers.splice(0).forEach(fn => fn());
    place++;
    assert.notEqual(getDebugId(1), workspaceId);
    console.log('PASS: plugin Instance:GetDebugId()');
})().catch(error => { console.error(error); process.exitCode = 1; });
