import '../../../lib/env-loader.ts';
import { pathToFileURL } from 'node:url';
import type { StorageExtra } from '@mcp-z/mcp-gmail';
import { mcp } from '@mcp-z/mcp-gmail';
import type { EnrichedExtra } from '@mcp-z/oauth-google';
import { ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import assert from 'assert';
import { mkdirSync, readdirSync } from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import * as path from 'path';
import type { Input } from '../../../../src/mcp/tools/messages-export-csv.ts';
import { createExtra, type TypedHandler } from '../../../lib/create-extra.ts';
import createMiddlewareContext from '../../../lib/create-middleware-context.ts';

// A failed write or query must answer the call and leave the server running. The first test reads one message from the live test account
// (maxItems 1). The second sends no valid credentials, so the query fails after the file is open, and it needs no account.
describe('messages-export-csv failures', () => {
  const base = path.resolve('.tmp', `export-failures-${process.pid}`);
  const store = path.join(base, 'store');
  const storageContext = { resourceStoreUri: pathToFileURL(store).href, baseUrl: 'http://127.0.0.1:3000', transport: { type: 'http', port: 3000 } } as const;
  const input = (filename: string): Input => ({ folder: 'all', query: {}, maxItems: 1, filename, contentType: 'text', excludeThreadHistory: false });

  beforeEach(() => {
    safeRmSync(store, { recursive: true, force: true });
    mkdirSync(store, { recursive: true });
  });
  after(() => safeRmSync(base, { recursive: true, force: true }));

  it('a filename too long for the file system fails the call, leaves no file, hides the store path, and the process exports again', async () => {
    const middlewareContext = await createMiddlewareContext();
    const handler = middlewareContext.middleware.withToolAuth(mcp.toolFactories.messagesExportCsv()).handler as TypedHandler<Input, EnrichedExtra & StorageExtra>;

    await assert.rejects(handler(input(`${'x'.repeat(300)}.csv`), createExtra(storageContext)), (error: unknown) => {
      assert.ok(error instanceof ProtocolError, String(error));
      assert.strictEqual(error.code, ProtocolErrorCode.InternalError);
      assert.match(error.message, /^Error exporting messages to CSV: E[A-Z0-9]+$/);
      if (process.platform !== 'win32') assert.strictEqual(error.message, 'Error exporting messages to CSV: ENAMETOOLONG');
      const everything = `${error.message}${JSON.stringify(error.data ?? {})}`;
      assert.ok(!everything.includes(base) && !everything.includes(store) && !everything.includes(path.basename(base)), 'the store path is not sent to the caller');
      return true;
    });
    assert.deepStrictEqual(readdirSync(store), [], 'no file in the store');

    const result = await handler(input('after-failure.csv'), createExtra(storageContext));
    const exported = (result.structuredContent as { result?: { type?: string; filename?: string } } | undefined)?.result;
    assert.strictEqual(exported?.type, 'success');
    assert.strictEqual(readdirSync(store).length, 1);
  });

  it('a query that fails after the file is open leaves no file in the store', async () => {
    // The placeholder auth of createExtra() has no way to get a token, so the first request fails after the header is written.
    const handler = mcp.toolFactories.messagesExportCsv().handler as unknown as TypedHandler<Input, EnrichedExtra & StorageExtra>;
    await assert.rejects(handler(input('query-fails.csv'), createExtra(storageContext)), (error: unknown) => {
      assert.ok(error instanceof ProtocolError, String(error));
      return true;
    });
    assert.deepStrictEqual(readdirSync(store), [], 'no file in the store');
  });

  it('a filename containing NUL fails over HTTP with its error code only, hiding the store path', async () => {
    const handler = mcp.toolFactories.messagesExportCsv().handler as unknown as TypedHandler<Input, EnrichedExtra & StorageExtra>;
    await assert.rejects(handler(input('n\u0000ul.csv'), createExtra(storageContext)), (error: unknown) => {
      assert.ok(error instanceof ProtocolError, String(error));
      assert.strictEqual(error.code, ProtocolErrorCode.InternalError);
      assert.strictEqual(error.message, 'Error exporting messages to CSV: ERR_INVALID_ARG_VALUE');
      const everything = `${error.message}${JSON.stringify(error.data ?? {})}`;
      assert.ok(!everything.includes(base) && !everything.includes(store) && !everything.includes(path.basename(base)), 'the store path is not sent to the caller');
      return true;
    });
    assert.deepStrictEqual(readdirSync(store), [], 'no file in the store');
  });
});
