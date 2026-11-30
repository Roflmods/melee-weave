import json
import urllib.request

req = urllib.request.Request('http://127.0.0.1:8787/api/siml/parse', data=json.dumps({'preset': 'max_weave'}).encode(), headers={'Content-Type': 'application/json'})
mine = json.loads(urllib.request.urlopen(req).read())['rotation']
ref = json.loads(open(r'REFERENCE FILES DO NOT CHANGE/sim/siml/testdata/builds/hunter_dps_sv_weave.json', encoding='utf-8').read())['player']['rotation']

for key in ('groups', 'valueVariables'):
    a, b = mine.get(key), ref.get(key)
    for i in range(max(len(a), len(b))):
        xa = json.dumps(a[i], sort_keys=True) if i < len(a) else '<missing>'
        xb = json.dumps(b[i], sort_keys=True) if i < len(b) else '<missing>'
        if xa != xb:
            print(f'--- {key}[{i}] differs')
            print('MINE:', xa[:600])
            print('REF :', xb[:600])
