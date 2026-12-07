import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { Request, Response } from 'express';
import { setTimeout as delay } from 'node:timers/promises';
import { ApplicationHttpError } from '../../http/application-errors.js';
import { CursorCodec, type CursorScope } from '../../http/cursor-codec.js';
import { bearerToken } from '../auth/access-token.js';
import { requireVerifiedIdentity } from '../auth/supabase-auth.guard.js';
import { SupabaseTokenVerifier } from '../auth/supabase-token-verifier.js';
import { notificationContextPermissions } from '../contextual-access/communication-context.service.js';
import { ContextualOperationService } from '../contextual-access/contextual-operation.service.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';

const pollMs = 2_000;
const heartbeatMs = 10_000;
const lifetimeMs = 60_000;
const maximumConnections = 64;
const maximumPerSubject = 2;

interface Connection {
  subject: string;
  hospitalId: string;
  stop: AbortController;
  response: Response;
}

function lastEventId(request: Request): string | undefined {
  const header = request.headers['last-event-id'];
  if (
    (request.headersDistinct?.['last-event-id']?.length ?? 0) > 1 ||
    Array.isArray(header)
  ) {
    throw new ApplicationHttpError('CURSOR_INVALID');
  }
  return header;
}

@Injectable()
export class NotificationRealtimeService implements OnModuleDestroy {
  private readonly active = new Set<Connection>();
  private closing = false;

  constructor(
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(ContextualOperationService)
    private readonly operations: ContextualOperationService,
    @Inject(SupabaseTokenVerifier)
    private readonly verifier: SupabaseTokenVerifier,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  connectionsAt(hospitalId: string): number {
    return [...this.active].filter(
      (connection) => connection.hospitalId === hospitalId,
    ).length;
  }

  async open(request: Request, response: Response) {
    const identity = requireVerifiedIdentity(request);
    const { subject, membershipId, hospitalId } =
      this.hospitals.requireContext(request);
    if (this.closing) throw new ApplicationHttpError('REALTIME_UNAVAILABLE');
    if (
      this.active.size >= maximumConnections ||
      [...this.active].filter((connection) => connection.subject === subject)
        .length >= maximumPerSubject
    ) {
      response.setHeader('Retry-After', '3');
      throw new ApplicationHttpError('REALTIME_CAPACITY_REACHED', {
        retryable: true,
      });
    }

    const scope: CursorScope = {
      collection: 'communication.notifications.realtime',
      subject,
      membershipId,
      hospitalId,
      order: 'observed-revision',
      filters: [],
    };
    const resume = lastEventId(request);
    let previous =
      resume === undefined
        ? undefined
        : this.cursors.decodeRevision(resume, scope);
    const connection = {
      subject,
      hospitalId,
      stop: new AbortController(),
      response,
    };
    const signal = connection.stop.signal;
    const cancel = () => connection.stop.abort();
    this.active.add(connection);
    response.once('close', cancel);
    response.once('error', cancel);
    const deadline = Math.min(
      Date.now() + lifetimeMs,
      identity.expiresAt * 1000,
    );
    const lifetime = setTimeout(
      () => this.closeConnection(connection),
      Math.max(1, deadline - Date.now()),
    );
    lifetime.unref();

    try {
      const token = bearerToken(request);
      let revision = await this.revision(request);
      if (signal.aborted || response.destroyed) return;

      response.status(200);
      response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store, no-transform');
      response.setHeader('X-Accel-Buffering', 'no');
      if (!response.write('retry: 3000\n\n')) {
        response.destroy();
        return;
      }
      let lastWrite = Date.now();
      while (!signal.aborted && !response.destroyed) {
        const tag = this.cursors.revisionTag(revision, scope);
        const now = Date.now();
        let frame: string | undefined;
        if (tag !== previous) {
          const id = this.cursors.encodeRevision(tag, scope);
          frame =
            'id: ' +
            id +
            '\nevent: inbox.invalidate\ndata: {"resource":"notification.inbox"}\n\n';
          previous = tag;
        } else if (now - lastWrite >= heartbeatMs) {
          frame = ': heartbeat\n\n';
        }
        if (frame !== undefined) {
          if (!response.write(frame)) {
            response.destroy();
            break;
          }
          lastWrite = now;
        }
        await delay(
          Math.min(pollMs, Math.max(1, deadline - Date.now())),
          undefined,
          { signal },
        );
        if (signal.aborted || Date.now() >= deadline) break;
        const current = await this.verifier.verify(token);
        if (signal.aborted || current.id !== identity.id) break;
        revision = await this.revision(request);
      }
    } catch (error) {
      if (!response.headersSent && !signal.aborted && !response.destroyed)
        throw error;
    } finally {
      clearTimeout(lifetime);
      this.active.delete(connection);
      response.off('close', cancel);
      response.off('error', cancel);
      if (
        response.headersSent &&
        !response.destroyed &&
        !response.writableEnded
      )
        response.end();
    }
  }

  private revision(request: Request) {
    return this.operations.execute(
      request,
      notificationContextPermissions,
      async (tx, h) => {
        const [row] = await tx.$queryRaw<{ revision: string }[]>`
        SELECT hospitalflow_communication.inbox_revision(${h}::uuid) AS revision
      `;
        return requireResource(row).revision;
      },
    );
  }

  private closeConnection(connection: Connection) {
    connection.stop.abort();
    const { response } = connection;
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) response.end();
    else response.destroy();
  }

  onModuleDestroy() {
    this.closing = true;
    for (const connection of this.active) this.closeConnection(connection);
  }
}
