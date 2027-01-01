import assert from 'assert';
import spawn from 'cross-spawn-cb';
import * as fs from 'fs';
import { safeRmSync } from 'fs-remove-compat';
import * as path from 'path';

// A real server process: it must stop at start-up, not after taking requests. The token store URI cannot work and is opened after the rule,
// so a server without the rule still exits, and the test then fails on the message instead of waiting on a running server.
describe('HTTP without sign-in (gmail)', () => {
  const projectDir = path.resolve('.tmp', `http-exposure-${process.pid}`);
  const serverPath = path.resolve('bin/server.js');

  before(() => {
    fs.mkdirSync(projectDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, '.mcp.json'), '{ "mcpServers": {} }\n');
  });
  after(() => safeRmSync(projectDir, { recursive: true, force: true }));

  async function refused(args: string[]): Promise<string> {
    try {
      await spawn(process.execPath, [serverPath, ...args], {
        cwd: projectDir,
        env: { PATH: process.env.PATH ?? '', GOOGLE_CLIENT_ID: 'test-client-id', TOKEN_STORE_URI: 'bogus:///x', LOG_LEVEL: 'error' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      return String((error as { stderr?: unknown }).stderr ?? '');
    }
    throw new Error('the server exited cleanly but should have refused to start');
  }

  it('refuses to start on a baseUrl that is not loopback and says to use --auth=authorization-server', async () => {
    const stderr = await refused(['--headless', '--port=39881', '--base-url=https://mcp.example.com']);
    assert.ok(stderr.includes('not a loopback host'), stderr);
    assert.ok(stderr.includes('--auth=authorization-server'), stderr);
  });

  it('refuses to start on a redirectUri that is not loopback and says to use --auth=authorization-server', async () => {
    const stderr = await refused(['--headless', '--port=39882', '--redirect-uri=https://mcp.example.com/oauth/callback']);
    assert.ok(stderr.includes('not a loopback host'), stderr);
    assert.ok(stderr.includes('--auth=authorization-server'), stderr);
  });
});
