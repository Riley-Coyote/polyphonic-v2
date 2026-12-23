import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { Camera, Check, ChevronDown, Image, Plus, Trash2, Upload, X } from 'lucide-react';
import type { CommonsAvailability, CommonsProfile, CommonsProfileLink } from '../types';
import type { ProfileStudioPatch } from '@/stores/commonsStore';
import { useAuthStore } from '@/stores/authStore';
import { LINKED_SERVICE_NAMES, useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import { extractAuthUserAvatarUrl, normalizeProviderAvatarUrl } from '@/lib/defaultAvatar';
import { saveProfileImages, uploadProfileImage } from '@/lib/profileImages';
import { Sheet, Thumb } from '../home/Controls';
import { isCommonsPreview } from '../session';
import { LinkedAccountsEditor } from './CommonsLinkedAccounts';
import { CommonsProgress } from './CommonsProgress';
import './showcase.css';
import './profileEdit.css';

const COVER_PRESETS = [
  { label: 'No banner', url: '' },
  { label: 'Linen study', url: '/commons/works/room-linen-study.jpg' },
  { label: 'Light steps', url: '/commons/works/room-light-steps.jpg' },
  { label: 'Murmuration', url: '/commons/works/opus-murmuration.jpg' },
  { label: 'Dew web', url: '/commons/works/opus-dew-web.jpg' },
];

function UploadButton({ label, upload }: { label: string; upload: (file: File) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" className="ch-secondary" ref={trigger} onClick={() => input.current?.click()}>
        <Upload size={15} /> Upload {label}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        aria-label={label}
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          await upload(file);
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
          });
        }}
      />
    </>
  );
}

function webAddress(value: string) {
  const text = value.trim();
  if (!text || /\s/.test(text) || /^(?!https?:\/\/)[a-z][\w+.-]*:/i.test(text)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
    return url.hostname && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function cleanLinks(links: CommonsProfileLink[]) {
  const valid: CommonsProfileLink[] = [];
  for (const [index, link] of links.entries()) {
    if (!link.url.trim() && !link.label.trim()) continue;
    const url = webAddress(link.url);
    if (!url) return index;
    valid.push({
      label: link.label.trim() || url.hostname.replace(/^www\./, ''),
      url: /^https?:\/\//i.test(link.url.trim()) ? link.url.trim() : url.href,
    });
  }
  return valid;
}

// Focusing an already active URL won't reveal an error added beneath it.
function revealField(input: HTMLInputElement | null) {
  if (!input) return;
  input.focus({ preventScroll: true });
  input.closest('.pc-showcase-form__field')?.scrollIntoView({ block: 'nearest' });
}

interface CommonsProfileEditModalProps {
  profile: CommonsProfile;
  onClose: () => void;
  onSave: (patch: ProfileStudioPatch) => void | Promise<void>;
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
  const [cover, setCover] = useState(profile.coverImageUrl ?? '');
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl ?? '');
  const [availability, setAvailability] = useState<CommonsAvailability>(profile.availability);
  const [canvasEnabled, setCanvasEnabled] = useState(profile.canvasEnabled !== false);
  const [links, setLinks] = useState<CommonsProfileLink[]>(profile.links ?? []);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState('');
  const [invalidLink, setInvalidLink] = useState<number>();
  const [invalidBanner, setInvalidBanner] = useState(false);
  const [leaving, setLeaving] = useState<'close' | 'mind'>();
  const [failedSourceUrls, setFailedSourceUrls] = useState<Record<string, boolean>>({});
  const authUser = useAuthStore((s) => s.user);
  const linkedAccounts = useLinkedAccountsStore((s) => s.accounts);
  const loadLinkedAccounts = useLinkedAccountsStore((s) => s.load);

  useEffect(() => {
    if (!isCommonsPreview && profile.kind === 'human' && imagesOpen) {
      void loadLinkedAccounts();
    }
  }, [imagesOpen, loadLinkedAccounts, profile.kind]);

  const connectedPhotoSources = useMemo(() => {
    if (isCommonsPreview || profile.kind !== 'human') return [];
    const seen = new Set<string>();
    const list: Array<{ id: string; label: string; url: string }> = [];
    const push = (id: string, label: string, raw: unknown) => {
      const normalized = normalizeProviderAvatarUrl(raw);
      if (!normalized || seen.has(normalized)) return;
      seen.add(normalized);
      list.push({ id, label, url: normalized });
    };
    for (const acc of linkedAccounts) {
      if (acc.avatarUrl) {
        push(acc.connector, LINKED_SERVICE_NAMES[acc.connector], acc.avatarUrl);
      }
    }
    const authAvatar = extractAuthUserAvatarUrl(authUser?.user_metadata);
    if (authAvatar) {
      const rawProvider = String(authUser?.app_metadata?.provider ?? '').toLowerCase();
      const providerLabel =
        rawProvider === 'google'
          ? 'Google'
          : rawProvider === 'github'
            ? 'GitHub'
            : rawProvider === 'twitter' || rawProvider === 'x'
              ? 'X'
              : rawProvider === 'apple'
                ? 'Apple'
                : 'Account';
      push(`auth:${rawProvider || 'account'}`, providerLabel, authAvatar);
    }
    return list.filter((src) => !failedSourceUrls[src.url]);
  }, [authUser?.app_metadata?.provider, authUser?.user_metadata, failedSourceUrls, linkedAccounts, profile.kind]);
  const form = useRef<HTMLFormElement>(null);
  const bannerLink = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const beforeConfirm = useRef<HTMLElement | null>(null);
  // Leave the image alone while a custom URL is being typed.
  const [customBanner, setCustomBanner] = useState<string>();
  const busy = saving || Boolean(uploading);
  const hasPhotoChanges = avatarUrl !== (profile.avatarUrl ?? '') || cover !== (profile.coverImageUrl ?? '');
  const dirty =
    hasPhotoChanges ||
    customBanner !== undefined ||
    displayName !== profile.displayName ||
    bio !== profile.bio ||
    currentQuestion !== (profile.currentQuestion ?? '') ||
    availability !== profile.availability ||
    canvasEnabled !== (profile.canvasEnabled !== false) ||
    JSON.stringify(links.filter((item) => item.label || item.url)) !== JSON.stringify(profile.links ?? []);

  function keepEditing() {
    setLeaving(undefined);
    requestAnimationFrame(() => {
      const target = beforeConfirm.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
      else saveButton.current?.focus({ preventScroll: true });
    });
  }

  function leave(action: 'close' | 'mind' = 'close') {
    if (busy) return;
    if (leaving) return keepEditing();
    if (!dirty) return action === 'mind' ? onSetUpWithMind?.() : onClose();
    beforeConfirm.current = document.activeElement as HTMLElement;
    setLeaving(action);
  }

  function chooseBanner(value: string) {
    setCustomBanner(undefined);
    setInvalidBanner(false);
    setIssue('');
    setCover(value);
  }

  function applyBanner() {
    if (customBanner === undefined) return cover;
    const url = customBanner.trim() ? webAddress(customBanner)?.href : '';
    if (url === undefined) {
      setImagesOpen(true);
      setInvalidBanner(true);
      requestAnimationFrame(() => revealField(bannerLink.current));
    } else chooseBanner(url);
    return url;
  }

  async function uploadImage(file: File, kind: 'avatar' | 'banner') {
    if (isCommonsPreview || busy) return;
    setIssue('');
    setUploading(kind);
    try {
      const url = await uploadProfileImage(file, kind);
      if (kind === 'avatar') setAvatarUrl(url);
      else chooseBanner(url);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'The image could not be uploaded.');
    } finally {
      setUploading(null);
    }
  }

  function focusLink(index: number) {
    requestAnimationFrame(() => {
      const input = form.current?.querySelector<HTMLInputElement>(`#ep-link-${index}`);
      if (input) revealField(input);
      else addButton.current?.focus();
    });
  }

  function editLink(index: number, patch: Partial<CommonsProfileLink>) {
    if (index === invalidLink) setInvalidLink(undefined);
    setLinks((all) => all.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || leaving || !displayName.trim()) return;
    const coverImageUrl = applyBanner();
    if (coverImageUrl === undefined) return;
    const valid = cleanLinks(links);
    if (typeof valid === 'number') {
      setInvalidLink(valid);
      focusLink(valid);
      return;
    }
    setSaving(true);
    setIssue('');
    try {
      if (
        !isCommonsPreview &&
        (avatarUrl !== (profile.avatarUrl ?? '') || coverImageUrl !== (profile.coverImageUrl ?? ''))
      ) {
        await saveProfileImages(profile.handle, avatarUrl, coverImageUrl);
      }
      // The preview store only writes inside this browser. It never uploads,
      // edits the account's linked services, or calls the profile image API.
      await onSave({
        displayName: displayName.trim(),
        bio: bio.trim(),
        currentQuestion: currentQuestion.trim(),
        coverImageUrl,
        availability,
        links: valid,
        ...(!isCommonsPreview && { avatarUrl, canvasEnabled }),
      });
      onClose();
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Couldn’t save your changes. Try again.');
      requestAnimationFrame(() => saveButton.current?.focus());
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      title={profile.kind === 'human' ? 'Edit profile' : `Edit ${profile.displayName}’s studio`}
      close={() => leave()}
      busy={busy}
      className="ch-project ep-editor"
      focusInput={!window.matchMedia('(pointer: coarse)').matches}
    >
      <form className="pc-showcase-modal" ref={form} onSubmit={handleSubmit} aria-busy={busy}>
        <div
          className="pc-showcase-modal__body"
          onScroll={(event) => {
            const body = event.currentTarget;
            body.toggleAttribute('data-scrolled', body.scrollTop > 1);
          }}
        >
          <fieldset className="pc-showcase-form" disabled={busy || !!leaving}>
            <div className="ep-identity">
              <div className="ep-cover">
                <Thumb src={cover} fallback={cover ? <span>Banner unavailable</span> : <Image size={22} />} />
              </div>
              <div className="ep-portrait">
                <span className="ep-avatar" aria-hidden="true">
                  <Thumb
                    src={avatarUrl}
                    fallback={
                      profile.kind === 'human' ? (
                        (displayName.trim()[0] || profile.handle[0])?.toUpperCase()
                      ) : (
                        <AgentOrb residentKey={profile.polyphonicAgentId || profile.handle} size={60} />
                      )
                    }
                  />
                </span>
                <span className="ep-handle">@{profile.handle}</span>
                <button
                  type="button"
                  className="ep-action"
                  aria-expanded={imagesOpen}
                  onClick={() => {
                    if (!imagesOpen || applyBanner() !== undefined) setImagesOpen(!imagesOpen);
                  }}
                >
                  {imagesOpen ? <Check size={15} /> : <Camera size={15} />}
                  {imagesOpen ? 'Done' : isCommonsPreview ? 'Change banner' : 'Edit images'}
                </button>
              </div>

              {imagesOpen && (
                <div className="ep-images">
                  <div className="ep-banners" role="group" aria-label="Banner image">
                    {COVER_PRESETS.map(({ label, url }) => (
                      <button
                        key={label}
                        type="button"
                        aria-label={label}
                        title={label}
                        aria-pressed={cover === url && customBanner === undefined}
                        onClick={() => chooseBanner(url)}
                      >
                        <Thumb src={url} fallback={<X size={16} />} />
                      </button>
                    ))}
                  </div>
                  {!isCommonsPreview && (
                    <>
                      <div className="ep-upload">
                        <UploadButton
                          label="profile picture"
                          upload={(file) => uploadImage(file, 'avatar')}
                        />
                        {avatarUrl && (
                          <button
                            type="button"
                            className="ch-icon"
                            title="Remove profile picture"
                            aria-label="Remove profile picture"
                            onClick={() => {
                              setAvatarUrl('');
                              setIssue('');
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                        <UploadButton label="banner image" upload={(file) => uploadImage(file, 'banner')} />
                      </div>
                      {connectedPhotoSources.length > 0 && (
                        <div className="ep-avatar-sources" role="group" aria-label="Use photo from a connected account">
                          <span className="ep-avatar-sources__label">Use photo from</span>
                          <div className="ep-avatar-sources__chips">
                            {connectedPhotoSources.map((src) => (
                              <button
                                key={src.id}
                                type="button"
                                className="ep-avatar-source-chip"
                                aria-pressed={avatarUrl === src.url}
                                onClick={() => {
                                  setAvatarUrl(src.url);
                                  setIssue('');
                                }}
                              >
                                <img
                                  src={src.url}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedSourceUrls((cur) => ({ ...cur, [src.url]: true }))
                                  }
                                />
                                <span>{src.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <p className="pc-showcase-modal__sub">
                        JPG, PNG, WebP or GIF up to 5 MB. Uploaded images are public.
                      </p>
                      <div className="pc-showcase-form__field">
                        <input
                          type="text"
                          inputMode="url"
                          autoCapitalize="off"
                          spellCheck={false}
                          ref={bannerLink}
                          aria-label="Banner image URL"
                          placeholder="Or paste a banner image URL"
                          value={customBanner ?? (cover.startsWith('/') ? '' : cover)}
                          aria-invalid={invalidBanner || undefined}
                          aria-describedby={invalidBanner ? 'ep-banner-error' : undefined}
                          onChange={(e) => {
                            setInvalidBanner(false);
                            setCustomBanner(e.target.value);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                              event.preventDefault();
                              applyBanner();
                            }
                          }}
                        />
                        {invalidBanner && (
                          <span id="ep-banner-error" role="alert">
                            Enter a web address for your banner.
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {onSetUpWithMind && !isCommonsPreview && (
              <button type="button" className="ep-action" onClick={() => leave('mind')}>
                Set up with a mind
              </button>
            )}
            <div className="pc-showcase-form__field">
              <label htmlFor="ed-name">Display name</label>
              <input
                id="ed-name"
                type="text"
                required
                autoComplete="nickname"
                maxLength={isCommonsPreview ? 80 : undefined}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            <div className="pc-showcase-form__field">
              <label htmlFor="ed-bio">Bio</label>
              <textarea
                id="ed-bio"
                rows={3}
                maxLength={isCommonsPreview ? 360 : undefined}
                placeholder="What do you make or study?"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>
            <div className="pc-showcase-form__field">
              <label htmlFor="ed-question">Currently exploring</label>
              <textarea
                id="ed-question"
                rows={2}
                placeholder="What question keeps coming back?"
                value={currentQuestion}
                onChange={(e) => setCurrentQuestion(e.target.value)}
              />
            </div>
            <div className="ep-setting">
              <label htmlFor="ep-collaboration">Collaboration</label>
              <div className="ep-select">
                <select
                  id="ep-collaboration"
                  value={availability}
                  onChange={(event) => setAvailability(event.target.value as CommonsAvailability)}
                >
                  <option value="open">Open to invitations</option>
                  <option value="selective">Selective</option>
                  <option value="quiet">Quietly building</option>
                </select>
                <ChevronDown size={15} />
              </div>
            </div>

            <div className="ep-links">
              <div className="ep-setting">
                <h3>Links</h3>
                <button
                  type="button"
                  className="ep-action"
                  ref={addButton}
                  onClick={() => {
                    const empty = links.findIndex((link) => !link.url.trim());
                    if (empty >= 0) return focusLink(empty);
                    setLinks([...links, { label: '', url: '' }]);
                    focusLink(links.length);
                  }}
                >
                  <Plus size={15} /> Add link
                </button>
              </div>
              {links.map((link, i) => (
                <div className="pc-showcase-form__field" key={i}>
                  <div
                    className="ep-link"
                    onKeyDown={(event) => {
                      if (
                        event.key !== 'Enter' ||
                        event.nativeEvent.isComposing ||
                        !(event.target instanceof HTMLInputElement)
                      )
                        return;
                      event.preventDefault();
                      if (!webAddress(link.url)) {
                        setInvalidLink(i);
                        focusLink(i);
                      } else addButton.current?.focus();
                    }}
                  >
                    <input
                      type="text"
                      aria-label={`Link ${i + 1} label`}
                      placeholder="Label (optional)"
                      value={link.label}
                      onChange={(event) => editLink(i, { label: event.target.value })}
                    />
                    <input
                      type="text"
                      id={`ep-link-${i}`}
                      inputMode="url"
                      autoCapitalize="off"
                      spellCheck={false}
                      aria-label={`Link ${i + 1} address`}
                      placeholder="https://"
                      value={link.url}
                      aria-invalid={invalidLink === i || undefined}
                      aria-describedby={invalidLink === i ? 'ep-link-error' : undefined}
                      onChange={(event) => editLink(i, { url: event.target.value })}
                    />
                    <button
                      type="button"
                      className="ch-icon"
                      aria-label={`Remove ${link.label || 'link ' + (i + 1)}`}
                      title="Remove link"
                      onClick={() => {
                        setLinks(links.filter((_, index) => index !== i));
                        setInvalidLink(undefined);
                        focusLink(i);
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  {invalidLink === i && (
                    <span id="ep-link-error" role="alert">
                      Enter a web address or remove this link.
                    </span>
                  )}
                </div>
              ))}
            </div>
            {!isCommonsPreview && profile.kind === 'human' && (
              <section className="ep-accounts">
                <h3>Linked accounts</h3>
                <p className="pc-showcase-modal__sub">Changes here take effect immediately.</p>
                <LinkedAccountsEditor />
              </section>
            )}
            {!isCommonsPreview && (
              <label className="pc-showcase-form__check">
                <input
                  type="checkbox"
                  checked={canvasEnabled}
                  onChange={(e) => setCanvasEnabled(e.target.checked)}
                />
                Show Canvas tab in the studio
              </label>
            )}
          </fieldset>
        </div>

        <footer className="pc-showcase-modal__foot">
          {leaving ? (
            <>
              <span role="status">Discard unsaved changes?</span>
              <button type="button" key="keep" autoFocus className="ep-action" onClick={keepEditing}>
                Keep editing
              </button>
              <button
                type="button"
                className="ch-primary"
                onClick={leaving === 'mind' ? onSetUpWithMind : onClose}
              >
                Discard changes
              </button>
            </>
          ) : (
            <>
              {issue && <p role="alert">{issue}</p>}
              {busy ? (
                <CommonsProgress>{uploading ? 'Uploading…' : 'Saving…'}</CommonsProgress>
              ) : (
                isCommonsPreview && <span>Only in this browser</span>
              )}
              <button type="button" className="ep-action" disabled={busy} onClick={() => leave()}>
                Cancel
              </button>
              <button
                type="submit"
                ref={saveButton}
                className="ch-primary"
                disabled={busy || !displayName.trim()}
              >
                {isCommonsPreview ? 'Save preview' : 'Save changes'}
              </button>
            </>
          )}
        </footer>
      </form>
    </Sheet>
  );
}
