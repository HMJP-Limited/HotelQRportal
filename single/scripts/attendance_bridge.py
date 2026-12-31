"""Verified attendance export relay. Run without --queue to validate offline."""
import argparse
import csv
import datetime
import hashlib
import hmac
import json
import os
import re
import sqlite3
import time
import urllib.parse
import urllib.request

ZK = 'ID,User ID,Time,State,Verified,Break'
SUPREMA = 'event_id,user_id,datetime,tna,verified,break_minutes'
PROFILES = {'UA760': ZK, 'SpeedFace-V5L': ZK,
            'DS-K1T673': 'serialNo,employeeNoString,dateTime,attendanceStatus,verified,breakMinutes',
            'BioStation-2': SUPREMA, 'BioStation-2a': SUPREMA, 'BioStation-3': SUPREMA,
            'Hamster-Pro-20': 'transaction,staff,local_time,direction,authenticated,break_minutes'}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def encode(value):
    return json.dumps(value, separators=(',', ':')).encode()


def check(code):
    if not re.fullmatch('[a-zA-Z0-9_-]{1,40}', code):
        raise ValueError('Invalid ID or outlet')


def read(path, model, columns=None):
    keys = (columns or PROFILES[model]).split(',')
    if len(set(keys)) != 6 or len(keys) != 6:
        raise ValueError('Expected six distinct columns')
    with open(path, encoding='utf-8-sig', newline='') as stream:
        if str(path).endswith('.jsonl'):
            rows = (json.loads(line) for line in stream)
        else:
            rows = csv.DictReader(stream)
            fields = rows.fieldnames or []
            if len(fields) != len(set(fields)):
                raise ValueError('Duplicate headings')
        events = {}
        for n, row in enumerate(rows, 1):
            event, staff, at, action, verified, pause = (str(row[k]).strip() if row[k] is not None else '' for k in keys)
            check(event)
            check(staff)
            if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2})?', at):
                raise ValueError('Expected local timestamp')
            at = datetime.datetime.fromisoformat(at).isoformat(timespec='minutes')
            direction = {'CHECKIN': 'IN', 'CHECKOUT': 'OUT'}.get(action.upper(), action.upper())
            if verified.lower() not in ('true', '1', 'success') or direction not in ('IN', 'OUT'):
                raise ValueError(f'Unverified or ambiguous punch at record {n}')
            minutes = int(pause)
            if not 0 <= minutes <= 720 or (minutes and direction == 'IN'):
                raise ValueError('Invalid break')
            data = [model, staff, at, direction, minutes]
            if events.setdefault(event, data) != data:
                raise ValueError('Conflicting event ID')
        if not events:
            raise ValueError('Empty file')
        return events


def enqueue(db, hotel, device, outlet, events):
    for value in (hotel, device, outlet):
        check(value)
    with db:
        db.execute('create table if not exists spool(hotel text,device text,event text,digest text,at text,body blob,primary key(hotel,device,event))')
        for event, (model, staff, at, direction, minutes) in events.items():
            body = encode([event, model, staff, at, direction, minutes, outlet])
            digest = hashlib.sha256(body).hexdigest()
            key = (hotel, device, event)
            db.execute('insert or ignore into spool values(?,?,?,?,?,?)', (*key, digest, at, body))
            if db.execute('select digest from spool where hotel=? and device=? and event=?', key).fetchone()[0] != digest:
                raise ValueError('ID already recorded with different content')


def send(db, hotel, device, model, outlet, origin):
    parsed = urllib.parse.urlsplit(origin)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.path not in ('', '/') or parsed.query or parsed.fragment:
        raise ValueError('Approved HTTPS origin required')
    key = os.environ['LADYLYNX_CLOCK_KEY'].encode()
    if len(key) < 32:
        raise ValueError('Invalid signing key')
    opener = urllib.request.build_opener(NoRedirect)
    for event, body in db.execute('select event,body from spool where hotel=? and device=? and body is not null order by at,rowid', (hotel, device)).fetchall():
        payload = json.loads(body)
        if payload[1] != model or payload[-1] != outlet:
            raise ValueError('Review queued device binding')
        stamp = int(time.time()*1000)
        signed = ['punch-v1', hotel, device, stamp, *payload]
        data = dict(zip('hotel device timestamp eventId model number at direction breakMinutes outlet'.split(), signed[1:]))
        data['signature'] = hmac.new(key, encode(signed), 'sha256').hexdigest()
        req = urllib.request.Request(origin.rstrip('/')+'/api/v1/attendance/punch', encode(data), {'Content-Type': 'application/json'})
        with opener.open(req, timeout=20) as response:
            if json.load(response).get('id') != hashlib.sha256(encode([hotel, device, event])).hexdigest():
                raise ValueError('Unexpected acknowledgement')
        with db:
            db.execute('update spool set body=null where hotel=? and device=? and event=?', (hotel, device, event))


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', choices=PROFILES)
    for name in ('hotel', 'device', 'outlet', 'file'):
        parser.add_argument(name)
    for name in ('columns', 'queue', 'submit'):
        parser.add_argument('--'+name)
    args = parser.parse_args()
    if args.submit and not args.queue:
        parser.error('--submit requires a persistent --queue path')
    connection = sqlite3.connect(args.queue or ':memory:')
    connection.execute('pragma secure_delete=on')
    records = read(args.file, args.model, args.columns)
    enqueue(connection, args.hotel, args.device, args.outlet, records)
    print(len(records), 'unique events validated')
    if args.submit:
        send(connection, args.hotel, args.device, args.model, args.outlet, args.submit)
        print('All queued events acknowledged')
