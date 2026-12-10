# WorkBuddy × HiTeam POC

Stage-one proof of concept for this flow:

```text
WorkBuddy conversation
  -> read-only HiTeam task preview
  -> explicit user confirmation
  -> HiTeam task creation
  -> task identifier, status, and HiTeam link
```

WorkBuddy owns the conversation and intent. HiTeam remains authoritative for tasks, agents, and execution state. This example does not modify HiTeam product code or join the repository workspace.

## Scope

Stage one implements exactly four MCP tools:

- `hiteam_health`
- `hiteam_get_context`
- `hiteam_preview_task`
- `hiteam_create_task`

The preview card is read-only. A task is written only when the user presses **创建任务**. `hiteam_create_task` is marked app-visible so the model cannot call it directly.

Not implemented in this stage:

- Existing-task lookup or search
- Polling or run status
- Comment writeback
- Card editing
- OAuth or webhooks

## Requirements

- macOS
- Node.js 22 or newer
- pnpm 10
- A dedicated HiTeam workspace, project, online agent runtime, and personal access token

PATs must never be placed in this directory, MCP configuration, logs, URLs, or task descriptions.

## Install and verify

```bash
pnpm -C examples/workbuddy-hiteam-poc install --frozen-lockfile
pnpm -C examples/workbuddy-hiteam-poc typecheck
pnpm -C examples/workbuddy-hiteam-poc test
pnpm -C examples/workbuddy-hiteam-poc build
```

The build produces two runtime files:

```text
examples/workbuddy-hiteam-poc/dist/index.js
examples/workbuddy-hiteam-poc/dist/task-card.html
```

`dist/index.js` is bundled ESM and starts through plain `node`; it does not require `tsx` or `ts-node`.

## Store the PAT in Keychain

Use the workspace UUID as the Keychain account and `hiteam-workbuddy-poc` as the service. Run this locally and enter the PAT at the hidden prompt:

```bash
security add-generic-password \
  -U \
  -s hiteam-workbuddy-poc \
  -a "<workspace-uuid>" \
  -w
```

Check only whether the item exists:

```bash
security find-generic-password \
  -s hiteam-workbuddy-poc \
  -a "<workspace-uuid>" >/dev/null
```

Do not add `-w` to the existence check.

## Configure WorkBuddy

Add a custom MCP server in WorkBuddy. Replace the placeholders; the Node path should be absolute because a desktop app launched from Finder may not inherit the shell `PATH`.

```json
{
  "mcpServers": {
    "hiteam": {
      "command": "<absolute-node-path>",
      "args": [
        "<repo-root>/examples/workbuddy-hiteam-poc/dist/index.js"
      ],
      "env": {
        "HITEAM_API_URL": "http://localhost:8080",
        "HITEAM_WEB_URL": "http://localhost:3000",
        "HITEAM_WORKSPACE_ID": "<workspace-uuid>",
        "HITEAM_WORKSPACE_SLUG": "<workspace-slug>",
        "HITEAM_PAT_KEYCHAIN_SERVICE": "hiteam-workbuddy-poc",
        "HITEAM_REQUEST_TIMEOUT_MS": "10000",
        "HITEAM_PREVIEW_STORE_PATH": "<optional-shared-state-directory>"
      }
    }
  }
}
```

The MCP configuration contains no PAT. Restart or reconnect the server after changing the configuration.

`HITEAM_PREVIEW_STORE_PATH` is optional. By default, preview state is shared under:

```text
~/.workbuddy/mcp-servers/hiteam/state/previews/
```

Every MCP session launched by the same WorkBuddy user reads this directory. The directory uses mode `0700`; preview records, temporary files, and locks use mode `0600`.

## Local process configuration

The process reads all required values from its environment. For direct terminal debugging, create an uncommitted `.env` inside this example from `.env.example`, then export it:

```bash
set -a
. examples/workbuddy-hiteam-poc/.env
set +a
node examples/workbuddy-hiteam-poc/dist/index.js
```

WorkBuddy normally supplies the same values through the MCP JSON `env` object.

## Manual validation

Run the automated checks first, then verify the real host path with a dedicated test workspace:

1. **Pure discussion:** ask for an explanation only. No preview card or write request should occur.
2. **Preview:** describe a trackable task and ask for it to be organized. Confirm the card appears and HiTeam has no new task.
3. **Single click:** press **创建任务** once. The button should disable immediately and show **正在创建...**.
4. **Result:** verify the card shows the task identifier, task status, and **查看 HiTeam**. Confirm the link opens that task.
5. **Duplicate click:** press twice. Exactly one HiTeam task should exist.
6. **4xx failure:** use an invalid test selection if available. The card should retain all preview data and show a readable error.
7. **Uncertain result:** interrupt the connection after the write starts. The card must show **无法确认创建结果** and must not retry automatically.
8. **Cross-session:** generate a preview, then let WorkBuddy start a different MCP session and press **创建任务**. The second session must find the same unexpired preview and create only one task.
9. **Restart within TTL:** restart WorkBuddy before expiry and confirm the same preview can still be confirmed. After 15 minutes, the card must show **任务预览已失效，请重新生成**.

Example preview conversation:

> 把这些客户反馈整理成一件能推进的事，安排成长助手整理行动清单，下周一前给我。不要复制整段聊天，只保留目标和已知上下文。

Expected card fields:

```text
WorkBuddy 发起 · HiTeam 执行
整理客户反馈行动清单
项目：客户成功
智能体：成长助手
优先级：高
截止日期：下周一对应的日期
[创建任务]
```

## Safety behavior

- Preview never calls `POST /api/issues`.
- Preview tokens use 256 random bits and expire after 15 minutes.
- Preview records are shared across Bridge sessions through atomically replaced `0600` files.
- A cross-process lock makes the `preview` to `creating` transition atomic.
- Successful replay returns the same issue instead of creating another.
- Definitive 4xx responses retain the preview payload.
- Timeouts and transport failures enter `uncertain`; the same token cannot retry.
- Every HiTeam request injects `Authorization` and `X-Workspace-ID` through one client.
- The card renders data with `textContent`, not HTML interpolation.
- Links must use HTTP(S), contain no credentials, and match the configured HiTeam origin.
- Logs and public errors do not include PATs, task bodies, chat bodies, email addresses, cookies, or absolute paths.

## Known POC limits

- If a Bridge process crashes after marking a preview as `creating` but before recording the result, the token remains non-retryable because the server result is still unknown.
- HiTeam App API compatibility is not a formal third-party contract.
- The task preview is not editable in the card; regenerate it through conversation.
- No run status is shown in stage one, so creation success must not be described as execution completion.
- Custom MCP availability and card rendering still require manual confirmation in the installed WorkBuddy tenant.
