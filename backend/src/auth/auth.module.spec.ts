import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthModule } from './auth.module.js';

describe('AuthModule', () => {
  it('should register AuthController', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();

    try {
      const controller = moduleRef.get(AuthController);

      expect(controller).toBeInstanceOf(AuthController);
    } finally {
      await moduleRef.close();
    }
  });
});
