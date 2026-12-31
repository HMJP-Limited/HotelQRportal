"""Retire reproducible, explicitly archived API and edge images. No force or parent pruning."""
import datetime,fcntl,json,re,subprocess,time,sys,hashlib
from pathlib import Path
state=Path('/var/lib/hotelqr-resources')
root=Path('/srv/hotelqr-provisioning')
def docker(*args):return subprocess.check_output(['docker',*args],text=True,timeout=300).strip()
def eligible(tag,meta,protected,age):
    match=re.fullmatch(r'hotelqrportal-(api|edge):people(\d{3})-([0-9a-f]{7})',tag)
    if not match or meta['Id'] in protected or age<7*86400:return False
    rev=(meta['Config'].get('Labels') or {}).get('org.opencontainers.image.revision','')
    return len(rev)==40 and rev.startswith(match[3]) and meta['RepoTags']==[tag]
def verified(image,now):
    name=image[7:]+'.json'
    files=[state/folder/name for folder in ('recovery-queue','verified-images')]
    try:
        for f in files:
            if not f.is_file() or f.resolve()!=f or f.stat().st_uid or f.stat().st_mode&0o022:return False
        request,result=[json.loads(f.read_text()) for f in files]
        digest=request['sha256']
        return (bool(re.fullmatch('[a-f0-9]{64}',digest)) and request['restoredId']==image and
          request['offsite']=='TernopilDew/HotelQR-POS-Archive/recovery/image-'+digest+'.age' and
          all(result[k]==request[k] for k in ('restoredId','sha256','offsite')) and
          type(result['verifiedAt']) is int and 0<=now-result['verifiedAt']<86400)
    except (ValueError,OSError,KeyError,TypeError):return False

def run(apply,queue=None):
    if not queue and not (state/"verified-images").is_dir():return
    policy=json.loads((state/'state.json').read_text())['settings']
    if not all(policy[k] for k in ('enabled','builds','postBuild')):return
    refs=docker('ps','-aq').split()
    if not refs:return
    keep=set(docker('inspect','-f','{{.Image}}',*refs).split())
    for app in ['api','edge']:
        names=docker('image','ls','--format','{{.Repository}}:{{.Tag}}','hotelqrportal-'+app).split()
        for tag in [t for t in names if ':people' in t][max(3,policy.get("rollbackVersions",3)):]:
            info=json.loads(docker('image','inspect',tag))[0]
            age=time.time()-datetime.datetime.fromisoformat(info['Created'].replace('Z','+00:00')).timestamp()
            if not eligible(tag,info,keep,age):continue
            base=root/('people'+tag.split(':people')[1].split('-')[0])
            if (base/'HOLD').exists() or (root/'HOLD').exists():continue
            restored=verified(info['Id'],time.time())
            if queue:
                if restored:continue
                record=state/"recovery-queue"/(info["Id"][7:]+".json")
                if record.exists() and not Path("/etc/hotelqr-image-recovery/worker").exists():continue
                queue(info["Id"])
                return
            # Independent archive verifier supplies one receipt per immutable image.
            if not restored:continue
            if (base/'HOLD').exists() or (root/'HOLD').exists():continue
            if apply and docker('image','inspect','-f','{{.Id}}',tag)==info['Id']:
                docker('image','rm','--no-prune',tag)
            print(json.dumps(dict(at=int(time.time()),tag=tag,image=info['Id'],applied=apply)),flush=True)
if __name__=='__main__':
    with (root/'production-release.lock').open('rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        run('--apply' in sys.argv)
