import fs from 'node:fs';
import path from 'node:path';

export class JsonStore<T> {
  private data: T | null = null;

  constructor(
    private readonly filePath: string,
    private readonly fallback: () => T,
    private readonly migrate?: (raw: unknown) => T,
  ) {}

  private load(): T {
    if (this.data !== null) return this.data;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.data = this.migrate ? this.migrate(raw) : (raw as T);
        return this.data;
      }
    } catch (err) {
      try {
        const backup = `${this.filePath}.corrupt-${Date.now()}`;
        if (fs.existsSync(this.filePath)) fs.copyFileSync(this.filePath, backup);
      } catch {
        /* ignore backup errors */
      }
    }
    this.data = this.fallback();
    this.persist();
    return this.data;
  }

  get(): T {
    return this.load();
  }

  set(next: T): T {
    this.data = next;
    this.persist();
    return next;
  }

  update(fn: (current: T) => T): T {
    return this.set(fn(this.load()));
  }

  private persist(): void {
    if (this.data === null) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error(`[jsonStore] failed to persist ${this.filePath}`, err);
    }
  }
}
