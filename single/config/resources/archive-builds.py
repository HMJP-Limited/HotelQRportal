"""Compress idle, untracked API build outputs. Never touch release downloads or source."""
import argparse,fcntl,glob,os,re,subprocess,time
from pathlib import Path
ROOT=Path('/srv/hotelqr-provisioning')
def held(path):
    return any((p/'HOLD').exists() for p in [path,*path.parents])
def candidates(base,mounts,busy,cut):
    app=base/'repo/single/apps/api/dist'
    stage=base/'stage/api/dist'
    if held(app) or not app.is_dir() or app.resolve()!=app:return []
    dirs=[app]
    if stage.exists():dirs.append(stage)
    if any(held(d) or d.resolve()!=d or not d.is_dir() or any(str(d).startswith(s+'/') or s.startswith(str(d)) for s in mounts) or any(s.startswith(str(d)) for s in busy) for d in dirs):return []
    if not (app/'main.js').is_file():return []
    seen={}
    for d in dirs:
        for p in [d,*d.rglob('*')]:
            st=p.lstat()
            if st.st_uid or st.st_mtime>cut or p.is_symlink() or p.name=='HOLD':return []
            if p.is_dir():continue
            if not p.is_file() or p.suffix not in ('.js','.map','.ts','.json'):return []
            seen.setdefault(st.st_ino,[st.st_nlink,0])[1]+=1
    if any(a!=b for a,b in seen.values()):return []
    tracked=subprocess.run(['git','-C',str(base/'repo'),'ls-files','single/apps/api/dist'],capture_output=True)
    if tracked.returncode or tracked.stdout:return []
    return [str(d.relative_to(base)) for d in dirs]
def run(apply):
    refs=subprocess.check_output(['docker','ps','-aq'],text=True).split()
    if not refs:return
    mounts=subprocess.check_output(['docker','inspect','-f','{{range .Mounts}}{{println .Source}}{{end}}',*refs],text=True).split()
    for base in sorted(ROOT.iterdir()):
        if not re.fullmatch(r'(?:2026122[5-7]-rc48-\d+|[a-z-]+\d{2,3})',base.name) or base.resolve()!=base:continue
        with open(ROOT/'production-release.lock','rb') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            target=base/'archived-api-build.tar.gz'
            if target.exists() or target.is_symlink():continue
            busy=[os.path.realpath(p) for pat in ('/proc/[0-9]*/cwd','/proc/[0-9]*/fd/*') for p in glob.glob(pat)]
            if any(p.startswith(str(base)+'/') for p in busy):continue
            dirs=candidates(base,mounts,busy,time.time()-86400*2)
            if not dirs:continue
            print(base.name,dirs,flush=True)
            if apply:
                # Keep a restorable archive at the release root and compare every member.
                with target.open('xb') as f:
                    subprocess.run(['tar','-czf','-',*dirs],cwd=base,stdout=f,check=True)
                    f.flush();os.fsync(f.fileno())
                subprocess.run(['tar','-dzf',str(target)],cwd=base,check=True)
                if candidates(base,mounts,busy,time.time()-86400*2)!=dirs:continue
                for d in dirs:
                    for p in (base/d).rglob('*'):
                        if p.is_file() and not p.is_symlink():p.unlink()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    run(parser.parse_args().apply)
