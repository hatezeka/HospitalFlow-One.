import assert from 'node:assert/strict';
import { syntheticId } from './util.mjs';

function hospital(label) {
  return Object.fromEntries(['id','building','floor','ward','room','spareRoom','bed'].map(key=>[key,syntheticId(label+'/'+key)]));
}

const roleNames={
  manager:['HOSPITAL_ADMIN','CLEANER'],peer:['HOSPITAL_ADMIN','CLEANER'],cleaner:['CLEANER'],registrar:['RECEPTIONIST'],
  nurse:['NURSE'],replacement:['NURSE'],unrelated:['NURSE'],head:['HEAD_NURSE'],doctor:['DOCTOR'],
  patient:['PATIENT'],dual:['PATIENT','NURSE'],roleless:[],foreign:['HOSPITAL_ADMIN','CLEANER'],foreignDoctor:['DOCTOR'],foreignPatient:['PATIENT'],
};

function person(name,location,provider) {
  const subject=syntheticId(name+'/subject');
  return {name,subject,token:provider.tokenFor(subject),hospital:location.id,profile:syntheticId(name+'/profile'),
    membership:syntheticId(name+'/membership'),staff:syntheticId(name+'/staff'),roles:roleNames[name]};
}

async function seedHospital(sql,site,code) {
  await sql.query("INSERT INTO hospitalflow.hospitals(id,code,name,timezone) VALUES($1,$2,$3,'UTC')",[site.id,code,'QA01 '+code]);
  await sql.query("INSERT INTO hospitalflow_org.departments(id,hospital_id,code,name) VALUES($1,$2,'QA-WARD','Synthetic ward')",[site.ward,site.id]);
  await sql.query("INSERT INTO hospitalflow_org.buildings(id,hospital_id,code,name) VALUES($1,$2,'QA','Synthetic building')",[site.building,site.id]);
  await sql.query("INSERT INTO hospitalflow_org.floors(id,hospital_id,building_id,floor_number,name) VALUES($1,$2,$3,0,'Synthetic floor')",[site.floor,site.id,site.building]);
  for (const [room,label] of [[site.room,'QA-ROOM'],[site.spareRoom,'QA-SPARE']]) {
    await sql.query("INSERT INTO hospitalflow_org.rooms(id,hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4,'INPATIENT')",[room,site.id,site.floor,label]);
  }
  await sql.query("INSERT INTO hospitalflow_org.beds(id,hospital_id,room_id,code) VALUES($1,$2,$3,'QA-BED')",[site.bed,site.id,site.room]);
}

async function seedPerson(sql,user,site) {
  await sql.query("INSERT INTO hospitalflow_iam.application_profiles(id,auth_user_id,display_name) VALUES($1,$2,$3)",[user.profile,user.subject,'QA01 '+user.name]);
  await sql.query("INSERT INTO hospitalflow_iam.hospital_memberships(id,hospital_id,profile_id,status) VALUES($1,$2,$3,'ACTIVE')",[user.membership,user.hospital,user.profile]);
  const roles=await sql.query('INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id,role_scope) SELECT $1,id,scope FROM hospitalflow_iam.roles WHERE code=ANY($2::text[])',[user.membership,user.roles]);
  assert.equal(roles.rowCount,user.roles.length,'The published role catalogue changed.');
  if (user.roles.some(role=>role!=='PATIENT')) {
    await sql.query('INSERT INTO hospitalflow_care.staff(id,hospital_id,membership_id,staff_code) VALUES($1,$2,$3,$4)',[user.staff,user.hospital,user.membership,'QA-'+user.name.toUpperCase()]);
    await sql.query('INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',[user.hospital,user.staff,site.ward]);
  }
}

export async function prepareFixtures({db,provider}) {
  const home=hospital('home');
  const remote=hospital('remote');
  const actors={};
  const records={};
  const sql=db.migration;
  await sql.query('BEGIN');
  try {
    await seedHospital(sql,home,'QA01-A');
    await seedHospital(sql,remote,'QA01-B');
    for (const name of Object.keys(roleNames)) {
      const site=name.startsWith('foreign')?remote:home;
      actors[name]=person(name,site,provider);
      await seedPerson(sql,actors[name],site);
    }
    for (const [name,owner,clinician] of [['primary',actors.patient,actors.doctor],['second',actors.dual,actors.doctor],['foreign',actors.foreignPatient,actors.foreignDoctor]]) {
      const site=owner.hospital===home.id?home:remote;
      const record={id:syntheticId(name+'/patient'),encounter:syntheticId(name+'/encounter'),hospital:site.id,owner};
      records[name]=record;
      await sql.query('INSERT INTO hospitalflow_care.patients(id,hospital_id,record_code) VALUES($1,$2,$3)',[record.id,site.id,'QA-'+name.toUpperCase()]);
      await sql.query("INSERT INTO hospitalflow_care.encounters(id,hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,$5,'INPATIENT')",
        [record.encounter,site.id,record.id,clinician.staff,'QA-'+name.toUpperCase()]);
      await sql.query("INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN')",[site.id,record.encounter,clinician.staff]);
    }
    records.primary.history=syntheticId('primary/closed');
    await sql.query("INSERT INTO hospitalflow_care.encounters(id,hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type,opened_at) VALUES($1,$2,$3,$4,'QA-HISTORY','OUTPATIENT','2025-02-01T12:00:00Z')",
      [records.primary.history,home.id,records.primary.id,actors.doctor.staff]);
    await sql.query("INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN')",[home.id,records.primary.history,actors.doctor.staff]);
    for (const name of ['nurse','head','dual','replacement']) {
      await sql.query("INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",[home.id,records.primary.encounter,actors[name].staff]);
    }
    await sql.query('COMMIT');
  } catch(error) {
    await sql.query('ROLLBACK');
    throw error;
  }
  const sync=await db.connect('sync');
  try {
    for (const record of Object.values(records)) {
      await sync.query('SELECT hospitalflow_care.verify_patient($1,$2)',[record.hospital,record.id]);
      await sync.query('SELECT hospitalflow_care.set_patient_account($1,$2,$3,true)',[record.hospital,record.id,record.owner.profile]);
    }
  } finally {
    await sync.end();
  }
  async function asRuntime(actor,action) {
      const connection=await db.connect('runtime');
      try {
        await connection.query('BEGIN');
        await connection.query("SELECT set_config('hospitalflow.auth_user_id',$1,true)",[actor.subject]);
        const result=await action(connection);
        await connection.query('COMMIT');
        return result;
      } catch(error) {
        await connection.query('ROLLBACK');
        throw error;
      } finally {
        await connection.end();
      }
  }
  for (const [name,record] of Object.entries(records)) {
    const clinician=name==='foreign'?actors.foreignDoctor:actors.doctor;
    await asRuntime(clinician,session=>session.query("SELECT hospitalflow_care.transition_encounter($1,$2,'ACTIVE')",
      [record.hospital,record.encounter]));
  }
  await asRuntime(actors.doctor,async(session)=>{
    await session.query("SELECT hospitalflow_care.transition_encounter($1,$2,'ACTIVE')",[home.id,records.primary.history]);
    await session.query("SELECT hospitalflow_care.transition_encounter($1,$2,'COMPLETED')",[home.id,records.primary.history]);
  });
  return {home,remote,actors,records,sql,asRuntime};
}
