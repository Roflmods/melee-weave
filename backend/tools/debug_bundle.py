import sys
sys.path.insert(0, 'backend')
from pathlib import Path
import server

apls = Path(r'REFERENCE FILES DO NOT CHANGE/ui/specs/hunter/dps/apls')
used = server.bundle_siml(apls / 'walk_in.apl.siml', set(), [], _top=False)
collected = []
over = server.apply_with_overrides(used, '$shoot_spot = max($ranged_range, 11.67)', collected)
print('OVERRIDES:', collected)
print('---- walk_in bundled tail:')
print('\n'.join(over.splitlines()[-14:]))
print()
print('---- default bundle lines 55-75:')
t = server.bundle_siml(apls / 'default.apl.siml')
ls = t.splitlines()
for i, l in enumerate(ls[54:75]):
    print(f'{i+56:3d}|{l}')
