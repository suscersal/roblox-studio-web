# Studio Assistant API (internal)

Notes from a **live capture of Roblox Studio's built-in Assistant** (build `0.751.0.7511598`, Assistant plugin
OTA `25302`, `AssistantVersion: d22a128`) on 2026-12-23, made with mitmproxy against a signed-in Studio session.
The plugin is `BuiltInStandalonePlugins/Optimized_Embedded_Signature/Assistant.rbxm` (zstd-compressed chunks);
the HTTP schemas below were verified from the captured requests/responses, and the streaming protocol from the
captured SignalR frames. Where a path is only visible in plugin strings it is marked as such.

> **This is an internal Studio API, not a public or Open Cloud API.** It relies on the Studio session cookie
> (`.ROBLOSECURITY`), is undocumented by Roblox and can change without notice. `roblox-studio-web` implements only a
> text/thinking subset of `POST /studio-assistant/v1/conversation` plus the userhub SignalR stream (`POST /api/assistant/chat`,
> preset `roblox://studio-assistant`); the other endpoints and tools on this page remain reference ground truth for future
> compatibility work. Never copy real cookie/CSRF values into docs, logs or commits.

## 1. Endpoints

All paths are under `https://apis.roblox.com/studio-assistant`. The legacy conversation builder in this build
actually produced a double slash (`https://apis.roblox.com//studio-assistant/v1/conversation`); it is shown
as captured.

| Method | URL | Status | Purpose |
|---|---|---|---|
| `GET` | `/studio-assistant/v1/skills/assets?limit=100` | captured | List skill assets. Response: `{"assets":[],"cursor":null}`. |
| `POST` | `//studio-assistant/v1/conversation` | captured | Send one LLM turn (or a tool-result continuation). Returns `200` with `content-length: 0` and an empty body; the model output arrives as SignalR notifications (section 4). |
| `POST` | `/studio-assistant/v1/threads?placeId={placeId}` | captured | Upsert thread summary metadata (`threads[]`). Response `{}`. |
| `POST` | `/studio-assistant/v1/threads/{threadId}` | captured | Upload messages/contents of a thread. Response `{}`. |
| `POST` | `/studio-assistant/v1/threads` | plugin client only | OpenAPI storage client also has `GET /v1/threads?placeId=&cursor=&limit=` and `POST /v1/threads`; captured legacy traffic used the two endpoints above. |
| `DELETE` | `/studio-assistant/v1/threads/{threadId}` | plugin client only | Delete a stored thread. |
| `GET`/`POST` | `/studio-assistant/v1/threads/{threadId}/messages` | plugin client only | Message storage client (`GetMessagesAsyncResponse` / `UploadMessagesAsyncRequest`). |
| `GET`/`POST`/`DELETE` | `/studio-assistant/v1/skills/assets`, `/skills/assets/{assetId}` | plugin client only | Skill asset storage (`OpenApiMcpAssistantStorageApi`); the plugin adds a `Roblox-Api-Key` header in this client. Only the `GET` list was captured. |
| `POST` | `/studio-assistant/v1/conversation:sse` | plugin client only | OpenAPI variant of the conversation endpoint, selected when `FFlagAssistantUseNewOpenAPIClients2` is enabled (it was `False` in this capture). |
| `POST` | `/studio-assistant/v1/subagent-conversation`, `.../subagent-conversation:sse` | plugin client only | Subagent conversations (`FStringSubagentURLOverride` overrides the URL). |
| `POST` | `/studio-assistant/v1/system-prompt` | plugin client only | `SystemPromptRequest` / `postGetSystemPromptV1SystemPromptPostAsync`. |

The plugin bundle also contains a generic OpenAPI client for `POST /api/v1/responses` and
`GET /api/v1/responses/{responseId}` with headers `robloxctx-rcc`, `roblox-universe-id`,
`robloxctx-authenticated-userid`, `roblox-place-id`, `roblox-game-id`, `idempotency-key`. It was not observed
in Assistant traffic; treat it as an internal Studio OpenAPI client, not as a confirmed Assistant endpoint.

### Authentication and headers (captured)

```http
Cookie: .ROBLOSECURITY=<studio session cookie>
X-CSRF-TOKEN: <csrf token>
Roblox-Place-Id: <placeId>
Roblox-Universe-Id: <universeId>
PlayerCount: 0
Requester: Client
Content-Type: application/json
Cache-Control: no-cache
Accept: */*
Accept-Encoding: deflate, gzip, zstd
User-Agent: RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)
traceparent: 00-<trace-id>-<span-id>-<flags>
Connection: keep-alive
```

The `GET /skills/assets` request used the same cookie and trace/telemetry headers but no
`Roblox-Place-Id`/`Roblox-Universe-Id`/`X-CSRF-TOKEN`. Responses are JSON (often `content-encoding: zstd`,
chunked, `content-type: application/json; charset=utf-8`) and include rate-limit headers such as
`x-ratelimit-limit: 2000, 2000;w=3600, 2000;w=86400`, `x-ratelimit-remaining`, `x-ratelimit-reset`.
The captured `POST .../conversation` responses returned in ~60–110 ms (`x-envoy-upstream-service-time`).

## 2. `POST //studio-assistant/v1/conversation` — request

Top-level JSON body (captured):

| Field | Type | Observed | Meaning |
|---|---|---|---|
| `isDebugMode` | boolean | `true` | Studio build/plugin debug flag. |
| `threadId` | UUID string | | Conversation thread. |
| `useAgenticMode` | boolean | `false` on a normal user turn; `true` on the automatic tool-result continuation | Passed through as the mode for the turn. |
| `messageId` | UUID string | same value reused in the tool-result continuation | Message/turn identifier. |
| `requestId` | UUID string | new UUID for every `POST` | Correlates every SignalR notification of this response; matches the `requestId` inside streamed events. |
| `conversation` | object | see below | `system`, `tools`, `llm_config`, `messages`. |
| `newQuotaChecking` | boolean | `true` | Quota-checking mode. |
| `firstMessage` | boolean | `true` for a new user turn, `false` for an automatic tool-result continuation | Not "first message in the thread": the test sent several user turns and each new user turn had `true`. |

### `conversation` object

| Field | Type | Observed |
|---|---|---|
| `system` | string | `""` in the captured requests. System reminders are injected as extra text blocks in user messages. |
| `tools` | array | 42 tool definitions, each `{"name":"studio_…","description":"…","input_schema":{JSON Schema}}`. It uses `input_schema` (not OpenAI's `function` wrapper). |
| `llm_config` | object | `{"parallel_tool_calls":true,"model":"auto","max_tokens":16000,"thinking_mode":"auto"}`. |
| `messages` | array | `[{"role":"user"|"assistant","content":[block,…]},…]` in chronological order. |

A minimal request looks like this (the real `tools` array has all 42 tools):

```json
{
  "isDebugMode": true,
  "threadId": "<thread-uuid>",
  "useAgenticMode": false,
  "messageId": "<message-uuid>",
  "conversation": {
    "system": "",
    "tools": [
      {
        "name": "studio_save_place",
        "description": "Saves the place open in Roblox Studio, the same way the user pressing Ctrl+S would. Never publishes.",
        "input_schema": {
          "type": "object",
          "required": [],
          "properties": {
            "notes": {"type": "string", "description": "Optional title for this save in the place's version history."}
          }
        }
      }
    ],
    "llm_config": {
      "parallel_tool_calls": true,
      "model": "auto",
      "max_tokens": 16000,
      "thinking_mode": "auto"
    },
    "messages": [
      {
        "role": "user",
        "content": [
          {"type": "text", "text": "Say hi in one word."},
          {"type": "text", "text": "<system_reminder>The user has disabled these Roblox skills, so do not use them: rbx-convert-to-streaming, rbx-input-action-system, rbx-luau-heap-profiling, rbx-process-receipt-misuse.</system_reminder>"},
          {"type": "text", "text": "<system_reminder>- Current Studio Mode: Edit\n- Available DataModels: Edit\n- Focused DataModel in the viewport: Edit</system_reminder>"}
        ]
      }
    ]
  },
  "requestId": "<request-uuid>",
  "newQuotaChecking": true,
  "firstMessage": true
}
```

### Content block shapes

Seen in captured requests/history:

- Plain text: `{"type":"text","text":"…"}`. A user message normally has three text blocks: the prompt plus
  two `<system_reminder>…</system_reminder>` blocks (disabled skills and current Studio mode/DataModels).
- Thinking (assistant history): `{"type":"thinking","thinking":"…","signature":""}`. In the captured history
  the thinking block and the text block were stored as separate assistant messages with one block each.
- Tool call (assistant): `{"type":"tool_use","id":"call_…","name":"studio_execute_luau","input":{"datamodel_type":"Edit","code":"return #workspace:GetChildren()"}}`.
- Tool result (user continuation): not the Anthropic shape; Studio sends:

  ```json
  {
    "type": "tool_result",
    "startTime": 1798027917397,
    "name": "studio_execute_luau",
    "startTimeAfterConfirmation": 1798027917397,
    "isError": false,
    "id": "call_540c1846c97247a6aa5359b1",
    "content": [{"type": "text", "text": "4"}]
  }
  ```

  `id` is the tool-use call id; timestamps are Unix ms. The follow-up request has the same `threadId` and
  `messageId`, `firstMessage: false`, `useAgenticMode: true`, appends the assistant `tool_use` message and
  the user `tool_result` message, and carries a new `requestId`.
- Images: the plugin's converter supports `{"type":"image","source":{"type":"base64","media_type":"…","data":"…"}}`
  (and `mimeType` on the Claude conversion side), but no image turn was captured here.

### Captured tool catalog (42 tools)

The definitions are sent by the client on every conversation request. `datamodel_type` values are `Edit`,
`Client`, `Server`; several tools accept it as a required argument.

| Tool | Required | Other parameters | Purpose (short paraphrase) |
|---|---|---|---|
| `studio_upload_image` | `imagePaths` | | Upload images from local HTTP/img URLs to Roblox Asset Server; map imagePath → assetId. |
| `studio_search_game_tree` | `datamodel_type` | `path`, `head_limit`, `instance_type`, `keywords`, `max_depth` | Explore the game hierarchy with flat JSON filters. |
| `studio_script_search` | `keywords`, `datamodel_type` | | Fuzzy search scripts by name. |
| `studio_skill` | `skill_name` | | Retrieve detailed skill/reference knowledge. |
| `studio_multi_edit` | `file_path`, `edits`, `datamodel_type` | `className` | Apply multiple edits to one script; can create scripts. |
| `studio_get_console_output` | | | Read the Studio output/console log. |
| `studio_user_mouse_input` | `actions`, `datamodel_type` | `plugin_gui_id` | Send mouse actions (move/click/scroll/wait). |
| `studio_auto_setup_avatar` | | `enable_additional_head_processing`, `reduce_triangles`, `non_humanoid_rigging`, `r15_plus`, `decal_to_dynamic_head`, `setup_type`, `instance_path`, `align_front_angle`, `classifications`, `async` | Rig a static Model as an R15 avatar. |
| `studio_from_history` | `key`, `type` | | Recall content from compacted conversation history. |
| `studio_complete_todo_items` | `indices` | | Mark persistent plan todo items completed (1-based indices). |
| `studio_ask_questions` | `questions` | `skipReview` | Ask the user structured questions and collect answers. |
| `studio_execute_luau` | `code`, `datamodel_type` | `timeout` | Execute Luau on Studio's main thread and return its result. |
| `studio_inspect_instance` | `path`, `datamodel_type` | | Inspect an instance's properties, attributes and children. |
| `studio_store_image` | `filePath` | | Load a local image and return an `IMAGEID_<id>` URI. |
| `studio_http_get` | `url` | `return_full`, `context_lines`, `query` | HTTP GET content, optionally searching it for a keyword. |
| `studio_character_navigation` | `datamodel_type` | `x`, `y`, `z`, `speed_multiplier`, `instance_path` | Navigate the playtest character to a position or instance. |
| `studio_list_plugin_actions` | | | List Studio toggle actions (plugins/settings/tools) with ids and state. |
| `studio_list_plugin_guis` | | | List visible plugin GUIs/widgets. |
| `studio_save_place` | | `notes` | Save the open place like Ctrl+S; never publishes. |
| `studio_script_read` | `target_file`, `datamodel_type` | `start_line_one_indexed`, `end_line_one_indexed_inclusive`, `should_read_entire_file` | Read a script with line numbers. |
| `studio_generate_animation_from_video` | `video_path`, `datamodel_type` | `instance_path` | Convert a local `.mp4`/`.mov` video into a `KeyframeSequence`. |
| `studio_start_stop_play` | `is_start` | | Start/stop a playtest. |
| `studio_create_skill` | `skill_name`, `skill_description`, `skill_body` | | Create and publish a custom skill. |
| `studio_subagent` | `task`, `description`, `subagent_type` | | Launch a specialized subagent. |
| `studio_get_studio_state` | | | Get play state and available DataModel types. |
| `studio_generate_texture` | | `model`, `keepExistingUv`, `textPrompt`, `async`, `instance_path`, `hintImage` | AI re-texture a MeshPart/Model. |
| `studio_generate_scene` | | `textPrompt`, `images`, `boundingBoxSize`, `boundingBoxPosition`, `useMeshGen`, `async` | AI-generate a scene from prompt/images. |
| `studio_open_plugin` | `plugin_id`, `item_id` | `plugin_type`, `data_model`, `open` | Toggle a Studio plugin action/window. |
| `studio_script_grep` | `query`, `datamodel_type` | | Search all script contents (capped at 50 matches). |
| `studio_wait_job_finished` | `jobId` | `timeout` | Wait for a background job to reach a terminal state. |
| `studio_generate_procedural_model` | `prompt` | `attachedImageUri`, `partNames`, `async`, `segmentation` | Create a ProceduralModel from a prompt/image. |
| `studio_generate_animation` | | `textPrompt`, `datamodel_type`, `duration`, `instance_path`, `inputAssetId` | Generate an R15+ animation or upscale an R6 animation. |
| `studio_segment_mesh` | `parts` | `instance_path` | Split a mesh into up to 5 named sub-parts. |
| `studio_update_plan` | `planId` | `completeDescription`, `todo`, `summary`, `title` | Update an existing persistent plan. |
| `studio_generate_material` | `materialPattern`, `materialId`, `baseMaterial`, `materialDescription` | `async` | Generate a material variant and return its `BaseMaterial`/`Name`. |
| `studio_generate_avatar` | `textPrompt` | `attachedImageUri`, `async`, `r15Plus`, `avatarName`, `dynamicHead`, `pipelineName` | Generate and insert a rigged R15 avatar. |
| `studio_user_keyboard_input` | `actions`, `datamodel_type` | `plugin_gui_id` | Send keyboard/text input during a playtest or to a plugin window. |
| `studio_video_capture` | `is_start`, `datamodel_type` | | Start/stop recording playtest video. |
| `studio_generate_mesh` | | `maxTriangles`, `partNames`, `size`, `textPrompt`, `segmentation`, `async`, `hintImage` | Generate a textured 3D mesh from text/image. |
| `studio_search_asset` | | `tags`, `verifiedCreatorsOnly`, `excludeSources`, `maxPriceCents`, `maxResults`, `facets`, `groupId`, `includeSources`, `scope`, `groupName`, `audioMinDuration`, `audioMaxDuration`, `priceFilter`, `query`, `minPriceCents`, `assetType` | Search Creator Store and Creator Inventory assets. |
| `studio_edit_skill` | `skill_name` | `new_name`, `new_description`, `new_skill_body` | Edit a user-created skill. |
| `studio_insert_asset` | `assetId`, `datamodel_type` | `parentPath`, `assetName`, `assetType` | Insert an asset by numeric Roblox asset ID. |

## 3. HTTP response and delivery model

`POST //studio-assistant/v1/conversation` returns immediately:

```http
HTTP/1.1 200 OK
content-length: 0
server: public-gateway
x-envoy-upstream-service-time: 95
x-ratelimit-limit: 2000, 2000;w=3600, 2000;w=86400
x-ratelimit-remaining: 1996
...
```

(no response body). The actual model output is **pushed over the already-open SignalR WebSocket** to
`wss://realtime-signalr.roblox.com/userhub/?id=…` (the same userhub connection Studio uses for Roblox
notifications, authenticated with the Studio session; it is opened during startup). This is why a proxy capture
of the HTTP endpoints alone shows empty conversation responses: the streamed events live on the WebSocket.

### SignalR framing

Messages are JSON records terminated by `\x1e` (SignalR JSON protocol). Startup handshake observed:

- client → `{"protocol":"json","version":1}\x1e`
- server → `{}\x1e`
- server sends subscription status updates and periodic keep-alives (`{"type":6}\x1e` ping frames).

Assistant events are SignalR invocation messages (`type: 1`) with target `notification`. The first argument
is `"AssistantPlugin"`, the second is a **JSON string** with the event envelope, and the third is `"0"`:

```
{"type":1,"target":"notification","arguments":["AssistantPlugin","{\"event\":{\"type\":\"message_start\",\"message\":{\"role\":\"assistant\",\"content\":[]},\"metadata\":{\"agenticMode\":true,\"modelName\":\"Assistant/glm53-b200-nvfp4-iter44-pd-mcha-prod1\"}},\"sequenceNumber\":0,\"requestId\":\"<request-uuid>\",\"RealtimeMessageIdentifier\":\"234903560\"}","0"]}\x1e
```

Inner event envelope fields:

- `event`: the event object (table below).
- `sequenceNumber`: integer starting at `0` for each response and incrementing by 1; the plugin orders events
  and has gap-recovery logic (flags `FFlagAssistantLLMNotificationGapRecovery`,
  `FIntAssistantLLMNotificationGapRecoverySeconds`; warning string `[StudioLLMRequest] notification seq=%* never arrived…`).
- `requestId`: matches `requestId` from the `POST /conversation` body.
- `RealtimeMessageIdentifier`: string of digits (appears to be a per-message server id; not needed for
  correlation in the captured logic).

### Stream event types

| `event.type` | Payload (captured) | Meaning |
|---|---|---|
| `message_start` | `{"message":{"role":"assistant","content":[]},"metadata":{"agenticMode":true,"modelName":"…"}}` | Response starts; `metadata.modelName` is the routed model (`Assistant/…`). |
| `content_start` | `{"contentId":0,"contentBlock":{…}}` | Starts a content block: `{"type":"text","text":""}`, `{"type":"thinking","thinking":"","signature":""}`, or `{"type":"tool_use","id":"call_…","name":"studio_…","input":{}}`. |
| `content_delta` | `{"contentId":0,"delta":{…}}` | Appends to the current block. Deltas: `{"type":"text_delta","text":"…"}`, `{"type":"thinking_delta","thinking":"…","signature":"…"}`, `{"type":"json_delta","jsonDelta":"<partial JSON string>"}`. The adapter maps Anthropic `input_json_delta`/`partial_json` to `json_delta`/`jsonDelta`; tool arguments arrived as a single `json_delta` string in the test. |
| `content_end` | `{"contentId":0}` | Closes the block. |
| `message_delta` | `{"delta":{"stopReason":"…"}}` | Final stop reason. Observed: `tool_use`, `message_end`. The adapter also maps/uses `end_turn`, `pause_turn`, `max_tokens`, `token_limit`, `stop_sequence`, `refusal`, `safety_filter` (see string constants in the plugin). |
| `message_stop` | `{}` | Terminal event for the response. |
| error events | not captured | Plugin strings mention `stream_error`, `error` (`error.detail`), `input_token_limit_error`, `user_cancelled`, `client_error`. |

`contentId` is a 0-based index of the content block within this assistant message.

#### Example: plain text answer

Sequence of inner envelopes (abridged):

```
seq 0  message_start  {"message":{"role":"assistant","content":[]},"metadata":{"agenticMode":true,"modelName":"…"}}
seq 1  content_start  {"contentId":0,"contentBlock":{"type":"thinking","thinking":"","signature":""}}
seq 2  content_delta  {"contentId":0,"delta":{"type":"thinking_delta","thinking":"Simple request.","signature":""}}
seq 3  content_end    {"contentId":0}
seq 4  content_start  {"contentId":1,"contentBlock":{"type":"text","text":""}}
seq 5  content_delta  {"contentId":1,"delta":{"type":"text_delta","text":"1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20"}}
seq 6  content_end    {"contentId":1}
seq 7  message_delta  {"delta":{"stopReason":"message_end"}}
seq 8  message_stop   {}
```

#### Example: tool call

```
seq 0  message_start  ...
seq 1  content_start  {"contentId":0,"contentBlock":{"type":"tool_use","id":"call_…","name":"studio_execute_luau","input":{}}}
seq 2  content_delta  {"contentId":0,"delta":{"type":"json_delta","jsonDelta":"{\"code\": \"return #workspace:GetChildren()\", \"datamodel_type\": \"Edit\"}"}}
seq 3  content_end    {"contentId":0}
seq 4  message_delta  {"delta":{"stopReason":"tool_use"}}
seq 5  message_stop   {}
```

The plugin executes the tool locally in Studio (for `studio_execute_luau` the Luau ran in Edit DataModel and
returned `4`), then posts a second `POST /conversation` with the tool result (section 2). That follow-up
produced a normal text stream ending in `message_end` (`text_delta` `"4"`).

## 4. Thread storage

After a response, the plugin saves the thread through two POSTs (observed ~17–45 s after the turn in this
capture; the trigger is a client-side debounce, not part of the request schema). All timestamps are Unix
milliseconds (UTC). Both endpoints return `{}`.

### `POST /studio-assistant/v1/threads?placeId={placeId}`

```json
{
  "threads": [
    {
      "threadId": "<thread-uuid>",
      "title": "Say hi in one word.",
      "isPinned": false,
      "createdUtc": 1798026989847,
      "updatedUtc": 1798027928086,
      "lastActivityUtc": 1798027928086
    }
  ]
}
```

The title is the first user message (truncated by the client as needed).

### `POST /studio-assistant/v1/threads/{threadId}`

```json
{
  "messages": [
    {
      "messageId": "<message-uuid>",
      "role": "user",
      "contents": [
        {
          "contentId": "<content-uuid>",
          "sequenceNumber": 1,
          "createdUtc": 1798027761122,
          "updatedUtc": 1798027928086,
          "mcpVersion": "2025-11-25",
          "mcpContent": "{\"type\":\"text\",\"text\":\"Count from 1 to 20 separated by spaces.\",\"_meta\":{\"roblox_studio_assistant\":{\"base\":{\"type\":\"Text\"},\"widget\":[]}}}"
        }
      ],
      "metadata": "[]",
      "createdUtc": 1798027761122,
      "updatedUtc": 1798027928086,
      "threadId": "<thread-uuid>"
    }
  ]
}
```

Notes on the stored shapes (captured):

- `metadata` is a JSON **string** (`"[]"`) in the tested build; `mcpContent` is also a JSON string.
- User/assistant text items have `_meta.roblox_studio_assistant.base.type` of `"Text"`; thinking items use
  `"Thinking"` with `widget:{"signature":""}`; widget is `[]` for plain text.
- Stored tool blocks inside `mcpContent` use MCP-style shapes and stripped tool names:
  - `tool_use`: `{"id":"call_…","type":"tool_use","name":"execute_luau","input":{"datamodel_type":"Edit","code":"…"}}`
  - `tool_result`: `{"content":[{"type":"text","text":"4"}],"type":"tool_result","isError":false,"toolUseId":"call_…"}`
    (`toolUseId` camelCase here, unlike the `id` used in conversation requests; the `studio_` prefix is
    normalized away in stored history).
- An assistant message saved after a tool round contained thinking + text contents in one message and
  tool_use/tool_result/text contents in another message in the captured payload; the client's local message
  grouping is not required to understand the storage schema.

## 5. Capture notes and open questions

- **How the panel was exposed.** In this build the Window menu item is gated by
  `FFlagStudioRaiseAssistantVisibility` (`False` in the downloaded `StudioAppSettings.json`); setting it to
  `True` in the local settings cache and restarting Studio exposed the Assistant panel, which was then
  driven through the UI/noVNC while mitmproxy captured HTTP and the WebSocket.
- **Not captured / unverified:** `:sse` variants, subagent conversations, `/system-prompt`, skills upload/delete,
  thread list/delete/messages GET, image/attachment blocks, error event payloads, API-key auth for the storage
  client, and the `/api/v1/responses` OpenAPI client. Their paths/shapes above come from strings in the packed
  `Assistant.rbxm` and should be re-captured before relying on them.
- The stream is a **shared userhub SignalR connection**, not a per-request WebSocket. Do not filter only by URL
  when testing: parse `target == "notification"` and `arguments[0] == "AssistantPlugin"`, then correlate the
  inner JSON `requestId` with the conversation request. Keep `\x1e` framing intact.
- All secrets (`.ROBLOSECURITY`, `X-CSRF-TOKEN`, session ids) are deliberately redacted here; the captured
  test traffic belongs to a test account/place and is not committed.
