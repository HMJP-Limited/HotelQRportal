"""One bounded scan per root-only socket request. Never accept paths from QR Admin."""
from contextlib import ExitStack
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
         'development': 'Development caches', 'testing': 'Temporary test environments'}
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
        yield 'development', TMP/'metro-cache', r'[0-9a-f]{64,96}\.mp'
        yield 'development', TMP/'node-compile-cache', r'[a-f0-9]{8}'
        yield 'development', TMP/'playwright-transform-cache-0', r'[\w.-]+_[a-f0-9]{40}\.(?:js|map|data)'
    for name in sorted(os.listdir(ROOT)):
        if name in ('20261218-rc21','20261218-rc26'):
            continue
        if not re.fullmatch(r'20[0-9]{6}-[a-z0-9-]+', name):
            continue
        base = ROOT/name
        if 'testing' in groups and re.fullmatch(r'20[0-9]{6}-pilot[0-9]+', name):
            yield 'testing', base/'avd/Pilot8.avd', r'(?:cache|userdata-qemu|sdcard)\.img(?:\.qcow2)?'
        if 'duplicates' in groups:
            for portal in ('staff', 'superadmin'):
                yield 'duplicates', base/'build-edge'/portal/'assets', ASSET
        for tree in ('single', 'source/single', 'stage/single', 'qa-src', 'guest-src', 'release-src'):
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


def building():
    # Ignore persistent infrastructure such as adb and the production Node API.
    for proc in Path('/proc').glob('[0-9]*'):
        try:
            name = (proc/'comm').read_text().strip()
            if name.startswith(('qemu-system', 'emulator', 'gradle', 'sdkmanager', 'adb-shell')):
                return True
            if name in ('java', 'node', 'npm', 'pnpm', 'esbuild', 'vite', 'chrome', 'headless_shell'):
                cmd = (proc/'cmdline').read_bytes().lower()
                if any(k in cmd for k in (b'gradle', b'sdkmanager', b'playwright', b'vitest',
                                          b'/vite/', b'webpack', b'metro', b'next build', b'/esbuild')):
                    return True
        except (FileNotFoundError, ProcessLookupError):
            continue
        except PermissionError:
            # Other users cannot own the root-only build directories.
            if proc.exists() and proc.stat().st_uid == 0:
                return True
    return False


# Contents of the disposable Android 35 default x86_64 revision 2 package.
# Refuse to remove a customized image or any unexpected files.
IMAGE_FILES = {
    'package.xml',
    'NOTICE.txt',
    'VerifiedBootParams.textproto',
    'advancedFeatures.ini',
    'build.prop',
    'encryptionkey.img',
    'kernel-ranchu',
    'kernel_cmdline.txt',
    'ramdisk.img',
    'source.properties',
    'system.img',
    'vendor.img',
    'data/empty_data_disk',
    'data/local.prop',
    'data/misc/apns/apns-conf.xml',
    'data/misc/emulator/version.txt',
    'data/misc/emulator/config/radioconfig.xml',
    'data/misc/modem_simulator/iccprofile_for_carrierapitests.xml',
    'data/misc/modem_simulator/iccprofile_for_sim0.xml',
    'data/misc/modem_simulator/iccprofile_for_sim_tel_alaska.xml',
    'data/misc/modem_simulator/etc/modem_simulator/files/numeric_operator.xml',
    'data/misc/pixel_fold/display_settings.xml',
    'data/misc/pixel_fold/extra_feature.xml',
    'data/misc/pixel_fold/devicestate/device_state_configuration.xml',
    'data/misc/pixel_fold/displayconfig/display_layout_configuration.xml',
}


def temporary_image(row, cutoff, mounts, active, apply):
    path = TMP/'hq-sdk/sdk/system-images/android-35/default'
    base = path/'x86_64'
    try:
        with ExitStack() as stack:
            def hold(fd):
                stack.callback(os.close, fd)
                return fd

            parent = hold(directory(path, mounts))
            dev = os.fstat(parent).st_dev
            files = []
            folders = []

            def inspect(folder, rel):
                meta = os.fstat(folder)
                if (meta.st_dev != dev or meta.st_uid or meta.st_mode & 0o022 or
                        (meta.st_dev, meta.st_ino) in active or max(meta.st_mtime, meta.st_ctime) >= cutoff):
                    raise ExcludedPath()
                for name in os.listdir(folder):
                    item = rel/name
                    if str(base/item) in mounts:
                        raise ExcludedPath()
                    st = os.stat(name, dir_fd=folder, follow_symlinks=False)
                    if stat.S_ISDIR(st.st_mode) and any(f.startswith(str(item)+'/') for f in IMAGE_FILES):
                        child = hold(os.open(name, FLAGS, dir_fd=folder))
                        inspect(child, item)
                        folders.append((folder, name))
                    elif (str(item) in IMAGE_FILES and stat.S_ISREG(st.st_mode) and st.st_nlink == 1
                          and not st.st_uid and not st.st_mode & 0o022 and st.st_dev == dev
                          and (dev, st.st_ino) not in active and max(st.st_atime, st.st_ctime, st.st_mtime) < cutoff):
                        files.append((folder, name, st))
                    else:
                        raise ExcludedPath()

            if str(base) in mounts:
                return
            fd = hold(os.open('x86_64', FLAGS, dir_fd=parent))
            meta = os.fstat(fd)
            inspect(fd, Path())
            if not {'source.properties', 'package.xml', 'system.img'} <= set(os.listdir(fd)):
                return
            manifest = hold(os.open('package.xml', os.O_RDONLY | os.O_NOFOLLOW | os.O_NOATIME, dir_fd=fd))
            if b'path="system-images;android-35;default;x86_64"' not in os.read(manifest, 65536):
                return
            if apply:
                if building() or version(os.stat('x86_64',dir_fd=parent,follow_symlinks=False)) != version(meta):
                    return
                # Detach the package before unlinking, keeping all operations anchored to checked directories.
                retired = '.expired-' + uuid.uuid4().hex
                os.rename('x86_64', retired, src_dir_fd=parent, dst_dir_fd=parent)
                for folder, name, st in files:
                    if version(os.stat(name, dir_fd=folder, follow_symlinks=False)) != version(st):
                        raise PermissionError()
                    os.unlink(name, dir_fd=folder)
                for folder, name in folders:
                    os.rmdir(name, dir_fd=folder)
                os.rmdir(retired,dir_fd=parent)
            row['files'] += len(files)
            row['bytes'] += sum(st.st_blocks*512 for _, _, st in files)
    except (FileNotFoundError, ExcludedPath, NotADirectoryError):
        return
    except OSError:
        row['skipped'] += 1


def scan(days, groups, apply, idleMinutes=None):
    if (type(days) is not int or not 1 <= days <= 180 or type(apply) is not bool
            or type(groups) is not list or len(groups) > 4 or not set(groups) <= NAMES.keys()):
        raise ValueError('Invalid cleanup request')
    if idleMinutes is not None and (type(idleMinutes) is not int or not 30 <= idleMinutes <= 1440
                                     or not set(groups) <= {"testing", "development"}):
        raise ValueError('Invalid idle policy')
    rows = {k: dict(name=NAMES[k], files=0, bytes=0, skipped=0) for k in groups}
    mounts = {x.split()[4] for x in Path('/proc/self/mountinfo').read_text().splitlines()}
    # systemd creates same-path bind mounts for the explicit writable cache roots.
    for line in Path('/proc/self/mountinfo').read_text().splitlines():
        fields = line.split()
        if fields[3] == fields[4] and fields[4] in (
            '/tmp/node-compile-cache','/tmp/playwright-transform-cache-0','/tmp/metro-cache',
            '/tmp/hq-sdk/sdk/system-images/android-35/default'):
            mounts.discard(fields[4])
    active = active_files()
    pool = {}
    cutoff = time.time() - (idleMinutes*60 if idleMinutes else days*86400)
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
                if stat.S_ISDIR(st.st_mode) and level and group not in ('duplicates','testing'):
                    child = os.open(name, FLAGS, dir_fd=fd)
                    try:
                        visit(path/name, child, level-1)
                    finally:
                        os.close(child)
                if (not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_mode & 0o7111
                        or not re.fullmatch(pattern, name) or not 0 < st.st_size <= limit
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
        if (apply or idleMinutes) and building():
            raise BlockingIOError('Build in progress')
        if 'testing' in groups:
            temporary_image(rows['testing'], cutoff, mounts, active, apply)
        for group, path, pattern in roots(groups):
            limit = (8*1024**3 if group == 'testing' else
                     512*1024**2 if path.name == 'webpack' else LIMIT)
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
    try:
        result = scan(**req)
    except BlockingIOError:
        result = {'busy': True}
    print(json.dumps(result))
