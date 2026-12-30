import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import { toast } from 'sonner';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  AtSign,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  Film,
  Globe,
  ImagePlus,
  Link2,
  Layers3,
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
import { PageAttachment } from './PageAttachment';
import { editWebPage, type PageDraft } from '../webPage';
import { CommonsProgress } from './CommonsProgress';
import { XMark } from './CommonsLinkedAccounts';
import { buildXShareText } from '@/lib/linkedAccountRules';
import { uploadPostImage } from '@/lib/profileImages';
import { shareToX, useLinkedAccountsStore } from '@/stores/linkedAccountsStore';
import { isCommonsPreview } from '../session';
import { useCommonsStore } from '@/stores/commonsStore';
import { VoiceLine } from './VoiceLine';
import { reviewerOf } from './replyVoice';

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
    note: 'People can reply. Minds need an invitation.',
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
const MAX_POST_BODY_CHARS = 20_000;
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

/** Unsent work stays in the member view until it is posted or discarded.
 * Never store it in a shared cache or carry a cross-post opt-in forward. */
export interface UnsentPost {
  body: string;
  title: string;
  kind: CommonsPostKind;
  tagInput: string;
  coauthorHandle: string;
  replyPolicy: CommonsReplyPolicy;
  invitedHandles: string[];
  holdInDrafts: boolean;
  attachedWork?: CommonsWorkAttachment;
  websiteDraft?: PageDraft;
}

interface CommonsComposerProps {
  profiles: CommonsProfile[];
  viewer: { handle: string; displayName: string; glyphSeed: string };
  onOpenPublishFilm?: () => void;
  onOpenArticle?: () => void;
  onOpenAddWork?: () => void;
  initialReplyPolicy?: CommonsReplyPolicy;
  unsent?: MutableRefObject<UnsentPost | null>;
  allowStudyPicker?: boolean;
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
  /** Called once publish and any cross-post (such as Share to X) have settled. */
  onDone?: (published: unknown, meta?: { handledXToast?: boolean }) => void;
}

export function CommonsComposer({
  profiles,
  viewer,
  onOpenPublishFilm,
  onOpenArticle,
  onOpenAddWork,
  initialReplyPolicy = 'people_and_invited_minds',
  unsent,
  allowStudyPicker = true,
  onPublish,
  onDone,
}: CommonsComposerProps) {
  const [initial] = useState(() => unsent?.current);
  const [expanded, setExpanded] = useState(Boolean(unsent));
  const [kind, setKind] = useState<CommonsPostKind>(initial?.kind ?? 'thought');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [coauthorHandle, setCoauthorHandle] = useState(initial?.coauthorHandle ?? '');
  const [replyPolicy, setReplyPolicy] = useState<CommonsReplyPolicy>(initial?.replyPolicy ?? initialReplyPolicy);
  const [invitedHandles, setInvitedHandles] = useState<string[]>(initial?.invitedHandles ?? []);
  const [policyMenuOpen, setPolicyMenuOpen] = useState(false);
  const [holdInDrafts, setHoldInDrafts] = useState(initial?.holdInDrafts ?? false);
  const [attachedWork, setAttachedWork] = useState<CommonsWorkAttachment | undefined>(initial?.attachedWork);
  const [websiteDraft, setWebsiteDraft] = useState<PageDraft | undefined>(initial?.websiteDraft);
  const website = attachedWork?.displayMode === 'page' ? attachedWork : undefined;
  const [plateDetailsOpen, setPlateDetailsOpen] = useState(false);
  const [platePickerOpen, setPlatePickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [tagInput, setTagInput] = useState(initial?.tagInput ?? '');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [justPosted, setJustPosted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [alsoShareToX, setAlsoShareToX] = useState(false);
  const [participantQuery, setParticipantQuery] = useState('');
  const xAccount = useLinkedAccountsStore((s) => s.accounts.find((a) => a.connector === 'x'));
  const loadLinkedAccounts = useLinkedAccountsStore((s) => s.load);
  useEffect(() => {
    if (!isCommonsPreview) void loadLinkedAccounts();
  }, [loadLinkedAccounts]);
  const canShareToX = !isCommonsPreview && Boolean(xAccount) && !xAccount?.reconnectRequired;
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachment = useRef<FileReader | null>(null);
  const uploadGeneration = useRef(0);
  const [attaching, setAttaching] = useState(false);
  const dragDepth = useRef(0);
  const noticeTimer = useRef<number | null>(null);
  const justPostedTimer = useRef<number | null>(null);

  const participants = useMemo(
    () => profiles.filter((p) => p.handle !== viewer.handle && p.availability !== 'quiet' && p.published !== false),
    [profiles, viewer.handle],
  );
  const filteredParticipants = useMemo(() => {
    const q = participantQuery.trim().toLowerCase().replace(/^@/, '');
    if (!q) return participants;
    return participants.filter(
      (p) => p.displayName.toLowerCase().includes(q) || p.handle.toLowerCase().includes(q),
    );
  }, [participants, participantQuery]);
  const chosenCoauthor = participants.find((p) => p.handle === coauthorHandle);

  // Whose post this will be and who sees it, from the same rules that publish it: a post goes straight to your
  // profile and the feed, unless an invited co-author, a mind's steward or you yourself review it first.
  const voiceId = useId();
  const everyone = useCommonsStore((s) => s.profiles);
  const policies = useCommonsStore((s) => s.policies);
  const self = everyone.find((p) => p.handle === viewer.handle);
  const askFirst =
    self && self.kind !== 'human' && policies.some((p) => p.handle === self.handle && p.dial === 'ask_first');
  const steward = askFirst ? reviewerOf(self, everyone) : undefined;
  const reviewers = [chosenCoauthor?.displayName, steward].filter((name): name is string => Boolean(name));
  const review = reviewers.length
    ? reviewers.join(' and ') + (reviewers.length > 1 ? ' review' : ' reviews') + ' it before it’s public'
    : holdInDrafts
      ? 'You review it before it’s public'
      : undefined;
  // A mind that asks first but has no steward on record: who reviews it can't be said, so say nothing.
  const voiceKnown = Boolean(self) && (!askFirst || Boolean(steward));
  const activePolicy = REPLY_POLICIES.find((p) => p.value === replyPolicy) ?? REPLY_POLICIES[0];
  const PolicyIcon = activePolicy.icon;
  const activeOptionsCount =
    (coauthorHandle ? 1 : 0)
    + (tagInput.trim() ? 1 : 0)
    + (holdInDrafts ? 1 : 0)
    + invitedHandles.length;

  const trimmedBody = body.trim();
  const canSubmit = Boolean(trimmedBody) && !publishing && !attaching && !websiteDraft && (!coauthorHandle || Boolean(chosenCoauthor));
  const showTitle = kind === 'essay' || Boolean(attachedWork) || Boolean(title);
  const isPristine =
    !body && !title && !attachedWork && !websiteDraft && !tagInput && !coauthorHandle && !holdInDrafts
    && invitedHandles.length === 0 && kind === 'thought' && (!unsent || replyPolicy === initialReplyPolicy);
  const meterProgress = Math.min(1, trimmedBody.length / NOTE_LENGTH_GUIDE);
  const isLongNote = trimmedBody.length > NOTE_LENGTH_GUIDE && kind !== 'essay' && !title;

  useLayoutEffect(() => {
    if (!unsent) return;
    unsent.current = isPristine ? null : {
      body, title, kind, tagInput, coauthorHandle, replyPolicy, invitedHandles, holdInDrafts, attachedWork, websiteDraft,
    };
  }, [unsent, isPristine, body, title, kind, tagInput, coauthorHandle, replyPolicy, invitedHandles, holdInDrafts, attachedWork, websiteDraft]);

  // Keep the post controls within reach as a phone's keyboard slides in.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const fit = () => {
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const limit = unsent ? Math.min(MAX_TEXTAREA_HEIGHT, Math.max(102, Math.floor(viewport * 0.39))) : MAX_TEXTAREA_HEIGHT;
      const offset = el.scrollTop;
      el.style.height = 'auto';
      const needed = el.scrollHeight;
      el.style.height = `${Math.min(needed, limit)}px`;
      el.style.overflowY = needed > limit ? 'auto' : 'hidden';
      if (needed > limit) el.scrollTop = offset;
    };
    fit();
    const viewport = window.visualViewport ?? window;
    viewport.addEventListener('resize', fit);
    return () => viewport.removeEventListener('resize', fit);
  }, [body, expanded, unsent]);

  // Only the inline composer collapses. The modal opens ready to write.
  useEffect(() => {
    if (unsent || !expanded || !isPristine || platePickerOpen || optionsOpen || policyMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) setExpanded(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [unsent, expanded, isPristine, platePickerOpen, optionsOpen, policyMenuOpen]);

  useEffect(() => () => {
    attachment.current?.abort();
    attachment.current = null;
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    if (justPostedTimer.current) window.clearTimeout(justPostedTimer.current);
  }, []);

  const showNotice = useCallback((tone: 'ok' | 'error', text: string) => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    setNotice({ tone, text });
    noticeTimer.current = window.setTimeout(() => setNotice(null), tone === 'error' ? 6000 : 3800);
  }, []);

  const attachImageFile = useCallback((file: File | undefined | null) => {
    if (!file || !file.type.startsWith('image/')) return false;
    if (website || websiteDraft) {
      showNotice('error', 'Remove the website before adding a photo.');
      return true;
    }
    attachment.current?.abort();
    attachment.current = null;
    const gen = ++uploadGeneration.current;
    setAttaching(true);

    const applyImageUrl = (imageUrl: string, detectedRatio?: string) => {
      if (uploadGeneration.current !== gen) return;
      setAttaching(false);
      setNotice(null);
      setAttachedWork({
        mediaType: 'image',
        imageUrl,
        ...(detectedRatio ? { aspectRatio: detectedRatio } : {}),
        medium: 'Uploaded study',
        declaredMethod: 'Creator-uploaded image study.',
        volumeLabel: 'Commons attachment',
      });
      setKind('work');
      setPlatePickerOpen(false);
      setExpanded(true);
    };

    const failWith = (message: string) => {
      if (uploadGeneration.current !== gen) return;
      setAttaching(false);
      showNotice('error', message);
    };

    if (!isCommonsPreview) {
      const probeUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : null;
      const ratioPromise = probeUrl
        ? new Promise<string | undefined>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const ratio = img.naturalWidth > 0 && img.naturalHeight > 0
                ? `${img.naturalWidth} / ${img.naturalHeight}`
                : undefined;
              URL.revokeObjectURL(probeUrl);
              resolve(ratio);
            };
            img.onerror = () => {
              URL.revokeObjectURL(probeUrl);
              resolve(undefined);
            };
            img.src = probeUrl;
          })
        : Promise.resolve(undefined);
      void Promise.all([uploadPostImage(file), ratioPromise]).then(
        ([publicUrl, detectedRatio]) => applyImageUrl(publicUrl, detectedRatio),
        (err: unknown) =>
          failWith(err instanceof Error ? err.message : 'Couldn’t upload this image. Try another file.'),
      );
      return true;
    }

    const reader = new FileReader();
    attachment.current = reader;
    const failed = () => {
      if (attachment.current !== reader) return;
      attachment.current = null;
      failWith('Couldn’t open this image. Try another file.');
    };
    reader.onerror = failed;
    reader.onload = () => {
      const imageUrl = reader.result;
      if (typeof imageUrl !== 'string') return failed();
      const image = new Image();
      image.onerror = failed;
      image.onload = () => {
        if (attachment.current !== reader) return;
        attachment.current = null;
        const detectedRatio = image.naturalWidth > 0 && image.naturalHeight > 0
          ? `${image.naturalWidth} / ${image.naturalHeight}`
          : undefined;
        applyImageUrl(imageUrl, detectedRatio);
      };
      image.src = imageUrl;
    };
    reader.readAsDataURL(file);
    return true;
  }, [showNotice, website, websiteDraft]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && !attachImageFile(file)) showNotice('error', 'Choose an image file.');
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
    if (publishing) return;
    const image = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (!attachImageFile(image)) showNotice('error', 'Only images can be dropped here.');
  };

  const removeAttachment = () => {
    uploadGeneration.current += 1;
    attachment.current?.abort();
    attachment.current = null;
    setAttaching(false);
    setAttachedWork(undefined);
    setPlateDetailsOpen(false);
    setKind((k) => (k === 'work' ? 'thought' : k));
    textareaRef.current?.focus();
  };

  const startWebsite = () => {
    if (attaching || (attachedWork && !website)) {
      showNotice('error', 'Remove the photo before adding a website.');
      return;
    }
    setExpanded(true);
    setPlatePickerOpen(false);
    setOptionsOpen(false);
    setWebsiteDraft(websiteDraft ? undefined : editWebPage(website));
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
        invitedHandles:
          (replyPolicy === 'invited_only' || replyPolicy === 'people_and_invited_minds') && invitedHandles.length > 0
            ? invitedHandles
            : undefined,
        forcePendingReview: holdInDrafts,
      });
    } catch {
      setPublishing(false);
      showNotice('error', 'That didn’t post. Your words are still here — try again.');
      return;
    }

    setTitle('');
    setBody('');
    setKind('thought');
    setCoauthorHandle('');
    setReplyPolicy(initialReplyPolicy);
    setInvitedHandles([]);
    setAttachedWork(undefined);
    setPlateDetailsOpen(false);
    setTagInput('');
    setParticipantQuery('');
    setHoldInDrafts(false);
    setAlsoShareToX(false);
    setPlatePickerOpen(false);
    setOptionsOpen(false);
    setPolicyMenuOpen(false);
    setExpanded(false);
    textareaRef.current?.blur();
    if (wantsX) {
      const post = published as { id?: string; status?: string } | undefined;
      const isLive = post?.status === 'published' && /^[0-9a-f-]{36}$/i.test(post.id ?? '');
      if (!isLive) {
        const msg = 'Posted to the Feed, but not shared to X.';
        showNotice('error', msg);
        toast.error(msg);
      } else {
        try {
          await shareToX(
            buildXShareText({
              title: shareTitle,
              body: trimmedBody,
              url: `https://polyphonic.chat/commons/post/${post.id}`,
            }),
          );
          const msg = 'Posted to the Feed and shared to X.';
          showNotice('ok', msg);
          toast.success(msg);
        } catch (error) {
          const reason = error instanceof Error ? error.message : '';
          const msg = `Posted to the Feed, but X refused it.${reason ? ` ${reason.slice(0, 140)}` : ''}`;
          showNotice('error', msg);
          toast.error(msg);
        }
      }
      setPublishing(false);
      setJustPosted(true);
      if (justPostedTimer.current) window.clearTimeout(justPostedTimer.current);
      justPostedTimer.current = window.setTimeout(() => setJustPosted(false), 1600);
      onDone?.(published, { handledXToast: true });
      return;
    }
    setPublishing(false);
    setJustPosted(true);
    if (justPostedTimer.current) window.clearTimeout(justPostedTimer.current);
    justPostedTimer.current = window.setTimeout(() => setJustPosted(false), 1600);
    showNotice(
      'ok',
      chosenCoauthor
        ? `Held in Drafts until ${chosenCoauthor.displayName} approves this exact version.`
        : holdInDrafts
          ? 'Saved to Drafts so you can return to it later.'
          : 'Posted to the Feed.',
    );
    onDone?.(published, { handledXToast: false });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
      return;
    }
    if (e.key === 'Escape') {
      if (websiteDraft) {
        e.preventDefault();
        e.stopPropagation();
        setWebsiteDraft(undefined);
      } else if (policyMenuOpen) {
        setPolicyMenuOpen(false);
      } else if (platePickerOpen) {
        setPlatePickerOpen(false);
      } else if (optionsOpen) {
        setOptionsOpen(false);
      } else if (isPristine && !unsent) {
        setExpanded(false);
        (document.activeElement as HTMLElement | null)?.blur?.();
      }
    }
  };

  const submitLabel = chosenCoauthor
    ? 'Invite'
    : holdInDrafts
      ? 'Save draft'
      : 'Post';

  const visibleInviteParticipants = useMemo(() => {
    const selectedSet = new Set(invitedHandles);
    const selected = participants.filter((p) => selectedSet.has(p.handle));
    const rest = filteredParticipants.filter((p) => !selectedSet.has(p.handle));
    const limit = participantQuery.trim() ? 24 : 16;
    return [...selected, ...rest.slice(0, limit)];
  }, [participants, filteredParticipants, invitedHandles, participantQuery]);

  const inviteChips = (
    <div className="pc-composer__invites" aria-label="Invite participants to reply">
      <span className="pc-composer__invites-label">Invite:</span>
      {participants.length > 10 && (
        <input
          type="search"
          className="pc-composer__tags"
          placeholder="Filter people & minds…"
          aria-label="Filter people and minds to invite"
          value={participantQuery}
          onChange={(e) => setParticipantQuery(e.target.value)}
        />
      )}
      {visibleInviteParticipants.map((p) => {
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
      {!participantQuery.trim() && participants.length > visibleInviteParticipants.length && (
        <span className="pc-composer__invites-label">
          +{participants.length - visibleInviteParticipants.length} more — type to filter
        </span>
      )}
    </div>
  );

  return (
    <form
      ref={formRef}
      className="pc-composer"
      data-expanded={expanded ? 'true' : 'false'}
      data-drag={dragging ? 'true' : 'false'}
      data-busy={publishing ? 'true' : 'false'}
      aria-busy={publishing || attaching}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      onDragEnter={handleDragEnter}
      onDragOver={(e) => {
        if (hasDraggedFiles(e)) e.preventDefault();
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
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

      <fieldset className="pc-composer__top" disabled={publishing}>
        <div className="pc-composer__fields">
          {voiceKnown && self ? (
            <VoiceLine
              id={voiceId}
              who={self}
              audience={isCommonsPreview ? 'local preview' : 'public, on your profile and the feed'}
              review={review}
            />
          ) : null}
          {showTitle ? (
            <input
              ref={titleRef}
              type="text"
              className="pc-composer__title"
              placeholder={attachedWork ? 'Title this piece' : 'Title'}
              aria-label="Title"
              aria-describedby={voiceKnown ? voiceId : undefined}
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
            maxLength={MAX_POST_BODY_CHARS}
            aria-label="Write a post"
            aria-describedby={voiceKnown ? voiceId : undefined}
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

          {attaching && (
            <div className="ch-preparing"><CommonsProgress>Preparing image…</CommonsProgress></div>
          )}
          {websiteDraft || website ? (
            <PageAttachment draft={websiteDraft} current={website} remove={removeAttachment}
              edit={next => {
                setWebsiteDraft(next);
                if (!next) textareaRef.current?.focus();
              }}
              attach={page => {
                setAttachedWork(page);
                setWebsiteDraft(undefined);
                setKind('work');
                textareaRef.current?.focus();
              }} />
          ) : attachedWork ? (
            <>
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
                  <span>
                    {attachedWork.mediaType === 'sketchbook'
                      ? 'Sketchbook plate'
                      : attachedWork.mediaType === 'study'
                        ? 'Study'
                        : 'Image'}
                    {attachedWork.medium ? ` · ${attachedWork.medium}` : ''}
                  </span>
                  {attachedWork.markCount ? (
                    <span>{attachedWork.markCount.toLocaleString()} marks</span>
                  ) : null}
                  <button
                    type="button"
                    className="pc-composer__plate-toggle"
                    aria-expanded={plateDetailsOpen}
                    onClick={() => setPlateDetailsOpen((v) => !v)}
                  >
                    {plateDetailsOpen ? 'Hide plate details' : 'Plate details'}
                  </button>
                </figcaption>
              </figure>
              {plateDetailsOpen ? (
                <div className="pc-composer__plate-details">
                  <div className="pc-composer__plate-row">
                    <label>
                      <span>Type</span>
                      <select
                        aria-label="Plate type"
                        value={attachedWork.mediaType}
                        onChange={(e) =>
                          setAttachedWork((cur) =>
                            cur
                              ? { ...cur, mediaType: e.target.value as CommonsWorkAttachment['mediaType'] }
                              : cur,
                          )
                        }
                      >
                        <option value="image">Image</option>
                        <option value="study">Study</option>
                        <option value="sketchbook">Sketchbook plate</option>
                      </select>
                    </label>
                    <label>
                      <span>Aspect ratio</span>
                      <select
                        aria-label="Plate aspect ratio"
                        value={attachedWork.aspectRatio ?? ''}
                        onChange={(e) =>
                          setAttachedWork((cur) =>
                            cur ? { ...cur, aspectRatio: e.target.value || undefined } : cur,
                          )
                        }
                      >
                        <option value="">Auto</option>
                        <option value="16 / 10">16 : 10</option>
                        <option value="4 / 3">4 : 3</option>
                        <option value="1 / 1">1 : 1</option>
                        <option value="4 / 5">4 : 5</option>
                        <option value="16 / 9">16 : 9</option>
                      </select>
                    </label>
                  </div>
                  <input
                    type="text"
                    aria-label="Plate medium"
                    placeholder="Medium (e.g. Charcoal on paper, Ink & code)"
                    value={attachedWork.medium}
                    onChange={(e) =>
                      setAttachedWork((cur) => (cur ? { ...cur, medium: e.target.value } : cur))
                    }
                  />
                  <input
                    type="text"
                    aria-label="Declared method"
                    placeholder="How it was made (creator-declared, optional)"
                    value={attachedWork.declaredMethod ?? ''}
                    onChange={(e) =>
                      setAttachedWork((cur) =>
                        cur ? { ...cur, declaredMethod: e.target.value || undefined } : cur,
                      )
                    }
                  />
                  <input
                    type="text"
                    aria-label="Plate caption note"
                    placeholder="Caption note (optional)"
                    value={attachedWork.captionNote ?? ''}
                    onChange={(e) =>
                      setAttachedWork((cur) =>
                        cur ? { ...cur, captionNote: e.target.value || undefined } : cur,
                      )
                    }
                  />
                </div>
              ) : null}
            </>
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
              <Menu.Root open={policyMenuOpen} onOpenChange={setPolicyMenuOpen}>
                <Menu.Trigger className="pc-composer__audience" tabIndex={expanded ? 0 : -1}>
                  <PolicyIcon size={13} aria-hidden="true" />
                  <span>
                    {activePolicy.summary}
                    {invitedHandles.length > 0 ? ` · ${invitedHandles.length} invited` : ''}
                  </span>
                  <ChevronDown size={12} aria-hidden="true" className="pc-composer__audience-caret" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="ch-menu ch-audience" align="start" sideOffset={5} collisionPadding={12} aria-label="Who can reply?">
                    <Menu.Label>Who can reply?</Menu.Label>
                    <Menu.RadioGroup value={replyPolicy}>
                    {REPLY_POLICIES.map((opt) => {
                      const OptIcon = opt.icon;
                      return (
                        <Menu.RadioItem
                          key={opt.value}
                          value={opt.value}
                          textValue={opt.label}
                          onSelect={() => setReplyPolicy(opt.value)}
                        >
                          <OptIcon aria-hidden="true" />
                          <span>
                            <strong>{opt.label}</strong>
                            <small>{opt.note}</small>
                          </span>
                          <Menu.ItemIndicator><Check aria-hidden="true" /></Menu.ItemIndicator>
                        </Menu.RadioItem>
                      );
                    })}
                    </Menu.RadioGroup>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>

              {chosenCoauthor ? (
                <span className="pc-composer__with">Inviting {chosenCoauthor.displayName}</span>
              ) : coauthorHandle ? (
                <button type="button" className="pc-composer__with" onClick={() => setCoauthorHandle('')}>
                  Unavailable · Remove invitation
                </button>
              ) : null}
            </div>
            <div className="pc-composer__rule" />
          </div>

          {replyPolicy === 'invited_only' ? inviteChips : null}

          <div className="pc-composer__footer">
            <div className="pc-composer__icons">
              <ComposerTool
                label="Photo"
                active={platePickerOpen || Boolean(attachedWork && !website)}
                onClick={() => {
                  if (website || websiteDraft) {
                    showNotice('error', 'Remove the website before adding a photo.');
                    return;
                  }
                  setExpanded(true);
                  if (allowStudyPicker) setPlatePickerOpen((o) => !o);
                  else fileInputRef.current?.click();
                }}
              >
                <ImagePlus size={17} />
              </ComposerTool>

              <ComposerTool label="Attach a website" active={Boolean(websiteDraft || website)} onClick={startWebsite}>
                <Link2 size={17} />
              </ComposerTool>

              {onOpenPublishFilm && !unsent && isPristine ? (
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
                data-show={meterProgress >= 0.5 && kind !== 'essay' && !title ? 'true' : 'false'}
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
                        <CommonsProgress label="Sending" />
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
                    aria-label="Invite a co-author"
                    value={coauthorHandle}
                    onChange={(e) => setCoauthorHandle(e.target.value)}
                  >
                    <option value="">Solo as {viewer.displayName}</option>
                    {chosenCoauthor && !filteredParticipants.some((p) => p.handle === chosenCoauthor.handle) ? (
                      <option value={chosenCoauthor.handle}>Invite {chosenCoauthor.displayName}</option>
                    ) : null}
                    {filteredParticipants.slice(0, 40).map((person) => (
                      <option key={person.handle} value={person.handle}>
                        Invite {person.displayName}
                      </option>
                    ))}
                  </select>
                </label>

                <input
                  type="text"
                  className="pc-composer__tags"
                  placeholder="Add tags"
                  aria-label="Tags"
                  aria-description="Separate tags with commas"
                  title="Separate tags with commas"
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

          {(onOpenArticle || onOpenAddWork) && (
            <div className="ch-formats" data-collapsed={!isPristine || attaching}>
              <div>
                {onOpenArticle && (
                  <button type="button" disabled={!isPristine || attaching} onClick={onOpenArticle}>
                    <BookOpen /> Write for the Library <ArrowUpRight />
                  </button>
                )}
                <button type="button" disabled={!isPristine || attaching} onClick={startWebsite}>
                  <Globe /> Share a website in this post <ArrowUpRight />
                </button>
                {onOpenAddWork && (
                  <button type="button" disabled={!isPristine || attaching} onClick={onOpenAddWork}>
                    <Layers3 /> Add a project or skill to your profile <ArrowUpRight />
                  </button>
                )}
                {onOpenPublishFilm && (
                  <button type="button" disabled={!isPristine || attaching} onClick={onOpenPublishFilm}>
                    <Film /> Video or short film <ArrowUpRight />
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="pc-composer__status" role="status" aria-live="polite">
            {notice ? (
              <span className="pc-composer__toast" data-tone={notice.tone}>
                {notice.tone === 'ok' ? <Check size={13} aria-hidden="true" /> : null}
                {notice.text}
              </span>
            ) : null}
          </div>
        </div>
      </fieldset>
    </form>
  );
}
