"""Report physical usage once per inode. No path or file contents leave this host."""
from pathlib import Path
import json, os, time, re, hashlib, tempfile
ROOT=Path('/srv/hotelqr-provisioning')
STATE=Path('/var/lib/hotelqr-resources')
def scan(base):
    seen=set()
    locks={}
    rows=[]
    dev=base.stat().st_dev
    for p in sorted(base.iterdir()):
        if p.is_symlink() or not p.is_dir() or not re.fullmatch('[A-Za-z0-9._-]+',p.name):continue
        total=deps=shared=errors=0
        for d,folders,files in os.walk(p):
            path=Path(d)
            try:
                folders[:]=[x for x in folders if not (path/x).is_symlink() and (path/x).stat().st_dev==dev]
            except OSError:
                errors+=1
                folders.clear()
            for name in files:
                q=path/name
                try:
                    st=q.lstat()
                    if st.st_dev!=dev or q.is_symlink():continue
                    if st.st_nlink>1:
                        if st.st_ino in seen:
                            shared+=st.st_blocks*512
                            continue
                        seen.add(st.st_ino)
                    total+=st.st_blocks*512
                    if 'node_modules' in path.parts:deps+=st.st_blocks*512
                    if name=='pnpm-lock.yaml' and st.st_size<8000000 and 'node_modules' not in path.parts:
                        with os.fdopen(os.open(q,os.O_RDONLY|os.O_NOFOLLOW),'rb') as f:
                            locks.setdefault(hashlib.file_digest(f,'sha256').hexdigest(),set()).add(p.name)
                except OSError:errors+=1
        rows.append(dict(name=p.name,bytes=total,dependencies=deps,shared=shared,held=(p/'HOLD').exists(),errors=errors))
    return dict(at=int(time.time()),rows=sorted(rows,key=lambda x:-x['bytes']),duplicates=[sorted(x) for x in locks.values() if len(x)>1])
if __name__=='__main__':
    report=scan(ROOT)
    with tempfile.NamedTemporaryFile(mode='w',dir=STATE,delete=False) as f:json.dump(report,f)
    os.replace(f.name,STATE/'workspaces.json')
