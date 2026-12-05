import type { Request } from 'express';
import { CareContextService } from './care-context.service.js';
import type {
  ContextualOperationService,
  OperationPermissions,
} from './contextual-operation.service.js';

describe('Care patient self-context adapter', () => {
  const hospital = '682551d3-3f5e-47d3-bc34-5ff5473288a4';
  const patient = 'e2bc5841-8914-4886-8ec2-f38e908269d6';
  const req = {} as Request;
  const queryRaw =
    vi.fn<
      (sql: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>
    >();
  const execute = vi.fn(
    (
      _request: Request,
      _permissions: OperationPermissions,
      operation: (
        tx: { $queryRaw: typeof queryRaw },
        h: string,
      ) => Promise<unknown>,
    ) => operation({ $queryRaw: queryRaw }, hospital),
  );
  const care = new CareContextService({
    execute,
  } as unknown as ContextualOperationService);

  beforeEach(() => {
    execute.mockClear();
    queryRaw.mockReset();
  });

  it('binds the normalized patient UUID and verified hospital to the dedicated self operation', async () => {
    queryRaw.mockResolvedValueOnce([{ patientId: patient }]);
    await expect(care.readPatient(req, patient.toUpperCase())).resolves.toEqual(
      { patientId: patient },
    );
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      req,
      ['identity.membership.read.self'],
      expect.any(Function),
    );
    expect(queryRaw).toHaveBeenCalledExactlyOnceWith(
      expect.any(Array),
      hospital,
      patient,
    );
    expect(queryRaw.mock.lastCall?.[0].join('')).toContain(
      'hospitalflow_care.own_verified_patient_context(',
    );
  });

  it('fails closed immediately when the self operation returns no row', async () => {
    queryRaw.mockResolvedValueOnce([]);
    await expect(care.readPatient(req, patient)).rejects.toMatchObject({
      status: 404,
    });
    expect(queryRaw).toHaveBeenCalledOnce();
  });
});
