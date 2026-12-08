// Compares two Jest JSON reports (`jest --json --outputFile=…`) test by test.
//
//   node tools/validation/compare-jest-inventory.mjs <before.json> <after.json>
//
// Prints totals, every removed test title, added tests per file, and every
// REGRESSION (passed before, present after, not passed). Exit code 1 when a
// regression exists. Removed titles must be documented replacements.
import { readFileSync } from 'node:fs';

function load(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const tests = new Map();
  for (const suite of report.testResults) {
    const name = suite.name.split('\\').join('/');
    const at = name.indexOf('/mobile/');
    const rel = at >= 0 ? name.slice(at + 8) : name;
    for (const a of suite.assertionResults) tests.set(`${rel} > ${a.fullName}`, a.status);
  }
  return { tests, report };
}

const [beforeFile, afterFile] = process.argv.slice(2);
if (!beforeFile || !afterFile) {
  console.error('usage: compare-jest-inventory.mjs <before.json> <after.json>');
  process.exit(2);
}
const a = load(beforeFile);
const b = load(afterFile);
const totals = (x) => `${x.tests.size} tests, ${x.report.numPassedTests} passed, ${x.report.numFailedTests} failed, ${x.report.numTotalTestSuites} suites (${x.report.numFailedTestSuites} failed)`;
console.log(`before: ${totals(a)}`);
console.log(`after:  ${totals(b)}`);
const removed = [...a.tests.keys()].filter((k) => !b.tests.has(k));
console.log(`REMOVED ${removed.length}`);
for (const k of removed) console.log(`  - ${k}`);
const added = [...b.tests.keys()].filter((k) => !a.tests.has(k));
console.log(`ADDED ${added.length}`);
const byFile = {};
for (const k of added) {
  const f = k.split(' > ')[0];
  byFile[f] = (byFile[f] ?? 0) + 1;
}
console.log(JSON.stringify(byFile, null, 1));
let regressions = 0;
for (const [k, v] of a.tests) {
  if (v === 'passed' && b.tests.has(k) && b.tests.get(k) !== 'passed') {
    regressions += 1;
    console.log(`REGRESSION ${k}`);
  }
}
console.log(`regressions ${regressions}`);
process.exit(regressions > 0 ? 1 : 0);
