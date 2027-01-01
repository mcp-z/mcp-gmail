import '../../lib/env-loader.ts';
import type { ServerConfig } from '@mcp-z/mcp-gmail';
import { setup } from '@mcp-z/mcp-gmail';
import assert from 'assert';
import { safeRmSync } from 'fs-remove-compat';
import * as path from 'path';

const authorizationServer = { issuer: 'https://auth.example.com', resource: 'https://mcp.example.com/mcp', clientId: 'mcp-gmail', clientSecret: 'test-secret' };

describe('setup.validateStorageConfig (gmail)', () => {
  it('warns and skips validation in authorization-server mode when resourceStoreUri is set', () => {
    const warnings: string[] = [];
    const logger = {
      info: () => {},
      error: () => {},
      warn: (message: string) => warnings.push(message),
      debug: () => {},
    };
    const config: ServerConfig = {
      name: 'test-server',
      version: '0.0.0-test',
      transport: { type: 'http', port: 3000 },
      baseDir: '/tmp',
      logLevel: 'error',
      auth: 'authorization-server',
      authorizationServer,
      resourceStoreUri: 'file:///tmp/files',
      repositoryUrl: 'https://github.com/mcp-z/mcp-gmail',
    };

    setup.validateStorageConfig(config, logger);

    assert.strictEqual(warnings.length, 1);
    assert.ok(warnings[0]?.includes('resourceStoreUri'));
  });

  it('skips validation in authorization-server mode when resourceStoreUri is empty', () => {
    const warnings: string[] = [];
    const logger = {
      info: () => {},
      error: () => {},
      warn: (message: string) => warnings.push(message),
      debug: () => {},
    };
    const config: ServerConfig = {
      name: 'test-server',
      version: '0.0.0-test',
      transport: { type: 'http', port: 3000 },
      baseDir: '/tmp',
      logLevel: 'error',
      auth: 'authorization-server',
      authorizationServer,
      resourceStoreUri: '',
      repositoryUrl: 'https://github.com/mcp-z/mcp-gmail',
    };

    setup.validateStorageConfig(config, logger);

    assert.strictEqual(warnings.length, 0);
  });

  it('throws when resourceStoreUri is missing outside authorization-server mode', () => {
    const logger = {
      info: () => {},
      error: () => {},
      warn: () => {},
      debug: () => {},
    };
    const config: ServerConfig = {
      name: 'test-server',
      version: '0.0.0-test',
      transport: { type: 'http', port: 3000 },
      baseDir: '/tmp',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      headless: true,
      logLevel: 'error',
      auth: 'loopback-oauth',
      resourceStoreUri: '',
      repositoryUrl: 'https://github.com/mcp-z/mcp-gmail',
    };

    assert.throws(() => setup.validateStorageConfig(config, logger), {
      message: 'gmail-messages-export-csv: Server configuration missing resourceStoreUri.',
    });
  });

  it('throws when baseUrl and port are missing for HTTP outside authorization-server mode', () => {
    const logger = {
      info: () => {},
      error: () => {},
      warn: () => {},
      debug: () => {},
    };
    const config: ServerConfig = {
      name: 'test-server',
      version: '0.0.0-test',
      transport: { type: 'http' },
      baseDir: '/tmp',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      headless: true,
      logLevel: 'error',
      auth: 'loopback-oauth',
      resourceStoreUri: 'file:///tmp/files',
      repositoryUrl: 'https://github.com/mcp-z/mcp-gmail',
    };

    assert.throws(() => setup.validateStorageConfig(config, logger), {
      message: 'gmail-messages-export-csv: HTTP transport requires either baseUrl in server config or port in transport config. This is a server configuration error - please provide --base-url or --port.',
    });
  });
});

describe('setup.createDefaultRuntime (gmail)', () => {
  it('rejects authorization-server mode without an HTTP transport', async () => {
    const config: ServerConfig = {
      name: 'test-server',
      version: '0.0.0-test',
      transport: { type: 'stdio' },
      // Never created: the guard rejects before any runtime setup touches baseDir.
      baseDir: path.resolve('.tmp', 'runtime-authorization-server-guard'),
      logLevel: 'error',
      auth: 'authorization-server',
      authorizationServer,
      resourceStoreUri: '',
      repositoryUrl: 'https://github.com/mcp-z/mcp-gmail',
    };

    await assert.rejects(setup.createDefaultRuntime(config), { message: 'authorization-server mode requires an HTTP transport' });
  });
});

const env = { GOOGLE_CLIENT_ID: 'test-client-id', GOOGLE_CLIENT_SECRET: 'test-client-secret' };

describe('setup.createDefaultRuntime - exposed without sign-in (gmail)', () => {
  const baseDir = path.resolve('.tmp', `runtime-${process.pid}`);
  after(() => safeRmSync(baseDir, { recursive: true, force: true }));

  function httpConfig(args: string[], environment: Record<string, string | undefined> = env): ServerConfig {
    return { ...setup.parseConfig(['--headless', '--port=3999', ...args], environment), baseDir };
  }

  async function startsFor(args: string[], environment: Record<string, string | undefined> = env): Promise<void> {
    const runtime = await setup.createDefaultRuntime(httpConfig(args, environment));
    await runtime.close();
  }

  it('refuses a baseUrl on a host that is not loopback and says to use --auth=authorization-server', async () => {
    await assert.rejects(startsFor(['--base-url=https://mcp.example.com']), /baseUrl names "mcp\.example\.com".*--auth=authorization-server/);
  });

  it('refuses a redirectUri on a host that is not loopback and says to use --auth=authorization-server', async () => {
    await assert.rejects(startsFor(['--redirect-uri=https://mcp.example.com/oauth/callback']), /redirectUri names "mcp\.example\.com".*--auth=authorization-server/);
  });

  it('refuses a public IP address and a private network address', async () => {
    await assert.rejects(startsFor(['--base-url=http://8.8.8.8:3999']), /--auth=authorization-server/);
    await assert.rejects(startsFor(['--base-url=http://192.168.1.20:3999']), /--auth=authorization-server/);
  });

  it('refuses a host that only starts like a loopback one', async () => {
    await assert.rejects(startsFor(['--base-url=http://localhost.example.com']), /--auth=authorization-server/);
    await assert.rejects(startsFor(['--base-url=http://127.0.0.1.example.com']), /--auth=authorization-server/);
  });

  it('refuses a public baseUrl in service-account mode before it reads the key file', async () => {
    await assert.rejects(startsFor(['--auth=service-account', '--service-account-key-file=.tmp/no-such-key.json', '--base-url=https://mcp.example.com']), /baseUrl names "mcp\.example\.com".*--auth=authorization-server/);
  });

  it('refuses a public BASE_URL and a public REDIRECT_URI from the environment', async () => {
    await assert.rejects(startsFor([], { ...env, BASE_URL: 'https://mcp.example.com' }), /baseUrl names "mcp\.example\.com".*--auth=authorization-server/);
    await assert.rejects(startsFor([], { ...env, REDIRECT_URI: 'https://mcp.example.com/oauth/callback' }), /redirectUri names "mcp\.example\.com".*--auth=authorization-server/);
  });

  it('starts on a loopback BASE_URL and REDIRECT_URI from the environment, and on a public one with --auth=authorization-server', async () => {
    await startsFor([], { ...env, BASE_URL: 'http://localhost:3999' });
    await startsFor([], { ...env, REDIRECT_URI: 'http://127.0.0.1:3999/oauth/callback' });
    await startsFor(['--auth=authorization-server', '--authorization-server-url=https://auth.example.com', '--authorization-server-client-id=mcp-gmail'], { AUTHORIZATION_SERVER_CLIENT_SECRET: 'test-secret', BASE_URL: 'https://mcp.example.com', REDIRECT_URI: 'https://mcp.example.com/oauth/callback' });
  });

  it('accepts localhost in any letter case', async () => {
    await startsFor(['--base-url=http://LOCALHOST:3999']);
    await startsFor(['--base-url=http://LocalHost:3999']);
  });

  it('says "not a URL" for an address with no host, without echoing the value', async () => {
    for (const value of ['localhost:3999', 'file:///tmp/x', 'not a url']) {
      await assert.rejects(startsFor([`--base-url=${value}`]), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /^Invalid baseUrl: not a URL/);
        assert.ok(!error.message.includes(value), error.message);
        return true;
      });
    }
    await assert.rejects(startsFor(['--redirect-uri=//user:secret@']), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /^Invalid redirectUri: not a URL/);
      assert.ok(!error.message.includes('secret'), error.message);
      return true;
    });
  });

  it('starts with no baseUrl or redirectUri', async () => {
    await startsFor([]);
  });

  it('starts on localhost, 127.0.0.0/8 and ::1 without sign-in', async () => {
    for (const host of ['localhost', '127.0.0.1', '127.8.9.10', '[::1]']) {
      await startsFor([`--base-url=http://${host}:3999`]);
      await startsFor([`--redirect-uri=http://${host}:3999/oauth/callback`]);
    }
  });

  it('starts on a public host with --auth=authorization-server', async () => {
    await startsFor(['--auth=authorization-server', '--base-url=https://mcp.example.com', '--authorization-server-url=https://auth.example.com', '--authorization-server-client-id=mcp-gmail'], {
      AUTHORIZATION_SERVER_CLIENT_SECRET: 'test-secret',
    });
  });

  it('does not apply over stdio', async () => {
    const config = { ...setup.parseConfig(['--headless', '--base-url=https://mcp.example.com'], env), baseDir };
    const runtime = await setup.createDefaultRuntime(config);
    await runtime.close();
  });
});
