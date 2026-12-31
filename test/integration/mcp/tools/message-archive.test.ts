import '../../../lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import type { Logger } from '@mcp-z/mcp-gmail';
import { mcp } from '@mcp-z/mcp-gmail';
import assert from 'assert';
import type { Input, Output } from '../../../../src/mcp/tools/message-archive.ts';
import { createExtra, type TypedHandler } from '../../../lib/create-extra.ts';
import createMiddlewareContext from '../../../lib/create-middleware-context.ts';
import { createTestLabel, deleteTestLabel } from '../../../lib/label-helpers.ts';
import { createStoredTestMessage, deleteTestMessage } from '../../../lib/message-helpers.ts';
import { throwFailures } from '../../../lib/throw-failures.ts';
import waitForMessage from '../../../lib/wait-for-message.ts';

describe('gmail-message-archive', () => {
  let logger: Logger;
  let handler: TypedHandler<Input>;
  let gmail: gmail_v1.Gmail;

  before(async () => {
    const middlewareContext = await createMiddlewareContext();
    logger = middlewareContext.logger;
    handler = middlewareContext.middleware.withToolAuth(mcp.toolFactories.messageArchive()).handler;
    gmail = gmailApi({ version: 'v1', auth: middlewareContext.auth });
  });

  async function read(id: string): Promise<string[]> {
    const resp = await gmail.users.messages.get({ userId: 'me', id, format: 'minimal' });
    return resp.data.labelIds ?? [];
  }

  it('archives messages: INBOX removed, messages kept, not trashed, other labels unchanged', async () => {
    const createdIds: string[] = [];
    const labelIds: string[] = [];
    try {
      const labelId = await createTestLabel(gmail, { name: `ci-archive-${Date.now()}` });
      labelIds.push(labelId);
      const a = await createStoredTestMessage(gmail, { subject: `ci-archive-a-${Date.now()}`, labels: ['INBOX', 'UNREAD', labelId] });
      createdIds.push(a);
      const b = await createStoredTestMessage(gmail, { subject: `ci-archive-b-${Date.now()}`, labels: ['INBOX', 'STARRED'] });
      createdIds.push(b);
      await waitForMessage(gmail, a);
      await waitForMessage(gmail, b);
      const beforeA = await read(a);
      const beforeB = await read(b);
      assert.ok(beforeA.includes('INBOX') && beforeB.includes('INBOX'), 'fixtures start in the inbox');

      const resp = await handler({ ids: [a, b] }, createExtra());
      const structured = (resp.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
      assert.ok(structured && structured.type === 'success', 'expected success branch');
      assert.strictEqual(structured.totalRequested, 2);
      assert.strictEqual(structured.successCount, 2);
      assert.strictEqual(structured.failureCount, 0);
      assert.deepStrictEqual(structured.results, [
        { id: a, success: true },
        { id: b, success: true },
      ]);

      const afterA = await read(a);
      const afterB = await read(b);
      assert.deepStrictEqual(afterA.slice().sort(), beforeA.filter((l) => l !== 'INBOX').sort());
      assert.deepStrictEqual(afterB.slice().sort(), beforeB.filter((l) => l !== 'INBOX').sort());
      for (const after of [afterA, afterB]) {
        assert.ok(!after.includes('INBOX'), 'INBOX removed');
        assert.ok(!after.includes('TRASH'), 'not trashed');
      }
      assert.ok(afterA.includes(labelId) && afterA.includes('UNREAD'), 'other labels and unread state kept');
    } finally {
      const failures: unknown[] = [];
      for (const id of createdIds) {
        try {
          await deleteTestMessage(gmail, id, logger);
        } catch (error) {
          failures.push(error);
        }
      }
      for (const id of labelIds) {
        try {
          await deleteTestLabel(gmail, id, logger);
        } catch (error) {
          failures.push(error);
        }
      }
      throwFailures('message-archive cleanup failed', failures);
    }
  });

  it('is idempotent: archiving an already archived message succeeds', async () => {
    const createdIds: string[] = [];
    try {
      const id = await createStoredTestMessage(gmail, { subject: `ci-archive-twice-${Date.now()}`, labels: ['INBOX'] });
      createdIds.push(id);
      await waitForMessage(gmail, id);
      for (let i = 0; i < 2; i++) {
        const resp = await handler({ ids: [id] }, createExtra());
        const structured = (resp.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
        assert.ok(structured && structured.type === 'success');
        assert.strictEqual(structured.successCount, 1);
      }
      assert.ok(!(await read(id)).includes('INBOX'));
    } finally {
      for (const id of createdIds) await deleteTestMessage(gmail, id, logger);
    }
  });

  it('reports a real Gmail error for a nonexistent id and still archives the real one, in input order', async () => {
    const createdIds: string[] = [];
    try {
      const real = await createStoredTestMessage(gmail, { subject: `ci-archive-mixed-${Date.now()}`, labels: ['INBOX'] });
      createdIds.push(real);
      await waitForMessage(gmail, real);
      const missing = `nonexistent${Date.now()}`;

      const resp = await handler({ ids: [real, missing] }, createExtra());
      const structured = (resp.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
      assert.ok(structured && structured.type === 'success', 'expected success branch');
      assert.strictEqual(structured.totalRequested, 2);
      assert.strictEqual(structured.successCount, 1);
      assert.strictEqual(structured.failureCount, 1);
      assert.deepStrictEqual(
        structured.results.map((r) => r.id),
        [real, missing]
      );
      assert.deepStrictEqual(structured.results[0], { id: real, success: true });
      assert.strictEqual(structured.results[1]?.success, false);
      assert.ok(structured.results[1]?.error && structured.results[1].error.length > 0, 'Gmail error message reported');
      assert.ok(!(await read(real)).includes('INBOX'));
    } finally {
      for (const id of createdIds) await deleteTestMessage(gmail, id, logger);
    }
  });
});
