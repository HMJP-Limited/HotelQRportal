"""Restore retired staging files from checksummed local build outputs."""
import json,os,runpy,shutil,sys
from pathlib import Path
lib=runpy.run_path(str(Path(__file__).with_name('retire-stage.py')))
def restore(row,root):
    p,q=Path(row['path']),Path(row['source'])
    base=root/p.relative_to(root).parts[0]
    if not (p.resolve()==p and q.resolve()==q and any(
        p.is_relative_to(base/d) and q==base/'repo/single/apps'/src/p.relative_to(base/d)
        for d,src in lib['PATHS'].items())):raise ValueError('Outside stage')
    if lib['digest'](q)!=row['sha256']:raise ValueError('Changed source')
    if p.exists():
        if lib['digest'](p)!=row['sha256']:raise ValueError('Conflict')
        return
    with q.open('rb') as src,p.open('xb') as dst:shutil.copyfileobj(src,dst)
    if lib['digest'](p)!=row['sha256']:raise ValueError('Verification failed')
if __name__=='__main__':
    for line in sys.stdin:restore(json.loads(line),lib['ROOT'])
