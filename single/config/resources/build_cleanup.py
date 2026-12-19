"""One bounded scan per root-only socket request. Never accept paths from QR Admin."""
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
import uuid

ROOT = Path('/srv/hotelqr-provisioning')
TMP = Path('/tmp')
NAMES = {'builds': 'Temporary builds', 'duplicates': 'Duplicate staging files',
         'development': 'Development caches'}
# Only generated intermediates and caches. No installers, published files or source trees.
GENERATED = (
    ('builds', 'apps/staff-native/android/app/build/intermediates', r'.+\.(?:o|dex|so|class|flat|pcm|o.d|d|js.map)'),
    ('builds', 'apps/staff-mobile/android/app/build/intermediates', r'.+\.(?:o|dex|so|class|flat|pcm|o.d|d|js.map)'),
    ('builds', 'apps/guest/.next/cache/webpack', r'.+\.pack(?:\.gz|\.old)?'),
    ('development', '.turbo/cache', r'[a-f0-9]{16,64}(?:\.tar\.zst|-meta\.json)'),
)
ASSET = re.compile(r'[\w.-]+-[a-zA-Z0-9_-]{8}\.(?:js(?:\.map)?|css|woff2|png|wav|webp)')
FLAGS = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
LIMIT = 64 * 1024 * 1024


def roots(groups):
    if 'development' in groups:
        yield 'development', TMP/'node-compile-cache', r'[a-f0-9]{8}'
        yield 'development', TMP/'playwright-transform-cache-0', r'[\w.-]+_[a-f0-9]{40}\.(?:js|map|data)'
    for name in sorted(os.listdir(ROOT)):
        if name in ('20261218-rc21','20261218-rc26'):
            continue
        if not re.fullmatch(r'20[0-9]{6}-[a-z0-9-]+', name):
            continue
        base = ROOT/name
        if 'duplicates' in groups:
            for portal in ('staff', 'superadmin'):
                yield 'duplicates', base/'build-edge'/portal/'assets', ASSET
        for tree in ('source/single', 'stage/single', 'qa-src', 'guest-src', 'release-src'):
            for group, rel, pattern in GENERATED:
                if group in groups:
                    yield group, base/tree/rel, pattern


class ExcludedPath(Exception):
    pass


def directory(path, mounts):
    # Resolve each component from a trusted root, never through symlinks.
    base = TMP if path.is_relative_to(TMP) else ROOT
    fd = os.open(base, FLAGS)
    try:
        dev = os.fstat(fd).st_dev
        for part in path.relative_to(base).parts:
            if part == '..':
                raise PermissionError()
            nxt = os.open(part, FLAGS, dir_fd=fd)
            os.close(fd)
            fd = nxt
            base = base/part
            meta = os.fstat(fd)
            if meta.st_uid or meta.st_mode & 0o022 or dev != meta.st_dev or str(base) in mounts:
                raise ExcludedPath()
        return os.dup(fd)
    finally:
        os.close(fd)


def active_files():
    occupied = set()
    for proc in Path('/proc').glob('[0-9]*'):
        for link in (proc/'cwd', proc/'exe', *(proc/'fd').glob('*')):
            try:
                meta = link.stat()
                occupied.add((meta.st_dev, meta.st_ino))
            except OSError:
                continue
    return occupied


def version(st):
    return st.st_dev, st.st_ino, st.st_ctime_ns, st.st_mtime_ns, st.st_size, st.st_nlink


def identical(left, right, length):
    for offset in range(0, length, 131072):
        count = min(131072, length-offset)
        chunk = os.pread(left, count, offset)
        if len(chunk) != count or chunk != os.pread(right, count, offset):
            return False
    return True


def merge(a, b, mounts, apply):
    # Only same-name immutable assets from two disposable Docker build contexts.
    path, original = a
    target, expected = b
    if path == target:
        return False
    from contextlib import ExitStack
    with ExitStack() as stack:
        def opened(p, meta):
            parent = directory(p.parent, mounts)
            stack.callback(os.close, parent)
            fd = os.open(p.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NOATIME | os.O_NONBLOCK, dir_fd=parent)
            stack.callback(os.close, fd)
            if version(os.fstat(fd)) != version(meta) or os.listxattr(fd):
                raise PermissionError()
            return parent, fd
        src, first = opened(path, original)
        dst, second = opened(target, expected)
        if not identical(first, second, expected.st_size):
            return False
        if apply:
            temp = '.hqr-' + uuid.uuid4().hex
            if version(os.stat(path.name, dir_fd=src, follow_symlinks=False)) != version(original):
                raise PermissionError()
            os.link(path.name, temp, src_dir_fd=src, dst_dir_fd=dst, follow_symlinks=False)
            try:
                if version(os.stat(target.name, dir_fd=dst, follow_symlinks=False)) != version(expected):
                    raise PermissionError()
                os.replace(temp, target.name, src_dir_fd=dst, dst_dir_fd=dst)
                a[1] = os.fstat(first)
            finally:
                try:
                    os.unlink(temp, dir_fd=dst)
                except FileNotFoundError:
                    pass
        return True


def scan(days, groups, apply):
    if (type(days) is not int or not 1 <= days <= 180 or type(apply) is not bool
            or type(groups) is not list or len(groups) > 3 or not set(groups) <= NAMES.keys()):
        raise ValueError('Invalid cleanup request')
    rows = {k: dict(name=NAMES[k], files=0, bytes=0, skipped=0) for k in groups}
    mounts = {x.split()[4] for x in Path('/proc/self/mountinfo').read_text().splitlines()}
    active = active_files()
    pool = {}
    cutoff = time.time() - days*86400
    budget = 100000
    def visit(path, fd, level):
        nonlocal budget
        parent = os.fstat(fd)
        if (parent.st_dev, parent.st_ino) in active:
            return
        for name in os.listdir(fd):
            budget -= 1
            if budget < 0:
                raise RuntimeError('Scan budget exceeded')
            try:
                st = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if (st.st_dev != parent.st_dev or st.st_uid or st.st_mode & 0o022
                        or (st.st_dev, st.st_ino) in active or str(path/name) in mounts):
                    continue
                if stat.S_ISDIR(st.st_mode) and level and group != 'duplicates':
                    child = os.open(name, FLAGS, dir_fd=fd)
                    try:
                        visit(path/name, child, level-1)
                    finally:
                        os.close(child)
                if (not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_mode & 0o7111
                        or not re.fullmatch(pattern, name) or not 0 < st.st_size <= LIMIT
                        or max(st.st_mtime, st.st_atime, st.st_ctime) >= cutoff):
                    continue
                if group == 'duplicates':
                    if st.st_size < 4096:
                        continue
                    key = (name, st.st_size, st.st_mode, st.st_gid)
                    entry = [path/name, st]
                    if key not in pool:
                        pool[key] = entry
                        continue
                    if not merge(pool[key], entry, mounts, apply):
                        continue
                elif apply:
                    if version(os.stat(name, dir_fd=fd, follow_symlinks=False)) != version(st):
                        raise PermissionError()
                    os.unlink(name, dir_fd=fd)
                row['files'] += 1
                row['bytes'] += st.st_blocks*512
            except OSError:
                row['skipped'] += 1

    with (ROOT/'production-release.lock').open('rb') as guard:
        fcntl.flock(guard, (fcntl.LOCK_EX if apply else fcntl.LOCK_SH) | fcntl.LOCK_NB)
        for group, path, pattern in roots(groups):
            row = rows[group]
            try:
                fd = directory(path, mounts)
                try:
                    visit(path, fd, 18)
                finally:
                    os.close(fd)
            except (FileNotFoundError, NotADirectoryError, ExcludedPath):
                continue
            except OSError:
                row['skipped'] += 1
    return list(rows.values())


if __name__ == '__main__':
    req = json.loads(sys.stdin.buffer.readline(1024))
    print(json.dumps(scan(req['days'], req['groups'], req['apply'])))
