"""Opt-in incremental installer vault. Supply an independently verified digest for restore."""
from pathlib import Path
import argparse,hashlib,json,os,tempfile,fcntl,re

def digest(data):
    return hashlib.sha256(data).hexdigest()

def chunks(path):
    with path.open('rb') as stream:
        while block:=stream.read(1024*1024):
            yield block

def valid(h):
    if not isinstance(h,str) or not re.fullmatch('[a-f0-9]{64}',h):
        raise ValueError('Invalid digest')
    return h

def atomic(path,data):
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
    try:
        os.replace(temp.name,path)
        if path.read_bytes()!=data: raise IOError('Readback mismatch')
    finally:
        Path(temp.name).unlink(missing_ok=True)

def recover(root,expected,out=None,base=None):
    ids=json.loads((root/(valid(expected)+'.json')).read_bytes())
    if not isinstance(ids,list) or len(ids)>4096: raise ValueError('Invalid manifest')
    check=hashlib.sha256()
    reused=0
    prior=chunks(base) if base else iter(())
    with tempfile.TemporaryFile() if not out else tempfile.NamedTemporaryFile(dir=out.parent) as dest:
        for key in ids:
            valid(key)
            local=next(prior,None)
            if local and digest(local)==key:
                data=local
                reused+=len(data)
            else:
                data=(root/key).read_bytes()
            if digest(data)!=key: raise IOError('Corrupt block')
            check.update(data)
            if out: dest.write(data)
        if check.hexdigest()!=expected: raise IOError('Invalid installer')
        if out:
            dest.flush()
            os.fsync(dest.fileno())
            os.link(dest.name,out)
    return reused

def archive(root,path,app,limit):
    if not re.fullmatch('[a-z][a-z0-9-]{0,48}',app) or limit<=0: raise ValueError('Invalid quota or application')
    root=root/app
    root.mkdir(mode=0o700,exist_ok=True)
    with (root/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        used=sum(p.stat().st_size for p in root.iterdir())
        full=hashlib.sha256()
        ids=[]
        added=0
        for block in chunks(path):
            key=digest(block)
            full.update(block)
            ids.append(key)
            if len(ids)>4096: raise ValueError('Installer too large')
            if not (root/key).exists():
                added+=len(block)
                if used+added>limit: raise IOError('Application quota')
                atomic(root/key,block)
        key=full.hexdigest()
        manifest=json.dumps(ids).encode()
        dest=root/(key+'.json')
        if not dest.exists():
            if used+added+len(manifest)>limit: raise IOError('Manifest quota')
            atomic(dest,manifest)
        recover(root,key)
        return dict(sha256=key,bytes=path.stat().st_size,newBytes=added,reused=path.stat().st_size-added)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mount',type=Path)
    p.add_argument('app',choices=['standard','legacy','setup'])
    p.add_argument('file',type=Path)
    p.add_argument('--quota',type=int)
    p.add_argument('--restore')
    p.add_argument('--base',type=Path)
    a=p.parse_args()
    if not a.mount.is_mount() or a.mount.resolve()==Path('/'): p.error('Dedicated mount required')
    if a.restore: print(recover(a.mount/a.app,a.restore,a.file,a.base))
    elif a.quota: print(json.dumps(archive(a.mount,a.file,a.app,a.quota)))
    else: p.error('Supply quota in bytes')
