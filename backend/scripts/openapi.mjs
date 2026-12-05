import { readFileSync, writeFileSync } from 'node:fs';
import { validateOpenApi } from './openapi-validation.mjs';

const artifact = new URL(
  '../../docs/architecture/openapi.json',
  import.meta.url,
);

async function configuredDocument() {
  const [
    { Test },
    { AppModule },
    { AppConfig, validateConfig },
    { DatabaseService },
    { SupabaseTokenVerifier },
    { HospitalHttpAdapter, httpApplicationOptions, configureHttpApplication },
    { buildOpenApiDocument, assertOpenApiMatches },
  ] = await Promise.all([
    import('@nestjs/testing'),
    import('../dist/app.module.js'),
    import('../dist/config/app-config.js'),
    import('../dist/modules/database/database.service.js'),
    import('../dist/modules/auth/supabase-token-verifier.js'),
    import('../dist/http/http-application.js'),
    import('../dist/http/openapi-document.js'),
  ]);
  const testing = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AppConfig)
    .useValue({
      settings: validateConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: 'postgresql://127.0.0.1/openapi_generation_test',
        SUPABASE_URL: 'http://127.0.0.1:1',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_openapi_generation',
      }),
    })
    .overrideProvider(DatabaseService)
    .useValue(Object.freeze({}))
    .overrideProvider(SupabaseTokenVerifier)
    .useValue(Object.freeze({}))
    .compile();
  const app = testing.createNestApplication(new HospitalHttpAdapter(), {
    ...httpApplicationOptions,
    logger: false,
  });
  try {
    configureHttpApplication(app);
    await app.init();
    return { document: buildOpenApiDocument(app), assertOpenApiMatches };
  } finally {
    await app.close();
  }
}

async function main(mode) {
  if (mode === 'validate') {
    validateOpenApi(JSON.parse(readFileSync(artifact, 'utf8')));
    console.info(
      'OpenAPI structure, schema objects and local references are valid.',
    );
    return;
  }
  if (mode !== 'generate' && mode !== 'check') {
    throw new Error('Usage: node scripts/openapi.mjs generate|validate|check');
  }

  const { document, assertOpenApiMatches } = await configuredDocument();
  validateOpenApi(document);
  const canonical = JSON.stringify(document, null, 2) + '\n';
  if (mode === 'generate') {
    writeFileSync(artifact, canonical, 'utf8');
    console.info('Generated docs/architecture/openapi.json.');
    return;
  }

  const recorded = readFileSync(artifact, 'utf8').replaceAll('\r\n', '\n');
  const parsed = JSON.parse(recorded);
  validateOpenApi(parsed);
  assertOpenApiMatches(parsed, document);
  if (recorded !== canonical) {
    throw new Error(
      'OpenAPI formatting drift. Regenerate explicitly and review the artifact.',
    );
  }
  console.info(
    'OpenAPI matches the configured NestJS route, DTO and authorization contracts.',
  );
}

main(process.argv[2]).catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'OpenAPI validation failed.',
  );
  process.exitCode = 1;
});
