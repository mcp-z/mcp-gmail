import assert from 'assert';
import { handleVersionHelp } from '../../../src/setup/version-help.ts';

describe('setup/version-help', () => {
  it('help names the private configuration file location', () => {
    const { handled, output } = handleVersionHelp(['--help']);
    assert.strictEqual(handled, true);
    assert.ok(output?.includes('~/.config/mcp-z/mcp-gmail/.env'));
  });

  it('help says a non-loopback address needs --auth=dcr, for all four settings', () => {
    const output = handleVersionHelp(['--help']).output ?? '';
    for (const setting of ['--redirect-uri=<uri>', '--base-url=<url>', 'REDIRECT_URI ', 'BASE_URL ']) {
      const line = output.split('\n').find((l) => l.trim().startsWith(setting));
      assert.ok(line, `${setting} is listed`);
      assert.ok(line.includes('--auth=dcr'), line);
    }
  });
});
