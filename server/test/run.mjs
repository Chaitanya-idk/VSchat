// Runs the security suite (sequentially: one throwaway DB) and then writes SECURITY_REPORT.md.
// Usage: npm run test:security            (all categories)
//        npm run test:security -- 05      (only files whose name contains "05")
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const filter = process.argv[2] ?? '';
const files = readdirSync('test/security')
  .filter((f) => f.endsWith('.test.ts') && f.includes(filter))
  .sort()
  .map((f) => `test/security/${f}`);

const run = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', '--test-concurrency=1', '--test-global-setup=test/global-setup.ts', '--test-reporter=spec', ...files],
  { stdio: 'inherit' },
);

const report = spawnSync(process.execPath, ['--import', 'tsx', 'test/report.ts'], { stdio: 'inherit' });
process.exit(run.status || report.status || 0);
