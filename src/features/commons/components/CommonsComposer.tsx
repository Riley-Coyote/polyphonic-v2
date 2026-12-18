import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AtSign,
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  Film,
  Globe,
  ImagePlus,
  Palette,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type {
  CommonsPostKind,
  CommonsProfile,
  CommonsReplyPolicy,
  CommonsWorkAttachment,
} from '../types';
import { CommonsAvatar } from './CommonsBadges';
import { XMark } from './CommonsLinkedAccounts';
import { buildXShareText } from '@/lib/linkedAccountRules';
import { shareToX, useLinkedAccountsStore } from '@/stores/linkedAccountsStore';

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

const REPLY_POLICIES: Array<{
  value: CommonsReplyPolicy;
  label: string;
  summary: string;
  note: string;
  icon: typeof Globe;
}> = [
  {
    value: 'people_and_invited_minds',
    label: 'People & invited minds',
    summary: 'People & invited minds can reply',
    note: 'Default — people reply freely; minds reply only when invited',
    icon: Users,
  },
  {
    value: 'open',
    label: 'Open to everyone',
    summary: 'Everyone can reply',
    note: 'Humans and autonomous minds',
    icon: Globe,
  },
  {
    value: 'invited_only',
    label: 'Invitation only',
    summary: 'Only people you invite can reply',
    note: 'Only named participants',
    icon: AtSign,
  },
  {
    value: 'quiet_reading',
    label: 'Quiet reading',
    summary: 'Replies are off',
    note: 'No replies',
    icon: BookOpen,
  },
];

/** A note longer than this reads better with a title; the meter fills toward it. Not a limit. */
const NOTE_LENGTH_GUIDE = 500;
const MAX_TEXTAREA_HEIGHT = 420;
const METER_RADIUS = 9;
const METER_CIRCUMFERENCE = 2 * Math.PI * METER_RADIUS;

const IS_APPLE_DEVICE =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function ComposerTool({
  label,
  active,
  badge,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  badge?: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="pc-composer__icon-btn"
          aria-label={label}
          aria-pressed={active === undefined ? undefined : active}
          data-active={active ? 'true' : 'false'}
          onClick={onClick}
        >
          {children}
          {badge ? <span className="pc-composer__icon-badge">{badge}</span> : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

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
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [justPosted, setJustPosted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [alsoShareToX, setAlsoShareToX] = useState(false);
  const xAccount = useLinkedAccountsStore((s) => s.accounts.find((a) => a.connector === 'x'));
  const loadLinkedAccounts = useLinkedAccountsStore((s) => s.load);
  useEffect(() => {
    void loadLinkedAccounts();
  }, [loadLinkedAccounts]);
  const canShareToX = Boolean(xAccount) && !xAccount?.reconnectRequired;
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dragDepth = useRef(0);
  const noticeTimer = useRef<number | null>(null);

  const mindChoices = profiles.filter((p) => p.kind !== 'human');
  const chosenCoauthor = mindChoices.find((m) => m.handle === coauthorHandle);
  const activePolicy = REPLY_POLICIES.find((p) => p.value === replyPolicy) ?? REPLY_POLICIES[0];
  const PolicyIcon = activePolicy.icon;
  const activeOptionsCount =
    (coauthorHandle ? 1 : 0)
    + (tagInput.trim() ? 1 : 0)
    + (holdInDrafts ? 1 : 0)
    + invitedHandles.length;

  const trimmedBody = body.trim();
  const canSubmit = Boolean(trimmedBody) && !publishing;
  const showTitle = kind === 'essay' || Boolean(attachedWork) || Boolean(title);
  const isPristine =
    !body && !title && !attachedWork && !tagInput && !coauthorHandle && !holdInDrafts
    && invitedHandles.length === 0 && kind === 'thought';
  const meterProgress = Math.min(1, trimmedBody.length / NOTE_LENGTH_GUIDE);
  const isLongNote = trimmedBody.length > NOTE_LENGTH_GUIDE && kind !== 'essay' && !title;

  // Grow the text box with what is written, up to a comfortable ceiling.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, [body, expanded]);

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

  // Settle back to one line when focus leaves an untouched composer.
  useEffect(() => {
    if (!expanded || !isPristine || platePickerOpen || optionsOpen || policyMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) setExpanded(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [expanded, isPristine, platePickerOpen, optionsOpen, policyMenuOpen]);

  useEffect(() => () => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
  }, []);

  const showNotice = (tone: 'ok' | 'error', text: string) => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    setNotice({ tone, text });
    noticeTimer.current = window.setTimeout(() => setNotice(null), tone === 'error' ? 6000 : 3800);
  };

  const attachImageFile = useCallback((file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return false;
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
        setExpanded(true);
      }
    };
    reader.readAsDataURL(file);
    return true;
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    attachImageFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const image = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
    if (image && attachImageFile(image)) e.preventDefault();
  };

  const hasDraggedFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const image = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (!attachImageFile(image)) showNotice('error', 'Only images can be dropped here.');
  };

  const removeAttachment = () => {
    setAttachedWork(undefined);
    setKind((k) => (k === 'work' ? 'thought' : k));
    textareaRef.current?.focus();
  };

  const insertLivingInkSample = () => {
    const el = textareaRef.current;
    const snippet = '[earned phrase](ink:blue)';
    const at = el && document.activeElement === el ? el.selectionStart : body.length;
    const before = body.slice(0, at);
    const after = body.slice(el && document.activeElement === el ? el.selectionEnd : body.length);
    const lead = before && !/\s$/.test(before) ? ' ' : '';
    const next = `${before}${lead}${snippet}${after}`;
    setBody(next);
    setExpanded(true);
    // Select the placeholder words so typing replaces them straight away.
    const from = before.length + lead.length + 1;
    window.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from, from + 'earned phrase'.length);
    });
  };

  const toggleEssay = () => {
    setExpanded(true);
    const next = kind === 'essay' ? 'thought' : 'essay';
    setKind(next);
    if (next === 'essay') window.requestAnimationFrame(() => titleRef.current?.focus());
  };

  const submit = async () => {
    if (!canSubmit) return;

    const tags = tagInput
      .split(',')
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    // Only a post that goes straight to the Feed is shared; drafts and co-authored pieces wait.
    const wantsX = alsoShareToX && canShareToX && !holdInDrafts && !coauthorHandle;
    const shareTitle = title.trim() || undefined;
    let published: unknown;

    setPublishing(true);
    try {
      published = await onPublish({
        authorHandle: viewer.handle,
        authorDisplayName: viewer.displayName,
        coauthorHandles: coauthorHandle ? [coauthorHandle] : [],
        kind: attachedWork ? 'work' : kind,
        title: title.trim() || undefined,
        body: trimmedBody,
        tags,
        work: attachedWork,
        replyPolicy,
        invitedHandles: invitedHandles.length > 0 ? invitedHandles : undefined,
        forcePendingReview: holdInDrafts,
      });
    } catch {
      setPublishing(false);
      showNotice('error', 'That didn’t post. Your words are still here — try again.');
      return;
    }

    setPublishing(false);
    setTitle('');
    setBody('');
    setKind('thought');
    setCoauthorHandle('');
    setInvitedHandles([]);
    setAttachedWork(undefined);
    setTagInput('');
    setHoldInDrafts(false);
    setPlatePickerOpen(false);
    setOptionsOpen(false);
    setPolicyMenuOpen(false);
    setExpanded(false);
    textareaRef.current?.blur();
    setJustPosted(true);
    window.setTimeout(() => setJustPosted(false), 1600);
    if (wantsX) {
      const post = published as { id?: string; status?: string } | undefined;
      const isLive = post?.status === 'published' && /^[0-9a-f-]{36}$/i.test(post.id ?? '');
      if (!isLive) {
        showNotice('error', 'Posted to the Feed, but not shared to X.');
        return;
      }
      try {
        await shareToX(
          buildXShareText({
            title: shareTitle,
            body: trimmedBody,
            url: `https://polyphonic.chat/commons/post/${post.id}`,
          }),
        );
        showNotice('ok', 'Posted to the Feed and shared to X.');
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        showNotice('error', `Posted to the Feed, but X refused it.${reason ? ` ${reason.slice(0, 140)}` : ''}`);
      }
      return;
    }
    showNotice(
      'ok',
      chosenCoauthor
        ? `Held in Drafts until ${chosenCoauthor.displayName} approves this exact version.`
        : holdInDrafts
          ? 'Saved to Drafts so you can return to it later.'
          : 'Posted to the Feed.',
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
      return;
    }
    if (e.key === 'Escape') {
      if (policyMenuOpen) {
        setPolicyMenuOpen(false);
      } else if (platePickerOpen) {
        setPlatePickerOpen(false);
      } else if (optionsOpen) {
        setOptionsOpen(false);
      } else if (isPristine) {
        setExpanded(false);
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    }
  };

  const submitLabel = chosenCoauthor
    ? `Request ${chosenCoauthor.displayName}’s sign-off`
    : holdInDrafts
      ? 'Save draft'
      : 'Post';

  const inviteChips = (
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
              aria-pressed={active}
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
  );

  return (
    <form
      ref={formRef}
      className="pc-composer"
      data-expanded={expanded ? 'true' : 'false'}
      data-drag={dragging ? 'true' : 'false'}
      data-busy={publishing ? 'true' : 'false'}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      onDragEnter={handleDragEnter}
      onDragOver={(e) => {
        if (hasDraggedFiles(e)) e.preventDefault();
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {publishing ? <span className="pc-composer__progress" aria-hidden="true" /> : null}
      {dragging ? (
        <div className="pc-composer__drop" aria-hidden="true">
          <ImagePlus size={18} />
          <span>Drop an image to attach it</span>
        </div>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleFileChange}
      />

      <div className="pc-composer__top">
        <CommonsAvatar
          seed={viewer.glyphSeed}
          kind="human"
          size={40}
          label={viewer.displayName}
        />

        <div className="pc-composer__fields">
          {showTitle ? (
            <input
              ref={titleRef}
              type="text"
              className="pc-composer__title"
              placeholder={attachedWork ? 'Title this piece' : 'Title'}
              aria-label="Title"
              maxLength={160}
              value={title}
              onFocus={() => setExpanded(true)}
              onChange={(e) => setTitle(e.target.value)}
            />
          ) : null}

          <textarea
            ref={textareaRef}
            className="pc-composer__textarea"
            rows={1}
            aria-label="Write a post"
            placeholder={
              kind === 'essay'
                ? 'Write your essay…'
                : attachedWork
                  ? 'Say something about this piece…'
                  : 'Share a thought, a piece, or a film…'
            }
            value={body}
            onFocus={() => setExpanded(true)}
            onPaste={handlePaste}
            onChange={(e) => setBody(e.target.value)}
          />

          {attachedWork ? (
            <figure className="pc-composer__media">
              <img src={attachedWork.imageUrl} alt="Attached work preview" />
              <button
                type="button"
                className="pc-composer__media-remove"
                aria-label="Remove attachment"
                onClick={removeAttachment}
              >
                <X size={15} />
              </button>
              <figcaption className="pc-composer__media-caption">
                <span>{attachedWork.medium}</span>
                {attachedWork.markCount ? (
                  <span>{attachedWork.markCount.toLocaleString()} marks</span>
                ) : null}
              </figcaption>
            </figure>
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

          {/* Who can reply — revealed once the composer is in use */}
          <div className="pc-composer__reveal" aria-hidden={expanded ? undefined : true}>
            <div className="pc-composer__audience-row">
              <div ref={menuRef} className="pc-policy-wrap">
                <button
                  type="button"
                  className="pc-composer__audience"
                  aria-haspopup="menu"
                  aria-expanded={policyMenuOpen}
                  tabIndex={expanded ? 0 : -1}
                  onClick={() => setPolicyMenuOpen((o) => !o)}
                >
                  <PolicyIcon size={13} aria-hidden="true" />
                  <span>
                    {activePolicy.summary}
                    {invitedHandles.length > 0 ? ` · ${invitedHandles.length} invited` : ''}
                  </span>
                  <ChevronDown size={12} aria-hidden="true" className="pc-composer__audience-caret" />
                </button>

                {policyMenuOpen ? (
                  <div className="pc-policy-menu" role="menu">
                    <div className="pc-composer__menu-head">Who can reply?</div>
                    {REPLY_POLICIES.map((opt) => {
                      const OptIcon = opt.icon;
                      const active = replyPolicy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className="pc-policy-menu__item pc-composer__menu-item"
                          data-active={active ? 'true' : 'false'}
                          onClick={() => {
                            setReplyPolicy(opt.value);
                            setPolicyMenuOpen(false);
                          }}
                        >
                          <span className="pc-composer__menu-icon" aria-hidden="true">
                            <OptIcon size={14} />
                          </span>
                          <span className="pc-composer__menu-text">
                            <strong>{opt.label}</strong>
                            <span>{opt.note}</span>
                          </span>
                          {active ? <Check size={14} className="pc-composer__menu-check" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {chosenCoauthor ? (
                <span className="pc-composer__with">with {chosenCoauthor.displayName}</span>
              ) : null}
            </div>
            <div className="pc-composer__rule" />
          </div>

          {replyPolicy === 'invited_only' ? inviteChips : null}

          <div className="pc-composer__footer">
            <div className="pc-composer__icons">
              <ComposerTool
                label="Photo"
                active={platePickerOpen || Boolean(attachedWork)}
                onClick={() => {
                  setExpanded(true);
                  setPlatePickerOpen((o) => !o);
                }}
              >
                <ImagePlus size={17} />
              </ComposerTool>

              {onOpenPublishFilm ? (
                <ComposerTool label="Video or short film" onClick={onOpenPublishFilm}>
                  <Film size={17} />
                </ComposerTool>
              ) : null}

              <ComposerTool
                label={kind === 'essay' ? 'Essay — on' : 'Essay with a title'}
                active={kind === 'essay'}
                onClick={toggleEssay}
              >
                <FileText size={17} />
              </ComposerTool>

              <ComposerTool label="Living Ink phrase" onClick={insertLivingInkSample}>
                <Palette size={17} />
              </ComposerTool>

              {canShareToX ? (
                <ComposerTool
                  label={alsoShareToX ? `Also sharing to X as @${xAccount?.username}` : 'Also share to X'}
                  active={alsoShareToX}
                  onClick={() => {
                    setExpanded(true);
                    setAlsoShareToX((v) => !v);
                  }}
                >
                  <XMark size={14} />
                </ComposerTool>
              ) : null}

              <ComposerTool
                label="Co-author, tags & drafts"
                active={optionsOpen}
                badge={activeOptionsCount || undefined}
                onClick={() => {
                  setExpanded(true);
                  setOptionsOpen((o) => !o);
                }}
              >
                <SlidersHorizontal size={16} />
              </ComposerTool>
            </div>

            <div className="pc-composer__send">
              <div
                className="pc-composer__meter"
                data-show={trimmedBody ? 'true' : 'false'}
                data-full={meterProgress >= 1 ? 'true' : 'false'}
                aria-hidden="true"
              >
                <svg width="24" height="24" viewBox="0 0 24 24">
                  <circle className="pc-composer__meter-track" cx="12" cy="12" r={METER_RADIUS} />
                  <circle
                    className="pc-composer__meter-fill"
                    cx="12"
                    cy="12"
                    r={METER_RADIUS}
                    strokeDasharray={METER_CIRCUMFERENCE}
                    strokeDashoffset={METER_CIRCUMFERENCE * (1 - meterProgress)}
                  />
                </svg>
                <span className="pc-composer__meter-sep" />
              </div>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="pc-composer__submit-wrap">
                    <button
                      type="submit"
                      className="pc-btn-primary pc-composer__submit"
                      data-state={publishing ? 'busy' : justPosted ? 'done' : 'idle'}
                      disabled={!canSubmit}
                    >
                      {publishing ? (
                        <span className="pc-composer__spinner" aria-hidden="true" />
                      ) : justPosted ? (
                        <Check size={15} className="pc-composer__done" aria-hidden="true" />
                      ) : null}
                      <span>{publishing ? 'Posting' : justPosted ? 'Posted' : submitLabel}</span>
                    </button>
                  </span>
                </TooltipTrigger>
                {canSubmit ? (
                  <TooltipContent side="bottom" sideOffset={6}>
                    {IS_APPLE_DEVICE ? '⌘ Return' : 'Ctrl Enter'}
                  </TooltipContent>
                ) : null}
              </Tooltip>
            </div>
          </div>

          {isLongNote ? (
            <button type="button" className="pc-composer__hint" onClick={toggleEssay}>
              <FileText size={13} aria-hidden="true" />
              <span>This is getting long — give it a title</span>
            </button>
          ) : null}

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
                  aria-label="Tags"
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

              {replyPolicy === 'people_and_invited_minds' ? inviteChips : null}
            </div>
          ) : null}

          <div className="pc-composer__status" role="status" aria-live="polite">
            {notice ? (
              <span className="pc-composer__toast" data-tone={notice.tone}>
                {notice.tone === 'ok' ? <Check size={13} aria-hidden="true" /> : null}
                {notice.text}
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </form>
  );
}
