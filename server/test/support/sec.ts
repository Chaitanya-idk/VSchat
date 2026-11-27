/**
 * Security-test wrapper around node:test.
 *
 * Every check declares its scenario, the expected secure behaviour and the
 * steps to reproduce it by hand. The result (PASS/FAIL, plus why it failed)
 * is written to test/results/<category>.json; `npm run test:security` turns
 * those files into SECURITY_REPORT.md.
 */
import { after, test } from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';

export interface SecMeta {
  id: string;
  title: string;
  scenario: string;
  expected: string;
  repro: string[];
}

export interface SecResult extends SecMeta {
  category: string;
  status: 'PASS' | 'FAIL';
  failure?: string;
  ms: number;
}

export class SecurityFailure extends Error {}

/** Throw from a check with an explanation of what was insecure. */
export function fail(explanation: string): never {
  throw new SecurityFailure(explanation);
}

export function check(condition: unknown, explanation: string): asserts condition {
  if (!condition) fail(explanation);
}

/** Assert an HTTP status with a readable explanation on mismatch. */
export function expectStatus(res: { statusCode: number; body: string }, allowed: number | number[], what: string) {
  const ok = Array.isArray(allowed) ? allowed : [allowed];
  if (!ok.includes(res.statusCode)) {
    fail(`${what}: expected HTTP ${ok.join(' or ')}, got ${res.statusCode}. Body: ${res.body.slice(0, 300)}`);
  }
}

/** Declare the category for a test file; returns the `sec` test function. */
export function category(name: string) {
  const results: SecResult[] = [];
  after(() => {
    mkdirSync('test/results', { recursive: true });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    writeFileSync(`test/results/${slug}.json`, JSON.stringify({ category: name, results }, null, 2));
  });

  return function sec(meta: SecMeta, fn: () => Promise<void>) {
    test(`${meta.id}  ${meta.title}`, async () => {
      const t0 = Date.now();
      try {
        await fn();
        results.push({ ...meta, category: name, status: 'PASS', ms: Date.now() - t0 });
      } catch (e) {
        const failure = (e as Error).message;
        results.push({ ...meta, category: name, status: 'FAIL', failure, ms: Date.now() - t0 });
        const err = new SecurityFailure(
          [
            `SECURITY FAIL [${meta.id}] ${meta.title}`,
            `Scenario: ${meta.scenario}`,
            `Expected: ${meta.expected}`,
            `Observed: ${failure}`,
            'Reproduce:',
            ...meta.repro.map((s, i) => `  ${i + 1}. ${s}`),
          ].join('\n'),
        );
        err.stack = err.message; // the explanation is the useful part, not the stack
        throw err;
      }
    });
  };
}
