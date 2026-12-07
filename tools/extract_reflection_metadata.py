#!/usr/bin/env python3
"""Convert Roblox Studio's ReflectionMetadata.xml into compact JSON.

Usage: python3 tools/extract_reflection_metadata.py "<Roblox studio>/ReflectionMetadata.xml" \
           docs/studio-reference/data/class-metadata.json

Output: {ClassName: {category, explorerOrder, explorerImageIndex, preferredParent,
                     insertable, browsable, deprecated, summary,
                     members: {Name: {group, min, max, ticks, order, description, deprecated, ...}}}}
Only keys present in the XML are emitted. Studio data, not part of the app runtime.
"""
import json, sys
import xml.etree.ElementTree as ET

CLASS_KEYS = {
    'ClassCategory': 'category', 'ExplorerOrder': 'explorerOrder',
    'ExplorerImageIndex': 'explorerImageIndex', 'PreferredParent': 'preferredParent',
    'PrefferedParent': 'preferredParent', 'PreferredParents': 'preferredParents',
    'Insertable': 'insertable', 'Browsable': 'browsable', 'Deprecated': 'deprecated',
    'ServiceVisibility': 'serviceVisibility', 'FFlag': 'fflag', 'summary': 'summary',
}
MEMBER_KEYS = {
    'UIMinimum': 'min', 'UIMaximum': 'max', 'UINumTicks': 'ticks', 'PropertyOrder': 'order',
    'Description': 'description', 'Deprecated': 'deprecated', 'FFlag': 'fflag',
    'SliderScaling': 'sliderScaling', 'ScriptContext': 'scriptContext', 'summary': 'summary',
    'Browsable': 'browsable', 'Constraint': 'constraint', 'ServerOnly': 'serverOnly',
    'EditingDisabled': 'editingDisabled', 'PreferredParent': 'preferredParent',
}

def _props(item):
    p = item.find('Properties')
    return {e.get('name'): (e.text or '').strip() for e in p} if p is not None else {}

def convert(src):
    out = {}
    for c in ET.parse(src).getroot().iter('Item'):
        if c.get('class') != 'ReflectionMetadataClass':
            continue
        d = _props(c)
        name = d.get('Name')
        if not name:
            continue
        rec = {CLASS_KEYS[k]: v for k, v in d.items() if k in CLASS_KEYS}
        members = {}
        for grp in c.findall('Item'):
            for m in grp.findall('Item'):
                md = _props(m)
                mn = md.get('Name')
                if mn:
                    members[mn] = {'group': grp.get('class').replace('ReflectionMetadata', ''),
                                   **{MEMBER_KEYS[k]: v for k, v in md.items() if k in MEMBER_KEYS}}
        if members:
            rec['members'] = members
        out[name] = rec
    return out

if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    data = convert(sys.argv[1])
    with open(sys.argv[2], 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    print(f'{len(data)} classes -> {sys.argv[2]}')
