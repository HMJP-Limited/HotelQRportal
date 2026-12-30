"""PostgreSQL backup policy and worker. Only the systemd oneshot runs Docker."""
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import fcntl
import hashlib
import json
import os
import pwd
import re
import secrets
import shutil
import stat
import subprocess
import tempfile

ROOT = Path('/etc/hotelqr-signing-backup')
ZONE = ZoneInfo('Africa/Lagos')
DEFAULT = dict(enabled=False, frequency='daily', day=1, time='02:15', retention=30)
ARCHIVE = re.compile(r'hotelqr-\d{8}T\d{6}Z-[0-9a-f]{16}\.dump\.age')
PG = ['/usr/bin/docker', 'exec', 'hotelqrportal-postgres-1']
MIN_KEEP = 3


def now():
    return datetime.now(ZONE)


def next_run(plan, after):
    if not plan['enabled']:
        return None
    h, m = map(int, plan['time'].split(':'))
    slot = after.astimezone(ZONE).replace(hour=h, minute=m, second=0, microsecond=0)
    for _ in range(33):
        day = slot.isoweekday() if plan['frequency'] == 'weekly' else slot.day
        if slot > after and (plan['frequency'] == 'daily' or day == plan['day']):
            return slot.isoformat()
        slot += timedelta(days=1)
    raise ValueError('Invalid calendar')


def validate(plan):
    if not (isinstance(plan, dict) and plan.keys() - {'weeks','months'} == DEFAULT.keys()
            and all(type(plan.get(k,0)) is int and 0<=plan.get(k,0)<=limit for k,limit in [('weeks',104),('months',120)])
            and isinstance(plan['enabled'], bool)
            and plan['frequency'] in ('daily', 'weekly', 'monthly')
            and type(plan['day']) is int and 1 <= plan['day'] <= (7 if plan['frequency'] == 'weekly' else 28)
            and type(plan['retention']) is int and MIN_KEEP <= plan['retention'] <= 3650
            and isinstance(plan['time'], str) and re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', plan['time'])):
        raise ValueError('Choose a valid Lagos time and retention of 3 to 3650 days.')


@contextmanager
def state(write=False):
    path = ROOT / 'database.json'
    with (ROOT / 'database.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX if write else fcntl.LOCK_SH)
        data = json.loads(path.read_text()) if path.exists() else dict(
            revision=0, plan=DEFAULT.copy(), next=None, job=None, retry=None,
            history=[], copies=[], removed=0, restore=None)
        yield data
        if write:
            data['revision'] += 1
            with tempfile.NamedTemporaryFile(dir=ROOT, delete=False) as out:
                out.write(json.dumps(data).encode())
                out.flush()
                os.fsync(out.fileno())
            os.replace(out.name, path)
            fd = os.open(ROOT, os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)


def recipient():
    pub = (ROOT / 'database-recipient.txt').read_text().strip()
    if not re.fullmatch('age1[a-z0-9]{58}', pub):
        raise ValueError('Invalid recovery recipient')
    return pub


def identity_id():
    try:
        return hashlib.sha256(recipient().encode()).hexdigest()[:16]
    except (OSError, ValueError):
        return None


def rehearsal():
    try:
        data=json.loads((ROOT/'rehearsal.json').read_text())
        return dict(at=data['at'],passed=data['passed'] is True,seconds=data.get('seconds'),snapshot=data.get('snapshot'))
    except (OSError,KeyError,ValueError,TypeError):
        return None

def status():
    with state() as s:
        key = identity_id()
        restored = s.get('restore')
        return {k: s[k] for k in ('revision','plan','next','job','retry','removed','restore')} | {
            'rehearsal':rehearsal(), 'ready': bool(key and restored and restored['key']==key and (ROOT/'hetzner-identity.json').exists()),
            'escrow': s.get('escrow') if key and (s.get('escrow') or {}).get('key')==key else None,
            'key': key, 'history': s['history'][:25], 'count': len(s['copies']),
            'latest': s['copies'][-1] if s['copies'] else None}


def record(s, event, actor, **fields):
    entry = dict(at=now().isoformat(), event=event, actor=actor) | fields
    s['history'] = [entry, *s['history'][:99]]


def command(action, actor, data):
    with state(True) as s:
        if type(data.get('dbRevision')) is not int or s['revision'] != data['dbRevision']:
            raise ValueError('Database backup settings changed. Refresh and retry.')
        if s['job']:
            raise ValueError('A database backup is already queued or running.')
        if action == 'database_schedule':
            plan = data.get('plan')
            validate(plan)
            if plan['enabled'] and not ready(s):
                raise ValueError('Complete the recovery test before enabling backups.')
            s.update(plan=plan, next=next_run(plan, now()), retry=None)
            record(s,'Schedule saved' if plan['enabled'] else 'Schedule paused',actor,plan=plan)
        elif action == 'database_run':
            if not ready(s):
                raise ValueError('Recovery setup is incomplete.')
            s['job'] = dict(actor=actor, kind='Manual', queued=now().isoformat())
        else:
            raise ValueError('Unknown database action.')


def ready(s):
    key = identity_id()
    return key and s.get('restore') and s['restore']['key']==key and (ROOT/'hetzner-identity.json').is_file()


def expired(copies, days, at, weeks=0, months=0):
    # Never select untracked files, other generations or the last three good copies.
    cutoff = at - timedelta(days=days)
    keep=set()
    for pattern,count in [('%G-%V',weeks),('%Y-%m',months)]:
        periods=set()
        for c in reversed(copies):
            if len(periods)>=count:
                break
            key=datetime.fromisoformat(c['at']).astimezone(ZONE).strftime(pattern)
            if key not in periods:
                keep.add(c['name'])
                periods.add(key)
    return [c for c in copies[:-MIN_KEEP] if c['name'] not in keep and ARCHIVE.fullmatch(c['name'])
            and datetime.fromisoformat(c['at']) < cutoff]


def dump(folder, name, pub, snapshot=None):
    dest = folder/name
    args = [*PG, 'pg_dump', '-U', 'hotelqr', '-d', 'hotelqr', '-Fc', '-Z6',
            '--lock-wait-timeout=10s']
    if snapshot:
        args.append('--snapshot='+snapshot)
    # Only ciphertext is written to the staging directory.
    with subprocess.Popen(args, stdout=subprocess.PIPE) as pg:
        try:
            proc = subprocess.run(['/usr/bin/age','-r',pub,'-o',str(dest)],
                                  stdin=pg.stdout,timeout=900)
            proc.check_returncode()
            if pg.wait(timeout=30) or dest.stat().st_size < 1024:
                raise RuntimeError('Incomplete database dump')
        finally:
            if pg.poll() is None:
                pg.kill()
    return dest


def checksum(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


class Storage:
    """Dedicated namespace. All paths, remote operation names and endpoints are server-owned."""
    def __init__(self, folder):
        self.folder = folder
        cfg = json.loads((ROOT/'hetzner-identity.json').read_text())
        hotel = (ROOT/'property').read_text().strip()
        if not (re.fullmatch('[a-f0-9-]{36}',hotel) and
                re.fullmatch(r'[A-Za-z0-9-]+\.your-storagebox\.de',cfg['host']) and
                re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]*',cfg['user']) and
                re.fullmatch('ssh-ed25519 [A-Za-z0-9+/=]+',cfg['hostKey'])):
            raise ValueError('Invalid binding')
        key = Path(cfg['identity'])
        info = key.stat()
        if info.st_uid != 0 or info.st_mode & 0o077 or not stat.S_ISREG(info.st_mode):
            raise ValueError('Unprotected SFTP key')
        self.user = pwd.getpwnam('hotelqr-transfer')
        self.dirs = ['TernopilDew','HotelQR-Database',hotel]
        self.dest = cfg['user']+'@'+cfg['host']
        (folder/'known_hosts').write_text('['+cfg['host']+']:23 '+cfg['hostKey']+'\n')
        shutil.copyfile(key, folder/'identity')
        for f in folder.iterdir():
            f.chmod(0o600)
            os.chown(f,self.user.pw_uid,self.user.pw_gid)
        os.chown(folder,self.user.pw_uid,self.user.pw_gid)

    def run(self, commands, create=False):
        batch=[]
        for part in self.dirs:
            if create:
                batch.append('-mkdir '+part)
            batch.append('cd '+part)
        batch.extend(commands)
        subprocess.run(['/usr/bin/sftp','-q','-F','/dev/null','-P','23','-i',str(self.folder/'identity'),
            '-o','IdentitiesOnly=yes','-o','IdentityAgent=none','-o','HostKeyAlgorithms=ssh-ed25519',
            '-o','StrictHostKeyChecking=yes','-o','GlobalKnownHostsFile=/dev/null',
            '-o','UserKnownHostsFile='+str(self.folder/'known_hosts'),'-o','ConnectTimeout=15',
            '-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-b','-','--',self.dest],
            input=('\n'.join(batch)+'\n').encode(),user=self.user.pw_uid,group=self.user.pw_gid,
            extra_groups=[],env={'HOME':str(self.folder),'PATH':'/usr/bin:/bin'},cwd=self.folder,
            timeout=1200,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)

    def upload(self, name, digest):
        if not ARCHIVE.fullmatch(name):
            raise ValueError('Invalid backup name')
        temp = name+'.partial'
        try:
            self.run([f'put {name} {temp}',f'get {temp} readback'],create=True)
            with os.fdopen(os.open(self.folder/'readback',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
                if digest != hashlib.file_digest(f,'sha256').hexdigest():
                    raise RuntimeError('Checksum mismatch')
            self.run([f'rename {temp} {name}',f'ls {name}'])
        except Exception:
            try:
                self.run(['rm '+temp])
            except Exception:
                pass
            raise

    def remove(self, name, protected):
        if len(set(protected)) < MIN_KEEP or name in protected or not all(
                ARCHIVE.fullmatch(n) for n in [name,*protected]):
            raise ValueError('Retention guard')
        self.run(['ls '+p for p in protected]+['rm '+name])


def create(snapshot=None):
    at = now()
    name = at.astimezone(ZoneInfo('UTC')).strftime('hotelqr-%Y%m%dT%H%M%SZ-') + secrets.token_hex(8) + '.dump.age'
    pub = recipient()
    with tempfile.TemporaryDirectory(dir='/dev/shm',prefix='hotelqr-db-') as tmp:
        folder=Path(tmp)
        path=dump(folder,name,pub,snapshot)
        digest=checksum(path)
        size=path.stat().st_size
        store=Storage(folder)
        store.upload(name,digest)
    return dict(name=name,sha256=digest,bytes=size,at=at.isoformat(),key=hashlib.sha256(pub.encode()).hexdigest()[:16])


def prune():
    with state() as s:
        copies=s['copies']
        candidates=expired(copies,s['plan']['retention'],now(),s['plan'].get('weeks',0),s['plan'].get('months',0))
    if not candidates:
        return
    protected=[c['name'] for c in copies[-MIN_KEEP:]]
    with tempfile.TemporaryDirectory(dir='/dev/shm',prefix='hotelqr-db-') as tmp:
        store=Storage(Path(tmp))
        for old in candidates:
            store.remove(old['name'],protected)
            with state(True) as current:
                current['copies'].remove(old)
                current['removed']+=1


def claim(at):
    with state() as s:
        if not s['job'] and not (s['next'] and datetime.fromisoformat(s['next'])<=at) and not (
                s['retry'] and datetime.fromisoformat(s['retry']['at'])<=at):
            return None
    with state(True) as s:
        job=s['job']
        if not job:
            if s['next'] and datetime.fromisoformat(s['next'])<=at:
                s.update(next=next_run(s['plan'],at),retry=None)
                job=dict(kind='Scheduled',actor='scheduler')
            elif s['retry'] and datetime.fromisoformat(s['retry']['at'])<=at:
                job=s['retry']
                s['retry']=None
            else:
                return None
        # Only one OS worker holds the lifetime lock. A stale job was interrupted.
        job['started']=at.isoformat()
        s['job']=job
        return job


def tick():
    with (ROOT/'database.worker.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        job=claim(now())
        if not job:
            return
        actor=job['actor']
        try:
            with state() as s:
                if not ready(s):
                    raise RuntimeError('Unverified recovery setup')
            result=create()
            with state(True) as s:
                s['copies'].append(result)
                s['retry']=None
                record(s,job['kind']+' backup verified',actor,ok=True,**result)
        except Exception:
            with state(True) as s:
                tries=job.get('tries',0)
                if job['kind']=='Scheduled' and tries<3 and s['plan']['enabled']:
                    s['retry']=dict(kind='Scheduled',actor=actor,tries=tries+1,
                                    at=(now()+timedelta(minutes=15)).isoformat())
                record(s,'Backup failed. Check database and Hetzner access.',actor,ok=False)
                s['job']=None
            raise
        try:
            prune()
        except Exception:
            with state(True) as s:
                record(s,'Backup verified, retention cleanup incomplete.',actor,ok=False)
            raise
        finally:
            with state(True) as s:
                s['job']=None


if __name__=='__main__':
    os.umask(0o077)
    tick()
