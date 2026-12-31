const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

global.window = {};
const fengari = require('../vendor/fengari-web.js');
delete global.window;

const luaSource = String.raw`
-- Legacy escapes are only rewritten in quoted strings, never long strings.
assert("\." == "." and "\\." == [=[\.]=] and "\n" == string.char(10))
local http = game:GetService('HttpService')
local data = http:JSONDecode('{"values":[0,false,"тест",null,5],"point":{"x":1,"y":2,"z":3},"id":123456789012345}')
assert(data.values[1] == 0 and data.values[2] == false and data.values[3] == 'тест')
assert(data.values[4] == nil and tostring(data.values[5]) == '5')
assert(data.id == 123456789012345 and typeof(data.point) == 'table')
assert(not pcall(function() http:JSONDecode('{') end))
local frame = Instance.new('Frame', game:GetService('CoreGui'))
frame.Name = 'MenuBar'
frame.Visible, frame.LayoutOrder = false, 0
frame.BackgroundColor3 = Color3.new(0.5, 0, 1)
assert(frame.Visible == false and frame.LayoutOrder == 0)
assert(frame.BackgroundColor3 == Color3.new(0.5, 0, 1))
local nested = Instance.new('TextLabel', frame)
assert(nested:IsDescendantOf(game.CoreGui))
assert(game.CoreGui:FindFirstChild('TextLabel', true) == nested)
assert(game.CoreGui:FindFirstChild('TextLabel', false) == nil)
nested.Parent = nil
assert(nested.Parent == nil and not nested:IsDescendantOf(frame))
local id = frame:GetDebugId()
assert(id:match('^%x%x%x%x_%x+$'))
assert(frame:GetDebugId(4) == id)
assert(#frame:GetDebugId(10):match('^%x+') == 10)
assert(frame:GetDebugId(math.huge) == id:match('_(.+)$'))
assert(frame:GetDebugId(0) == frame:GetDebugId(math.huge))
assert(frame:GetDebugId(99) == frame:GetDebugId(10))
assert(not pcall(function() frame:GetDebugId('4') end))
assert(not pcall(function() frame:GetDebugId(0/0) end))
assert(frame:Clone():GetDebugId() ~= id)
frame.Name = 'Renamed'
assert(game:GetService('CoreGui'):FindFirstChild('Renamed'):GetDebugId() == id)
assert(game:GetDebugId() ~= workspace:GetDebugId())

local part = Instance.new('Part')
assert(part.CFrame == CFrame.identity)
local signal = Instance.new('BindableEvent')
local received
signal.Event:Connect(function(value) received = value end)
signal:Fire(part)
assert(received == part)
local calls = {}
signal.Event:Once(function(...)
    assert(select('#', ...) == 3 and select(2, ...) == nil)
    table.insert(calls, 'once')
    signal.Event:Connect(function() table.insert(calls, 'late') end)
end)
signal:Fire(1, nil, nil)
signal:Fire(2)
assert(table.concat(calls, ',') == 'once,late')
frame.Size = UDim2.new(0.5, 2, 1, -3)
assert(frame.Size.X.Scale == 0.5 and frame.Size.Y.Offset == -3)
local pose = Instance.new('Pose')
assert(pose.EasingStyle.Name == 'Linear' and pose.EasingDirection.Name == 'In')
assert(Enum.PoseEasingStyle.CubicV2.Value == 5)
local frameCF = CFrame.new(2, 4, 6)
assert(type(frameCF) == 'userdata' and typeof(frameCF) == 'CFrame')
assert(type({[0] = frameCF}) == 'table' and type(part) == 'userdata')
local stored = Instance.new('StringValue')
stored.Parent = plugin
assert(stored.Parent == plugin)
assert(frameCF:lerp(CFrame.identity, 0.5).Position == Vector3.new(1, 2, 3))
assert(frameCF:inverse() == frameCF:toObjectSpace(CFrame.identity))
assert(frameCF.Rotation == CFrame.identity)
local players = game:GetService('Players')
local sequence = game:GetService('KeyframeSequenceProvider'):GetKeyframeSequenceAsync('rbxassetid://123456789012345')
assert(sequence.Parent == nil and sequence.Priority == Enum.AnimationPriority.Action)
local loadedPose = sequence:GetKeyframes()[1]:GetPoses()[1]
assert(loadedPose.EasingStyle == Enum.PoseEasingStyle.Cubic and loadedPose.EasingDirection.Name == 'Out')
assert(loadedPose.CFrame == CFrame.identity)
for _, rigType in ipairs({Enum.HumanoidRigType.R6, Enum.HumanoidRigType.R15}) do
    local rig = players:CreateHumanoidModelFromDescription(players:GetHumanoidDescriptionFromUserId(0), rigType)
    assert(rig.Humanoid.RigType == rigType and rig.PrimaryPart == rig.HumanoidRootPart)
    local joints = 0
    for _, joint in ipairs(rig:GetDescendants()) do
        if joint:IsA('Motor6D') then
            joints = joints + 1
            local a, b = joint.Part0.CFrame * joint.C0, joint.Part1.CFrame * joint.C1
            assert((a.Position - b.Position).Magnitude < 0.0001, joint.Name)
        end
    end
    assert(joints == (rigType == Enum.HumanoidRigType.R6 and 6 or 15))
    local clone = rig:Clone()
    assert(clone.PrimaryPart == clone.HumanoidRootPart and clone.PrimaryPart ~= rig.PrimaryPart)
    assert(#clone.Head:GetJoints() == 1)
    clone.Head:BreakJoints()
    assert(#clone.Head:GetJoints() == 0 and #rig.Head:GetJoints() == 1)
end
local child = Instance.new('Folder', part)
child.Name = 'SizeChild'
assert(part.SizeChild == child and part:FindFirstChild('SizeChild') == child)
local ok, err = pcall(function() return part.Missing end)
assert(not ok and err:find('Missing') and err:find('SizeChild'))
part.CFrame = CFrame.new(1, 2, 3)
local copy = part:Clone()
copy.Position = Vector3.new(4, 5, 6)
assert(part.Position == Vector3.new(1, 2, 3) and copy.Position == Vector3.new(4, 5, 6))
assert(copy.SizeChild.Parent == copy)
local partId, childId = part:GetDebugId(), child:GetDebugId()
part.Parent = workspace
assert(part:GetDebugId() == partId)
assert(child:GetDebugId() == childId)
assert(workspace:FindFirstChild('Part'):GetDebugId() == partId)
part:Destroy()
assert(Instance.new('Part', workspace):GetDebugId() ~= partId)
print('GetDebugId OK')
`;

let place = 1,
    version = 0;
const rows = new Map([
    [1, [1, 'Workspace', 'Workspace', -1]],
    [2, [2, 'Players', 'Players', -1]],
]);
class SceneXHR {
    open(method, url) {
        Object.assign(this, { method, url });
    }
    setRequestHeader() {}
    send(body) {
        let result;
        if (this.url === '/api/plugins_scene_version') result = { ok: true, v: [place, version] };
        else if (this.method === 'GET' && this.url === '/api/plugins_scene')
            result = { ok: true, v: [place, version], items: [...rows.values()] };
        else if (this.method === 'POST' && this.url === '/api/plugins_animation/123456789012345') {
            result = {
                ok: true,
                items: [
                    { ref: 0, parent: -1, cls: 'KeyframeSequence', name: 'Walk', props: { Priority: 2 } },
                    { ref: 1, parent: 0, cls: 'Keyframe', name: 'Keyframe' },
                    {
                        ref: 2,
                        parent: 1,
                        cls: 'Pose',
                        name: 'Torso',
                        props: {
                            EasingStyle: 3,
                            EasingDirection: 1,
                            CFrame: { special_id: 2, angles_deg: [0, 0, 0], position: { x: 0, y: 0, z: 0 } },
                        },
                    },
                ],
            };
        } else if (this.method === 'POST' && this.url === '/api/plugins_scene') {
            const { parent, items } = JSON.parse(body);
            const first = Math.max(...rows.keys()) + 1;
            const ids = new Map();
            for (const item of items) {
                const ref = first + ids.size;
                rows.set(ref, [ref, item.cls, item.props.Name, ids.get(item.parent) ?? parent]);
                ids.set(item.ref, ref);
            }
            version++;
            result = { ok: true, first };
        } else if (this.method === 'PUT' && this.url === '/api/instance') {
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
    window: { fengari, addEventListener() {} },
    XMLHttpRequest: SceneXHR,
    console,
    setTimeout(fn, delay) {
        if (delay === 0) sceneTimers.push(fn);
    },
    clearTimeout() {},
    setInterval() {},
    requestAnimationFrame() {},
    logLuaOutput: (level, msg) => logs.push([level, msg]),
    async fetch(url) {
        assert.equal(url, '/api/plugins/synthetic/source');
        const items = [{ ref: 1, cls: 'Script', name: 'Synthetic', source: luaSource }];
        return { json: async () => ({ ok: true, main: 1, items }) };
    },
};

const loader = fs.readFileSync(path.join(__dirname, '../src/script/10-luau-lua-preprocessor.js'), 'utf8');
vm.runInNewContext(loader.slice(0, loader.indexOf('function doLuaString')), context);
const source = fs.readFileSync(path.join(__dirname, '../plugins.js'), 'utf8');
// Use the real plugin startup and bridge, but skip UI boot and plugin discovery.
vm.runInNewContext(
    source.replace(/    init\(\);\s*\}\)\(\);\s*$/, '    globalThis.testHooks = { startPlugin, getDebugId };\n})();'),
    context
);
(async () => {
    const { startPlugin, getDebugId } = context.testHooks;
    assert.equal(await startPlugin({ id: 'synthetic', name: 'Synthetic' }), true);
    assert.equal(
        logs.some(([level]) => level === 'error'),
        false,
        JSON.stringify(logs)
    );
    assert.equal(
        logs.some(([, msg]) => msg === 'GetDebugId OK'),
        true,
        JSON.stringify(logs)
    );

    const workspaceId = getDebugId(1);
    sceneTimers.splice(0).forEach(fn => fn());
    assert.equal(getDebugId(1), workspaceId);
    sceneTimers.splice(0).forEach(fn => fn());
    place++;
    assert.notEqual(getDebugId(1), workspaceId);
    console.log('PASS: plugin instance identity, signals, keyframe values and R6/R15 rigs');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
