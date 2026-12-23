# Publishing API — roblox-studio-web and Roblox

How publishing works in this repository, which Roblox endpoints it calls, and what is known about the native
Studio publish endpoints. Everything below was read from `app.py`, `rbxl_parser.py`, `cloud.js`, `script.js`
and `docs/studio-reference/web-endpoints.md`.

**Confidence:** the local endpoints and the Roblox calls made by this code are exact (from the source). The
publish transaction used by native Studio (`0.751.0.7511598`) and the cookie flow in this app was captured
from real Studio traffic through mitmproxy (2026-12-22); sections 4 and 9 give the exact HTTP structure.
Other native Studio endpoints at the end are still only strings from `RobloxStudioBeta.exe` unless noted.
The generated catalogue of all external APIs called by the repository (with request/response fields,
auth, callers and fallbacks, plus native exe strings in a separate section) is
[`../roblox-api.md`](../roblox-api.md) / [`../roblox-api.json`](../roblox-api.json).

## 1. Flow at a glance

```
Editor UI (script.js / cloud.js)
        │  POST /api/publish  {universe_id, place_id, api_key?, version_type?}
        ▼
app.py: api_publish()
        │  save_rbxl(parsed, tmp_path)       ← current scene, not the on-disk file
        │
        ├─ (A) API key + numeric Universe ID
        │      POST https://apis.roblox.com/universes/v1/{universe}/places/{place}/versions?versionType=…
        │      header x-api-key, body = raw .rbxl              → Open Cloud (official)
        │
        └─ (B) fallback, with a .ROBLOSECURITY cookie (Published and Saved)
               PATCH https://apis.roblox.com/assets/user-auth/v1/assets/{place}
               Cookie + X-CSRF-TOKEN, multipart: request JSON + raw .rbxl
               (`published:true` for Published, `false` for Saved)
               → {"operationId": ...} → poll GET .../operations/{id} until done
                                                               → Studio session asset service (unofficial)
```

The file written to disk by «Save» is **not** required: the current in-memory `state['parsed']` is serialized
into a temporary `.rbxl` and deleted after the request.

## 2. Local endpoint `POST /api/publish`

**Request body (JSON):**

| Field | Type | Required | Meaning |
|---|---|---|---|
| `place_id` | string/number of digits | yes | Target place (asset) ID. Non-digits → 400. |
| `universe_id` | string/number of digits | required with API key | Target experience (universe) ID. Needed for Open Cloud. May be omitted for the cookie fallback with either `Published` or `Saved` (resolved automatically via `places/{placeId}/universe`). |
| `api_key` | string | no | One-off Open Cloud API key. Body value wins over the saved key (`ROBLOX_API_KEY` env or `roblox_apikey.json`). Not persisted by this endpoint. |
| `version_type` | `"Published"` or `"Saved"` | no (default `Published`) | Any other value is silently coerced to `Published`. Both work with Open Cloud and with the cookie fallback (`Saved` creates a version not rolled out to players). |

**Validation (HTTP 400, `{"ok": false, "error": ...}`):**

| Condition | Error (English UI) |
|---|---|
| No scene loaded | `No file loaded` |
| `place_id` is not all digits | `Place ID must be a number` |
| `api_key` present, `universe_id` not digits, and no saved cookie | `Universe ID must be a number` |
| Neither API key (body or saved) nor account cookie | `No API key and no account sign-in: enter a key in the window or set them up in «Account»` |

(Server messages go through `_alang(ru, en)`, so the UI shows the Russian variant when Russian is selected.)

**Responses (all upstream failures still return HTTP 200 from Flask):**

| Case | Body |
|---|---|
| Open Cloud succeeded (`status == 200`) | `{"ok": true, "status": 200, "text": "<Roblox response text>", "via": "api-key"}` |
| Key failed (or no key), no usable cookie fallback | `{"ok": false, "status": <upstream>, "text": "<Roblox response text>", "via": "api-key"|null, "hint": "<explanation>"}` |
| Cookie fallback ran | `{"ok": <bool>, "status": <upstream>, "text": "<text>", "via": "cookie", "hint": "<hint or empty>"}` |
| Exception (e.g. serialization error) | HTTP 500 `{"ok": false, "error": "..."}` |

Notes on the cookie-fallback `text`: on success it is the final operation's asset JSON
(`isPublished:true` for Published, `isPublished:false` for Saved, or `isPublished:true` on the unchanged
published revision for a byte-identical Saved). On failure it is assembled as
`[key: HTTP <n>; ]cookie: HTTP <n>: <response text, 500 chars>` (the `key:` prefix is included only if an
API-key attempt happened first). The cookie path treats success as the upload `PATCH` returning an
operation ID **and** polling that operation to `done: true` with a `response` whose `assetId` matches the
requested place **and** whose publication state matches the request:

- Published: `isPublished` must not be `false`.
- Saved: `isPublished` must not be `true` **unless** the operation returned the same already-published
  revision that `GET assets/user-auth/v1/assets/{placeId}` showed immediately before the upload. Roblox
  treats a byte-identical Save as a no-op and returns the current published revision instead of creating a
  new saved one.

A redirect/HTTP 200 error body is never counted as success.

**Error hints** (`_publish_hint(status)`):

| Status | Hint |
|---|---|
| 400 | Roblox rejected the file/request — details in the response text |
| 401 | Key not accepted (invalid/revoked/expired); create a new one in Creator Dashboard → Open Cloud → API Keys |
| 403 | Key lacks the `universe-places` system with `Write` for this experience, belongs to the wrong owner (group experience → group key), or IP allowlist blocks the request |
| 404 | Wrong Universe ID / Place ID pair, or the place is not in that experience |
| 429 | Publish limit is 10 requests/minute per key — wait a minute |
| 5xx | Roblox-side error — retry later |

**Who calls it:**

- `script.js` → `doPub()`: the Publish modal (`Universe ID`, `Place ID`, API key, Published/Saved).
- `cloud.js` → `quickSave()`: «☁💾» quick save sends `{universe_id, place_id, version_type: "Saved"}` with the
  saved credentials; expects `via` = `api-key` | `cookie`.

**Example:**

```bash
curl -s -X POST http://127.0.0.1:47182/api/publish \
  -H 'Content-Type: application/json' \
  -d '{"universe_id":"123456789","place_id":"987654321","version_type":"Published"}'
```

With no `api_key` the server uses the saved key (`ROBLOX_API_KEY` env or `roblox_apikey.json`) and then the
saved `.ROBLOSECURITY` cookie if the key attempt fails (the cookie path supports both `Published` and
`Saved`).

## 3. Upstream: Roblox Open Cloud publish (official path)

`rbxl_parser.py: publish_place()` — used when an API key is available and `universe_id` is numeric.

```
POST https://apis.roblox.com/universes/v1/{universeId}/places/{placeId}/versions?versionType={Published|Saved}
x-api-key: <OPEN CLOUD API KEY>
Content-Type: application/octet-stream

<raw bytes of the .rbxl place file>
```

- Timeout: 300 s. Uses `requests` if installed, otherwise `urllib.request`.
- `versionType`: `Published` (new version live for players) or `Saved` (cloud-only version, not rolled out;
  opens in Studio, players do not see it). The clone defaults to `Published`.
- The clone treats only `status == 200` as success and returns `(resp.status_code, resp.text)` unchanged —
  the body is not parsed. Roblox normally answers `{"versionNumber": <n>}`, but the code only reads `text`.
- **Key permissions:** Open Cloud API key created in Creator Dashboard → Open Cloud → API Keys, with the
  `universe-places` API system and `Write` operation for this universe; the key must belong to the experience
  owner (for group experiences — created for/owned by that group); respect the key's IP allowlist.
- **Rate limit:** the hint in code says 10 publish requests per minute per key (HTTP 429 otherwise).
- **Credential lookup:** `_roblox_api_key()` = `ROBLOX_API_KEY` env first, then `roblox_apikey.json`
  (`{"api_key": "..."}`) in `RSW_DATA_DIR` (or next to `app.py`).

Related Open Cloud endpoints used by the editor:

| Purpose | Request |
|---|---|
| Key sanity check (`/api/roblox/api-key/validate`) | `GET https://apis.roblox.com/asset-delivery-api/v1/assetId/{assetId}` with `x-api-key`; 401/403 → invalid, anything else means the key authorized |
| Download place/asset by key (`/api/open/place`) | `GET https://apis.roblox.com/asset-delivery-api/v1/assetId/{id}[/version/{v}]` with `x-api-key` → JSON `{location}` → plain `GET <location>` (temporary signed CDN URL) |
| Restart servers (`/api/cloud/universe/<id>/restart`) | `POST https://apis.roblox.com/cloud/v2/universes/{id}:restartServers`, `x-api-key`, body `{}` — key only |
| Experience settings (`/api/cloud/universe/<id>`) | `GET`/`PATCH https://apis.roblox.com/cloud/v2/universes/{id}` (PATCH with `?updateMask=field1,field2,...`); `x-api-key` |
| Toolbox search/details | `GET https://apis.roblox.com/toolbox-service/v2/assets:search` (params `searchCategoryType`, `query`, `pageToken`, `maxPageSize`) and `GET .../toolbox-service/v2/assets/{id}` — permissions `creator-store-product:read`; download needs `legacy-asset:manage` |

## 4. Upstream: cookie publish/save (Studio session fallback, unofficial)

Used for both `Published` and `Saved` when a `.ROBLOSECURITY` cookie is saved and the API-key attempt did
not return 200 (or no key/Universe ID was supplied). This is the same session endpoint real Studio uses,
captured from Studio `0.751.0.7511598` on 2026-12-22 (both Publish and Ctrl+S Save).

**Session & CSRF:**

1. Cookie header: `.ROBLOSECURITY=...` from `roblox_auth.json` (`RSW_DATA_DIR` or next to `app.py`).
2. CSRF token (`_oc_csrf_token`): `POST https://auth.roblox.com/v2/logout` with the cookie and empty body;
   Roblox answers 403 with `x-csrf-token` in the response headers; the token is cached in memory.
3. Every non-GET cookie request adds `X-CSRF-TOKEN`; if a write gets 403 with a new token, the helper updates
   the cache and retries once.

**Upload request (`_cookie_publish_place`):**

```
PATCH https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}
Cookie: .ROBLOSECURITY=...
X-CSRF-TOKEN: <token>
User-Agent: RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)
Accept: */*
Cache-Control: no-cache
Requester: Client
PlayerCount: 0
Roblox-Place-Id: {placeId}
Roblox-Universe-Id: {universeId}          (resolved via apis.../places/{placeId}/universe if omitted)
Content-Type: multipart/form-data; boundary=-------PublishServiceCreateAsset

-------PublishServiceCreateAsset
Content-Disposition: form-data; name="request"

{"assetType":"Place","assetId":114235216310700,"published":true,"creationContext":{}}
-------PublishServiceCreateAsset
Content-Disposition: form-data; name="fileContent"; filename="contentToUpload"
Content-Type: application/octet-stream

<raw .rbxl bytes>
-------PublishServiceCreateAsset--
```

- The JSON part is compact and has no trailing newline beyond the multipart CRLF separator.
- The `published` flag in the `request` part is `true` for `version_type == "Published"` and `false` for
  `Saved`; the rest of the multipart request is identical (Studio Ctrl+S sent `"published":false`).
- Before a `Saved` upload the app sends `GET https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}`
  with the same cookie/headers to remember the current `revisionId` and `isPublished`. This distinguishes a
  byte-identical Save that returns the already-published revision from an unwanted publication of new
  content.
- Timeout: 300 s for the upload, 30 s for each poll. The `Content-Type` header is computed from the boundary;
  urllib adds `Content-Length`.
- Studio did not send an `Authorization` header on the `PATCH`; its captured `Cookie` + `X-CSRF-TOKEN`
  were sufficient. (The operation polling `GET` in Studio had an extra `Authorization` header, but direct
  replay with the cookie alone also succeeds.)

**Response and operation poll:**

```
HTTP 200
{"path":"operations/<uuid>","operationId":"<uuid>","done":false}
```

Then poll (2 s interval, up to 180 s in the app):

```
GET https://apis.roblox.com/assets/user-auth/v1/operations/{operationId}
Cookie: .ROBLOSECURITY=...
Roblox-Place-Id: {placeId}
Roblox-Universe-Id: {universeId}
Requester: Client
PlayerCount: 0
Cache-Control: no-cache
User-Agent: RobloxStudio/WinInet ...
```

While running: `{"path": ..., "operationId": ..., "done": false}` (sometimes with `metadata.childOperations`).
Final response observed for Publish (for Saved, see below):

```json
{"path":"operations/<uuid>","operationId":"<uuid>",
 "metadata":{"progress":1.0,"childOperations":["operations/<child-uuid>"],"nonBlockingErrors":[]},
 "done":true,
 "response":{"path":"assets/114235216310700","revisionId":"3",
             "revisionCreateTime":"2026-12-22T12:07:29.360Z","assetId":"114235216310700",
             "displayName":"...","assetType":"Place","creationContext":{"creator":{"userId":"..."}},
             "moderationResult":{"moderationState":"Approved"},"state":"Active","isPublished":true}}
```

- The app returns success only after `done: true` and a `response` with matching `assetId` and the requested
  publication state: `isPublished != false` for Published; for Saved, `isPublished != true` unless it is the
  same published `revisionId` that was current before the request (byte-identical no-op). Missing
  `operationId`, a non-JSON/error body, or an operation `error` is a failure. A publish with byte-identical
  content may return the current revision ID without adding a history entry (observed: revision stayed 4;
  a changed scene created revision 5).
- Save capture (`Ctrl+S` in real Studio, 2026-12-22): the same `PATCH` with `"published":false` returned
  `{"operationId":"...","done":false}`, and the following operation `GET` was already `done:true` with
  `response.revisionId:"6"` and `response.isPublished:false`. Unfiltered `history` showed version 6
  (`isPublished:false`, `publishStatus:0`), while `history?isPublished=true` still had version 5 as the latest
  published version. Replaying `version_type:"Saved"` through `/api/publish` without a key or `universe_id`
  created revision 7 with `isPublished:false`, `via:"cookie"`; the published version remained 5.
- Publishing that same content afterwards promoted revision 7 in place to `isPublished:true` (no new
  revision). Calling `Saved` with the same bytes immediately after returned revision 7 with
  `isPublished:true` again — no new version. The app now accepts this only when the pre-request `GET` showed
  the same published revision. The same shape was observed on a group-owned place after a Publish: Save of
  identical content returned the same published revision (`isPublished:true`), which the first strict check
  wrongly reported as HTTP 502. A Saved operation that returns `isPublished:true` on a *different* revision
  is still rejected with HTTP 502.
- Studio's extra preflight/cleanup calls around Publish (`GET .../place-version-history-api/v1/{place}/history`,
  `GET .../publish-status`, `GET .../canUserPublish`, `PUT .../packages-api/v1/places/{place}/packages` with
  `{"assetIds":[]}`) are not needed by the app: the direct `PATCH` + poll succeeded against the test place.
- **Old endpoint is dead:** `POST https://data.roblox.com/Data/Upload.ashx?assetid=...` returned
  `307 Temporary Redirect` to `https://www.roblox.com/request-error?code=404`, whose final HTTP 200 body
  `{"isValid":false,"data":null,"error":""}` used to fool the old fallback into reporting success. It is no
  longer used.
- Supports `Published` and `Saved`. Version notes are not sent; it remains an unofficial session API (Roblox asks tools to move to Open Cloud).

## 5. Credential endpoints

| Endpoint | Method | Behavior |
|---|---|---|
| `/api/roblox/auth-status` | GET | `{"ok": true, "loggedIn": bool}` — whether `roblox_auth.json` has a cookie. |
| `/api/roblox/cookie` | POST | Body `{cookie}`. **Localhost only** (`127.0.0.1`/`::1`). Accepts with or without `.ROBLOSECURITY=` prefix; requires length ≥ 100 and no spaces/semicolons/newlines. Writes `roblox_auth.json` (`0600`), then validates via `GET https://users.roblox.com/v1/users/authenticated`. Success: `{"ok": true, "name": ..., "userId": ...}`; failure restores the previous file and returns 400. The cookie is never returned. |
| `/api/roblox/logout` | POST | Deletes `roblox_auth.json`, `{"ok": true}`. |
| `/api/roblox/me` | GET | `GET https://users.roblox.com/v1/users/authenticated` with cookie; `{"ok": true, "loggedIn": true, "userId", "name", "displayName"}` or `loggedIn: false`. |
| `/api/roblox/api-key` | GET | `{"ok": true, "hasKey": true, "source": "env"|"ui", "last4": "…"}` or `hasKey: false`. Key itself is never returned; env `ROBLOX_API_KEY` wins. |
| `/api/roblox/api-key` | POST | Body `{api_key}` → writes `roblox_apikey.json`, `{"ok": true, "last4": "…"}` (no validation on save). |
| `/api/roblox/api-key` | DELETE | Deletes `roblox_apikey.json`, `{"ok": true}`. |
| `/api/roblox/api-key/validate` | POST | Body `{assetId?}` (digits extracted, default `1`) → `GET https://apis.roblox.com/asset-delivery-api/v1/assetId/{id}` with saved key. Returns `{"ok": true, "valid": true}` or `valid: false, reason: "unauthorized", status: 401|403`; non-auth HTTP errors (e.g. 404) still count as valid. |

Storage files (in `RSW_DATA_DIR` or the `app.py` folder):

- `roblox_auth.json` — `{"cookie": ".ROBLOSECURITY=..."}`
- `roblox_apikey.json` — `{"api_key": "..."}` (overridden by env `ROBLOX_API_KEY`)

## 6. Related place/experience endpoints

| Local endpoint | Upstream Roblox request |
|---|---|
| `POST /api/open/place` `{place_id, version?, universe_id?, name?}` | 1) cookie: `GET https://assetdelivery.roblox.com/v1/asset/?id={placeId}[&version={v}]` (follows redirect to CDN); 2) fallback: `GET https://apis.roblox.com/asset-delivery-api/v1/assetId/{id}[/version/{v}]` with `x-api-key` → `{location}` → `GET <location>`. Universe ID fallback: `GET https://apis.roblox.com/universes/v1/places/{placeId}/universe` → `{"universeId": ...}`. |
| `GET /api/roblox/experiences?archived=1` | Cookie only: `GET https://develop.roblox.com/v1/user/universes?isArchived=false&limit=50&sortOrder=Desc[&cursor=]` (up to 3 pages) plus groups: `GET https://groups.roblox.com/v2/users/{userId}/groups/roles`, then `GET https://develop.roblox.com/v1/groups/{groupId}/universes?isArchived=false&limit=50&sortOrder=Desc[&cursor=]` (up to 3 pages per group, up to 30 groups); icons via `GET https://thumbnails.roblox.com/v1/games/icons?universeIds=…&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false`. |
| `GET /api/roblox/experience/places?universeId=&rootPlaceId=` | `GET https://develop.roblox.com/v1/universes/{universeId}/places?limit=100&sortOrder=Asc`. |
| `GET /api/studio/games` | Local Studio config (`_studio_config`) or auto mode: group games of the signed-in account via `groups.roblox.com` + `develop.roblox.com/v1/groups/{id}/universes`; configured `groupId` uses `GET https://games.roblox.com/v2/groups/{groupId}/games?accessFilter=2&limit=50&sortOrder=Desc[&cursor=]`; icons via `thumbnails.roblox.com/v1/games/icons`. |
| `GET/PATCH /api/cloud/universe/{universeId}` | Key: `GET/PATCH https://apis.roblox.com/cloud/v2/universes/{id}`; PATCH body fields from `_OC_UNIVERSE_FIELDS` (`displayName`, `description`, `visibility`, `voiceChatEnabled`, `desktopEnabled`, `mobileEnabled`, `tabletEnabled`, `consoleEnabled`, `vrEnabled`, `privateServerPriceRobux`) with `?updateMask=...`. Cookie fallback: `GET/PATCH https://develop.roblox.com/v1/universes/{id}/configuration` (`name`, `description`, `playableDevices`: `Computer`/`Phone`/`Tablet`/`Console`), `POST https://develop.roblox.com/v1/universes/{id}/activate` (PUBLIC) or `/deactivate` (PRIVATE); unsupported fields are returned in `data.skipped`. |
| `POST /api/cloud/universe/{universeId}/restart` | `POST https://apis.roblox.com/cloud/v2/universes/{id}:restartServers` with `{}` (API key only). |
| `GET /api/roblox/thumb?u=…` | Image proxy for `*.rbxcdn.com` URLs (SSRF-restricted to that host). |

## 7. Native Studio publish endpoints (captured + exe strings)

These were extracted from `RobloxStudioBeta.exe` strings and listed in
[`web-endpoints.md`](web-endpoints.md). They prove an endpoint exists in that build; most still have no
captured method/body. The actual place publish (`PATCH assets/user-auth/v1/assets/{placeId}` + operation
poll) is verified in section 4; `publish-status`, `canUserPublish`, the history GET and the packages PUT
were also seen in the same capture.

**Publish / save check and universe metadata**

- `universes/v1/universes/create`, `universes/v1/places/{id}/create`, `universes/v1/places/{id}/universe`
- `universes/v1/places/{placeId}/publish-status` — response has `hasPublishedVersion` (Studio shows
  «Publish latest version» when true; on failure treats the place as not published)
- `v2/universes/canUserPublish` — response JSON `data` → `UniverseId`, `CanPublish`
- `universes/v1/user/universes/{universeId}/places`,
  `universes/v1/universes/{universeId}/places/{placeId}/remove-place`
- `/universes/configure`, `v1/universes/%s/configuration`, `v2/universes/%s/configuration`,
  `v1/universes/%s/activate`, `v1/universes/%s/deactivate`,
  `v1/universes/{universeId}/activation-eligibility`, `v1/universes/{universeId}/permissions`
- `/creator-queue-api/queue/v1/universes/{universeId}/publish`
- `/places/%s/update`, `places/%s/settings`, `/v1/places/%s`
- Legacy upload: `https://data.%1/Data/Upload.ashx?assetid=%2`, `/Data/NewAsset.ashx`
- Internal names: `PublishMediator::savePlace`, `PublishToRobloxWithNotesAction`,
  `SaveToRobloxWithNotesAction::saveVersionNotes`, `StudioPublishService`
- Nearby fragments (association to a specific endpoint unverified): query templates
  `universeId=%s&placeId=%s`, `placeId=%s`, `universeId={}&name={}`, `groupId={}`,
  `AssetTypeId=21&TargetPlaceId=%s[&groupId=%s]`;
  also `/studio-open-place/v1/openplace`, `/universes/removeplace`,
  `/engine-api/v1/proxy/assets[/{}]`,
  `/large-file-upload-service/get-upload-permission|complete-part-upload|complete-upload|abort-upload`,
  `/build/upload`

**Asset upload / versions**

- `/ide/publish/UploadExistingAsset`, `uploadnewasset`, `UploadNewImage`, `UploadNewMesh`,
  `UploadNewMeshPart`, `uploadnewanimation`, `UploadFromCloudEdit`
- **`PATCH assets/user-auth/v1/assets/{assetId}`** (multipart publish/save; verified, section 4) and its
  `GET assets/user-auth/v1/operations/{operationId}` poll
- `/assets/user-auth/v1/assets:batchPublish`, `auth/v1/assets`, `auth/v1/assets:batchPublish`,
  `auth/v1/assets/{assetId}/versions`, `.../versions/{versionId}:changeState`,
  `auth/v1/assets:multipartUpload`, `...:multipartUploadChunkComplete`, `...:multipartUploadComplete`
- `v1/assets/%lld/saved-versions`, `v1/assets/%lld/published-versions`,
  `v1/assets/%lld/latest-saved-version`, `v1/assets/latest-versions`, `v2/assets/{}/versions`
- `/publish/v1/Scripts`, `/publish/v1/Scripts/%lld`, `/data/upload/json`
- `asset-permissions-api/v1/assets/...` (`check-permissions`, `check-actions`,
  `permissions:batchRequestAccess`, `universes/{id}/permissions:copyInto`), `asset-quality-api/v1/...`

**Team Create / version history**

- `v1/universes/%lld/teamcreate`, `v1/universes/%lld/teamcreate/memberships`,
  `v1/places/%s/teamcreate/active_session/members`, `v1/universes/multiget/teamcreate?{}`,
  `v1/team-create`, `v1/teamtest/places/{:d}/runninggames`, `v2/teamtest/{:d}`, `v1/join-team-test`,
  `cloud/v1/team-create-execution-internal/{gameId}/queued|{executionId}|{executionId}/ack`
- `/universe-history/places/%lld/instances/%s/commits`,
  `/universe-history/places/%lld/asset-mappings`

**Other Studio endpoints in the exe strings**

- `content-aliases-api/v1/universes/create-alias|update-alias|delete-alias|{}/aliases`
- `cloud/v2/universes/{}/reviewable-content` (+ `:requestReview`, events `:lease`)
- `/studio-user-settings/v1/user/studiodata/%s`, `/studio-user-data-api/plugin-metadata/batch`
- `v2/client-version/{}`, `v2/client-version/{}/channel/{}`, `v2/ota-version/`
- `cloud/v2/universes/{}:generateText`,
  `cloud/v2/universes/{}/avatar-creation-tokens:batchGet`

## 8. Gaps and how to close them

- **Native Studio**: the ordinary place publish, save (`Ctrl+S`), and audience update are verified
  (sections 4 and 9). Still uncaptured: Team Create protocol, new-experience creation, publish-with-notes
  flow, package sync semantics, error response shapes, and the `large-file-upload-service` flow for large
  uploads.
- **Open Cloud responses**: the clone only reads the HTTP status and passes `text` through; parsing
  `versionNumber` (or the operation/error body) could give the UI a real published version number.
- **Client callers in the API dump**: [`docs/api-dump.md`](../api-dump.md) is generated by
  `python3 tools/dump_api.py`; it lists all 101 route decorators and detected request fields.

## 9. Real Studio publish and Creator Hub audience settings (verified 2026-12-22)

Real Studio (`0.751.0.7511598`, Windows build under Wine) published a new test experience through
File → Publish As → Create new experience (Team Create off, Data Sharing off). Studio created place
`114235216310700` and universe `10792693791`, logged `Publish succeeded for placeId 0`, and
`GET https://apis.roblox.com/universes/v1/places/114235216310700/publish-status` returned
`{"hasPublishedVersion":true}`. The new universe started with `privacyType:"Private"`, `audiences:[1]`.

**Captured publish traffic.** The `PATCH https://apis.roblox.com/assets/user-auth/v1/assets/114235216310700`
multipart request (boundary `-------PublishServiceCreateAsset`; `request` part
`{"assetType":"Place","assetId":114235216310700,"published":true,"creationContext":{}}`, `fileContent` part
`filename="contentToUpload"` with `Content-Type: application/octet-stream`; headers `Roblox-Place-Id`,
`Roblox-Universe-Id`, `Requester: Client`, `PlayerCount: 0`, `Cache-Control: no-cache`,
`User-Agent: RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)`) returned
`{"path":"operations/70736601-7370-418a-8168-90b23d17971a","operationId":"70736601-7370-418a-8168-90b23d17971a","done":false}`.
Two `GET https://apis.roblox.com/assets/user-auth/v1/operations/{id}` polls (~1.2 s apart) returned
`done:false`, then `done:true` with `metadata.childOperations` and `response.revisionId:"3"`,
`response.isPublished:true`. The exact body/headers and replay notes are in section 4. Surrounding Studio
calls were `GET /v2/universes/canUserPublish?universeIds=10792693791`,
`GET /place-version-history-api/v1/114235216310700/history?pageSize=1&isPublished=true`,
`GET /v1/universes/10792693791/configuration`, `GET /v1/universes/10792693791/activation-eligibility`,
and `PUT /packages-api/v1/places/114235216310700/packages` with `{"assetIds":[]}`. Replaying only the
`PATCH` + operation poll through `_cookie_publish_place` from `/api/publish` created revision 5 on the test
place (`publish-status` still `hasPublishedVersion:true`), and `GET /v1/universes/10792693791/configuration`
still showed `privacyType:"Public"`, `isFriendsOnly:true`, `audiences:[1,3]`.

**Captured save traffic.** Pressing Ctrl+S in the same real Studio session sent
`PUT https://apis.roblox.com/packages-api/v1/places/114235216310700/packages` (`{"assetIds":[]}`) and then
the same `PATCH https://apis.roblox.com/assets/user-auth/v1/assets/114235216310700` multipart request with
`"published":false` instead of `true`. The `PATCH` returned an operation ID (`done:false`); the next
`GET .../operations/{id}` returned `done:true` directly with `response.revisionId:"6"` and
`response.isPublished:false`. `GET .../history?pageSize=2&isPublished=true` still listed version 5 as the
latest published version, while unfiltered `history` listed version 6 with `isPublished:false`. Replaying
`POST /api/publish {"place_id":"114235216310700","version_type":"Saved"}` with only the saved cookie (no
API key, no `universe_id`) returned `ok:true`, `via:"cookie"`, `status:200`, `revisionId:"7"`,
`isPublished:false`; the published history was unchanged (latest version 5).

Studio's embedded WebView2 fails to start in this Wine setup (`CreateCoreWebView2EnvironmentWithOptions`),
so audience changes were done in Creator Hub (`/dashboard/creations/experiences/{universeId}/manage-audience`).
Creator Hub's Manage access dialog maps its choices to the `audiences` field of the universe configuration
(`GET https://develop.roblox.com/v1/universes/{universeId}/configuration`; Creator Hub sends
`PATCH https://develop.roblox.com/v2/universes/{universeId}/configuration` with the browser session and CSRF
token, then `POST https://develop.roblox.com/v1/universes/{universeId}/activate` unless the audience is
Playtest-only):

| Dialog selection | `audiences` | Observed config |
|---|---|---|
| Playtest, unrestricted off | `[1]` (Editors) | `privacyType:"Private"` |
| Playtest, unrestricted on | `[1,2]` (Editors, PlayTesters) | — |
| Public + "Limit to: Playtesters and friends" | `[1,3]` (Editors, Friends) | `isFriendsOnly:true`, `audience-reach:"Ages16PlusAndTrustedFriends"` |
| Public, no limit | `[1,4]` (Editors, Public) | — |

Audience enum: `Editors=1`, `PlayTesters=2`, `Friends=3`, `Public=4`. While the new experience was both
private and unrated, Creator Hub hid Manage access and direct configuration PATCH/activate attempts returned
403. Filling Game details and completing the Content rating questionnaires (`/content-rating`, Minimal rating)
made `contentMaturity.isUnrated:false`, exposed Manage access, and the Public + friends restriction above
saved successfully. Direct Python replays of the PATCH were not verified after that point; the UI flow was.
