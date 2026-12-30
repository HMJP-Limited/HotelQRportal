"""Read-only inventory. An unreferenced image can still be a rollback base."""
import json,subprocess,os,shutil
from pathlib import Path
def docker(*args):
    return subprocess.check_output(['docker',*args],text=True,timeout=600).splitlines()
refs=set()
for c in docker('ps','-aq'):
    refs.update(docker('inspect','-f','{{.Image}}',c))
roots=Path('/srv/hotelqr-provisioning')
dependencies=set()
for pat in ['*/repo/single/node_modules','*/repo/single/*/*/node_modules']:
    for link in roots.glob(pat):
        if link.is_symlink():dependencies.add(str(link.resolve()))
print(json.dumps(dict(dependencies=sorted(dependencies),free=shutil.disk_usage(roots).free)))
for line in docker('image','ls','--no-trunc','--format','{{.ID}} {{.Repository}}:{{.Tag}}'):
    iid,tag=line.split()
    status='in use' if iid in refs else 'review manually'
    print(json.dumps(dict(image=iid,tag=tag,status=status)))
