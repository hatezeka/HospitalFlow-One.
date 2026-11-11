import { PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { AuthController } from './auth.controller.js';

describe('AuthController', () => {
  it('should be defined', () => {
    const controller = new AuthController();

    expect(controller).toBeDefined();
  });

  it('should use the auth route prefix', () => {
    const path = Reflect.getMetadata(
      PATH_METADATA,
      AuthController,
    ) as unknown;

    expect(path).toBe('auth');
  });
});
