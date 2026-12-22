# roblox-studio-web — HTTP API dump

> Auto-generated from `app.py` by `python3 tools/dump_api.py`. Do not edit by hand: change `app.py` and re-run the tool. Machine-readable copy: `docs/api-dump.json`.

- Base URL: `http://127.0.0.1:47182` (Flask server, `PORT` in `app.py`; `0.0.0.0`, `threaded=True`)
- Route decorators: **101**, unique paths: **99**
- Response envelope: JSON `{"ok": true/false, ...}`, errors use HTTP 4xx/5xx with `error`. Exceptions are documented per endpoint below.
- Request fields listed below are **detected statically** from `request.json` / `request.args` / `request.files` usage; always check the handler and the docstring for exact semantics.

## Summary

| Group | Endpoints |
|---|---:|
| [Publishing](#publishing) | 1 |
| [Files & Places](#files-places) | 14 |
| [Roblox Account & Experiences](#roblox-account-experiences) | 11 |
| [Open Cloud (Toolbox & Experience)](#open-cloud-toolbox-experience) | 6 |
| [Scene & Instances](#scene-instances) | 16 |
| [Scene & Assets](#scene-assets) | 6 |
| [Avatars & Appearance](#avatars-appearance) | 6 |
| [Collab & Git](#collab-git) | 12 |
| [Plugins](#plugins) | 10 |
| [Assistant](#assistant) | 4 |
| [Utility](#utility) | 6 |
| [Static & Frontend](#static-frontend) | 9 |

## Publishing

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/publish` | `api_publish` | Publishing to Roblox. Open Cloud first (POST universes/{id}/places/{id}/versions, an API key is needed), |

### `POST /api/publish`

- Handler: `api_publish` (`app.py:5523`)
- Frontend callers: `cloud.js`, `script.js`
- JSON body: `api_key`, `place_id`, `universe_id`, `version_type`
- Detected `jsonify` keys: `error`, `hint`, `ok`, `status`, `text`, `via`
- Detected status codes: 400, 500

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

- Handler: `api_browse` (`app.py:5800`)
- Frontend callers: `script.js`
- Query: `path`
- Detected `jsonify` keys: `entries`, `error`, `ok`, `path`
- Detected status codes: 400

### `GET, POST /api/export/rbxm`

- Handler: `api_export_rbxm` (`app.py:5639`)
- Frontend callers: `script.js`
- JSON body: `refs`
- Query: `name`, `refs`
- Detected `jsonify` keys: `count`, `error`, `ok`, `path`, `warnings`
- Detected status codes: 400, 500

Export of selected objects (with all descendants) to a binary .rbxm.

GET  ?refs=1,2,3&name=model.rbxm — an ordinary browser download (like
/api/save/download: blob URLs don't work in Android WebView).
POST {refs: [...], path: "..."} — writes the file to the server's disk; this is how
Android puts the file into the private folder before exporting via SAF.

### `POST /api/import/rbxm`

- Handler: `api_import_rbxm` (`app.py:5761`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- JSON body: `parent`, `path`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400

Import of an .rbxm by a path on the server's disk (Android: Kotlin has already copied
the file chosen via SAF into the app's private folder).

### `POST /api/import/rbxm/cancel`

- Handler: `api_import_rbxm_cancel` (`app.py:5754`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `ok`

### `POST /api/import/rbxm/confirm`

- Handler: `api_import_rbxm_confirm` (`app.py:5741`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 404

Confirmation of importing a model with scripts: {token}. The file is already in _PENDING_IMPORTS.

### `POST /api/import/rbxm/upload`

- Handler: `api_import_rbxm_upload` (`app.py:5774`); decorators: `_collab_track('import')`
- Frontend callers: `script.js`
- Multipart files: `file`
- Form: `parent`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 500

Import of an .rbxm chosen with an ordinary <input type=file> (see /api/open/upload).

### `POST /api/new`

- Handler: `api_new` (`app.py:4095`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- Detected `jsonify` keys: `count`, `ok`, `template`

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

- Handler: `api_open` (`app.py:2572`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- JSON body: `name`, `path`
- Detected `jsonify` keys: `count`, `error`, `ok`
- Detected status codes: 400

### `POST /api/open/place`

- Handler: `api_open_place` (`app.py:3155`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- JSON body: `name`, `place_id`, `universe_id`, `version`
- Detected `jsonify` keys: `bytes`, `count`, `error`, `ok`, `place_id`, `status`, `universe_id`, `via`
- Detected status codes: 400, 502
- Literal upstream URLs: `https://apis.roblox.com/universes/v1/places/{place_id}/universe`

Download a place from Roblox by Place ID and open it in the editor.
Body: {place_id, version?}. The account sign-in is used first
(as in Studio), if there is none or it didn't work — the Open Cloud key.
The result is opened the same way as /api/open/upload; publishing
back is the ordinary /api/publish.

### `POST /api/open/upload`

- Handler: `api_open_upload` (`app.py:2588`); decorators: `_collab_track('reload')`
- Frontend callers: `script.js`
- Multipart files: `file`
- Detected `jsonify` keys: `count`, `error`, `name`, `ok`
- Detected status codes: 400, 500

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

- Handler: `api_recents` (`app.py:2560`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `ok`, `recents`

Recently opened: local files (existing ones only) and places from Roblox.

### `POST /api/recents/remove`

- Handler: `api_recents_remove` (`app.py:2541`)
- Frontend callers: `script.js`
- JSON body: `kind`, `path`, `placeId`
- Detected `jsonify` keys: `error`, `ok`, `removed`
- Detected status codes: 400, 500

Remove an entry from «recent» (the ⋮ item on a card). The file itself is not deleted,
except the internal copy of a download in recent_files/.

### `POST /api/save`

- Handler: `api_save` (`app.py:5378`)
- Frontend callers: `script.js`
- JSON body: `path`
- Detected `jsonify` keys: `error`, `ok`, `path`
- Detected status codes: 400, 500

### `GET /api/save/download`

- Handler: `api_save_download` (`app.py:5589`)
- Frontend callers: `script.js`
- Query: `name`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 500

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
| GET | `/api/roblox/auth-status` | `api_roblox_auth_status` |  |
| POST | `/api/roblox/cookie` | `api_roblox_cookie_save` | Sign-in on desktop (on Android the WebView signs in, see RobloxLoginActivity). |
| GET | `/api/roblox/experience/places` | `api_roblox_experience_places` | Places inside an Experience (many have one — then the client opens it right away). |
| GET | `/api/roblox/experiences` | `api_roblox_experiences` | The account's Experiences list — like Studio's start screen (My Recent |
| POST | `/api/roblox/logout` | `api_roblox_logout` |  |
| GET | `/api/roblox/me` | `api_roblox_me` | The nickname/ID of the account that is signed in (the .ROBLOSECURITY cookie). |
| GET | `/api/roblox/thumb` | `api_roblox_thumb` | Experience icon proxy. A WebView/browser often can't open |
| GET | `/api/roblox/userid` | `api_roblox_userid` | Get a User ID by nickname via the official Roblox API. |
| GET | `/api/studio/games` | `api_studio_games` |  |

### `GET, POST, DELETE /api/roblox/api-key`

- Handler: `api_roblox_api_key` (`app.py:6044`)
- Frontend callers: `script.js`
- JSON body: `api_key`
- Detected `jsonify` keys: `error`, `hasKey`, `last4`, `ok`, `source`
- Detected status codes: 400, 500

Managing the Open Cloud API key from the UI — the user enters it
themselves (see showRobloxApiKeyDialog in index.html), the key is saved to
disk locally (the same folder as roblox_auth.json) and never
goes anywhere except direct requests to apis.roblox.com in
_rbx_get_bytes_opencloud. GET returns only the fact that a key exists and its
last 4 characters for recognition — the key itself is not returned.

### `POST /api/roblox/api-key/validate`

- Handler: `api_roblox_api_key_validate` (`app.py:6083`)
- Frontend callers: `script.js`
- JSON body: `assetId`
- Detected `jsonify` keys: `error`, `note`, `ok`, `reason`, `status`, `valid`
- Detected status codes: 502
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

### `GET /api/roblox/auth-status`

- Handler: `api_roblox_auth_status` (`app.py:5876`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `loggedIn`, `ok`

### `POST /api/roblox/cookie`

- Handler: `api_roblox_cookie_save` (`app.py:5881`)
- Frontend callers: `script.js`
- JSON body: `cookie`
- Detected `jsonify` keys: `error`, `name`, `ok`, `userId`
- Detected status codes: 400, 403
- Literal upstream URLs: `https://users.roblox.com/v1/users/authenticated`

Sign-in on desktop (on Android the WebView signs in, see RobloxLoginActivity).
Body: {cookie}: the .ROBLOSECURITY value (with or without the prefix). The cookie is
verified with a request to Roblox and saved to roblox_auth.json (0600);
it is NOT returned in the response. Only from the local machine: the cookie gives
full access to the account, and the server listens on 0.0.0.0.

### `GET /api/roblox/experience/places`

- Handler: `api_roblox_experience_places` (`app.py:3136`)
- Frontend callers: `script.js`
- Query: `rootPlaceId`, `universeId`
- Detected `jsonify` keys: `error`, `ok`, `places`
- Detected status codes: 400, 502
- Literal upstream URLs: `https://develop.roblox.com/v1/universes/{um.group(`

Places inside an Experience (many have one — then the client opens it right away).

### `GET /api/roblox/experiences`

- Handler: `api_roblox_experiences` (`app.py:2765`)
- Frontend callers: `script.js`
- Query: `archived`
- Detected `jsonify` keys: `error`, `experiences`, `groupError`, `needLogin`, `ok`
- Detected status codes: 401
- Literal upstream URLs: `https://develop.roblox.com/v1/user/universes`, `https://thumbnails.roblox.com/v1/games/icons`

The account's Experiences list — like Studio's start screen (My Recent
Experiences). develop.roblox.com/v1/user/universes (sign-in is required;
an Open Cloud key doesn't work for it) + icons from
thumbnails.roblox.com. We return up to 150, newest changes first.
?archived=1 — the Archive section (archived experiences).

### `POST /api/roblox/logout`

- Handler: `api_roblox_logout` (`app.py:5921`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 500

### `GET /api/roblox/me`

- Handler: `api_roblox_me` (`app.py:8040`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `displayName`, `error`, `loggedIn`, `name`, `ok`, `userId`
- Literal upstream URLs: `https://users.roblox.com/v1/users/authenticated`

The nickname/ID of the account that is signed in (the .ROBLOSECURITY cookie).
No cookie or it has gone stale — loggedIn=False (the client then draws
the standard Roblox «noob» instead of the player's avatar).

### `GET /api/roblox/thumb`

- Handler: `api_roblox_thumb` (`app.py:3039`)
- Frontend callers: `script.js`
- Query: `u`
- Literal upstream URLs: `https://www.roblox.com/`

Experience icon proxy. A WebView/browser often can't open
tr.rbxcdn.com itself (blocking, the app has no VPN), although the server
reaches Roblox — so we serve the picture from our own origin.
Only https hosts *.rbxcdn.com are allowed (SSRF protection).

### `GET /api/roblox/userid`

- Handler: `api_roblox_userid` (`app.py:4844`)
- Frontend callers: `script.js`
- Query: `username`
- Detected `jsonify` keys: `displayName`, `error`, `id`, `message`, `name`, `ok`
- Detected status codes: 400, 401, 404, 502
- Literal upstream URLs: `https://users.roblox.com/v1/usernames/users`

Get a User ID by nickname via the official Roblox API.
Requires .ROBLOSECURITY (authorization).

### `GET /api/studio/games`

- Handler: `api_studio_games` (`app.py:2906`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `auto`, `configured`, `games`, `groupError`, `needLogin`, `ok`, `title`
- Literal upstream URLs: `https://games.roblox.com/v2/groups/{int(group_id`, `https://thumbnails.roblox.com/v1/games/icons`

## Open Cloud (Toolbox & Experience)

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/cloud/toolbox/asset/<asset_id>` | `api_cloud_toolbox_asset` | Creator Store asset details: GET toolbox-service/v2/assets/{id}. |
| POST | `/api/cloud/toolbox/insert` | `api_cloud_toolbox_insert` | Inserting a model from the Creator Store into the scene: download (Open Cloud Asset Delivery by key first, |
| GET | `/api/cloud/toolbox/search` | `api_cloud_toolbox_search` | Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required). |
| GET, PATCH | `/api/cloud/universe/<universe_id>` | `api_cloud_universe` | Experience settings. Open Cloud cloud/v2/universes/{id} first (key), then develop.roblox.com v1 |
| POST | `/api/cloud/universe/<universe_id>/restart` | `api_cloud_universe_restart` | Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only — |
| GET | `/api/toolbox/thumb/<int:asset_id>` | `api_toolbox_thumb` | An asset thumbnail for Toolbox cards. A direct www.roblox.com/asset-thumbnail often doesn't open in a WebView |

### `GET /api/cloud/toolbox/asset/<asset_id>`

- Handler: `api_cloud_toolbox_asset` (`app.py:6311`)
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Creator Store asset details: GET toolbox-service/v2/assets/{id}.

### `POST /api/cloud/toolbox/insert`

- Handler: `api_cloud_toolbox_insert` (`app.py:6326`); decorators: `_collab_track('import')`
- Frontend callers: `cloud.js`
- JSON body: `assetId`, `parent`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Inserting a model from the Creator Store into the scene: download (Open Cloud Asset Delivery by key first,
then AssetDelivery with the account session) -> a binary .rbxm -> import_rbxm (like «Import .rbxm»).
Body: {assetId, parent}.

### `GET /api/cloud/toolbox/search`

- Handler: `api_cloud_toolbox_search` (`app.py:6293`)
- Frontend callers: `cloud.js`
- Query: `category`, `maxPageSize`, `pageToken`, `q`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Creator Store search: GET toolbox-service/v2/assets:search (searchCategoryType is required).

### `GET, PATCH /api/cloud/universe/<universe_id>`

- Handler: `api_cloud_universe` (`app.py:6423`)
- JSON body: `visibility`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Experience settings. Open Cloud cloud/v2/universes/{id} first (key), then develop.roblox.com v1
(cookie; it can't do all fields — the rest go to 'skipped'). PATCH accepts only fields from _OC_UNIVERSE_FIELDS;
updateMask is assembled from the fields sent.

### `POST /api/cloud/universe/<universe_id>/restart`

- Handler: `api_cloud_universe_restart` (`app.py:6461`)
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Restarting servers after publishing: POST cloud/v2/universes/{id}:restartServers (key only —
this method has no cookie analog).

### `GET /api/toolbox/thumb/<int:asset_id>`

- Handler: `api_toolbox_thumb` (`app.py:3104`)
- Literal upstream URLs: `https://thumbnails.roblox.com/v1/assets?assetIds=`

An asset thumbnail for Toolbox cards. A direct www.roblox.com/asset-thumbnail often doesn't open in a WebView
(blocking/DNS) and spewed an error for every card; here the server fetches the thumbnail (with a DoH fallback path).
The response is always 200: if fetching failed — we return an SVG placeholder (uncached), and there is not a single error in the console.

## Scene & Instances

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/api/all_instances` | `api_all_instances` |  |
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

### `GET /api/all_instances`

- Handler: `api_all_instances` (`app.py:4316`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `instances`, `ok`
- Detected status codes: 400

### `GET /api/gui_tree`

- Handler: `api_gui_tree` (`app.py:4515`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `elements`, `ok`
- Detected status codes: 400

### `PUT /api/instance`

- Handler: `api_add` (`app.py:5273`); decorators: `_collab_track('add')`
- Frontend callers: `assistant.js`, `plugins.js`, `script.js`
- JSON body: `anchored`, `cancollide`, `class`, `color`, `name`, `parent`, `px`, `py`, `pz`, `sx`, `sy`, `sz`
- Detected `jsonify` keys: `ok`, `ref`
- Detected status codes: 400

### `DELETE /api/instance/<int:ref>`

- Handler: `api_delete` (`app.py:5366`); decorators: `_collab_track('del')`
- Detected `jsonify` keys: `ok`
- Detected status codes: 400

### `GET /api/instance/<int:ref>`

- Handler: `api_get_instance` (`app.py:4797`)
- Detected `jsonify` keys: `cls`, `icon`, `ok`, `parent`, `pitchOctave`, `props`, `ref`
- Detected status codes: 400

### `POST /api/instance/<int:ref>`

- Handler: `api_set_prop` (`app.py:5163`); decorators: `_collab_track('set')`
- JSON body: `prop`, `value`
- Detected `jsonify` keys: `ok`
- Detected status codes: 400

### `GET /api/lighting`

- Handler: `api_lighting` (`app.py:7776`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `atmosphere`, `colorCorrection`, `found`, `lighting`, `lights`, `ok`, `sky`

The map's Lighting/Atmosphere settings and a list of PointLight/SpotLight with
positions — the client builds light and a cheap glow from them (in a single Points).

### `GET /api/particles`

- Handler: `api_particles` (`app.py:5222`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `emitters`, `ok`

All ParticleEmitters of the scene: where they stand (the emitter's world position/rotation
and the one relative to the part) and their properties. They are drawn by the client
(script.js, the «PARTICLES» block). The emitter's parent is an Attachment (a point) or
the part itself (then particles appear within the part's volume).

### `GET /api/proximity_prompts`

- Handler: `api_proximity_prompts` (`app.py:4699`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `error`, `ok`, `prompts`
- Detected status codes: 400

All ProximityPrompts on the map — all at once and once only (the list is usually
small, not tied to radius-based streaming, and the object itself
may be needed by the player before it gets into the camera's LOD radius). The client measures the distance to parentRef itself every frame — here
only the static data from the file.

### `POST /api/reparent`

- Handler: `api_reparent` (`app.py:5316`); decorators: `_collab_track('move')`
- Frontend callers: `assistant.js`, `plugins.js`, `script.js`
- JSON body: `parent`, `refs`
- Detected `jsonify` keys: `error`, `moved`, `ok`, `skipped`
- Detected status codes: 400

Moving objects to another parent (drag & drop in Explorer).
Body: {"refs": [..], "parent": ref}. World coordinates don't change —
as in Roblox, only the tree changes.

### `GET, POST /api/scene`

- Handler: `api_scene` (`app.py:4621`)
- Frontend callers: `script.js`
- JSON body: `chunk`, `pts`
- Query: `chunk`, `nw`, `pts`
- Detected `jsonify` keys: `objects`, `ok`, `rev`, `total`

### `GET /api/scripts`

- Handler: `api_scripts` (`app.py:4461`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `ok`, `scripts`
- Detected status codes: 400

### `GET /api/spawn`

- Handler: `api_spawn_point` (`app.py:4739`)
- Frontend callers: `script.js`
- Query: `team`
- Detected `jsonify` keys: `anchored`, `error`, `ok`, `x`, `y`, `z`
- Detected status codes: 400

### `POST /api/transform`

- Handler: `api_transform` (`app.py:5068`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `changed`, `error`, `ok`
- Detected status codes: 400

Batch transform editing (one request for the whole gesture in the editor).
ops: [{ref, delta:{r:[9], t:[3], pivot:[3], k}}           — a rigid shift/rotation/uniform scale of ref and ALL its descendant parts,
{ref, cframe:{p:[3], r:[9]}, size:[3]}              — the absolute pose/size of one part,
{ref, pivotOffset:{p,r}|null}                        — a part's PivotOffset (null = reset),
{ref, worldPivot:{p,r}}                              — a model's WorldPivot}

### `GET /api/transform_info`

- Handler: `api_transform_info` (`app.py:5015`)
- Frontend callers: `script.js`
- Query: `refs`
- Detected `jsonify` keys: `ok`, `refs`
- Detected status codes: 400

For the gizmo: the pivot, dimensions and (for a part) the size/pose of the selected objects.

### `GET /api/tree`

- Handler: `api_tree` (`app.py:4556`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `error`, `ok`, `tree`
- Detected status codes: 400

## Scene & Assets

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/asset-export` | `api_asset_export` | Puts an asset (mesh/texture/sound) into a temporary file in the app's data folder — for the Android bridge |
| GET | `/api/asset-proxy` | `api_asset_proxy` | Proxy download of a Roblox asset by id — turns rbxassetid://N |
| GET | `/api/asset-rbxm-mesh` | `api_asset_rbxm_mesh` | Some mesh ids (union assets) are not a "version X.XX" mesh but an rbxm container. 404 — no geometry in it |
| POST | `/api/cache/compact` | `api_cache_compact` | Compress old cache files now (synchronously) and return the result + the new statistics. |
| GET | `/api/cache/stats` | `api_cache_stats` |  |
| GET | `/api/union_mesh` | `api_union_mesh` | UnionOperation geometry: {'position': [...], 'normal': [...], 'triangles': N}. |

### `POST /api/asset-export`

- Handler: `api_asset_export` (`app.py:7119`)
- Frontend callers: `script.js`
- JSON body: `id`, `ids`, `inline`
- Detected `jsonify` keys: `error`, `name`, `ok`, `path`, `size`
- Detected status codes: 400, 502

Puts an asset (mesh/texture/sound) into a temporary file in the app's data folder — for the Android bridge
AndroidBridge.exportRbxlFile (the system «Save as» dialog, the user picks the folder themselves).
Takes the bytes the same way as /api/asset-proxy (memory -> disk -> network).

### `GET /api/asset-proxy`

- Handler: `api_asset_proxy` (`app.py:7420`)
- Frontend callers: `plugins.js`, `script.js`
- Query: `id`, `thumb`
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

- Handler: `api_asset_rbxm_mesh` (`app.py:7392`)
- Frontend callers: `script.js`
- Query: `id`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 404

Some mesh ids (union assets) are not a "version X.XX" mesh but an rbxm container. 404 — no geometry in it
(the error text says what the container holds).

### `POST /api/cache/compact`

- Handler: `api_cache_compact` (`app.py:7057`)
- Detected `jsonify` keys: `ok`, `stats`

Compress old cache files now (synchronously) and return the result + the new statistics.

### `GET /api/cache/stats`

- Handler: `api_cache_stats` (`app.py:7052`)
- Detected `jsonify` keys: `ok`

### `GET /api/union_mesh`

- Handler: `api_union_mesh` (`app.py:7063`)
- Frontend callers: `script.js`
- Query: `ref`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 404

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

- Handler: `api_outfit_item` (`app.py:7893`)
- Detected `jsonify` keys: `attachment`, `cls`, `color`, `colors`, `error`, `mesh`, `name`, `ok`, `size`, `weld`

Accessory / BodyColors data FROM THE FILE for drawing on the character: the map's script
clones them into the Character (an outfit morph), and the client draws by the original's ref.

### `GET /api/roblox/avatar3d/fetch`

- Handler: `api_roblox_avatar3d_fetch` (`app.py:7638`)
- Frontend callers: `script.js`
- Query: `bundleUrl`, `includeAssets`, `savePath`, `userId`
- Detected `jsonify` keys: `error`, `message`, `ok`
- Detected status codes: 400, 401, 502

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

- Handler: `api_roblox_avatar3d_import_local_upload` (`app.py:5932`)
- Frontend callers: `script.js`
- Multipart files: `file`
- Detected `jsonify` keys: `error`, `mtl_text`, `obj_text`, `ok`, `textures`
- Detected status codes: 400, 500

### `GET /api/roblox/avatar3d/status`

- Handler: `api_roblox_avatar3d_status` (`app.py:7586`)
- Frontend callers: `script.js`
- Query: `userId`
- Detected `jsonify` keys: `bundleUrl`, `error`, `message`, `ok`, `ready`, `state`
- Detected status codes: 400, 401, 502
- Literal upstream URLs: `https://thumbnails.roblox.com/v1/users/avatar-3d?userId={user_id}`

A single quick non-blocking poll of the generation state at Roblox —
called by the client periodically (see doDownloadAvatar3d in index.html),
rather than waited for in one long request. Roblox generates the 3D model
asynchronously and it can take from a few seconds to ~a minute — previously we
waited for it in one request with a fixed timeout, because of which, with
slow generation, the request was cut off with an unclear error.

### `GET /api/roblox/play-avatar`

- Handler: `api_roblox_play_avatar` (`app.py:8067`)
- Frontend callers: `script.js`
- Query: `allowStale`, `bundleUrl`, `userId`
- Detected `jsonify` keys: `cached`, `error`, `message`, `ok`
- Detected status codes: 400, 401, 502

A 3D avatar for the character in Play (OBJ+MTL+textures as one JSON, without a zip).
1) userId without bundleUrl — returns the disk cache if it is fresh (or with allowStale=1 — any), otherwise
{ok, cached: false} (the client then polls /avatar3d/status and
comes here again with a bundleUrl);
2) userId + bundleUrl — downloads, puts it into the cache and returns it.

### `GET /api/tool_item/<int:ref>`

- Handler: `api_tool_item` (`app.py:7961`)
- Detected `jsonify` keys: `cls`, `error`, `grip`, `joints`, `name`, `ok`, `parts`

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

- Handler: `api_cg_off` (`app.py:2330`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `ok`

### `POST /api/collab/git/setup`

- Handler: `api_cg_setup` (`app.py:2220`)
- Frontend callers: `collab.js`
- JSON body: `api`, `name`, `remote`, `token`
- Detected `jsonify` keys: `applied`, `joined`, `ok`, `skipped`

Connects a repository. If empty — we start from the current map (base.rbxl);
if it has base.rbxl inside — we join: the map from the repository is opened and the edits are applied.

### `GET /api/collab/git/status`

- Handler: `api_cg_status` (`app.py:2209`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `api`, `err`, `git`, `last`, `name`, `ok`, `on`, `pending`, `remote`, `work`

### `POST /api/collab/git/sync`

- Handler: `api_cg_sync` (`app.py:2292`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `ok`, `pulled`, `sent`, `skipped`

### `GET /api/collab/history`

- Handler: `api_collab_history` (`app.py:1645`)
- Frontend callers: `collab.js`
- Query: `limit`
- Detected `jsonify` keys: `base`, `ok`, `ops`, `rev`

### `POST /api/collab/join`

- Handler: `api_collab_join` (`app.py:1602`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `error`, `ok`, `peers`, `rev`
- Detected status codes: 404

### `GET /api/collab/ping`

- Handler: `api_collab_ping` (`app.py:1636`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `ok`

A light presence mark: the client calls it when the selected object changes.

### `GET /api/collab/poll`

- Handler: `api_collab_poll` (`app.py:1611`)
- Frontend callers: `collab.js`
- Query: `since`, `wait`
- Detected `jsonify` keys: `ok`, `on`, `ops`, `peers`, `reset`, `rev`

Long-poll: waits for a revision newer than since (up to wait seconds). If since is greater than
the current revision (the server was restarted) — reset=True, the client re-reads everything.

### `POST /api/collab/revert`

- Handler: `api_collab_revert` (`app.py:1654`)
- Frontend callers: `collab.js`
- JSON body: `rev`
- Detected `jsonify` keys: `error`, `ok`, `rev`, `reverted`
- Detected status codes: 400, 409

Rolls the map back to the state right AFTER revision `rev`: undoes all later
operations from newest to oldest. History is not rewritten — the rollback itself becomes
an operation (it can be rolled back too).

### `POST /api/collab/start`

- Handler: `api_collab_start` (`app.py:1577`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 403

### `GET /api/collab/status`

- Handler: `api_collab_status` (`app.py:1565`)
- Frontend callers: `collab.js`

### `POST /api/collab/stop`

- Handler: `api_collab_stop` (`app.py:1591`)
- Frontend callers: `collab.js`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 403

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
| GET | `/api/plugins_scene` | `api_plugins_scene` | A light snapshot of the hierarchy for plugins: [[ref, class, name, parent], ...] + the scene version. |
| GET | `/api/plugins_scene_version` | `api_plugins_scene_version` |  |

### `GET /api/plugins`

- Handler: `api_plugins_list` (`app.py:6617`)
- Frontend callers: `plugins.js`
- Detected `jsonify` keys: `ok`, `plugins`

### `DELETE /api/plugins/<path:pid>`

- Handler: `api_plugins_delete` (`app.py:6764`)
- Frontend callers: `plugins.js`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 404

### `POST /api/plugins/<path:pid>/enabled`

- Handler: `api_plugins_enabled` (`app.py:6729`)
- Detected `jsonify` keys: `error`, `ok`, `plugin`
- Detected status codes: 404

### `POST /api/plugins/<path:pid>/export`

- Handler: `api_plugins_export` (`app.py:6752`)
- Detected `jsonify` keys: `b64`, `error`, `name`, `ok`, `path`
- Detected status codes: 404

Export a plugin file. {inline: true} -> the bytes as base64 (the browser saves/shares them); otherwise the path of the
file in the app folder, for the native «Save as» window of the Android app (it only copies the file).

### `GET /api/plugins/<path:pid>/source`

- Handler: `api_plugins_source` (`app.py:6740`)
- Detected `jsonify` keys: `error`, `id`, `items`, `main`, `mains`, `name`, `ok`, `truncated`
- Detected status codes: 400, 404

### `POST /api/plugins/import_path`

- Handler: `api_plugins_import_path` (`app.py:6678`)
- Frontend callers: `plugins.js`
- JSON body: `name`, `path`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400

Android: the native picker copies the chosen file into the app folder as imported_<ts>.rbxl (the extension is
lost, the real name comes separately). Body: {path, name}. Only those picker copies may be read here.

### `POST /api/plugins/install_asset`

- Handler: `api_plugins_install_asset` (`app.py:6698`)
- Frontend callers: `plugins.js`
- JSON body: `assetId`, `name`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

Installs a plugin from the Creator Store (Toolbox, category Plugin). Body: {assetId, name}.
The download is the same as for Toolbox models (Open Cloud key first, then the account session).

### `POST /api/plugins/upload`

- Handler: `api_plugins_upload` (`app.py:6667`)
- Frontend callers: `plugins.js`
- JSON body: `data`, `name`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400

Body: {name: 'My.lua', data: <base64>}. The same name replaces the plugin (an update).

### `GET /api/plugins_scene`

- Handler: `api_plugins_scene` (`app.py:6776`)
- Frontend callers: `plugins.js`
- Detected `jsonify` keys: `error`, `items`, `ok`, `v`
- Detected status codes: 400

A light snapshot of the hierarchy for plugins: [[ref, class, name, parent], ...] + the scene version.
Every change to the scene bumps the version, so a plugin re-reads the snapshot only when it is stale.

### `GET /api/plugins_scene_version`

- Handler: `api_plugins_scene_version` (`app.py:6789`)
- Frontend callers: `plugins.js`
- Detected `jsonify` keys: `ok`, `v`

## Assistant

| Method | Path | Handler | Summary |
|---|---|---|---|
| POST | `/api/assistant/chat` | `assistant_chat` |  |
| GET, POST | `/api/assistant/config` | `assistant_config` |  |
| GET | `/api/assistant/models` | `assistant_models` |  |
| POST | `/api/assistant/usage` | `assistant_usage` | How much of the model's window the next request will take (an estimate): system + editor context + history + input. |

### `POST /api/assistant/chat`

- Handler: `assistant_chat` (`app.py:8737`)
- Frontend callers: `assistant.js`
- JSON body: `image`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 502

### `GET, POST /api/assistant/config`

- Handler: `assistant_config` (`app.py:8660`)
- Frontend callers: `assistant.js`
- JSON body: `api_key`, `base_url`, `clear_key`, `model`
- Detected `jsonify` keys: `base_url`, `error`, `has_key`, `model`, `ok`
- Detected status codes: 500

### `GET /api/assistant/models`

- Handler: `assistant_models` (`app.py:8684`)
- Frontend callers: `assistant.js`
- Detected `jsonify` keys: `contexts`, `error`, `models`, `ok`
- Detected status codes: 502

### `POST /api/assistant/usage`

- Handler: `assistant_usage` (`app.py:8707`)
- Frontend callers: `assistant.js`
- JSON body: `draft`, `has_image`, `messages`
- Detected `jsonify` keys: `assumed`, `dropped`, `ok`, `parts`, `percent`, `truncated`, `used`, `window`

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

- Handler: `api_class_icons` (`app.py:2456`)
- Frontend callers: `script.js`
- Query: `classes`
- Detected `jsonify` keys: `icons`, `ok`

Class icons (data-URI) for the «Add» dialog: ?classes=Part,Script,...

### `GET /api/class_meta`

- Handler: `api_class_meta` (`app.py:2440`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `classes`, `ok`

Classes for the «Add» dialog, from Studio's ReflectionMetadata (class_metadata.py).
Same filter as Studio's Insert Object: has a ClassCategory, not a service, not
Insertable=false / Browsable=false / Deprecated, and not gated behind an FFlag
(those are experimental and off in a regular Studio build).
Returns {'ok', 'classes': [{name, category, order, parent}]} sorted by category then ExplorerOrder, name.

### `POST /api/log`

- Handler: `api_log` (`app.py:8162`)
- Frontend callers: `script.js`
- JSON body: `level`, `session`, `source`, `text`, `time`
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 200

### `GET /api/log/<path:name>`

- Handler: `api_log_get` (`app.py:8197`)
- Detected `jsonify` keys: `error`, `ok`
- Detected status codes: 400, 404

### `GET /api/log/list`

- Handler: `api_log_list` (`app.py:8187`)
- Detected `jsonify` keys: `error`, `files`, `ok`
- Detected status codes: 500

### `GET /api/status`

- Handler: `api_status` (`app.py:8135`)
- Frontend callers: `script.js`
- Detected `jsonify` keys: `build`, `count`, `file`, `loaded`, `ok`

## Static & Frontend

| Method | Path | Handler | Summary |
|---|---|---|---|
| GET | `/` | `index` |  |
| GET | `/assistant.js` | `assistant_js` |  |
| GET | `/cloud.js` | `cloud_js` |  |
| GET | `/collab.js` | `collab_js` |  |
| GET | `/icons/<path:fn>` | `serve_icon` |  |
| GET | `/plugins.js` | `plugins_js` |  |
| GET | `/script.js` | `script_js` |  |
| GET | `/style.css` | `style_css` |  |
| GET | `/vendor/<path:fn>` | `vendor_files` |  |

### `GET /`

- Handler: `index` (`app.py:8244`)

### `GET /assistant.js`

- Handler: `assistant_js` (`app.py:8655`)

### `GET /cloud.js`

- Handler: `cloud_js` (`app.py:6476`)

### `GET /collab.js`

- Handler: `collab_js` (`app.py:2343`)

### `GET /icons/<path:fn>`

- Handler: `serve_icon` (`app.py:2463`)
- Detected status codes: 404

### `GET /plugins.js`

- Handler: `plugins_js` (`app.py:6607`)

### `GET /script.js`

- Handler: `script_js` (`app.py:8259`)

### `GET /style.css`

- Handler: `style_css` (`app.py:8254`)

### `GET /vendor/<path:fn>`

- Handler: `vendor_files` (`app.py:2418`)
- Detected status codes: 404
