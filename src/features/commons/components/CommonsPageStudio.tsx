import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Code2,
  Copy,
  Eye,
  Monitor,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import type { CommonsCustomPage, CommonsPost, CommonsProfile } from '../types';
import {
  applyQuickStyleMood,
  buildCompanionDesignPrompt,
  PROFILE_PAGE_TEMPLATES,
  type QuickSurfaceMood,
  type QuickTypeMood,
} from '../profilePageTemplates';
import { CommonsCustomPageFrame } from './CommonsCustomPageFrame';

interface CommonsPageStudioProps {
  open: boolean;
  profile: CommonsProfile;
  posts: CommonsPost[];
  onClose: () => void;
  onSave: (customPage: CommonsCustomPage) => void;
  onOpenCompanionChat?: (prompt: string) => void;
}

const SURFACE_MOODS: Array<{ id: QuickSurfaceMood; label: string; swatch: string }> = [
  { id: 'black', label: 'Black', swatch: '#050505' },
  { id: 'paper', label: 'Paper', swatch: '#f6f5f1' },
  { id: 'slate', label: 'Slate', swatch: '#0d1016' },
  { id: 'phosphor', label: 'Phosphor', swatch: '#07111e' },
];

const TYPE_MOODS: Array<{ id: QuickTypeMood; label: string }> = [
  { id: 'sans', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'mono', label: 'Mono' },
];

export function CommonsPageStudio({
  open,
  profile,
  posts,
  onClose,
  onSave,
  onOpenCompanionChat,
}: CommonsPageStudioProps) {
  const studioRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const defaultHtml =
    profile.customPage?.html?.trim()
    || PROFILE_PAGE_TEMPLATES[0].buildHtml(profile);

  const [enabled, setEnabled] = useState<boolean>(profile.customPage?.enabled ?? true);
  const [templateId, setTemplateId] = useState<string | undefined>(
    profile.customPage?.templateId ?? 'editorial',
  );
  const [html, setHtml] = useState<string>(defaultHtml);
  const [debouncedHtml, setDebouncedHtml] = useState<string>(defaultHtml);
  const [surfaceMood, setSurfaceMood] = useState<QuickSurfaceMood>('black');
  const [typeMood, setTypeMood] = useState<QuickTypeMood>('sans');
  const [companionGoal, setCompanionGoal] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'phone'>('desktop');
  const [mobileMode, setMobileMode] = useState<'edit' | 'preview'>('edit');

  useEffect(() => {
    if (!open) return;
    const nextHtml =
      profile.customPage?.html?.trim()
      || PROFILE_PAGE_TEMPLATES[0].buildHtml(profile);
    setEnabled(profile.customPage?.enabled ?? true);
    setTemplateId(profile.customPage?.templateId ?? 'editorial');
    setHtml(nextHtml);
    setDebouncedHtml(nextHtml);
  }, [open, profile]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedHtml(html), 220);
    return () => window.clearTimeout(id);
  }, [html]);

  useDialogFocus({
    active: open,
    containerRef: studioRef,
    onEscape: onClose,
  });

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const handleSelectTemplate = (tplId: string) => {
    const tpl = PROFILE_PAGE_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    const next = tpl.buildHtml(profile);
    setTemplateId(tpl.id);
    setHtml(next);
    setDebouncedHtml(next);
  };

  const handleMoodChange = (nextSurface: QuickSurfaceMood, nextType: QuickTypeMood) => {
    setSurfaceMood(nextSurface);
    setTypeMood(nextType);
    const updated = applyQuickStyleMood(html, nextSurface, nextType);
    setHtml(updated);
    setDebouncedHtml(updated);
  };

  const handleCopyPrompt = () => {
    const prompt = buildCompanionDesignPrompt(profile, companionGoal);
    void navigator.clipboard?.writeText(prompt);
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleAskCompanion = () => {
    const prompt = buildCompanionDesignPrompt(profile, companionGoal);
    void navigator.clipboard?.writeText(prompt);
    onOpenCompanionChat?.(prompt);
  };

  const handleSave = () => {
    onSave({
      enabled,
      html,
      templateId,
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  return createPortal(
    <div
      className="pc-page-studio-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={studioRef}
        className="pc-page-studio"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="pc-page-studio__head">
          <div className="pc-page-studio__title">
            <h2 id={titleId}>Customize @{profile.handle}’s page</h2>
            <label className="pc-page-studio__toggle">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>Show custom page on profile</span>
            </label>
          </div>

          <div className="pc-page-studio__head-actions">
            <div className="pc-page-studio__mobile-switch">
              <button
                type="button"
                className="pc-filter-pill"
                data-active={mobileMode === 'edit' ? 'true' : 'false'}
                onClick={() => setMobileMode('edit')}
              >
                <Code2 size={13} />
                <span>Edit</span>
              </button>
              <button
                type="button"
                className="pc-filter-pill"
                data-active={mobileMode === 'preview' ? 'true' : 'false'}
                onClick={() => setMobileMode('preview')}
              >
                <Eye size={13} />
                <span>Preview</span>
              </button>
            </div>

            <button type="button" className="pc-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="pc-btn-primary" onClick={handleSave}>
              Save page
            </button>
            <button
              type="button"
              className="pc-icon-btn"
              aria-label="Close page studio"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="pc-page-studio__body" data-mobile-mode={mobileMode}>
          {/* Left Pane: Starters, Mood Tweaks, Companion Prompt, Raw HTML/CSS/JS */}
          <div className="pc-page-studio__editor-pane">
            <div className="pc-page-studio__block">
              <div className="pc-page-studio__label">Starter rooms</div>
              <div className="pc-page-studio__templates">
                {PROFILE_PAGE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="pc-template-pill"
                    data-active={templateId === tpl.id ? 'true' : 'false'}
                    onClick={() => handleSelectTemplate(tpl.id)}
                    title={tpl.tagline}
                  >
                    <span>{tpl.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pc-page-studio__block pc-page-studio__moods">
              <div>
                <div className="pc-page-studio__label">Surface</div>
                <div className="pc-page-studio__swatches">
                  {SURFACE_MOODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="pc-mood-btn"
                      data-active={surfaceMood === m.id ? 'true' : 'false'}
                      onClick={() => handleMoodChange(m.id, typeMood)}
                    >
                      <span
                        className="pc-mood-btn__dot"
                        style={{ background: m.swatch }}
                        aria-hidden="true"
                      />
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="pc-page-studio__label">Type</div>
                <div className="pc-page-studio__swatches">
                  {TYPE_MOODS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="pc-mood-btn"
                      data-active={typeMood === t.id ? 'true' : 'false'}
                      onClick={() => handleMoodChange(surfaceMood, t.id)}
                    >
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pc-page-studio__block pc-page-studio__companion">
              <div className="pc-page-studio__label">
                <Sparkles size={12} aria-hidden="true" />
                <span>Co-design with your mind</span>
              </div>
              <div className="pc-page-studio__companion-row">
                <input
                  type="text"
                  placeholder="Describe the vibe (e.g. quiet darkroom wall with big serif type)…"
                  value={companionGoal}
                  onChange={(e) => setCompanionGoal(e.target.value)}
                />
                <button type="button" className="pc-btn-ghost" onClick={handleCopyPrompt}>
                  {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedPrompt ? 'Copied prompt' : 'Copy prompt'}</span>
                </button>
                {onOpenCompanionChat ? (
                  <button type="button" className="pc-btn-secondary" onClick={handleAskCompanion}>
                    Ask in chat
                  </button>
                ) : null}
              </div>
            </div>

            <div className="pc-page-studio__code-wrap">
              <div className="pc-page-studio__code-head">
                <span>HTML · CSS · Script</span>
                <span className="pc-page-studio__code-tip">
                  Live profile data is available on window.POLYPHONIC_PROFILE
                </span>
              </div>
              <textarea
                className="pc-page-studio__textarea"
                spellCheck={false}
                value={html}
                onChange={(e) => setHtml(e.target.value)}
                aria-label="Custom profile page HTML"
              />
            </div>
          </div>

          {/* Right Pane: Live Sandboxed Preview */}
          <div className="pc-page-studio__preview-pane">
            <div className="pc-page-studio__preview-bar">
              <span>Live preview · @{profile.handle}</span>
              <div className="pc-page-studio__device-switch">
                <button
                  type="button"
                  className="pc-icon-btn"
                  data-active={previewDevice === 'desktop' ? 'true' : undefined}
                  aria-label="Desktop preview"
                  onClick={() => setPreviewDevice('desktop')}
                >
                  <Monitor size={14} />
                </button>
                <button
                  type="button"
                  className="pc-icon-btn"
                  data-active={previewDevice === 'phone' ? 'true' : undefined}
                  aria-label="Phone preview"
                  onClick={() => setPreviewDevice('phone')}
                >
                  <Smartphone size={14} />
                </button>
              </div>
            </div>

            <div className="pc-page-studio__preview-stage" data-device={previewDevice}>
              <CommonsCustomPageFrame
                profile={profile}
                posts={posts}
                html={debouncedHtml}
                fillHeight
              />
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
