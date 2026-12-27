"""One bounded scan per root-only socket request. Never accept paths from QR Admin."""
from contextlib import ExitStack
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time
import uuid
import zlib

ROOT = Path('/srv/hotelqr-provisioning')
TMP = Path('/tmp')
NAMES = {'staging': 'Verified installer copies', 'builds': 'Temporary builds', 'duplicates': 'Duplicate staging files',
         'development': 'Development caches', 'testing': 'Temporary test environments'}
# Only generated intermediates and caches. No installers, published files or source trees.
GENERATED = (
    ('builds', 'apps/staff-native/android/app/build/intermediates', r'.+\.(?:o|dex|so|class|flat|pcm|o.d|d|js.map)'),
    ('builds', 'apps/staff-mobile/android/app/build/intermediates', r'.+\.(?:o|dex|so|class|flat|pcm|o.d|d|js.map)'),
    ('builds', 'apps/hotel-sku/build/classes', r'.+\.class'),
    ('builds', 'apps/guest/.next/cache/webpack', r'.+\.pack(?:\.gz|\.old)?'),
    ('development', '.turbo/cache', r'[a-f0-9]{16,64}(?:\.tar\.zst|-meta\.json)'),
)
ASSET = re.compile(r'[\w.-]+-[a-zA-Z0-9_-]{8}\.(?:m?js(?:\.map(?:\.gz)?)?|css|woff2|ttf|png|wav|webp)')
PRINT_LIB = re.compile(r'(?:pdf(?:\.worker)?\.mjs|pdf-lib\.min\.js)')
FLAGS = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
LIMIT = 64 * 1024 * 1024
ASSET_SCAN_LIMIT = 200_000
MAP_INPUT_LIMIT = 1024**3


def menu_disks(base, mounts):
    avd = base/'avd/Menu.avd'
    try:
        fd = directory(avd, mounts)
        try:
            if re.search(r'(?m)^AvdId\s*=\s*Menu$', small_text(fd, 'config.ini')):
                yield 'testing', avd, r'(?:cache|userdata-qemu)\.img(?:\.qcow2)?'
        finally:
            os.close(fd)
    except (OSError, ExcludedPath, UnicodeError):
        pass


# Publication evidence, never a workspace name alone, authorises POS cleanup.
WORKSPACE = re.compile(r'[a-z0-9][a-z0-9-]{0,79}')
PROTECTED = {'20261218-rc21', '20261218-rc26'}
PUBLICATION_LOGS = ('published.log', 'publish.log')


MAP = re.compile(r'[\w.-]+-[a-zA-Z0-9_-]{8}\.m?js\.map')


# Old portal tests kept their Vite output directly in these directories.
WEB_PREVIEWS = ('focused-staff', 'trial-staff', 'final-staff', 'previous-qa-staff',
                'push-staff-dist', 'staff-first-preview', 'staff-old', 'staff-build',
                'baseline-superadmin', 'deployed-staff', 'staff2', 'final/build-edge')
WEB_TREES = ('', 'build', 'context', 'build-edge', 'image-edge', 'edge', 'overlay/edge',
             'rollout/edge', 'bundle-edge', 'final-build-edge', 'overlay', 'first-build',
             'image/edge', 'compact-edge', 'edge-first', 'previous/build-edge',
             'edge489', 'build/build-edge', 'build2/build-edge', 'web2-edge', 'hot26/old-candidate',
             'portal', 'final', 'edge/build-edge', 'edge-context', 'overlay-edge')


def private_web_roots(base, entries):
    # These are image inputs, not mounted portal roots.
    for folder in WEB_PREVIEWS:
        if folder.split('/')[0] in entries:
            yield base/folder/'assets'
    for portal in ('staff', 'admin', 'superadmin'):
        for tree in WEB_TREES:
            if (tree or portal).split('/')[0] in entries:
                yield base/tree/portal/'assets'
        if portal != 'admin':
            for tree in ('repo', 'source', 'stage'):
                if tree in entries:
                    yield base/tree/'single/apps'/portal/'dist/assets'


def web_assets(base, groups, entries):
    if not {'duplicates','builds'}.intersection(groups):
        return
    for path in private_web_roots(base, entries):
        if 'builds' in groups:
            yield 'builds', path, MAP
        if 'duplicates' in groups:
            yield 'duplicates', path, ASSET


def pack_map(path, fd, name, st, cutoff, active, mounts, apply):
    """Pack only a debug sidecar explicitly referenced by its adjacent generated script."""
    if st.st_size < 65536 or st.st_gid or st.st_blocks * 512 < st.st_size:
        return 0
    script, target = name[:-4], name+'.gz'
    if (str(path/script) in mounts or str(path/target) in mounts or
            (path/target).is_symlink() or (path/target).exists()):
        return 0
    flags = os.O_NOFOLLOW | os.O_NOATIME | os.O_NONBLOCK
    with ExitStack() as stack:
        src = stack.enter_context(os.fdopen(os.open(name, flags, dir_fd=fd), 'rb'))
        js = stack.enter_context(os.fdopen(os.open(script, flags, dir_fd=fd), 'rb'))
        code = os.fstat(js.fileno())
        if (version(os.fstat(src.fileno())) != version(st) or os.listxattr(src.fileno())
                or not stat.S_ISREG(code.st_mode) or code.st_uid or code.st_mode & 0o022
                or (code.st_dev,code.st_ino) in active or code.st_dev != st.st_dev
                or max(code.st_mtime,code.st_ctime,code.st_atime) >= cutoff):
            return 0
        js.seek(max(0, code.st_size - 512))
        if (not js.read().rstrip().endswith(b'//# sourceMappingURL=' + os.fsencode(name))
                or not src.read(64).startswith(b'{"version":3,')):
            return 0
        src.seek(0)
        encoder = zlib.compressobj(1, zlib.DEFLATED, 31)
        size = 0
        temp = '.hqr-' + uuid.uuid4().hex
        if apply:
            if os.fstatvfs(fd).f_bavail * os.fstatvfs(fd).f_frsize < st.st_size + 64*1024**2:
                raise OSError('Insufficient temporary space')
            tmp = os.open(temp, os.O_CREAT | os.O_EXCL | os.O_RDWR | flags, 0o600, dir_fd=fd)
            stack.callback(os.unlink, temp, dir_fd=fd)
            out = stack.enter_context(os.fdopen(tmp, 'w+b'))
        while chunk := src.read(131072):
            data = encoder.compress(chunk)
            size += len(data)
            if apply:
                out.write(data)
        tail = encoder.flush()
        size += len(tail)
        saved = st.st_blocks * 512 - ((size+4095)//4096)*4096
        if saved <= 0 or not apply:
            return max(0, saved)
        out.write(tail)
        out.flush()
        os.fsync(tmp)
        saved = (st.st_blocks - os.fstat(tmp).st_blocks)*512
        if saved <= 0:
            return 0
        src.seek(0)
        out.seek(0)
        with gzip.GzipFile(fileobj=out, mode='rb') as check:
            while chunk := src.read(131072):
                if chunk != check.read(len(chunk)):
                    raise OSError('Map verification failed')
            if check.read(1):
                raise OSError('Map size mismatch')
        for item,meta in ((name,st),(script,code)):
            if version(os.stat(item, dir_fd=fd, follow_symlinks=False)) != version(meta):
                raise PermissionError()
        if 'HOLD' in os.listdir(fd) or not os.path.samestat(os.fstat(tmp), os.lstat(temp, dir_fd=fd)):
            return 0
        # Publish without overwriting another archive. A crash may leave two copies.
        os.link(temp, target, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
        os.fsync(fd)
        if version(os.lstat(name, dir_fd=fd)) != version(st):
            raise PermissionError()
        os.unlink(name, dir_fd=fd)
        return saved


def guest_bundles(base, mounts):
    # Only the copied Next.js standalone output. Never link the dependency
    # store or a working installation. Restrict comparisons to a package version.
    for rel in ('build-guest', 'build', 'build/guest', 'image', 'image-pretest', 'image-final',
                'image-release', 'release-r1/build-guest', 'attempt-r1/build-guest',
                'qa-final/apps/guest/.next', 'qa-release/apps/guest/.next',
                'source/single/apps/guest/.next', 'repo/single/apps/guest/.next'):
        bundle = base/rel/'standalone'
        if ('server.js' not in names(bundle/'apps/guest', mounts)
                or 'HOLD' in names(bundle, mounts) or 'HOLD' in names(bundle.parent, mounts)):
            continue
        packages = bundle/'node_modules/.pnpm'
        for folder in names(packages, mounts):
            lib = re.fullmatch(r'@img\+(sharp-libvips-linux(?:musl)?-x64)@\d+\.\d+\.\d+', folder)
            modules = packages/folder/'node_modules'
            if lib:
                yield 'duplicates', modules/'@img'/lib[1]/'lib', r'libvips-cpp\.so\.\d+\.\d+\.\d+'
            elif re.fullmatch(r'typescript@\d+\.\d+\.\d+', folder):
                yield 'duplicates', modules/'typescript/lib', r'typescript\.js'


def samples(base):
    # QA renderers contain copies. No paths under config/hotel or the app source.
    for rel in ('receipts/qa', 'receipts/app', 'app', 'ui-legacy/app',
                'qa/qa', 'qa/initial', 'qa/app', 'previous-test/qa'):
        if rel in ('receipts/qa', 'receipts/app', 'app', 'ui-legacy/app'):
            yield 'duplicates', base/rel, PRINT_LIB
        yield 'duplicates', base/rel/'samples', r'TDH-(?:BLUE|RED)-[0-9]{3}\.webp'
        if rel != 'app':
            yield 'duplicates', base/rel/'renderer/assets', ASSET


def native_intermediates(tree, mounts):
    # Android Gradle builds also generate objects inside pnpm's private dependency tree.
    # Never follow the project's node_modules links or touch package binaries.
    modules = tree/'node_modules/.pnpm'
    for entry in names(modules, mounts):
        package = entry.partition('@')[0]
        if package in ('expo-modules-core', 'expo-sqlite', 'react-native-svg') and re.match(
                re.escape(package) + r'@[0-9]', entry):
            generated = modules/entry/'node_modules'/package/'android/build/intermediates'
            yield 'builds', generated, r'.+\.(?:o|so|pcm|o.d)'


def roots(groups, releases, mounts, *, idle=False):
    # A short post-build interval is safe for private web output only after
    # verified publication. Leave generic build and duplicate rules on days.
    web_groups = set(groups).intersection(('builds', 'duplicates'))
    if idle:
        groups = set(groups) - web_groups
    if 'development' in groups:
        yield 'development', TMP/'metro-cache', r'[0-9a-f]{64,96}\.mp'
        yield 'development', TMP/'node-compile-cache', r'[a-f0-9]{8}'
        yield 'development', TMP/'playwright-transform-cache-0', r'[\w.-]+_[a-f0-9]{40}\.(?:js|map|data)'
    for name in sorted(os.listdir(ROOT)):
        if 'testing' in groups and re.fullmatch(r'android-menu-test\.[a-zA-Z0-9]{6}', name):
            if 'HOLD' not in names(ROOT/name, mounts):
                yield from menu_disks(ROOT/name, mounts)
            continue
        if name in PROTECTED or not WORKSPACE.fullmatch(name):
            continue
        base = ROOT/name
        entries = names(base, mounts)
        if not entries or 'HOLD' in entries:
            continue
        # Unverified, recent and protected releases must not enter the generic path.
        if 'release' in entries or {'standard','legacy','origin'} <= set(entries):
            continue
        yield from web_assets(base, groups, entries)
        if not re.fullmatch(r'(?:20[0-9]{6}-[a-z0-9-]+|(?:sku|pilot)[0-9]+|red-menu-review-[a-z0-9-]+)', name):
            continue
        if 'duplicates' in groups:
            yield from guest_bundles(base, mounts)
            yield from samples(base)
            if name == '20261216-windows-pos':
                for folder in sorted(entries):
                    if re.fullmatch(r'rc[1-9][0-9]?|easycheck', folder):
                        yield from samples(base/folder)
        if 'testing' in groups and re.fullmatch(r'(?:20[0-9]{6}-)?pilot[0-9]+', name):
            yield 'testing', base/'avd/Pilot8.avd', r'(?:cache|userdata-qemu|sdcard)\.img(?:\.qcow2)?'
            yield from menu_disks(base, mounts)
        if 'builds' in groups and re.fullmatch(r'20[0-9]{6}-pilot[0-9]+', name):
            yield 'builds', base/'guest/cache1/cache/webpack', r'.+\.pack(?:\.gz|\.old)?'
        for tree in ('single', 'source/single', 'repo/single', 'guest/source/single', 'stage/single',
                     'qa-src', 'guest-src', 'release-src'):
            if 'builds' in groups and tree in ('source/single', 'repo/single'):
                yield from native_intermediates(base/tree, mounts)
            for group, rel, pattern in GENERATED:
                if group in groups:
                    yield group, base/tree/rel, pattern

    for base in releases:
        work = base.parent if base.name == 'release' else base
        for tree in ('source/single', 'repo/single'):
            for group, rel, pattern in GENERATED:
                if group in groups:
                    yield group, work/tree/rel, pattern
        yield from web_assets(work, web_groups, names(work, mounts))
        if 'duplicates' in web_groups:
            for edition in ('print-standard', 'print-legacy'):
                yield 'duplicates', base/edition, PRINT_LIB
        if 'duplicates' in groups:
            yield from guest_bundles(work, mounts)
            yield from samples(base)
            if work != base:
                yield from samples(work)
            for renderer in ('renderer-standard', 'renderer-legacy', 'app/renderer'):
                yield 'duplicates', base/renderer/'assets', ASSET
        if 'testing' in groups:
            for edition in ('standard', 'legacy'):
                extracted = base/('extract-'+edition)
                yield 'testing', extracted, r'HotelQR POS\.exe'
                yield 'testing', extracted/'resources', r'app\.asar'
            for parent in (base, base/'ui-legacy'):
                for name in names(parent, mounts):
                    if re.fullmatch(r'profile-[a-zA-Z0-9]{6}', name):
                        yield 'testing', parent/name/'catalogue-v1', r'[0-9a-f]{64}\.webp'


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


def active_files(ignore_fd=None):
    occupied = set()
    for proc in Path('/proc').glob('[0-9]*'):
        for link in (proc/'cwd', proc/'exe', *(proc/'fd').glob('*')):
            if proc.name == str(os.getpid()) and link.name == str(ignore_fd):
                continue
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
            if name.startswith(('electron', 'makensis', 'osslsigncode', 'qemu-system', 'emulator', 'gradle', 'sdkmanager', 'adb-shell')):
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


def temporary_image(row, cutoff, mounts, active, apply, sdk):
    path = sdk/'system-images/android-35/default'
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
            entries = set(os.listdir(fd))
            if not {'source.properties', 'system.img'} <= entries:
                return
            if 'package.xml' in entries:
                manifest = hold(os.open('package.xml', os.O_RDONLY | os.O_NOFOLLOW | os.O_NOATIME, dir_fd=fd))
                if b'path="system-images;android-35;default;x86_64"' not in os.read(manifest, 65536):
                    return
            else:
                # The temporary Menu emulator extracts the SDK zip directly, without sdkmanager.
                expected = {'Pkg.Desc=Android SDK System Image', 'Pkg.UserSrc=false', 'Pkg.Revision=2',
                            'AndroidVersion.ApiLevel=35', 'SystemImage.Abi=x86_64', 'SystemImage.TagId=default'}
                if (sdk == TMP/'hq-sdk/sdk' or {name for _, name, _ in files} !=
                        {Path(item).name for item in IMAGE_FILES - {'package.xml'}}
                        or not expected <= set(small_text(fd, 'source.properties').splitlines())):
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
    except (FileNotFoundError, ExcludedPath, NotADirectoryError, UnicodeError):
        return
    except OSError:
        row['skipped'] += 1


# This is a read-only systemd bind of just the public update store. Its real
# parent (which also contains provisioning data) remains inaccessible.
PUBLISHED = Path('/run/hotelqr-published')
RELEASE = re.compile(r'rc([1-9]\d{0,4}(?:[.-]\d{1,5})*)')
STAGES = (
    ('standard', 'standard', 'HotelQR-POS-1.0.0-rc.{v}-AllUsers-x64.exe', 'Standard-Windows10-11'),
    ('legacy', 'legacy', 'HotelQR-POS-1.0.0-rc.{v}-legacy-AllUsers-x64.exe', 'Legacy-Update-Windows7-SP1'),
    ('setup', 'setup/bin', 'HotelQR-POS-RC{v}-Legacy-AutoSetup-Windows7-SP1-x64.exe',
     'Legacy-AutoSetup-Windows7-SP1'),
)


def names(path, mounts):
    try:
        fd = directory(path, mounts)
        try:
            return sorted(os.listdir(fd))
        finally:
            os.close(fd)
    except (ExcludedPath, OSError):
        return []


def small_text(fd, name):
    file = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NOATIME | os.O_NONBLOCK, dir_fd=fd)
    try:
        meta = os.fstat(file)
        if (not stat.S_ISREG(meta.st_mode) or meta.st_uid or meta.st_mode & 0o022
                or meta.st_size > 4096):
            raise ExcludedPath()
        return os.read(file, 4097).decode('ascii').strip()
    finally:
        os.close(file)


def verify_origin(store, origin, sha, download, *, cleared=False):
    public = os.stat(sha+'.exe', dir_fd=store, follow_symlinks=False)
    if (not stat.S_ISREG(public.st_mode) or public.st_uid or public.st_mode & 0o022 or not public.st_size
            or small_text(store, sha+'.name') != download):
        raise ExcludedPath()
    if cleared:
        if origin is not None and small_text(origin, sha+'.name') != download:
            raise ExcludedPath()
    elif not os.path.samestat(public, os.stat(sha+'.exe', dir_fd=origin, follow_symlinks=False)):
        raise ExcludedPath()


def early_release(base, v, mounts):
    # These earlier pilots have one exact download proof per artifact instead of a verification log.
    with ExitStack() as stack:
        def hold(fd):
            stack.callback(os.close, fd)
            return fd

        root = hold(directory(base, mounts))
        entries = os.listdir(root)
        if 'HOLD' in entries or 'HOLD' in names(base.parent, mounts):
            raise ExcludedPath()
        log = 'publish.log' if 'publish.log' in entries else 'publishing.log'
        if small_text(root, log).splitlines()[:4] != ['BEGIN','INSERT 0 1','INSERT 0 1','COMMIT']:
            raise ExcludedPath()
        store = hold(os.open(PUBLISHED, FLAGS))
        origin = hold(directory(base/'origin', mounts))
        checks = {}
        for kind, _, _, edition in STAGES:
            proof = small_text(root, kind+'-pass')
            download = f'HotelQR-POS-RC{v}-{edition}-x64.exe'
            match = re.fullmatch(r'PASS https://updates\.ternopildew\.com/downloads/([0-9a-f]{64})/'
                                 + re.escape(download), proof)
            if not match:
                raise ExcludedPath()
            sha = match[1]
            verify_origin(store, origin, sha, download)
            checks[kind] = sha
        done = max(max(meta.st_mtime, meta.st_ctime) for meta in
                   (os.stat(n, dir_fd=root, follow_symlinks=False)
                    for n in (log, 'standard-pass', 'legacy-pass', 'setup-pass')))
        return v, checks, done


def flat_release(work, mounts):
    """Validate committed deployments in both flat and nested POS workspaces."""
    with ExitStack() as stack:
        def hold(fd):
            stack.callback(os.close, fd)
            return fd

        root = hold(directory(work, mounts))
        entries = os.listdir(root)
        if 'HOLD' in entries:
            raise ExcludedPath()
        nested = 'release' in entries
        base = work/'release' if nested else work
        stage = hold(directory(base, mounts))
        if 'HOLD' in os.listdir(stage):
            raise ExcludedPath()
        setup = json.loads(small_text(stage, 'setup-metadata.json'))
        if not isinstance(setup, dict):
            raise ExcludedPath()
        match = re.fullmatch(r'1\.0\.0-rc\.([1-9]\d{0,4}(?:\.\d{1,5})*)-legacy', str(setup.get('version')))
        if not match:
            raise ExcludedPath()
        v = match[1]
        if (not nested or re.match(r'20\d{6}-rc', work.name)) and work.name[9:] not in (
                'rc'+v.replace('.', '-'), 'rc'+v.replace('.', '-')+'-print'):
            raise ExcludedPath()
        if nested:
            logs = hold(directory(work/'rollout', mounts))
            if 'HOLD' in os.listdir(logs):
                raise ExcludedPath()
            matches = set(PUBLICATION_LOGS).intersection(os.listdir(logs))
            if len(matches) != 1:
                raise ExcludedPath()
            log = matches.pop()
            success = 'Published Standard and Legacy pilot updates and verified all three installer URLs. No terminal assignments.'
        else:
            logs = root
            log = 'deploy-retry.log' if 'deploy-retry.log' in entries else 'deploy.log'
            success = small_text(logs, log).rpartition('\n')[2]
            if not (success.startswith('PASS production ') and
                    success.endswith(f' Both RC{v} pilots published. No terminal assignments.')):
                raise ExcludedPath()
        if not small_text(logs, log).endswith('\nCOMMIT\n'+success):
            raise ExcludedPath()
        qa = small_text(stage, 'packaged.log' if nested else 'package-qa.log').splitlines()
        if (not all(any(line.startswith('PASS '+kind+' extracted installer ') for line in qa)
                    for kind in ('standard', 'legacy'))
                or 'All embedded SHA-256 checks passed.' not in small_text(stage, 'setup-verify.log').splitlines()):
            raise ExcludedPath()
        store = hold(os.open(PUBLISHED, FLAGS))
        # Some completed rollouts removed the entire private origin and
        # both setup output directories. Never treat a partial set as empty.
        stripped = nested and 'origin' not in os.listdir(stage)
        origin = None if stripped else hold(directory(base/'origin', mounts))
        # A completed rollout may already have removed all private installer
        # files. Count it for newest-version protection only with full download
        # evidence. Never accept a partially missing set or unexpected alias.
        origin_files = set() if stripped else set(os.listdir(origin))
        if 'HOLD' in origin_files:
            raise ExcludedPath()
        cleared = nested and not any(n.lower().endswith('.exe') for n in origin_files)
        if cleared:
            if stripped:
                setup_dir = hold(directory(base/'setup', mounts))
                if os.listdir(setup_dir):
                    raise ExcludedPath()
            folders = ('standard', 'legacy') if stripped else ('standard', 'legacy', 'setup/bin', 'setup/payload')
            for folder in folders:
                output = hold(directory(base/folder, mounts))
                files = set(os.listdir(output))
                if folder == 'setup/payload':
                    files.discard('net48.exe')
                if 'HOLD' in files or any(n.lower().endswith('.exe') for n in files):
                    raise ExcludedPath()
            proof = small_text(logs, 'download-check.log').splitlines()
            if len(proof) != len(STAGES)*2:
                raise ExcludedPath()
        checks = {}
        for kind, rel, template, edition in STAGES:
            if kind == 'setup':
                sha = str(setup.get('sha256'))
            else:
                folder = hold(directory(base/rel, mounts))
                sha, filename = small_text(folder, 'SHA256SUMS.txt').split()
                if filename != template.format(v=v) or (kind == 'legacy' and sha != setup.get('payload')):
                    raise ExcludedPath()
            if not re.fullmatch('[a-f0-9]{64}', sha):
                raise ExcludedPath()
            download = f'HotelQR-POS-RC{v}-{edition}-x64.exe'
            if cleared and not any(proof[i:i+2] == [
                    f'200 {download} https://updates.ternopildew.com/downloads/{sha}.exe',
                    f'SHA-256 verified {download}'] for i in range(0, len(proof), 2)):
                raise ExcludedPath()
            verify_origin(store, origin, sha, download, cleared=cleared)
            checks[kind] = sha
        if cleared and not stripped and origin_files != {sha+'.name' for sha in checks.values()}:
            raise ExcludedPath()
        done = os.stat(log, dir_fd=logs, follow_symlinks=False)
        return base, (v, checks, max(done.st_mtime, done.st_ctime)), stripped


def verified_releases(mounts, staging=None, *, web_only=None):
    # Only completed production releases. Pin the newest two distinct versions
    # across dated workspaces, even when a newer build is only partly published.
    found = {}
    stripped_web = {}
    public_ready = PUBLISHED != Path('/run/hotelqr-published') or (
        str(PUBLISHED) in mounts and os.statvfs(PUBLISHED).f_flag & os.ST_RDONLY)
    for day in sorted(os.listdir(ROOT)):
        if (public_ready and day not in PROTECTED
                and WORKSPACE.fullmatch(day)
                and ('release' in names(ROOT/day, mounts) or re.fullmatch(r'20\d{6}-rc[0-9-]+(?:-print)?', day))):
            try:
                base, data, stripped = flat_release(ROOT/day, mounts)
                # Stripped historical contexts may compact private web assets only.
                # Never use them to displace either protected packaging workspace.
                if stripped:
                    stripped_web[base] = data
                else:
                    found[base] = data
            except (OSError, ExcludedPath, ValueError, RecursionError):
                # Surface publication format drift in the QR Admin skipped count.
                work = ROOT/day
                entries = names(work, mounts)
                nested = 'release' in entries
                outputs = names(work/'release', mounts) if nested else entries
                logged = (set(PUBLICATION_LOGS).intersection(names(work/'rollout', mounts)) if nested else
                          'deploy.log' in entries or 'deploy-retry.log' in entries)
                if (staging is not None and logged and 'HOLD' not in entries and 'HOLD' not in outputs
                        and {'standard', 'legacy', 'origin'} <= set(outputs)):
                    staging['skipped'] += 1
                    print(f'Unverified POS staging workspace retained: {day}', file=sys.stderr)
        if not re.fullmatch(r'20\d{6}-pos\d+', day) or 'HOLD' in names(ROOT/day, mounts):
            continue
        if public_ready and day == '20261221-pos38' and 'HOLD' not in names(ROOT/day/'next', mounts):
            for name, v in (('final','41'), ('rc42','42'), ('rc43','43'), ('rc44','44'), ('rc45/final','45'),
                            ('rc46','46'), ('rc47','47'), ('rc48','48'), ('quick-pay','48.4')):
                base = ROOT/day/'next'/name
                try:
                    found[base] = early_release(base, v, mounts)
                except (OSError, ExcludedPath, UnicodeError):
                    continue
        for parent in (ROOT/day, ROOT/day/'next'):
            children = names(parent, mounts)
            if 'HOLD' in children:
                continue
            for name in children:
                match = RELEASE.fullmatch(name)
                if not match:
                    continue
                base = parent/name
                v = match[1].replace('-', '.')
                try:
                    fd = directory(base, mounts)
                    try:
                        entries = os.listdir(fd)
                        announcement = 'publish.log' if 'publish.log' in entries else 'publishing.log'
                        proof = next(n for n in ('verify-prod.log', 'published-check', 'verify-final.log') if n in entries)
                        if 'HOLD' in entries or not small_text(fd, announcement).endswith('\nCOMMIT'):
                            continue
                        lines = small_text(fd, proof).splitlines()
                        checks = {}
                        for suffix in ('', '-legacy'):
                            prefix = 'PASS 1.0.0-rc.' + v + suffix + ' pilot '
                            checks[suffix] = next(line[len(prefix):] for line in lines
                                                  if line.startswith(prefix) and
                                                  re.fullmatch('[a-f0-9]{12}', line[len(prefix):]))
                        done = max(max(meta.st_mtime, meta.st_ctime) for meta in
                                   (os.stat(n, dir_fd=fd, follow_symlinks=False) for n in (proof, announcement)))
                        found[base] = (v, checks, done)
                    finally:
                        os.close(fd)
                except (OSError, ExcludedPath, UnicodeError, StopIteration):
                    continue
    versions = sorted({r[0] for r in found.values()}, key=lambda v: tuple(map(int, v.split('.'))))
    pinned = versions[-2:]
    if web_only is not None and len(pinned) == 2:
        floor = tuple(map(int, pinned[0].split('.')))
        for path, data in stripped_web.items():
            if tuple(map(int, data[0].split('.'))) < floor:
                web_only[path.parent] = data[2]
    return {path: data for path, data in found.items() if data[0] not in pinned}


def draft_outputs(base, v, published, done, store, budget, row, mounts, active, apply):
    """Discard superseded QA output only next to a verified, unpinned release.

    Packaging moves the first attempt to draft/ before rebuilding. Its
    checksums differ from the final installers, so these must never enter
    the normal published-copy matcher or share links with the public store.
    """
    draft = base.parent/'draft'
    with ExitStack() as stack:
        def folder(path):
            fd = directory(path, mounts)
            stack.callback(os.close, fd)
            meta = os.fstat(fd)
            if 'HOLD' in os.listdir(fd) or (meta.st_dev, meta.st_ino) in active:
                raise ExcludedPath()
            return fd

        root = folder(draft)
        origin = folder(draft/'origin')
        folder(draft/'setup')
        payload = folder(draft/'setup/payload')
        output = folder(draft/'setup/bin')
        if (set(PUBLICATION_LOGS).intersection(os.listdir(root)) or
                any(n.lower().endswith('.exe') for n in os.listdir(output))):
            raise ExcludedPath()
        # Some historic cleanups already cleared both installers and the
        # metadata. A directory with no output is not a skipped candidate.
        if ('Legacy.exe' not in os.listdir(payload) and
                not any(template.format(v=v) in names(draft/rel, mounts)
                        for kind, rel, template, _ in STAGES if kind != 'setup')):
            return budget
        metadata = json.loads(small_text(root, 'setup-metadata.json'))
        if not isinstance(metadata, dict) or metadata.get('version') != '1.0.0-rc.'+v+'-legacy':
            raise ExcludedPath()
        # The three unlinked origin name files are the abandonment evidence.
        # No original payload may remain in the public store, even as a sidecar.
        expected_names = set()
        candidates = []
        public = set(os.listdir(store))
        for kind, rel, template, edition in STAGES:
            parent = output if kind == 'setup' else folder(draft/rel)
            filename = template.format(v=v)
            manifest = filename+'.sha256' if kind == 'setup' else 'SHA256SUMS.txt'
            sha, name = small_text(parent, manifest).split()
            download = f'HotelQR-POS-RC{v}-{edition}-x64.exe'
            if (name != filename or not re.fullmatch('[0-9a-f]{64}', sha) or sha in published.values()
                    or {sha+'.exe', sha+'.name'}.intersection(public)
                    or small_text(origin, sha+'.name') != download
                    or (kind == 'legacy' and metadata.get('payload') != sha)
                    or (kind == 'setup' and metadata.get('sha256') != sha)):
                raise ExcludedPath()
            expected_names.add(sha+'.name')
            if kind != 'setup' and filename in os.listdir(parent):
                links = [(parent, filename, draft/rel/filename)]
                if kind == 'legacy':
                    links.append((payload, 'Legacy.exe', draft/'setup/payload/Legacy.exe'))
                candidates.append((links, sha))
        if set(os.listdir(origin)) != expected_names or len(expected_names) != 3:
            raise ExcludedPath()
        if len(candidates) != 2:
            raise ExcludedPath()
        # The published replacements must themselves be intact. This runs
        # only for complete abandoned drafts, never for normal releases.
        flags = os.O_NOFOLLOW | os.O_NOATIME | os.O_NONBLOCK
        for sha in published.values():
            with os.fdopen(os.open(sha+'.exe', flags, dir_fd=store), 'rb') as binary:
                st = os.fstat(binary.fileno())
                if not stat.S_ISREG(st.st_mode) or not 0 < st.st_size <= 1024**3:
                    raise ExcludedPath()
                if st.st_size > budget:
                    row['skipped'] += 1
                    return budget
                budget -= st.st_size
                if hashlib.file_digest(binary, 'sha256').hexdigest() != sha:
                    raise ExcludedPath()
        # Validate the whole remaining set before unlinking anything.
        plan = []
        for links, sha in candidates:
            first = None
            for fd, name, path in links:
                st = os.lstat(name, dir_fd=fd)
                if (not stat.S_ISREG(st.st_mode) or st.st_uid or st.st_gid or st.st_mode & 0o7022
                        or st.st_nlink != len(links) or str(path) in mounts
                        or st.st_dev != os.fstat(fd).st_dev or (st.st_dev, st.st_ino) in active
                        or not 0 < st.st_size <= 1024**3
                        or max(st.st_mtime, st.st_ctime, st.st_atime) >= done
                        or (first is not None and version(first) != version(st))):
                    raise ExcludedPath()
                first = st
            if first.st_size > budget:
                row['skipped'] += 1
                return budget
            budget -= first.st_size
            fd, name, _ = links[0]
            with os.fdopen(os.open(name, flags, dir_fd=fd), 'rb') as src:
                if (version(os.fstat(src.fileno())) != version(first) or os.listxattr(src.fileno())
                        or hashlib.file_digest(src, 'sha256').hexdigest() != sha):
                    raise ExcludedPath()
            plan.append((links, first))
        if apply:
            occupied = active_files()
            if building() or any((st.st_dev, st.st_ino) in occupied for _, st in plan):
                raise ExcludedPath()
            for links, st in plan:
                for fd, name, path in links:
                    if (version(os.lstat(name, dir_fd=fd)) != version(st)
                            or any(os.path.lexists(p/'HOLD') for p in path.parents if p.is_relative_to(ROOT))):
                        raise ExcludedPath()
        for links, st in plan:
            if apply:
                for left, (fd, name, _) in enumerate(reversed(links)):
                    current = os.lstat(name, dir_fd=fd)
                    if (not os.path.samestat(current, st) or current.st_nlink != len(links)-left
                            or current.st_mtime_ns != st.st_mtime_ns or current.st_size != st.st_size):
                        raise ExcludedPath()
                    os.unlink(name, dir_fd=fd)
            row['files'] += len(links)
            row['bytes'] += st.st_blocks*512
        return budget


def installer_copies(releases, row, cutoff, mounts, active, apply, *, builds=None):
    # Bound hashing on a busy server. The next run continues with remaining files.
    budget = 3 * 1024**3
    draft_budget = budget // 2
    try:
        if PUBLISHED == Path('/run/hotelqr-published') and not (
                str(PUBLISHED) in mounts and os.statvfs(PUBLISHED).f_flag & os.ST_RDONLY):
            row['skipped'] += 1
            return
        store = os.open(PUBLISHED, FLAGS)
    except OSError:
        row['skipped'] += 1
        return
    try:
        for base, (v, checks, done) in releases.items():
            if done >= cutoff:
                continue
            if builds is not None and base.name == 'release' and 'draft' in names(base.parent, mounts):
                # Reserve at least half the I/O allowance for ordinary copies.
                allowance = min(budget, draft_budget)
                try:
                    unused = draft_outputs(base, v, checks, done, store, allowance, builds, mounts, active, apply)
                except (OSError, ExcludedPath, ValueError, RecursionError):
                    unused = 0
                    builds['skipped'] += 1
                draft_budget -= allowance - unused
                budget -= allowance - unused
            for kind, rel, template, edition in STAGES:
                try:
                    with ExitStack() as stack:
                        def hold(fd):
                            stack.callback(os.close, fd)
                            return fd

                        try:
                            parent = hold(directory(base/rel, mounts))
                        except FileNotFoundError:
                            continue
                        name = template.format(v=v)
                        path = base/rel/name
                        try:
                            st = os.stat(name, dir_fd=parent, follow_symlinks=False)
                        except FileNotFoundError:
                            continue
                        if (not stat.S_ISREG(st.st_mode) or st.st_uid or st.st_mode & 0o7022
                                or (st.st_nlink != 1 and not (kind == "legacy" and st.st_nlink == 2))
                                or (st.st_dev, st.st_ino) in active
                                or str(path) in mounts or st.st_dev != os.fstat(parent).st_dev
                                or not 0 < st.st_size <= 1024**3
                                or max(st.st_atime, st.st_ctime, st.st_mtime) >= cutoff):
                            continue
                        if st.st_size > budget:
                            row['skipped'] += 1
                            continue
                        root = hold(directory(base, mounts))
                        download = f'HotelQR-POS-RC{v}-{edition}-x64.exe'
                        payload = None
                        if st.st_nlink == 2:
                            payload = hold(directory(base/'setup/payload', mounts))
                            if (str(base/'setup/payload/Legacy.exe') in mounts or
                                    version(os.stat('Legacy.exe', dir_fd=payload, follow_symlinks=False)) != version(st)):
                                raise ExcludedPath()
                        if kind in checks:
                            sha = checks[kind]
                        else:
                            proof = small_text(root, kind+'-pass')
                            prefix = 'PASS https://updates.ternopildew.com/downloads/'
                            sha = proof[len(prefix):len(prefix)+64]
                            if (not re.fullmatch('[a-f0-9]{64}', sha)
                                    or proof != prefix + sha + '/' + download
                                    or (kind != 'setup' and not sha.startswith(checks['-legacy' if kind == 'legacy' else '']))):
                                raise ExcludedPath()
                        if small_text(store, sha+'.name') != download:
                            raise ExcludedPath()
                        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NOATIME | os.O_NONBLOCK
                        original = hold(os.open(sha+'.exe', flags, dir_fd=store))
                        stage = hold(os.open(name, flags, dir_fd=parent))
                        src = os.fstat(original)
                        if (not stat.S_ISREG(src.st_mode) or src.st_uid or src.st_mode & 0o022
                                or src.st_size != st.st_size or os.path.samestat(src, st)
                                or version(os.fstat(stage)) != version(st)):
                            raise ExcludedPath()
                        budget -= st.st_size
                        digest = hashlib.sha256()
                        while chunk := os.read(original, 1024*1024):
                            if chunk != os.read(stage, len(chunk)):
                                raise ExcludedPath()
                            digest.update(chunk)
                        if (digest.hexdigest() != sha
                                or version(os.stat(sha+'.exe', dir_fd=store, follow_symlinks=False)) != version(src)
                                or version(os.stat(name, dir_fd=parent, follow_symlinks=False)) != version(st)
                                or 'HOLD' in os.listdir(root)):
                            raise ExcludedPath()
                        if apply:
                            if building() or (st.st_dev, st.st_ino) in active_files(stage):
                                raise ExcludedPath()
                            if payload is not None:
                                if version(os.stat('Legacy.exe', dir_fd=payload, follow_symlinks=False)) != version(st):
                                    raise ExcludedPath()
                                os.unlink('Legacy.exe', dir_fd=payload)
                            current = os.stat(name, dir_fd=parent, follow_symlinks=False)
                            if current.st_nlink != 1 or not os.path.samestat(current, st):
                                raise ExcludedPath()
                            os.unlink(name, dir_fd=parent)
                        row['files'] += 1 + int(payload is not None)
                        row['bytes'] += st.st_blocks*512
                except (OSError, ExcludedPath, UnicodeError):
                    row['skipped'] += 1
    finally:
        os.close(store)


def scan(days, groups, apply, idleMinutes=None):
    if (type(days) is not int or not 1 <= days <= 180 or type(apply) is not bool
            or type(groups) is not list or len(groups) > len(NAMES) or len(set(groups)) != len(groups) or not set(groups) <= NAMES.keys()):
        raise ValueError('Invalid cleanup request')
    if idleMinutes is not None and (type(idleMinutes) is not int or not 30 <= idleMinutes <= 1440):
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
    # The two flat Vite rules inspect the same directory. Bound distinct
    # entries, not the number of enabled rules matching a directory.
    visited = set()
    budget = 100000
    asset_budget = ASSET_SCAN_LIMIT
    map_budget = MAP_INPUT_LIMIT
    def visit(path, fd, level):
        nonlocal budget, asset_budget, map_budget
        parent = os.fstat(fd)
        if (parent.st_dev, parent.st_ino) in active:
            return
        entries = os.listdir(fd)
        if 'HOLD' in entries:
            return
        if group == 'testing' and path.suffix == '.avd':
            # A newer overlay can still depend on an older base disk.
            for item in entries:
                meta = os.stat(item, dir_fd=fd, follow_symlinks=False)
                if ((meta.st_dev, meta.st_ino) in active or stat.S_ISLNK(meta.st_mode)
                        or max(meta.st_ctime, meta.st_mtime, meta.st_atime if '.img' in item else 0) >= cutoff):
                    return
        key = parent.st_dev, parent.st_ino
        if key not in visited:
            if pattern is MAP or group == 'duplicates':
                # A large flat build history must not starve the cache scans.
                if len(entries) > asset_budget:
                    row['skipped'] += 1
                    return
                asset_budget -= len(entries)
            else:
                budget -= len(entries)
                if budget < 0:
                    raise RuntimeError('Scan budget exceeded')
            visited.add(key)
        for name in entries:
            if (pattern is MAP or group in ('duplicates', 'testing')) and not re.fullmatch(pattern, name):
                continue
            try:
                st = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if (st.st_dev != parent.st_dev or st.st_uid or st.st_mode & 0o022
                        or (st.st_dev, st.st_ino) in active or str(path/name) in mounts):
                    continue
                if stat.S_ISDIR(st.st_mode) and level and pattern is not MAP and group not in ('duplicates','testing'):
                    child = os.open(name, FLAGS, dir_fd=fd)
                    try:
                        visit(path/name, child, level-1)
                    finally:
                        os.close(child)
                if (not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_mode & 0o7111
                        or not re.fullmatch(pattern, name) or not 0 < st.st_size <= limit
                        or max(st.st_mtime, st.st_atime, st.st_ctime) >= cutoff):
                    continue
                if pattern is MAP:
                    if st.st_size > map_budget:
                        row['skipped'] += 1
                        continue
                    try:
                        saved = pack_map(path, fd, name, st, cutoff, active, mounts, apply)
                    except (EOFError, zlib.error):
                        row['skipped'] += 1
                        continue
                    if saved:
                        map_budget -= st.st_size
                        row['files'] += 1
                        row['bytes'] += saved
                    continue
                if group == 'duplicates':
                    if 'builds' in groups and MAP.fullmatch(name) and st.st_size >= 65536:
                        continue
                    if st.st_size < 4096:
                        continue
                    package = path.relative_to(ROOT).parts
                    scope = (package[package.index('.pnpm')+1] if '.pnpm' in package
                             else 'print' if pattern is PRINT_LIB else 'samples' if path.name == 'samples' else 'assets')
                    key = (scope, name, st.st_size, st.st_mode, st.st_gid)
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
            temporary_image(rows['testing'], cutoff, mounts, active, apply, TMP/'hq-sdk/sdk')
            for name in sorted(os.listdir(ROOT)):
                if re.fullmatch(r'android-menu-test\.[a-zA-Z0-9]{6}', name):
                    work = ROOT/name
                    if 'HOLD' not in names(work, mounts):
                        temporary_image(rows['testing'], cutoff, mounts, active, apply, work/'sdk')
        web_only = {}
        releases = verified_releases(mounts, rows.get("staging"), web_only=web_only)
        if 'staging' in groups:
            installer_copies(releases, rows['staging'], cutoff, mounts, active, apply, builds=rows.get('builds'))

        def candidates():
            for work, done in web_only.items():
                if done < cutoff:
                    yield from web_assets(work, groups, names(work, mounts))
            mature = [base for base, (_, _, done) in releases.items() if done < cutoff]
            yield from roots(groups, mature, mounts, idle=idleMinutes is not None)

        for group, path, pattern in candidates():
            limit = (8*1024**3 if group == 'testing' else
                     512*1024**2 if path.name in ('webpack', 'intermediates') else LIMIT)
            row = rows[group]
            try:
                fd = directory(path, mounts)
                try:
                    if (path.name in ('assets', 'samples') or pattern is PRINT_LIB) and path.is_relative_to(ROOT):
                        if any(os.path.lexists(p/'HOLD') for p in path.parents if p.is_relative_to(ROOT)):
                            continue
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
