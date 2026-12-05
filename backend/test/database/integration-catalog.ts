import type { Client } from 'pg';

const domainFilter =
  "starts_with(n.nspname,'hospitalflow') AND n.nspname NOT IN ('hospitalflow_meta','hospitalflow_extensions')";
const principals = [
  'hospitalflow_runtime',
  'hospitalflow_notification_worker',
  'hospitalflow_identity_sync',
  'anon',
  'authenticated',
] as const;

type Routine = {
  schema: string;
  name: string;
  identity: string;
  arguments: string;
  result: string;
  definer: boolean;
  config: string[] | null;
  owner: string;
  runtime: boolean;
  worker: boolean;
  sync: boolean;
  public_execute: boolean;
  body: string;
};
type Mapping = { role: string; scope: string; permissions: string[] };

export async function integrationCatalog(owner: Client) {
  const roles = await owner.query<Mapping>(`
    SELECT r.code AS role,r.scope::text AS scope,ARRAY(
      SELECT p.code::text FROM hospitalflow_iam.role_permissions m
      JOIN hospitalflow_iam.permissions p ON p.id=m.permission_id WHERE m.role_id=r.id ORDER BY p.code
    ) AS permissions
    FROM hospitalflow_iam.roles r ORDER BY r.code`);
  const permissions = await owner.query<{ code: string }>(
    'SELECT code FROM hospitalflow_iam.permissions ORDER BY code',
  );
  const validCodes = new Set(permissions.rows.map((row) => row.code));
  const routines = await owner.query<Routine>(`
    SELECT n.nspname AS schema,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS identity,
      pg_get_function_arguments(p.oid) AS arguments,pg_get_function_result(p.oid) AS result,
      p.prosecdef AS definer,p.proconfig AS config,pg_get_userbyid(p.proowner) AS owner,
      has_function_privilege('hospitalflow_runtime',p.oid,'EXECUTE') AS runtime,
      has_function_privilege('hospitalflow_notification_worker',p.oid,'EXECUTE') AS worker,
      has_function_privilege('hospitalflow_identity_sync',p.oid,'EXECUTE') AS sync,
      EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute,
      p.prosrc AS body
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE ${domainFilter} AND p.prokind='f'
    ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)`);

  // Resolve qualified helper names conservatively. An overloaded helper contributes possible, conditional permissions.
  const byName = new Map<string, Routine[]>();
  for (const operation of routines.rows) {
    const name = operation.schema + '.' + operation.name;
    const overloads = byName.get(name) ?? [];
    overloads.push(operation);
    byName.set(name, overloads);
  }
  const requestWriter = byName.get('hospitalflow_workflow.create_request_internal')?.[0];
  function permissionReferences(root: Routine) {
    const visited = new Set<Routine>();
    const direct = new Set<string>();
    const viaHelpers = new Set<string>();
    const check = (routine: Routine) => {
      if (visited.has(routine)) return;
      visited.add(routine);
      for (const match of routine.body.matchAll(/'([a-z][a-z_.]+)'/g)) {
        if (validCodes.has(match[1]))
          (routine === root ? direct : viaHelpers).add(match[1]);
      }
      for (const match of routine.body.matchAll(
        /\b(hospitalflow[a-z_]*\.[a-z_]+)\s*\(/g,
      )) {
        for (const target of byName.get(match[1]) ?? []) check(target);
      }
    };
    check(root);
    return {
      direct: [...direct].sort(),
      viaHelpers: [...viaHelpers].filter((p) => !direct.has(p)).sort(),
    };
  }

  const relations = await owner.query<{
    schema: string;
    name: string;
    kind: string;
    rls: boolean;
    forced: boolean;
    public_access: boolean;
    owner: string;
    tenant_columns: string[];
    columns: {
      name: string;
      type: string;
      not_null: boolean;
      default: string | null;
    }[];
    worker_access: boolean;
    runtime_access: string[];
    runtime_columns: string[];
    sync_access: boolean;
    principals_with_access: string[];
  }>(
    `
    SELECT n.nspname AS schema,c.relname AS name,c.relkind::text AS kind,c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,
      pg_get_userbyid(c.relowner) AS owner,
      EXISTS (SELECT 1 FROM aclexplode(c.relacl) acl WHERE acl.grantee=0)
        OR EXISTS (SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
                   WHERE a.attrelid=c.oid AND a.attnum>0 AND acl.grantee=0) AS public_access,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
        AND a.attname IN ('hospital_id','sender_hospital_id','source_hospital_id','membership_id','patient_id','encounter_id','request_id','task_id','asset_id','event_id')
        ORDER BY a.attnum) AS tenant_columns,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
        'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,'generated',a.attgenerated) ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'[]'::jsonb) AS columns,
      CASE WHEN c.relkind='S' THEN has_sequence_privilege('hospitalflow_notification_worker',c.oid,'USAGE,SELECT,UPDATE')
      ELSE has_any_column_privilege('hospitalflow_notification_worker',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege('hospitalflow_notification_worker',c.oid,'DELETE,TRUNCATE,TRIGGER') END AS worker_access,
      CASE WHEN c.relkind='S' THEN ARRAY(SELECT p FROM unnest(ARRAY['USAGE','SELECT','UPDATE']) x(p)
          WHERE has_sequence_privilege('hospitalflow_runtime',c.oid,p))
      ELSE ARRAY(SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x(p)
          WHERE has_table_privilege('hospitalflow_runtime',c.oid,p)) END AS runtime_access,
      CASE WHEN c.relkind='S' OR has_table_privilege('hospitalflow_runtime',c.oid,'SELECT') THEN ARRAY[]::text[]
      ELSE ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
          AND has_column_privilege('hospitalflow_runtime',c.oid,a.attnum,'SELECT') ORDER BY a.attnum) END AS runtime_columns,
      CASE WHEN c.relkind='S' THEN has_sequence_privilege('hospitalflow_identity_sync',c.oid,'USAGE,SELECT,UPDATE')
      ELSE has_any_column_privilege('hospitalflow_identity_sync',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege('hospitalflow_identity_sync',c.oid,'DELETE,TRUNCATE,TRIGGER') END AS sync_access,
      ARRAY(SELECT role FROM unnest($1::text[]) x(role) WHERE CASE WHEN c.relkind='S' THEN
        has_sequence_privilege(x.role,c.oid,'USAGE,SELECT,UPDATE') ELSE
        has_any_column_privilege(x.role,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(x.role,c.oid,'DELETE,TRUNCATE,TRIGGER') END ORDER BY x.role) AS principals_with_access
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE ${domainFilter} AND c.relkind IN ('r','p','v','m','S')
    ORDER BY n.nspname,c.relname`,
    [[...principals]],
  );
  const constraints = await owner.query<{
    schema: string;
    table_name: string;
    reference_schema: string | null;
    reference_table: string | null;
    constraint_name: string;
    constraint_type: string;
    validated: boolean;
    definition: string;
  }>(`
    SELECT n.nspname AS schema,c.relname AS table_name,f_ns.nspname AS reference_schema,f.relname AS reference_table,
      x.conname AS constraint_name,x.contype::text AS constraint_type,x.convalidated AS validated,
      pg_get_constraintdef(x.oid) AS definition
    FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_class f ON f.oid=x.confrelid LEFT JOIN pg_namespace f_ns ON f_ns.oid=f.relnamespace
    WHERE ${domainFilter}
    ORDER BY n.nspname,c.relname,x.conname`);
  const indexes = await owner.query<{
    schema: string;
    table_name: string;
    name: string;
    definition: string;
  }>(`
    SELECT n.nspname AS schema,c.relname AS table_name,idx.relname AS name,pg_get_indexdef(idx.oid) AS definition
    FROM pg_index x JOIN pg_class c ON c.oid=x.indrelid JOIN pg_class idx ON idx.oid=x.indexrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${domainFilter}
    ORDER BY n.nspname,c.relname,idx.relname`);
  const policies = await owner.query(`
    SELECT n.nspname AS schema,c.relname AS table_name,p.polname AS policy,p.polpermissive AS permissive,
      p.polcmd AS command,ARRAY(SELECT CASE WHEN x.r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.r) END
        FROM unnest(p.polroles) x(r) ORDER BY 1) AS principals,
      pg_get_expr(p.polqual,c.oid) AS using,pg_get_expr(p.polwithcheck,c.oid) AS with_check
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE ${domainFilter}
    ORDER BY n.nspname,c.relname,p.polname`);
  const schemas = await owner.query<{
    schema: string;
    owner: string;
    public_usage: boolean;
    runtime: boolean;
    worker: boolean;
    sync: boolean;
  }>(`
    SELECT n.nspname AS schema,pg_get_userbyid(n.nspowner) AS owner,
      EXISTS(SELECT 1 FROM aclexplode(n.nspacl) a WHERE a.grantee=0) AS public_usage,
      has_schema_privilege('hospitalflow_runtime',n.oid,'USAGE') AS runtime,
      has_schema_privilege('hospitalflow_notification_worker',n.oid,'USAGE') AS worker,
      has_schema_privilege('hospitalflow_identity_sync',n.oid,'USAGE') AS sync
    FROM pg_namespace n WHERE ${domainFilter} ORDER BY n.nspname`);
  const extensions = await owner.query(`
    SELECT e.extname,e.extversion,n.nspname AS schema FROM pg_extension e
    JOIN pg_namespace n ON n.oid=e.extnamespace ORDER BY e.extname`);
  const violations = {
    unprotectedTables: relations.rows
      .filter((r) => ['r', 'p'].includes(r.kind) && !r.rls)
      .map((r) => r.schema + '.' + r.name),
    publicSchemas: schemas.rows
      .filter((r) => r.public_usage)
      .map((r) => r.schema),
    publicData: relations.rows
      .filter((r) => r.public_access)
      .map((r) => r.schema + '.' + r.name),
    publicRoutines: routines.rows
      .filter((r) => r.public_execute)
      .map((r) => r.schema + '.' + r.name + '(' + r.identity + ')'),
    workerData: relations.rows
      .filter((r) => r.worker_access)
      .map((r) => r.schema + '.' + r.name),
    unsafeDefiners: routines.rows
      .filter(
        (r) =>
          r.definer && !r.config?.includes('search_path=pg_catalog, pg_temp'),
      )
      .map((r) => r.schema + '.' + r.name),
    unvalidatedConstraints: constraints.rows
      .filter((r) => !r.validated)
      .map((r) => r.schema + '.' + r.constraint_name),
  };
  return {
    format: 1,
    counts: {
      tables: relations.rows.filter((r) => ['r', 'p'].includes(r.kind)).length,
      views: relations.rows.filter((r) => ['v', 'm'].includes(r.kind)).length,
      sequences: relations.rows.filter((r) => r.kind === 'S').length,
      roles: roles.rows.length,
      permissions: validCodes.size,
      mappings: roles.rows.reduce(
        (total, r) => total + r.permissions.length,
        0,
      ),
      runtime: routines.rows.filter((r) => r.runtime).length,
      worker: routines.rows.filter((r) => r.worker).length,
      sync: routines.rows.filter((r) => r.sync).length,
      rlsTables: relations.rows.filter((r) => r.rls).length,
    },
    schemas: schemas.rows,
    extensions: extensions.rows,
    roles: roles.rows,
    permissions: [...validCodes],
    relations: relations.rows,
    foreignKeys: constraints.rows.filter((r) => r.constraint_type === 'f'),
    constraints: constraints.rows.filter((r) => r.constraint_type !== 'f'),
    indexes: indexes.rows,
    policies: policies.rows,
    routines: routines.rows
      .filter((r) => r.runtime || r.sync || r.worker)
      .map((r) => {
        const { body, ...operation } = r;
        const requestWrite = body.includes('hospitalflow_workflow.create_request_internal(')
          ? requestWriter?.body ?? ''
          : '';
        return {
          ...operation,
          referencedPermissions: permissionReferences(r),
          idempotency: (body + requestWrite).includes('hospitalflow_workflow.claim('),
          // The shared request writer fires the existing service_requests audit trigger.
          auditsOrPublishes:
            requestWrite.includes('INSERT INTO hospitalflow_workflow.service_requests') ||
            body.includes('INSERT INTO hospitalflow_care.care_events') ||
            /workflow\.workflow_events|workflow\.outbox|\.[a-z_]*event\(|\.[a-z_]*audit\(/.test(
              body,
            ),
        };
      }),
    violations,
  };
}
