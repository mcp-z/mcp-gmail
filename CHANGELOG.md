# Changelog

## [2.9.1] - 2027-01-01

### Fixed

- Agents chose `all` for a general request such as "download my email". The tools now tell them to use the inbox unless the user names another folder.

## [2.9.0] - 2027-01-01

### Added

- `message-search` and `messages-export-csv` have a `folder` option: `inbox`, `sent`, `drafts`, `spam`, `trash`, `all` (the whole mailbox except spam and trash), or the name of a label. The result names the folder that was read.

### Changed

- Both tools read only the inbox unless `folder` is set. Before, they read the whole mailbox.

### Fixed

- A large export or search could leave messages out and still report success when Gmail's per-minute quota was used up. The tools now wait and go on, up to two and a half minutes for one request, and fail if a message still cannot be read.
- An export stopped early when Gmail returned an empty page with more pages after it.
- Cancelling a search or an export stops its requests to Gmail.

## [2.8.2] - 2027-01-01

### Security

- A request body that could not be read (broken JSON, too large, unknown encoding) was answered with an error page that showed the server's file paths, and the body could be written to the log, without sign-in. The answer is now a short JSON-RPC error with the same status, and the body is not logged.

### Documentation

- The README says that the server listens on `127.0.0.1` only, and what a public address needs.

## [2.8.1] - 2026-12-31

### Security

- An empty `RESOURCE_STORE_URI` or `--resource-store-uri` made the folder the server was started in the file store. Over HTTP, `/files` then gave out any file directly in that folder, such as `.env`, without sign-in. The empty variable is now taken as not set, and the empty argument is refused.

### Fixed

- Empty `LOG_LEVEL` and `BASE_URL` are taken as not set.
- `--log-level` and `--resource-store-uri` without a value are refused. Before, a following option could be taken as the value.

## [2.8.0] - 2026-12-31

### Breaking

- The built-in sign-in server is gone: `--auth=dcr`, `--dcr-mode`, `--dcr-store-uri` and `--dcr-verify-url` (`DCR_MODE`, `DCR_STORE_URI`, `DCR_VERIFY_URL`). Each now stops the server, in every auth mode, with a message pointing to `--auth=authorization-server`.
- `--redirect-uri` and `REDIRECT_URI` now stop a server that runs over stdio, where they never had an effect.
- The settings listed under Added stop the server when they are set without `--auth=authorization-server` (with `@mcp-z/oauth` 3.0.1 or older, also when they are set to an empty value). `--auth` and `--base-url` without a value now stop it too, in every mode.
- For programs that import this package: `ServerConfig` is a union on `auth` and has no `dcrConfig`; `createDcrStore`, `dcrStore` and `dcrRouter` are gone.
- Requires `@mcp-z/oauth` and `@mcp-z/oauth-google` 3.

### Added

- `--auth=authorization-server` (HTTP only): your own authorization server signs people in, and each person's tools run with their own Google access. Settings: `--authorization-server-url`, `--authorization-server-client-id`, `AUTHORIZATION_SERVER_CLIENT_SECRET` (environment only), and optionally `--authorization-server-audience`, `--token-exchange-url`, `--token-exchange-params` and `--token-exchange-token-field`. The README has the setup. CSV export and `/files` stay off in this mode, as they were with `--auth=dcr`.

## [2.7.0] - 2026-12-31

### Fixed

- **Security:** `extractEmails`, `extractFrom`, and `parseAddressToken` now run in linear time on crafted address headers, preventing a long malformed header from holding the server.
- **Security:** a caller could stop the server with an export filename too long for the file system (`messages-export-csv`): the failed file open was an unhandled error. Now the call fails with `Error exporting messages to CSV: ENAMETOOLONG` (over HTTP any file system or path-validation error reports its code only, including `ERR_INVALID_ARG_VALUE` for NUL bytes, without the store path) and the server keeps running. A query that fails during an export now closes the file and removes the partial file.
- **Security:** with `@mcp-z/server` before 2.5.0, a `filename` given to `messages-export-csv` that contained enough `../` segments (for example `x/../../escape.csv`) wrote the export outside the file store, and a name containing `#`, `?` or `%` produced a link that did not download. `@mcp-z/server` 2.5.0 is now required (`^2.5.0`). Directory parts are dropped from `filename`, so `x/../../escape.csv` is stored as `<id>~escape.csv` inside the store.

### Changed

- Running a server with `--auth=dcr` on the internet is not advised yet: a coming release strengthens its sign-in.
- Over HTTP, a server given a non-loopback address (not localhost, 127.0.0.0/8 or ::1) by `--base-url`, `BASE_URL`, `--redirect-uri` or `REDIRECT_URI` no longer starts without `--auth=dcr`; the error says to use `--auth=dcr`. `messages-export-csv` is not available with `--auth=dcr`, so CSV export links can no longer be served from such an address. CSV export on localhost and over stdio is unchanged.

## [2.6.4] - 2026-12-29

### Fixed

- A token store that fails to close is now reported with a Node process warning when no logger was passed, instead of ignored.

## [2.6.3] - 2026-12-29

### Fixed

- A token store that fails to close is now logged as a warning instead of ignored.

## [2.6.2] - 2026-12-29

### Fixed

- Importing the ES module build from node -e, node -p or a script piped to Node no longer resolves files and dependencies from the current directory (or crashes); it now behaves as it does from a script file.

## [2.6.1] - 2026-12-28

### Fixed

- `message-get` returns the body when the text is nested inside a multipart message; it came back empty. It also lists attachments (`id`, `filename`, `mimeType`, `size`) with `hasAttachments` and `attachmentCount`. With `contentType` set to `html` it prefers the HTML part.

## [2.6.0] - 2026-12-28

### Fixed

- `account-switch` can add a second account. It now asks the provider to sign in, which opens the browser for the new account. With `--headless` the error includes the sign-in URL.

### Removed

- `authAdapter` from the `OAuthAdapters` object that `setup.createOAuthAdapters` returns. Use `primary`.

## [2.5.3] - 2026-11-20

### Removed

- The external DCR mode settings `--dcr-mode=external`, `DCR_MODE=external`, `--dcr-verify-url` and `DCR_VERIFY_URL` are gone from the help text and `server.json`. They never had an effect: the server always ran its own sign-in endpoints. With `--auth=dcr`, a server started with external mode, or with a verify URL, now stops at start with an error saying so instead of ignoring the setting; in other auth modes the settings are still ignored and nothing stops. `--dcr-mode=self-hosted` and `DCR_MODE=self-hosted` still work.

### Fixed

- The `DCR_STORE_URI` entry in `server.json` no longer carries a fixed default with a wrong path, so `mcp-z` manifest generation does not write one into a configuration. The server's own default is `.mcp-z/dcr.json`.
- The `RESOURCE_STORE_URI` entry in `server.json` no longer carries a fixed value, so `mcp-z` manifest generation no longer pins the resource folder to the home directory in a generated configuration. A configuration generated earlier keeps its line and is unaffected.
- `--dcr-store-uri` is honoured. It was documented but ignored, so only `DCR_STORE_URI` chose where DCR registrations were stored; the flag now wins over the variable.

## [2.5.2] - 2026-11-19

### Security

- In `--auth=dcr` mode every MCP request now needs a valid bearer token. Before, `/mcp` answered `initialize`, `tools/list` and the other methods with 200 and no token, and only tool calls were refused. Requests without a valid token now get 401 with a `WWW-Authenticate` challenge naming the server's resource metadata; this changes behaviour for anyone who relied on the open endpoint. Clients that sign in through the server's OAuth flow are unaffected. Requires `@mcp-z/server` 2.4.0 and `@mcp-z/oauth-google` 2.4.3.

### Fixed

- Two mcp-z servers, or two sessions of one server, sharing `.mcp-z/tokens.json` no longer undo each other's sign-ins and sign-outs, and each sees the others' changes without restarting. Existing sign-ins are kept. The file is now written with mode 0600 on macOS and Linux. Upgrade every mcp-z server and the cli together: an older one running beside this one still rewrites the file. A damaged `tokens.json` or `dcr.json` now stops the server at start with an error naming the file, instead of being overwritten. Requires `keyv-registry` 3.1.0.
- A failed start in stdio mode no longer prints a second `sonic boom is not ready yet` error after the real one, and the log keeps its last lines.

## [2.5.1]

### Fixed

- `message-search`, `message-get` and `messages-export-csv` no longer fail when a result contains an email whose HTML is nested thousands of elements deep. Its text is returned. The text of an HTML body now has leading and trailing whitespace removed and line breaks written as `\n`.

## [2.5.0]

### Changed

- On first start, sign-ins saved by earlier versions (`TOKEN_STORE_URI` and `DCR_STORE_URI`, default namespace only) are moved to the keyv 6 storage format, and the server logs "Moved N saved sign-in entries to the keyv 6 format" when it moves any. Nothing is moved on later starts.
- Upgrade servers that share one token file together: once one has moved the entries, an earlier version no longer finds them and asks you to sign in again.
- With a `sqlite://` token store opened by several servers at once on the first start after upgrading, one of them may fail once with "database is locked". Start it again.
- Old `duckdb://` data in `~/.keyv-duckdb/store.duckdb` is not moved (keyv 5 wrote it there whatever the URI said), so those sign-ins are lost and you sign in again. That file holds tokens; delete it.
- Storage adapters you install yourself for `TOKEN_STORE_URI` / `DCR_STORE_URI` (for example `@keyv/redis`) should be keyv 6 releases.

## [2.4.1] - 2026-11-16

### Fixed

- A subject, recipient or display name containing a line break or other control character (tab is allowed) is rejected with an error naming the field. Previously it could add header lines to the message, such as a hidden `Bcc`.
- `message-respond` cleans the original message's Subject, Message-ID and References before building the reply: each run of line breaks or control characters becomes one space, so a crafted message cannot add headers to your reply and can still be answered. Requires `@mcp-z/email` 1.1.5.

## [2.4.0] - 2026-11-15

### Added

- `message-archive` removes messages from the Inbox (only `INBOX` is removed; other labels and read state are kept) and `label-remove` removes one existing label from messages without creating or deleting any label. Both take `ids` and report a result per message, like `message-move-to-trash`.
- Private settings such as the OAuth client ID and secret can live in a file instead of the shell: the first file found of `<baseDir>/mcp-gmail/.env` (the `.mcp-z` folder beside the nearest `.mcp.json`, else in the home folder) and `~/.config/mcp-z/mcp-gmail/.env`. Non-empty environment values win over the file. On macOS and Linux a file readable by other accounts is refused. Requires `@mcp-z/server` 2.3.0.

### Fixed

- Non-ASCII subjects and display names are sent as RFC 2047 encoded-words, so they no longer arrive garbled.
- `label-add` uses an existing label found by ID or name before creating one.

## [2.3.0] - 2026-09-07

### Changed

- Clients speaking the 2026-07-28 protocol revision now receive cache hints on list results: `tools/list`, `prompts/list`, `resources/templates/list` and `server/discover` carry a five-minute TTL and `cacheScope: 'public'`, while `resources/list` and `resources/read` stay `private` with no TTL because they vary by account. Previously every cacheable result used the SDK's conservative `ttlMs: 0` / `private` default, which caches nothing. 2025-era clients are unaffected — the fields do not exist on that revision.
- Tools, resources and prompts are now registered in name order, so `tools/list` returns the same order from every connection and a client can keep a cached catalog valid across a reconnect. The listed order differs from previous releases; no tool is added, removed or renamed.

## [2.2.0] - 2026-09-06

### Added

- Serves both the 2025 and 2026-07-28 MCP protocol revisions from the same HTTP endpoint and the same stdio connection. A client speaking either revision reaches the same tools; 2025 clients are unaffected.

### Removed

- `setup.createHTTPServer` and `setup.createStdioServer` no longer return `mcpServer` in their result, since each HTTP request and stdio connection now builds its own server instance instead of sharing one.

## [2.1.1] - 2026-09-06

### Changed

- Depends on `@googleapis/gmail` instead of the `googleapis` meta-package. Same generated client and the same `*_v*` types, from the same source; `googleapis` ships every Google API, and this package uses one or two of them. The installed SDK drops from 206 MB to 2 MB.

## [2.1.0] - 2026-09-06

### Fixed

- Works with `@mcp-z/oauth-google` 2.0.1, which replaced `toAuth()` with a token provider. Version 2.0.0 of this package resolves that release through its `^2.0.0` range and fails at runtime on any Google API call. Upgrade.

## [2.0.0] - 2026-09-06

### Changed

- Migrated to the v2 MCP SDK. `McpError`/`ErrorCode` are `ProtocolError`/`ProtocolErrorCode`, reached through `@mcp-z/server`; wire codes are unchanged.
- The 1.x line is maintained on `support/1.x` and published under the `support-1` dist-tag.

## [1.1.3] - 2026-09-05

### Fixed

- Origin validation and loopback bind for the HTTP transport (DNS rebinding).

## [1.1.0] - 2026-08-29

### Changed

- Dependency refresh; exports smoke tests added.

## [1.0.5] - 2026-01-04

### Changed

- **Breaking:** `--storage-dir`/`STORAGE_DIR` is renamed to `--resource-store-uri`/`RESOURCE_STORE_URI` and takes a `file://` URI (a bare filesystem path is still accepted), and `STORE_URI` is renamed to `TOKEN_STORE_URI`. The old names are ignored.

## [1.0.0] - 2025-12-29

Initial release.
