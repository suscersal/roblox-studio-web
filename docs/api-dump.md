# roblox-studio-web — HTTP API dump

> Auto-generated from `app.py` by `python3 tools/dump_api.py`. Do not edit by hand: change `app.py` and re-run the tool. Machine-readable copy: `docs/api-dump.json`.

- Base URL: `http://127.0.0.1:47182` (Flask server, `PORT` in `app.py`; `0.0.0.0`, `threaded=True`)
- Route decorators: **123**, unique paths: **120**
- Response envelope: JSON `{"ok": true/false, ...}`, errors use HTTP 4xx/5xx with `error`. Exceptions are documented per endpoint below.
- Request fields are extracted **statically** from `request.get_json()` / `request.args` / `request.files` / `request.form` / `request.headers` usage, including fields read inside helper functions (e.g. `_ai_prepare`, `_collab_touch`, `_alang`). `type`, `default` and `required` are inferred from literals, defaults, conversions and checks; `required` is heuristic (direct indexing with no guard), so always check the handler and docstring for exact semantics.
- Headers: `X-Lang` (`ru`/`en`) selects the language of server messages where `_alang` is used; `X-Collab-Id` / `X-Collab-Name` identify a collaboration peer; `X-Collab-Token` is the room code required for remote (non-localhost) writes and `/api/collab/*` while a room is active.
- Response shapes are static schemas of the handler returns (`status`, kind, top-level/nested fields); `dynamic` means the status comes from a helper or a variable. External Roblox calls are catalogued in [roblox-api.md](roblox-api.md).

## Summary

| Group | Endpoints |
|---|---:|
| [Publishing](#publishing) | 1 |
| [Files & Places](#files-places) | 14 |
| [Roblox Account & Experiences](#roblox-account-experiences) | 14 |
| [Open Cloud (Toolbox & Experience)](#open-cloud-toolbox-experience) | 7 |
| [Scene & Instances](#scene-instances) | 19 |
| [Scene & Assets](#scene-assets) | 15 |
| [Avatars & Appearance](#avatars-appearance) | 6 |
| [Collab & Git](#collab-git) | 12 |
| [Plugins](#plugins) | 12 |
| [Assistant](#assistant) | 7 |
| [Utility](#utility) | 6 |
| [Static & Frontend](#static-frontend) | 10 |

## Publishing

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/publish` | `api_publish` | Publishing to Roblox. Open Cloud first (POST universes/{id}/places/{id}/versions, an API key is needed), |

### `POST /api/publish`

- Handler: `api_publish` (`app.py:6334`)
- Frontend callers: `cloud.js`, `script.js`
- JSON body:
  - `api_key` — string (optional; default `""`)
  - `place_id` — string (optional; default `""`)
  - `universe_id` — string (optional; default `""`)
  - `version_type` — any (optional; default `"Published"`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `200` {ok: boolean, status: any, text: any, via: string, hint: any}
  - `200` {ok: any, status: any, text: any, via: string, hint: string}
  - `200` {ok: boolean, status: any, text: any, via: string}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `hint`, `ok`, `status`, `text`, `via`
- Detected status codes: 200, 400, 500

Publishing to Roblox. Open Cloud first (POST universes/{id}/places/{id}/versions, an API key is needed),
then the fallback through the account session (the same PATCH assets/user-auth/v1/assets/{placeId}
multipart upload + operation polling that Roblox Studio uses). The cookie path is unofficial
(Roblox asks to move to Open Cloud) and works for both Published (`published:true`) and Saved
(`published:false`, not rolled out to players); a Universe ID is not required from the caller
(it is resolved for headers when omitted).
Previously the file lying on DISK (state['file_path']) was sent: edits not saved with the «Save» button
didn't get into the publication, and for a new project without a file publishing didn't work at all. Now
the CURRENT scene is sent: it is serialized into a temporary .rbxl (the local file is not touched).

## Files & Places

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/browse` | `api_browse` |  |
| GET, POST | `/api/export/rbxm` | `api_export_rbxm` | Export of selected objects (with all descendants) to a binary .rbxm. |
| POST | `/api/import/rbxm` | `api_import_rbxm` | Import of an .rbxm by a path on the server's disk (Android: Kotlin has already copied |
| POST | `/api/import/rbxm/cancel` | `api_import_rbxm_cancel` |  |
| POST | `/api/import/rbxm/confirm` | `api_import_rbxm_confirm` | Confirmation of importing a model with scripts: {token}. The file is already in _PENDING_IMPORTS. |
| POST | `/api/import/rbxm/upload` | `api_import_rbxm_upload` | Import of an .rbxm chosen with an ordinary <input type=file> (see /api/open/upload). |
| POST | `/api/new` | `api_new` | A new scene = the Baseplate template (see _load_baseplate_into_state); if |
| POST | `/api/open` | `api_open` |  |
| POST | `/api/open/place` | `api_open_place` | Download a place from Roblox by Place ID and open it in the editor. |
| POST | `/api/open/upload` | `api_open_upload` | Opening an .rbxl/.rbxlx chosen through an ORDINARY system file |
| GET | `/api/recents` | `api_recents` | Recently opened: local files (existing ones only) and places from Roblox. |
| POST | `/api/recents/remove` | `api_recents_remove` | Remove an entry from «recent» (the ⋮ item on a card). The file itself is not deleted, |
| POST | `/api/save` | `api_save` |  |
| GET | `/api/save/download` | `api_save_download` | Saving "as" through an ordinary browser download (the native |

### `GET /api/browse`

- Handler: `api_browse` (`app.py:6640`)
- Frontend callers: `script.js`
- Query:
  - `path` — string (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, path: string, entries: array<any>}
- Detected `jsonify` keys: `entries`, `error`, `ok`, `path`
- Detected status codes: 200, 400

### `GET, POST /api/export/rbxm`

- Handler: `api_export_rbxm` (`app.py:6468`)
- Frontend callers: `script.js`
- JSON body:
  - `path` — any (optional)
  - `refs` — array (optional; default `[]`)
- Query:
  - `name` — string (optional)
  - `refs` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary (application/octet-stream)
  - `200` {ok: boolean, path: any, count: any, warnings: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: any}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `count`, `error`, `ok`, `path`, `warnings`
- Detected status codes: 200, 400, 500

Export of selected objects (with all descendants) to a binary .rbxm.

GET  ?refs=1,2,3&name=model.rbxm — an ordinary browser download (like
/api/save/download: blob URLs don't work in Android WebView).
POST {refs: [...], path: "..."} — writes the file to the server's disk; this is how
Android puts the file into the private folder before exporting via SAF.

### `POST /api/import/rbxm`

- Handler: `api_import_rbxm` (`app.py:6600`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- JSON body:
  - `parent` — any (optional)
  - `path` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, count: any, roots: any, warnings: any, lighting: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, needsConfirm: boolean, token: any, scan: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `count`, `error`, `lighting`, `needsConfirm`, `ok`, `roots`, `scan`, `token`, `warnings`
- Detected status codes: 200, 400, 500

Import of an .rbxm by a path on the server's disk (Android: Kotlin has already copied
the file chosen via SAF into the app's private folder).

### `POST /api/import/rbxm/cancel`

- Handler: `api_import_rbxm_cancel` (`app.py:6593`)
- Frontend callers: `script.js`
- JSON body:
  - `token` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
- Detected `jsonify` keys: `ok`
- Detected status codes: 200

### `POST /api/import/rbxm/confirm`

- Handler: `api_import_rbxm_confirm` (`app.py:6573`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- JSON body:
  - `token` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, count: any, roots: any, warnings: any, lighting: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, needsConfirm: boolean, token: any, scan: any}
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `count`, `error`, `lighting`, `needsConfirm`, `ok`, `roots`, `scan`, `token`, `warnings`
- Detected status codes: 200, 400, 404, 500

Confirmation of importing a model with scripts: {token}. The file is already in _PENDING_IMPORTS.

### `POST /api/import/rbxm/upload`

- Handler: `api_import_rbxm_upload` (`app.py:6613`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- Multipart files:
  - `file` — file (optional)
- Form:
  - `parent` — string (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, count: any, roots: any, warnings: any, lighting: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, needsConfirm: boolean, token: any, scan: any}
  - `500` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `count`, `error`, `lighting`, `needsConfirm`, `ok`, `roots`, `scan`, `token`, `warnings`
- Detected status codes: 200, 400, 500

Import of an .rbxm chosen with an ordinary <input type=file> (see /api/open/upload).

### `POST /api/new`

- Handler: `api_new` (`app.py:4629`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- JSON body:
  - `template` — string (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, count: number}
  - `200` {ok: boolean, count: any, template: string}
- Detected `jsonify` keys: `count`, `ok`, `template`
- Detected status codes: 200

A new scene = the Baseplate template (see _load_baseplate_into_state); if
it for some reason failed to load — an empty scene, as before:
creates it in the server's memory (without a file on disk) — the set of
standard top-level Roblox services, as in a new place.
Needed so that features like importing an Instance (for example, a 3D avatar)
work even without a previously opened .rbxl — previously PUT
/api/instance silently failed with ok:false if state['parsed']
was None, and the object stayed only visual in the viewport, not
getting into either Explorer or the saved file. save_rbxl can
rebuild the binary completely even without _raw_chunks/_raw_data
(see the "from scratch" branch in save_rbxl), so Save/Save As afterwards
works as usual — the path just has to be chosen when saving.

### `POST /api/open`

- Handler: `api_open` (`app.py:2993`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- JSON body:
  - `name` — string (optional; default `""`)
  - `path` — any (optional; default `""`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, count: number}
- Detected `jsonify` keys: `count`, `error`, `ok`
- Detected status codes: 200, 400

### `POST /api/open/place`

- Handler: `api_open_place` (`app.py:3653`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- JSON body:
  - `name` — string (optional; default `""`)
  - `place_id` — string (optional; default `""`)
  - `universe_id` — string (optional; default `""`)
  - `version` — string (optional; default `""`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `400` {ok: boolean, error: any}
  - `200` {ok: boolean, count: number, place_id: number, universe_id: any, bytes: number, via: any}
  - `502` {ok: boolean, error: any}
  - `502` {ok: boolean, status: any, error: any}
- Detected `jsonify` keys: `bytes`, `count`, `error`, `ok`, `place_id`, `status`, `universe_id`, `via`
- Detected status codes: 200, 400, 502
- Literal upstream URLs: `https://apis.roblox.com/universes/v1/places/{place_id}/universe`

Download a place from Roblox by Place ID and open it in the editor.
Body: {place_id, version?}. The account sign-in is used first
(as in Studio), if there is none or it didn't work — the Open Cloud key.
The result is opened the same way as /api/open/upload; publishing
back is the ordinary /api/publish.

### `POST /api/open/upload`

- Handler: `api_open_upload` (`app.py:3011`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- Multipart files:
  - `file` — file (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, count: number, name: any}
  - `500` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `count`, `error`, `name`, `ok`
- Detected status codes: 200, 400, 500

Opening an .rbxl/.rbxlx chosen through an ORDINARY system file
manager (<input type=file> on the frontend, see pickRbxlFileForOpen() in
index.html) — used everywhere except the Android APK with the SAF bridge (there
Kotlin already puts the file into the app's private storage and passes
the ordinary /api/open a real path on disk).

Unlike /api/open, a path on the SERVER's disk for a file chosen by
the user doesn't exist here in principle — the browser hands over only
BYTES (this applies to desktop too: the server and the browser tab are physically
not required to be the same machine). So we save to a temporary file
and parse it as usual.

### `GET /api/recents`

- Handler: `api_recents` (`app.py:2981`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, recents: array<any>}
- Detected `jsonify` keys: `ok`, `recents`
- Detected status codes: 200

Recently opened: local files (existing ones only) and places from Roblox.

### `POST /api/recents/remove`

- Handler: `api_recents_remove` (`app.py:2960`)
- Frontend callers: `script.js`
- JSON body:
  - `kind` — any (optional)
  - `path` — any (optional; default `""`)
  - `placeId` — any (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, removed: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `removed`
- Detected status codes: 200, 400, 500

Remove an entry from «recent» (the ⋮ item on a card). The file itself is not deleted,
except the internal copy of a download in recent_files/.

### `POST /api/save`

- Handler: `api_save` (`app.py:6157`)
- Frontend callers: `script.js`
- JSON body:
  - `path` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `200` {ok: boolean, path: string}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `path`
- Detected status codes: 200, 400, 500

### `GET /api/save/download`

- Handler: `api_save_download` (`app.py:6417`)
- Frontend callers: `script.js`
- Query:
  - `name` — string (optional; default `"place.rbxl"`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary (application/octet-stream)
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 400, 500

Saving "as" through an ordinary browser download (the native
download manager of the OS/browser) instead of a home-grown explorer over the
SERVER's file system (see /api/browse below) — that path made no sense at all
whenever the server and the browser tab are physically not
one machine (primarily the mobile case). We write to a
temporary file on the server's disk (as the Android branch of
saving via SAF already does), read the bytes into memory and return them as an
attachment, deleting the temporary file immediately.

## Roblox Account & Experiences

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET, POST, DELETE | `/api/roblox/api-key` | `api_roblox_api_key` | Managing the Open Cloud API key from the UI — the user enters it |
| POST | `/api/roblox/api-key/validate` | `api_roblox_api_key_validate` | A real check of the saved key — previously the only way to |
| GET | `/api/roblox/assistant-diagnostics` | `api_roblox_assistant_diagnostics` | Probe each resolved Roblox edge IP with consistent SNI and TLS settings. |
| GET | `/api/roblox/auth-status` | `api_roblox_auth_status` |  |
| GET | `/api/roblox/bodycolors` | `api_roblox_bodycolors` | Body colours of a user's avatar, for building a character rig in plugins. |
| POST | `/api/roblox/cookie` | `api_roblox_cookie_save` | Sign-in on desktop (on Android the WebView signs in, see RobloxLoginActivity). |
| GET | `/api/roblox/experience/places` | `api_roblox_experience_places` | Places inside an Experience (many have one — then the client opens it right away). |
| GET | `/api/roblox/experiences` | `api_roblox_experiences` | The account's Experiences list — like Studio's start screen (My Recent |
| POST | `/api/roblox/logout` | `api_roblox_logout` |  |
| GET | `/api/roblox/me` | `api_roblox_me` | The nickname/ID of the account that is signed in (the .ROBLOSECURITY cookie). |
| GET | `/api/roblox/thumb` | `api_roblox_thumb` | Experience icon proxy. A WebView/browser often can't open |
| GET | `/api/roblox/userid` | `api_roblox_userid` | Get a User ID by nickname via the official Roblox API. |
| GET | `/api/roblox/username` | `api_roblox_username` | Nickname by user ID (for plugins: Players:GetNameFromUserIdAsync). |
| GET | `/api/studio/games` | `api_studio_games` |  |

### `GET, POST, DELETE /api/roblox/api-key`

- Handler: `api_roblox_api_key` (`app.py:6904`)
- Frontend callers: `script.js`
- JSON body:
  - `api_key` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `200` {ok: boolean, last4: any}
  - `400` {ok: boolean, error: any}
  - `200` {ok: boolean}
  - `200` {ok: boolean, hasKey: boolean, source: string, last4: any}
  - `200` {ok: boolean, hasKey: boolean}
- Detected `jsonify` keys: `error`, `hasKey`, `last4`, `ok`, `source`
- Detected status codes: 200, 400, 500

Managing the Open Cloud API key from the UI — the user enters it
themselves (see showRobloxApiKeyDialog in index.html), the key is saved to
disk locally (the same folder as roblox_auth.json) and never
goes anywhere except direct requests to apis.roblox.com in
_rbx_get_bytes_opencloud. GET returns only the fact that a key exists and its
last 4 characters for recognition — the key itself is not returned.

### `POST /api/roblox/api-key/validate`

- Handler: `api_roblox_api_key_validate` (`app.py:6943`)
- Frontend callers: `script.js`
- JSON body:
  - `assetId` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {ok: boolean, valid: boolean, note: any}
  - `200` {ok: boolean, valid: boolean, reason: string, status: any}
  - `200` {ok: boolean, valid: boolean}
  - `200` {ok: boolean, valid: boolean, reason: string}
- Detected `jsonify` keys: `error`, `note`, `ok`, `reason`, `status`, `valid`
- Detected status codes: 200, 502
- Literal upstream URLs: `https://apis.roblox.com/asset-delivery-api/v1/assetId/{test_id}`

A real check of the saved key — previously the only way to
find out that a key is broken/lacks the needed scope was to wait until
something in the game stopped loading, and read 502 from
/api/asset-proxy after the fact. We fire the same Open Cloud metadata request
(without downloading the CDN file itself — no point moving bytes just for
a check), with the test ID from the request body if there is one (we usually take
the first real asset found in the scene on the frontend — so the
check covers what will really be needed in the game), otherwise just
the number 1 (the main thing is to tell a 401/403 about the KEY apart from an error about a
specific asset).

### `GET /api/roblox/assistant-diagnostics`

- Handler: `api_roblox_assistant_diagnostics` (`app.py:14303`)
- Frontend callers: `assistant.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, runtime: {python: any, openssl: any, platform: any}, proxy: any, hosts: array<any>}
- Detected `jsonify` keys: `hosts`, `ok`, `proxy`, `runtime`
- Detected status codes: 200

Probe each resolved Roblox edge IP with consistent SNI and TLS settings.

This endpoint does not read Roblox cookies, API keys, proxy values, or headers.

### `GET /api/roblox/auth-status`

- Handler: `api_roblox_auth_status` (`app.py:6717`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, loggedIn: any}
- Detected `jsonify` keys: `loggedIn`, `ok`
- Detected status codes: 200

### `GET /api/roblox/bodycolors`

- Handler: `api_roblox_bodycolors` (`app.py:5496`)
- Frontend callers: `plugins.js`
- Query:
  - `id` — integer (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {ok: boolean, colors: any}
- Detected `jsonify` keys: `colors`, `error`, `ok`
- Detected status codes: 200, 502
- Literal upstream URLs: `https://avatar.roblox.com/v2/avatar/users/%d/avatar`

Body colours of a user's avatar, for building a character rig in plugins.

### `POST /api/roblox/cookie`

- Handler: `api_roblox_cookie_save` (`app.py:6722`)
- Frontend callers: `script.js`
- JSON body:
  - `cookie` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, name: string, userId: any}
  - `400` {ok: boolean, error: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `name`, `ok`, `userId`
- Detected status codes: 200, 400, 403
- Literal upstream URLs: `https://users.roblox.com/v1/users/authenticated`

Sign-in on desktop (on Android the WebView signs in, see RobloxLoginActivity).
Body: {cookie}: the .ROBLOSECURITY value (with or without the prefix). The cookie is
verified with a request to Roblox and saved to roblox_auth.json (0600);
it is NOT returned in the response. Only from the local machine: the cookie gives
full access to the account, and the server listens on 0.0.0.0.

### `GET /api/roblox/experience/places`

- Handler: `api_roblox_experience_places` (`app.py:3630`)
- Frontend callers: `script.js`
- Query:
  - `rootPlaceId` — string (optional; default `""`)
  - `universeId` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, places: any}
  - `502` {ok: boolean, error: string}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `places`
- Detected status codes: 200, 400, 502
- Literal upstream URLs: `https://develop.roblox.com/v1/universes/{um.group(`

Places inside an Experience (many have one — then the client opens it right away).

### `GET /api/roblox/experiences`

- Handler: `api_roblox_experiences` (`app.py:3195`)
- Frontend callers: `script.js`
- Query:
  - `archived` — array (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, experiences: any, groupError: any}
  - `dynamic` {ok: boolean, needLogin: any, error: string}
  - `401` {ok: boolean, needLogin: boolean, error: any}
- Detected `jsonify` keys: `error`, `experiences`, `groupError`, `needLogin`, `ok`
- Detected status codes: 200, 401
- Literal upstream URLs: `https://develop.roblox.com/v1/user/universes?isArchived={archived}&limit=50&sortOrder=Desc`, `https://thumbnails.roblox.com/v1/games/icons`

The account's Experiences list — like Studio's start screen (My Recent
Experiences). develop.roblox.com/v1/user/universes (sign-in is required;
an Open Cloud key doesn't work for it) + icons from
thumbnails.roblox.com. We return up to 150, newest changes first.
?archived=1 — the Archive section (archived experiences).

### `POST /api/roblox/logout`

- Handler: `api_roblox_logout` (`app.py:6771`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `200` {ok: boolean}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 500

### `GET /api/roblox/me`

- Handler: `api_roblox_me` (`app.py:10815`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, loggedIn: boolean, error: string}
  - `200` {ok: boolean, loggedIn: boolean, userId: null, name: string, displayName: string}
  - `200` {ok: boolean, loggedIn: boolean}
- Detected `jsonify` keys: `displayName`, `error`, `loggedIn`, `name`, `ok`, `userId`
- Detected status codes: 200
- Literal upstream URLs: `https://users.roblox.com/v1/users/authenticated`

The nickname/ID of the account that is signed in (the .ROBLOSECURITY cookie).
No cookie or it has gone stale — loggedIn=False (the client then draws
the standard Roblox «noob» instead of the player's avatar).

### `GET /api/roblox/thumb`

- Handler: `api_roblox_thumb` (`app.py:3528`)
- Frontend callers: `script.js`
- Query:
  - `u` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary
  - `502` text
  - `502` text (text/html)
  - `400` text (text/html)
- Detected status codes: 200, 400, 502
- Literal upstream URLs: `https://www.roblox.com/`

Experience icon proxy. A WebView/browser often can't open
tr.rbxcdn.com itself (blocking, the app has no VPN), although the server
reaches Roblox — so we serve the picture from our own origin.
Only https hosts *.rbxcdn.com are allowed (SSRF protection).

### `GET /api/roblox/userid`

- Handler: `api_roblox_userid` (`app.py:5516`)
- Frontend callers: `plugins.js`, `script.js`
- Query:
  - `username` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `404` {ok: boolean, error: any}
  - `200` {ok: boolean, id: any, displayName: any, name: any}
  - `502` {ok: boolean, error: string}
  - `401` {ok: boolean, error: string, message: any}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `displayName`, `error`, `id`, `message`, `name`, `ok`
- Detected status codes: 200, 400, 401, 404, 502
- Literal upstream URLs: `https://users.roblox.com/v1/usernames/users`

Get a User ID by nickname via the official Roblox API.
Requires .ROBLOSECURITY (authorization).

### `GET /api/roblox/username`

- Handler: `api_roblox_username` (`app.py:5506`)
- Frontend callers: `plugins.js`
- Query:
  - `id` — integer (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {ok: boolean, name: any}
- Detected `jsonify` keys: `error`, `name`, `ok`
- Detected status codes: 200, 502
- Literal upstream URLs: `https://users.roblox.com/v1/users/%d`

Nickname by user ID (for plugins: Players:GetNameFromUserIdAsync).

### `GET /api/studio/games`

- Handler: `api_studio_games` (`app.py:3350`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, title: null, games: any, configured: boolean, groupError: any, auto: boolean, needLogin: boolean}
- Detected `jsonify` keys: `auto`, `configured`, `games`, `groupError`, `needLogin`, `ok`, `title`
- Detected status codes: 200
- Literal upstream URLs: `https://games.roblox.com/v2/groups/{int(group_id`, `https://thumbnails.roblox.com/v1/games/icons`

## Open Cloud (Toolbox & Experience)

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/cloud/datastore` | `api_cloud_datastore` | One entry of a real DataStore (Open Cloud v2), read-only. Player data: this device only. |
| GET | `/api/cloud/toolbox/asset/<asset_id>` | `api_cloud_toolbox_asset` | Creator Store asset details: GET toolbox-service/v2/assets/{id}. |
| POST | `/api/cloud/toolbox/insert` | `api_cloud_toolbox_insert` | Inserting a model from the Creator Store into the scene: download (Open Cloud Asset Delivery by key first, |
| GET | `/api/cloud/toolbox/search` | `api_cloud_toolbox_search` | Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required). |
| GET, PATCH | `/api/cloud/universe/<universe_id>` | `api_cloud_universe` | Experience settings. Open Cloud cloud/v2/universes/{id} first (key), then develop.roblox.com v1 |
| POST | `/api/cloud/universe/<universe_id>/restart` | `api_cloud_universe_restart` | Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only — |
| GET | `/api/toolbox/thumb/<int:asset_id>` | `api_toolbox_thumb` | An asset thumbnail for Toolbox cards. A direct www.roblox.com/asset-thumbnail often doesn't open in a WebView |

### `GET /api/cloud/datastore`

- Handler: `api_cloud_datastore` (`app.py:7210`)
- Frontend callers: `script.js`
- Query:
  - `key` — string (optional; default `""`)
  - `store` — string (optional; default `""`)
  - `universe` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, found: boolean, value: any, via: string}
  - `200` {ok: boolean, error: any}
  - `200` {ok: boolean, found: boolean}
  - `200` {ok: boolean, found: any, value: null, via: string}
  - `400` {ok: boolean, error: string}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `found`, `ok`, `value`, `via`
- Detected status codes: 200, 400, 403
- Literal upstream URLs: `https://develop.roblox.com/v1/universes/%s`, `https://gamepersistence.roblox.com/v2/persistence/%s/datastores/objects/object`

One entry of a real DataStore (Open Cloud v2), read-only. Player data: this device only.

### `GET /api/cloud/toolbox/asset/<asset_id>`

- Handler: `api_cloud_toolbox_asset` (`app.py:7283`)
- Path parameters: `asset_id` (string)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {error: any, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `data`, `error`, `ok`, `status`, `via`
- Detected status codes: 200, 400, 502

Creator Store asset details: GET toolbox-service/v2/assets/{id}.

### `POST /api/cloud/toolbox/insert`

- Handler: `api_cloud_toolbox_insert` (`app.py:7297`); decorators: `_collab_track('import')`
- Frontend callers: `cloud.js`
- JSON body:
  - `assetId` — string (optional; default `""`)
  - `parent` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, count: any, roots: any, warnings: any, lighting: any}
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, needsConfirm: boolean, token: any, scan: any}
  - `400` {ok: boolean, error: any}
  - `502` {ok: boolean, error: any}
- Detected `jsonify` keys: `count`, `error`, `lighting`, `needsConfirm`, `ok`, `roots`, `scan`, `token`, `warnings`
- Detected status codes: 200, 400, 500, 502

Inserting a model from the Creator Store into the scene: download (Open Cloud Asset Delivery by key first,
then AssetDelivery with the account session) -> a binary .rbxm -> import_rbxm (like «Import .rbxm»).
Body: {assetId, parent}.

### `GET /api/cloud/toolbox/search`

- Handler: `api_cloud_toolbox_search` (`app.py:7261`)
- Frontend callers: `cloud.js`
- Query:
  - `category` — string (optional; default `"Model"`)
  - `maxPageSize` — string (optional; default `"24"`)
  - `pageToken` — string (optional; default `""`)
  - `q` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {error: any, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `data`, `error`, `ok`, `status`, `via`
- Detected status codes: 200, 400, 502

Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required).

### `GET, PATCH /api/cloud/universe/<universe_id>`

- Handler: `api_cloud_universe` (`app.py:7427`)
- Path parameters: `universe_id` (string)
- JSON body:
  - `consoleEnabled` — any (optional)
  - `description` — any (optional)
  - `desktopEnabled` — any (optional)
  - `displayName` — any (optional)
  - `mobileEnabled` — any (optional)
  - `privateServerPriceRobux` — any (optional)
  - `tabletEnabled` — any (optional)
  - `visibility` — any (optional)
  - `voiceChatEnabled` — any (optional)
  - `vrEnabled` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: any}
  - `200` {error: any, ok: any, status: any, data: any, via: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `data`, `error`, `ok`, `status`, `via`
- Detected status codes: 200, 400, 502

Experience settings. Open Cloud cloud/v2/universes/{id} first (key), then develop.roblox.com v1
(cookie; it can't do all fields — the rest go to 'skipped'). PATCH accepts only fields from _OC_UNIVERSE_FIELDS;
updateMask is assembled from the fields sent.

### `POST /api/cloud/universe/<universe_id>/restart`

- Handler: `api_cloud_universe_restart` (`app.py:7470`)
- Path parameters: `universe_id` (string)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {error: any, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `data`, `error`, `ok`, `status`, `via`
- Detected status codes: 200, 400, 502

Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only —
this method has no cookie analog).

### `GET /api/toolbox/thumb/<int:asset_id>`

- Handler: `api_toolbox_thumb` (`app.py:3595`)
- Path parameters: `asset_id` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary
- Detected status codes: 200
- Literal upstream URLs: `https://thumbnails.roblox.com/v1/assets?assetIds=`

An asset thumbnail for Toolbox cards. A direct www.roblox.com/asset-thumbnail often doesn't open in a WebView
(blocking/DNS) and spewed an error for every card; here the server fetches the thumbnail (with a DoH fallback path).
The response is always 200: if fetching failed — we return an SVG placeholder (uncached), and there is not a single error in the console.

## Scene & Instances

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/anim.js` | `anim_js` |  |
| GET | `/api/all_instances` | `api_all_instances` |  |
| GET | `/api/anim/rig/<int:ref>` | `api_anim_rig` | Joints (Motor6D/Weld) under the object and its saved RSWAnimation script. |
| GET | `/api/gui_tree` | `api_gui_tree` |  |
| PUT | `/api/instance` | `api_add` |  |
| DELETE | `/api/instance/<int:ref>` | `api_delete` |  |
| GET | `/api/instance/<int:ref>` | `api_get_instance` |  |
| POST | `/api/instance/<int:ref>` | `api_set_prop` |  |
| GET | `/api/lighting` | `api_lighting` | The map's Lighting/Atmosphere settings and a list of PointLight/SpotLight with |
| GET | `/api/particles` | `api_particles` | All ParticleEmitters of the scene: where they stand (the emitter's world position/rotation |
| GET | `/api/proximity_prompts` | `api_proximity_prompts` | All ProximityPrompts on the map — all at once and once only (the list is usually |
| POST | `/api/reparent` | `api_reparent` | Moving objects to another parent (drag & drop in Explorer). |
| GET, POST | `/api/scene` | `api_scene` |  |
| GET | `/api/scripts` | `api_scripts` |  |
| GET | `/api/spawn` | `api_spawn_point` |  |
| POST | `/api/transform` | `api_transform` | Batch transform editing (one request for the whole gesture in the editor). |
| GET | `/api/transform_info` | `api_transform_info` | For the gizmo: the pivot, dimensions and (for a part) the size/pose of the selected objects. |
| GET | `/api/tree` | `api_tree` |  |
| GET | `/api/user-thumb` | `api_user_thumb` | A user's avatar picture for rbxthumb://type=Avatar...: looked up by UserId, served through /api/roblox/thumb. |

### `GET /anim.js`

- Handler: `anim_js` (`app.py:11057`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /api/all_instances`

- Handler: `api_all_instances` (`app.py:4964`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, instances: array<any>}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `instances`, `ok`
- Detected status codes: 200, 400

### `GET /api/anim/rig/<int:ref>`

- Handler: `api_anim_rig` (`app.py:11067`)
- Path parameters: `ref` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, joints: any, script: {ref: any, source: string}}
  - `200` {ok: boolean, joints: array<any>}
- Detected `jsonify` keys: `joints`, `ok`, `script`
- Detected status codes: 200

Joints (Motor6D/Weld) under the object and its saved RSWAnimation script.

### `GET /api/gui_tree`

- Handler: `api_gui_tree` (`app.py:5167`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, elements: array<any>}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `elements`, `ok`
- Detected status codes: 200, 400

### `PUT /api/instance`

- Handler: `api_add` (`app.py:6050`); decorators: `_collab_track('add')`
- Frontend callers: `anim.js`, `assistant.js`, `plugins.js`, `script.js`
- JSON body:
  - `anchored` — any (optional; default `true`)
  - `cancollide` — any (optional; default `true`)
  - `class` — any (optional; default `"Part"`)
  - `color` — any (optional; default `{"r": 0.63, "g": 0.63, "b": 0.63}`)
  - `name` — any (optional)
  - `parent` — any (optional; default `-1`)
  - `px` — any (optional; default `0`)
  - `py` — any (optional; default `5`)
  - `pz` — any (optional; default `0`)
  - `sx` — any (optional)
  - `sy` — any (optional)
  - `sz` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, ref: any}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `ok`, `ref`
- Detected status codes: 200, 400

### `DELETE /api/instance/<int:ref>`

- Handler: `api_delete` (`app.py:6145`); decorators: `_collab_track('del')`
- Path parameters: `ref` (int)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `ok`
- Detected status codes: 200, 400

### `GET /api/instance/<int:ref>`

- Handler: `api_get_instance` (`app.py:5445`)
- Path parameters: `ref` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, ref: any, cls: any, icon: any, props: any, parent: any, pitchOctave: null}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `cls`, `icon`, `ok`, `parent`, `pitchOctave`, `props`, `ref`
- Detected status codes: 200, 400

### `POST /api/instance/<int:ref>`

- Handler: `api_set_prop` (`app.py:5893`); decorators: `_collab_track('set')`
- Path parameters: `ref` (int)
- JSON body:
  - `plugin` — boolean (optional)
  - `prop` — any (optional)
  - `value` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
  - `200` {}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `ok`
- Detected status codes: 200, 400

### `GET /api/lighting`

- Handler: `api_lighting` (`app.py:10434`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, found: boolean, lighting: {clockTime: any, brightness: any, ambient: any, outdoorAmbient: any, fogColor: any, fogStart: any, fogEnd: any, latitude: any, exposure: any, globalShadows: boolean}, atmosphere: any, lights: array<any>, sky: null, colorCorrection: any}
  - `200` {ok: boolean, found: boolean}
- Detected `jsonify` keys: `atmosphere`, `colorCorrection`, `found`, `lighting`, `lights`, `ok`, `sky`
- Detected status codes: 200

The map's Lighting/Atmosphere settings and a list of PointLight/SpotLight with
positions — the client builds light and a cheap glow from them (in a single Points).

### `GET /api/particles`

- Handler: `api_particles` (`app.py:5991`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, emitters: array<any>}
- Detected `jsonify` keys: `emitters`, `ok`
- Detected status codes: 200

All ParticleEmitters of the scene: where they stand (the emitter's world position/rotation
and the one relative to the part) and their properties. They are drawn by the client
(script.js, the «PARTICLES» block). The emitter's parent is an Attachment (a point) or
the part itself (then particles appear within the part's volume).

### `GET /api/proximity_prompts`

- Handler: `api_proximity_prompts` (`app.py:5345`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, prompts: array<any>}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `error`, `ok`, `prompts`
- Detected status codes: 200, 400

All ProximityPrompts on the map — all at once and once only (the list is usually
small, not tied to radius-based streaming, and the object itself
may be needed by the player before it gets into the camera's LOD radius). The client measures the distance to parentRef itself every frame — here
only the static data from the file.

### `POST /api/reparent`

- Handler: `api_reparent` (`app.py:6091`); decorators: `_collab_track('move')`
- Frontend callers: `assistant.js`, `plugins.js`, `script.js`
- JSON body:
  - `parent` — integer (optional)
  - `refs` — array (optional; default `[]`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, moved: any, skipped: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `moved`, `ok`, `skipped`
- Detected status codes: 200, 400

Moving objects to another parent (drag & drop in Explorer).
Body: {"refs": [..], "parent": ref}. World coordinates don't change —
as in Roblox, only the tree changes.

### `GET, POST /api/scene`

- Handler: `api_scene` (`app.py:5268`)
- Frontend callers: `script.js`
- JSON body:
  - `chunk` — boolean (optional)
  - `cx` — any (optional)
  - `cy` — any (optional)
  - `cz` — any (optional)
  - `limit` — any (optional)
  - `load_radius` — any (optional)
  - `pts` — any (optional)
  - `r` — any (optional)
- Query:
  - `chunk` — integer (optional; default `0`)
  - `cx` — number (optional)
  - `cy` — number (optional)
  - `cz` — number (optional)
  - `limit` — integer (optional)
  - `load_radius` — number (optional)
  - `nw` — string (optional)
  - `pts` — string (optional)
  - `r` — number (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, objects: any, total: number, rev: any}
  - `200` {ok: boolean, objects: any, total: number}
  - `200` {ok: boolean, objects: any}
  - `200` {ok: boolean, objects: array<any>}
- Detected `jsonify` keys: `objects`, `ok`, `rev`, `total`
- Detected status codes: 200

### `GET /api/scripts`

- Handler: `api_scripts` (`app.py:5109`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, scripts: array<any>}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `ok`, `scripts`
- Detected status codes: 200, 400

### `GET /api/spawn`

- Handler: `api_spawn_point` (`app.py:5387`)
- Frontend callers: `script.js`
- Query:
  - `team` — string (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, x: any, y: any, z: any, anchored: any}
  - `200` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `anchored`, `error`, `ok`, `x`, `y`, `z`
- Detected status codes: 200, 400

### `POST /api/transform`

- Handler: `api_transform` (`app.py:5761`)
- Frontend callers: `script.js`
- JSON body:
  - `ops` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, changed: array<any>}
  - `400` {ok: boolean, error: string}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `changed`, `error`, `ok`
- Detected status codes: 200, 400

Batch transform editing (one request for the whole gesture in the editor).
ops: [{ref, delta:{r:[9], t:[3], pivot:[3], k}}           — a rigid shift/rotation/uniform scale of ref and ALL its descendant parts,
{ref, cframe:{p:[3], r:[9]}, size:[3]}              — the absolute pose/size of one part,
{ref, pivotOffset:{p,r}|null}                        — a part's PivotOffset (null = reset),
{ref, worldPivot:{p,r}}                              — a model's WorldPivot}

### `GET /api/transform_info`

- Handler: `api_transform_info` (`app.py:5702`)
- Frontend callers: `script.js`
- Query:
  - `refs` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, refs: {}}
  - `400` {ok: boolean}
- Detected `jsonify` keys: `ok`, `refs`
- Detected status codes: 200, 400

For the gizmo: the pivot, dimensions and (for a part) the size/pose of the selected objects.

### `GET /api/tree`

- Handler: `api_tree` (`app.py:5209`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, tree: array<any>}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `tree`
- Detected status codes: 200, 400

### `GET /api/user-thumb`

- Handler: `api_user_thumb` (`app.py:3509`)
- Frontend callers: `script.js`
- Query:
  - `id` — string (optional; default `""`)
  - `type` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `302` response
  - `404` text (text/html)
  - `502` text (text/html)
  - `400` text (text/html)
- Detected status codes: 302, 400, 404, 502
- Literal upstream URLs: `https://thumbnails.roblox.com/v1/users/{kind}?userIds={uid}&size=420x420&format=Png`

A user's avatar picture for rbxthumb://type=Avatar...: looked up by UserId, served through /api/roblox/thumb.

## Scene & Assets

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/asset-export` | `api_asset_export` | Puts an asset (mesh/texture/sound) into a temporary file in the app's data folder — for the Android bridge |
| GET | `/api/asset-proxy` | `api_asset_proxy` | Proxy download of a Roblox asset by id — turns rbxassetid://N |
| GET | `/api/asset-rbxm-mesh` | `api_asset_rbxm_mesh` | Some mesh ids (union assets) are not a "version X.XX" mesh but an rbxm container. 404 — no geometry in it |
| POST | `/api/cache/compact` | `api_cache_compact` | Compress old cache files now (synchronously) and return the result + the new statistics. |
| GET | `/api/cache/stats` | `api_cache_stats` |  |
| POST | `/api/material/apply` | `api_material_apply` | Creates/updates a MaterialVariant under MaterialService and assigns it to a Part. |
| POST | `/api/material/generate` | `api_material_generate` |  |
| POST | `/api/material/local` | `api_material_local` |  |
| GET | `/api/material/map-file/<token>/<kind>.png` | `api_material_map_file` |  |
| GET | `/api/material/map/<token>` | `api_material_preview_map` |  |
| POST | `/api/material/preview` | `api_material_preview` |  |
| POST | `/api/material/status` | `api_material_status` |  |
| POST | `/api/material/upload` | `api_material_upload` |  |
| POST | `/api/material/upload-status` | `api_material_upload_status` |  |
| GET | `/api/union_mesh` | `api_union_mesh` | UnionOperation geometry: {'position': [...], 'normal': [...], 'triangles': N}. |

### `POST /api/asset-export`

- Handler: `api_asset_export` (`app.py:9703`)
- Frontend callers: `script.js`
- JSON body:
  - `id` — any (optional; default `""`)
  - `ids` — array (optional; default `[]`)
  - `inline` — boolean (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, path: string, name: any, size: number}
  - `400` {ok: boolean, error: string}
  - `502` {ok: boolean, error: any}
  - `200` {path: string, b64: any, ok: boolean, name: any, size: number, got: any, missing: any}
- Detected `jsonify` keys: `b64`, `error`, `got`, `missing`, `name`, `ok`, `path`, `size`
- Detected status codes: 200, 400, 502

Puts an asset (mesh/texture/sound) into a temporary file in the app's data folder — for the Android bridge
AndroidBridge.exportRbxlFile (the system «Save as» dialog, the user picks the folder themselves).
Takes the bytes the same way as /api/asset-proxy (memory -> disk -> network).

### `GET /api/asset-proxy`

- Handler: `api_asset_proxy` (`app.py:10062`)
- Frontend callers: `material.js`, `plugins.js`, `script.js`
- Query:
  - `id` — string (optional; default `""`)
  - `thumb` — boolean (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary
  - `502` text
  - `400` text (text/html)
- Detected status codes: 200, 400, 502
- Literal upstream URLs: `https://assetdelivery.roblox.com/v1/asset/?id={asset_id}`, `https://assetdelivery.roblox.com/v1/asset/?id={inner_id}`, `https://thumbnails.roblox.com/v1/assets?assetIds=`

Proxy download of a Roblox asset by id — turns rbxassetid://N
(what really lies in Image/SoundId of an ImageLabel/Sound in the file) into a
real downloadable URL for the browser. A proxy is needed, not a
direct fetch from the client to assetdelivery.roblox.com/apis.roblox.com,
because of CORS — those domains don't send headers that allow the browser to
read the response from an arbitrary origin.

Order of attempts (both branches are really tried, not "either/or"):
1) Open Cloud (x-api-key, see _rbx_get_bytes_opencloud) — the official
path, if ROBLOX_API_KEY is configured.
2) Cookie/anonymous GET on /v1/asset/?id= (_roblox_headers itself decides
whether to send the cookie or not — see _roblox_cookie) — tried if step 1
is not configured OR is configured but really failed (network, invalid key,
an asset outside the key's permissions, etc.). Since April 2, 2025 Roblox requires
authorization on ANY request to AssetDelivery, so without a key AND
without a cookie this step will usually return 401 too — then we return
BOTH errors so it is immediately visible what exactly didn't work.

### `GET /api/asset-rbxm-mesh`

- Handler: `api_asset_rbxm_mesh` (`app.py:10034`)
- Frontend callers: `script.js`
- Query:
  - `id` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` any
  - `404` {ok: boolean, error: any}
  - `404` {ok: boolean, error: string}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 400, 404

Some mesh ids (union assets) are not a "version X.XX" mesh but an rbxm container. 404 — no geometry in it
(the error text says what the container holds).

### `POST /api/cache/compact`

- Handler: `api_cache_compact` (`app.py:9641`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, stats: any}
- Detected `jsonify` keys: `ok`, `stats`
- Detected status codes: 200

Compress old cache files now (synchronously) and return the result + the new statistics.

### `GET /api/cache/stats`

- Handler: `api_cache_stats` (`app.py:9636`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
- Detected `jsonify` keys: `ok`
- Detected status codes: 200

### `POST /api/material/apply`

- Handler: `api_material_apply` (`app.py:8611`)
- Frontend callers: `material.js`
- JSON body:
  - `baseMaterial` — any (optional; default `256`)
  - `maps` — any (optional)
  - `name` — any (optional; default `"GeneratedMaterial"`)
  - `ref` — any (optional)
  - `studsPerTile` — any (optional; default `10.0`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, ref: any, name: string, baseMaterial: any, studsPerTile: number, maps: {}, service: {ref: null, created: any}, materialVariant: {ref: null, created: any}}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `baseMaterial`, `error`, `maps`, `materialVariant`, `name`, `ok`, `ref`, `service`, `studsPerTile`
- Detected status codes: 200, 400

Creates/updates a MaterialVariant under MaterialService and assigns it to a Part.
Runs under the collab lock and pushes a manual history operation with undo/redo actions.

### `POST /api/material/generate`

- Handler: `api_material_generate` (`app.py:8072`)
- Frontend callers: `material.js`
- JSON body:
  - `prompt` — any (optional)
  - `samples` — any (optional; default `2`)
  - `textPrompt` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {diagnostic: any, code: any, error: any, operationId: string, state: null, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, status: number, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `code`, `data`, `diagnostic`, `error`, `ok`, `operationId`, `state`, `status`, `via`
- Detected status codes: 200, 400, 502

### `POST /api/material/local`

- Handler: `api_material_local` (`app.py:8540`)
- Frontend callers: `material.js`
- JSON body:
  - `prompt` — any (optional)
  - `seed` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, token: any, local: boolean, maps: any, previews: any}
  - `500` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `local`, `maps`, `ok`, `previews`, `token`
- Detected status codes: 200, 400, 500

### `GET /api/material/map-file/<token>/<kind>.png`

- Handler: `api_material_map_file` (`app.py:8571`)
- Path parameters: `token` (string), `kind` (string)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary (image/png)
  - `404` text (text/html)
- Detected status codes: 200, 404

### `GET /api/material/map/<token>`

- Handler: `api_material_preview_map` (`app.py:8244`)
- Path parameters: `token` (string)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` binary
  - `404` text (text/html)
- Detected status codes: 200, 404

### `POST /api/material/preview`

- Handler: `api_material_preview` (`app.py:8185`)
- Frontend callers: `material.js`
- JSON body:
  - `url` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, token: any, url: any}
  - `400` {ok: boolean, error: any}
  - `502` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `token`, `url`
- Detected status codes: 200, 400, 502

### `POST /api/material/status`

- Handler: `api_material_status` (`app.py:8099`)
- Frontend callers: `material.js`
- JSON body:
  - `operationId` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {diagnostic: any, code: any, error: any, operationId: string, state: null, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, status: number, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `code`, `data`, `diagnostic`, `error`, `ok`, `operationId`, `state`, `status`, `via`
- Detected status codes: 200, 400, 502

### `POST /api/material/upload`

- Handler: `api_material_upload` (`app.py:8113`)
- Frontend callers: `material.js`
- JSON body:
  - `operationId` — any (optional)
  - `sampleIds` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {diagnostic: any, code: any, error: any, operationId: string, state: null, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, status: number, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `code`, `data`, `diagnostic`, `error`, `ok`, `operationId`, `state`, `status`, `via`
- Detected status codes: 200, 400, 502

### `POST /api/material/upload-status`

- Handler: `api_material_upload_status` (`app.py:8138`)
- Frontend callers: `material.js`
- JSON body:
  - `operationId` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {diagnostic: any, code: any, error: any, operationId: string, state: null, ok: any, status: any, data: any, via: any}
  - `502` {ok: boolean, status: number, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `code`, `data`, `diagnostic`, `error`, `ok`, `operationId`, `state`, `status`, `via`
- Detected status codes: 200, 400, 502

### `GET /api/union_mesh`

- Handler: `api_union_mesh` (`app.py:9647`)
- Frontend callers: `script.js`
- Query:
  - `ref` — integer (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` any
  - `404` {ok: boolean, error: string}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 404

UnionOperation geometry: {'position': [...], 'normal': [...], 'triangles': N}.
Coordinates are local (relative to the union's CFrame). 404 — no mesh or the
format isn't supported (the client keeps the box).

## Avatars & Appearance

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/outfit_item/<int:ref>` | `api_outfit_item` | Accessory / BodyColors data FROM THE FILE for drawing on the character: the map's script |
| GET | `/api/roblox/avatar3d/fetch` | `api_roblox_avatar3d_fetch` | Called by the client ONLY after /status returned |
| POST | `/api/roblox/avatar3d/import-local-upload` | `api_roblox_avatar3d_import_local_upload` |  |
| GET | `/api/roblox/avatar3d/status` | `api_roblox_avatar3d_status` | A single quick non-blocking poll of the generation state at Roblox — |
| GET | `/api/roblox/play-avatar` | `api_roblox_play_avatar` | A 3D avatar for the character in Play (OBJ+MTL+textures as one JSON, without a zip). |
| GET | `/api/tool_item/<int:ref>` | `api_tool_item` | A Tool's appearance FROM THE FILE for drawing in the character's hand: all visible parts of the Tool (Handle and the re… |

### `GET /api/outfit_item/<int:ref>`

- Handler: `api_outfit_item` (`app.py:10602`)
- Path parameters: `ref` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, cls: string, name: any, mesh: {kind: string, meshId: any, textureId: any, scale: array<any>, offset: array<any>}, size: array<any>, color: any, weld: any, attachment: any}
  - `200` {ok: boolean, error: any}
  - `200` {ok: boolean, cls: string, colors: {}}
- Detected `jsonify` keys: `attachment`, `cls`, `color`, `colors`, `error`, `mesh`, `name`, `ok`, `size`, `weld`
- Detected status codes: 200

Accessory / BodyColors data FROM THE FILE for drawing on the character: the map's script
clones them into the Character (an outfit morph), and the client draws by the original's ref.

### `GET /api/roblox/avatar3d/fetch`

- Handler: `api_roblox_avatar3d_fetch` (`app.py:10291`)
- Frontend callers: `script.js`
- Query:
  - `bundleUrl` — string (optional; default `""`)
  - `includeAssets` — string (optional)
  - `savePath` — string (optional; default `""`)
  - `userId` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {textures: any, mtl_text: any, obj_text: any, ok: boolean, zipPath: string, zipName: any, fileCount: any}
  - `401` {ok: boolean, error: string, message: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `fileCount`, `message`, `mtl_text`, `obj_text`, `ok`, `textures`, `zipName`, `zipPath`
- Detected status codes: 200, 400, 401, 502

Called by the client ONLY after /status returned
ready=true — immediately downloads obj/mtl/textures from the already ready
bundleUrl (without waiting again) and packs them into ONE .zip
written to disk (not base64 in JSON — see below).

userId is needed for the file name, savePath is the folder to put the zip in
(on Android the client passes window.AndroidBridge.getDataDir(),
because the server can't write directly to a place chosen by the user —
it has no access to the SAF Uri; see androidSaveConfirm() in
index.html, the same pattern already used for .rbxl).

Previously the files were returned as base64 inside JSON, and on the client
an <a download> with a blob: URL was created — inside Android WebView this is
NOT a real download, the link was just "clicked into nowhere" and
the user didn't understand where the files went.

### `POST /api/roblox/avatar3d/import-local-upload`

- Handler: `api_roblox_avatar3d_import_local_upload` (`app.py:6782`)
- Frontend callers: `script.js`
- Multipart files:
  - `file` — file (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `400` {ok: boolean, error: any}
  - `200` {ok: boolean, obj_text: any, mtl_text: any, textures: array<any>}
- Detected `jsonify` keys: `error`, `mtl_text`, `obj_text`, `ok`, `textures`
- Detected status codes: 200, 400, 500

### `GET /api/roblox/avatar3d/status`

- Handler: `api_roblox_avatar3d_status` (`app.py:10229`)
- Frontend callers: `script.js`
- Query:
  - `userId` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {ok: boolean, state: any, ready: any, bundleUrl: null}
  - `502` {ok: boolean, error: string, message: any}
  - `502` {ok: boolean, error: any, message: any}
  - `401` {ok: boolean, error: string, message: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `bundleUrl`, `error`, `message`, `ok`, `ready`, `state`
- Detected status codes: 200, 400, 401, 502
- Literal upstream URLs: `https://thumbnails.roblox.com/v1/users/avatar-3d?userId={user_id}`

A single quick non-blocking poll of the generation state at Roblox —
called by the client periodically (see doDownloadAvatar3d in index.html),
rather than waited for in one long request. Roblox generates the 3D model
asynchronously and it can take from a few seconds to ~a minute — previously we
waited for it in one request with a fixed timeout, because of which, with
slow generation, the request was cut off with an unclear error.

### `GET /api/roblox/play-avatar`

- Handler: `api_roblox_play_avatar` (`app.py:10850`)
- Frontend callers: `script.js`
- Query:
  - `allowStale` — string (optional; default `""`)
  - `bundleUrl` — string (optional; default `""`)
  - `userId` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `502` {ok: boolean, error: string}
  - `200` {ok: boolean, cached: boolean, obj_text: any, mtl_text: any, textures: any}
  - `401` {ok: boolean, error: string, message: any}
  - `400` {ok: boolean, error: any}
  - `200` {ok: boolean, cached: boolean}
  - `200` text (application/json)
- Detected `jsonify` keys: `cached`, `error`, `message`, `mtl_text`, `obj_text`, `ok`, `textures`
- Detected status codes: 200, 400, 401, 502

A 3D avatar for the character in Play (OBJ+MTL+textures as one JSON, without a zip).
1) userId without bundleUrl — returns the disk cache if it is fresh (or with allowStale=1 — any), otherwise
{ok, cached: false} (the client then polls /avatar3d/status and
comes here again with a bundleUrl);
2) userId + bundleUrl — downloads, puts it into the cache and returns it.

### `GET /api/tool_item/<int:ref>`

- Handler: `api_tool_item` (`app.py:10703`)
- Path parameters: `ref` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, cls: string, name: any, parts: array<any>, joints: any, grip: null}
  - `200` {ok: boolean, error: any}
- Detected `jsonify` keys: `cls`, `error`, `grip`, `joints`, `name`, `ok`, `parts`
- Detected status codes: 200

A Tool's appearance FROM THE FILE for drawing in the character's hand: all visible parts of the Tool (Handle and the rest)
with a CFrame relative to Handle + Tool.Grip. The client builds the model by the original's ref and attaches it to the right arm.

## Collab & Git

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/collab/git/off` | `api_cg_off` |  |
| POST | `/api/collab/git/setup` | `api_cg_setup` | Connects a repository. If empty — we start from the current map (base.rbxl); |
| GET | `/api/collab/git/status` | `api_cg_status` |  |
| POST | `/api/collab/git/sync` | `api_cg_sync` |  |
| GET | `/api/collab/history` | `api_collab_history` |  |
| POST | `/api/collab/join` | `api_collab_join` |  |
| GET | `/api/collab/ping` | `api_collab_ping` | A light presence mark: the client calls it when the selected object changes. |
| GET | `/api/collab/poll` | `api_collab_poll` | Long-poll: waits for a revision newer than since (up to wait seconds). If since is greater than |
| POST | `/api/collab/revert` | `api_collab_revert` | Rolls the map back to the state right AFTER revision `rev`: undoes all later |
| POST | `/api/collab/start` | `api_collab_start` |  |
| GET | `/api/collab/status` | `api_collab_status` |  |
| POST | `/api/collab/stop` | `api_collab_stop` |  |

### `POST /api/collab/git/off`

- Handler: `api_cg_off` (`app.py:2727`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 403

### `POST /api/collab/git/setup`

- Handler: `api_cg_setup` (`app.py:2593`)
- Frontend callers: `collab.js`
- JSON body:
  - `api` — boolean (optional)
  - `name` — string (optional; default `""`)
  - `remote` — string (optional; default `""`)
  - `token` — string (optional; default `""`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, joined: any, applied: number, skipped: number}
  - `400` {ok: boolean, error: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `applied`, `error`, `joined`, `ok`, `skipped`
- Detected status codes: 200, 400, 403

Connects a repository. If empty — we start from the current map (base.rbxl);
if it has base.rbxl inside — we join: the map from the repository is opened and the edits are applied.

### `GET /api/collab/git/status`

- Handler: `api_cg_status` (`app.py:2574`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, git: boolean, on: any, api: any, remote: any, name: any, pending: number, err: any, last: any, work: string}
- Detected `jsonify` keys: `api`, `err`, `git`, `last`, `name`, `ok`, `on`, `pending`, `remote`, `work`
- Detected status codes: 200

### `POST /api/collab/git/sync`

- Handler: `api_cg_sync` (`app.py:2684`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, sent: any, pulled: number, skipped: number}
  - `400` {ok: boolean, error: any}
  - `200` {ok: boolean, sent: any, pulled: any, skipped: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `pulled`, `sent`, `skipped`
- Detected status codes: 200, 400, 403

### `GET /api/collab/history`

- Handler: `api_collab_history` (`app.py:1905`)
- Frontend callers: `collab.js`
- Query:
  - `limit` — integer (optional; default `100`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, rev: any, base: any, ops: any}
- Detected `jsonify` keys: `base`, `ok`, `ops`, `rev`
- Detected status codes: 200

### `POST /api/collab/join`

- Handler: `api_collab_join` (`app.py:1863`)
- Frontend callers: `collab.js`
- Query:
  - `sel` — integer (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, rev: any, peers: any}
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `peers`, `rev`
- Detected status codes: 200, 404

### `GET /api/collab/ping`

- Handler: `api_collab_ping` (`app.py:1896`)
- Frontend callers: `collab.js`
- Query:
  - `sel` — integer (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
- Detected `jsonify` keys: `ok`
- Detected status codes: 200

A light presence mark: the client calls it when the selected object changes.

### `GET /api/collab/poll`

- Handler: `api_collab_poll` (`app.py:1872`)
- Frontend callers: `collab.js`
- Query:
  - `sel` — integer (optional)
  - `since` — integer (optional; default `0`)
  - `wait` — number (optional; default `15`)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, on: boolean, rev: any, reset: any, ops: array<any>, peers: any}
  - `200` {ok: boolean, on: boolean, rev: any, ops: array<any>, peers: array<any>}
- Detected `jsonify` keys: `ok`, `on`, `ops`, `peers`, `reset`, `rev`
- Detected status codes: 200

Long-poll: waits for a revision newer than since (up to wait seconds). If since is greater than
the current revision (the server was restarted) — reset=True, the client re-reads everything.

### `POST /api/collab/revert`

- Handler: `api_collab_revert` (`app.py:1920`)
- Frontend callers: `collab.js`
- JSON body:
  - `rev` — integer (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, reverted: number, rev: any}
  - `409` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `rev`, `reverted`
- Detected status codes: 200, 400, 409

Rolls the map back to the state right AFTER revision `rev`: undoes all later
operations from newest to oldest. History is not rewritten — the rollback itself becomes
an operation (it can be rolled back too).

### `POST /api/collab/start`

- Handler: `api_collab_start` (`app.py:1834`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {urls: any, token: any, ok: boolean, on: any, rev: any, base: any, peers: any, local: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `base`, `error`, `local`, `ok`, `on`, `peers`, `rev`, `token`, `urls`
- Detected status codes: 200, 403

### `GET /api/collab/status`

- Handler: `api_collab_status` (`app.py:1816`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {urls: any, token: any, ok: boolean, on: any, rev: any, base: any, peers: any, local: any}
- Detected `jsonify` keys: `base`, `local`, `ok`, `on`, `peers`, `rev`, `token`, `urls`
- Detected status codes: 200

### `POST /api/collab/stop`

- Handler: `api_collab_stop` (`app.py:1850`)
- Frontend callers: `collab.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 403

## Plugins

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/plugins` | `api_plugins_list` |  |
| DELETE | `/api/plugins/<path:pid>` | `api_plugins_delete` |  |
| POST | `/api/plugins/<path:pid>/enabled` | `api_plugins_enabled` |  |
| POST | `/api/plugins/<path:pid>/export` | `api_plugins_export` | Export a plugin file. {inline: true} -> the bytes as base64 (the browser saves/shares them); otherwise the path of the |
| GET | `/api/plugins/<path:pid>/source` | `api_plugins_source` |  |
| POST | `/api/plugins/import_path` | `api_plugins_import_path` | Android: the native picker copies the chosen file into the app folder as imported_<ts>.rbxl (the extension is |
| POST | `/api/plugins/install_asset` | `api_plugins_install_asset` | Installs a plugin from the Creator Store (Toolbox, category Plugin). Body: {assetId, name}. |
| POST | `/api/plugins/upload` | `api_plugins_upload` | Body: {name: 'My.lua', data: <base64>}. The same name replaces the plugin (an update). |
| POST | `/api/plugins_animation/<int:asset_id>` | `api_plugin_animation` | Read an animation through the existing asset proxy without running downloaded scripts. |
| GET | `/api/plugins_scene` | `api_plugins_scene` | A light snapshot of the hierarchy for plugins: [[ref, class, name, parent], ...] + the scene version. |
| POST | `/api/plugins_scene` | `api_plugin_insert` | Insert a plugin subtree in parent-first order. Resolve sibling references before publishing it. |
| GET | `/api/plugins_scene_version` | `api_plugins_scene_version` |  |

### `GET /api/plugins`

- Handler: `api_plugins_list` (`app.py:8993`)
- Frontend callers: `plugins.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, plugins: array<any>}
- Detected `jsonify` keys: `ok`, `plugins`
- Detected status codes: 200

### `DELETE /api/plugins/<path:pid>`

- Handler: `api_plugins_delete` (`app.py:9196`)
- Frontend callers: `plugins.js`
- Path parameters: `pid` (path)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean}
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 404

### `POST /api/plugins/<path:pid>/enabled`

- Handler: `api_plugins_enabled` (`app.py:9154`)
- Path parameters: `pid` (path)
- JSON body:
  - `enabled` — boolean (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, plugin: any}
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `plugin`
- Detected status codes: 200, 404

### `POST /api/plugins/<path:pid>/export`

- Handler: `api_plugins_export` (`app.py:9184`)
- Path parameters: `pid` (path)
- JSON body:
  - `inline` — boolean (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, name: any, path: string}
  - `200` {ok: boolean, name: any, b64: any}
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `b64`, `error`, `name`, `ok`, `path`
- Detected status codes: 200, 404

Export a plugin file. {inline: true} -> the bytes as base64 (the browser saves/shares them); otherwise the path of the
file in the app folder, for the native «Save as» window of the Android app (it only copies the file).

### `GET /api/plugins/<path:pid>/source`

- Handler: `api_plugins_source` (`app.py:9165`)
- Path parameters: `pid` (path)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `400` {ok: boolean, error: string}
  - `200` {ok: boolean, id: any, name: any, main: any, mains: any, truncated: any, items: any}
  - `200` text (application/json)
  - `404` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `id`, `items`, `main`, `mains`, `name`, `ok`, `truncated`
- Detected status codes: 200, 400, 404

### `POST /api/plugins/import_path`

- Handler: `api_plugins_import_path` (`app.py:9082`)
- Frontend callers: `plugins.js`
- JSON body:
  - `name` — any (optional)
  - `path` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, plugin: any}
  - `400` {ok: boolean, error: any}
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `error`, `ok`, `plugin`
- Detected status codes: 200, 400

Android: the native picker copies the chosen file into the app folder as imported_<ts>.rbxl (the extension is
lost, the real name comes separately). Body: {path, name}. Only those picker copies may be read here.

### `POST /api/plugins/install_asset`

- Handler: `api_plugins_install_asset` (`app.py:9102`)
- Frontend callers: `plugins.js`
- JSON body:
  - `assetId` — string (optional; default `""`)
  - `name` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, plugin: any}
  - `400` {ok: boolean, error: any}
  - `502` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `plugin`
- Detected status codes: 200, 400, 502

Installs a plugin from the Creator Store (Toolbox, category Plugin). Body: {assetId, name}.
The download is the same as for Toolbox models (Open Cloud key first, then the account session).

### `POST /api/plugins/upload`

- Handler: `api_plugins_upload` (`app.py:9071`)
- Frontend callers: `plugins.js`
- JSON body:
  - `data` — string (optional; default `""`)
  - `name` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, plugin: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `plugin`
- Detected status codes: 200, 400

Body: {name: 'My.lua', data: <base64>}. The same name replaces the plugin (an update).

### `POST /api/plugins_animation/<int:asset_id>`

- Handler: `api_plugin_animation` (`app.py:9210`)
- Path parameters: `asset_id` (int)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {}
  - `400` {}
  - `404` {}
- Detected status codes: 200, 400, 404

Read an animation through the existing asset proxy without running downloaded scripts.

### `GET /api/plugins_scene`

- Handler: `api_plugins_scene` (`app.py:9334`)
- Frontend callers: `plugins.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, v: array<any>, items: any}
  - `400` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `items`, `ok`, `v`
- Detected status codes: 200, 400

A light snapshot of the hierarchy for plugins: [[ref, class, name, parent], ...] + the scene version.
Every change to the scene bumps the version, so a plugin re-reads the snapshot only when it is stale.

### `POST /api/plugins_scene`

- Handler: `api_plugin_insert` (`app.py:9273`); decorators: `_collab_track('import')`
- Frontend callers: `plugins.js`
- JSON body:
  - `items` — any (optional)
  - `parent` — any (optional)
- Headers:
  - `X-Collab-Id` — string (optional; default `""`)
  - `X-Collab-Name` — string (optional; default `""`)
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {}
  - `400` {}
- Detected status codes: 200, 400

Insert a plugin subtree in parent-first order. Resolve sibling references before publishing it.

### `GET /api/plugins_scene_version`

- Handler: `api_plugins_scene_version` (`app.py:9349`)
- Frontend callers: `plugins.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, v: any}
- Detected `jsonify` keys: `ok`, `v`
- Detected status codes: 200

## Assistant

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/assistant/chat` | `assistant_chat` |  |
| GET, POST | `/api/assistant/config` | `assistant_config` |  |
| POST | `/api/assistant/http_get` | `assistant_http_get` |  |
| GET | `/api/assistant/mcp` | `assistant_mcp` |  |
| POST | `/api/assistant/mcp/call` | `assistant_mcp_call` |  |
| GET | `/api/assistant/models` | `assistant_models` |  |
| POST | `/api/assistant/usage` | `assistant_usage` | How much of the model's window the next request will take (an estimate): system + editor context + history + input. |

### `POST /api/assistant/chat`

- Handler: `assistant_chat` (`app.py:14050`)
- Frontend callers: `assistant.js`
- JSON body:
  - `agentic` — boolean (optional)
  - `context` — any (optional)
  - `ctx` — any (optional)
  - `image` — any (optional)
  - `messages` — array (optional; default `[]`)
  - `thread_id` — any (optional)
  - `tool_results` — array (optional)
  - `turn_id` — string (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` stream (text/plain; charset=utf-8)
  - `502` {ok: boolean, error: any}
  - `200` text (application/x-ndjson; charset=utf-8)
  - `400` {ok: boolean, error: any}
  - `409` {ok: boolean, error: any}
  - `404` {ok: boolean, error: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 400, 403, 404, 409, 502

### `GET, POST /api/assistant/config`

- Handler: `assistant_config` (`app.py:13869`)
- Frontend callers: `assistant.js`
- JSON body:
  - `api_key` — string (optional)
  - `base_url` — string (optional)
  - `clear_key` — boolean (optional)
  - `mcp` — any (optional)
  - `model` — string (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, base_url: any, model: any, has_key: boolean, mcp: any}
  - `500` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `base_url`, `error`, `has_key`, `mcp`, `model`, `ok`
- Detected status codes: 200, 400, 403, 500

### `POST /api/assistant/http_get`

- Handler: `assistant_http_get` (`app.py:13751`)
- JSON body:
  - `context_lines` — integer (optional; default `2`)
  - `query` — any (optional)
  - `return_full` — boolean (optional)
  - `url` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, url: any, final_url: any, status: any, content_type: any, charset: any, truncated: boolean, matches: null, text: any}
  - `502` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
  - `400` {ok: boolean, error: string}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `charset`, `content_type`, `error`, `final_url`, `matches`, `ok`, `status`, `text`, `truncated`, `url`
- Detected status codes: 200, 400, 403, 502

### `GET /api/assistant/mcp`

- Handler: `assistant_mcp` (`app.py:13920`)
- Query:
  - `refresh` — string (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, servers: array<any>, tools: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `servers`, `tools`
- Detected status codes: 200, 403

### `POST /api/assistant/mcp/call`

- Handler: `assistant_mcp_call` (`app.py:13939`)
- Frontend callers: `assistant.js`
- JSON body:
  - `arguments` — any (optional)
  - `name` — any (optional)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, result: {content: array<{…}>}}
  - `404` {ok: boolean, error: any}
  - `502` {ok: boolean, error: any}
  - `400` {ok: boolean, error: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `error`, `ok`, `result`
- Detected status codes: 200, 400, 403, 404, 502

### `GET /api/assistant/models`

- Handler: `assistant_models` (`app.py:13980`)
- Frontend callers: `assistant.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, models: array<any>, contexts: any}
  - `502` {ok: boolean, error: any}
  - `200` {ok: boolean, models: array<string>, contexts: {}}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `contexts`, `error`, `models`, `ok`
- Detected status codes: 200, 403, 502

### `POST /api/assistant/usage`

- Handler: `assistant_usage` (`app.py:14007`)
- Frontend callers: `assistant.js`
- JSON body:
  - `agentic` — boolean (optional)
  - `context` — any (optional)
  - `ctx` — any (optional)
  - `draft` — any (optional)
  - `has_image` — boolean (optional)
  - `messages` — array (optional; default `[]`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, used: any, window: any, assumed: any, percent: number, parts: {image: number, system: number, editor: number, history: number, input: number}, truncated: any, dropped: any}
  - `403` {ok: boolean, error: any}
- Detected `jsonify` keys: `assumed`, `dropped`, `error`, `ok`, `parts`, `percent`, `truncated`, `used`, `window`
- Detected status codes: 200, 403

How much of the model's window the next request will take (an estimate): system + editor context + history + input.

## Utility

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/class_icons` | `api_class_icons` | Class icons (data-URI) for the «Add» dialog: ?classes=Part,Script,... |
| GET | `/api/class_meta` | `api_class_meta` | Classes for the «Add» dialog, from Studio's ReflectionMetadata (class_metadata.py). |
| POST | `/api/log` | `api_log` |  |
| GET | `/api/log/<path:name>` | `api_log_get` |  |
| GET | `/api/log/list` | `api_log_list` |  |
| GET | `/api/status` | `api_status` |  |

### `GET /api/class_icons`

- Handler: `api_class_icons` (`app.py:2870`)
- Frontend callers: `script.js`
- Query:
  - `classes` — string (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, icons: any}
- Detected `jsonify` keys: `icons`, `ok`
- Detected status codes: 200

Class icons (data-URI) for the «Add» dialog: ?classes=Part,Script,...

### `GET /api/class_meta`

- Handler: `api_class_meta` (`app.py:2846`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, classes: array<any>}
- Detected `jsonify` keys: `classes`, `ok`
- Detected status codes: 200

Classes for the «Add» dialog, from Studio's ReflectionMetadata (class_metadata.py).
Same filter as Studio's Insert Object: has a ClassCategory, not a service, not
Insertable=false / Browsable=false / Deprecated, and not gated behind an FFlag
(those are experimental and off in a regular Studio build).
Returns {'ok', 'classes': [{name, category, order, parent}]} sorted by category then ExplorerOrder, name.

### `POST /api/log`

- Handler: `api_log` (`app.py:10958`)
- Frontend callers: `script.js`
- JSON body:
  - `level` — any (optional; default `"print"`)
  - `session` — string (optional; default `"unknown"`)
  - `source` — any (optional; default `""`)
  - `text` — any (optional; default `""`)
  - `time` — any (optional; default `""`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, error: string}
  - `200` {ok: boolean}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200

### `GET /api/log/<path:name>`

- Handler: `api_log_get` (`app.py:10993`)
- Path parameters: `name` (path)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `404` {ok: boolean, error: string}
  - `200` file
  - `400` {ok: boolean, error: string}
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200, 400, 404

### `GET /api/log/list`

- Handler: `api_log_list` (`app.py:10983`)
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `500` {ok: boolean, error: string}
  - `200` {ok: boolean, files: any}
- Detected `jsonify` keys: `error`, `files`, `ok`
- Detected status codes: 200, 500

### `GET /api/status`

- Handler: `api_status` (`app.py:10929`)
- Frontend callers: `script.js`
- Headers:
  - `X-Collab-Token` — string (optional; default `""`; collaboration room code; required for remote writes and /api/collab/* while a room is active)
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` {ok: boolean, build: any, loaded: any, file: any, count: number}
- Detected `jsonify` keys: `build`, `count`, `file`, `loaded`, `ok`
- Detected status codes: 200

## Static & Frontend

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/` | `index` |  |
| GET | `/assistant.js` | `assistant_js` |  |
| GET | `/cloud.js` | `cloud_js` |  |
| GET | `/collab.js` | `collab_js` |  |
| GET | `/icons/<path:fn>` | `serve_icon` |  |
| GET | `/material.js` | `material_js` |  |
| GET | `/plugins.js` | `plugins_js` |  |
| GET | `/script.js` | `script_js` |  |
| GET | `/style.css` | `style_css` |  |
| GET | `/vendor/<path:fn>` | `vendor_files` |  |

### `GET /`

- Handler: `index` (`app.py:11041`)
- Responses:
  - `200` text (text/html)
- Detected status codes: 200

### `GET /assistant.js`

- Handler: `assistant_js` (`app.py:13864`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /cloud.js`

- Handler: `cloud_js` (`app.py:7495`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /collab.js`

- Handler: `collab_js` (`app.py:2740`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /icons/<path:fn>`

- Handler: `serve_icon` (`app.py:2877`)
- Path parameters: `fn` (path)
- Responses:
  - `404` empty body
  - `200` file
- Detected status codes: 200, 404

### `GET /material.js`

- Handler: `material_js` (`app.py:8812`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /plugins.js`

- Handler: `plugins_js` (`app.py:8983`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /script.js`

- Handler: `script_js` (`app.py:11092`)
- Responses:
  - `200` text (application/javascript)
- Detected status codes: 200

### `GET /style.css`

- Handler: `style_css` (`app.py:11052`)
- Responses:
  - `200` text (text/css)
- Detected status codes: 200

### `GET /vendor/<path:fn>`

- Handler: `vendor_files` (`app.py:2816`)
- Path parameters: `fn` (path)
- Headers:
  - `X-Lang` — string (optional; default `""`)
- Responses:
  - `200` file
  - `404` empty body
- Detected status codes: 200, 404
