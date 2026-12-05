import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { baseline, json, loopback, qaBranch, requireLocal, sanitize, sha256 } from './util.mjs';

const database = 'hospitalflow_qa01_test';
const sourceRoot = fileURLToPath(new URL('../../../',import.meta.url));
const checksumFile = fileURLToPath(new URL('../migrations-p07.sha256.json',import.meta.url));
const bindingFile = new URL('./loopback.mjs',import.meta.url).href;

function inheritedEnv() {
  const allowed = new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','PROGRAMFILES','SYSTEMDRIVE','COMSPEC','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','TZ','LANG']);
  return Object.fromEntries(Object.entries(process.env).filter(([name])=>allowed.has(name.toUpperCase())));
}

function run(gates,label,executable,args,options={}) {
  const result=spawnSync(executable,args,{encoding:'utf8',env:inheritedEnv(),windowsHide:true,
    maxBuffer:8*1024*1024,timeout:120_000,...options});
  gates.push({name:label,exitCode:result.status,signal:result.signal ?? undefined});
  console.log('QA01 '+label+' exit='+(result.error?.code ?? result.status));
  if (result.error || result.status!==0) {
    const diagnostic=result.error?.code || sanitize((result.stderr || result.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-4).join(' '));
    throw new Error(label+' failed (exit '+result.status+'): '+diagnostic);
  }
  return result.stdout;
}

function git(...args) {
  const result=spawnSync('git',['-c','safe.directory='+resolve(sourceRoot),...args],{
    cwd:sourceRoot,encoding:'utf8',windowsHide:true,maxBuffer:2*1024*1024,timeout:15000,
    env:{...inheritedEnv(),GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'},
  });
  if (result.error || result.status!==0) throw new Error('Local Git provenance check failed at '+args[0]+' (exit '+result.status+').');
  return result.stdout.trimEnd();
}

function versions() {
  const pgDefault=process.platform==='win32' && process.env.ProgramFiles
    ? join(process.env.ProgramFiles,'PostgreSQL','18','bin') : '';
  const pgBin=process.env.POSTGRES_BIN || pgDefault;
  const gitOpenSsl=process.platform==='win32' && process.env.ProgramFiles
    ? join(process.env.ProgramFiles,'Git','usr','bin','openssl.exe') : '';
  const openssl=process.env.QA01_OPENSSL_BIN || (gitOpenSsl && existsSync(gitOpenSsl) ? gitOpenSsl : 'openssl');
  const bin=name=>pgBin ? join(pgBin,name+(process.platform==='win32'?'.exe':'')) : name;
  return {bin,openssl};
}

function verifyMigrations(backend) {
  const expected=json(checksumFile);
  const root=join(backend,'prisma','migrations');
  const actual=readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>({
    name:entry.name,sha256:sha256(readFileSync(join(root,entry.name,'migration.sql'))),
  })).sort((a,b)=>a.name.localeCompare(b.name));
  assert.equal(actual.length,25);
  assert.deepEqual(actual,expected,'P07 migration bytes differ from the validated registry.');
  return actual;
}

export function checkEnvironment(gates) {
  assert.equal(process.version,'v24.22.1','Use the Node version pinned by the P07 baseline.');
  const head=git('rev-parse','HEAD');
  git('merge-base','--is-ancestor',baseline,head);
  const branch=git('branch','--show-current');
  assert.ok(branch===qaBranch || process.env.QA01_SESSION_BRANCH===branch && branch,'Use an isolated QA checkout.');
  for (const path of [...git('diff','--name-only',baseline).split(/\r?\n/),
    ...git('ls-files','--others','--exclude-standard').split(/\r?\n/)]) {
    assert.ok(!path || path.startsWith('qa/independent/'),'There are changes outside the QA package.');
  }
  const checksums=verifyMigrations(join(sourceRoot,'backend'));
  const tools=versions();
  const version=run(gates,'PostgreSQL 18 prerequisite',tools.bin('pg_ctl'),['--version']).trim();
  assert.match(version,/\b18\.\d+\b/,'A PostgreSQL 18 toolchain is required.');
  run(gates,'OpenSSL prerequisite',tools.openssl,['version']);
  gates.push({name:'P07 ancestry, checkout scope and 25 historical hashes',exitCode:0});
  return {head,branch,checksums,tools,version};
}

function prepareBackend(root,gates) {
  const output=join(root,'backend');
  const input=join(sourceRoot,'backend');
  cpSync(input,output,{recursive:true,filter(source){
    const items=relative(input,source).split(sep);
    return !items.some(name=>name==='node_modules' || name==='dist' || name==='generated' || name==='.git' || name.startsWith('.env'));
  }});
  verifyMigrations(output);
  const lock=readFileSync(join(output,'package-lock.json'));
  assert.equal(sha256(lock),'9bd561386e687c84e8970d42285ac50ce25d43277b97c75b7b3a52b41703c9ef');
  const npm=process.env.npm_execpath;
  assert.ok(npm && existsSync(npm),'Run the harness via npm test.');
  const env={...inheritedEnv(),NODE_ENV:'test',TEST_DATABASE_URL:'postgresql://127.0.0.1:1/hospitalflow_qa01_test',
    npm_config_registry:'https://registry.npmjs.org/',npm_config_fund:'false'};
  if (process.env.QA01_NPM_CACHE) env.npm_config_cache=resolve(process.env.QA01_NPM_CACHE);
  if (process.env.QA01_OFFLINE==='1') env.npm_config_offline='true';
  run(gates,'Backend npm ci from P07 lockfile',process.execPath,[npm,'ci'],{cwd:output,env,timeout:180_000});
  run(gates,'Backend build and Prisma generation',process.execPath,[npm,'run','build'],{cwd:output,env,timeout:180_000});
  assert.ok(existsSync(join(output,'dist','main.js')));
  return output;
}

function listen(server) {
  return new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,loopback,()=>resolve(server.address().port));
  });
}

function closeServer(server) {
  return new Promise((resolve)=>server.close(()=>resolve()));
}

async function reservePort() {
  const server=createServer();
  const port=await listen(server);
  await closeServer(server);
  return port;
}

async function startProvider(root,openssl,gates) {
  const cert=join(root,'provider.pem');
  const key=join(root,'provider-key.pem');
  const config=join(root,'openssl.cnf');
  writeFileSync(config,'[req]\ndistinguished_name=dn\n[dn]\n');
  run(gates,'Synthetic HTTPS certificate',openssl,['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','1',
    '-config',config,'-subj','/CN=HospitalFlow QA01','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert]);
  const signingKey=randomBytes(32);
  const apiKey='sb_publishable_'+randomBytes(24).toString('hex');
  const users=new Map();
  const server=createHttpsServer({key:readFileSync(key),cert:readFileSync(cert)},(request,response)=>{
    response.setHeader('content-type','application/json');
    const authorization=request.headers.authorization ?? '';
    const token=authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const segments=token.split('.');
    let user;
    if (segments.length===3 && users.has(token)) {
      const expected=createHmac('sha256',signingKey).update(segments.slice(0,2).join('.')).digest();
      const supplied=Buffer.from(segments[2],'base64url');
      if (supplied.length===expected.length && timingSafeEqual(supplied,expected)) user=users.get(token);
    }
    if (!user || request.method!=='GET' || request.url!=='/auth/v1/user' || request.headers.apikey!==apiKey) {
      response.statusCode=401;
      response.end(JSON.stringify({error_code:'bad_jwt',msg:'Synthetic credential rejected'}));
      return;
    }
    response.end(JSON.stringify({id:user}));
  });
  const port=await listen(server);
  const origin='https://'+loopback+':'+port;
  requireLocal(origin,'https:');
  function tokenFor(subject,{expiresIn=900,accepted=true}={}) {
    const header={alg:'HS256',typ:'JWT'};
    const claims={sub:subject,iss:origin+'/auth/v1',aud:'authenticated',exp:Math.floor(Date.now()/1000)+expiresIn};
    const prefix=[header,claims].map(item=>Buffer.from(JSON.stringify(item)).toString('base64url')).join('.');
    const token=prefix+'.'+createHmac('sha256',signingKey).update(prefix).digest('base64url');
    if (accepted) users.set(token,subject);
    return token;
  }
  return {cert,apiKey,origin,tokenFor,close:()=>closeServer(server)};
}

function postgresClient(port,user,password,name=database) {
  return new pg.Client({host:loopback,port,user,password,database:name,connectionTimeoutMillis:3000,statement_timeout:12000});
}

async function connected(port,user,password,name) {
  const client=postgresClient(port,user,password,name);
  await client.connect();
  return client;
}

async function provision(root,backend,checksums,bin,gates,cleanup) {
  const data=join(root,'postgres');
  const port=await reservePort();
  const passwordFile=join(root,'init-secret');
  const adminPassword=randomBytes(24).toString('hex');
  const users={migration:'hf_qa01_migration',runtime:'hospitalflow_runtime',sync:'hospitalflow_identity_sync',worker:'hospitalflow_notification_worker'};
  const passwords=Object.fromEntries(Object.keys(users).map(role=>[role,randomBytes(24).toString('hex')]));
  writeFileSync(passwordFile,adminPassword+'\n',{mode:0o600,flag:'wx'});
  try {
    run(gates,'PostgreSQL initdb',bin('initdb'),['-D',data,'-U','hf_qa01_admin','-A','scram-sha-256','--pwfile',passwordFile,'--no-locale','-E','UTF8']);
  } finally {
    rmSync(passwordFile,{force:true});
  }
  appendFileSync(join(data,'postgresql.conf'),"\nlisten_addresses = '127.0.0.1'\nport = "+port+"\nunix_socket_directories = ''\n");
  const log=join(root,'pg.log');
  cleanup.push(()=>{
    if (existsSync(join(data,'postmaster.pid'))) {
      run(gates,'PostgreSQL shutdown',bin('pg_ctl'),['-D',data,'-m','fast','-w','-t','15','stop'],{stdio:'ignore',timeout:20000});
    }
  });
  try {
    run(gates,'PostgreSQL starts on loopback',bin('pg_ctl'),['-D',data,'-l',log,'-w','-t','15','start'],
      {stdio:'ignore',timeout:20000});
  } catch (error) {
    const detail=existsSync(log) ? sanitize(readFileSync(log,'utf8').trim().split(/\r?\n/).slice(-5).join(' ')) : '';
    throw new Error(error.message+(detail?' PostgreSQL: '+detail:''));
  }
  const admin=await connected(port,'hf_qa01_admin',adminPassword,'postgres');
  try {
    for (const [role,user] of Object.entries(users)) {
      await admin.query('CREATE ROLE '+user+' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '+pg.escapeLiteral(passwords[role]));
    }
    await admin.query('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN');
    await admin.query('CREATE DATABASE '+database);
    await admin.query('REVOKE ALL ON DATABASE '+database+' FROM PUBLIC');
    await admin.query('GRANT CONNECT ON DATABASE '+database+' TO '+Object.values(users).join(','));
    await admin.query('GRANT CREATE ON DATABASE '+database+' TO '+users.migration);
  } finally {
    await admin.end();
  }
  const connect=async(role)=>{
    assert.ok(Object.hasOwn(users,role),'Unknown synthetic principal.');
    return connected(port,users[role],passwords[role]);
  };
  const connection=(role)=>requireLocal('postgresql://'+users[role]+':'+passwords[role]+'@'+loopback+':'+port+'/'+database,'postgresql:').href;
  const migration=await connect('migration');
  cleanup.push(()=>migration.end());
  const {rows:[target]}=await migration.query("SELECT current_database() AS db, current_user AS actor, host(inet_server_addr()) AS address, current_setting('server_version_num')::integer AS version");
  assert.ok(target.db===database && target.actor===users.migration && target.address===loopback && Math.floor(target.version/10000)===18);
  const prisma=join(backend,'node_modules','prisma','build','index.js');
  const env={...inheritedEnv(),NODE_ENV:'test',TEST_DATABASE_URL:connection('migration')};
  run(gates,'Prisma deployment to verified QA cluster',process.execPath,[prisma,'migrate','deploy'],{cwd:backend,env});
  const {rows}=await migration.query('SELECT migration_name AS name, checksum AS sha256 FROM hospitalflow_meta._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name');
  assert.deepEqual(rows,checksums,'Applied migration checksums differ from the P07 registry.');
  const runtime=await connect('runtime');
  try {
    const {rows:[role]}=await runtime.query('SELECT current_user AS name, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname=current_user');
    assert.deepEqual(role,{name:'hospitalflow_runtime',rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false});
  } finally {
    await runtime.end();
  }
  gates.push({name:'Applied migration hashes and least-privilege runtime identity',exitCode:0});
  return {migration,connect,runtimeUrl:connection('runtime')};
}

async function startApplication(backend,provider,db,gates,cleanup) {
  const port=await reservePort();
  const env={...inheritedEnv(),NODE_ENV:'production',PORT:String(port),DATABASE_URL:db.runtimeUrl,
    DATABASE_POOL_MAX:'4',SUPABASE_URL:provider.origin,SUPABASE_PUBLISHABLE_KEY:provider.apiKey,
    NODE_EXTRA_CA_CERTS:provider.cert,API_CURSOR_SIGNING_KEY:randomBytes(32).toString('base64url')};
  const app=spawn(process.execPath,['--import',bindingFile,'dist/main.js'],{
    cwd:backend,env,windowsHide:true,stdio:['ignore','ignore','pipe'],
  });
  let diagnostics='';
  app.stderr.on('data',(data)=>{diagnostics=(diagnostics+data.toString()).slice(-3500);});
  let startupError;
  app.once('error',(error)=>{startupError=error;});
  const exit=new Promise(resolve=>app.once('close',(code,signal)=>resolve({code,signal})));
  cleanup.push(async()=>{
    if (app.exitCode===null && app.signalCode===null) app.kill('SIGTERM');
    const result=await exit;
    gates.push({name:'Backend shutdown',exitCode:result.code,signal:result.signal});
  });
  const origin='http://'+loopback+':'+port;
  for (let attempt=0;attempt<80;attempt++) {
    if (startupError || app.exitCode!==null || app.signalCode!==null) {
      throw new Error('Backend start failed: '+sanitize(startupError?.code || diagnostics || app.exitCode));
    }
    let ready=false;
    try {
      const response=await fetch(origin+'/health/ready',{signal:AbortSignal.timeout(500),redirect:'error'});
      ready=response.status===200;
      await response.body?.cancel();
    } catch {
      // The listener and pool are allowed to initialize before the fixed deadline.
    }
    if (ready) {
      gates.push({name:'Production HTTP backend readiness',exitCode:0});
      return origin;
    }
    await new Promise(resolve=>setTimeout(resolve,125));
  }
  throw new Error('The local production-mode backend missed its readiness deadline: '+sanitize(diagnostics));
}

export async function startSystem(environment,gates) {
  const location=mkdtempSync(join(tmpdir(),'hospitalflow-qa01-run-'));
  const stack=[];
  async function close() {
    let failure;
    for (const release of stack.reverse()) {
      try { await release(); } catch (error) { failure ??=error; }
    }
    stack.length=0;
    const owned=relative(tmpdir(),location);
    assert.ok(owned===basename(location) && owned.startsWith('hospitalflow-qa01-run-'));
    if (!failure) rmSync(location,{recursive:true,force:true,maxRetries:3});
    if (failure) throw failure;
  }
  try {
    const backend=prepareBackend(location,gates);
    const db=await provision(location,backend,environment.checksums,environment.tools.bin,gates,stack);
    const provider=await startProvider(location,environment.tools.openssl,gates);
    stack.push(provider.close);
    const origin=await startApplication(backend,provider,db,gates,stack);
    return {db,provider,origin,close};
  } catch (error) {
    await close().catch(()=>gates.push({name:'Failure cleanup',exitCode:1}));
    throw error;
  }
}
