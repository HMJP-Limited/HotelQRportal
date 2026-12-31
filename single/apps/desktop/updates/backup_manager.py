#!/usr/bin/python3 -I
"""Hotel-scoped POS signing backup broker. Only encrypted archives leave the snapshot process."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from socketserver import ThreadingUnixStreamServer
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import hotelqr_database as database
import grp, configparser, hashlib, ipaddress, json, os, pwd, re, secrets, socket
import subprocess, tempfile, threading, time

ROOT = Path('/etc/hotelqr-signing-backup')
SOCKET = Path('/run/hotelqr-backup/admin.sock')
RCLONE = '/usr/local/libexec/hotelqr-rclone'
ZONE = ZoneInfo('Africa/Lagos')
TYPES = {'hetzner':'sftp', 'hetzner-object':'s3', 'google-drive':'drive',
         'onedrive':'onedrive', 'dropbox':'dropbox', 'ftp':'ftp', 'sftp':'sftp'}
DEFAULT = {'enabled':True, 'frequency':'daily', 'time':'03:15', 'day':1}
LOCK = threading.RLock()


class Invalid(Exception):
    pass


def require(condition, message='Check the settings and try again.'):
    if not condition:
        raise Invalid(message)


def now():
    return datetime.now(ZONE)


def upcoming(schedule, after):
    if not schedule['enabled']:
        return None
    h, m = map(int, schedule['time'].split(':'))
    slot = after.replace(hour=h, minute=m, second=0, microsecond=0)
    for _ in range(33):
        day = slot.isoweekday() if schedule['frequency']=='weekly' else slot.day
        if slot > after and (schedule['frequency']=='daily' or schedule['day']==day):
            return slot.isoformat()
        slot += timedelta(days=1)
    raise Invalid('Invalid schedule.')


def atomic(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        os.fchmod(out.fileno(),0o600)
        out.write(value)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)
    fd = os.open(path.parent,os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def initial():
    return dict(revision=0, active='local', providers={}, history=[], busy=None,
                schedule=DEFAULT, next=upcoming(DEFAULT,now()), zone=str(ZONE))


def load():
    path = ROOT/'settings.bin'
    if not path.exists():
        return initial()
    data = path.read_bytes()
    return json.loads(AESGCM((ROOT/'settings.key').read_bytes()).decrypt(data[:12],data[12:],PROPERTY.encode()))


def save(state):
    key = ROOT/'settings.key'
    if not key.exists():
        atomic(key, AESGCM.generate_key(256))
    iv = os.urandom(12)
    encrypted = AESGCM(key.read_bytes()).encrypt(iv,json.dumps(state).encode(),PROPERTY.encode())
    atomic(ROOT/'settings.bin',iv+encrypted)


def public(state):
    db=database.status()
    latest=db.get('latest')
    marker=None
    if latest and state.get('replica'):
        marker=Path('/var/lib/hotelqr-replica')/(state['replica']+'-'+latest['sha256']+'.verified')
    return {**state,'mirrorVerified':bool(marker and marker.is_file() and marker.stat().st_mtime>time.time()-604800),'database':db,'providers':{name:{k:v for k,v in entry.items() if k!='secret'}
                                   for name,entry in state['providers'].items()}}


def text(value, pattern, message):
    require(isinstance(value,str) and re.fullmatch(pattern,value),message)
    return value


def configure(name, values, old):
    require(isinstance(values,dict) and name in TYPES)
    kind = TYPES[name]
    c = {'folder':text(values.get('folder'),r'[A-Za-z0-9][A-Za-z0-9 _./-]{0,159}','Enter a relative backup folder.')}
    require(all(p.strip()==p and p not in ('','.','..') for p in c['folder'].split('/')),'Check the folder path.')
    if kind=='s3':
        c['bucket']=text(values.get('bucket'),r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]','Check the bucket name.')
        c['region']=text(values.get('region'),r'fsn1|nbg1|hel1','Choose a storage location.')
        c['access']=text(values.get('access'),r'[A-Za-z0-9_-]{4,128}','Check the access key ID.')
    elif kind=='onedrive':
        c['drive']=text(values.get('drive'),r'[A-Za-z0-9!_-]{4,250}','Check the OneDrive drive ID.')
        c['type']=text(values.get('type'),r'personal|business|documentLibrary','Select your drive type.')
    elif kind in ('ftp','sftp'):
        host=text(values.get('host'),r'[a-zA-Z0-9.-]{3,250}','Use a public hostname without a URL or port.').lower()
        require('.' in host and all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',part)
                                    for part in host.split('.')),'Check the server hostname.')
        if name=='hetzner':
            require(host.endswith('.your-storagebox.de'),'Enter the Hetzner Storage Box hostname.')
        c.update(host=host,user=text(values.get('user'),r'[A-Za-z0-9@._+-]{1,128}','Check the username.'))
        if kind=='sftp':
            c['hostKey']=text(values.get('hostKey'),r'(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256) [a-zA-Z0-9+/=]{32,1600}','Enter a verified SSH public host key without a comment.')
        else:
            c['tls']=text(values.get('tls'),r'explicit|implicit','Choose the FTPS mode.')
    require(not set(values)-set(c)-{'secret'})
    secret=values.get('secret')
    if not secret and old and c=={**old['config'],'folder':c['folder']}:
        secret=old['secret']
    require(isinstance(secret,str) and 0<len(secret)<=16000,'Enter credentials for the destination.')
    if kind in ('drive','onedrive','dropbox'):
        try:
            token=json.loads(secret)
        except ValueError:
            token=None
        require(isinstance(token,dict) and all(isinstance(token.get(k),str) and token[k] for k in ('access_token','refresh_token')),
                'Paste the full OAuth token JSON with a refresh token.')
        secret=json.dumps({k:v for k,v in token.items() if k in ('access_token','token_type','refresh_token','expiry')})
    else:
        require(secret.isprintable() and secret.strip()==secret,'Check the password or secret key.')
    return dict(config=c,secret=secret,tested=None)


def snapshot():
    out=subprocess.run(['/usr/local/sbin/hotelqr-signing-backup','verify'],check=True,capture_output=True,timeout=140).stdout.decode()
    match=re.fullmatch(r'Local restore verified (HotelQR-(?:[a-f0-9]{64}|[0-9]{8}-signing)\.tar\.gz\.gpg) ([a-f0-9]{64})\s*',out)
    require(match,'Local recovery check failed.')
    path=Path('/var/backups/hotelqr-signing')/match[1]
    blob=path.read_bytes()
    require(hashlib.sha256(blob).hexdigest()==match[2],'Archive verification failed.')
    return path.name,blob


def managed_hetzner_key(cfg, folder):
    # Only root can provision this binding. Never accept key paths from the API.
    binding=json.loads((ROOT/'hetzner-identity.json').read_text())
    require(all(binding[k]==cfg[k] for k in ('host','user','hostKey')),
            'The managed key is bound to a different Storage Box.')
    key=Path(binding['identity'])
    info=key.stat()
    require(key.is_absolute() and info.st_uid==os.geteuid() and not info.st_mode & 0o077)
    temp=folder/'identity'
    with temp.open('xb') as out:
        temp.chmod(0o600)
        out.write(key.read_bytes())
    return str(temp)


def remote_config(name, entry, folder, run):
    cfg=entry['config']
    kind=TYPES[name]
    settings={'type':kind}
    base=cfg['folder']
    if kind=='s3':
        region=cfg['region']
        settings.update(provider='Other',region=region,endpoint='https://'+region+'.your-objectstorage.com',
                        access_key_id=cfg['access'],secret_access_key=entry['secret'],no_check_bucket='true',force_path_style='true')
        base=cfg['bucket']+'/'+base
    elif kind in ('sftp','ftp'):
        host=cfg['host']
        addresses=socket.getaddrinfo(host,None,proto=socket.IPPROTO_TCP)
        require(addresses and all(ipaddress.ip_address(a[4][0]).is_global and not ipaddress.ip_address(a[4][0]).is_multicast for a in addresses),'The server must use a public IP address.')
        settings.update(host=host,user=cfg['user'])
        if name=='hetzner' and entry['secret']=='@managed-hetzner-key':
            settings['key_file']=managed_hetzner_key(cfg,folder)
        else:
            settings['pass']=run('obscure','-',data=entry['secret'].encode()).decode().strip()
        if kind=='sftp':
            port=23 if name=='hetzner' else 22
            hosts=folder/'known_hosts'
            hosts.write_text((host if port==22 else f'[{host}]:{port}')+' '+cfg['hostKey']+'\n')
            settings.update(port=str(port),known_hosts_file=str(hosts),disable_hashcheck='true',shell_type='none')
        else:
            settings.update({'explicit_tls':'true','port':'21'} if cfg['tls']=='explicit' else {'tls':'true','port':'990'})
    else:
        settings['token']=entry['secret']
        if kind=='onedrive':
            settings.update(drive_id=cfg['drive'],drive_type=cfg['type'])
    return settings,'store:'+base+'/'


def pinned_transfer(user,folder,settings,base,filename,blob,probe):
    # OpenSSH explicitly negotiates the pinned key type. Older rclone SFTP
    # clients may negotiate a different server key before checking known_hosts.
    require(re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.-]*',filename))
    parts=base.removeprefix('store:').rstrip('/').split('/')
    require(all(re.fullmatch(r'[A-Za-z0-9 _.-]+',p) and p not in ('.','..') for p in parts))
    commands=[]
    for part in parts:
        commands.extend([f'-mkdir "{part}"',f'cd "{part}"'])
    stage='upload-'+secrets.token_hex(16)
    # Rename without replacement. An existing file is accepted only if identical.
    commands.extend([f'put archive {stage}',f'-rename {stage} {filename}',f'-rm {stage}',
                     f'get {filename} readback'])
    if probe:
        commands.append('rm '+filename)
    subprocess.run(['/usr/bin/sftp','-q','-F','/dev/null','-P','23','-i',settings['key_file'],
        '-o','IdentitiesOnly=yes','-o','IdentityAgent=none','-o','HostKeyAlgorithms=ssh-ed25519',
        '-o','StrictHostKeyChecking=yes','-o','GlobalKnownHostsFile=/dev/null',
        '-o','UserKnownHostsFile='+settings['known_hosts_file'],'-o','ConnectTimeout=12',
        '-b','-','--',settings['user']+'@'+settings['host']],
        input=('\n'.join(commands)+'\n').encode(),user=user.pw_uid,group=user.pw_gid,
        extra_groups=[],env={'HOME':str(folder),'PATH':'/usr/bin:/bin'},cwd=folder,
        timeout=100,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    with os.fdopen(os.open(folder/'readback',os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        require(f.read(len(blob)+1)==blob,'Read-back verification failed.')


def transfer(name,entry,filename,blob,probe):
    # The network client has a separate unprivileged identity and only a tmpfs copy of ciphertext.
    user=pwd.getpwnam('hotelqr-transfer')
    with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
        folder=Path(tmp)
        conf=folder/'rclone.conf'
        def run(*args,data=None):
            return subprocess.run([RCLONE,'--config',str(conf),'--retries','1','--low-level-retries','2',
                                  '--timeout','25s','--contimeout','10s','--max-duration','90s',*args],
                                  user=user.pw_uid,group=user.pw_gid,extra_groups=[],env={'HOME':tmp,'PATH':'/usr/bin:/bin'},
                                  cwd=tmp,timeout=100,input=data,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True).stdout
        settings,base=remote_config(name,entry,folder,run)
        conf.write_text('[store]\n'+''.join(k+' = '+v+'\n' for k,v in settings.items()))
        src=folder/'archive'
        src.write_bytes(blob)
        for f in folder.iterdir():
            os.chown(f,user.pw_uid,user.pw_gid)
        os.chown(folder,user.pw_uid,user.pw_gid)
        if 'key_file' in settings:
            return pinned_transfer(user,folder,settings,base,filename,blob,probe)
        dest=base+filename
        try:
            run('copyto',str(src),dest,'--ignore-existing')
            try:
                require(run('cat',dest,'--count',str(len(blob)+1))==blob,'Read-back verification failed.')
            finally:
                if probe:
                    run('deletefile',dest)
        finally:
            if 'token' in settings:
                # Read only a regular file, never follow a link created by the transport.
                cfg=configparser.RawConfigParser()
                with os.fdopen(os.open(conf,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)) as f:
                    cfg.read_string(f.read(32768))
                entry['secret']=configure(name,{**entry['config'],'secret':cfg['store']['token']},None)['secret']


def record(state,job,success,message):
    state['history']=[{**job,'at':now().isoformat(),'ok':success,'message':message},*state['history'][:249]]
    state['revision']+=1
    state['busy']=None
    save(state)


def execute(state,job):
    name=job['provider']
    action=job['action']
    probe=action=='test'
    entry=state['providers'].get(name)
    ok=False
    message='Local restore failed. Ask hotel IT to check the archive and recovery material.'
    try:
        if probe:
            filename,blob='connection-'+secrets.token_hex(18)+'.txt',secrets.token_bytes(64)
        else:
            filename,blob=snapshot()
            job['digest']=hashlib.sha256(blob).hexdigest()
        if entry:
            message=('Test failed. Check credentials, host, folder and write, read and delete permissions.' if probe else
                     'Local restore verified. Remote copy unverified. Check credentials and folder access.')
            transfer(name,entry,filename,blob,probe)
            entry['tested']=now().isoformat()
            message='Write, read and removal verified.' if probe else 'Local restore and remote copy verified.'
        else:
            require(name=='local')
            message='Local restore verified.'
        if action=='activate':
            state['active']=name
        ok=True
    except Exception:
        if entry:
            entry['tested']=None
    with LOCK:
        record(state,job,ok,message)


def dispatch(actor,command):
    with LOCK:
        state=load()
        require(isinstance(command,dict))
        action=command.get('action')
        if action=='status':
            return public(state)
        require(not state['busy'],'A backup operation is running.')
        require(command.get('revision')==state['revision'],'Settings changed. Refresh and retry.')
        if action in ('database_schedule','database_run'):
            try:
                database.command(action, actor, command)
            except ValueError as err:
                raise Invalid(str(err)) from err
            return public(state)
        if action=='database_replica':
            enabled=command.get('enabled')
            require(type(enabled) is bool)
            require(not enabled or state['providers'].get('hetzner-object',{}).get('tested'),'Test Object Storage first.')
            state['replica']=secrets.token_hex(8) if enabled else ''
            record(state,dict(action=action,actor=actor,provider='hetzner-object',started=now().isoformat()),True,'Database replication enabled' if enabled else 'Database replication paused')
            return public(state)
        name=command.get('provider',state['active'])
        require(isinstance(name,str) and (name in TYPES or name=='local'))
        require(action in ('save','remove','test','activate','run','schedule') or (action=='scheduled' and actor=='scheduler'))
        if action in ('run','schedule','scheduled'):
            require(name==state['active'])
        entry=state['providers'].get(name)
        job=dict(provider=name,actor=actor,action=action,started=now().isoformat())
        if action=='schedule':
            sc=command.get('schedule')
            require(isinstance(sc,dict) and set(sc)==set(DEFAULT) and isinstance(sc['enabled'],bool))
            require(sc['frequency'] in ('daily','weekly','monthly'))
            require(type(sc['day'])==int and 1<=sc['day']<=(7 if sc['frequency']=='weekly' else 28))
            text(sc['time'],r'(?:[01][0-9]|2[0-3]):[0-5][0-9]','Choose an hour and minute.')
            state.update(schedule=sc,next=upcoming(sc,now()))
            record(state,job,True,('Schedule saved · '+sc['frequency']+' '+sc['time']) if sc['enabled'] else 'Schedule paused.')
        elif action in ('save','remove'):
            require(name!='hetzner-object' or not state.get('replica'),'Pause replication before changing Object Storage.')
            require(name!=state['active'] and name!='local','Switch to another destination before editing.')
            if action=='remove':
                require(entry)
                del state['providers'][name]
                record(state,job,True,'Configuration removed. Existing archives are unchanged.')
            else:
                state['providers'][name]=configure(name,command.get('config'),entry)
                record(state,job,True,'Settings saved. Test before activation.')
        else:
            if action=='test':
                require(entry,'Save the provider first.')
            if action=='activate':
                require(name!=state['active'])
                require(name=='local' or (entry and entry['tested']),'Test the destination first.')
            if action=='scheduled':
                state['next']=upcoming(state['schedule'],now())
            state['busy']=job
            save(state)
            response=public(load())
            threading.Thread(target=execute,args=(state,job)).start()
            return response
        return public(state)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def do_POST(self):
        try:
            self.connection.settimeout(4)
            count=int(self.headers['content-length'])
            require(0<count<=32768 and self.path=='/')
            req=json.loads(self.rfile.read(count))
            if req['property']!=PROPERTY:
                code,out=403,{}
            else:
                actor=text(req['actor'],r'[a-fA-F0-9-]{36}','Invalid operator.')
                code,out=200,dispatch(actor,req['command'])
        except Invalid as err:
            code,out=400,{'error':str(err)}
        except Exception:
            code,out=503,{}
        payload=json.dumps(out).encode()
        self.send_response(code)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def tick():
    with LOCK:
        state=load()
        if not state['busy'] and state['next'] and datetime.fromisoformat(state['next'])<=now():
            dispatch('scheduler',{'action':'scheduled','revision':state['revision']})


if __name__=='__main__':
    os.umask(0o077)
    PROPERTY=(ROOT/'property').read_text().strip()
    require(re.fullmatch(r'[0-9a-f-]{36}',PROPERTY))
    state=load()
    if state['busy']:
        record(state,state['busy'],False,'Interrupted before verification. Retry this operation.')
    else:
        save(state)
    SOCKET.unlink(missing_ok=True)
    with ThreadingUnixStreamServer(str(SOCKET),Handler) as server:
        os.chown(SOCKET,0,grp.getgrnam('hotelqr-broker').gr_gid)
        SOCKET.chmod(0o660)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        while True:
            tick()
            time.sleep(20)
