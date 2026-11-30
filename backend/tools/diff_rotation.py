import json
import urllib.request

req = urllib.request.Request('http://127.0.0.1:8787/api/siml/parse', data=json.dumps({'preset': 'max_weave'}).encode(), headers={'Content-Type': 'application/json'})
mine = json.loads(urllib.request.urlopen(req).read())['rotation']
ref = json.loads(open(r'REFERENCE FILES DO NOT CHANGE/sim/siml/testdata/builds/hunter_dps_sv_weave.json', encoding='utf-8').read())['player']['rotation']

pa, pb = mine['priorityList'], ref['priorityList']
print('priority counts:', len(pa), len(pb))
for idx in range(min(len(pa), len(pb))):
    if json.dumps(pa[idx], sort_keys=True) != json.dumps(pb[idx], sort_keys=True):
        print('--- first differing priority entry index', idx)
        print('MINE:', json.dumps(pa[idx], indent=1)[:1500])
        print('REF :', json.dumps(pb[idx], indent=1)[:1500])
        break
for key in ('groups', 'valueVariables', 'prepullActions'):
    a, b = mine.get(key), ref.get(key)
    same = json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)
    print(key, 'same' if same else 'DIFF', len(a or []), len(b or []))
