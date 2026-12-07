import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from 'pg';
import { AuthorizationService } from '../../src/modules/authorization/authorization.service.js';
import { DatabaseService } from '../../src/modules/database/database.service.js';
import { useHospitalTransaction } from '../../src/modules/hospital-context/hospital-context.service.js';
import { startContextualHttp } from '../support/contextual-http.js';
import { integrationCatalog } from './integration-catalog.js';
import {
  ownHospitalMembershipMigration,
  patientSelfAccessMigration,
  roles,
  runPrisma,
  startPostgres,
} from './postgres-fixture.js';

describe('Patient self-access and professional context on isolated PostgreSQL 18', () => {
  let fixture: Awaited<ReturnType<typeof startPostgres>>;
  let owner: Client;
  let sync: Client;
  let runtime: Client;
  let http: Awaited<ReturnType<typeof startContextualHttp>>;

  async function id(sql: string, params: unknown[] = []) {
    return (await owner.query<{ id: string }>(sql, params)).rows[0].id;
  }

  function code() {
    return randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
  }

  function hospital() {
    return id(
      "INSERT INTO hospitalflow.hospitals(code,name,timezone) VALUES($1,'Synthetic Care hospital','UTC') RETURNING id",
      [code()],
    );
  }

  async function actor(h: string, ...roleCodes: string[]) {
    const subject = randomUUID();
    const [profile] = (
      await sync.query<{ id: string }>(
        "SELECT hospitalflow_iam.provision_verified_profile($1::uuid, 'Synthetic verified actor') AS id",
        [subject],
      )
    ).rows;
    const member = await id(
      "INSERT INTO hospitalflow_iam.hospital_memberships(hospital_id,profile_id,status) VALUES($1,$2,'ACTIVE') RETURNING id",
      [h, profile.id],
    );
    const granted = await owner.query(
      'INSERT INTO hospitalflow_iam.membership_roles(membership_id,role_id) SELECT $1,id FROM hospitalflow_iam.roles WHERE code=ANY($2::text[])',
      [member, roleCodes],
    );
    expect(granted.rowCount).toBe(roleCodes.length);
    return { id: subject, h, profile: profile.id, member };
  }

  function patient(h: string) {
    return id(
      'INSERT INTO hospitalflow_care.patients(hospital_id,record_code) VALUES($1,$2) RETURNING id',
      [h, code()],
    );
  }

  async function setLink(
    client: Client,
    signed: Awaited<ReturnType<typeof actor>>,
    key: string,
    active: boolean,
  ) {
    const [row] = (
      await client.query<{ linked: boolean }>(
        'SELECT hospitalflow_care.set_patient_account($1::uuid,$2::uuid,$3::uuid,$4::boolean) AS linked',
        [signed.h, key, signed.profile, active],
      )
    ).rows;
    expect(row.linked).toBe(true);
  }

  async function verifiedLink(
    signed: Awaited<ReturnType<typeof actor>>,
    key: string,
  ) {
    const [row] = (
      await sync.query<{ verified: boolean }>(
        'SELECT hospitalflow_care.verify_patient($1::uuid,$2::uuid) AS verified',
        [signed.h, key],
      )
    ).rows;
    expect(row.verified).toBe(true);
    await setLink(sync, signed, key, true);
  }

  async function assignedCare(
    signed: Awaited<ReturnType<typeof actor>>,
    key: string,
  ) {
    const staff = await id(
      'INSERT INTO hospitalflow_care.staff(hospital_id,membership_id,staff_code) VALUES($1,$2,$3) RETURNING id',
      [signed.h, signed.member, code()],
    );
    const encounter = await id(
      "INSERT INTO hospitalflow_care.encounters(hospital_id,patient_id,registered_by_staff_id,encounter_code,encounter_type) VALUES($1,$2,$3,$4,'OUTPATIENT') RETURNING id",
      [signed.h, key, staff, code()],
    );
    const assignment = await id(
      "INSERT INTO hospitalflow_care.care_team_assignments(hospital_id,encounter_id,staff_id,kind) VALUES($1,$2,$3,'PHYSICIAN') RETURNING id",
      [signed.h, encounter, staff],
    );
    return { encounter, staff, assignment };
  }

  async function startSubject(
    client: Client,
    subject: string,
    isolation:
      'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE' = 'READ COMMITTED',
  ) {
    await client.query('BEGIN ISOLATION LEVEL ' + isolation);
    await client.query(
      "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
      [subject],
    );
  }

  async function asRuntime<T>(
    subject: string,
    work: (connection: Client) => Promise<T>,
  ): Promise<T> {
    await startSubject(runtime, subject);
    try {
      return await work(runtime);
    } finally {
      await runtime.query('ROLLBACK');
    }
  }

  async function history() {
    return (
      await owner.query<{ migration_name: string; checksum: string }>(`
      SELECT migration_name, checksum FROM hospitalflow_meta._prisma_migrations
      WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
    `)
    ).rows;
  }

  let dual: {
    signed: Awaited<ReturnType<typeof actor>>;
    own: string;
    other: string;
    otherOwner: Awaited<ReturnType<typeof actor>>;
    care: Awaited<ReturnType<typeof assignedCare>>;
  };

  async function dualContext(h: string) {
    const signed = await actor(h, 'PATIENT', 'DOCTOR');
    const own = await patient(h);
    const other = await patient(h);
    await verifiedLink(signed, own);
    const otherOwner = await actor(h, 'PATIENT');
    await verifiedLink(otherOwner, other);
    const care = await assignedCare(signed, other);
    return { signed, own, other, otherOwner, care };
  }

  async function captureBaseline() {
    const { signed, own, other, care } = dual;
    return asRuntime(signed.id, async (tx) => {
      const [flags] = (
        await tx.query(
          `SELECT
        current_user AS principal,
        hospitalflow_iam.has_hospital_permission($1::uuid, 'identity.membership.read.self') AS self_permission,
        hospitalflow_iam.has_hospital_permission($1::uuid, 'patient.record.read.assigned') AS assigned_permission,
        has_table_privilege(current_user, 'hospitalflow_care.patient_account_links', 'SELECT') AS links,
        has_function_privilege(current_user, 'hospitalflow_workflow.linked_patient(uuid,uuid)', 'EXECUTE') AS own_helper,
        to_regprocedure('hospitalflow_care.own_verified_patient_context(uuid,uuid)') IS NULL AS routine_absent
      `,
          [signed.h],
        )
      ).rows;
      const visible = (
        await tx.query<{ id: string }>(
          'SELECT id FROM hospitalflow_care.patients WHERE hospital_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',
          [signed.h, [own, other]],
        )
      ).rows;
      const professional = (
        await tx.query<{ patient_id: string }>(
          'SELECT patient_id FROM hospitalflow_care.encounters WHERE hospital_id=$1 AND id=$2',
          [signed.h, care.encounter],
        )
      ).rows;
      return { flags, visible, professional };
    });
  }

  async function readSelf(client: Client, h: string, key: string) {
    return (
      await client.query<{ patient_id: string }>(
        'SELECT patient_id FROM hospitalflow_care.own_verified_patient_context($1::uuid,$2::uuid)',
        [h, key],
      )
    ).rows;
  }

  async function preservedRecords(h: string) {
    const [row] = (
      await owner.query(
        `SELECT
      (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM hospitalflow_care.patients p WHERE p.hospital_id=$1) AS patients,
      (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM hospitalflow_care.patient_account_links l WHERE l.hospital_id=$1) AS links,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_care.encounters e WHERE e.hospital_id=$1) AS encounters,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM hospitalflow_care.care_team_assignments a WHERE a.hospital_id=$1) AS assignments,
      (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM hospitalflow_care.care_events e WHERE e.hospital_id=$1) AS audit
    `,
        [h],
      )
    ).rows;
    return row;
  }

  async function pid(client: Client) {
    const [row] = (
      await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
    ).rows;
    return row.pid;
  }

  async function assertBlocked(waiter: number, locker: number) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const [row] = (
        await owner.query<{ blocked: boolean }>(
          'SELECT $2::integer = ANY(pg_blocking_pids($1::integer)) AS blocked',
          [waiter, locker],
        )
      ).rows;
      if (row.blocked) return;
      await delay(20);
    }
    throw new Error('No authorization lock wait was observed.');
  }

  let baseline: Awaited<ReturnType<typeof captureBaseline>>;
  let legacyHistory: Awaited<ReturnType<typeof history>>;
  let legacyCatalog: Awaited<ReturnType<typeof integrationCatalog>>;
  let legacyData: Awaited<ReturnType<typeof preservedRecords>>;
  let upgradedData: Awaited<ReturnType<typeof preservedRecords>>;
  let upgradedHistory: Awaited<ReturnType<typeof history>>;
  let repeatedDeploy: string;
  let migration21Config: string;

  beforeAll(async () => {
    fixture = await startPostgres('hospitalflow_p030501_test');
    owner = await fixture.connect(roles.migration);
    sync = await fixture.connect(roles.sync);
    runtime = await fixture.connect(roles.runtime);
    const legacy = await fixture.stageMigrations('own-hospital-membership');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', legacy]);
    dual = await dualContext(await hospital());
    legacyHistory = await history();
    baseline = await captureBaseline();
    legacyCatalog = await integrationCatalog(owner);
    legacyData = await preservedRecords(dual.signed.h);
    migration21Config = await fixture.stageMigrations('patient-self-access');
    await runPrisma(fixture, owner, ['migrate', 'deploy', '--config', migration21Config]);
    upgradedHistory = await history();
    upgradedData = await preservedRecords(dual.signed.h);
    repeatedDeploy = (await runPrisma(fixture, owner, [
      'migrate', 'deploy', '--config', migration21Config,
    ])).stdout;
    http = await startContextualHttp(fixture.urlFor(roles.runtime));
  });

  afterAll(async () => {
    try {
      await http?.close();
    } finally {
      await fixture?.stop();
    }
  });

  it('records the migration-20 combined patient RLS decision for two legitimate relationships', () => {
    expect(legacyHistory).toHaveLength(20);
    expect(legacyHistory.at(-1)).toEqual({
      migration_name: ownHospitalMembershipMigration,
      checksum:
        '567803fd609b1762412529193b04ba17ab26e7f8c0cc17047327b2a93010842e',
    });
    expect(baseline).toEqual({
      flags: {
        principal: roles.runtime,
        self_permission: true,
        assigned_permission: true,
        links: false,
        own_helper: false,
        routine_absent: true,
      },
      visible: [dual.own, dual.other].sort().map((key) => ({ id: key })),
      professional: [{ patient_id: dual.other }],
    });
  });

  it('upgrades migration 20 without changing linked patients, Care assignments or historical records and repeats deploy', async () => {
    expect(upgradedHistory).toHaveLength(21);
    expect(upgradedHistory.slice(0, 20)).toEqual(legacyHistory);
    expect(upgradedHistory.at(-1)?.migration_name).toBe(
      patientSelfAccessMigration,
    );
    expect(await history()).toEqual(upgradedHistory);
    expect(upgradedData).toEqual(legacyData);
    expect(repeatedDeploy).toMatch(/No pending migrations to apply/i);
    for (const item of upgradedHistory) {
      const source = await readFile(
        'prisma/migrations/' + item.migration_name + '/migration.sql',
      );
      expect(createHash('sha256').update(source).digest('hex')).toBe(
        item.checksum,
      );
    }
    // Compare the installed historical stage to the Prisma model without
    // changes introduced by subsequent migrations.
    const currentSchema = (await readFile('prisma/schema.prisma', 'utf8')).replaceAll('\r\n', '\n');
    const detailField = /\n  patientAssistanceDetail +WorkflowPatientAssistanceDetail\?\n/;
    const detailModel = /\nmodel WorkflowPatientAssistanceDetail \{\n[\s\S]*?\n\}\n/;
    expect(currentSchema).toMatch(detailField);
    expect(currentSchema).toMatch(detailModel);
    const historicalSchema = migration21Config.replace(/\.config\.mjs$/, '.schema.prisma');
    const contactField = /\n  contact +PatientContact\?\n/;
    const contactModel = /\nmodel PatientContact \{\n[\s\S]*?\n\}\n/;
    const encounterHistoryIndex = /\n  @@index\(\[hospitalId, patientId, openedAt\(sort: Desc\), id\(sort: Desc\)\]\)/;
    const activationEventIndex = /\n  @@index\(\[hospitalId, entity, entityId, createdAt\]\)/;
    const subsequentAdditions = [
      detailField,
      detailModel,
      contactField,
      contactModel,
      encounterHistoryIndex,
      activationEventIndex,
      /\nenum TransportDestinationReservationEnd \{\n[\s\S]*?\n\}\n/,
      /\nmodel TransportDestinationReservation \{\n[\s\S]*?\n\}\n/,
      /\nmodel TransportDestinationRoomFence \{\n[\s\S]*?\n\}\n/,
      /\n  transportDestinationFences +TransportDestinationRoomFence\[\][^\n]*\n/,
      /\n  reservedTransportDestinations +TransportDestinationReservation\[\][^\n]*\n/,
      /\n  endedTransportDestinations +TransportDestinationReservation\[\][^\n]*\n/,
      /\n  destinationReservations +TransportDestinationReservation\[\][^\n]*\n/,
      /\n  @@unique\(\[hospitalId, requestId, revision, destinationRoomId, destinationBedId\], map: "transport_reservation_plan_bed_key"\)/,
      /\n  acknowledgementRequired +Boolean\?[^\n]*\n/,
      /\n  acknowledgementPolicyNumber +Int\?[^\n]*\n/,
      /\n  acknowledgementPolicyOrigin +LaboratoryResultRelease\?[^\n]*\n/,
      /\n  inheritedAcknowledgementPolicies +LaboratoryResultRelease\[\][^\n]*\n/,
    ];
    for (const addition of subsequentAdditions) expect(currentSchema).toMatch(addition);
    await writeFile(
      historicalSchema,
      subsequentAdditions.reduce((schema, addition) => schema.replace(addition, '\n'), currentSchema),
    );
    const diff = await runPrisma(fixture, owner, [
      'migrate',
      'diff',
      '--config',
      migration21Config,
      '--from-config-datasource',
      '--to-schema',
      historicalSchema,
      '--exit-code',
    ]);
    expect(diff.stdout).toMatch(/No difference detected|Empty migration/i);
  });

  it('adds exactly one restricted runtime operation and preserves every existing RLS policy, relation and routine grant', async () => {
    const catalog = await integrationCatalog(owner);
    const isSelf = ({ schema, name }: { schema: string; name: string }) =>
      schema === 'hospitalflow_care' && name === 'own_verified_patient_context';
    expect(catalog.routines.filter(isSelf)).toEqual([
      expect.objectContaining({
        identity: 'target_hospital uuid, target_patient uuid',
        result: 'TABLE(patient_id uuid)',
        definer: true,
        config: ['search_path=pg_catalog, pg_temp'],
        owner: roles.migration,
        runtime: true,
        worker: false,
        sync: false,
        public_execute: false,
        idempotency: false,
        auditsOrPublishes: false,
      }),
    ]);
    expect(catalog.counts.runtime).toBe(408);
    expect({
      ...catalog,
      counts: { ...catalog.counts, runtime: catalog.counts.runtime - 1 },
      routines: catalog.routines.filter((entry) => !isSelf(entry)),
    }).toEqual(legacyCatalog);

    const acl = await owner.query<{
      role: string;
      privilege: string;
      grantable: boolean;
      volatility: string;
      strict: boolean;
    }>(`SELECT COALESCE(r.rolname, 'PUBLIC') AS role, acl.privilege_type AS privilege,
      acl.is_grantable AS grantable, p.provolatile AS volatility, p.proisstrict AS strict
      FROM pg_catalog.pg_proc p CROSS JOIN LATERAL pg_catalog.aclexplode(p.proacl) acl
      LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
      WHERE p.oid='hospitalflow_care.own_verified_patient_context(uuid,uuid)'::regprocedure
      ORDER BY role
    `);
    expect(acl.rows.map((row) => row.role)).toEqual([
      roles.migration,
      roles.runtime,
    ]);
    expect(acl.rows[1]).toEqual({
      role: roles.runtime,
      privilege: 'EXECUTE',
      grantable: false,
      volatility: 'v',
      strict: true,
    });
    for (const role of [
      roles.sync,
      roles.notificationWorker,
      roles.anon,
      roles.authenticated,
      roles.outsider,
    ]) {
      const technical = await fixture.connect(role);
      await expect(
        readSelf(technical, dual.signed.h, dual.own),
      ).rejects.toMatchObject({ code: '42501' });
    }
    await expect(
      runtime.query(
        'SELECT * FROM hospitalflow_care.patient_account_links WHERE patient_id=$1',
        [dual.own],
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('separates self-access and professional access for the same verified HTTPS token and clears the pooled identity', async () => {
    const { signed, own, other, otherOwner, care } = dual;
    const token = http.token(signed.id);
    const get = (path: string, h = signed.h) =>
      http.get(path, signed, h, token);
    const professionalPath = `patients/${other}/encounters/${care.encounter}`;
    const authorization = http.app.get(AuthorizationService);
    const require = authorization.require.bind(authorization);
    const pids = new Set<number>();
    const check = vi
      .spyOn(authorization, 'require')
      .mockImplementation(async (scope, rules) => {
        await require(scope, rules);
        await useHospitalTransaction(scope, signed.h, async (tx) => {
          const [state] = await tx.$queryRaw<
            {
              pid: number;
              subject: string;
              principal: string;
            }[]
          >`SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject, current_user AS principal`;
          expect(state).toMatchObject({
            subject: signed.id,
            principal: roles.runtime,
          });
          pids.add(state.pid);
        });
      });
    try {
      await get(`patients/${own}`).expect(200, { patientId: own });
      const denied = await get(
        `patients/${other}?mode=professional&subject=${otherOwner.id}&profileId=${otherOwner.profile}`,
      ).expect(404);
      expect(denied.body).toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
      await get(`patients/${randomUUID()}`).expect(404, denied.body);
      await get(`patients/${own}/encounters/${care.encounter}`).expect(
        404,
        denied.body,
      );
      await get(professionalPath).expect(200, {
        patientId: other,
        encounterId: care.encounter,
        status: 'REGISTERED',
      });
      expect(await preservedRecords(signed.h)).toEqual(upgradedData);

      await setLink(sync, signed, own, false);
      const revoked = await preservedRecords(signed.h);
      await get(`patients/${own}`).expect(404, denied.body);
      await get(professionalPath).expect(200, {
        patientId: other,
        encounterId: care.encounter,
        status: 'REGISTERED',
      });
      expect(await preservedRecords(signed.h)).toEqual(revoked);
      const [cleared] = await http.app.get(DatabaseService).transaction(
        (tx) =>
          tx.$queryRaw<
            { pid: number; subject: string | null; principal: string }[]
          >`
          SELECT pg_backend_pid() AS pid, hospitalflow_iam.auth_subject() AS subject, current_user AS principal
        `,
      );
      expect(pids).toEqual(new Set([cleared.pid]));
      expect(cleared).toMatchObject({
        subject: null,
        principal: roles.runtime,
      });
    } finally {
      check.mockRestore();
    }
  });

  it('preserves the linked patient path after the separate professional assignment is ended', async () => {
    const { signed, own, other, care } = await dualContext(await hospital());
    const encounter = `patients/${other}/encounters/${care.encounter}`;
    const token = http.token(signed.id);
    await http.get(encounter, signed, signed.h, token).expect(200);
    await owner.query(
      'UPDATE hospitalflow_care.care_team_assignments SET ended_at=GREATEST(clock_timestamp(),started_at) WHERE id=$1',
      [care.assignment],
    );
    await http.get(encounter, signed, signed.h, token).expect(404);
    await http
      .get(`patients/${own}`, signed, signed.h, token)
      .expect(200, { patientId: own });
    await http.get(`patients/${other}`, signed, signed.h, token).expect(404);
  });

  it('denies a missing link, rejects linkage of an unverified patient and binds both UUID arguments to the selected hospital', async () => {
    const h = await hospital();
    const foreign = await hospital();
    const signed = await actor(h, 'PATIENT');
    const temporary = await patient(h);
    const verified = await patient(h);
    const elsewhere = await patient(foreign);

    await expect(setLink(sync, signed, temporary, true)).rejects.toMatchObject({
      code: '23514',
    });
    await sync.query(
      'SELECT hospitalflow_care.verify_patient($1::uuid,$2::uuid)',
      [h, verified],
    );
    await asRuntime(signed.id, async (tx) => {
      expect(await readSelf(tx, h, temporary)).toEqual([]);
      expect(await readSelf(tx, h, verified)).toEqual([]);
    });
    await setLink(sync, signed, verified, true);
    await asRuntime(signed.id, async (tx) => {
      expect(await readSelf(tx, h, verified)).toEqual([
        { patient_id: verified },
      ]);
      expect(await readSelf(tx, foreign, verified)).toEqual([]);
      expect(await readSelf(tx, h, elsewhere)).toEqual([]);
      expect(
        (
          await tx.query(
            'SELECT patient_id FROM hospitalflow_care.own_verified_patient_context(NULL::uuid,$1::uuid)',
            [verified],
          )
        ).rows,
      ).toEqual([]);
    });
    await http.get(`patients/${elsewhere}`, signed, h).expect(404);
    await http.get(`patients/${verified}`, signed, foreign).expect(403);
  });

  it('requires an effective self-access grant even when a verified link and membership are active', async () => {
    const h = await hospital();
    const signed = await actor(h);
    const own = await patient(h);
    await verifiedLink(signed, own);
    expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
      [],
    );
    await http.get(`patients/${own}`, signed, h).expect(403);
  });

  it.each([
    [
      'disabled profile',
      'SELECT hospitalflow_iam.disable_verified_profile($1::uuid)',
      'id',
    ],
    [
      'suspended membership',
      "UPDATE hospitalflow_iam.hospital_memberships SET status='SUSPENDED' WHERE id=$1",
      'member',
    ],
    [
      'inactive hospital',
      "UPDATE hospitalflow.hospitals SET status='INACTIVE' WHERE id=$1",
      'h',
    ],
  ] as const)(
    'denies an otherwise linked subject with a %s',
    async (state, sql, field) => {
      const h = await hospital();
      const signed = await actor(h, 'PATIENT');
      const own = await patient(h);
      await verifiedLink(signed, own);
      expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual([
        { patient_id: own },
      ]);
      await (state === 'disabled profile' ? sync : owner).query(sql, [
        signed[field],
      ]);
      expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
        [],
      );
      await http.get(`patients/${own}`, signed, h).expect(403);
    },
  );

  it('denies an inactive patient record while retaining the verified account-link history', async () => {
    const h = await hospital();
    const signed = await actor(h, 'PATIENT');
    const own = await patient(h);
    await verifiedLink(signed, own);
    await owner.query(
      "UPDATE hospitalflow_care.patients SET status='INACTIVE' WHERE id=$1",
      [own],
    );
    expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
      [],
    );
    expect(
      (
        await owner.query(
          'SELECT ended_at FROM hospitalflow_care.patient_account_links WHERE hospital_id=$1 AND patient_id=$2',
          [h, own],
        )
      ).rows,
    ).toEqual([{ ended_at: null }]);
  });

  async function linkedPatient() {
    const h = await hospital();
    const signed = await actor(h, 'PATIENT');
    const own = await patient(h);
    await verifiedLink(signed, own);
    return { h, signed, own };
  }

  it('denies a link revoked after the HTTP guards approve and before the actual self-access query', async () => {
    const { h, signed, own } = await linkedPatient();
    const token = http.token(signed.id);
    const lookup = () => http.get(`patients/${own}`, signed, h, token);
    await lookup().expect(200, { patientId: own });
    const afterGuard = vi.fn(() => setLink(sync, signed, own, false));
    http.setBeforeOperation(afterGuard);
    try {
      await lookup().expect(404);
      expect(afterGuard).toHaveBeenCalledOnce();
    } finally {
      http.setBeforeOperation(() => Promise.resolve());
    }
    await lookup().expect(404);
  });

  it('holds a successful self-access link against revocation until the protected transaction commits', async () => {
    const { h, signed, own } = await linkedPatient();
    const readerPid = await pid(runtime);
    const writerPid = await pid(sync);
    await startSubject(runtime, signed.id);
    let pending: Promise<unknown> | undefined;
    try {
      expect(await readSelf(runtime, h, own)).toEqual([{ patient_id: own }]);
      pending = setLink(sync, signed, own, false).then(
        () => true,
        (error: unknown) => error,
      );
      await assertBlocked(writerPid, readerPid);
      expect(await readSelf(runtime, h, own)).toEqual([{ patient_id: own }]);
      await runtime.query('COMMIT');
      expect(await pending).toBe(true);
    } finally {
      await runtime.query('ROLLBACK');
      await pending;
    }
    expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
      [],
    );
  });

  it.each([
    ['COMMIT', false],
    ['ROLLBACK', true],
  ] as const)(
    'rechecks the locked link after a concurrent revocation transaction ends with %s',
    async (resolution, allowed) => {
      const { h, signed, own } = await linkedPatient();
      const readerPid = await pid(runtime);
      const writerPid = await pid(sync);
      await sync.query('BEGIN');
      try {
        await setLink(sync, signed, own, false);
        await startSubject(runtime, signed.id);
        const pending = readSelf(runtime, h, own).then(
          (rows) => rows,
          (error: unknown) => error,
        );
        await assertBlocked(readerPid, writerPid);
        await sync.query(resolution);
        expect(await pending).toEqual(allowed ? [{ patient_id: own }] : []);
      } finally {
        await sync.query('ROLLBACK');
        await runtime.query('ROLLBACK');
      }
      expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
        allowed ? [{ patient_id: own }] : [],
      );
    },
  );

  it('rechecks the effective grant after a READ COMMITTED wait on the link', async () => {
    const { h, signed, own } = await linkedPatient();
    const readerPid = await pid(runtime);
    const writerPid = await pid(sync);
    await sync.query('BEGIN');
    try {
      await setLink(sync, signed, own, false);
      await startSubject(runtime, signed.id);
      const pending = readSelf(runtime, h, own).then(
        (rows) => rows,
        (error: unknown) => error,
      );
      await assertBlocked(readerPid, writerPid);
      await owner.query(
        'UPDATE hospitalflow_iam.membership_roles SET revoked_at=clock_timestamp() WHERE membership_id=$1 AND revoked_at IS NULL',
        [signed.member],
      );
      await sync.query('ROLLBACK');
      expect(await pending).toEqual([]);
    } finally {
      await sync.query('ROLLBACK');
      await runtime.query('ROLLBACK');
    }
    expect(
      (
        await owner.query(
          'SELECT ended_at FROM hospitalflow_care.patient_account_links WHERE hospital_id=$1 AND patient_id=$2',
          [h, own],
        )
      ).rows,
    ).toEqual([{ ended_at: null }]);
    await http.get(`patients/${own}`, signed, h).expect(403);
  });

  it.each(['REPEATABLE READ', 'SERIALIZABLE'] as const)(
    'rejects stale fixed snapshots with 40001 in %s after link revocation has committed',
    async (isolation) => {
      const { h, signed, own } = await linkedPatient();
      await startSubject(runtime, signed.id, isolation);
      try {
        await runtime.query('SELECT pg_current_snapshot()');
        await setLink(sync, signed, own, false);
        await expect(readSelf(runtime, h, own)).rejects.toMatchObject({
          code: '40001',
        });
      } finally {
        await runtime.query('ROLLBACK');
      }
      expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual(
        [],
      );
    },
  );

  it('returns no patient context in read-only transactions and clears transaction-local subject after rollback', async () => {
    const { h, signed, own } = await linkedPatient();
    const physical = await pid(runtime);
    await runtime.query('BEGIN READ ONLY');
    try {
      await runtime.query(
        "SELECT set_config('hospitalflow.auth_user_id',$1,true)",
        [signed.id],
      );
      expect(await readSelf(runtime, h, own)).toEqual([]);
    } finally {
      await runtime.query('ROLLBACK');
    }
    expect(
      (
        await runtime.query(`SELECT pg_backend_pid() AS pid,
      hospitalflow_iam.auth_subject() AS subject, current_user AS principal`)
      ).rows,
    ).toEqual([{ pid: physical, subject: null, principal: roles.runtime }]);
    expect(await readSelf(runtime, h, own)).toEqual([]);
    expect(await asRuntime(signed.id, (tx) => readSelf(tx, h, own))).toEqual([
      { patient_id: own },
    ]);
  });
});
