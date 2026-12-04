// Low-level transport for the stateless Cloudflare MCP relay.
// No SDK, no session: one POST per tool call, JSON-RPC envelope, SSE or plain JSON back.
// Shared by pc-bridge.ts (browser / agent) and vite.config.ts (Node proxy + file bridge).

export interface JsonRpcError {
  code?: number;
  message?: string;
  data?: unknown;
}

function tryJson(text: string): unknown | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Accepts whatever the relay sends back and returns the tool result.
 * Handles three shapes:
 *   1. Plain JSON-RPC body:            { "result": { "content": [...] } }
 *   2. SSE stream:                     "event: message\ndata: {...}\n\n"
 *   3. A bare tool payload (no envelope).
 * The tool's own return value is a JSON string inside result.content[0].text,
 * so it is parsed once more when possible.
 */
export function parseMcpResponse(raw: string): any {
  const trimmed = (raw || '').trim();
  if (!trimmed) throw new Error('Empty response from relay');

  let payload: any = tryJson(trimmed);

  if (payload === undefined) {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    for (let i = dataLines.length - 1; i >= 0; i--) {
      const parsed = tryJson(dataLines[i]);
      if (parsed !== undefined) {
        payload = parsed;
        break;
      }
    }
  }

  if (payload === undefined) {
    throw new Error('Could not parse relay response: ' + trimmed.slice(0, 200));
  }

  const rpc = payload as { error?: JsonRpcError; result?: any };
  if (rpc.error) {
    throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  }

  const result = rpc.result ?? payload;
  const content = result && result.content;

  if (Array.isArray(content) && content.length) {
    const textPart = content.find((c: any) => c && c.type === 'text') ?? content[0];
    const text = textPart && textPart.text;
    if (typeof text === 'string') {
      const inner = tryJson(text);
      return inner !== undefined ? inner : text;
    }
    return textPart;
  }

  return result;
}

/**
 * One stateless tool call against the relay. Returns the parsed tool payload.
 * Throws on transport errors, HTTP errors and JSON-RPC errors.
 */
export async function relayCall(
  connectorUrl: string,
  tool: string,
  args: Record<string, any> = {},
  timeoutMs = 180_000,
): Promise<any> {
  if (!connectorUrl) throw new Error('Missing connector URL');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(connectorUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: tool, arguments: args ?? {} },
      }),
      signal: controller.signal,
    });

    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Relay HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    return parseMcpResponse(text);
  } catch (err: any) {
    if (err && err.name === 'AbortError') {
      throw new Error(`Relay timeout after ${timeoutMs} ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Masks the secret tail of a connector URL so it is safe to render or log. */
export function maskConnectorUrl(url: string): string {
  return (url || '').replace(/\/mcp\/[0-9a-fA-F]+$/, '/mcp/<secret>');
}
