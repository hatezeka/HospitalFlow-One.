import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCases } from './cases.mjs';
import { prepareFixtures } from './fixtures.mjs';
import { buildContract, httpClient } from './http.mjs';
import { checkEnvironment, startSystem } from './system.mjs';
import { baseline, json, sanitize } from './util.mjs';

const destination=fileURLToPath(new URL('../results/local-run.json',import.meta.url));
const checking=process.argv.includes('--check');
const filter=process.argv.find(arg=>arg.startsWith('--case='))?.slice('--case='.length);
const report={format:1,package:'QA01',baseline,startedAt:new Date().toISOString(),platform:process.platform,
  node:process.version,mode:checking?'prerequisites':filter?'selected cases':'suite',seeds:{invalidUuid:70106,invalidLimit:70107},
  gates:[],tests:[],operations:[]};
const gates=report.gates;
const coverage=new Map();
let system;
let plan=[];
let phase='OpenAPI compilation';
try {
  const document=json(new URL('../../../docs/architecture/openapi.json',import.meta.url));
  assert.equal(document.openapi,'3.1.2');
  const contract=buildContract(document);
  gates.push({name:'OpenAPI 3.1.2 request and response compilation for all 76 operations',exitCode:0});
  plan=makeCases(contract).filter(item=>!filter || item.id.startsWith(filter));
  assert.ok(plan.length,'No QA scenario matches the selected prefix.');
  report.operationCount=contract.operations.size;
  report.plannedCases=plan.length;
  phase='environment';
  const environment=checkEnvironment(gates);
  report.checkout={branch:environment.branch,head:environment.head};
  report.postgresVersion=environment.version;
  if (!checking) {
    phase='isolated runtime';
    process.stdout.write('QA01 starting the compiled application and isolated services.\n');
    system=await startSystem(environment,gates);
    phase='synthetic fixtures';
    const f=await prepareFixtures(system);
    gates.push({name:'Synthetic fixtures and restricted setup principals',exitCode:0});
    phase='scenario execution';
    for (const item of plan) {
      const record={id:item.id,domain:item.domain,name:item.name,status:'skipped',requests:[]};
      if (item.skip) {
        record.reason=item.skip;
      } else {
        const start=performance.now();
        const call=httpClient(system.origin,contract,record.requests,coverage);
        try {
          await item.run({f,call,provider:system.provider});
          record.status='passed';
        } catch(error) {
          record.status='failed';
          record.error={type:error.name,message:sanitize(error.message)};
          process.stderr.write(item.id+' '+record.error.message+'\n');
        }
        record.durationMs=Math.round(performance.now()-start);
      }
      report.tests.push(record);
    }
  }
} catch(error) {
  report.blocker={phase,type:error.name,message:sanitize(error.message)};
  process.stderr.write('QA01 '+phase+': '+report.blocker.message+'\n');
} finally {
  if (system) {
    try { await system.close(); }
    catch(error) {
      report.blocker={phase:'shutdown',type:error.name,message:sanitize(error.message)};
      process.stderr.write('QA01 shutdown: '+report.blocker.message+'\n');
    }
  }
  const completed=new Set(report.tests.map(item=>item.id));
  for (const item of plan.filter(item=>!completed.has(item.id))) {
    report.tests.push({id:item.id,domain:item.domain,name:item.name,status:'skipped',requests:[],
      reason:item.skip || (checking?'Prerequisite-only run.':'Execution gate did not complete.')});
  }
  report.finishedAt=new Date().toISOString();
  report.totals={passed:0,failed:0,skipped:0};
  report.byDomain={};
  for (const test of report.tests) {
    report.totals[test.status]++;
    report.byDomain[test.domain]??={passed:0,failed:0,skipped:0};
    report.byDomain[test.domain][test.status]++;
  }
  report.operations=[...coverage].sort(([a],[b])=>a.localeCompare(b)).map(([operation,statuses])=>({
    operation,statuses:[...statuses].sort(([a],[b])=>a-b).map(([status,counts])=>({status,...counts})),
  }));
  report.observedOperations=report.operations.length;
  report.validatedOperations=report.operations.filter(row=>row.statuses.some(status=>status.validated>0)).length;
  report.positiveOperations=report.operations.filter(row=>row.statuses.some(status=>status.status<300 && status.validated>0)).length;
  mkdirSync(dirname(destination),{recursive:true});
  writeFileSync(destination,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({mode:report.mode,...report.totals,operations:report.observedOperations,
    validated:report.validatedOperations,positive:report.positiveOperations,report:'results/local-run.json'}));
  process.exitCode=report.blocker?2:report.totals.failed?1:0;
}
