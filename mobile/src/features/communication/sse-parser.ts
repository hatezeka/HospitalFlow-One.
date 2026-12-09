/**
 * Incremental P15 framing. A token is copied into Last-Event-ID only after a
 * validated invalidation is applied by the coordinator.
 */
const MAX_LINE_LENGTH = 4_096;
const MAX_FRAME_LENGTH = 8_192;
const MAX_BATCH_FRAMES = 128;

export type InboxFrame =
  | { readonly kind: 'invalidate'; readonly id: string }
  | { readonly kind: 'activity' }
  | { readonly kind: 'retry'; readonly milliseconds: number };

export class InvalidInboxStream extends Error {
  constructor() {
    super('Invalid notification stream.');
  }
}

/** Opaque transport value. Do not parse or normalize the signed token. */
export const isResumeId = (value: string): boolean => /^[\x21-\x7E]{1,300}$/.test(value);

export function createInboxParser() {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let line = '';
  let afterCR = false;
  let data = '';
  let event = '';
  let id = '';
  let length = 0;
  let hasData = false;
  let hadEvent = false;
  let hadId = false;

  function field(text: string, out: InboxFrame[]) {
    if (text === '') {
      if (hasData) {
        let value: unknown;
        try {
          value = JSON.parse(data);
        } catch {
          throw new InvalidInboxStream();
        }
        if (event !== 'inbox.invalidate' || !isResumeId(id) || typeof value !== 'object' || value === null ||
          Array.isArray(value) || Object.keys(value).length !== 1 ||
          (value as { resource?: unknown }).resource !== 'notification.inbox') throw new InvalidInboxStream();
        out.push({ kind: 'invalidate', id });
      } else if (hadEvent || hadId) {
        throw new InvalidInboxStream();
      }
      data = event = id = '';
      length = 0;
      hasData = hadEvent = hadId = false;
      return;
    }
    length += text.length + 1;
    if (length > MAX_FRAME_LENGTH) throw new InvalidInboxStream();
    if (text.startsWith(':')) {
      out.push({ kind: 'activity' });
      return;
    }
    const colon = text.indexOf(':');
    const name = colon === -1 ? text : text.slice(0, colon);
    const raw = colon === -1 ? '' : text.slice(colon + 1);
    const value = raw.startsWith(' ') ? raw.slice(1) : raw;
    switch (name) {
      case 'event':
        if (hadEvent) throw new InvalidInboxStream();
        event = value;
        hadEvent = true;
        break;
      case 'id':
        if (hadId || !isResumeId(value)) throw new InvalidInboxStream();
        id = value;
        hadId = true;
        break;
      case 'data':
        data += hasData ? '\n' + value : value;
        hasData = true;
        break;
      case 'retry':
        if (/^\d{1,8}$/.test(value)) out.push({ kind: 'retry', milliseconds: Number(value) });
        break;
    }
  }

  function push(bytes?: Uint8Array): readonly InboxFrame[] {
    const out: InboxFrame[] = [];
    const decoded = bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode();
    for (const character of decoded) {
      if (afterCR && character === '\n') {
        afterCR = false;
        continue;
      }
      afterCR = character === '\r';
      if (character === '\r' || character === '\n') {
        field(line, out);
        if (out.length > MAX_BATCH_FRAMES) throw new InvalidInboxStream();
        line = '';
      } else {
        line += character;
        if (line.length > MAX_LINE_LENGTH) throw new InvalidInboxStream();
      }
    }
    return out;
  }

  return { push };
}
