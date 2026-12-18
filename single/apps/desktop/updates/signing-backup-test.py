"""Loopback transport acceptance. Uses disposable keys and synthetic bytes only."""
from pathlib import Path
import tempfile, subprocess, runpy, os, time, socket, hashlib, sys
from unittest.mock import patch

os.umask(0o077)
tool=runpy.run_path(str(Path(__file__).with_name('signing-backup.py')))
env=tool['main'].__globals__
with tempfile.TemporaryDirectory() as work:
    here=Path(work)
    env['CONFIG']=env['STORE']=here
    for name in ['host','client']:
        subprocess.run(['ssh-keygen','-q','-t','ed25519','-N','','-f',str(here/name)],check=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    hosts=here/'known_hosts'
    hosts.write_text(f'[127.0.0.1]:{port} '+(here/'host.pub').read_text())
    remote=here/'repo'
    remote.mkdir()
    cfg=here/'rclone.conf'
    cfg.write_text(''.join(f'[{name}]\ntype = {kind}\n' +
        (f'host = 127.0.0.1\nuser = test\nport = {port}\nknown_hosts_file = {hosts}\nkey_file = {here}/client\n' if kind=='sftp' else '')
        for name,kind in env['REMOTES'].items()))
    def reject(f):
        try:f()
        except (ValueError,subprocess.CalledProcessError):return
        raise AssertionError('Expected validation failure')
    reject(lambda:tool['destination']('ftp'))
    with cfg.open('a') as f:f.write('explicit_tls = true\n')
    for n in env['REMOTES']:tool['destination'](n)
    print('PASS all six destination types and plaintext rejection')
    data=here/'sample.gpg'
    data.write_bytes(os.urandom(16384))
    digest=hashlib.sha256(data.read_bytes()).hexdigest()
    env['snapshot']=lambda:(data,digest)
    def select(n):
        with patch.object(sys,'argv',['test','activate',n]):tool['main']()
    server=subprocess.Popen([env['RCLONE'],'serve','sftp',str(remote),'--config',str(here/'empty'),
        '--addr',f'127.0.0.1:{port}','--key',str(here/'host'),'--authorized-keys',str(here/'client.pub')],
        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        time.sleep(1)
        assert server.poll() is None
        select('sftp')
        select('hetzner')
        copies=list(remote.rglob('*.gpg'))
        assert len(copies)==1 and copies[0].read_bytes()==data.read_bytes()
        copies[0].write_bytes(os.urandom(16384))
        reject(lambda:select('sftp'))
        assert (here/'active').read_text().strip()=='hetzner'
        select('local')
        assert (here/'active').read_text().strip()=='local'
        print('PASS switch, single copy, mismatch detection and preservation of last good selection')
    finally:
        server.terminate()
        server.wait(timeout=10)
