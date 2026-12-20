import hashlib
import hmac
import json
import os
import socket
import tempfile
import time
import unittest
from unittest.mock import patch
from gateway import Relay

secret = 'x' * 40


class TestGateway(unittest.TestCase):
    def setUp(self):
        with open("example.json") as config:
            self.devices = json.load(config)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.relay = Relay(self.devices, tmp.name + '/jobs.db', secret)
        self.addCleanup(self.relay.db.close)

    def send(self, name='default', action='ticket', body=b'test', key='abc', wrong=False):
        stamp = str(int(time.time()))
        message = '\n'.join((stamp, action, name, key, hashlib.sha256(body).hexdigest()))
        headers = {'x-hotelqr-time': stamp, 'x-hotelqr-printer': name,
                   'x-hotelqr-action': action, 'x-idempotency-key': key,
                   'x-hotelqr-signature': hmac.new(secret.encode(), message.encode(), 'sha256').hexdigest()}
        return self.relay.send(headers, b'changed' if wrong else body)[0]

    def test_denies_bad_signature_and_unapproved_action(self):
        self.assertEqual(self.send(wrong=True), 401)
        self.assertEqual(self.send(action='drawer'), 403)

    def test_standby_only_before_send(self):
        self.devices['default']['standby'] = 'other'
        self.devices['other'] = {'host':'127.0.0.1','actions':['ticket']}
        with socket.socket() as listener, socket.socket() as unavailable:
            for s in [listener, unavailable]:
                s.bind(('127.0.0.1', 0))
            listener.listen()
            listener.settimeout(2)
            self.devices['other']['port'] = listener.getsockname()[1]
            self.devices['default'].update(host='127.0.0.1', port=unavailable.getsockname()[1])
            self.assertEqual(self.send(), 200)
            with listener.accept()[0] as conn:
                self.assertEqual(conn.recv(16), b'test')
            self.assertEqual(self.send(), 200)

    def test_uncertain_never_redirects(self):
        self.devices['default']['standby'] = 'other'
        self.devices['other'] = {'host':'127.0.0.1','actions':['ticket']}
        with patch('gateway.socket.create_connection') as connect:
            connect.return_value.sendall.side_effect = OSError('lost')
            with self.assertRaises(OSError):
                self.send()
            self.assertEqual(self.send(), 409)
            self.assertEqual(connect.call_count, 1)

    def test_drawer_never_redirects(self):
        self.devices['counter']['standby'] = 'other'
        self.devices['other'] = {'host':'127.0.0.1','actions':['drawer']}
        with patch('gateway.socket.create_connection', side_effect=OSError('offline')) as connect:
            with self.assertRaises(OSError):
                self.send('counter', 'drawer')
            self.assertEqual(connect.call_count, 1)

    def test_network_ticket_and_dedupe(self):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            sock.listen()
            self.devices['default'].update(host='127.0.0.1', port=sock.getsockname()[1])
            self.assertEqual(self.send(), 200)
            conn, _ = sock.accept()
            with conn:
                self.assertEqual(conn.recv(16), b'test')
        self.assertEqual(self.send(), 200)
        self.assertEqual(self.send(body=b'changed'), 409)

    def test_uncertain_job_stops_until_reconciled(self):
        with patch("gateway.subprocess.run", side_effect=TimeoutError()) as submit:
            with self.assertRaises(TimeoutError):
                self.send("counter", "receipt", b"%PDF-1.4")
            self.assertEqual(self.send("counter", "receipt", b"%PDF-1.4"), 409)
            submit.assert_called_once()

    @patch.dict(os.environ, POS_A_TOKEN="fake", POS_B_TOKEN="fake")
    @patch("gateway.urllib.request.build_opener")
    def test_two_terminal_profiles(self, opener):
        for name, field in [('pos-a', 'amountMinor'), ('pos-b', 'amount_smallest_unit')]:
            client = opener.return_value.open
            client.return_value.__enter__.return_value.read.return_value = json.dumps(
                {'accepted': True, 'reference': name})
            self.assertEqual(self.send(name, "terminal", b'{"amountMinor":400}', name), 200)
            self.assertEqual(json.loads(client.call_args.args[0].data)[field], 400)

    @patch("gateway.socket.create_connection")
    def test_printer_status_and_drawer(self, connect):
        device = connect.return_value.__enter__.return_value
        device.recv.side_effect = [bytes([18]), bytes([114])]
        self.assertEqual(self.send(action="status"), 200)
        self.assertEqual(self.send('counter','drawer'), 200)
        connect.return_value.sendall.assert_called_with(b'\x1bp\x00\x19\xfa')
