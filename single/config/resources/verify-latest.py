"""Verify the newest encrypted Storage Box copy without requiring a recovery key."""
import hashlib
import os
import stat
import sys
import tempfile
from pathlib import Path


def verify(db):
    with db.state() as state:
        item = state['copies'][-1]
    name = item['name']
    if not db.ARCHIVE.fullmatch(name) or item['bytes'] <= 0:
        raise ValueError('Invalid backup metadata')
    with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
        folder = Path(tmp)
        db.Storage(folder).run(['get ' + name + ' check'])
        fd = os.open(folder / 'check', os.O_NOFOLLOW | os.O_RDONLY | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode) or info.st_size != item['bytes']:
                raise ValueError('Backup size mismatch')
            if hashlib.file_digest(stream, 'sha256').hexdigest() != item['sha256']:
                raise ValueError('Backup checksum mismatch')
    return item['at'], item['bytes']


if __name__ == '__main__':
    sys.path.insert(0, '/usr/local/sbin')
    import hotelqr_database
    print('Verified encrypted offsite database copy', *verify(hotelqr_database))
