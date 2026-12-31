"""Process closed, root-owned workspaces atomically handed to the retirement queue."""
import hashlib,json,os,re,shutil,stat,subprocess as sp,tarfile,tempfile,time,fcntl
from pathlib import Path
QUEUE=Path('/srv/hotelqr-provisioning/completed-workspaces')
STATE=Path('/var/lib/hotelqr-resources')
def files(base):
    result={}
    for p in [base,*base.rglob('*')]:
        st=p.lstat()
        if p.name=='HOLD' or p.is_symlink() or st.st_uid!=os.getuid() or st.st_mode&0o022 or p.is_mount():
            raise ValueError('Protected workspace')
        if p.is_dir():continue
        if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1:raise ValueError('Shared or special file')
        result[str(p.relative_to(base))]=st.st_size
    return result

def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def remote(*args,**kw):
    return sp.run(['bash',str(Path(__file__).with_name('box')), *args],check=True,timeout=420,**kw)

def in_use(base):
    for proc in Path('/proc').glob('[0-9]*'):
        for fd in [proc/'cwd',*proc.glob('fd/*')]:
            try:
                if fd.readlink().is_relative_to(base):return True
            except FileNotFoundError:pass
    return False

def retire(base):
    if base.parent!=QUEUE or base.resolve()!=base or not re.fullmatch('[a-zA-Z0-9_-]+[.]ready',base.name):return
    listing=files(base)
    if not listing or sum(listing.values())>512*1024**2:return
    if in_use(base):return
    with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
        t=Path(tmp)
        if shutil.disk_usage(t).free<sum(listing.values())*4+536870912:return
        key=t/'key'
        sp.run(['age-keygen','-o',key],check=True,stderr=sp.DEVNULL)
        pub=sp.check_output(['age-keygen','-y',key],text=True).strip()
        hashes={name:digest(base/name) for name in listing}
        with tarfile.open(t/'data','w:gz') as tar:
            for name in listing:tar.add(base/name,arcname=name,recursive=False)
        sp.run(['age','-R','/etc/hotelqr-signing-backup/database-recipient.txt','-r',pub,'-o',t/'encrypted',t/'data'],check=True)
        h=digest(t/'encrypted')
        dest='TernopilDew/HotelQR-POS-Archive/recovery/workspace-'+h+'.tar.age'
        with (t/'encrypted').open('rb') as f:remote('dd','of='+dest,'bs=1048576',stdin=f)
        with (t/'download').open('wb') as f:remote('dd','if='+dest,'bs=1048576',stdout=f)
        if digest(t/'download')!=h:raise ValueError('Archive mismatch')
        sp.run(['age','-d','-i',key,'-o',t/'restored',t/'download'],check=True)
        if digest(t/'restored')!=digest(t/'data'):raise ValueError('Restore failed')
        with tarfile.open(t/'restored') as tar:
            for name,expected in hashes.items():
                if hashlib.file_digest(tar.extractfile(name),'sha256').hexdigest()!=expected:raise ValueError('File mismatch')
        if in_use(base) or files(base)!=listing or any(digest(base/n)!=v for n,v in hashes.items()):return
        size=sum((base/n).stat().st_blocks*512 for n in listing)
        with (STATE/'workspace-log.jsonl').open('a') as log:
            def record(freed):
                print(json.dumps(dict(at=int(time.time()),workspace=base.name,archive=dest,freed=freed)),file=log,flush=True)
                os.fsync(log.fileno())
            record(0)
            shutil.rmtree(base)
            record(size)
def handoff(ticket,days):
    request=json.loads(ticket.read_text())
    name=request['name']
    if not re.fullmatch('[a-zA-Z0-9_-]+',name) or name=='completed-workspaces':return
    source=QUEUE.parent/name
    dest=QUEUE/(name+'.ready')
    marker=source/'.closed-for-retirement'
    if dest.exists() or source.resolve()!=source or not marker.is_file() or marker.read_text().strip()!=name:return
    if (source/'.git').exists() or (QUEUE.parent/'HOLD').exists():return
    listing=files(source)
    if sum(listing.values())>512*1024**2:return
    last=max(x.lstat().st_mtime for x in [source,*source.rglob('*')])
    if time.time()-last<86400*max(3,days) or time.time()-request['at']>86400:return
    if str(source.stat().st_ino)+'-'+str(int(last*1000))!=request['token']:return
    if in_use(source):return
    source.rename(dest)
    ticket.rename(ticket.with_suffix('.approved'))

if __name__=='__main__':
    os.umask(0o077)
    with (STATE/'workspace.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        cfg=json.loads((STATE/'state.json').read_text())['settings']
        if cfg['enabled'] and cfg['testing']:
            for ticket in STATE.glob('retire-*.ticket'):
                try:handoff(ticket,cfg['buildDays'])
                except (ValueError,OSError,KeyError):continue
            for d in sorted(QUEUE.glob('*.ready')):retire(d)
