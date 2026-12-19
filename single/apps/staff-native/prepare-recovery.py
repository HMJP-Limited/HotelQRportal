"""Prepare a forward version of approved source in a disposable, offline build directory."""
from pathlib import Path
import argparse
import re
import subprocess

def versions(root):
    config = (root / "app.config.js").read_text()
    version, = re.findall(r"^  version: '(\d+\.\d+\.\d+)',", config, re.M)
    code, = re.findall(r'^    versionCode: (\d+),', config, re.M)
    return version, int(code)

def semver(value):
    if not re.fullmatch(r'(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)', value):
        raise ValueError("Supply a release version in major.minor.patch form")
    return tuple(map(int, value.split(".")))

def prepare(root, version, code):
    current = Path(__file__).resolve().parent
    if root == current or (root / 'android').exists():
        raise ValueError("Use a separate source archive before prebuild")
    old, build = versions(root)
    for v, b in [versions(current), (old, build)]:
        if semver(version) <= semver(v) or not b < code <= 2100000000:
            raise ValueError("Both version and Android build must advance")
    files = {
        'app.config.js': [(f"version: '{old}'", f"version: '{version}'"),
                          (f'versionCode: {build},', f'versionCode: {code},')],
        'src/updates.ts': [(f"appVersion = '{old}'", f"appVersion = '{version}'")],
        'build-managed-android.sh': [(f"versionCode='{build}'", f"versionCode='{code}'"),
                                     (f"versionName='{old}'", f"versionName='{version}'")],
    }
    replacements = {}
    for name, changes in files.items():
        path = root / name
        if path.resolve() != path:
            raise ValueError("Refusing linked source")
        content = path.read_text()
        for before, after in changes:
            if content.count(before) != 1:
                raise ValueError(f"Check version reference in {name}")
            content = content.replace(before, after)
        replacements[path] = content.replace(f'Staff-{old}.apk', f'Staff-{version}.apk')
    for path, content in replacements.items():
        path.write_text(content)
    subprocess.run(['bash', '-n', 'build-managed-android.sh'], cwd=root, check=True)
    print(f"Prepared {old} build {build} as {version} build {code}. Run the managed build and upgrade tests.")

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archived_native_directory', type=Path)
    parser.add_argument('version')
    parser.add_argument('code', type=int)
    args = parser.parse_args()
    prepare(args.archived_native_directory.resolve(), args.version, args.code)
