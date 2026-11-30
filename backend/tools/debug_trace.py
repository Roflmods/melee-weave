import sys
sys.path.insert(0, 'backend')
from pathlib import Path
import re

# Direct copy of server.bundle_siml with instrumentation
import server

orig_bundle = server.bundle_siml

def traced_bundle(file, _seen=None, _collected=None, _top=True):
    import server as S
    seen = _seen if _seen is not None else set()
    collected = _collected if _collected is not None else []
    text = file.read_text(encoding='utf-8')
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not _top and (s == 'siml 1' or re.match(r'^spec\s+\w+\s*$', s)):
            continue
        m = S.USE_RE.match(line)
        if not m:
            out.append(line)
            continue
        target = S.resolve_siml_path(file, m.group(1))
        if target in seen:
            continue
        seen.add(target)
        used = traced_bundle(target, seen, collected, _top=False)
        if m.group(2):
            used = S.apply_with_overrides(used, m.group(2), collected)
        out.append(f'// inlined from {m.group(1)}')
        out.append(used)
    if not _top:
        return '\n'.join(out)
    print('PRE-REORDER: lines =', len(out))
    for i, l in enumerate(out):
        if l.startswith(('var ', 'def ', 'prepull', 'group', 'priority')):
            print(f'  {i:3d}|{l[:60]}')
    # reorder (same as server)
    var_blocks, def_lines, sections, preamble = [], [], [], []
    i = 0
    ls = out
    while i < len(ls):
        line = ls[i]
        s2 = line.strip()
        if s2 == 'siml 1' or re.match(r'^spec\s+\w+\s*$', s2):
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
    print('VAR_BLOCKS:', len(var_blocks), [b[0][:30] for b in var_blocks])
    print('SECTIONS first:', [s2 for s2 in sections if s2.strip()][:6])
    return '(traced)'

t = traced_bundle(Path(r'REFERENCE FILES DO NOT CHANGE/ui/specs/hunter/dps/apls/default.apl.siml'))
