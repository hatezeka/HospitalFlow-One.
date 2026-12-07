import {
  Body,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import * as z from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { HospitalApiController } from '../../http/api-routes.js';
import { CursorCodec, type CursorScope } from '../../http/cursor-codec.js';
import { requireIdempotencyKey } from '../../http/idempotency-key.js';
import { pageFromLookahead } from '../../http/pagination.js';
import { boundedInteger, uuidInput } from '../../http/request-fields.js';
import { pageResponse, successResponse } from '../../http/response-dto.js';
import { utcTimestampText } from '../../http/time-fields.js';
import { RequireAllPermissions } from '../authorization/permission-requirements.js';
import { requireResource } from '../contextual-access/resource-input.js';
import { HospitalContextService } from '../hospital-context/hospital-context.service.js';
import { emptyQuery } from '../workflow/workflow-contracts.js';
import {
  documentCommand,
  documentRead,
  emptyBody,
  endpointsQuery as messageQuery,
} from './notification-contracts.js';
import { NotificationOperationsService } from './notification-operations.service.js';

const createPermissions = ['communication.thread.create'] as const;
const threadPermissions = ['communication.thread.read'] as const;
const participantsPermissions = ['communication.participant.manage'] as const;
const listPermissions = ['communication.message.read'] as const;
const sendPermissions = ['communication.message.send'] as const;
const receiptPermissions = ['communication.message.acknowledge'] as const;

const version = boundedInteger(0, 2_147_483_646);
const threadId = z.strictObject({ threadId: uuidInput });
const participantId = z.strictObject({ participantId: uuidInput });
const messageId = z.strictObject({ messageId: uuidInput });
const receiptId = z.strictObject({ receiptId: uuidInput });
const thread = threadId.extend({
  requestId: uuidInput,
  version,
  participantId: uuidInput,
  joinedAt: utcTimestampText,
  createdAt: utcTimestampText,
});
const message = messageId.extend({
  senderMembershipId: uuidInput,
  body: z.string().min(1).max(1000),
  createdAt: utcTimestampText,
  receivedAt: utcTimestampText.nullable(),
});
const createBody = z.strictObject({ requestId: uuidInput });
const allowParticipant = z.strictObject({
  membershipId: uuidInput,
  expectedVersion: version,
});
const removeParticipant = z.strictObject({ expectedVersion: version });
const messageBody = z.strictObject({
  text: z
    .string()
    .min(1)
    .max(1000)
    .regex(/^[^\p{Cc}]+$/u)
    .refine((text) => text.trim() === text),
});

@HospitalApiController('communication/threads')
export class CommunicationThreadController {
  constructor(
    @Inject(NotificationOperationsService)
    private readonly operations: NotificationOperationsService,
    @Inject(HospitalContextService)
    private readonly hospitals: HospitalContextService,
    @Inject(CursorCodec) private readonly cursors: CursorCodec,
  ) {}

  @Post()
  @HttpCode(200)
  @RequireAllPermissions(...createPermissions)
  @documentCommand(
    'createContextualCommunicationThread',
    'Open a Care-scoped thread for an authorized request',
    threadId,
    true,
  )
  async create(
    @Req() request: Request,
    @Body({ schema: createBody }) body: z.output<typeof createBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command<string>(
      request,
      createPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.create_thread(${h}::uuid, ${body.requestId}::uuid, ${key}::uuid) AS item
    `,
    );
    return successResponse(request, threadId, { threadId: id });
  }

  @Get(':threadId')
  @RequireAllPermissions(...threadPermissions)
  @documentRead(
    'readContextualCommunicationThread',
    'Read thread metadata as a current participant',
    thread,
    { resource: true },
  )
  async read(
    @Req() request: Request,
    @Param({ schema: threadId }) path: z.output<typeof threadId>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const [row] = await this.operations.read<{ item: z.input<typeof thread> }>(
      request,
      threadPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.read_thread(${h}::uuid, ${path.threadId}::uuid) AS item
    `,
    );
    return successResponse(request, thread, requireResource(row?.item));
  }

  @Post(':threadId/participants')
  @HttpCode(200)
  @RequireAllPermissions(...participantsPermissions)
  @documentCommand(
    'addContextualCommunicationParticipant',
    'Add a current authorized Care participant',
    participantId,
    true,
  )
  async add(
    @Req() request: Request,
    @Param({ schema: threadId }) path: z.output<typeof threadId>,
    @Body({ schema: allowParticipant }) body: z.output<typeof allowParticipant>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command<string>(
      request,
      participantsPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.add_participant(
        ${h}::uuid, ${path.threadId}::uuid, ${body.membershipId}::uuid, ${body.expectedVersion}::integer, ${key}::uuid
      ) AS item
    `,
    );
    return successResponse(request, participantId, { participantId: id });
  }

  @Post(':threadId/participants/:participantId/remove')
  @HttpCode(200)
  @RequireAllPermissions(...participantsPermissions)
  @documentCommand(
    'removeContextualCommunicationParticipant',
    'Remove a participant and its thread access',
    participantId,
    true,
  )
  async remove(
    @Req() request: Request,
    @Param({ schema: threadId.extend(participantId.shape) })
    path: z.output<typeof threadId> & z.output<typeof participantId>,
    @Body({ schema: removeParticipant })
    body: z.output<typeof removeParticipant>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command<string>(
      request,
      participantsPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.remove_participant(
        ${h}::uuid, ${path.threadId}::uuid, ${path.participantId}::uuid, ${body.expectedVersion}::integer, ${key}::uuid
      ) AS item
    `,
    );
    return successResponse(request, participantId, { participantId: id });
  }

  @Get(':threadId/messages')
  @RequireAllPermissions(...listPermissions)
  @documentRead(
    'listContextualCommunicationMessages',
    'List messages visible to the current thread participant',
    message,
    { page: true, resource: true },
  )
  async messages(
    @Req() request: Request,
    @Param({ schema: threadId }) path: z.output<typeof threadId>,
    @Query({ schema: messageQuery }) query: z.output<typeof messageQuery>,
  ) {
    const { subject, hospitalId, membershipId } =
      this.hospitals.requireContext(request);
    const scope: CursorScope = {
      collection: 'communication.thread.messages',
      hospitalId,
      subject,
      membershipId,
      order: 'createdAt:desc,messageId:desc',
      filters: [path.threadId],
    };
    const rows = await this.operations.read<z.input<typeof message>>(
      request,
      listPermissions,
      (h) => {
        const before = query.cursor
          ? this.cursors.decode(query.cursor, scope)
          : null;
        return Prisma.sql`
        SELECT m.message_id AS "messageId", m.sender_membership_id AS "senderMembershipId",
          m.body, m.created_at AS "createdAt", m.received_at AS "receivedAt"
        FROM hospitalflow_communication.list_messages(
          ${h}::uuid, ${path.threadId}::uuid, ${before?.timestamp ?? null}::timestamptz,
          ${before?.id ?? null}::uuid, ${query.limit + 1}::integer
        ) WITH ORDINALITY m ORDER BY m.ordinality
      `;
      },
    );
    return pageResponse(
      request,
      message,
      pageFromLookahead(rows, query.limit, (last) =>
        this.cursors.encode(
          { timestamp: last.createdAt, id: last.messageId },
          scope,
        ),
      ),
    );
  }

  @Post(':threadId/messages')
  @HttpCode(200)
  @RequireAllPermissions(...sendPermissions)
  @documentCommand(
    'sendContextualCommunicationMessage',
    'Record a plain-text message within an authorized Care thread',
    messageId,
    true,
  )
  async send(
    @Req() request: Request,
    @Param({ schema: threadId }) path: z.output<typeof threadId>,
    @Body({ schema: messageBody }) body: z.output<typeof messageBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const key = requireIdempotencyKey(request);
    const id = await this.operations.command<string>(
      request,
      sendPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.send_message(${h}::uuid, ${path.threadId}::uuid, ${body.text}::text, ${key}::uuid) AS item
    `,
    );
    return successResponse(request, messageId, { messageId: id });
  }

  @Post(':threadId/messages/:messageId/receipt')
  @HttpCode(200)
  @RequireAllPermissions(...receiptPermissions)
  @documentCommand(
    'confirmContextualMessageReceipt',
    'Confirm receipt of a visible message from another participant',
    receiptId,
  )
  async receipt(
    @Req() request: Request,
    @Param({ schema: threadId.extend(messageId.shape) })
    path: z.output<typeof threadId> & z.output<typeof messageId>,
    @Body({ schema: emptyBody }) _body: z.output<typeof emptyBody>,
    @Query({ schema: emptyQuery }) _query: z.output<typeof emptyQuery>,
  ) {
    const id = await this.operations.command<string>(
      request,
      receiptPermissions,
      (h) => Prisma.sql`
      SELECT hospitalflow_communication.confirm_message_receipt(${h}::uuid, ${path.threadId}::uuid, ${path.messageId}::uuid) AS item
    `,
    );
    return successResponse(request, receiptId, { receiptId: id });
  }
}
