import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { requireLocal, safeCode, syntheticId } from './util.mjs';

const methods=new Set(['get','post','patch','put','delete','head','options','trace']);
const exampleId=syntheticId('route probe');

function resolveObject(document,object) {
  if (!object?.$ref) return object;
  assert.match(object.$ref,/^#\//,'OpenAPI object must be a local reference.');
  return object.$ref.slice(2).split('/').reduce((value,part)=>{
    const key=decodeURIComponent(part).replaceAll('~1','/').replaceAll('~0','~');
    assert.ok(value && Object.hasOwn(value,key),'Unresolved OpenAPI reference.');
    return value[key];
  },document);
}

function example(schema) {
  if (schema.const!==undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  if (schema.oneOf) return example(schema.oneOf[0]);
  if (schema.type==='object') return Object.fromEntries((schema.required??[]).map(key=>[key,example(schema.properties[key])]));
  if (schema.format==='uuid') return exampleId;
  if (schema.type==='integer' || schema.type==='number') return schema.minimum??0;
  if (schema.type==='boolean') return false;
  return 'QA01';
}

export function buildContract(document) {
  const ajv=new Ajv2020({strict:false,allErrors:true,unicodeRegExp:true});
  addFormats(ajv);
  ajv.addKeyword({
    keyword:'x-integer-range',type:'string',schemaType:'object',
    validate:({minimum,maximum},text)=>{
      const value=Number(text);
      return Number.isSafeInteger(value) && value>=minimum && value<=maximum;
    },
  });
  const schemas=new WeakMap();
  const id='https://qa01.invalid/contract';
  ajv.addSchema({$id:id,components:document.components});
  function compiled(schema) {
    if (typeof schema==='boolean') return ajv.compile(schema);
    let validate=schemas.get(schema);
    if (validate) return validate;
    const local=JSON.parse(JSON.stringify(schema,(key,value)=>{
      if(key!=='$ref') return value;
      assert.match(value,/^#\//,'JSON Schema reference must stay within OpenAPI.');
      return id+value;
    }));
    validate=ajv.compile(local);
    schemas.set(schema,validate);
    return validate;
  }

  function check(schema,value,label) {
    if (schema===undefined) return;
    const validator=compiled(schema);
    if (!validator(value)) {
      const errors=validator.errors?.map(error=>error.instancePath+' '+error.keyword).slice(0,4).join(', ');
      throw new Error(label+' violates OpenAPI ('+errors+').');
    }
  }

  const operationIds=new Set();
  const operations=new Map();
  for (const [path,item] of Object.entries(document.paths)) {
    for (const [verb,operation] of Object.entries(item)) {
      if (!methods.has(verb)) continue;
      assert.ok(operation.operationId && !operationIds.has(operation.operationId),'Duplicate or absent operationId.');
      operationIds.add(operation.operationId);
      const parameters=[...(item.parameters??[]),...(operation.parameters??[])].map(parameter=>resolveObject(document,parameter));
      const request=resolveObject(document,operation.requestBody);
      const responses=Object.fromEntries(Object.entries(operation.responses).map(([status,response])=>[status,resolveObject(document,response)]));
      const spec={id:operation.operationId,path,method:verb.toUpperCase(),parameters,request,responses,querySchema:operation['x-query-schema'],
        protected:(operation.security??document.security??[]).some(option=>Object.keys(option).length>0)};
      operations.set(spec.method+' '+path,spec);
      for (const parameter of parameters) if(parameter.schema!==undefined) compiled(parameter.schema);
      if (spec.querySchema) compiled(spec.querySchema);
      if (request?.content?.['application/json']?.schema) compiled(request.content['application/json'].schema);
      for (const response of Object.values(responses)) {
        for (const declaration of Object.values(response.headers??{})) {
          const header=resolveObject(document,declaration);
          if(header.schema!==undefined) compiled(header.schema);
        }
        for (const media of Object.values(response.content??{})) if(media.schema!==undefined) compiled(media.schema);
      }
    }
  }
  assert.equal(operations.size,76);
  assert.equal(Object.keys(document.paths).length,66);
  function validateRequest(spec,params,query,headers,body) {
    for (const param of spec.parameters) {
      const value=param.in==='header' ? headers.get(param.name)??undefined : param.in==='path' ? params[param.name] : query[param.name];
      if (value===undefined) {
        assert.ok(!param.required,'Missing request '+param.in+' '+param.name);
        continue;
      }
      check(param.schema,value,'Request '+param.in+' '+param.name);
    }
    check(spec.querySchema,query,'Request query');
    if (spec.request) {
      if (spec.request.required) assert.notEqual(body,undefined,'Request body is required.');
      if (body!==undefined) check(spec.request.content['application/json']?.schema,body,'Request JSON');
    }
  }
  function validateResponse(spec,response,body) {
    const entry=spec.responses[response.status]??spec.responses.default;
    assert.ok(entry,'Undocumented HTTP status '+response.status);
    for (const [name,declaration] of Object.entries(entry.headers??{})) {
      const header=resolveObject(document,declaration);
      const value=response.headers.get(name);
      if (value===null) assert.ok(!header.required,'Missing response header '+name);
      else check(header.schema,value,'Response header '+name);
    }
    if (!entry.content) {
      assert.equal(body,undefined,'Unexpected response body for a bodyless result.');
      return;
    }
    const media=response.headers.get('content-type')?.split(';',1)[0].toLowerCase();
    assert.ok(entry.content[media],'Undocumented media type '+media);
    check(entry.content[media].schema,body,'Response body');
  }
  function anonymousProbe(spec) {
    const params=Object.fromEntries(spec.parameters.filter(param=>param.in==='path').map(param=>[param.name,example(param.schema)]));
    const schema=spec.request?.content?.['application/json']?.schema;
    return {params,invalidRequest:spec.protected,body:schema?example(schema):undefined};
  }
  return {operations,validateRequest,validateResponse,anonymousProbe};
}

export function httpClient(origin,contract,evidence,coverage) {
  requireLocal(origin,'http:');
  return async function call(method,path,options={}) {
    const operation=method+' '+path;
    const spec=contract.operations.get(operation);
    assert.ok(spec,'Call must match a P07 OpenAPI operation: '+operation);
    const {actor,hospital,params={},query={},body,idempotency,invalidRequest=false,expected,code,headers:extraHeaders={}}=options;
    const url=requireLocal(new URL(path.replace(/\{([^}]+)\}/g,(_,name)=>{
      assert.ok(Object.hasOwn(params,name),'Missing route parameter '+name);
      return encodeURIComponent(params[name]);
    }),origin),'http:');
    const wireQuery=Object.fromEntries(Object.entries(query).map(([key,value])=>[key,String(value)]));
    for (const [key,value] of Object.entries(wireQuery)) url.searchParams.set(key,value);
    const requestId=randomUUID();
    const headers=new Headers({'x-request-id':requestId,accept:'application/json',...extraHeaders});
    if (actor) headers.set('authorization','Bearer '+actor.token);
    if (hospital) headers.set('x-hospital-id',hospital);
    if (spec.parameters.some(param=>param.in==='header' && param.name.toLowerCase()==='idempotency-key') && idempotency!==null) {
      headers.set('idempotency-key',idempotency??randomUUID());
    }
    if (body!==undefined && !headers.has('content-type')) headers.set('content-type','application/json');
    if (!invalidRequest) contract.validateRequest(spec,params,wireQuery,headers,body);
    const response=await fetch(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      signal:AbortSignal.timeout(6500)});
    const recorded={operation,status:response.status,expectedStatus:expected,expectedError:code,
      requestValidated:!invalidRequest,correlation:response.headers.get('x-request-id')===requestId,
      cacheControl:response.headers.get('cache-control')==='no-store'?'no-store':undefined};
    const statuses=coverage.get(operation)??new Map();
    const counts=statuses.get(response.status)??{observed:0,validated:0};
    counts.observed++;
    statuses.set(response.status,counts);
    coverage.set(operation,statuses);
    evidence.push(recorded);
    const text=await response.text();
    const media=response.headers.get('content-type')??'';
    const content=text ? media.includes('json') ? JSON.parse(text) : text : undefined;
    recorded.errorCode=safeCode(content?.error?.code??content?.code);
    if (Array.isArray(content?.data)) recorded.rowCount=content.data.length;
    contract.validateResponse(spec,response,content);
    counts.validated++;
    recorded.responseValidated=true;
    if (expected!==undefined) assert.equal(response.status,expected,operation+' returned '+response.status+' instead of '+expected+' ('+(recorded.errorCode??'no error code')+').');
    if (code) assert.equal(recorded.errorCode,code,operation+' returned an unexpected error code.');
    const envelopeRequestId=content?.meta?.requestId;
    if (envelopeRequestId!==undefined) assert.equal(envelopeRequestId,requestId,'Envelope correlation did not match.');
    return {status:response.status,body:content,data:content?.data,meta:content?.meta,headers:response.headers,requestId};
  };
}
