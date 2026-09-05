import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const singleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = resolve(singleRoot, '..');
const manifestPath = resolve(repositoryRoot, 'docs-evidence/srs-evidence.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const srsPath = resolve(repositoryRoot, manifest.srs);
const requirements = parseRequirements(readFileSync(srsPath, 'utf8'));
const knownStatuses = new Set([
  'verified_local',
  'implementation_gap',
  'pending_external',
  'not_applicable',
]);
const errors = [];
const evidenceByRequirement = new Map();

for (const item of manifest.evidence ?? []) {
  if (!item.key || !knownStatuses.has(item.status) || !item.note) {
    errors.push(`Evidence item ${item.key ?? '<missing key>'} has invalid metadata`);
  }
  for (const path of item.paths ?? []) {
    if (!existsSync(resolve(repositoryRoot, path)))
      errors.push(`${item.key}: path not found: ${path}`);
  }
  for (const id of item.requirements ?? []) {
    if (evidenceByRequirement.has(id))
      errors.push(`${id}: assigned to more than one evidence item`);
    evidenceByRequirement.set(id, item);
  }
}

for (const requirement of requirements) {
  if (!evidenceByRequirement.has(requirement.id))
    errors.push(`${requirement.id}: no evidence record`);
}
for (const id of evidenceByRequirement.keys()) {
  if (!requirements.some((requirement) => requirement.id === id)) {
    errors.push(`${id}: evidence refers to an unknown SRS requirement`);
  }
}

if (errors.length) {
  process.stderr.write(`${errors.join('\n')}\n`);
  process.exit(1);
}

const rows = requirements.map((requirement) => ({
  ...requirement,
  evidence: evidenceByRequirement.get(requirement.id),
}));
const counts = Object.fromEntries(
  [...knownStatuses].map((status) => [
    status,
    rows.filter((row) => row.evidence.status === status).length,
  ]),
);

process.stdout.write(`# SRS evidence audit — ${manifest.assessedAt}\n\n`);
process.stdout.write(`Requirements: ${rows.length}\n\n`);
process.stdout.write('| Status | Count |\n|---|---:|\n');
for (const status of knownStatuses) process.stdout.write(`| ${status} | ${counts[status]} |\n`);
process.stdout.write('\n## Open implementation gaps\n\n');
writeRows(rows.filter((row) => row.evidence.status === 'implementation_gap'));
process.stdout.write('\n## External evidence gates\n\n');
writeRows(rows.filter((row) => row.evidence.status === 'pending_external'));

if (process.argv.includes('--release')) {
  const releaseBlockers = rows.filter(
    (row) =>
      ['implementation_gap', 'pending_external'].includes(row.evidence.status) &&
      (row.priority === 'P0' || row.id.startsWith('NFR-')),
  );
  if (releaseBlockers.length) {
    process.stderr.write(
      `Release blocked by ${releaseBlockers.length} required/P0 evidence records: ${releaseBlockers
        .map((row) => row.id)
        .join(', ')}\n`,
    );
    process.exitCode = 2;
  }
}

function parseRequirements(markdown) {
  const parsed = [];
  const seen = new Set();
  for (const line of markdown.split('\n')) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (!/^(?:FR|NFR)-[A-Z0-9]+-\d{3}$/.test(cells[0] ?? '')) continue;
    if (seen.has(cells[0])) throw new Error(`Duplicate SRS requirement: ${cells[0]}`);
    seen.add(cells[0]);
    parsed.push({
      id: cells[0],
      requirement: cells[1],
      priority: /^P[012]$/.test(cells[2] ?? '') ? cells[2] : 'required',
    });
  }
  return parsed;
}

function writeRows(selected) {
  process.stdout.write('| ID | Priority | Evidence | Finding |\n|---|---|---|---|\n');
  for (const row of selected) {
    process.stdout.write(
      `| ${row.id} | ${row.priority} | ${row.evidence.paths.join('<br>')} | ${row.evidence.note} |\n`,
    );
  }
}
