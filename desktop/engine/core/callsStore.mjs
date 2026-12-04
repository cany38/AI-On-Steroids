import fs from 'node:fs';
import path from 'node:path';

export function createCallsStore(logFile, platformId, onRecord) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const rows = [];

  // Hydrate recent history from disk
  try {
    if (fs.existsSync(logFile)) {
      const lines = fs.readFileSync(logFile, 'utf8').trim().split(/\r?\n/).filter(Boolean);
      for (const line of lines.slice(-150)) {
        try {
          const parsed = JSON.parse(line);
          rows.push({ platform: platformId, ...parsed });
        } catch {}
      }
    }
  } catch {}

  function record(entry) {
    const row = { platform: platformId, ...entry };
    rows.push(row);
    if (rows.length > 300) rows.shift();
    try {
      fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', 'utf8');
    } catch {}
    if (onRecord) onRecord(row);
    return row;
  }

  function clear() {
    rows.length = 0;
    try {
      fs.writeFileSync(logFile, '', 'utf8');
    } catch {}
  }

  function list(limit = 200) {
    return rows.slice(-limit);
  }

  return { record, clear, list, logFile };
}
