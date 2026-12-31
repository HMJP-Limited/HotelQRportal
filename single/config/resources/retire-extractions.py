"""Retire only reproducible test extractions in superseded private draft folders."""
import argparse,fcntl,glob,hashlib,json,os,subprocess,time
from pathlib import Path
ROOT=Path('/srv/hotelqr-provisioning')
DRAFTS=('*/first/release','*/preview-release','*/first-pass/release','*/initial/release','*/before-gateways/release','*/draft')
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def safe(p,age):
    if not p.is_file() or p.resolve()!=p or any((d/'HOLD').exists() for d in p.parents):return False
    s=p.lstat()
    return s.st_uid==os.geteuid() and not s.st_mode&0o022 and time.time()-max(s.st_mtime,s.st_ctime)>age
def check(base,ed,age,apply,journal):
    d=base/ed
    files=list(d.glob('HotelQR-POS-*.exe'))
    if len(files)!=1:return
    archive=files[0]
    if not all(safe(x,age) for x in [archive,d/'SHA256SUMS.txt',d/'payload.sha256']):return
    checksum=(d/'SHA256SUMS.txt').read_text().split()[0]
    if digest(archive)!=checksum:return
    for key in ['HotelQR POS.exe','resources/app.asar']:
        p=base/('extract-'+ed)/key
        if not safe(p,age) or p.stat().st_nlink!=1:continue
        st=p.stat()
        h=digest(p)
        if h+'  win/'+key not in (d/'payload.sha256').read_text().splitlines():continue
        with subprocess.Popen(['7z','x','-so',str(archive),key],stdout=subprocess.PIPE) as proc:
            original=hashlib.file_digest(proc.stdout,'sha256').hexdigest()
            if proc.wait() or original!=h:continue
        if any(os.path.realpath(x)==str(p) for x in glob.glob('/proc/[0-9]*/fd/*')):continue
        row=json.dumps(dict(archive=str(archive),sha256=checksum,member=key,path=str(p),digest=h,bytes=st.st_blocks*512))
        if apply:
            with journal.open('a') as f:
                print(row,file=f,flush=True)
                os.fsync(f.fileno())
            if safe(p,age) and p.stat()==st and digest(archive)==checksum:p.unlink()
            else:continue
        print(row,flush=True)
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--apply',action='store_true')
    apply=cli.parse_args().apply
    state=Path('/var/lib/hotelqr-resources')
    with (ROOT/'production-release.lock').open('rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        s=json.loads((state/'state.json').read_text())['settings']
        if not all(s[k] for k in ('enabled','postBuild','testing','staging','duplicates')):raise SystemExit()
        ids=subprocess.check_output(['docker','ps','-aq'],text=True).split()
        mounts=subprocess.check_output(['docker','inspect','-f','{{json .Mounts}}',*ids],text=True)
        for pattern in DRAFTS:
            for base in ROOT.glob(pattern):
                if base.resolve()!=base or str(base) in mounts:continue
                for ed in ['standard','legacy']:check(base,ed,max(86400,60*s['idleMinutes']),apply,state/'extracted.jsonl')
