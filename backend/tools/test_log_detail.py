import json
import urllib.request
import re

req = urllib.request.Request('http://127.0.0.1:8787/api/siml/parse', data=json.dumps({'preset': 'max_weave'}).encode(), headers={'Content-Type': 'application/json'})
rot = json.loads(urllib.request.urlopen(req).read())['rotation']
req = urllib.request.Request('http://127.0.0.1:8787/api/sim', data=json.dumps({'rotation': rot, 'iterations': 1000}).encode(), headers={'Content-Type': 'application/json'})
result = json.loads(urllib.request.urlopen(req, timeout=600).read())['result']
logs = result['logs']
lines = logs.split('\n')
open(r'backend\tools\sample_log.txt', 'w', encoding='utf-8').write(logs)

# Categorize
counts = {}
for l in lines:
    m = re.search(r'\] (.*)$', l)
    key = l[7:40]
    counts[key] = counts.get(key, 0) + 1

interesting = [l for l in lines if re.search(r'(?i)walking|auto shot|melee|swung|swing|stopped', l)]
print('movement/swing-ish lines:', len(interesting))
for l in interesting[:30]:
    print('  ', l[:140])
