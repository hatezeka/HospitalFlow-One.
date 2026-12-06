import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';

export type CleaningActor = {
  subject: string;
  profileId: string;
  membershipId: string;
  staffId: string;
};

export async function seedCleaningData(owner: Client, runtime: Client) {
  let serial = 0;
  const code = () => 'P10-' + ++serial;
  const id = async (sql: string, params: unknown[] = []) =>
    (await owner.query<{ id: string }>(sql, params)).rows[0].id;

  const hospital = await id(
    "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P10','Synthetic hospital','Europe/Berlin') RETURNING id",
  );
  const foreignHospital = await id(
    "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES('P10-SENDER','Synthetic hospital','UTC') RETURNING id",
  );
  const departmentFor = (h: string) =>
    id(
      "INSERT INTO hospitalflow_org.departments(hospital_id,code,name) VALUES($1,$2,'Synthetic department') RETURNING id",
      [h, code()],
    );
  const department = await departmentFor(hospital);
  const otherDepartment = await departmentFor(hospital);
  const foreignDepartment = await departmentFor(foreignHospital);
  const building = await id(
    "INSERT INTO hospitalflow_org.buildings(hospital_id,code,name) VALUES($1,$2,'Synthetic building') RETURNING id",
    [hospital, code()],
  );
  const floor = await id(
    "INSERT INTO hospitalflow_org.floors(hospital_id,building_id,floor_number,name) VALUES($1,$2,0,'Synthetic floor') RETURNING id",
    [hospital, building],
  );

  async function actor(
    roles: string[],
    dept?: string,
    h = hospital,
  ): Promise<CleaningActor> {
    const subject = randomUUID();
    const profileId = await id(
      "INSERT INTO hospitalflow_iam.application_profiles(auth_user_id,display_name) VALUES($1,'Synthetic actor') RETURNING id",
      [subject],
    );
    const membershipId = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profileId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=ANY($2::text[]) AND scope='HOSPITAL'",
      [membershipId, roles],
    );
    const staffId = roles.includes('PATIENT')
      ? ''
      : await id(
          'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
          [h, membershipId, code()],
        );
    if (dept)
      await owner.query(
        'INSERT INTO hospitalflow_care.staff_department_assignments(hospital_id,staff_id,department_id) VALUES($1,$2,$3)',
        [h, staffId, dept],
      );
    return { subject, profileId, membershipId, staffId };
  }

  async function room(dept: string, type: string) {
    const roomId = await id(
      'INSERT INTO hospitalflow_org.rooms(hospital_id,floor_id,code,room_type) VALUES($1,$2,$3,$4) RETURNING id',
      [hospital, floor, code(), type],
    );
    await owner.query(
      'INSERT INTO hospitalflow_org.room_assignments(hospital_id,room_id,department_id) VALUES($1,$2,$3)',
      [hospital, roomId, dept],
    );
    return roomId;
  }

  const auditor = await actor(['HOSPITAL_ADMIN']);
  const supervisor = await actor(['CLEANING_SUPERVISOR'], department);
  const worker = await actor(['CLEANER'], department);
  const colleague = await actor(['CLEANER'], department);
  const outsider = await actor(['CLEANER'], otherDepartment);
  const nurse = await actor(['NURSE'], department);
  const unrelatedNurse = await actor(['NURSE'], department);
  const sender = await actor(
    ['EMERGENCY_DISPATCHER'],
    foreignDepartment,
    foreignHospital,
  );
  const roomId = await room(department, 'INPATIENT');
  const otherRoomId = await room(otherDepartment, 'INPATIENT');
  const emergencyRoomId = await room(department, 'EMERGENCY_TREATMENT');
  const patientRoom2 = await room(department, 'INPATIENT');

  async function admitted(who: CleaningActor, wardRoom: string) {
    const patientId = await id(
      "INSERT INTO hospitalflow_care.patients(hospital_id,record_code,identity_status,verified_at) VALUES($1,$2,'VERIFIED',CURRENT_TIMESTAMP) RETURNING id",
      [hospital, code()],
    );
    const linkId = await id(
      'INSERT INTO hospitalflow_care.patient_account_links(hospital_id,patient_id,profile_id) VALUES($1,$2,$3) RETURNING id',
      [hospital, patientId, who.profileId],
    );
    const bedId = await id(
      'INSERT INTO hospitalflow_org.beds(hospital_id,room_id,code) VALUES($1,$2,$3) RETURNING id',
      [hospital, wardRoom, code()],
    );
    const encounterId = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'INPATIENT') RETURNING id",
      [hospital, patientId, nurse.staffId, code()],
    );
    await owner.query(
      "UPDATE hospitalflow_care.encounters SET status='ACTIVE' WHERE id=$1",
      [encounterId],
    );
    const encounterLocationId = await id(
      'INSERT INTO hospitalflow_care.encounter_locations(hospital_id,encounter_id,department_id,room_id,bed_id) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [hospital, encounterId, department, wardRoom, bedId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'NURSE')",
      [hospital, encounterId, nurse.staffId],
    );
    return {
      ...who,
      patientId,
      linkId,
      encounterId,
      encounterLocationId,
      bedId,
      roomId: wardRoom,
    };
  }

  const patient = await admitted(await actor(['PATIENT']), roomId);
  const otherPatient = await admitted(await actor(['PATIENT']), patientRoom2);

  async function invoke(who: CleaningActor, sql: string, params: unknown[]) {
    await runtime.query('BEGIN');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [who.subject],
      );
      const { rows } = await runtime.query<{ id: string }>(sql, params);
      await runtime.query('COMMIT');
      return rows[0].id;
    } catch (error) {
      await runtime.query('ROLLBACK');
      throw error;
    }
  }

  const location = (roomKey: string, kind = 'ROOM') =>
    invoke(
      auditor,
      'SELECT hospitalflow_cleaning.configure_location($1,$2,$3::hospitalflow_cleaning.location_kind,$4,$5) AS id',
      [hospital, roomKey, kind, code(), randomUUID()],
    );
  const locationId = await location(roomId);
  const otherLocationId = await location(otherRoomId);
  await location(patientRoom2);
  const emergencyLocationId = await location(emergencyRoomId);
  const bathroomId = await location(roomId, 'BATHROOM');
  const category = (categoryCode: string, kind: string) =>
    invoke(
      auditor,
      "SELECT hospitalflow_cleaning.configure_category($1,$2::hospitalflow_cleaning.category_code,'Synthetic cleaning category',$3::hospitalflow_cleaning.location_kind,$4) AS id",
      [hospital, categoryCode, kind, randomUUID()],
    );
  const categoryId = await category('ROOM_CLEANING', 'ROOM');
  const bathroomCategoryId = await category('BATHROOM_CLEANING', 'BATHROOM');
  const templateId = await invoke(
    auditor,
    'SELECT hospitalflow_cleaning.configure_checklist($1,$2,$3,$4,$5) AS id',
    [hospital, categoryId, 'P10-CHECK', 'Synthetic checklist', randomUUID()],
  );
  const steps = [
    { code: 'P10-STEP-A', label: 'Synthetic required item', mandatory: true },
    { code: 'P10-STEP-B', label: 'Synthetic optional item', mandatory: false },
  ];
  const revisionId = await invoke(
    auditor,
    'SELECT hospitalflow_cleaning.publish_checklist($1,$2,$3::jsonb,0,$4) AS id',
    [hospital, templateId, JSON.stringify(steps), randomUUID()],
  );
  const historicRequestId = await invoke(
    supervisor,
    "SELECT hospitalflow_cleaning.create_request($1,$2,$3,'OPERATIONAL',NULL,$4) AS id",
    [hospital, categoryId, locationId, randomUUID()],
  );
  const historicTask = (
    await owner.query<{ task_id: string }>(
      'SELECT task_id FROM hospitalflow_cleaning.request_details WHERE request_id=$1',
      [historicRequestId],
    )
  ).rows[0].task_id;
  await invoke(
    supervisor,
    'SELECT hospitalflow_cleaning.assign_task($1,$2,$3,false,0,$4) AS id',
    [hospital, historicTask, worker.staffId, randomUUID()],
  );

  async function seedRelatedState() {
    const assetCategory = await id(
      "INSERT INTO hospitalflow_equipment.categories(hospital_id,code,name) VALUES($1,'GENERAL_HOSPITAL_EQUIPMENT','Synthetic fixture') RETURNING id",
      [hospital],
    );
    const asset = await id(
      "INSERT INTO hospitalflow_equipment.assets(hospital_id,category_id,steward_department_id,asset_code,display_name,condition) VALUES($1,$2,$3,'P10-EQUIPMENT','Synthetic fixture','UNDER_MAINTENANCE') RETURNING id",
      [hospital, assetCategory, department],
    );
    const type = await id(
      "INSERT INTO hospitalflow_ambulance.fleet_types(hospital_id,code,label) VALUES($1,'P10-TYPE','Synthetic fleet') RETURNING id",
      [hospital],
    );
    const vehicle = await id(
      "INSERT INTO hospitalflow_ambulance.vehicles(hospital_id,type_id,fleet_code,label,availability) VALUES($1,$2,'P10-VEHICLE','Synthetic fleet','MAINTENANCE') RETURNING id",
      [hospital, type],
    );
    const incident = await id(
      "INSERT INTO hospitalflow_emergency.cases(hospital_id,reference,opened_by_staff_id) VALUES($1,'P10-INCIDENT',$2) RETURNING id",
      [foreignHospital, sender.staffId],
    );
    const scene = await id(
      "INSERT INTO hospitalflow_emergency.incident_locations(hospital_id,case_id,staff_id,revision,source) VALUES($1,$2,$3,0,'UNKNOWN') RETURNING id",
      [foreignHospital, incident, sender.staffId],
    );
    const mission = await id(
      "INSERT INTO hospitalflow_ambulance.missions(hospital_id,reference,created_by_staff_id) VALUES($1,'P10-MISSION',$2) RETURNING id",
      [foreignHospital, sender.staffId],
    );
    await owner.query(
      'INSERT INTO hospitalflow_emergency.case_missions(mission_id,hospital_id,case_id,location_id,staff_id) VALUES($1,$2,$3,$4,$5)',
      [mission, foreignHospital, incident, scene, sender.staffId],
    );
    const destination = await id(
      'INSERT INTO hospitalflow_ambulance.destinations(hospital_id,mission_id,receiving_hospital_id,staff_id,mission_version) VALUES($1,$2,$3,$4,1) RETURNING id',
      [foreignHospital, mission, hospital, sender.staffId],
    );
    await owner.query(
      "INSERT INTO hospitalflow_emergency.receiving_units(hospital_id,department_id,staff_id,room_type,specialist_required) VALUES($1,$2,$3,'EMERGENCY_TREATMENT',false)",
      [hospital, department, auditor.staffId],
    );
    const incoming = await id(
      'INSERT INTO hospitalflow_emergency.incoming_cases(hospital_id,department_id,sender_hospital_id,case_id,mission_id,destination_id,sender_staff_id) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [
        hospital,
        department,
        foreignHospital,
        incident,
        mission,
        destination,
        sender.staffId,
      ],
    );
    const reservation = await id(
      'INSERT INTO hospitalflow_emergency.room_reservations(hospital_id,incoming_id,room_id,staff_id) VALUES($1,$2,$3,$4) RETURNING id',
      [hospital, incoming, emergencyRoomId, auditor.staffId],
    );
    return async () =>
      (
        await owner.query<{
          bed: object;
          location: object;
          reservation: object;
          asset: object;
          ambulance: object;
          custodyRecords: number;
        }>(
          `
      SELECT to_jsonb(b) bed,to_jsonb(el) location,to_jsonb(rr) reservation,to_jsonb(a) asset,to_jsonb(v) ambulance,
        (SELECT count(*)::int FROM hospitalflow_transport.requests t WHERE t.hospital_id=$6 AND t.encounter_id=$7) "custodyRecords"
      FROM hospitalflow_org.beds b
      JOIN hospitalflow_care.encounter_locations el ON el.hospital_id=b.hospital_id AND el.bed_id=b.id AND el.ended_at IS NULL
      JOIN hospitalflow_emergency.room_reservations rr ON rr.hospital_id=b.hospital_id AND rr.id=$2
      JOIN hospitalflow_equipment.assets a ON a.hospital_id=b.hospital_id AND a.id=$3
      JOIN hospitalflow_ambulance.vehicles v ON v.hospital_id=b.hospital_id AND v.id=$4
      WHERE b.id=$1 AND el.id=$5
    `,
          [
            patient.bedId,
            reservation,
            asset,
            vehicle,
            patient.encounterLocationId,
            hospital,
            patient.encounterId,
          ],
        )
      ).rows[0];
  }

  return {
    hospital,
    foreignHospital,
    department,
    otherDepartment,
    locationId,
    otherLocationId,
    bathroomId,
    emergencyLocationId,
    categoryId,
    bathroomCategoryId,
    patient,
    otherPatient,
    nurse,
    unrelatedNurse,
    auditor,
    supervisor,
    worker,
    colleague,
    outsider,
    actor,
    steps,
    templateId,
    revisionId,
    historicRequestId,
    historicTask,
    seedRelatedState,
  };
}
