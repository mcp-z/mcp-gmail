import assert from 'assert';
import { handleVersionHelp } from '../../../src/setup/version-help.ts';

describe('setup/version-help', () => {
  it('help names the private configuration file location and authorization-server mode (no DCR)', () => {
    const { handled, output } = handleVersionHelp(['--help']);
    assert.strictEqual(handled, true);
    assert.ok(output?.includes('~/.config/mcp-z/mcp-gmail/.env'));
    assert.ok(output?.includes('authorization-server'));
    assert.ok(!output?.includes('--dcr-store-uri'));
    assert.ok(!output?.includes('DCR_STORE_URI'));
  });

  it('help says a non-loopback address needs --auth=authorization-server, for all four settings', () => {
    const output = handleVersionHelp(['--help']).output ?? '';
    for (const setting of ['--redirect-uri=<uri>', '--base-url=<url>', 'REDIRECT_URI ', 'BASE_URL ']) {
      const line = output.split('\n').find((l) => l.trim().startsWith(setting));
      assert.ok(line, `${setting} is listed`);
      assert.ok(line.includes('--auth=authorization-server'), line);
    }
  });
});
