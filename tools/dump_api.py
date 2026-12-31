#!/usr/bin/env python3
"""Dump the HTTP API of roblox-studio-web from app.py (static analysis, no Flask import).

Usage:
    python3 tools/dump_api.py
    python3 tools/dump_api.py --md docs/api-dump.md --json docs/api-dump.json

For every @flask_app.route it records the methods, handler, docstring, request
fields detected in the code (JSON body / query / files), literal upstream URLs,
detected jsonify keys and status codes, and which frontend files call the path.
Only the standard library is used, like the rest of the project.
"""

import argparse
import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / 'app.py'
BASE_URL = 'http://127.0.0.1:47182'  # PORT in app.py (may shift by a few ports if busy)

JS_FILES = (
    'script.js',
    'cloud.js',
    'collab.js',
    'anim.js',
    'assistant.js',
    'plugins.js',
    'material.js',
    'script-pathfinding.js',
    'index.html',
)

GROUP_ORDER = (
    'Publishing',
    'Files & Places',
    'Roblox Account & Experiences',
    'Open Cloud (Toolbox & Experience)',
    'Scene & Instances',
    'Scene & Assets',
    'Avatars & Appearance',
    'Collab & Git',
    'Plugins',
    'Assistant',
    'Utility',
    'Static & Frontend',
)


def classify(path):
    if path in (
        '/',
        '/style.css',
        '/script.js',
        '/collab.js',
        '/cloud.js',
        '/plugins.js',
        '/assistant.js',
        '/material.js',
    ) or path.startswith(('/vendor/', '/icons/')):
        return 'Static & Frontend'
    if path.startswith('/api/publish'):
        return 'Publishing'
    if path.startswith('/api/collab'):
        return 'Collab & Git'
    if path.startswith('/api/assistant'):
        return 'Assistant'
    if path.startswith('/api/plugins'):
        return 'Plugins'
    if path.startswith(('/api/cloud/', '/api/toolbox')):
        return 'Open Cloud (Toolbox & Experience)'
    if path.startswith(('/api/roblox/avatar3d', '/api/roblox/play-avatar', '/api/outfit_item', '/api/tool_item')):
        return 'Avatars & Appearance'
    if path.startswith(('/api/roblox', '/api/studio')):
        return 'Roblox Account & Experiences'
    if path.startswith(
        ('/api/open', '/api/new', '/api/save', '/api/browse', '/api/recents', '/api/export', '/api/import')
    ):
        return 'Files & Places'
    if path.startswith('/api/material'):
        return 'Scene & Assets'
    if path.startswith(('/api/asset', '/api/cache', '/api/union_mesh')):
        return 'Scene & Assets'
    if path.startswith(
        (
            '/api/all_instances',
            '/api/scripts',
            '/api/gui_tree',
            '/api/tree',
            '/api/scene',
            '/api/proximity_prompts',
            '/api/spawn',
            '/api/instance',
            '/api/transform',
            '/api/particles',
            '/api/reparent',
            '/api/lighting',
        )
    ):
        return 'Scene & Instances'
    if path.startswith(('/api/status', '/api/log', '/api/class_meta', '/api/class_icons')):
        return 'Utility'
    return 'Scene & Instances'


def _call_name(node):
    try:
        return ast.unparse(node.func)
    except Exception:
        return ''


def _const_str(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def _assign_targets(node):
    if isinstance(node, ast.Assign):
        return [t.id for t in node.targets if isinstance(t, ast.Name)]
    if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
        return [node.target.id]
    return []


def _mentions_request(node, attr):
    """Does the expression contain request.<attr> (or request.json for attr='json')?"""
    for sub in ast.walk(node):
        if isinstance(sub, ast.Attribute) and sub.attr == attr:
            return True
    return False


def _merge_schema(a, b):
    if a is None or a == 'any':
        return b if b is not None else a
    if b is None or b == 'any':
        return a
    if a == b:
        return a
    if isinstance(a, dict) and isinstance(b, dict) and a.get('type') == b.get('type') == 'object':
        fields = dict(a.get('fields') or {})
        for k, v in (b.get('fields') or {}).items():
            fields[k] = _merge_schema(fields.get(k), v)
        return {'type': 'object', 'fields': fields}
    if isinstance(a, dict) and isinstance(b, dict) and a.get('type') == b.get('type') == 'array':
        return {'type': 'array', 'items': _merge_schema(a.get('items'), b.get('items'))}
    return 'any'


def _schema_of(node, var_schemas=None, depth=0):
    """Best-effort static schema of a response expression (JSON-friendly)."""
    if depth > 4 or node is None:
        return 'any'
    if isinstance(node, ast.Dict):
        fields = {}
        for k, v in zip(node.keys, node.values):
            key = _const_str(k)
            if key is not None:
                fields[key] = _schema_of(v, var_schemas, depth + 1)
        return {'type': 'object', 'fields': fields}
    if isinstance(node, (ast.List, ast.Tuple, ast.Set)):
        items = None
        for elt in node.elts:
            if isinstance(elt, ast.Starred):
                continue
            items = _merge_schema(items, _schema_of(elt, var_schemas, depth + 1))
        return {'type': 'array', 'items': items or 'any'}
    if isinstance(node, ast.Constant):
        v = node.value
        if isinstance(v, bool):
            return 'boolean'
        if isinstance(v, (int, float)):
            return 'number'
        if isinstance(v, str):
            return 'string'
        if v is None:
            return 'null'
        return 'any'
    if isinstance(node, ast.Name) and var_schemas and node.id in var_schemas:
        return var_schemas[node.id]
    if isinstance(node, ast.BoolOp):
        out = None
        for v in node.values:
            out = _merge_schema(out, _schema_of(v, var_schemas, depth + 1))
        return out or 'any'
    if isinstance(node, ast.IfExp):
        return _merge_schema(
            _schema_of(node.body, var_schemas, depth + 1), _schema_of(node.orelse, var_schemas, depth + 1)
        )
    if isinstance(node, ast.Call):
        fn = _call_name(node)
        if fn in ('int', 'float', 'len', 'round'):
            return 'number'
        if fn == 'bool':
            return 'boolean'
        if fn in ('str', 'json.dumps', '_json.dumps'):
            return 'string'
        if fn in ('list', 'sorted'):
            return {'type': 'array', 'items': 'any'}
        if fn == 'dict':
            return {'type': 'object', 'fields': {}}
    return 'any'


def _iter_own_statements(node):
    """Statements of a function, excluding nested function/class bodies."""
    stack = list(ast.iter_child_nodes(node))
    while stack:
        st = stack.pop()
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        if isinstance(st, ast.stmt):
            yield st
        stack.extend(ast.iter_child_nodes(st))


def _add_field(base, key, value):
    if not (isinstance(base, dict) and base.get('type') == 'object'):
        base = {'type': 'object', 'fields': {}}
    fields = dict(base.get('fields') or {})
    fields[key] = _merge_schema(fields.get(key), value)
    return {'type': 'object', 'fields': fields}


def _collect_var_schemas(node):
    schemas = {}
    for _ in range(3):  # propagate local dict/list variables in a few passes
        for st in _iter_own_statements(node):
            if isinstance(st, ast.Assign):
                schema = _schema_of(st.value, schemas)
                for target in st.targets:
                    if isinstance(target, ast.Name):
                        schemas[target.id] = _merge_schema(schemas.get(target.id), schema)
                    elif isinstance(target, ast.Subscript) and isinstance(target.value, ast.Name):
                        key = _const_str(target.slice)
                        if key is not None:
                            schemas[target.value.id] = _add_field(
                                schemas.get(target.value.id), key, _schema_of(st.value, schemas)
                            )
            elif isinstance(st, ast.AnnAssign) and isinstance(st.target, ast.Name) and st.value is not None:
                schemas[st.target.id] = _merge_schema(schemas.get(st.target.id), _schema_of(st.value, schemas))
    return schemas


def _classify_response_call(call, var_schemas, helper_shapes, var_responses=None):
    """Return a list of response descriptor dicts for a call expression."""
    fn = _call_name(call)
    if fn == 'jsonify':
        arg = call.args[0] if call.args else None
        schema = _schema_of(arg, var_schemas) if arg is not None else {'type': 'object', 'fields': {}}
        return [{'kind': 'json', 'schema': schema}]
    if fn == '_no_cache' and call.args:
        return _classify_response_expr(call.args[0], var_schemas, helper_shapes, var_responses)
    if fn in helper_shapes:
        out = []
        for desc in helper_shapes[fn]:
            d = dict(desc)
            # helper returns (jsonify(...), code): a caller may pass a literal code
            if d.get('status') == 'dynamic':
                if fn == '_cg_fail':
                    if (
                        len(call.args) >= 2
                        and isinstance(call.args[1], ast.Constant)
                        and isinstance(call.args[1].value, int)
                    ):
                        d['status'] = call.args[1].value
                    elif len(call.args) < 2:
                        d['status'] = 400
                else:
                    d['status'] = 200
            out.append(d)
        if out:
            return out
    if fn in ('Response', 'make_response'):
        is_stream = bool(call.args) and isinstance(call.args[0], (ast.Call, ast.GeneratorExp, ast.Yield))
        ctype = None
        resp_status = None
        for kw in call.keywords:
            if kw.arg == 'mimetype' and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                ctype = kw.value.value
            elif kw.arg == 'content_type' and isinstance(kw.value, ast.Constant):
                ctype = str(kw.value.value)
            elif kw.arg == 'status' and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, int):
                resp_status = kw.value.value
        first = call.args[0] if call.args else None
        if is_stream:
            kind = 'stream'
        elif ctype:
            texty = ctype.startswith('text/') or any(x in ctype for x in ('javascript', 'json', 'xml'))
            kind = 'text' if texty else 'binary'
        elif isinstance(first, ast.Constant) and isinstance(first.value, str):
            kind, ctype = 'text', 'text/html'
        elif isinstance(first, (ast.JoinedStr, ast.BinOp)):
            kind = 'text'
        elif isinstance(first, ast.Name) and any(x in first.id.lower() for x in ('raw', 'data', 'bytes', 'blob')):
            kind = 'binary'
        else:
            kind = 'response'
        desc = {'kind': kind, 'content_type': ctype}
        if resp_status is not None:
            desc['status'] = resp_status
        return [desc]
    if fn in ('send_from_directory', 'send_file'):
        return [{'kind': 'file'}]
    return []


def _classify_response_expr(expr, var_schemas, helper_shapes, var_responses=None):
    if expr is None:
        return [{'kind': 'empty'}]
    if isinstance(expr, ast.Call):
        got = _classify_response_call(expr, var_schemas, helper_shapes, var_responses)
        if got:
            return got
    if isinstance(expr, ast.Name) and var_responses and expr.id in var_responses:
        return [dict(d) for d in var_responses[expr.id]]
    if isinstance(expr, ast.Constant):
        return [{'kind': 'empty' if expr.value in (None, '') else 'text'}]
    # jsonify/Response hidden inside a conditional expression, etc.
    found = []
    for sub in ast.walk(expr):
        if isinstance(sub, ast.Call):
            got = _classify_response_call(sub, var_schemas, helper_shapes, var_responses)
            if got:
                found.extend(got)
    return found or [{'kind': 'unknown'}]


def _response_status(node):
    if node is None:
        return 200
    if isinstance(node, ast.Constant) and isinstance(node.value, int):
        return node.value
    return 'dynamic'


def _collect_var_responses(node, var_schemas, helper_shapes):
    responses = {}
    for _ in range(2):
        for st in _iter_own_statements(node):
            if isinstance(st, ast.Assign):
                descs = None
                if isinstance(st.value, ast.Call):
                    descs = _classify_response_call(st.value, var_schemas, helper_shapes, responses)
                elif isinstance(st.value, ast.Name) and st.value.id in responses:
                    descs = responses[st.value.id]
                if descs:
                    for target in st.targets:
                        if isinstance(target, ast.Name):
                            responses[target.id] = [dict(d) for d in descs]
            elif isinstance(st, ast.AnnAssign) and isinstance(st.target, ast.Name) and st.value is not None:
                if isinstance(st.value, ast.Call):
                    descs = _classify_response_call(st.value, var_schemas, helper_shapes, responses)
                    if descs:
                        responses[st.target.id] = [dict(d) for d in descs]
    return responses


def _dedupe_responses(responses):
    seen, out = set(), []
    for d in responses:
        key = (
            d.get('status'),
            d.get('kind'),
            d.get('content_type'),
            json.dumps(d.get('schema'), sort_keys=True, ensure_ascii=False),
        )
        if key in seen:
            continue
        seen.add(key)
        out.append(d)
    return out


def analyze_returns(node, source_lines, helper_shapes=None, is_route=True):
    helper_shapes = helper_shapes or {}
    var_schemas = _collect_var_schemas(node)
    var_responses = _collect_var_responses(node, var_schemas, helper_shapes)
    responses = []
    for st in _iter_own_statements(node):
        if not isinstance(st, ast.Return):
            continue
        value = st.value
        has_status = False
        status = 200
        if isinstance(value, ast.Tuple) and value.elts:
            payload = value.elts[0]
            status_node = value.elts[1] if len(value.elts) > 1 else None
            status = _response_status(status_node)
            has_status = True
        else:
            payload = value
        is_none = payload is None or (isinstance(payload, ast.Constant) and payload.value is None)
        if is_none:
            if not is_route:
                continue  # helper returning None is not an HTTP response
            descs = [{'kind': 'empty'}]
        else:
            descs = _classify_response_expr(payload, var_schemas, helper_shapes, var_responses)
            if descs == [{'kind': 'unknown'}] and not is_route:
                continue
        for d in descs:
            out = dict(d)
            if has_status:
                out['status'] = status if isinstance(status, int) else 'dynamic'
            elif d.get('status') is None:
                out['status'] = 200
            out['line'] = st.lineno
            responses.append(out)
    return _dedupe_responses(responses)


def _statuses_in(node):
    status = set()
    for sub in ast.walk(node):
        if isinstance(sub, ast.Return) and isinstance(sub.value, ast.Tuple):
            for elt in sub.value.elts[1:]:
                if isinstance(elt, ast.Constant) and isinstance(elt.value, int):
                    status.add(elt.value)
    return status


BUCKETS = ('json', 'query', 'files', 'form', 'headers')
_MISSING = object()
_BUILTIN_CONV = {'int': 'integer', 'float': 'number', 'bool': 'boolean', 'str': 'string'}
_ANN_TYPES = {
    'dict': 'object',
    'list': 'array',
    'tuple': 'array',
    'set': 'array',
    'str': 'string',
    'int': 'integer',
    'float': 'number',
    'bool': 'boolean',
}


def _merge_input_type(a, b):
    a, b = a or 'any', b or 'any'
    if a == 'any':
        return b
    if b == 'any':
        return a
    if a == b:
        return a
    if {a, b} == {'integer', 'number'}:
        return 'number'
    return 'any'


def _type_from_value(v):
    if isinstance(v, bool):
        return 'boolean'
    if isinstance(v, int):
        return 'integer'
    if isinstance(v, float):
        return 'number'
    if isinstance(v, str):
        return 'string'
    if isinstance(v, list):
        return 'array'
    if isinstance(v, dict):
        return 'object'
    return 'any'


def _literal(node, depth=0):
    """Small JSON-able literal (for defaults); returns (ok, value)."""
    if depth > 3 or node is None:
        return False, None
    if isinstance(node, ast.Constant):
        v = node.value
        if v is None or isinstance(v, (bool, int, float, str)):
            return True, v
        return False, None
    if (
        isinstance(node, ast.UnaryOp)
        and isinstance(node.op, ast.USub)
        and isinstance(node.operand, ast.Constant)
        and isinstance(node.operand.value, (int, float))
        and not isinstance(node.operand.value, bool)
    ):
        return True, -node.operand.value
    if isinstance(node, (ast.List, ast.Tuple)):
        out = []
        for e in node.elts:
            ok, v = _literal(e, depth + 1)
            if not ok:
                return False, None
            out.append(v)
        return True, out
    if isinstance(node, ast.Dict):
        out = {}
        for k, v in zip(node.keys, node.values):
            if k is None:
                return False, None
            ok1, kk = _literal(k, depth + 1)
            ok2, vv = _literal(v, depth + 1)
            if not ok1 or not ok2 or not isinstance(kk, str):
                return False, None
            out[kk] = vv
        return True, out
    return False, None


def _keys_for(node, lits):
    """String field names from a literal or a variable bound to string literals."""
    if isinstance(node, ast.Name):
        vals = lits.get(node.id)
        if vals:
            return sorted(v for v in vals if isinstance(v, str))
        return []
    ok, v = _literal(node)
    if ok and isinstance(v, str):
        return [v]
    if isinstance(node, ast.BoolOp) and isinstance(node.op, ast.Or):
        out = set()
        for v in node.values:
            out.update(_keys_for(v, lits))
        return sorted(out)
    return []


def _expr_origin(node, env):
    """Set of request data buckets an expression reads from (json/query/files/form/headers)."""
    if node is None:
        return None
    if isinstance(node, ast.Name):
        return set(env[node.id]) if node.id in env else None
    if isinstance(node, ast.BoolOp):
        out = set()
        for v in node.values:
            o = _expr_origin(v, env)
            if o:
                out |= o
        return out or None
    if isinstance(node, ast.IfExp):
        out = set()
        for v in (node.body, node.orelse):
            o = _expr_origin(v, env)
            if o:
                out |= o
        return out or None
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == 'request':
        if node.attr == 'json':
            return {'json'}
        return {'args': {'query'}, 'files': {'files'}, 'form': {'form'}, 'headers': {'headers'}}.get(node.attr)
    if isinstance(node, ast.Call):
        fn = _call_name(node)
        if fn in ('request.get_json', 'request.json'):
            return {'json'}
        if fn in ('dict', 'list') and node.args:
            return _expr_origin(node.args[0], env)
    if isinstance(node, ast.Await) and node.value is not None:
        return _expr_origin(node.value, env)
    return None


def _type_name_of_expr(node, tenv):
    if isinstance(node, ast.Name):
        if node.id in tenv:
            return tenv[node.id]
        return _BUILTIN_CONV.get(node.id)
    if isinstance(node, ast.Attribute):
        return _BUILTIN_CONV.get(node.attr)
    if isinstance(node, ast.Call):
        return _BUILTIN_CONV.get(_call_name(node))
    return None


def _const_strings(node):
    """Known string keys/values from module-level literal containers (dict keys, tuple/list items)."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return [node.value]
    if isinstance(node, (ast.List, ast.Tuple, ast.Set)):
        out = []
        for e in node.elts:
            ok, v = _literal(e)
            if ok and isinstance(v, str):
                out.append(v)
        return out or None
    if isinstance(node, ast.Dict):
        out = []
        for k in node.keys:
            ok, v = _literal(k) if k is not None else (False, None)
            if ok and isinstance(v, str):
                out.append(v)
        return out or None
    return None


def _module_const_map(tree):
    out = {}
    for st in tree.body:
        if isinstance(st, ast.Assign):
            targets = st.targets
        elif isinstance(st, ast.AnnAssign) and st.value is not None:
            targets = [st.target]
        else:
            continue
        vals = _const_strings(st.value)
        if vals is None:
            continue
        for t in targets:
            if isinstance(t, ast.Name):
                out[t.id] = vals
    return out


def _nested_defs(func):
    """Function definitions directly inside this function scope (not inside each other)."""
    out = {}
    stack = list(func.body)
    while stack:
        st = stack.pop()
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out[st.name] = st
            continue
        if isinstance(st, ast.ClassDef):
            continue
        stack.extend(ast.iter_child_nodes(st))
    return out


def _all_nested_defs(func):
    out = []
    stack = list(func.body)
    while stack:
        st = stack.pop()
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out.append(st)
            stack.extend(st.body)
        elif isinstance(st, ast.ClassDef):
            continue
        else:
            stack.extend(ast.iter_child_nodes(st))
    return out


class InputCollector:
    """Collects structured request fields for one route, following helper calls."""

    def __init__(self, helpers, parents, const_map=None):
        self.helpers = helpers
        self.parents = parents
        self.const_map = const_map or {}
        self.fields = {b: {} for b in BUCKETS}
        self.active = set()

    def record(self, bucket, name, typ='any', default=_MISSING, required=False, note=None):
        if not isinstance(name, str) or not name:
            return
        base = self.fields.setdefault(bucket, {})
        if typ in (None, 'any'):
            if bucket in ('query', 'form', 'headers', 'path'):
                typ = 'string'
            elif bucket == 'files':
                typ = 'file'
            else:
                typ = 'any'
        cur = base.get(name)
        if cur is None:
            meta = {'type': typ, 'required': bool(required)}
            if default is not _MISSING:
                meta['default'] = default
            if note:
                meta['note'] = note
            base[name] = meta
            return
        cur['type'] = _merge_input_type(cur['type'], typ)
        cur['required'] = cur['required'] and bool(required)
        if 'default' not in cur and default is not _MISSING:
            cur['default'] = default
        if note and not cur.get('note'):
            cur['note'] = note

    def _hint(self, node):
        """Type/default from the immediate parent expression (default, int(), == const, or []...)."""
        typ, default = 'any', _MISSING
        cur = node
        for _ in range(5):
            par = self.parents.get(id(cur))
            if par is None:
                break
            if isinstance(par, ast.BoolOp) and isinstance(par.op, ast.Or) and any(v is cur for v in par.values):
                for v in par.values:
                    if v is cur:
                        continue
                    ok, val = _literal(v)
                    if ok and val is not None:
                        if default is _MISSING:
                            default = val
                        typ = _merge_input_type(typ, _type_from_value(val))
                cur = par
                continue
            if isinstance(par, ast.Call):
                fn = _call_name(par)
                if fn in _BUILTIN_CONV and cur in par.args:
                    typ = _merge_input_type(typ, _BUILTIN_CONV[fn])
                elif fn == 'isinstance' and len(par.args) >= 2 and cur is par.args[0]:
                    ann = par.args[1]
                    if isinstance(ann, ast.Name):
                        typ = _merge_input_type(typ, _ANN_TYPES.get(ann.id, 'any'))
                    elif isinstance(ann, ast.Tuple):
                        for e in ann.elts:
                            if isinstance(e, ast.Name):
                                typ = _merge_input_type(typ, _ANN_TYPES.get(e.id, 'any'))
                break
            if isinstance(par, ast.Compare):
                parts = [par.left] + list(par.comparators)
                if any(o is cur for o in parts):
                    for o in parts:
                        if o is cur:
                            continue
                        ok, val = _literal(o)
                        if ok and val is not None:
                            typ = _merge_input_type(typ, _type_from_value(val))
                break
            if isinstance(par, (ast.If, ast.While, ast.UnaryOp)) or (
                isinstance(par, ast.BoolOp) and isinstance(par.op, ast.And)
            ):
                typ = _merge_input_type(typ, 'boolean')
                break
            break
        return typ, default

    def _record_get(self, call, env, lits, tenv):
        base = _expr_origin(call.func.value, env)
        if not base or not call.args:
            return
        names = _keys_for(call.args[0], lits)
        if not names:
            return
        default = _MISSING
        if len(call.args) >= 2:
            ok, val = _literal(call.args[1])
            if ok:
                default = val
        typ = 'any'
        for kw in call.keywords:
            if kw.arg == 'default':
                ok, val = _literal(kw.value)
                if ok and default is _MISSING:
                    default = val
            elif kw.arg == 'type':
                t = _type_name_of_expr(kw.value, tenv)
                if t:
                    typ = _merge_input_type(typ, t)
        ht, hd = self._hint(call)
        if hd is not _MISSING and default is _MISSING:
            default = hd
        typ = _merge_input_type(typ, ht)
        for bucket in base:
            for name in names:
                self.record(bucket, name, typ, default, required=False)

    def _record_subscript(self, sub, env, lits):
        base = _expr_origin(sub.value, env)
        if not base:
            return
        names = _keys_for(sub.slice, lits)
        if not names:
            return
        typ, default = self._hint(sub)
        for bucket in base:
            for name in names:
                self.record(bucket, name, typ, default, required=True)

    def _record_membership(self, comp, env, lits):
        parts = [comp.left] + list(comp.comparators)
        for i, op in enumerate(comp.ops):
            if not isinstance(op, (ast.In, ast.NotIn)):
                continue
            if i + 1 >= len(parts):
                break
            left, right = parts[i], parts[i + 1]
            base = _expr_origin(right, env)
            names = _keys_for(left, lits)
            if not base or not names:
                continue
            for bucket in base:
                for name in names:
                    self.record(bucket, name, 'any', _MISSING, required=False)

    def _build_env(self, func, seed):
        env = {k: set(v) for k, v in (seed or {}).items()}
        for _ in range(4):
            for st in _iter_own_statements(func):
                if isinstance(st, ast.Assign):
                    o = _expr_origin(st.value, env)
                    if o:
                        for t in st.targets:
                            if isinstance(t, ast.Name):
                                env.setdefault(t.id, set()).update(o)
                elif isinstance(st, ast.AnnAssign) and isinstance(st.target, ast.Name):
                    o = _expr_origin(st.value, env)
                    if o:
                        env.setdefault(st.target.id, set()).update(o)
        return env

    def _bind_loop_lits(self, target, iter_node, lits):
        """for k in CONST / for k, _ in CONST.items() -> bind the loop variable to string keys."""
        vals = None
        items = False
        if (
            isinstance(iter_node, ast.Call)
            and isinstance(iter_node.func, ast.Attribute)
            and iter_node.func.attr in ('items', 'keys')
            and isinstance(iter_node.func.value, ast.Name)
        ):
            vals = self.const_map.get(iter_node.func.value.id)
            items = iter_node.func.attr == 'items'
        elif isinstance(iter_node, ast.Name):
            vals = self.const_map.get(iter_node.id)
        else:
            vals = _const_strings(iter_node)
        if not vals:
            return
        if isinstance(target, ast.Name):
            lits.setdefault(target.id, set()).update(vals)
        elif isinstance(target, (ast.Tuple, ast.List)):
            if items and target.elts and isinstance(target.elts[0], ast.Name):
                lits.setdefault(target.elts[0].id, set()).update(vals)
            else:
                for elt, val in zip(target.elts, vals):
                    if isinstance(elt, ast.Name) and isinstance(val, str):
                        lits.setdefault(elt.id, set()).add(val)

    def _build_lits(self, func, seed_lits, seed_tenv):
        lits = {k: set(v) for k, v in (seed_lits or {}).items()}
        tenv = dict(seed_tenv or {})
        for _ in range(3):
            for st in _iter_own_statements(func):
                if isinstance(st, ast.For):
                    self._bind_loop_lits(st.target, st.iter, lits)
                    continue
                targets, value = [], None
                if isinstance(st, ast.Assign):
                    targets, value = st.targets, st.value
                elif isinstance(st, ast.AnnAssign) and st.value is not None:
                    targets, value = [st.target], st.value
                if value is None:
                    continue
                ok, val = _literal(value)
                tv = _type_name_of_expr(value, tenv)
                for t in targets:
                    if not isinstance(t, ast.Name):
                        continue
                    if ok and isinstance(val, str):
                        lits.setdefault(t.id, set()).add(val)
                    elif isinstance(value, ast.Name) and value.id in lits:
                        lits.setdefault(t.id, set()).update(lits[value.id])
                    if tv:
                        tenv[t.id] = tv
        return lits, tenv

    def _bind_and_scan(self, func, call, caller_env, caller_lits, caller_tenv, closure=False):
        if id(func) in self.active:
            return
        start_env = {k: set(v) for k, v in caller_env.items()} if closure else {}
        start_lits = {k: set(v) for k, v in caller_lits.items()} if closure else {}
        start_tenv = dict(caller_tenv) if closure else {}
        params = list(getattr(func.args, 'posonlyargs', [])) + list(func.args.args)
        params = [a.arg for a in params]
        defaults = list(func.args.defaults)
        first_default = len(params) - len(defaults)
        args = list(call.args) if call is not None else []
        kwmap = {}
        if call is not None:
            kwmap = {kw.arg: kw.value for kw in call.keywords if kw.arg}
        star = any(isinstance(a, ast.Starred) for a in args)
        if star:
            args = []
        for i, pname in enumerate(params):
            arg_node = args[i] if i < len(args) else kwmap.get(pname)
            if arg_node is None:
                if 0 <= i - first_default < len(defaults):
                    arg_node = defaults[i - first_default]
                else:
                    continue
            o = _expr_origin(arg_node, caller_env)
            if o:
                start_env.setdefault(pname, set()).update(o)
            ks = _keys_for(arg_node, caller_lits)
            if ks:
                start_lits.setdefault(pname, set()).update(ks)
            ok, val = _literal(arg_node)
            if ok and isinstance(val, str):
                start_lits.setdefault(pname, set()).add(val)
            tv = _type_name_of_expr(arg_node, caller_tenv)
            if tv:
                start_tenv[pname] = tv
        self.active.add(id(func))
        try:
            self._scan_scope(func, start_env, start_lits, start_tenv)
        finally:
            self.active.discard(id(func))

    def _scan_scope(self, func, seed_env, seed_lits, seed_tenv):
        env = self._build_env(func, seed_env)
        lits, tenv = self._build_lits(func, seed_lits, seed_tenv)
        nested = _nested_defs(func)
        for node in _iter_scope_nodes(func):
            if isinstance(node, ast.Call):
                if isinstance(node.func, ast.Attribute) and node.func.attr == 'get':
                    self._record_get(node, env, lits, tenv)
                if isinstance(node.func, ast.Name):
                    cname = node.func.id
                    if cname in nested:
                        self._bind_and_scan(nested[cname], node, env, lits, tenv, closure=True)
                    elif cname in self.helpers:
                        self._bind_and_scan(self.helpers[cname], node, env, lits, tenv, closure=False)
            elif isinstance(node, ast.Subscript):
                self._record_subscript(node, env, lits)
            elif isinstance(node, ast.Compare):
                self._record_membership(node, env, lits)

    def scan_route(self, route_node):
        self._scan_scope(route_node, {}, {}, {})

    def scan_decorator(self, dec):
        if not isinstance(dec, ast.Call):
            return
        name = _call_name(dec)
        func = self.helpers.get(name)
        if func is None:
            return
        # _collab_track's wrapper reads internal body fields (prop/refs) only for
        # some kinds; every wrapped route shares the peer headers from _collab_who.
        if name == '_collab_track':
            who = self.helpers.get('_collab_who')
            if who is not None:
                self._scan_scope(who, {}, {}, {})
            return
        self._bind_and_scan(func, dec, {}, {}, {}, closure=False)

    def scan_globals(self, path):
        """before_request hooks that read request data for every API route."""
        if path.startswith('/api/') and '_collab_gate' in self.helpers:
            self._bind_and_scan(self.helpers['_collab_gate'], None, {}, {}, {}, closure=False)
            self.record(
                'headers',
                'X-Collab-Token',
                'string',
                required=False,
                note='collaboration room code; required for remote writes and /api/collab/* while a room is active',
            )

    def result(self):
        return {b: dict(sorted(self.fields.get(b, {}).items())) for b in BUCKETS}


def _iter_scope_nodes(func):
    """All AST nodes in a function scope, skipping nested function bodies."""
    stack = list(func.body)
    while stack:
        st = stack.pop()
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        yield st
        stack.extend(ast.iter_child_nodes(st))


def analyze_function(node, source_lines, helper_shapes=None, helpers=None, parents=None, route=True, const_map=None):
    helpers = helpers or {}
    parents = parents or {}
    collector = InputCollector(helpers, parents, const_map)
    if route:
        collector.scan_route(node)
    else:
        collector._scan_scope(node, {}, {}, {})

    # response keys from jsonify({...}) literals and status codes from `return ..., NNN`
    response_keys, status_codes = set(), set()
    for sub in ast.walk(node):
        if isinstance(sub, ast.Call) and _call_name(sub) == 'jsonify' and sub.args:
            arg = sub.args[0]
            schema = _schema_of(arg, _collect_var_schemas(node))
            if isinstance(schema, dict) and schema.get('type') == 'object':
                response_keys.update(schema.get('fields') or {})
        elif isinstance(sub, ast.Return) and isinstance(sub.value, ast.Tuple):
            for elt in sub.value.elts[1:]:
                if isinstance(elt, ast.Constant) and isinstance(elt.value, int):
                    status_codes.add(elt.value)

    responses = analyze_returns(node, source_lines, helper_shapes, is_route=True)
    for d in responses:
        if isinstance(d.get('status'), int):
            status_codes.add(d['status'])
        schema = d.get('schema')
        if isinstance(schema, dict) and schema.get('type') == 'object':
            response_keys.update(schema.get('fields') or {})

    # literal upstream URLs from the function's source lines
    start, end = node.lineno - 1, getattr(node, 'end_lineno', node.lineno)
    src = '\n'.join(source_lines[start:end])
    urls = set()
    for m in re.finditer(r"https?://[^\s'\"`<>)]+", src):
        u = m.group(0).rstrip('.,;')
        urls.add(u)

    kinds = sorted({d.get('kind') for d in responses if d.get('kind')})
    return {
        'inputs': collector.result(),
        'collector': collector,
        'upstream_urls': sorted(urls),
        'response_keys': sorted(response_keys),
        'status_codes': sorted(status_codes),
        'responses': responses,
        'response_kinds': kinds,
    }


def path_params(path):
    """Flask path parameters with their converter (default: string)."""
    out = []
    for m in re.finditer(r'<(?:([a-zA-Z_]+):)?([a-zA-Z_][a-zA-Z0-9_]*)>', path):
        out.append({'name': m.group(2), 'converter': m.group(1) or 'string'})
    return out


def collect_routes():
    source = APP.read_text(encoding='utf-8')
    source_lines = source.splitlines()
    tree = ast.parse(source)
    funcs = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))]
    helpers = {}
    for n in funcs:
        is_route = any(
            isinstance(d, ast.Call) and _call_name(d) in ('flask_app.route', 'app.route') for d in n.decorator_list
        )
        if not is_route:
            helpers[n.name] = n
    parents = {}
    for par in ast.walk(tree):
        for ch in ast.iter_child_nodes(par):
            parents[id(ch)] = par
    const_map = _module_const_map(tree)
    # First pass: response shapes of top-level helpers (e.g. _oc_reply, _cg_fail,
    # _assistant_guard) so routes returning them get the real JSON keys too.
    helper_shapes = {}
    for node in funcs:
        is_route = any(
            isinstance(d, ast.Call) and _call_name(d) in ('flask_app.route', 'app.route') for d in node.decorator_list
        )
        if not is_route:
            helper_shapes[node.name] = analyze_returns(node, source_lines, helper_shapes, is_route=False)
    # Routes are also callable helpers (api_collab_start returns api_collab_status()).
    for node in funcs:
        if node.name not in helper_shapes:
            shapes = analyze_returns(node, source_lines, helper_shapes, is_route=False)
            if shapes:
                helper_shapes[node.name] = shapes
    routes = []
    for node in funcs:
        for dec in node.decorator_list:
            if not (isinstance(dec, ast.Call) and _call_name(dec) in ('flask_app.route', 'app.route')):
                continue
            path = _const_str(dec.args[0]) if dec.args else None
            if path is None:
                continue
            methods = ['GET']
            for kw in dec.keywords:
                if kw.arg == 'methods' and isinstance(kw.value, (ast.List, ast.Tuple)):
                    methods = [
                        x.value for x in kw.value.elts if isinstance(x, ast.Constant) and isinstance(x.value, str)
                    ]
            other_decs = [ast.unparse(d) for d in node.decorator_list if d is not dec]
            doc = ast.get_docstring(node) or ''
            info = analyze_function(node, source_lines, helper_shapes, helpers, parents, const_map=const_map)
            collector = info['collector']
            for d in node.decorator_list:
                if d is not dec and isinstance(d, ast.Call):
                    collector.scan_decorator(d)
            collector.scan_globals(path)
            routes.append(
                {
                    'path': path,
                    'methods': methods,
                    'handler': node.name,
                    'group': classify(path),
                    'line': node.lineno,
                    'summary': (doc.strip().splitlines()[0] if doc.strip() else ''),
                    'doc': doc.strip(),
                    'decorators': other_decs,
                    'path_params': path_params(path),
                    'inputs': collector.result(),
                    'response_kinds': info['response_kinds'],
                    'responses': info['responses'],
                    'upstream_urls': info['upstream_urls'],
                    'response_keys': info['response_keys'],
                    'status_codes': info['status_codes'],
                    'client_callers': [],
                }
            )
    return routes


def route_regex(path):
    out, i = [], 0
    while i < len(path):
        if path[i] == '<':
            j = path.find('>', i)
            if j == -1:
                out.append(re.escape(path[i:]))
                break
            spec = path[i + 1 : j]
            if spec.startswith('path:'):
                out.append('.*')
            elif spec.startswith('int:'):
                out.append(r'\d+')
            else:
                out.append(r'[^/]+')
            i = j + 1
        else:
            j = path.find('<', i)
            if j == -1:
                j = len(path)
            out.append(re.escape(path[i:j]))
            i = j
    return re.compile('^' + ''.join(out) + '$')


def attach_callers(routes):
    calls = {}  # raw endpoint text -> set(files)
    for fname in JS_FILES:
        p = ROOT / fname
        if not p.exists():
            continue
        txt = p.read_text(encoding='utf-8', errors='ignore')
        for m in re.finditer(r"/api/[A-Za-z0-9_\-./<>${}]*", txt):
            raw = m.group(0).rstrip('.,;:')
            if raw and raw != '/api/':
                calls.setdefault(raw, set()).add(fname)
    compiled = [(route_regex(r['path']), r) for r in routes if r['path'].startswith('/api/')]
    for raw, files in calls.items():
        for rx, route in compiled:
            if rx.match(raw):
                route['client_callers'] = sorted(set(route['client_callers']) | files)


def public_route(route):
    return {k: v for k, v in route.items() if k != 'group'}


def build_json(routes):
    by_group = {g: [] for g in GROUP_ORDER}
    for r in routes:
        by_group.setdefault(r['group'], []).append(r)
    groups = []
    for g in GROUP_ORDER:
        items = sorted(by_group.get(g, []), key=lambda r: (r['path'], r['methods'], r['line']))
        if items:
            groups.append({'name': g, 'routes': [public_route(r) for r in items]})
    return {
        'project': 'roblox-studio-web',
        'generated_by': 'tools/dump_api.py',
        'source': 'app.py',
        'base_url': BASE_URL,
        'counts': {
            'route_decorators': len(routes),
            'unique_paths': len({r['path'] for r in routes}),
            'groups': len(groups),
        },
        'groups': groups,
    }


def _md_cell(text, limit=None):
    s = str(text or '').replace('|', '\\|').replace('\n', ' ').strip()
    if limit and len(s) > limit:
        s = s[: limit - 1].rstrip() + '…'
    return s


def _schema_label(schema, depth=0):
    if isinstance(schema, str):
        return schema
    if not isinstance(schema, dict):
        return 'any'
    typ = schema.get('type')
    if typ == 'object':
        fields = schema.get('fields') or {}
        if depth >= 2:
            return '{…}' if fields else '{}'
        parts = [f"{k}: {_schema_label(v, depth + 1)}" for k, v in fields.items()]
        return '{' + ', '.join(parts) + '}'
    if typ == 'array':
        item = _schema_label(schema.get('items') or 'any', depth + 1)
        return f'array<{item}>'
    return str(typ or 'any')


def _format_response(desc):
    status = desc.get('status')
    kind = desc.get('kind') or 'unknown'
    ctype = desc.get('content_type')
    if kind == 'json':
        body = _schema_label(desc.get('schema') or 'any')
    elif kind in ('text', 'stream', 'binary', 'response', 'file'):
        body = kind + (f' ({ctype})' if ctype else '')
    elif kind == 'empty':
        body = 'empty body'
    else:
        body = kind
    return f'`{status}` {body}'


def _format_field(name, meta):
    parts = []
    if meta.get('required'):
        parts.append('required')
    else:
        parts.append('optional')
    if 'default' in meta:
        d = json.dumps(meta['default'], ensure_ascii=False)
        if len(d) > 60:
            d = d[:59] + '…'
        parts.append('default `' + d + '`')
    if meta.get('note'):
        parts.append(str(meta['note']))
    return f"`{name}` — {meta.get('type', 'any')} ({'; '.join(parts)})"


def build_markdown(data):
    out = []
    a = out.append
    a('# roblox-studio-web — HTTP API dump')
    a('')
    a(
        '> Auto-generated from `app.py` by `python3 tools/dump_api.py`. Do not edit by hand: '
        'change `app.py` and re-run the tool. Machine-readable copy: `docs/api-dump.json`.'
    )
    a('')
    a(f"- Base URL: `{data['base_url']}` (Flask server, `PORT` in `app.py`; `0.0.0.0`, `threaded=True`)")
    a(
        f"- Route decorators: **{data['counts']['route_decorators']}**, unique paths: **{data['counts']['unique_paths']}**"
    )
    a(
        '- Response envelope: JSON `{"ok": true/false, ...}`, errors use HTTP 4xx/5xx with `error`. '
        'Exceptions are documented per endpoint below.'
    )
    a(
        '- Request fields are extracted **statically** from `request.get_json()` / `request.args` / '
        '`request.files` / `request.form` / `request.headers` usage, including fields read inside helper '
        'functions (e.g. `_ai_prepare`, `_collab_touch`, `_alang`). `type`, `default` and `required` are '
        'inferred from literals, defaults, conversions and checks; `required` is heuristic (direct indexing '
        'with no guard), so always check the handler and docstring for exact semantics.'
    )
    a(
        '- Headers: `X-Lang` (`ru`/`en`) selects the language of server messages where `_alang` is used; '
        '`X-Collab-Id` / `X-Collab-Name` identify a collaboration peer; `X-Collab-Token` is the room code '
        'required for remote (non-localhost) writes and `/api/collab/*` while a room is active.'
    )
    a(
        '- Response shapes are static schemas of the handler returns (`status`, kind, top-level/nested fields); '
        '`dynamic` means the status comes from a helper or a variable. External Roblox calls are catalogued in '
        '[roblox-api.md](roblox-api.md).'
    )
    a('')
    a('## Summary')
    a('')
    a('| Group | Endpoints |')
    a('|---|---:|')
    for g in data['groups']:
        a(f"| [{g['name']}](#{re.sub(r'[^a-z0-9]+', '-', g['name'].lower()).strip('-')}) | {len(g['routes'])} |")
    a('')
    for g in data['groups']:
        a(f"## {g['name']}")
        a('')
        a('| Method | Path | Handler | Summary |')
        a('|---|---|---|---|')
        for r in g['routes']:
            a(
                '| {} | `{}` | `{}` | {} |'.format(
                    ', '.join(r['methods']), r['path'], r['handler'], _md_cell(r['summary'], 120)
                )
            )
        a('')
        for r in g['routes']:
            a('### `{} {}`'.format(', '.join(r['methods']), r['path']))
            a('')
            a(
                f"- Handler: `{r['handler']}` (`app.py:{r['line']}`)"
                + (f"; decorators: {', '.join('`' + d + '`' for d in r['decorators'])}" if r['decorators'] else '')
            )
            if r['client_callers']:
                a(f"- Frontend callers: {', '.join('`' + c + '`' for c in r['client_callers'])}")
            if r.get('path_params'):
                a('- Path parameters: ' + ', '.join(f"`{p['name']}` ({p['converter']})" for p in r['path_params']))
            inp = r['inputs']
            for kind, label in (
                ('json', 'JSON body'),
                ('query', 'Query'),
                ('files', 'Multipart files'),
                ('form', 'Form'),
                ('headers', 'Headers'),
            ):
                if inp.get(kind):
                    a(f'- {label}:')
                    for name, meta in inp[kind].items():
                        a(f"  - {_format_field(name, meta)}")
            if r.get('responses'):
                a('- Responses:')
                for desc in r['responses']:
                    a(f"  - {_format_response(desc)}")
            if r['response_keys']:
                a('- Detected `jsonify` keys: ' + ', '.join('`' + k + '`' for k in r['response_keys']))
            if r['status_codes']:
                a('- Detected status codes: ' + ', '.join(str(c) for c in r['status_codes']))
            if r['upstream_urls']:
                a('- Literal upstream URLs: ' + ', '.join('`' + u + '`' for u in r['upstream_urls']))
            if r['doc']:
                a('')
                a(r['doc'])
            a('')
    return '\n'.join(out).rstrip() + '\n'


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--md', default=str(ROOT / 'docs' / 'api-dump.md'))
    ap.add_argument('--json', default=str(ROOT / 'docs' / 'api-dump.json'))
    args = ap.parse_args()

    routes = collect_routes()
    attach_callers(routes)
    data = build_json(routes)
    md = build_markdown(data)

    md_path, json_path = Path(args.md), Path(args.json)
    md_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text(md, encoding='utf-8')
    json_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f"wrote {md_path} ({len(routes)} routes) and {json_path}")


if __name__ == '__main__':
    main()
