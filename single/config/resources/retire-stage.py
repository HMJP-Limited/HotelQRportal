"""Retire reproducible staging outputs only, never sources or public artifacts."""
import argparse,fcntl,glob,hashlib,json,os,re,subprocess,time
from pathlib import Path

ROOT=Path('/srv/hotelqr-provisioning')
PATHS={'stage/api/dist':'api/dist','stage/api/guides':'api/assets/guides',
       'stage/edge/staff':'staff/dist','stage/edge/superadmin':'superadmin/dist',
       'practice/app/renderer':'staff/dist','practice/app2/renderer':'staff/dist',
       'release/renderer-standard':'staff/dist','release/renderer-legacy':'staff/dist'}

def digest(p):
    with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NOATIME),'rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def scan(base,busy,age):
    for folder,source in PATHS.items():
        stage=base/folder
        for p in stage.rglob('*'):
            q=base/'repo/single/apps'/source/p.relative_to(stage)
            if p.resolve()!=p or q.resolve()!=q or not p.is_file() or not q.is_file():continue
            if any((d/'HOLD').exists() for d in p.parents):continue
            st=p.lstat()
            if st.st_nlink!=1 or str(p) in busy or str(q) in busy or st.st_uid!=os.geteuid() or st.st_mode&0o022:continue
            if time.time()-max(st.st_ctime,st.st_mtime)<age or st.st_size!=q.stat().st_size:continue
            h=digest(q)
            if digest(p)==h and p.lstat()==st:yield p,q,h,st

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--apply',action='store_true')
    opts=cli.parse_args()
    with open(ROOT/'production-release.lock','rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        policy=json.loads(Path('/var/lib/hotelqr-resources/state.json').read_text())['settings']
        if not all(policy[k] for k in ('enabled','postBuild','duplicates')):raise SystemExit('Cleanup disabled')
        sql="select queue from pos_retention where fault is null and settings->>'enabled'='true' and checked_at>now()-interval '15 minutes'"
        queue=json.loads(subprocess.check_output(['docker','exec','hotelqrportal-postgres-1','psql','-XAt','-U','hotelqr','-d','hotelqr','-c',sql]))
        busy={os.path.realpath(x) for x in glob.glob('/proc/[0-9]*/fd/*')}
        mounts=subprocess.check_output(['docker','inspect','-f','{{json .Mounts}}',*subprocess.check_output(['docker','ps','-aq'],text=True).split()],text=True)
        for v in queue:
            m=re.fullmatch(r'1\.0\.0-rc\.48\.(\d{3})',v)
            if not m:continue
            base=ROOT/('people'+m[1])
            if not base.exists() or base.resolve()!=base:continue
            if any(str(base/d) in mounts for d in ('stage','practice','release')):continue
            for p,q,h,st in scan(base,busy,max(3600,policy['idleMinutes']*60)):
                print(json.dumps(dict(path=str(p),source=str(q),sha256=h,bytes=st.st_blocks*512,apply=opts.apply)),flush=True)
                if opts.apply and p.lstat()==st and digest(q)==h:p.unlink()
