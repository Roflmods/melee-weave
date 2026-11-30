import sys
sys.path.insert(0, 'backend')
from pathlib import Path
import re
import server

# Call bundle_siml but intercept: replicate its exact code with prints.
apls = Path(r'REFERENCE FILES DO NOT CHANGE/ui/specs/hunter/dps/apls')
file = apls / 'default.apl.siml'

seen = set()
collected = []

def bundle(file, _top=True):
    text = file.read_text(encoding='utf-8')
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not _top and (s == 'siml 1' or re.match(r'^spec\s+\w+\s*$', s)):
            continue
        m = server.USE_RE.match(line)
        if not m:
            out.append(line)
            continue
        target = server.resolve_siml_path(file, m.group(1))
        if target in seen:
            continue
        seen.add(target)
        used = bundle(target, _top=False)
        if m.group(2):
            used = server.apply_with_overrides(used, m.group(2), collected)
        out.append(f'// inlined from {m.group(1)}')
        out.append(used)
    return '\n'.join(out)

raw = bundle(file)
ls = raw.splitlines()
print('RAW LINES:', len(ls))

var_blocks, def_lines, sections, preamble = [], [], [], []
i = 0
while i < len(ls):
    line = ls[i]
    s = line.strip()
    if s == 'siml 1' or re.match(r'^spec\s+\w+\s*$', s):
        preamble.append(line); i += 1; continue
    if line.startswith('var '):
        block = [line]; i += 1
        while i < len(ls) and (ls[i].startswith((' ', '\t')) or (ls[i].strip() == '' and i + 1 < len(ls) and ls[i + 1].startswith((' ', '\t')))):
            block.append(ls[i]); i += 1
        var_blocks.append(block); continue
    if line.startswith('def '):
        block = [line]; i += 1
        while i < len(ls) and (ls[i].startswith((' ', '\t')) or (ls[i].strip() == '' and i + 1 < len(ls) and ls[i + 1].startswith((' ', '\t')))):
            block.append(ls[i]); i += 1
        def_lines.extend(block); continue
    sections.append(line); i += 1

print('VAR BLOCKS:', [b[0][:40] for b in var_blocks])
print('DEFS:', [d[:40] for d in def_lines])
print('SECTIONS non-comment:', [s for s in sections if s.strip() and not s.strip().startswith('//')][:20])
