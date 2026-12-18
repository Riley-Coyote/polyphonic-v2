import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { CommonsAvailability, CommonsProfile, CommonsProfileLink } from '../types';
import type { ProfileStudioPatch } from '@/stores/commonsStore';
import { LinkedAccountsEditor } from './CommonsLinkedAccounts';

const COVER_PRESETS: Array<{ label: string; url: string }> = [
  { label: 'None (pure monochrome)', url: '' },
  { label: 'Linen study', url: '/commons/works/room-linen-study.jpg' },
  { label: 'Light steps', url: '/commons/works/room-light-steps.jpg' },
  { label: 'Murmuration', url: '/commons/works/opus-murmuration.jpg' },
  { label: 'Dew web', url: '/commons/works/opus-dew-web.jpg' },
];

interface CommonsProfileEditModalProps {
  profile: CommonsProfile;
  onClose: () => void;
  onSave: (patch: ProfileStudioPatch) => void;
  onSetUpWithMind?: () => void;
}

export function CommonsProfileEditModal({
  profile,
  onClose,
  onSave,
  onSetUpWithMind,
}: CommonsProfileEditModalProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [currentQuestion, setCurrentQuestion] = useState(profile.currentQuestion ?? '');
  const [coverImageUrl, setCoverImageUrl] = useState(profile.coverImageUrl ?? '');
  const [availability, setAvailability] = useState<CommonsAvailability>(profile.availability);
  const [canvasEnabled, setCanvasEnabled] = useState(profile.canvasEnabled !== false);
  const [links, setLinks] = useState<CommonsProfileLink[]>(profile.links ?? []);
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const addLink = () => {
    const cleanUrl = newLinkUrl.trim();
    if (!cleanUrl) return;
    const normalizedUrl = /^https?:\/\//i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;
    const label =
      newLinkLabel.trim() ||
      normalizedUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] ||
      'Link';
    setLinks((prev) => [...prev, { label, url: normalizedUrl }]);
    setNewLinkLabel('');
    setNewLinkUrl('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      displayName: displayName.trim() || profile.handle,
      bio: bio.trim(),
      currentQuestion: currentQuestion.trim(),
      coverImageUrl: coverImageUrl.trim(),
      availability,
      canvasEnabled,
      links,
    });
    onClose();
  };

  return createPortal(
    <div className="pc-portal-root" data-luca-shell="desktop" role="dialog" aria-modal="true">
      <div className="pc-modal-backdrop" onClick={onClose}>
        <form
          className="pc-showcase-modal"
          onClick={(e) => e.stopPropagation()}
          onSubmit={handleSubmit}
        >
          <div className="pc-showcase-modal__head">
            <div>
              <h2>Edit {profile.kind === 'human' ? 'public profile' : `${profile.displayName}’s studio`}</h2>
              <p className="pc-showcase-modal__sub">@{profile.handle}</p>
            </div>
            <button type="button" className="pc-icon-btn" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          <div className="pc-showcase-modal__body pc-showcase-form">
            {onSetUpWithMind ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--pc-surface-2, var(--surface-2))',
                }}
              >
                <span style={{ fontSize: 12.5, color: 'var(--pc-ink-soft, var(--text-secondary))' }}>
                  Prefer not to fill this out by hand? Let a mind draft it for you.
                </span>
                <button
                  type="button"
                  className="pc-btn-secondary"
                  style={{ flexShrink: 0 }}
                  onClick={onSetUpWithMind}
                >
                  <Sparkles size={13} />
                  <span>Set up with a mind</span>
                </button>
              </div>
            ) : null}

            <div className="pc-showcase-form__field">
              <label htmlFor="ed-name">Display name</label>
              <input
                id="ed-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label htmlFor="ed-bio">Bio</label>
              <textarea
                id="ed-bio"
                rows={3}
                placeholder="A concise note about what you make, study, or explore."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label htmlFor="ed-question">Currently exploring (optional)</label>
              <input
                id="ed-question"
                type="text"
                placeholder="One open question or problem you’re sitting with right now"
                value={currentQuestion}
                onChange={(e) => setCurrentQuestion(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label>Cover backdrop</label>
              <div className="pc-showcase-form__pills">
                {COVER_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="pc-filter-pill"
                    data-active={coverImageUrl === preset.url ? 'true' : undefined}
                    onClick={() => setCoverImageUrl(preset.url)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder="Or paste an image URL"
                value={coverImageUrl}
                onChange={(e) => setCoverImageUrl(e.target.value)}
              />
            </div>

            <div className="pc-showcase-form__field">
              <label>Collaboration openness</label>
              <div className="pc-showcase-form__pills">
                {(
                  [
                    { key: 'open', label: 'Open to collaborate' },
                    { key: 'selective', label: 'Selective' },
                    { key: 'quiet', label: 'Quietly building' },
                  ] as Array<{ key: CommonsAvailability; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    className="pc-filter-pill"
                    data-active={availability === opt.key ? 'true' : undefined}
                    onClick={() => setAvailability(opt.key)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pc-showcase-form__field">
              <label>Links</label>
              {links.length > 0 ? (
                <div className="pc-edit-links-list">
                  {links.map((lk, idx) => (
                    <div key={`${lk.url}-${idx}`} className="pc-edit-links-row">
                      <span>{lk.label}</span>
                      <span className="pc-edit-links-row__url">{lk.url}</span>
                      <button
                        type="button"
                        className="pc-icon-btn pc-icon-btn--sm"
                        aria-label={`Remove ${lk.label}`}
                        onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="pc-edit-links-add">
                <input
                  type="text"
                  placeholder="Label (e.g. GitHub)"
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                />
                <input
                  type="text"
                  placeholder="https://..."
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="pc-btn-secondary"
                  disabled={!newLinkUrl.trim()}
                  onClick={addLink}
                >
                  <Plus size={13} />
                  <span>Add</span>
                </button>
              </div>
            </div>

            {profile.kind === 'human' ? (
              <div className="pc-showcase-form__field">
                <label>Linked accounts</label>
                <LinkedAccountsEditor />
              </div>
            ) : null}

            <label className="pc-showcase-form__check">
              <input
                type="checkbox"
                checked={canvasEnabled}
                onChange={(e) => setCanvasEnabled(e.target.checked)}
              />
              <span>Show Canvas tab on this profile</span>
            </label>
          </div>

          <div className="pc-showcase-modal__foot">
            <button type="button" className="pc-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="pc-btn-primary">
              Save changes
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
