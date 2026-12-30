"""Coalesce byte-identical, content-named assets of inactive private builds."""
import argparse, fcntl, hashlib, os, re, stat, subprocess, time, tempfile
from pathlib import Path

ROOT = Path('/srv/hotelqr-provisioning')
ASSET = re.compile(r'[\w.-]+-[\w-]{8}\.(js|css|woff2|wav|png|webp)')
def digest(path):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NOATIME),'rb') as f:
        return hashlib.file_digest(f,'sha256').digest()

def compact(root, mounts, apply=False, age=3*86400):
    seen, count, size = {}, 0, 0
    busy = {os.path.realpath(fd) for fd in Path('/proc').glob('[0-9]*/fd/*')}
    cutoff = time.time()-age
    for base in sorted(root.glob('*/repo/single/apps/*/dist/assets')):
        if base.parents[1].name not in ('staff','superadmin') or base.resolve()!=base: continue
        if any((d/'HOLD').exists() or d in mounts for d in [base,*base.parents] if d!=Path('/')): continue
        if base.stat().st_mtime>cutoff: continue
        for f in sorted(base.iterdir()):
            if not ASSET.fullmatch(f.name) or str(f) in busy or f in mounts: continue
            st=f.lstat()
            if (not stat.S_ISREG(st.st_mode) or st.st_uid!=os.geteuid() or st.st_mode&0o022
                or max(st.st_mtime,st.st_ctime)>cutoff or st.st_size<4096 or os.listxattr(f)): continue
            key=(f.name,st.st_size,st.st_mode,st.st_gid,st.st_dev,digest(f))
            other=seen.setdefault(key,f)
            if st.st_nlink!=1 or f.samefile(other): continue
            otherstat=other.lstat()
            if digest(other)!=digest(f) or f.lstat()!=st or other.lstat()!=otherstat:continue
            if apply:
                with tempfile.TemporaryDirectory(dir=base) as tmp:
                    link=Path(tmp)/'copy'
                    os.link(other,link,follow_symlinks=False)
                    if not link.samefile(other) or f.lstat()!=st or digest(link)!=digest(f):
                        raise RuntimeError('Asset changed during verification')
                    os.replace(link,f)
            count+=1
            size+=st.st_blocks*512
    return count,size

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    with (ROOT/'production-release.lock').open('rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        containers=subprocess.check_output(['docker','ps','-aq'],text=True).split()
        mounts=subprocess.check_output(['docker','inspect','-f','{{range .Mounts}}{{println .Source}}{{end}}',*containers],text=True)
        print('Applied' if args.apply else 'Preview',compact(ROOT,{Path(p) for p in mounts.splitlines() if p}))
