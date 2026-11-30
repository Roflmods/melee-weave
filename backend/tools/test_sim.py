import json
import urllib.request
import time

t0 = time.time()
# 1. parse max weave
req = urllib.request.Request(
    'http://127.0.0.1:8787/api/siml/parse',
    data=json.dumps({'preset': 'max_weave'}).encode(),
    headers={'Content-Type': 'application/json'})
rot = json.loads(urllib.request.urlopen(req).read())['rotation']
print(f'parse: {time.time()-t0:.1f}s')

# 2. run sim
t0 = time.time()
req = urllib.request.Request(
    'http://127.0.0.1:8787/api/sim',
    data=json.dumps({'rotation': rot, 'iterations': 3000}).encode(),
    headers={'Content-Type': 'application/json'})
resp = json.loads(urllib.request.urlopen(req, timeout=600).read())
print(f'sim: {time.time()-t0:.1f}s')
result = resp['result']
pm = result['raidMetrics']['parties'][0]['players'][0]
print('dps:', pm['dps'])
print('iterations done:', result.get('iterationsDone'))
logs = result.get('logs', '')
print('logs chars:', len(logs))
lines = logs.split('\n')
print('log lines:', len(lines))
for line in lines[:15]:
    print('   ', line[:120])
# count interesting lines
import re
print('movement lines:', sum(1 for l in lines if 'Walking from' in l))
print('cast-began lines:', sum(1 for l in lines if 'Casting ' in l))
print('auto-delay lines:', sum(1 for l in lines if 'delayed by' in l))
