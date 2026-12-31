"""Local HotelQR host metrics and narrowly scoped cache maintenance."""
import fcntl
import grp
import json
import os
import re
import socket
import socketserver
import stat
import tempfile
import threading
import time
import uuid
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from zoneinfo import ZoneInfo

ZONE = ZoneInfo("Africa/Lagos")
STATE = Path("/var/lib/hotelqr-resources/state.json")
SOCKET = Path("/run/hotelqr-resources/admin.sock")
LEVELS = [80, 90, 95]
DEFAULT = dict(rollbackVersions=3,workspaceBudget=4,targetGiB=80, enabled=True, time="03:45", frequency="daily", weekday=0, days=30, minimum=80)
EXTRA = dict(buildDays=3, builds=True, duplicates=True, development=True)
AUTOMATION = dict(emergency90=True, emergency95=True, postBuild=True, testing=True, idleMinutes=60)
DEFAULT.update(EXTRA, **AUTOMATION, staging=True)
BUILD_GROUPS = ("builds", "duplicates", "development", "testing", "staging")
worker = {"status": "checking", "at": None}
COOLDOWN = {90: 6*3600, 95: 3600}
RETRY = 300
next_probe = 0
WORKER = "/run/hotelqr-build-cleanup.sock"
ARCHIVE = Path("/var/lib/hotelqr-archive/status.json")
SCAN_LOCK = threading.Lock()
refreshing = False
# Only flat caches and registry metadata. No deployment, archive, signing or container paths.
CACHES = {
    "Package downloads": ("/var/cache/apt/archives", ".deb"),
    "Registry metadata": ("/root/.cache/pnpm/metadata/registry.npmjs.org", ".json"),
    "Build logs": ("/root/.npm/_logs", "-debug-0.log"),
}
LOCK = threading.RLock()


def validate(s):
    if (type(s) is not dict or set(s) != set(DEFAULT) or type(s["enabled"]) is not bool
            or type(s["buildDays"]) is not int or not 1 <= s["buildDays"] <= 180
            or type(s["idleMinutes"]) is not int or not 30 <= s["idleMinutes"] <= 1440
            or any(type(s[k]) is not bool for k in ("builds", "duplicates", "staging", "development",
                                                    "emergency90", "emergency95", "postBuild", "testing"))
            or s["frequency"] not in ("daily", "weekly")
            or type(s["time"]) is not str or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", s["time"])
            or type(s["weekday"]) is not int or not 0 <= s["weekday"] <= 6
            or type(s["days"]) is not int or not 7 <= s["days"] <= 180
            or type(s["rollbackVersions"]) is not int or not 3<=s["rollbackVersions"]<=30
            or type(s["workspaceBudget"]) is not int or not 1<=s["workspaceBudget"]<=100
            or type(s["targetGiB"]) is not int or not 40 <= s["targetGiB"] <= 512
            or type(s["minimum"]) is not int or s["minimum"] not in [0, *LEVELS]):
        raise ValueError("Invalid schedule")


def next_run(s, now):
    if not s["enabled"]:
        return None
    local = datetime.fromtimestamp(now, ZONE)
    h, m = map(int, s["time"].split(":"))
    due = local.replace(hour=h, minute=m, second=0, microsecond=0)
    if due <= local:
        due += timedelta(days=1)
    if s["frequency"] == "weekly":
        due += timedelta(days=(s["weekday"] - due.weekday()) % 7)
    return int(due.timestamp())


def scan(days, delete=False):
    """Use directory descriptors, never follow links or remove directories."""
    cutoff = time.time() - days * 86400
    result = []
    flags = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
    for label, (base, suffix) in CACHES.items():
        row = dict(name=label, files=0, bytes=0, skipped=0)
        result.append(row)
        fd = lock = None
        try:
            if os.path.realpath(base) != base:
                raise OSError()
            fd = os.open(base, flags)
            dev = os.fstat(fd).st_dev
            if suffix == ".deb" and delete:
                lock = os.open("lock", os.O_RDWR | os.O_NOFOLLOW, dir_fd=fd)
                fcntl.lockf(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

            def visit(folder, depth):
                for name in os.listdir(folder):
                    try:
                        meta = os.stat(name, dir_fd=folder, follow_symlinks=False)
                        if meta.st_dev != dev or meta.st_uid != 0:
                            continue
                        if depth and stat.S_ISDIR(meta.st_mode):
                            child = os.open(name, flags, dir_fd=folder)
                            try:
                                visit(child, depth - 1)
                            finally:
                                os.close(child)
                        if not (stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1
                                and name.endswith(suffix) and max(meta.st_mtime, meta.st_atime) < cutoff):
                            continue
                        if delete:
                            check = os.stat(name, dir_fd=folder, follow_symlinks=False)
                            if (meta.st_ino, meta.st_ctime_ns, meta.st_atime_ns) != (
                                    check.st_ino, check.st_ctime_ns, check.st_atime_ns):
                                continue
                            os.unlink(name, dir_fd=folder)
                        row["files"] += 1
                        row["bytes"] += meta.st_blocks * 512
                    except OSError:
                        row["skipped"] += 1
            visit(fd, 1 if suffix == ".json" else 0)
        except FileNotFoundError:
            if fd is not None:
                row["skipped"] += 1
        except OSError:
            row["skipped"] += 1
        finally:
            if lock is not None:
                os.close(lock)
            if fd is not None:
                os.close(fd)
    return result


def disk():
    fs = os.statvfs("/")
    used = fs.f_blocks - fs.f_bfree
    total = used + fs.f_bavail
    scratch = os.statvfs("/tmp")
    audit = None
    try:
        audit = json.loads(Path("/var/lib/hotelqr-resources/release.json").read_text())
    except (OSError, ValueError):
        pass
    return dict(scratch=scratch.f_bavail * scratch.f_frsize, audit=audit,total=total * fs.f_frsize, free=fs.f_bavail * fs.f_frsize,
                percent=100 * used / total, inodes=100 * (fs.f_files - fs.f_ffree) / max(fs.f_files, 1))


def meters():
    cpu = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    rx = tx = 0
    for line in Path("/proc/net/dev").read_text().splitlines()[2:]:
        interface, data = line.strip().split(":")
        if interface.startswith(("eth", "en", "wl")):
            fields = data.split()
            rx += int(fields[0])
            tx += int(fields[8])
    return time.monotonic(), sum(cpu), cpu[3] + cpu[4], rx, tx


def metrics(previous, current):
    start, ticks, idle, rx, tx = previous
    t, total, wait, down, up = current
    elapsed = max(.001, t - start)
    mem = {p[0].strip(":"): int(p[1])*1024 for p in (l.split() for l in Path("/proc/meminfo").read_text().splitlines())}
    return dict(at=int(time.time()), disk=disk(), cores=os.cpu_count(), load=os.getloadavg()[0],
                cpu=min(100,max(0,100*(1-(wait-idle)/max(1,total-ticks)))),
                ram=mem["MemTotal"], available=mem["MemAvailable"],
                swap=mem["SwapTotal"], swapFree=mem["SwapFree"],
                inbound=max(0,down-rx)/elapsed, outbound=max(0,up-tx)/elapsed,
                uptime=int(float(Path("/proc/uptime").read_text().split()[0])))


def initial(now):
    return dict(settings=DEFAULT.copy(), revision=0, next=next_run(DEFAULT, now),
                emergencyAfter={}, history=[], level=0, since=0, samples=[], pending=None)


def record(state, now, kind, message, **extra):
    item = dict(at=now, kind=kind, message=message, **extra)
    state["history"] = [item, *state["history"][:99]]
    print(json.dumps(item), flush=True)


def available():
    fs=os.statvfs("/")
    return fs.f_bavail * fs.f_frsize

def evaluate(state, percent, now):
    level = max([0] + [n for n in LEVELS if percent >= n])
    changed = False
    if state["level"] != level:
        state.update(level=level, since=now)
        text = f"Disk usage reached the {level}% band" if level else "Disk usage returned below 80%"
        record(state, now, "alert" if level else "recovery", text, percent=percent, level=level)
        changed = True
    if not state["samples"] or now//3600 > state["samples"][-1]["at"]//3600:
        state["samples"] = [*state["samples"][-167:], dict(at=now, percent=percent, free=available(), compacted=(archive_report() or {}).get("total_bytes"))]
        changed = True
    return changed


def save(state):
    with tempfile.NamedTemporaryFile(dir=STATE.parent, mode="w", delete=False) as f:
        json.dump(state, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, STATE)


def inventory():
    try:return json.loads((STATE.parent/"workspaces.json").read_text())
    except (OSError,ValueError):return None

def archive_report():
    try:
        data = json.loads(ARCHIVE.read_text())
        return {key: int(data[key]) for key in ("at", "bytes", "files", "total_bytes", "total_files")}
    except (OSError, KeyError, TypeError, ValueError):
        return None


def build_scan(settings, delete, idle=False):
    global worker
    try:
        result = request_scan(settings, delete, idle)
    except BlockingIOError:
        worker = dict(status="busy", at=int(time.time()))
        raise
    except (OSError, ValueError):
        worker = dict(status="unavailable", at=int(time.time()))
        raise
    if result:
        worker = dict(status="ready", at=int(time.time()))
    return result


def request_scan(settings, delete, idle):
    groups = [k for k in BUILD_GROUPS if settings[k]]
    if not groups:
        return []
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(185)
        s.connect(WORKER)
        request = dict(days=settings["buildDays"], groups=groups, apply=delete)
        if idle:
            request["idleMinutes"] = settings["idleMinutes"]
        s.sendall(json.dumps(request).encode() + b"\n")
        with s.makefile('rb') as reply:
            rows = json.loads(reply.readline(4096))
        if rows == {"busy": True}:
            raise BlockingIOError("Build or deployment running")
        if not isinstance(rows, list) or len(rows) != len(groups):
            raise ValueError("Invalid worker status")
        return rows


def inspect_files(settings, delete=False, idle=False):
    with SCAN_LOCK:
        try:
            if idle:
                return build_scan(settings, delete, True)
            rows = build_scan(settings, delete)
        except BlockingIOError:
            if delete or idle:
                raise
            rows = [dict(name="Build maintenance busy", files=0, bytes=0, skipped=1)]
        except (ValueError, OSError):
            if idle:
                raise
            rows = [dict(name="Build scan unavailable", files=0, bytes=0, skipped=1)]
        return scan(settings["days"], delete) + rows


def refresh():
    global refreshing
    if refreshing or state["pending"]:
        return
    refreshing = True

    def task():
        global preview, refreshing
        try:
            while True:
                with LOCK:
                    revision, settings = state["revision"], state["settings"].copy()
                rows = inspect_files(settings)
                with LOCK:
                    if state["revision"] == revision:
                        if not state["pending"]:
                            preview = rows
                        refreshing = False
                        return
        except Exception:
            with LOCK:
                refreshing = False
                record(state, int(time.time()), "error", "Could not refresh the cleanup estimate")
    threading.Thread(target=task, daemon=True).start()


def label(scheduled, actor):
    if actor == 'post-build':
        return 'Post-build'
    if actor.startswith('emergency-'):
        return 'Emergency ' + actor.split('-')[1] + '%'
    return 'Scheduled' if scheduled else 'Manual'


def retry_plan(data,now):
    if not data["settings"]["enabled"]:return
    failures=data.get("deferredCount",0)+1
    data.update(deferredCount=failures,retryAt=now+min(1800,RETRY*failures))
    if failures==3:record(data,now,"error","Three scheduled runs blocked. Check the deployment lock and cleanup worker.",actor="scheduler")

def cleanup(scheduled, actor):
    global preview
    reason = label(scheduled, actor)
    try:
        settings = state["settings"].copy()
        rows = inspect_files(settings, True, actor == 'post-build')
        files = sum(x["files"] for x in rows)
        freed = sum(x["bytes"] for x in rows)
        skipped = sum(x["skipped"] for x in rows)
        with LOCK:
            if scheduled:state.update(retryAt=None,deferredCount=0)
            if actor.startswith("emergency-") and worker["status"] == "unavailable":
                state["emergencyAfter"][actor.split("-")[1]] = int(time.time()) + RETRY
            record(state, int(time.time()), "partial" if skipped else "cleanup",
                   reason + f" cleanup processed {files} file(s)",
                   actor=actor, freed=freed, skipped=skipped, categories=rows)
            evaluate(state, disk()["percent"], int(time.time()))
    except Exception as exc:
        with LOCK:
            now = int(time.time())
            busy = isinstance(exc, BlockingIOError)
            if scheduled:retry_plan(state,now)
            msg = " deferred while a build or deployment is active" if busy else " could not finish"
            if actor.startswith("emergency-"):
                state["emergencyAfter"][actor.split("-")[1]] = now + RETRY
                msg += ". Retrying in five minutes if disk use remains high"
            record(state, now, "deferred" if busy else "error", reason + " cleanup" + msg, actor=actor)
    finally:
        with LOCK:
            state["pending"] = None
            save(state)
            refresh()


def start(now, scheduled, actor):
    state["pending"] = now
    record(state, now, "started", label(scheduled, actor) + " cleanup started", actor=actor)
    save(state)
    threading.Thread(target=cleanup, args=(scheduled, actor), daemon=True).start()


def emergency(now, percent):
    if state["pending"]:
        return
    for level in (95, 90):
        if percent < level or not state["settings"]["emergency" + str(level)]:
            continue
        after = state["emergencyAfter"]
        if now >= after.get(str(level), 0):
            after[str(level)] = now + COOLDOWN[level]
            # One scan covers both levels on a jump directly to critical.
            if level == 95:
                after["90"] = max(after.get("90", 0), now + COOLDOWN[95])
            start(now, False, "emergency-" + str(level))
        return


def post_build(now):
    """Probe idle caches, tests and verified release output. Revalidate under the release lock on apply."""
    global next_probe
    s = state["settings"].copy()
    if (now < next_probe or not s["postBuild"] or state["pending"] or refreshing
            or not any(s[k] for k in BUILD_GROUPS)):
        return
    next_probe = now + RETRY
    revision = state["revision"]

    def probe():
        try:
            rows = inspect_files(s, idle=True)
        except BlockingIOError:
            return
        except (ValueError, OSError):
            with LOCK:
                if not state["history"] or state["history"][0].get("message") != "Post-build scan unavailable":
                    record(state, int(time.time()), "error", "Post-build scan unavailable")
                    save(state)
            return
        with LOCK:
            if (state["revision"] == revision and not state["pending"] and
                    any(row["files"] for row in rows)):
                start(int(time.time()), False, "post-build")

    threading.Thread(target=probe, daemon=True).start()


def due(now, percent):
    retry=state.get("retryAt")
    if retry and not state["pending"] and now>=retry and state["settings"]["enabled"] and state["next"] and state["next"]>now:
        state["retryAt"]=None
        if percent>=state["settings"]["minimum"] or available()<state["settings"]["targetGiB"]*2**30:
            start(now,True,"scheduler")
        else:
            state["deferredCount"]=0
            save(state)
        return
    if state["pending"] or not state["next"] or now < state["next"]:
        return
    state["next"] = next_run(state["settings"], now)
    if percent >= state["settings"]["minimum"] or available() < state["settings"]["targetGiB"] * 2**30:
        start(now, True, "scheduler")
    else:
        record(state, now, "skipped", "Below the scheduled cleanup threshold", percent=percent)
        save(state)


def recovery():
    worker=Path('/etc/hotelqr-image-recovery/worker')
    queue={p.name for p in (STATE.parent/'recovery-queue').glob('*.json')}
    checked=set()
    for p in (STATE.parent/'verified-images').glob('*.json'):
        try:
            if 0<=time.time()-json.loads(p.read_text())['verifiedAt']<86400:checked.add(p.name)
        except (ValueError,KeyError,TypeError,OSError):pass
    return dict(connected=worker.is_file() and os.access(worker,os.X_OK),waiting=len(queue-checked),verified=len(checked))

def command(body, actor):
    global preview, next_probe
    now = int(time.time())
    action = body.get("action")
    if action != "status":
        if state["pending"] or body.get("revision") != state["revision"]:
            raise ValueError("Refresh before changing the schedule or starting another cleanup.")
        if action == "save":
            s = body.get("settings")
            validate(s)
            preview = []
            next_probe = 0
            state.update(settings=s, retryAt=None, deferredCount=0, revision=state["revision"]+1, next=next_run(s, now))
            refresh()
            record(state, now, "settings", "Cleanup schedule saved", actor=actor, settings=s)
            save(state)
        elif action == "retire":
            report=inventory()
            if not report or now-report['at']>86400 or not body.get('confirm') is True:raise ValueError()
            batch=body.get('batch',[body])
            if not isinstance(batch,list) or not 1<=len(batch)<=25:raise ValueError()
            tickets={}
            for item in batch:
                if not isinstance(item,dict):raise ValueError()
                row=next((x for x in report['rows'] if x['name']==item.get('workspace') and x.get('token')==item.get('token')),None)
                if not row or row.get('classification')!='Closed' or row['idle']<max(3,state['settings']['buildDays']):raise ValueError()
                ticket=STATE.parent/('retire-'+row['token']+'.ticket')
                if ticket.exists() or ticket in tickets:raise ValueError()
                tickets[ticket]=row
            for ticket,row in tickets.items():
                with ticket.open('x') as f:json.dump(dict(name=row['name'],token=row['token'],actor=actor,at=now),f)
                record(state,now,'cleanup','Workspace approved for offsite verification · '+row['name'],actor=actor,freed=0,skipped=0,categories=[])
            save(state)
        elif action == "run":
            if body.get("confirm") is not True:
                raise ValueError("Confirm the cleanup first.")
            start(now, False, actor)
        else:
            raise ValueError("Unknown operation")
    enabled = any(state["settings"][k] for k in BUILD_GROUPS)
    status = worker if enabled else dict(status="off", at=None)
    return json.dumps(dict(**state, metrics=current, preview=preview, thresholds=LEVELS,
                           scanning=refreshing, inventory=inventory(), recovery=recovery(), archive=archive_report(), worker=status)).encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            n = int(self.headers["Content-Length"])
            if not 0 < n <= 8192:
                raise ValueError()
            request = json.loads(self.rfile.read(n))
            if request["property"] != PROPERTY:
                self.send_error(403)
                return
            actor = str(uuid.UUID(request["actor"]))
            with LOCK:
                data = command(request["command"], actor)
            self.send_response(200)
        except (ValueError, KeyError, TypeError, AttributeError, FileExistsError):
            data = b'{"error":"Check the saved schedule and refresh before retrying."}'
            self.send_response(400)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Broker(socketserver.UnixStreamServer):
    def get_request(self):
        conn, address = super().get_request()
        conn.settimeout(3)
        return conn, address


def upgrade(state, now):
    if not AUTOMATION.keys() & state["settings"].keys():
        state["settings"].update(AUTOMATION)
        state["revision"] += 1
        record(state, now, "settings", "Enabled emergency and post-build cleanup")
    if "staging" not in state["settings"]:
        state["settings"]["staging"] = state["settings"]["duplicates"]
        state["revision"] += 1
        record(state, now, "settings", "Added verified installer cleanup using the duplicate staging preference")
    state.setdefault("emergencyAfter", {})
    state["settings"].setdefault("targetGiB",80)
    state["settings"].setdefault("workspaceBudget",4)
    state["settings"].setdefault("rollbackVersions",3)
    validate(state["settings"])


if __name__ == "__main__":
    PROPERTY = str(uuid.UUID(Path("/etc/hotelqr-resources/property").read_text().strip()))
    state = json.loads(STATE.read_text()) if STATE.exists() else initial(int(time.time()))
    if not EXTRA.keys() & state["settings"].keys():
        state["settings"].update(EXTRA)
        state["revision"] += 1
        record(state, int(time.time()), "settings", "Added build maintenance with three-day retention")
    upgrade(state, int(time.time()))
    if 'retryAt' not in state and state['history'] and state['history'][0].get('kind')=='deferred' and state['history'][0].get('actor')=='scheduler':
        retry_plan(state,int(time.time()))
    state.setdefault('retryAt',None)
    if state["pending"]:
        state["pending"] = None
        record(state, int(time.time()), "error", "Cleanup interrupted. Review before retrying.")
    save(state)
    preview = []
    refresh()
    previous = meters()
    time.sleep(.5)
    SOCKET.unlink(missing_ok=True)
    with Broker(str(SOCKET), Handler) as server:
        os.chown(SOCKET, 0, grp.getgrnam("hotelqr-broker").gr_gid)
        SOCKET.chmod(0o660)
        last_scan = time.monotonic()
        while True:
            sample = meters()
            with LOCK:
                current = metrics(previous, sample)
                pct = current["disk"]["percent"]
                if evaluate(state, pct, current["at"]):
                    save(state)
                emergency(current["at"], pct)
                due(current["at"], pct)
                post_build(current["at"])
                if sample[0] - last_scan >= 900 and not state["pending"]:
                    refresh()
                    last_scan = sample[0]
            previous = sample
            while time.monotonic() - sample[0] < 15:
                server.timeout = max(0, 15 - (time.monotonic() - sample[0]))
                server.handle_request()
