import '../../lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import type { Logger } from '@mcp-z/mcp-gmail';
import assert from 'assert';
import { ensureLabelId } from '../../../src/labels/gmail-labels.ts';
import createMiddlewareContext from '../../lib/create-middleware-context.ts';
import { createTestLabel, deleteTestLabel } from '../../lib/label-helpers.ts';
import { throwFailures } from '../../lib/throw-failures.ts';

function uniqueStamp(): string {
  return `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 6)}`;
}

describe('ensureLabelId (real Gmail)', () => {
  let logger: Logger;
  let gmail: gmail_v1.Gmail;

  before(async () => {
    const middlewareContext = await createMiddlewareContext();
    logger = middlewareContext.logger;
    gmail = gmailApi({ version: 'v1', auth: middlewareContext.auth });
  });

  async function listLabels(): Promise<gmail_v1.Schema$Label[]> {
    return (await gmail.users.labels.list({ userId: 'me' })).data.labels ?? [];
  }

  async function deleteAllLabels(ids: string[]): Promise<void> {
    const failures: unknown[] = [];
    for (const id of ids) {
      try {
        await deleteTestLabel(gmail, id, logger);
      } catch (error) {
        failures.push(error);
      }
    }
    throwFailures('gmail-labels cleanup failed', failures);
  }

  for (const how of ['ID', 'name'] as const) {
    it(`returns the existing user label given by ${how} without creating one`, async () => {
      const created: string[] = [];
      try {
        const name = `ci-ensure-existing-${how}-${uniqueStamp()}`;
        const labelId = await createTestLabel(gmail, { name });
        created.push(labelId);
        const requested = how === 'ID' ? labelId : name;
        const before = (await listLabels()).map((l) => l.id);

        assert.strictEqual(await ensureLabelId(gmail, 'me', requested), labelId);

        // The account is shared with other runs, so only a new label carrying the requested name counts
        const added = (await listLabels()).filter((l) => before.indexOf(l.id) < 0 && (l.name === requested || l.name === name));
        assert.deepStrictEqual(added, [], 'no label created');
      } finally {
        await deleteAllLabels(created);
      }
    });
  }

  it('creates exactly one label when nothing matches', async () => {
    const created: string[] = [];
    try {
      const name = `ci-ensure-new-${uniqueStamp()}`;
      const before = (await listLabels()).filter((l) => l.name === name);
      assert.deepStrictEqual(before, []);

      const id = await ensureLabelId(gmail, 'me', name);
      created.push(id);

      // The account is shared with other runs, so count only labels carrying this test's own name
      const matching = (await listLabels()).filter((l) => l.name === name);
      assert.deepStrictEqual(
        matching.map((l) => ({ id: l.id, name: l.name })),
        [{ id, name }]
      );
    } finally {
      await deleteAllLabels(created);
    }
  });
});
