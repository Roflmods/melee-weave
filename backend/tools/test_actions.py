import json
import urllib.request
import re

req = urllib.request.Request('http://127.0.0.1:8787/api/siml/parse', data=json.dumps({'preset': 'max_weave'}).encode(), headers={'Content-Type': 'application/json'})
rot = json.loads(urllib.request.urlopen(req).read())['rotation']
req = urllib.request.Request('http://127.0.0.1:8787/api/sim', data=json.dumps({'rotation': rot, 'iterations': 1000}).encode(), headers={'Content-Type': 'application/json'})
resp = json.loads(urllib.request.urlopen(req, timeout=600).read())
result = resp['result']
print('DPS:', round(result['raidMetrics']['parties'][0]['players'][0]['dps']['avg'], 1))

p = result['raidMetrics']['parties'][0]['players'][0]
rows = []
for a in p.get('actions', []):
    aid = a['id']
    name = aid.get('name')
    if not name and isinstance(aid.get('spellId'), dict):
        name = 'spell ' + str(aid['spellId'].get('spellId')) + '.' + str(aid['spellId'].get('rank', 0))
    if not name and aid.get('otherId') is not None:
        name = 'other ' + str(aid['otherId'])
    if not name and aid.get('itemId') is not None:
        name = 'item ' + str(aid['itemId'])
    t = a.get('targets', [{}])[0]
    casts = t.get('casts', 0)
    if casts:
        rows.append((name, a.get('isMelee'), round(t.get('dps', 0), 1), casts))
for r in sorted(rows, key=lambda r: -r[2]):
    print(r)
