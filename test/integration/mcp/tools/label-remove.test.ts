import '../../../lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import type { Logger } from '@mcp-z/mcp-gmail';
import { mcp } from '@mcp-z/mcp-gmail';
import { ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import assert from 'assert';
import type { Input, Output } from '../../../../src/mcp/tools/label-remove.ts';
import { createExtra, type TypedHandler } from '../../../lib/create-extra.ts';
import createMiddlewareContext from '../../../lib/create-middleware-context.ts';
import { createTestLabel, deleteTestLabel, labelExists } from '../../../lib/label-helpers.ts';
import { createStoredTestMessage, deleteTestMessage } from '../../../lib/message-helpers.ts';
import { throwFailures } from '../../../lib/throw-failures.ts';
import waitForMessage from '../../../lib/wait-for-message.ts';

function uniqueStamp(): string {
  return `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
}

describe('gmail-label-remove', () => {
  let logger: Logger;
  let handler: TypedHandler<Input>;
  let gmail: gmail_v1.Gmail;

  before(async () => {
    const middlewareContext = await createMiddlewareContext();
    logger = middlewareContext.logger;
    handler = middlewareContext.middleware.withToolAuth(mcp.toolFactories.labelRemove()).handler;
    gmail = gmailApi({ version: 'v1', auth: middlewareContext.auth });
  });

  async function readLabels(id: string): Promise<string[]> {
    const resp = await gmail.users.messages.get({ userId: 'me', id, format: 'minimal' });
    return resp.data.labelIds ?? [];
  }

  // Creates labels and messages, and removes both when the test ends, whether or not it passed.
  function scope() {
    const messageIds: string[] = [];
    const labelIds: string[] = [];
    return {
      async label(name: string): Promise<string> {
        const id = await createTestLabel(gmail, { name });
        labelIds.push(id);
        return id;
      },
      async message(subject: string, labels: string[]): Promise<string> {
        const id = await createStoredTestMessage(gmail, { subject, labels });
        messageIds.push(id);
        await waitForMessage(gmail, id);
        return id;
      },
      async cleanup(): Promise<void> {
        const failures: unknown[] = [];
        for (const id of messageIds) {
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
        throwFailures('label-remove cleanup failed', failures);
      },
    };
  }

  for (const how of ['name', 'ID'] as const) {
    it(`removes a user label given by ${how}: label gone from the messages, other labels kept, label still exists`, async () => {
      const s = scope();
      try {
        const stamp = uniqueStamp();
        const name = `ci-remove-${how}-${stamp}`;
        const labelId = await s.label(name);
        const otherId = await s.label(`ci-remove-other-${how}-${stamp}`);
        const a = await s.message(`ci-remove-a-${stamp}`, ['INBOX', labelId, otherId]);
        const b = await s.message(`ci-remove-b-${stamp}`, ['INBOX', labelId]);

        const resp = await handler({ ids: [a, b], label: how === 'name' ? name : labelId }, createExtra());
        const structured = (resp.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
        assert.ok(structured && structured.type === 'success', 'expected success branch');
        assert.deepStrictEqual(structured.label, { id: labelId, name });
        assert.strictEqual(structured.totalRequested, 2);
        assert.strictEqual(structured.successCount, 2);
        assert.strictEqual(structured.failureCount, 0);
        assert.deepStrictEqual(structured.results, [
          { id: a, success: true },
          { id: b, success: true },
        ]);

        const afterA = await readLabels(a);
        const afterB = await readLabels(b);
        assert.ok(!afterA.includes(labelId) && !afterB.includes(labelId), 'label removed from both messages');
        assert.ok(afterA.includes('INBOX') && afterA.includes(otherId), 'other labels kept on a');
        assert.ok(afterB.includes('INBOX'), 'other labels kept on b');
        assert.ok(await labelExists(gmail, labelId), 'the label itself still exists');
      } finally {
        await s.cleanup();
      }
    });
  }

  it('removes the inbox label given as lowercase "inbox"', async () => {
    const s = scope();
    try {
      const stamp = uniqueStamp();
      const labelId = await s.label(`ci-remove-inbox-${stamp}`);
      const id = await s.message(`ci-remove-inbox-${stamp}`, ['INBOX', labelId]);

      const resp = await handler({ ids: [id], label: 'inbox' }, createExtra());
      const structured = (resp.structuredContent as { result?: unknown } | undefined)?.result as Output | undefined;
      assert.ok(structured && structured.type === 'success', 'expected success branch');
      assert.deepStrictEqual(structured.label, { id: 'INBOX', name: 'INBOX' });
      assert.strictEqual(structured.successCount, 1);

      const after = await readLabels(id);
      assert.ok(!after.includes('INBOX'), 'INBOX removed');
      assert.ok(after.includes(labelId), 'user label kept');
    } finally {
      await s.cleanup();
    }
  });

  it('reports a real Gmail error for a nonexistent message id and still handles the real one, in input order', async () => {
    const s = scope();
    try {
      const stamp = uniqueStamp();
      const labelId = await s.label(`ci-remove-mixed-${stamp}`);
      const real = await s.message(`ci-remove-mixed-${stamp}`, ['INBOX', labelId]);
      const missing = `nonexistent${stamp}`;

      const resp = await handler({ ids: [real, missing], label: labelId }, createExtra());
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
      assert.ok(!(await readLabels(real)).includes(labelId));
    } finally {
      await s.cleanup();
    }
  });

  it('rejects an unknown label name as InvalidParams, leaving the message unchanged and creating no label', async () => {
    const s = scope();
    try {
      const stamp = uniqueStamp();
      const labelId = await s.label(`ci-remove-known-${stamp}`);
      const id = await s.message(`ci-remove-unknown-${stamp}`, ['INBOX', labelId]);
      const unknown = `ci-remove-unknown-label-${stamp}`;
      const messageBefore = (await readLabels(id)).sort();

      await assert.rejects(
        () => handler({ ids: [id], label: unknown }, createExtra()),
        (e) => e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidParams && e.message.includes('Label not found')
      );

      assert.deepStrictEqual((await readLabels(id)).sort(), messageBefore);
      assert.ok(await labelExists(gmail, labelId), 'existing test label still exists');
      const names = ((await gmail.users.labels.list({ userId: 'me' })).data.labels ?? []).map((l) => l.name);
      assert.ok(!names.includes(unknown), 'unknown label was not created');
    } finally {
      await s.cleanup();
    }
  });
});
