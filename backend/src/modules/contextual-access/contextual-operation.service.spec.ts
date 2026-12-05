import type { Request } from 'express';
import { AuthorizationService } from '../authorization/authorization.service.js';
import { DatabaseService } from '../database/database.service.js';
import {
  HospitalContextService,
  type HospitalTransaction,
} from '../hospital-context/hospital-context.service.js';
import { ContextualOperationService } from './contextual-operation.service.js';

describe('Contextual SQL operation scope', () => {
  it('requires verified identity before any operation or database side effect', async () => {
    const database = { runtimeTransactionAs: vi.fn() };
    const contexts = new HospitalContextService(
      database as unknown as DatabaseService,
    );
    const services = new ContextualOperationService(
      contexts,
      new AuthorizationService(contexts),
    );
    const operation = vi.fn();

    await expect(
      services.execute(
        { headers: {} } as Request,
        ['encounter.read.assigned'],
        operation,
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(database.runtimeTransactionAs).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });

  it('rejects a shaped transaction when the client is not owned by the live scope', async () => {
    const scope = {
      context: { hospitalId: '91b2e7c6-517e-4e38-93a9-8aee9721db00' },
    } as HospitalTransaction;
    const require = vi.fn().mockResolvedValue(undefined);
    const execute = vi.fn(
      (
        _req: Request,
        work: (transaction: HospitalTransaction) => Promise<unknown>,
      ) => work(scope),
    );
    const services = new ContextualOperationService(
      { execute } as unknown as HospitalContextService,
      { require } as unknown as AuthorizationService,
    );
    const operation = vi.fn();

    await expect(
      services.execute({} as Request, ['encounter.read.assigned'], operation),
    ).rejects.toMatchObject({ status: 409 });
    expect(execute.mock.lastCall).toBeDefined();
    expect(operation).not.toHaveBeenCalled();
  });
});
