import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { RuntimeStatus, Settings } from '../../shared/types';
import { bundledRuntimeExe } from './paths';
import type { SettingsStore } from './settings';

type Emit = (channel: string, payload: unknown) => void;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killTree(pid: number | undefined, child?: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    if (process.platform === 'win32') {
      execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {
        try {
          child?.kill('SIGKILL');
        } catch {
          /* ignore */
        }
        resolve();
      });
    } else {
      try {
        child?.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      resolve();
    }
  });
}

export class LlamaRuntime {
  private status: RuntimeStatus = { status: 'stopped', binaryAvailable: false };
  private child: ChildProcess | undefined;
  private logs: string[] = [];
  private idleTimer: NodeJS.Timeout | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private cancelStart = false;

  constructor(
    private readonly settings: SettingsStore,
    private readonly emit: Emit,
  ) {}

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  resolveBinary(settings: Settings = this.settings.get()): { exe?: string; error?: string; available: boolean } {
    const custom = settings.runtimePath?.trim();
    let candidate = bundledRuntimeExe();
    if (custom) {
      try {
        const stat = fs.statSync(custom);
        candidate = stat.isDirectory() ? path.join(custom, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server') : custom;
      } catch {
        return { available: false, error: `Custom runtime path not found: ${custom}` };
      }
    }
    if (fs.existsSync(candidate)) return { exe: candidate, available: true };
    return {
      available: false,
      error: custom
        ? `llama-server executable not found at ${candidate}`
        : 'Bundled llama.cpp runtime is missing. Run "npm run fetch:runtime" or set a custom runtime path in Settings.',
    };
  }

  getStatus(): RuntimeStatus {
    const bin = this.resolveBinary();
    return { ...this.status, binaryAvailable: bin.available, binaryPath: bin.exe, error: this.status.error ?? bin.error };
  }

  private setStatus(next: Partial<RuntimeStatus>): void {
    const bin = this.resolveBinary();
    this.status = { ...this.status, ...next, binaryAvailable: bin.available, binaryPath: bin.exe };
    this.emit('runtime:status', this.getStatus());
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const minutes = this.settings.get().keepModelLoadedMin;
    if (minutes > 0) {
      this.idleTimer = setTimeout(() => {
        void this.stop();
      }, minutes * 60_000);
      this.idleTimer.unref?.();
    }
  }

  touch(): void {
    if (this.status.status === 'running') this.resetIdleTimer();
  }

  ensure(modelId: string, modelPath: string): Promise<RuntimeStatus> {
    return this.serialize(async () => {
      if (this.status.status === 'running' && this.status.modelId === modelId && this.child && this.child.exitCode === null) {
        this.resetIdleTimer();
        return this.getStatus();
      }
      await this.doStop();
      return this.doStart(modelId, modelPath);
    });
  }

  stop(): Promise<RuntimeStatus> {
    return this.serialize(async () => {
      this.cancelStart = true;
      await this.doStop();
      return this.getStatus();
    });
  }

  private async doStop(): Promise<void> {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    const child = this.child;
    const pid = child?.pid;
    this.child = undefined;
    if (child && child.exitCode === null) {
      await killTree(pid, child);
      await sleep(120);
    }
    if (this.status.status !== 'stopped' || this.status.modelId) {
      this.status = {
        status: 'stopped',
        binaryAvailable: this.resolveBinary().available,
        binaryPath: this.resolveBinary().exe,
      };
      this.emit('runtime:status', this.getStatus());
    }
  }

  private async doStart(modelId: string, modelPath: string): Promise<RuntimeStatus> {
    this.cancelStart = false;
    const s = this.settings.get();
    const bin = this.resolveBinary(s);
    if (!bin.available || !bin.exe) {
      const error = bin.error || 'llama.cpp runtime unavailable';
      this.setStatus({ status: 'error', error, modelId, pid: undefined });
      throw new Error(error);
    }
    if (!fs.existsSync(modelPath)) {
      const error = `Model file not found: ${modelPath}`;
      this.setStatus({ status: 'error', error, modelId, pid: undefined });
      throw new Error(error);
    }
    const port = await getFreePort();
    const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '-c', String(s.contextSize), '--no-webui', '--jinja'];
    if (s.threads > 0) args.push('-t', String(s.threads));
    if (s.gpuLayers !== 0) args.push('-ngl', String(s.gpuLayers));
    this.logs = [];
    let child: ChildProcess;
    try {
      child = spawn(bin.exe, args, {
        cwd: path.dirname(bin.exe),
        windowsHide: true,
        env: { ...process.env, NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const error = `Failed to launch llama-server: ${err instanceof Error ? err.message : String(err)}`;
      this.setStatus({ status: 'error', error, modelId, pid: undefined });
      throw new Error(error);
    }
    this.child = child;
    const capture = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.logs.push(line.trim());
        if (this.logs.length > 80) this.logs.shift();
      }
    };
    child.stdout?.on('data', capture);
    child.stderr?.on('data', capture);
    let spawnError: string | undefined;
    child.on('error', (err) => {
      spawnError = err.message;
    });
    child.on('exit', (code, signal) => {
      if (this.child === child) {
        // Unexpected exit while running or starting.
        if (this.status.status === 'running') {
          this.child = undefined;
          this.setStatus({ status: 'error', error: `llama-server exited (${signal || code})`, pid: undefined });
        }
      }
    });

    this.setStatus({ status: 'starting', modelId, port, pid: child.pid, error: undefined, startedAt: Date.now() });
    const started = Date.now();
    const timeoutMs = 180_000;
    while (Date.now() - started < timeoutMs) {
      if (this.cancelStart) {
        await this.doStop();
        throw new Error('Model loading was cancelled.');
      }
      if (spawnError) break;
      if (child.exitCode !== null) break;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
        if (res.ok) {
          const body = (await res.json().catch(() => ({}))) as { status?: string };
          if (!body.status || body.status === 'ok') {
            this.setStatus({ status: 'running', startedAt: Date.now(), error: undefined });
            this.resetIdleTimer();
            return this.getStatus();
          }
        }
      } catch {
        /* still loading */
      }
      await sleep(450);
    }
    const tail = this.logs.slice(-10).join('\n');
    const error = spawnError || `llama-server failed to become ready.${tail ? `\n${tail}` : ''}`;
    await this.doStop();
    this.setStatus({ status: 'error', error, modelId, pid: undefined });
    throw new Error(error);
  }

  /** Synchronous best-effort cleanup used while the app is quitting. */
  forceKillSync(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const child = this.child;
    this.child = undefined;
    if (child?.pid && child.exitCode === null) {
      if (process.platform === 'win32') {
        try {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
          spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 });
        } catch {
          /* ignore */
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }
  }
}
