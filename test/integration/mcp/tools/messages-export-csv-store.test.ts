import '../../../lib/env-loader.ts';
import { pathToFileURL } from 'node:url';
import type { StorageExtra } from '@mcp-z/mcp-gmail';
import { mcp } from '@mcp-z/mcp-gmail';
import type { EnrichedExtra } from '@mcp-z/oauth-google';
import { createFileServingRouter, type TypedToolResult } from '@mcp-z/server';
import assert from 'assert';
import express from 'express';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as path from 'path';
import type { Input, Output } from '../../../../src/mcp/tools/messages-export-csv.ts';
import { createExtra, type TypedHandler } from '../../../lib/create-extra.ts';
import createMiddlewareContext from '../../../lib/create-middleware-context.ts';

// Reads one message from the live test account (maxItems 1) and creates nothing there. The export is written under the
// store, and the file server of http.ts, built the same way here, serves the returned link.
describe('messages-export-csv filename over HTTP', () => {
  const base = path.resolve('.tmp', `export-store-${process.pid}`);
  const store = path.join(base, 'store');
  let handler: TypedHandler<Input, EnrichedExtra & StorageExtra>;
  let listener: http.Server;
  let port = 0;

  before(async () => {
    const middlewareContext = await createMiddlewareContext();
    handler = middlewareContext.middleware.withToolAuth(mcp.toolFactories.messagesExportCsv()).handler;
    mkdirSync(store, { recursive: true });
    const app = express();
    app.use('/files', createFileServingRouter({ resourceStoreUri: pathToFileURL(store).href }, { contentType: 'text/csv', contentDisposition: 'attachment' }));
    listener = http.createServer(app);
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    port = (listener.address() as AddressInfo).port;
  });

  after(async () => {
    listener.closeAllConnections();
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    safeRmSync(base, { recursive: true, force: true });
  });

  async function exportAs(filename: string) {
    const storageContext = { resourceStoreUri: pathToFileURL(store).href, baseUrl: `http://127.0.0.1:${port}`, transport: { type: 'http', port } } as const;
    const result = await handler({ folder: 'all', query: {}, maxItems: 1, filename, contentType: 'text', excludeThreadHistory: false }, createExtra(storageContext));
    const structured = ((result as unknown as TypedToolResult<Output>)?.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
    assert.strictEqual(structured?.type, 'success', JSON.stringify(structured));
    return structured;
  }

  async function assertServedFromStore(uri: string, storedName: string) {
    const onDisk = readFileSync(path.join(store, storedName));
    assert.ok(onDisk.length > 0, 'the export has content');
    const response = await fetch(uri);
    assert.strictEqual(response.status, 200, uri);
    assert.ok(onDisk.equals(Buffer.from(await response.arrayBuffer())), 'the link downloads the stored bytes');
  }

  it('keeps a filename with directory parts inside the store and serves it', async () => {
    const result = await exportAs('x/../../escape.csv');
    assert.deepStrictEqual(readdirSync(base), ['store'], 'nothing was written beside the store');
    const files = readdirSync(store);
    assert.strictEqual(files.length, 1);
    assert.strictEqual(result.filename, files[0]);
    assert.ok(result.filename.endsWith('~escape.csv'), result.filename);
    await assertServedFromStore(result.uri, result.filename);
  });

  it('serves a filename with #, % and a space by its link', async () => {
    const result = await exportAs('q1 #2 100%.csv');
    assert.ok(existsSync(path.join(store, result.filename)));
    assert.strictEqual(new URL(result.uri).pathname.split('/').length, 3, 'one path segment');
    await assertServedFromStore(result.uri, result.filename);
  });
});
