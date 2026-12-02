import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// GitHub maps reportingDescriptor.properties["security-severity"] >= 7 to
// high/critical. SARIF result.level describes diagnostic importance, not CVSS.
// https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support
export function inspectSarif(document) {
  if (document?.version !== '2.1.0' || !Array.isArray(document.runs) || !document.runs.length)
    throw new Error('Expected SARIF 2.1.0 with at least one analysis run.');
  const findings = [];
  let resultCount = 0;
  for (const run of document.runs) {
    if (!run?.tool?.driver || !Array.isArray(run.results))
      throw new Error('Analysis must include a tool driver and explicit results.');
    if (
      run.invocations?.some(
        (invocation) =>
          invocation.executionSuccessful === false ||
          invocation.toolExecutionNotifications?.some((notice) => notice.level === 'error'),
      )
    )
      throw new Error('SARIF reports an incomplete or failed analysis.');
    for (const result of run.results) {
      resultCount++;
      const component = result.rule?.toolComponent;
      const source = component
        ? Number.isInteger(component.index)
          ? run.tool.extensions?.[component.index]
          : run.tool.extensions?.find(
              (extension) =>
                (component.guid && extension.guid === component.guid) ||
                (component.name && extension.name === component.name),
            )
        : run.tool.driver;
      const id = result.ruleId ?? result.rule?.id;
      const index = result.ruleIndex ?? result.rule?.index;
      const rule = Number.isInteger(index)
        ? source?.rules?.[index]
        : source?.rules?.find((entry) => entry.id === id);
      if (!rule || (id && rule.id !== id))
        throw new Error(
          `Cannot resolve security metadata for result ${id ?? index ?? '(unknown)'}.`,
        );
      const rawScore = rule.properties?.['security-severity'];
      if (rawScore === undefined) {
        if (rule.properties?.tags?.includes('security'))
          throw new Error(`Security rule ${rule.id} has no security-severity score.`);
        continue;
      }
      const score = typeof rawScore === 'string' && rawScore.trim() ? Number(rawScore) : rawScore;
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 10)
        throw new Error(`Security rule ${rule.id} has an invalid security-severity score.`);
      // Do not exempt suppressed or unchanged findings: this is a full-source release gate.
      if (score >= 7) {
        const location = result.locations?.[0]?.physicalLocation;
        findings.push({
          ruleId: rule.id,
          score,
          file: location?.artifactLocation?.uri ?? '(location unavailable)',
          line: location?.region?.startLine ?? null,
        });
      }
    }
  }
  return { runs: document.runs.length, results: resultCount, findings };
}

export async function inspectDirectory(directory) {
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sarif')).sort();
  if (!files.length) throw new Error('No SARIF files found; source analysis cannot be verified.');
  const reports = [];
  for (const name of files)
    reports.push({
      file: name,
      ...inspectSarif(JSON.parse(await readFile(join(directory, name), 'utf8'))),
    });
  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3)
      throw new Error('Usage: sarif-security-gate.mjs <results-directory>');
    const reports = await inspectDirectory(process.argv[2]);
    console.log(JSON.stringify({ securityThreshold: 7, reports }, null, 2));
    if (reports.some((report) => report.findings.length)) process.exitCode = 1;
  } catch (error) {
    console.error(`Source security gate failed: ${error.message}`);
    process.exitCode = 1;
  }
}
