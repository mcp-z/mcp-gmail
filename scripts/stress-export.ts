#!/usr/bin/env node

/**
 * Gmail export stress test, against the real test account. Run it by hand when the quota handling changes:
 *
 *   npm run test:stress
 *
 * Exports the newest messages of the test mailbox again and again until Gmail refuses a request because the per-minute quota is used up,
 * and checks every file against Gmail's own list of messages. It creates no mail, and removes the files it exported.
 * Do not run it while CI or another test run uses the same account.
 */

import '../test/lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import { type EnrichedExtra, LoopbackOAuthProvider } from '@mcp-z/oauth-google';
import type { CallToolResult } from '@mcp-z/server';
import assert from 'assert';
import { parse } from 'csv-parse/sync';
import { mkdir, readFile, rm } from 'fs/promises';
import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { GOOGLE_SCOPE } from '../src/constants.ts';
import { googleAuth } from '../src/lib/google-auth.ts';
import createTool, { type Input, type Output } from '../src/mcp/tools/messages-export-csv.ts';
import type { StorageExtra } from '../src/types.ts';
import { createConfig } from '../test/lib/config.ts';
import createTokenStore from '../test/lib/create-token-store.ts';

/** More than Gmail's published quota lets one account read in a minute. */
const MESSAGES = 300;
const MAX_EXPORTS = 10;

async function newestIds(gmail: gmail_v1.Gmail): Promise<string[]> {
  const { data } = await gmail.users.messages.list({ userId: 'me', maxResults: MESSAGES });
  return (data.messages ?? []).map((message) => message.id as string).sort();
}

async function stressExport(): Promise<void> {
  let waits = 0;
  const logger = {
    debug() {},
    info(message: unknown) {
      if (typeof message === 'string' && message.startsWith('Gmail quota used up')) waits += 1;
    },
    warn: console.warn,
    error: console.error,
  };

  // The suites space out their requests to stay under the quota; this provider does not.
  const config = createConfig();
  const provider = new LoopbackOAuthProvider({ service: config.name, clientId: config.clientId, clientSecret: config.clientSecret, scope: GOOGLE_SCOPE, headless: true, logger, tokenStore: await createTokenStore() });
  const gmail = gmailApi({ version: 'v1', auth: googleAuth(provider.toAuthProvider(await provider.getUserEmail())) });
  const exportCsv = provider.authMiddleware().withToolAuth(createTool()).handler as unknown as (input: Input, extra: EnrichedExtra & StorageExtra) => Promise<CallToolResult>;

  const store = path.resolve('.tmp', `stress-export-${process.pid}`);
  await mkdir(store, { recursive: true });
  try {
    const expected = await newestIds(gmail);
    assert.strictEqual(expected.length, MESSAGES, 'the test mailbox has too few messages');

    for (let run = 1; run <= MAX_EXPORTS && waits === 0; run += 1) {
      const started = Date.now();
      const extra = { logger, storageContext: { resourceStoreUri: pathToFileURL(store).href, transport: { type: 'stdio' } } } as unknown as EnrichedExtra & StorageExtra;
      const answer = await exportCsv({ folder: 'all', maxItems: MESSAGES, filename: 'stress.csv', contentType: 'text', excludeThreadHistory: false }, extra);
      const result = (answer.structuredContent as { result: Output }).result;
      assert.ok(result.type === 'success', `export answered ${result.type}`);

      const rows = parse(await readFile(fileURLToPath(result.uri), 'utf8'), { columns: true }) as { id: string }[];
      assert.deepStrictEqual(rows.map((row) => row.id).sort(), expected, 'the file must hold every message exactly once');
      assert.strictEqual(result.rowCount, expected.length);
      console.log(`Export ${run}: ${rows.length} of ${expected.length} messages, ${waits} waits for the quota, ${Math.round((Date.now() - started) / 1000)} s`);
    }
    assert.ok(waits > 0, `the quota was never used up in ${MAX_EXPORTS} exports, so nothing was proven`);
    console.log('Passed: Gmail refused requests, and no message was lost');
  } finally {
    await rm(store, { recursive: true, force: true });
  }
}

stressExport().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
