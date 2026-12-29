import type { EnrichedExtra } from '@mcp-z/oauth-google';
import { ProtocolError, ProtocolErrorCode } from '@mcp-z/server';
import assert from 'assert';
import createTool from '../../../../src/mcp/tools/message-archive.ts';

const logger = { info() {}, warn() {}, error() {}, debug() {} } as unknown as EnrichedExtra['logger'];

describe('message-archive', () => {
  it('is registered as message-archive with an idempotent hint', () => {
    const tool = createTool();
    assert.strictEqual(tool.name, 'message-archive');
    assert.strictEqual(tool.config.annotations.idempotentHint, true);
  });

  it('rejects empty, oversized and malformed ids as InvalidParams before any network call', async () => {
    const { handler } = createTool();
    const extra = { logger } as unknown as EnrichedExtra;
    for (const ids of [[], Array.from({ length: 501 }, (_, i) => `m${i}`), ['a/b'], ['x', '<y>']]) {
      await assert.rejects(
        () => handler({ ids }, extra),
        (e) => e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidParams
      );
    }
  });
});
