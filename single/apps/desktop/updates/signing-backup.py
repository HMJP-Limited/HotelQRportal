#!/usr/bin/python3 -I
"""IT-only backup of the Windows POS signing identity. No credentials in QR Admin."""
import argparse
import configparser
import fcntl
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

STORE = Path('/var/backups/hotelqr-signing')
SIGNING = Path('/root/.local/share/hotelqr-rc21-signing')
ESCROW = Path('/root/.local/share/hotelqr-escrow')
SECRET = ESCROW / '20261218.pos.recovery'
CONFIG = Path('/etc/hotelqr-signing-backup')
RCLONE = '/usr/local/lib/hotelqr-backup/rclone'
REMOTES = {'hetzner': 'sftp', 'onedrive': 'onedrive', 'dropbox': 'dropbox',
           'google-drive': 'drive', 'sftp': 'sftp', 'ftp': 'ftp'}
FILES = ('sign.key','sign.crt','sign.pw','manifest.key','manifest.pub','manifest.pw',
         'root.crt','root.key','root.pw','root.srl','leaf.ext','sign.csr',
         'HotelQR-CA.cer','HotelQR-Publisher.cer')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def private(path):
    stat = path.lstat()
    require(not path.is_symlink() and stat.st_uid == 0 and not stat.st_mode & 0o077,
            'Expected root-only permissions on ' + str(path))


def atomic(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        out.write(value)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)


def crypt(data, decrypt=False):
    private(SECRET)
    with tempfile.TemporaryDirectory(dir='/dev/shm') as tmp:
        cmd = ['/usr/bin/gpg','--homedir',tmp,'--no-symkey-cache','--batch',
               '--pinentry-mode','loopback','--passphrase-file',str(SECRET)]
        flags = ['--decrypt'] if decrypt else ['--cipher-algo','AES256','--symmetric']
        return subprocess.run(cmd + flags, input=data, capture_output=True,
                              check=True, timeout=60).stdout


def restore(blob):
    with tarfile.open(fileobj=io.BytesIO(crypt(blob, True)), mode='r:gz') as archive:
        require(sorted(archive.getnames()) == sorted(FILES), 'Unexpected archive contents')
        require(all(m.isfile() and m.size < 65536 for m in archive), 'Invalid member')
        data = {n: archive.extractfile(n).read() for n in FILES}
    for name in ('root','sign','manifest'):
        key = serialization.load_pem_private_key(data[name+'.key'], data[name+'.pw'].strip())
        if name == 'manifest':
            pub = serialization.load_pem_public_key(data['manifest.pub'])
        else:
            pub = x509.load_pem_x509_certificate(data[name+'.crt']).public_key()
        challenge = os.urandom(32)
        signature = key.sign(challenge, padding.PKCS1v15(), hashes.SHA256())
        pub.verify(signature, challenge, padding.PKCS1v15(), hashes.SHA256())
    return data


def snapshot():
    private(SIGNING)
    private(ESCROW)
    data = {}
    for name in FILES:
        path = (ESCROW if name in ('root.key','root.pw') else SIGNING) / name
        private(path)
        data[name] = path.read_bytes()
    # Reuse an existing verified archive if the signing identity has not changed.
    for path in sorted(STORE.glob('HotelQR-*.tar.gz.gpg'),key=lambda p:p.stat().st_mtime,reverse=True):
        private(path)
        blob = path.read_bytes()
        digest = hashlib.sha256(blob).hexdigest()
        require(path.with_suffix('.gpg.sha256').read_text().split()[0] == digest, 'Backup checksum mismatch')
        if restore(blob) == data:
            return path, digest
        break
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for name, value in data.items():
            meta = tarfile.TarInfo(name)
            meta.mode, meta.size = 0o600, len(value)
            tar.addfile(meta, io.BytesIO(value))
    blob = crypt(buf.getvalue())
    require(restore(blob) == data, 'Recovery comparison failed')
    digest = hashlib.sha256(blob).hexdigest()
    path = STORE / ('HotelQR-' + digest + '.tar.gz.gpg')
    atomic(path.with_suffix('.gpg.sha256'), (digest+'  '+path.name+'\n').encode())
    atomic(path, blob)
    return path, digest


def destination(name):
    require(name in REMOTES, 'Unknown destination')
    cfg = CONFIG / 'rclone.conf'
    private(cfg)
    cp = configparser.ConfigParser(interpolation=None)
    cp.read(cfg)
    require(name in cp and cp[name].get('type') == REMOTES[name], 'Missing or incorrect remote type')
    section = cp[name]
    if REMOTES[name] == 'sftp':
        known = Path(section.get('known_hosts_file',''))
        require(known.is_absolute() and known.is_file(), 'SFTP requires a pinned known_hosts_file')
        private(known)
    if name == 'ftp':
        require(section.getboolean('tls',False) != section.getboolean('explicit_tls',False)
                and not section.getboolean('no_check_certificate',False),
                'Configure FTP with verified explicit or implicit TLS')
    return cfg


def upload(name, path, digest):
    cfg = destination(name)
    target = name + ':HotelQR/Signing/' + digest + '.tar.gz.gpg'
    def run(*args):
        return subprocess.run([RCLONE,'--config',str(cfg),'--retries','2','--timeout','45s',
                               *args], env={'HOME':'/root','PATH':'/usr/bin:/bin'},
                              capture_output=True, check=True, timeout=180).stdout
    run('copyto','--ignore-existing',str(path),target)
    downloaded = run('cat',target,'--count',str(path.stat().st_size+1))
    require(hashlib.sha256(downloaded).hexdigest() == digest, 'Remote checksum mismatch')
    print(name, 'encrypted archive uploaded and read back successfully')


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['status','activate','run','verify'])
    parser.add_argument('provider',nargs='?',choices=['local',*REMOTES])
    args = parser.parse_args()
    require((args.action=='activate') == bool(args.provider), 'Only activate takes a provider')
    private(CONFIG)
    private(STORE)
    with (CONFIG/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        marker = CONFIG/'active'
        active = marker.read_text().strip() if marker.exists() else 'local'
        selected = args.provider or active
        if args.action=='status':
            print('Active destination',active)
            for name in REMOTES:
                try:
                    destination(name)
                    status = 'configured'
                except (ValueError,OSError,configparser.Error):
                    status = 'needs configuration'
                print(name,status)
            return
        if args.action=='activate' and selected=='local':
            atomic(marker,b'local\n')
            return
        path,digest = snapshot()
        print('Local restore verified',path.name,digest)
        if args.action!='verify' and selected!='local':
            upload(selected,path,digest)
        if args.action=='activate':
            atomic(marker,(selected+'\n').encode())


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        # Never include transport responses, contents of configuration files or passwords in logs.
        raise SystemExit('Signing backup failed (' + type(exc).__name__ + '). Check local keys, checksums and storage configuration.') from None
