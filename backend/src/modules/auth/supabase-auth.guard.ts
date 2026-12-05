import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { bearerToken, ensureUnexpired } from './access-token.js';
import { authenticationDenied } from './auth-errors.js';
import { PUBLIC_ROUTE } from './public-route.js';
import {
  SupabaseTokenVerifier,
  type VerifiedIdentity,
} from './supabase-token-verifier.js';

const verifiedRequests = new WeakMap<Request, VerifiedIdentity>();
const verifiedIdentities = new WeakSet<VerifiedIdentity>();

export function assertVerifiedRequestIdentity(
  identity: VerifiedIdentity,
): void {
  if (!verifiedIdentities.has(identity)) {
    throw authenticationDenied('AUTH_CONTEXT_MISSING');
  }
  ensureUnexpired(identity.expiresAt);
}

export function requireVerifiedIdentity(request: Request): VerifiedIdentity {
  const identity = verifiedRequests.get(request);
  if (!identity) {
    throw authenticationDenied('AUTH_CONTEXT_MISSING');
  }
  return identity;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SupabaseTokenVerifier)
    private readonly verifier: SupabaseTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      throw authenticationDenied('AUTH_CONTEXT_MISSING');
    }
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    ) {
      return true;
    }

    const http = context.switchToHttp();
    const response = http.getResponse<Response>();
    response.setHeader('Cache-Control', 'no-store');
    const request = http.getRequest<Request | undefined>();
    if (!request?.headers) {
      throw authenticationDenied('AUTH_CONTEXT_MISSING');
    }
    verifiedRequests.delete(request);

    try {
      const identity = await this.verifier.verify(bearerToken(request));
      verifiedIdentities.add(identity);
      verifiedRequests.set(request, identity);
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        response.setHeader('WWW-Authenticate', 'Bearer');
      }
      throw error;
    }
  }
}
