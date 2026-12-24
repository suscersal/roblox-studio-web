# Roblox Studio reference (from a real Studio install)

Notes taken from an unpacked Windows install of Roblox Studio (`Roblox_studio_1.rar`, ~478 MB,
11 479 files, folder `Roblox studio/`). The binaries and assets are **not** stored in this repo;
only distilled documentation, one generated data file and the tool that regenerates it.

Purpose: a ground truth to check the emulator against ("do it like real Studio, no inventions").

## What is in the install

| Path in the install | Size | Contents | Useful for |
|---|---|---|---|
| `ReflectionMetadata.xml` | 0.4 MB | 428 classes: category, Explorer order/icon index, preferred parent, Insertable/Browsable/Deprecated, per-property slider ranges (`UIMinimum/UIMaximum/UINumTicks`), descriptions | Explorer sorting, Add dialog, Properties slider limits. See [data/class-metadata.json](data/class-metadata.json) |
| `ExtraContent/scripts/PlayerScripts/StarterPlayer/PlayerModule/` | 141 files | **Real Lua source** of `PlayerModule`: `ControlModule` (keyboard, DynamicThumbstick, TouchJump, ClickToMove, vehicle), `CameraModule` (ClassicCamera, Invisicam, ZoomController + Popper, MouseLockController, TransparencyController) | Play-mode controls and camera parity |
| `ExtraContent/scripts/PlayerScripts/StarterPlayerScriptsCommon/RbxCharacterSounds.lua` | small | Default character sounds (footsteps, jump, land, swim, climb) | Character audio |
| `ExtraContent/scripts/PlayerScripts/StarterPlayerScripts_old/` | | Legacy CameraScript / ControlScript | Reference for legacy behaviour |
| `ExtraContent/scripts/CoreScripts/` | 2 842 files | Real Lua source of CoreScripts: `BackpackScript.lua` (hotbar), `PlayerList`, `TopBar`, `Chrome`, `Settings`, `InGameMenu`, `DevConsole`, `Server/ClientChat`+`ServerChat`, `InGameChat/BubbleChat`, `EmotesMenu`, `PlayingSounds.lua`, `VoiceChat`, `PublishAssetPrompt` ... | Default CoreGui behaviour (hotbar, player list, chat, bubble chat) |
| `ExtraContent/scripts/CoreScripts/Modules/ProximityPromptsTests/` | 3 files | Behavioural **tests** of ProximityPrompt (visibility, exclusivity, hold, click, touch) | Exact semantics, see [proximityprompt-behavior.md](proximityprompt-behavior.md) |
| `ExtraContent/models/` | 18 MB | `DataModelPatch.rbxm` (18 MB), `ServerCoreScripts.rbxm`, avatar context menu arrow, accessory ring | Binary models, not inspected in depth |
| `StudioContent/models/` | 26 files | Rig builder (`AnthroRigs.rbxm`, Blocky/Mannequin/Rthro rig data), mannequins, windhose, ViewSelector meshes, AnimationEditor GUI | Test rigs and reference models |
| `StudioContent/textures/`, `ExtraContent/textures/`, `PlatformContent/pc/textures/` | ~1 700 PNG | Studio UI icons (Toolbox, Terrain tools, Animation editor, ...), core textures | Icons for Explorer/Toolbox/Add dialog |
| `BuiltInPlugins/`, `BuiltInStandalonePlugins/` | 2 x ~100 MB | `.rbxm` with the Studio plugins (Explorer, Properties, Assistant, Ribbon, ...). Compiled/optimised, not readable text | Assistant plugin was unpacked/captured, see [assistant-api.md](assistant-api.md); other plugins not inspected |
| `SystemMenu.xml`, `StartPageSystemMenu.xml` | 14 KB / 2 KB | Real menu bar structure, see below | File/Edit/View menu layout |
| `ComponentTypes.d.luau` | 39 KB | Generated Luau types of Studio's internal component framework | Not relevant to the emulator |
| `shaders/`, `StudioFonts/`, `RobloxStudioBeta.exe`, `*.dll`, Qt5 | | Native part of Studio | Not usable |
| `StudioMCP.exe` | 10 MB | Studio's built-in MCP server executable | Idea source only; not inspected |

## Findings that matter for the emulator

1. **Explorer order and Add dialog.** `ExplorerOrder` and `ClassCategory` in the metadata are what real Studio uses to order siblings and to group the Insert Object list (`Parts`, `GUI`, `Effects`, `Interaction`, `3D Interfaces`, `Avatar`, ...). 35 classes are `Browsable=false` and 19 `Insertable=false`: they must not appear in the Add dialog. 30 classes are `Deprecated`. `PreferredParent` tells where Studio inserts a new object (e.g. `ProximityPrompt` -> `BasePart`, `Humanoid` -> `Model`, `Part` -> `Workspace`).
2. **Property sliders.** 335 properties carry `UIMinimum`/`UIMaximum`/`UINumTicks`; use them instead of guessing limits in the Properties panel.
3. **Real PlayerModule source** is available, so camera zoom/Popper, ClickToMove, DynamicThumbstick and TouchJump behaviour can be ported 1:1 instead of approximated.
4. **ProximityPrompt semantics** are specified by the tests (see the dedicated page). The default prompt UI script itself (`ProximityPrompt.lua`, the one that builds the `ProximityPrompts` ScreenGui with `Prompt`/`Indicator` BillboardGuis) is **not** present as a loose `.lua` file; it is probably packed inside one of the `.rbxm`/`.rbxp` files (not checked).
5. **Menu bar.** `SystemMenu.xml` defines the real File menu order: New, Open, Open Recent (submenu), separator, Close, separator, Import 3D/Mesh importer, Insert from File, Export Place, separator, Save, Save As, Save to Roblox (+With Notes/As), separator, Publish to Roblox (+As), separator, Download a Copy, separator, Game Settings, Avatar Settings, Creator Config, separator, Studio Settings, Beta Features, ... Items can be gated by `fflag`/`internal` attributes.

6. **Assistant API.** The built-in Assistant plugin posts conversation turns to
   `https://apis.roblox.com//studio-assistant/v1/conversation` (empty `200` ACK) and receives streamed
   `message_start` / `content_start` / `content_delta` / `content_end` / `message_delta` / `message_stop`
   events as `AssistantPlugin` notifications on the shared userhub SignalR WebSocket
   (`realtime-signalr.roblox.com`). Threads/messages are stored with `POST /studio-assistant/v1/threads…`.
   See [assistant-api.md](assistant-api.md) for the captured request/response schemas, all 42 `studio_*`
   tool definitions and tool-call flow.

See also: [web-endpoints.md](web-endpoints.md) (server/web endpoints, incl. native publish/save/Team Create strings from the exe), [api-surface.md](api-surface.md) (services/methods/endpoints used by Studio's Lua), [assistant-api.md](assistant-api.md) (internal Studio Assistant API captured from a real session), [proximityprompt-behavior.md](proximityprompt-behavior.md) and [publishing-api.md](publishing-api.md) (publish endpoints of the editor clone and the Roblox Open Cloud / Studio session cookie publish they call). The full local HTTP API dump (113 routes) is in [../api-dump.md](../api-dump.md) / [../api-dump.json](../api-dump.json), regenerated with `python3 tools/dump_api.py`. The external API catalogue this repository calls (Roblox web/Open Cloud, GitHub, assistant providers, CDNs, DoH, CI downloads; native exe strings and reference-only endpoints kept separate, with the implemented Material Generator and Studio Assistant conversation subset counted separately) is [../roblox-api.md](../roblox-api.md) / [../roblox-api.json](../roblox-api.json), regenerated with `python3 tools/dump_roblox_api.py`.

## Regenerating the data

```bash
python3 tools/extract_reflection_metadata.py "<Roblox studio>/ReflectionMetadata.xml" \
        docs/studio-reference/data/class-metadata.json class_metadata.py
```

`class_metadata.py` (compact subset, generated) is what `app.py` imports; it backs `GET /api/class_meta`,
which the Add dialog uses to group classes by Studio's `ClassCategory` (ordered by `ExplorerOrder`).
Filter: has a category, not a service, not `Insertable=false` / `Browsable=false` / `Deprecated`, not FFlag-gated,
plus a hand-kept `_ADD_NOT_CREATABLE` set in `app.py` for abstract classes the metadata cannot flag.

## Not covered / unverified

- Contents of the `.rbxm`/`.rbxp` files (DataModelPatch, other built-in plugins) were not opened; only the
  Assistant plugin was unpacked (see [assistant-api.md](assistant-api.md)).
- The `.lua` files are source text but belong to Roblox; they are only read for reference and are not copied into this repo.
- Everything is one Studio build; other versions may differ.
