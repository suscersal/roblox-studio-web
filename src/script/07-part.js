
__humanoid_states = {} -- ref -> { current = state, enabled = {state=bool} } (Humanoid:SetStateEnabled/ChangeState)
local COMPAT = {
    -- ParticleEmitter:Emit(n) — emits n particles at once (see the PARTICLES block in script.js)
    Emit = function(t, ref)
        return function(self, count)
            __pe_flush(ref)
            __particle_emit(ref, tonumber(count) or 1)
        end
    end,
    -- Debris:AddItem(item, lifetime) — destroy item after lifetime seconds (10 by default)
    AddItem = function(t, ref)
        return function(self, item, lifetime)
            if item == nil then
                return
            end
            task.delay(tonumber(lifetime) or 10, function()
                if item.Parent ~= nil then
                    item:Destroy()
                end
            end)
        end
    end,
    SetAttribute = function(t, ref)
        return function(self, name, value)
            __attr_set(ref, name, value)
        end
    end,
    GetAttribute = function(t, ref)
        return function(self, name)
            return __attr_get(ref, name)
        end
    end,
    GetAttributes = function(t, ref)
        return function(self)
            return __attr_all(ref)
        end
    end,
    GetAttributeChangedSignal = function(t, ref)
        return function(self, name)
            return attrSignal(ref, name)
        end
    end,
    AddTag = function(t, ref)
        return function(self, tag)
            addTag(ref, tag)
        end
    end,
    RemoveTag = function(t, ref)
        return function(self, tag)
            removeTag(ref, tag)
        end
    end,
    HasTag = function(t, ref)
        return function(self, tag)
            return __tag_has(ref, tag)
        end
    end,
    GetTags = function(t, ref)
        return function(self)
            return __tag_list(ref)
        end
    end,
    IsDescendantOf = function(t, ref)
        return function(self, ancestor)
            return isDescendantOf(ref, ancestor)
        end
    end,
    IsAncestorOf = function(t, ref)
        return function(self, descendant)
            return isDescendantOf(refOf(descendant), t)
        end
    end,
    GetPivot = function(t, ref)
        return function(self)
            return CFrame.new(__get_pivot(ref))
        end
    end,
    PivotTo = function(t, ref)
        return function(self, cf)
            cf = __toCFrame(cf)
            -- If the bridge (JS) fails — Output will show the real cause, not a bare stack.
            local ok, err = pcall(__set_pivot, ref, cf:GetComponents())
            if not ok then
                error(
                    'PivotTo failed: '
                        .. tostring(err)
                        .. ' [ref='
                        .. tostring(ref)
                        .. ', class='
                        .. tostring(__get_class(ref))
                        .. ']',
                    2
                )
            end
        end
    end,
    MoveDirection = function(t, ref)
        return Vector3.new(__get_move_dir())
    end,
    AssemblyLinearVelocity = function(t, ref)
        return Vector3.new(__get_velocity(ref, 0))
    end,
    Velocity = function(t, ref)
        return Vector3.new(__get_velocity(ref, 0))
    end,
    AssemblyAngularVelocity = function(t, ref)
        return Vector3.new(__get_velocity(ref, 1))
    end,
    RotVelocity = function(t, ref)
        return Vector3.new(__get_velocity(ref, 1))
    end,
    GetServerTimeNow = function(t, ref)
        return function(self)
            return os.time()
        end
    end,
    GetPlayers = function(t, ref)
        return function(self)
            if __get_class(ref) ~= 'Players' then
                return nil
            end
            local out = {}
            for _, c in ipairs(t:GetChildren()) do
                if c.ClassName == 'Player' then
                    out[#out + 1] = c
                end
            end
            return out
        end
    end,
    -- Players:GetUserThumbnailAsync(userId, type, size) -> content, isReady
    GetUserThumbnailAsync = function(t, ref)
        if __get_class(ref) ~= 'Players' then
            return nil
        end
        return function(self, userId, thumbType, thumbSize)
            local kind = thumbType and thumbType.Name or 'HeadShot'
            local name = ({ HeadShot = 'AvatarHeadShot', AvatarBust = 'AvatarBust', AvatarThumbnail = 'Avatar' })[kind]
                or 'AvatarHeadShot'
            local px = tonumber(string.match(thumbSize and thumbSize.Name or '', '%d+')) or 420
            return string.format('rbxthumb://type=%s&id=%.0f&w=%d&h=%d', name, tonumber(userId) or 0, px, px), true
        end
    end,
    -- Players:GetPlayerFromCharacter(model) -> the Player whose Character == model (otherwise nil)
    GetPlayerFromCharacter = function(t, ref)
        return function(self, char)
            if char == nil then
                return nil
            end
            for _, c in ipairs(t:GetChildren()) do
                if c.ClassName == 'Player' and c.Character == char then
                    return c
                end
            end
            return nil
        end
    end,
    -- Players:GetPlayerByUserId(id) -> the Player with this UserId (otherwise nil)
    GetPlayerByUserId = function(t, ref)
        return function(self, uid)
            if uid == nil then
                return nil
            end
            for _, c in ipairs(t:GetChildren()) do
                if c.ClassName == 'Player' and c.UserId == uid then
                    return c
                end
            end
            return nil
        end
    end,
    -- Humanoid signals (Running/Jumping/... fire in the real engine on state change)
    Running = function(t, ref)
        return makeEvent(ref, 'Running')
    end,
    Jumping = function(t, ref)
        return makeEvent(ref, 'Jumping')
    end,
    Climbing = function(t, ref)
        return makeEvent(ref, 'Climbing')
    end,
    GettingUp = function(t, ref)
        return makeEvent(ref, 'GettingUp')
    end,
    FreeFalling = function(t, ref)
        return makeEvent(ref, 'FreeFalling')
    end,
    FallingDown = function(t, ref)
        return makeEvent(ref, 'FallingDown')
    end,
    Seated = function(t, ref)
        return makeEvent(ref, 'Seated')
    end,
    PlatformStanding = function(t, ref)
        return makeEvent(ref, 'PlatformStanding')
    end,
    Swimming = function(t, ref)
        return makeEvent(ref, 'Swimming')
    end,
    StateChanged = function(t, ref)
        return makeEvent(ref, 'StateChanged')
    end,
    HealthChanged = function(t, ref)
        return makeEvent(ref, 'HealthChanged')
    end,
    -- Model:GetBoundingBox() -> the center CFrame, the Vector3 size (world axes, as for a model without a PrimaryPart);
    -- for a part — its CFrame and Size.
    GetBoundingBox = function(t, ref)
        return function(self)
            local cx, cy, cz, sx, sy, sz, r00, r01, r02, r10, r11, r12, r20, r21, r22 = __get_bbox(ref)
            return CFrame.new(cx, cy, cz, r00, r01, r02, r10, r11, r12, r20, r21, r22), Vector3.new(sx, sy, sz)
        end
    end,
    GetExtentsSize = function(t, ref)
        return function(self)
            local _, _, _, sx, sy, sz = __get_bbox(ref)
            return Vector3.new(sx, sy, sz)
        end
    end,
    -- Humanoid states: the emulator has no state machine, but scripts call these methods (the Stand knockdown: SetStateEnabled(GettingUp,false)
    -- + ChangeState(FallingDown), ...). Without them the call failed on «attempt to call a nil value» and broke the whole handler.
    SetStateEnabled = function(t, ref)
        return function(self, state, enabled)
            __humanoid_states[ref] = __humanoid_states[ref] or { enabled = {} }
            __humanoid_states[ref].enabled[tostring(state)] = enabled
        end
    end,
    GetStateEnabled = function(t, ref)
        return function(self, state)
            local st = __humanoid_states[ref]
            if st and st.enabled[tostring(state)] ~= nil then
                return st.enabled[tostring(state)]
            end
            return true
        end
    end,
    ChangeState = function(t, ref)
        return function(self, state)
            local st = __humanoid_states[ref] or { enabled = {} }
            __humanoid_states[ref] = st
            local old = st.current
            st.current = state
            if old ~= state then
                pcall(__fire_signal, ref, 'StateChanged', old or state, state)
            end
        end
    end,
    GetState = function(t, ref)
        return function(self)
            local st = __humanoid_states[ref]
            if st and st.current ~= nil then
                return st.current
            end
            local ok, v = pcall(function()
                return Enum.HumanoidStateType.Running
            end)
            return ok and v or 'Running'
        end
    end,
    -- Network ownership: everything is «server» in the emulator, so these are harmless stubs
    SetNetworkOwner = function(t, ref)
        return function(self, plr) end
    end,
    SetNetworkOwnershipAuto = function(t, ref)
        return function(self) end
    end,
    GetNetworkOwner = function(t, ref)
        return function(self)
            return nil
        end
    end,
    CanSetNetworkOwnership = function(t, ref)
        return function(self)
            return true, nil
        end
    end,
    -- NPC Humanoid:MoveTo(point): the character walks toward the point at WalkSpeed (see updateNpcMoves on the JS side),
    -- MoveToFinished(reached) fires on arrival, or with false after 8 s (as in Roblox)
    MoveTo = function(t, ref)
        return function(self, pos, part)
            if typeof(pos) == 'Instance' then
                pos = pos.Position
            end
            __npc_move_to(ref, pos.X, pos.Y, pos.Z)
        end
    end,
    MoveToFinished = function(t, ref)
        return makeEvent(ref, 'MoveToFinished')
    end,
    CancelMoveTo = function(t, ref)
        return function(self)
            __npc_move_to(ref, nil, nil, nil)
        end
    end,
    TakeDamage = function(t, ref)
        return function(self, amount)
            local ok, hp = pcall(__get_prop, ref, 'Health')
            if ok and type(hp) == 'number' then
                __set_prop(ref, 'Health', hp - amount)
            end
        end
    end,
    -- ProximityPrompt and lifecycle signals: Triggered really
    -- fires from the JS side (see updateProximityPrompts), the rest are
    -- real RBXScriptSignals without firing.
    Triggered = function(t, ref)
        return makeEvent(ref, 'Triggered')
    end,
    TriggerEnded = function(t, ref)
        return makeEvent(ref, 'TriggerEnded')
    end,
    PromptTriggered = function(t, ref)
        return makeEvent(ref, 'PromptTriggered')
    end,
    PromptTriggerEnded = function(t, ref)
        return makeEvent(ref, 'PromptTriggerEnded')
    end,
    -- prompt:InputHoldBegin()/InputHoldEnd() — a programmatic «press» (a custom UI calls them itself)
    InputHoldBegin = function(t, ref)
        return function(self)
            __prompt_input(ref, true)
        end
    end,
    InputHoldEnd = function(t, ref)
        return function(self)
            __prompt_input(ref, false)
        end
    end,
    PromptShown = function(t, ref)
        return makeEvent(ref, 'PromptShown')
    end,
    PromptHidden = function(t, ref)
        return makeEvent(ref, 'PromptHidden')
    end,
    PromptButtonHoldBegan = function(t, ref)
        return makeEvent(ref, 'PromptButtonHoldBegan')
    end,
    PromptButtonHoldEnded = function(t, ref)
        return makeEvent(ref, 'PromptButtonHoldEnded')
    end,
    AncestryChanged = function(t, ref)
        return makeEvent(ref, 'AncestryChanged')
    end,
    Destroying = function(t, ref)
        return makeEvent(ref, 'Destroying')
    end,
}
-- Accepts a CFrame object OR a «bare» table with X/Y/Z (and R00..R22) —
-- for example, the Value of a CFrameValue from an .rbxm may come without a metatable.
function __toCFrame(v)
    if type(v) ~= 'table' then
        error('PivotTo/CFrame expects a CFrame, got ' .. type(v), 3)
    end
    if v.GetComponents ~= nil then
        return v
    end
    local p = rawget(v, 'Position') or v
    local x, y, z =
        rawget(v, 'X') or rawget(p, 'X') or 0,
        rawget(v, 'Y') or rawget(p, 'Y') or 0,
        rawget(v, 'Z') or rawget(p, 'Z') or 0
    if rawget(v, 'R00') ~= nil then
        return CFrame.new(x, y, z, v.R00, v.R01, v.R02, v.R10, v.R11, v.R12, v.R20, v.R21, v.R22)
    end
    return CFrame.new(x, y, z)
end
local __tblVals = {} -- Value properties that hold tables (CFrameValue/Vector3Value/ObjectValue)
-- Initial Values from the file (Vector3Value/CFrameValue/Color3Value/ObjectValue) — called from JS after the prelude
function __init_value(ref, kind, a, b, c, ...)
    if kind == 'v3' then
        __tblVals[ref] = Vector3.new(a, b, c)
    elseif kind == 'cf' then
        __tblVals[ref] = CFrame.new(a, b, c, ...)
    elseif kind == 'c3' then
        __tblVals[ref] = Color3.new(a, b, c)
    elseif kind == 'ref' then
        __tblVals[ref] = __wrap(a)
    end
end
-- Typed properties of objects FROM THE FILE (Color3/Vector3: Atmosphere.Color, ColorCorrection.TintColor, ...).
-- A global table, not local: the prelude chunk has almost used up the limit of 200 local variables.
__tblProps = {}
function __init_prop(ref, name, kind, a, b, c)
    local t = __tblProps[ref]
    if not t then
        t = {}
        __tblProps[ref] = t
    end
    if kind == 'v3' then
        t[name] = Vector3.new(a, b, c)
    elseif kind == 'c3' then
        t[name] = Color3.new(a, b, c)
    end
end
local COMPAT_PROPS = {
    AssemblyLinearVelocity = true,
    Velocity = true,
    AssemblyAngularVelocity = true,
    RotVelocity = true,
}
do
    local PURE_METHODS = {
        IsA = true,
        isA = true,
        FindFirstChild = true,
        findFirstChild = true,
        FindFirstChildOfClass = true,
        FindFirstChildWhichIsA = true,
        GetChildren = true,
        getChildren = true,
        GetDescendants = true,
        getDescendants = true,
    }
    local baseIndex = InstanceMT.__index
    InstanceMT.__index = function(t, k)
        local ref = rawget(t, '__ref')
        -- ContextActionService: BindAction & co. Without it the hotbar (SETTINGS:500) failed with «attempt to call a nil value (method 'BindAction')».
        -- Actions are called by keys from UserInputService.InputBegan/InputEnded (Begin/End); touch buttons aren't drawn.
        if __get_class(ref) == 'ContextActionService' then
            local f = __CAS_METHODS[k]
            if f then
                return f
            end
        end
        -- PlayerGui:GetGuiObjectsAtPosition(x, y) — GuiObjects under the point (top to bottom), by the real DOM
        if k == 'GetGuiObjectsAtPosition' and __get_class(ref) == 'PlayerGui' then
            return function(self, x, y)
                local t = {}
                for id in string.gmatch(__gui_at_pos(x or 0, y or 0), '[^,]+') do
                    t[#t + 1] = wrap(tonumber(id))
                end
                return t
            end
        end
        if k == 'EquipTool' and __get_class(ref) == 'Humanoid' then
            return function(self, tool)
                local ch = self.Parent
                local pl = game:GetService('Players').LocalPlayer
                if not (ch and tool) then
                    return
                end
                for _, c in ipairs(ch:GetChildren()) do
                    if c ~= tool and c:IsA('Tool') then
                        c.Parent = pl.Backpack
                    end
                end
                tool.Parent = ch
            end
        end
        if k == 'UnequipTools' and __get_class(ref) == 'Humanoid' then
            return function(self)
                local ch = self.Parent
                local pl = game:GetService('Players').LocalPlayer
                if not ch then
                    return
                end
                for _, c in ipairs(ch:GetChildren()) do
                    if c:IsA('Tool') then
                        c.Parent = pl.Backpack
                    end
                end
            end
        end
        if k == 'GetFocusedTextBox' and __get_class(ref) == 'UserInputService' then
            -- the TextBox that has the keyboard focus now (nil — none): input handlers (the admin panel's P key) must not react while typing
            return function(self)
                local r = __focused_textbox()
                if r ~= nil and r >= 0 then
                    return wrap(r)
                end
                return nil
            end
        end
        if k == 'IsKeyDown' and __get_class(ref) == 'UserInputService' then
            return function(self, kc)
                return kc ~= nil and __is_key_down(kc.Name)
            end
        end
        if k == 'GetKeysPressed' and __get_class(ref) == 'UserInputService' then
            return function(self)
                local out = {}
                for name in string.gmatch(__keys_down(), '[^,]+') do
                    out[#out + 1] = {
                        KeyCode = Enum.KeyCode[name],
                        UserInputType = Enum.UserInputType.Keyboard,
                        UserInputState = Enum.UserInputState.Begin,
                    }
                end
                return out
            end
        end
        -- UserInputService:GetStringForKeyCode(Enum.KeyCode.E) -> "E" (the client's layout is unknown — we return the key name)
        if k == 'GetStringForKeyCode' and __get_class(ref) == 'UserInputService' then
            return function(self, kc)
                if kc == nil then
                    return ''
                end
                local nm = kc.Name
                if #nm == 1 then
                    return nm
                end
                return ({
                    Zero = '0',
                    One = '1',
                    Two = '2',
                    Three = '3',
                    Four = '4',
                    Five = '5',
                    Six = '6',
                    Seven = '7',
                    Eight = '8',
                    Nine = '9',
                })[nm] or ''
            end
        end
        -- ProximityPrompt.KeyboardKeyCode / GamepadKeyCode — an EnumItem (Enum.KeyCode.E), not a bare number from the file
        if (k == 'KeyboardKeyCode' or k == 'GamepadKeyCode') and __get_class(ref) == 'ProximityPrompt' then
            local ok, n = pcall(__get_prop, ref, k)
            if not ok or n == nil then
                n = (k == 'KeyboardKeyCode') and 101 or 1000
            end -- Roblox defaults: E / ButtonX
            if type(n) == 'string' then
                return Enum.KeyCode[n]
            end
            if type(n) == 'number' then
                local nm
                if n >= 97 and n <= 122 then
                    nm = string.upper(string.char(n))
                elseif n >= 65 and n <= 90 then
                    nm = string.char(n)
                else
                    nm = ({
                        [32] = 'Space',
                        [13] = 'Return',
                        [9] = 'Tab',
                        [1000] = 'ButtonX',
                        [1001] = 'ButtonY',
                        [1002] = 'ButtonA',
                        [1003] = 'ButtonB',
                    })[n] or 'Unknown'
                end
                return Enum.KeyCode[nm]
            end
        end
        -- ProximityPrompt.Style — an EnumItem (Enum.ProximityPromptStyle.Custom), not a number/string from the prompt registry
        if k == 'Style' and __get_class(ref) == 'ProximityPrompt' then
            local ok, v = pcall(__get_prop, ref, k)
            if ok and type(v) == 'number' then
                v = (v == 1) and 'Custom' or 'Default'
            end
            if not ok or type(v) ~= 'string' or v == '' then
                v = 'Default'
            end
            return Enum.ProximityPromptStyle[v] or Enum.ProximityPromptStyle.Default
        end
        -- UserInputService:GetLastInputType() — InputCategorizer (Blaster) asks for the last input type at start
        if k == 'GetLastInputType' and __get_class(ref) == 'UserInputService' then
            return function(self)
                if __is_touch() then
                    return Enum.UserInputType.Touch
                end
                return Enum.UserInputType.Keyboard
            end
        end
        if
            (k == 'TouchEnabled' or k == 'KeyboardEnabled' or k == 'MouseEnabled' or k == 'GamepadEnabled')
            and __get_class(ref) == 'UserInputService'
        then
            local touch = __is_touch()
            if k == 'TouchEnabled' then
                return touch
            end
            if k == 'GamepadEnabled' then
                return false
            end
            return not touch -- Keyboard/Mouse: only when there is no touch screen
        end
        do
            local tpp = __tblProps[ref]
            if tpp then
                local pv = tpp[k]
                if pv ~= nil then
                    return pv
                end
            end
        end
        if k == 'Value' then
            local v = __tblVals[ref]
            if v ~= nil then
                return v
            end
        elseif (k == 'Rotation' or k == 'Orientation') and not __is_gui_ref(ref) then
            local cf = CFrame.new(__get_cframe(ref))
            local rx, ry, rz = cf:ToOrientation()
            return Vector3.new(math.deg(rx), math.deg(ry), math.deg(rz))
        end
        if k == 'C0' or k == 'C1' then
            local jc = __get_class(ref)
            if jc == 'Motor6D' or jc == 'Weld' or jc == 'ManualWeld' or jc == 'Motor' then
                return CFrame.new(__joint_get(ref, k))
            end
        end
        if k == 'SeatPart' or k == 'Occupant' then
            local sr = __refprop_get(ref, k)
            if sr == nil or sr == -1 then
                return nil
            end
            return __wrap(sr)
        end
        if
            k == 'Part0'
            or k == 'Part1'
            or k == 'Attachment0'
            or k == 'Attachment1'
            or k == 'PrimaryPart'
            or k == 'SourceInstance'
            or k == 'TargetInstance'
            or k == 'PositionInstance'
        then
            local rr = __refprop_get(ref, k)
            if rr ~= nil then
                if rr == -1 then
                    return nil
                end -- -1 = nil; clones' refs are negative too (virtual)
                return wrap(rr)
            end
        end
        if
            (k == 'Position' or k == 'CFrame' or k == 'WorldPosition' or k == 'WorldCFrame')
            and __get_class(ref) == 'Attachment'
        then
            local x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22 = __att_get(ref)
            if x then
                if k == 'Position' then
                    return Vector3.new(x, y, z)
                end
                local cf = CFrame.new(x, y, z, r00, r01, r02, r10, r11, r12, r20, r21, r22)
                if k == 'CFrame' then
                    return cf
                end
                local par = t.Parent
                local pcf = par and par.CFrame
                if pcf then
                    local w = pcf * cf
                    if k == 'WorldCFrame' then
                        return w
                    end
                    return w.Position
                end
                return nil
            end
        end
        if k == 'Color' and not __is_gui_ref(ref) then
            local r, g, b = __get_color(ref)
            if r then
                return Color3.new(r, g, b)
            end
        end
        if k == 'BrickColor' and not __is_gui_ref(ref) then
            local r, g, b = __get_color(ref)
            if r then
                return BrickColor.new(Color3.new(r, g, b))
            end
        end
        local h = COMPAT[k]
        if h then
            if COMPAT_PROPS[k] then
                return h(t, ref)
            end
            return h(t, ref)
        end
        local r = baseIndex(t, k)
        -- Methods that return a closure depending ONLY on ref are cached right in the wrapper: otherwise every
        -- d:IsA(...) / part:FindFirstChild(...) goes through hundreds of comparisons in __index again (in loops over
        -- GetDescendants() this is the main cause of FPS drops).
        if PURE_METHODS[k] and type(r) == 'function' then
            rawset(t, k, r)
        end
        return r
    end
    local baseNew = InstanceMT.__newindex
    InstanceMT.__newindex = function(t, k, v)
        local ref = rawget(t, '__ref')
        if __PE_PROPS[k] and __get_class(ref) == 'ParticleEmitter' then
            __pe_note(ref, k, v)
        end -- a script-made emitter: see __pe_note
        if
            (k == 'Part0' or k == 'Part1' or k == 'Attachment0' or k == 'Attachment1')
            and (v == nil or (type(v) == 'table' and rawget(v, '__ref') ~= nil))
        then
            local cls0 = __get_class(ref)
            if
                cls0 == 'RigidConstraint'
                or cls0 == 'WeldConstraint'
                or cls0 == 'Weld'
                or cls0 == 'ManualWeld'
                or cls0 == 'Motor6D'
                or cls0 == 'Motor'
                or cls0 == 'BallSocketConstraint'
                or cls0 == 'NoCollisionConstraint'
                or cls0 == 'AnimationConstraint'
                or cls0 == 'Beam'
                or cls0 == 'HingeConstraint'
                or cls0 == 'PrismaticConstraint'
            then
                __refprop_set(ref, k, v == nil and -1 or rawget(v, '__ref'))
                return
            end
        end
        if
            (k == 'SourceInstance' or k == 'TargetInstance' or k == 'PositionInstance')
            and (v == nil or (type(v) == 'table' and rawget(v, '__ref') ~= nil))
        then
            __refprop_set(ref, k, v == nil and -1 or rawget(v, '__ref'))
            return
        end
        if k == 'PrimaryPart' and (v == nil or (type(v) == 'table' and rawget(v, '__ref') ~= nil)) then
            __refprop_set(ref, k, v == nil and -1 or rawget(v, '__ref'))
            return
        end
        if type(v) == 'table' then
            local tpp = __tblProps[ref]
            if tpp and tpp[k] ~= nil then
                tpp[k] = v
                return
            end
            if (k == 'C0' or k == 'C1') and rawget(v, 'R00') ~= nil then
                local jc = __get_class(ref)
                if jc == 'Motor6D' or jc == 'Weld' or jc == 'ManualWeld' or jc == 'Motor' then
                    __joint_set(ref, k, v:GetComponents())
                    return
                end
            end
            if k == 'Position' and rawget(v, 'X') ~= nil and __get_class(ref) == 'Attachment' then
                __att_set(ref, v.X, v.Y, v.Z)
                return
            elseif k == 'CFrame' and rawget(v, 'R00') ~= nil and __get_class(ref) == 'Attachment' then
                __att_set_cf(ref, v:GetComponents())
                return
            end
            if
                k == 'Size'
                and type(rawget(v, 'X')) == 'number'
                and type(rawget(v, 'Z')) == 'number'
                and not __is_gui_ref(ref)
            then
                __set_size(ref, v.X, v.Y, v.Z)
                return
            elseif k == 'BrickColor' and rawget(v, 'Number') ~= nil and rawget(v, 'Color') ~= nil then
                return baseNew(t, 'Color', v.Color)
            elseif k == 'Value' then
                __tblVals[ref] = v
                -- GetPropertyChangedSignal("Value") / Changed: without this CFrameValue+PivotTo (doors, elevators) didn't move the model
                __fire_signal(ref, '__prop_Value')
                __fire_signal(ref, 'Changed')
                return
            elseif k == 'WorldPivot' and rawget(v, 'R00') ~= nil then
                __set_world_pivot(ref, v:GetComponents())
                return
            elseif k == 'CFrame' and rawget(v, 'R00') ~= nil then
                __set_cframe(ref, v:GetComponents())
                return
            -- Rotation/Orientation as a Vector3 (BasePart). The same names on other classes carry other types:
            -- ParticleEmitter.Rotation is a NumberRange (table without X) or a number — math.rad(nil) used to kill the script
            -- (TVFogEffect: emitter.Rotation = NumberRange.new(0, 360)); those fall through to the plain property store.
            elseif
                (k == 'Rotation' or k == 'Orientation')
                and not __is_gui_ref(ref)
                and type(v) == 'table'
                and rawget(v, 'X') ~= nil
                and rawget(v, 'R00') == nil
            then
                local x, y, z = __get_position(ref)
                local cf = CFrame.new(x, y, z) * CFrame.fromOrientation(math.rad(v.X), math.rad(v.Y), math.rad(v.Z))
                __set_cframe(ref, cf:GetComponents())
                return
            elseif k == 'AssemblyLinearVelocity' or k == 'Velocity' then
                __set_velocity(ref, 0, v.X, v.Y, v.Z)
                return
            elseif k == 'AssemblyAngularVelocity' or k == 'RotVelocity' then
                __set_velocity(ref, 1, v.X, v.Y, v.Z)
                return
            end
        end
        return baseNew(t, k, v)
    end
end

-- PathfindingService. There is no navigation mesh, so the path is searched by A* on a grid built from the colliding static
-- parts (__find_path, see rswGridPath): detours around walls work (the library maze!), the agent radius/height are respected.
-- Not modelled: jumps/ladders (PathWaypointAction.Jump), PathfindingModifier/Link costs, WaypointSpacing = inf. An unobstructed
-- straight line is still taken as is (a fast path, and identical to Roblox for open ground).
do
    local function newPath(params)
        local path = { Status = Enum.PathStatus.NoPath, __params = type(params) == 'table' and params or {}, __wp = {} }
        path.Blocked = newSignal()
        path.Unblocked = newSignal()
        function path.ComputeAsync(self, start, finish)
            self.__wp = {}
            if type(start) ~= 'table' or type(finish) ~= 'table' or start.X == nil or finish.X == nil then
                self.Status = Enum.PathStatus.NoPath
                return
            end
            local radius = tonumber(self.__params.AgentRadius) or 2
            local height = tonumber(self.__params.AgentHeight) or 5
            local spacing = tonumber(self.__params.WaypointSpacing) or 4
            if spacing <= 0 then
                spacing = 4
            end
            local dx, dy, dz = finish.X - start.X, finish.Y - start.Y, finish.Z - start.Z
            local len = math.sqrt(dx * dx + dy * dy + dz * dz)
            local blocked = false
            if len > radius * 2 + 0.01 then
                local ux, uy, uz = dx / len, dy / len, dz / len
                local seg = len - radius * 2
                for _, up in ipairs({ 1, math.max(height - 1, 1) }) do
                    local origin = Vector3.new(start.X + ux * radius, start.Y + uy * radius + up, start.Z + uz * radius)
                    local ok, hit = pcall(function()
                        return workspace:Raycast(origin, Vector3.new(ux * seg, uy * seg, uz * seg))
                    end)
                    if ok and hit ~= nil then
                        blocked = true
                        break
                    end
                end
            end
            -- polyline of corner points {x, z}: a straight line when free, otherwise the A* result
            local pts
            if not blocked then
                pts = { start.X, start.Z, finish.X, finish.Z }
            else
                local ok, flat =
                    pcall(__find_path, start.X, start.Y, start.Z, finish.X, finish.Y, finish.Z, radius, height)
                if ok and type(flat) == 'table' and #flat >= 4 then
                    pts = flat
                end
            end
            if not pts then
                self.Status = Enum.PathStatus.NoPath
                return
            end
            -- subdivide every leg by WaypointSpacing; Y is interpolated start -> finish by the distance walked
            local total = 0
            for i = 3, #pts, 2 do
                total = total + math.sqrt((pts[i] - pts[i - 2]) ^ 2 + (pts[i + 1] - pts[i - 1]) ^ 2)
            end
            local function yAt(walked)
                return start.Y + dy * (total > 0 and walked / total or 1)
            end
            local wps = {
                { Position = Vector3.new(start.X, start.Y, start.Z), Action = Enum.PathWaypointAction.Walk, Label = '' },
            }
            local walked = 0
            for i = 3, #pts, 2 do
                local ax, az, bx, bz = pts[i - 2], pts[i - 1], pts[i], pts[i + 1]
                local leg = math.sqrt((bx - ax) ^ 2 + (bz - az) ^ 2)
                local n = math.floor(leg / spacing)
                for k = 1, n do
                    local d = k * spacing
                    if leg - d > 0.01 then
                        wps[#wps + 1] = {
                            Position = Vector3.new(ax + (bx - ax) * d / leg, yAt(walked + d), az + (bz - az) * d / leg),
                            Action = Enum.PathWaypointAction.Walk,
                            Label = '',
                        }
                    end
                end
                walked = walked + leg
                local last = (i + 1 >= #pts)
                wps[#wps + 1] = {
                    Position = Vector3.new(bx, last and finish.Y or yAt(walked), bz),
                    Action = Enum.PathWaypointAction.Walk,
                    Label = '',
                }
            end
            self.__wp = wps
            self.Status = Enum.PathStatus.Success
        end
        function path.GetWaypoints(self)
            local out = {}
            for i, w in ipairs(self.__wp) do
                out[i] = w
            end
            return out
        end
        function path.CheckOcclusionAsync(self, startIndex)
            return -1
        end
        return path
    end
    -- global (not a top-level local): the prelude chunk is close to Lua's limit of 200 locals per function
    __PathfindingServiceObj = setmetatable({}, {
        __index = {
            CreatePath = function(self, params)
                return newPath(params)
            end,
            -- legacy API: FindPathAsync(start, finish) = CreatePath() + ComputeAsync()
            FindPathAsync = function(self, start, finish)
                local path = newPath(nil)
                path:ComputeAsync(start, finish)
                return path
            end,
            ClassName = 'PathfindingService',
            Name = 'PathfindingService',
        },
    })
end

local function getService(name)
    if serviceCache[name] then
        return serviceCache[name]
    end
    if name == 'DataStoreService' then
        serviceCache[name] = DataStoreServiceObj
        return DataStoreServiceObj
    end
    if name == 'ContentProvider' then
        serviceCache[name] = ContentProviderObj
        return ContentProviderObj
    end
    if name == 'HttpService' then
        serviceCache[name] = HttpServiceObj
        return HttpServiceObj
    end
    if name == 'TweenService' then
        serviceCache[name] = TweenServiceObj
        return TweenServiceObj
    end
    if name == 'CollectionService' then
        serviceCache[name] = CollectionServiceObj
        return CollectionServiceObj
    end
    if name == 'TeleportService' then
        serviceCache[name] = TeleportServiceObj
        return TeleportServiceObj
    end
    if name == 'PathfindingService' then
        serviceCache[name] = __PathfindingServiceObj
        return __PathfindingServiceObj
    end
    local ref = __find_service(name)
    if ref == -1 then
        ref = __instance_new(name)
    end
    local inst = wrap(ref)
    serviceCache[name] = inst
    return inst
end
game = setmetatable({}, {
    __index = function(t, k)
        if k == 'GetService' or k == 'getService' or k == 'service' then
            return function(self, name)
                return getService(name)
            end
        end
        if k == 'Name' then
            return 'game'
        end
        if k == 'ClassName' or k == 'className' then
            return 'DataModel'
        end
        -- Game identifiers: any unknown name used to go to getService(k), so game.PlaceId/CreatorId ended up as
        -- "virtual services" (printed as the string 'PlaceId'), and comparisons like game.CreatorId == player.UserId broke.
        if k == 'PlaceId' then
            return __PLACE_ID or 0
        end
        if k == 'GameId' then
            return __GAME_ID or 0
        end
        if k == 'CreatorId' then
            return __CREATOR_ID or 0
        end
        if k == 'JobId' then
            return ''
        end
        if k == 'PlaceVersion' then
            return 0
        end
        if k == 'CreatorType' then
            local okE, e = pcall(function()
                return Enum.CreatorType.User
            end)
            return okE and e or 'User'
        end
        -- game:BindToClose(fn): in Roblox the callbacks run when the server shuts down. It used to fall through to
        -- getService("BindToClose") — a TABLE, hence "attempt to call a table value (method 'BindToClose')" and the
        -- script (PlayerStatsServer) died. The emulator keeps no shutdown phase: accept the callback, do nothing.
        if k == 'BindToClose' then
            return function(self, fn) end
        end
        -- game itself — like an ordinary Instance with child services
        -- (Workspace/Players/...), only these children don't lie in
        -- luaChildrenByRef (its parent is -1, it doesn't get there — see
        -- __root_count/__root_at), they are gathered separately. None of this
        -- existed before: game:GetDescendants() went into the general "else"
        -- (getService("GetDescendants")) and created a virtual instance with
        -- such a name — the fact that it is a TABLE and not a function is what gave
        -- "attempt to call a table value".
        if k == 'GetChildren' or k == 'getChildren' then
            return function(self)
                local n = __root_count()
                local out = {}
                for i = 1, n do
                    out[i] = wrap(__root_at(i - 1))
                end
                return out
            end
        end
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
                local n = __root_count()
                for i = 1, n do
                    local r = __root_at(i - 1)
                    out[#out + 1] = wrap(r)
                    walk(r)
                end
                return out
            end
        end
        if k == 'FindFirstChild' or k == 'findFirstChild' or k == 'WaitForChild' or k == 'waitForChild' then
            return function(self, name)
                return getService(name)
            end -- game's top-level "children" are the services
        end
        if k == 'IsA' or k == 'isA' then
            return function(self, cls)
                return cls == 'DataModel' or cls == 'Instance'
            end
        end
        return getService(k)
    end,
})

-- require(moduleScriptInstance) — the standard require() from the Lua libraries
-- (luaL_openlibs) expects a STRING (a module name on disk) and fails with "bad argument
-- #1 to 'require' (string expected, got table)" on real Roblox code
-- like require(ReplicatedStorage.Modules.Foo). Here it is completely
-- redefined for Roblox semantics: it accepts a ModuleScript instance,
-- compiles and runs its Source EXACTLY ONCE (see __compile_module
-- on the JS side), caches the result by ref and catches a circular require —
-- all as a single Lua module, on the same principle as __conns above.
local __moduleCache = {}
local __moduleHasRun = {}
local __moduleLoading = {}
function require(mod)
    local ref = (type(mod) == 'table') and rawget(mod, '__ref') or mod
    if ref == nil then
        error('require(): a ModuleScript instance is expected', 2)
    end
    if __moduleHasRun[ref] then
        return __moduleCache[ref]
    end
    if __moduleLoading[ref] then
        error('circular require() — module #' .. tostring(ref) .. ' is already running', 2)
    end
    local ok, fnOrErr = __compile_module(ref)
    if not ok then
        error(fnOrErr, 0)
    end
    __moduleLoading[ref] = true
    local okRun, result = pcall(fnOrErr, wrap(ref))
    __moduleLoading[ref] = nil
    if not okRun then
        error(result, 0)
    end
    __moduleHasRun[ref] = true
    __moduleCache[ref] = result
    return result
end

-- task.* (Luau) — old scripts are almost all on wait()/spawn(), but some are
-- already written for the new task scheduler. Implemented on top of THE SAME primitives
-- (wait() and the standard coroutine — both honestly work, see the
-- fireLuaSignal/__wait_signal fix above), no separate JS scheduler is needed.
-- wait(t) in Roblox returns (how much really passed, game time since launch) — Animate: "local _, t = wait(0.1)"
local __gameStart = tick()
do
    local __nativeWait = wait
    function wait(t)
        local t0 = tick()
        __nativeWait(t)
        local now = tick()
        return now - t0, now - __gameStart
    end
end
if time == nil then
    function time()
        return tick() - __gameStart
    end
end
task = {}
task.wait = function(t)
    local e = wait(t)
    return e
end
function task.spawn(fn, ...)
    local co = coroutine.create(fn)
    local ok, err = coroutine.resume(co, ...)
    if not ok then
        warn(
            'error in task.spawn: '
                .. tostring(err)
                .. '\\n'
                .. (debug and debug.traceback and debug.traceback(co) or '')
        )
    end
    return co
end
function task.delay(t, fn, ...)
    local args = { ... }
    return task.spawn(function()
        wait(t)
        fn(table.unpack(args))
    end)
end
task.defer = task.spawn
function task.cancel(co)
    -- An honest cancel of a coroutine «sleeping» in luaWaits can't be reached from here (there is no
    -- reference to its entry in the scheduler) — a no-op, at least so as not to fail.
end
`;

// co -> the name of the script this coroutine belongs to — filled in
const luaScriptNameByCo = new WeakMap();
// co -> 'server'/'client'/'shared', filled in together with
const luaScriptSideByCo = new WeakMap();

// Separation of Script (server) / LocalScript (client) / ModuleScript
const SCRIPT_BADGES = {
    Script: { icon: '🖥️', label: 'Server', color: '#f87171' },
    LocalScript: { icon: '💻', label: 'Client', color: '#0a84ff' },
    ModuleScript: { icon: '📦', label: 'Module', color: '#a3a3a3' },
};

function luaArgToDisplay(L, idx) {
    const { lua, lauxlib } = window.fengari;
    const ty = lua.lua_type(L, idx);
    if (ty === lua.LUA_TSTRING) return lua.lua_tojsstring(L, idx);
    if (ty === lua.LUA_TNUMBER) return String(lua.lua_tonumber(L, idx));
    if (ty === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, idx) ? 'true' : 'false';
    if (ty === lua.LUA_TNIL) return 'nil';
    try {
        lauxlib.luaL_tolstring(L, idx, null);
        const s = lua.lua_tojsstring(L, -1);
        lua.lua_pop(L, 1);
        return s;
    } catch (e) {
        return '<' + (ty === lua.LUA_TTABLE ? 'table' : ty === lua.LUA_TFUNCTION ? 'function' : 'value') + '>';
    }
}

function luaTimestamp() {
    const d = new Date();
    const p2 = n => String(n).padStart(2, '0');
    const p3 = n => String(n).padStart(3, '0');
    return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '.' + p3(d.getMilliseconds());
}

// source — the name of the source script (for print/warn/error) or null for
let luaLogSessionId = null;
let _luaOutputRenderTimer = null;
// «Swallowed» errors and missing emulator features no longer stay silent: every such event is reported once
// (per key) in Output marked «⚠ emulator». The key set lives on window so as not to depend on
// the initialization order (emuWarn is also called from code that runs before Output is declared).
function emuWarn(key, text) {
    const seen = (window._emuWarned = window._emuWarned || new Set());
    if (seen.has(key)) return;
    seen.add(key);
    try {
        logLuaOutput('warn', '⚠ emulator: ' + text);
    } catch (e) {
        console.warn('⚠ emulator: ' + text);
    }
}
function _errText(e) {
    return e && e.message ? e.message : String(e);
}

function logLuaOutput(level, text, source, trace, sideCls) {
    // An identical error/warning in a row (an event handler fails EVERY frame) — not a new line but a «×N»
    // counter: otherwise Output gets clogged with hundreds of lines, 200 of them are rebuilt via innerHTML every frame
    // (this ate FPS), and a POST /api/log went to the server for every repeat.
    const prevLine = luaOutputLines[luaOutputLines.length - 1];
    if (
        (level === 'error' || level === 'warn') &&
        prevLine &&
        prevLine.level === level &&
        prevLine.text === text &&
        prevLine.source === (source || null)
    ) {
        prevLine.count = (prevLine.count || 1) + 1;
        prevLine.time = luaTimestamp();
        if (!_luaOutputRenderTimer) {
            _luaOutputRenderTimer = setTimeout(() => {
                _luaOutputRenderTimer = null;
                renderLuaOutput();
            }, 250);
        }
        return;
    }
    luaOutputLines.push({
        level,
        text,
        source: source || null,
        trace: trace || null,
        sideCls: sideCls || null,
        time: luaTimestamp(),
    });
    if (luaOutputLines.length > 300) luaOutputLines.shift();
    renderLuaOutput();
    (level === 'error' || level === 'warn' ? console.warn : console.log)(
        '[Lua' + (source ? ':' + source : '') + '] ' + text + (trace ? '\n' + trace : '')
    );
    if (luaLogSessionId) {
        fetch('/api/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                session: luaLogSessionId,
                time: luaTimestamp(),
                level,
                source: source || sideCls || '',
                text: trace ? text + '\n' + trace : text,
            }),
        }).catch(() => {
            /* no network/server — skip silently, the Output panel works anyway */
        });
    }
}

function clearLuaOutput() {
    luaOutputLines = [];
    renderLuaOutput();
}

function renderLuaOutput() {
    const el = document.getElementById('output-content');
    if (!el) return;
    const filterSel = document.getElementById('output-filter');
    const filter = filterSel ? filterSel.value : 'all';
    // filter — 'all' | 'Script' (Server) | 'LocalScript' (Client).
    const lines = filter === 'all' ? luaOutputLines : luaOutputLines.filter(l => !l.sideCls || l.sideCls === filter);
    if (!lines.length) {
        el.innerHTML = '<span style="color:#6b7280;">' + t('no_output') + '</span>';
        return;
    }
    const colors = { error: '#f87171', warn: '#facc15', print: '#e5e7eb' };
    const icons = { error: '⛔', warn: '⚠️', print: '' };
    el.innerHTML = lines
        .slice(-200)
        .map(l => {
            const sideBadge = SCRIPT_BADGES[l.sideCls];
            const head =
                '<span style="color:#6b7280">' +
                l.time +
                '</span> ' +
                (sideBadge
                    ? '<span style="color:' +
                      sideBadge.color +
                      '" title="' +
                      sideBadge.label +
                      '">' +
                      sideBadge.icon +
                      '</span> '
                    : '') +
                (l.source ? '<span style="color:#0a84ff">[' + esc(l.source) + ']</span> ' : '') +
                (icons[l.level] || '');
            const trace = l.trace
                ? '<div style="color:#9ca3af;padding-left:14px;white-space:pre-wrap;">' + esc(l.trace) + '</div>'
                : '';
            const rep = l.count > 1 ? ' <span style="color:#9ca3af">×' + l.count + '</span>' : '';
            return (
                '<div style="color:' +
                (colors[l.level] || '#e5e7eb') +
                ';margin-bottom:2px;">' +
                head +
                esc(l.text) +
                rep +
                '</div>' +
                trace
            );
        })
        .join('');
    el.scrollTop = el.scrollHeight;
}

// ---- Bridge to scene objects: only numbers/strings/booleans, see the comment above ----
// part.Size = Vector3.new(x,y,z): in Roblox the mesh/part is stretched by Size / (the previous size).
// Previously the value just accumulated in the properties «junk drawer» and nothing changed visually, and z was lost.
// Not every part a script changes was snapshotted by the Play loader — remember it before the first change,
// otherwise Stop keeps it resized/moved and the next Play starts from the already modified map
function _snapshotBeforeEdit(ref) {
    const mesh = sceneObjs[ref];
    if (isPlaying && mesh && !(ref in playSnapshot)) playSnapshot[ref] = mesh.matrix.clone();
}
function luaSetPartSize(ref, nx, ny, nz) {
    _snapshotBeforeEdit(ref);
    _chunkEdit(ref);
    nx = Math.max(0.001, Number(nx) || 0);
    ny = Math.max(0.001, Number(ny) || 0);
    nz = Math.max(0.001, Number(nz) || 0);
    const old = luaSizeOfRef(ref);
    const known = old && old.x > 0 && old.y > 0 && old.z > 0;
    const mesh = sceneObjs[ref];
    if (mesh && known) {
        if (mesh.userData.partScale0 === undefined)
            mesh.userData.partScale0 = mesh.userData.partScale ? mesh.userData.partScale.clone() : null;
        const cur = mesh.userData.partScale || new THREE.Vector3(1, 1, 1);
        mesh.userData.partScale = new THREE.Vector3((cur.x * nx) / old.x, (cur.y * ny) / old.y, (cur.z * nz) / old.z);
        const p0 = new THREE.Vector3(),
            q0 = new THREE.Quaternion(),
            s0 = new THREE.Vector3();
        mesh.matrix.decompose(p0, q0, s0);
        mesh.matrix.compose(p0, q0, mesh.userData.partScale);
        mesh.matrixWorldNeedsUpdate = true;
    }
    loadedObjSize[ref] = { x: nx, y: ny, z: nz };
    const body = physicsBodies[ref];
    if (body && body.shapes.length && body.shapes[0] instanceof CANNON.Box && !body.__unionTrimesh) {
        body.shapes[0].halfExtents.set(nx / 2, ny / 2, nz / 2);
        body.shapes[0].updateConvexPolyhedronRepresentation();
        body.updateBoundingRadius();
        body.aabbNeedsUpdate = true;
    }
    fireLuaSignal(ref, '__prop_Size', []);
}
function luaSizeOfRef(ref) {
    const p = loadedObjSize[ref];
    if (p && (p.x || p.y || p.z)) return p;
    // Placeholder not found (the object wasn't loaded via
    // addPhysicsBodyForObj/addVisualMeshForObj) — compute the real
    // mesh geometry size as a fallback.
    const mesh = sceneObjs[ref];
    if (mesh && mesh.geometry) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        const sc = new THREE.Vector3();
        mesh.matrix.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc);
        return {
            x: (bb.max.x - bb.min.x) * sc.x,
            y: (bb.max.y - bb.min.y) * sc.y,
            z: (bb.max.z - bb.min.z) * sc.z,
        };
    }
    return { x: 0, y: 0, z: 0 };
}
function luaPositionOfRef(ref) {
    const body = physicsBodies[ref];
    if (body) return { x: body.position.x, y: body.position.y, z: body.position.z };
    const p = loadedObjPos[ref];
    if (p) return p;
    const mesh = sceneObjs[ref];
    if (mesh) {
        const pos = new THREE.Vector3(),
            q = new THREE.Quaternion(),
            sc = new THREE.Vector3();
        mesh.matrix.decompose(pos, q, sc);
        return { x: pos.x, y: pos.y, z: pos.z };
    }
    const tx = luaPartXform[ref];
    if (tx && luaIsPendingClonePart(ref)) return { x: tx.p[0], y: tx.p[1], z: tx.p[2] };
    const dd = luaDormantData(ref);
    if (dd) return { x: dd.px, y: dd.py, z: dd.pz };
    return { x: 0, y: 0, z: 0 };
}
function luaSetPositionOfRef(ref, x, y, z) {
    _snapshotBeforeEdit(ref);
    if (_vbIsSynthetic(ref)) {
        const t0 = luaPartXform[ref];
        luaPartXform[ref] = { p: [x, y, z], q: t0 ? t0.q : [0, 0, 0, 1] };
    } // Part.Position of an Instance.new part
    _vbMove(ref, { x, y, z });
    const body = physicsBodies[ref];
    if (body) body.position.set(x, y, z);
    if (loadedObjPos[ref]) loadedObjPos[ref] = { x, y, z };
    const mesh = sceneObjs[ref];
    if (mesh) {
        const pos = new THREE.Vector3(),
            q = new THREE.Quaternion(),
            sc = new THREE.Vector3();
        mesh.matrix.decompose(pos, q, sc);
        mesh.matrix.compose(new THREE.Vector3(x, y, z), q, sc);
    }
}
// ============ FULL CFrame: rotation, GetPivot/PivotTo ============
// The part's world matrix WITHOUT scale (THREE.Matrix4, column-major).
let luaAttrs = {}; // ref -> {name: value}  (SetAttribute/GetAttribute)
let luaTags = {}; // ref -> Set<tag>        (CollectionService)
// Object data FROM THE FILE (from /api/all_instances): attributes, tags, teams. luaAttrs/luaTags are recreated on every
// Play start (luaResetSignals) and seeded from here — previously GetAttribute on map objects returned nil.
let luaFileAttrs = {},
    luaFileTags = {},
    luaTeamInfo = {},
    luaPlayerTeam = -1;
let luaFilePivots = {}; // model ref -> {p:[x,y,z], r:[9 row by row]} — WorldPivotData from the file
// Collision groups (PhysicsService): name -> {bit}; Default = bit 1; bit 2 is taken by «no collisions» (CanCollide=false).
// In cannon bodies collide if (A.group & B.mask) && (B.group & A.mask): each group has its own bit, and the mask is
// the sum of the bits of the groups it collides with.
let luaCollGroups = {},
    luaNextGroupBit = 4,
    luaGroupCollide = {},
    luaPartGroup = {};
function luaGroupBit(name) {
    if (!name || name === 'Default') return 1;
    const g = luaCollGroups[name];
    return g ? g.bit : 1;
}
function luaGroupsCollide(a, b) {
    a = a || 'Default';
    b = b || 'Default';
    return luaGroupCollide[a < b ? a + '\u0000' + b : b + '\u0000' + a] !== false;
}
function luaMaskFor(name) {
    let m = luaGroupsCollide(name, 'Default') ? 1 : 0;
    for (const n in luaCollGroups) if (luaGroupsCollide(name, n)) m |= luaCollGroups[n].bit;
    return m;
}
function luaApplyGroup(body) {
    if (!body || body.__noCollide) return;
    const name = body.__rbxGroup || 'Default';
    body.collisionFilterGroup = luaGroupBit(name);
    body.collisionFilterMask = luaMaskFor(name);
}
function luaRefreshAllGroupMasks() {
    for (const b of Object.values(physicsBodies)) luaApplyGroup(b);
    if (charBody) luaApplyGroup(charBody);
}
// The character's ray mask (ground, steps, auto-jump, shadow): only what it collides with —
// the «ground» ray must not hit a force field of its own team.
function _charRayMask() {
    return (charBody && charBody.collisionFilterMask) || 1;
}
const _modelPivots = {}; // ref of a container (Model/Folder) -> the THREE.Matrix4 of the pivot
// The part became dynamic (a script set Anchored=false — for example, the fridge
// shelves). In Roblox everything lying on top that isn't itself anchored in the file
// (the meat: Anchored=false) starts to fall. Enabling dynamics for ALL unanchored
// parts of the map isn't possible (Castle Warfare has 2300+ — that's thousands of bodies and «crumbling»
// walls), so we wake only those touching/standing on the removed support.
function luaPromoteResting(sbody) {
    if (typeof CANNON === 'undefined') return;
    sbody.computeAABB();
    const lb = sbody.aabb.lowerBound,
        ub = sbody.aabb.upperBound;
    const M = 0.6;
    let n = 0;
    for (const [k, b] of Object.entries(physicsBodies)) {
        if (n >= 60) break;
        if (b === sbody || b === charBody || b.type !== CANNON.Body.STATIC) continue;
        if (b.collisionFilterMask === 0) continue; // CanCollide=false
        const mesh = sceneObjs[k];
        if (!mesh || mesh.userData.anchoredFlag !== false) continue; // anchored in the file — stays in place
        b.computeAABB();
        const bl = b.aabb.lowerBound,
            bu = b.aabb.upperBound;
        const touches =
            bl.x <= ub.x + M &&
            bu.x >= lb.x - M &&
            bl.y <= ub.y + M &&
            bu.y >= lb.y - M &&
            bl.z <= ub.z + M &&
            bu.z >= lb.z - M;
        if (!touches) continue;
        if (b.position.y < sbody.position.y - 0.3) continue; // lies below the support — doesn't fall
        // a falling body has real dimensions (for static ones the thickness is inflated to 1.0)
        const sz = loadedObjSize[k];
        if (sz && mesh.userData.shape !== 'sphere') {
            const half = new CANNON.Vec3(
                Math.max(sz.x * 0.5, 0.05),
                Math.max(sz.y * 0.5, 0.05),
                Math.max(sz.z * 0.5, 0.05)
            );
            b.shapes.length = 0;
            b.shapeOffsets.length = 0;
            b.shapeOrientations.length = 0;
            b.addShape(new CANNON.Box(half));
        }
        b.mass = 1;
        b.type = CANNON.Body.DYNAMIC;
        b.updateMassProperties();
        b.allowSleep = true;
        b.wakeUp();
        b.aabbNeedsUpdate = true;
        n++;
    }
}

// Bounding box (world axes): from the 8 corners of every part inside Model/Folder.
// Model:GetBoundingBox(): the box is oriented by the model's PIVOT (PrimaryPart or WorldPivot), not by the world axes — as in Roblox.
// It used to be a world AABB: for a rotated door size.X was the thickness instead of the width, and a script that places the hinge as
// bbox * CFrame.new(size.X/2, 0, 0) (DoorOpener) rotated the leaf around the center, ignoring the pivot. For a part — its own CFrame.
function luaBoundingBox(ref) {
    const leaf = luaIsPartRef(ref) && !(luaChildrenByRef[ref] && luaChildrenByRef[ref].length);
    const refs = leaf ? [ref] : luaCollectParts(ref, []);
    let R = new THREE.Matrix4(); // only the box's orientation rotation
    if (leaf) R.extractRotation(luaPartMatrix(ref));
    else if (!luaIsCharRef(ref) && !luaIsCameraRef(ref)) {
        try {
            R.extractRotation(luaGetPivotMatrix(ref));
        } catch (e) {
            R = new THREE.Matrix4();
        }
    }
    const Rinv = R.clone().invert();
    const mn = new THREE.Vector3(Infinity, Infinity, Infinity),
        mx = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const c = new THREE.Vector3();
    for (const pr of refs) {
        const sz = loadedObjSize[pr];
        if (!sz) continue;
        const M = luaPartMatrix(pr);
        for (let i = 0; i < 8; i++) {
            c.set((i & 1 ? 0.5 : -0.5) * sz.x, (i & 2 ? 0.5 : -0.5) * sz.y, (i & 4 ? 0.5 : -0.5) * sz.z)
                .applyMatrix4(M)
                .applyMatrix4(Rinv);
            mn.min(c);
            mx.max(c);
        }
    }
    const e = R.elements;
    const rot = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]]; // R00 R01 R02 / R10 R11 R12 / R20 R21 R22
    if (!isFinite(mn.x)) {
        const p = luaPositionOfRef(ref) || { x: 0, y: 0, z: 0 };
        return { cx: p.x, cy: p.y, cz: p.z, sx: 0, sy: 0, sz: 0, rot };
    }
    const lc = new THREE.Vector3((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, (mn.z + mx.z) / 2).applyMatrix4(R); // center back into the world
    return { cx: lc.x, cy: lc.y, cz: lc.z, sx: mx.x - mn.x, sy: mx.y - mn.y, sz: mx.z - mn.z, rot };
}

// ClickDetector: a click/tap on a part (or on a part inside a Model that has one)
// in Play -> MouseClick(player) / RightMouseClick(player) on the ClickDetector if the player
// is within MaxActivationDistance (32 by default). The signal is shared by the server and
// client Lua VMs (as with ProximityPrompt).
let _cdLogT = 0;
function _cdLog(msg) {
    /* the ClickDetector debug log is disabled */
}
function luaClickDetectorAt(cx, cy, right, fat) {
    if (!isPlaying || (!luaServerL && !luaClientL) || luaControlsDisabled) return false;
    const vp = document.getElementById('viewport');
    const rect = vp.getBoundingClientRect();
    const fire = det => {
        const pn = luaByRef[luaParentByRef[det]];
        const evn = right ? 'RightMouseClick' : 'MouseClick';
        const ids = luaSignalsByKey[det + '|' + evn] || [];
        _cdLog(
            evn +
                ' → «' +
                (pn ? pn.name : '?') +
                '» (ClickDetector ref ' +
                det +
                ', subscribers: ' +
                ids.length +
                ', player ref ' +
                luaPlayerRef +
                ')'
        );
        fireLuaSignal(det, right ? 'RightMouseClick' : 'MouseClick', [{ __instanceRef: luaPlayerRef }]);
        return true;
    };
    const inRange = (det, partRef) => {
        let maxD = luaGetGenericProp(det, 'MaxActivationDistance');
        if (typeof maxD !== 'number' || !(maxD > 0)) maxD = 32;
        const pp = luaPositionOfRef(partRef);
        if (!charBody || !pp) return true;
        return Math.hypot(pp.x - charBody.position.x, pp.y - charBody.position.y, pp.z - charBody.position.z) <= maxD;
    };
    const detectorOf = partRef => {
        for (const c of luaChildrenByRef[partRef] || [])
            if (luaByRef[c] && luaByRef[c].cls === 'ClickDetector') return c;
        return null;
    };
    // 1) exact ray hit: a part with a ClickDetector (or its parent Models)
    const m = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(m, camera);
    const hits = rc.intersectObjects(Object.values(sceneObjs), true);
    if (hits.length) {
        let obj = hits[0].object;
        while (obj && !(obj.userData && obj.userData.ref)) obj = obj.parent;
        if (obj) {
            const hitRef = parseInt(obj.userData.ref);
            if (!fat) {
                /* mouse: diagnostics below */
            }
            let node = hitRef,
                guard = 0;
            while (node !== undefined && node !== -1 && guard++ < 200) {
                for (const c of luaChildrenByRef[node] || []) {
                    if (!luaByRef[c] || luaByRef[c].cls !== 'ClickDetector') continue;
                    if (inRange(c, hitRef)) return fire(c);
                }
                node = luaParentByRef[node];
            }
        }
    }
    if (!fat) {
        const h0 = hits.length ? hits[0].object : null;
        let o0 = h0;
        while (o0 && !(o0.userData && o0.userData.ref)) o0 = o0.parent;
        const r0 = o0 ? parseInt(o0.userData.ref) : null;
        _cdLog(
            'the click hit ' +
                (r0 !== null && luaByRef[r0] ? '«' + luaByRef[r0].name + '» (' + luaByRef[r0].cls + ')' : 'nothing') +
                ' — there is no ClickDetector or it is far away'
        );
        return false; // the margin below is for touches only (with the mouse we aim precisely)
    }
    // 2) margin for a finger: buttons can be tenths of a stud (0.19 on the elevator), hitting with a ray
    // from a phone is hard. Take the ClickDetector nearest to the touch within ~30 px
    // (or within the projected size of the part if it is larger) — like the «generous» click in Roblox on touch devices.
    let best = null,
        bestD = Infinity;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const v = new THREE.Vector3();
    for (const [cRef, info] of Object.entries(luaByRef)) {
        if (info.cls !== 'ClickDetector') continue;
        const partRef = luaParentByRef[cRef];
        if (!sceneObjs[partRef]) continue;
        const pp = luaPositionOfRef(partRef);
        if (!pp) continue;
        v.set(pp.x, pp.y, pp.z).project(camera);
        if (v.z < -1 || v.z > 1) continue;
        const sx = rect.left + ((v.x + 1) / 2) * rect.width,
            sy = rect.top + ((1 - v.y) / 2) * rect.height;
        const dpx = Math.hypot(sx - cx, sy - cy);
        const camD = Math.max(0.1, camera.position.distanceTo(new THREE.Vector3(pp.x, pp.y, pp.z)));
        const pxPerStud = rect.height / (2 * camD * tanHalf);
        const sz = loadedObjSize[partRef] || { x: 1, y: 1, z: 1 };
        const radius = Math.max(30, (Math.hypot(sz.x, sz.y, sz.z) / 2) * pxPerStud);
        if (dpx <= radius && dpx < bestD && inRange(Number(cRef), partRef)) {
            best = Number(cRef);
            bestD = dpx;
        }
    }
    if (best !== null) return fire(best);
    {
        const h0 = hits.length ? hits[0].object : null;
        let o0 = h0;
        while (o0 && !(o0.userData && o0.userData.ref)) o0 = o0.parent;
        const r0 = o0 ? parseInt(o0.userData.ref) : null;
        let n = 0;
        for (const info of Object.values(luaByRef)) if (info.cls === 'ClickDetector') n++;
        _cdLog(
            'the tap hit ' +
                (r0 !== null && luaByRef[r0] ? '«' + luaByRef[r0].name + '» (' + luaByRef[r0].cls + ')' : 'nothing') +
                '; no ClickDetector nearby (in the map overall: ' +
                n +
                ')'
        );
    }
    return false;
}

function luaIsCharRef(ref) {
    return ref !== -1 && (ref === luaCharacterRef || ref === luaHumanoidRootPartRef || ref === luaHumanoidRef);
}
// A clone of a part from the file that has no mesh built yet (it isn't in Workspace): for a script it's still
// a part — otherwise PivotTo(of the clone container) before .Parent = workspace moved nothing (see luaRealizeClonedParts).
// Part data without a mesh/body: a ServerStorage template (not drawn, see o.nw) or a clone not yet in Workspace.
function luaDormantData(ref) {
    if (sceneObjs[ref] || physicsBodies[ref]) return null;
    const d = playObjData[ref];
    if (d) return d;
    const o = luaCloneOrigin[ref];
    if (o !== undefined) return playObjData[o] || null;
    return _vbIsSynthetic(ref) ? _vbOrigin() : null; // Instance.new("Part"): a default block until it is drawn
}
function luaIsPendingClonePart(ref) {
    return !!luaDormantData(ref);
}
function luaIsPartRef(ref) {
    return !!(sceneObjs[ref] || physicsBodies[ref] || _vbAll.has(ref) || luaIsPendingClonePart(ref));
}
function luaIsCameraRef(ref) {
    return !!(luaByRef[ref] && luaByRef[ref].cls === 'Camera' && typeof camera !== 'undefined');
}
// Camera API for Lua: viewport size, live FieldOfView, point projection and a ray from a pixel
function luaCamInfo() {
    const sz = renderer.getSize(new THREE.Vector2());
    return { w: sz.x, h: sz.y, fov: camera.fov };
}
function luaCamProject(x, y, z) {
    camera.updateMatrixWorld();
    const sz = renderer.getSize(new THREE.Vector2());
    const v = new THREE.Vector3(x, y, z);
    const depth = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const n = v.project(camera);
    return {
        x: (n.x * 0.5 + 0.5) * sz.x,
        y: (1 - (n.y * 0.5 + 0.5)) * sz.y,
        depth: depth,
        on: depth > 0 && Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1,
    };
}
function luaCamRay(px, py) {
    camera.updateMatrixWorld();
    const sz = renderer.getSize(new THREE.Vector2());
    const ndc = new THREE.Vector2((px / sz.x) * 2 - 1, -(py / sz.y) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    return { o: rc.ray.origin, d: rc.ray.direction };
}
function luaPartMatrix(ref) {
    const p = luaPositionOfRef(ref);
    const q = new THREE.Quaternion();
    const body = physicsBodies[ref];
    const mesh = sceneObjs[ref];
    if (body && ref !== luaHumanoidRootPartRef) {
        q.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    } else if (mesh) {
        mesh.matrix.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    } else if (luaPartXform[ref] && luaIsPendingClonePart(ref)) {
        const tq = luaPartXform[ref].q;
        q.set(tq[0], tq[1], tq[2], tq[3]);
    } else {
        const dd = luaDormantData(ref);
        if (dd && dd.rot && dd.rot.length >= 9) {
            const r9 = dd.rot;
            q.setFromRotationMatrix(
                new THREE.Matrix4().set(
                    r9[0],
                    r9[1],
                    r9[2],
                    0,
                    r9[3],
                    r9[4],
                    r9[5],
                    0,
                    r9[6],
                    r9[7],
                    r9[8],
                    0,
                    0,
                    0,
                    0,
                    1
                )
            );
        }
    }
    return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
}
function luaPivotOffsetMatrix(ref) {
    const mesh = sceneObjs[ref] || (luaIsPendingClonePart(ref) ? sceneObjs[luaCloneOrigin[ref]] : null);
    const dd = mesh ? null : luaDormantData(ref);
    const po = (mesh && mesh.userData && mesh.userData.pivotOffset) || (dd && dd.pivotOffset);
    const m = new THREE.Matrix4();
    if (!po || po.length < 12) return m;
    m.set(po[3], po[4], po[5], po[0], po[6], po[7], po[8], po[1], po[9], po[10], po[11], po[2], 0, 0, 0, 1);
    return m;
}
function luaCharMatrix() {
    const m = new THREE.Matrix4().makeRotationY(spherical.theta);
    if (charBody) m.setPosition(charBody.position.x, charBody.position.y, charBody.position.z);
    return m;
}
function luaCollectParts(ref, out, depth) {
    if ((depth || 0) > 64) return out;
    if (luaIsPartRef(ref) && !luaIsCharRef(ref)) out.push(ref);
    for (const c of luaChildrenByRef[ref] || []) luaCollectParts(c, out, (depth || 0) + 1);
    return out;
}
function luaGetPivotMatrix(ref) {
    if (luaIsCharRef(ref)) return luaCharMatrix();
    if (luaIsCameraRef(ref)) {
        return new THREE.Matrix4().compose(
            camera.position.clone(),
            camera.quaternion.clone(),
            new THREE.Vector3(1, 1, 1)
        );
    }
    if (luaIsPartRef(ref)) return luaPartMatrix(ref).multiply(luaPivotOffsetMatrix(ref));
    // A Model with a PrimaryPart: the model's pivot = that part's pivot (as in Roblox), not WorldPivot/the bounds center
    const rpp = luaRefProps[ref];
    if (
        rpp &&
        rpp.PrimaryPart !== undefined &&
        rpp.PrimaryPart !== -1 &&
        rpp.PrimaryPart !== ref &&
        luaIsPartRef(rpp.PrimaryPart)
    ) {
        return luaPartMatrix(rpp.PrimaryPart).multiply(luaPivotOffsetMatrix(rpp.PrimaryPart));
    }
    if (_modelPivots[ref]) return _modelPivots[ref].clone();
    const fp = luaFilePivots[ref];
    if (fp) {
        const r = fp.r,
            p = fp.p;
        const fm = new THREE.Matrix4();
        fm.set(r[0], r[1], r[2], p[0], r[3], r[4], r[5], p[1], r[6], r[7], r[8], p[2], 0, 0, 0, 1);
        _modelPivots[ref] = fm.clone();
        return fm;
    }
    const parts = luaCollectParts(ref, []);
    const m = new THREE.Matrix4();
    if (parts.length) {
        const mn = new THREE.Vector3(Infinity, Infinity, Infinity),
            mx = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
        for (const pr of parts) {
            const p = luaPositionOfRef(pr);
            mn.min(new THREE.Vector3(p.x, p.y, p.z));
            mx.max(new THREE.Vector3(p.x, p.y, p.z));
        }
        m.setPosition((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, (mn.z + mx.z) / 2);
        _modelPivots[ref] = m.clone();
    }
    return m;
}
// ============ WELDING (WeldConstraint) ============
// Previously Part0/Part1 were only remembered, and a part welded by a script (uranium above the player's head)
// just fell. Now a part welded by a SCRIPT is placed every frame at
// CFrame(Part0) * offset, and the offset is remembered at the moment of welding (as in Roblox).
// Part1's body is kinematic meanwhile (no gravity); when the weld is removed — dynamic again.
// Welds from the file itself aren't touched (they belong to anchored parts and move nothing).
function _weldMat(ref, lifted) {
    const M = luaIsPartRef(ref) && !luaIsCharRef(ref) ? luaPartMatrix(ref) : luaGetPivotMatrix(ref);
    // The HumanoidRootPart in the app is the center of the collider sphere (CHAR_RADIUS above the ground), while in
    // real R15 it is 2.35 above the ground: something welded «above the head» must be at the Roblox height.
    if (lifted && ref === luaHumanoidRootPartRef) M.elements[13] += R15_HRP_ABOVE_GROUND - CHAR_RADIUS;
    return M;
}
function _releaseWeldBody(w) {
    const b = physicsBodies[w.p1];
    if (!b || !w.prev || typeof CANNON === 'undefined' || b.type !== CANNON.Body.KINEMATIC) return;
    b.type = CANNON.Body.DYNAMIC;
    b.mass = w.prev.mass > 0 ? w.prev.mass : 1;
    b.updateMassProperties();
    b.velocity.set(0, 0, 0);
    b.angularVelocity.set(0, 0, 0);
    b.allowSleep = true;
    b.aabbNeedsUpdate = true;
    b.wakeUp();
    luaPromoteResting(b);
}
function luaRegisterWeld(weldRef) {
    const info = luaByRef[weldRef];
    if (!info || info.cls !== 'WeldConstraint') return;
    const rp = luaRefProps[weldRef];
    if (!rp) return;
    const p0 = rp.Part0,
        p1 = rp.Part1;
    const ok = r => r !== undefined && r !== -1 && luaByRef[r];
    if (!ok(p0) || !ok(p1) || p0 === p1 || !luaIsPartRef(p1) || p1 === luaHumanoidRootPartRef) return;
    const off = _weldMat(p0, false).invert().multiply(_weldMat(p1, false));
    const old = luaWelds.findIndex(w => w.ref === weldRef);
    let prev = null;
    if (old >= 0) {
        if (luaWelds[old].p1 === p1)
            prev = luaWelds[old].prev; // the body is already kinematic — keep the original state
        else _releaseWeldBody(luaWelds[old]);
    }
    const body = physicsBodies[p1];
    if (!prev && body && typeof CANNON !== 'undefined' && body.type === CANNON.Body.DYNAMIC) {
        prev = { mass: body.mass };
        body.type = CANNON.Body.KINEMATIC;
        body.velocity.set(0, 0, 0);
        body.angularVelocity.set(0, 0, 0);
        body.aabbNeedsUpdate = true;
    }
    const link = { ref: weldRef, p0, p1, off, prev };
    if (old >= 0) luaWelds[old] = link;
    else luaWelds.push(link);
}
function luaStepWelds() {
    if (!luaWelds.length) return;
    for (let i = luaWelds.length - 1; i >= 0; i--) {
        const w = luaWelds[i];
        const par = luaParentByRef[w.ref];
        const rp = luaRefProps[w.ref];
        const alive =
            par !== undefined &&
            par !== -1 &&
            luaByRef[w.ref] &&
            luaByRef[w.p0] &&
            luaByRef[w.p1] &&
            rp &&
            rp.Part0 === w.p0 &&
            rp.Part1 === w.p1;
        if (!alive) {
            _releaseWeldBody(w);
            luaWelds.splice(i, 1);
            continue;
        }
        luaApplyPartMatrix(w.p1, _weldMat(w.p0, true).multiply(w.off));
        const b = physicsBodies[w.p1];
        if (b && b.type === CANNON.Body.KINEMATIC) {
            b.velocity.set(0, 0, 0);
            b.angularVelocity.set(0, 0, 0);
        }
    }
}

function luaApplyPartMatrix(ref, M) {
    _chunkEdit(ref);
    const pos = new THREE.Vector3(),
        q = new THREE.Quaternion(),
        sc = new THREE.Vector3();
    M.decompose(pos, q, sc);
    const body = physicsBodies[ref];
    if (ref === luaHumanoidRootPartRef) {
        if (charBody) {
            charBody.position.set(pos.x, pos.y, pos.z);
            charBody.wakeUp();
        }
        return;
    }
    if (body) {
        body.position.set(pos.x, pos.y, pos.z);
        body.quaternion.set(q.x, q.y, q.z, q.w);
        body.aabbNeedsUpdate = true;
        if (body.wakeUp) body.wakeUp();
    }
    luaPartXform[ref] = { p: [pos.x, pos.y, pos.z], q: [q.x, q.y, q.z, q.w] };
    if (loadedObjPos[ref]) loadedObjPos[ref] = { x: pos.x, y: pos.y, z: pos.z };
    _vbMove(ref, pos, q);
    const mesh = sceneObjs[ref];
    if (mesh) {
        const p0 = new THREE.Vector3(),
            q0 = new THREE.Quaternion(),
            s0 = new THREE.Vector3();
        mesh.matrix.decompose(p0, q0, s0);
        mesh.matrix.compose(pos, q, s0);
    }
}
function luaFirePoseSignals(ref) {
    fireLuaSignal(ref, '__prop_CFrame', []);
    fireLuaSignal(ref, '__prop_Position', []);
}
// The saved pivot of a container (Model/Folder): explicitly set/cached or WorldPivotData from the file; otherwise null.
function _storedModelPivot(d) {
    if (_modelPivots[d]) return _modelPivots[d];
    const fp = luaFilePivots[d];
    if (!fp) return null;
    const r = fp.r,
        p = fp.p;
    const fm = new THREE.Matrix4();
    fm.set(r[0], r[1], r[2], p[0], r[3], r[4], r[5], p[1], r[6], r[7], r[8], p[2], 0, 0, 0, 1);
    return fm;
}
// PivotTo moves the WHOLE hierarchy rigidly, including the WorldPivot of nested Models: previously a nested
// model's pivot (DoorSwing inside a rotated room clone) stayed «old», and the door's GetBoundingBox/PivotTo
// were computed in the wrong orientation — the leaf rotated not around the hinge.
function luaShiftNestedPivots(root, delta) {
    const stack = (luaChildrenByRef[root] || []).slice();
    let g = 0;
    while (stack.length && g++ < 100000) {
        const d = stack.pop();
        for (const c of luaChildrenByRef[d] || []) stack.push(c);
        if (luaIsPartRef(d) || luaIsCharRef(d) || luaIsCameraRef(d)) continue;
        const st = _storedModelPivot(d);
        if (st) _modelPivots[d] = delta.clone().multiply(st);
    }
}
// PivotTo: a part — taking PivotOffset into account; Model/Folder — by a rigid
// move of all parts inside; the character — a charBody teleport.
function luaSetPivotMatrix(ref, M) {
    if (luaIsCharRef(ref)) {
        const e = M.elements;
        if (charBody) {
            charBody.position.set(e[12], e[13], e[14]);
            charBody.velocity.set(0, 0, 0);
            charBody.wakeUp();
        }
        charVelX = 0;
        charVelZ = 0;
        const lx = -e[8],
            lz = -e[10];
        if (Math.hypot(lx, lz) > 1e-4) spherical.theta = Math.atan2(-lx, -lz);
        return;
    }
    if (luaIsCameraRef(ref)) {
        const e = M.elements;
        applyCFrameValue(ref, e[12], e[13], e[14], -e[8], -e[9], -e[10]);
        return;
    }
    if (luaIsPartRef(ref)) {
        // PVInstance:PivotTo in Roblox moves a part TOGETHER with all its descendant parts
        // (on the fridge door the «glass» and the «handle» are its children). Previously only the part
        // itself moved, and the glass and handle stayed in place while the door swung open.
        const oldPart = luaPartMatrix(ref);
        const newPart = M.clone().multiply(luaPivotOffsetMatrix(ref).invert());
        const deltaP = newPart.clone().multiply(oldPart.clone().invert());
        const kids = luaCollectParts(ref, []).filter(pr => pr !== ref);
        const kidMats = kids.map(pr => luaPartMatrix(pr)); // before the shift
        luaApplyPartMatrix(ref, newPart);
        luaFirePoseSignals(ref);
        kids.forEach((pr, i) => {
            luaApplyPartMatrix(pr, deltaP.clone().multiply(kidMats[i]));
            luaFirePoseSignals(pr);
        });
        luaShiftNestedPivots(ref, deltaP);
        return;
    }
    const old = luaGetPivotMatrix(ref);
    const delta = M.clone().multiply(old.clone().invert());
    for (const pr of luaCollectParts(ref, [])) {
        luaApplyPartMatrix(pr, delta.clone().multiply(luaPartMatrix(pr)));
        luaFirePoseSignals(pr);
    }
    luaShiftNestedPivots(ref, delta);
    _modelPivots[ref] = M.clone();
}
// part.CFrame = cf — sets exactly the part's CFrame (without PivotOffset)
// ---- NPC Humanoid:MoveTo: walking an NPC to a point ----
// The character's HumanoidRootPart moves horizontally at WalkSpeed (the rest of the rig follows through the joints),
// turning toward the movement; reaching the point (< 1 stud) fires MoveToFinished(true), 8 s without arriving — (false).
const _npcMoves = {}; // humanoid ref -> { x, y, z, t0 }
function luaNpcMoveTo(humRef, x, y, z) {
    if (humRef === luaHumanoidRef) return; // the player is driven by the joystick, not MoveTo
    _npcMoves[humRef] = { x, y, z, t0: performance.now() };
}
function _npcRootOf(humRef) {
    const model = luaParentByRef[humRef];
    if (model === undefined) return -1;
    for (const c of luaChildrenByRef[model] || []) if (luaByRef[c] && luaByRef[c].name === 'HumanoidRootPart') return c;
    return -1;
}
let _npcLastT = 0;
function updateNpcMoves(nowMs) {
    const dt = Math.min(0.1, Math.max(0, (nowMs - (_npcLastT || nowMs)) / 1000));
    _npcLastT = nowMs;
    for (const k of Object.keys(_npcMoves)) {
        const humRef = Number(k),
            mv = _npcMoves[k];
        const hum = luaByRef[humRef];
        const rootRef = hum ? _npcRootOf(humRef) : -1;
        if (!hum || rootRef === -1) {
            delete _npcMoves[k];
            continue;
        }
        const gp = luaGenericPropsByRef[humRef] || {};
        if (typeof gp.Health === 'number' && gp.Health <= 0) {
            delete _npcMoves[k];
            continue;
        }
        const speed = typeof gp.WalkSpeed === 'number' ? gp.WalkSpeed : 16;
        const M = luaPartMatrix(rootRef),
            e = M.elements;
        const dx = mv.x - e[12],
            dz = mv.z - e[14];
        const dist = Math.hypot(dx, dz);
        if (dist < 1.0) {
            delete _npcMoves[k];
            fireLuaSignal(humRef, 'MoveToFinished', [true]);
            continue;
        }
        if (nowMs - mv.t0 > 8000) {
            delete _npcMoves[k];
            fireLuaSignal(humRef, 'MoveToFinished', [false]);
            continue;
        }
        const step = Math.min(dist, speed * dt);
        const nm = new THREE.Matrix4().makeRotationY(Math.atan2(-dx, -dz));
        nm.setPosition(e[12] + (dx / dist) * step, e[13], e[14] + (dz / dist) * step);
        // Move the WHOLE character rigidly (like PivotTo): the emulator's joints do not drag the torso/limbs behind the root
        const model = luaParentByRef[humRef];
        const delta = nm.clone().multiply(M.clone().invert());
        luaSetPivotMatrix(model, delta.multiply(luaGetPivotMatrix(model)));
    }
}

function luaSetCFrameMatrix(ref, M) {
    _snapshotBeforeEdit(ref);
    if (luaIsPartRef(ref) && !luaIsCharRef(ref)) {
        luaApplyPartMatrix(ref, M);
        luaFirePoseSignals(ref);
    } else {
        luaSetPivotMatrix(ref, M);
    }
}
// Camera — a special case:
function applyCFrameValue(ref, x, y, z, lx, ly, lz) {
    if (luaByRef[ref] && luaByRef[ref].cls === 'Camera' && typeof camera !== 'undefined') {
        camera.position.set(x, y, z);
        camera.lookAt(x + lx, y + ly, z + lz);
        _scriptCam = { p: camera.position.clone(), q: camera.quaternion.clone() };
    } else {
        luaSetPositionOfRef(ref, x, y, z);
    }
}
// rbxassetid://12345 (or a bare number) -> a local proxying
function rbxAssetIdToProxyUrl(idStr) {
    // user avatars: the id here is a UserId, not an asset
    const th = /^rbxthumb:\/\/type=(AvatarHeadShot|AvatarBust|Avatar)&id=(\d+)/i.exec(String(idStr || ''));
    if (th) return '/api/user-thumb?type=' + th[1] + '&id=' + th[2];
    const m = /\d+/.exec(String(idStr || ''));
    if (!m) return null;
    return '/api/asset-proxy?id=' + m[0];
}

let soundElByRef = {};
// PlaybackSpeed vs PitchShiftSoundEffect.Octave — these are NOT two
const _soundBaseSpeed = {}; // ref -> PlaybackSpeed (Pitch is an alias of the same)
const _soundPitchOctave = {}; // ref -> Octave of the active PitchShiftSoundEffect (actually applied, see RobloxSoundElement.pitchOctave/_pitchShiftAsync)
function _applySoundRate(ref) {
    const speed = _soundBaseSpeed[ref] != null ? _soundBaseSpeed[ref] : 1;
    const octave = _soundPitchOctave[ref] != null ? _soundPitchOctave[ref] : 0;
    const el = getOrCreateSoundEl(ref);
    el.playbackRate = speed;
    el.pitchOctave = octave;
}

