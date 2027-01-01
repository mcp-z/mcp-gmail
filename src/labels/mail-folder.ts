import type { gmail_v1 } from '@googleapis/gmail';
import { ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import { z } from 'zod';
import { quotaRetryOptions } from '../lib/quota-retry.ts';
import type { Logger } from '../types.ts';
import { type LabelRef, resolveLabel } from './gmail-labels.ts';

export const DEFAULT_FOLDER = 'inbox';

export const FolderSchema = z
  .string()
  .trim()
  .min(1)
  .default(DEFAULT_FOLDER)
  .describe(
    'Folder to read messages from. Default: inbox. Leave it unset for a general request such as "download my email" or "all my messages": people mean their inbox. Set it only when the user names another place: sent, drafts, spam, trash, or the name of a Gmail label from labels-list. Use all (the whole mailbox except spam and trash) only when the user asks for archived mail or for mail outside the inbox. Gmail lets about 100 messages a minute be read, so a whole mailbox can take hours. The query filters within this folder. With a pageToken, pass the same folder again.'
  );

export const ResultFolderSchema = z.string().describe('Folder the messages were read from');

export interface MailFolder {
  name: string;
  /** Absent for the whole mailbox. */
  labelIds?: string[];
  includeSpamTrash?: boolean;
}

const KNOWN_FOLDERS = new Map<string, Omit<MailFolder, 'name'>>([
  ['inbox', { labelIds: ['INBOX'] }],
  ['sent', { labelIds: ['SENT'] }],
  ['drafts', { labelIds: ['DRAFT'] }],
  ['spam', { labelIds: ['SPAM'], includeSpamTrash: true }],
  ['trash', { labelIds: ['TRASH'], includeSpamTrash: true }],
  ['all', {}],
]);

function findLabel(labels: LabelRef[], ref: string) {
  const exact = resolveLabel(labels, ref);
  if (exact) return exact;
  const sameLetters = labels.filter((l) => l.id && l.name?.toLowerCase() === ref.toLowerCase());
  return sameLetters.length === 1 ? { id: sameLetters[0]?.id as string, name: sameLetters[0]?.name as string } : undefined;
}

/** Find the folder a tool call names. An unknown name is an error, never an empty result. */
export async function resolveFolder(gmail: gmail_v1.Gmail, ref: string, options: { logger: Logger; signal?: AbortSignal | undefined }): Promise<MailFolder> {
  const key = ref.trim().toLowerCase();
  const known = KNOWN_FOLDERS.get(key);
  if (known) return { name: key, ...known };

  const response = await gmail.users.labels.list({ userId: 'me' }, quotaRetryOptions(options));
  const label = findLabel(response.data.labels ?? [], ref.trim());
  if (!label) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Folder not found: "${ref}". Use inbox, sent, drafts, spam, trash, all, or the name of a label from labels-list`);
  }
  return { name: label.name, labelIds: [label.id] };
}
