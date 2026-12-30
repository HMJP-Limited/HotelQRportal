"""Preview by default. Only retire independent private copies of queued Standard releases."""
import time,argparse,fcntl,glob,hashlib,json,os,re,subprocess
from pathlib import Path
root=Path('/srv/hotelqr-provisioning')
def digest(path):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOATIME|os.O_NOFOLLOW),'rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()
def candidates(queue,idle):
    for version in queue:
        match=re.fullmatch(r'1\.0\.0-rc\.48\.(\d{3})',version)
        if not match:continue
        base=root/('people'+match[1])/'release'
        private=base/'standard'/('HotelQR-POS-'+version+'-AllUsers-x64.exe')
        if not private.is_file() or private.resolve()!=private or any((d/'HOLD').exists() for d in private.parents):continue
        st=private.lstat()
        if time.time()-max(st.st_mtime,st.st_ctime)<idle or st.st_nlink!=1 or st.st_uid or st.st_mode&0o022:continue
        h=(base/'standard/SHA256SUMS.txt').read_text().split()[0]
        if not re.fullmatch('[0-9a-f]{64}',h):continue
        public=root/'20261218-rc21/artifacts'/(h+'.exe')
        if not public.is_file() or public.resolve()!=public or not public.samefile(base/'origin'/public.name):continue
        if h!=digest(private) or h!=digest(public):continue
        if any(os.path.realpath(a)==str(private) for a in glob.glob('/proc/[0-9]*/fd/*')):continue
        if private.lstat()==st:yield private,st.st_blocks*512
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--apply',action='store_true')
    with open(root/'production-release.lock','rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        apply=parser.parse_args().apply
        policy=json.loads(Path('/var/lib/hotelqr-resources/state.json').read_text())['settings']
        if not all(policy[key] for key in ('enabled','postBuild','duplicates')):raise SystemExit()
        idle=max(60,policy['idleMinutes'])*60
        sql="select queue from pos_retention where fault is null and settings->>'enabled'='true' and checked_at>now()-interval '15 minutes'"
        queue=json.loads(subprocess.check_output(['docker','exec','hotelqrportal-postgres-1','psql','-XAt','-U','hotelqr','-d','hotelqr','-c',sql]))
        for path,size in candidates(queue,idle):
            if apply:path.unlink()
            print('removed' if apply else 'eligible',path,size)
