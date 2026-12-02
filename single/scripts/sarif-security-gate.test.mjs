import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectSarif, inspectDirectory } from './sarif-security-gate.mjs';

const rule = (id, score) => ({
  id,
  properties: { 'security-severity': score, tags: ['security'] },
});
const report = (rules = [], results = []) => ({
  version: '2.1.0',
  runs: [{ tool: { driver: { name: 'CodeQL', rules } }, results }],
});

test('high and critical scores block even when diagnostic level is a warning or note', () => {
  const document = report(
    [rule('low', '3.9'), rule('medium', '6.9'), rule('high', '7.0'), rule('critical', '9.8')],
    [
      { ruleIndex: 0, level: 'error' },
      { ruleId: 'medium', level: 'error' },
      { ruleIndex: 2, level: 'warning' },
      { ruleId: 'critical', level: 'note' },
    ],
  );
  assert.deepEqual(
    inspectSarif(document).findings.map((item) => item.ruleId),
    ['high', 'critical'],
  );
});

test('all runs are inspected and suppressed or unchanged findings cannot bypass the gate', () => {
  const document = report([rule('risky', '8.1')], []);
  document.runs.push(
    ...report(
      [rule('risky', '8.1')],
      [
        {
          ruleId: 'risky',
          baselineState: 'unchanged',
          suppressions: [{ status: 'accepted', kind: 'external' }],
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: 'src/unsafe.ts' },
                region: { startLine: 42 },
              },
            },
          ],
        },
      ],
    ).runs,
  );
  assert.deepEqual(inspectSarif(document).findings, [
    { ruleId: 'risky', score: 8.1, file: 'src/unsafe.ts', line: 42 },
  ]);
});

test('extension rule references retain their own severity metadata', () => {
  const document = report(
    [rule('driver-safe', '1')],
    [{ rule: { id: 'extension-risk', index: 0, toolComponent: { index: 0 } } }],
  );
  document.runs[0].tool.extensions = [
    { name: 'security-pack', rules: [rule('extension-risk', '9')] },
  ];
  assert.equal(inspectSarif(document).findings[0].ruleId, 'extension-risk');
});

test('clean completed analysis and non-security recommendations pass', () => {
  assert.equal(inspectSarif(report()).findings.length, 0);
  assert.equal(
    inspectSarif(
      report([{ id: 'style', properties: { tags: ['maintainability'] } }], [{ ruleId: 'style' }]),
    ).findings.length,
    0,
  );
});

test('missing output, unresolved rules and malformed severity fail closed', () => {
  for (const document of [{}, { version: '2.1.0', runs: [] }, report([], [{ ruleId: 'missing' }])])
    assert.throws(() => inspectSarif(document));
  const incomplete = report();
  delete incomplete.runs[0].results;
  assert.throws(() => inspectSarif(incomplete));
  for (const score of [undefined, '', 'not-a-score', null, -1, 11])
    assert.throws(() => inspectSarif(report([rule('bad', score)], [{ ruleId: 'bad' }])));
  assert.throws(() =>
    inspectSarif(report([rule('actual', '8')], [{ ruleId: 'other', ruleIndex: 0 }])),
  );
});

test('failed analyzer execution is not interpreted as a clean empty result', () => {
  const document = report();
  document.runs[0].invocations = [{ executionSuccessful: false }];
  assert.throws(() => inspectSarif(document), /incomplete or failed/);
  document.runs[0].invocations = [
    { executionSuccessful: true, toolExecutionNotifications: [{ level: 'error' }] },
  ];
  assert.throws(() => inspectSarif(document), /incomplete or failed/);
});

test('CLI fails for missing artifacts and security findings, succeeds for clean analysis', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hotelqr-sarif-gate-'));
  const script = fileURLToPath(new URL('./sarif-security-gate.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script, directory], { encoding: 'utf8' });
  try {
    await assert.rejects(inspectDirectory(directory), /No SARIF/);
    assert.equal(run().status, 1);
    await writeFile(join(directory, 'javascript.sarif'), JSON.stringify(report()));
    assert.equal(run().status, 0);
    await writeFile(
      join(directory, 'second.sarif'),
      JSON.stringify(report([rule('high', '7.5')], [{ ruleId: 'high' }])),
    );
    assert.equal(run().status, 1);
    await writeFile(join(directory, 'second.sarif'), '{invalid');
    assert.equal(run().status, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
