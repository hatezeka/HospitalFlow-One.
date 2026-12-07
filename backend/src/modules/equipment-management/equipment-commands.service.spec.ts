import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { ApplicationHttpError } from '../../http/application-errors.js';
import type { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { EquipmentCommandsService } from './equipment-commands.service.js';

describe(EquipmentCommandsService.name, () => {
  it('uses the non-retrying mutation boundary and preserves an unknown commit outcome', async () => {
    const outcome = new ApplicationHttpError('TRANSACTION_OUTCOME_UNKNOWN');
    const mutate = vi.fn().mockRejectedValue(outcome);
    const service = new EquipmentCommandsService({
      mutate,
    } as unknown as ContextualOperationService);
    const request = {} as Request;

    await expect(
      service.reserve(
        request,
        randomUUID(),
        { purpose: 'OPERATIONS', version: 1 },
        randomUUID(),
      ),
    ).rejects.toBe(outcome);
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      request,
      'none',
      expect.any(Function),
    );
  });
});
