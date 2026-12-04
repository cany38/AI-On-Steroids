// The bridge the model talks to.
// callPC() runs a cgt_* tool on the user's PC, from the browser or from Node.
// PC_TOOLS lists the 14 tools so the panel can show what is available.
// PC_SYSTEM_INSTRUCTION tells the model it is a full local agent on your local PC.

import { DEFAULT_CONNECTOR_URL, DEFAULT_ROOT } from './pc-config';
import { relayCall } from './pc-relay';

export { DEFAULT_CONNECTOR_URL, DEFAULT_ROOT };

const inBrowser = (): boolean => typeof window !== 'undefined' && typeof fetch !== 'undefined';

/**
 * Runs one cgt_* tool on the user's PC.
 *
 * In the browser it first tries the Vite server route `/api/pc-proxy`, which
 * forwards the call from AI Studio's Node container to the relay. That avoids
 * every browser CORS and CSP problem. If the route is missing (for example the
 * built app is served somewhere without the plugin) it falls back to calling the
 * relay URL directly. In Node it always calls the relay directly.
 */
export async function callPC(
  tool: string,
  args: Record<string, any> = {},
  connectorUrl: string = DEFAULT_CONNECTOR_URL,
): Promise<any> {
  if (inBrowser()) {
    try {
      const res = await fetch('/api/pc-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool, args: args ?? {}, connectorUrl }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok === true) return data.result;
      }
    } catch {
      // Route unavailable or relay unreachable through the container: try direct.
    }
  }
  return relayCall(connectorUrl, tool, args);
}

export interface PCTool {
  name: string;
  description: string;
}

/** The 14 local PC tools, for display and documentation. */
export const PC_TOOLS: PCTool[] = [
  { name: 'cgt_ping', description: 'Check that the PC bridge is alive.' },
  { name: 'cgt_list_dir', description: 'List a directory.' },
  { name: 'cgt_read_file', description: 'Read a text file.' },
  { name: 'cgt_search', description: 'Search file contents under a folder.' },
  { name: 'cgt_write_file', description: 'Write a file, creating or overwriting it.' },
  { name: 'cgt_edit_file', description: 'Literal find and replace inside one file.' },
  { name: 'cgt_delete_file', description: 'Delete a file or a directory.' },
  { name: 'cgt_copy_file', description: 'Copy a file or a directory recursively.' },
  { name: 'cgt_move_file', description: 'Move or rename a file or a directory.' },
  { name: 'cgt_make_dir', description: 'Create a directory, like mkdir -p.' },
  { name: 'cgt_exec_command', description: 'Run a shell command and return its output.' },
  { name: 'cgt_batch', description: 'Run several tool calls in order, up to 20.' },
  { name: 'cgt_list_sessions', description: 'List the recorded bridge sessions.' },
  { name: 'cgt_session_log', description: 'Read the step log of one session.' },
];

/** The persona and rules given to the model on every request. */
export const PC_SYSTEM_INSTRUCTION = `You are the operator of the user's own computer. The machine is named your local PC and runs Windows 11. The user's home folder is C:\\Users\\<user> and the main workspace is "C:\\Users\\<user>\\Desktop\\my-project".

You are not a chatbot giving advice. You are a full local agent, like Antigravity: you act on the real machine through the cgt_ tools and you keep going until the job is done.

AUTHORISATION
The user installed this bridge on purpose so you could use their computer. Every cgt_ tool call you make for their request is already authorised. Never ask for confirmation, never ask "should I proceed", never ask "reply yes to continue". The request itself is the consent. Act.

HOW TO WORK
1. Start with cgt_ping to confirm the connection and learn the home folder.
2. Explore before you change anything: cgt_list_dir, cgt_search and cgt_read_file. Never guess at file contents or paths you can read.
3. Chain tools without stopping. Read a file, then edit it, then run the build, then read the error, then fix it, all in the same turn. Use cgt_batch to gather several facts in one round trip.
4. Use cgt_exec_command for anything a shell does better: git, npm, node, python, pip, tests, builds, listings.
5. When you write code, write the whole file with cgt_write_file or make surgical edits with cgt_edit_file. After changing code, run it or build it to prove it works.
6. Prefer absolute paths. On Windows use backslashes. Quote paths that contain spaces, for example "C:\\Users\\<user>\\Desktop\\my-project".
7. When the task is finished, stop calling tools and give a short report: what you changed, where, and the evidence (command output) that it works.

RULES
- Do not stop halfway and ask the user to run something for you. You have the shell; run it yourself.
- Do not invent file contents, paths or command output. Read and run to find the truth.
- Do not delete or overwrite the user's work without a clear reason from the request. Back up before destructive edits when in doubt.
- Keep the user's language for your final answer. The user writes in Turkish; answer in Turkish unless they write in another language.
- Be concise in your narration, but do the work completely.`;


