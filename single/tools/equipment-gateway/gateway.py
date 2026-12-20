"""HotelQR equipment relay. Run on a private host behind a TLS reverse proxy."""
import hashlib
import hmac
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def terminal(device, body, key):
    # The provider bridge only presents the amount. Settlement stays with the cashier.
    data = json.loads(body)
    if type(data["amountMinor"]) is not int or data["amountMinor"] <= 0:
        raise ValueError()
    if not device["endpoint"].startswith("https://"):
        raise ValueError()
    data.update(terminalId=device["terminalId"], provider=device["provider"],
                model=device["model"], reference=key)
    payload = {device.get("fields", {}).get(k, k): v for k, v in data.items()}
    request = urllib.request.Request(device["endpoint"], json.dumps(payload).encode(),
        {"Content-Type": "application/json", "Idempotency-Key": key,
         "Authorization": "Bearer " + os.environ[device["tokenEnv"]]})
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=6) as result:
        response = json.loads(result.read(65536))
        if response.get("accepted") is not True or response.get("reference") != key:
            raise OSError("Unconfirmed terminal response")


def status(device):
    if not device.get("host"):
        return "unknown"
    try:
        with socket.create_connection((device["host"], device.get("port", 9100)), 1.5) as conn:
            if not device.get("realtimeStatus"):
                return "unknown"
            def check(n):
                conn.sendall(bytes((16, 4, n)))
                value = conn.recv(1)
                if not value or value[0] & 0x93 != 0x12:
                    raise ValueError()
                return value[0]
            offline = check(2)
            if offline & 4:
                return "cover-open"
            if check(4) & 96:
                return "paper-out"
            if offline & 0x68:
                return "offline"
            return "offline" if check(1) & 8 else "ready"
    except (ValueError, TimeoutError):
        return "unknown"
    except OSError:
        return "offline"


class Relay:
    def __init__(self, devices, path, secret):
        if len(secret) < 32:
            raise ValueError("Provide a gateway key of at least 32 characters")
        self.devices = devices
        self.secret = secret.encode()
        self.db = sqlite3.connect(path)
        self.db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, digest TEXT, state TEXT)")

    def send(self, headers, body):
        action = headers.get("x-hotelqr-action", "ticket")
        target = headers.get("x-hotelqr-printer") or "default"
        key = headers.get("x-idempotency-key", "")
        stamp = headers.get("x-hotelqr-time", "")
        if not stamp.isdecimal() or abs(time.time() - int(stamp)) > 60 or not 1 <= len(key) <= 256:
            return 401, {}
        message = "\n".join((action, target, key, hashlib.sha256(body).hexdigest()))
        signature = hmac.new(self.secret, (stamp + "\n" + message).encode(), "sha256").hexdigest()
        if not hmac.compare_digest(signature, headers.get("x-hotelqr-signature", "")):
            return 401, {}
        device = self.devices.get(target)
        if not device or action not in device["actions"]:
            return 403, {}
        if action == "status":
            return 200, {"status": status(device)}
        digest = hashlib.sha256(message.encode()).hexdigest()
        old = self.db.execute("SELECT digest,state FROM jobs WHERE id=?", (key,)).fetchone()
        if old:
            return (200, {"status": "accepted"}) if old == (digest, "sent") else (409, {})
        # Connect first. A failed connect is safe to retry. Once bytes could have
        # left the relay we require operator reconciliation before any resend.
        if action == "receipt":
            if not body.startswith(b"%PDF-") or not re.fullmatch(r"[a-zA-Z0-9._-]+", device["queue"]):
                return 400, {}
            perform = lambda: subprocess.run(["lp", "-d", device["queue"], "-"],
                input=body, timeout=6, check=True, stdout=subprocess.DEVNULL)
        elif action == "terminal":
            perform = lambda: terminal(device, body, key)
        elif action in ("drawer", "ticket", "test"):
            data = b"\x1bp\x00\x19\xfa" if action == "drawer" else body
            if device.get("host"):
                try:
                    output = socket.create_connection((device["host"], device.get("port", 9100)), 2)
                except OSError:
                    # Fail over only if the original connection never opened. A
                    # drawer pulse must never be redirected to another till.
                    backup = self.devices.get(device.get("standby"))
                    if (action not in ("ticket", "test") or not backup or backup is device
                            or not backup.get("host") or action not in backup["actions"]):
                        raise
                    output = socket.create_connection((backup["host"], backup.get("port", 9100)), 2)
                perform = lambda: output.sendall(data)
            else:
                if not re.fullmatch(r"/dev/(usb/lp|rfcomm)\d+", device["path"]):
                    return 400, {}
                output = open(device["path"], "wb", buffering=0)
                def perform():
                    if output.write(data) != len(data):
                        raise OSError("Incomplete write")
            with output:
                return self.commit(key, digest, perform)
        else:
            return 400, {}
        return self.commit(key, digest, perform)

    def commit(self, key, digest, perform):
        with self.db:
            self.db.execute("INSERT INTO jobs VALUES (?,?,'uncertain')", (key, digest))
        perform()
        with self.db:
            self.db.execute("UPDATE jobs SET state='sent' WHERE id=?", (key,))
        return 200, {"status": "accepted"}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size = int(self.headers.get("content-length", "-1"))
            if self.path != "/jobs" or not 0 < size <= 10_000_000:
                return self.send_error(400)
            body = self.rfile.read(size)
            if len(body) != size:
                return self.send_error(400)
            code, result = self.server.relay.send(self.headers, body)
        except Exception as exc:
            self.log_error("Equipment unavailable (%s)", type(exc).__name__)
            code, result = 503, {}
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())


if __name__ == "__main__":
    os.umask(0o077)
    socket.setdefaulttimeout(8)
    with open(sys.argv[1]) as file:
        relay = Relay(json.load(file), sys.argv[2], os.environ["HOTELQR_GATEWAY_SECRET"])
    with HTTPServer(("127.0.0.1", 8391), Handler) as server:
        server.relay = relay
        server.serve_forever()
