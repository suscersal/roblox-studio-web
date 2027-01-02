
Vector2 = {}
-- Magnitude/Unit — properties (computed on the fly), the rest — methods from the Vector2 table.
-- There used to be only new/+/-: v:Lerp(...) in CameraRecoiler (Blaster) failed every frame.
Vector2.__index = function(t, k)
    if k == 'Magnitude' or k == 'magnitude' then
        return math.sqrt(t.X * t.X + t.Y * t.Y)
    end
    if k == 'Unit' or k == 'unit' then
        local m = math.sqrt(t.X * t.X + t.Y * t.Y)
        if m == 0 then
            return Vector2.new(0, 0)
        end
        return Vector2.new(t.X / m, t.Y / m)
    end
    return rawget(Vector2, k)
end
function Vector2.new(x, y)
    return setmetatable({ X = x or 0, Y = y or 0 }, Vector2)
end
Vector2.__add = function(a, b)
    return Vector2.new(a.X + b.X, a.Y + b.Y)
end
Vector2.__sub = function(a, b)
    return Vector2.new(a.X - b.X, a.Y - b.Y)
end
Vector2.__mul = function(a, b)
    if type(a) == 'number' then
        return Vector2.new(a * b.X, a * b.Y)
    end
    if type(b) == 'number' then
        return Vector2.new(a.X * b, a.Y * b)
    end
    return Vector2.new(a.X * b.X, a.Y * b.Y)
end
Vector2.__div = function(a, b)
    if type(a) == 'number' then
        return Vector2.new(a / b.X, a / b.Y)
    end
    if type(b) == 'number' then
        return Vector2.new(a.X / b, a.Y / b)
    end
    return Vector2.new(a.X / b.X, a.Y / b.Y)
end
Vector2.__unm = function(a)
    return Vector2.new(-a.X, -a.Y)
end
Vector2.__eq = function(a, b)
    return a.X == b.X and a.Y == b.Y
end
-- Luau has no integer/float split: tostring(5.0) is "5" (values from the file arrive here as floats)
local rawTostring = tostring
function tostring(v)
    if type(v) == 'number' and v % 1 == 0 and v > -1e15 and v < 1e15 then
        return string.format('%.0f', v)
    end
    return rawTostring(v)
end
Vector2.__tostring = function(v)
    return v.X .. ', ' .. v.Y
end
function Vector2.Dot(a, b)
    return a.X * b.X + a.Y * b.Y
end
function Vector2.Cross(a, b)
    return a.X * b.Y - a.Y * b.X
end -- as in Roblox: a scalar (the z component)
function Vector2.Lerp(a, b, t)
    return Vector2.new(a.X + (b.X - a.X) * t, a.Y + (b.Y - a.Y) * t)
end
function Vector2.Max(a, b)
    return Vector2.new(math.max(a.X, b.X), math.max(a.Y, b.Y))
end
function Vector2.Min(a, b)
    return Vector2.new(math.min(a.X, b.X), math.min(a.Y, b.Y))
end
function Vector2.Abs(a)
    return Vector2.new(math.abs(a.X), math.abs(a.Y))
end
function Vector2.Floor(a)
    return Vector2.new(math.floor(a.X), math.floor(a.Y))
end
function Vector2.Ceil(a)
    return Vector2.new(math.ceil(a.X), math.ceil(a.Y))
end
function Vector2.FuzzyEq(a, b, eps)
    eps = eps or 1e-5
    return math.abs(a.X - b.X) <= eps and math.abs(a.Y - b.Y) <= eps
end
Vector2.zero = Vector2.new(0, 0)
Vector2.one = Vector2.new(1, 1)
Vector2.xAxis = Vector2.new(1, 0)
Vector2.yAxis = Vector2.new(0, 1)

-- Enum.* — lazy and caching: Enum.UserInputType.MouseButton1 is created
-- once on first access and then returned FROM THE CACHE as the same object,
-- so "input.UserInputType == Enum.UserInputType.MouseButton1" in
-- scripts compares two references to the same table (plain Lua "==",
-- without __eq) — Enum didn't exist at all before (only in the syntax
-- highlighting list), and any access to Enum.* failed with "attempt to index a nil
-- value (global 'Enum')".
local __enumCache = {}
-- EnumItem.Value: numbers from real Roblox for the most used enums (.Value didn't exist at all before:
-- Enum.RenderPriority.Camera.Value + 2 in CameraRecoiler gave 'arithmetic on a nil value (field Value)').
-- For the other enums Value stays nil — numbers must not be invented.
local __ENUM_VALUES = {
    PathStatus = {
        Success = 0,
        ClosestNoPath = 1,
        ClosestOutOfRange = 2,
        FailStartNotEmpty = 3,
        FailFinishNotEmpty = 4,
        NoPath = 5,
    },
    PathWaypointAction = { Walk = 0, Jump = 1, Custom = 2 },
    RenderPriority = { First = 0, Input = 100, Camera = 200, Character = 300, Last = 2000 },
    MouseBehavior = { Default = 0, LockCenter = 1, LockCurrentPosition = 2 },
    ProximityPromptInputType = { Keyboard = 1, Mouse = 2, Gamepad = 3, Touch = 4 },
    ProximityPromptStyle = { Default = 0, Custom = 1 },
    ProximityPromptExclusivity = { OnePerButton = 0, OneGlobally = 1, AlwaysShow = 2 },
    CameraType = { Fixed = 0, Watch = 1, Attach = 2, Track = 3, Follow = 4, Custom = 5, Scriptable = 6, Orbital = 7 },
    UserInputType = {
        MouseButton1 = 0,
        MouseButton2 = 1,
        MouseButton3 = 2,
        MouseWheel = 3,
        MouseMovement = 4,
        Touch = 7,
        Keyboard = 8,
        Focus = 9,
        Accelerometer = 10,
        Gyro = 11,
        Gamepad1 = 12,
        Gamepad2 = 13,
        Gamepad3 = 14,
        Gamepad4 = 15,
        Gamepad5 = 16,
        Gamepad6 = 17,
        Gamepad7 = 18,
        Gamepad8 = 19,
        TextInput = 20,
        None = 21,
    },
}
Enum = setmetatable({}, {
    __index = function(t, enumType)
        if not __enumCache[enumType] then
            __enumCache[enumType] = setmetatable({}, {
                __index = function(t2, name)
                    local key = enumType .. '.' .. name
                    if not __enumCache[key] then
                        __enumCache[key] = setmetatable(
                            { Name = name, EnumType = enumType, Value = (__ENUM_VALUES[enumType] or {})[name] },
                            {
                                __tostring = function(e)
                                    return 'Enum.' .. e.EnumType .. '.' .. e.Name
                                end,
                            }
                        )
                    end
                    return __enumCache[key]
                end,
            })
        end
        return __enumCache[enumType]
    end,
})

local InstanceMT = {}
-- property -> Enum type (the values are stored on the JS side as a string)
local __ENUM_PROPS = { CameraType = 'CameraType', MouseBehavior = 'MouseBehavior', Material = 'Material' }

-- Event:Connect(fn) — the callback function is stored ENTIRELY on the Lua side (in
-- an ordinary Lua table __conns), and not via luaL_ref into a JS registry — it is
-- easier to test this way (tested directly in lua5.4, without fengari) and it doesn't
-- depend on how exactly fengari implements working with LUA_REGISTRYINDEX
-- from inside a JS binding. The JS side (__register_conn/__unregister_conn)
-- only needs an id for routing: "for this (ref, event) call the
-- Lua function __invoke_conn(id, ...)" — it never sees the function itself.
-- connect/disconnect/wait — legacy lowercase aliases (Roblox of 2008-2011,
-- before the switch to PascalCase) — without them scripts of that time failed
-- already on the very first :connect(), even when the signal itself was real.
local __conns = {}
-- subscription ids must be unique BETWEEN the server and client Lua VMs: JS keeps them in one
-- shared table luaSignalConns. Previously both VMs counted from 1, client subscriptions overwrote server ones
-- with the same numbers, and an event (for example, ClickDetector.MouseClick) called someone else's function
-- in the other VM or nothing at all.
local __nextConnId = (__CONN_BASE or 0) + 1
local __nextAnimTrackId = 0 -- see Animator:LoadAnimation in InstanceMT.__index below
-- InputBegan/InputEnded/InputChanged — the only events where JS sends
-- NOT ready callback arguments but "raw" ones (typeName, x, y) — the
-- conversion into an InputObject (with Enum.UserInputType and Position) is done
-- here, at Connect time, and not on the JS side: Enums are Lua tables,
-- building them from JS would be either copying the same caching logic
-- twice, or synthetic objects not equal to the real Enum.*.
local __MOUSE = nil
local __CAS = { actions = {}, hooked = false }
local function __casHook()
    if __CAS.hooked then
        return
    end
    __CAS.hooked = true
    local uis = game:GetService('UserInputService')
    local function dispatch(input, state)
        for name, a in pairs(__CAS.actions) do
            for _, key in ipairs(a.keys) do
                if input.KeyCode == key or input.UserInputType == key then
                    a.fn(name, state, input)
                    break
                end
            end
        end
    end
    uis.InputBegan:Connect(function(input)
        dispatch(input, Enum.UserInputState.Begin)
    end)
    uis.InputEnded:Connect(function(input)
        dispatch(input, Enum.UserInputState.End)
    end)
end
local __CAS_METHODS = {
    BindAction = function(self, name, fn, touch, ...)
        __casHook()
        __CAS.actions[name] = { fn = fn, keys = { ... } }
    end,
    BindActionAtPriority = function(self, name, fn, touch, priority, ...)
        __casHook()
        __CAS.actions[name] = { fn = fn, keys = { ... } }
    end,
    UnbindAction = function(self, name)
        __CAS.actions[name] = nil
    end,
    UnbindAllActions = function(self)
        __CAS.actions = {}
    end,
    GetAllBoundActionInfo = function(self)
        return {}
    end,
    GetBoundActionInfo = function(self, name)
        return {}
    end,
    SetTitle = function() end,
    SetDescription = function() end,
    SetImage = function() end,
    SetPosition = function() end,
    GetButton = function()
        return nil
    end,
}
local __TOOL_DEFAULTS = {
    Enabled = true,
    TextureId = '',
    ToolTip = '',
    CanBeDropped = true,
    RequiresHandle = true,
    ManualActivationOnly = false,
}
local function wrapInputEventFn(fn, evName)
    local state = evName == 'InputBegan' and 'Begin' or (evName == 'InputEnded' and 'End' or 'Change')
    return function(typeName, x, y, keyName)
        local input = setmetatable({
            UserInputType = Enum.UserInputType[typeName],
            UserInputState = Enum.UserInputState[state],
            KeyCode = keyName and Enum.KeyCode[keyName] or Enum.KeyCode.Unknown,
            Position = Vector3.new(x or 0, y or 0, 0),
        }, {})
        return fn(input, false)
    end
end
local function makeEvent(ref, evName)
    local ev = setmetatable({}, {
        __index = {
            Connect = function(self, fn)
                local id = __nextConnId
                __nextConnId = __nextConnId + 1
                local isInputEvent = evName == 'InputBegan' or evName == 'InputEnded' or evName == 'InputChanged'
                __conns[id] = isInputEvent and wrapInputEventFn(fn, evName) or fn
                __register_conn(id, ref, evName)
                return setmetatable(
                    {},
                    {
                        __index = {
                            Disconnect = function()
                                __conns[id] = nil
                                __unregister_conn(id)
                            end,
                            disconnect = function()
                                __conns[id] = nil
                                __unregister_conn(id)
                            end,
                        },
                    }
                )
            end,
            -- A real blocking Wait — yields the coroutine (__wait_signal
            -- does lua_yield) and wakes up with exactly the arguments
            -- with which this same (ref, evName) fires next, see
            -- luaSignalWaits/fireLuaSignal on the JS side. There used to be
            -- an immediate "return nil" here, without real waiting — old scripts
            -- like "t, s = r.Stepped:wait()" got t=nil and failed on
            -- the very next line with arithmetic on nil.
            Wait = function(self)
                return __wait_signal(ref, evName)
            end,
            -- Once: fire once and disconnect itself (sound.Ended:Once(fn) etc.)
            Once = function(self, fn)
                local conn
                conn = self:Connect(function(...)
                    if conn then
                        conn:Disconnect()
                    end
                    return fn(...)
                end)
                return conn
            end,
        },
    })
    local mt = getmetatable(ev).__index
    mt.connect = mt.Connect
    mt.wait = mt.Wait
    mt.once = mt.Once
    return ev
end

-- Called from JS (fireLuaSignal) — finds ITS OWN Lua function by id and
-- calls it with an ordinary pcall, instead of JS directly poking
-- lua_rawgeti/lua_pcall on a value taken via luaL_ref.
-- RemoteFunction: rf.OnServerInvoke / rf.OnClientInvoke = function(player, ...) ... return ... end. The function lives in the VM that assigned it
-- (the server's or the client's); JS routes InvokeServer/InvokeClient to that VM through __rf_call and brings the results back.
local __rfFns = {}
function __rf_call(ref, key, ...)
    local fn = __rfFns[ref .. '|' .. key]
    if not fn then
        return false, 'no handler'
    end
    return pcall(fn, ...)
end
function __invoke_conn(id, ...)
    local fn = __conns[id]
    if fn then
        local ok, err = pcall(fn, ...)
        if not ok then
            warn('error in event handler: ' .. tostring(err))
        end
    end
end

-- __mode="v" — weak values: if Lua code holds no other reference
-- to the wrapper, it can be garbage collected instead of hanging around forever.
local instances = setmetatable({}, { __mode = 'v' })

-- Class inheritance chains for IsA (class -> list of ANCESTORS, from
-- nearest to farthest). Not the full Instance API tree, only the classes
-- that really occur in the parser/scene — this is enough for
-- ":IsA("BasePart")"/":IsA("GuiObject")"/":IsA("PVInstance")" etc.
-- to work as in real Roblox, and not only by an exact name match.
INSTANCE_CLASS_ANCESTORS = {
    Part = { 'BasePart', 'PVInstance', 'Instance' },
    MeshPart = { 'BasePart', 'PVInstance', 'Instance' },
    WedgePart = { 'BasePart', 'PVInstance', 'Instance' },
    CornerWedgePart = { 'BasePart', 'PVInstance', 'Instance' },
    TrussPart = { 'BasePart', 'PVInstance', 'Instance' },
    SpherePart = { 'BasePart', 'PVInstance', 'Instance' },
    SpawnLocation = { 'BasePart', 'PVInstance', 'Instance' },
    Seat = { 'BasePart', 'PVInstance', 'Instance' },
    VehicleSeat = { 'BasePart', 'PVInstance', 'Instance' },
    UnionOperation = { 'BasePart', 'PVInstance', 'Instance' },
    NegateOperation = { 'BasePart', 'PVInstance', 'Instance' },
    Model = { 'PVInstance', 'Instance' },
    Folder = { 'Instance' },
    Frame = { 'GuiObject', 'GuiBase2d', 'Instance' },
    ScrollingFrame = { 'GuiObject', 'GuiBase2d', 'Instance' },
    TextLabel = { 'GuiObject', 'GuiBase2d', 'Instance' },
    TextButton = { 'GuiObject', 'GuiBase2d', 'Instance' },
    TextBox = { 'GuiObject', 'GuiBase2d', 'Instance' },
    ImageLabel = { 'GuiObject', 'GuiBase2d', 'Instance' },
    ImageButton = { 'GuiObject', 'GuiBase2d', 'Instance' },
    ViewportFrame = { 'GuiObject', 'GuiBase2d', 'Instance' },
    ScreenGui = { 'LayerCollector', 'GuiBase2d', 'Instance' },
    BillboardGui = { 'LayerCollector', 'GuiBase2d', 'Instance' },
    SurfaceGui = { 'LayerCollector', 'GuiBase2d', 'Instance' },
    Script = { 'LuaSourceContainer', 'Instance' },
    LocalScript = { 'LuaSourceContainer', 'Instance' },
    ModuleScript = { 'LuaSourceContainer', 'Instance' },
    Sound = { 'Instance' },
    SoundEffect = { 'Instance' },
    PitchShiftSoundEffect = { 'SoundEffect', 'Instance' },
    RemoteEvent = { 'Instance' },
    RemoteFunction = { 'Instance' },
    BindableEvent = { 'Instance' },
    BindableFunction = { 'Instance' },
    Humanoid = { 'Instance' },
    Camera = { 'Instance' },
}

-- IMPORTANT: -1 (and only -1) is "no instance" (this is how the JS bridge signals "parent
-- not found"/"child not found"). Virtual instances from Instance.new()
-- use OTHER negative refs (see __instance_new) — these are valid
-- objects, they MUST be wrapped, so we check exactly "== -1", not
-- "< 0".
local __emuWarned = {}
function __emuWarnOnce(key, text)
    if __emuWarned[key] then
        return
    end
    __emuWarned[key] = true
    __emu_warn(key, text)
end
local function wrap(ref)
    if ref == nil or ref == -1 then
        return nil
    end
    local existing = instances[ref]
    if existing then
        return existing
    end
    local t = setmetatable({}, InstanceMT)
    rawset(t, '__ref', ref)
    instances[ref] = t
    return t
end
__wrap = wrap

InstanceMT.__index = function(t, k)
    local ref = rawget(t, '__ref')
    if k == 'Parent' then
        return wrap(__get_parent(ref))
    end
    if k == 'Name' then
        return __get_name(ref)
    end
    if k == 'ClassName' or k == 'className' then
        return __get_class(ref)
    end
    -- player.Character — there is no real Humanoid character model here,
    -- but in Play there is that very walking "first/third-person cube"
    -- (charBody/charMesh) — we treat it as the player's character: previously
    -- player.Character was always nil, and "if not player.Character then
    -- player.CharacterAdded:Wait() end" in Main.lua would hang forever (waiting for an
    -- event nobody ever sends) — now we read the real
    -- ref through __get_character_ref, so Wait() is never reached.
    if k == 'Character' and __get_class(ref) == 'Player' then
        return wrap(__get_character_ref())
    end
    -- workspace.CurrentCamera — there was NO special case at all before: this
    -- key fell into the very bottom __index fallback, which looks for a
    -- CHILD named "CurrentCamera" (not a property reference to a Camera) —
    -- there is no such child, so workspace.CurrentCamera was always
    -- nil. Any script like "local camera = workspace.CurrentCamera;
    -- camera.CameraType = ..." failed on the very first line with the camera
    -- ("attempt to index a nil value") — i.e. NOTHING of the scripted camera
    -- logic (MenuCamera.lua and the like) ran at all, including
    -- the player teleport itself and the CameraType switch. We find the Workspace's Camera child
    -- by class — the same way real Roblox always returns
    -- the single real camera regardless of what it is named.
    -- workspace:Raycast(origin, direction, params) -> RaycastResult | nil (the method didn't exist at all before:
    -- attempt to call a nil value (method 'Raycast') — it broke enemy AI and spawners).
    if k == 'Raycast' and __get_class(ref) == 'Workspace' then
        return function(self, origin, direction, params)
            local mode, refs = 0, {}
            if type(params) == 'table' then
                local ft = params.FilterType
                local fname = type(ft) == 'table' and tostring(ft.Name or ft) or tostring(ft)
                if string.find(fname, 'Include', 1, true) then
                    mode = 1
                end
                local list = params.FilterDescendantsInstances
                if type(list) == 'table' then
                    for _, inst in ipairs(list) do
                        local r = type(inst) == 'table' and rawget(inst, '__ref') or nil
                        if r ~= nil then
                            refs[#refs + 1] = r
                        end
                    end
                end
            end
            local hr, px, py, pz, nx, ny, nz, dist =
                __raycast(mode, origin.X, origin.Y, origin.Z, direction.X, direction.Y, direction.Z, table.unpack(refs))
            if hr == nil then
                return nil
            end
            local res = {
                Instance = wrap(hr),
                Position = Vector3.new(px, py, pz),
                Normal = Vector3.new(nx, ny, nz),
                Distance = dist,
            }
            pcall(function()
                res.Material = Enum.Material.Plastic
            end)
            return res
        end
    end
    -- workspace:GetPartBoundsInBox(cframe, size, params) / GetPartBoundsInRadius(pos, r, params) / GetPartsInPart(part, params):
    -- intersection by world AABBs (a rotated box is replaced by its bounding AABB) — enough for doors/triggers/zones.
    if
        (k == 'GetPartBoundsInBox' or k == 'GetPartBoundsInRadius' or k == 'GetPartsInPart')
        and __get_class(ref) == 'Workspace'
    then
        return function(self, a, b, c)
            local params, cx, cy, cz, hx, hy, hz, skipRef
            local rx, ry, rz, ux, uy, uz, lx, ly, lz = 1, 0, 0, 0, 1, 0, 0, 0, 1
            local function basis(cf)
                local ok, r, u, l = pcall(function()
                    return cf.RightVector, cf.UpVector, cf.LookVector
                end)
                if ok and r and u and l then
                    rx, ry, rz, ux, uy, uz, lx, ly, lz = r.X, r.Y, r.Z, u.X, u.Y, u.Z, l.X, l.Y, l.Z
                end
            end
            if k == 'GetPartBoundsInBox' then
                params = c
                cx, cy, cz = a.X, a.Y, a.Z
                hx, hy, hz = b.X / 2, b.Y / 2, b.Z / 2
                basis(a)
            elseif k == 'GetPartBoundsInRadius' then
                params = c
                cx, cy, cz = a.X, a.Y, a.Z
                hx, hy, hz = b, b, b
            else
                params = b
                skipRef = type(a) == 'table' and rawget(a, '__ref') or nil
                local cf, sz = a.CFrame, a.Size
                cx, cy, cz = cf.X, cf.Y, cf.Z
                hx, hy, hz = sz.X / 2, sz.Y / 2, sz.Z / 2
                basis(cf)
            end
            local mode, maxParts, refs = 0, 0, {}
            if type(params) == 'table' then
                local ft = params.FilterType
                local fname = type(ft) == 'table' and tostring(ft.Name or ft) or tostring(ft)
                if string.find(fname, 'Include', 1, true) then
                    mode = 1
                end
                maxParts = tonumber(params.MaxParts) or 0
                local list = params.FilterDescendantsInstances
                if type(list) == 'table' then
                    for _, inst in ipairs(list) do
                        local r = type(inst) == 'table' and rawget(inst, '__ref') or nil
                        if r ~= nil then
                            refs[#refs + 1] = r
                        end
                    end
                end
            end
            -- the whole part iteration is on the JS side (one call), otherwise on a map of thousands of objects FPS drops to zero
            local csv = __overlap(
                mode,
                maxParts,
                skipRef or -1,
                cx,
                cy,
                cz,
                hx,
                hy,
                hz,
                rx,
                ry,
                rz,
                ux,
                uy,
                uz,
                lx,
                ly,
                lz,
                table.unpack(refs)
            )
            local out = {}
            for id in string.gmatch(csv, '%d+') do
                out[#out + 1] = wrap(tonumber(id))
            end
            return out
        end
    end
    -- Player:GetMouse() — a Mouse stub (position/target aren't tracked, signals never fire);
    -- without it scripts failed with attempt to call a nil value (method 'GetMouse').
    if k == 'GetMouse' and __get_class(ref) == 'Player' then
        return function(self)
            -- A live mouse: X/Y (client pixels — the same as AbsolutePosition) and events from UserInputService
            -- (mouse and touch). Events used not to fire, and the hotbar (Button1Up/Move/X/Y) couldn't accept a slot tap/drag.
            if __MOUSE then
                return __MOUSE
            end
            local function sig()
                local s = { fns = {} }
                function s:Connect(fn)
                    table.insert(self.fns, fn)
                    local conn = { Connected = true }
                    function conn:Disconnect()
                        for i, f in ipairs(s.fns) do
                            if f == fn then
                                table.remove(s.fns, i)
                                break
                            end
                        end
                        self.Connected = false
                    end
                    conn.disconnect = conn.Disconnect
                    return conn
                end
                s.connect = s.Connect
                function s:Once(fn)
                    local c
                    c = self:Connect(function(...)
                        c:Disconnect()
                        fn(...)
                    end)
                    return c
                end
                function s:Wait()
                    return
                end
                function s:Fire(...)
                    for _, f in ipairs({ table.unpack(self.fns) }) do
                        f(...)
                    end
                end
                return s
            end
            local m = { Target = nil, X = 0, Y = 0, ViewSizeX = 0, ViewSizeY = 0, Icon = '', TargetFilter = nil }
            pcall(function()
                m.Hit = CFrame.new(0, 0, 0)
                m.Origin = CFrame.new(0, 0, 0)
            end)
            for _, ev in ipairs({
                'Button1Down',
                'Button1Up',
                'Button2Down',
                'Button2Up',
                'Move',
                'Idle',
                'WheelForward',
                'WheelBackward',
                'KeyDown',
                'KeyUp',
            }) do
                m[ev] = sig()
            end
            local uis = game:GetService('UserInputService')
            local UIT = Enum.UserInputType
            local function upd(input)
                m.X, m.Y = input.Position.X, input.Position.Y
            end
            uis.InputBegan:Connect(function(input)
                upd(input)
                if input.UserInputType == UIT.MouseButton1 or input.UserInputType == UIT.Touch then
                    m.Button1Down:Fire()
                elseif input.UserInputType == UIT.MouseButton2 then
                    m.Button2Down:Fire()
                end
            end)
            uis.InputEnded:Connect(function(input)
                upd(input)
                if input.UserInputType == UIT.MouseButton1 or input.UserInputType == UIT.Touch then
                    m.Button1Up:Fire()
                elseif input.UserInputType == UIT.MouseButton2 then
                    m.Button2Up:Fire()
                end
            end)
            uis.InputChanged:Connect(function(input)
                if input.UserInputType == UIT.MouseMovement or input.UserInputType == UIT.Touch then
                    upd(input)
                    m.Move:Fire()
                end
            end)
            __MOUSE = m
            return m
        end
    end
    if __get_class(ref) == 'Player' then
        if k == 'CameraMinZoomDistance' then
            return 0.5
        end
        if k == 'CameraMaxZoomDistance' then
            return 128
        end
        if k == 'CameraMode' then
            return 'Classic'
        end
    end
    -- StarterGui:SetCoreGuiEnabled/SetCore/GetCore... — there is no built-in CoreGui to disable in the emulator: no-op
    if __get_class(ref) == 'StarterGui' then
        if k == 'SetCoreGuiEnabled' then
            return function(self, ty, en)
                __core_gui(ty and ty.Name or tostring(ty), en and true or false)
            end
        end
        if k == 'SetCore' then
            return function() end
        end
        if k == 'GetCoreGuiEnabled' then
            return function()
                return true
            end
        end
        if k == 'GetCore' then
            return function()
                return nil
            end
        end
    end
    if k == 'CurrentCamera' and __get_class(ref) == 'Workspace' then
        local n = __child_count(ref)
        for i = 1, n do
            local c = __child_at(ref, i - 1)
            if __get_class(c) == 'Camera' then
                return wrap(c)
            end
        end
        return nil
    end
    -- RunService:BindToRenderStep(name, priority, fn) — call fn(dt) every frame, like RenderStepped (priorities
    -- aren't distinguished); UnbindFromRenderStep(name) removes the binding. The methods didn't exist before: attempt to call a nil value.
    if __get_class(ref) == 'RunService' then
        if k == 'BindToRenderStep' then
            return function(self, name, priority, fn)
                local old = __render_binds[name]
                if old then
                    old:Disconnect()
                end
                __render_binds[name] = makeEvent(ref, 'RenderStepped'):Connect(fn)
            end
        elseif k == 'UnbindFromRenderStep' then
            return function(self, name)
                local c = __render_binds[name]
                if c then
                    c:Disconnect()
                    __render_binds[name] = nil
                end
            end
        -- These methods used not to exist at all (RunService:IsStudio() -> attempt to call a nil value, AdminPanelServer failed).
        -- The app is «Studio»: IsStudio = true; the game is started with the Play button (not Run): IsRunning = true, IsRunMode = false.
        -- The client VM differs from the server one by the subscription id base (__CONN_BASE > 0).
        elseif k == 'IsStudio' then
            return function(self)
                return true
            end
        elseif k == 'IsRunning' then
            return function(self)
                return true
            end
        elseif k == 'IsRunMode' then
            return function(self)
                return false
            end
        elseif k == 'IsEdit' then
            return function(self)
                return false
            end
        elseif k == 'IsClient' then
            return function(self)
                return (__CONN_BASE or 0) > 0
            end
        elseif k == 'IsServer' then
            return function(self)
                return (__CONN_BASE or 0) == 0
            end
        end
    end
    -- Teams: Team.TeamColor/AutoAssignable, Player.Team/Neutral/TeamColor, Teams:GetTeams(). There were no teams at all
    -- before: RoundGui failed on team.TeamColor, and TDM/Scoring/TeamCollisionFiltering treated the player as neutral.
    do
        local cls_ = __get_class(ref)
        if cls_ == 'Team' then
            if k == 'TeamColor' then
                local n = __team_color(ref)
                if n then
                    return BrickColor.new(n)
                end
                return nil
            elseif k == 'AutoAssignable' then
                return __team_auto(ref)
            end
        elseif cls_ == 'Player' then
            if k == 'LoadCharacter' then
                return function(self)
                    __load_character()
                end
            end
            if k == 'Team' then
                local t = __player_team(ref)
                if t ~= -1 then
                    return wrap(t)
                end
                return nil
            elseif k == 'Neutral' then
                return __player_team(ref) == -1
            elseif k == 'TeamColor' then
                local n = __team_color(ref)
                if n then
                    return BrickColor.new(n)
                end
                return BrickColor.new(194)
            end
        elseif cls_ == 'Teams' and k == 'GetTeams' then
            return function(self)
                local out = {}
                for i = 1, __child_count(ref) do
                    local c = __child_at(ref, i - 1)
                    if __get_class(c) == 'Team' then
                        out[#out + 1] = wrap(c)
                    end
                end
                return out
            end
        end
    end
    -- PhysicsService: real collision groups. Each group is its own cannon body bit; part.CollisionGroup = name
    -- moves the body into the group (this is how a team force field lets its own through and holds others back).
    if __get_class(ref) == 'PhysicsService' then
        if k == 'RegisterCollisionGroup' or k == 'CreateCollisionGroup' then
            return function(self, name)
                __phys_register(name)
            end
        elseif k == 'UnregisterCollisionGroup' or k == 'RemoveCollisionGroup' then
            return function(self, name)
                __phys_unregister(name)
            end
        elseif k == 'IsCollisionGroupRegistered' then
            return function(self, name)
                return __phys_is_registered(name)
            end
        elseif k == 'CollisionGroupSetCollidable' then
            return function(self, a, b, v)
                __phys_set_collidable(a, b, v and true or false)
            end
        elseif k == 'CollisionGroupsAreCollidable' then
            return function(self, a, b)
                return __phys_get_collidable(a, b)
            end
        elseif k == 'SetPartCollisionGroup' then
            return function(self, part, name)
                part.CollisionGroup = name
            end
        elseif k == 'CollisionGroupContainsPart' then
            return function(self, name, part)
                return part.CollisionGroup == name
            end
        elseif k == 'RenameCollisionGroup' then
            return function(self, from, to) end
        end
    end
    if k == 'Position' then
        if __is_gui_ref(ref) then
            local xs, xo, ys, yo = __get_gui_position(ref)
            return UDim2.new(xs, xo, ys, yo)
        end
        local x, y, z = __get_position(ref)
        return Vector3.new(x, y, z)
    end
    if k == 'Size' then
        if __is_gui_ref(ref) then
            local xs, xo, ys, yo = __get_gui_size(ref)
            return UDim2.new(xs, xo, ys, yo)
        end
        -- BasePart.Size — there was no separate case at all before, and
        -- the request fell into the general __get_prop fallback, which isn't suited to composite
        -- Vector3 properties (not a write in the file — the value
        -- never ended up in the properties junk drawer) and always returned
        -- nil. part.Size.Z on any part untouched by a script failed with
        -- "attempt to index a nil value".
        local x, y, z = __get_size(ref)
        return Vector3.new(x, y, z)
    end
    -- Not a full CFrame (without multiplication/CFrame.Angles) — only reading
    -- the current orientation as Position + three basis vectors. That is
    -- enough for old scripts like "direction = part.CFrame.lookVector",
    -- but NOT enough for composing new CFrames via "*" — such
    -- scripts aren't supported by this engine yet.
    if k == 'CFrame' then
        return CFrame.new(__get_cframe(ref))
    end
    if k == 'WorldPivot' then
        return CFrame.new(__get_pivot(ref))
    end
    if k == 'FindFirstChild' or k == 'findFirstChild' or k == 'WaitForChild' or k == 'waitForChild' then
        -- The second argument of FindFirstChild(name, recursive) used to be ignored: ViewModelController looked for
        -- MuzzleAttachment deep inside a model and "couldn't find" it, although it is in the file.
        return function(self, name, recursive)
            local timeout = recursive -- WaitForChild's 2nd argument is the timeout
            local c = __find_first_child(ref, name)
            if c ~= nil and c ~= -1 then
                return wrap(c)
            end
            if recursive == true and (k == 'FindFirstChild' or k == 'findFirstChild') then
                local function search(r)
                    for i = 1, __child_count(r) do
                        local ch = __child_at(r, i - 1)
                        local f = __find_first_child(ch, name)
                        if f ~= nil and f ~= -1 then
                            return f
                        end
                        local deeper = search(ch)
                        if deeper ~= nil then
                            return deeper
                        end
                    end
                    return nil
                end
                local found = search(ref)
                if found ~= nil then
                    return wrap(found)
                end
            end
            if k == 'WaitForChild' or k == 'waitForChild' then
                -- As in Roblox: WaitForChild WAITS for the child to appear (created later by another script/clone), rather than returning nil
                -- immediately. With a timeout (2nd argument) — nil after it; without — it waits and after 5 s prints «Infinite yield possible».
                -- It used to return nil right away, and scripts failed with «attempt to index a nil value (upvalue 'main')» where in
                -- Roblox they simply wait and break nothing.
                local limit = tonumber(timeout)
                local waited, warned = 0, false
                while true do
                    local cl = __get_class(ref)
                    if cl == nil or cl == '' then
                        return nil
                    end -- the object itself is destroyed — nobody to wait for
                    task.wait(0.1)
                    waited = waited + 0.1
                    local f = __find_first_child(ref, name)
                    if f ~= nil and f ~= -1 then
                        return wrap(f)
                    end
                    if limit and waited >= limit then
                        return nil
                    end
                    if not warned and not limit and waited >= 5 then
                        warned = true
                        warn(
                            "Infinite yield possible on '"
                                .. tostring(__get_name(ref))
                                .. ':WaitForChild('
                                .. tostring(name)
                                .. ")'"
                        )
                    end
                end
            end
            return wrap(c)
        end
    end
    -- AbsolutePosition/AbsoluteSize — real pixel coordinates/size
    -- of a GUI element ON THE SCREEN (computed from its Position/Size — UDim2 —
    -- and the parents' sizes), they didn't exist at all before ("attempt to
    -- index a nil value"). We measure the real rendered DOM node
    -- (getBoundingClientRect via __get_gui_rect), instead of recomputing
    -- UDim2 by hand — this automatically accounts for the whole parent chain.
    -- AbsoluteContentSize — the same thing, but the full (scrollable) size
    -- of the content: the only frequent practical case —
    -- UIListLayout/UIGridLayout inside a ScrollingFrame (see SongMenuScript),
    -- and there is no real list layout (child reordering) in this
    -- engine — we just return the parent's scrollWidth/scrollHeight.
    if k == 'AbsolutePosition' then
        local x, y, w, h = __get_gui_rect(ref)
        return Vector2.new(x, y)
    end
    if k == 'AbsoluteSize' then
        local x, y, w, h = __get_gui_rect(ref)
        return Vector2.new(w, h)
    end
    if k == 'AbsoluteContentSize' then
        local w, h = __get_gui_content_size(ref)
        return Vector2.new(w, h)
    end
    -- FindFirstChildOfClass/FindFirstChildWhichIsA — were missing before
    -- (only in the syntax highlighting keyword list), so such a call was
    -- "attempt to call a nil value" — SongMenuScript finds its
    -- UIListLayout this way. A direct scan via __child_count/__child_at, the class
    -- of each — via the already existing __get_class.
    if k == 'FindFirstChildOfClass' or k == 'findFirstChildOfClass' then
        return function(self, cls)
            local n = __child_count(ref)
            for i = 1, n do
                local c = __child_at(ref, i - 1)
                if __get_class(c) == cls then
                    return wrap(c)
                end
            end
            return nil
        end
    end
    if k == 'FindFirstChildWhichIsA' or k == 'findFirstChildWhichIsA' then
        -- Via IsA, not an exact class match: FindFirstChildWhichIsA("BasePart") finds Part/MeshPart
        return function(self, cls, recursive)
            local function search(r)
                for i = 1, __child_count(r) do
                    local c = __child_at(r, i - 1)
                    if __get_class(c) == cls or wrap(c):IsA(cls) then
                        return c
                    end
                end
                if recursive == true then
                    for i = 1, __child_count(r) do
                        local deeper = search(__child_at(r, i - 1))
                        if deeper ~= nil then
                            return deeper
                        end
                    end
                end
                return nil
            end
            local found = search(ref)
            if found ~= nil then
                return wrap(found)
            end
            return nil
        end
    end
    -- FindFirstAncestor / FindFirstAncestorOfClass / FindFirstAncestorWhichIsA — up through Parent
    if k == 'FindFirstAncestor' or k == 'FindFirstAncestorOfClass' or k == 'FindFirstAncestorWhichIsA' then
        return function(self, arg)
            local cur = __get_parent(ref)
            while cur ~= nil and cur ~= -1 do
                if k == 'FindFirstAncestor' then
                    if __get_name(cur) == arg then
                        return wrap(cur)
                    end
                elseif k == 'FindFirstAncestorOfClass' then
                    if __get_class(cur) == arg then
                        return wrap(cur)
                    end
                else
                    if __get_class(cur) == arg or wrap(cur):IsA(arg) then
                        return wrap(cur)
                    end
                end
                cur = __get_parent(cur)
            end
            return nil
        end
    end
    if k == 'GetChildren' or k == 'children' or k == 'getChildren' then
        return function(self)
            local n = __child_count(ref)
            local out = {}
            for i = 1, n do
                out[i] = wrap(__child_at(ref, i - 1))
            end
            return out
        end
    end
    -- GetDescendants — wasn't in the bridge at all before (only in the syntax
    -- highlighting keyword list, not in the real implementation) —
    -- "attempt to call a table value (method 'GetDescendants')" meant
    -- that __index didn't find such a method at all and returned an empty
    -- table instead of a function. Recursion purely in Lua on top of the same
    -- __child_count/__child_at as GetChildren.
    if k == 'GetDescendants' or k == 'getDescendants' then
        return function(self)
            local out = {}
            local function walk(r)
                local n = __child_count(r)
                for i = 1, n do
                    local c = __child_at(r, i - 1)
                    out[#out + 1] = wrap(c)
                    walk(c)
                end
            end
            walk(ref)
            return out
        end
    end
    if k == 'IsA' or k == 'isA' then
        -- IsA used to compare the class only literally ("Part" ~= "BasePart"),
        -- although in real Roblox IsA takes the whole inheritance chain into account.
        -- Because of this all code like "if part:IsA("BasePart") then ..."
        -- (an extremely common pattern) went into the false branch for any Part/
        -- MeshPart/WedgePart etc. — for example, in MenuCamera.lua this
        -- made it take targetSize = Vector3.new(4,4,4) (a fixed
        -- stub) instead of the camera marker's real Size, and the position via
        -- GetPivot() of an ordinary Part instead of .Position — each song's
        -- camera computed almost the same point.
        return function(self, cls)
            local c = __get_class(ref)
            if c == cls then
                return true
            end
            local chain = INSTANCE_CLASS_ANCESTORS[c]
            if chain then
                for i = 1, #chain do
                    if chain[i] == cls then
                        return true
                    end
                end
            end
            return false
        end
    end
    -- GetPropertyChangedSignal(name) — used to be just a stub in the syntax
    -- highlighting list ("attempt to call a nil value"). A separate
    -- signal on "__prop_<Name>" (doesn't intersect with ordinary event names
    -- like Touched) — fires from __set_prop on the JS side AFTER
    -- the property has really been applied (see installLuaBridge), so
    -- scroll.CanvasSize = ... inside a handler will already see the new value.
    if k == 'GetPropertyChangedSignal' or k == 'getPropertyChangedSignal' then
        return function(self, propName)
            return makeEvent(ref, '__prop_' .. tostring(propName))
        end
    end
    -- Animator:LoadAnimation(animation) — real animation playback
    -- by AssetId can't exist here (no access to real assets on
    -- Roblox servers — this is a browser sandbox), but the method used to
    -- not exist AT ALL ("attempt to call a nil value (method
    -- 'LoadAnimation')"), and it is called inside the intro animations themselves
    -- (for example, Michael_Jackson_-_Billie_Jean.lua) WITHOUT a pcall around it —
    -- the failure aborted the whole function, including the task.delay(...) at the end
    -- that moves the game on after the intro. We return an "empty" but
    -- live AnimationTrack — .Play()/.Stop() animate nothing but don't
    -- fail either, KeyframeReached/Ended/Stopped exist and can be connected, but
    -- will never really fire.
    -- Animator:GetPlayingAnimationTracks() — there are no really playing tracks (see above), so the list is empty
    if k == 'GetPlayingAnimationTracks' then
        return function(self)
            return {}
        end
    end
    if k == 'LoadAnimation' or k == 'loadAnimation' then
        return function(self, anim)
            __nextAnimTrackId = __nextAnimTrackId + 1
            local base = -600000 - __nextAnimTrackId * 4
            return setmetatable(
                {},
                {
                    __index = {
                        Play = function() end,
                        Stop = function() end,
                        Pause = function() end,
                        AdjustSpeed = function() end,
                        AdjustWeight = function() end,
                        GetMarkerReachedSignal = function(self2, name)
                            return makeEvent(base, 'Event')
                        end,
                        KeyframeReached = makeEvent(base - 1, 'Event'),
                        Ended = makeEvent(base - 2, 'Event'),
                        Stopped = makeEvent(base - 3, 'Event'),
                        Length = 0,
                        TimePosition = 0,
                        Looped = false,
                        Priority = nil,
                        Speed = 1,
                        IsPlaying = false,
                    },
                }
            )
        end
    end
    if (k == 'CaptureFocus' or k == 'ReleaseFocus' or k == 'IsFocused') and __get_class(ref) == 'TextBox' then
        return function(self, submitted)
            return __textbox_focus(ref, k, submitted == true)
        end
    end
    if k == 'Destroy' or k == 'remove' or k == 'Remove' then
        return function(self)
            __destroy(ref)
        end
    end
    -- Model:MakeJoints()/BreakJoints() — deprecated but existing Roblox methods (RegenScript in Castle Warfare calls MakeJoints
    -- on a tank clone). There is no joint system in the emulator (parts are static), so the call doesn't fail and does nothing.
    if k == 'MakeJoints' or k == 'makeJoints' or k == 'BreakJoints' or k == 'breakJoints' then
        return function(self) end
    end
    if k == 'Clone' or k == 'clone' then
        -- A real copy — a new virtual instance (its own ref), with the same
        -- class/name/position, not parented anywhere (as in
        -- real Roblox — Clone() is detached from the tree until the script itself
        -- sets .Parent). For virtual instances (Instance.new()) all the arbitrary properties from
        -- virtualInstanceProps are copied along
        -- with it — see __clone on the JS side.
        return function(self)
            local newRef = __clone(ref)
            return wrap(newRef)
        end
    end
    if k == 'GetFullName' or k == 'getFullName' then
        return function(self)
            return __get_name(ref)
        end
    end
    if k == 'GetDebugId' then
        return function(self, scopeLength)
            return '0_' .. tostring(ref)
        end -- a stable unique key per instance (plugins use it as a table key)
    end
    if k == 'ClearAllChildren' then
        return function(self)
            local n = __child_count(ref)
            for i = n, 1, -1 do
                local c = __child_at(ref, i - 1)
                if c ~= -1 then
                    __destroy(c)
                end
            end
        end
    end
    -- Signals: RemoteEvent.OnServerEvent/OnClientEvent, TextButton.
    -- MouseButton1Click, and the general physics/hierarchy/lifecycle — all have
    -- the same real RBXScriptSignal (:Connect/:Disconnect,
    -- see makeEvent/__connect/fireLuaSignal), NOT a stub: ChildAdded/
    -- ChildRemoved really fire on re-parenting (see luaSetParent),
    -- Touched — on a real contact in cannon.js (see beginContact),
    -- Stepped/Heartbeat/RenderStepped — every frame of the game loop.
    -- Selected/Deselected/PlayerAdded/PlayerRemoving/Chatted/Died —
    -- real RBXScriptSignals (Connect doesn't fail), but they do NOT really
    -- fire: there is no HopperBin selection/chat/character death system
    -- that could trigger them. This is a real limitation of the engine, not
    -- a deliberate «for the future» stub — the signal exists, the event in
    -- the game just doesn't happen yet.
    if
        k == 'OnServerEvent'
        or k == 'OnClientEvent'
        or k == 'MouseClick'
        or k == 'RightMouseClick'
        or k == 'MouseHoverEnter'
        or k == 'MouseHoverLeave'
        or k == 'MouseButton1Click'
        or k == 'MouseButton1Down'
        or k == 'MouseButton1Up'
        or k == 'MouseEnter'
        or k == 'MouseLeave'
        or k == 'InputBegan'
        or k == 'InputEnded'
        or k == 'InputChanged'
        or k == 'LastInputTypeChanged'
        or k == 'TouchPan'
        or k == 'TouchPinch'
        or k == 'TouchTap'
        or k == 'TouchTapInWorld'
        or k == 'TouchLongPress'
        or k == 'TouchRotate'
        or k == 'TouchSwipe'
        or k == 'TouchStarted'
        or k == 'TouchMoved'
        or k == 'TouchEnded'
        or k == 'FocusLost'
        or k == 'Focused'
        or k == 'ChildAdded'
        or k == 'ChildRemoved'
        or k == 'DescendantAdded'
        or k == 'DescendantRemoving'
        or k == 'Touched'
        or k == 'TouchEnded'
        or k == 'Changed'
        or k == 'PropertyChangedSignal'
        or k == 'Equipped'
        or k == 'Unequipped'
        or k == 'Selected'
        or k == 'Deselected'
        or k == 'Activated'
        or k == 'Deactivated'
        or k == 'PlayerAdded'
        or k == 'PlayerRemoving'
        or k == 'Chatted'
        or k == 'Died'
        or k == 'CharacterAdded'
        or k == 'CharacterRemoving'
        or k == 'FlagCaptured'
        or k == 'Ended'
        or k == 'DidLoop'
        or k == 'Loaded'
        or k == 'Event'
        or k == 'Stepped'
        or k == 'Heartbeat'
        or k == 'RenderStepped'
    then
        return makeEvent(ref, k)
    end
    -- Sound:Play()/:play() (and Pause/Resume/Stop, all cases — old
    -- scripts of 2008-2011 call them in lowercase). Previously this
    -- was a no-op ALWAYS ("the engine has no real audio player") — now
    -- for a real Sound instance it really plays through __sound_control
    -- (JS creates a real HTMLAudioElement under every Sound ref,
    -- see getOrCreateSoundEl/luaSoundControl). For other classes
    -- (AnimationTrack etc., see LoadAnimation just above) it is still a
    -- no-op — there is really nothing to play there.
    if
        k == 'Play'
        or k == 'play'
        or k == 'Stop'
        or k == 'stop'
        or k == 'Pause'
        or k == 'pause'
        or k == 'Resume'
        or k == 'resume'
    then
        if __get_class(ref) == 'Sound' or __get_class(ref) == 'AudioPlayer' then
            local action = (k == 'Play' or k == 'play') and 'play'
                or (k == 'Stop' or k == 'stop') and 'stop'
                or (k == 'Pause' or k == 'pause') and 'pause'
                or 'resume'
            return function(self, ...)
                __sound_control(ref, action)
            end
        end
        return function(self, ...) end
    end
    if k == 'Fire' then
        -- BindableEvent:Fire(...) — fires .Event right here, synchronously,
        -- within ONE and the same VM (unlike FireServer/FireClient,
        -- which go through the cross-process remoteQueue).
        return function(self, ...)
            __fire_bindable(ref, ...)
        end
    end
    if k == 'FireServer' then
        return function(self, ...)
            __fire_remote(ref, 'server', ...)
        end
    end
    if k == 'InvokeServer' then
        -- RemoteFunction:InvokeServer(...) -> what the server's OnServerInvoke returns (called right here, synchronously)
        return function(self, ...)
            return __invoke_remote(ref, 'server', ...)
        end
    end
    if k == 'InvokeClient' then
        return function(self, player, ...)
            return __invoke_remote(ref, 'client', ...)
        end
    end
    if k == 'OnServerInvoke' or k == 'OnClientInvoke' then
        return __rfFns[ref .. '|' .. k]
    end
    -- Camera: ViewportSize / FieldOfView (a live value) / WorldToViewportPoint / ViewportPointToRay
    if
        k == 'ViewportSize'
        or k == 'FieldOfView'
        or k == 'WorldToViewportPoint'
        or k == 'WorldToScreenPoint'
        or k == 'ViewportPointToRay'
        or k == 'ScreenPointToRay'
    then
        if __get_class(ref) == 'Camera' then
            if k == 'ViewportSize' then
                local w, h = __cam_info()
                return Vector2.new(w, h)
            elseif k == 'FieldOfView' then
                local _, _, f = __cam_info()
                return f
            elseif k == 'WorldToViewportPoint' or k == 'WorldToScreenPoint' then
                return function(self, pos)
                    local x, y, d, on = __cam_project(pos.X, pos.Y, pos.Z)
                    return Vector3.new(x, y, d), on
                end
            else
                return function(self, x, y, depth)
                    local ox, oy, oz, dx, dy, dz = __cam_ray(x, y)
                    local o, dir = Vector3.new(ox, oy, oz), Vector3.new(dx, dy, dz)
                    return { Origin = o, Direction = dir * (depth and depth > 0 and depth or 1) }
                end
            end
        end
    end
    if k == 'FireClient' then
        -- the first argument is a Player, we always have exactly one
        -- (LocalPlayer) — we simply discard it.
        return function(self, player, ...)
            __fire_remote(ref, 'client', ...)
        end
    end
    local ok, v = pcall(__get_prop, ref, k)
    if not ok then
        __emuWarnOnce(
            'getprop:' .. tostring(__get_class(ref)) .. '.' .. tostring(k),
            tostring(__get_class(ref)) .. '.' .. tostring(k) .. ' — property read error: ' .. tostring(v)
        )
    end
    -- JS keeps enum properties as a string ('Scriptable'), while scripts compare
    -- them with Enum values: camera.CameraType == Enum.CameraType.Scriptable.
    -- A string is never equal to an Enum table, so such a condition was always
    -- false (for example, the camera stayed Scriptable forever after leaving the wardrobe).
    local enumType = __ENUM_PROPS[k]
    if enumType then
        if ok and type(v) == 'string' then
            return Enum[enumType][v]
        end
        if (not ok or v == nil) and k == 'CameraType' and __get_class(ref) == 'Camera' then
            return Enum.CameraType.Custom -- the default value of a camera in Roblox
        end
    end
    -- Composite values of GUI properties (UIGridLayout.CellSize/CellPadding — UDim2, UIListLayout.Padding/UICorner.CornerRadius — UDim,
    -- AnchorPoint — Vector2, StudsOffset — Vector3, colors) are given by JS as a JSON string. Previously the string reached the script as is:
    -- hotbar.Grid.CellSize.X.Offset failed with «attempt to index a nil value (field 'X')» (inventory, dragging).
    if ok and type(v) == 'string' and string.byte(v, 1) == 123 then
        local dok, t = pcall(__json_decode, v)
        if dok and type(t) == 'table' then
            local jx, jy = t.x, t.y
            if type(jx) == 'table' and type(jy) == 'table' and (jx.scale ~= nil or jx.offset ~= nil) then
                return UDim2.new(jx.scale or 0, jx.offset or 0, jy.scale or 0, jy.offset or 0)
            elseif t.scale ~= nil and t.offset ~= nil and jx == nil then
                return UDim.new(t.scale, t.offset)
            elseif type(t.r) == 'number' and type(t.g) == 'number' and type(t.b) == 'number' then
                return Color3.new(t.r, t.g, t.b)
            elseif type(jx) == 'number' and type(jy) == 'number' then
                if type(t.z) == 'number' then
                    return Vector3.new(jx, jy, t.z)
                end
                return Vector2.new(jx, jy)
            end
        end
    end
    if ok and v ~= nil then
        return v
    end
    -- Roblox supports accessing a child object directly through a dot —
    -- part.Engine is equivalent to part:FindFirstChild("Engine"), not only
    -- via an explicit FindFirstChild call. It used to fall into __get_prop
    -- (which is about the properties DATA, not children) and quietly give nil there,
    -- although a child with such a name actually exists — hence "field
    -- 'Engine'"/"field 'Parts'"/"field 'Weapon'" on objects that
    -- really exist in the map file.
    local child = __find_first_child(ref, k)
    if child ~= nil and child ~= -1 then
        return wrap(child)
    end
    -- Neither a property nor a descendant with such a name: in Roblox this is the error "X is not a valid member of Class". The emulator
    -- silently returned nil — now we say so (once per Class.Name) so it is visible what is missing.
    local cls = tostring(__get_class(ref))
    if cls == 'ScreenGui' or cls == 'SurfaceGui' or cls == 'BillboardGui' then
        -- default values of root GUIs: for one created via Instance.new("ScreenGui") Enabled was read as nil, and
        -- toggles like gui.Enabled = not gui.Enabled (AdminPanelClient) always turned it on instead of toggling
        local d = (
            { Enabled = true, ResetOnSpawn = true, IgnoreGuiInset = false, DisplayOrder = 0, AlwaysOnTop = false }
        )[k]
        if d ~= nil then
            return d
        end
    end
    if cls == 'Tool' then
        -- Tool default values (Enabled, TextureId, ToolTip, ...): previously nil + a warning, while the hotbar reads tool.Enabled
        local d = __TOOL_DEFAULTS[k]
        if d ~= nil then
            return d
        end
    end
    if cls == 'Camera' and k == 'CameraSubject' then
        -- Roblox: until a script changes it, the camera follows the Humanoid of the local player's character
        local pok, h = pcall(function()
            local lp = game:GetService('Players').LocalPlayer
            local ch = lp and lp.Character
            return ch and ch:FindFirstChildOfClass('Humanoid')
        end)
        if pok and h ~= nil then
            return h
        end
        return nil
    end
    -- BasePart.LocalTransparencyModifier (first-person camera scripts fade the character with it): 0 by default
    if
        k == 'LocalTransparencyModifier'
        and ({
            Part = true,
            MeshPart = true,
            UnionOperation = true,
            WedgePart = true,
            CornerWedgePart = true,
            TrussPart = true,
            SpawnLocation = true,
            Seat = true,
            VehicleSeat = true,
        })[cls]
    then
        return 0
    end
    -- UserInputService.MouseBehavior was never assigned: Enum.MouseBehavior.Default (the admin panel remembers it to restore later)
    if cls == 'UserInputService' and k == 'MouseBehavior' then
        return Enum.MouseBehavior.Default
    end
    -- defaults of properties that exist in Roblox but are absent from a script-created/cloned instance
    if k == 'PrimaryPart' and cls == 'Model' then
        return nil
    end -- not set — a valid nil, not a missing member
    if k == 'SoundId' and cls == 'Sound' then
        return ''
    end
    -- Material of a part that has none stored (a UnionOperation from the file...): Roblox default instead of the 'not a valid member' warning
    if
        k == 'Material'
        and ({
            Part = true,
            MeshPart = true,
            UnionOperation = true,
            NegateOperation = true,
            WedgePart = true,
            CornerWedgePart = true,
            TrussPart = true,
            SpawnLocation = true,
            Seat = true,
            VehicleSeat = true,
        })[cls]
    then
        return Enum.Material.Plastic
    end
    -- Color of a part without a loaded material (a template outside the scene, a mesh not built yet): Roblox default grey
    if k == 'Color' and (cls == 'MeshPart' or cls == 'Part' or cls == 'UnionOperation' or cls == 'WedgePart') then
        return Color3.fromRGB(163, 162, 165)
    end
    -- Weld-like Part0/Part1 that are not assigned yet are a valid nil in Roblox (no 'not a valid member' error)
    if
        (k == 'Part0' or k == 'Part1')
        and ({
            WeldConstraint = true,
            Weld = true,
            ManualWeld = true,
            Motor6D = true,
            Motor = true,
            Snap = true,
            Glue = true,
        })[cls]
    then
        return nil
    end
    -- ValueBase.Value defaults when nothing was written to it
    if k == 'Value' then
        if cls == 'IntValue' or cls == 'NumberValue' then
            return 0
        end
        if cls == 'StringValue' then
            return ''
        end
        if cls == 'BoolValue' then
            return false
        end
        if cls == 'ObjectValue' then
            return nil
        end
    end
    if k == 'Brightness' and (cls == 'PointLight' or cls == 'SpotLight' or cls == 'SurfaceLight') then
        return 1
    end
    __emuWarnOnce(
        'missing:' .. cls .. '.' .. tostring(k),
        tostring(k)
            .. ' — is neither a property nor a descendant of '
            .. tostring(__get_name(ref))
            .. ' ('
            .. cls
            .. "); the emulator returned nil (in Roblox: 'is not a valid member', or this property is missing in the emulator)"
    )
    return nil
end
InstanceMT.__newindex = function(t, k, v)
    local ref = rawget(t, '__ref')
    if (k == 'OnServerInvoke' or k == 'OnClientInvoke') and type(v) == 'function' then
        __rfFns[ref .. '|' .. k] = v
        __register_rf(ref, k)
        return
    end
    if k == 'Position' then
        if __is_gui_ref(ref) then
            __set_prop(ref, k, v)
        else
            __set_position(ref, v.X, v.Y, v.Z)
        end
        return
    end
    if k == 'Parent' then
        __set_parent(ref, v and rawget(v, '__ref') or -1)
        return
    end
    __set_prop(ref, k, v)
end
InstanceMT.__tostring = function(t)
    return __get_name(rawget(t, '__ref'))
end

-- Instance.new(className [, parent]) — creates a NEW virtual instance
-- (its own negative ref, below -1, doesn't intersect with real map
-- objects). It has no mesh/physics — it's just a hierarchy node with a name,
-- a class and a set of arbitrary properties (see __instance_new/luaGetGenericProp
-- on the JS side). For classes with no visual meaning in this engine (Message,
-- IntValue, Sound etc.) this is enough for a script not to fail.
Instance = {}
function Instance.new(className, parent)
    local ref = __instance_new(className)
    local inst = wrap(ref)
    if parent then
        inst.Parent = parent
    end
    return inst
end

workspace = wrap(__workspace_ref())
Workspace = workspace -- Roblox has both globals

-- game.Players / game.Lighting / game:GetService(...) / game:service(...)
-- (the latter is a deprecated but often seen call in old scripts,
-- 2008-2011) — first look for a REAL service among the map's root
-- objects, and only if there is none — create a virtual container
-- (empty, but not crashing the script).
local serviceCache = {}
-- DataStoreService — wasn't a special case before: game:GetService(...)
-- created an EMPTY virtual instance without a single method, hence "attempt
-- to call a nil value (method 'GetDataStore')". A real network
-- DataStore can't exist here (this is a browser, not a Roblox server) — instead
-- a simple in-memory store: lives while Play runs, resets on
-- Stop/Play again (see luaResetSignals/serviceCache — this file doesn't
-- keep state between runs at all, so this limitation is at least
-- honest, and doesn't pretend to be real persistence).
local __dataStores = {}
-- values live in the browser's localStorage as JSON, so they survive Stop/Play and reloads;
-- every read returns a copy, as in Roblox
local function dsRead(self, key)
    local raw, err = __ds_get(self.__name, tostring(key))
    if err then
        error(err, 0)
    end
    if raw then
        return __json_decode(raw).v
    end
end
local function dsWrite(self, key, value)
    if __ds_real() then
        error('DataStore: real mode is read-only', 0)
    end
    __ds_set(self.__name, tostring(key), value ~= nil and __json_encode({ v = value }) or nil)
end
local DataStoreMT = {
    __index = {
        GetAsync = function(self, key)
            return dsRead(self, key)
        end,
        SetAsync = function(self, key, value)
            dsWrite(self, key, value)
        end,
        UpdateAsync = function(self, key, fn)
            local new = fn(dsRead(self, key))
            if new == nil then
                return nil
            end -- Roblox: nil cancels the update
            dsWrite(self, key, new)
            return new
        end,
        IncrementAsync = function(self, key, delta)
            local v = (dsRead(self, key) or 0) + (delta or 1)
            dsWrite(self, key, v)
            return v
        end,
        RemoveAsync = function(self, key)
            local old = dsRead(self, key)
            dsWrite(self, key, nil)
            return old
        end,
        GetSortedAsync = function(self, ascending, pageSize)
            if __ds_real() then
                error('DataStore: GetSortedAsync is not supported in real mode', 0)
            end
            local all = {}
            for _, key in ipairs(__json_decode(__ds_keys(self.__name))) do
                local v = dsRead(self, key)
                if type(v) == 'number' then
                    all[#all + 1] = { key = key, value = v }
                end
            end
            table.sort(all, function(x, y)
                if ascending then
                    return x.value < y.value
                end
                return x.value > y.value
            end)
            for i = #all, (pageSize or 50) + 1, -1 do
                all[i] = nil
            end -- first page only
            return {
                IsFinished = true,
                GetCurrentPage = function()
                    return all
                end,
            }
        end,
    },
}
local function getDataStore(name)
    if not __dataStores[name] then
        __dataStores[name] = setmetatable({ __name = tostring(name), __data = {} }, DataStoreMT)
    end
    return __dataStores[name]
end
local DataStoreServiceObj = setmetatable(
    {},
    {
        __index = {
            GetDataStore = function(self, name)
                return getDataStore(name)
            end,
            GetOrderedDataStore = function(self, name)
                return getDataStore(name)
            end,
        },
    }
)
-- ContentProvider:PreloadAsync — didn't exist at all before (a virtual
-- empty service without a single method), because of which LoadingScreenScript would
-- fail right inside task.defer(...). There the error is caught by task.spawn itself (see
-- the task implementation above) and doesn't crash the rest of the script — but doesn't continue
-- it either: the code AFTER PreloadAsync (removing the "Done!" text, fade-out,
-- loadingGui:Destroy()) simply never ran, and the loading screen
-- stayed hanging forever, covering everything that was supposed to
-- appear under it. Here we don't load real assets (there is nowhere to get them
-- in a browser) — we immediately answer Success for each.
local ContentProviderObj = setmetatable(
    {},
    {
        __index = {
            PreloadAsync = function(self, assets, callback)
                for _, assetId in ipairs(assets or {}) do
                    if callback then
                        callback(assetId, Enum.AssetFetchStatus.Success)
                    end
                end
            end,
            GetAssetFetchStatus = function(self, assetId)
                return Enum.AssetFetchStatus.Success
            end,
        },
    }
)
-- HttpService:JSONEncode/JSONDecode — really used (SongMenuScript,
-- Main.lua) to parse song charts, both are WRAPPED in pcall by the script
-- authors — so previously, when HttpService was an empty virtual
-- service without a single method, the error "attempt to call a nil value" did NOT
-- surface, it was quietly caught by pcall and just skipped the song
-- ("if not ok2 then continue end") — the song list stayed empty with
-- not a single visible error in Output. GetAsync/PostAsync honestly fail —
-- there are no real network requests out of the browser sandbox and
-- there won't be, nothing to lie about here.
local HttpServiceObj = setmetatable(
    {},
    {
        __index = {
            JSONEncode = function(self, v)
                return __json_encode(v)
            end,
            JSONDecode = function(self, s)
                return __json_decode(s)
            end,
            UrlEncode = function(self, s)
                return tostring(s)
            end,
            GetAsync = function(self, url)
                error('HttpService:GetAsync — there are no real network requests from the browser sandbox', 2)
            end,
            PostAsync = function(self, url)
                error('HttpService:PostAsync — there are no real network requests from the browser sandbox', 2)
            end,
        },
    }
)
-- TweenService:Create(...):Play() — TweenService used to be an empty
-- virtual service without a single method: "attempt to call a nil value
-- (method 'Create')" anywhere it is used (and it is used
-- massively — points in Main.lua, notifications in SettingsMenuScript, blur in
-- AgeWarningModule). The number-to-number per-frame movement itself is on the JS
-- side (see updateTweens/__tween_register), here is only the construction of
-- the Tween object with Play/Cancel/Pause and the Completed event.
local __nextTweenId = 1
local function __enumName(e)
    if type(e) == 'table' then
        return tostring(e.Name or e)
    end
    return tostring(e or '')
end
local function __ease(a, style, dir)
    return __ease_js(a, __enumName(style), __enumName(dir))
end
local __jointTweenOwner = {}
local TweenMT = {
    __index = {
        Play = function(self)
            local cls = __get_class(self.__ref)
            -- CFrameValue/Vector3Value/Color3Value keep Value in Lua (a JS tween doesn't move them): we interpolate here, step by step
            -- assigning Value — this triggers GetPropertyChangedSignal("Value")/Changed (DoorOpener: CFrameValue -> PivotTo).
            if
                (cls == 'CFrameValue' or cls == 'Vector3Value' or cls == 'Color3Value')
                and self.__props.Value ~= nil
            then
                local token = {}
                self.__running = token
                task.spawn(function()
                    local inst = __wrap(self.__ref)
                    local from, target = inst.Value, self.__props.Value
                    local dur, t0 = math.max(self.__time or 0, 0), os.clock()
                    while self.__running == token do
                        local a = dur > 0 and math.min((os.clock() - t0) / dur, 1) or 1
                        local e = __ease(a, self.__style, self.__dir)
                        local okv, val = pcall(function()
                            return from:Lerp(target, e)
                        end)
                        inst.Value = (okv and val) or (a >= 1 and target) or from
                        if a >= 1 then
                            break
                        end
                        task.wait()
                    end
                    if self.__running == token then
                        self.__running = nil
                        __fire_signal(self.__completedKey, 'Event')
                    end
                end)
                return
            end
            -- Motor6D/Weld: C0/C1 — CFrame properties of joints (a key press animation, door hinges on Motor6D…). A JS tween doesn't move such
            -- properties, so we interpolate here (CFrame:Lerp) and assign every step — the write goes to __joint_set.
            if
                (cls == 'Motor6D' or cls == 'Weld' or cls == 'ManualWeld' or cls == 'Motor')
                and (self.__props.C0 ~= nil or self.__props.C1 ~= nil)
            then
                local token = {}
                self.__running = token
                __jointTweenOwner[self.__ref] = token -- a new joint tween cancels the previous one (as in Roblox: release after press)
                task.spawn(function()
                    local inst = __wrap(self.__ref)
                    local froms = {}
                    for k, _ in pairs(self.__props) do
                        if k == 'C0' or k == 'C1' then
                            froms[k] = inst[k]
                        end
                    end
                    local dur, t0 = math.max(self.__time or 0, 0), os.clock()
                    while self.__running == token and __jointTweenOwner[self.__ref] == token do
                        local a = dur > 0 and math.min((os.clock() - t0) / dur, 1) or 1
                        local e = __ease(a, self.__style, self.__dir)
                        for k, from in pairs(froms) do
                            local okv, val = pcall(function()
                                return from:Lerp(self.__props[k], e)
                            end)
                            inst[k] = (okv and val) or self.__props[k]
                        end
                        if a >= 1 then
                            break
                        end
                        task.wait()
                    end
                    if self.__running == token then
                        self.__running = nil
                        __fire_signal(self.__completedKey, 'Event')
                    end
                end)
                return
            end
            for name, target in pairs(self.__props) do
                __tween_register(
                    self.__completedKey,
                    self.__ref,
                    name,
                    target,
                    self.__time,
                    __enumName(self.__style),
                    __enumName(self.__dir),
                    self.__delay or 0,
                    self.__repeat or 0,
                    self.__reverses and true or false
                )
            end
        end,
        Pause = function(self) end, -- no honest pause — the per-frame tween on the JS side runs by time, not by frames
        Cancel = function(self)
            self.__running = nil
            __tween_cancel(self.__completedKey)
        end, -- Lua tweens (Value/Motor6D) are stopped by the token, JS tweens — by __tween_cancel
    },
}
local TweenServiceObj = setmetatable({}, {
    __index = {
        Create = function(self, instance, tweenInfo, props)
            -- as in Roblox: nil instead of an instance is an error of the CALLING script (level 2 shows its line, not the prelude)
            if type(instance) ~= 'table' or rawget(instance, '__ref') == nil then
                error('TweenService:Create: the first argument must be an Instance, got ' .. typeof(instance), 2)
            end
            local id = __nextTweenId
            __nextTweenId = __nextTweenId + 1
            local completedKey = -500000 - id -- a separate range, doesn't intersect with ordinary refs (see __tween_register)
            return setmetatable({
                __ref = rawget(instance, '__ref'),
                __props = props,
                __time = (tweenInfo and tweenInfo.Time) or 1,
                __completedKey = completedKey,
                Completed = makeEvent(completedKey, 'Event'),
                __style = tweenInfo and tweenInfo.EasingStyle,
                __dir = tweenInfo and tweenInfo.EasingDirection,
                __delay = tweenInfo and tweenInfo.DelayTime,
                __repeat = tweenInfo and tweenInfo.RepeatCount,
                __reverses = tweenInfo and tweenInfo.Reverses,
            }, TweenMT)
        end,
    },
})
TweenInfo = {}
function TweenInfo.new(time, easingStyle, easingDirection, repeatCount, reverses, delayTime)
    return {
        Time = time or 1,
        EasingStyle = easingStyle,
        EasingDirection = easingDirection,
        RepeatCount = repeatCount or 0,
        Reverses = reverses or false,
        DelayTime = delayTime or 0,
    }
end
-- ============ COMPAT: attributes, tags, signals, GetPivot etc. ============
-- A pure-Lua simple signal (for events that don't exist on the JS side):
-- Connect/Wait/Fire. Wait polls the flag via wait().
local function newSignal()
    local handlers, fired, lastArgs = {}, 0, nil
    local sig = {}
    function sig.Connect(self, fn)
        local h = { fn = fn }
        handlers[#handlers + 1] = h
        return setmetatable(
            {},
            {
                __index = {
                    Disconnect = function()
                        h.dead = true
                    end,
                    disconnect = function()
                        h.dead = true
                    end,
                },
            }
        )
    end
    sig.connect = sig.Connect
    function sig.Once(self, fn)
        local conn
        conn = self:Connect(function(...)
            conn:Disconnect()
            fn(...)
        end)
        return conn
    end
    function sig.Wait(self)
        local start = fired
        while fired == start do
            wait(0.03)
        end
        return table.unpack(lastArgs or {})
    end
    sig.wait = sig.Wait
    function sig.__fire(...)
        fired = fired + 1
        lastArgs = { ... }
        for _, h in ipairs(handlers) do
            if not h.dead then
                local ok, err = pcall(h.fn, ...)
                if not ok then
                    warn('error in handler: ' .. tostring(err))
                end
            end
        end
    end
    return sig
end

-- Attributes and tags live on the JS side and are SHARED between the server and client
-- Lua VMs (previously they were local to each VM, and a LocalScript didn't see
-- SetAttribute from a Script).
local __tagAdded, __tagRemoved = {}, {}

local function refOf(inst)
    return type(inst) == 'table' and rawget(inst, '__ref') or nil
end

local function attrSignal(ref, name)
    return makeEvent(ref, '__attr_' .. tostring(name))
end

local function addTag(ref, tag)
    if __tag_add(ref, tag) and __tagAdded[tag] then
        __tagAdded[tag].__fire(wrap(ref))
    end
end
local function removeTag(ref, tag)
    if __tag_remove(ref, tag) and __tagRemoved[tag] then
        __tagRemoved[tag].__fire(wrap(ref))
    end
end

local CollectionServiceObj = setmetatable(
    {},
    {
        __index = {
            AddTag = function(self, inst, tag)
                addTag(refOf(inst), tag)
            end,
            RemoveTag = function(self, inst, tag)
                removeTag(refOf(inst), tag)
            end,
            HasTag = function(self, inst, tag)
                return __tag_has(refOf(inst), tag)
            end,
            GetTags = function(self, inst)
                return __tag_list(refOf(inst))
            end,
            GetTagged = function(self, tag)
                local out = {}
                for _, ref in ipairs(__tag_tagged(tag)) do
                    out[#out + 1] = wrap(ref)
                end
                return out
            end,
            GetInstanceAddedSignal = function(self, tag)
                if not __tagAdded[tag] then
                    __tagAdded[tag] = newSignal()
                end
                return __tagAdded[tag]
            end,
            GetInstanceRemovedSignal = function(self, tag)
                if not __tagRemoved[tag] then
                    __tagRemoved[tag] = newSignal()
                end
                return __tagRemoved[tag]
            end,
        },
    }
)

-- TeleportService: a teleport to ANOTHER place switches the editor to it: the game stops, the place is downloaded
-- from Roblox (a sign-in / key is needed, as with «Open from Roblox») and started again. If switching
-- is impossible (a switch is already in progress, a download error) — as before: warn and the TeleportInitFailed(player,
-- Enum.TeleportResult.Failure, message, placeId, options) signal, so lobby scripts don't fail on nil.
local TeleportServiceObj
do
    local initFailed = newSignal()
    local arrived = newSignal()
    local function failure()
        local ok, v = pcall(function()
            return Enum.TeleportResult.Failure
        end)
        return ok and v or 'Failure'
    end
    local function deny(placeId, players, options)
        local msg = 'Teleport is unavailable in the emulator (placeId ' .. tostring(placeId) .. ')'
        warn(msg)
        local list = players
        if type(list) ~= 'table' or list.ClassName ~= nil then
            list = { list }
        end
        if #list == 0 then
            list = { game:GetService('Players').LocalPlayer }
        end
        task.defer(function()
            for _, pl in ipairs(list) do
                initFailed.__fire(pl, failure(), msg, placeId, options)
            end
        end)
    end
    local function go(placeId, players, options)
        local pid = tonumber(placeId)
        if pid ~= nil and __teleport_place(pid) then
            print('Teleport: switching to place ' .. tostring(pid))
            return true
        end
        deny(placeId, players, options)
        return false
    end
    TeleportServiceObj = setmetatable(
        {},
        {
            __index = {
                TeleportInitFailed = initFailed,
                LocalPlayerArrivedFromTeleport = arrived,
                Teleport = function(self, placeId, player)
                    go(placeId, player)
                end,
                TeleportAsync = function(self, placeId, players, options)
                    go(placeId, players, options)
                    return { PrivateServerId = '', ReservedServerAccessCode = '', UserIds = {} }
                end,
                TeleportToPlaceInstance = function(self, placeId, instanceId, player)
                    go(placeId, player)
                end,
                TeleportToPrivateServer = function(self, placeId, code, players)
                    go(placeId, players)
                end,
                TeleportToSpawnByName = function(self, placeId, spawn, player)
                    go(placeId, player)
                end,
                TeleportPartyAsync = function(self, placeId, players, teleportData)
                    go(placeId, players)
                    return ''
                end,
                ReserveServer = function(self, placeId)
                    return 'emu-reserved-' .. tostring(placeId), 'emu-private-' .. tostring(placeId)
                end,
                GetLocalPlayerTeleportData = function(self)
                    return nil
                end,
                GetArrivingTeleportGui = function(self)
                    return nil
                end,
                SetTeleportGui = function(self, gui) end,
                GetTeleportSetting = function(self, name)
                    return nil
                end,
                SetTeleportSetting = function(self, name, value) end,
            },
        }
    )
end

local function isDescendantOf(ref, ancestor)
    local anc = refOf(ancestor)
    local cur, depth = __get_parent(ref), 0
    while cur ~= nil and cur ~= -1 and depth < 200 do
        if anc ~= nil and cur == anc then
            return true
        end
        cur = __get_parent(cur)
        depth = depth + 1
    end
    if ancestor == game then
        return depth > 0 or __get_parent(ref) ~= -1
    end
    return false
end
