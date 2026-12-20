import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cpu,
  Folder,
  FolderOpen,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { basename, cx, formatRelative, groupLabelKey, sessionGroup, type SessionGroupKey } from '@/utils';
import type { Session } from '@shared/types';
import { ConfirmDialog, Popover, Spinner } from './ui';

const GROUP_ORDER: SessionGroupKey[] = ['pinned', 'today', 'yesterday', 'previous7', 'older'];

export function Sidebar() {
  const t = useT();
  const collapsed = useAppStore((s) => s.sidebarCollapsed);
  const setCollapsed = useAppStore((s) => s.setSidebarCollapsed);
  const sessions = useAppStore((s) => s.sessions);
  const projects = useAppStore((s) => s.projects);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const streaming = useAppStore((s) => s.streaming);
  const view = useAppStore((s) => s.view);
  const models = useAppStore((s) => s.models);
  const skills = useAppStore((s) => s.skills);
  const language = useAppStore((s) => s.settings?.language ?? 'en');
  const setView = useAppStore((s) => s.setView);
  const setActiveSession = useAppStore((s) => s.setActiveSession);
  const newSession = useAppStore((s) => s.newSession);
  const deleteSession = useAppStore((s) => s.deleteSession);
  const renameSession = useAppStore((s) => s.renameSession);
  const togglePin = useAppStore((s) => s.togglePinSession);
  const updateSession = useAppStore((s) => s.updateSession);
  const refreshProjects = useAppStore((s) => s.refreshProjects);
  const pushToast = useAppStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [projectOpen, setProjectOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (collapsed) setCollapsed(false);
        window.setTimeout(() => searchRef.current?.focus(), 30);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void newSession();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setView('settings');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [collapsed, setCollapsed, newSession, setView]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const currentProject = activeSession?.projectPath || projects[0]?.path || '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      const title = s.title || t('nav.untitled');
      return title.toLowerCase().includes(q) || s.projectPath.toLowerCase().includes(q);
    });
  }, [sessions, query, t]);

  const grouped = useMemo(() => {
    const map = new Map<SessionGroupKey, Session[]>();
    for (const s of filtered) {
      const key = sessionGroup(s.updatedAt, s.pinned);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    return GROUP_ORDER.map((key) => ({ key, items: map.get(key) || [] })).filter((g) => g.items.length > 0);
  }, [filtered]);

  const chooseProject = async (projectPath: string) => {
    setProjectOpen(false);
    if (projectPath === currentProject) return;
    if (activeSession && activeSession.messages.length === 0 && !streaming) {
      await updateSession(activeSession.id, { projectPath });
      await refreshProjects();
    } else {
      await newSession(projectPath);
    }
  };

  const addProject = async () => {
    setProjectOpen(false);
    const dir = await window.somo.app.selectDirectory(t('nav.projects'), currentProject || undefined);
    if (!dir) return;
    try {
      await window.somo.sessions.addProject(dir);
      await refreshProjects();
      await chooseProject(dir);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const startRename = (session: Session) => {
    setMenuFor(null);
    setEditingId(session.id);
    setEditTitle(session.title || '');
  };

  const commitRename = (session: Session) => {
    if (editingId !== session.id) return;
    const next = editTitle.trim();
    setEditingId(null);
    if (next && next !== session.title) void renameSession(session.id, next);
  };

  if (collapsed) {
    return (
      <aside className="sidebar sidebar-collapsed">
        <div className="rail-group">
          <button type="button" className="rail-btn" title={t('nav.expand')} onClick={() => setCollapsed(false)}>
            <PanelLeftOpen size={18} />
          </button>
          <button type="button" className="rail-btn rail-primary" title={t('nav.newSession')} onClick={() => void newSession()}>
            <Plus size={19} />
          </button>
        </div>
        <div className="rail-group rail-nav">
          <button
            type="button"
            className={cx('rail-btn', view === 'models' && 'is-active')}
            title={t('nav.models')}
            onClick={() => setView('models')}
          >
            <Cpu size={18} />
          </button>
          <button
            type="button"
            className={cx('rail-btn', view === 'skills' && 'is-active')}
            title={t('nav.skills')}
            onClick={() => setView('skills')}
          >
            <Sparkles size={18} />
          </button>
          <button
            type="button"
            className={cx('rail-btn', view === 'settings' && 'is-active')}
            title={t('nav.settings')}
            onClick={() => setView('settings')}
          >
            <Settings size={18} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-head">
          <span className="eyebrow">{t('nav.projects')}</span>
          <button type="button" className="icon-btn" title={t('nav.collapse')} onClick={() => setCollapsed(true)}>
            <PanelLeftClose size={17} />
          </button>
        </div>

        <button type="button" className="new-session-btn" onClick={() => void newSession()}>
          <span className="new-session-icon">
            <Plus size={16} strokeWidth={2.4} />
          </span>
          <span className="new-session-label">{t('nav.newSession')}</span>
          <kbd className="kbd">Ctrl N</kbd>
        </button>

        <div className="project-switcher">
          <button
            type="button"
            className={cx('project-btn', projectOpen && 'is-open')}
            onClick={() => setProjectOpen((v) => !v)}
            title={currentProject}
          >
            <span className="project-icon">
              <Folder size={15} />
            </span>
            <span className="project-text">
              <span className="project-name">{currentProject ? basename(currentProject) : t('nav.untitled')}</span>
              <span className="project-path">{currentProject || '—'}</span>
            </span>
            <ChevronDown size={15} className="project-chev" />
          </button>
          <Popover open={projectOpen} onClose={() => setProjectOpen(false)} className="project-popover">
            <div className="popover-label">{t('nav.projects')}</div>
            <div className="project-list">
              {projects.map((p) => {
                const active = p.path === currentProject;
                return (
                  <button
                    key={p.path}
                    type="button"
                    className={cx('project-option', active && 'is-active')}
                    onClick={() => void chooseProject(p.path)}
                  >
                    <Folder size={15} />
                    <span className="project-option-text">
                      <span className="project-option-name">{p.name}</span>
                      <span className="project-option-path">{p.path}</span>
                    </span>
                    {active && <Check size={15} className="accent-text" />}
                  </button>
                );
              })}
            </div>
            <div className="popover-divider" />
            <button type="button" className="popover-action" onClick={() => void addProject()}>
              <FolderOpen size={15} />
              {t('nav.addProject')}
            </button>
          </Popover>
        </div>

        <div className="session-search">
          <Search size={14} className="session-search-icon" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('nav.searchSessions')}
            spellCheck={false}
          />
          <kbd className="kbd session-search-kbd">Ctrl K</kbd>
        </div>
      </div>

      <div className="session-list">
        {grouped.length === 0 && (
          <div className="session-empty">
            {query.trim() ? t('nav.sessionSearchEmpty') : t('nav.noSessions')}
          </div>
        )}
        {grouped.map((group) => (
          <div className="session-group" key={group.key}>
            <div className="session-group-label">{t(groupLabelKey(group.key))}</div>
            {group.items.map((session) => {
              const active = session.id === activeSessionId;
              const isStreaming = streaming?.sessionId === session.id;
              if (editingId === session.id) {
                return (
                  <div key={session.id} className={cx('session-item is-active is-editing')}>
                    <input
                      className="session-rename-input"
                      autoFocus
                      value={editTitle}
                      maxLength={120}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={() => commitRename(session)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(session);
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      placeholder={t('nav.untitled')}
                    />
                  </div>
                );
              }
              return (
                <div key={session.id} className={cx('session-item', active && 'is-active', isStreaming && 'is-streaming')}>
                  <button
                    type="button"
                    className="session-main"
                    onClick={() => setActiveSession(session.id)}
                    onDoubleClick={() => startRename(session)}
                    title={session.title || t('nav.untitled')}
                  >
                    <span className="session-title-row">
                      {isStreaming && <Spinner size={12} className="session-spinner" />}
                      {session.pinned && !isStreaming && <Pin size={11} className="session-pin" />}
                      <span className="session-title">{session.title || t('nav.untitled')}</span>
                    </span>
                    <span className="session-meta">
                      {isStreaming ? t('nav.responding') : `${formatRelative(session.updatedAt, language, t)} · ${basename(session.projectPath)}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="session-more"
                    aria-label="Session actions"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuFor(menuFor === session.id ? null : session.id);
                    }}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                  <Popover open={menuFor === session.id} onClose={() => setMenuFor(null)} className="session-menu">
                    <button type="button" className="menu-item" onClick={() => startRename(session)}>
                      <Pencil size={14} />
                      {t('nav.rename')}
                    </button>
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        setMenuFor(null);
                        void togglePin(session.id);
                      }}
                    >
                      {session.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                      {session.pinned ? t('nav.unpin') : t('nav.pin')}
                    </button>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      className="menu-item menu-item-danger"
                      onClick={() => {
                        setMenuFor(null);
                        setDeleteTarget(session);
                      }}
                    >
                      <Trash2 size={14} />
                      {t('nav.deleteSession')}
                    </button>
                  </Popover>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="sidebar-footer">
        <button type="button" className={cx('nav-btn', view === 'models' && 'is-active')} onClick={() => setView('models')}>
          <Cpu size={17} />
          <span>{t('nav.models')}</span>
          <span className="nav-count">{models.length}</span>
        </button>
        <button type="button" className={cx('nav-btn', view === 'skills' && 'is-active')} onClick={() => setView('skills')}>
          <Sparkles size={17} />
          <span>{t('nav.skills')}</span>
          <span className="nav-count">{skills.filter((s) => s.enabled).length}</span>
        </button>
        <button type="button" className={cx('nav-btn', view === 'settings' && 'is-active')} onClick={() => setView('settings')}>
          <Settings size={17} />
          <span>{t('nav.settings')}</span>
        </button>
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('nav.deleteConfirmTitle')}
        body={t('nav.deleteConfirmBody', { title: deleteTarget?.title || t('nav.untitled') })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void deleteSession(target.id);
        }}
      />
    </aside>
  );
}
