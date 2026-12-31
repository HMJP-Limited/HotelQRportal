"""Integration tests use a throwaway broker state, synthetic archive and loopback SFTP."""
import backup_manager as m
from pathlib import Path
import tempfile, os, subprocess, socket, time, json
from unittest.mock import patch
from datetime import datetime
import unittest


class BackupTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        m.ROOT=Path(self.temp.name)
        self.enterContext(patch.object(m.database,"ROOT",m.ROOT))
        m.PROPERTY='hotel'
        m.save(m.initial())

    def test_replica_requires_verified_destination(self):
        with self.assertRaises(m.Invalid):
            self.run_action('database_replica',enabled=True)
        s=m.load()
        s['providers']['hetzner-object']={'tested':'now','config':{},'secret':'private'}
        m.save(s)
        self.run_action('database_replica',enabled=True)
        self.assertTrue(m.load()['replica'])
        with self.assertRaises(m.Invalid):
            self.run_action('remove',provider='hetzner-object')
        self.run_action('database_replica',enabled=False)
        self.assertFalse(m.load()['replica'])

    def run_action(self,action,**kw):
        m.dispatch('owner',dict(action=action,revision=m.load()['revision'],**kw))
        for _ in range(500):
            state=m.load()
            if not state['busy']:
                return state
            time.sleep(.02)
        self.fail('Background operation timed out')

    def test_managed_hetzner_identity(self):
        key=m.ROOT/'testkey'
        key.write_text('test private material')
        key.chmod(0o600)
        cfg=dict(host='example.your-storagebox.de',user='user',hostKey='ssh-ed25519 '+'a'*50)
        (m.ROOT/'hetzner-identity.json').write_text(json.dumps(dict(cfg,identity=str(key))))
        for name in cfg:
            with self.assertRaises(m.Invalid):
                m.managed_hetzner_key({**cfg,name:'changed'},m.ROOT)
        state=self.run_action('save',provider='hetzner',config=dict(cfg,folder='POS',secret='@managed-hetzner-key'))
        with patch.object(socket,'getaddrinfo',return_value=[(None,None,None,None,('1.1.1.1',23))]):
            conf,_=m.remote_config('hetzner',state['providers']['hetzner'],m.ROOT,None)
        self.assertNotIn('pass',conf)
        self.assertEqual(Path(conf['key_file']).read_bytes(),key.read_bytes())
        self.assertNotIn('test private material',json.dumps(m.public(state)))

    def test_schedule(self):
        t=datetime(2026,12,31,23,59,tzinfo=m.ZONE)
        self.assertIn('2027-01-01T03:15',m.upcoming(m.DEFAULT,t))
        self.assertIn('2027-01-04T03:15',m.upcoming(dict(m.DEFAULT,frequency='weekly'),t))
        self.assertIn('2027-01-28T03:15',m.upcoming(dict(m.DEFAULT,frequency='monthly',day=28),t))
        self.assertIsNone(self.run_action('schedule',schedule=dict(m.DEFAULT,enabled=False))['next'])
        with self.assertRaises(m.Invalid):
            m.dispatch('owner',dict(action='run',revision=0))
        with self.assertRaises(m.Invalid):
            self.run_action('schedule',schedule=dict(m.DEFAULT,frequency='monthly',day=29))

    def test_destinations(self):
        for name in m.TYPES:
            cfg=dict(folder='POS/Keys',secret='mock-secret')
            if name in ('hetzner','sftp','ftp'):
                cfg.update(host='u000.your-storagebox.de',user='u000')
                if name=='ftp':
                    cfg.update(tls='explicit')
                else:
                    cfg.update(hostKey='ssh-ed25519 '+'a'*50)
            elif name=='hetzner-object':
                cfg.update(region='fsn1',access='example',bucket='receipts')
            else:
                cfg.update(secret=json.dumps(dict(access_token='mock-secret',refresh_token='refresh')))
                if name=='onedrive':
                    cfg.update(drive='test',type='personal')
            s=self.run_action('save',provider=name,config=cfg)
            with patch.object(socket,'getaddrinfo',return_value=[(0,0,0,0,('8.8.8.8',))]):
                conf,dest=m.remote_config(name,s['providers'][name],m.ROOT,lambda *a,**kw:b'fake')
            self.assertEqual(conf['type'],m.TYPES[name])
            if name=='hetzner-object':
                self.assertEqual(dest,'store:receipts/POS/Keys/')
                self.assertEqual(conf['endpoint'],'https://fsn1.your-objectstorage.com')
            self.assertNotIn('mock-secret',json.dumps(m.public(s)))
            self.assertNotIn(b'mock-secret',(m.ROOT/'settings.bin').read_bytes())
            with self.assertRaises(m.Invalid):
                self.run_action('activate',provider=name)
        with self.assertRaises(m.Invalid):
            self.run_action('save',provider='ftp',config=dict(host='test.local',user='guest',tls='plain',secret='test',folder='POS'))
        with self.assertRaises(m.Invalid):
            self.run_action('save',provider='dropbox',config=dict(folder='../bad'))
        with patch.object(m,'transfer',return_value=None):
            self.run_action('test',provider='dropbox')
        with patch.object(m,'transfer',side_effect=Exception('mock-secret')),patch.object(m,'snapshot',return_value=('test.gpg',b'sample')):
            state=self.run_action('activate',provider='dropbox')
            self.assertEqual(state['active'],'local')
            self.assertNotIn('mock-secret',json.dumps(m.public(state)))
            self.assertFalse(state['history'][0]['ok'])

    def test_transport(self):
        repo=m.ROOT/'remote'
        repo.mkdir()
        key=m.ROOT/'host'
        subprocess.run(['ssh-keygen','-q','-t','ed25519','-N','','-f',str(key)],check=True)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        hostkey=' '.join((m.ROOT/'host.pub').read_text().split()[:2])
        server=subprocess.Popen([m.RCLONE,'serve','sftp',str(repo),'--config',str(m.ROOT/'empty'),
            '--addr',f'127.0.0.1:{port}','--key',str(key),'--user','test','--pass','fake'],
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            time.sleep(.8)
            self.assertIsNone(server.poll())
            self.run_action('save',provider='sftp',config=dict(folder='secure',host='127.0.0.1',hostKey=hostkey,user='test',secret='fake'))
            orig=m.remote_config
            def fixture(name,entry,folder,run):
                with patch.object(socket,'getaddrinfo',return_value=[(0,0,0,0,('8.8.8.8',))]):
                    settings,path=orig(name,entry,folder,run)
                settings['port']=str(port)
                (folder/'known_hosts').write_text(f'[127.0.0.1]:{port} '+hostkey+'\n')
                return settings,path
            with patch.object(m,'remote_config',fixture),patch.object(m,'snapshot',return_value=('sample.gpg',b'example')):
                s=self.run_action('test',provider='sftp')
                self.assertTrue(s['providers']['sftp']['tested'])
                self.assertEqual(list(repo.rglob('*.txt')),[])
                self.assertEqual(self.run_action('activate',provider='sftp')['active'],'sftp')
                file=repo/'secure/sample.gpg'
                self.assertEqual(file.read_bytes(),b'example')
                file.write_bytes(b'changed')
                self.assertFalse(self.run_action('run')['history'][0]['ok'])
                self.assertEqual(file.read_bytes(),b'changed')
                self.assertEqual(self.run_action('activate',provider='local')['active'],'local')
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__=='__main__':
    os.umask(0o077)
    unittest.main()
