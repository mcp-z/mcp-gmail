import type { gmail_v1 } from '@googleapis/gmail';
import type { ExecutionResult } from '@mcp-z/email';
import { MAX_PAGE_SIZE } from '../../constants.ts';
import type { MailFolder } from '../../labels/mail-folder.ts';
import type { GmailQuery as QueryNode } from '../../schemas/gmail-query-schema.ts';
import type { Logger } from '../../types.ts';
import { searchMessages } from './search-execution.ts';

export interface ExecuteQueryOptions {
  client: gmail_v1.Gmail;
  logger: Logger;
  pageSize?: number;
  pageToken?: string;
  includeBody?: boolean;
  /** Without it, the whole mailbox except spam and trash. */
  folder?: MailFolder;
  signal?: AbortSignal | undefined;
}

/**
 * Execute one page of a Gmail query.
 * Waits when Gmail's per-minute quota is used up; any other provider error goes directly to the caller.
 */
export async function executeQuery<T>(query: QueryNode | undefined, options: ExecuteQueryOptions, transform: (item: unknown) => T): Promise<ExecutionResult<T>> {
  const { client, logger, pageSize, pageToken, includeBody, folder, signal } = options;

  // Validate pagination parameters
  if (pageSize !== undefined && (pageSize < 1 || pageSize > MAX_PAGE_SIZE)) {
    throw new Error(`pageSize must be between 1 and ${MAX_PAGE_SIZE}`);
  }

  if (pageToken !== undefined && typeof pageToken === 'string' && pageToken.trim().length === 0) {
    logger.info('Empty pageToken provided, ignoring');
  }

  logger.info('executeQuery: executing direct Gmail query');

  try {
    const result = await searchMessages(client, {
      ...(query !== undefined && { query }),
      pageSize: pageSize ?? 50,
      pageToken: pageToken && pageToken.trim().length > 0 ? pageToken : undefined,
      includeBody: includeBody ?? false,
      ...(folder && { folder }),
      signal,
      logger,
    });

    // Transform results
    const transformedResults = result.messages.map(transform);

    logger.info(`executeQuery: succeeded with ${transformedResults.length} results`);

    return {
      success: true,
      items: transformedResults,
      metadata: {
        nextPageToken: result.nextPageToken,
      },
    };
  } catch (error) {
    // Re-throw errors directly - no fallback logic
    logger.error('executeQuery: failed', { error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
