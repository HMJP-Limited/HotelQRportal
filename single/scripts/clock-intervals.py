"""Validate completed attendance intervals. Upload only with explicit --submit."""
import argparse
import csv
import datetime
import hashlib
import hmac
import json
import os
import re
import time
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def intervals(path, columns, hotel, device):
    events = {}
    with open(path, newline="", encoding="utf-8-sig") as src:
        reader = csv.DictReader(src)
        if len(columns) != 6 or len(set(columns)) != 6 or not set(columns).issubset(reader.fieldnames or []):
            raise ValueError("Expected six distinct mapped CSV columns")
        for row in reader:
            number, start, end, minutes, outlet, event = [row[k].strip() for k in columns]
            def local(value):
                if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}", value):
                    raise ValueError("Expected local dates and minutes")
                return datetime.datetime.fromisoformat(value)
            arrival, departure = local(start), local(end)
            elapsed = (departure-arrival).total_seconds()/60
            if not all(re.fullmatch(r"[a-zA-Z0-9_-]{1,40}", x) for x in [hotel, device, number, outlet, event]):
                raise ValueError(f"Invalid code at line {reader.line_num}")
            if not 0 <= int(minutes) < elapsed <= 1440 or int(minutes) > 720 or event in events:
                raise ValueError(f"Invalid or repeated interval at line {reader.line_num}")
            events[event] = [number, arrival.isoformat(timespec="minutes"), departure.isoformat(timespec="minutes"), int(minutes), outlet]
    if not events:
        raise ValueError("No attendance rows")
    return events


def upload(origin, hotel, device, events):
    parsed = urllib.parse.urlsplit(origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ValueError("Provide the approved HTTPS API origin")
    key = os.environ["LADYLYNX_CLOCK_KEY"].encode()
    if len(key) < 32:
        raise ValueError("Device key too short")
    opener = urllib.request.build_opener(NoRedirect)
    for index, (event, row) in enumerate(events.items(), start=1):
        values = [hotel, device, int(time.time()*1000), event, *row]
        payload = dict(zip("hotel device timestamp eventId number arrival departure breakMinutes outlet".split(), values))
        message = json.dumps(values, separators=(",", ":")).encode()
        payload["signature"] = hmac.new(key, message, hashlib.sha256).hexdigest()
        request = urllib.request.Request(origin.rstrip("/") + "/api/v1/attendance/interval", json.dumps(payload).encode(), {"Content-Type": "application/json"})
        with opener.open(request, timeout=15) as response:
            result = json.load(response)
            if not result.get("id") or not isinstance(result.get("duplicate"), bool):
                raise ValueError("Unexpected response")
            print(index, result["id"], "already received" if result["duplicate"] else "pending review")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("hotel")
    parser.add_argument("device")
    parser.add_argument("--columns", default="number,arrival,departure,breakMinutes,outlet,eventId")
    parser.add_argument("--submit", metavar="HTTPS_ORIGIN")
    args = parser.parse_args()
    rows = intervals(args.file, args.columns.split(","), args.hotel, args.device)
    print(len(rows), "validated")
    if args.submit:
        upload(args.submit, args.hotel, args.device, rows)
