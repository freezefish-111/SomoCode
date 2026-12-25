import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { BUNDLED_MODEL_DIR, BUNDLED_MODEL_FILE } from '../../shared/defaults';

export function resourcesRoot(): string {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources');
}

export function userDataDir(): string {
  return app.getPath('userData');
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function userSkillsDir(): string {
  return ensureDir(path.join(userDataDir(), 'skills'));
}

export function bundledSkillsDir(): string {
  return path.join(resourcesRoot(), 'skills');
}

export function bundledModelDir(): string {
  return path.join(resourcesRoot(), 'models', BUNDLED_MODEL_DIR);
}

export function bundledModelPath(): string {
  const dir = bundledModelDir();
  const preferred = path.join(dir, BUNDLED_MODEL_FILE);
  if (fs.existsSync(preferred)) return preferred;
  // Packages may bundle a different SomaCoder quantization (for example the smaller MSI model).
  try {
    const candidates = fs
      .readdirSync(dir)
      .filter((name) => /^somacoder-4b.*\.gguf$/i.test(name))
      .sort((a, b) => a.localeCompare(b));
    if (candidates.length > 0) return path.join(dir, candidates[0]);
  } catch {
    /* directory missing */
  }
  return preferred;
}

export function bundledRuntimeDir(): string {
  return path.join(resourcesRoot(), 'runtime', 'llama');
}

export function bundledRuntimeExe(): string {
  return path.join(bundledRuntimeDir(), 'llama-server.exe');
}

export function settingsFile(): string {
  return path.join(userDataDir(), 'settings.json');
}

export function providersFile(): string {
  return path.join(userDataDir(), 'providers.json');
}

export function secretsFile(): string {
  return path.join(userDataDir(), 'secrets.json');
}

export function sessionsFile(): string {
  return path.join(userDataDir(), 'sessions.json');
}

export function projectsFile(): string {
  return path.join(userDataDir(), 'projects.json');
}

export function snapshotsDir(): string {
  return ensureDir(path.join(userDataDir(), 'snapshots'));
}

export function webBridgeProfileDir(custom?: string): string {
  const trimmed = (custom || '').trim();
  return trimmed ? path.resolve(trimmed) : path.join(userDataDir(), 'web-bridge-profile');
}

export function defaultWorkspaceDir(): string {
  return ensureDir(path.join(app.getPath('documents'), 'SomoCode Projects'));
}

export function logsDir(): string {
  return ensureDir(path.join(userDataDir(), 'logs'));
}
