# API surface seen in the Studio install

What the Lua sources in the install (7 475 `.lua`/`.luau` files, ~40 MB: CoreScripts, PlayerModule, LuaPackages) call. Counts are textual occurrences found by regex, so they show **what real Roblox code relies on**, not a complete API.

## No API dump in the install

There is no `API-Dump.json` or similar. The only class/member data is `ReflectionMetadata.xml` (428 classes, 1 236 member entries, UI metadata only, see [README.md](README.md)). The complete class list lives inside `RobloxStudioBeta.exe`; only its strings were scanned, and only for web endpoints. The 16 `content/api_docs/*.json` files already in the repo are Luau-library docs, not an engine dump.

## Engine services used by CoreScripts (96 distinct)

Method/property columns only cover usages through a `local X = game:GetService("X")` variable; top entries by count.

| Service | Mentions | Most used members |
|---|---:|---|
| Players | 353 | GetPlayers(), GetPropertyChangedSignal(), GetPlayerByUserId(), ReportAbuse(), CreateHumanoidModelFromDescriptionAsync(), GetPlayerFromCharacter(), LocalPlayer, PlayerAdded, PlayerRemoving, ChildAdded, BubbleChat |
| GuiService | 222 | GetPropertyChangedSignal(), SetMenuIsOpen(), GetGuiInset(), RemoveSelectionGroup(), Select(), AddSelectionParent(), SelectedCoreObject, SelectedObject, MenuOpened, CoreGuiNavigationEnabled, MenuIsOpen |
| RunService | 189 | IsStudio(), BindToRenderStep(), UnbindFromRenderStep(), SetRobloxGuiFocused(), IsServer(), GetRobloxVersion(), RenderStepped, Heartbeat, Stepped, ClientGitHash, PreAnimation |
| UserInputService | 176 | GetLastInputType(), GetPropertyChangedSignal(), GetPlatform(), IsKeyDown(), GetStringForKeyCode(), GetImageForKeyCode(), PreferredInput, TouchEnabled, InputBegan, InputChanged, InputEnded |
| HttpService | 124 | JSONEncode(), JSONDecode(), GenerateGUID(), RequestInternal(), UrlEncode(), GetUserAgent(), JSONDecode |
| ContextActionService | 89 | BindCoreAction(), UnbindCoreAction(), UnbindAction(), BindActionAtPriority(), BindAction(), UnbindActivate(), BoundActionAdded, BoundActionRemoved, BoundActionChanged, GetActionButtonEvent |
| RbxAnalyticsService | 76 | ReportCounter(), SendEventDeferred(), TrackEvent(), GetPlaySessionId(), SetRBXEventStream(), GetSessionId() |
| VRService | 74 | GetUserCFrame(), GetPropertyChangedSignal(), GetUserCFrameEnabled(), RecenterUserHeadCFrame(), SetTouchpadMode(), VREnabled, AvatarGestures, Changed, UserCFrameChanged, UserCFrameEnabled |
| Chat | 58 | WaitForChild(), FindFirstChild(), CanUserChatAsync(), InvokeChatCallback(), GetPropertyChangedSignal(), CanUsersChatAsync(), Response, BubbleChatEnabled, IsAutoMigrated, ClientChatModules, Chatted |
| LocalizationService | 57 | GetPropertyChangedSignal(), SetRobloxLocaleId(), GetTranslatorForPlayer(), GetIsLoadingInternalTranslations(), IsLoadingInternalTranslationsSettingChanged(), RobloxLocaleId, AutoTranslateWillRun |
| UGCValidationService | 56 | GetEditableMeshVerts(), GetEditableImageSize(), GetEditableMeshTriCount(), CreateEditableMeshFromBinaryStringRobloxOnly(), CreateEditableImageFromBinaryStringRobloxOnly(), ValidateEditableMeshUVValuesInReference() |
| StarterGui | 52 | GetCoreGuiEnabled(), RegisterSetCore(), SetCoreGuiEnabled(), RegisterGetCore(), GetCore(), SetCore(), CoreGuiChangedSignal |
| UserGameSettings | 52 | - |
| TextService | 41 | GetTextSize(), GetTextBoundsAsync(), FilterAndTranslateStringAsync(), FilterStringAsync(), GetFontMemoryData(), GetTextBoundsAsync |
| RobloxReplicatedStorage | 37 | WaitForChild(), FindFirstChild(), GetChildren() |
| HttpRbxApiService | 33 | GetAsyncFullUrl(), PostAsyncFullUrl(), GetAsync(), GetAsyncFullUrl |
| ContentProvider | 33 | PreloadAsync(), lower(), GetAssetFetchStatus(), GetAssetFetchStatusChangedSignal(), BaseUrl |
| AvatarEditorService | 28 | BustAvatarFetchCache(), SignalSaveAvatarPermissionDenied(), SignalCreateOutfitPermissionDenied(), GetBatchItemDetailsAsync(), SignalUpdateOutfitFailed(), SignalUpdateOutfitPermissionDenied(), OpenPromptSaveAvatar, OpenAllowInventoryReadAccess, OpenPromptCreateOufit, OpenPromptSetFavorite, OpenPromptDeleteOutfit |
| TweenService | 24 | Create(), GetValue() |
| StarterPlayer | 22 | FindFirstChild(), FindFirstChildOfClass(), WaitForChild(), GetPropertyChangedSignal(), UserEmotesEnabled, PlayerModule, PlayerModuleStatus, Source, AvatarJointUpgrade |
| AppStorageService | 22 | SetItem(), GetItem(), Flush() |
| Workspace | 18 | Raycast(), FindPartOnRayWithIgnoreList(), GetPropertyChangedSignal(), GetServerTimeNow(), Packages, CurrentCamera |
| TextChatService | 18 | FindFirstChild(), FindFirstChildOfClass(), CanUsersDirectChatAsync(), OnUserChatSettingUpdateAsync(), setModerationModeEnabled(), GetDescendants(), ChatVersion, ChatTranslationEnabled, ChatTranslationToggleEnabled, MessageReceived, CreateDefaultTextChannels |
| ReplicatedStorage | 16 | WaitForChild(), FindFirstChild(), PreviewLoadAsset |
| TelemetryService | 15 | LogCounter(), LogStat(), LogEvent() |
| CollectionService | 14 | GetTags(), RemoveTag(), HasTag(), GetTagged(), GetInstanceAddedSignal(), GetInstanceRemovedSignal() |
| VoiceChatService | 13 | IsVoiceEnabledForUserIdAsync(), GetPropertyChangedSignal(), leaveVoice(), UseNewAudioApi, EnableDefaultVoice, UseAudioApi, DefaultDistanceAttenuation |
| ScriptContext | 12 | AddCoreScriptLocal(), ErrorDetailed |
| AssetService | 12 | CreateMeshPartAsync(), CreateEditableImage(), GetAudioMetadataAsync(), GetGamePlacesAsync(), CreateEditableImageAsync(), DeserializeInstance(), OpenPublishResultModal |
| SoundService | 11 | GetInputDevices(), GetOutputDevices(), FindFirstChildWhichIsA(), GetAudioInstances(), SetOutputDevice(), BeginRecording(), DefaultListenerLocation, DeviceListChanged, AudioInstanceAdded, CharacterSoundsUseNewApi, AudioDeviceInputAdded |
| VideoCaptureService | 10 | GetCameraDevices(), DevicesChanged, Active, Started, Stopped |
| MarketplaceService | 9 | GetProductInfoAsync(), SignalServerLuaDialogClosed(), promptPurchaseOnProductInfoReceived(), PromptBulkPurchase(), PromptCollectiblesPurchase(), PromptBundlePurchase(), PromptPurchaseFinished, PromptBundlePurchaseFinished, OpenShopRequested, ClientLuaDialogRequested |
| EventIngestService | 9 | sendEventDeferred() |
| FaceAnimatorService | 9 | GetPropertyChangedSignal(), IsStarted(), Init(), VideoAnimationEnabled, AudioAnimationEnabled, FlipHeadOrientation, TrackerError, TrackerPrompt |
| Lighting | 8 | FindFirstChild(), GetChildren(), ChildAdded, ClockTime, Brightness, Ambient, ColorShift_Bottom |
| ExperienceStateCaptureService | 8 | ToggleCaptureMode(), CanEnterCaptureMode(), ResetHighlight(), GetPropertyChangedSignal(), ItemSelectedInCaptureMode, IsInBackground |
| TeleportService | 8 | TeleportAsync(), GetThirdPartyTeleportInfo(), TeleportReconnect(), UnblockAsync(), TeleportTrustedBackForth(), Teleport(), TeleportInitFailed, MenuTeleportAttempt |
| InsertService | 8 | LoadLocalAsset(), LoadAsset() |
| AvatarChatService | 8 | IsEnabled(), deviceMeetsRequirementsForFeature(), GetPropertyChangedSignal(), GetClientFeaturesAsync, ClientFeatures, GetServerFeaturesAsync, ClientFeaturesInitialized |
| GamepadService | 8 | GetPropertyChangedSignal(), DisableGamepadCursor(), GamepadCursorEnabled |

Other services (fewer mentions): Stats, PathfindingService, SafetyService, IXPService, NotificationService, ScriptProfilerService, Debris, PolicyService, LogService, SessionService, StudioService, OpenCloudService, PlatformFriendsService, ProximityPromptService, ExperienceAuthService, SocialService, AudioFocusService, MessageBusService, ServerScriptService, AdService, MemStorageService, VirtualInputManager, CaptureService, AvatarCreationService, AnimationClipProvider, HapticService, PlayerViewService, AssetQualityService, RtMessagingService, ServerStorage, AppUpdateService, HeapProfilerService, MeshContentProvider, KeyframeSequenceProvider, MicroProfilerService, RequestOrchestratorService, NetworkServer, FriendService, PlatformService, FriendsCallingService, ExperienceService, BadgeService, PointsService, GroupService, GameSettings, PublishService, SerializationService, CoreScriptSyncService, ChangeHistoryService, Selection, MessagingService, DataStoreService, ProcessService, VideoService.

## Classes created with `Instance.new` (93)

Frame (194), BindableEvent (188), Folder (87), ImageLabel (63), ScreenGui (50), Model (40), TextLabel (40), Part (31), RemoteEvent (30), HumanoidDescription (28), ImageButton (23), UICorner (21), TextButton (15), UIPadding (11), UIListLayout (11), ImageHandleAdornment (10), BillboardGui (10), MeshPart (10), InputBinding (9), StringValue (8), Camera (8), UITextSizeConstraint (7), GetTextBoundsParams (6), UIAspectRatioConstraint (6), Wire (5), Animation (5), ColorCorrectionEffect (5), Attachment (5), BoolValue (5), KeyframeSequence (5), Sound (4), SurfaceGui (4), BindableFunction (4), ModuleScript (4), NumberValue (4), Pose (4), AudioEmitter (3), AudioPlayer (3), InputAction (3), UISizeConstraint (3), UIStroke (3), InputContext (3), AlignOrientation (3), RemoteFunction (3), TeleportOptions (3), AudioDeviceInput (3), ScrollingFrame (3), LocalizationTable (3), ExperienceInviteOptions (3), Humanoid (3), ...

Includes non-GUI classes such as `HumanoidDescription`, `KeyframeSequence`/`Keyframe`/`Pose`, `Wire`, `AudioEmitter`/`AudioPlayer`/`AudioListener`/`AudioDeviceInput`, `InputAction`/`InputBinding`/`InputContext`, `AlignOrientation`.

## Web endpoints

Roblox web URLs are built at runtime from a base-URL helper (`api.%s`, `apis.%s`, `auth.%s`, `avatar.%s`, `catalog.%s`, `develop.%s`, `accountsettings.%s`, `chat.%s`, `itemconfiguration.%s` ...), so full URLs are rarely literal. Literal paths found (host not always visible):

- `/feedback-api/v1/feedback/create-localization` (apis.roblox.com)
- `/v1/settings` (voice.roblox.com)
- `/assets/rcc/v1/assets/{assetId}` (apis.roblox.com)
- `v1/favorites/users/`
- `v1/user-localization-settings/universe/%d`
- `v1/locales`
- `v1/places/%d/universe`
- `v1/canPublish, v1/rcc/canPublish`
- `v1/moderation/informed-of-ban`
- `v1/catalog/items/details`
- `v2/assets/:assetId/details`
- `v3/outfits/%s/details`
- `v2/abuse-report`
- `v1/users/{userId}/friends/count, v1/users/{targetUserId}/friends/request-friendship`
- `v1/purchase-warnings`
- `v2/%s:generateText, :translateText, :generateSpeech, :generateThumbnail (Open Cloud style)`

Most URLs in the sources are documentation links (github.com, reactjs.org, developer.mozilla.org), not APIs. Publishing is native code: see [web-endpoints.md](web-endpoints.md) for endpoints found in the executable.

## Not checked

- Which of these members the emulator already implements. The service list near line 1375 of `script.js` is only the editor autocomplete list, not the runtime; a real coverage check needs a run against the emulator.
- Datatypes and Enums used by the scripts.
- Contents of the `.rbxm`/`.rbxp` bundles and the executable.
