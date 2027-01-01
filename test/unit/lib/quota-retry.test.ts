import { type gmail_v1, gmail as gmailApi } from '@googleapis/gmail';
import assert from 'assert';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { fetchMessagesPage } from '../../../src/email/querying/pagination.ts';
import { quotaRetryOptions } from '../../../src/lib/quota-retry.ts';

const logger = { info() {}, warn() {}, error() {}, debug() {} };
const failure = (code: number, reason: string) => ({ status: code, body: { error: { code, message: reason, errors: [{ message: reason, reason }] } } });

// The real Gmail client against a local server: a live account cannot be made to run out of quota on demand.
describe('waiting for the Gmail quota', () => {
  let server: http.Server;
  let gmail: gmail_v1.Gmail;
  let requests: string[] = [];
  let answer: (path: string, times: number) => { status: number; body: unknown; headers?: Record<string, string> };

  before(async () => {
    server = http.createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace('/gmail/v1/users/me/', '');
      requests.push(path);
      const { status, body, headers } = answer(path, requests.filter((r) => r === path).length);
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    gmail = gmailApi({ version: 'v1', rootUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` });
  });
  after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  beforeEach(() => {
    requests = [];
  });

  const page = (signal?: AbortSignal) => fetchMessagesPage(gmail, { gmailQ: '', pageSize: 3, pageToken: undefined, logger, signal });
  const list = { status: 200, body: { messages: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], nextPageToken: 'next' } };
  const found = (path: string) => ({ status: 200, body: { id: path.split('/')[1] } });

  for (const [status, reason] of [
    [429, 'rateLimitExceeded'],
    [403, 'rateLimitExceeded'],
    [403, 'userRateLimitExceeded'],
  ] as const) {
    it(`returns every message when Gmail answers ${status} ${reason} first`, async () => {
      answer = (path, times) => (path === 'messages' ? list : path === 'messages/b' && times === 1 ? failure(status, reason) : found(path));
      const result = await page();
      assert.deepStrictEqual(
        result.messages.map((m) => m.id),
        ['a', 'b', 'c']
      );
      assert.strictEqual(requests.filter((r) => r === 'messages/b').length, 2);
    });
  }

  it('waits for the list request too, at least as long as Retry-After says', async () => {
    answer = (path, times) => (path !== 'messages' ? found(path) : times === 1 ? { ...failure(429, 'rateLimitExceeded'), headers: { 'retry-after': '2' } } : list);
    const started = Date.now();
    assert.strictEqual((await page()).messages.length, 3);
    assert.ok(Date.now() - started >= 1900, `waited ${Date.now() - started} ms`);
  });

  it('fails at once when Retry-After is longer than the wait allowed', async () => {
    answer = () => ({ ...failure(429, 'rateLimitExceeded'), headers: { 'retry-after': '3600' } });
    await assert.rejects(page(), /rateLimitExceeded/);
    assert.deepStrictEqual(requests, ['messages']);
  });

  it('fails when a message cannot be read, instead of leaving it out', async () => {
    answer = (path) => (path === 'messages' ? list : path === 'messages/b' ? failure(403, 'insufficientPermissions') : found(path));
    await assert.rejects(page(), /insufficientPermissions/);
    assert.strictEqual(requests.filter((r) => r === 'messages/b').length, 1);
  });

  it('leaves out only a message that was deleted after it was listed', async () => {
    answer = (path) => (path === 'messages' ? list : path === 'messages/b' ? failure(404, 'notFound') : found(path));
    const result = await page();
    assert.deepStrictEqual(
      result.messages.map((m) => m.id),
      ['a', 'c']
    );
  });

  it('keeps the page token of a page without messages', async () => {
    answer = () => ({ status: 200, body: { nextPageToken: 'next' } });
    assert.deepStrictEqual(await page(), { messages: [], nextPageToken: 'next' });
  });

  it('tries a server error again, three times', async () => {
    answer = () => failure(503, 'backendError');
    await assert.rejects(gmail.users.messages.list({ userId: 'me' }, quotaRetryOptions({ logger })), /backendError/);
    assert.strictEqual(requests.length, 4);
  });

  it('stops waiting when the caller cancels', async () => {
    const controller = new AbortController();
    answer = () => {
      setTimeout(() => controller.abort(new Error('cancelled')), 50);
      return { ...failure(429, 'rateLimitExceeded'), headers: { 'retry-after': '60' } };
    };
    await assert.rejects(page(controller.signal), /cancelled/);
    assert.strictEqual(requests.length, 1);
  });
});
