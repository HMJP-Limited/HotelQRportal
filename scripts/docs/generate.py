#!/usr/bin/env python3
"""Generate bounded README inventories without inferring production readiness."""
import argparse
import collections
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[2]
IDS = set('''G-01 G-02 G-03 G-04 G-05 G-06 G-10 G-11 G-12 G-13 G-14 G-15 G-16 G-17 G-18 G-19 G-20 G-21 G-22 G-23 G-24 G-25 G-26 G-30 G-31 G-32 G-33 G-34 G-35 G-36 G-40 G-41 G-42 G-48 G-43 G-44 G-45 G-46 G-47 G-50 G-51 G-52 G-53 K-01 K-02 K-03 K-04 K-05 K-06 K-07 K-08 K-09 K-10 K-11 K-12 K-13 K-14 R-01 R-02 R-03 R-04 R-05 R-06 R-07 R-08 M-01 M-02 M-03 M-04 M-05 M-06 M-07 M-08 M-09 M-10 M-11 M-12 M-13 A-01 A-02 A-03 A-04 A-05 A-06 A-07 A-08 A-09 A-10 A-18 A-19 A-11 A-12 A-13 A-17 A-14 A-15 A-16 A-20 A-21 A-22 A-23 A-24 N-01 N-02 N-03 N-04 N-05 N-06 N-07 N-08 N-09 N-10 N-11 N-12'''.split())
# Reviewed exceptions apply to the WHOLE advertised feature, not only an implemented subset.
EXCEPTIONS = {
 'G-06': ('Not implemented', 'Session preferences exist; no explicit optional remember-me control was found.'),
 'G-12': ('Partial', 'Dietary filtering/cards exist; category navigation, text search and quick-scroll remain incomplete.'),
 'G-16': ('External verification', 'SSR/performance CI exist; real-device 4G acceptance is not proven by screenshots.'),
 'G-19': ('Partial', 'Curated cross-sell links exist, not a dedicated wine/cocktail pairing engine.'),
 'G-30': ('Partial', 'Local ledger/room-stay verification exist; certified named PMS adapters remain outstanding.'),
 'G-31': ('Partial', 'Paystack/Flutterwave flows exist; each advertised wallet/USSD/bank scheme needs provider acceptance.'),
 'G-32': ('Partial', 'After-delivery tipping exists; external notification delivery still needs acceptance.'),
 'G-34': ('Partial', 'Multiple card shares exist; multiple PMS folios are not complete.'),
 'G-35': ('Partial', 'Buyer details/clearance gates exist; live provider/schema acceptance remains.'),
 'G-36': ('Partial', 'On-screen/PDF receipts exist; FIRS certification, email delivery and thermal output remain incomplete.'),
 'G-42': ('External verification', 'Notification/consent code exists; live Termii/Web Push delivery remains unverified.'),
 'G-43': ('External verification', 'Push subscription/dispatch exists; real-device delivery acceptance remains.'),
 'G-53': ('Partial', 'Service requests exist; no appointment inventory/booking/settlement engine.'),
 'K-06': ('Partial', 'Normal progression exists; a complete park/recall lifecycle was not found.'),
 'K-12': ('Not implemented', 'Thermal/ESC-POS/CloudPRNT adapter, retries and physical fallback remain open.'),
 'R-03': ('External verification', 'Dispatch trigger exists; live SMS/push needs provider evidence.'),
 'R-05': ('Partial', 'Section/floor grouping and ranked stops exist; not traffic-aware route optimisation.'),
 'R-07': ('External verification', 'Private S3 upload controls exist; storage/device acceptance remains.'),
 'A-04': ('Partial', 'Translation editing exists; complete human review of every language remains.'),
 'A-08': ('Partial', 'Accounts, OIDC and SCIM exist; complete invitation/SAML lifecycle is not established.'),
 'A-09': ('Partial', 'Local ledger exists; property-level vendor configuration/certified PMS adapters remain.'),
 'A-10': ('Partial', 'Environment Paystack/Flutterwave exists; property key administration and Stripe/Adyen parity are absent.'),
 'A-11': ('Not implemented', 'KDS browser exists; printer hardware configuration/integration does not.'),
 'A-18': ('Partial', 'Adapters/environment configuration exist; property vault and disabled-state administration remain gaps.'),
 'A-19': ('Partial', 'Reconciliation/retry exist; certification and complete provider dashboard need closure.'),
 'A-17': ('Partial', 'Consent/DSAR/erasure exist; property and record-class retention remain incomplete.'),
 'N-06': ('Partial', 'Selected axe checks exist; keyboard/assistive-technology/device acceptance remain.'),
 'N-07': ('Partial', 'Privacy workflows exist; retention gaps and operational/legal review prevent a compliance claim.'),
 'N-08': ('External verification', 'Hosted payments avoid card handling; PCI assessment is an external gate.'),
 'N-09': ('Partial', 'OTel configuration exists; cross-boundary correlation/live alerts remain incomplete.'),
 'N-10': ('Partial', 'External database/cache and Socket.IO adapter exist; scaling/availability need measured evidence.'),
 'N-11': ('External verification', 'Backup/WAL scripts exist; restore drills and measured RPO/RTO remain external.'),
 'N-12': ('Partial', 'SaaS configuration/preflight and scope guards exist; strict ORM middleware/RLS and operator acceptance remain.'),
}
LABELS = {'G': 'Guest experience', 'K': 'Kitchen display', 'R': 'Runner operations', 'M': 'Management', 'A': 'Administration', 'N': 'Platform and non-functional scope'}
PATHS = {
 'K': ['single/apps/staff/src/routes/kds.tsx', 'single/apps/api/src/staff'],
 'R': ['single/apps/staff/src/routes/runner.tsx', 'single/apps/api/src/staff'],
 'M': ['single/apps/staff/src/routes/manager.tsx', 'single/apps/staff/src/routes/catalog.tsx', 'single/apps/api/src/manager'],
 'A': ['single/apps/staff/src/routes/catalog.tsx', 'single/apps/api/src/admin'],
 'N': ['single/apps/api/src', 'single/config', '.github/workflows/ci.yml'],
}
FEATURE_PATHS = {
 'M-11': ['single/packages/operations-mobile/src/index.tsx', 'single/apps/api/src/auth/mobile-auth.controller.spec.ts'],
 'M-12': ['single/apps/waiter-mobile/App.tsx', 'single/packages/operations-mobile/src/index.tsx', 'single/apps/api/src/staff'],
 'M-13': ['single/apps/kitchen-mobile/App.tsx', 'single/apps/bar-mobile/App.tsx', 'single/packages/operations-mobile/src/index.tsx', 'single/apps/api/src/staff'],
 'A-20': ['single/apps/api/src/restaurant/menu-category.service.ts', 'single/apps/staff/src/routes/catalog.tsx'],
 'A-21': ['single/apps/api/src/restaurant/table-operations.service.ts', 'single/apps/api/src/restaurant/restaurant-operations.integration.spec.ts'],
 'A-22': ['single/apps/api/src/finance/finance.service.ts', 'single/apps/staff/src/routes/finance.tsx'],
 'A-23': ['single/apps/api/src/finance/finance.service.ts', 'single/apps/api/src/restaurant/restaurant-operations.integration.spec.ts'],
 'A-24': ['single/apps/api/src/finance/finance.service.ts', 'single/apps/staff/src/routes/finance.tsx'],
}

def rows(path, pattern):
    result = []
    for line in (ROOT / path).read_text().splitlines():
        cells = [x.strip() for x in re.split(r'(?<!\\)\|', line)[1:-1]]
        if cells and re.fullmatch(pattern, cells[0]): result.append(cells)
    if len({r[0] for r in result}) != len(result): raise ValueError(f'Duplicate IDs: {path}')
    return result

def evidence_paths(identifier):
    if identifier in FEATURE_PATHS: return FEATURE_PATHS[identifier]
    group, number = identifier.split('-')
    if group != 'G': return PATHS[group]
    n = int(number)
    module = 'session' if n < 10 else 'menu' if n < 20 else 'cart' if n < 30 else 'payment' if n < 40 else 'order' if n < 50 else 'service'
    return [f'single/apps/api/src/{module}', 'single/apps/guest/src/app']

def links(paths):
    for path in paths:
        if not (ROOT / path).exists(): raise ValueError(f'Missing evidence: {path}')
    return '<br>'.join(f'[`{p}`]({p})' for p in paths)

def block(text, name, body):
    pattern = rf'<!-- BEGIN {name} -->.*?<!-- END {name} -->'
    if len(re.findall(pattern, text, flags=re.S)) != 1: raise ValueError(f'Expected one {name} block')
    return re.sub(pattern, lambda _: f'<!-- BEGIN {name} -->\n\n{body.strip()}\n\n<!-- END {name} -->', text, flags=re.S)

def build():
    catalogue = rows('docs-single/03-features.md', r'[GKRMAN]-\d{2}')
    if {r[0] for r in catalogue} != IDS: raise ValueError('Explicitly review new/removed product IDs')
    features = []
    for identifier, title, phase, priority, *_ in catalogue:
        status, note = EXCEPTIONS.get(identifier, ('Implemented in source', 'Code exists; see SRS/test evidence. Not production acceptance.'))
        paths = evidence_paths(identifier)
        links(paths)
        features.append(dict(id=identifier, feature=title, phase=phase, priority=priority, status=status, note=note, paths=paths))
    product = []
    for group, label in LABELS.items():
        product += [f'<details>\n<summary>{label}</summary>\n', '| ID | Feature | Phase / priority | Progress | Evidence / remaining work |', '|---|---|---|---|---|']
        for f in features:
            if f['id'].startswith(group + '-'):
                product.append(f"| {f['id']} | {f['feature']} | {f['phase']} / {f['priority']} | **{f['status']}** | {f['note']}<br>{links(f['paths'])} |")
        product += ['\n</details>\n']
    register = json.loads((ROOT / 'docs-evidence/srs-evidence.json').read_text())
    requirements = rows(register['srs'], r'(?:FR|NFR)-[A-Z0-9]+-\d{3}')
    evidence = {}
    for record in register['evidence']:
        links(record['paths'])
        for identifier in record['requirements']:
            if identifier in evidence: raise ValueError(f'Duplicate SRS evidence: {identifier}')
            evidence[identifier] = record
    if set(evidence) != {r[0] for r in requirements}: raise ValueError('SRS/register IDs must match exactly')
    counts = collections.Counter(r['status'] for r in evidence.values())
    meanings = {
      'verified_local': 'Historical local test/configuration evidence, not current CI or production approval.',
      'implementation_gap': 'Missing or partial implementation.',
      'pending_external': 'Provider, deployment, operator or independent acceptance still required.',
      'not_applicable': 'Excluded in the selected scope; not completed functionality.',
    }
    count_table = '| SRS status | Requirements | Meaning |\n|---|---:|---|\n'
    for status, meaning in meanings.items(): count_table += f'| `{status}` | {counts[status]} | {meaning} |\n'
    count_table += f'\n**{len(requirements)} requirements; register assessed {register["assessedAt"]}.** The {len(features)} product features are a separate catalogue. Neither is a production-readiness percentage.\n'
    srs = ['<details>\n<summary>All SRS requirements, priority, progress and evidence</summary>\n', '| ID | Requirement | Priority | Evidence status | Evidence / qualification |', '|---|---|---|---|---|']
    for identifier, title, *rest in requirements:
        record = evidence[identifier]
        priority = rest[0] if rest and re.fullmatch(r'P[012]', rest[0]) else 'required'
        srs.append(f"| {identifier} | {title} | {priority} | `{record['status']}` | {record['note']}<br>{links(record['paths'])} |")
    srs.append('\n</details>')
    capture = json.loads((ROOT / 'docs-evidence/screenshot-manifest.json').read_text())
    gallery = [f"Source `{capture['sourceRevision']}`. [Capture run]({capture['runUrl']}) · [Checksummed manifest](docs-evidence/screenshot-manifest.json). {capture['fixture']}.\n"]
    for image in capture['images']:
        path = ROOT / 'docs/images/screenshots' / image['file']
        if hashlib.sha256(path.read_bytes()).hexdigest() != image['sha256']: raise ValueError(f'Invalid image checksum: {path}')
    by_name = {image['file']: image for image in capture['images']}
    for name in ['guest-menu-mobile.png', 'staff-kds.png', 'mobile-rewards-web-preview.png']:
        if name in by_name:
            gallery += [f"### {by_name[name]['title']}\n", f'![{by_name[name]["title"]}](docs/images/screenshots/{name})\n']
    gallery += ['<details>\n<summary>Complete screenshot gallery — all captured screens</summary>\n']
    for image in capture['images']:
        gallery += [f"#### {image['title']}\n\nEvidence: {image['kind']}; route `{image['route']}`.\n", f"![{image['title']}](docs/images/screenshots/{image['file']})\n"]
    gallery += ['</details>']
    readme = (ROOT / 'README.md').read_text()
    for key, body in [('FEATURES', '\n'.join(product)), ('SRS_COUNTS', count_table), ('SRS', '\n'.join(srs)), ('GALLERY', '\n'.join(gallery))]: readme = block(readme, key, body)
    api_rows = []
    for path in sorted((ROOT / 'single/apps/api/src').rglob('*.controller.ts')):
        text = path.read_text()
        for found in re.finditer(r'@(Get|Post|Put|Patch|Delete)\(\s*(?:[\'\"]([^\'\"]*)[\'\"])?\s*\)', text):
            controllers = list(re.finditer(r'@Controller\(\s*(?:[\'\"]([^\'\"]*)[\'\"])?\s*\)', text[:found.start()]))
            if controllers:
                route = '/' + '/'.join(part.strip('/') for part in [controllers[-1].group(1) or '', found.group(2) or ''] if part)
                api_rows.append((found.group(1).upper(), route, str(path.relative_to(ROOT))))
    api = '# API route inventory\n\nGenerated from controller decorators, not an authorization guarantee. Inspect guards, resource scope and shared schemas. Live contract: `/openapi.json`; there is no Swagger UI. `:id` denotes a parameter.\n\n| Method | Route | Controller |\n|---|---|---|\n'
    api += '\n'.join(f'| `{method}` | `{route}` | [`{path}`](../{path}) |' for method, route, path in api_rows) + '\n'
    return {'README.md': readme, 'docs/api-route-inventory.md': api, 'docs-evidence/product-feature-status.json': json.dumps({'schemaVersion': 1, 'reviewedAt': '2026-09-25', 'source': 'docs-single/03-features.md', 'semantics': 'Source review, not production acceptance; historical SRS evidence remains distinct.', 'features': features}, indent=2) + '\n'}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    for name, content in build().items():
        path = ROOT / name
        if args.check:
            if not path.exists() or path.read_text() != content: raise SystemExit(f'Stale generated documentation: {name}')
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
    for document in [ROOT / 'README.md', ROOT / 'IMPLEMENTATION-STATUS.md', ROOT / 'CONTRIBUTING.md', *sorted((ROOT / 'docs').glob('*.md'))]:
        if not document.exists(): continue
        for target in re.findall(r'!?\[[^\]]*\]\(([^\s)]+)\)', document.read_text()):
            if ':' in target or target.startswith('#'): continue
            relative = unquote(target.split('#')[0])
            if relative and not (document.parent / relative).exists(): raise SystemExit(f'Broken link in {document}: {target}')
    print(f'Verified: {len(IDS)} product features, complete SRS mapping, screenshot hashes and maintained links.')

if __name__ == '__main__': main()
