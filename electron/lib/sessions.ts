import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { JsonStore } from './jsonStore';
import { defaultWorkspaceDir, projectsFile, sessionsFile } from './paths';
import { BUNDLED_MODEL_ID } from '../../shared/defaults';
import type { ChatMessage, CreateSessionPayload, ProjectInfo, Session } from '../../shared/types';

interface SessionsData {
  sessions: Session[];
}

export class SessionStore {
  private store = new JsonStore<SessionsData>(sessionsFile(), () => ({ sessions: [] }), (raw) => {
    const data = raw as Partial<SessionsData>;
    const sessions = Array.isArray(data.sessions) ? data.sessions : [];
    return {
      sessions: sessions
        .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages))
        // Older session files predate Plan/Build modes.
        .map((s) => ({ ...s, mode: s.mode === 'plan' ? 'plan' : 'build' })),
    };
  });
  private projectStore = new JsonStore<ProjectInfo[]>(projectsFile(), () => []);

  list(): Session[] {
    return [...this.store.get().sessions].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  get(id: string): Session | undefined {
    return this.store.get().sessions.find((s) => s.id === id);
  }

  create(payload: CreateSessionPayload, defaults: { modelRef: string; defaultSkills: string[] | null }): Session {
    let projectPath = payload.projectPath?.trim();
    if (!projectPath) projectPath = defaultWorkspaceDir();
    try {
      fs.mkdirSync(projectPath, { recursive: true });
    } catch {
      projectPath = defaultWorkspaceDir();
    }
    const now = Date.now();
    const session: Session = {
      id: `ses_${randomUUID()}`,
      title: '',
      projectPath,
      createdAt: now,
      updatedAt: now,
      modelRef: payload.modelRef || defaults.modelRef || BUNDLED_MODEL_ID,
      skills: defaults.defaultSkills,
      mode: 'build',
      messages: [],
      pinned: false,
    };
    this.store.update((data) => ({ sessions: [...data.sessions, session] }));
    this.touchProject(projectPath);
    return session;
  }

  // Session fields the renderer may patch (mode switches Plan/Build without recreating a session).
  update(
    id: string,
    patch: Partial<Pick<Session, 'title' | 'projectPath' | 'modelRef' | 'skills' | 'mode' | 'pinned' | 'messages' | 'updatedAt'>>,
  ): Session | undefined {
    let updated: Session | undefined;
    this.store.update((data) => ({
      sessions: data.sessions.map((s) => {
        if (s.id !== id) return s;
        updated = { ...s, ...patch, updatedAt: patch.updatedAt ?? Date.now() };
        return updated;
      }),
    }));
    if (updated && patch.projectPath) this.touchProject(patch.projectPath);
    return updated;
  }

  delete(id: string): void {
    this.store.update((data) => ({ sessions: data.sessions.filter((s) => s.id !== id) }));
  }

  clearAll(): void {
    this.store.set({ sessions: [] });
  }

  addMessage(sessionId: string, message: ChatMessage): Session | undefined {
    const session = this.get(sessionId);
    if (!session) return undefined;
    return this.update(sessionId, { messages: [...session.messages, message] });
  }

  touchProject(projectPath: string): void {
    const resolved = path.resolve(projectPath);
    const now = Date.now();
    this.projectStore.update((projects) => {
      const existing = projects.find((p) => p.path.toLowerCase() === resolved.toLowerCase());
      if (existing) {
        return projects.map((p) =>
          p.path.toLowerCase() === resolved.toLowerCase() ? { ...p, lastOpenedAt: now } : p,
        );
      }
      const next: ProjectInfo = {
        path: resolved,
        name: path.basename(resolved) || resolved,
        addedAt: now,
        lastOpenedAt: now,
      };
      return [...projects, next];
    });
  }

  listProjects(): ProjectInfo[] {
    // Also include projects referenced by sessions, even if projects.json lost track.
    const byPath = new Map<string, ProjectInfo>();
    for (const p of this.projectStore.get()) byPath.set(p.path.toLowerCase(), p);
    for (const s of this.store.get().sessions) {
      const key = s.projectPath.toLowerCase();
      if (!byPath.has(key)) {
        byPath.set(key, {
          path: s.projectPath,
          name: path.basename(s.projectPath) || s.projectPath,
          addedAt: s.createdAt,
          lastOpenedAt: s.updatedAt,
        });
      }
    }
    return Array.from(byPath.values()).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  }

  removeProject(projectPath: string): void {
    const key = projectPath.toLowerCase();
    this.projectStore.update((projects) => projects.filter((p) => p.path.toLowerCase() !== key));
  }

  exportJson(): string {
    return JSON.stringify({ exportedAt: Date.now(), app: 'SomoCode', sessions: this.list(), projects: this.listProjects() }, null, 2);
  }
}
