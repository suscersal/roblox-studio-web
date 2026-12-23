# Server (web) endpoints seen in the Studio install

Extracted from the Lua sources (CoreScripts, LuaPackages) by regex: pairs of a base-URL constant and a path
literal. HTTP verbs, request bodies and auth were **not** extracted, so this is an endpoint index, not a spec.

**Verified repository calls** (Roblox web/Open Cloud, GitHub, assistant, CDNs, DoH, Android/CI) with structured
request/response fields, auth, callers and fallbacks are in the generated catalogue
[`../roblox-api.md`](../roblox-api.md) / [`../roblox-api.json`](../roblox-api.json). Native Studio executable
strings are kept in a separate section there and are not presented as calls made by this app.

**Publishing is not in the Lua sources**: Studio does it from native code. Its endpoints are listed in the section
"Native Studio (strings from `RobloxStudioBeta.exe`)" below. `CoreScripts/Modules/PublishAssetPrompt` only handles
in-experience avatar/UGC prompts (`AssetService:PromptPublishAvatarAsync`, `PromptCreatePlatformContentAsync`).

## Base URLs (`CoreScripts/Modules/InGameMenu/Network/Url.lua`)

All are `https://<prefix>.<domain>` where `<domain>` comes from `ContentProvider.BaseUrl` (normally `roblox.com`):

`api`, `apis`, `apis.rcs`, `auth`, `accountsettings`, `avatar`, `catalog`, `chat` (+`v2`), `create` (Creator Hub),
`friends` (+`v1`), `assetgame`, `games`, `notifications`, `presence` (+`v1`), `realtime`, `web`, `www`, `ads`,
`followings`, `economy`, `thumbnails`, `premiumfeatures`, `locale`, `badges`, `metrics` (+`v1`), `discussions`,
`gameinternationalization`; other modules also use `develop`, `voice`, `itemconfiguration`.

## Endpoints by host

**apis** (path starts with the service name)
- `abuse-reporting/v2/abuse-report`
- `challenge/v1/continue`, `rocaptcha-service/v1/challenge/`
- `feedback-api/v1/feedback/create-localization`
- `look-api/v1/looks/purchase-details`
- `marketplace-sales/v1/item/%s/resellable-instances?...`
- `referral-reward-metadata/v1/get-reward-metadata?...`
- `universes/v1/places/%d/universe` (place id -> universe id)
- `user-profile-api/v1/user/profiles/settings`, `.../profiles/rcc/settings?userId=...`
- `screen-time-api/v1/messages/mark-read`
- `packages-api/v1/canPublish`, `packages-api/v1/rcc/canPublish`
- `user/.../notifications`, `inventory-items`: see Open Cloud below

**api**: `assets/rcc/v1/assets/%s` (asset creation details, RCC variant)

**catalog**: `v1/catalog/items/details`, `v1/assets/`, `v1/favorites/assets/`, `v1/favorites/bundles/`, `v1/favorites/users/`

**games**: `v1/games?universeIds=...`, `v1/games/multiget-playability-status?universeIds=...`,
`v1/games/multiget-place-details?...`, `v1/games/%d/icon`

**avatar**: `v3/outfits/%s/details`, `v2/avatar/experience/get-experience-avatar-support`

**economy**: `v1/products/`; also `?productId=%d` / `?mobileProductId=%s` patterns (EconomyUrlPatterns)

**develop**: `v1/assets/%s/saved-versions`

**itemconfiguration**: `v1/creations/get-asset-details`

**gameinternationalization**: `v1/source-language/games/%d`, `v1/supported-languages/games/%d/in-experience-language-selection`,
`v1/user-localization-settings/universe/%d`

**locale**: `v1/locales?displayValueLocale=%s`

**chat** (deprecated modules): `send-message`, `send-game-link-message`, `start-one-to-one-conversation`

**voice**: `v1/settings`

**roles**: `v1/users/authenticated/roles`; **create**: `dashboard/creations/experiences/%s/safety/collaborators`

**thumbnails**: `v1/users/avatar-bust?userIds=...&size=...&format=Png&isCircular=false`

Friends endpoints appear as `v1/users/{userId}/friends/count`, `v1/users/{targetUserId}/friends/request-friendship`,
`v1/my/friends/validate-nickname` (host not resolved).

## Open Cloud as used in-experience (`ServerCoreScripts/OpenCloud/OpenCloudClientLibraryCoreScript.lua`)

URL pattern `<apis>/cloud/v2/<resource path>`; the Lua wrapper exposes:

| Operation | URL |
|---|---|
| GetUniverse / GetPlace / GetGroup / GetOperation | `cloud/v2/{path}` |
| ListInventoryItems | `cloud/v2/{parent}/inventory-items` (also `users/{id}/inventory-items`) |
| ListGroupMemberships | `cloud/v2/{parent}/memberships` |
| User notifications | `cloud/v2/users/{id}/notifications` |
| TranslateText / GenerateText / GenerateSpeech / GenerateThumbnail | `cloud/v2/{path}:translateText` / `:generateText` / `:generateSpeech` / `:generateThumbnail` |

Requests are built from `OpenCloudService` request tables (`path`, `parent`, headers) and sent through `HttpService`;
the wrapper validates arguments and returns JSON error bodies for invalid ones.

## Native Studio (strings from `RobloxStudioBeta.exe`)

Plain-text strings found in the executable (ASCII and UTF-16). They prove an endpoint **exists in this build**, not
how it is called: no HTTP verb, body, auth or host (some are relative to a service host such as `apis`/`develop`/`data`).
Legacy or dead code paths may be included. Treat as leads to verify with a network capture.

**Publish / save a place**
- `https://data.%1/Data/Upload.ashx?assetid=%2`, `/Data/NewAsset.ashx` (legacy place/asset upload; network
  capture on 2026-12-22 showed `Upload.ashx` now 307-redirects to `www.roblox.com/request-error?code=404`)
- `PATCH assets/user-auth/v1/assets/{assetId}` + `GET assets/user-auth/v1/operations/{id}` (verified
  Studio session publish and save; see [publishing-api.md](publishing-api.md) section 4)
- `universes/v1/universes/create`, `universes/v1/places/{id}/create`, `universes/v1/places/{id}/universe`,
  `universes/v1/places/{placeId}/publish-status`, `universes/v1/user/universes/{universeId}/places`,
  `universes/v1/universes/{universeId}/places/{placeId}/remove-place`
- `/universes/configure`, `/v1/universes/%s/configuration`, `/v2/universes/%s/configuration`, `/v1/universes/%s/activate`, `/v1/universes/%s/deactivate`,
  `/v1/universes/{universeId}/activation-eligibility`, `/v2/universes/canUserPublish`, `/v1/universes/{universeId}/permissions`
- `/creator-queue-api/queue/v1/universes/{universeId}/publish`
- `/places/%s/update`, `places/%s/settings`, `/v1/places/%s`
- `https://create.roblox.com/settings/eligibility/public-publish` (publish eligibility page)
- Internal names: `PublishMediator::savePlace`, `PublishToRobloxWithNotesAction`, `SaveToRobloxWithNotesAction::saveVersionNotes`, `StudioPublishService`

### Request/response fragments next to those strings (unverified)

Strings stored right beside the endpoint table in the exe. Which fragment belongs to which endpoint is **not** known;
they only hint at field names.

- Query templates: `universeId=%s&placeId=%s`, `placeId=%s`, `universeId={}&name={}`, `universeId={}&name={}&type={}&targetId={}`,
  `universeId={}&oldName={}&name={}&type=1&targetId={}`, `groupId={}`, `AssetTypeId=21&TargetPlaceId=%s[&groupId=%s]`, `sortOrder={}&limit={}`, `&cursor={}`, `pageToken={}`.
- `GET /v2/universes/canUserPublish` response is read as JSON: `data` -> `UniverseId`, `CanPublish`.
- `/universes/v1/places/{placeId}/publish-status` response: `hasPublishedVersion` (Studio shows "Publish latest version" when true; on request failure it treats the place as not published).
- Also nearby: `/studio-open-place/v1/openplace`, `/universes/removeplace`, `/engine-api/v1/proxy/assets[/{}]`,
  `/large-file-upload-service/get-upload-permission|complete-part-upload|complete-upload|abort-upload`, `/build/upload`.
- Dynamic analysis (a real capture of Studio publishing) was not possible in this environment: Studio is a Windows binary and there was no account or network access to Roblox.

**Asset upload / versions**
- `/ide/publish/UploadExistingAsset`, `uploadnewasset`, `UploadNewImage`, `UploadNewMesh`, `UploadNewMeshPart`, `uploadnewanimation`, `UploadFromCloudEdit`
- `/assets/user-auth/v1/assets:batchPublish`, `auth/v1/assets`, `auth/v1/assets:batchPublish`, `auth/v1/assets/{assetId}/versions`,
  `.../versions/{versionId}:changeState`, `auth/v1/assets:multipartUpload`, `...:multipartUploadChunkComplete`, `...:multipartUploadComplete`
- `/v1/assets/%lld/saved-versions`, `/v1/assets/%lld/published-versions`, `/v1/assets/%lld/latest-saved-version`, `/v1/assets/latest-versions`, `/v2/assets/{}/versions`
- `/publish/v1/Scripts`, `/publish/v1/Scripts/%lld` (script publishing), `/data/upload/json`
- `asset-permissions-api/v1/assets/...` (`check-permissions`, `check-actions`, `permissions:batchRequestAccess`, `universes/{id}/permissions:copyInto`), `asset-quality-api/v1/...`

**Team Create**
- `/v1/universes/%lld/teamcreate`, `/v1/universes/%lld/teamcreate/memberships`, `/v1/places/%s/teamcreate/active_session/members`,
  `/v1/universes/multiget/teamcreate?{}`, `/v1/team-create`, `/v1/teamtest/places/{:d}/runninggames`, `/v2/teamtest/{:d}`, `/v1/join-team-test`,
  `cloud/v1/team-create-execution-internal/{gameId}/queued|{executionId}|{executionId}/ack`
- Version history: `/universe-history/places/%lld/instances/%s/commits`, `/universe-history/places/%lld/asset-mappings`

**Other**
- Content aliases: `content-aliases-api/v1/universes/create-alias|update-alias|delete-alias|{}/aliases`
- Reviewable content: `cloud/v2/universes/{}/reviewable-content` (+ `:requestReview`, events `:lease`)
- Studio user data: `/studio-user-settings/v1/user/studiodata/%s`, `/studio-user-data-api/plugin-metadata/batch`
- Client version / OTA: `/v2/client-version/{}`, `/v2/client-version/{}/channel/{}`, `/v2/ota-version/`
- `cloud/v2/universes/{}:generateText`, `cloud/v2/universes/{}/avatar-creation-tokens:batchGet`

## Studio Assistant plugin (captured 2026-12-23)

The built-in Assistant plugin (`BuiltInStandalonePlugins/.../Assistant.rbxm`) calls internal Studio endpoints
under `https://apis.roblox.com/studio-assistant` with the Studio `.ROBLOSECURITY` session and `X-CSRF-TOKEN`,
`Roblox-Place-Id`, `Roblox-Universe-Id` headers:

- `POST //studio-assistant/v1/conversation` — sends the turn (`conversation: {system, tools[42], llm_config,
  messages}`) and returns `200` with an empty body. The answer is streamed as `AssistantPlugin` notifications
  (`message_start`, `content_start`, `content_delta`, `content_end`, `message_delta`, `message_stop`) over the
  existing `realtime-signalr.roblox.com/userhub` SignalR WebSocket, correlated by `requestId`/`sequenceNumber`.
- `POST /studio-assistant/v1/threads?placeId=…` and `POST /studio-assistant/v1/threads/{threadId}` — save
  thread summaries and messages/contents (`mcpContent` JSON strings, `mcpVersion: "2025-11-25"`).
- `GET /studio-assistant/v1/skills/assets?limit=100` — verified; returns `{"assets":[],"cursor":null}`.

Plugin strings also show OpenAPI variants (`/v1/conversation:sse`, `/v1/subagent-conversation[:sse]`,
`/v1/system-prompt`, storage client for threads/skills assets) that were not triggered in this run.
Full captured schemas, the 42 `studio_*` tools and tool-call flow are in
[assistant-api.md](assistant-api.md).

## Not covered

- HTTP methods, payloads, auth headers and hosts of the native endpoints: needs a network capture of Studio publishing a place.
- Web URLs built dynamically through more than one helper.
- Assistant `:sse`/subagent paths, skills mutations, image attachments and error events (not captured; see [assistant-api.md](assistant-api.md#5-capture-notes-and-open-questions)).
