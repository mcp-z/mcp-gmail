import '../../../lib/env-loader.ts';
import type { gmail_v1 } from '@googleapis/gmail';
import assert from 'assert';
import { parse } from 'node-html-parser';
import { extractAttachmentsFromPayload, extractBodyFromPayload } from '../../../../src/email/parsing/html-processing.ts';

function htmlPayload(html: string): gmail_v1.Schema$MessagePart {
  return { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64') } }] };
}

const DEEP = 5000;
const deep = (inner: string) => `${'<div>'.repeat(DEEP)}${inner}${'</div>'.repeat(DEEP)}`;

describe('extractBodyFromPayload', () => {
  describe('text from HTML', () => {
    const samples = [
      '<p>Hello World</p>',
      '<div>a &amp; b &lt;c&gt; &nbsp;d &quot;q&quot; &#169; &eacute;</div>',
      '<p>line1<br>line2<br/>line3</p>',
      '<div>one</div><div>two</div><p>three</p>',
      '<ul><li>a</li><li>b</li></ul>',
      '<table><tr><td>x</td><td>y</td></tr></table>',
      '<p>hi</p><script>var a=1;</script><style>p{}</style>',
      '<p>a<!-- c -->b</p>',
      '<div><span>a</span> <b>b</b><i>c</i></div>',
    ];

    it('matches the html parser text for ordinary HTML', () => {
      for (const html of samples) assert.strictEqual(extractBodyFromPayload(htmlPayload(html)), parse(html).text, html);
    });

    it('trims the ends and uses LF line breaks', () => {
      assert.strictEqual(extractBodyFromPayload(htmlPayload('\n  <p>a\r\nb</p>\n  ')), 'a\nb');
    });

    it('returns the text for 5000-deep nesting', () => {
      assert.strictEqual(extractBodyFromPayload(htmlPayload(deep('text'))), 'text');
    });

    it('returns the text for 5000-deep nesting without thread history', () => {
      const html = deep('text<blockquote>old</blockquote>');
      assert.strictEqual(extractBodyFromPayload(htmlPayload(html), { excludeThreadHistory: true }), 'text');
    });
  });

  describe('html', () => {
    it('returns 5000-deep HTML as it is', () => {
      const html = deep('text');
      assert.strictEqual(extractBodyFromPayload(htmlPayload(html), { contentType: 'html' }), html);
    });
  });
});

const b64 = (t: string) => Buffer.from(t).toString('base64url');
const att = (filename: string, id: string, size: number): gmail_v1.Schema$MessagePart => ({ mimeType: 'application/octet-stream', filename, body: { attachmentId: id, size } });

// multipart/mixed > multipart/alternative > (plain, html), plus attachments
const nested: gmail_v1.Schema$MessagePart = {
  mimeType: 'multipart/mixed',
  body: { size: 0 },
  parts: [
    {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64('plain body') } },
        { mimeType: 'text/html', body: { data: b64('<p>html body</p>') } },
      ],
    },
    att('a.tgz', 'id-a', 10),
    att('b.txt', 'id-b', 20),
  ],
};

describe('nested multipart payloads', () => {
  it('finds text/plain under multipart/mixed > multipart/alternative', () => {
    assert.strictEqual(extractBodyFromPayload(nested), 'plain body');
  });

  it('finds text/html at depth when contentType is html', () => {
    assert.strictEqual(extractBodyFromPayload(nested, { contentType: 'html' }), '<p>html body</p>');
  });

  it('falls back to html text when no plain part exists', () => {
    const p: gmail_v1.Schema$MessagePart = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/related', parts: [{ mimeType: 'text/html', body: { data: b64('<p>only html</p>') } }] }] };
    assert.strictEqual(extractBodyFromPayload(p), 'only html');
  });

  it('falls back to plain when contentType is html and no html part exists', () => {
    const p: gmail_v1.Schema$MessagePart = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'text/plain', body: { data: b64('just plain') } }] };
    assert.strictEqual(extractBodyFromPayload(p, { contentType: 'html' }), 'just plain');
  });

  it('never returns a text attachment as the body', () => {
    const p: gmail_v1.Schema$MessagePart = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'text/plain', filename: 'n.txt', body: { data: b64('attached') } }] };
    assert.strictEqual(extractBodyFromPayload(p), '');
  });
});

describe('extractAttachmentsFromPayload', () => {
  it('lists attachments at any depth with id, filename, mimeType and size', () => {
    const list = extractAttachmentsFromPayload(nested);
    assert.deepStrictEqual(list, [
      { id: 'id-a', filename: 'a.tgz', mimeType: 'application/octet-stream', size: 10 },
      { id: 'id-b', filename: 'b.txt', mimeType: 'application/octet-stream', size: 20 },
    ]);
  });

  it('finds attachments nested in a forwarded multipart', () => {
    const p: gmail_v1.Schema$MessagePart = { mimeType: 'multipart/mixed', parts: [{ mimeType: 'multipart/mixed', parts: [att('deep.pdf', 'id-d', 5)] }] };
    assert.strictEqual(extractAttachmentsFromPayload(p).length, 1);
  });

  it('returns an empty list for a simple message', () => {
    assert.deepStrictEqual(extractAttachmentsFromPayload({ mimeType: 'text/plain', body: { data: b64('x') } }), []);
    assert.deepStrictEqual(extractAttachmentsFromPayload(undefined), []);
  });
});
