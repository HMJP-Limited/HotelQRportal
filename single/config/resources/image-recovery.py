"""Queue encrypted Docker exports and accept results only from a pinned recovery worker."""
import hashlib,json,os,re,shutil,subprocess as sp,tempfile,time
from pathlib import Path
ROOT=Path('/var/lib/hotelqr-resources')
WORKER=Path('/etc/hotelqr-image-recovery/worker')
BOX=Path('/usr/local/libexec/hotelqr-completed/box')
def validate(request,result,now):
    return (all(request[k]==result.get(k) for k in ('restoredId','offsite','sha256'))
        and type(result.get('verifiedAt')) is int and 0<=now-result['verifiedAt']<86400)
def store(path,data):
    tmp=path.with_suffix('.partial')
    tmp.write_text(json.dumps(data))
    tmp.replace(path)
def batch(image):
    if not re.fullmatch('sha256:[a-f0-9]{64}',image):raise ValueError()
    queue=ROOT/'recovery-queue'
    queue.mkdir(mode=0o700,exist_ok=True)
    name=image[7:]+'.json'
    record=queue/name
    if not record.exists():
        with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
            encrypted=Path(tmp)/'image.age'
            size=int(sp.check_output(['docker','image','inspect','-f','{{.Size}}',image]))
            if size*2+1024**3>shutil.disk_usage(tmp).free:return
            with sp.Popen(['docker','image','save',image],stdout=sp.PIPE) as export:
                sp.run(['age','-R','/etc/hotelqr-signing-backup/database-recipient.txt','-o',encrypted],stdin=export.stdout,check=True,timeout=900)
                if export.wait()!=0:raise ValueError('Incomplete Docker export')
            with encrypted.open('rb') as src:
                digest=hashlib.file_digest(src,'sha256').hexdigest()
                src.seek(0)
                dest='TernopilDew/HotelQR-POS-Archive/recovery/image-'+digest+'.age'
                sp.run(['bash',BOX,'dd','of='+dest,'bs=1048576'],stdin=src,timeout=1200,check=True)
            # Check the remote encrypted bytes before admitting a job for restoration.
            with sp.Popen(['bash',BOX,'cat',dest],stdout=sp.PIPE) as proc:
                fetched=hashlib.file_digest(proc.stdout,'sha256').hexdigest()
                if proc.wait()!=0 or fetched!=digest:raise ValueError('Offsite read-back failed')
            store(record,dict(restoredId=image,sha256=digest,offsite=dest))
    req=json.loads(record.read_text())
    if not WORKER.exists():return
    if WORKER.resolve()!=WORKER or WORKER.stat().st_uid or WORKER.stat().st_mode&0o022:raise ValueError('Unsafe recovery worker')
    result=json.loads(sp.check_output([WORKER],input=json.dumps(req).encode(),timeout=3600))
    if not validate(req,result,time.time()):raise ValueError('Recovery evidence mismatch')
    verified=ROOT/'verified-images'
    verified.mkdir(exist_ok=True,mode=0o700)
    store(verified/name,result)
if __name__=='__main__':
    import runpy
    os.umask(0o077)
    retire=runpy.run_path(str(Path(__file__).with_name('image-retirement.py')))
    retire['run'](False,batch)
