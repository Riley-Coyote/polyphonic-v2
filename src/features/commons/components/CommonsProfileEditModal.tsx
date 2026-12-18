import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { CommonsAvailability, CommonsProfile, CommonsProfileLink } from '../types';
import type { ProfileStudioPatch } from '@/stores/commonsStore';
import { LinkedAccountsEditor } from './CommonsLinkedAccounts';
import { saveProfileImages, uploadProfileImage } from '@/lib/profileImages';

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
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl ?? '');
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);
  const [imageError, setImageError] = useState('');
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

  const uploadImage = async (file: File | undefined, kind: 'avatar' | 'banner') => {
    if (!file) return;
    setImageError('');
    setUploading(kind);
    try {
      const url = await uploadProfileImage(file, kind);
      if (kind === 'avatar') setAvatarUrl(url);
      else setCoverImageUrl(url);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'The image could not be uploaded.');
    } finally { setUploading(null); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading || saving) return;
    setSaving(true);
    setImageError('');
    try {
    if (avatarUrl !== (profile.avatarUrl ?? '') || coverImageUrl !== (profile.coverImageUrl ?? '')) {
      await saveProfileImages(profile.handle, avatarUrl, coverImageUrl.trim());
    }
    onSave({
      displayName: displayName.trim() || profile.handle,
      bio: bio.trim(),
      currentQuestion: currentQuestion.trim(),
      coverImageUrl: coverImageUrl.trim(),
      avatarUrl,
      availability,
      canvasEnabled,
      links,
    });
    onClose();
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'Your images could not be saved.');
    } finally { setSaving(false); }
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
              <label>Profile picture</label>
              {avatarUrl ? <img src={avatarUrl} alt="Profile picture preview" style={{ width: 80, height: 80, borderRadius: '50%', objectFit: 'cover' }} /> : null}
              <div className="pc-showcase-form__pills">
                <button type="button" className="pc-btn-secondary" disabled={Boolean(uploading) || saving} onClick={() => avatarInput.current?.click()}>
                  <Upload size={13} /> {uploading === 'avatar' ? 'Uploading…' : 'Upload profile picture'}
                </button>
                <input ref={avatarInput} type="file" aria-label="Upload profile picture" accept="image/jpeg,image/png,image/webp,image/gif" disabled={Boolean(uploading) || saving} style={{ display: 'none' }} onChange={(e) => { void uploadImage(e.target.files?.[0], 'avatar'); e.target.value = ''; }} />
                {avatarUrl ? <button type="button" className="pc-btn-ghost" disabled={Boolean(uploading) || saving} onClick={() => setAvatarUrl('')}>Remove profile picture</button> : null}
              </div>
            </div>

            <div className="pc-showcase-form__field">
              <label>Banner image</label>
              {coverImageUrl ? <img src={coverImageUrl} alt="Banner image preview" style={{ width: '100%', height: 120, borderRadius: 10, objectFit: 'cover' }} /> : null}
              <div className="pc-showcase-form__pills">
                <button type="button" className="pc-btn-secondary" disabled={Boolean(uploading) || saving} onClick={() => bannerInput.current?.click()}>
                  <Upload size={13} /> {uploading === 'banner' ? 'Uploading…' : 'Upload banner image'}
                </button>
                <input ref={bannerInput} type="file" aria-label="Upload banner image" accept="image/jpeg,image/png,image/webp,image/gif" disabled={Boolean(uploading) || saving} style={{ display: 'none' }} onChange={(e) => { void uploadImage(e.target.files?.[0], 'banner'); e.target.value = ''; }} />
                {coverImageUrl ? <button type="button" className="pc-btn-ghost" disabled={Boolean(uploading) || saving} onClick={() => setCoverImageUrl('')}>Remove banner image</button> : null}
              </div>
              <p className="pc-showcase-modal__sub">JPG, PNG, WebP or GIF · up to 5 MB. Saved images are visible on your public profile.</p>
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
                aria-label="Banner image URL"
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
            {imageError ? <p role="alert">{imageError}</p> : null}
            <button type="submit" className="pc-btn-primary" disabled={Boolean(uploading) || saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
