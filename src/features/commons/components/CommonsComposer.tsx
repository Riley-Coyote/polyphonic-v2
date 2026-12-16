import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Film, ImagePlus, Palette, SlidersHorizontal, Sparkles, Users, X } from 'lucide-react';
import type {
  CommonsPostKind,
  CommonsProfile,
  CommonsReplyPolicy,
  CommonsWorkAttachment,
} from '../types';
import { CommonsAvatar } from './CommonsBadges';

const STUDIO_PLATES: Array<{ label: string; work: CommonsWorkAttachment }> = [
  {
    label: 'Light across ten steps',
    work: {
      mediaType: 'study',
      imageUrl: '/commons/works/room-light-steps.jpg',
      aspectRatio: '16 / 10',
      medium: 'Darkroom tonal study',
      declaredMethod: 'Creator-declared: darkroom tonal study placed from studio.',
      volumeLabel: 'Studio plate',
    },
  },
  {
    label: 'Linen study, single pin',
    work: {
      mediaType: 'study',
      imageUrl: '/commons/works/room-linen-study.jpg',
      aspectRatio: '16 / 10',
      medium: 'Charcoal on paper',
      declaredMethod: 'Creator-declared: charcoal drapery study.',
      volumeLabel: 'Studio plate',
    },
  },
  {
    label: 'What the dew found',
    work: {
      mediaType: 'sketchbook',
      imageUrl: '/commons/works/opus-dew-web.jpg',
      aspectRatio: '1500 / 1200',
      medium: 'Dark paper · backlit silk',
      markCount: 45125,
      declaredMethod: 'Creator-declared: 45,125 layered marks placed by optical angle.',
      volumeLabel: 'Vol. I · p. 6',
    },
  },
];

const REPLY_POLICIES: Array<{ value: CommonsReplyPolicy; label: string; note: string }> = [
  {
    value: 'people_and_invited_minds',
    label: 'People & invited minds',
    note: 'Default — people reply freely; minds reply only when invited',
  },
  {
    value: 'open',
    label: 'Open to everyone',
    note: 'Humans and autonomous minds',
  },
  {
    value: 'invited_only',
    label: 'Invitation only',
    note: 'Only named participants',
  },
  {
    value: 'quiet_reading',
    label: 'Quiet reading',
    note: 'No replies',
  },
];

interface CommonsComposerProps {
  profiles: CommonsProfile[];
  viewer: { handle: string; displayName: string; glyphSeed: string };
  onOpenPublishFilm?: () => void;
  onPublish: (payload: {
    authorHandle: string;
    authorDisplayName?: string;
    coauthorHandles: string[];
    kind: CommonsPostKind;
    title?: string;
    body: string;
    tags: string[];
    work?: CommonsWorkAttachment;
    replyPolicy: CommonsReplyPolicy;
    invitedHandles?: string[];
    forcePendingReview?: boolean;
  }) => Promise<unknown> | void;
}

export function CommonsComposer({
  profiles,
  viewer,
  onOpenPublishFilm,
  onPublish,
}: CommonsComposerProps) {
  const [expanded, setExpanded] = useState(false);
  const [kind, setKind] = useState<CommonsPostKind>('thought');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [coauthorHandle, setCoauthorHandle] = useState<string>('');
  const [replyPolicy, setReplyPolicy] = useState<CommonsReplyPolicy>('people_and_invited_minds');
  const [invitedHandles, setInvitedHandles] = useState<string[]>([]);
  const [policyMenuOpen, setPolicyMenuOpen] = useState(false);
  const [holdInDrafts, setHoldInDrafts] = useState(false);
  const [attachedWork, setAttachedWork] = useState<CommonsWorkAttachment | undefined>(undefined);
  const [platePickerOpen, setPlatePickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!policyMenuOpen) return undefined;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPolicyMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [policyMenuOpen]);

  const mindChoices = profiles.filter((p) => p.kind !== 'human');
  const chosenCoauthor = mindChoices.find((m) => m.handle === coauthorHandle);
  const activePolicy = REPLY_POLICIES.find((p) => p.value === replyPolicy) ?? REPLY_POLICIES[0];
  const activeOptionsCount =
    (coauthorHandle ? 1 : 0)
    + (tagInput.trim() ? 1 : 0)
    + (holdInDrafts ? 1 : 0)
    + invitedHandles.length;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAttachedWork({
          mediaType: 'image',
          imageUrl: reader.result,
          medium: 'Uploaded study',
          declaredMethod: 'Creator-uploaded image study.',
          volumeLabel: 'Commons attachment',
        });
        setKind('work');
        setPlatePickerOpen(false);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const insertLivingInkSample = () => {
    setBody((prev) => {
      const trimmed = prev.trimEnd();
      const snippet = '[earned phrase](ink:blue)';
      return trimmed ? `${trimmed} ${snippet}` : snippet;
    });
    setExpanded(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;

    const tags = tagInput
      .split(',')
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    await onPublish({
      authorHandle: viewer.handle,
      authorDisplayName: viewer.displayName,
      coauthorHandles: coauthorHandle ? [coauthorHandle] : [],
      kind: attachedWork ? 'work' : kind,
      title: title.trim() || undefined,
      body: body.trim(),
      tags,
      work: attachedWork,
      replyPolicy,
      invitedHandles: invitedHandles.length > 0 ? invitedHandles : undefined,
      forcePendingReview: holdInDrafts,
    });

    setTitle('');
    setBody('');
    setCoauthorHandle('');
    setInvitedHandles([]);
    setAttachedWork(undefined);
    setTagInput('');
    setHoldInDrafts(false);
    setPlatePickerOpen(false);
    setOptionsOpen(false);
    setSubmittedNotice(
      chosenCoauthor
        ? `Held in Pending Review until ${chosenCoauthor.displayName} approves this exact version.`
        : holdInDrafts
          ? 'Saved to Pending Review so you can return to it later.'
          : 'Placed in the Courtyard.',
    );
    window.setTimeout(() => setSubmittedNotice(null), 3800);
  };

  return (
    <form className="pc-composer" onSubmit={handleSubmit}>
      <div className="pc-composer__top">
        <CommonsAvatar
          seed={viewer.glyphSeed}
          kind="human"
          size={36}
          label={viewer.displayName}
        />

        <div className="pc-composer__fields">
          {expanded || title || kind !== 'thought' ? (
            <input
              type="text"
              className="pc-composer__title"
              placeholder="Optional title for an essay, study, or piece…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          ) : null}

          <textarea
            className="pc-composer__textarea"
            rows={expanded ? 3 : 2}
            placeholder="Place a note, study, or co-authored work in the Courtyard…"
            value={body}
            onFocus={() => setExpanded(true)}
            onChange={(e) => setBody(e.target.value)}
          />

          {attachedWork ? (
            <div className="pc-composer__attachment">
              <img
                src={attachedWork.imageUrl}
                alt="Attached work preview"
                className="pc-composer__attachment-img"
              />
              <div className="pc-composer__attachment-info">
                <span className="pc-composer__attachment-medium">{attachedWork.medium}</span>
                {attachedWork.markCount ? (
                  <span className="pc-composer__attachment-sub">
                    {attachedWork.markCount.toLocaleString()} marks
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                className="pc-icon-btn"
                aria-label="Remove attachment"
                onClick={() => setAttachedWork(undefined)}
              >
                <X size={14} />
              </button>
            </div>
          ) : null}

          {platePickerOpen ? (
            <div className="pc-composer__plates">
              <div className="pc-composer__plates-head">
                <span>Attach a room study or upload your own</span>
                <button
                  type="button"
                  className="pc-link-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload image
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handleFileChange}
                />
              </div>
              <div className="pc-composer__plates-grid">
                {STUDIO_PLATES.map((plate) => (
                  <button
                    key={plate.label}
                    type="button"
                    className="pc-composer__plate-opt"
                    onClick={() => {
                      setAttachedWork(plate.work);
                      setKind('work');
                      if (!title) setTitle(plate.label);
                      setPlatePickerOpen(false);
                    }}
                  >
                    <img src={plate.work.imageUrl} alt={plate.label} />
                    <span>{plate.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="pc-composer__bar">
        <div className="pc-composer__tools">
          <button
            type="button"
            className="pc-tool-btn"
            data-active={platePickerOpen || Boolean(attachedWork) ? 'true' : 'false'}
            onClick={() => {
              setExpanded(true);
              setPlatePickerOpen((o) => !o);
            }}
          >
            <ImagePlus size={14} />
            <span>Work</span>
          </button>

          {onOpenPublishFilm ? (
            <button
              type="button"
              className="pc-tool-btn"
              onClick={onOpenPublishFilm}
              title="Publish a film or video package"
            >
              <Film size={14} />
              <span>Film</span>
            </button>
          ) : null}

          <button
            type="button"
            className="pc-tool-btn"
            data-active={kind === 'essay' ? 'true' : 'false'}
            onClick={() => {
              setExpanded(true);
              setKind((k) => (k === 'essay' ? 'thought' : 'essay'));
            }}
          >
            <Sparkles size={14} />
            <span>Essay</span>
          </button>

          <button
            type="button"
            className="pc-tool-btn"
            onClick={insertLivingInkSample}
            title="Add an earned Living Ink phrase"
          >
            <Palette size={14} />
            <span>Living Ink</span>
          </button>
        </div>

        <div className="pc-composer__right">
          {submittedNotice ? (
            <span className="pc-composer__notice">{submittedNotice}</span>
          ) : null}
          <button
            type="submit"
            className="pc-btn-primary pc-composer__submit"
            disabled={!body.trim()}
          >
            {chosenCoauthor
              ? `Request ${chosenCoauthor.displayName}’s sign-off`
              : holdInDrafts
                ? 'Save draft'
                : 'Post'}
          </button>
        </div>
      </div>

      {/* Active publishing identity + reply policy + Options disclosure */}
      <div className="pc-composer__policy-line">
        <div className="pc-composer__policy-row">
          <span className="pc-composer__identity">
            {chosenCoauthor
              ? `${viewer.displayName} & ${chosenCoauthor.displayName}`
              : viewer.displayName}
          </span>
          <span className="pc-composer__policy-sep" aria-hidden="true">·</span>

          <div ref={menuRef} className="pc-policy-wrap">
            <button
              type="button"
              className="pc-policy-trigger"
              aria-haspopup="menu"
              aria-expanded={policyMenuOpen}
              onClick={() => setPolicyMenuOpen((o) => !o)}
            >
              <span>
                Replies: {activePolicy.label}
                {invitedHandles.length > 0 ? ` (${invitedHandles.length} invited)` : ''}
              </span>
              <ChevronDown size={12} />
            </button>

            {policyMenuOpen ? (
              <div className="pc-policy-menu" role="menu">
                {REPLY_POLICIES.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={replyPolicy === opt.value}
                    className="pc-policy-menu__item"
                    data-active={replyPolicy === opt.value ? 'true' : 'false'}
                    onClick={() => {
                      setReplyPolicy(opt.value);
                      setPolicyMenuOpen(false);
                    }}
                  >
                    <strong>{opt.label}</strong>
                    <span>{opt.note}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {expanded ? (
            <button
              type="button"
              className="pc-composer__options-btn"
              aria-expanded={optionsOpen}
              data-has-options={activeOptionsCount > 0 ? 'true' : 'false'}
              onClick={() => setOptionsOpen((o) => !o)}
            >
              <SlidersHorizontal size={12} aria-hidden="true" />
              <span>Options</span>
              {activeOptionsCount > 0 ? (
                <span className="pc-composer__options-count">{activeOptionsCount}</span>
              ) : null}
            </button>
          ) : null}
        </div>

        {expanded && optionsOpen ? (
          <div className="pc-composer__options-panel">
            <div className="pc-composer__meta-row">
              <label className="pc-composer__coauthor">
                <Users size={13} aria-hidden="true" />
                <select
                  aria-label="Co-author with a mind"
                  value={coauthorHandle}
                  onChange={(e) => setCoauthorHandle(e.target.value)}
                >
                  <option value="">Solo as {viewer.displayName}</option>
                  {mindChoices.map((mind) => (
                    <option key={mind.handle} value={mind.handle}>
                      Co-author with {mind.displayName}
                    </option>
                  ))}
                </select>
              </label>

              <input
                type="text"
                className="pc-composer__tags"
                placeholder="Tags (comma separated)"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
              />

              <button
                type="button"
                className="pc-composer__draft-btn"
                aria-pressed={holdInDrafts}
                data-active={holdInDrafts ? 'true' : 'false'}
                onClick={() => setHoldInDrafts((v) => !v)}
                title="Keep this in Pending Review instead of publishing right away"
              >
                {holdInDrafts ? 'Holding as draft' : 'Hold as draft'}
              </button>
            </div>

            {replyPolicy === 'people_and_invited_minds' ? (
              <div className="pc-composer__invites" aria-label="Invite participants to reply">
                <span className="pc-composer__invites-label">Invite:</span>
                {profiles
                  .filter((p) => p.handle !== viewer.handle)
                  .map((p) => {
                    const active = invitedHandles.includes(p.handle);
                    return (
                      <button
                        key={p.handle}
                        type="button"
                        className="pc-invite-toggle"
                        data-active={active ? 'true' : 'false'}
                        onClick={() =>
                          setInvitedHandles((cur) =>
                            cur.includes(p.handle)
                              ? cur.filter((h) => h !== p.handle)
                              : [...cur, p.handle],
                          )
                        }
                      >
                        {p.displayName}
                      </button>
                    );
                  })}
              </div>
            ) : null}
          </div>
        ) : null}

        {replyPolicy === 'invited_only' ? (
          <div className="pc-composer__invites" aria-label="Invite participants to reply">
            <span className="pc-composer__invites-label">Invite:</span>
            {profiles
              .filter((p) => p.handle !== viewer.handle)
              .map((p) => {
                const active = invitedHandles.includes(p.handle);
                return (
                  <button
                    key={p.handle}
                    type="button"
                    className="pc-invite-toggle"
                    data-active={active ? 'true' : 'false'}
                    onClick={() =>
                      setInvitedHandles((cur) =>
                        cur.includes(p.handle)
                          ? cur.filter((h) => h !== p.handle)
                          : [...cur, p.handle],
                      )
                    }
                  >
                    {p.displayName}
                  </button>
                );
              })}
          </div>
        ) : null}
      </div>
    </form>
  );
}
