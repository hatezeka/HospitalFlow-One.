import {
  Controller,
  Get,
  type INestApplication,
  type Type,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { AppConfig, validateConfig } from '../src/config/app-config.js';
import { inspectHttpRouteAuthorization } from '../src/modules/authorization/http-route-inventory.js';
import {
  RequireAllPermissions,
  RequireAnyPermission,
} from '../src/modules/authorization/permission-requirements.js';

@Controller('hospitals/unclassified-route-test')
@RequireAllPermissions('identity.membership.read.self')
class UnclassifiedRoute {
  @Get()
  read() {
    throw new Error('An unclassified operation must never run.');
  }
}

@Controller('hospitals/classified-route-test')
@RequireAllPermissions('identity.membership.read.self')
class ClassifiedRoute {
  @Get(['', 'details'])
  @RequireAnyPermission('organization.hospital.read', 'patient.record.create')
  read() {
    return {};
  }
}

@Controller('out-of-context-route-test')
class OutOfContextRoute {
  @Get()
  @RequireAllPermissions('organization.hospital.read')
  read() {
    throw new Error('A hospital operation requires a hospital route.');
  }
}

async function inspect<T>(
  controllers: Type[],
  check: (app: INestApplication) => T,
): Promise<T> {
  const testing = await Test.createTestingModule({
    imports: [AppModule],
    controllers,
  })
    .overrideProvider(AppConfig)
    .useValue({
      settings: validateConfig({
        NODE_ENV: 'test',
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_inventory',
        TEST_DATABASE_URL: 'postgresql://127.0.0.1/hospitalflow_routes_test',
      }),
    })
    .compile();
  const app = testing.createNestApplication({ logger: false });
  try {
    return check(app);
  } finally {
    await app.close();
  }
}

describe('Security contracts of the production NestJS route graph', () => {
  it('discovers the eight production controller routes and classifies all exemptions', async () => {
    const inventory = await inspect([], inspectHttpRouteAuthorization);
    const exemptions = inventory.filter(
      (route) => route.boundary !== 'permission-protected',
    );
    expect(
      exemptions.map(({ method, path, boundary }) => [method, path, boundary]),
    ).toEqual([
      ['GET', '/', 'public'],
      ['GET', '/auth/me', 'authenticated'],
      ['GET', '/health', 'public'],
      ['GET', '/health/ready', 'public'],
      ['GET', '/hospitals/context', 'hospital-context'],
      ['GET', '/hospitals/context/metadata', 'hospital-context'],
      ['GET', '/hospitals/permissions', 'own-capabilities'],
      ['GET', '/identity/hospitals', 'own-memberships'],
      ['GET', '/identity/profile', 'own-profile'],
    ]);
    expect(exemptions.every((route) => route.requirements.length === 0)).toBe(
      true,
    );
    expect(
      inventory
        .filter((route) => route.boundary === 'permission-protected')
        .every((route) => route.requirements.length > 0),
    ).toBe(true);
    console.info('Production route contracts ' + JSON.stringify(inventory));
  });

  it('rejects an operation without an explicit method requirement during startup inspection', async () => {
    await expect(
      inspect([UnclassifiedRoute], inspectHttpRouteAuthorization),
    ).rejects.toMatchObject({
      response: { code: 'AUTHORIZATION_CONFIGURATION_INVALID' },
    });
  });

  it('records the same ALL and ANY groups for every alias of a classified method', async () => {
    const inventory = await inspect(
      [ClassifiedRoute],
      inspectHttpRouteAuthorization,
    );
    const routes = inventory.filter(
      (route) => route.controller === ClassifiedRoute.name,
    );
    expect(routes.map(({ path }) => path)).toEqual([
      '/hospitals/classified-route-test',
      '/hospitals/classified-route-test/details',
    ]);
    for (const route of routes) {
      expect(route).toMatchObject({
        method: 'GET',
        boundary: 'permission-protected',
        requirements: [
          { mode: 'ALL', codes: ['identity.membership.read.self'] },
          {
            mode: 'ANY',
            codes: ['organization.hospital.read', 'patient.record.create'],
          },
        ],
      });
    }
  });

  it('rejects a permission operation outside the hospital context guard boundary', async () => {
    await expect(
      inspect([OutOfContextRoute], inspectHttpRouteAuthorization),
    ).rejects.toMatchObject({
      response: { code: 'AUTHORIZATION_CONFIGURATION_INVALID' },
    });
  });
});
