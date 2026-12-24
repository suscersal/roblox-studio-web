# roblox-studio-web — external API dump

> Generated from the curated catalogue in `tools/dump_roblox_api.py`. Do not edit by hand: edit the generator and re-run it.
> Machine-readable copy: `docs/roblox-api.json`. Local Flask routes: [`api-dump.md`](api-dump.md).

- Catalogue groups: **8**, external endpoints: **59**; implemented separate-section endpoints: **5** (Material Generator **4**, Studio Assistant **1** of **7**); total external endpoints including them: **64**
- Application base URL in local docs: `http://127.0.0.1:47182`
- Scope: HTTP calls made by this repository at runtime, in frontend JS, standalone helper scripts, Android sources, maintenance scripts and CI. The **8** catalogue groups / **59** grouped endpoints cover the general catalogued calls. Implemented reference APIs are kept in separate sections at the end and counted separately: Material Generator (**4** Open Cloud endpoints) and the implemented Studio Assistant conversation endpoint plus SignalR stream (**1** of **7** captured endpoints). Native Roblox Studio executable strings and non-implemented reference endpoints are kept in separate sections and are not repository calls.
- URLs are templates: `{...}` marks path/query placeholders, `[&...]` optional parameters. Credentials are sent only to the stated host; responses are JSON unless Content-Type says otherwise.

## Credentials

### `roblox-cookie` — .ROBLOSECURITY session cookie

- Stored in: `roblox_auth.json in RSW_DATA_DIR or next to app.py`, `Android: saved by RobloxLoginActivity / MainActivity`
- Format: `{"cookie": ".ROBLOSECURITY=<value>"}`
- Header: `Cookie: .ROBLOSECURITY=<value>`
- Used for: cookie AssetDelivery (places/assets), signed-in Roblox web APIs (users, groups, develop, thumbnails), Studio-session publish/save PATCH and operation poll, cookie fallback for Open Cloud universes and Toolbox, Material Generator fallback (/api/material/*, asset-generation scopes), Studio Assistant chat via /api/assistant/chat (conversation POST + userhub SignalR stream), CSRF token retrieval via auth.roblox.com/v2/logout
- Never: Returned to the browser or written to logs.

### `roblox-api-key` — Open Cloud API key

- Stored in: `ROBLOX_API_KEY environment variable (wins)`, `roblox_apikey.json in RSW_DATA_DIR or next to app.py`
- Format: `{"api_key": "<secret>"}`
- Header: `x-api-key: <secret>`
- Used for: universes/v1 publish versions, asset-delivery-api AssetDelivery metadata, cloud/v2 universes GET/PATCH and :restartServers, toolbox-service Creator Store search/details, Material Generator (/api/material/*, asset-generation scopes)
- Never: Returned to the browser; GET /api/roblox/api-key returns only hasKey and last4.

### `github-token` — GitHub token (collab Git via API, release cleanup)

- Stored in: `collab-git config in RSW_DATA_DIR (per-room token)`, `GITHUB_TOKEN / GH_TOKEN for .github/scripts/cleanup-releases.py`
- Format: `"personal access token or fine-grained token"`
- Header: `Authorization: Bearer <token>`
- Used for: JSON collab repository Contents API, cleanup-releases.py listing/deleting releases and tags
- Never: Returned to the browser; status masks the remote token/address.

### `assistant-key` — OpenAI-compatible provider API key

- Stored in: `RSW_ASSISTANT_CONFIG or ~/.rsw_assistant.json`
- Format: `{"base_url": "https://...", "api_key": "<secret>", "model": "<id>"}`
- Header: `Authorization: Bearer <secret> (only if set)`
- Used for: assistant /models list, assistant /chat/completions streaming
- Never: Returned by /api/assistant/config (only has_key boolean).

## Assistant provider presets

The assistant base URL is configurable; the frontend offers these presets (`assistant.js`) and always calls `{base_url}/models` and `{base_url}/chat/completions` with OpenAI-compatible JSON.

| Provider | Base URL | Default |
|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | yes |
| Groq | `https://api.groq.com/openai/v1` | no |
| Mistral | `https://api.mistral.ai/v1` | no |
| Ollama (local) | `http://localhost:11434/v1` | no |
| Polza.ai | `https://polza.ai/api/v1` | no |

## Summary

| Group | Endpoints |
|---|---:|
| Publishing & place versions | 5 |
| Account & session | 4 |
| Assets, thumbnails & avatars | 10 |
| Experiences & development | 8 |
| Open Cloud: Toolbox & experience settings | 5 |
| Assistant (OpenAI-compatible provider) | 2 |
| GitHub API, raw files & releases | 10 |
| Web pages, DNS-over-HTTPS, frontend libraries & build downloads | 15 |
| Material Generator (implemented reference, separate section) | 4 |
| Studio Assistant API (internal; implemented 1 of 7, separate section) | 1 |
| Native Studio exe strings (separate) | 98 listed strings |

Implemented separate-section endpoints: **5**; total external endpoints including them: **64**.

## Workflows — local route ↔ external endpoint

Each workflow maps a local Flask route to the external endpoint IDs it calls. Workflow endpoints are the same curated endpoints listed in the groups and separate implemented-reference sections of this document; they are not counted twice.

### publish-save — Publish / Save a place to Roblox

Upload the current scene (.rbxl) as a Published version or Saved cloud version, with Open Cloud API key first and the legacy Studio cookie session as fallback.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `POST /api/publish (api_publish)` | `opencloud-publish-place` | Key path: POST universes/v1/{universeId}/places/{placeId}/versions?versionType=Published|Saved; HTTP 200 only, body not parsed. |
| `POST /api/publish cookie fallback (api_publish / _cookie_publish_place)` | `place-universe-resolve`, `cookie-asset-get`, `cookie-publish-patch`, `cookie-operation-poll` | Universe ID resolved if omitted; Saved does a pre-check GET assets/user-auth/v1/assets/{placeId}; multipart PATCH returns operationId; polled every 2 s up to 180 s. |

### open-place — Open a Roblox place / experience

Download place bytes by assetId or universe, with Open Cloud first (key) then the account cookie fallback.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `POST /api/open/place (api_open_place)` | `place-universe-resolve`, `assetdelivery-cookie`, `opencloud-asset-delivery-meta`, `opencloud-signed-cdn` | Resolves universeId for recents; cookie AssetDelivery tried first when signed in, key path second; otherwise key first, cookie fallback. |

### asset-proxy-export-rbxm-mesh — Asset proxy, export and rbxm-mesh download

Serve arbitrary asset bytes (/api/asset-proxy), .rbxm export (/api/asset-export) and mesh rbxm (/api/asset-rbxm-mesh) via Open Cloud asset-delivery metadata → signed CDN, cookie AssetDelivery fallback, thumbnail image for thumb=1.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/asset-proxy?id (api_asset_proxy)` | `opencloud-asset-delivery-meta`, `opencloud-signed-cdn`, `assetdelivery-cookie`, `thumbnails-assets`, `rbxcdn-thumbnail-image` | Key path first; XML wrappers (Shirt/Pants/Texture/Decal) followed up to 2 levels; thumb=1 falls back to thumbnails-assets then rbxcdn image. |
| `POST /api/asset-export (api_asset_export)` | `opencloud-asset-delivery-meta`, `opencloud-signed-cdn`, `assetdelivery-cookie` | Calls api_asset_proxy internally via test_request_context. |
| `GET /api/asset-rbxm-mesh?id (api_asset_rbxm_mesh)` | `opencloud-asset-delivery-meta`, `opencloud-signed-cdn`, `assetdelivery-cookie` | Calls api_asset_proxy internally via test_request_context. |

### thumbnails-doh — Thumbnails and DNS-over-HTTPS fallback

Resolve thumbnail metadata (assets, user avatars, game icons), fetch the image from rbxcdn, and fall back to DoH (Cloudflare → Google IP → dns.google) when the direct CDN fetch fails.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/roblox/thumb (api_roblox_thumb)` | `thumbnails-assets`, `thumbnails-user-avatar`, `thumbnails-games-icons`, `rbxcdn-thumbnail-image`, `doh-cloudflare`, `doh-google-ip`, `doh-google-dns` | Public Roblox thumbnails API; image fetched via _rbx_get_bytes with Referer https://www.roblox.com/ and Accept image/*, only https + *.rbxcdn2.com allowed. |
| `GET /api/user-thumb (api_user_thumb)` | `thumbnails-user-avatar`, `rbxcdn-thumbnail-image` | 302 redirects to /api/roblox/thumb?u=<imageUrl> instead of exposing the CDN directly. |
| `GET /api/toolbox/thumb/ (api_toolbox_thumb)` | `thumbnails-assets`, `rbxcdn-thumbnail-image` | size=150x150; SVG placeholder on failure. |

### toolbox-creator-store — Toolbox / Creator Store

Search and insert Creator Store assets; Open Cloud API key first, cookie fallback; insert requires the asset to start with <roblox!.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/cloud/toolbox/search (api_cloud_toolbox_search)` | `toolbox-assets-search` | via=api-key|cookie in the local response. |
| `GET /api/cloud/toolbox/asset/<id> (api_cloud_toolbox_asset)` | `toolbox-asset-details` | Passes Roblox JSON through verbatim. |
| `POST /api/cloud/toolbox/insert (api_cloud_toolbox_insert)` | `opencloud-asset-delivery-meta`, `opencloud-signed-cdn`, `assetdelivery-cookie` | First attempt key AssetDelivery metadata → signed CDN; cookie fallback; requires <roblox! prefix. |

### experience-settings-restart — Experience settings and restart

Read/update experience name, description, visibility and device flags; restart servers (API key only).

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/cloud/universe/<id> (api_cloud_universe)` | `cloud-v2-universe-get`, `develop-universe-configuration-get` | Key first (cloud/v2), cookie develop configuration fallback. |
| `PATCH /api/cloud/universe/<id> (api_cloud_universe)` | `cloud-v2-universe-patch`, `develop-universe-configuration-patch`, `develop-universe-activate`, `develop-universe-deactivate` | Cookie fallback maps supported fields; unsupported fields reported in skipped[]. |
| `POST /api/cloud/universe/<id>/restart (api_cloud_universe_restart)` | `cloud-v2-universe-restart` | API key only; local 400 when no key. |

### account-experiences-studio-games — Account, experiences & studio games

Signed-in account identity, user/group experiences and places, place list inside an experience, and studio games by group.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/roblox/me (api_roblox_me)` | `users-authenticated` | Missing/invalid cookie becomes loggedIn:false rather than an error. |
| `GET /api/roblox/experiences (api_roblox_experiences)` | `develop-user-universes`, `groups-user-roles`, `develop-group-universes`, `thumbnails-games-icons` | Up to 30 groups in parallel (6 workers), up to 3 pages each; icons fetched in chunks of 50. |
| `GET /api/roblox/experience/places (api_roblox_experience_places)` | `develop-universes-places` | Lists places inside a universe; marks the root place. |
| `GET /api/roblox/userid (api_roblox_userid)` | `usernames-lookup` | Frontend fetchUserIdByUsername for the avatar-by-username dialog. |
| `GET /api/studio/games (api_studio_games)` | `games-group-games`, `raw-github-studio-games` | GroupId from studio_games.json or remote raw GitHub config; auto mode lists group universes instead. |
| `POST /api/roblox/cookie (api_roblox_cookie_save)` | `users-authenticated`, `auth-logout-csrf` | Verifies the pasted .ROBLOSECURITY; CSRF token obtained via the logout challenge for subsequent cookie writes. |

### plugins — Plugins (.lua/.luau/.rbxm, in-browser fengari)

All /api/plugins* routes are local (file storage + parse_rbxl). The browser runtime executes plugins in fengari with no network — HttpService is explicitly unsupported. Only install_asset reaches Roblox for the asset bytes.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET/POST/DELETE /api/plugins*` |  | plugins.js runs each plugin in its own fengari state; services.HttpService.GetAsync/PostAsync/RequestAsync throw; no HTTP calls from plugins.js. |
| `POST /api/plugins/install_asset (api_plugins_install_asset)` | `opencloud-asset-delivery-meta`, `opencloud-signed-cdn`, `assetdelivery-cookie` | Falls back to cookie AssetDelivery after the key path; requires <roblox! asset content. |

### ai-assistant — AI assistant (OpenAI-compatible provider)

Server-side proxy for configurable OpenAI-compatible base URL; frontend presets OpenRouter, Groq, Mistral, local Ollama and Polza.ai. Only localhost by default (RSW_ASSISTANT_ALLOW_REMOTE=1 overrides).

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET/POST /api/assistant/config (assistant_config)` |  | Stores base_url/api_key/model locally; returns only has_key boolean. |
| `GET /api/assistant/models (assistant_models)` | `assistant-models` | {base_url}/models; reads first 500 model ids and context windows. |
| `POST /api/assistant/chat (assistant_chat)` | `assistant-chat-completions` | {base_url}/chat/completions streaming SSE; retries body variants on 400/404/422; max_tokens computed from model window. The roblox://studio-assistant preset is routed separately (see assistant-studio-api workflow). |

### avatars-3d — 3D avatars (avatar-3d / play-avatar)

Asynchronously request a 3D avatar bundle, fetch its manifest, and download OBJ/MTL/texture parts from Roblox CDN nodes.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `GET /api/roblox/avatar3d/status (api_roblox_avatar3d_status)` | `thumbnails-avatar3d` | Polls until state=Completed; cookie required in app.py path. |
| `GET /api/roblox/avatar3d/fetch, /api/roblox/play-avatar` | `avatar-bundle-json`, `rbxcdn-node-download` | Bundle JSON (obj/mtl/textures) from the avatar-3d imageUrl; parts downloaded from t0..t7.rbxcdn.com (8 s per node). Standalone roblox_avatar_download.py mirrors this flow. |

### collab-git — Collaboration via Git (GitHub API)

Sync place edits between clients through a private GitHub repository using the Contents API.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `collab setup/sync (_cg_*)` | `github-repo-get`, `github-contents-get`, `github-contents-put` | Fine-grained PAT; repo metadata, meta.json/base.rbxl, ops/<slug>.jsonl; PUT retries with fetched sha on 409/422 lost-sha conflicts. |

### ota-releases-vendor-ci — OTA, releases, vendor fallbacks & CI downloads

Update checks, hot-patch manifests, vendor JS auto-download, and CI-only Gradle/Android SDK/CI downloads.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `script.js _maybeShowUpdatePrompt / OtaUpdater` | `github-releases-list`, `github-release-version-json`, `github-release-asset-download` | Web: per_page=30 stable releases; Android OTA: per_page=10, version.json + verified sha256 staging. |
| `.github/scripts/cleanup-releases.py` | `github-release-delete`, `github-tag-ref-delete` | --apply only; dry run by default. |
| `vendor auto-download (_download_vendor_file)` | `raw-github-vendor`, `cdnjs-three`, `jsdelivr-mtlloader`, `jsdelivr-objloader`, `cdnjs-cannon`, `jsdelivr-fengari`, `gstatic-draco-decoder` | Server downloads missing vendor .js files; frontend CDN/script-tag fallbacks. |
| `Android Gradle build (CI)` | `google-android-cmdline-tools`, `google-maven`, `maven-central`, `chaquo-maven` | Build-time only; not a runtime API call in app.py. |

### material-generator — Material Generator (native + local fallback)

Generate tileable material maps with the Roblox Open Cloud Generative AI Material Generator (API key first, account cookie fallback), poll and upload the chosen sample, preview temporary CDN maps, or generate locally with procedural PNGs; then apply the maps as a MaterialVariant to the selected Part.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `POST /api/material/generate (api_material_generate)` | `material-generation-generate-material-async` | Validates prompt (1..1000 chars) and samples (1..4, default 2); _oc_dual tries x-api-key first and .ROBLOSECURITY cookie second; returns operationId. |
| `POST /api/material/status (api_material_status)` | `material-generation-get-generated-material` | Polls Pending/Complete/Failed; an error object in HTTP 200 is treated as failure; temporary CDN map URLs are not logged. |
| `POST /api/material/upload (api_material_upload)` | `material-generation-upload-material-async` | Validates operationId and 1..16 sampleIds (0..1024) for the chosen sample. |
| `POST /api/material/upload-status (api_material_upload_status)` | `material-generation-get-uploaded-material` | Polls until the uploaded maps are rbxassetid:// ids. |
| `POST /api/material/preview → GET /api/material/map/<token>; POST /api/material/local → GET /api/material/map-file/<token>/<kind>.png` |  | Preview proxy fetches temporary URLs only over HTTPS from rbxcdn.com/*.rbxcdn.com (redirects rechecked, 8 MB/map, 32 entries/48 MB cache, no URL logging). Local fallback writes deterministic 128x128 procedural PNGs (color/normal/metalness/roughness) to RSW_DATA_DIR/temp rsw_material_cache. |
| `POST /api/material/apply (api_material_apply)` |  | Creates/updates MaterialService + MaterialVariant (in-place by Name, full explicit prop_types), writes ColorMap/NormalMap/MetalnessMap/RoughnessMap (rbxassetid:// or localmat:<token>:<kind>) and applies MaterialVariantSerialized + BaseMaterial to the selected Part inside the collab lock with undo/redo. |

### assistant-studio-api — Roblox Studio Assistant (internal, text subset)

When the assistant preset roblox://studio-assistant is selected, /api/assistant/chat uses the signed-in .ROBLOSECURITY cookie to post the captured Studio conversation request and streams text/thinking deltas from AssistantPlugin notifications over the userhub SignalR WebSocket.

| Local route | External endpoint(s) | Notes |
|---|---|---|
| `POST /api/assistant/chat (preset roblox://studio-assistant → _rbx_ai_chat)` | `assistant-conversation` | Cookie only; opens wss://realtime-signalr.roblox.com/userhub/ (/userhub) with TLS 1.2 / neutral-SNI fallback, POSTs https://apis.roblox.com//studio-assistant/v1/conversation (empty 200 ACK), then returns text_delta text (thinking_delta as U+001F) as text/plain. Tools/tool-result continuations, thread storage, SSE and system-prompt endpoints are not implemented. |

## 1. Publishing & place versions

Place upload, Studio-session Publish/Save and place→universe resolution. See also docs/studio-reference/publishing-api.md for the captured protocol.

### 1.1. `opencloud-publish-place` — Publish or save a place version (Open Cloud)

- **Method:** `POST`
- **URL template:** `https://apis.roblox.com/universes/v1/{universeId}/places/{placeId}/versions?versionType={versionType}`
- **Auth:** API key (`x-api-key`) — Needs universe-places system with Write permission for this universe; key must belong to the experience owner/group.
- **Callers:** `rbxl_parser.py:publish_place`, `app.py:api_publish (POST /api/publish)`
- **Timeout:** 300 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`, `502`, `503`
- **Request headers:**
  - `x-api-key` — string (required; Open Cloud API key)
  - `Content-Type` — string (required; application/octet-stream; raw .rbxl bytes)
- **Query parameters:**
  - `versionType` — string (required; values: Published, Saved; Published = live version; Saved = cloud version not rolled out to players. Default in app: Published.)
- **Request body kind:** `binary`
- **Request body:** Raw bytes of the temporary .rbxl serialized from the current in-memory scene (not the on-disk file).
- **Response schema:** `{versionNumber: number}`; Content-Type `application/json`
- **Response fields:**
  - `versionNumber` — number (optional; expected by Roblox; app does not parse the response body and only checks HTTP status)
- **Response handling:** The app returns the response body verbatim as `text`; it only treats HTTP 200 as success.
- **Used response fields:** `status (HTTP 200 only)`, `response body returned verbatim as text`
- **Fallbacks:**
  - `cookie-publish-patch` — No key, missing numeric universe_id without cookie, or any non-200 status from this request; requires signed-in account cookie.
- **Notes:**
  - Sent by rbxl_parser.publish_place using requests if installed, otherwise urllib.request.
  - Rate-limit hint in the app: 10 publish requests/minute per key (HTTP 429 otherwise).
  - Status/body are passed to POST /api/publish; hint mapping is in docs/studio-reference/publishing-api.md.

### 1.2. `cookie-asset-get` — Read current place asset state before Saved upload

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Studio session cookie; non-GET companion requests also use X-CSRF-TOKEN.
- **Callers:** `app.py:_cookie_publish_place (only before published=false)`, `app.py:api_publish (POST /api/publish, version_type Saved)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload))
  - `Accept` — string (optional; */*)
  - `Cache-Control` — string (optional; no-cache)
  - `Requester` — string (optional; Client)
  - `PlayerCount` — string (optional; 0)
  - `Roblox-Place-Id` — string (optional; {placeId})
  - `Roblox-Universe-Id` — string (optional; present when universe_id was supplied or resolved to digits)
  - `Accept-Encoding` — string (optional; identity (kept from _roblox_headers))
- **Request body kind:** `none`
- **Response schema:** `{path: string, revisionId: string, revisionCreateTime: string, assetId: string, displayName: string, assetType: string, creationContext: {creator: object}, moderationResult: {moderationState: string}, state: string, isPublished: boolean}`; Content-Type `application/json`
- **Response fields:**
  - `path` — string (optional; e.g. assets/{placeId})
  - `revisionId` — string (optional; version/revision identifier, read as string)
  - `revisionCreateTime` — string (optional; ISO timestamp, observed)
  - `assetId` — string (optional; place id; sometimes numeric in JSON, compared as string)
  - `displayName` — string (optional)
  - `assetType` — string (optional; Place)
  - `creationContext` — object (optional)
    - `creationContext.creator` — object (optional)
      - `creationContext.creator.userId` — string (optional)
  - `moderationResult` — object (optional)
    - `moderationResult.moderationState` — string (optional)
  - `state` — string (optional; e.g. Active)
  - `isPublished` — boolean (optional; true — live published revision; false — saved cloud version)
- **Response note:** Place asset metadata returned as operation.response (observed shape).
- **Used response fields:** `revisionId`, `isPublished`
- **Fallbacks:** none
- **Notes:**
  - Only used to distinguish a byte-identical Saved no-op (returns the same already-published revisionId with isPublished:true) from an unwanted publication of new content.
  - Non-2xx/exception is ignored: pre_revision stays empty and the upload still runs; strict Saved validation then rejects isPublished:true.
  - Captured from real Studio publish/save traffic on 2026-12-22.

### 1.3. `cookie-publish-patch` — Publish or Save a place via Studio session (multipart PATCH)

- **Method:** `PATCH`
- **URL template:** `https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Cookie header .ROBLOSECURITY=... from roblox_auth.json. OR header `X-CSRF-TOKEN` — Added automatically for non-GET; fetched/cached via auth.roblox.com/v2/logout and refreshed once on 403. — Unofficial/legacy Roblox Studio session API captured from Studio 0.751.0.7511598; both headers are sent.
- **Callers:** `app.py:_cookie_publish_place`, `app.py:api_publish (POST /api/publish fallback, Published and Saved)`
- **Timeout:** 300 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload))
  - `Accept` — string (optional; */*)
  - `Cache-Control` — string (optional; no-cache)
  - `Requester` — string (optional; Client)
  - `PlayerCount` — string (optional; 0)
  - `Content-Type` — string (optional; multipart/form-data; boundary=-------PublishServiceCreateAsset)
  - `Roblox-Place-Id` — string (optional; {placeId})
  - `Roblox-Universe-Id` — string (optional; present when supplied/resolved to digits)
  - `X-CSRF-TOKEN` — string (optional; CSRF token from auth.roblox.com/v2/logout)
  - `Accept-Encoding` — string (optional; identity (kept from _roblox_headers))
- **Request body kind:** `multipart`
- **Request body:** Boundary is -------PublishServiceCreateAsset (seven dashes then PublishServiceCreateAsset). The request JSON part is compact with no trailing newline beyond the CRLF multipart separator.
- **Multipart parts:**
  - `request` — JSON form field; exact observed payload: {"assetType":"Place","assetId":<placeId>,"published":<bool>,"creationContext":{}}
    - `request.type` — object
    - `request.required` — False
    - `request.fields` — any (optional)
  - `fileContent`, filename `contentToUpload`, Content-Type `application/octet-stream` — Raw .rbxl bytes serialized from the current scene.
- **Response schema:** `{path: string, operationId: string, done: boolean}`; Content-Type `application/json`
- **Response fields:**
  - `path` — string (optional; operations/<uuid>)
  - `operationId` — string (optional; required by app to start polling)
  - `done` — boolean (optional; usually false immediately after PATCH)
- **Response note:** Initial operation envelope.
- **Used response fields:** `operationId`
- **Fallbacks:** none
- **Notes:**
  - Success requires an HTTP 2xx JSON response with non-empty operationId, then cookie-operation-poll ending in done:true with matching assetId and publication state.
  - Published request requires final response.isPublished != false; Saved requires isPublished != true unless the final revisionId equals the pre-request published revisionId from cookie-asset-get.
  - Roblox answers a byte-identical Save as a no-op returning the existing published revision; other Saved requests returning isPublished:true are rejected as HTTP 502.
  - No Authorization header is sent by the app; Cookie + X-CSRF-TOKEN were sufficient in capture.
  - Docstring notes: version notes are not sent; this is an unofficial session endpoint (Roblox recommends Open Cloud).

### 1.4. `cookie-operation-poll` — Poll publish/save operation until done

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/assets/user-auth/v1/operations/{operationId}`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Same Studio session cookie as the upload PATCH.
- **Callers:** `app.py:_cookie_publish_place (poll loop, 2 s interval, 180 s deadline)`, `app.py:api_publish (POST /api/publish)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `500`, `504`
- **Request headers:**
  - `User-Agent` — string (optional; RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload))
  - `Accept` — string (optional; */*)
  - `Cache-Control` — string (optional; no-cache)
  - `Requester` — string (optional; Client)
  - `PlayerCount` — string (optional; 0)
  - `Roblox-Place-Id` — string (optional; {placeId})
  - `Roblox-Universe-Id` — string (optional; present when supplied/resolved to digits)
  - `Accept-Encoding` — string (optional; identity)
- **Request body kind:** `none`
- **Response schema:** `{path: string, operationId: string, done: boolean, metadata: {progress: number, childOperations: [string], nonBlockingErrors: [any]}, response: {path: string, revisionId: string, revisionCreateTime: string, assetId: string, displayName: string, assetType: string, creationContext: object, moderationResult: object, state: string, isPublished: boolean}, error: any}`; Content-Type `application/json`
- **Response fields:**
  - `path` — string (optional; operations/<uuid>)
  - `operationId` — string (optional; <uuid>)
  - `done` — boolean (optional; false while running; true when finished)
  - `metadata` — object (optional)
    - `metadata.progress` — number (optional; 0..1, observed 1.0)
    - `metadata.childOperations` — array (optional; optional list like ["operations/<uuid>"])
    - `metadata.nonBlockingErrors` — array (optional; observed empty array)
  - `response` — object (optional; Place asset metadata returned as operation.response (observed shape).)
    - `response.path` — string (optional; e.g. assets/{placeId})
    - `response.revisionId` — string (optional; version/revision identifier, read as string)
    - `response.revisionCreateTime` — string (optional; ISO timestamp, observed)
    - `response.assetId` — string (optional; place id; sometimes numeric in JSON, compared as string)
    - `response.displayName` — string (optional)
    - `response.assetType` — string (optional; Place)
    - `response.creationContext` — object (optional)
      - `response.creationContext.creator` — object (optional)
        - `response.creationContext.creator.userId` — string (optional)
    - `response.moderationResult` — object (optional)
      - `response.moderationResult.moderationState` — string (optional)
    - `response.state` — string (optional; e.g. Active)
    - `response.isPublished` — boolean (optional; true — live published revision; false — saved cloud version)
  - `error` — any (optional; present when done:true with failure; app returns HTTP 400 with this as text)
- **Response note:** Observed final envelope; while running may omit metadata/response.
- **Response handling:** The loop stops on data.done; polls again after 2 s otherwise. A non-2xx status returns that status/text. Timeout after 180 s returns local HTTP 504.
- **Used response fields:** `done`, `error`, `response.assetId`, `response.isPublished`, `response.revisionId`
- **Fallbacks:** none
- **Notes:**
  - Final validation in app.py:_cookie_publish_place: response must be object with string(assetId)==placeId; error non-empty is failure.
  - Poll request uses the same custom headers as the PATCH except Content-Type.

### 1.5. `place-universe-resolve` — Resolve Place ID to Universe ID

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/universes/v1/places/{placeId}/universe`
- **Auth:** none — Public endpoint; _rbx_get_json still forwards the session cookie if one is saved.
- **Callers:** `app.py:_resolve_place_universe (cookie publish headers / open place recents)`, `app.py:api_publish (POST /api/publish, cookie fallback when universe_id omitted)`, `app.py:api_open_place (POST /api/open/place)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `404`, `429`, `500`
- **Request body kind:** `none`
- **Response schema:** `{universeId: integer}`; Content-Type `application/json`
- **Response fields:**
  - `universeId` — integer (optional; numeric universe id, converted to string if digits)
- **Used response fields:** `universeId`
- **Fallbacks:** none
- **Notes:**
  - Used to fill Roblox-Universe-Id for cookie publish/save when caller omitted universe_id, and to store universeId in recents after opening a place.
  - Failure is non-fatal in both callers (empty string / null universe_id).

## 2. Account & session

Roblox web APIs used for sign-in validation, username lookup, group membership and CSRF tokens.

### 2.1. `auth-logout-csrf` — Obtain X-CSRF-TOKEN via logout challenge

- **Method:** `POST`
- **URL template:** `https://auth.roblox.com/v2/logout`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Session cookie; request has no X-CSRF-TOKEN initially.
- **Callers:** `app.py:_oc_csrf_token`, `app.py:_oc_cookie_call (every non-GET cookie request)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `403`, `200`, `401`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
- **Request body kind:** `empty`
- **Request body:** Empty body b"" sent with POST.
- **Response schema:** `any`
- **Response note:** Response body is ignored; body is normally an error/HTML/JSON because the request intentionally lacks a CSRF token.
- **Response handling:** The app only reads the x-csrf-token response header from the HTTP 403 error response. A 200 with no header yields an empty token.
- **Used response fields:** `response header x-csrf-token`
- **Fallbacks:**
  - `cookie-publish-patch` — If a write returns HTTP 403 with a different x-csrf-token header, the token cache is updated and the write is retried once.
- **Notes:**
  - Roblox answers 403 with x-csrf-token when the session cookie is valid and the token is missing; _oc_csrf_token catches urllib HTTPError and caches that header in memory (_OC_CSRF).
  - Despite the endpoint name, the app does not want to log the account out; it only uses the CSRF challenge.
  - Token is reused for all cookie non-GET requests; on 403 with a new header, _oc_cookie_call forces one refresh and retries.

### 2.2. `users-authenticated` — Get the signed-in Roblox account

- **Method:** `GET`
- **URL template:** `https://users.roblox.com/v1/users/authenticated`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Required for account identity; _rbx_get_json forwards cookie if present.
- **Callers:** `app.py:api_roblox_cookie_save (POST /api/roblox/cookie verification)`, `app.py:api_roblox_me (GET /api/roblox/me)`, `app.py:_rbx_group_universes (called by /api/roblox/experiences and /api/studio/games auto mode)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY=... when saved)
- **Request body kind:** `none`
- **Response schema:** `{id: integer, name: string, displayName: string}`; Content-Type `application/json`
- **Response fields:**
  - `id` — integer (optional; Roblox user id)
  - `name` — string (optional; username)
  - `displayName` — string (optional; display name)
- **Used response fields:** `id`, `name`, `displayName`
- **Fallbacks:** none
- **Notes:**
  - Used by cookie save to verify the pasted cookie: failure restores the previous roblox_auth.json and returns HTTP 400.
  - Used by /api/roblox/me: missing/invalid cookie becomes loggedIn:false instead of an error.
  - Response may include more Roblox user fields; listed fields are the ones read by the app.

### 2.3. `usernames-lookup` — Look up user IDs by username

- **Method:** `POST`
- **URL template:** `https://users.roblox.com/v1/usernames/users`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — App requires a saved cookie before calling, although the endpoint itself is public.
- **Callers:** `app.py:_rbx_post_json`, `app.py:api_roblox_userid (GET /api/roblox/userid)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Content-Type` — string (optional; application/json)
  - `Cookie` — string (optional; .ROBLOSECURITY=... when saved)
- **Request body kind:** `json`
- **Request body:** JSON body: {"usernames":[<username>],"excludeBannedUsers":false}
- **Request body fields:**
  - `usernames` — array (required; Array with the single username from query param username)
  - `excludeBannedUsers` — boolean (required; Always false in app)
- **Response schema:** `{data: [object], errors: [any]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
  - `errors` — array (optional; optional Roblox error entries on invalid input)
- **Used response fields:** `data[0].id`, `data[0].name`, `data[0].displayName`
- **Fallbacks:** none
- **Notes:**
  - If data is empty the local endpoint returns HTTP 404 "User not found".
  - Local caller: script.js fetchUserIdByUsername() for the 3D avatar-by-username dialog.

### 2.4. `groups-user-roles` — List groups the signed-in user belongs to

- **Method:** `GET`
- **URL template:** `https://groups.roblox.com/v2/users/{userId}/groups/roles`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Cookie from roblox_auth.json.
- **Callers:** `app.py:_rbx_group_universes`, `app.py:api_roblox_experiences (GET /api/roblox/experiences)`, `app.py:api_studio_games (GET /api/studio/games auto mode)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `429`, `500`
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Used response fields:** `data[].group.id`, `data[].group.name`
- **Fallbacks:** none
- **Notes:**
  - App takes at most 30 groups (max_groups=30) and fetches develop.roblox.com/v1/groups/{id}/universes for each in parallel (6 workers).
  - Failures for a particular group/universes are silently skipped for experiences; errors are collected per caller.

## 3. Assets, thumbnails & avatars

Asset/place bytes from Roblox CDNs, thumbnail metadata and 3D avatar bundles.

### 3.1. `assetdelivery-cookie` — Download an asset/place with the account cookie

- **Method:** `GET`
- **URL template:** `https://assetdelivery.roblox.com/v1/asset/?id={assetId}[&version={version}]`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional — Sends .ROBLOSECURITY when saved (_roblox_headers); otherwise anonymous, which Roblox rejects with 401 since April 2025.
- **Callers:** `app.py:_rbx_get_place_bytes_cookie`, `app.py:_rbx_get_place_bytes (opening places)`, `app.py:api_asset_proxy (fallback after key path)`, `app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert fallback after key path)`, `app.py:api_plugins_install_asset (POST /api/plugins/install_asset fallback after key path)`, `app.py:api_open_place (POST /api/open/place)`, `app.py:api_asset_export (via internal /api/asset-proxy call)`, `app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)`
- **Timeout:** 120 s
- **Observed / handled HTTP statuses:** `200`, `301`, `302`, `401`, `403`, `404`, `429`, `500`, `502`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY=... when a cookie is saved)
- **Query parameters:**
  - `id` — integer (required; Place/asset id)
  - `version` — integer (optional; Optional saved version number; appended for place downloads when requested)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** Binary asset/place bytes after redirects; usually .rbxl, .rbxm, image, audio, mesh.
- **Response handling:** urllib follows the 302 redirect to the signed CDN URL automatically; body is gunzipped defensively if Roblox ignores Accept-Encoding: identity.
- **Used response fields:** `binary bytes`, `status code on HTTPError`
- **Fallbacks:**
  - `opencloud-asset-delivery-meta` — App tries Open Cloud first when a key exists; this cookie path is attempted if no key or the key path failed. In plain place open, cookie is tried first and key second.
- **Notes:**
  - For places, app.py:_rbx_get_place_bytes calls this first when signed in, then _rbx_get_place_bytes_key if it fails.
  - api_asset_proxy follows XML wrapper assets (Shirt/Pants/Texture) up to two levels by issuing another AssetDelivery request for the inner id.
  - Requests include Cookie only from roblox_auth.json; no CSRF token because method is GET.

### 3.2. `opencloud-asset-delivery-meta` — Open Cloud Asset Delivery metadata (signed CDN location)

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/asset-delivery-api/v1/assetId/{assetId}[/version/{version}]`
- **Auth:** API key (`x-api-key`) — Open Cloud API key; permission legacy-asset:manage is required for asset bytes. Key is required for this path.
- **Callers:** `app.py:_rbx_get_place_bytes_key`, `app.py:_rbx_get_bytes_opencloud`, `app.py:api_asset_proxy (first attempt)`, `app.py:api_asset_export (via internal /api/asset-proxy call)`, `app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)`, `app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert first attempt)`, `app.py:api_plugins_install_asset (POST /api/plugins/install_asset first attempt)`, `app.py:api_roblox_api_key_validate (POST /api/roblox/api-key/validate)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`, `502`
- **Request headers:**
  - `x-api-key` — string (required; Open Cloud API key from ROBLOX_API_KEY or roblox_apikey.json)
  - `Accept` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
- **Request body kind:** `none`
- **Response schema:** `{location: string}`; Content-Type `application/json`
- **Response fields:**
  - `location` — string (optional; Temporary signed HTTPS URL on a Roblox CDN; must be present or app raises "without a location".)
- **Response note:** Metadata is parsed as JSON; other fields may exist and are ignored.
- **Used response fields:** `location`
- **Fallbacks:**
  - `assetdelivery-cookie` — No API key, or key path errors (including 401/403).
- **Notes:**
  - Validation route sends this request with a test asset id (body assetId or default 1) and only distinguishes 401/403 (bad key) from any other Roblox response (key accepted).
  - No response body is cached; the signed location expires quickly and is fetched immediately by opencloud-signed-cdn.

### 3.3. `opencloud-signed-cdn` — Download bytes from an Open Cloud signed CDN URL

- **Method:** `GET`
- **URL template:** `{location returned by asset-delivery-api metadata}`
- **Auth:** none — Signed URL contains its own query signature; no x-api-key or cookie is sent.
- **Callers:** `app.py:_rbx_get_place_bytes_key`, `app.py:_rbx_get_bytes_opencloud`, `app.py:api_asset_proxy`, `app.py:api_asset_export (via internal /api/asset-proxy call)`, `app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)`, `app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert)`, `app.py:api_plugins_install_asset (POST /api/plugins/install_asset)`
- **Timeout:** 120 s
- **Observed / handled HTTP statuses:** `200`, `206`, `403`, `404`, `500`
- **Request headers:**
  - `Accept-Encoding` — string (optional; gzip)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** Binary asset/place bytes.
- **Response handling:** The app only fetches URLs returned in metadata.location; it does not construct this hostname itself.
- **Used response fields:** `binary bytes`
- **Fallbacks:** none
- **Notes:**
  - Response is gunzipped defensively by _rbx_maybe_gunzip if it starts with gzip magic bytes.

### 3.4. `rbxcdn-node-download` — Download a 3D avatar part from a Roblox CDN node

- **Method:** `GET`
- **URL template:** `https://t{n}.rbxcdn.com/{hash}`
- **Auth:** none — Public CDN object; no cookie/key sent by standalone avatar downloader. Browser/server helpers may send usual Roblox headers from _rbx_get_bytes.
- **Callers:** `app.py:_rbx_download_cdn (0..7 nodes)`, `app.py:api_roblox_avatar3d_fetch`, `app.py:api_roblox_play_avatar`, `roblox_avatar_download.py:download_any_cdn (tries nodes 0..7)`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `404`, `403`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Chrome UA or helper headers)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** OBJ, MTL or texture binary bytes keyed by content hash.
- **Used response fields:** `binary bytes`, `status`
- **Fallbacks:** none
- **Notes:**
  - app.py loops n=0..7 sequentially (timeout 8 s each); roblox_avatar_download.py also loops 0..7 with 30 s timeout.
  - Hash strings come from the avatar-3d bundle JSON (obj, mtl, textures[]).

### 3.5. `thumbnails-assets` — Asset thumbnail metadata / image

- **Method:** `GET`
- **URL template:** `https://thumbnails.roblox.com/v1/assets?assetIds={assetIds}&returnPolicy=PlaceHolder&size={size}&format=Png&isCircular=false`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional — Public endpoint; _rbx_get_json forwards cookie if present.
- **Callers:** `app.py:api_asset_proxy (thumb=1 anonymous fallback)`, `app.py:api_toolbox_thumb (size=150x150)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY if configured)
- **Query parameters:**
  - `assetIds` — string (required; One or more comma-separated asset IDs; app typically passes one)
  - `returnPolicy` — string (optional; PlaceHolder)
  - `size` — string (optional; 150x150 for Toolbox, 420x420 for asset-proxy GUI icon)
  - `format` — string (optional; Png)
  - `isCircular` — boolean (optional; false)
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Used response fields:** `data[0].state`, `data[0].imageUrl`, `data[0].targetId`
- **Fallbacks:** none
- **Notes:**
  - api_toolbox_thumb then GETs imageUrl via _rbx_get_bytes and returns SVG placeholder on failure.
  - api_asset_proxy only calls this when thumb=1 and both Open Cloud/cookie AssetDelivery failed.

### 3.6. `thumbnails-games-icons` — Experience icon thumbnails

- **Method:** `GET`
- **URL template:** `https://thumbnails.roblox.com/v1/games/icons?universeIds={ids}&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional
- **Callers:** `app.py:api_roblox_experiences (up to 150 icons in chunks of 50)`, `app.py:api_studio_games (auto mode icons)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY if present)
- **Query parameters:**
  - `universeIds` — string (required; Comma-separated universe ids, max 50 per request from app)
  - `returnPolicy` — string (optional; PlaceHolder)
  - `size` — string (optional; 256x256)
  - `format` — string (optional; Png)
  - `isCircular` — boolean (optional; false)
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Used response fields:** `data[].targetId`, `data[].state`, `data[].imageUrl`
- **Fallbacks:** none
- **Notes:**
  - Failure is non-fatal: experiences/games keep icon=null and client shows placeholder.
  - Icon URL is usually served through /api/roblox/thumb to avoid WebView/CDN/DNS failures.

### 3.7. `thumbnails-user-avatar` — User avatar/headshot thumbnails (420x420)

- **Method:** `GET`
- **URL template:** `https://thumbnails.roblox.com/v1/users/{kind}?userIds={userId}&size=420x420&format=Png`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional
- **Callers:** `app.py:api_user_thumb (kind avatar-headshot / avatar-bust / avatar)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `404`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
- **Query parameters:**
  - `userIds` — integer (required; Single user id)
  - `size` — string (optional; 420x420)
  - `format` — string (optional; Png)
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Used response fields:** `data[0].imageUrl`
- **Fallbacks:** none
- **Notes:**
  - /api/user-thumb returns a 302 to /api/roblox/thumb?u=<imageUrl> instead of exposing the CDN directly to the client.

### 3.8. `thumbnails-avatar3d` — Request a 3D avatar bundle URL

- **Method:** `GET`
- **URL template:** `https://thumbnails.roblox.com/v1/users/avatar-3d?userId={userId}`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — App requires saved cookie before polling this endpoint (/api/roblox/avatar3d/status checks login).
- **Callers:** `app.py:api_roblox_avatar3d_status (GET /api/roblox/avatar3d/status)`, `roblox_avatar_download.py:fetch_avatar_bundle`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome UA from ROBlox headers or standalone requests UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY only in app.py path when present)
- **Query parameters:**
  - `userId` — integer (required; Roblox user id)
- **Request body kind:** `none`
- **Response schema:** `{data: [object], state: string, targetId: integer, imageUrl: string, errors: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional; Preferred wrapper shape)
  - `state` — string (optional; Flat response variant)
  - `targetId` — integer (optional; Flat response variant target user)
  - `imageUrl` — string (optional; Flat response variant bundle URL)
  - `errors` — array (optional)
- **Response note:** Usually {data:[{state,targetId,imageUrl}]}; app also accepts a flat {state,targetId,imageUrl} object.
- **Used response fields:** `data[0].state`, `data[0].imageUrl`, `state`, `targetId`, `imageUrl`, `errors[0].message`
- **Fallbacks:** none
- **Notes:**
  - Roblox generates the 3D model asynchronously; client polls /api/roblox/avatar3d/status and fetches only after state=Completed.
  - app.py treats a missing wrapper as a flat object; any other shape is HTTP 502 unexpected_response_shape with raw JSON snippet.
  - roblox_avatar_download.py waits up to 30 s, polling every 2 s; app requires cookie while standalone script uses requests headers.

### 3.9. `avatar-bundle-json` — Fetch avatar bundle manifest (obj/mtl/textures)

- **Method:** `GET`
- **URL template:** `{imageUrl returned by thumbnails-avatar3d}`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Signed bundle URL; app uses _rbx_get_json so cookie header is included when saved, standalone script uses plain requests headers.
- **Callers:** `app.py:api_roblox_avatar3d_fetch`, `app.py:api_roblox_play_avatar`, `roblox_avatar_download.py:fetch_avatar_bundle`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
- **Request body kind:** `none`
- **Response schema:** `{obj: string, mtl: string, textures: [string], camera: any, aabb: any}`; Content-Type `application/json`
- **Response fields:**
  - `obj` — string (optional; CDN hash for OBJ geometry)
  - `mtl` — string (optional; CDN hash for MTL material)
  - `textures` — array (optional)
  - `camera` — any (optional; Optional camera metadata, ignored by app)
  - `aabb` — any (optional; Optional bounding box, ignored by app)
- **Response note:** Bundle manifest returned at the signed imageUrl from avatar-3d.
- **Used response fields:** `obj`, `mtl`, `textures[]`
- **Fallbacks:** none
- **Notes:**
  - Only same-origin signed URLs returned by Roblox are usable; /api/roblox/avatar3d/fetch verifies https:// prefix.

### 3.10. `rbxcdn-thumbnail-image` — Thumbnail image from rbxcdn CDN

- **Method:** `GET`
- **URL template:** `{imageUrl returned by thumbnails-assets / thumbnails-user-avatar / thumbnails-games-icons / rbxcdn CDN}`
- **Auth:** none — No cookie or key attached by app itself; a cookie may ride along only when _rbx_get_bytes is called from api_asset_proxy / api_toolbox_thumb.
- **Callers:** `app.py:api_roblox_thumb`, `app.py:api_user_thumb (302 to /api/roblox/thumb?u=...)`, `app.py:api_asset_proxy (thumb=1 fallback)`, `app.py:api_toolbox_thumb`
- **Timeout:** 10 s
- **Observed / handled HTTP statuses:** `200`, `301`, `302`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `Referer` — string (optional; https://www.roblox.com/)
  - `Accept` — string (optional; image/*)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `image/*`
- **Response note:** Thumbnail image bytes (PNG/JPEG/etc. as returned by rbxcdn).
- **Response handling:** imageUrl comes from a thumbnails API response; the app then fetches the image bytes. If direct fetch fails, _fetch_via_doh (DoH) is retried once.
- **Used response fields:** `binary image bytes`
- **Fallbacks:**
  - `doh-cloudflare` — Direct rbxcdn fetch fails; Cloudflare DoH first, then Google IP DoH, then dns.google DoH.
- **Notes:**
  - SSRF guard: only https:// URLs on *.rbxcdn.com are allowed.
  - Caches: _THUMB_CACHE (400 entries, Cache-Control 86400), _ASSET_THUMB_CACHE (300), _TB_THUMB_CACHE (400).
  - _THUMB_FAIL marks a failed thumbnail for 30 s so repeated failures are cheap.
  - Retry up to 3 times; DoH timeout 15 s; direct fetch timeout 10 s.
  - No dedicated ep(...) record existed before; added because loading the thumbnail image itself is an external HTTP call the repository makes.

## 4. Experiences & development

Roblox web endpoints for account/group experiences, places and experience settings.

### 4.1. `develop-user-universes` — List the signed-in account's experiences

- **Method:** `GET`
- **URL template:** `https://develop.roblox.com/v1/user/universes?isArchived={isArchived}&limit=50&sortOrder=Desc[&cursor={cursor}]`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Required; endpoint is cookie-only (Open Cloud key does not work for this listing).
- **Callers:** `app.py:api_roblox_experiences (GET /api/roblox/experiences)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
- **Query parameters:**
  - `isArchived` — boolean (optional; false normally, true when ?archived=1)
  - `limit` — integer (optional; 50)
  - `sortOrder` — string (optional; Desc)
  - `cursor` — string (optional; nextPageCursor from previous response; URL-encoded)
- **Request body kind:** `none`
- **Response schema:** `{data: [object], nextPageCursor: string}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
  - `nextPageCursor` — string (optional; Optional cursor; app requests up to 3 pages (150 items))
- **Used response fields:** `data[].id`, `data[].rootPlaceId`, `data[].name`, `data[].privacyType`, `data[].updated`, `data[].created`, `data[].creatorName`, `nextPageCursor`
- **Fallbacks:** none
- **Notes:**
  - App makes up to 3 requests of 50 items, then appends group experiences and sorts by updated descending.
  - HTTP 401/403 surfaces as needLogin on the local route; other errors become local HTTP 502.

### 4.2. `develop-group-universes` — List a group's experiences (groups the user can manage)

- **Method:** `GET`
- **URL template:** `https://develop.roblox.com/v1/groups/{groupId}/universes?isArchived={isArchived}&limit=50&sortOrder=Desc[&cursor={cursor}]`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Uses account cookie; groups without edit rights typically answer 403 and are skipped.
- **Callers:** `app.py:_rbx_group_universes`, `app.py:api_roblox_experiences`, `app.py:api_studio_games (auto mode)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
- **Query parameters:**
  - `isArchived` — boolean (optional; false)
  - `limit` — integer (optional; 50)
  - `sortOrder` — string (optional; Desc)
  - `cursor` — string (optional; optional nextPageCursor)
- **Request body kind:** `none`
- **Response schema:** `{data: [object], nextPageCursor: string}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
  - `nextPageCursor` — string (optional; Optional cursor)
- **Used response fields:** `data[].id`, `data[].rootPlaceId`, `data[].name`, `data[].privacyType`, `data[].updated`, `data[].created`, `data[].creatorName`, `nextPageCursor`
- **Fallbacks:** none
- **Notes:**
  - Called for up to 30 groups (max_groups=30) in parallel (6 workers), up to 3 pages per group.
  - A group failure is silently treated as no universes for that group.

### 4.3. `develop-universes-places` — List places inside an experience

- **Method:** `GET`
- **URL template:** `https://develop.roblox.com/v1/universes/{universeId}/places?limit=100&sortOrder=Asc`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional — _rbx_get_json sends cookie if available; route works for public places when available.
- **Callers:** `app.py:api_roblox_experience_places (GET /api/roblox/experience/places)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Cookie` — string (optional; .ROBLOSECURITY if present)
- **Query parameters:**
  - `limit` — integer (optional; 100)
  - `sortOrder` — string (optional; Asc)
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Used response fields:** `data[].id`, `data[].name`
- **Fallbacks:** none
- **Notes:**
  - Local route checks numeric universeId and marks which place matches rootPlaceId query param.

### 4.4. `develop-universe-configuration-get` — Read experience configuration (cookie API)

- **Method:** `GET`
- **URL template:** `https://develop.roblox.com/v1/universes/{universeId}/configuration`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Cookie-only fallback when cloud/v2 universe GET fails or no key.
- **Callers:** `app.py:_oc_cookie_universe_get`, `app.py:api_cloud_universe (GET /api/cloud/universe/<id>)`, `app.py:_oc_cookie_universe_patch (to preserve playableDevices on partial device updates)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
- **Request body kind:** `none`
- **Response schema:** `{name: string, description: string, privacyType: string, playableDevices: [string]}`; Content-Type `application/json`
- **Response fields:**
  - `name` — string (optional; Maps to displayName)
  - `description` — string (optional; Experience description)
  - `privacyType` — string (optional; Public/Private maps to visibility PUBLIC/PRIVATE)
  - `playableDevices` — array (optional)
- **Used response fields:** `name`, `description`, `privacyType`, `playableDevices[]`
- **Fallbacks:** none
- **Notes:**
  - App converts cookie shape to cloud/v2-like shape: displayName, description, visibility, desktopEnabled, mobileEnabled, tabletEnabled, consoleEnabled.
  - Fields not available on this endpoint (voiceChat, VR, privateServerPriceRobux) are omitted.

### 4.5. `develop-universe-configuration-patch` — Update experience name/description/devices (cookie API)

- **Method:** `PATCH`
- **URL template:** `https://develop.roblox.com/v1/universes/{universeId}/configuration`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Non-GET request: app adds X-CSRF-TOKEN from auth.roblox.com/v2/logout and retries once on 403 with a fresh token.
- **Callers:** `app.py:_oc_cookie_universe_patch`, `app.py:api_cloud_universe (PATCH /api/cloud/universe/<id>)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Content-Type` — string (optional; application/json)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
  - `X-CSRF-TOKEN` — string (optional; From _oc_csrf_token)
- **Request body kind:** `json`
- **Request body:** Only fields present in the mapped request are sent; device update first GETs current configuration and merges Computer/Phone/Tablet/Console.
- **Request body fields:**
  - `name` — string (optional; Only when displayName supplied)
  - `description` — string (optional; Only when description supplied)
  - `playableDevices` — array (optional)
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** JSON configuration result; app returns it in local response data (or wrapped error message).
- **Used response fields:** `JSON response passed through`, `HTTP status`
- **Fallbacks:** none
- **Notes:**
  - Only invoked when PATCH body contains at least one of name/description/playableDevices.
  - Fields outside cookie support (visibility is handled separately by activate/deactivate) are skipped and returned to caller in skipped[].
  - A 403 with a new x-csrf-token updates _OC_CSRF and the request is retried once.

### 4.6. `develop-universe-activate` — Make experience public (cookie API)

- **Method:** `POST`
- **URL template:** `https://develop.roblox.com/v1/universes/{universeId}/activate`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Cookie plus X-CSRF-TOKEN; token refresh/retry on 403.
- **Callers:** `app.py:_oc_cookie_universe_patch`, `app.py:api_cloud_universe (PATCH visibility=PUBLIC via cookie fallback)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
  - `X-CSRF-TOKEN` — string (optional; From _oc_csrf_token)
- **Request body kind:** `empty`
- **Request body:** No body (empty bytes) sent.
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** JSON result passed through as local data; status determines success.
- **Used response fields:** `JSON response passed through`, `HTTP status`
- **Fallbacks:** none
- **Notes:**
  - Called only after configuration PATCH succeeds when visibility=PUBLIC requested.

### 4.7. `develop-universe-deactivate` — Make experience private (cookie API)

- **Method:** `POST`
- **URL template:** `https://develop.roblox.com/v1/universes/{universeId}/deactivate`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) — Cookie plus X-CSRF-TOKEN; token refresh/retry on 403.
- **Callers:** `app.py:_oc_cookie_universe_patch`, `app.py:api_cloud_universe (PATCH visibility=PRIVATE via cookie fallback)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Cookie` — string (optional; .ROBLOSECURITY=...)
  - `X-CSRF-TOKEN` — string (optional; From _oc_csrf_token)
- **Request body kind:** `empty`
- **Request body:** No body (empty bytes) sent.
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** JSON result passed through as local data.
- **Used response fields:** `JSON response passed through`, `HTTP status`
- **Fallbacks:** none
- **Notes:**
  - Client shows an explicit warning before switching to private because it removes all players from running servers.

### 4.8. `games-group-games` — List games published by a group

- **Method:** `GET`
- **URL template:** `https://games.roblox.com/v2/groups/{groupId}/games?accessFilter=2&limit=50&sortOrder=Desc[&cursor={cursor}]`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) optional — Public endpoint; _rbx_get_json forwards cookie if present.
- **Callers:** `app.py:api_studio_games (GET /api/studio/games via studio_games config groupId)`
- **Timeout:** 20 s
- **Observed / handled HTTP statuses:** `200`, `400`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Desktop Chrome 124 UA)
  - `Accept` — string (optional; application/json, text/plain, */*)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY if present)
- **Query parameters:**
  - `accessFilter` — integer (optional; 2)
  - `limit` — integer (optional; 50)
  - `sortOrder` — string (optional; Desc)
  - `cursor` — string (optional; nextPageCursor from previous page)
- **Request body kind:** `none`
- **Response schema:** `{data: [object], nextPageCursor: string}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
  - `nextPageCursor` — string (optional; Optional cursor; app fetches up to 10 pages)
- **Used response fields:** `data[].id`, `data[].name`, `data[].rootPlace.id`, `data[].updated`, `data[].created`, `data[].creator.name`, `nextPageCursor`
- **Fallbacks:** none
- **Notes:**
  - Only used when studio_games.json config sets groupId; auto mode instead lists groups via develop-group-universes.

## 5. Open Cloud: Toolbox & experience settings

Open Cloud endpoints with API-key first and legacy cookie fallback (via=api-key|cookie).

### 5.1. `toolbox-assets-search` — Search Creator Store / Toolbox assets

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/toolbox-service/v2/assets:search?searchCategoryType={category}&query={query}&pageToken={pageToken}&maxPageSize={maxPageSize}`
- **Auth:** API key (`x-api-key`) — Tried first when a key exists; needs creator-store-product:read. OR cookie (`Cookie: .ROBLOSECURITY`) — Fallback if no key or key request returns 401/403. — App tries key then cookie via _oc_dual; result includes via=api-key|cookie.
- **Callers:** `app.py:api_cloud_toolbox_search (GET /api/cloud/toolbox/search)`, `cloud.js:tbSearch`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `x-api-key` — string (optional; Present on key attempt)
  - `User-Agent` — string (optional; Desktop Chrome 124 UA on cookie attempt)
  - `Accept` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; .ROBLOSECURITY on cookie attempt)
- **Query parameters:**
  - `searchCategoryType` — string (required; Required; one of Audio, Model, Decal, Plugin, MeshPart, Video, FontFamily)
  - `query` — string (optional; User search text, max 200 chars)
  - `pageToken` — string (optional; Optional continuation token, max 500 chars)
  - `maxPageSize` — integer (optional; Default 24 from local route)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** Toolbox-service JSON; exact Roblox docs are limited. cloud.js defensively picks the first array property (data/assets/results/etc.) and any pageToken/cursor string.
- **Used response fields:** `any array property (items)`, `items[].asset / creatorStoreAsset / flat item`, `item.id/assetId/displayName/name/title`, `creatorStoreProduct.purchasePrice.quantity.significand/exponent`, `any *pageToken*/*cursor* string for next page`
- **Fallbacks:**
  - `toolbox-assets-search` — Cookie attempt after key missing or 401/403; via field tells caller which path answered.
- **Notes:**
  - Local route rejects unknown category with 400; frontend categories match Roblox list.
  - The local response wraps Roblox JSON in {ok,status,data,via,error?}; cloud.js uses asset.id/displayName and nested creatorStoreAsset when present.
  - API-key permissions: creator-store-product:read.

### 5.2. `toolbox-asset-details` — Read Creator Store asset details

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/toolbox-service/v2/assets/{assetId}`
- **Auth:** API key (`x-api-key`) — Tried first; creator-store-product:read. OR cookie (`Cookie: .ROBLOSECURITY`) — Fallback on no key or key 401/403.
- **Callers:** `app.py:api_cloud_toolbox_asset (GET /api/cloud/toolbox/asset/<asset_id>)`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `x-api-key` — string (optional; Key attempt)
  - `User-Agent` — string (optional; Cookie attempt Chrome UA)
  - `Accept` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
  - `Cookie` — string (optional; Cookie attempt .ROBLOSECURITY)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** Creator Store asset details JSON; app passes through verbatim in local data.
- **Used response fields:** `passed through to local client`
- **Fallbacks:**
  - `toolbox-asset-details` — Cookie attempt after key 401/403 or missing key.
- **Notes:**
  - Local route requires numeric asset_id and returns _oc_reply with via and error details for 401/403 key failures.

### 5.3. `cloud-v2-universe-get` — Get experience settings (cloud/v2)

- **Method:** `GET`
- **URL template:** `https://apis.roblox.com/cloud/v2/universes/{universeId}`
- **Auth:** API key (`x-api-key`) — Tried first; needs universe:read. OR cookie (`Cookie: .ROBLOSECURITY`) — Fallback via develop-universe-configuration-get.
- **Callers:** `app.py:api_cloud_universe (GET /api/cloud/universe/<id>)`, `cloud.js:exLoad`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `x-api-key` — string (optional; Key attempt)
  - `Accept` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
  - `User-Agent` — string (optional; Cookie fallback uses Chrome UA)
  - `Cookie` — string (optional; Cookie fallback .ROBLOSECURITY)
- **Request body kind:** `none`
- **Response schema:** `{displayName: string, description: string, visibility: string, desktopEnabled: boolean, mobileEnabled: boolean, tabletEnabled: boolean, consoleEnabled: boolean, vrEnabled: boolean, voiceChatEnabled: boolean, privateServerPriceRobux: integer}`; Content-Type `application/json`
- **Response fields:**
  - `displayName` — string (optional; Experience name)
  - `description` — string (optional; Description)
  - `visibility` — string (optional; PUBLIC | PRIVATE | VISIBILITY_UNSPECIFIED)
  - `desktopEnabled` — boolean (optional; Desktop playable flag)
  - `mobileEnabled` — boolean (optional; Phone playable flag)
  - `tabletEnabled` — boolean (optional; Tablet playable flag)
  - `consoleEnabled` — boolean (optional; Console playable flag)
  - `vrEnabled` — boolean (optional; VR flag (key only))
  - `voiceChatEnabled` — boolean (optional; Voice chat flag (key only))
  - `privateServerPriceRobux` — integer (optional; Private server price in Robux (key only))
- **Response note:** cloud/v2 Universe shape; app also tolerates other fields and returns JSON verbatim.
- **Used response fields:** `displayName`, `description`, `visibility`, `desktopEnabled`, `mobileEnabled`, `tabletEnabled`, `consoleEnabled`, `vrEnabled`, `voiceChatEnabled`, `privateServerPriceRobux`
- **Fallbacks:**
  - `develop-universe-configuration-get` — No API key, key request 401/403, or cloud path fails with non-2xx.
- **Notes:**
  - API key permissions: universe:read.
  - Cookie path returns only subset; fields unavailable there are omitted and UI disables controls for them.

### 5.4. `cloud-v2-universe-patch` — Update experience settings (cloud/v2)

- **Method:** `PATCH`
- **URL template:** `https://apis.roblox.com/cloud/v2/universes/{universeId}?updateMask={fields}`
- **Auth:** API key (`x-api-key`) — Tried first; needs universe:write. OR cookie (`Cookie: .ROBLOSECURITY`) — Fallback maps supported fields to develop PATCH/activate/deactivate; unsupported fields go to skipped[].
- **Callers:** `app.py:api_cloud_universe (PATCH /api/cloud/universe/<id>)`, `cloud.js:exApply`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `x-api-key` — string (optional; Key attempt)
  - `Accept` — string (optional; application/json)
  - `Content-Type` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
- **Query parameters:**
  - `updateMask` — string (required; Comma-separated names of body fields; built from keys present in validated body)
- **Request body kind:** `json`
- **Request body:** Local route accepts only keys from _OC_UNIVERSE_FIELDS and validates types; at least one field is required.
- **Request body fields:**
  - `displayName` — string (optional; Non-empty allowed string; only if supplied)
  - `description` — string (optional; String; only if supplied)
  - `visibility` — string (optional; PUBLIC or PRIVATE; app validates local input)
  - `desktopEnabled` — boolean (optional; bool)
  - `mobileEnabled` — boolean (optional; bool)
  - `tabletEnabled` — boolean (optional; bool)
  - `consoleEnabled` — boolean (optional; bool)
  - `vrEnabled` — boolean (optional; bool)
  - `voiceChatEnabled` — boolean (optional; bool)
  - `privateServerPriceRobux` — integer (optional; integer)
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** JSON result from update operation; app passes through in data.
- **Used response fields:** `JSON response passed through to client`, `HTTP status`
- **Fallbacks:**
  - `develop-universe-configuration-patch` — Cookie fallback; visibility is applied through develop activate/deactivate and unsupported fields returned in skipped[].
- **Notes:**
  - API key permissions: universe:write.
  - Cookie fallback calls develop configuration GET/PATCH and activate/deactivate as needed; any unsupported fields are skipped rather than sent.
  - cloud.js checks result.data.skipped and reports skipped fields to the user.

### 5.5. `cloud-v2-universe-restart` — Restart all running servers of an experience

- **Method:** `POST`
- **URL template:** `https://apis.roblox.com/cloud/v2/universes/{universeId}:restartServers`
- **Auth:** API key (`x-api-key`) — API key only; app rejects with local 400 when no key exists. Needs universe:write.
- **Callers:** `app.py:api_cloud_universe_restart (POST /api/cloud/universe/<id>/restart)`, `cloud.js:exRestart`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `x-api-key` — string (required; Open Cloud API key)
  - `Accept` — string (optional; application/json)
  - `Content-Type` — string (optional; application/json)
  - `Accept-Encoding` — string (optional; identity)
- **Request body kind:** `json`
- **Request body:** Empty JSON object {} sent by app.
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** JSON response from restart operation; app passes through as data.
- **Used response fields:** `JSON response passed through`, `HTTP status`
- **Fallbacks:** none
- **Notes:**
  - No cookie analog implemented in app; requires API key with universe:write.

## 6. Assistant (OpenAI-compatible provider)

Server-side proxy for /api/assistant/*. Base URL defaults to https://openrouter.ai/api/v1 and is configurable; frontend presets are OpenRouter, Groq, Mistral, local Ollama (http://localhost:11434/v1) and Polza.ai. Only requests from localhost by default (RSW_ASSISTANT_ALLOW_REMOTE=1 overrides).

### 6.1. `assistant-models` — List provider models

- **Method:** `GET`
- **URL template:** `{base_url}/models`
- **Auth:** header `Authorization` optional — Bearer <api_key> when saved; local Ollama accepts no key. — Optional provider key; header omitted when api_key is empty.
- **Callers:** `app.py:assistant_models (GET /api/assistant/models, timeout=30)`, `app.py:_ai_window (GET /models with timeout=8 to read context window)`, `assistant.js:ai-load`
- **Timeout:** 30 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; roblox-studio-web/1.0)
  - `Accept` — string (optional; application/json)
  - `Authorization` — string (optional; Bearer <api_key> only if configured)
- **Request body kind:** `none`
- **Response schema:** `{data: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `data` — array (optional)
- **Response note:** Also tolerates a bare JSON array of model objects.
- **Response handling:** App reads first 500 string ids; remembers window fields (>=512) in _AI_WIN_CACHE for token budgeting.
- **Used response fields:** `data[].id`, `data[].context_length/context_window/max_model_len/max_context_length/n_ctx/top_provider.context_length`
- **Fallbacks:**
  - `assistant-chat-completions` — Window lookup failure is ignored; reply max_tokens falls back to _AI_DEFAULT_WINDOW=32768 estimate.
- **Notes:**
  - Local route /api/assistant/models returns {ok:true, models:[ids], contexts:{id:window}}; errors become 502 with provider body snippet.
  - _ai_window request timeout is 8 s and caches failures for 5 minutes.

### 6.2. `assistant-chat-completions` — Create a streaming chat completion

- **Method:** `POST`
- **URL template:** `{base_url}/chat/completions`
- **Auth:** header `Authorization` optional — Bearer <api_key> when saved; omitted for local providers without key.
- **Callers:** `app.py:assistant_chat (POST /api/assistant/chat)`, `assistant.js:send`
- **Timeout:** 120 s
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `404`, `422`, `429`, `500`, `502`
- **Request headers:**
  - `User-Agent` — string (optional; roblox-studio-web/1.0)
  - `Accept` — string (optional; application/json)
  - `Content-Type` — string (optional; application/json)
  - `Authorization` — string (optional; Bearer <api_key> only if configured)
- **Request body kind:** `json`
- **Request body:** App retries with alternate bodies only on HTTP 400/404/422: image+reasoning, image without reasoning, no image+reasoning, no image without reasoning, then max_tokens=3000 fallback if reply_mt>3000.
- **Request body fields:**
  - `model` — string (required; Selected provider model id)
  - `stream` — boolean (required; Always true from app)
  - `temperature` — number (required; Always 0.3)
  - `max_tokens` — integer (required; Computed from model window: max(3000, min(12000, window//4)), default 6000 when window unknown)
  - `reasoning` — object (optional; Optional; OpenRouter variants try with and without it)
    - `reasoning.effort` — string (optional; "low" only when base URL contains openrouter.ai and variant uses reasoning)
  - `messages` — array (required; system prompt + up to 12 trimmed history messages; last user message may carry editor context, image note)
- **Response schema:** `text/event-stream`; Content-Type `text/event-stream`
- **Response note:** Streaming SSE lines "data: {...}" ending with "data: [DONE]".
- **Response handling:** Local route forwards extracted content deltas as text/plain streaming; displays provider error snippets or service pulse for reasoning-only deltas.
- **Used response fields:** `choices[0].delta.content`, `choices[0].delta.reasoning`, `choices[0].delta.reasoning_content`, `choices[0].delta.reasoning_details`, `usage.prompt_tokens`, `error`
- **Fallbacks:**
  - `assistant-chat-completions` — Body variants retried on 400/404/422; image dropped if model rejects it. Other errors return local 502. Provider stream errors are appended as text.
- **Notes:**
  - System prompt includes editor context; screenshot data URL sent only in last user message (size and data:image/jpeg|png|webp;base64 checked).
  - OpenRouter base URLs get reasoning={effort:"low"} variants; non-OpenRouter sends plain body only.
  - App calibrates prompt token estimator from usage.prompt_tokens when an image was not sent.
  - SSE "" is emitted locally while only reasoning deltas arrive so the client shows a thinking pulse.

## 7. GitHub API, raw files & releases

GitHub REST calls for collaboration sync, raw configuration/vendor fallbacks, update prompts and release maintenance.

### 7.1. `github-repo-get` — Read repository metadata and permissions

- **Method:** `GET`
- **URL template:** `https://api.github.com/repos/{owner}/{repo}`
- **Auth:** Bearer (`Authorization: Bearer <token>`) — Fine-grained PAT with access to this one repository; validated locally before use.
- **Callers:** `app.py:_gh_req`, `app.py:_cg_setup_api (collaboration git setup via API)`
- **Timeout:** 60 s
- **Observed / handled HTTP statuses:** `200`, `301`, `401`, `403`, `404`, `409`, `429`, `500`
- **Request headers:**
  - `Authorization` — string (optional; Bearer <token>)
  - `Accept` — string (optional; application/vnd.github+json)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28)
  - `User-Agent` — string (optional; roblox-studio-web)
- **Request body kind:** `none`
- **Response schema:** `{id: integer, name: string, full_name: string, default_branch: string, permissions: {push: boolean}}`; Content-Type `application/json`
- **Response fields:**
  - `id` — integer (optional)
  - `name` — string (optional)
  - `full_name` — string (optional)
  - `default_branch` — string (optional; Stored as collaboration branch, fallback main)
  - `permissions` — object (optional)
    - `permissions.push` — boolean (optional; false -> local error asking Contents: Read and write token)
- **Response note:** Standard repository JSON; `message` appears on errors.
- **Used response fields:** `default_branch`, `permissions.push`, `message (errors)`
- **Fallbacks:** none
- **Notes:**
  - Base URL can be overridden by RSW_GH_API (default https://api.github.com).

### 7.2. `github-contents-get` — Read files or directory listing from a repository

- **Method:** `GET`
- **URL template:** `https://api.github.com/repos/{owner}/{repo}/contents/{path}?ref={branch}`
- **Auth:** Bearer (`Authorization: Bearer <token>`) — Collaboration token; directory listing JSON or raw file bytes depending on Accept.
- **Callers:** `app.py:_gh_req`, `app.py:_gh_get`, `app.py:_cg_setup_api (meta.json, base.rbxl)`, `app.py:_cg_fetch_api (ops/ directory, other authors' ops/*.jsonl)`
- **Timeout:** 120 s
- **Observed / handled HTTP statuses:** `200`, `301`, `401`, `403`, `404`, `409`, `429`, `500`
- **Request headers:**
  - `Authorization` — string (optional; Bearer <token>)
  - `Accept` — string (optional; application/vnd.github+json normally; application/vnd.github.raw+json when raw=True)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28)
  - `User-Agent` — string (optional; roblox-studio-web)
- **Query parameters:**
  - `ref` — string (optional; Branch name, default_branch from repo metadata)
- **Request body kind:** `none`
- **Response schema:** `object | array | binary`; Content-Type `application/json`
- **Response note:** JSON file metadata/content normally; JSON array of entries for directories; raw bytes with raw Accept.
- **Response handling:** Code checks 200/404 and parses JSON for listing, or reads raw bytes for base.rbxl and ops files.
- **Used response fields:** `directory entries[].name`, `entries[].sha`, `file metadata sha/content`, `raw bytes when raw=True`
- **Fallbacks:** none
- **Notes:**
  - 404 for meta.json is expected when starting a new collaboration; 404 for ops/ means nobody has uploaded edits yet.

### 7.3. `github-contents-put` — Create or update a repository file

- **Method:** `PUT`
- **URL template:** `https://api.github.com/repos/{owner}/{repo}/contents/{path}`
- **Auth:** Bearer (`Authorization: Bearer <token>`) — Collaboration token with Contents: Read and write.
- **Callers:** `app.py:_gh_req`, `app.py:_gh_put`, `app.py:_cg_setup_api (base.rbxl, meta.json)`, `app.py:_cg_sync_api (ops/<slug>.jsonl)`
- **Timeout:** 180 s
- **Observed / handled HTTP statuses:** `200`, `201`, `401`, `403`, `404`, `409`, `422`, `429`, `500`
- **Request headers:**
  - `Authorization` — string (optional; Bearer <token>)
  - `Accept` — string (optional; application/vnd.github+json)
  - `Content-Type` — string (optional; application/json)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28)
  - `User-Agent` — string (optional; roblox-studio-web)
- **Request body kind:** `json`
- **Request body:** JSON metadata object; binary data is base64 encoded in content.
- **Request body fields:**
  - `message` — string (required; Commit message; localized prefix plus path/author)
  - `content` — string (required; Base64-encoded file bytes)
  - `branch` — string (required; Target branch)
  - `sha` — string (optional; Blob sha for updates; omitted for creates)
- **Response schema:** `{content: {sha: string}, commit: any}`; Content-Type `application/json`
- **Response fields:**
  - `content` — object (optional)
    - `content.sha` — string (optional; New blob sha stored in g.sha[path] for subsequent updates)
  - `commit` — any (optional; Commit metadata, not read)
- **Response note:** GitHub write response; app reads content.sha.
- **Used response fields:** `content.sha`, `message (errors)`
- **Fallbacks:**
  - `github-contents-get` — On 409/422 lost-sha conflict, app fetches current file metadata (first sync attempt) and retries PUT with fetched sha.
- **Notes:**
  - Empty-repo error includes GitHub message "empty" and is mapped to a user-facing hint to initialize README.

### 7.4. `github-releases-list` — List repository releases (update checks & cleanup)

- **Method:** `GET`
- **URL template:** `https://api.github.com/repos/{owner}/{repo}/releases?per_page={perPage}[&page={page}]`
- **Auth:** Bearer (`Authorization: Bearer <token>`) optional — Only cleanup-releases.py --apply/list includes GITHUB_TOKEN or GH_TOKEN; app/browser/Android calls are unauthenticated.
- **Callers:** `script.js:_maybeShowUpdatePrompt (perPage=30)`, `android/.../OtaUpdater.kt:checkAndUpdate (perPage=10)`, `.github/scripts/cleanup-releases.py:list_releases (perPage=100, page=N until short page)`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `301`, `304`, `401`, `403`, `404`, `422`, `429`, `500`
- **Request headers:**
  - `Accept` — string (optional; application/vnd.github+json)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28 (cleanup script))
  - `User-Agent` — string (optional; cleanup-releases-script (cleanup script); browser/Android defaults otherwise)
  - `Authorization` — string (optional; Bearer <token> only in cleanup script if env token set)
- **Query parameters:**
  - `per_page` — integer (required; 30 web update prompt, 10 Android OTA, 100 cleanup pagination)
  - `page` — integer (optional; Cleanup script page number starting 1)
- **Request body kind:** `none`
- **Response schema:** `[{id: integer, tag_name: string, name: string, draft: boolean, prerelease: boolean, created_at: string, html_url: string, assets: [object]}]`; Content-Type `application/json`
- **Response handling:** Array may be in non-chronological order; OTA picks newest by created_at, cleanup sorts by created_at descending.
- **Used response fields:** `[].id`, `[].tag_name`, `[].name`, `[].draft`, `[].prerelease`, `[].created_at`, `[].html_url`, `[].assets[].name`, `[].assets[].browser_download_url`
- **Fallbacks:** none
- **Notes:**
  - Web prompt only considers stable releases matching /^v1\.(\d+)$/ and compares to Android app versionCode; opens html_url via AndroidBridge.openUrl (github.com only).
  - OTA looks for release asset named version.json and treats other assets as hotpatch files keyed by name.
  - Timeout 8 s in script.js AbortController and OtaUpdater; network failure is silently ignored (non-critical update checks).

### 7.5. `github-release-version-json` — Download OTA manifest version.json asset

- **Method:** `GET`
- **URL template:** `{release.assets[name="version.json"].browser_download_url}`
- **Auth:** none — Public release asset URL (github.com / objects.githubusercontent.com redirect).
- **Callers:** `android/.../OtaUpdater.kt:checkAndUpdate`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `302`, `403`, `404`, `500`
- **Request headers:**
  - `Accept` — string (optional; application/vnd.github+json)
  - `Accept-Encoding` — string (optional; identity set by downloadToFile)
- **Request body kind:** `none`
- **Response schema:** `{version: string, files: object}`; Content-Type `application/json`
- **Response fields:**
  - `version` — string (required; Hotpatch version compared with SharedPreferences)
  - `files` — object (optional; Mapping relative filename -> expected lowercase sha256 hex digest)
- **Used response fields:** `version`, `files (keys and sha256 strings)`
- **Fallbacks:** none
- **Notes:**
  - Only hot-update releases contain version.json; ordinary full v1.N releases omit it and OTA exits quietly.

### 7.6. `github-release-asset-download` — Download release APK/hotpatch asset

- **Method:** `GET`
- **URL template:** `{release.assets[].browser_download_url}`
- **Auth:** none — Public release asset.
- **Callers:** `android/.../OtaUpdater.kt:downloadToFile`, `script.js update prompt (user opens release html_url in browser)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `206`, `302`, `403`, `404`, `500`
- **Request headers:**
  - `Accept-Encoding` — string (optional; identity explicitly, so HttpURLConnection does not guess transparent gzip)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** Binary asset bytes; hotpatch downloads are verified against files[name] sha256 after writing staging.
- **Used response fields:** `binary bytes`, `sha256 validation`
- **Fallbacks:** none
- **Notes:**
  - OTA downloads changed files into hotpatch_staging, validates every sha256, then atomically renames to hotpatch/.
  - Full APK assets are not downloaded by app code; user opens GitHub release page in external browser.

### 7.7. `github-release-delete` — Delete old release (maintenance script)

- **Method:** `DELETE`
- **URL template:** `https://api.github.com/repos/{repo}/releases/{id}`
- **Auth:** Bearer (`Authorization: Bearer <token>`) — GITHUB_TOKEN or GH_TOKEN required for --apply.
- **Callers:** `.github/scripts/cleanup-releases.py:main`
- **Timeout:** 60 s
- **Observed / handled HTTP statuses:** `204`, `401`, `403`, `404`, `422`, `429`, `500`
- **Request headers:**
  - `Authorization` — string (optional; Bearer <token>)
  - `Accept` — string (optional; application/vnd.github+json)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28)
  - `User-Agent` — string (optional; cleanup-releases-script)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** Empty or JSON response; script ignores body and only catches HTTP errors.
- **Used response fields:** `HTTP status only`
- **Fallbacks:** none
- **Notes:**
  - Only runs with --apply; default is dry run.

### 7.8. `github-tag-ref-delete` — Delete git tag ref of a removed release

- **Method:** `DELETE`
- **URL template:** `https://api.github.com/repos/{repo}/git/refs/tags/{tag}`
- **Auth:** Bearer (`Authorization: Bearer <token>`) — GITHUB_TOKEN or GH_TOKEN required for --apply.
- **Callers:** `.github/scripts/cleanup-releases.py:main`
- **Timeout:** 60 s
- **Observed / handled HTTP statuses:** `204`, `401`, `403`, `404`, `422`, `429`, `500`
- **Request headers:**
  - `Authorization` — string (optional; Bearer <token>)
  - `Accept` — string (optional; application/vnd.github+json)
  - `X-GitHub-Api-Version` — string (optional; 2022-11-28)
  - `User-Agent` — string (optional; cleanup-releases-script)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/json`
- **Response note:** Empty/JSON response; 404 and 422 are ignored as already-deleted tag.
- **Used response fields:** `HTTP status; 404/422 ignored`
- **Fallbacks:** none
- **Notes:**
  - Skipped when --keep-tags is passed; script sleeps 1 s between deleted releases by default.

### 7.9. `raw-github-studio-games` — Load remote studio_games.json settings

- **Method:** `GET`
- **URL template:** `https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/studio_games.json`
- **Auth:** none
- **Callers:** `app.py:_studio_remote_config`, `app.py:api_studio_games (GET /api/studio/games)`
- **Timeout:** 6 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; RbxStudioWeb)
  - `Accept` — string (optional; application/json)
  - `Cache-Control` — string (optional; no-cache)
- **Request body kind:** `none`
- **Response schema:** `{title: string, groupId: integer, games: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `title` — string (optional; Optional title override)
  - `groupId` — integer (optional; Group id whose games should be pulled via games.roblox.com)
  - `games` — array (optional)
- **Response note:** Same schema as local studio_games.json.
- **Used response fields:** `title`, `groupId`, `games[].name/placeId/universeId`, `url? local override`
- **Fallbacks:**
  - `raw-github-studio-games` — On network/JSON failure app reads studio_games.cache.json from data dir, then baked STUDIO_GAMES_DEFAULT. URL overridable by RSW_STUDIO_URL or local studio_games.json url field.
- **Notes:**
  - Remote config cached in memory for 5 minutes and persisted to studio_games.cache.json after each success.

### 7.10. `raw-github-vendor` — Download/fetch vendor JS fallback from repository raw

- **Method:** `GET`
- **URL template:** `https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/vendor/{filename}`
- **Auth:** none
- **Callers:** `app.py:_download_vendor_file (fallback for any missing .js vendor file)`, `app.py:VENDOR_SOURCES cm6-bundle.min.js primary URL`, `script.js:ensureFengariLoaded (last fallback mirror)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 for server download; browser UA for script tag)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript source bytes for vendor library.
- **Used response fields:** `binary/source bytes`, `HTTP success + non-empty body`
- **Fallbacks:** none
- **Notes:**
  - Server downloads into vendor/<filename>.part then atomically replaces vendor/<filename>. Concurrent requests safe.

## 8. Web pages, DNS-over-HTTPS, frontend libraries & build downloads

Non-API HTTP calls made by the Android WebView, browser fallbacks, DoH anti-DNS-block path, Gradle/CI downloads.

### 8.1. `roblox-web-login` — Open Roblox sign-in page (Android WebView)

- **Method:** `GET`
- **URL template:** `https://www.roblox.com/login`
- **Auth:** none — User signs in inside RobloxLoginActivity WebView; Roblox sets .ROBLOSECURITY cookie which app extracts and saves.
- **Callers:** `android/.../RobloxLoginActivity.kt:LOGIN_URL`, `script.js / AndroidBridge.openRobloxLogin (UI login dialog)`
- **Observed / handled HTTP statuses:** `200`, `302`, `403`, `429`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Android WebView browser UA)
- **Request body kind:** `none`
- **Response schema:** `text/html`; Content-Type `text/html`
- **Response note:** Roblox login SPA HTML; polls WebView cookies on a 700 ms timer and finishes after navigation leaves /login or /signup.
- **Used response fields:** `WebView cookie .ROBLOSECURITY after navigation`
- **Fallbacks:** none
- **Notes:**
  - The app never asks for the password in chat or in its own fields; login is done on Roblox page in WebView.
  - RobloxLoginActivity polls CookieManager for domain https://www.roblox.com and returns EXTRA_COOKIE to MainActivity/app.py storage.

### 8.2. `roblox-headshot-thumbnail` — Preview user headshot image by userId

- **Method:** `GET`
- **URL template:** `https://www.roblox.com/headshot-thumbnail/image?userId={userId}&width=100&height=100&format=png`
- **Auth:** none
- **Callers:** `script.js:fetchUserIdByUsername (avatar-by-username dialog preview)`
- **Observed / handled HTTP statuses:** `200`, `301`, `302`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Browser/WebView default)
- **Query parameters:**
  - `userId` — integer (required)
  - `width` — integer (optional; 100)
  - `height` — integer (optional; 100)
  - `format` — string (optional; png)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `image/png`
- **Response note:** PNG image bytes; assigned directly to img.src as preview.
- **Used response fields:** `image displayed in preview`
- **Fallbacks:** none
- **Notes:**
  - May be blocked in WebView without network/VPN; only a preview, avatar fetch later uses thumbnails API.

### 8.3. `doh-cloudflare` — Resolve A record via Cloudflare DoH

- **Method:** `GET`
- **URL template:** `https://1.1.1.1/dns-query?name={host}&type=A`
- **Auth:** none
- **Callers:** `app.py:_doh_resolve`, `app.py:_fetch_via_doh (fallback from /api/roblox/thumb)`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `400`, `403`, `429`, `500`
- **Request headers:**
  - `Accept` — string (optional; application/dns-json)
- **Query parameters:**
  - `name` — string (required; Hostname)
  - `type` — string (required; A)
- **Request body kind:** `none`
- **Response schema:** `{Answer: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `Answer` — array (optional)
- **Used response fields:** `Answer[].type==1`, `Answer[].data`
- **Fallbacks:**
  - `doh-google-ip` — No A records or request error.
- **Notes:**
  - _DOH_CACHE caches resolved IP list per host indefinitely while process lives.

### 8.4. `doh-google-ip` — Resolve A record via Google DoH by IP

- **Method:** `GET`
- **URL template:** `https://8.8.8.8/resolve?name={host}&type=A`
- **Auth:** none
- **Callers:** `app.py:_doh_resolve`, `app.py:_fetch_via_doh`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `400`, `403`, `500`
- **Request headers:**
  - `Accept` — string (optional; application/dns-json)
- **Query parameters:**
  - `name` — string (required)
  - `type` — string (required; A)
- **Request body kind:** `none`
- **Response schema:** `{Answer: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `Answer` — array (optional)
- **Used response fields:** `Answer[].type==1`, `Answer[].data`
- **Fallbacks:**
  - `doh-google-dns` — No A records or error.
- **Notes:**
  - Tried second after Cloudflare IP DoH.

### 8.5. `doh-google-dns` — Resolve A record via dns.google

- **Method:** `GET`
- **URL template:** `https://dns.google/resolve?name={host}&type=A`
- **Auth:** none
- **Callers:** `app.py:_doh_resolve`, `app.py:_fetch_via_doh`
- **Timeout:** 8 s
- **Observed / handled HTTP statuses:** `200`, `400`, `403`, `500`
- **Request headers:**
  - `Accept` — string (optional; application/dns-json)
- **Query parameters:**
  - `name` — string (required)
  - `type` — string (required; A)
- **Request body kind:** `none`
- **Response schema:** `{Answer: [object]}`; Content-Type `application/json`
- **Response fields:**
  - `Answer` — array (optional)
- **Used response fields:** `Answer[].type==1`, `Answer[].data`
- **Fallbacks:** none
- **Notes:**
  - Last DoH fallback; _fetch_via_doh then connects to resolved IP with SNI hostname and original WebHeaders (minus Host) for CDN thumbnails.

### 8.6. `cdnjs-three` — Three.js r128 library

- **Method:** `GET`
- **URL template:** `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`
- **Auth:** none
- **Callers:** `app.py:VENDOR_SOURCES + _download_vendor_file (server auto-download to vendor/)`, `script.js:Three.js loader (CDN fallback when vendor file missing)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 on server download; browser UA in script tag)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript library source.
- **Used response fields:** `script loaded into browser`, `bytes written to vendor/three.min.js`
- **Fallbacks:**
  - `raw-github-vendor` — Server download failure; for browser direct fallback script order tries vendor/three.min.js then this CDN.
- **Notes:**
  - VENDOR_SOURCES primary URL; app stores local vendor/three.min.js.

### 8.7. `jsdelivr-mtlloader` — Three.js MTLLoader r128 addon

- **Method:** `GET`
- **URL template:** `https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/MTLLoader.js`
- **Auth:** none
- **Callers:** `app.py:VENDOR_SOURCES`, `script.js:ensureObjMtlLoaders (fallback for vendor/MTLLoader.js)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 server / browser)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript source.
- **Used response fields:** `loaded when OBJ/MTL avatar or model is used`
- **Fallbacks:**
  - `raw-github-vendor` — Server auto-download fallback only for .js files.
- **Notes:**
  - Frontend tries local vendor/MTLLoader.js first, then this CDN.

### 8.8. `jsdelivr-objloader` — Three.js OBJLoader r128 addon

- **Method:** `GET`
- **URL template:** `https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/OBJLoader.js`
- **Auth:** none
- **Callers:** `app.py:VENDOR_SOURCES`, `script.js:ensureObjMtlLoaders (fallback for vendor/OBJLoader.js)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 server / browser)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript source.
- **Used response fields:** `loaded when OBJ/MTL avatar or model is used`
- **Fallbacks:**
  - `raw-github-vendor` — Server auto-download fallback only for .js files.
- **Notes:**
  - Frontend tries local vendor/OBJLoader.js first, then this CDN.

### 8.9. `cdnjs-cannon` — Cannon.js 0.6.2 physics library

- **Method:** `GET`
- **URL template:** `https://cdnjs.cloudflare.com/ajax/libs/cannon.js/0.6.2/cannon.min.js`
- **Auth:** none
- **Callers:** `app.py:VENDOR_SOURCES`, `script.js:Cannon.js loader (CDN fallback for vendor/cannon.min.js)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 server / browser)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript source.
- **Used response fields:** `physics in Play mode`
- **Fallbacks:**
  - `raw-github-vendor` — Server auto-download fallback.

### 8.10. `jsdelivr-fengari` — Fengari Web Lua VM 0.1.4

- **Method:** `GET`
- **URL template:** `https://cdn.jsdelivr.net/npm/fengari-web@0.1.4/dist/fengari-web.js`
- **Auth:** none
- **Callers:** `app.py:VENDOR_SOURCES`, `script.js:ensureFengariLoaded (CDN fallback after local vendor/fengari-web.js)`
- **Timeout:** 15 s
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Mozilla/5.0 server / browser)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript source providing window.fengari.
- **Used response fields:** `Lua execution for scripts in Play and in-browser plugins`
- **Fallbacks:**
  - `raw-github-vendor` — Server auto-download fallback; frontend next tries raw GitHub vendor/fengari-web.js.
- **Notes:**
  - Frontend fallback chain includes cache-busting query on local vendor first, then jsdelivr, then raw GitHub.

### 8.11. `gstatic-draco-decoder` — Google Draco mesh decoder 1.5.6

- **Method:** `GET`
- **URL template:** `https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_decoder.js`
- **Auth:** none
- **Callers:** `script.js:Draco loader (dynamic script.src)`
- **Observed / handled HTTP statuses:** `200`, `304`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Browser/WebView default)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/javascript`
- **Response note:** JavaScript decoder source.
- **Used response fields:** `decoding compressed Draco meshes`
- **Fallbacks:** none
- **Notes:**
  - Loaded dynamically only when a Draco-compressed mesh is encountered.

### 8.12. `google-android-cmdline-tools` — Download Android SDK command-line tools (CI build)

- **Method:** `GET`
- **URL template:** `https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip`
- **Auth:** none
- **Callers:** `.github/workflows/build-and-release.yml (curl -sSL -o /tmp/cmdline-tools.zip)`
- **Observed / handled HTTP statuses:** `200`, `302`, `403`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; curl default in GitHub Actions runner)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/zip`
- **Response note:** Android command-line tools zip archive.
- **Used response fields:** `unzipped for sdkmanager to install platform/build-tools for APK build`
- **Fallbacks:** none
- **Notes:**
  - CI-only download; runs in GitHub Actions, not on phone/app runtime.

### 8.13. `google-maven` — Google Maven repository for Android Gradle plugin/dependencies

- **Method:** `GET`
- **URL template:** `https://dl.google.com/dl/android/maven2/{group/path}/{artifact}/{version}/{artifact}-{version}.pom`
- **Auth:** none
- **Callers:** `android/build.gradle: repositories { google() }`, `Gradle Android build in CI`
- **Observed / handled HTTP statuses:** `200`, `302`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Gradle client)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** POM/XML metadata or binary AAR/JAR artifacts resolved by Gradle.
- **Used response fields:** `resolved by Gradle`
- **Fallbacks:**
  - `maven-central` — Dependency repository fallback order.
- **Notes:**
  - Build-time dependency source only, not a runtime API call in app.py.

### 8.14. `maven-central` — Maven Central repository for Kotlin/Android dependencies

- **Method:** `GET`
- **URL template:** `https://repo1.maven.org/maven2/{group/path}/{artifact}/{version}/{artifact}-{version}.pom`
- **Auth:** none
- **Callers:** `android/build.gradle: repositories { mavenCentral() }`, `Gradle Android build in CI`
- **Observed / handled HTTP statuses:** `200`, `302`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Gradle client)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** POM/XML metadata or binary AAR/JAR artifacts resolved by Gradle.
- **Used response fields:** `resolved by Gradle`
- **Fallbacks:** none
- **Notes:**
  - Build-time dependency source only.

### 8.15. `chaquo-maven` — Chaquopy Python Gradle plugin repository

- **Method:** `GET`
- **URL template:** `https://chaquo.com/maven/{group/path}/{artifact}/{version}/{artifact}-{version}.pom`
- **Auth:** none
- **Callers:** `android/build.gradle: maven { url "https://chaquo.com/maven" }`, `Gradle Android build in CI`
- **Observed / handled HTTP statuses:** `200`, `302`, `404`, `500`
- **Request headers:**
  - `User-Agent` — string (optional; Gradle client)
- **Request body kind:** `none`
- **Response schema:** `any`; Content-Type `application/octet-stream`
- **Response note:** Maven metadata/artifacts for com.chaquo.python:gradle:16.0.0 and dependencies.
- **Used response fields:** `resolved by Gradle`
- **Fallbacks:** none
- **Notes:**
  - Build-time dependency source for embedding Python in APK.

## Native Roblox Studio executable strings (not repository HTTP calls)

> **Separate category — `kind: native-studio-exe-string`.** These strings were extracted from `RobloxStudioBeta.exe`; they show an endpoint exists in that Studio build, not how Studio calls it (host, verb, body and auth are implicit or legacy). They are **not** calls executed by roblox-studio-web. Unverified strings can be dead code. See [`studio-reference/web-endpoints.md`](studio-reference/web-endpoints.md) for the fuller raw index.

- Source: Strings extracted from RobloxStudioBeta.exe; index in docs/studio-reference/web-endpoints.md
- Status: Unverified native strings (host/verb/auth may be implicit or legacy). Not HTTP calls made by roblox-studio-web.
- Confirmed by network capture:
  - `PATCH https://apis.roblox.com/assets/user-auth/v1/assets/{placeId} (multipart published true/false)`
  - `GET https://apis.roblox.com/assets/user-auth/v1/operations/{operationId}`
  - `GET https://apis.roblox.com/universes/v1/places/{placeId}/universe`
  - `GET https://develop.roblox.com/v1/universes/{universeId}/configuration`
  - `POST https://develop.roblox.com/v1/universes/{universeId}/activate and /deactivate`

### Publish / save a place

- `https://data.%1/Data/Upload.ashx?assetid=%2 (legacy; 307 -> request-error 404 in 2026 capture)`
- `/Data/NewAsset.ashx`
- `PATCH assets/user-auth/v1/assets/{assetId}`
- `GET assets/user-auth/v1/operations/{id}`
- `universes/v1/universes/create`
- `universes/v1/places/{id}/create`
- `universes/v1/places/{id}/universe`
- `universes/v1/places/{placeId}/publish-status`
- `universes/v1/user/universes/{universeId}/places`
- `universes/v1/universes/{universeId}/places/{placeId}/remove-place`
- `/universes/configure`
- `/v1/universes/%s/configuration`
- `/v2/universes/%s/configuration`
- `/v1/universes/%s/activate`
- `/v1/universes/%s/deactivate`
- `/v1/universes/{universeId}/activation-eligibility`
- `/v2/universes/canUserPublish`
- `/v1/universes/{universeId}/permissions`
- `/creator-queue-api/queue/v1/universes/{universeId}/publish`
- `/places/%s/update`
- `/places/%s/settings`
- `/v1/places/%s`
- `https://create.roblox.com/settings/eligibility/public-publish`
- `Internal: PublishMediator::savePlace, PublishToRobloxWithNotesAction, SaveToRobloxWithNotesAction::saveVersionNotes, StudioPublishService`

### Asset upload / versions

- `/ide/publish/UploadExistingAsset`
- `uploadnewasset`
- `UploadNewImage`
- `UploadNewMesh`
- `UploadNewMeshPart`
- `uploadnewanimation`
- `UploadFromCloudEdit`
- `/assets/user-auth/v1/assets:batchPublish`
- `auth/v1/assets`
- `auth/v1/assets:batchPublish`
- `auth/v1/assets/{assetId}/versions`
- `auth/v1/assets/{assetId}/versions/{versionId}:changeState`
- `auth/v1/assets:multipartUpload`
- `auth/v1/assets:multipartUploadChunkComplete`
- `auth/v1/assets:multipartUploadComplete`
- `/v1/assets/%lld/saved-versions`
- `/v1/assets/%lld/published-versions`
- `/v1/assets/%lld/latest-saved-version`
- `/v1/assets/latest-versions`
- `/v2/assets/{}/versions`
- `/publish/v1/Scripts`
- `/publish/v1/Scripts/%lld`
- `/data/upload/json`
- `asset-permissions-api/v1/assets/check-permissions`
- `asset-permissions-api/v1/assets/check-actions`
- `asset-permissions-api/v1/assets/permissions:batchRequestAccess`
- `asset-permissions-api/v1/universes/{id}/permissions:copyInto`

### Team Create / version history

- `/v1/universes/%lld/teamcreate`
- `/v1/universes/%lld/teamcreate/memberships`
- `/v1/places/%s/teamcreate/active_session/members`
- `/v1/universes/multiget/teamcreate`
- `/v1/team-create`
- `/v1/teamtest/places/{:d}/runninggames`
- `/v2/teamtest/{:d}`
- `/v1/join-team-test`
- `cloud/v1/team-create-execution-internal/{gameId}/queued`
- `cloud/v1/team-create-execution-internal/{executionId}`
- `cloud/v1/team-create-execution-internal/{executionId}/ack`
- `/universe-history/places/%lld/instances/%s/commits`
- `/universe-history/places/%lld/asset-mappings`

### Other native endpoints

- `content-aliases-api/v1/universes/create-alias`
- `content-aliases-api/v1/universes/update-alias`
- `content-aliases-api/v1/universes/delete-alias`
- `content-aliases-api/v1/universes/{}/aliases`
- `cloud/v2/universes/{}/reviewable-content`
- `cloud/v2/universes/{}/reviewable-content:requestReview`
- `cloud/v2/universes/{}/reviewable-content:lease`
- `/studio-user-settings/v1/user/studiodata/%s`
- `/studio-user-data-api/plugin-metadata/batch`
- `/v2/client-version/{}`
- `/v2/client-version/{}/channel/{}`
- `/v2/ota-version/`
- `cloud/v2/universes/{}:generateText`
- `cloud/v2/universes/{}/avatar-creation-tokens:batchGet`
- `/studio-open-place/v1/openplace`
- `/universes/removeplace`
- `/engine-api/v1/proxy/assets`
- `/large-file-upload-service/get-upload-permission`
- `/large-file-upload-service/complete-part-upload`
- `/large-file-upload-service/complete-upload`
- `/large-file-upload-service/abort-upload`
- `/build/upload`

### Unverified query/response fragments stored near strings

- `universeId=%s&placeId=%s`
- `placeId=%s`
- `universeId={}&name={}`
- `universeId={}&name={}&type={}&targetId={}`
- `universeId={}&oldName={}&name={}&type=1&targetId={}`
- `groupId={}`
- `AssetTypeId=21&TargetPlaceId=%s[&groupId=%s]`
- `sortOrder={}&limit={}`
- `&cursor={}`
- `pageToken={}`
- `GET /v2/universes/canUserPublish response: data -> UniverseId, CanPublish`
- `/universes/v1/places/{placeId}/publish-status response: hasPublishedVersion`

## Material Generator (Open Cloud Generative AI — implemented; separate from grouped counts)

> **Implemented in roblox-studio-web.** The backend calls these Open Cloud Generative AI endpoints with an API key first and `.ROBLOSECURITY` cookie fallback; it also provides a local procedural fallback and applies the resulting maps as a MaterialVariant to the selected Part. Not counted in the 8 groups / 59 grouped endpoints; counted separately in `counts.implemented_reference_endpoints`.

- Service: Roblox Open Cloud Material Generation (Generative AI)
- Server: https://apis.roblox.com
- Security: roblox-legacy-cookie (.ROBLOSECURITY), roblox-api-key (x-api-key)
- Tags: Generative AI
- Stability: {"x-roblox-stability": "EXPERIMENTAL", "x-roblox-engine-usability": "{apiKeyWithHttpService: false}", "firstPartyOAuthOnly": true}
- Docs: https://create.roblox.com/docs/cloud/reference/features/generative-ai#MaterialGeneration_*
- User guide (Russian): [`material-generator.md`](material-generator.md)
- Local route `generate`: `POST /api/material/generate`
- Local route `status`: `POST /api/material/status`
- Local route `upload`: `POST /api/material/upload`
- Local route `upload-status`: `POST /api/material/upload-status`
- Local route `preview`: `POST /api/material/preview → GET /api/material/map/<token>`
- Local route `local-fallback`: `POST /api/material/local → GET /api/material/map-file/<token>/<kind>.png`
- Local route `apply`: `POST /api/material/apply`

Open Cloud Generative AI material-generation endpoints observed in the Roblox Open Cloud OpenAPI specification and implemented in roblox-studio-web: the backend calls generate/status/upload/upload-status with an API key first and .ROBLOSECURITY cookie fallback, proxies temporary CDN map previews, offers a local procedural PNG fallback (material.js dialog), and applies the resulting maps as a MaterialVariant to the selected Part.

| Endpoint | Method | URL | Scope | Rate limit | Local route |
|---|---|---|---|---|---|
| `material-generation-generate-material-async` | `POST` | `https://apis.roblox.com/material-generation/v2/generate-material-async` | asset-generation:write | 60/min | `POST /api/material/generate` |
| `material-generation-get-generated-material` | `POST` | `https://apis.roblox.com/material-generation/v2/get-generated-material` | asset-generation:read | 600/min | `POST /api/material/status` |
| `material-generation-upload-material-async` | `POST` | `https://apis.roblox.com/material-generation/v2/upload-material-async` | asset-generation:write | 60/min | `POST /api/material/upload` |
| `material-generation-get-uploaded-material` | `POST` | `https://apis.roblox.com/material-generation/v2/get-uploaded-material` | asset-generation:read | 600/min | `POST /api/material/upload-status` |

### Endpoints

#### `material-generation-generate-material-async` — Generate material async

- **Method:** `POST`
- **URL:** `https://apis.roblox.com/material-generation/v2/generate-material-async`
- **Local route:** `POST /api/material/generate`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) OR API key (`x-api-key`)
- **Scope:** `asset-generation:write`; **Rate limit:** 60/min
- **Request body:** `{"operationId": "uuid (returned in response)", "textPrompt": "string|null", "samples": "int32|null"}`
- **Response:** `{"operationId": "uuid", "error": "TextToImagePublicError|null", "filteredText": "string|null"}`
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `429`, `500`, `503`
- **Notes:**
  - Starts material generation; returns an operationId to poll.
  - Called by POST /api/material/generate via _oc_dual (API key first, account cookie fallback); validates prompt (1..1000 chars) and samples (1..4, default 2).

#### `material-generation-get-generated-material` — Get generated material

- **Method:** `POST`
- **URL:** `https://apis.roblox.com/material-generation/v2/get-generated-material`
- **Local route:** `POST /api/material/status`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) OR API key (`x-api-key`)
- **Scope:** `asset-generation:read`; **Rate limit:** 600/min
- **Request body:** `{"operationId": "uuid"}`
- **Response:** `{"operationId": "uuid", "status": "Pending|Complete|Failed", "materials": "[GeneratedMaterial]|null", "error": "TextToImagePublicError|null"}`
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `429`, `500`, `503`
- **Notes:**
  - Polls generation status until Complete or Failed.
  - Called by POST /api/material/status; HTTP 200 with an error object is treated as failure (_mat_reply/_mat_error_text localizes the errorCode).
  - Temporary CDN URLs in materials are proxied by POST /api/material/preview and GET /api/material/map/<token> (HTTPS rbxcdn.com/*.rbxcdn.com allowlist including redirects, 8 MB/map, 32-entry/48 MB cache, signed URLs never logged).

#### `material-generation-upload-material-async` — Upload material async

- **Method:** `POST`
- **URL:** `https://apis.roblox.com/material-generation/v2/upload-material-async`
- **Local route:** `POST /api/material/upload`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) OR API key (`x-api-key`)
- **Scope:** `asset-generation:write`; **Rate limit:** 60/min
- **Request body:** `{"operationId": "uuid", "sampleIds": "[int32]|null"}`
- **Response:** `{"operationId": "uuid", "error": "TextToImagePublicError|null"}`
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `429`, `500`, `503`
- **Notes:**
  - Uploads chosen generated material samples asynchronously.
  - Called by POST /api/material/upload; validates operationId and a non-empty sampleIds list (1..16 ids, 0..1024).

#### `material-generation-get-uploaded-material` — Get uploaded material

- **Method:** `POST`
- **URL:** `https://apis.roblox.com/material-generation/v2/get-uploaded-material`
- **Local route:** `POST /api/material/upload-status`
- **Auth:** cookie (`Cookie: .ROBLOSECURITY`) OR API key (`x-api-key`)
- **Scope:** `asset-generation:read`; **Rate limit:** 600/min
- **Request body:** `{"operationId": "uuid"}`
- **Response:** `{"operationId": "uuid", "status": "Pending|Complete|Failed", "materials": "[GeneratedMaterial]|null", "error": "TextToImagePublicError|null"}`
- **Observed / handled HTTP statuses:** `200`, `400`, `401`, `403`, `429`, `500`, `503`
- **Notes:**
  - Polls the upload status of an operation.
  - Called by POST /api/material/upload-status; uploaded material URLs are rbxassetid://... ids that POST /api/material/apply writes to MaterialVariant ColorMap/NormalMap/MetalnessMap/RoughnessMap (or localmat:<token>:<kind> from the local fallback).

### Shared types

- **GeneratedMaterial** — {colorMapUrl: string|null, normalMapUrl: string|null, metalnessMapUrl: string|null, roughnessMapUrl: string|null}
- **TextToImagePublicError** — {errorCode: TextToImagePublicErrorCode, message: string|null}
- **TextToImagePublicErrorCode** — `Unknown, GenerationNotEnabled, NotAuthenticated, BadRequestParamsOutOfRange, TextToImageService, TextFullyFiltered, ImageModeration, ImageFiltered, TextFilterFailed, InternalConfiguration, AccountingUserHasNoBudget, AccountingFailed, RefillFailed, MapGenerationFailed, UploadFailed, BadMimeType, OperationDoesNotExist, OperationNotComplete, QuotaExceeded`
- **OperationStatus** — `Pending, Complete, Failed`

### Notes

- Implemented in roblox-studio-web: backend routes in src/app/06-part.py (compiled into app.py), UI in material.js, MaterialVariant rendering/apply in src/app/01-usr-bin-env.py and 06-part.py; API key first, .ROBLOSECURITY cookie fallback via _oc_dual.
- The 4 upstream endpoints are counted separately (material_generator_endpoints=4, part of implemented_reference_endpoints); they are not part of the 8 catalogue groups / 59 grouped endpoints.
- When Roblox returns GenerationNotEnabled or another error, the dialog offers the local procedural fallback (POST /api/material/local); maps are stored in rsw_material_cache outside the repository and written as localmat:<token>:<kind>, which Roblox Studio itself does not render.
- POST /api/material/apply creates/updates MaterialService + MaterialVariant in place by Name with explicit prop_types in the rbxl, sets MaterialVariantSerialized and BaseMaterial on the selected Part, and records collab undo/redo.

## Studio Assistant API (internal Studio API — implemented text subset; separate from grouped counts)

> **Internal Studio-only API, partially implemented in roblox-studio-web.** The chat route posts the captured conversation request using the signed-in `.ROBLOSECURITY` session cookie and streams text/thinking from the SignalR userhub notifications; it is undocumented and may change without notice. Only `assistant-conversation` is implemented; the remaining endpoints and tools are reference-only. Not counted in the 8 groups / 59 grouped endpoints; counted separately in `counts.implemented_reference_endpoints`.

- Service: Roblox Studio Assistant (built-in Studio plugin)
- Captured from: Roblox Studio 0.751.0.7511598, Assistant plugin OTA 25302 (AssistantVersion d22a128), mitmproxy capture 2026-12-23
- Base URL: `https://apis.roblox.com/studio-assistant`
- Auth: cookie (`.ROBLOSECURITY`), headers: `X-CSRF-TOKEN`, `Roblox-Place-Id`, `Roblox-Universe-Id`, `PlayerCount`, `Requester`
- Full notes: `docs/studio-reference/assistant-api.md`
- Local route `chat`: `POST /api/assistant/chat (preset roblox://studio-assistant → _rbx_ai_chat)`
- Implemented endpoint id(s): `assistant-conversation`

Endpoints used by Studio's built-in Assistant panel: it posts a conversation turn to an empty-200 ACK HTTP endpoint, receives streamed model/tool events as AssistantPlugin notifications over the shared realtime-signalr.roblox.com/userhub SignalR WebSocket, and saves threads separately. roblox-studio-web implements a text/thinking subset only: with the roblox://studio-assistant preset, POST /api/assistant/chat (_rbx_ai_chat) sends the captured conversation request using the signed-in .ROBLOSECURITY cookie and streams text_delta text from those SignalR notifications as text/plain. Tool execution/continuations, thread storage, skills, SSE/subagents and system-prompt are not implemented; they remain captured reference. Counted separately from group/endpoint totals (1 implemented endpoint).

| Endpoint | Method | URL | Evidence | Implementation |
|---|---|---|---|---|
| `assistant-skills-assets-list` | `GET` | `https://apis.roblox.com/studio-assistant/v1/skills/assets?limit=100` | captured | reference only |
| `assistant-conversation` | `POST` | `https://apis.roblox.com//studio-assistant/v1/conversation` | captured | implemented → `POST /api/assistant/chat` |
| `assistant-threads-upsert` | `POST` | `https://apis.roblox.com/studio-assistant/v1/threads?placeId={placeId}` | captured | reference only |
| `assistant-thread-messages-upload` | `POST` | `https://apis.roblox.com/studio-assistant/v1/threads/{threadId}` | captured | reference only |
| `assistant-storage-openapi-client` | `GET / POST / DELETE` | `https://apis.roblox.com/studio-assistant/v1/threads[/{threadId}[/messages]], /v1/skills/assets[/{assetId}]` | plugin-source-only | reference only |
| `assistant-conversation-sse` | `POST` | `https://apis.roblox.com/studio-assistant/v1/conversation:sse` | plugin-source-only | reference only |
| `assistant-system-prompt` | `POST` | `https://apis.roblox.com/studio-assistant/v1/system-prompt` | plugin-source-only | reference only |

### Implemented subset in roblox-studio-web

- Local route: `POST /api/assistant/chat` (`assistant.js` preset `roblox://studio-assistant`) → `_rbx_ai_chat` in `src/app/08-roblox-sometimes-serves.py` (compiled into `app.py`).
- Auth/transport: `.ROBLOSECURITY` cookie; opens the raw RFC 6455 WebSocket to `wss://realtime-signalr.roblox.com/userhub/` (fallback `/userhub`) with JSON protocol handshake, TLS 1.2 and neutral-SNI (`apis.roblox.com`) fallbacks, then POSTs the captured conversation request and reads `AssistantPlugin` notifications matching `requestId` in `sequenceNumber` order.
- Output: text/plain response yielding `text_delta.text`; `thinking_delta` yields U+001F (used by the UI as a thinking marker); HTTP failures or stream error events become a short error message.
- Not implemented: `json_delta`/`tool_use` assembly, tool execution and `tool_result` continuations, thread/message storage, skills assets, SSE/subagent/system-prompt endpoints and the 42 Studio tools.

### Conversation request fields (captured)

- `isDebugMode` — boolean (true)
- `threadId` — uuid
- `useAgenticMode` — boolean (false on user turn, true on tool-result continuation)
- `messageId` — uuid
- `requestId` — uuid (new per POST; matches stream events)
- `conversation` — {system, tools[42], llm_config, messages}
- `newQuotaChecking` — boolean (true)
- `firstMessage` — boolean (true on new user turn, false on tool-result continuation)

### Stream delivery (SignalR notifications)

- Transport: SignalR JSON over existing wss://realtime-signalr.roblox.com/userhub/?id=... WebSocket (authenticated Studio session)
- Framing: JSON messages delimited by 0x1e; client handshake {"protocol":"json","version":1}; assistant frames are type=1 target="notification" with arguments ["AssistantPlugin", "<json string>", "0"]
- Inner envelope:
  - `event` — {type, ...payload}
  - `sequenceNumber` — 0-based int, +1 per event for the response; gaps trigger recovery logic
  - `requestId` — matches requestId of the POST /conversation
  - `RealtimeMessageIdentifier` — string of digits (server message id)

| Event `type` | Payload |
|---|---|
| `message_start` | `{"message":{"role":"assistant","content":[]},"metadata":{"agenticMode":true,"modelName":"Assistant/..."}}` |
| `content_start` | `{"contentId":int,"contentBlock":{type:"text"\|"thinking"\|"tool_use", ...}}` |
| `content_delta` | `{"contentId":int,"delta":{type:"text_delta"\|"thinking_delta"\|"json_delta", ...}}` |
| `content_end` | `{"contentId":int}` |
| `message_delta` | `{"delta":{"stopReason":"tool_use"\|"message_end"\|...}}` |
| `message_stop` | `{} (terminal)` |

- Stop reasons seen/mapped: `tool_use`, `message_end`, `end_turn`, `pause_turn`, `max_tokens`, `token_limit`, `stop_sequence`, `refusal`, `safety_filter`
- delta types observed: {"type":"text_delta","text":"..."}, {"type":"thinking_delta","thinking":"...","signature":"..."}, {"type":"json_delta","jsonDelta":"<partial JSON>"}; adapter maps Anthropic input_json_delta/partial_json to json_delta/jsonDelta.
- Tool call: stream ends with stopReason tool_use; Studio executes the tool locally, then POSTs the tool_result continuation.
- Error events seen only in plugin strings: stream_error, error (error.detail), input_token_limit_error, user_cancelled, client_error.

### Conversation content block types

- `{"type":"text","text":"..."}`
- `{"type":"thinking","thinking":"...","signature":""}`
- `{"type":"tool_use","id":"call_...","name":"studio_...","input":{...}}`
- `{"type":"tool_result","startTime":ms,"name":"studio_...","startTimeAfterConfirmation":ms,"isError":bool,"id":"call_...","content":[{"type":"text","text":"..."}]}`
- `{"type":"image","source":{"type":"base64","media_type":"...","data":"..."}} (converter support; not captured)`

### Tool catalog (42 tools, sent by Studio on every conversation request; reference only — none executed here)

`studio_upload_image`, `studio_search_game_tree`, `studio_script_search`, `studio_skill`, `studio_multi_edit`, `studio_get_console_output`, `studio_user_mouse_input`, `studio_auto_setup_avatar`, `studio_from_history`, `studio_complete_todo_items`, `studio_ask_questions`, `studio_execute_luau`, `studio_inspect_instance`, `studio_store_image`, `studio_http_get`, `studio_character_navigation`, `studio_list_plugin_actions`, `studio_list_plugin_guis`, `studio_save_place`, `studio_script_read`, `studio_generate_animation_from_video`, `studio_start_stop_play`, `studio_create_skill`, `studio_subagent`, `studio_get_studio_state`, `studio_generate_texture`, `studio_generate_scene`, `studio_open_plugin`, `studio_script_grep`, `studio_wait_job_finished`, `studio_generate_procedural_model`, `studio_generate_animation`, `studio_segment_mesh`, `studio_update_plan`, `studio_generate_material`, `studio_generate_avatar`, `studio_user_keyboard_input`, `studio_video_capture`, `studio_generate_mesh`, `studio_search_asset`, `studio_edit_skill`, `studio_insert_asset`

### Notes

- Partially implemented in roblox-studio-web: only assistant-conversation (text/thinking streaming) is called, by POST /api/assistant/chat when the roblox://studio-assistant preset is selected; it is counted as assistant_implemented_endpoints=1 / implemented_reference_endpoints, separate from the 8 groups / 59 grouped endpoints.
- Not called / reference-only: skills assets, thread upsert/upload/storage, SSE/subagent variants and system-prompt; none of the 42 Studio tools is executed.
- Internal/undocumented: requires a signed-in Studio session cookie and may change without notice.
- Full request/response schemas, all 42 tools, thread storage examples and capture notes: docs/studio-reference/assistant-api.md.
- The plugin bundle also references a generic internal OpenAPI client (POST /api/v1/responses, GET /api/v1/responses/{responseId}, headers robloxctx-rcc, roblox-universe-id, robloxctx-authenticated-userid, roblox-place-id, roblox-game-id, idempotency-key); not observed in Assistant traffic.
- Panel visibility in this build was gated by StudioAppSettings FFlagStudioRaiseAssistantVisibility (false by default; set true in local cache to open the panel during capture).
