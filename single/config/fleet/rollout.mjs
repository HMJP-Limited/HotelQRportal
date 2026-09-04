#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  healthCheck,
  selectStage,
  stages,
  triggerDeployment,
  validateInventory,
  validateVersion,
  waitForVersion,
} from './rollout-lib.mjs';

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
if (!['plan', 'execute', 'rollback'].includes(command))
  usage('Command must be plan, execute, or rollback');
if (!args.inventory || !args.stage) usage('--inventory and --stage are required');
if (!stages.includes(args.stage)) usage(`--stage must be ${stages.join(', ')}`);
const targetVersion = validateVersion(command === 'rollback' ? args.previous : args.version);
const inventory = validateInventory(JSON.parse(await readFile(resolve(args.inventory), 'utf8')), {
  allowHttpLocal: args['allow-http-local'] === true,
});
const selected = selectStage(inventory.hotels, args.stage);
if (!selected.length) throw new Error(`No hotels are eligible for stage ${args.stage}`);

const plan = {
  command,
  stage: args.stage,
  targetVersion,
  hotels: selected.map(({ id, track, healthUrl }) => ({ id, track, healthUrl })),
};
if (command === 'plan') {
  process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
  process.exit(0);
}

const confirmation =
  command === 'rollback'
    ? `ROLLBACK:${targetVersion}:${args.stage}`
    : `${targetVersion}:${args.stage}`;
if (args.confirm !== confirmation)
  throw new Error(`Refusing mutation: pass --confirm ${confirmation}`);
const evidence = {
  ...plan,
  startedAt: new Date().toISOString(),
  operator: process.env.USER ?? 'unknown',
  results: [],
};
const waitSeconds = parseBoundedInteger(args['wait-seconds'] ?? '600', '--wait-seconds', 1, 1800);
for (const hotel of selected) {
  const result = {
    hotelId: hotel.id,
    before: null,
    after: null,
    status: 'failed',
    error: null,
  };
  evidence.results.push(result);
  try {
    result.before = await healthCheck(hotel);
    const token = process.env[hotel.tokenEnv];
    if (!token || token.length < 20) throw new Error(`${hotel.tokenEnv} is missing or too short`);
    await triggerDeployment(hotel, targetVersion, command, token);
    result.status = 'verifying';
    result.after = await waitForVersion(hotel, targetVersion, waitSeconds * 1000);
    result.status = 'verified';
  } catch (error) {
    result.error = String(error?.message ?? error);
    evidence.finishedAt = new Date().toISOString();
    await persistEvidence(args['evidence-dir'], evidence);
    throw error;
  }
}
evidence.finishedAt = new Date().toISOString();
await persistEvidence(args['evidence-dir'], evidence);
process.stdout.write(
  `Verified ${selected.length} hotel(s) after ${command} to ${targetVersion}. Review evidence before advancing.\n`,
);

async function persistEvidence(directory = './rollout-evidence', report) {
  const output = resolve(directory);
  await mkdir(output, { recursive: true, mode: 0o700 });
  const stamp = report.startedAt.replace(/[:.]/g, '-');
  const file = resolve(
    output,
    `${stamp}-${report.command}-${report.stage}-${report.targetVersion}.json`,
  );
  await writeFile(file, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  process.stderr.write(`Evidence: ${file}\n`);
}

function parseArgs(values) {
  const parsed = { _: [] };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith('--')) {
      parsed._.push(value);
      continue;
    }
    const key = value.slice(2);
    if (key === 'allow-http-local') {
      parsed[key] = true;
      continue;
    }
    const next = values[index + 1];
    if (!next || next.startsWith('--')) usage(`--${key} requires a value`);
    parsed[key] = next;
    index += 1;
  }
  return parsed;
}

function usage(message) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    'Usage: rollout.mjs plan|execute|rollback --inventory FILE --stage canary|5|25|100 --version vX.Y.Z [--previous vX.Y.Z] [--confirm VALUE] [--wait-seconds 600] [--evidence-dir DIR]\n',
  );
  process.exit(2);
}

function parseBoundedInteger(value, name, minimum, maximum) {
  if (!/^\d+$/.test(value) || Number(value) < minimum || Number(value) > maximum)
    throw new Error(`${name} must be between ${minimum} and ${maximum}`);
  return Number(value);
}
