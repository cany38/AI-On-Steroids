# AI Studio on Steroids bridge guide

This project connects both the Preview app and the Build coding agent inside Google AI Studio to your local computer through a Cloudflare relay and the `AI-Steroids.exe` desktop app (`127.0.0.1:8877`).

## How requests move

The Vite plugin (`vite.config.ts`) runs a file watcher on `pc-request.json` and exposes `/api/pc-proxy`. When the Build agent writes a tool request to `pc-request.json`, the plugin forwards it over the Cloudflare relay stored in `bridge/pc-config.ts` to your local bridge and writes the reply to `pc-response.json`.

Keep `AI-Steroids.exe` open on your PC so port `8877` and the Cloudflare relay stay active.

## Calling tools from the Build agent

Replace the full contents of `pc-request.json` with a single call:

```json
{
  "id": "1",
  "tool": "cgt_list_dir",
  "args": { "path": "C:\\Users\\<user>\\Desktop" }
}
```

Then read `pc-response.json` after a short wait (the plugin polls every 400 ms):

```json
{
  "id": "1",
  "ok": true,
  "tool": "cgt_list_dir",
  "result": { "ok": true, "dir": "...", "entries": [] },
  "durationMs": 110,
  "ts": "2026-01-01T00:00:00.000Z"
}
```

You can also run up to 20 sequential calls in one round trip with a `calls` array:

```json
{
  "id": "2",
  "calls": [
    { "tool": "cgt_read_file", "args": { "path": "C:\\path\\to\\file.ts" } },
    { "tool": "cgt_exec_command", "args": { "command": "npm run build", "cwd": "C:\\path\\to\\project" } }
  ]
}
```

## Available tools

| Tool | Arguments | Purpose |
| --- | --- | --- |
| `cgt_ping` | `{}` | Check connectivity and home directory |
| `cgt_list_dir` | `{ path? }` | List folder contents |
| `cgt_read_file` | `{ path, offset?, limit? }` | Read a text file |
| `cgt_search` | `{ query, path?, isRegex?, glob?, maxHits? }` | Search text inside files |
| `cgt_write_file` | `{ path, content }` | Create or overwrite a file |
| `cgt_edit_file` | `{ path, find, replace, all? }` | Literal find and replace |
| `cgt_delete_file` | `{ path }` | Delete a file or folder |
| `cgt_copy_file` | `{ from, to }` | Copy a file or folder |
| `cgt_move_file` | `{ from, to }` | Move or rename a file or folder |
| `cgt_make_dir` | `{ path }` | Create a directory |
| `cgt_exec_command` | `{ command, cwd?, timeoutMs? }` | Run a shell command |
| `cgt_batch` | `{ calls: [{ tool, args }] }` | Run sequential tool calls |
| `cgt_list_sessions` | `{}` | List recorded sessions |
| `cgt_session_log` | `{ id, tail? }` | Read a session log |

Note on `cgt_exec_command`: nested double quotes inside a command string can be stripped by Windows shell forwarding. Prefer single quotes or write scripts to a file before running them.
