#!/usr/bin/env python3
"""Generate the external-API catalog of roblox-studio-web.

The catalog is curated from the upstream HTTP calls actually made by the
repository (app.py, rbxl_parser.py, roblox_avatar_download.py, frontend JS,
Android sources, maintenance scripts and CI).  It writes both a readable
Markdown page and a machine-readable JSON copy.

Native Studio executable strings are kept in a separate section and are not
mixed with the calls the repository itself makes.

Usage:
    python3 tools/dump_roblox_api.py
    python3 tools/dump_roblox_api.py --md docs/roblox-api.md --json docs/roblox-api.json

Standard library only, like the rest of the project.
"""

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------------------
# Schema helpers
# ---------------------------------------------------------------------------


def F(typ, req=False, **kw):
    d = {'type': typ, 'required': bool(req)}
    for k, v in kw.items():
        if v is not None:
            d[k] = v
    return d


def S(req=False, **kw):
    return F('string', req, **kw)


def I(req=False, **kw):
    return F('integer', req, **kw)


def N(req=False, **kw):
    return F('number', req, **kw)


def B(req=False, **kw):
    return F('boolean', req, **kw)


def U(req=False, **kw):
    return F('any', req, **kw)


def _norm_schema(v):
    if isinstance(v, str):
        return F(v)
    if isinstance(v, dict) and 'type' in v:
        return v
    raise TypeError(f'bad schema: {v!r}')


def O(fields, req=False, **kw):
    return F('object', req, fields={k: _norm_schema(v) for k, v in fields.items()}, **kw)


def A(items, req=False, **kw):
    return F('array', req, items=_norm_schema(items), **kw)


def auth_none(note=None):
    return {'type': 'none', **({'note': note} if note else {})}


def auth_cookie(required=True, note=None):
    d = {'type': 'cookie', 'header': 'Cookie', 'cookie': '.ROBLOSECURITY', 'required': required}
    if note:
        d['note'] = note
    return d


def auth_key(required=True, note=None):
    d = {'type': 'api-key', 'header': 'x-api-key', 'required': required}
    if note:
        d['note'] = note
    return d


def auth_bearer(required=True, note=None):
    d = {'type': 'bearer', 'header': 'Authorization', 'scheme': 'Bearer', 'required': required}
    if note:
        d['note'] = note
    return d


def auth_header(header, required=True, note=None):
    d = {'type': 'header', 'header': header, 'required': required}
    if note:
        d['note'] = note
    return d


def auth_any(ways, note=None):
    d = {'type': 'any', 'ways': list(ways)}
    if note:
        d['note'] = note
    return d


def ep(
    eid,
    name,
    method,
    url,
    auth,
    callers,
    *,
    headers=None,
    query=None,
    body=None,
    body_kind='none',
    body_note=None,
    multipart=None,
    response=None,
    content_type=None,
    response_note=None,
    used=None,
    fallbacks=None,
    timeout=None,
    statuses=None,
    notes=None,
):
    return {
        'id': eid,
        'name': name,
        'method': method,
        'url': url,
        'auth': auth,
        'request': {
            'headers': {k: _norm_schema(v) for k, v in (headers or {}).items()},
            'query': {k: _norm_schema(v) for k, v in (query or {}).items()},
            'body_kind': body_kind,
            'body_fields': {k: _norm_schema(v) for k, v in (body or {}).items()},
            'body_note': body_note,
            'multipart': multipart,
        },
        'response': _norm_schema(response) if response is not None else None,
        'response_content_type': content_type,
        'response_note': response_note,
        'used_response_fields': list(used or []),
        'callers': list(callers),
        'fallbacks': list(fallbacks or []),
        'timeout_seconds': timeout,
        'statuses': list(statuses or []),
        'notes': list(notes or []),
    }


def group(gid, name, summary, endpoints):
    return {'id': gid, 'name': name, 'summary': summary, 'endpoints': endpoints}


GROUPS = []

# ---------------------------------------------------------------------------
# Metadata
# ---------------------------------------------------------------------------

BASE_URL = 'http://127.0.0.1:47182'

CREDENTIALS = [
    {
        'id': 'roblox-cookie',
        'name': '.ROBLOSECURITY session cookie',
        'stored_in': [
            'roblox_auth.json in RSW_DATA_DIR or next to app.py',
            'Android: saved by RobloxLoginActivity / MainActivity',
        ],
        'format': {'cookie': '.ROBLOSECURITY=<value>'},
        'http_header': 'Cookie: .ROBLOSECURITY=<value>',
        'used_for': [
            'cookie AssetDelivery (places/assets)',
            'signed-in Roblox web APIs (users, groups, develop, thumbnails)',
            'Studio-session publish/save PATCH and operation poll',
            'cookie fallback for Open Cloud universes and Toolbox',
            'Material Generator fallback (/api/material/*, asset-generation scopes)',
            'Studio Assistant chat via /api/assistant/chat (conversation POST + userhub SignalR stream)',
            'CSRF token retrieval via auth.roblox.com/v2/logout',
        ],
        'never': 'Returned to the browser or written to logs.',
    },
    {
        'id': 'roblox-api-key',
        'name': 'Open Cloud API key',
        'stored_in': [
            'ROBLOX_API_KEY environment variable (wins)',
            'roblox_apikey.json in RSW_DATA_DIR or next to app.py',
        ],
        'format': {'api_key': '<secret>'},
        'http_header': 'x-api-key: <secret>',
        'used_for': [
            'universes/v1 publish versions',
            'asset-delivery-api AssetDelivery metadata',
            'cloud/v2 universes GET/PATCH and :restartServers',
            'toolbox-service Creator Store search/details',
            'Material Generator (/api/material/*, asset-generation scopes)',
        ],
        'never': 'Returned to the browser; GET /api/roblox/api-key returns only hasKey and last4.',
    },
    {
        'id': 'github-token',
        'name': 'GitHub token (collab Git via API, release cleanup)',
        'stored_in': [
            'collab-git config in RSW_DATA_DIR (per-room token)',
            'GITHUB_TOKEN / GH_TOKEN for .github/scripts/cleanup-releases.py',
        ],
        'format': 'personal access token or fine-grained token',
        'http_header': 'Authorization: Bearer <token>',
        'used_for': ['JSON collab repository Contents API', 'cleanup-releases.py listing/deleting releases and tags'],
        'never': 'Returned to the browser; status masks the remote token/address.',
    },
    {
        'id': 'assistant-key',
        'name': 'OpenAI-compatible provider API key',
        'stored_in': ['RSW_ASSISTANT_CONFIG or ~/.rsw_assistant.json'],
        'format': {'base_url': 'https://...', 'api_key': '<secret>', 'model': '<id>'},
        'http_header': 'Authorization: Bearer <secret> (only if set)',
        'used_for': ['assistant /models list', 'assistant /chat/completions streaming'],
        'never': 'Returned by /api/assistant/config (only has_key boolean).',
    },
]

# ---------------------------------------------------------------------------
# Group 1 — Publishing & place versions
# ---------------------------------------------------------------------------

PLACE_ASSET_RESPONSE = O(
    {
        'path': S(note='e.g. assets/{placeId}'),
        'revisionId': S(note='version/revision identifier, read as string'),
        'revisionCreateTime': S(note='ISO timestamp, observed'),
        'assetId': S(note='place id; sometimes numeric in JSON, compared as string'),
        'displayName': S(),
        'assetType': S(note='Place'),
        'creationContext': O({'creator': O({'userId': S()})}),
        'moderationResult': O({'moderationState': S()}),
        'state': S(note='e.g. Active'),
        'isPublished': B(note='true — live published revision; false — saved cloud version'),
    },
    note='Place asset metadata returned as operation.response (observed shape).',
)

GROUPS.append(
    group(
        'publishing',
        'Publishing & place versions',
        'Place upload, Studio-session Publish/Save and place→universe resolution. '
        'See also docs/studio-reference/publishing-api.md for the captured protocol.',
        [
            ep(
                'opencloud-publish-place',
                'Publish or save a place version (Open Cloud)',
                'POST',
                'https://apis.roblox.com/universes/v1/{universeId}/places/{placeId}/versions?versionType={versionType}',
                auth_key(
                    note='Needs universe-places system with Write permission for this universe; key must belong to the experience owner/group.'
                ),
                ['rbxl_parser.py:publish_place', 'app.py:api_publish (POST /api/publish)'],
                headers={
                    'x-api-key': S(True, note='Open Cloud API key'),
                    'Content-Type': S(True, note='application/octet-stream; raw .rbxl bytes'),
                },
                query={
                    'versionType': S(
                        True,
                        values=['Published', 'Saved'],
                        note='Published = live version; Saved = cloud version not rolled out to players. Default in app: Published.',
                    ),
                },
                body_kind='binary',
                body_note='Raw bytes of the temporary .rbxl serialized from the current in-memory scene (not the on-disk file).',
                response=O(
                    {
                        'versionNumber': N(
                            note='expected by Roblox; app does not parse the response body and only checks HTTP status'
                        )
                    }
                ),
                content_type='application/json',
                response_note='The app returns the response body verbatim as `text`; it only treats HTTP 200 as success.',
                used=['status (HTTP 200 only)', 'response body returned verbatim as text'],
                fallbacks=[
                    {
                        'id': 'cookie-publish-patch',
                        'when': 'No key, missing numeric universe_id without cookie, or any non-200 status from this request; requires signed-in account cookie.',
                    }
                ],
                timeout=300,
                statuses=[200, 400, 401, 403, 404, 429, 500, 502, 503],
                notes=[
                    'Sent by rbxl_parser.publish_place using requests if installed, otherwise urllib.request.',
                    'Rate-limit hint in the app: 10 publish requests/minute per key (HTTP 429 otherwise).',
                    'Status/body are passed to POST /api/publish; hint mapping is in docs/studio-reference/publishing-api.md.',
                ],
            ),
            ep(
                'cookie-asset-get',
                'Read current place asset state before Saved upload',
                'GET',
                'https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}',
                auth_cookie(note='Studio session cookie; non-GET companion requests also use X-CSRF-TOKEN.'),
                [
                    'app.py:_cookie_publish_place (only before published=false)',
                    'app.py:api_publish (POST /api/publish, version_type Saved)',
                ],
                headers={
                    'User-Agent': S(
                        note='RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)'
                    ),
                    'Accept': S(note='*/*'),
                    'Cache-Control': S(note='no-cache'),
                    'Requester': S(note='Client'),
                    'PlayerCount': S(note='0'),
                    'Roblox-Place-Id': S(note='{placeId}'),
                    'Roblox-Universe-Id': S(note='present when universe_id was supplied or resolved to digits'),
                    'Accept-Encoding': S(note='identity (kept from _roblox_headers)'),
                },
                response=PLACE_ASSET_RESPONSE,
                content_type='application/json',
                used=['revisionId', 'isPublished'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 401, 403, 404, 500],
                notes=[
                    'Only used to distinguish a byte-identical Saved no-op (returns the same already-published revisionId with isPublished:true) from an unwanted publication of new content.',
                    'Non-2xx/exception is ignored: pre_revision stays empty and the upload still runs; strict Saved validation then rejects isPublished:true.',
                    'Captured from real Studio publish/save traffic on 2026-12-22.',
                ],
            ),
            ep(
                'cookie-publish-patch',
                'Publish or Save a place via Studio session (multipart PATCH)',
                'PATCH',
                'https://apis.roblox.com/assets/user-auth/v1/assets/{placeId}',
                auth_any(
                    [
                        auth_cookie(note='Cookie header .ROBLOSECURITY=... from roblox_auth.json.'),
                        auth_header(
                            'X-CSRF-TOKEN',
                            note='Added automatically for non-GET; fetched/cached via auth.roblox.com/v2/logout and refreshed once on 403.',
                        ),
                    ],
                    note='Unofficial/legacy Roblox Studio session API captured from Studio 0.751.0.7511598; both headers are sent.',
                ),
                [
                    'app.py:_cookie_publish_place',
                    'app.py:api_publish (POST /api/publish fallback, Published and Saved)',
                ],
                headers={
                    'User-Agent': S(
                        note='RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)'
                    ),
                    'Accept': S(note='*/*'),
                    'Cache-Control': S(note='no-cache'),
                    'Requester': S(note='Client'),
                    'PlayerCount': S(note='0'),
                    'Content-Type': S(note='multipart/form-data; boundary=-------PublishServiceCreateAsset'),
                    'Roblox-Place-Id': S(note='{placeId}'),
                    'Roblox-Universe-Id': S(note='present when supplied/resolved to digits'),
                    'X-CSRF-TOKEN': S(note='CSRF token from auth.roblox.com/v2/logout'),
                    'Accept-Encoding': S(note='identity (kept from _roblox_headers)'),
                },
                body_kind='multipart',
                body_note='Boundary is -------PublishServiceCreateAsset (seven dashes then PublishServiceCreateAsset). The request JSON part is compact with no trailing newline beyond the CRLF multipart separator.',
                multipart=[
                    {
                        'name': 'request',
                        'content_type': None,
                        'fields': O(
                            {
                                'assetType': S(note='Place'),
                                'assetId': I(note='same placeId as path/header'),
                                'published': B(note='true for version_type Published, false for Saved'),
                                'creationContext': O({}),
                            }
                        ),
                        'description': 'JSON form field; exact observed payload: {"assetType":"Place","assetId":<placeId>,"published":<bool>,"creationContext":{}}',
                    },
                    {
                        'name': 'fileContent',
                        'filename': 'contentToUpload',
                        'content_type': 'application/octet-stream',
                        'description': 'Raw .rbxl bytes serialized from the current scene.',
                    },
                ],
                response=O(
                    {
                        'path': S(note='operations/<uuid>'),
                        'operationId': S(note='required by app to start polling'),
                        'done': B(note='usually false immediately after PATCH'),
                    },
                    note='Initial operation envelope.',
                ),
                content_type='application/json',
                used=['operationId'],
                fallbacks=[],
                timeout=300,
                statuses=[200, 400, 401, 403, 404, 500],
                notes=[
                    'Success requires an HTTP 2xx JSON response with non-empty operationId, then cookie-operation-poll ending in done:true with matching assetId and publication state.',
                    'Published request requires final response.isPublished != false; Saved requires isPublished != true unless the final revisionId equals the pre-request published revisionId from cookie-asset-get.',
                    'Roblox answers a byte-identical Save as a no-op returning the existing published revision; other Saved requests returning isPublished:true are rejected as HTTP 502.',
                    'No Authorization header is sent by the app; Cookie + X-CSRF-TOKEN were sufficient in capture.',
                    'Docstring notes: version notes are not sent; this is an unofficial session endpoint (Roblox recommends Open Cloud).',
                ],
            ),
            ep(
                'cookie-operation-poll',
                'Poll publish/save operation until done',
                'GET',
                'https://apis.roblox.com/assets/user-auth/v1/operations/{operationId}',
                auth_cookie(note='Same Studio session cookie as the upload PATCH.'),
                [
                    'app.py:_cookie_publish_place (poll loop, 2 s interval, 180 s deadline)',
                    'app.py:api_publish (POST /api/publish)',
                ],
                headers={
                    'User-Agent': S(
                        note='RobloxStudio/WinInet RobloxApp/0.751.0.7511598 (GlobalDist; RobloxDirectDownload)'
                    ),
                    'Accept': S(note='*/*'),
                    'Cache-Control': S(note='no-cache'),
                    'Requester': S(note='Client'),
                    'PlayerCount': S(note='0'),
                    'Roblox-Place-Id': S(note='{placeId}'),
                    'Roblox-Universe-Id': S(note='present when supplied/resolved to digits'),
                    'Accept-Encoding': S(note='identity'),
                },
                response=O(
                    {
                        'path': S(note='operations/<uuid>'),
                        'operationId': S(note='<uuid>'),
                        'done': B(note='false while running; true when finished'),
                        'metadata': O(
                            {
                                'progress': N(note='0..1, observed 1.0'),
                                'childOperations': A(S(), note='optional list like ["operations/<uuid>"]'),
                                'nonBlockingErrors': A(U(), note='observed empty array'),
                            }
                        ),
                        'response': PLACE_ASSET_RESPONSE,
                        'error': U(note='present when done:true with failure; app returns HTTP 400 with this as text'),
                    },
                    note='Observed final envelope; while running may omit metadata/response.',
                ),
                content_type='application/json',
                response_note='The loop stops on data.done; polls again after 2 s otherwise. A non-2xx status returns that status/text. Timeout after 180 s returns local HTTP 504.',
                used=['done', 'error', 'response.assetId', 'response.isPublished', 'response.revisionId'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 500, 504],
                notes=[
                    'Final validation in app.py:_cookie_publish_place: response must be object with string(assetId)==placeId; error non-empty is failure.',
                    'Poll request uses the same custom headers as the PATCH except Content-Type.',
                ],
            ),
            ep(
                'place-universe-resolve',
                'Resolve Place ID to Universe ID',
                'GET',
                'https://apis.roblox.com/universes/v1/places/{placeId}/universe',
                auth_none(note='Public endpoint; _rbx_get_json still forwards the session cookie if one is saved.'),
                [
                    'app.py:_resolve_place_universe (cookie publish headers / open place recents)',
                    'app.py:api_publish (POST /api/publish, cookie fallback when universe_id omitted)',
                    'app.py:api_open_place (POST /api/open/place)',
                ],
                response=O({'universeId': I(note='numeric universe id, converted to string if digits')}),
                content_type='application/json',
                used=['universeId'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 404, 429, 500],
                notes=[
                    'Used to fill Roblox-Universe-Id for cookie publish/save when caller omitted universe_id, and to store universeId in recents after opening a place.',
                    'Failure is non-fatal in both callers (empty string / null universe_id).',
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 2 — Account & session
# ---------------------------------------------------------------------------

GROUPS.append(
    group(
        'account',
        'Account & session',
        'Roblox web APIs used for sign-in validation, username lookup, group membership and CSRF tokens.',
        [
            ep(
                'auth-logout-csrf',
                'Obtain X-CSRF-TOKEN via logout challenge',
                'POST',
                'https://auth.roblox.com/v2/logout',
                auth_cookie(note='Session cookie; request has no X-CSRF-TOKEN initially.'),
                ['app.py:_oc_csrf_token', 'app.py:_oc_cookie_call (every non-GET cookie request)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                },
                body_kind='empty',
                body_note='Empty body b"" sent with POST.',
                response=U(
                    note='Response body is ignored; body is normally an error/HTML/JSON because the request intentionally lacks a CSRF token.'
                ),
                response_note='The app only reads the x-csrf-token response header from the HTTP 403 error response. A 200 with no header yields an empty token.',
                used=['response header x-csrf-token'],
                fallbacks=[
                    {
                        'id': 'cookie-publish-patch',
                        'when': 'If a write returns HTTP 403 with a different x-csrf-token header, the token cache is updated and the write is retried once.',
                    }
                ],
                timeout=15,
                statuses=[403, 200, 401, 500],
                notes=[
                    'Roblox answers 403 with x-csrf-token when the session cookie is valid and the token is missing; _oc_csrf_token catches urllib HTTPError and caches that header in memory (_OC_CSRF).',
                    'Despite the endpoint name, the app does not want to log the account out; it only uses the CSRF challenge.',
                    'Token is reused for all cookie non-GET requests; on 403 with a new header, _oc_cookie_call forces one refresh and retries.',
                ],
            ),
            ep(
                'users-authenticated',
                'Get the signed-in Roblox account',
                'GET',
                'https://users.roblox.com/v1/users/authenticated',
                auth_cookie(note='Required for account identity; _rbx_get_json forwards cookie if present.'),
                [
                    'app.py:api_roblox_cookie_save (POST /api/roblox/cookie verification)',
                    'app.py:api_roblox_me (GET /api/roblox/me)',
                    'app.py:_rbx_group_universes (called by /api/roblox/experiences and /api/studio/games auto mode)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY=... when saved'),
                },
                response=O(
                    {
                        'id': I(note='Roblox user id'),
                        'name': S(note='username'),
                        'displayName': S(note='display name'),
                    }
                ),
                content_type='application/json',
                used=['id', 'name', 'displayName'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 401, 403, 429, 500],
                notes=[
                    'Used by cookie save to verify the pasted cookie: failure restores the previous roblox_auth.json and returns HTTP 400.',
                    'Used by /api/roblox/me: missing/invalid cookie becomes loggedIn:false instead of an error.',
                    'Response may include more Roblox user fields; listed fields are the ones read by the app.',
                ],
            ),
            ep(
                'usernames-lookup',
                'Look up user IDs by username',
                'POST',
                'https://users.roblox.com/v1/usernames/users',
                auth_cookie(note='App requires a saved cookie before calling, although the endpoint itself is public.'),
                ['app.py:_rbx_post_json', 'app.py:api_roblox_userid (GET /api/roblox/userid)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Content-Type': S(note='application/json'),
                    'Cookie': S(note='.ROBLOSECURITY=... when saved'),
                },
                body={
                    'usernames': A(S(), req=True, note='Array with the single username from query param username'),
                    'excludeBannedUsers': B(req=True, note='Always false in app'),
                },
                body_kind='json',
                body_note='JSON body: {"usernames":[<username>],"excludeBannedUsers":false}',
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': I(note='Roblox user id'),
                                    'name': S(note='username'),
                                    'displayName': S(note='display name'),
                                }
                            )
                        ),
                        'errors': A(U(), note='optional Roblox error entries on invalid input'),
                    }
                ),
                content_type='application/json',
                used=['data[0].id', 'data[0].name', 'data[0].displayName'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 429, 500],
                notes=[
                    'If data is empty the local endpoint returns HTTP 404 "User not found".',
                    'Local caller: script.js fetchUserIdByUsername() for the 3D avatar-by-username dialog.',
                ],
            ),
            ep(
                'groups-user-roles',
                'List groups the signed-in user belongs to',
                'GET',
                'https://groups.roblox.com/v2/users/{userId}/groups/roles',
                auth_cookie(note='Cookie from roblox_auth.json.'),
                [
                    'app.py:_rbx_group_universes',
                    'app.py:api_roblox_experiences (GET /api/roblox/experiences)',
                    'app.py:api_studio_games (GET /api/studio/games auto mode)',
                ],
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'group': O(
                                        {
                                            'id': I(note='group id, read to fetch group universes'),
                                            'name': S(note='group name, used as owner fallback'),
                                        }
                                    ),
                                    'role': U(note='role info, not read by app'),
                                }
                            )
                        ),
                    }
                ),
                content_type='application/json',
                used=['data[].group.id', 'data[].group.name'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 401, 403, 429, 500],
                notes=[
                    'App takes at most 30 groups (max_groups=30) and fetches develop.roblox.com/v1/groups/{id}/universes for each in parallel (6 workers).',
                    'Failures for a particular group/universes are silently skipped for experiences; errors are collected per caller.',
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 3 — Assets, thumbnails & 3D avatars
# ---------------------------------------------------------------------------

GROUPS.append(
    group(
        'assets',
        'Assets, thumbnails & avatars',
        'Asset/place bytes from Roblox CDNs, thumbnail metadata and 3D avatar bundles.',
        [
            ep(
                'assetdelivery-cookie',
                'Download an asset/place with the account cookie',
                'GET',
                'https://assetdelivery.roblox.com/v1/asset/?id={assetId}[&version={version}]',
                auth_cookie(
                    required=False,
                    note='Sends .ROBLOSECURITY when saved (_roblox_headers); otherwise anonymous, which Roblox rejects with 401 since April 2025.',
                ),
                [
                    'app.py:_rbx_get_place_bytes_cookie',
                    'app.py:_rbx_get_place_bytes (opening places)',
                    'app.py:api_asset_proxy (fallback after key path)',
                    'app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert fallback after key path)',
                    'app.py:api_plugins_install_asset (POST /api/plugins/install_asset fallback after key path)',
                    'app.py:api_open_place (POST /api/open/place)',
                    'app.py:api_asset_export (via internal /api/asset-proxy call)',
                    'app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA from ROBLOX_HEADERS_BASE'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY=... when a cookie is saved'),
                },
                query={
                    'id': I(True, note='Place/asset id'),
                    'version': I(note='Optional saved version number; appended for place downloads when requested'),
                },
                response=U(note='Binary asset/place bytes after redirects; usually .rbxl, .rbxm, image, audio, mesh.'),
                content_type='application/octet-stream',
                response_note='urllib follows the 302 redirect to the signed CDN URL automatically; body is gunzipped defensively if Roblox ignores Accept-Encoding: identity.',
                used=['binary bytes', 'status code on HTTPError'],
                fallbacks=[
                    {
                        'id': 'opencloud-asset-delivery-meta',
                        'when': 'App tries Open Cloud first when a key exists; this cookie path is attempted if no key or the key path failed. In plain place open, cookie is tried first and key second.',
                    }
                ],
                timeout=120,
                statuses=[200, 301, 302, 401, 403, 404, 429, 500, 502],
                notes=[
                    'For places, app.py:_rbx_get_place_bytes calls this first when signed in, then _rbx_get_place_bytes_key if it fails.',
                    'api_asset_proxy follows XML wrapper assets (Shirt/Pants/Texture) up to two levels by issuing another AssetDelivery request for the inner id.',
                    'Requests include Cookie only from roblox_auth.json; no CSRF token because method is GET.',
                ],
            ),
            ep(
                'opencloud-asset-delivery-meta',
                'Open Cloud Asset Delivery metadata (signed CDN location)',
                'GET',
                'https://apis.roblox.com/asset-delivery-api/v1/assetId/{assetId}[/version/{version}]',
                auth_key(
                    note='Open Cloud API key; permission legacy-asset:manage is required for asset bytes. Key is required for this path.'
                ),
                [
                    'app.py:_rbx_get_place_bytes_key',
                    'app.py:_rbx_get_bytes_opencloud',
                    'app.py:api_asset_proxy (first attempt)',
                    'app.py:api_asset_export (via internal /api/asset-proxy call)',
                    'app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)',
                    'app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert first attempt)',
                    'app.py:api_plugins_install_asset (POST /api/plugins/install_asset first attempt)',
                    'app.py:api_roblox_api_key_validate (POST /api/roblox/api-key/validate)',
                ],
                headers={
                    'x-api-key': S(True, note='Open Cloud API key from ROBLOX_API_KEY or roblox_apikey.json'),
                    'Accept': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                },
                response=O(
                    {
                        'location': S(
                            req=False,
                            note='Temporary signed HTTPS URL on a Roblox CDN; must be present or app raises "without a location".',
                        ),
                    },
                    note='Metadata is parsed as JSON; other fields may exist and are ignored.',
                ),
                content_type='application/json',
                used=['location'],
                fallbacks=[
                    {'id': 'assetdelivery-cookie', 'when': 'No API key, or key path errors (including 401/403).'}
                ],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500, 502],
                notes=[
                    'Validation route sends this request with a test asset id (body assetId or default 1) and only distinguishes 401/403 (bad key) from any other Roblox response (key accepted).',
                    'No response body is cached; the signed location expires quickly and is fetched immediately by opencloud-signed-cdn.',
                ],
            ),
            ep(
                'opencloud-signed-cdn',
                'Download bytes from an Open Cloud signed CDN URL',
                'GET',
                '{location returned by asset-delivery-api metadata}',
                auth_none(note='Signed URL contains its own query signature; no x-api-key or cookie is sent.'),
                [
                    'app.py:_rbx_get_place_bytes_key',
                    'app.py:_rbx_get_bytes_opencloud',
                    'app.py:api_asset_proxy',
                    'app.py:api_asset_export (via internal /api/asset-proxy call)',
                    'app.py:api_asset_rbxm_mesh (via internal /api/asset-proxy call)',
                    'app.py:api_cloud_toolbox_insert (POST /api/cloud/toolbox/insert)',
                    'app.py:api_plugins_install_asset (POST /api/plugins/install_asset)',
                ],
                headers={'Accept-Encoding': S(note='gzip')},
                response=U(note='Binary asset/place bytes.'),
                content_type='application/octet-stream',
                response_note='The app only fetches URLs returned in metadata.location; it does not construct this hostname itself.',
                used=['binary bytes'],
                fallbacks=[],
                timeout=120,
                statuses=[200, 206, 403, 404, 500],
                notes=['Response is gunzipped defensively by _rbx_maybe_gunzip if it starts with gzip magic bytes.'],
            ),
            ep(
                'rbxcdn-node-download',
                'Download a 3D avatar part from a Roblox CDN node',
                'GET',
                'https://t{n}.rbxcdn.com/{hash}',
                auth_none(
                    note='Public CDN object; no cookie/key sent by standalone avatar downloader. Browser/server helpers may send usual Roblox headers from _rbx_get_bytes.'
                ),
                [
                    'app.py:_rbx_download_cdn (0..7 nodes)',
                    'app.py:api_roblox_avatar3d_fetch',
                    'app.py:api_roblox_play_avatar',
                    'roblox_avatar_download.py:download_any_cdn (tries nodes 0..7)',
                ],
                headers={'User-Agent': S(note='Chrome UA or helper headers')},
                response=U(note='OBJ, MTL or texture binary bytes keyed by content hash.'),
                content_type='application/octet-stream',
                used=['binary bytes', 'status'],
                fallbacks=[],
                timeout=8,
                statuses=[200, 404, 403, 500],
                notes=[
                    'app.py loops n=0..7 sequentially (timeout 8 s each); roblox_avatar_download.py also loops 0..7 with 30 s timeout.',
                    'Hash strings come from the avatar-3d bundle JSON (obj, mtl, textures[]).',
                ],
            ),
            ep(
                'thumbnails-assets',
                'Asset thumbnail metadata / image',
                'GET',
                'https://thumbnails.roblox.com/v1/assets?assetIds={assetIds}&returnPolicy=PlaceHolder&size={size}&format=Png&isCircular=false',
                auth_cookie(required=False, note='Public endpoint; _rbx_get_json forwards cookie if present.'),
                ['app.py:api_asset_proxy (thumb=1 anonymous fallback)', 'app.py:api_toolbox_thumb (size=150x150)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY if configured'),
                },
                query={
                    'assetIds': S(True, note='One or more comma-separated asset IDs; app typically passes one'),
                    'returnPolicy': S(note='PlaceHolder'),
                    'size': S(note='150x150 for Toolbox, 420x420 for asset-proxy GUI icon'),
                    'format': S(note='Png'),
                    'isCircular': B(note='false'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'targetId': I(note='Asset id'),
                                    'state': S(note='Completed when imageUrl is usable; also Pending/Error'),
                                    'imageUrl': S(note='Thumbnail CDN URL'),
                                }
                            )
                        ),
                    }
                ),
                content_type='application/json',
                used=['data[0].state', 'data[0].imageUrl', 'data[0].targetId'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 429, 500],
                notes=[
                    'api_toolbox_thumb then GETs imageUrl via _rbx_get_bytes and returns SVG placeholder on failure.',
                    'api_asset_proxy only calls this when thumb=1 and both Open Cloud/cookie AssetDelivery failed.',
                ],
            ),
            ep(
                'thumbnails-games-icons',
                'Experience icon thumbnails',
                'GET',
                'https://thumbnails.roblox.com/v1/games/icons?universeIds={ids}&returnPolicy=PlaceHolder&size=256x256&format=Png&isCircular=false',
                auth_cookie(required=False),
                [
                    'app.py:api_roblox_experiences (up to 150 icons in chunks of 50)',
                    'app.py:api_studio_games (auto mode icons)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY if present'),
                },
                query={
                    'universeIds': S(True, note='Comma-separated universe ids, max 50 per request from app'),
                    'returnPolicy': S(note='PlaceHolder'),
                    'size': S(note='256x256'),
                    'format': S(note='Png'),
                    'isCircular': B(note='false'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'targetId': I(note='Universe id'),
                                    'state': S(note='Completed'),
                                    'imageUrl': S(note='Icon URL on rbxcdn'),
                                }
                            )
                        )
                    }
                ),
                content_type='application/json',
                used=['data[].targetId', 'data[].state', 'data[].imageUrl'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 429, 500],
                notes=[
                    'Failure is non-fatal: experiences/games keep icon=null and client shows placeholder.',
                    'Icon URL is usually served through /api/roblox/thumb to avoid WebView/CDN/DNS failures.',
                ],
            ),
            ep(
                'thumbnails-user-avatar',
                'User avatar/headshot thumbnails (420x420)',
                'GET',
                'https://thumbnails.roblox.com/v1/users/{kind}?userIds={userId}&size=420x420&format=Png',
                auth_cookie(required=False),
                ['app.py:api_user_thumb (kind avatar-headshot / avatar-bust / avatar)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                },
                query={
                    'userIds': I(True, note='Single user id'),
                    'size': S(note='420x420'),
                    'format': S(note='Png'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'targetId': I(note='User id'),
                                    'state': S(note='Completed'),
                                    'imageUrl': S(note='Thumbnail URL'),
                                }
                            )
                        )
                    }
                ),
                content_type='application/json',
                used=['data[0].imageUrl'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 404, 429, 500],
                notes=[
                    '/api/user-thumb returns a 302 to /api/roblox/thumb?u=<imageUrl> instead of exposing the CDN directly to the client.'
                ],
            ),
            ep(
                'thumbnails-avatar3d',
                'Request a 3D avatar bundle URL',
                'GET',
                'https://thumbnails.roblox.com/v1/users/avatar-3d?userId={userId}',
                auth_cookie(
                    note='App requires saved cookie before polling this endpoint (/api/roblox/avatar3d/status checks login).'
                ),
                [
                    'app.py:api_roblox_avatar3d_status (GET /api/roblox/avatar3d/status)',
                    'roblox_avatar_download.py:fetch_avatar_bundle',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome UA from ROBlox headers or standalone requests UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY only in app.py path when present'),
                },
                query={'userId': I(True, note='Roblox user id')},
                response=F(
                    'object',
                    note='Usually {data:[{state,targetId,imageUrl}]}; app also accepts a flat {state,targetId,imageUrl} object.',
                    fields={
                        'data': A(
                            O(
                                {
                                    'state': S(note='Pending / Completed / Error'),
                                    'targetId': I(note='User id'),
                                    'imageUrl': S(note='Bundle JSON URL when Completed'),
                                }
                            ),
                            note='Preferred wrapper shape',
                        ),
                        'state': S(note='Flat response variant'),
                        'targetId': I(note='Flat response variant target user'),
                        'imageUrl': S(note='Flat response variant bundle URL'),
                        'errors': A(O({'message': S(note='Reason shown to client')})),
                    },
                ),
                content_type='application/json',
                used=['data[0].state', 'data[0].imageUrl', 'state', 'targetId', 'imageUrl', 'errors[0].message'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'Roblox generates the 3D model asynchronously; client polls /api/roblox/avatar3d/status and fetches only after state=Completed.',
                    'app.py treats a missing wrapper as a flat object; any other shape is HTTP 502 unexpected_response_shape with raw JSON snippet.',
                    'roblox_avatar_download.py waits up to 30 s, polling every 2 s; app requires cookie while standalone script uses requests headers.',
                ],
            ),
            ep(
                'avatar-bundle-json',
                'Fetch avatar bundle manifest (obj/mtl/textures)',
                'GET',
                '{imageUrl returned by thumbnails-avatar3d}',
                auth_cookie(
                    note='Signed bundle URL; app uses _rbx_get_json so cookie header is included when saved, standalone script uses plain requests headers.'
                ),
                [
                    'app.py:api_roblox_avatar3d_fetch',
                    'app.py:api_roblox_play_avatar',
                    'roblox_avatar_download.py:fetch_avatar_bundle',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                },
                response=O(
                    {
                        'obj': S(note='CDN hash for OBJ geometry'),
                        'mtl': S(note='CDN hash for MTL material'),
                        'textures': A(S(note='CDN hashes for textures; may be empty')),
                        'camera': U(note='Optional camera metadata, ignored by app'),
                        'aabb': U(note='Optional bounding box, ignored by app'),
                    },
                    note='Bundle manifest returned at the signed imageUrl from avatar-3d.',
                ),
                content_type='application/json',
                used=['obj', 'mtl', 'textures[]'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 403, 404, 500],
                notes=[
                    'Only same-origin signed URLs returned by Roblox are usable; /api/roblox/avatar3d/fetch verifies https:// prefix.'
                ],
            ),
            ep(
                'rbxcdn-thumbnail-image',
                'Thumbnail image from rbxcdn CDN',
                'GET',
                '{imageUrl returned by thumbnails-assets / thumbnails-user-avatar / thumbnails-games-icons / rbxcdn CDN}',
                auth_none(
                    note='No cookie or key attached by app itself; a cookie may ride along only when _rbx_get_bytes is called from api_asset_proxy / api_toolbox_thumb.'
                ),
                [
                    'app.py:api_roblox_thumb',
                    'app.py:api_user_thumb (302 to /api/roblox/thumb?u=...)',
                    'app.py:api_asset_proxy (thumb=1 fallback)',
                    'app.py:api_toolbox_thumb',
                ],
                headers={
                    'Referer': S(note='https://www.roblox.com/'),
                    'Accept': S(note='image/*'),
                },
                response=U(note='Thumbnail image bytes (PNG/JPEG/etc. as returned by rbxcdn).'),
                content_type='image/*',
                response_note='imageUrl comes from a thumbnails API response; the app then fetches the image bytes. If direct fetch fails, _fetch_via_doh (DoH) is retried once.',
                used=['binary image bytes'],
                fallbacks=[
                    {
                        'id': 'doh-cloudflare',
                        'when': 'Direct rbxcdn fetch fails; Cloudflare DoH first, then Google IP DoH, then dns.google DoH.',
                    }
                ],
                timeout=10,
                statuses=[200, 301, 302, 403, 404, 429, 500],
                notes=[
                    'SSRF guard: only https:// URLs on *.rbxcdn.com are allowed.',
                    'Caches: _THUMB_CACHE (400 entries, Cache-Control 86400), _ASSET_THUMB_CACHE (300), _TB_THUMB_CACHE (400).',
                    '_THUMB_FAIL marks a failed thumbnail for 30 s so repeated failures are cheap.',
                    'Retry up to 3 times; DoH timeout 15 s; direct fetch timeout 10 s.',
                    'No dedicated ep(...) record existed before; added because loading the thumbnail image itself is an external HTTP call the repository makes.',
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 4 — Experiences, places & development endpoints
# ---------------------------------------------------------------------------

GROUPS.append(
    group(
        'develop',
        'Experiences & development',
        'Roblox web endpoints for account/group experiences, places and experience settings.',
        [
            ep(
                'develop-user-universes',
                'List the signed-in account\'s experiences',
                'GET',
                'https://develop.roblox.com/v1/user/universes?isArchived={isArchived}&limit=50&sortOrder=Desc[&cursor={cursor}]',
                auth_cookie(note='Required; endpoint is cookie-only (Open Cloud key does not work for this listing).'),
                ['app.py:api_roblox_experiences (GET /api/roblox/experiences)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                },
                query={
                    'isArchived': B(note='false normally, true when ?archived=1'),
                    'limit': I(note='50'),
                    'sortOrder': S(note='Desc'),
                    'cursor': S(note='nextPageCursor from previous response; URL-encoded'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': I(note='Universe id'),
                                    'rootPlaceId': I(note='Start place id'),
                                    'name': S(note='Experience name'),
                                    'privacyType': S(
                                        note='Public/Private; anything other than Public is treated as private'
                                    ),
                                    'updated': S(note='ISO timestamp used for sorting'),
                                    'created': S(note='Fallback timestamp if updated missing'),
                                    'creatorName': S(note='Displayed as owner'),
                                }
                            )
                        ),
                        'nextPageCursor': S(note='Optional cursor; app requests up to 3 pages (150 items)'),
                    }
                ),
                content_type='application/json',
                used=[
                    'data[].id',
                    'data[].rootPlaceId',
                    'data[].name',
                    'data[].privacyType',
                    'data[].updated',
                    'data[].created',
                    'data[].creatorName',
                    'nextPageCursor',
                ],
                fallbacks=[],
                timeout=20,
                statuses=[200, 401, 403, 429, 500],
                notes=[
                    'App makes up to 3 requests of 50 items, then appends group experiences and sorts by updated descending.',
                    'HTTP 401/403 surfaces as needLogin on the local route; other errors become local HTTP 502.',
                ],
            ),
            ep(
                'develop-group-universes',
                'List a group\'s experiences (groups the user can manage)',
                'GET',
                'https://develop.roblox.com/v1/groups/{groupId}/universes?isArchived={isArchived}&limit=50&sortOrder=Desc[&cursor={cursor}]',
                auth_cookie(
                    note='Uses account cookie; groups without edit rights typically answer 403 and are skipped.'
                ),
                ['app.py:_rbx_group_universes', 'app.py:api_roblox_experiences', 'app.py:api_studio_games (auto mode)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                },
                query={
                    'isArchived': B(note='false'),
                    'limit': I(note='50'),
                    'sortOrder': S(note='Desc'),
                    'cursor': S(note='optional nextPageCursor'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': I(note='Universe id'),
                                    'rootPlaceId': I(note='Root place id'),
                                    'name': S(note='Experience name'),
                                    'privacyType': S(note='Anything other than Public is private'),
                                    'updated': S(note='Timestamp'),
                                    'created': S(note='Fallback timestamp'),
                                    'creatorName': S(note='Group creator name if present'),
                                }
                            )
                        ),
                        'nextPageCursor': S(note='Optional cursor'),
                    }
                ),
                content_type='application/json',
                used=[
                    'data[].id',
                    'data[].rootPlaceId',
                    'data[].name',
                    'data[].privacyType',
                    'data[].updated',
                    'data[].created',
                    'data[].creatorName',
                    'nextPageCursor',
                ],
                fallbacks=[],
                timeout=20,
                statuses=[200, 401, 403, 404, 429, 500],
                notes=[
                    'Called for up to 30 groups (max_groups=30) in parallel (6 workers), up to 3 pages per group.',
                    'A group failure is silently treated as no universes for that group.',
                ],
            ),
            ep(
                'develop-universes-places',
                'List places inside an experience',
                'GET',
                'https://develop.roblox.com/v1/universes/{universeId}/places?limit=100&sortOrder=Asc',
                auth_cookie(
                    required=False,
                    note='_rbx_get_json sends cookie if available; route works for public places when available.',
                ),
                ['app.py:api_roblox_experience_places (GET /api/roblox/experience/places)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Cookie': S(note='.ROBLOSECURITY if present'),
                },
                query={'limit': I(note='100'), 'sortOrder': S(note='Asc')},
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': I(note='Place id'),
                                    'name': S(note='Place name'),
                                }
                            )
                        )
                    }
                ),
                content_type='application/json',
                used=['data[].id', 'data[].name'],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=['Local route checks numeric universeId and marks which place matches rootPlaceId query param.'],
            ),
            ep(
                'develop-universe-configuration-get',
                'Read experience configuration (cookie API)',
                'GET',
                'https://develop.roblox.com/v1/universes/{universeId}/configuration',
                auth_cookie(note='Cookie-only fallback when cloud/v2 universe GET fails or no key.'),
                [
                    'app.py:_oc_cookie_universe_get',
                    'app.py:api_cloud_universe (GET /api/cloud/universe/<id>)',
                    'app.py:_oc_cookie_universe_patch (to preserve playableDevices on partial device updates)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                },
                response=O(
                    {
                        'name': S(note='Maps to displayName'),
                        'description': S(note='Experience description'),
                        'privacyType': S(note='Public/Private maps to visibility PUBLIC/PRIVATE'),
                        'playableDevices': A(S(note='Computer/Phone/Tablet/Console device names')),
                    }
                ),
                content_type='application/json',
                used=['name', 'description', 'privacyType', 'playableDevices[]'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 401, 403, 404, 500],
                notes=[
                    'App converts cookie shape to cloud/v2-like shape: displayName, description, visibility, desktopEnabled, mobileEnabled, tabletEnabled, consoleEnabled.',
                    'Fields not available on this endpoint (voiceChat, VR, privateServerPriceRobux) are omitted.',
                ],
            ),
            ep(
                'develop-universe-configuration-patch',
                'Update experience name/description/devices (cookie API)',
                'PATCH',
                'https://develop.roblox.com/v1/universes/{universeId}/configuration',
                auth_cookie(
                    note='Non-GET request: app adds X-CSRF-TOKEN from auth.roblox.com/v2/logout and retries once on 403 with a fresh token.'
                ),
                ['app.py:_oc_cookie_universe_patch', 'app.py:api_cloud_universe (PATCH /api/cloud/universe/<id>)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Content-Type': S(note='application/json'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                    'X-CSRF-TOKEN': S(note='From _oc_csrf_token'),
                },
                body={
                    'name': S(note='Only when displayName supplied'),
                    'description': S(note='Only when description supplied'),
                    'playableDevices': A(S(note='Full merged device list, only when device flags supplied')),
                },
                body_kind='json',
                body_note='Only fields present in the mapped request are sent; device update first GETs current configuration and merges Computer/Phone/Tablet/Console.',
                response=U(
                    note='JSON configuration result; app returns it in local response data (or wrapped error message).'
                ),
                content_type='application/json',
                used=['JSON response passed through', 'HTTP status'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 500],
                notes=[
                    'Only invoked when PATCH body contains at least one of name/description/playableDevices.',
                    'Fields outside cookie support (visibility is handled separately by activate/deactivate) are skipped and returned to caller in skipped[].',
                    'A 403 with a new x-csrf-token updates _OC_CSRF and the request is retried once.',
                ],
            ),
            ep(
                'develop-universe-activate',
                'Make experience public (cookie API)',
                'POST',
                'https://develop.roblox.com/v1/universes/{universeId}/activate',
                auth_cookie(note='Cookie plus X-CSRF-TOKEN; token refresh/retry on 403.'),
                [
                    'app.py:_oc_cookie_universe_patch',
                    'app.py:api_cloud_universe (PATCH visibility=PUBLIC via cookie fallback)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                    'X-CSRF-TOKEN': S(note='From _oc_csrf_token'),
                },
                body_kind='empty',
                body_note='No body (empty bytes) sent.',
                response=U(note='JSON result passed through as local data; status determines success.'),
                content_type='application/json',
                used=['JSON response passed through', 'HTTP status'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 500],
                notes=['Called only after configuration PATCH succeeds when visibility=PUBLIC requested.'],
            ),
            ep(
                'develop-universe-deactivate',
                'Make experience private (cookie API)',
                'POST',
                'https://develop.roblox.com/v1/universes/{universeId}/deactivate',
                auth_cookie(note='Cookie plus X-CSRF-TOKEN; token refresh/retry on 403.'),
                [
                    'app.py:_oc_cookie_universe_patch',
                    'app.py:api_cloud_universe (PATCH visibility=PRIVATE via cookie fallback)',
                ],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Cookie': S(note='.ROBLOSECURITY=...'),
                    'X-CSRF-TOKEN': S(note='From _oc_csrf_token'),
                },
                body_kind='empty',
                body_note='No body (empty bytes) sent.',
                response=U(note='JSON result passed through as local data.'),
                content_type='application/json',
                used=['JSON response passed through', 'HTTP status'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 500],
                notes=[
                    'Client shows an explicit warning before switching to private because it removes all players from running servers.'
                ],
            ),
            ep(
                'games-group-games',
                'List games published by a group',
                'GET',
                'https://games.roblox.com/v2/groups/{groupId}/games?accessFilter=2&limit=50&sortOrder=Desc[&cursor={cursor}]',
                auth_cookie(required=False, note='Public endpoint; _rbx_get_json forwards cookie if present.'),
                ['app.py:api_studio_games (GET /api/studio/games via studio_games config groupId)'],
                headers={
                    'User-Agent': S(note='Desktop Chrome 124 UA'),
                    'Accept': S(note='application/json, text/plain, */*'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY if present'),
                },
                query={
                    'accessFilter': I(note='2'),
                    'limit': I(note='50'),
                    'sortOrder': S(note='Desc'),
                    'cursor': S(note='nextPageCursor from previous page'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': I(note='Universe id'),
                                    'name': S(note='Game name'),
                                    'rootPlace': O({'id': I(note='Place id used to open game')}),
                                    'updated': S(note='Timestamp'),
                                    'created': S(note='Fallback timestamp'),
                                    'creator': O({'name': S(note='Owner name')}),
                                }
                            )
                        ),
                        'nextPageCursor': S(note='Optional cursor; app fetches up to 10 pages'),
                    }
                ),
                content_type='application/json',
                used=[
                    'data[].id',
                    'data[].name',
                    'data[].rootPlace.id',
                    'data[].updated',
                    'data[].created',
                    'data[].creator.name',
                    'nextPageCursor',
                ],
                fallbacks=[],
                timeout=20,
                statuses=[200, 400, 429, 500],
                notes=[
                    'Only used when studio_games.json config sets groupId; auto mode instead lists groups via develop-group-universes.'
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 5 — Open Cloud Creator Store (Toolbox) & experience settings
# ---------------------------------------------------------------------------

GROUPS.append(
    group(
        'opencloud',
        'Open Cloud: Toolbox & experience settings',
        'Open Cloud endpoints with API-key first and legacy cookie fallback (via=api-key|cookie).',
        [
            ep(
                'toolbox-assets-search',
                'Search Creator Store / Toolbox assets',
                'GET',
                'https://apis.roblox.com/toolbox-service/v2/assets:search?searchCategoryType={category}&query={query}&pageToken={pageToken}&maxPageSize={maxPageSize}',
                auth_any(
                    [
                        auth_key(note='Tried first when a key exists; needs creator-store-product:read.'),
                        auth_cookie(note='Fallback if no key or key request returns 401/403.'),
                    ],
                    note='App tries key then cookie via _oc_dual; result includes via=api-key|cookie.',
                ),
                ['app.py:api_cloud_toolbox_search (GET /api/cloud/toolbox/search)', 'cloud.js:tbSearch'],
                headers={
                    'x-api-key': S(note='Present on key attempt'),
                    'User-Agent': S(note='Desktop Chrome 124 UA on cookie attempt'),
                    'Accept': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='.ROBLOSECURITY on cookie attempt'),
                },
                query={
                    'searchCategoryType': S(
                        True, note='Required; one of Audio, Model, Decal, Plugin, MeshPart, Video, FontFamily'
                    ),
                    'query': S(note='User search text, max 200 chars'),
                    'pageToken': S(note='Optional continuation token, max 500 chars'),
                    'maxPageSize': I(note='Default 24 from local route'),
                },
                response=U(
                    note='Toolbox-service JSON; exact Roblox docs are limited. cloud.js defensively picks the first array property (data/assets/results/etc.) and any pageToken/cursor string.'
                ),
                content_type='application/json',
                used=[
                    'any array property (items)',
                    'items[].asset / creatorStoreAsset / flat item',
                    'item.id/assetId/displayName/name/title',
                    'creatorStoreProduct.purchasePrice.quantity.significand/exponent',
                    'any *pageToken*/*cursor* string for next page',
                ],
                fallbacks=[
                    {
                        'id': 'toolbox-assets-search',
                        'when': 'Cookie attempt after key missing or 401/403; via field tells caller which path answered.',
                    }
                ],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'Local route rejects unknown category with 400; frontend categories match Roblox list.',
                    'The local response wraps Roblox JSON in {ok,status,data,via,error?}; cloud.js uses asset.id/displayName and nested creatorStoreAsset when present.',
                    'API-key permissions: creator-store-product:read.',
                ],
            ),
            ep(
                'toolbox-asset-details',
                'Read Creator Store asset details',
                'GET',
                'https://apis.roblox.com/toolbox-service/v2/assets/{assetId}',
                auth_any(
                    [
                        auth_key(note='Tried first; creator-store-product:read.'),
                        auth_cookie(note='Fallback on no key or key 401/403.'),
                    ]
                ),
                ['app.py:api_cloud_toolbox_asset (GET /api/cloud/toolbox/asset/<asset_id>)'],
                headers={
                    'x-api-key': S(note='Key attempt'),
                    'User-Agent': S(note='Cookie attempt Chrome UA'),
                    'Accept': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                    'Cookie': S(note='Cookie attempt .ROBLOSECURITY'),
                },
                response=U(note='Creator Store asset details JSON; app passes through verbatim in local data.'),
                content_type='application/json',
                used=['passed through to local client'],
                fallbacks=[{'id': 'toolbox-asset-details', 'when': 'Cookie attempt after key 401/403 or missing key.'}],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'Local route requires numeric asset_id and returns _oc_reply with via and error details for 401/403 key failures.'
                ],
            ),
            ep(
                'cloud-v2-universe-get',
                'Get experience settings (cloud/v2)',
                'GET',
                'https://apis.roblox.com/cloud/v2/universes/{universeId}',
                auth_any(
                    [
                        auth_key(note='Tried first; needs universe:read.'),
                        auth_cookie(note='Fallback via develop-universe-configuration-get.'),
                    ]
                ),
                ['app.py:api_cloud_universe (GET /api/cloud/universe/<id>)', 'cloud.js:exLoad'],
                headers={
                    'x-api-key': S(note='Key attempt'),
                    'Accept': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                    'User-Agent': S(note='Cookie fallback uses Chrome UA'),
                    'Cookie': S(note='Cookie fallback .ROBLOSECURITY'),
                },
                response=O(
                    {
                        'displayName': S(note='Experience name'),
                        'description': S(note='Description'),
                        'visibility': S(note='PUBLIC | PRIVATE | VISIBILITY_UNSPECIFIED'),
                        'desktopEnabled': B(note='Desktop playable flag'),
                        'mobileEnabled': B(note='Phone playable flag'),
                        'tabletEnabled': B(note='Tablet playable flag'),
                        'consoleEnabled': B(note='Console playable flag'),
                        'vrEnabled': B(note='VR flag (key only)'),
                        'voiceChatEnabled': B(note='Voice chat flag (key only)'),
                        'privateServerPriceRobux': I(note='Private server price in Robux (key only)'),
                    },
                    note='cloud/v2 Universe shape; app also tolerates other fields and returns JSON verbatim.',
                ),
                content_type='application/json',
                used=[
                    'displayName',
                    'description',
                    'visibility',
                    'desktopEnabled',
                    'mobileEnabled',
                    'tabletEnabled',
                    'consoleEnabled',
                    'vrEnabled',
                    'voiceChatEnabled',
                    'privateServerPriceRobux',
                ],
                fallbacks=[
                    {
                        'id': 'develop-universe-configuration-get',
                        'when': 'No API key, key request 401/403, or cloud path fails with non-2xx.',
                    }
                ],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'API key permissions: universe:read.',
                    'Cookie path returns only subset; fields unavailable there are omitted and UI disables controls for them.',
                ],
            ),
            ep(
                'cloud-v2-universe-patch',
                'Update experience settings (cloud/v2)',
                'PATCH',
                'https://apis.roblox.com/cloud/v2/universes/{universeId}?updateMask={fields}',
                auth_any(
                    [
                        auth_key(note='Tried first; needs universe:write.'),
                        auth_cookie(
                            note='Fallback maps supported fields to develop PATCH/activate/deactivate; unsupported fields go to skipped[].'
                        ),
                    ]
                ),
                ['app.py:api_cloud_universe (PATCH /api/cloud/universe/<id>)', 'cloud.js:exApply'],
                headers={
                    'x-api-key': S(note='Key attempt'),
                    'Accept': S(note='application/json'),
                    'Content-Type': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                },
                query={
                    'updateMask': S(
                        True, note='Comma-separated names of body fields; built from keys present in validated body'
                    )
                },
                body={
                    'displayName': S(note='Non-empty allowed string; only if supplied'),
                    'description': S(note='String; only if supplied'),
                    'visibility': S(note='PUBLIC or PRIVATE; app validates local input'),
                    'desktopEnabled': B(note='bool'),
                    'mobileEnabled': B(note='bool'),
                    'tabletEnabled': B(note='bool'),
                    'consoleEnabled': B(note='bool'),
                    'vrEnabled': B(note='bool'),
                    'voiceChatEnabled': B(note='bool'),
                    'privateServerPriceRobux': I(note='integer'),
                },
                body_kind='json',
                body_note='Local route accepts only keys from _OC_UNIVERSE_FIELDS and validates types; at least one field is required.',
                response=U(note='JSON result from update operation; app passes through in data.'),
                content_type='application/json',
                used=['JSON response passed through to client', 'HTTP status'],
                fallbacks=[
                    {
                        'id': 'develop-universe-configuration-patch',
                        'when': 'Cookie fallback; visibility is applied through develop activate/deactivate and unsupported fields returned in skipped[].',
                    }
                ],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'API key permissions: universe:write.',
                    'Cookie fallback calls develop configuration GET/PATCH and activate/deactivate as needed; any unsupported fields are skipped rather than sent.',
                    'cloud.js checks result.data.skipped and reports skipped fields to the user.',
                ],
            ),
            ep(
                'cloud-v2-universe-restart',
                'Restart all running servers of an experience',
                'POST',
                'https://apis.roblox.com/cloud/v2/universes/{universeId}:restartServers',
                auth_key(note='API key only; app rejects with local 400 when no key exists. Needs universe:write.'),
                ['app.py:api_cloud_universe_restart (POST /api/cloud/universe/<id>/restart)', 'cloud.js:exRestart'],
                headers={
                    'x-api-key': S(True, note='Open Cloud API key'),
                    'Accept': S(note='application/json'),
                    'Content-Type': S(note='application/json'),
                    'Accept-Encoding': S(note='identity'),
                },
                body={},
                body_kind='json',
                body_note='Empty JSON object {} sent by app.',
                response=U(note='JSON response from restart operation; app passes through as data.'),
                content_type='application/json',
                used=['JSON response passed through', 'HTTP status'],
                fallbacks=[],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=['No cookie analog implemented in app; requires API key with universe:write.'],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 6 — AI assistant provider (OpenAI-compatible)
# ---------------------------------------------------------------------------

ASSISTANT_PRESETS = [
    {'name': 'OpenRouter', 'base_url': 'https://openrouter.ai/api/v1', 'default': True},
    {'name': 'Groq', 'base_url': 'https://api.groq.com/openai/v1'},
    {'name': 'Mistral', 'base_url': 'https://api.mistral.ai/v1'},
    {'name': 'Ollama (local)', 'base_url': 'http://localhost:11434/v1'},
    {'name': 'Polza.ai', 'base_url': 'https://polza.ai/api/v1'},
]

GROUPS.append(
    group(
        'assistant',
        'Assistant (OpenAI-compatible provider)',
        'Server-side proxy for /api/assistant/*. Base URL defaults to https://openrouter.ai/api/v1 and is configurable; '
        'frontend presets are OpenRouter, Groq, Mistral, local Ollama (http://localhost:11434/v1) and Polza.ai. '
        'Only requests from localhost by default (RSW_ASSISTANT_ALLOW_REMOTE=1 overrides).',
        [
            ep(
                'assistant-models',
                'List provider models',
                'GET',
                '{base_url}/models',
                auth_any(
                    [
                        auth_header(
                            'Authorization',
                            required=False,
                            note='Bearer <api_key> when saved; local Ollama accepts no key.',
                        )
                    ],
                    note='Optional provider key; header omitted when api_key is empty.',
                ),
                [
                    'app.py:assistant_models (GET /api/assistant/models, timeout=30)',
                    'app.py:_ai_window (GET /models with timeout=8 to read context window)',
                    'assistant.js:ai-load',
                ],
                headers={
                    'User-Agent': S(note='roblox-studio-web/1.0'),
                    'Accept': S(note='application/json'),
                    'Authorization': S(note='Bearer <api_key> only if configured'),
                },
                response=O(
                    {
                        'data': A(
                            O(
                                {
                                    'id': S(note='Model identifier shown in UI and sent to /chat/completions'),
                                    'context_length': I(note='Window in tokens; provider may report another key'),
                                    'context_window': I(note='Alternative window field'),
                                    'max_model_len': I(note='Alternative window field'),
                                    'max_context_length': I(note='Alternative window field'),
                                    'n_ctx': I(note='Alternative window field (Ollama etc.)'),
                                    'top_provider': O({'context_length': I(note='Alternative window field')}),
                                }
                            )
                        ),
                    },
                    note='Also tolerates a bare JSON array of model objects.',
                ),
                content_type='application/json',
                response_note='App reads first 500 string ids; remembers window fields (>=512) in _AI_WIN_CACHE for token budgeting.',
                used=[
                    'data[].id',
                    'data[].context_length/context_window/max_model_len/max_context_length/n_ctx/top_provider.context_length',
                ],
                fallbacks=[
                    {
                        'id': 'assistant-chat-completions',
                        'when': 'Window lookup failure is ignored; reply max_tokens falls back to _AI_DEFAULT_WINDOW=32768 estimate.',
                    }
                ],
                timeout=30,
                statuses=[200, 400, 401, 403, 404, 429, 500],
                notes=[
                    'Local route /api/assistant/models returns {ok:true, models:[ids], contexts:{id:window}}; errors become 502 with provider body snippet.',
                    '_ai_window request timeout is 8 s and caches failures for 5 minutes.',
                ],
            ),
            ep(
                'assistant-chat-completions',
                'Create a streaming chat completion',
                'POST',
                '{base_url}/chat/completions',
                auth_any(
                    [
                        auth_header(
                            'Authorization',
                            required=False,
                            note='Bearer <api_key> when saved; omitted for local providers without key.',
                        )
                    ]
                ),
                ['app.py:assistant_chat (POST /api/assistant/chat)', 'assistant.js:send'],
                headers={
                    'User-Agent': S(note='roblox-studio-web/1.0'),
                    'Accept': S(note='application/json'),
                    'Content-Type': S(note='application/json'),
                    'Authorization': S(note='Bearer <api_key> only if configured'),
                },
                body={
                    'model': S(True, note='Selected provider model id'),
                    'stream': B(True, note='Always true from app'),
                    'temperature': N(True, note='Always 0.3'),
                    'max_tokens': I(
                        True,
                        note='Computed from model window: max(3000, min(12000, window//4)), default 6000 when window unknown',
                    ),
                    'reasoning': O(
                        {
                            'effort': S(
                                note='"low" only when base URL contains openrouter.ai and variant uses reasoning'
                            )
                        },
                        note='Optional; OpenRouter variants try with and without it',
                    ),
                    'messages': A(
                        F(
                            'object',
                            fields={
                                'role': S(note='system | user | assistant'),
                                'content': F(
                                    'string | array',
                                    note='String normally; for screenshot variant a user content array of {type:"text",text} and {type:"image_url",image_url:{url:"data:image/..."}}',
                                ),
                            },
                        ),
                        req=True,
                        note='system prompt + up to 12 trimmed history messages; last user message may carry editor context, image note',
                    ),
                },
                body_kind='json',
                body_note='App retries with alternate bodies only on HTTP 400/404/422: image+reasoning, image without reasoning, no image+reasoning, no image without reasoning, then max_tokens=3000 fallback if reply_mt>3000.',
                response=F('text/event-stream', note='Streaming SSE lines "data: {...}" ending with "data: [DONE]".'),
                content_type='text/event-stream',
                response_note='Local route forwards extracted content deltas as text/plain streaming; displays provider error snippets or service pulse for reasoning-only deltas.',
                used=[
                    'choices[0].delta.content',
                    'choices[0].delta.reasoning',
                    'choices[0].delta.reasoning_content',
                    'choices[0].delta.reasoning_details',
                    'usage.prompt_tokens',
                    'error',
                ],
                fallbacks=[
                    {
                        'id': 'assistant-chat-completions',
                        'when': 'Body variants retried on 400/404/422; image dropped if model rejects it. Other errors return local 502. Provider stream errors are appended as text.',
                    }
                ],
                timeout=120,
                statuses=[200, 400, 401, 403, 404, 422, 429, 500, 502],
                notes=[
                    'System prompt includes editor context; screenshot data URL sent only in last user message (size and data:image/jpeg|png|webp;base64 checked).',
                    'OpenRouter base URLs get reasoning={effort:"low"} variants; non-OpenRouter sends plain body only.',
                    'App calibrates prompt token estimator from usage.prompt_tokens when an image was not sent.',
                    'SSE "\x1f" is emitted locally while only reasoning deltas arrive so the client shows a thinking pulse.',
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 7 — GitHub API, raw content & releases
# ---------------------------------------------------------------------------

RELEASE_ASSET_SCHEMA = O(
    {
        'id': I(note='Release id used by cleanup delete'),
        'tag_name': S(note='v1.N tag or hot-release tag'),
        'name': S(note='Release title'),
        'draft': B(),
        'prerelease': B(),
        'created_at': S(note='ISO timestamp used to pick newest release'),
        'html_url': S(note='Release page opened in browser for full APK updates'),
        'assets': A(
            O(
                {
                    'name': S(note='Asset filename; version.json marks an OTA package'),
                    'browser_download_url': S(note='Direct asset download URL'),
                }
            )
        ),
    }
)

GROUPS.append(
    group(
        'github',
        'GitHub API, raw files & releases',
        'GitHub REST calls for collaboration sync, raw configuration/vendor fallbacks, update prompts and release maintenance.',
        [
            ep(
                'github-repo-get',
                'Read repository metadata and permissions',
                'GET',
                'https://api.github.com/repos/{owner}/{repo}',
                auth_bearer(note='Fine-grained PAT with access to this one repository; validated locally before use.'),
                ['app.py:_gh_req', 'app.py:_cg_setup_api (collaboration git setup via API)'],
                headers={
                    'Authorization': S(note='Bearer <token>'),
                    'Accept': S(note='application/vnd.github+json'),
                    'X-GitHub-Api-Version': S(note='2022-11-28'),
                    'User-Agent': S(note='roblox-studio-web'),
                },
                response=O(
                    {
                        'id': I(),
                        'name': S(),
                        'full_name': S(),
                        'default_branch': S(note='Stored as collaboration branch, fallback main'),
                        'permissions': O(
                            {'push': B(note='false -> local error asking Contents: Read and write token')}
                        ),
                    },
                    note='Standard repository JSON; `message` appears on errors.',
                ),
                content_type='application/json',
                used=['default_branch', 'permissions.push', 'message (errors)'],
                fallbacks=[],
                timeout=60,
                statuses=[200, 301, 401, 403, 404, 409, 429, 500],
                notes=['Base URL can be overridden by RSW_GH_API (default https://api.github.com).'],
            ),
            ep(
                'github-contents-get',
                'Read files or directory listing from a repository',
                'GET',
                'https://api.github.com/repos/{owner}/{repo}/contents/{path}?ref={branch}',
                auth_bearer(note='Collaboration token; directory listing JSON or raw file bytes depending on Accept.'),
                [
                    'app.py:_gh_req',
                    'app.py:_gh_get',
                    'app.py:_cg_setup_api (meta.json, base.rbxl)',
                    'app.py:_cg_fetch_api (ops/ directory, other authors\' ops/*.jsonl)',
                ],
                headers={
                    'Authorization': S(note='Bearer <token>'),
                    'Accept': S(
                        note='application/vnd.github+json normally; application/vnd.github.raw+json when raw=True'
                    ),
                    'X-GitHub-Api-Version': S(note='2022-11-28'),
                    'User-Agent': S(note='roblox-studio-web'),
                },
                query={'ref': S(note='Branch name, default_branch from repo metadata')},
                response=F(
                    'object | array | binary',
                    note='JSON file metadata/content normally; JSON array of entries for directories; raw bytes with raw Accept.',
                ),
                content_type='application/json',
                response_note='Code checks 200/404 and parses JSON for listing, or reads raw bytes for base.rbxl and ops files.',
                used=[
                    'directory entries[].name',
                    'entries[].sha',
                    'file metadata sha/content',
                    'raw bytes when raw=True',
                ],
                fallbacks=[],
                timeout=120,
                statuses=[200, 301, 401, 403, 404, 409, 429, 500],
                notes=[
                    '404 for meta.json is expected when starting a new collaboration; 404 for ops/ means nobody has uploaded edits yet.'
                ],
            ),
            ep(
                'github-contents-put',
                'Create or update a repository file',
                'PUT',
                'https://api.github.com/repos/{owner}/{repo}/contents/{path}',
                auth_bearer(note='Collaboration token with Contents: Read and write.'),
                [
                    'app.py:_gh_req',
                    'app.py:_gh_put',
                    'app.py:_cg_setup_api (base.rbxl, meta.json)',
                    'app.py:_cg_sync_api (ops/<slug>.jsonl)',
                ],
                headers={
                    'Authorization': S(note='Bearer <token>'),
                    'Accept': S(note='application/vnd.github+json'),
                    'Content-Type': S(note='application/json'),
                    'X-GitHub-Api-Version': S(note='2022-11-28'),
                    'User-Agent': S(note='roblox-studio-web'),
                },
                body={
                    'message': S(True, note='Commit message; localized prefix plus path/author'),
                    'content': S(True, note='Base64-encoded file bytes'),
                    'branch': S(True, note='Target branch'),
                    'sha': S(note='Blob sha for updates; omitted for creates'),
                },
                body_kind='json',
                body_note='JSON metadata object; binary data is base64 encoded in content.',
                response=O(
                    {
                        'content': O({'sha': S(note='New blob sha stored in g.sha[path] for subsequent updates')}),
                        'commit': U(note='Commit metadata, not read'),
                    },
                    note='GitHub write response; app reads content.sha.',
                ),
                content_type='application/json',
                used=['content.sha', 'message (errors)'],
                fallbacks=[
                    {
                        'id': 'github-contents-get',
                        'when': 'On 409/422 lost-sha conflict, app fetches current file metadata (first sync attempt) and retries PUT with fetched sha.',
                    }
                ],
                timeout=180,
                statuses=[200, 201, 401, 403, 404, 409, 422, 429, 500],
                notes=[
                    'Empty-repo error includes GitHub message "empty" and is mapped to a user-facing hint to initialize README.'
                ],
            ),
            ep(
                'github-releases-list',
                'List repository releases (update checks & cleanup)',
                'GET',
                'https://api.github.com/repos/{owner}/{repo}/releases?per_page={perPage}[&page={page}]',
                auth_any(
                    [
                        auth_bearer(
                            required=False,
                            note='Only cleanup-releases.py --apply/list includes GITHUB_TOKEN or GH_TOKEN; app/browser/Android calls are unauthenticated.',
                        )
                    ]
                ),
                [
                    'script.js:_maybeShowUpdatePrompt (perPage=30)',
                    'android/.../OtaUpdater.kt:checkAndUpdate (perPage=10)',
                    '.github/scripts/cleanup-releases.py:list_releases (perPage=100, page=N until short page)',
                ],
                headers={
                    'Accept': S(note='application/vnd.github+json'),
                    'X-GitHub-Api-Version': S(note='2022-11-28 (cleanup script)'),
                    'User-Agent': S(
                        note='cleanup-releases-script (cleanup script); browser/Android defaults otherwise'
                    ),
                    'Authorization': S(note='Bearer <token> only in cleanup script if env token set'),
                },
                query={
                    'per_page': I(True, note='30 web update prompt, 10 Android OTA, 100 cleanup pagination'),
                    'page': I(note='Cleanup script page number starting 1'),
                },
                response=A(RELEASE_ASSET_SCHEMA),
                content_type='application/json',
                response_note='Array may be in non-chronological order; OTA picks newest by created_at, cleanup sorts by created_at descending.',
                used=[
                    '[].id',
                    '[].tag_name',
                    '[].name',
                    '[].draft',
                    '[].prerelease',
                    '[].created_at',
                    '[].html_url',
                    '[].assets[].name',
                    '[].assets[].browser_download_url',
                ],
                fallbacks=[],
                timeout=8,
                statuses=[200, 301, 304, 401, 403, 404, 422, 429, 500],
                notes=[
                    'Web prompt only considers stable releases matching /^v1\\.(\\d+)$/ and compares to Android app versionCode; opens html_url via AndroidBridge.openUrl (github.com only).',
                    'OTA looks for release asset named version.json and treats other assets as hotpatch files keyed by name.',
                    'Timeout 8 s in script.js AbortController and OtaUpdater; network failure is silently ignored (non-critical update checks).',
                ],
            ),
            ep(
                'github-release-version-json',
                'Download OTA manifest version.json asset',
                'GET',
                '{release.assets[name="version.json"].browser_download_url}',
                auth_none(note='Public release asset URL (github.com / objects.githubusercontent.com redirect).'),
                ['android/.../OtaUpdater.kt:checkAndUpdate'],
                headers={
                    'Accept': S(note='application/vnd.github+json'),
                    'Accept-Encoding': S(note='identity set by downloadToFile'),
                },
                response=O(
                    {
                        'version': S(True, note='Hotpatch version compared with SharedPreferences'),
                        'files': F('object', note='Mapping relative filename -> expected lowercase sha256 hex digest'),
                    }
                ),
                content_type='application/json',
                used=['version', 'files (keys and sha256 strings)'],
                fallbacks=[],
                timeout=8,
                statuses=[200, 302, 403, 404, 500],
                notes=[
                    'Only hot-update releases contain version.json; ordinary full v1.N releases omit it and OTA exits quietly.'
                ],
            ),
            ep(
                'github-release-asset-download',
                'Download release APK/hotpatch asset',
                'GET',
                '{release.assets[].browser_download_url}',
                auth_none(note='Public release asset.'),
                [
                    'android/.../OtaUpdater.kt:downloadToFile',
                    'script.js update prompt (user opens release html_url in browser)',
                ],
                headers={
                    'Accept-Encoding': S(
                        note='identity explicitly, so HttpURLConnection does not guess transparent gzip'
                    )
                },
                response=U(
                    note='Binary asset bytes; hotpatch downloads are verified against files[name] sha256 after writing staging.'
                ),
                content_type='application/octet-stream',
                used=['binary bytes', 'sha256 validation'],
                fallbacks=[],
                timeout=15,
                statuses=[200, 206, 302, 403, 404, 500],
                notes=[
                    'OTA downloads changed files into hotpatch_staging, validates every sha256, then atomically renames to hotpatch/.',
                    'Full APK assets are not downloaded by app code; user opens GitHub release page in external browser.',
                ],
            ),
            ep(
                'github-release-delete',
                'Delete old release (maintenance script)',
                'DELETE',
                'https://api.github.com/repos/{repo}/releases/{id}',
                auth_bearer(note='GITHUB_TOKEN or GH_TOKEN required for --apply.'),
                ['.github/scripts/cleanup-releases.py:main'],
                headers={
                    'Authorization': S(note='Bearer <token>'),
                    'Accept': S(note='application/vnd.github+json'),
                    'X-GitHub-Api-Version': S(note='2022-11-28'),
                    'User-Agent': S(note='cleanup-releases-script'),
                },
                response=U(note='Empty or JSON response; script ignores body and only catches HTTP errors.'),
                content_type='application/json',
                used=['HTTP status only'],
                fallbacks=[],
                timeout=60,
                statuses=[204, 401, 403, 404, 422, 429, 500],
                notes=['Only runs with --apply; default is dry run.'],
            ),
            ep(
                'github-tag-ref-delete',
                'Delete git tag ref of a removed release',
                'DELETE',
                'https://api.github.com/repos/{repo}/git/refs/tags/{tag}',
                auth_bearer(note='GITHUB_TOKEN or GH_TOKEN required for --apply.'),
                ['.github/scripts/cleanup-releases.py:main'],
                headers={
                    'Authorization': S(note='Bearer <token>'),
                    'Accept': S(note='application/vnd.github+json'),
                    'X-GitHub-Api-Version': S(note='2022-11-28'),
                    'User-Agent': S(note='cleanup-releases-script'),
                },
                response=U(note='Empty/JSON response; 404 and 422 are ignored as already-deleted tag.'),
                content_type='application/json',
                used=['HTTP status; 404/422 ignored'],
                fallbacks=[],
                timeout=60,
                statuses=[204, 401, 403, 404, 422, 429, 500],
                notes=['Skipped when --keep-tags is passed; script sleeps 1 s between deleted releases by default.'],
            ),
            ep(
                'raw-github-studio-games',
                'Load remote studio_games.json settings',
                'GET',
                'https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/studio_games.json',
                auth_none(),
                ['app.py:_studio_remote_config', 'app.py:api_studio_games (GET /api/studio/games)'],
                headers={
                    'User-Agent': S(note='RbxStudioWeb'),
                    'Accept': S(note='application/json'),
                    'Cache-Control': S(note='no-cache'),
                },
                response=O(
                    {
                        'title': S(note='Optional title override'),
                        'groupId': I(note='Group id whose games should be pulled via games.roblox.com'),
                        'games': A(
                            O(
                                {
                                    'name': S(),
                                    'placeId': I(),
                                    'universeId': I(note='Optional; resolved from placeId if absent'),
                                }
                            )
                        ),
                    },
                    note='Same schema as local studio_games.json.',
                ),
                content_type='application/json',
                used=['title', 'groupId', 'games[].name/placeId/universeId', 'url? local override'],
                fallbacks=[
                    {
                        'id': 'raw-github-studio-games',
                        'when': 'On network/JSON failure app reads studio_games.cache.json from data dir, then baked STUDIO_GAMES_DEFAULT. URL overridable by RSW_STUDIO_URL or local studio_games.json url field.',
                    }
                ],
                timeout=6,
                statuses=[200, 304, 403, 404, 500],
                notes=[
                    'Remote config cached in memory for 5 minutes and persisted to studio_games.cache.json after each success.'
                ],
            ),
            ep(
                'raw-github-vendor',
                'Download/fetch vendor JS fallback from repository raw',
                'GET',
                'https://raw.githubusercontent.com/suscersal/roblox-studio-web/main/vendor/{filename}',
                auth_none(),
                [
                    'app.py:_download_vendor_file (fallback for any missing .js vendor file)',
                    'app.py:VENDOR_SOURCES cm6-bundle.min.js primary URL',
                    'script.js:ensureFengariLoaded (last fallback mirror)',
                ],
                headers={'User-Agent': S(note='Mozilla/5.0 for server download; browser UA for script tag')},
                response=U(note='JavaScript source bytes for vendor library.'),
                content_type='application/javascript',
                used=['binary/source bytes', 'HTTP success + non-empty body'],
                fallbacks=[],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=[
                    'Server downloads into vendor/<filename>.part then atomically replaces vendor/<filename>. Concurrent requests safe.'
                ],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Group 8 — Web pages, DNS-over-HTTPS, frontend libraries & build downloads
# ---------------------------------------------------------------------------

GROUPS.append(
    group(
        'web-deps',
        'Web pages, DNS-over-HTTPS, frontend libraries & build downloads',
        'Non-API HTTP calls made by the Android WebView, browser fallbacks, DoH anti-DNS-block path, Gradle/CI downloads.',
        [
            ep(
                'roblox-web-login',
                'Open Roblox sign-in page (Android WebView)',
                'GET',
                'https://www.roblox.com/login',
                auth_none(
                    note='User signs in inside RobloxLoginActivity WebView; Roblox sets .ROBLOSECURITY cookie which app extracts and saves.'
                ),
                [
                    'android/.../RobloxLoginActivity.kt:LOGIN_URL',
                    'script.js / AndroidBridge.openRobloxLogin (UI login dialog)',
                ],
                headers={'User-Agent': S(note='Android WebView browser UA')},
                response=F(
                    'text/html',
                    note='Roblox login SPA HTML; polls WebView cookies on a 700 ms timer and finishes after navigation leaves /login or /signup.',
                ),
                content_type='text/html',
                used=['WebView cookie .ROBLOSECURITY after navigation'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 302, 403, 429, 500],
                notes=[
                    'The app never asks for the password in chat or in its own fields; login is done on Roblox page in WebView.',
                    'RobloxLoginActivity polls CookieManager for domain https://www.roblox.com and returns EXTRA_COOKIE to MainActivity/app.py storage.',
                ],
            ),
            ep(
                'roblox-headshot-thumbnail',
                'Preview user headshot image by userId',
                'GET',
                'https://www.roblox.com/headshot-thumbnail/image?userId={userId}&width=100&height=100&format=png',
                auth_none(),
                ['script.js:fetchUserIdByUsername (avatar-by-username dialog preview)'],
                headers={'User-Agent': S(note='Browser/WebView default')},
                query={'userId': I(True), 'width': I(note='100'), 'height': I(note='100'), 'format': S(note='png')},
                response=U(note='PNG image bytes; assigned directly to img.src as preview.'),
                content_type='image/png',
                used=['image displayed in preview'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 301, 302, 403, 404, 500],
                notes=[
                    'May be blocked in WebView without network/VPN; only a preview, avatar fetch later uses thumbnails API.'
                ],
            ),
            ep(
                'doh-cloudflare',
                'Resolve A record via Cloudflare DoH',
                'GET',
                'https://1.1.1.1/dns-query?name={host}&type=A',
                auth_none(),
                ['app.py:_doh_resolve', 'app.py:_fetch_via_doh (fallback from /api/roblox/thumb)'],
                headers={'Accept': S(note='application/dns-json')},
                query={'name': S(True, note='Hostname'), 'type': S(True, note='A')},
                response=O({'Answer': A(O({'type': I(note='1 = A record'), 'data': S(note='IPv4 address')}))}),
                content_type='application/json',
                used=['Answer[].type==1', 'Answer[].data'],
                fallbacks=[{'id': 'doh-google-ip', 'when': 'No A records or request error.'}],
                timeout=8,
                statuses=[200, 400, 403, 429, 500],
                notes=['_DOH_CACHE caches resolved IP list per host indefinitely while process lives.'],
            ),
            ep(
                'doh-google-ip',
                'Resolve A record via Google DoH by IP',
                'GET',
                'https://8.8.8.8/resolve?name={host}&type=A',
                auth_none(),
                ['app.py:_doh_resolve', 'app.py:_fetch_via_doh'],
                headers={'Accept': S(note='application/dns-json')},
                query={'name': S(True), 'type': S(True, note='A')},
                response=O({'Answer': A(O({'type': I(note='1 = A'), 'data': S(note='IPv4 address')}))}),
                content_type='application/json',
                used=['Answer[].type==1', 'Answer[].data'],
                fallbacks=[{'id': 'doh-google-dns', 'when': 'No A records or error.'}],
                timeout=8,
                statuses=[200, 400, 403, 500],
                notes=['Tried second after Cloudflare IP DoH.'],
            ),
            ep(
                'doh-google-dns',
                'Resolve A record via dns.google',
                'GET',
                'https://dns.google/resolve?name={host}&type=A',
                auth_none(),
                ['app.py:_doh_resolve', 'app.py:_fetch_via_doh'],
                headers={'Accept': S(note='application/dns-json')},
                query={'name': S(True), 'type': S(True, note='A')},
                response=O({'Answer': A(O({'type': I(note='1 = A'), 'data': S(note='IPv4 address')}))}),
                content_type='application/json',
                used=['Answer[].type==1', 'Answer[].data'],
                fallbacks=[],
                timeout=8,
                statuses=[200, 400, 403, 500],
                notes=[
                    'Last DoH fallback; _fetch_via_doh then connects to resolved IP with SNI hostname and original WebHeaders (minus Host) for CDN thumbnails.'
                ],
            ),
            ep(
                'cdnjs-three',
                'Three.js r128 library',
                'GET',
                'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
                auth_none(),
                [
                    'app.py:VENDOR_SOURCES + _download_vendor_file (server auto-download to vendor/)',
                    'script.js:Three.js loader (CDN fallback when vendor file missing)',
                ],
                headers={'User-Agent': S(note='Mozilla/5.0 on server download; browser UA in script tag')},
                response=U(note='JavaScript library source.'),
                content_type='application/javascript',
                used=['script loaded into browser', 'bytes written to vendor/three.min.js'],
                fallbacks=[
                    {
                        'id': 'raw-github-vendor',
                        'when': 'Server download failure; for browser direct fallback script order tries vendor/three.min.js then this CDN.',
                    }
                ],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=['VENDOR_SOURCES primary URL; app stores local vendor/three.min.js.'],
            ),
            ep(
                'jsdelivr-mtlloader',
                'Three.js MTLLoader r128 addon',
                'GET',
                'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/MTLLoader.js',
                auth_none(),
                ['app.py:VENDOR_SOURCES', 'script.js:ensureObjMtlLoaders (fallback for vendor/MTLLoader.js)'],
                headers={'User-Agent': S(note='Mozilla/5.0 server / browser')},
                response=U(note='JavaScript source.'),
                content_type='application/javascript',
                used=['loaded when OBJ/MTL avatar or model is used'],
                fallbacks=[{'id': 'raw-github-vendor', 'when': 'Server auto-download fallback only for .js files.'}],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=['Frontend tries local vendor/MTLLoader.js first, then this CDN.'],
            ),
            ep(
                'jsdelivr-objloader',
                'Three.js OBJLoader r128 addon',
                'GET',
                'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/OBJLoader.js',
                auth_none(),
                ['app.py:VENDOR_SOURCES', 'script.js:ensureObjMtlLoaders (fallback for vendor/OBJLoader.js)'],
                headers={'User-Agent': S(note='Mozilla/5.0 server / browser')},
                response=U(note='JavaScript source.'),
                content_type='application/javascript',
                used=['loaded when OBJ/MTL avatar or model is used'],
                fallbacks=[{'id': 'raw-github-vendor', 'when': 'Server auto-download fallback only for .js files.'}],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=['Frontend tries local vendor/OBJLoader.js first, then this CDN.'],
            ),
            ep(
                'cdnjs-cannon',
                'Cannon.js 0.6.2 physics library',
                'GET',
                'https://cdnjs.cloudflare.com/ajax/libs/cannon.js/0.6.2/cannon.min.js',
                auth_none(),
                ['app.py:VENDOR_SOURCES', 'script.js:Cannon.js loader (CDN fallback for vendor/cannon.min.js)'],
                headers={'User-Agent': S(note='Mozilla/5.0 server / browser')},
                response=U(note='JavaScript source.'),
                content_type='application/javascript',
                used=['physics in Play mode'],
                fallbacks=[{'id': 'raw-github-vendor', 'when': 'Server auto-download fallback.'}],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=[],
            ),
            ep(
                'jsdelivr-fengari',
                'Fengari Web Lua VM 0.1.4',
                'GET',
                'https://cdn.jsdelivr.net/npm/fengari-web@0.1.4/dist/fengari-web.js',
                auth_none(),
                [
                    'app.py:VENDOR_SOURCES',
                    'script.js:ensureFengariLoaded (CDN fallback after local vendor/fengari-web.js)',
                ],
                headers={'User-Agent': S(note='Mozilla/5.0 server / browser')},
                response=U(note='JavaScript source providing window.fengari.'),
                content_type='application/javascript',
                used=['Lua execution for scripts in Play and in-browser plugins'],
                fallbacks=[
                    {
                        'id': 'raw-github-vendor',
                        'when': 'Server auto-download fallback; frontend next tries raw GitHub vendor/fengari-web.js.',
                    }
                ],
                timeout=15,
                statuses=[200, 304, 403, 404, 500],
                notes=[
                    'Frontend fallback chain includes cache-busting query on local vendor first, then jsdelivr, then raw GitHub.'
                ],
            ),
            ep(
                'gstatic-draco-decoder',
                'Google Draco mesh decoder 1.5.6',
                'GET',
                'https://www.gstatic.com/draco/versioned/decoders/1.5.6/draco_decoder.js',
                auth_none(),
                ['script.js:Draco loader (dynamic script.src)'],
                headers={'User-Agent': S(note='Browser/WebView default')},
                response=U(note='JavaScript decoder source.'),
                content_type='application/javascript',
                used=['decoding compressed Draco meshes'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 304, 403, 404, 500],
                notes=['Loaded dynamically only when a Draco-compressed mesh is encountered.'],
            ),
            ep(
                'google-android-cmdline-tools',
                'Download Android SDK command-line tools (CI build)',
                'GET',
                'https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip',
                auth_none(),
                ['.github/workflows/build-and-release.yml (curl -sSL -o /tmp/cmdline-tools.zip)'],
                headers={'User-Agent': S(note='curl default in GitHub Actions runner')},
                response=U(note='Android command-line tools zip archive.'),
                content_type='application/zip',
                used=['unzipped for sdkmanager to install platform/build-tools for APK build'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 302, 403, 404, 500],
                notes=['CI-only download; runs in GitHub Actions, not on phone/app runtime.'],
            ),
            ep(
                'google-maven',
                'Google Maven repository for Android Gradle plugin/dependencies',
                'GET',
                'https://dl.google.com/dl/android/maven2/{group/path}/{artifact}/{version}/{artifact}-{version}.pom',
                auth_none(),
                ['android/build.gradle: repositories { google() }', 'Gradle Android build in CI'],
                headers={'User-Agent': S(note='Gradle client')},
                response=U(note='POM/XML metadata or binary AAR/JAR artifacts resolved by Gradle.'),
                content_type='application/octet-stream',
                used=['resolved by Gradle'],
                fallbacks=[{'id': 'maven-central', 'when': 'Dependency repository fallback order.'}],
                timeout=None,
                statuses=[200, 302, 404, 500],
                notes=['Build-time dependency source only, not a runtime API call in app.py.'],
            ),
            ep(
                'maven-central',
                'Maven Central repository for Kotlin/Android dependencies',
                'GET',
                'https://repo1.maven.org/maven2/{group/path}/{artifact}/{version}/{artifact}-{version}.pom',
                auth_none(),
                ['android/build.gradle: repositories { mavenCentral() }', 'Gradle Android build in CI'],
                headers={'User-Agent': S(note='Gradle client')},
                response=U(note='POM/XML metadata or binary AAR/JAR artifacts resolved by Gradle.'),
                content_type='application/octet-stream',
                used=['resolved by Gradle'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 302, 404, 500],
                notes=['Build-time dependency source only.'],
            ),
            ep(
                'chaquo-maven',
                'Chaquopy Python Gradle plugin repository',
                'GET',
                'https://chaquo.com/maven/{group/path}/{artifact}/{version}/{artifact}-{version}.pom',
                auth_none(),
                ['android/build.gradle: maven { url "https://chaquo.com/maven" }', 'Gradle Android build in CI'],
                headers={'User-Agent': S(note='Gradle client')},
                response=U(note='Maven metadata/artifacts for com.chaquo.python:gradle:16.0.0 and dependencies.'),
                content_type='application/octet-stream',
                used=['resolved by Gradle'],
                fallbacks=[],
                timeout=None,
                statuses=[200, 302, 404, 500],
                notes=['Build-time dependency source for embedding Python in APK.'],
            ),
        ],
    )
)

# ---------------------------------------------------------------------------
# Workflows — local Flask route <-> external endpoint mapping
# ---------------------------------------------------------------------------

WORKFLOWS = [
    {
        'id': 'publish-save',
        'name': 'Publish / Save a place to Roblox',
        'summary': 'Upload the current scene (.rbxl) as a Published version or Saved cloud version, with Open Cloud API key first and the legacy Studio cookie session as fallback.',
        'steps': [
            {
                'local_route': 'POST /api/publish (api_publish)',
                'external': ['opencloud-publish-place'],
                'note': 'Key path: POST universes/v1/{universeId}/places/{placeId}/versions?versionType=Published|Saved; HTTP 200 only, body not parsed.',
            },
            {
                'local_route': 'POST /api/publish cookie fallback (api_publish / _cookie_publish_place)',
                'external': [
                    'place-universe-resolve',
                    'cookie-asset-get',
                    'cookie-publish-patch',
                    'cookie-operation-poll',
                ],
                'note': 'Universe ID resolved if omitted; Saved does a pre-check GET assets/user-auth/v1/assets/{placeId}; multipart PATCH returns operationId; polled every 2 s up to 180 s.',
            },
        ],
    },
    {
        'id': 'open-place',
        'name': 'Open a Roblox place / experience',
        'summary': 'Download place bytes by assetId or universe, with Open Cloud first (key) then the account cookie fallback.',
        'steps': [
            {
                'local_route': 'POST /api/open/place (api_open_place)',
                'external': [
                    'place-universe-resolve',
                    'assetdelivery-cookie',
                    'opencloud-asset-delivery-meta',
                    'opencloud-signed-cdn',
                ],
                'note': 'Resolves universeId for recents; cookie AssetDelivery tried first when signed in, key path second; otherwise key first, cookie fallback.',
            },
        ],
    },
    {
        'id': 'asset-proxy-export-rbxm-mesh',
        'name': 'Asset proxy, export and rbxm-mesh download',
        'summary': 'Serve arbitrary asset bytes (/api/asset-proxy), .rbxm export (/api/asset-export) and mesh rbxm (/api/asset-rbxm-mesh) via Open Cloud asset-delivery metadata → signed CDN, cookie AssetDelivery fallback, thumbnail image for thumb=1.',
        'steps': [
            {
                'local_route': 'GET /api/asset-proxy?id (api_asset_proxy)',
                'external': [
                    'opencloud-asset-delivery-meta',
                    'opencloud-signed-cdn',
                    'assetdelivery-cookie',
                    'thumbnails-assets',
                    'rbxcdn-thumbnail-image',
                ],
                'note': 'Key path first; XML wrappers (Shirt/Pants/Texture/Decal) followed up to 2 levels; thumb=1 falls back to thumbnails-assets then rbxcdn image.',
            },
            {
                'local_route': 'POST /api/asset-export (api_asset_export)',
                'external': ['opencloud-asset-delivery-meta', 'opencloud-signed-cdn', 'assetdelivery-cookie'],
                'note': 'Calls api_asset_proxy internally via test_request_context.',
            },
            {
                'local_route': 'GET /api/asset-rbxm-mesh?id (api_asset_rbxm_mesh)',
                'external': ['opencloud-asset-delivery-meta', 'opencloud-signed-cdn', 'assetdelivery-cookie'],
                'note': 'Calls api_asset_proxy internally via test_request_context.',
            },
        ],
    },
    {
        'id': 'thumbnails-doh',
        'name': 'Thumbnails and DNS-over-HTTPS fallback',
        'summary': 'Resolve thumbnail metadata (assets, user avatars, game icons), fetch the image from rbxcdn, and fall back to DoH (Cloudflare → Google IP → dns.google) when the direct CDN fetch fails.',
        'steps': [
            {
                'local_route': 'GET /api/roblox/thumb (api_roblox_thumb)',
                'external': [
                    'thumbnails-assets',
                    'thumbnails-user-avatar',
                    'thumbnails-games-icons',
                    'rbxcdn-thumbnail-image',
                    'doh-cloudflare',
                    'doh-google-ip',
                    'doh-google-dns',
                ],
                'note': 'Public Roblox thumbnails API; image fetched via _rbx_get_bytes with Referer https://www.roblox.com/ and Accept image/*, only https + *.rbxcdn2.com allowed.',
            },
            {
                'local_route': 'GET /api/user-thumb (api_user_thumb)',
                'external': ['thumbnails-user-avatar', 'rbxcdn-thumbnail-image'],
                'note': '302 redirects to /api/roblox/thumb?u=<imageUrl> instead of exposing the CDN directly.',
            },
            {
                'local_route': 'GET /api/toolbox/thumb/ (api_toolbox_thumb)',
                'external': ['thumbnails-assets', 'rbxcdn-thumbnail-image'],
                'note': 'size=150x150; SVG placeholder on failure.',
            },
        ],
    },
    {
        'id': 'toolbox-creator-store',
        'name': 'Toolbox / Creator Store',
        'summary': 'Search and insert Creator Store assets; Open Cloud API key first, cookie fallback; insert requires the asset to start with <roblox!.',
        'steps': [
            {
                'local_route': 'GET /api/cloud/toolbox/search (api_cloud_toolbox_search)',
                'external': ['toolbox-assets-search'],
                'note': 'via=api-key|cookie in the local response.',
            },
            {
                'local_route': 'GET /api/cloud/toolbox/asset/<id> (api_cloud_toolbox_asset)',
                'external': ['toolbox-asset-details'],
                'note': 'Passes Roblox JSON through verbatim.',
            },
            {
                'local_route': 'POST /api/cloud/toolbox/insert (api_cloud_toolbox_insert)',
                'external': ['opencloud-asset-delivery-meta', 'opencloud-signed-cdn', 'assetdelivery-cookie'],
                'note': 'First attempt key AssetDelivery metadata → signed CDN; cookie fallback; requires <roblox! prefix.',
            },
        ],
    },
    {
        'id': 'experience-settings-restart',
        'name': 'Experience settings and restart',
        'summary': 'Read/update experience name, description, visibility and device flags; restart servers (API key only).',
        'steps': [
            {
                'local_route': 'GET /api/cloud/universe/<id> (api_cloud_universe)',
                'external': ['cloud-v2-universe-get', 'develop-universe-configuration-get'],
                'note': 'Key first (cloud/v2), cookie develop configuration fallback.',
            },
            {
                'local_route': 'PATCH /api/cloud/universe/<id> (api_cloud_universe)',
                'external': [
                    'cloud-v2-universe-patch',
                    'develop-universe-configuration-patch',
                    'develop-universe-activate',
                    'develop-universe-deactivate',
                ],
                'note': 'Cookie fallback maps supported fields; unsupported fields reported in skipped[].',
            },
            {
                'local_route': 'POST /api/cloud/universe/<id>/restart (api_cloud_universe_restart)',
                'external': ['cloud-v2-universe-restart'],
                'note': 'API key only; local 400 when no key.',
            },
        ],
    },
    {
        'id': 'account-experiences-studio-games',
        'name': 'Account, experiences & studio games',
        'summary': 'Signed-in account identity, user/group experiences and places, place list inside an experience, and studio games by group.',
        'steps': [
            {
                'local_route': 'GET /api/roblox/me (api_roblox_me)',
                'external': ['users-authenticated'],
                'note': 'Missing/invalid cookie becomes loggedIn:false rather than an error.',
            },
            {
                'local_route': 'GET /api/roblox/experiences (api_roblox_experiences)',
                'external': [
                    'develop-user-universes',
                    'groups-user-roles',
                    'develop-group-universes',
                    'thumbnails-games-icons',
                ],
                'note': 'Up to 30 groups in parallel (6 workers), up to 3 pages each; icons fetched in chunks of 50.',
            },
            {
                'local_route': 'GET /api/roblox/experience/places (api_roblox_experience_places)',
                'external': ['develop-universes-places'],
                'note': 'Lists places inside a universe; marks the root place.',
            },
            {
                'local_route': 'GET /api/roblox/userid (api_roblox_userid)',
                'external': ['usernames-lookup'],
                'note': 'Frontend fetchUserIdByUsername for the avatar-by-username dialog.',
            },
            {
                'local_route': 'GET /api/studio/games (api_studio_games)',
                'external': ['games-group-games', 'raw-github-studio-games'],
                'note': 'GroupId from studio_games.json or remote raw GitHub config; auto mode lists group universes instead.',
            },
            {
                'local_route': 'POST /api/roblox/cookie (api_roblox_cookie_save)',
                'external': ['users-authenticated', 'auth-logout-csrf'],
                'note': 'Verifies the pasted .ROBLOSECURITY; CSRF token obtained via the logout challenge for subsequent cookie writes.',
            },
        ],
    },
    {
        'id': 'plugins',
        'name': 'Plugins (.lua/.luau/.rbxm, in-browser fengari)',
        'summary': 'All /api/plugins* routes are local (file storage + parse_rbxl). The browser runtime executes plugins in fengari with no network — HttpService is explicitly unsupported. Only install_asset reaches Roblox for the asset bytes.',
        'steps': [
            {
                'local_route': 'GET/POST/DELETE /api/plugins*',
                'external': [],
                'note': 'plugins.js runs each plugin in its own fengari state; services.HttpService.GetAsync/PostAsync/RequestAsync throw; no HTTP calls from plugins.js.',
            },
            {
                'local_route': 'POST /api/plugins/install_asset (api_plugins_install_asset)',
                'external': ['opencloud-asset-delivery-meta', 'opencloud-signed-cdn', 'assetdelivery-cookie'],
                'note': 'Falls back to cookie AssetDelivery after the key path; requires <roblox! asset content.',
            },
        ],
    },
    {
        'id': 'ai-assistant',
        'name': 'AI assistant (OpenAI-compatible provider)',
        'summary': 'Server-side proxy for configurable OpenAI-compatible base URL; frontend presets OpenRouter, Groq, Mistral, local Ollama and Polza.ai. Only localhost by default (RSW_ASSISTANT_ALLOW_REMOTE=1 overrides).',
        'steps': [
            {
                'local_route': 'GET/POST /api/assistant/config (assistant_config)',
                'external': [],
                'note': 'Stores base_url/api_key/model locally; returns only has_key boolean.',
            },
            {
                'local_route': 'GET /api/assistant/models (assistant_models)',
                'external': ['assistant-models'],
                'note': '{base_url}/models; reads first 500 model ids and context windows.',
            },
            {
                'local_route': 'POST /api/assistant/chat (assistant_chat)',
                'external': ['assistant-chat-completions'],
                'note': '{base_url}/chat/completions streaming SSE; retries body variants on 400/404/422; max_tokens computed from model window. The roblox://studio-assistant preset is routed separately (see assistant-studio-api workflow).',
            },
        ],
    },
    {
        'id': 'avatars-3d',
        'name': '3D avatars (avatar-3d / play-avatar)',
        'summary': 'Asynchronously request a 3D avatar bundle, fetch its manifest, and download OBJ/MTL/texture parts from Roblox CDN nodes.',
        'steps': [
            {
                'local_route': 'GET /api/roblox/avatar3d/status (api_roblox_avatar3d_status)',
                'external': ['thumbnails-avatar3d'],
                'note': 'Polls until state=Completed; cookie required in app.py path.',
            },
            {
                'local_route': 'GET /api/roblox/avatar3d/fetch, /api/roblox/play-avatar',
                'external': ['avatar-bundle-json', 'rbxcdn-node-download'],
                'note': 'Bundle JSON (obj/mtl/textures) from the avatar-3d imageUrl; parts downloaded from t0..t7.rbxcdn.com (8 s per node). Standalone roblox_avatar_download.py mirrors this flow.',
            },
        ],
    },
    {
        'id': 'collab-git',
        'name': 'Collaboration via Git (GitHub API)',
        'summary': 'Sync place edits between clients through a private GitHub repository using the Contents API.',
        'steps': [
            {
                'local_route': 'collab setup/sync (_cg_*)',
                'external': ['github-repo-get', 'github-contents-get', 'github-contents-put'],
                'note': 'Fine-grained PAT; repo metadata, meta.json/base.rbxl, ops/<slug>.jsonl; PUT retries with fetched sha on 409/422 lost-sha conflicts.',
            },
        ],
    },
    {
        'id': 'ota-releases-vendor-ci',
        'name': 'OTA, releases, vendor fallbacks & CI downloads',
        'summary': 'Update checks, hot-patch manifests, vendor JS auto-download, and CI-only Gradle/Android SDK/CI downloads.',
        'steps': [
            {
                'local_route': 'script.js _maybeShowUpdatePrompt / OtaUpdater',
                'external': ['github-releases-list', 'github-release-version-json', 'github-release-asset-download'],
                'note': 'Web: per_page=30 stable releases; Android OTA: per_page=10, version.json + verified sha256 staging.',
            },
            {
                'local_route': '.github/scripts/cleanup-releases.py',
                'external': ['github-release-delete', 'github-tag-ref-delete'],
                'note': '--apply only; dry run by default.',
            },
            {
                'local_route': 'vendor auto-download (_download_vendor_file)',
                'external': [
                    'raw-github-vendor',
                    'cdnjs-three',
                    'jsdelivr-mtlloader',
                    'jsdelivr-objloader',
                    'cdnjs-cannon',
                    'jsdelivr-fengari',
                    'gstatic-draco-decoder',
                ],
                'note': 'Server downloads missing vendor .js files; frontend CDN/script-tag fallbacks.',
            },
            {
                'local_route': 'Android Gradle build (CI)',
                'external': ['google-android-cmdline-tools', 'google-maven', 'maven-central', 'chaquo-maven'],
                'note': 'Build-time only; not a runtime API call in app.py.',
            },
        ],
    },
    {
        'id': 'material-generator',
        'name': 'Material Generator (native + local fallback)',
        'summary': 'Generate tileable material maps with the Roblox Open Cloud Generative AI Material Generator (API key first, account cookie fallback), poll and upload the chosen sample, preview temporary CDN maps, or generate locally with procedural PNGs; then apply the maps as a MaterialVariant to the selected Part.',
        'steps': [
            {
                'local_route': 'POST /api/material/generate (api_material_generate)',
                'external': ['material-generation-generate-material-async'],
                'note': 'Validates prompt (1..1000 chars) and samples (1..4, default 2); _oc_dual tries x-api-key first and .ROBLOSECURITY cookie second; returns operationId.',
            },
            {
                'local_route': 'POST /api/material/status (api_material_status)',
                'external': ['material-generation-get-generated-material'],
                'note': 'Polls Pending/Complete/Failed; an error object in HTTP 200 is treated as failure; temporary CDN map URLs are not logged.',
            },
            {
                'local_route': 'POST /api/material/upload (api_material_upload)',
                'external': ['material-generation-upload-material-async'],
                'note': 'Validates operationId and 1..16 sampleIds (0..1024) for the chosen sample.',
            },
            {
                'local_route': 'POST /api/material/upload-status (api_material_upload_status)',
                'external': ['material-generation-get-uploaded-material'],
                'note': 'Polls until the uploaded maps are rbxassetid:// ids.',
            },
            {
                'local_route': 'POST /api/material/preview → GET /api/material/map/<token>; POST /api/material/local → GET /api/material/map-file/<token>/<kind>.png',
                'external': [],
                'note': 'Preview proxy fetches temporary URLs only over HTTPS from rbxcdn.com/*.rbxcdn.com (redirects rechecked, 8 MB/map, 32 entries/48 MB cache, no URL logging). Local fallback writes deterministic 128x128 procedural PNGs (color/normal/metalness/roughness) to RSW_DATA_DIR/temp rsw_material_cache.',
            },
            {
                'local_route': 'POST /api/material/apply (api_material_apply)',
                'external': [],
                'note': 'Creates/updates MaterialService + MaterialVariant (in-place by Name, full explicit prop_types), writes ColorMap/NormalMap/MetalnessMap/RoughnessMap (rbxassetid:// or localmat:<token>:<kind>) and applies MaterialVariantSerialized + BaseMaterial to the selected Part inside the collab lock with undo/redo.',
            },
        ],
    },
    {
        'id': 'assistant-studio-api',
        'name': 'Roblox Studio Assistant (internal, text subset)',
        'summary': 'When the assistant preset roblox://studio-assistant is selected, /api/assistant/chat uses the signed-in .ROBLOSECURITY cookie to post the captured Studio conversation request and streams text/thinking deltas from AssistantPlugin notifications over the userhub SignalR WebSocket.',
        'steps': [
            {
                'local_route': 'POST /api/assistant/chat (preset roblox://studio-assistant → _rbx_ai_chat)',
                'external': ['assistant-conversation'],
                'note': 'Cookie only; opens wss://realtime-signalr.roblox.com/userhub/ (/userhub) with TLS 1.2 / neutral-SNI fallback, POSTs https://apis.roblox.com//studio-assistant/v1/conversation (empty 200 ACK), then returns text_delta text (thinking_delta as U+001F) as text/plain. Tools/tool-result continuations, thread storage, SSE and system-prompt endpoints are not implemented.',
            },
        ],
    },
]

# ---------------------------------------------------------------------------
# Native Studio executable strings — separate from calls made by this repo
# ---------------------------------------------------------------------------

NATIVE_STUDIO = {
    'kind': 'native-studio-exe-string',
    'source': 'Strings extracted from RobloxStudioBeta.exe; index in docs/studio-reference/web-endpoints.md',
    'status': 'Unverified native strings (host/verb/auth may be implicit or legacy). Not HTTP calls made by roblox-studio-web.',
    'verified_by_capture': [
        'PATCH https://apis.roblox.com/assets/user-auth/v1/assets/{placeId} (multipart published true/false)',
        'GET https://apis.roblox.com/assets/user-auth/v1/operations/{operationId}',
        'GET https://apis.roblox.com/universes/v1/places/{placeId}/universe',
        'GET https://develop.roblox.com/v1/universes/{universeId}/configuration',
        'POST https://develop.roblox.com/v1/universes/{universeId}/activate and /deactivate',
    ],
    'groups': [
        {
            'name': 'Publish / save a place',
            'strings': [
                'https://data.%1/Data/Upload.ashx?assetid=%2 (legacy; 307 -> request-error 404 in 2026 capture)',
                '/Data/NewAsset.ashx',
                'PATCH assets/user-auth/v1/assets/{assetId}',
                'GET assets/user-auth/v1/operations/{id}',
                'universes/v1/universes/create',
                'universes/v1/places/{id}/create',
                'universes/v1/places/{id}/universe',
                'universes/v1/places/{placeId}/publish-status',
                'universes/v1/user/universes/{universeId}/places',
                'universes/v1/universes/{universeId}/places/{placeId}/remove-place',
                '/universes/configure',
                '/v1/universes/%s/configuration',
                '/v2/universes/%s/configuration',
                '/v1/universes/%s/activate',
                '/v1/universes/%s/deactivate',
                '/v1/universes/{universeId}/activation-eligibility',
                '/v2/universes/canUserPublish',
                '/v1/universes/{universeId}/permissions',
                '/creator-queue-api/queue/v1/universes/{universeId}/publish',
                '/places/%s/update',
                '/places/%s/settings',
                '/v1/places/%s',
                'https://create.roblox.com/settings/eligibility/public-publish',
                'Internal: PublishMediator::savePlace, PublishToRobloxWithNotesAction, SaveToRobloxWithNotesAction::saveVersionNotes, StudioPublishService',
            ],
        },
        {
            'name': 'Asset upload / versions',
            'strings': [
                '/ide/publish/UploadExistingAsset',
                'uploadnewasset',
                'UploadNewImage',
                'UploadNewMesh',
                'UploadNewMeshPart',
                'uploadnewanimation',
                'UploadFromCloudEdit',
                '/assets/user-auth/v1/assets:batchPublish',
                'auth/v1/assets',
                'auth/v1/assets:batchPublish',
                'auth/v1/assets/{assetId}/versions',
                'auth/v1/assets/{assetId}/versions/{versionId}:changeState',
                'auth/v1/assets:multipartUpload',
                'auth/v1/assets:multipartUploadChunkComplete',
                'auth/v1/assets:multipartUploadComplete',
                '/v1/assets/%lld/saved-versions',
                '/v1/assets/%lld/published-versions',
                '/v1/assets/%lld/latest-saved-version',
                '/v1/assets/latest-versions',
                '/v2/assets/{}/versions',
                '/publish/v1/Scripts',
                '/publish/v1/Scripts/%lld',
                '/data/upload/json',
                'asset-permissions-api/v1/assets/check-permissions',
                'asset-permissions-api/v1/assets/check-actions',
                'asset-permissions-api/v1/assets/permissions:batchRequestAccess',
                'asset-permissions-api/v1/universes/{id}/permissions:copyInto',
            ],
        },
        {
            'name': 'Team Create / version history',
            'strings': [
                '/v1/universes/%lld/teamcreate',
                '/v1/universes/%lld/teamcreate/memberships',
                '/v1/places/%s/teamcreate/active_session/members',
                '/v1/universes/multiget/teamcreate',
                '/v1/team-create',
                '/v1/teamtest/places/{:d}/runninggames',
                '/v2/teamtest/{:d}',
                '/v1/join-team-test',
                'cloud/v1/team-create-execution-internal/{gameId}/queued',
                'cloud/v1/team-create-execution-internal/{executionId}',
                'cloud/v1/team-create-execution-internal/{executionId}/ack',
                '/universe-history/places/%lld/instances/%s/commits',
                '/universe-history/places/%lld/asset-mappings',
            ],
        },
        {
            'name': 'Other native endpoints',
            'strings': [
                'content-aliases-api/v1/universes/create-alias',
                'content-aliases-api/v1/universes/update-alias',
                'content-aliases-api/v1/universes/delete-alias',
                'content-aliases-api/v1/universes/{}/aliases',
                'cloud/v2/universes/{}/reviewable-content',
                'cloud/v2/universes/{}/reviewable-content:requestReview',
                'cloud/v2/universes/{}/reviewable-content:lease',
                '/studio-user-settings/v1/user/studiodata/%s',
                '/studio-user-data-api/plugin-metadata/batch',
                '/v2/client-version/{}',
                '/v2/client-version/{}/channel/{}',
                '/v2/ota-version/',
                'cloud/v2/universes/{}:generateText',
                'cloud/v2/universes/{}/avatar-creation-tokens:batchGet',
                '/studio-open-place/v1/openplace',
                '/universes/removeplace',
                '/engine-api/v1/proxy/assets',
                '/large-file-upload-service/get-upload-permission',
                '/large-file-upload-service/complete-part-upload',
                '/large-file-upload-service/complete-upload',
                '/large-file-upload-service/abort-upload',
                '/build/upload',
            ],
        },
        {
            'name': 'Unverified query/response fragments stored near strings',
            'strings': [
                'universeId=%s&placeId=%s',
                'placeId=%s',
                'universeId={}&name={}',
                'universeId={}&name={}&type={}&targetId={}',
                'universeId={}&oldName={}&name={}&type=1&targetId={}',
                'groupId={}',
                'AssetTypeId=21&TargetPlaceId=%s[&groupId=%s]',
                'sortOrder={}&limit={}',
                '&cursor={}',
                'pageToken={}',
                'GET /v2/universes/canUserPublish response: data -> UniverseId, CanPublish',
                '/universes/v1/places/{placeId}/publish-status response: hasPublishedVersion',
            ],
        },
    ],
}

# ---------------------------------------------------------------------------
# Material Generator — Roblox Open Cloud Generative AI API.
# Implemented in this repository (src/app/06-part.py, material.js), but kept
# in a separate section and counted separately from GROUPS.
# ---------------------------------------------------------------------------

MATERIAL_GENERATOR_REFERENCE = {
    'kind': 'implemented-opencloud-material-generator',
    'implemented': True,
    'service': 'Roblox Open Cloud Material Generation (Generative AI)',
    'server': 'https://apis.roblox.com',
    'security': ['roblox-legacy-cookie (.ROBLOSECURITY)', 'roblox-api-key (x-api-key)'],
    'tags': ['Generative AI'],
    'stability': {
        'x-roblox-stability': 'EXPERIMENTAL',
        'x-roblox-engine-usability': '{apiKeyWithHttpService: false}',
        'firstPartyOAuthOnly': True,
    },
    'docs': 'https://create.roblox.com/docs/cloud/reference/features/generative-ai#MaterialGeneration_*',
    'local_routes': {
        'generate': 'POST /api/material/generate',
        'status': 'POST /api/material/status',
        'upload': 'POST /api/material/upload',
        'upload-status': 'POST /api/material/upload-status',
        'preview': 'POST /api/material/preview → GET /api/material/map/<token>',
        'local-fallback': 'POST /api/material/local → GET /api/material/map-file/<token>/<kind>.png',
        'apply': 'POST /api/material/apply',
    },
    'summary': 'Open Cloud Generative AI material-generation endpoints observed in the Roblox Open Cloud OpenAPI specification and implemented in roblox-studio-web: the backend calls generate/status/upload/upload-status with an API key first and .ROBLOSECURITY cookie fallback, proxies temporary CDN map previews, offers a local procedural PNG fallback (material.js dialog), and applies the resulting maps as a MaterialVariant to the selected Part.',
    'endpoints': [
        {
            'id': 'material-generation-generate-material-async',
            'name': 'Generate material async',
            'method': 'POST',
            'url': 'https://apis.roblox.com/material-generation/v2/generate-material-async',
            'auth': {
                'type': 'any',
                'ways': [{'type': 'cookie', 'cookie': '.ROBLOSECURITY'}, {'type': 'api-key', 'header': 'x-api-key'}],
            },
            'scope': 'asset-generation:write',
            'rate_limit': '60/min',
            'local_route': 'POST /api/material/generate',
            'body': {
                'operationId': 'uuid (returned in response)',
                'textPrompt': 'string|null',
                'samples': 'int32|null',
            },
            'response': {'operationId': 'uuid', 'error': 'TextToImagePublicError|null', 'filteredText': 'string|null'},
            'statuses': [200, 400, 401, 403, 429, 500, 503],
            'notes': [
                'Starts material generation; returns an operationId to poll.',
                'Called by POST /api/material/generate via _oc_dual (API key first, account cookie fallback); validates prompt (1..1000 chars) and samples (1..4, default 2).',
            ],
        },
        {
            'id': 'material-generation-get-generated-material',
            'name': 'Get generated material',
            'method': 'POST',
            'url': 'https://apis.roblox.com/material-generation/v2/get-generated-material',
            'auth': {
                'type': 'any',
                'ways': [{'type': 'cookie', 'cookie': '.ROBLOSECURITY'}, {'type': 'api-key', 'header': 'x-api-key'}],
            },
            'scope': 'asset-generation:read',
            'rate_limit': '600/min',
            'local_route': 'POST /api/material/status',
            'body': {'operationId': 'uuid'},
            'response': {
                'operationId': 'uuid',
                'status': 'Pending|Complete|Failed',
                'materials': '[GeneratedMaterial]|null',
                'error': 'TextToImagePublicError|null',
            },
            'statuses': [200, 400, 401, 403, 429, 500, 503],
            'notes': [
                'Polls generation status until Complete or Failed.',
                'Called by POST /api/material/status; HTTP 200 with an error object is treated as failure (_mat_reply/_mat_error_text localizes the errorCode).',
                'Temporary CDN URLs in materials are proxied by POST /api/material/preview and GET /api/material/map/<token> (HTTPS rbxcdn.com/*.rbxcdn.com allowlist including redirects, 8 MB/map, 32-entry/48 MB cache, signed URLs never logged).',
            ],
        },
        {
            'id': 'material-generation-upload-material-async',
            'name': 'Upload material async',
            'method': 'POST',
            'url': 'https://apis.roblox.com/material-generation/v2/upload-material-async',
            'auth': {
                'type': 'any',
                'ways': [{'type': 'cookie', 'cookie': '.ROBLOSECURITY'}, {'type': 'api-key', 'header': 'x-api-key'}],
            },
            'scope': 'asset-generation:write',
            'rate_limit': '60/min',
            'local_route': 'POST /api/material/upload',
            'body': {'operationId': 'uuid', 'sampleIds': '[int32]|null'},
            'response': {'operationId': 'uuid', 'error': 'TextToImagePublicError|null'},
            'statuses': [200, 400, 401, 403, 429, 500, 503],
            'notes': [
                'Uploads chosen generated material samples asynchronously.',
                'Called by POST /api/material/upload; validates operationId and a non-empty sampleIds list (1..16 ids, 0..1024).',
            ],
        },
        {
            'id': 'material-generation-get-uploaded-material',
            'name': 'Get uploaded material',
            'method': 'POST',
            'url': 'https://apis.roblox.com/material-generation/v2/get-uploaded-material',
            'auth': {
                'type': 'any',
                'ways': [{'type': 'cookie', 'cookie': '.ROBLOSECURITY'}, {'type': 'api-key', 'header': 'x-api-key'}],
            },
            'scope': 'asset-generation:read',
            'rate_limit': '600/min',
            'local_route': 'POST /api/material/upload-status',
            'body': {'operationId': 'uuid'},
            'response': {
                'operationId': 'uuid',
                'status': 'Pending|Complete|Failed',
                'materials': '[GeneratedMaterial]|null',
                'error': 'TextToImagePublicError|null',
            },
            'statuses': [200, 400, 401, 403, 429, 500, 503],
            'notes': [
                'Polls the upload status of an operation.',
                'Called by POST /api/material/upload-status; uploaded material URLs are rbxassetid://... ids that POST /api/material/apply writes to MaterialVariant ColorMap/NormalMap/MetalnessMap/RoughnessMap (or localmat:<token>:<kind> from the local fallback).',
            ],
        },
    ],
    'shared_types': {
        'GeneratedMaterial': {
            'colorMapUrl': 'string|null',
            'normalMapUrl': 'string|null',
            'metalnessMapUrl': 'string|null',
            'roughnessMapUrl': 'string|null',
        },
        'TextToImagePublicError': {'errorCode': 'TextToImagePublicErrorCode', 'message': 'string|null'},
        'TextToImagePublicErrorCode': [
            'Unknown',
            'GenerationNotEnabled',
            'NotAuthenticated',
            'BadRequestParamsOutOfRange',
            'TextToImageService',
            'TextFullyFiltered',
            'ImageModeration',
            'ImageFiltered',
            'TextFilterFailed',
            'InternalConfiguration',
            'AccountingUserHasNoBudget',
            'AccountingFailed',
            'RefillFailed',
            'MapGenerationFailed',
            'UploadFailed',
            'BadMimeType',
            'OperationDoesNotExist',
            'OperationNotComplete',
            'QuotaExceeded',
        ],
        'OperationStatus': ['Pending', 'Complete', 'Failed'],
    },
    'notes': [
        'Implemented in roblox-studio-web: backend routes in src/app/06-part.py (compiled into app.py), UI in material.js, MaterialVariant rendering/apply in src/app/01-usr-bin-env.py and 06-part.py; API key first, .ROBLOSECURITY cookie fallback via _oc_dual.',
        'The 4 upstream endpoints are counted separately (material_generator_endpoints=4, part of implemented_reference_endpoints); they are not part of the 8 catalogue groups / 59 grouped endpoints.',
        'When Roblox returns GenerationNotEnabled or another error, the dialog offers the local procedural fallback (POST /api/material/local); maps are stored in rsw_material_cache outside the repository and written as localmat:<token>:<kind>, which Roblox Studio itself does not render.',
        'POST /api/material/apply creates/updates MaterialService + MaterialVariant in place by Name with explicit prop_types in the rbxl, sets MaterialVariantSerialized and BaseMaterial on the selected Part, and records collab undo/redo.',
    ],
}

# ---------------------------------------------------------------------------
# Studio Assistant — internal Studio plugin API.
# Partially implemented in this repository: assistant.js preset
# roblox://studio-assistant + POST /api/assistant/chat text/thinking subset.
# Captured from a real Studio session (build 0.751.0.7511598) on 2026-12-23;
# full notes in docs/studio-reference/assistant-api.md. Kept separate from
# GROUPS and counted separately.
# ---------------------------------------------------------------------------

ASSISTANT_API_REFERENCE = {
    'kind': 'implemented-internal-studio-assistant',
    'implemented': True,
    'implemented_endpoint_ids': ['assistant-conversation'],
    'internal': True,
    'local_routes': {
        'chat': 'POST /api/assistant/chat (preset roblox://studio-assistant → _rbx_ai_chat)',
    },
    'service': 'Roblox Studio Assistant (built-in Studio plugin)',
    'captured_from': 'Roblox Studio 0.751.0.7511598, Assistant plugin OTA 25302 (AssistantVersion d22a128), mitmproxy capture 2026-12-23',
    'docs': 'docs/studio-reference/assistant-api.md',
    'base_url': 'https://apis.roblox.com/studio-assistant',
    'auth': {
        'type': 'cookie',
        'cookie': '.ROBLOSECURITY',
        'headers': ['X-CSRF-TOKEN', 'Roblox-Place-Id', 'Roblox-Universe-Id', 'PlayerCount', 'Requester'],
        'note': 'Studio session cookie from a signed-in Studio; internal/undocumented, not a public API key flow. Do not log or commit cookies/CSRF tokens.',
    },
    'summary': 'Endpoints used by Studio\'s built-in Assistant panel: it posts a conversation turn to an empty-200 ACK HTTP endpoint, receives streamed model/tool events as AssistantPlugin notifications over the shared realtime-signalr.roblox.com/userhub SignalR WebSocket, and saves threads separately. roblox-studio-web implements a text/thinking subset only: with the roblox://studio-assistant preset, POST /api/assistant/chat (_rbx_ai_chat) sends the captured conversation request using the signed-in .ROBLOSECURITY cookie and streams text_delta text from those SignalR notifications as text/plain. Tool execution/continuations, thread storage, skills, SSE/subagents and system-prompt are not implemented; they remain captured reference. Counted separately from group/endpoint totals (1 implemented endpoint).',
    'endpoints': [
        {
            'id': 'assistant-skills-assets-list',
            'implemented': False,
            'method': 'GET',
            'url': 'https://apis.roblox.com/studio-assistant/v1/skills/assets?limit=100',
            'evidence': 'captured',
            'response': {'assets': [], 'cursor': None},
            'notes': [
                'Cookie-authenticated; no X-CSRF-TOKEN/place headers on this GET. Plugin storage client also has POST/DELETE variants and sends Roblox-Api-Key there.'
            ],
        },
        {
            'id': 'assistant-conversation',
            'implemented': True,
            'local_route': 'POST /api/assistant/chat',
            'method': 'POST',
            'url': 'https://apis.roblox.com//studio-assistant/v1/conversation',
            'evidence': 'captured',
            'body': {
                'isDebugMode': 'boolean (true)',
                'threadId': 'uuid',
                'useAgenticMode': 'boolean (false on user turn, true on tool-result continuation)',
                'messageId': 'uuid',
                'requestId': 'uuid (new per POST; matches stream events)',
                'conversation': '{system, tools[42], llm_config, messages}',
                'newQuotaChecking': 'boolean (true)',
                'firstMessage': 'boolean (true on new user turn, false on tool-result continuation)',
            },
            'response': '200 OK, content-length: 0, empty body; streamed via SignalR notifications',
            'notes': [
                'Double slash in the URL is what the legacy URL builder sent; path is /studio-assistant/v1/conversation.',
                'conversation.tools entries are {name, description, input_schema}; llm_config was {"parallel_tool_calls":true,"model":"auto","max_tokens":16000,"thinking_mode":"auto"}.',
                'Tool result follow-up reuses threadId/messageId, sets firstMessage=false and useAgenticMode=true, appends assistant tool_use + user tool_result messages, and uses a new requestId.',
                'Implemented (text/thinking only) by _rbx_ai_chat in src/app/08-roblox-sometimes-serves.py, exposed as POST /api/assistant/chat when assistant.js preset roblox://studio-assistant is selected.',
                'Sent body keeps the captured shape: new threadId/messageId/requestId per request, useAgenticMode=false, firstMessage=true, conversation {system:"", tools:[], messages with text blocks, llm_config:{parallel_tool_calls:true, model:"auto", max_tokens:16000, thinking_mode:"auto"}}; system text is appended as <system_reminder> to the last user message and an attached image as a base64 image block.',
                'Response stream is text/plain: text_delta.text is yielded, thinking_delta yields U+001F (collapsed by the UI); json_delta/tool_use assembly, tool-result continuations, thread persistence and error event handling beyond a short message are not implemented.',
            ],
        },
        {
            'id': 'assistant-threads-upsert',
            'implemented': False,
            'method': 'POST',
            'url': 'https://apis.roblox.com/studio-assistant/v1/threads?placeId={placeId}',
            'evidence': 'captured',
            'body': {
                'threads': [
                    {
                        'threadId': 'uuid',
                        'title': 'string',
                        'isPinned': 'boolean',
                        'createdUtc': 'int ms',
                        'updatedUtc': 'int ms',
                        'lastActivityUtc': 'int ms',
                    }
                ]
            },
            'response': {},
            'notes': ['Upserts thread summary metadata; title is the first user message.'],
        },
        {
            'id': 'assistant-thread-messages-upload',
            'implemented': False,
            'method': 'POST',
            'url': 'https://apis.roblox.com/studio-assistant/v1/threads/{threadId}',
            'evidence': 'captured',
            'body': {
                'messages': [
                    {
                        'messageId': 'uuid',
                        'role': 'user|assistant',
                        'contents': '[{contentId, sequenceNumber, mcpContent, createdUtc, updatedUtc, mcpVersion}]',
                        'metadata': '"[]" string',
                        'createdUtc': 'int ms',
                        'updatedUtc': 'int ms',
                        'threadId': 'uuid',
                    }
                ]
            },
            'response': {},
            'notes': [
                'mcpContent is a JSON string; text/thinking carry _meta.roblox_studio_assistant; tool_use/tool_result use MCP-style shapes (toolUseId camelCase, tool name without studio_ prefix).'
            ],
        },
        {
            'id': 'assistant-storage-openapi-client',
            'implemented': False,
            'method': 'GET|POST|DELETE',
            'url': 'https://apis.roblox.com/studio-assistant/v1/threads[/{threadId}[/messages]], /v1/skills/assets[/{assetId}]',
            'evidence': 'plugin-source-only',
            'response': 'not captured',
            'notes': [
                'From OpenApiMcpAssistantStorageApi strings; includes GET /v1/threads?placeId=&cursor=&limit=, DELETE /v1/threads/{threadId}, GET/POST messages, GET/POST/DELETE skills assets with Roblox-Api-Key header.'
            ],
        },
        {
            'id': 'assistant-conversation-sse',
            'implemented': False,
            'method': 'POST',
            'url': 'https://apis.roblox.com/studio-assistant/v1/conversation:sse',
            'evidence': 'plugin-source-only',
            'response': 'not captured (FFlagAssistantUseNewOpenAPIClients2 was false in this build)',
            'notes': ['OpenAPI SSE variant; also subagent-conversation and subagent-conversation:sse.'],
        },
        {
            'id': 'assistant-system-prompt',
            'implemented': False,
            'method': 'POST',
            'url': 'https://apis.roblox.com/studio-assistant/v1/system-prompt',
            'evidence': 'plugin-source-only',
            'response': 'not captured',
            'notes': ['SystemPromptRequest / postGetSystemPromptV1SystemPromptPostAsync.'],
        },
    ],
    'stream': {
        'transport': 'SignalR JSON over existing wss://realtime-signalr.roblox.com/userhub/?id=... WebSocket (authenticated Studio session)',
        'framing': 'JSON messages delimited by 0x1e; client handshake {"protocol":"json","version":1}; assistant frames are type=1 target="notification" with arguments ["AssistantPlugin", "<json string>", "0"]',
        'inner_envelope': {
            'event': '{type, ...payload}',
            'sequenceNumber': '0-based int, +1 per event for the response; gaps trigger recovery logic',
            'requestId': 'matches requestId of the POST /conversation',
            'RealtimeMessageIdentifier': 'string of digits (server message id)',
        },
        'events': [
            {
                'type': 'message_start',
                'payload': '{"message":{"role":"assistant","content":[]},"metadata":{"agenticMode":true,"modelName":"Assistant/..."}}',
            },
            {
                'type': 'content_start',
                'payload': '{"contentId":int,"contentBlock":{type:"text"|"thinking"|"tool_use", ...}}',
            },
            {
                'type': 'content_delta',
                'payload': '{"contentId":int,"delta":{type:"text_delta"|"thinking_delta"|"json_delta", ...}}',
            },
            {'type': 'content_end', 'payload': '{"contentId":int}'},
            {'type': 'message_delta', 'payload': '{"delta":{"stopReason":"tool_use"|"message_end"|...}}'},
            {'type': 'message_stop', 'payload': '{} (terminal)'},
        ],
        'stop_reasons': [
            'tool_use',
            'message_end',
            'end_turn',
            'pause_turn',
            'max_tokens',
            'token_limit',
            'stop_sequence',
            'refusal',
            'safety_filter',
        ],
        'notes': [
            'delta types observed: {"type":"text_delta","text":"..."}, {"type":"thinking_delta","thinking":"...","signature":"..."}, {"type":"json_delta","jsonDelta":"<partial JSON>"}; adapter maps Anthropic input_json_delta/partial_json to json_delta/jsonDelta.',
            'Tool call: stream ends with stopReason tool_use; Studio executes the tool locally, then POSTs the tool_result continuation.',
            'Error events seen only in plugin strings: stream_error, error (error.detail), input_token_limit_error, user_cancelled, client_error.',
        ],
    },
    'conversation_block_types': [
        '{"type":"text","text":"..."}',
        '{"type":"thinking","thinking":"...","signature":""}',
        '{"type":"tool_use","id":"call_...","name":"studio_...","input":{...}}',
        '{"type":"tool_result","startTime":ms,"name":"studio_...","startTimeAfterConfirmation":ms,"isError":bool,"id":"call_...","content":[{"type":"text","text":"..."}]}',
        '{"type":"image","source":{"type":"base64","media_type":"...","data":"..."}} (converter support; not captured)',
    ],
    'tools': [
        'studio_upload_image',
        'studio_search_game_tree',
        'studio_script_search',
        'studio_skill',
        'studio_multi_edit',
        'studio_get_console_output',
        'studio_user_mouse_input',
        'studio_auto_setup_avatar',
        'studio_from_history',
        'studio_complete_todo_items',
        'studio_ask_questions',
        'studio_execute_luau',
        'studio_inspect_instance',
        'studio_store_image',
        'studio_http_get',
        'studio_character_navigation',
        'studio_list_plugin_actions',
        'studio_list_plugin_guis',
        'studio_save_place',
        'studio_script_read',
        'studio_generate_animation_from_video',
        'studio_start_stop_play',
        'studio_create_skill',
        'studio_subagent',
        'studio_get_studio_state',
        'studio_generate_texture',
        'studio_generate_scene',
        'studio_open_plugin',
        'studio_script_grep',
        'studio_wait_job_finished',
        'studio_generate_procedural_model',
        'studio_generate_animation',
        'studio_segment_mesh',
        'studio_update_plan',
        'studio_generate_material',
        'studio_generate_avatar',
        'studio_user_keyboard_input',
        'studio_video_capture',
        'studio_generate_mesh',
        'studio_search_asset',
        'studio_edit_skill',
        'studio_insert_asset',
    ],
    'notes': [
        'Partially implemented in roblox-studio-web: only assistant-conversation (text/thinking streaming) is called, by POST /api/assistant/chat when the roblox://studio-assistant preset is selected; it is counted as assistant_implemented_endpoints=1 / implemented_reference_endpoints, separate from the 8 groups / 59 grouped endpoints.',
        'Not called / reference-only: skills assets, thread upsert/upload/storage, SSE/subagent variants and system-prompt; none of the 42 Studio tools is executed.',
        'Internal/undocumented: requires a signed-in Studio session cookie and may change without notice.',
        'Full request/response schemas, all 42 tools, thread storage examples and capture notes: docs/studio-reference/assistant-api.md.',
        'The plugin bundle also references a generic internal OpenAPI client (POST /api/v1/responses, GET /api/v1/responses/{responseId}, headers robloxctx-rcc, roblox-universe-id, robloxctx-authenticated-userid, roblox-place-id, roblox-game-id, idempotency-key); not observed in Assistant traffic.',
        'Panel visibility in this build was gated by StudioAppSettings FFlagStudioRaiseAssistantVisibility (false by default; set true in local cache to open the panel during capture).',
    ],
}

# ---------------------------------------------------------------------------
# Markdown rendering
# ---------------------------------------------------------------------------


def _cell(value):
    return str(value).replace('|', '\\|').replace('\n', ' ')


def _schema_type(sc, depth=0):
    if not isinstance(sc, dict):
        return str(sc)
    t = str(sc.get('type', 'any'))
    if t == 'object' and sc.get('fields') and depth < 2:
        inner = ', '.join(f'{k}: {_schema_type(v, depth + 1)}' for k, v in sc['fields'].items())
        return '{' + inner + '}'
    if t == 'array' and sc.get('items') is not None:
        return '[' + _schema_type(sc['items'], depth + 1) + ']'
    return t


def _field_meta(meta):
    bits = []
    if isinstance(meta, dict):
        bits.append('required' if meta.get('required') else 'optional')
        if meta.get('values'):
            bits.append('values: ' + ', '.join(str(v) for v in meta['values']))
        if meta.get('note'):
            bits.append(str(meta['note']))
    parts = '; '.join(bits)
    return (meta.get('type', 'any') if isinstance(meta, dict) else str(meta)) + (f' ({parts})' if parts else '')


def _emit_fields(out, fields, prefix='', indent=''):
    if not isinstance(fields, dict):
        return
    for name, meta in fields.items():
        full = prefix + name
        out.append(f"{indent}- `{full}` — {_field_meta(meta)}")
        if isinstance(meta, dict) and isinstance(meta.get('fields'), dict):
            _emit_fields(out, meta['fields'], full + '.', indent + '  ')


def _auth_text(auth):
    t = auth.get('type')
    if t == 'none':
        txt = 'none'
    elif t == 'cookie':
        txt = 'cookie (`Cookie: .ROBLOSECURITY`)' + ('' if auth.get('required', True) else ' optional')
    elif t == 'api-key':
        txt = 'API key (`x-api-key`)' + ('' if auth.get('required', True) else ' optional')
    elif t == 'bearer':
        txt = 'Bearer (`Authorization: Bearer <token>`)' + ('' if auth.get('required', True) else ' optional')
    elif t == 'header':
        txt = f"header `{auth.get('header')}`" + ('' if auth.get('required', True) else ' optional')
    elif t == 'any':
        txt = ' OR '.join(_auth_text(w) for w in auth.get('ways') or [])
    else:
        txt = str(t)
    if auth.get('note'):
        txt += ' — ' + str(auth['note'])
    return txt


def _endpoint_md(out, idx, e):
    a = out.append
    a(f"### {idx}. `{e['id']}` — {e['name']}")
    a('')
    a(f"- **Method:** `{e['method']}`")
    a(f"- **URL template:** `{e['url']}`")
    a(f"- **Auth:** {_auth_text(e['auth'])}")
    a(f"- **Callers:** " + (', '.join(f'`{c}`' for c in e['callers']) or '—'))
    if e.get('timeout_seconds') is not None:
        a(f"- **Timeout:** {e['timeout_seconds']} s")
    if e.get('statuses'):
        a('- **Observed / handled HTTP statuses:** ' + ', '.join(f'`{s}`' for s in e['statuses']))
    req = e['request']
    if req.get('headers'):
        a('- **Request headers:**')
        _emit_fields(out, req['headers'], indent='  ')
    if req.get('query'):
        a('- **Query parameters:**')
        _emit_fields(out, req['query'], indent='  ')
    a(f"- **Request body kind:** `{req.get('body_kind', 'none')}`")
    if req.get('body_note'):
        a(f"- **Request body:** {req['body_note']}")
    if req.get('body_fields'):
        a('- **Request body fields:**')
        _emit_fields(out, req['body_fields'], indent='  ')
    if req.get('multipart'):
        a('- **Multipart parts:**')
        for part in req['multipart']:
            desc = part.get('description', '')
            ct = f", Content-Type `{part['content_type']}`" if part.get('content_type') else ''
            fn = f", filename `{part['filename']}`" if part.get('filename') else ''
            a(f"  - `{part['name']}`{fn}{ct} — {desc}")
            if part.get('fields'):
                _emit_fields(out, part['fields'], prefix=part['name'] + '.', indent='    ')
    resp = e.get('response')
    if resp is not None:
        a(
            f"- **Response schema:** `{_schema_type(resp)}`"
            + (f"; Content-Type `{e['response_content_type']}`" if e.get('response_content_type') else '')
        )
        if isinstance(resp, dict) and isinstance(resp.get('fields'), dict):
            a('- **Response fields:**')
            _emit_fields(out, resp['fields'], indent='  ')
        if resp.get('note'):
            a(f"- **Response note:** {resp['note']}")
    if e.get('response_note'):
        a(f"- **Response handling:** {e['response_note']}")
    if e.get('used_response_fields'):
        a('- **Used response fields:** ' + ', '.join(f'`{u}`' for u in e['used_response_fields']))
    if e.get('fallbacks'):
        a('- **Fallbacks:**')
        for fb in e['fallbacks']:
            a(f"  - `{fb.get('id', '?')}` — {fb.get('when', '')}")
    else:
        a('- **Fallbacks:** none')
    if e.get('notes'):
        a('- **Notes:**')
        for n in e['notes']:
            a(f'  - {n}')
    a('')


def build_markdown(data):
    out = []
    a = out.append
    a('# roblox-studio-web — external API dump')
    a('')
    a(
        '> Generated from the curated catalogue in `tools/dump_roblox_api.py`. Do not edit by hand: edit the generator and re-run it.'
    )
    a('> Machine-readable copy: `docs/roblox-api.json`. Local Flask routes: [`api-dump.md`](api-dump.md).')
    a('')
    counts = data['counts']
    a(
        f"- Catalogue groups: **{len(data['groups'])}**, external endpoints: **{counts['endpoints']}**; "
        f"implemented separate-section endpoints: **{counts['implemented_reference_endpoints']}** "
        f"(Material Generator **{counts['material_generator_endpoints']}**, Studio Assistant "
        f"**{counts['assistant_implemented_endpoints']}** of **{counts['assistant_reference_endpoints']}**); "
        f"total external endpoints including them: **{counts['total_external_endpoints']}**"
    )
    a(f"- Application base URL in local docs: `{data['base_url']}`")
    a(
        f"- Scope: HTTP calls made by this repository at runtime, in frontend JS, standalone helper scripts, Android sources, maintenance scripts and CI. "
        f"The **{len(data['groups'])}** catalogue groups / **{counts['endpoints']}** grouped endpoints cover the general catalogued calls. "
        f"Implemented reference APIs are kept in separate sections at the end and counted separately: Material Generator "
        f"(**{counts['material_generator_endpoints']}** Open Cloud endpoints) and the implemented Studio Assistant conversation endpoint "
        f"plus SignalR stream (**{counts['assistant_implemented_endpoints']}** of **{counts['assistant_reference_endpoints']}** captured endpoints). "
        'Native Roblox Studio executable strings and non-implemented reference endpoints are kept in separate sections and are not repository calls.'
    )
    a(
        '- URLs are templates: `{...}` marks path/query placeholders, `[&...]` optional parameters. Credentials are sent only to the stated host; '
        'responses are JSON unless Content-Type says otherwise.'
    )
    a('')
    a('## Credentials')
    a('')
    for cred in data['credentials']:
        a(f"### `{cred['id']}` — {cred['name']}")
        a('')
        a(f"- Stored in: {', '.join('`' + x + '`' for x in cred['stored_in'])}")
        a(f"- Format: `{json.dumps(cred['format'], ensure_ascii=False)}`")
        a(f"- Header: `{cred['http_header']}`")
        a(f"- Used for: {', '.join(cred['used_for'])}")
        a(f"- Never: {cred['never']}")
        a('')
    a('## Assistant provider presets')
    a('')
    a(
        'The assistant base URL is configurable; the frontend offers these presets (`assistant.js`) and always calls '
        '`{base_url}/models` and `{base_url}/chat/completions` with OpenAI-compatible JSON.'
    )
    a('')
    a('| Provider | Base URL | Default |')
    a('|---|---|---|')
    for p in data.get('assistant_presets', []):
        a(f"| {p['name']} | `{p['base_url']}` | {'yes' if p.get('default') else 'no'} |")
    a('')
    a('## Summary')
    a('')
    a('| Group | Endpoints |')
    a('|---|---:|')
    for g in data['groups']:
        a(f"| {g['name']} | {len(g['endpoints'])} |")
    a(f"| Material Generator (implemented reference, separate section) | {counts['material_generator_endpoints']} |")
    a(
        f"| Studio Assistant API (internal; implemented {counts['assistant_implemented_endpoints']} of {counts['assistant_reference_endpoints']}, separate section) | {counts['assistant_implemented_endpoints']} |"
    )
    a(f"| Native Studio exe strings (separate) | {counts['native_strings']} listed strings |")
    a('')
    a(
        f"Implemented separate-section endpoints: **{counts['implemented_reference_endpoints']}**; "
        f"total external endpoints including them: **{counts['total_external_endpoints']}**."
    )
    a('')
    a('## Workflows — local route ↔ external endpoint')
    a('')
    a(
        'Each workflow maps a local Flask route to the external endpoint IDs it calls. Workflow endpoints are the same curated endpoints listed in the groups and separate implemented-reference sections of this document; they are not counted twice.'
    )
    a('')
    for w in data.get('workflows', []):
        a(f"### {w['id']} — {w['name']}")
        a('')
        a(w['summary'])
        a('')
        a('| Local route | External endpoint(s) | Notes |')
        a('|---|---|---|')
        for step in w['steps']:
            a(f"| `{step['local_route']}` | {', '.join('`' + x + '`' for x in step['external'])} | {step['note']} |")
        a('')
    for gi, g in enumerate(data['groups'], 1):
        a(f"## {gi}. {g['name']}")
        a('')
        a(g['summary'])
        a('')
        for ei, e in enumerate(g['endpoints'], 1):
            _endpoint_md(out, f'{gi}.{ei}', e)
    a('## Native Roblox Studio executable strings (not repository HTTP calls)')
    a('')
    a(
        '> **Separate category — `kind: native-studio-exe-string`.** These strings were extracted from `RobloxStudioBeta.exe`; '
        'they show an endpoint exists in that Studio build, not how Studio calls it (host, verb, body and auth are implicit or legacy). '
        'They are **not** calls executed by roblox-studio-web. Unverified strings can be dead code. '
        'See [`studio-reference/web-endpoints.md`](studio-reference/web-endpoints.md) for the fuller raw index.'
    )
    a('')
    a(f"- Source: {data['native_studio']['source']}")
    a(f"- Status: {data['native_studio']['status']}")
    if data['native_studio'].get('verified_by_capture'):
        a('- Confirmed by network capture:')
        for x in data['native_studio']['verified_by_capture']:
            a(f'  - `{x}`')
    a('')
    for ng in data['native_studio']['groups']:
        a(f"### {ng['name']}")
        a('')
        for s in ng['strings']:
            a(f'- `{s}`')
        a('')
    mgr = data.get('material_generator_reference')
    if mgr:
        if mgr.get('implemented'):
            a('## Material Generator (Open Cloud Generative AI — implemented; separate from grouped counts)')
            a('')
            a(
                '> **Implemented in roblox-studio-web.** The backend calls these Open Cloud Generative AI endpoints with an API key first and `.ROBLOSECURITY` cookie fallback; '
                'it also provides a local procedural fallback and applies the resulting maps as a MaterialVariant to the selected Part. '
                f"Not counted in the {len(data['groups'])} groups / {counts['endpoints']} grouped endpoints; counted separately in `counts.implemented_reference_endpoints`."
            )
        else:
            a('## Material Generator (reference only — not implemented; not repository calls)')
            a('')
            a(
                '> **Not implemented in roblox-studio-web and not called by it.** Listed only as reference documentation because the Roblox Open Cloud spec exposes these Generative AI endpoints. Not counted in the endpoint/group totals.'
            )
        a('')
        a(f"- Service: {mgr['service']}")
        a(f"- Server: {mgr['server']}")
        a(f"- Security: {', '.join(mgr['security'])}")
        a(f"- Tags: {', '.join(mgr['tags'])}")
        a(f"- Stability: {json.dumps(mgr['stability'], ensure_ascii=False)}")
        a(f"- Docs: {mgr['docs']}")
        a('- User guide (Russian): [`material-generator.md`](material-generator.md)')
        for label, route in (mgr.get('local_routes') or {}).items():
            a(f"- Local route `{label}`: `{route}`")
        a('')
        a(mgr['summary'])
        a('')
        if mgr.get('implemented'):
            a('| Endpoint | Method | URL | Scope | Rate limit | Local route |')
            a('|---|---|---|---|---|---|')
            for ep_ in mgr['endpoints']:
                a(
                    f"| `{ep_['id']}` | `{ep_['method']}` | `{ep_['url']}` | {ep_['scope']} | {ep_['rate_limit']} | `{ep_.get('local_route', '—')}` |"
                )
            a('')
            a('### Endpoints')
            a('')
            for ep_ in mgr['endpoints']:
                a(f"#### `{ep_['id']}` — {ep_['name']}")
                a('')
                a(f"- **Method:** `{ep_['method']}`")
                a(f"- **URL:** `{ep_['url']}`")
                if ep_.get('local_route'):
                    a(f"- **Local route:** `{ep_['local_route']}`")
                a(f"- **Auth:** {_auth_text(ep_['auth'])}")
                a(f"- **Scope:** `{ep_['scope']}`; **Rate limit:** {ep_['rate_limit']}")
                a(f"- **Request body:** `{json.dumps(ep_['body'], ensure_ascii=False)}`")
                a(f"- **Response:** `{json.dumps(ep_['response'], ensure_ascii=False)}`")
                if ep_.get('statuses'):
                    a('- **Observed / handled HTTP statuses:** ' + ', '.join(f'`{s}`' for s in ep_['statuses']))
                a('- **Notes:**')
                for n in ep_.get('notes', []):
                    a(f'  - {n}')
                a('')
        else:
            a('| Endpoint | Method | Scope | Rate limit |')
            a('|---|---|---|---|')
            for ep_ in mgr['endpoints']:
                a(f"| `{ep_['id']}` | `{ep_['method']}` | {ep_['scope']} | {ep_['rate_limit']} |")
            a('')
        a('### Shared types')
        a('')
        for name, fields in mgr['shared_types'].items():
            if isinstance(fields, dict):
                inner = ', '.join(f'{k}: {v}' for k, v in fields.items())
                a(f"- **{name}** — {{{inner}}}")
            else:
                a(f"- **{name}** — `{', '.join(fields)}`")
        a('')
        a('### Notes')
        a('')
        for n in mgr['notes']:
            a(f'- {n}')
        a('')
    asst = data.get('assistant_api_reference')
    if asst:
        implemented_ids = set(
            asst.get('implemented_endpoint_ids') or [ep_['id'] for ep_ in asst['endpoints'] if ep_.get('implemented')]
        )
        if asst.get('implemented'):
            a('## Studio Assistant API (internal Studio API — implemented text subset; separate from grouped counts)')
            a('')
            a(
                '> **Internal Studio-only API, partially implemented in roblox-studio-web.** The chat route posts the captured conversation request using the signed-in `.ROBLOSECURITY` session cookie and streams text/thinking from the SignalR userhub notifications; it is undocumented and may change without notice. '
                'Only `assistant-conversation` is implemented; the remaining endpoints and tools are reference-only. '
                f"Not counted in the {len(data['groups'])} groups / {counts['endpoints']} grouped endpoints; counted separately in `counts.implemented_reference_endpoints`."
            )
        else:
            a('## Studio Assistant API (internal Studio reference only — not implemented; not repository calls)')
            a('')
            a(
                '> **Internal Studio-only API, not called by roblox-studio-web.** Captured from a real Studio session for reference; '
                'it uses the `.ROBLOSECURITY` session cookie, is undocumented and may change without notice. Not counted in the endpoint/group totals.'
            )
        a('')
        a(f"- Service: {asst['service']}")
        a(f"- Captured from: {asst['captured_from']}")
        a(f"- Base URL: `{asst['base_url']}`")
        a(
            f"- Auth: {asst['auth']['type']} (`{asst['auth']['cookie']}`), headers: {', '.join('`' + x + '`' for x in asst['auth']['headers'])}"
        )
        a(f"- Full notes: `{asst['docs']}`")
        for label, route in (asst.get('local_routes') or {}).items():
            a(f"- Local route `{label}`: `{route}`")
        if asst.get('implemented_endpoint_ids'):
            a('- Implemented endpoint id(s): ' + ', '.join(f'`{x}`' for x in asst['implemented_endpoint_ids']))
        a('')
        a(asst['summary'])
        a('')
        if asst.get('implemented'):
            a('| Endpoint | Method | URL | Evidence | Implementation |')
            a('|---|---|---|---|---|')
            for ep_ in asst['endpoints']:
                method = ep_['method'].replace('|', ' / ')
                if ep_['id'] in implemented_ids or ep_.get('implemented'):
                    impl = 'implemented'
                    if ep_.get('local_route'):
                        impl += f" → `{ep_['local_route']}`"
                else:
                    impl = 'reference only'
                a(f"| `{ep_['id']}` | `{method}` | `{ep_['url']}` | {ep_['evidence']} | {impl} |")
            a('')
            a('### Implemented subset in roblox-studio-web')
            a('')
            a(
                '- Local route: `POST /api/assistant/chat` (`assistant.js` preset `roblox://studio-assistant`) → `_rbx_ai_chat` in `src/app/08-roblox-sometimes-serves.py` (compiled into `app.py`).'
            )
            a(
                '- Auth/transport: `.ROBLOSECURITY` cookie; opens the raw RFC 6455 WebSocket to `wss://realtime-signalr.roblox.com/userhub/` (fallback `/userhub`) with JSON protocol handshake, TLS 1.2 and neutral-SNI (`apis.roblox.com`) fallbacks, then POSTs the captured conversation request and reads `AssistantPlugin` notifications matching `requestId` in `sequenceNumber` order.'
            )
            a(
                '- Output: text/plain response yielding `text_delta.text`; `thinking_delta` yields U+001F (used by the UI as a thinking marker); HTTP failures or stream error events become a short error message.'
            )
            a(
                '- Not implemented: `json_delta`/`tool_use` assembly, tool execution and `tool_result` continuations, thread/message storage, skills assets, SSE/subagent/system-prompt endpoints and the 42 Studio tools.'
            )
            a('')
        else:
            a('| Endpoint | Method | URL | Evidence |')
            a('|---|---|---|---|')
            for ep_ in asst['endpoints']:
                method = ep_['method'].replace('|', ' / ')
                a(f"| `{ep_['id']}` | `{method}` | `{ep_['url']}` | {ep_['evidence']} |")
            a('')
        conv = next((x for x in asst['endpoints'] if x['id'] == 'assistant-conversation'), None)
        if conv:
            a('### Conversation request fields (captured)')
            a('')
            for k, v in conv['body'].items():
                a(f'- `{k}` — {v}')
            a('')
        stream = asst.get('stream')
        if stream:
            a('### Stream delivery (SignalR notifications)')
            a('')
            a(f"- Transport: {stream['transport']}")
            a(f"- Framing: {stream['framing']}")
            a('- Inner envelope:')
            for k, v in stream['inner_envelope'].items():
                a(f'  - `{k}` — {v}')
            a('')
            a('| Event `type` | Payload |')
            a('|---|---|')
            for ev in stream['events']:
                payload = ev['payload'].replace('|', '\\|')
                a(f"| `{ev['type']}` | `{payload}` |")
            a('')
            a(f"- Stop reasons seen/mapped: {', '.join('`' + x + '`' for x in stream['stop_reasons'])}")
            for n in stream.get('notes', []):
                a(f'- {n}')
            a('')
        a('### Conversation content block types')
        a('')
        for b in asst.get('conversation_block_types', []):
            a(f'- `{b}`')
        a('')
        a(
            f"### Tool catalog ({len(asst['tools'])} tools, sent by Studio on every conversation request; reference only — none executed here)"
        )
        a('')
        a(', '.join('`' + t + '`' for t in asst['tools']))
        a('')
        a('### Notes')
        a('')
        for n in asst['notes']:
            a(f'- {n}')
        a('')
    return '\n'.join(out).rstrip() + '\n'


def _implemented_reference_count(ref):
    if not ref or not ref.get('implemented'):
        return 0
    ids = ref.get('implemented_endpoint_ids')
    if ids is None:
        return len(ref.get('endpoints', []))
    return sum(1 for e in ref.get('endpoints', []) if e.get('implemented') or e.get('id') in ids)


def build_json():
    endpoints = sum(len(g['endpoints']) for g in GROUPS)
    native_strings = sum(len(g['strings']) for g in NATIVE_STUDIO['groups'])
    material_endpoints = (
        len(MATERIAL_GENERATOR_REFERENCE.get('endpoints', [])) if MATERIAL_GENERATOR_REFERENCE.get('implemented') else 0
    )
    assistant_endpoints = _implemented_reference_count(ASSISTANT_API_REFERENCE)
    implemented_reference = material_endpoints + assistant_endpoints
    return {
        'generator': 'tools/dump_roblox_api.py',
        'base_url': BASE_URL,
        'counts': {
            'groups': len(GROUPS),
            'endpoints': endpoints,
            'native_strings': native_strings,
            'implemented_reference_endpoints': implemented_reference,
            'material_generator_endpoints': material_endpoints,
            'assistant_implemented_endpoints': assistant_endpoints,
            'assistant_reference_endpoints': len(ASSISTANT_API_REFERENCE.get('endpoints', [])),
            'total_external_endpoints': endpoints + implemented_reference,
        },
        'credentials': CREDENTIALS,
        'assistant_presets': ASSISTANT_PRESETS,
        'groups': GROUPS,
        'native_studio': NATIVE_STUDIO,
        'workflows': WORKFLOWS,
        'material_generator_reference': MATERIAL_GENERATOR_REFERENCE,
        'assistant_api_reference': ASSISTANT_API_REFERENCE,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--md', default=str(ROOT / 'docs' / 'roblox-api.md'))
    ap.add_argument('--json', default=str(ROOT / 'docs' / 'roblox-api.json'))
    args = ap.parse_args()

    data = build_json()
    md = build_markdown(data)
    md_path, json_path = Path(args.md), Path(args.json)
    md_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text(md, encoding='utf-8')
    json_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(
        f"wrote {md_path} ({data['counts']['endpoints']} endpoints in {data['counts']['groups']} groups, "
        f"{data['counts']['implemented_reference_endpoints']} implemented reference endpoints, "
        f"{data['counts']['native_strings']} native strings) and {json_path}"
    )


if __name__ == '__main__':
    main()
