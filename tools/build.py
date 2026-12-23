#!/usr/bin/env python3
"""app.py and script.js are built from the parts in src/. Edit the parts, then run:
    python3 tools/build.py          rebuild both files
    python3 tools/build.py --check  fail if a built file differs from its parts
"""
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
bad = []
for name, folder in (('app.py', 'src/app'), ('script.js', 'src/script')):
    data = b''.join(p.read_bytes() for p in sorted((root / folder).iterdir()) if p.suffix == Path(name).suffix)
    target = root / name
    if target.read_bytes() != data:
        if '--check' in sys.argv:
            bad.append(name)
        else:
            target.write_bytes(data)
            print('built', name)
if bad:
    sys.exit('out of date: ' + ', '.join(bad))
