import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { ApplicationHttpError } from '../../http/application-errors.js';
import type { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { LaboratoryCommandsService } from './laboratory-commands.service.js';
import { recordBody, versionView } from './laboratory-contracts.js';

describe('Laboratory command and result contracts', () => {
  const maximumPrecision = '12345678901234567890.123456789012345678';

  it('keeps result values as exact text at the request and response boundaries', () => {
    const draft = {
      version: 0,
      values: { MEASURE: { value: maximumPrecision } },
    };
    expect(recordBody.parse(draft)).toEqual(draft);
    expect(
      recordBody.safeParse({ version: 0, values: { MEASURE: { value: 0 } } })
        .success,
    ).toBe(false);
    const version = {
      versionId: randomUUID(),
      number: 1,
      submitted: false,
      approved: null,
      rejectionReason: null,
      releaseId: null,
      correctionReason: null,
      componentValues: {
        MEASURE: { kind: 'NUMERIC', value: maximumPrecision },
      },
    };
    expect(versionView.parse(version)).toEqual(version);
    expect(
      versionView.safeParse({
        ...version,
        componentValues: {
          MEASURE: { kind: 'NUMERIC', value: maximumPrecision + '9' },
        },
      }).success,
    ).toBe(false);
  });

  it('uses the non-retrying transaction boundary and propagates unknown commit outcomes', async () => {
    const request = {} as Request;
    const outcome = new ApplicationHttpError('TRANSACTION_OUTCOME_UNKNOWN');
    const mutate = vi.fn().mockRejectedValue(outcome);
    const service = new LaboratoryCommandsService({
      mutate,
    } as unknown as ContextualOperationService);
    await expect(
      service.recordResult(
        request,
        { itemId: randomUUID() },
        { version: 0, values: { MEASURE: { value: maximumPrecision } } },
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
