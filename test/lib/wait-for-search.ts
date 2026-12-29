import { toGmailQuery } from '../../src/email/querying/query-builder.ts';
import type { GmailQuery } from '../../src/schemas/gmail-query-schema.ts';
import isNotFound from './not-found.ts';
import waitFor from './wait-for.ts';

type GmailClient = {
  users: {
    messages: {
      list: (args: Record<string, unknown>) => Promise<{ data?: { messages?: unknown[] } }>;
    };
  };
};

interface WaitForSearchOptions {
  limit?: number; // Max results (default: 5)
  expectedId?: string; // Wait for specific message ID in results
}

/**
 * Wait for Gmail search results using the same query compilation (GmailQuery → toGmailQuery) as the message-search tool.
 * With `expectedId`, waits until that message is among the results.
 */
export default function waitForSearch(gmail: GmailClient, query: GmailQuery | string, opts: WaitForSearchOptions = {}): Promise<unknown[]> {
  const q = typeof query === 'string' ? query : toGmailQuery(query).q;
  return waitFor(`search results for ${JSON.stringify(query)}${opts.expectedId ? ` including ${opts.expectedId}` : ''}`, async () => {
    try {
      const resp = await gmail.users.messages.list({ userId: 'me', q, maxResults: opts.limit ?? 5 });
      const messages = resp.data?.messages;
      if (!Array.isArray(messages) || messages.length === 0) return undefined;
      if (opts.expectedId && !messages.some((m) => (m as { id?: unknown }).id === opts.expectedId)) return undefined;
      return messages;
    } catch (error) {
      if (!isNotFound(error)) throw error;
      return undefined;
    }
  });
}
