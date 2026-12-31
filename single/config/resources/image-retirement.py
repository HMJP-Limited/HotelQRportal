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
            if queue:
                record=state/"recovery-queue"/(info["Id"][7:]+".json")
                if record.exists() and not Path("/etc/hotelqr-image-recovery/worker").exists():continue
                queue(info["Id"])
                return
            # Independent archive verifier supplies one receipt per immutable image.
            receipt=state/'verified-images'/(info['Id'].split(':')[1]+'.json')
            if not receipt.is_file() or receipt.resolve()!=receipt or receipt.stat().st_uid or receipt.stat().st_mode&0o022:continue
            evidence=json.loads(receipt.read_text())
            if evidence.get('restoredId')!=info['Id'] or not evidence.get('offsite') or not 0<=time.time()-evidence.get('verifiedAt',0)<86400:continue
            if apply and docker('image','inspect','-f','{{.Id}}',tag)==info['Id']:
                docker('image','rm','--no-prune',tag)
            print(json.dumps(dict(at=int(time.time()),tag=tag,image=info['Id'],applied=apply)),flush=True)
if __name__=='__main__':
    with (root/'production-release.lock').open('rb') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        run('--apply' in sys.argv)
