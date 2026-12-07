import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Client, escapeIdentifier, escapeLiteral } from 'pg';
import { postgresUrl } from '../../src/config/environment.js';

export const databaseName = 'hospitalflow_p0201_test';
export const roles = {
  migration: 'hf_test_migration',
  runtime: 'hospitalflow_runtime',
  sync: 'hospitalflow_identity_sync',
  notificationWorker: 'hospitalflow_notification_worker',
  outsider: 'hf_test_outsider',
  anon: 'anon',
  authenticated: 'authenticated',
} as const;

const loopback = '127.0.0.1';
const exec = promisify(execFile);
const prismaCli = join(
  dirname(createRequire(import.meta.url).resolve('prisma/package.json')),
  'build',
  'index.js',
);

async function loopbackPort(): Promise<number> {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, loopback, resolve);
  });
  const address = listener.address();
  await new Promise<void>((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  if (!address || typeof address === 'string')
    throw new Error('No loopback port.');
  return address.port;
}

export const foundationMigration = '20261130110000_create_hospital_foundation';
export const identityMigration = '20261130120000_create_identity_authorization';

export const organizationMigration =
  '20261130130000_create_hospital_organization';
export const careMigration = '20261130140000_create_patient_staff_foundation';
export const workflowMigration = '20261130150000_create_shared_workflow';
export const coordinationMigration =
  '20261130160000_create_clinical_coordination';
export const appointmentMigration =
  '20261130170000_create_appointment_scheduling';
export const ambulanceMigration = '20261130180000_create_ambulance_foundation';
export const emergencyMigration =
  '20261201190000_create_emergency_coordination';
export const cleaningMigration = '20261202100000_create_cleaning_and_hygiene';
export const transportMigration =
  '20261202110000_create_internal_patient_transport';
export const equipmentMigration =
  '20261202120000_create_equipment_and_maintenance';
export const laboratoryMigration =
  '20261202130000_create_laboratory_coordination';
export const radiologyMigration =
  '20261202140000_create_radiology_and_temporal_reservations';
export const pharmacyMigration = '20261204110000_create_pharmacy_inventory';
export const nutritionMigration = '20261204120000_create_nutrition_services';
export const communicationMigration =
  '20261204130000_create_communication_foundation';
export const integrationMigration =
  '20261204140000_integrate_database_foundation';
export const identityLifecycleMigration =
  '20261204190000_integrate_identity_lifecycle';
export const ownHospitalMembershipMigration =
  '20261205090000_integrate_own_hospital_membership_context';
export const patientSelfAccessMigration =
  '20261205100000_integrate_patient_self_access_context';
export const workflowAuthorizedReadsMigration =
  '20261205110000_integrate_workflow_authorized_read_contracts';
export const patientSelfServiceMigration =
  '20261205120000_integrate_patient_self_service_contracts';
export const patientInformationMigration =
  '20261205130000_integrate_patient_contact_and_encounter_history';
export const nursingContractsMigration =
  '20261205140000_integrate_nurse_management_contracts';
export const doctorContractsMigration =
  '20261206090000_integrate_doctor_management_contracts';
export const appointmentManagementMigration =
  '20261206094500_integrate_appointment_management_contracts';
export const cleaningManagementMigration =
  '20261206103000_integrate_cleaning_management_contracts';
export const ambulanceManagementMigration =
  '20261206111500_integrate_ambulance_fleet_crew_mission_contracts';
export const ambulanceTransportMigration =
  '20261206120000_integrate_ambulance_transport_handover_contracts';
export const emergencyDispatchMigration =
  '20261206130000_integrate_emergency_dispatch_contracts';
export const emergencyTeamMigration =
  '20261206140000_integrate_emergency_team_resource_readiness_contracts';
export const emergencyHandoverMigration =
  '20261206150000_integrate_emergency_handover_responsibility_transfer_contracts';
export const internalTransportContractsMigration =
  '20261206160000_integrate_internal_patient_transport_contracts';
export const transportDestinationReservationsMigration =
  '20261206170000_integrate_exclusive_transport_destination_reservations';
export const sharedContextContractsMigration =
  '20261206180000_integrate_shared_hospital_and_cleaning_context_contracts';
export const communicationNotificationsMigration =
  '20261208020000_integrate_communication_notification_realtime_contracts';
export const nutritionManagementMigration =
  '20261208010000_integrate_nutrition_management_contracts';
export const pharmacyManagementMigration =
  '20261207230000_integrate_pharmacy_management_contracts';
export const radiologyManagementMigration =
  '20261207200000_integrate_radiology_management_contracts';
export const laboratoryAcknowledgementMigration =
  '20261207160000_enforce_laboratory_effective_result_acknowledgement';
export const laboratoryManagementContractsMigration =
  '20261207130000_integrate_laboratory_management_contracts';
export const equipmentManagementContractsMigration =
  '20261207100000_integrate_equipment_maintenance_management_contracts';
const testDatabases = [
  databaseName,
  'hospitalflow_p0202_test',
  'hospitalflow_p0203_test',
  'hospitalflow_p0204_test',
  'hospitalflow_p0205_test',
  'hospitalflow_p0206_test',
  'hospitalflow_p0207_test',
  'hospitalflow_p0208_test',
  'hospitalflow_p0209_test',
  'hospitalflow_p021001_test',
  'hospitalflow_p021002_test',
  'hospitalflow_p021003_test',
  'hospitalflow_p021004_test',
  'hospitalflow_p021005_test',
  'hospitalflow_p021006_test',
  'hospitalflow_p021007_test',
  'hospitalflow_p0211_test',
  'hospitalflow_p0212_test',
  'hospitalflow_p0212_restore_test',
  'hospitalflow_p0302_test',
  'hospitalflow_p030201_test',
  'hospitalflow_p0303_test',
  'hospitalflow_p0304_test',
  'hospitalflow_p030501_test',
  'hospitalflow_p06_patient_test',
  'hospitalflow_p07_nursing_test',
  'hospitalflow_p08_doctor_test',
  'hospitalflow_p09_appointments_test',
  'hospitalflow_p10_cleaning_test',
  'hospitalflow_p1101_ambulance_test',
  'hospitalflow_p1102_transport_test',
  'hospitalflow_p12_dispatch_test',
  'hospitalflow_p1301_team_test',
  'hospitalflow_p1302_handover_test',
  'hospitalflow_p1401_transport_test',
  'hospitalflow_p140101_destination_test',
  'hospitalflow_int01_contracts_test',
  'hospitalflow_p1402_equipment_test',
] as const;

export async function startPostgres(
  name: (typeof testDatabases)[number] = databaseName,
) {
  if (!testDatabases.includes(name))
    throw new Error('Unexpected test database name.');
  let port: number;
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, 'hospitalflow-p0201-'));
  const data = join(root, 'data');
  const passwordFile = join(root, 'init-password');
  const admin = 'hf_test_admin';
  const passwords = new Map(
    [admin, ...Object.values(roles)].map((role) => [
      role,
      randomBytes(24).toString('hex'),
    ]),
  );
  const clients: Client[] = [];

  function urlFor(role: string, database: string = name) {
    return `postgresql://${role}:${passwords.get(role)}@${loopback}:${port}/${database}`;
  }

  function pg(program: string, args: string[], env?: NodeJS.ProcessEnv) {
    const binary = process.platform === 'win32' ? program + '.exe' : program;
    const bin = process.env.POSTGRES_BIN;
    return exec(bin ? join(bin, binary) : binary, args, {
      windowsHide: true,
      timeout: 40_000,
      env,
    });
  }

  async function connect(role: string, database?: string) {
    const client = new Client({
      connectionString: urlFor(role, database),
      connectionTimeoutMillis: 3_000,
      statement_timeout: 15_000,
    });
    clients.push(client);
    await client.connect();
    return client;
  }

  async function stop() {
    await Promise.allSettled(clients.map((client) => client.end()));
    if (existsSync(join(data, 'postmaster.pid'))) {
      await pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', '-t', '15', 'stop']);
    }
    const resolved = await realpath(root);
    if (resolved !== root || dirname(resolved) !== temp) {
      throw new Error('Unexpected PostgreSQL fixture directory.');
    }
    await rm(resolved, { recursive: true, force: true, maxRetries: 3 });
  }

  try {
    await writeFile(passwordFile, passwords.get(admin) + '\n', { mode: 0o600 });
    try {
      await pg('initdb', [
        '-D',
        data,
        '-U',
        admin,
        '-A',
        'scram-sha-256',
        '--pwfile',
        passwordFile,
        '--no-locale',
        '-E',
        'UTF8',
      ]);
    } finally {
      await rm(passwordFile, { force: true });
    }
    const startupLog = join(root, 'postgres.log');
    const start = () =>
      pg('pg_ctl', [
        '-D',
        data,
        '-l',
        startupLog,
        '-o',
        `-h ${loopback} -p ${port} -c unix_socket_directories=`,
        '-w',
        '-t',
        '20',
        'start',
      ]);
    port = await loopbackPort();
    try {
      await start();
    } catch (error) {
      const log = await readFile(startupLog, 'utf8').catch(() => '');
      const portInUse =
        /could not bind IPv4 address[^\r\n]*: (?:Address already in use|Only one usage of each socket address)/i.test(log);
      if (!portInUse || existsSync(join(data, 'postmaster.pid'))) throw error;

      port = await loopbackPort();
      await start();
    }

    const bootstrap = await connect(admin, 'postgres');
    async function provisionNotificationWorker() {
      const role = roles.notificationWorker;
      const password = passwords.get(role);
      if (!password) throw new Error('Missing synthetic worker credential.');
      const result = await bootstrap.query<{ isolated: boolean }>(
        `SELECT current_database()='postgres' AND current_user=$1 AND host(inet_server_addr())=$2
           AND inet_server_port()=$3 AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999
           AND replace(current_setting('data_directory'), chr(92), '/')=$4 AS isolated`,
        [admin, loopback, port, data.replaceAll('\\', '/')],
      );
      if (!result.rows[0]?.isolated)
        throw new Error('Worker provisioning requires this isolated fixture.');
      await bootstrap.query(`DO $worker$
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtextextended('hospitalflow:fixture:notification_worker',0));
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${role}') THEN
          CREATE ROLE ${escapeIdentifier(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
            PASSWORD ${escapeLiteral(password)};
        ELSIF EXISTS (
          SELECT 1 FROM pg_roles r WHERE r.rolname='${role}' AND (
            r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
            OR NOT r.rolcanlogin OR r.rolinherit OR EXISTS (
              SELECT 1 FROM pg_auth_members m WHERE r.oid IN (m.roleid,m.member)
            )
          )
        ) THEN
          RAISE EXCEPTION 'Unexpected synthetic notification worker privileges.';
        END IF;
      END;
      $worker$`);
    }
    await provisionNotificationWorker();
    for (const role of Object.values(roles)) {
      if (role === roles.notificationWorker) continue;
      const password = passwords.get(role);
      if (!password) throw new Error('Missing fixture password.');
      await bootstrap.query(`CREATE ROLE ${escapeIdentifier(role)}
        LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
        PASSWORD ${escapeLiteral(password)}`);
    }
    await bootstrap.query(`CREATE DATABASE ${name}`);

    const target = await connect(admin);
    await target.query(`REVOKE ALL ON DATABASE ${name} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${name} TO ${Object.values(roles).join(', ')};
      GRANT CREATE ON DATABASE ${name} TO ${roles.migration}`);

    async function stageMigrations(
      through:
        | 'foundation'
        | 'identity'
        | 'organization'
        | 'care'
        | 'workflow'
        | 'coordination'
        | 'appointment'
        | 'ambulance'
        | 'emergency'
        | 'cleaning'
        | 'transport'
        | 'equipment'
        | 'laboratory'
        | 'radiology'
        | 'pharmacy'
        | 'nutrition'
        | 'communication'
        | 'integration'
        | 'identity-lifecycle'
        | 'own-hospital-membership'
        | 'patient-self-access'
        | 'workflow-authorized-reads'
        | 'patient-self-service'
        | 'patient-information'
        | 'nursing-contracts'
        | 'doctor-contracts'
        | 'appointment-management'
        | 'cleaning-management'
        | 'ambulance-management'
        | 'ambulance-transport'
        | 'emergency-dispatch'
        | 'emergency-team'
        | 'emergency-handover'
        | 'internal-transport-contracts'
        | 'transport-destination-reservations'
        | 'shared-context-contracts'
        | 'equipment-management-contracts'
        | 'laboratory-management-contracts'
        | 'laboratory-acknowledgement'
        | 'radiology-management'
        | 'pharmacy-management'
        | 'nutrition-management',
    ) {
      const migrations = join(root, through + '-migrations');
      await mkdir(migrations);
      const stages = {
        foundation: [foundationMigration],
        identity: [foundationMigration, identityMigration],
        organization: [
          foundationMigration,
          identityMigration,
          organizationMigration,
        ],
      };
      const care = [...stages.organization, careMigration];
      const workflow = [...care, workflowMigration];
      const coordination = [...workflow, coordinationMigration];
      const transport = [
        ...coordination,
        appointmentMigration,
        ambulanceMigration,
        emergencyMigration,
        cleaningMigration,
        transportMigration,
      ];
      const equipment = [...transport, equipmentMigration];
      const laboratory = [...equipment, laboratoryMigration];
      const nutrition = [
        ...laboratory,
        radiologyMigration,
        pharmacyMigration,
        nutritionMigration,
      ];
      const integration = [
        ...nutrition,
        communicationMigration,
        integrationMigration,
      ];
      const patientSelfAccess = [
        ...integration,
        identityLifecycleMigration,
        ownHospitalMembershipMigration,
        patientSelfAccessMigration,
      ];
      const patientInformation = [...patientSelfAccess, workflowAuthorizedReadsMigration,
        patientSelfServiceMigration, patientInformationMigration];
      const internalTransport = [
        ...patientInformation,
        nursingContractsMigration,
        doctorContractsMigration,
        appointmentManagementMigration,
        cleaningManagementMigration,
        ambulanceManagementMigration,
        ambulanceTransportMigration,
        emergencyDispatchMigration,
        emergencyTeamMigration,
        emergencyHandoverMigration,
        internalTransportContractsMigration,
      ];
      const laboratoryManagement = [...internalTransport, transportDestinationReservationsMigration, sharedContextContractsMigration, equipmentManagementContractsMigration, laboratoryManagementContractsMigration];
      const migrationsByStage = {
        ...stages,
        care,
        workflow,
        coordination,
        appointment: [...coordination, appointmentMigration],
        ambulance: [...coordination, appointmentMigration, ambulanceMigration],
        emergency: [
          ...coordination,
          appointmentMigration,
          ambulanceMigration,
          emergencyMigration,
        ],
        cleaning: [
          ...coordination,
          appointmentMigration,
          ambulanceMigration,
          emergencyMigration,
          cleaningMigration,
        ],
        transport,
        equipment,
        laboratory,
        radiology: [...laboratory, radiologyMigration],
        pharmacy: [...laboratory, radiologyMigration, pharmacyMigration],
        nutrition,
        communication: [...nutrition, communicationMigration],
        integration,
        'identity-lifecycle': [...integration, identityLifecycleMigration],
        'own-hospital-membership': [
          ...integration,
          identityLifecycleMigration,
          ownHospitalMembershipMigration,
        ],
        'patient-self-access': patientSelfAccess,
        'workflow-authorized-reads': [...patientSelfAccess, workflowAuthorizedReadsMigration],
        'patient-self-service': [...patientSelfAccess, workflowAuthorizedReadsMigration, patientSelfServiceMigration],
        'patient-information': patientInformation,
        'nursing-contracts': [...patientInformation, nursingContractsMigration],
        'doctor-contracts': [...patientInformation, nursingContractsMigration, doctorContractsMigration],
        'appointment-management': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration],
        'cleaning-management': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration],
        'ambulance-management': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration, ambulanceManagementMigration],
        'ambulance-transport': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration, ambulanceManagementMigration, ambulanceTransportMigration],
        'emergency-dispatch': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration, ambulanceManagementMigration, ambulanceTransportMigration, emergencyDispatchMigration],
        'emergency-team': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration, ambulanceManagementMigration, ambulanceTransportMigration, emergencyDispatchMigration, emergencyTeamMigration],
        'emergency-handover': [...patientInformation, nursingContractsMigration, doctorContractsMigration, appointmentManagementMigration, cleaningManagementMigration, ambulanceManagementMigration, ambulanceTransportMigration, emergencyDispatchMigration, emergencyTeamMigration, emergencyHandoverMigration],
        'internal-transport-contracts': internalTransport,
        'transport-destination-reservations': [...internalTransport, transportDestinationReservationsMigration],
        'shared-context-contracts': [...internalTransport, transportDestinationReservationsMigration, sharedContextContractsMigration],
        'equipment-management-contracts': [...internalTransport, transportDestinationReservationsMigration, sharedContextContractsMigration, equipmentManagementContractsMigration],
        'laboratory-management-contracts': laboratoryManagement,
        'laboratory-acknowledgement': [...laboratoryManagement, laboratoryAcknowledgementMigration],
        'radiology-management': [...laboratoryManagement, laboratoryAcknowledgementMigration, radiologyManagementMigration],
        'pharmacy-management': [...laboratoryManagement, laboratoryAcknowledgementMigration, radiologyManagementMigration, pharmacyManagementMigration],
        'nutrition-management': [...laboratoryManagement, laboratoryAcknowledgementMigration, radiologyManagementMigration, pharmacyManagementMigration, nutritionManagementMigration],
      };
      const history = migrationsByStage[through];
      for (const migration of history) {
        await cp(
          resolve('prisma/migrations', migration),
          join(migrations, migration),
          { recursive: true },
        );
      }
      await cp(
        resolve('prisma/migrations/migration_lock.toml'),
        join(migrations, 'migration_lock.toml'),
      );
      const config = join(root, through + '.config.mjs');
      await writeFile(
        config,
        `const url = new URL(process.env.TEST_DATABASE_URL);
        url.searchParams.set('schema', 'hospitalflow_meta');
        export default { schema: ${JSON.stringify(resolve('prisma/schema.prisma'))},
          migrations: { path: ${JSON.stringify(migrations)} }, datasource: { url: url.href } };`,
      );
      return config;
    }

    async function archiveDatabase(client: Client) {
      await verifyMigrationTarget(client, port, name);
      const path = join(root, 'backup.dump');
      const started = performance.now();
      await archiveCommand('pg_dump', ['--format=custom', '--file', path]);
      return {
        path,
        bytes: (await stat(path)).size,
        milliseconds: Math.round(performance.now() - started),
      };
    }

    async function restoreDatabase(client: Client, archivePath: string) {
      await verifyMigrationTarget(client, port, name);
      const path = await realpath(archivePath);
      if (
        dirname(dirname(path)) !== temp ||
        dirname(path) === root ||
        !dirname(path).startsWith(join(temp, 'hospitalflow-p0201-'))
      ) {
        throw new Error(
          'Restore requires a separate isolated fixture archive.',
        );
      }
      const target = await client.query<{ empty: boolean }>(
        "SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname LIKE 'hospitalflow%') AS empty",
      );
      if (!target.rows[0]?.empty)
        throw new Error('Restore target must be empty.');
      const started = performance.now();
      await archiveCommand('pg_restore', [
        '--exit-on-error',
        '--single-transaction',
        path,
      ]);
      return Math.round(performance.now() - started);
    }

    async function archiveCommand(
      program: 'pg_dump' | 'pg_restore',
      args: string[],
    ) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !key.toUpperCase().startsWith('PG'),
        ),
      );
      const pw = passwords.get(roles.migration);
      if (!pw) throw new Error('Missing archive fixture credential.');
      try {
        await pg(
          program,
          [
            '--host',
            loopback,
            '--port',
            String(port),
            '--username',
            roles.migration,
            '--dbname',
            name,
            '--no-password',
            ...args,
          ],
          { ...env, PGPASSWORD: pw },
        );
      } catch (error) {
        const detail = error as { code?: number; stderr?: string };
        const stderr = detail.stderr?.replaceAll(pw, '[fixture password]');
        throw new Error(
          `${program} failed (exit ${detail.code ?? 'unknown'}). ${stderr ?? ''}`,
        );
      }
    }

    return {
      name,
      port,
      urlFor,
      connect,
      stop,
      stageMigrations,
      provisionNotificationWorker,
      archiveDatabase,
      restoreDatabase,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

export async function verifyMigrationTarget(
  client: Client,
  port: number,
  name = databaseName,
) {
  const {
    rows: [target],
  } = await client.query<{
    database_name: string;
    address: string;
    port: number;
    version: number;
    qualified_role: boolean;
  }>(
    `SELECT current_database() AS database_name,
             host(inet_server_addr()) AS address,
             inet_server_port() AS port,
             current_setting('server_version_num')::int AS version,
             rolname = $1 AND NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole)
                 AS qualified_role
      FROM pg_roles WHERE rolname = current_user`,
    [roles.migration],
  );
  if (
    target?.database_name !== name ||
    target.address !== loopback ||
    target.port !== port ||
    Math.floor(target.version / 10_000) !== 18 ||
    !target.qualified_role
  ) {
    throw new Error(
      'Migrations require the provisioned PostgreSQL 18 loopback test database and migration role.',
    );
  }
}

export async function runPrisma(
  fixture: Awaited<ReturnType<typeof startPostgres>>,
  client: Client,
  args: string[],
) {
  await verifyMigrationTarget(client, fixture.port, fixture.name);
  const url = postgresUrl(
    fixture.urlFor(roles.migration),
    'TEST_DATABASE_URL',
    true,
  );
  try {
    return await exec(process.execPath, [prismaCli, ...args], {
      env: { ...process.env, NODE_ENV: 'test', TEST_DATABASE_URL: url },
      windowsHide: true,
      timeout: 30_000,
    });
  } catch (error) {
    const result = error as { code?: number; stderr?: string; stdout?: string };
    const detail = [result.stderr, result.stdout]
      .filter(Boolean)
      .join('\n')
      .replaceAll(url, '[test database URL]')
      .replace(/\b[a-f0-9]{48}\b/g, '[test password]');
    throw new Error(
      `Prisma ${args.slice(0, 2).join(' ')} failed (exit ${result.code ?? 'unknown'}).\n${detail ?? ''}`,
    );
  }
}
