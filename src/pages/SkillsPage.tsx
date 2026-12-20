import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  FolderOpen,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Skill } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { useT } from '@/hooks/useT';
import { cx, formatDate, localeToBcp47 } from '@/utils';
import { ConfirmDialog, Modal, Spinner, Switch, Tag } from '@/components/ui';

const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

interface EditorState {
  open: boolean;
  skill: Skill | null;
  key: number;
}

function SkillEditor({ skill, onClose }: { skill: Skill | null; onClose: () => void }) {
  const t = useT();
  const refreshSkills = useAppStore((s) => s.refreshSkills);
  const pushToast = useAppStore((s) => s.pushToast);

  const [name, setName] = useState(skill?.name || '');
  const [description, setDescription] = useState(skill?.description || '');
  const [tagsText, setTagsText] = useState((skill?.tags || []).join(', '));
  const [enabled, setEnabled] = useState(skill?.enabled ?? true);
  const [content, setContent] = useState(skill?.content || '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    if (!name.trim()) {
      pushToast('warning', t('skills.nameRequired'));
      return;
    }
    if (!content.trim()) {
      pushToast('warning', t('skills.contentRequired'));
      return;
    }
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await window.somo.skills.save({
        id: skill?.id,
        name: name.trim(),
        description: description.trim(),
        enabled,
        tags,
        content,
      });
      await refreshSkills();
      pushToast('success', t('skills.savedToast'));
      onClose();
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={skill ? t('skills.editorEdit') : t('skills.editorNew')}
      subtitle={skill ? `${skill.fileName} · ${t('skills.infoBanner')}` : t('skills.infoBanner')}
      footer={
        <div className="skill-editor-foot">
          <label className="switch-row-inline">
            <Switch checked={enabled} onChange={setEnabled} ariaLabel={t('common.enabled')} />
            <span className="muted">{t('skills.enabledHint')}</span>
          </label>
          <div className="skill-editor-foot-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner size={14} /> : <CheckCircle2 size={15} />}
              {t('skills.saveSkill')}
            </button>
          </div>
        </div>
      }
    >
      <div className="form-grid">
        <div className="form-two">
          <div className="form-row">
            <label className="form-label" htmlFor="skill-name">
              {t('skills.fieldName')}
            </label>
            <input
              id="skill-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('skills.fieldNamePlaceholder')}
              maxLength={80}
              autoFocus
            />
          </div>
          <div className="form-row">
            <label className="form-label" htmlFor="skill-desc">
              {t('skills.fieldDescription')}
            </label>
            <input
              id="skill-desc"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('skills.fieldDescriptionPlaceholder')}
              maxLength={240}
            />
          </div>
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="skill-tags">
            {t('skills.fieldTags')}
          </label>
          <input
            id="skill-tags"
            className="input"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder={t('skills.fieldTagsPlaceholder')}
            spellCheck={false}
          />
        </div>
        <div className="form-row">
          <label className="form-label" htmlFor="skill-content">
            {t('skills.fieldContent')}
          </label>
          <textarea
            id="skill-content"
            className="textarea textarea-code"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('skills.fieldContentPlaceholder')}
            rows={15}
            spellCheck={false}
          />
        </div>
      </div>
    </Modal>
  );
}

export function SkillsPage() {
  const t = useT();
  const skills = useAppStore((s) => s.skills);
  const refreshSkills = useAppStore((s) => s.refreshSkills);
  const pushToast = useAppStore((s) => s.pushToast);
  const language = useAppStore((s) => s.settings?.language ?? 'en');

  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<EditorState>({ open: false, skill: null, key: 0 });
  const [deleteTarget, setDeleteTarget] = useState<Skill | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter((s) =>
      [s.name, s.description, s.tags.join(' '), s.content].some((v) => v.toLowerCase().includes(q)),
    );
  }, [skills, query]);

  const activeCount = skills.filter((s) => s.enabled).length;

  const openNew = () => setEditor((e) => ({ open: true, skill: null, key: e.key + 1 }));
  const openEdit = (skill: Skill) => setEditor((e) => ({ open: true, skill, key: e.key + 1 }));

  const toggle = async (skill: Skill, enabled: boolean) => {
    try {
      await window.somo.skills.toggle(skill.id, enabled);
      await refreshSkills();
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const doDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    try {
      await window.somo.skills.delete(target.id);
      await refreshSkills();
      pushToast('success', t('skills.deletedToast'));
    } catch (err) {
      pushToast('error', errMsg(err));
    }
  };

  const importFiles = async () => {
    setBusy('import');
    try {
      const imported = await window.somo.skills.importFiles();
      if (imported.length > 0) {
        await refreshSkills();
        pushToast('success', t('skills.importedToast', { count: imported.length }));
      }
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    setBusy('restore');
    try {
      await window.somo.skills.restoreBuiltins();
      await refreshSkills();
      pushToast('success', t('skills.restoredToast'));
    } catch (err) {
      pushToast('error', errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page skills-page">
      <div className="page-head">
        <div>
          <div className="eyebrow">{t('skills.eyebrow')}</div>
          <h1 className="page-title">{t('skills.title')}</h1>
          <p className="page-subtitle">{t('skills.subtitle')}</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-ghost" onClick={() => void window.somo.skills.openFolder()}>
            <FolderOpen size={15} />
            {t('skills.openFolder')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void restore()} disabled={busy === 'restore'}>
            {busy === 'restore' ? <Spinner size={14} /> : <RotateCcw size={14} />}
            {t('skills.restore')}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void importFiles()} disabled={busy === 'import'}>
            {busy === 'import' ? <Spinner size={14} /> : <Upload size={14} />}
            {t('skills.import')}
          </button>
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <Plus size={15} />
            {t('skills.new')}
          </button>
        </div>
      </div>

      <div className="info-banner">
        <Info size={15} />
        <span>{t('skills.infoBanner')}</span>
      </div>

      <div className="skills-toolbar">
        <div className="search-box">
          <Search size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('skills.searchPlaceholder')} spellCheck={false} />
        </div>
        <span className="skills-count">{t('skills.activeCount', { active: activeCount, total: skills.length })}</span>
      </div>

      {filtered.length === 0 ? (
        <div className="panel empty-panel">
          <span className="empty-panel-icon">
            <Sparkles size={24} />
          </span>
          <p className="empty-panel-title">{t('skills.empty')}</p>
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <Plus size={15} />
            {t('skills.new')}
          </button>
        </div>
      ) : (
        <div className="skills-grid">
          {filtered.map((skill) => (
            <article key={skill.id} className={cx('skill-card', !skill.enabled && 'is-disabled')}>
              <div className="skill-card-head">
                <span className={cx('skill-icon', skill.builtin ? 'is-builtin' : 'is-custom')}>
                  {skill.builtin ? <Sparkles size={17} /> : <FileText size={17} />}
                </span>
                <div className="skill-card-title">
                  <h3 className="skill-name">{skill.name}</h3>
                  <div className="skill-badges">
                    <Tag tone={skill.builtin ? 'accent' : 'violet'}>{skill.builtin ? t('skills.builtin') : t('skills.custom')}</Tag>
                    {!skill.enabled && <Tag tone="neutral">{t('common.disabled')}</Tag>}
                  </div>
                </div>
                <Switch checked={skill.enabled} onChange={(v) => void toggle(skill, v)} ariaLabel={skill.name} />
              </div>

              <p className="skill-desc">{skill.description || t('skills.noDescription')}</p>

              <div className="skill-preview">{skill.content.split('\n').filter((l) => l.trim()).slice(0, 3).join(' · ')}</div>

              {skill.tags.length > 0 && (
                <div className="skill-tags">
                  {skill.tags.slice(0, 5).map((tag) => (
                    <span key={tag} className="skill-tag">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="skill-card-foot">
                <span className="skill-updated">
                  {skill.updatedAt ? t('skills.updated', { date: formatDate(skill.updatedAt, localeToBcp47(language)) }) : skill.fileName}
                </span>
                <div className="skill-card-actions">
                  <button type="button" className="icon-btn" title={t('common.edit')} onClick={() => openEdit(skill)}>
                    <Pencil size={15} />
                  </button>
                  <button type="button" className="icon-btn icon-btn-danger" title={t('common.delete')} onClick={() => setDeleteTarget(skill)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {editor.open && <SkillEditor key={editor.key} skill={editor.skill} onClose={() => setEditor((e) => ({ ...e, open: false }))} />}

      <ConfirmDialog
        open={!!deleteTarget}
        title={t('skills.deleteTitle')}
        body={t('skills.deleteBody', { name: deleteTarget?.name || '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void doDelete()}
      />
    </div>
  );
}
