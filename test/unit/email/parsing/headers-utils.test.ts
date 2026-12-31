import '../../../lib/env-loader.ts';
import assert from 'assert';
import { extractEmails, extractFrom } from '../../../../src/email/parsing/headers-utils.ts';

describe('headers-utils', () => {
  describe('extractEmails()', () => {
    it('extracts addresses from standard headers', () => {
      assert.deepStrictEqual(extractEmails('Alice <alice@example.com>, Bob <bob+tag@sub.example.co.uk>'), ['alice@example.com', 'bob+tag@sub.example.co.uk']);
      assert.deepStrictEqual(extractEmails('no addresses here'), []);
      assert.deepStrictEqual(extractEmails(undefined), []);
    });

    it('handles 1 MB hostile runs without backtracking', () => {
      const noAt = 'a'.repeat(1_000_000);
      assert.deepStrictEqual(extractEmails(noAt), []);

      const trailingEmail = `${'a'.repeat(1_000_000)}@example.com`;
      assert.deepStrictEqual(extractEmails(trailingEmail), [trailingEmail]);

      const manyDots = `user@${'a.'.repeat(500_000)}1`;
      assert.deepStrictEqual(extractEmails(manyDots), []);
    });
  });

  describe('extractFrom()', () => {
    it('extracts display name and address from standard headers', () => {
      assert.deepStrictEqual(extractFrom('"Alice Smith" <alice@example.com>'), { name: 'Alice Smith', address: 'alice@example.com' });
      assert.deepStrictEqual(extractFrom('alice@example.com'), { address: 'alice@example.com' });
      assert.strictEqual(extractFrom(undefined), undefined);
    });

    it('handles 1 MB hostile "<" runs without backtracking', () => {
      const hostile = '<'.repeat(1_000_000);
      assert.deepStrictEqual(extractFrom(hostile), { address: hostile });

      const hostileWithEmail = `${'<'.repeat(1_000_000)}alice@example.com>`;
      assert.deepStrictEqual(extractFrom(hostileWithEmail), {
        name: '<'.repeat(999_999),
        address: 'alice@example.com',
      });
    });
  });
});
