/** Aggregates test/results/*.json into SECURITY_REPORT.md and prints a summary table. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { SecResult } from './support/sec.js';

const dir = 'test/results';
if (!existsSync(dir)) {
  console.error('No results found. Run `npm run test:security` first.');
  process.exit(1);
}

const groups = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as { category: string; results: SecResult[] });

const all = groups.flatMap((g) => g.results);
const failed = all.filter((r) => r.status === 'FAIL');
const passed = all.length - failed.length;

const lines: string[] = [
  '# VSChat security test report',
  '',
  `Generated ${new Date().toISOString()} by \`npm run test:security\` (server/test). Runs against an embedded throwaway PostgreSQL and in-memory storage with synthetic accounts only.`,
  '',
  `**${passed} passed, ${failed.length} failed, ${all.length} total.**`,
  '',
  '| Category | Pass | Fail |',
  '|---|---|---|',
  ...groups.map((g) => {
    const f = g.results.filter((r) => r.status === 'FAIL').length;
    return `| ${g.category} | ${g.results.length - f} | ${f} |`;
  }),
  '',
];

if (failed.length) {
  lines.push('## Failures', '');
  for (const r of failed) {
    lines.push(
      `### ${r.id}: ${r.title} (FAIL)`,
      '',
      `- **Category:** ${r.category}`,
      `- **Scenario:** ${r.scenario}`,
      `- **Expected:** ${r.expected}`,
      `- **Observed:** ${r.failure}`,
      '- **Reproduce:**',
      ...r.repro.map((s, i) => `  ${i + 1}. ${s}`),
      '',
    );
  }
}

lines.push('## All checks', '');
for (const g of groups) {
  lines.push(`### ${g.category}`, '', '| ID | Check | Result |', '|---|---|---|');
  for (const r of g.results) lines.push(`| ${r.id} | ${r.title} | ${r.status === 'PASS' ? 'PASS' : '**FAIL**'} |`);
  lines.push('');
}

writeFileSync('SECURITY_REPORT.md', lines.join('\n'));

console.log(`\n${'═'.repeat(72)}\nSECURITY SUMMARY  ${passed} passed · ${failed.length} failed · ${all.length} total\n${'═'.repeat(72)}`);
for (const g of groups) {
  for (const r of g.results) console.log(`${r.status === 'PASS' ? 'PASS' : 'FAIL'}  ${r.id.padEnd(9)} ${r.title}`);
}
console.log(`\nFull report: server/SECURITY_REPORT.md`);
