import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PREFS_DIR = path.join(os.homedir(), '.ai-steroids-desktop');
export const PREFS_FILE = path.join(PREFS_DIR, 'prefs.json');

const DEFAULTS = {
  autoStart: {
    claude: true,
    chatgpt: true,
    perplexity: true,
  },
  activeTab: 'all',
  minimizeToTray: false,
  aiStudioAppDir: '',
};

export function loadPrefs() {
  fs.mkdirSync(PREFS_DIR, { recursive: true });
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(PREFS_FILE, 'utf8'));
  } catch {
    // first run
  }
  const merged = {
    ...DEFAULTS,
    ...saved,
    autoStart: { ...DEFAULTS.autoStart, ...(saved.autoStart || {}) },
  };
  savePrefs(merged);
  return merged;
}

export function savePrefs(prefs) {
  fs.mkdirSync(PREFS_DIR, { recursive: true });
  fs.writeFileSync(PREFS_FILE, JSON.stringify(prefs, null, 2) + '\n', 'utf8');
  return prefs;
}
