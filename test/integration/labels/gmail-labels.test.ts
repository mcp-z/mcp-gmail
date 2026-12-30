import '../../lib/env-loader.ts';
import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import type { Logger } from '@mcp-z/mcp-gmail';
import assert from 'assert';
import { ensureLabelId } from '../../../src/labels/gmail-labels.ts';
import createMiddlewareContext from '../../lib/create-middleware-context.ts';
import { createTestLabel, deleteTestLabel } from '../../lib/label-helpers.ts';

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

  for (const how of ['ID', 'name'] as const) {
    it(`returns the existing user label given by ${how} without creating one`, async () => {
      const created: string[] = [];
      try {
        const name = `ci-ensure-existing-${how}-${Date.now()}`;
        const labelId = await createTestLabel(gmail, { name });
        created.push(labelId);
        const requested = how === 'ID' ? labelId : name;
        const before = (await listLabels()).map((l) => l.id);

        assert.strictEqual(await ensureLabelId(gmail, 'me', requested), labelId);

        // The account is shared with other runs, so only a new label carrying the requested name counts
        const added = (await listLabels()).filter((l) => before.indexOf(l.id) < 0 && (l.name === requested || l.name === name));
        assert.deepStrictEqual(added, [], 'no label created');
      } finally {
        for (const id of created) await deleteTestLabel(gmail, id, logger);
      }
    });
  }

  it('creates exactly one label when nothing matches', async () => {
    const created: string[] = [];
    try {
      const name = `ci-ensure-new-${Date.now()}`;
      const before = await listLabels();
      assert.ok(!before.some((l) => l.name === name));

      const id = await ensureLabelId(gmail, 'me', name);
      created.push(id);

      const after = await listLabels();
      assert.strictEqual(after.length, before.length + 1);
      const added = after.filter((l) => !before.some((b) => b.id === l.id));
      assert.deepStrictEqual(
        added.map((l) => ({ id: l.id, name: l.name })),
        [{ id, name }]
      );
    } finally {
      for (const id of created) await deleteTestLabel(gmail, id, logger);
    }
  });
});
