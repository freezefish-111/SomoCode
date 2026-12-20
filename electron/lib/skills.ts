import fs from 'node:fs';
import path from 'node:path';
import { bundledSkillsDir, userSkillsDir } from './paths';
import type { Skill } from '../../shared/types';

interface ParsedSkillFile {
  meta: Record<string, string>;
  content: string;
}

export function slugifySkillId(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `skill-${Date.now().toString(36)}`;
}

export function parseSkillFile(raw: string, fallbackId: string): { skill: Omit<Skill, 'fileName'>; builtin: boolean } {
  let meta: Record<string, string> = {};
  let content = raw.replace(/^\uFEFF/, '');
  const m = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?/);
  if (m) {
    meta = parseFrontmatter(m[1]);
    content = content.slice(m[0].length);
  }
  const tags = (meta.tags || '')
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((t) => t.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
  const name = meta.name?.trim() || fallbackId;
  return {
    skill: {
      id: fallbackId,
      name,
      description: meta.description?.trim() || '',
      enabled: !/^(false|0|no|off)$/i.test((meta.enabled || 'true').trim()),
      tags,
      content: content.trim(),
    },
    builtin: /^(true|1|yes)$/i.test((meta.builtin || '').trim()),
  };
}

function parseFrontmatter(text: string): Record<string, string> {
  const meta: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    meta[match[1]] = value;
  }
  return meta;
}

function yamlValue(value: string): string {
  if (/^[\w\s.,()\-/]+$/u.test(value) && !/^(true|false|null|yes|no|\d+)$/i.test(value) && !value.includes(': ')) {
    return value;
  }
  return JSON.stringify(value);
}

export function serializeSkill(skill: Skill): string {
  const lines = [
    '---',
    `name: ${yamlValue(skill.name || skill.id)}`,
    `description: ${yamlValue(skill.description || '')}`,
    `enabled: ${skill.enabled ? 'true' : 'false'}`,
    `tags: [${skill.tags.join(', ')}]`,
  ];
  if (skill.builtin) lines.push('builtin: true');
  lines.push('---', '', skill.content.trim(), '');
  return lines.join('\n');
}

export class SkillsService {
  constructor() {
    this.ensureSeeded();
  }

  private ensureSeeded(): void {
    const dir = userSkillsDir();
    const marker = path.join(dir, '.seeded');
    const source = bundledSkillsDir();
    const existingMd = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
    if (fs.existsSync(marker)) return;
    let copied = 0;
    try {
      if (fs.existsSync(source)) {
        for (const file of fs.readdirSync(source)) {
          if (!file.endsWith('.md')) continue;
          const raw = fs.readFileSync(path.join(source, file), 'utf8');
          if (!existingMd.includes(file)) {
            fs.writeFileSync(path.join(dir, file), raw, 'utf8');
            copied++;
          }
        }
      }
    } catch (err) {
      console.error('[skills] failed to seed built-in skills', err);
    }
    if (copied > 0 || existingMd.length === 0) {
      try {
        fs.writeFileSync(marker, JSON.stringify({ seededAt: Date.now() }), 'utf8');
      } catch {
        /* ignore */
      }
    }
  }

  list(): Skill[] {
    const dir = userSkillsDir();
    const skills: Skill[] = [];
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.md'));
    } catch {
      return [];
    }
    for (const fileName of files) {
      try {
        const full = path.join(dir, fileName);
        const raw = fs.readFileSync(full, 'utf8');
        const stat = fs.statSync(full);
        const id = fileName.replace(/\.md$/i, '');
        const parsed = parseSkillFile(raw, id);
        skills.push({
          ...parsed.skill,
          id,
          fileName,
          builtin: parsed.builtin,
          createdAt: stat.birthtimeMs || stat.ctimeMs,
          updatedAt: stat.mtimeMs,
        });
      } catch (err) {
        console.error(`[skills] failed to read ${fileName}`, err);
      }
    }
    return skills.sort((a, b) => {
      if (!!a.builtin !== !!b.builtin) return a.builtin ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  get(id: string): Skill | undefined {
    return this.list().find((s) => s.id === id);
  }

  save(input: Partial<Skill> & { name: string; content: string }): Skill {
    const dir = userSkillsDir();
    const existing = input.id ? this.get(input.id) : undefined;
    let id = existing?.id || (input.id ? slugifySkillId(input.id) : slugifySkillId(input.name));
    if (!existing) {
      let candidate = id;
      let n = 2;
      while (fs.existsSync(path.join(dir, `${candidate}.md`))) {
        candidate = `${id}-${n++}`;
      }
      id = candidate;
    }
    const skill: Skill = {
      id,
      name: input.name.trim() || id,
      description: (input.description || '').trim(),
      enabled: input.enabled !== false,
      tags: (input.tags || []).map((t) => t.trim()).filter(Boolean),
      content: (input.content || '').trim(),
      fileName: `${id}.md`,
      builtin: existing?.builtin ?? input.builtin ?? false,
    };
    const tmp = path.join(dir, `${id}.md.tmp-${process.pid}`);
    fs.writeFileSync(tmp, serializeSkill(skill), 'utf8');
    fs.renameSync(tmp, path.join(dir, skill.fileName));
    return this.get(id) || skill;
  }

  delete(id: string): void {
    const skill = this.get(id);
    if (!skill) return;
    const full = path.join(userSkillsDir(), skill.fileName);
    try {
      fs.unlinkSync(full);
    } catch (err) {
      console.error('[skills] delete failed', err);
    }
  }

  toggle(id: string, enabled: boolean): Skill | undefined {
    const skill = this.get(id);
    if (!skill) return undefined;
    return this.save({ ...skill, enabled });
  }

  importFiles(paths: string[]): Skill[] {
    const imported: Skill[] = [];
    const dir = userSkillsDir();
    for (const src of paths) {
      try {
        const raw = fs.readFileSync(src, 'utf8');
        const base = path.basename(src).replace(/\.(md|markdown|txt)$/i, '');
        const parsed = parseSkillFile(raw, slugifySkillId(base));
        const skill = this.save({
          name: parsed.skill.name,
          description: parsed.skill.description,
          enabled: true,
          tags: [...parsed.skill.tags, 'imported'],
          content: parsed.skill.content || raw,
          builtin: false,
        });
        imported.push(skill);
      } catch (err) {
        console.error(`[skills] import failed for ${src}`, err);
      }
    }
    return imported;
  }

  restoreBuiltins(): Skill[] {
    const source = bundledSkillsDir();
    const dir = userSkillsDir();
    try {
      if (!fs.existsSync(source)) return [];
      for (const file of fs.readdirSync(source)) {
        if (!file.endsWith('.md')) continue;
        fs.copyFileSync(path.join(source, file), path.join(dir, file));
      }
    } catch (err) {
      console.error('[skills] restore builtins failed', err);
    }
    return this.list();
  }

  activeFor(sessionSkills: string[] | null): Skill[] {
    const all = this.list();
    if (sessionSkills === null) return all.filter((s) => s.enabled);
    const wanted = new Set(sessionSkills);
    return all.filter((s) => wanted.has(s.id));
  }

  promptSection(active: Skill[], options?: { compact?: boolean }): string {
    if (active.length === 0) return '';
    const compact = options?.compact === true;
    const parts = active.map((s, i) => {
      let content: string;
      if (compact) {
        content = s.content.length > 180 ? `${s.content.slice(0, 180).trimEnd()}…` : s.content;
      } else {
        content = s.content.length > 8000 ? `${s.content.slice(0, 8000)}\n...[truncated]` : s.content;
      }
      return `### Skill ${i + 1}: ${s.name}\n${s.description ? `Purpose: ${s.description}\n` : ''}${content}`;
    });
    const intro = compact
      ? 'The user has activated these skills. They are condensed for the local model; apply their guidance whenever relevant:'
      : 'The user has activated the following skills. Apply their guidance whenever relevant to the task:';
    return `\n\n# Active Skills\n${intro}\n\n${parts.join('\n\n')}`;
  }
}
