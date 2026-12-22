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
BASE_URL = 'http://127.0.0.1:47182'   # PORT in app.py (may shift by a few ports if busy)

JS_FILES = ('script.js', 'cloud.js', 'collab.js', 'assistant.js', 'plugins.js',
            'script-pathfinding.js', 'index.html')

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
    if (path in ('/', '/style.css', '/script.js', '/collab.js', '/cloud.js',
                 '/plugins.js', '/assistant.js')
            or path.startswith(('/vendor/', '/icons/'))):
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
    if path.startswith(('/api/roblox/avatar3d', '/api/roblox/play-avatar',
                        '/api/outfit_item', '/api/tool_item')):
        return 'Avatars & Appearance'
    if path.startswith(('/api/roblox', '/api/studio')):
        return 'Roblox Account & Experiences'
    if path.startswith(('/api/open', '/api/new', '/api/save', '/api/browse',
                        '/api/recents', '/api/export', '/api/import')):
        return 'Files & Places'
    if path.startswith(('/api/asset', '/api/cache', '/api/union_mesh')):
        return 'Scene & Assets'
    if path.startswith(('/api/all_instances', '/api/scripts', '/api/gui_tree', '/api/tree',
                        '/api/scene', '/api/proximity_prompts', '/api/spawn',
                        '/api/instance', '/api/transform', '/api/particles',
                        '/api/reparent', '/api/lighting')):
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


def analyze_function(node, source_lines):
    json_vars, args_vars, files_vars, form_vars = set(), set(), set(), set()
    for sub in ast.walk(node):
        for target in _assign_targets(sub):
            value = getattr(sub, 'value', None)
            if value is None:
                continue
            if _mentions_request(value, 'get_json') or _mentions_request(value, 'json'):
                json_vars.add(target)
            if _mentions_request(value, 'args'):
                args_vars.add(target)
            if _mentions_request(value, 'files'):
                files_vars.add(target)
            if _mentions_request(value, 'form'):
                form_vars.add(target)

    json_keys, query_keys, file_keys, form_keys = set(), set(), set(), set()
    any_json_dict_var = {n for n in ('body', 'data', 'src', 'payload')} & {
        t.id for sub in ast.walk(node) if isinstance(sub, (ast.Assign, ast.AnnAssign))
        for t in ((sub.targets if isinstance(sub, ast.Assign) else [sub.target]))
        if isinstance(t, ast.Name)
    }

    def add_key(bucket, key_node):
        s = _const_str(key_node)
        if s:
            bucket.add(s)

    for sub in ast.walk(node):
        # X.get('key') and X['key']
        if isinstance(sub, ast.Call):
            fn = sub.func
            if isinstance(fn, ast.Attribute) and fn.attr == 'get' and sub.args:
                base = fn.value
                name = base.id if isinstance(base, ast.Name) else None
                if name in json_vars or name in any_json_dict_var:
                    add_key(json_keys, sub.args[0])
                if name in args_vars or (
                        isinstance(base, ast.Attribute) and base.attr == 'args'):
                    add_key(query_keys, sub.args[0])
                if name in files_vars:
                    add_key(file_keys, sub.args[0])
                if name in form_vars:
                    add_key(form_keys, sub.args[0])
                if isinstance(base, ast.Attribute) and base.attr == 'json':
                    add_key(json_keys, sub.args[0])
                if isinstance(base, ast.Attribute) and base.attr == 'files':
                    add_key(file_keys, sub.args[0])
                if isinstance(base, ast.Attribute) and base.attr == 'form':
                    add_key(form_keys, sub.args[0])
        elif isinstance(sub, ast.Subscript):
            base = sub.value
            name = base.id if isinstance(base, ast.Name) else None
            sl = sub.slice
            if name in json_vars or name in any_json_dict_var:
                add_key(json_keys, sl)
            if name in args_vars or (isinstance(base, ast.Attribute) and base.attr == 'args'):
                add_key(query_keys, sl)
            if name in files_vars or (isinstance(base, ast.Attribute) and base.attr == 'files'):
                add_key(file_keys, sl)
            if name in form_vars or (isinstance(base, ast.Attribute) and base.attr == 'form'):
                add_key(form_keys, sl)
        # 'file' in request.files
        elif isinstance(sub, ast.Compare) and any(isinstance(op, ast.In) for op in sub.ops):
            right = sub.comparators[0] if sub.comparators else None
            if isinstance(right, ast.Attribute) and right.attr == 'files':
                add_key(file_keys, sub.left)

    # response keys from jsonify({...}) literals and status codes from `return ..., NNN`
    response_keys, status_codes = set(), set()
    for sub in ast.walk(node):
        if isinstance(sub, ast.Call) and _call_name(sub) == 'jsonify' and sub.args:
            arg = sub.args[0]
            if isinstance(arg, ast.Dict):
                for k in arg.keys:
                    s = _const_str(k)
                    if s:
                        response_keys.add(s)
        elif isinstance(sub, ast.Return) and isinstance(sub.value, ast.Tuple):
            for elt in sub.value.elts[1:]:
                if isinstance(elt, ast.Constant) and isinstance(elt.value, int):
                    status_codes.add(elt.value)

    # literal upstream URLs from the function's source lines
    start, end = node.lineno - 1, getattr(node, 'end_lineno', node.lineno)
    src = '\n'.join(source_lines[start:end])
    urls = set()
    for m in re.finditer(r"https?://[^\s'\"`<>)]+", src):
        u = m.group(0).rstrip('.,;')
        urls.add(u)

    return {
        'json': sorted(json_keys),
        'query': sorted(query_keys),
        'files': sorted(file_keys),
        'form': sorted(form_keys),
        'upstream_urls': sorted(urls),
        'response_keys': sorted(response_keys),
        'status_codes': sorted(status_codes),
    }


def collect_routes():
    source = APP.read_text(encoding='utf-8')
    source_lines = source.splitlines()
    tree = ast.parse(source)
    routes = []
    for node in tree.body:
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for dec in node.decorator_list:
            if not (isinstance(dec, ast.Call) and _call_name(dec) in ('flask_app.route', 'app.route')):
                continue
            path = _const_str(dec.args[0]) if dec.args else None
            if path is None:
                continue
            methods = ['GET']
            for kw in dec.keywords:
                if kw.arg == 'methods' and isinstance(kw.value, (ast.List, ast.Tuple)):
                    methods = [x.value for x in kw.value.elts
                               if isinstance(x, ast.Constant) and isinstance(x.value, str)]
            other_decs = [ast.unparse(d) for d in node.decorator_list if d is not dec]
            doc = ast.get_docstring(node) or ''
            info = analyze_function(node, source_lines)
            routes.append({
                'path': path,
                'methods': methods,
                'handler': node.name,
                'group': classify(path),
                'line': node.lineno,
                'summary': (doc.strip().splitlines()[0] if doc.strip() else ''),
                'doc': doc.strip(),
                'decorators': other_decs,
                'inputs': {k: info[k] for k in ('json', 'query', 'files', 'form')},
                'upstream_urls': info['upstream_urls'],
                'response_keys': info['response_keys'],
                'status_codes': info['status_codes'],
                'client_callers': [],
            })
    return routes


def route_regex(path):
    out, i = [], 0
    while i < len(path):
        if path[i] == '<':
            j = path.find('>', i)
            if j == -1:
                out.append(re.escape(path[i:]))
                break
            spec = path[i + 1:j]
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
    calls = {}   # raw endpoint text -> set(files)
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
        s = s[:limit - 1].rstrip() + '…'
    return s


def build_markdown(data):
    out = []
    a = out.append
    a('# roblox-studio-web — HTTP API dump')
    a('')
    a('> Auto-generated from `app.py` by `python3 tools/dump_api.py`. Do not edit by hand: '
      'change `app.py` and re-run the tool. Machine-readable copy: `docs/api-dump.json`.')
    a('')
    a(f"- Base URL: `{data['base_url']}` (Flask server, `PORT` in `app.py`; `0.0.0.0`, `threaded=True`)")
    a(f"- Route decorators: **{data['counts']['route_decorators']}**, unique paths: **{data['counts']['unique_paths']}**")
    a('- Response envelope: JSON `{"ok": true/false, ...}`, errors use HTTP 4xx/5xx with `error`. '
      'Exceptions are documented per endpoint below.')
    a('- Request fields listed below are **detected statically** from `request.json` / `request.args` / '
      '`request.files` usage; always check the handler and the docstring for exact semantics.')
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
            a('| {} | `{}` | `{}` | {} |'.format(
                ', '.join(r['methods']), r['path'], r['handler'], _md_cell(r['summary'], 120)))
        a('')
        for r in g['routes']:
            a('### `{} {}`'.format(', '.join(r['methods']), r['path']))
            a('')
            a(f"- Handler: `{r['handler']}` (`app.py:{r['line']}`)"
              + (f"; decorators: {', '.join('`' + d + '`' for d in r['decorators'])}" if r['decorators'] else ''))
            if r['client_callers']:
                a(f"- Frontend callers: {', '.join('`' + c + '`' for c in r['client_callers'])}")
            inp = r['inputs']
            for kind, label in (('json', 'JSON body'), ('query', 'Query'), ('files', 'Multipart files'), ('form', 'Form')):
                if inp.get(kind):
                    a(f"- {label}: " + ', '.join('`' + k + '`' for k in inp[kind]))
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
