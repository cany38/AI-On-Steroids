import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SAFE_TAKEOVER_NAMES = new Set([
  'node.exe',
  'steroids-engine.exe',
  'steroids-engine-x86_64-pc-windows-msvc.exe',
  'ai-steroids.exe',
]);

export function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, host);
  });
}

export async function findPortOwner(port) {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'tcp'], {
      windowsHide: true,
      timeout: 5000,
    });
    const re = new RegExp(`^\\s*TCP\\s+(?:127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1?\\]):${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)`, 'im');
    const m = stdout.match(re);
    if (!m) return null;
    const pid = Number(m[1]);
    if (!pid || pid === process.pid) return null;

    let processName = 'unknown';
    try {
      const { stdout: tl } = await execFileAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        windowsHide: true,
        timeout: 5000,
      });
      const firstLine = tl.trim().split(/\r?\n/)[0] || '';
      const cols = firstLine.match(/^"([^"]+)"/);
      if (cols) processName = cols[1];
    } catch {}

    return {
      port,
      pid,
      processName,
      safeToTakeover: SAFE_TAKEOVER_NAMES.has(processName.toLowerCase()),
    };
  } catch {
    return null;
  }
}

export async function takeoverPort(port) {
  const owner = await findPortOwner(port);
  if (!owner) {
    const free = await isPortFree(port);
    return { ok: free, message: free ? 'Port is already free.' : 'Could not identify the process holding this port.' };
  }
  if (!owner.safeToTakeover) {
    return {
      ok: false,
      owner,
      message: `Port ${port} is held by "${owner.processName}" (PID ${owner.pid}). Not terminated automatically for safety.`,
    };
  }
  try {
    await execFileAsync('taskkill', ['/PID', String(owner.pid), '/T', '/F'], {
      windowsHide: true,
      timeout: 5000,
    });
  } catch (e) {
    return { ok: false, owner, message: `Could not stop process (PID ${owner.pid}): ${e.message}` };
  }

  for (let i = 0; i < 20; i++) {
    if (await isPortFree(port)) {
      return { ok: true, killed: owner, message: `Stopped previous bridge (PID ${owner.pid}).` };
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return { ok: false, owner, message: `Port ${port} did not become free within 2 seconds.` };
}
