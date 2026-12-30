"""Replicate verified encrypted snapshots, never plaintext or live database files."""
import hashlib, json, os, runpy, tempfile, sys
from pathlib import Path

def mirror(db, manager, root):
    settings=manager['load']()
    generation=settings.get('replica')
    if not generation:
        return 'disabled'
    entry = settings['providers'].get('hetzner-object')
    if not entry or not entry.get('tested'):
        raise RuntimeError('Test Object Storage in QR Admin first')
    with db.state() as state:
        copies = list(state['copies'])
    if not copies:
        raise RuntimeError('No primary backup')
    for item in reversed(copies):
        name = item['name']
        if not db.ARCHIVE.fullmatch(name):
            raise ValueError('Invalid snapshot')
        marker = root / (generation+'-'+item['sha256'] + '.verified')
        if marker.exists() and marker.stat().st_mtime > db.now().timestamp()-604800:
            continue
        with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
            directory = Path(tmp)
            db.Storage(directory).run(['get '+name+' copy'])
            with os.fdopen(os.open(directory/'copy',os.O_NOFOLLOW|os.O_RDONLY|os.O_NONBLOCK),'rb') as source:
                data = source.read(item['bytes']+1)
            if len(data)!=item['bytes'] or hashlib.sha256(data).hexdigest()!=item['sha256']:
                raise RuntimeError('Primary readback failed')
            manager['transfer']('hetzner-object',entry,name,data,False)
            marker.write_text(json.dumps(dict(name=name,verified=db.now().isoformat())))
        return name
    return 'current'

if __name__ == '__main__':
    sys.path.insert(0,'/usr/local/sbin')
    import hotelqr_database as db
    prop=Path('/etc/hotelqr-signing-backup/property').read_text().strip()
    manager=runpy.run_path('/usr/local/sbin/hotelqr-backup-manager',init_globals={'PROPERTY':prop})
    print(mirror(db,manager,Path('/var/lib/hotelqr-replica')))
