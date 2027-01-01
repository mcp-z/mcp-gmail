import '../../../lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import { mcp } from '@mcp-z/mcp-gmail';
import { type CallToolResult, ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import assert from 'assert';
import { readFile, rm } from 'fs/promises';
import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import type { Input } from '../../../../src/mcp/tools/message-search.ts';
import type { Logger } from '../../../../src/types.ts';
import { createExtra, type TypedHandler } from '../../../lib/create-extra.ts';
import createMiddlewareContext from '../../../lib/create-middleware-context.ts';
import { createStoredTestMessage, deleteTestMessage } from '../../../lib/message-helpers.ts';
import { throwFailures } from '../../../lib/throw-failures.ts';
import waitForSearch from '../../../lib/wait-for-search.ts';

const resultOf = <T>(answer: CallToolResult): T => (answer.structuredContent as { result: T }).result;

describe('folder option', () => {
  const runId = `ci-folder-${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  const store = path.resolve('.tmp', `folder-${process.pid}`);
  const labelName = `${runId} label`;
  const ids: Record<string, string> = {};
  let labelId: string | undefined;
  let gmail: gmail_v1.Gmail;
  let logger: Logger;
  let search: TypedHandler<Input>;
  let exportCsv: TypedHandler<Record<string, unknown>, ReturnType<typeof createExtra>>;

  before(async () => {
    const context = await createMiddlewareContext();
    logger = context.logger;
    gmail = gmailApi({ version: 'v1', auth: context.auth });
    search = context.middleware.withToolAuth(mcp.toolFactories.messageSearch()).handler as TypedHandler<Input>;
    exportCsv = context.middleware.withToolAuth(mcp.toolFactories.messagesExportCsv()).handler as typeof exportCsv;
    labelId = (await gmail.users.labels.create({ userId: 'me', requestBody: { name: labelName } })).data.id as string;
    for (const [name, labels] of Object.entries({ inbox: ['INBOX'], sent: ['SENT'], archived: [], labelled: [labelId], spam: ['SPAM'], trash: ['TRASH'] })) {
      ids[name] = await createStoredTestMessage(gmail, { subject: `${runId} ${name}`, labels, ...(name !== 'sent' && { from: 'sender@example.com' }) });
    }
    for (const name of ['inbox', 'sent', 'archived', 'labelled']) await waitForSearch(gmail, { subject: runId }, { expectedId: ids[name] as string, limit: 50 });
  });

  after(async () => {
    const removed = await Promise.allSettled([rm(store, { recursive: true, force: true }), ...Object.values(ids).map((id) => deleteTestMessage(gmail, id, logger)), ...(labelId ? [gmail.users.labels.delete({ userId: 'me', id: labelId })] : [])]);
    throwFailures(
      'folder cleanup failed',
      removed.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []))
    );
  });

  async function found(folder?: string): Promise<{ folder: string; names: string[] }> {
    const input = { ...(folder && { folder }), query: { subject: runId }, pageSize: 50, fields: 'id', shape: 'objects', contentType: 'text', excludeThreadHistory: false } as Input;
    const result = resultOf<{ folder: string; items: { id: string }[] }>(await search(input, createExtra()));
    return { folder: result.folder, names: Object.keys(ids).filter((name) => result.items.some((item) => item.id === ids[name])) };
  }

  it('searches only the inbox when folder is not set', async () => {
    assert.deepStrictEqual(await found(), { folder: 'inbox', names: ['inbox'] });
  });

  for (const folder of ['sent', 'spam', 'trash']) {
    it(`searches ${folder}`, async () => {
      assert.deepStrictEqual(await found(folder), { folder, names: [folder] });
    });
  }

  it('searches the whole mailbox except spam and trash with all', async () => {
    assert.deepStrictEqual(await found('all'), { folder: 'all', names: ['inbox', 'sent', 'archived', 'labelled'] });
  });

  it('searches a label by name, in any letter case, and names it in the result', async () => {
    assert.deepStrictEqual(await found(labelName.toUpperCase()), { folder: labelName, names: ['labelled'] });
  });

  it('refuses a folder that does not exist', async () => {
    await assert.rejects(found(`${labelName} missing`), (error: unknown) => {
      assert.ok(error instanceof ProtocolError);
      assert.strictEqual(error.code, ProtocolErrorCode.InvalidParams);
      assert.match(error.message, /Folder not found/);
      return true;
    });
  });

  it('exports only the inbox when folder is not set', async () => {
    const extra = createExtra({ resourceStoreUri: pathToFileURL(store).href, transport: { type: 'stdio' } });
    const result = resultOf<{ folder: string; rowCount: number; uri: string }>(await exportCsv({ query: { subject: runId }, maxItems: 10, filename: 'folder.csv', contentType: 'text', excludeThreadHistory: false }, extra));
    assert.strictEqual(result.folder, 'inbox');
    assert.strictEqual(result.rowCount, 1);
    assert.ok((await readFile(fileURLToPath(result.uri), 'utf8')).includes(ids.inbox as string));
  });
});
