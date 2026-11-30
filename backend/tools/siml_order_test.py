import sys
sys.path.insert(0, 'backend')
from pathlib import Path
import re
import server

file = Path(r'REFERENCE FILES DO NOT CHANGE/ui/specs/hunter/dps/apls/default.apl.siml')
raw = server.bundle_siml(file)
lines = raw.splitlines()

def post(t, name='t.apl.siml'):
    import httpx
    r = httpx.post('http://localhost:3333/simlParse',
                   content=server.SimlParseRequest(path=name, text=t).SerializeToString())
    res = server.SimlParseResult()
    res.ParseFromString(r.content)
    return res

def show(res, label):
    errs = [d for d in res.diagnostics if not d.warning]
    print(f'--- {label}: {len(errs)} errors, rotation={"yes" if res.HasField("settings") else "no"}')
    for d in errs[:10]:
        print(f'   {d.start_line}:{d.start_col} {d.code} {d.message}')

var_blocks = []   # list of list-of-lines
def_lines = []
sections = []     # list of lines (in order)
preamble = []
i = 0
while i < len(lines):
    line = lines[i]
    s = line.strip()
    if s in ('siml 1',) or re.match(r'^spec\s+\w+\s*$', s):
        preamble.append(line); i += 1; continue
    if line.startswith('var '):
        block = [line]; i += 1
        while i < len(lines) and (lines[i].startswith((' ', '\t')) or (lines[i].strip() == '' and i + 1 < len(lines) and lines[i+1].startswith((' ', '\t')))):
            block.append(lines[i]); i += 1
        var_blocks.append(block); continue
    if line.startswith('def '):
        block = [line]; i += 1
        while i < len(lines) and (lines[i].startswith((' ', '\t')) or (lines[i].strip() == '' and i + 1 < len(lines) and lines[i+1].startswith((' ', '\t')))):
            block.append(lines[i]); i += 1
        def_lines.extend(block); continue
    sections.append(line); i += 1

def var_name(block):
    return re.match(r'var\s+\$\{?([^}=]+?)\}?\s*=', block[0]).group(1).strip('{} ')

# Order vars so nothing references an undefined name: overrides (max($ranged_range,...)) after Ranged range.
ordered = []
placed = set()
def try_place(block):
    name = var_name(block).lower().replace('_', ' ')
    refs = set(m.group(1).lower().replace('_', ' ') for m in re.finditer(r'\$(\w+)', '\n'.join(block)))
    return name, refs

for block in var_blocks:
    name, refs = try_place(block)
    if name in placed:
        continue
    # place after the var it references if that comes later
    pending = [b for b in var_blocks if var_name(b).lower().replace('_', ' ') in refs and var_name(b).lower().replace('_', ' ') not in placed]
    for p in pending:
        pn = var_name(p).lower().replace('_', ' ')
        if pn not in placed:
            ordered.append(p); placed.add(pn)
    ordered.append(block); placed.add(name)

textC = '\n'.join(preamble + [l for b in ordered for l in b] + def_lines + [''] + [l for l in sections if l.strip() or True])
resC = post(textC)
show(resC, 'C full reorder')
if resC.HasField('settings'):
    rot = server.json_format.MessageToDict(resC.settings, preserving_proto_field_name=False)
    r = rot.get('player', {}).get('rotation', {})
    print('priority:', len(r.get('priorityList', [])), 'groups:', len(r.get('groups', [])), 'vars:', len(r.get('valueVariables', [])))
