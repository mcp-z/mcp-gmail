import type { gmail_v1 } from '@googleapis/gmail';
import { extractCurrentMessageFromHtml, stripHtml } from '@mcp-z/email';

export interface BodyExtractionOptions {
  /** Format to return: 'text' extracts plain text, 'html' preserves HTML structure */
  contentType?: 'text' | 'html';
  /** When true, removes quoted thread history from HTML content */
  excludeThreadHistory?: boolean;
}

export interface AttachmentInfo {
  id: string;
  filename: string;
  mimeType: string;
  size?: number;
}

type Part = gmail_v1.Schema$MessagePart;

const decode = (data: string): string => Buffer.from(data, 'base64').toString('utf-8');

// Depth-first search so text nested under multipart/mixed > multipart/alternative is found.
// Parts that carry a filename are attachments, never the body.
function findPart(part: Part, mimeType: string): Part | undefined {
  if (!part.filename && part.mimeType === mimeType && part.body?.data) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return undefined;
}

export function extractBodyFromPayload(payload: Part, options: BodyExtractionOptions = {}): string {
  const { contentType = 'text', excludeThreadHistory = false } = options;
  if (!payload) return '';

  // A non-multipart message keeps its body on the payload itself
  if (payload.body?.data) return decode(payload.body.data);

  const plain = findPart(payload, 'text/plain');
  const htmlPart = findPart(payload, 'text/html');

  // text wants text/plain with html as fallback; html wants text/html with plain as fallback
  if (contentType === 'text' && plain?.body?.data) return decode(plain.body.data);
  if (htmlPart?.body?.data) {
    let html = decode(htmlPart.body.data);
    if (excludeThreadHistory) html = extractCurrentMessageFromHtml(html);
    return contentType === 'html' ? html : stripHtml(html);
  }
  if (plain?.body?.data) return decode(plain.body.data);
  return '';
}

/** Lists parts that have a filename and an attachmentId (or inline data), at any depth. */
export function extractAttachmentsFromPayload(payload: Part | undefined): AttachmentInfo[] {
  const out: AttachmentInfo[] = [];
  const walk = (part: Part) => {
    if (part.filename && part.body?.attachmentId) {
      const info: AttachmentInfo = { id: part.body.attachmentId, filename: part.filename, mimeType: part.mimeType ?? 'application/octet-stream' };
      if (typeof part.body.size === 'number') info.size = part.body.size;
      out.push(info);
    }
    for (const child of part.parts ?? []) walk(child);
  };
  if (payload) walk(payload);
  return out;
}
