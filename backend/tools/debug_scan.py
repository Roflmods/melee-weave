import sys
sys.path.insert(0, 'backend')
from pathlib import Path
import re

apls = Path(r'REFERENCE FILES DO NOT CHANGE/ui/specs/hunter/dps/apls')
USE_RE = re.compile(r'^\s*use\s+"([^"]+\.siml)"(?:\s+with\s+(.+))?\s*$')

# Reproduce server.bundle_siml's assembly for default.apl.siml and inspect the scan
import server
file = apls / 'default.apl.siml'
text = file.read_text(encoding='utf-8')
out = []
for line in text.splitlines():
    m = USE_RE.match(line)
    if not m:
        out.append(line)
print('RAW default lines:', len(out))
for i, l in enumerate(out):
    print(f'{i:3d}|{l}')
