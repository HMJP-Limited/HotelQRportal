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
        last=p.stat().st_mtime
        unsafe=False
        guards=set()
        closed=p/'.closed-for-retirement'
        def fault(err):
            nonlocal errors
            errors+=1
        for d,folders,files in os.walk(p,onerror=fault):
            path=Path(d)
            guards.update(set(folders)&{'.git','node_modules','volumes','data','backups'})
            if 'HOLD' in files:guards.add('Hold')
            if set(folders)&{'.git','node_modules','volumes','data','backups'} or 'HOLD' in files:unsafe=True
            try:
                count=len(folders)
                folders[:]=[x for x in folders if not (path/x).is_symlink() and (path/x).stat().st_dev==dev]
                if len(folders)!=count:unsafe=True;guards.add('Link or mount')
                last=max(last,path.stat().st_mtime)
            except OSError:
                errors+=1
                folders.clear()
            for name in files:
                q=path/name
                try:
                    st=q.lstat()
                    last=max(last,st.st_mtime)
                    if st.st_nlink>1 or q.is_symlink():unsafe=True;guards.add('Shared inode' if st.st_nlink>1 else 'Link')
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
        idle=int((time.time()-last)//86400)
        token=str(p.stat().st_ino)+'-'+str(int(last*1000))
        reason='Protected' if unsafe or errors or shared or deps or total>512*1024**2 or p.name=='completed-workspaces' else 'Active' if idle<3 else 'Closed' if closed.is_file() else 'Review ownership'
        if errors:guards.add('Scan errors')
        if total>512*1024**2:guards.add('Over 512 MiB')
        if p.name=='completed-workspaces':guards.add('Archive')
        rows.append(dict(name=p.name,guards=sorted(guards),idle=idle,classification=reason,token=token,bytes=total,dependencies=deps,shared=shared,held=(p/'HOLD').exists(),errors=errors))
    return dict(at=int(time.time()),rows=sorted(rows,key=lambda x:-x['bytes']),duplicates=[sorted(x) for x in locks.values() if len(x)>1])
if __name__=='__main__':
    report=scan(ROOT)
    with tempfile.NamedTemporaryFile(mode='w',dir=STATE,delete=False) as f:json.dump(report,f)
    os.replace(f.name,STATE/'workspaces.json')
