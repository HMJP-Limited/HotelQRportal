import json
import os
import subprocess
import tempfile
import unittest
from datetime import datetime,timedelta
from pathlib import Path
from unittest.mock import patch

import hotelqr_database as db
import backup_manager as broker


class DatabaseTest(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db, 'ROOT', root))
        self.enterContext(patch.object(broker, 'ROOT', root))
        self.enterContext(patch.object(broker, 'PROPERTY','qa',create=True))
        broker.save(broker.initial())
        self.at=datetime(2026,12,26,0,30,tzinfo=db.ZONE)
        self.enterContext(patch.object(db, 'now', lambda:self.at))
        (root/'database-recipient.txt').write_text('age1'+'a'*58)
        (root/'hetzner-identity.json').write_text('{}')
        with db.state(True) as s:
            s['restore']=dict(key=db.identity_id(),at=self.at.isoformat(),tables=100)

    def update(self,**values):
        db.command('database_schedule','user',dict(dbRevision=db.status()['revision'],
                    plan={**db.DEFAULT,'enabled':True,**values}))

    def test_tiered(self):
        copies=[dict(name=f'hotelqr-202601{i:02}T010000Z-1111111111111111.dump.age',at=(self.at-timedelta(days=100-i)).isoformat()) for i in range(1,25)]
        self.assertEqual(len(db.expired(copies,3,self.at)),21)
        self.assertLess(len(db.expired(copies,3,self.at,4,2)),21)
        with self.assertRaises(ValueError):
            db.validate(dict(db.DEFAULT,weeks=-1))

    def test_calendar(self):
        self.update()
        self.assertEqual(db.status()['next'],'2026-12-26T02:15:00+01:00')
        self.update(frequency='weekly',day=1)
        self.assertEqual(db.status()['next'],'2026-12-28T02:15:00+01:00')
        self.update(frequency='monthly',day=1)
        self.assertEqual(db.status()['next'],'2027-01-01T02:15:00+01:00')
        self.update(enabled=False)
        self.assertIsNone(db.status()['next'])
        for plan in [dict(retention=-2),dict(retention=True),dict(time='25:00'),dict(retention=3651),
                     dict(ssh='other'),dict(frequency='minutes'),dict(frequency='weekly',day=8)]:
            with self.assertRaises(ValueError):
                self.update(**plan)

    def test_broker_and_version(self):
        initial=broker.load()
        req=dict(action='database_schedule',revision=initial['revision'],dbRevision=db.status()['revision'],
                 plan={**db.DEFAULT,'enabled':True})
        result=broker.dispatch('owner',req)
        self.assertTrue(result['database']['ready'])
        self.assertIsNone(result['database']['escrow'])
        self.assertFalse('identity' in json.dumps(result))
        self.assertEqual(initial,broker.load())
        with self.assertRaises(broker.Invalid):
            broker.dispatch('owner',req)
        with db.state(True) as s:
            s['restore']['key']='different'
        self.assertFalse(db.status()['ready'])
        with self.assertRaises(ValueError):
            self.update()

    def test_failure_retry_and_missed_run(self):
        self.update()
        self.at+=timedelta(days=2,hours=4)
        with patch.object(db,'create',side_effect=RuntimeError('fail')),patch.object(db,'prune') as prune:
            with self.assertRaises(RuntimeError):
                db.tick()
            prune.assert_not_called()
        self.assertEqual(db.status()['retry']['tries'],1)
        self.at+=timedelta(minutes=16)
        with patch.object(db,'create',return_value=self.copy(1)) as run:
            db.tick()
            db.tick()
            run.assert_called_once()
        self.assertIsNone(db.status()['retry'])
        self.assertEqual(db.status()['count'],1)
        self.assertIsNone(db.status()['job'])

    def copy(self,i):
        return dict(at=(self.at-timedelta(days=90-i)).isoformat(),
                    name=f'hotelqr-20260927T020000Z-{i:016x}.dump.age',bytes=9999,sha256='a'*64)

    def test_retention(self):
        copies=[self.copy(i) for i in range(6)]
        copies[0]['name']='manual-recovery.dump.age'
        copies[2]['at']=self.at.isoformat()
        with db.state(True) as s:
            s['copies']=copies
        with patch.object(db.Storage,'__init__',return_value=None),patch.object(db.Storage,'run') as run:
            db.prune()
            run.assert_called_once_with(['ls '+r['name'] for r in copies[-3:]]+['rm '+copies[1]['name']])
        self.assertEqual(db.status()['removed'],1)
        self.assertEqual(db.status()['count'],5)

    def test_manual_and_overlapping(self):
        db.command('database_run','owner',dict(dbRevision=db.status()['revision']))
        with self.assertRaises(ValueError):
            self.update()
        with patch.object(db,'create',return_value=self.copy(3)) as create:
            db.tick()
            db.tick()
            create.assert_called_once()
        self.assertEqual(db.status()['history'][0]['actor'],'owner')

    def test_altered_readback_never_published(self):
        f=db.ROOT/'readback'
        f.write_bytes(b'wrong content')
        with patch.object(db.Storage,'__init__',return_value=None),patch.object(db.Storage,'run') as run:
            store=db.Storage(db.ROOT)
            store.folder=db.ROOT
            with self.assertRaises(RuntimeError):
                store.upload(self.copy(1)['name'],'a'*64)
            self.assertNotIn('rename',str(run.call_args_list))

    def test_dump_failure_is_fatal_even_if_age_succeeds(self):
        with patch.object(db,'PG',['/bin/false']),patch.object(subprocess,'run'):
            with self.assertRaises(RuntimeError):
                db.dump(db.ROOT,'unused','public')
