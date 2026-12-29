import type { EnrichedExtra } from '@mcp-z/oauth-google';
import { ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import assert from 'assert';
import createTool from '../../../../src/mcp/tools/label-remove.ts';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as EnrichedExtra['logger'];

describe('label-remove', () => {
  it('is registered as label-remove, idempotent, requiring ids and label', () => {
    const tool = createTool();
    assert.strictEqual(tool.name, 'label-remove');
    assert.strictEqual(tool.config.annotations.idempotentHint, true);
    assert.strictEqual(tool.config.inputSchema.safeParse({ ids: ['a'] }).success, false);
    assert.strictEqual(tool.config.inputSchema.safeParse({ label: 'x' }).success, false);
    assert.strictEqual(tool.config.inputSchema.safeParse({ ids: [], label: 'x' }).success, false);
    assert.strictEqual(tool.config.inputSchema.safeParse({ ids: ['a'], label: 'x' }).success, true);
  });

  it('rejects malformed ids as InvalidParams before any network call', async () => {
    const { handler } = createTool();
    await assert.rejects(
      () => handler({ ids: ['a/b'], label: 'Receipts' }, { logger } as unknown as EnrichedExtra),
      (e) => e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidParams
    );
  });
});
