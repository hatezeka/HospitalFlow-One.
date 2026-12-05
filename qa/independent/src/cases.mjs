import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fc from 'fast-check';
import { syntheticId } from './util.mjs';

const base='/api/v1/hospitals';
const p=base+'/patients';
const e=base+'/encounters/{encounterId}';
const w=base+'/workflow';
const n=base+'/nursing';
const wr=w+'/requests/{requestId}';
const wt=w+'/tasks/{taskId}';
const wa=w+'/assignments/{assignmentId}';
const seed=70106;

function actions(f,call) {
  const invoke=(method,path,who,expected,options={})=>{
    const actor=f.actors[who];
    return call(method,path,{actor,hospital:actor?.hospital,expected,...options});
  };
  const get=(path,who,options={})=>invoke('GET',path,who,200,options);
  const post=(path,who,params,body,expected=200,options={})=>invoke('POST',path,who,expected,{params,body,...options});
  const readTask=(taskId,who='manager')=>get(wt,who,{params:{taskId}}).then(result=>result.data);
  const version=(taskId,who)=>readTask(taskId,who).then(row=>row.version);
  const cleaning=(options={})=>post(w+'/requests','manager',{}, {category:'CLEANING',roomId:f.home.room},201,options);
  const createTask=(requestId,taskCode,options={})=>post(wr+'/tasks',options.who??'manager',{requestId},{
    version:options.version??0,taskCode, ...(options.verify && {requiresVerification:true}),
    ...(options.department && {departmentId:options.department}),
  },201).then(result=>result.data.taskId);
  const offer=async(taskId,who='cleaner',supervisor='manager')=>(await post(wt+'/assignments',supervisor,
    {taskId},{staffId:f.actors[who].staff,version:await version(taskId,supervisor)},201)).data.assignmentId;
  const assign=async(taskId,who='cleaner',supervisor='manager')=>{
    const assignmentId=await offer(taskId,who,supervisor);
    await post(wa+'/accept',who,{assignmentId},{version:await version(taskId,who)});
    return assignmentId;
  };
  const step=async(path,taskId,who,expected=200,options={})=>post(path,who,
    {taskId,...options.params},{version:await version(taskId,who),...options.body},expected,options.code?{code:options.code}:{});
  const start=(requestId,taskId,who,expected=200,code)=>step(wr+'/tasks/{taskId}/start',taskId,who,expected,{params:{requestId},code});
  const help=(who='patient',record=f.records.primary)=>post(p+'/me/requests',who,{},
    {encounterId:record.encounter,description:'QA01 private bedside assistance'},201);
  return {invoke,get,post,readTask,version,cleaning,createTask,offer,assign,step,start,help};
}

async function assertMaskedEncounters(a,who,patientId) {
  const route=n+'/patients/{patientId}/encounters';
  const hidden=await a.get(route,who,{params:{patientId}});
  const absent=await a.get(route,who,{params:{patientId:syntheticId('absent nursing parent')}});
  assert.deepEqual(hidden.data,[],'An out-of-context encounter was returned.');
  assert.deepEqual(absent.data,[]);
  assert.deepEqual(hidden.meta.pagination,absent.meta.pagination,'Pagination disclosed an out-of-context patient.');
  assert.equal(hidden.meta.pagination.nextCursor,null);
}

export function makeCases(contract) {
  const cases=[];
  for (const spec of contract.operations.values()) {
    cases.push({id:'A-route-'+spec.id,domain:'A',name:spec.method+' '+spec.path+' boundary',run:({call})=>
      call(spec.method,spec.path,{...contract.anonymousProbe(spec),expected:spec.protected?401:200})});
  }
  const test=(id,name,run)=>cases.push({id,domain:id[0],name,run:({f,call,provider})=>run(actions(f,call),f,provider)});
  const skip=(id,name,reason)=>cases.push({id,domain:id[0],name,skip:reason});

  test('A-01','Required hospital and idempotency headers',async(a,f)=>{
    await a.get('/hospitals/context','manager',{hospital:undefined,invalidRequest:true,expected:400});
    await a.cleaning({idempotency:null,invalidRequest:true,expected:400,code:'IDEMPOTENCY_KEY_REQUIRED'});
    await a.get('/hospitals/context','manager',{hospital:'qa-invalid',invalidRequest:true,expected:400});
  });
  test('A-02','UUID validation and strict DTO error shape',async(a,f)=>{
    await a.get(p+'/{patientId}','doctor',{params:{patientId:'not-a-uuid'},invalidRequest:true,expected:400});
    await a.cleaning({body:{category:'CLEANING',roomId:f.home.room,unknownProperty:'QA01'},
      invalidRequest:true,expected:400,code:'REQUEST_VALIDATION_FAILED'});
  });
  test('A-03','Correlation and cache policy across denial and success',async(a,f)=>{
    const denied=await a.get(p+'/{patientId}','doctor',{params:{patientId:syntheticId('absent patient')},
      expected:404,code:'RESOURCE_NOT_FOUND'});
    const ok=await a.get(p+'/me','patient');
    for (const result of [denied,ok]) {
      assert.equal(result.headers.get('cache-control'),'no-store');
      assert.equal(result.headers.get('x-request-id'),result.requestId);
      assert.equal(result.meta.requestId,result.requestId);
    }
    assert.notEqual(denied.requestId,ok.requestId);
  });
  test('A-04','Unsupported JSON media type on versioned mutation',async(a,f)=>{
    await a.cleaning({headers:{'content-type':'text/plain'},invalidRequest:true,expected:415});
  });

  test('B-01','Expired, malformed and provider-rejected credentials',async(a,f,provider)=>{
    const invalid=[{token:'qa01-invalid'},{token:provider.tokenFor(f.actors.patient.subject,{expiresIn:-30})},
      {token:provider.tokenFor(syntheticId('unregistered subject'),{accepted:false})}];
    for(const actor of invalid) await a.get('/auth/me','patient',{actor,expected:401});
    await a.get('/auth/me','patient');
    await a.get('/identity/profile','patient');
    await a.get('/identity/hospitals','patient');
  });
  test('B-02','Active hospital membership does not imply permissions',async(a)=>{
    const context=await a.get('/hospitals/context','roleless');
    const caps=await a.get('/hospitals/permissions','roleless');
    assert.ok(context.body.context.hospitalId);
    assert.deepEqual(caps.body.permissions,[]);
    await a.get(p,'roleless',{expected:403,code:'PERMISSION_DENIED'});
  });
  test('B-03','Cross-hospital context and resource substitution',async(a,f)=>{
    await a.get('/hospitals/context','foreign',{hospital:f.home.id,expected:403,code:'HOSPITAL_ACCESS_DENIED'});
    await a.get(e,'doctor',{hospital:f.remote.id,params:{encounterId:f.records.foreign.encounter},
      expected:403,code:'HOSPITAL_ACCESS_DENIED'});
    await a.get(e,'doctor',{params:{encounterId:f.records.foreign.encounter},expected:404,code:'RESOURCE_NOT_FOUND'});
    await a.get(e,'doctor',{params:{encounterId:f.records.primary.encounter}});
  });
  test('B-04','Dual patient and professional use separate resource context',async(a,f)=>{
    const own=await a.get(p+'/me','dual');
    assert.equal(own.data.patientId,f.records.second.id);
    const managed=await a.get(n+'/patients','dual');
    assert.ok(managed.data.some(row=>row.patientId===f.records.primary.id));
    const ownHistory=await a.get(p+'/me/encounters/history','dual');
    assert.ok(ownHistory.data.every(row=>row.encounterId!==f.records.primary.encounter));
    await a.get(p+'/me/encounters/{encounterId}/care-team','dual',{
      params:{encounterId:f.records.primary.encounter},expected:404,code:'RESOURCE_NOT_FOUND'});
  });
  test('B-05','Current role and Care relationship revocation',async(a,f)=>{
    const params={patientId:f.records.primary.id};
    await a.post(e+'/care-team','doctor',{encounterId:f.records.primary.encounter},
      {staffId:f.actors.unrelated.staff,kind:'NURSE'});
    const linked=await a.get(n+'/patients/{patientId}/encounters','unrelated',{params});
    assert.ok(linked.data.some(row=>row.encounterId===f.records.primary.encounter));
    await a.post(e+'/care-team/end','doctor',{encounterId:f.records.primary.encounter},
      {staffId:f.actors.unrelated.staff,kind:'NURSE'});
    await assertMaskedEncounters(a,'unrelated',f.records.primary.id);
    await f.sql.query('UPDATE hospitalflow_iam.membership_roles SET revoked_at=GREATEST(created_at, statement_timestamp()) WHERE membership_id=$1',[f.actors.unrelated.membership]);
    await a.get('/hospitals/context','unrelated');
    await a.get(n+'/me','unrelated',{expected:403,code:'PERMISSION_DENIED'});
    await a.get(n+'/patients','unrelated',{expected:403,code:'PERMISSION_DENIED'});
  });

  test('C-01','Rejected offer replay, assignment ownership and lifecycle',async(a,f)=>{
    const requestId=(await a.cleaning()).data.requestId;
    const taskId=await a.createTask(requestId,'QA_REJECTABLE');
    const assignmentId=await a.offer(taskId);
    const version=await a.version(taskId,'cleaner');
    const key=randomUUID();
    await a.post(wa+'/reject','cleaner',{assignmentId},{version},200,{idempotency:key});
    await a.post(wa+'/reject','cleaner',{assignmentId},{version},200,{idempotency:key});
    await a.post(wa+'/accept','manager',{assignmentId},{version:await a.version(taskId)},404,{code:'RESOURCE_NOT_FOUND'});
    assert.equal((await a.get(wt+'/assignments/{assignmentId}','manager',{params:{taskId,assignmentId}})).data.status,'REJECTED');
    await a.assign(taskId);
    const parent=await a.get(wr,'manager',{params:{requestId}});
    await a.post(wr+'/complete','manager',{requestId},{version:parent.data.version},409,{code:'BUSINESS_STATE_CONFLICT'});
    await a.start(requestId,taskId,'cleaner');
    await a.step(wt+'/complete',taskId,'cleaner');
    const updated=await a.get(wr,'manager',{params:{requestId}});
    await a.post(wr+'/complete','manager',{requestId},{version:updated.data.version});
  });
  test('C-02','Mandatory dependency and independent verification',async(a)=>{
    const requestId=(await a.cleaning()).data.requestId;
    const predecessor=await a.createTask(requestId,'QA_PREREQUISITE');
    const dependent=await a.createTask(requestId,'QA_NEEDS_REVIEW',{version:1,verify:true});
    await a.step(wt+'/dependencies',dependent,'manager',200,{body:{predecessorId:predecessor,kind:'FINISH_TO_START'}});
    await a.assign(dependent);
    await a.start(requestId,dependent,'cleaner',409,'BUSINESS_STATE_CONFLICT');
    const graph=await a.get(wt+'/dependencies','manager',{params:{taskId:dependent},query:{direction:'prerequisites'}});
    assert.equal(graph.data.blockedForStart,true);
    await a.assign(predecessor);
    await a.start(requestId,predecessor,'cleaner');
    await a.step(wt+'/complete',predecessor,'cleaner');
    await a.start(requestId,dependent,'cleaner');
    await a.step(wt+'/complete',dependent,'cleaner',409,{code:'BUSINESS_STATE_CONFLICT'});
    await a.step(wt+'/submit',dependent,'cleaner');
    await a.step(wt+'/verification/approve',dependent,'cleaner',403,{code:'PERMISSION_DENIED'});
    await a.step(wt+'/verification/approve',dependent,'manager');
    await a.step(wt+'/complete',dependent,'cleaner');
  });
  test('C-03','Unresolved escalation is accountable and blocks completion',async(a,f)=>{
    const requestId=(await a.cleaning()).data.requestId;
    const taskId=await a.createTask(requestId,'QA_BLOCKED');
    await a.assign(taskId);
    await a.start(requestId,taskId,'cleaner');
    const raised=await a.step(wt+'/escalations',taskId,'manager',200,
      {body:{destinationDepartmentId:f.home.ward,reason:'BLOCKED'}});
    const escalationId=raised.data.escalationId;
    await a.step(wt+'/complete',taskId,'cleaner',409,{code:'BUSINESS_STATE_CONFLICT'});
    await a.post(w+'/escalations/{escalationId}/resolve','manager',{escalationId},{version:await a.version(taskId)});
    const closed=await a.get(w+'/escalations/{escalationId}','manager',{params:{escalationId}});
    assert.equal(closed.data.status,'RESOLVED');
    await a.step(wt+'/complete',taskId,'cleaner');
  });

  test('C-04','Verification entitlement does not permit self-verification',async(a)=>{
    const requestId=(await a.cleaning()).data.requestId;
    const taskId=await a.createTask(requestId,'QA_INDEPENDENCE',{verify:true});
    await a.assign(taskId,'manager');
    await a.start(requestId,taskId,'manager');
    await a.step(wt+'/submit',taskId,'manager');
    const submitted=await a.readTask(taskId);
    const capability=await a.get('/hospitals/permissions','manager');
    assert.ok(capability.body.permissions.includes('workflow.task.verify'));
    await a.step(wt+'/verification/approve',taskId,'manager',404,{code:'RESOURCE_NOT_FOUND'});
    const afterDenial=await a.readTask(taskId);
    assert.equal(afterDenial.status,'PENDING_VERIFICATION');
    assert.equal(afterDenial.version,submitted.version);
    await a.step(wt+'/verification/approve',taskId,'peer');
    await a.step(wt+'/complete',taskId,'manager');
  });

  test('D-01','Verified self profile, active and completed encounter history',async(a,f)=>{
    const profile=await a.get(p+'/me','patient');
    assert.equal(profile.data.patientId,f.records.primary.id);
    assert.equal(profile.data.identityStatus,'VERIFIED');
    const history=await a.get(p+'/me/encounters/history','patient');
    assert.ok(history.data.some(row=>row.encounterId===f.records.primary.history && row.status==='COMPLETED'));
    assert.ok(history.data.some(row=>row.encounterId===f.records.primary.encounter && row.status==='ACTIVE'));
    assert.ok(history.data.every(row=>row.encounterId!==f.records.second.encounter));
    await a.get(p+'/me/encounters','patient',{query:{status:'ACTIVE'}});
  });
  test('D-02','Stale contact writes and protected identity fields',async(a)=>{
    const path=p+'/me/contact';
    const prior=(await a.get(path,'patient')).data;
    await a.invoke('PATCH',path,'patient',400,{invalidRequest:true,body:{expectedVersion:prior.version,email:'qa01@example.test',identityStatus:'VERIFIED'},code:'REQUEST_VALIDATION_FAILED'});
    await a.invoke('PATCH',path,'patient',200,{body:{expectedVersion:prior.version,email:'qa01@example.test'}});
    await a.invoke('PATCH',path,'patient',409,{body:{expectedVersion:prior.version,email:null},code:'EXPECTED_VERSION_CONFLICT'});
    const current=(await a.get(path,'patient')).data;
    assert.equal(current.email,'qa01@example.test');
    assert.equal(current.version,prior.version+1);
  });
  test('D-03','Competing active episodes cannot hold the same bed',async(a,f)=>{
    const candidates=[f.records.primary.encounter,f.records.second.encounter];
    const responses=await Promise.all(candidates.map(encounterId=>a.invoke('POST',e+'/location','doctor',undefined,
      {params:{encounterId},body:{bedId:f.home.bed}})));
    assert.deepEqual(responses.map(result=>result.status).sort(),[200,409]);
    const index=responses.findIndex(result=>result.status===200);
    const selected=index===0?'patient':'dual';
    const own=await a.get(p+'/me/encounters/{encounterId}/location',selected,{params:{encounterId:candidates[index]}});
    assert.equal(own.data.bedId,f.home.bed);
    await a.get(p+'/me/encounters/{encounterId}/location',selected,{
      params:{encounterId:candidates[1-index]},expected:404,code:'RESOURCE_NOT_FOUND'});
    await a.post(e+'/location/release','doctor',{encounterId:candidates[index]},{expectedLocationId:own.data.locationId});
  });
  test('D-04','Owner progress retains the description across unrelated reads',async(a,f)=>{
    const first=await a.help();
    const requestId=first.data.requestId;
    const params={requestId};
    const progress=await a.get(p+'/me/requests/{requestId}/progress','patient',{params});
    assert.equal(progress.data.description,'QA01 private bedside assistance');
    assert.equal(progress.data.encounterId,f.records.primary.encounter);
    await a.get(p+'/me/requests/{requestId}/progress','dual',{params,expected:404,code:'RESOURCE_NOT_FOUND'});
    const assigned=(await a.get(wr,'head',{params})).data;
    assert.ok(!Object.hasOwn(assigned,'description'));
    await a.get(p+'/me/requests','patient');
  });

  test('E-01','Nursing cohort and current department visibility',async(a,f)=>{
    const actor=await a.get(n+'/me','nurse');
    assert.equal(actor.data.staffId,f.actors.nurse.staff);
    const wards=await a.get(n+'/me/departments','nurse');
    assert.ok(wards.data.some(row=>row.departmentId===f.home.ward));
    const cohort=await a.get(n+'/patients','nurse');
    assert.deepEqual(cohort.data.map(row=>row.patientId),[f.records.primary.id]);
    await a.get(n+'/patients/{patientId}/encounters','nurse',{params:{patientId:f.records.primary.id}});
    await assertMaskedEncounters(a,'nurse',f.records.second.id);
  });
  test('E-02','Reassignment transfers inbox and private description authority',async(a,f)=>{
    const requestId=(await a.help()).data.requestId;
    const taskId=await a.createTask(requestId,'QA_NURSING',{who:'head',department:f.home.ward});
    const original=await a.offer(taskId,'nurse','head');
    const current=await a.get(n+'/assignments','nurse',{query:{requestId}});
    assert.ok(current.data.some(row=>row.assignmentId===original));
    const detail=n+'/requests/{requestId}/assistance';
    const params={requestId};
    await a.get(detail,'nurse',{params});
    await a.get(detail,'replacement',{params,expected:404,code:'RESOURCE_NOT_FOUND'});
    await a.post(wt+'/reassign','head',{taskId},{version:await a.version(taskId,'head'),staffId:f.actors.replacement.staff},201);
    await a.get(detail,'nurse',{params,expected:404,code:'RESOURCE_NOT_FOUND'});
    const replacement=await a.get(detail,'replacement',{params});
    assert.equal(replacement.data.description,'QA01 private bedside assistance');
    const oldInbox=await a.get(n+'/assignments','nurse',{query:{requestId}});
    assert.ok(oldInbox.data.every(row=>row.assignmentId!==original));
  });
  test('E-03','Doctor review requires acknowledgement of the effective response and resolution',async(a,f)=>{
    const requestId=(await a.help()).data.requestId;
    const taskId=await a.createTask(requestId,'QA_DOCTOR_REVIEW',{who:'head',department:f.home.ward});
    await a.assign(taskId,'nurse','head');
    await a.start(requestId,taskId,'nurse');
    const review=await a.step(n+'/tasks/{taskId}/doctor-review',taskId,'nurse',201,{
      body:{doctorStaffId:f.actors.doctor.staff,destinationDepartmentId:f.home.ward,reason:'ASSISTANCE'},
    });
    const reviewId=review.data.reviewId;
    const read=async()=>a.get(n+'/reviews/{reviewId}','nurse',{params:{reviewId}});
    const opened=await read();
    assert.equal(opened.data.response,null);
    const doctorTask=opened.data.doctorTaskId;
    const resolve=async(expected)=>a.post(n+'/reviews/{reviewId}/resolve','nurse',{reviewId},
      {version:await a.version(taskId,'nurse')},expected);
    await resolve(409);
    await a.step(wt+'/complete',taskId,'nurse',409,{code:'BUSINESS_STATE_CONFLICT'});
    const clinician=f.actors.doctor;
    const response1=await f.asRuntime(clinician,async(sql)=>{
      const {rows:[assignment]}=await sql.query('SELECT id FROM hospitalflow_workflow.task_assignments WHERE task_id=$1',[doctorTask]);
      assert.ok(assignment,'Doctor response fixture has no assignment.');
      await sql.query('SELECT hospitalflow_workflow.respond_assignment($1,$2,true,1,$3)',[f.home.id,assignment.id,randomUUID()]);
      await sql.query("SELECT hospitalflow_workflow.advance_task($1,$2,'START',2,$3)",[f.home.id,doctorTask,randomUUID()]);
      return (await sql.query("SELECT hospitalflow_coordination.submit_response($1,$2,'ADDITIONAL_INFORMATION_REQUIRED',3,$3) AS id",
        [f.home.id,reviewId,randomUUID()])).rows[0].id;
    });
    await a.post(n+'/responses/{responseId}/clarify','nurse',{responseId:response1},{
      version:await a.version(taskId,'nurse'),answer:'INFORMATION_PROVIDED'});
    const effective=await f.asRuntime(clinician,async(sql)=>(await sql.query(
      "SELECT hospitalflow_coordination.submit_response($1,$2,'REVIEW_COMPLETED',4,$3) AS id",[f.home.id,reviewId,randomUUID()])).rows[0].id);
    const ack=n+'/responses/{responseId}/acknowledge';
    await a.post(ack,'nurse',{responseId:response1},{version:await a.version(taskId,'nurse')},409);
    await a.post(ack,'nurse',{responseId:effective},{version:await a.version(taskId,'nurse')});
    const checked=await read();
    assert.equal(checked.data.response.responseId,effective);
    assert.ok(checked.data.response.acknowledgedAt);
    await f.asRuntime(clinician,sql=>sql.query("SELECT hospitalflow_workflow.advance_task($1,$2,'COMPLETE',5,$3)",[f.home.id,doctorTask,randomUUID()]));
    await resolve(200);
    await a.step(wt+'/complete',taskId,'nurse');
  });

  test('F-01','Concurrent same-key creations converge on one request',async(a,f)=>{
    const key=randomUUID();
    const results=await Promise.all(Array.from({length:6},()=>a.cleaning({idempotency:key})));
    const ids=new Set(results.map(result=>result.data.requestId));
    assert.equal(ids.size,1);
    const requestId=results[0].data.requestId;
    const persisted=await a.get(wr,'manager',{params:{requestId}});
    assert.equal(persisted.data.requestId,requestId);
    const {rows:[unique]}=await f.sql.query('SELECT count(*)::integer AS count FROM hospitalflow_workflow.idempotency WHERE hospital_id=$1 AND key=$2',[f.home.id,key]);
    assert.equal(unique.count,1);
  });
  test('F-02','Concurrent same key with different payload commits once',async(a,f)=>{
    const key=randomUUID();
    const inputs=[f.home.room,f.home.spareRoom].map(roomId=>({category:'CLEANING',roomId}));
    const results=await Promise.all(inputs.map(body=>a.invoke('POST',w+'/requests','manager',undefined,{body,idempotency:key})));
    assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
    const winner=results.findIndex(result=>result.status===201);
    assert.equal(results[1-winner].body.error.code,'IDEMPOTENCY_CONFLICT');
    const replay=await a.cleaning({body:inputs[winner],idempotency:key});
    assert.equal(replay.data.requestId,results[winner].data.requestId);
  });
  test('F-03','Concurrent expected-version contact updates have one winner',async(a)=>{
    const path=p+'/me/contact';
    const before=(await a.get(path,'patient')).data.version;
    const values=['qa01-a@example.test','qa01-b@example.test'];
    const results=await Promise.all(values.map(email=>a.invoke('PATCH',path,'patient',undefined,{body:{expectedVersion:before,email}})));
    assert.deepEqual(results.map(result=>result.status).sort(),[200,409]);
    assert.equal(results.find(result=>result.status===409).body.error.code,'EXPECTED_VERSION_CONFLICT');
    const final=(await a.get(path,'patient')).data;
    assert.equal(final.version,before+1);
    assert.equal(final.email,values[results.findIndex(result=>result.status===200)]);
  });
  test('F-04','Signed cursor rejects alteration, changed filters and subject substitution',async(a,f)=>{
    for (let index=0;index<3;index++) await a.cleaning();
    const route=w+'/requests';
    const query={scope:'mine',limit:1};
    const first=await a.get(route,'manager',{query});
    const cursor=first.meta.pagination.nextCursor;
    assert.ok(cursor && first.data.length===1);
    const next=await a.get(route,'manager',{query:{...query,cursor}});
    assert.notEqual(next.data[0].requestId,first.data[0].requestId);
    const signature=cursor.lastIndexOf('.')+1;
    assert.ok(signature>0 && signature<cursor.length);
    const tampered=cursor.slice(0,signature)+(cursor[signature]==='A'?'B':'A')+cursor.slice(signature+1);
    await a.get(route,'manager',{query:{...query,cursor:tampered},expected:400,code:'CURSOR_INVALID'});
    await a.get(route,'manager',{query:{...query,cursor,status:'OPEN'},expected:400,code:'CURSOR_INVALID'});
    await a.get(route,'peer',{query:{...query,cursor},expected:400,code:'CURSOR_INVALID'});
    await a.get(route,'foreign',{hospital:f.remote.id,query:{...query,cursor},expected:400,code:'CURSOR_INVALID'});
  });
  test('F-05','Seeded boundary generation rejects malformed UUIDs and limits',async(a)=>{
    await fc.assert(fc.asyncProperty(fc.stringOf(fc.constantFrom('x','a','0','-'),{minLength:1,maxLength:18}),async(value)=>{
      await a.get(e,'doctor',{params:{encounterId:value},invalidRequest:true,expected:400});
    }),{seed,numRuns:16,endOnFailure:true});
    await fc.assert(fc.asyncProperty(fc.integer({min:101,max:2048}),async(limit)=>{
      await a.get(n+'/patients','nurse',{query:{limit},invalidRequest:true,expected:400});
    }),{seed:seed+1,numRuns:16,endOnFailure:true});
  });
  skip('E-04','Doctor submits and versions responses over HTTP','P07 has no doctor-side REST submission. E-03 uses the published SQL routine under the restricted runtime principal to arrange doctor-side state.');
  skip('F-06','Verify denial while an external authorization change is still uncommitted','QA01 checks revocation after commit. Directly controlling an in-flight HTTP SQL lock needs a separate scheduling fixture.');
  return cases;
}
