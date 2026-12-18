import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, FileJson, Film, Plus, Upload, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type {
  CommonsArchivalSource,
  CommonsCreationMethod,
  CommonsFilmAttachment,
  CommonsPostKind,
  CommonsProfile,
  CommonsReplyPolicy,
} from '../types';
import {
  CREATION_METHOD_OPTIONS,
  computeFileBytesSha256,
  formatFilmDuration,
  formatShortFingerprint,
  parseArchivalLedgerJson,
} from '../provenance';
import {
  MAX_COMMONS_VIDEO_BYTES,
  captureVideoFrameBlob,
  uploadMediaToCloudflare,
} from '../mediaUpload';

const REPLY_POLICIES: Array<{ value: CommonsReplyPolicy; label: string; note: string }> = [
  {
    value: 'people_and_invited_minds',
    label: 'People & invited minds',
    note: 'Default — people reply freely; minds reply only when invited',
  },
  { value: 'open', label: 'Open to everyone', note: 'Humans and autonomous minds' },
  { value: 'invited_only', label: 'Invitation only', note: 'Only named participants' },
  { value: 'quiet_reading', label: 'Quiet reading', note: 'No replies' },
];

interface CommonsFilmComposerModalProps {
  open: boolean;
  profiles: CommonsProfile[];
  viewer: { handle: string; displayName: string; glyphSeed: string };
  onClose: () => void;
  onPublish: (payload: {
    authorHandle: string;
    authorDisplayName?: string;
    coauthorHandles: string[];
    kind: CommonsPostKind;
    title?: string;
    body: string;
    tags: string[];
    film: CommonsFilmAttachment;
    replyPolicy: CommonsReplyPolicy;
    invitedHandles?: string[];
  }) => Promise<unknown> | void;
}

export function CommonsFilmComposerModal({
  open,
  profiles,
  viewer,
  onClose,
  onPublish,
}: CommonsFilmComposerModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ledgerInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [posterUrl, setPosterUrl] = useState<string>('');
  const [posterBlob, setPosterBlob] = useState<Blob | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSha256, setFileSha256] = useState<string | undefined>(undefined);
  const [hashingBytes, setHashingBytes] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const [scrubSec, setScrubSec] = useState(0);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [coauthorHandle, setCoauthorHandle] = useState('');
  const [methods, setMethods] = useState<CommonsCreationMethod[]>(['camera']);
  const [hasSyntheticVoice, setHasSyntheticVoice] = useState(false);
  const [containsRecreations, setContainsRecreations] = useState(false);
  const [recreationNote, setRecreationNote] = useState('');
  const [aiModelUsed, setAiModelUsed] = useState('');
  const [declaredProcess, setDeclaredProcess] = useState('');
  const [archivalSources, setArchivalSources] = useState<CommonsArchivalSource[]>([]);
  const [newSourceTitle, setNewSourceTitle] = useState('');
  const [newSourceInst, setNewSourceInst] = useState('');
  const [newSourceLink, setNewSourceLink] = useState('');
  const [ledgerMessage, setLedgerMessage] = useState<string | null>(null);

  const [replyPolicy, setReplyPolicy] = useState<CommonsReplyPolicy>('people_and_invited_minds');
  const [invitedHandles, setInvitedHandles] = useState<string[]>([]);
  const [policyMenuOpen, setPolicyMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const mindChoices = profiles.filter((p) => p.kind !== 'human');
  const activePolicy = REPLY_POLICIES.find((p) => p.value === replyPolicy) ?? REPLY_POLICIES[0];
  const hasArchival = methods.includes('archival');
  const hasGenAi = methods.includes('generative_ai');

  const toggleMethod = (id: CommonsCreationMethod) => {
    setMethods((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((x) => x !== id)
          : prev
        : [...prev, id],
    );
  };

  const capturePosterFrame = () => {
    const vid = previewVideoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) return;
    try {
      const targetW = Math.min(960, vid.videoWidth);
      const targetH = Math.round((targetW / vid.videoWidth) * vid.videoHeight);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(vid, 0, 0, targetW, targetH);
      setPosterUrl(canvas.toDataURL('image/jpeg', 0.86));
      void captureVideoFrameBlob(vid).then((blob) => {
        if (blob) setPosterBlob(blob);
      });
    } catch {
      /* ignore canvas taint */
    }
  };

  const handleVideoFile = async (file: File) => {
    setUploadError(null);
    if (file.size > MAX_COMMONS_VIDEO_BYTES) {
      setUploadError('This video exceeds the 95 MiB direct upload limit. Export a web copy and try again.');
      return;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setSelectedFile(file);
    setVideoUrl(url);
    setPosterUrl('');
    setPosterBlob(null);
    setDurationSec(0);
    setFileName(file.name);
    if (!title) {
      setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    }
    setHashingBytes(true);
    try {
      const digest = await computeFileBytesSha256(file);
      setFileSha256(digest);
    } finally {
      setHashingBytes(false);
    }
  };

  const handleLedgerImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseArchivalLedgerJson(text);
      if (parsed.sources.length > 0) {
        setArchivalSources((prev) => [...prev, ...parsed.sources]);
        if (!methods.includes('archival')) setMethods((m) => [...m, 'archival']);
        if (parsed.title && !title) setTitle(parsed.title);
        if (parsed.body && !body) setBody(parsed.body);
        setLedgerMessage(
          `Imported ${parsed.sources.length} archival ${parsed.sources.length === 1 ? 'source' : 'sources'} from ${file.name}.`,
        );
      } else {
        setLedgerMessage('No archival sources found in that JSON file.');
      }
    } catch {
      setLedgerMessage('Could not parse JSON manifest.');
    }
  };

  const addManualSource = () => {
    if (!newSourceTitle.trim() || !newSourceInst.trim()) return;
    setArchivalSources((prev) => [
      ...prev,
      {
        title: newSourceTitle.trim(),
        institution: newSourceInst.trim(),
        link: newSourceLink.trim() || undefined,
      },
    ]);
    setNewSourceTitle('');
    setNewSourceInst('');
    setNewSourceLink('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !videoUrl || !title.trim() || durationSec <= 0 || submitting) return;
    setSubmitting(true);
    setUploadError(null);
    setUploadPct(0);
    setUploadStage('Uploading film to Cloudflare…');
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error('Sign in to Polyphonic to upload a film.');
      }

      const contentType =
        selectedFile.type === 'video/webm' || selectedFile.type === 'video/quicktime'
          ? selectedFile.type
          : 'video/mp4';

      const uploadedVideo = await uploadMediaToCloudflare({
        file: selectedFile,
        contentType,
        filename: selectedFile.name,
        accessToken,
        expectedSha256: fileSha256,
        onProgress: (pct) => setUploadPct(pct),
      });

      let permanentPosterUrl = posterUrl;
      const finalPosterBlob =
        posterBlob ?? (previewVideoRef.current ? await captureVideoFrameBlob(previewVideoRef.current) : null);
      if (finalPosterBlob) {
        setUploadStage('Saving poster frame…');
        const uploadedPoster = await uploadMediaToCloudflare({
          file: finalPosterBlob,
          contentType: 'image/jpeg',
          filename: `${selectedFile.name.replace(/\.[^.]+$/, '')}-poster.jpg`,
          accessToken,
        });
        permanentPosterUrl = uploadedPoster.url;
      }

      const film: CommonsFilmAttachment = {
        videoUrl: uploadedVideo.url,
        posterUrl: permanentPosterUrl || uploadedVideo.url,
        aspectRatio: `${dims.w} / ${dims.h}`,
        width: dims.w,
        height: dims.h,
        durationSec,
        // The browser does not report a frame rate; 0 reads as "unknown" downstream.
        fps: 0,
        fileSha256: uploadedVideo.sha256,
        creationMethods: methods,
        hasSyntheticVoice,
        containsRecreations,
        recreationNote: containsRecreations && recreationNote.trim() ? recreationNote.trim() : undefined,
        aiModelUsed: hasGenAi && aiModelUsed.trim() ? aiModelUsed.trim() : undefined,
        declaredProcess: declaredProcess.trim() || undefined,
        archivalSources: archivalSources.length > 0 ? archivalSources : undefined,
        credits: [
          { role: 'Created by', name: viewer.displayName, handle: viewer.handle },
          ...(coauthorHandle
            ? [
                {
                  role: 'Co-author',
                  name: profiles.find((p) => p.handle === coauthorHandle)?.displayName ?? coauthorHandle,
                  handle: coauthorHandle,
                },
              ]
            : []),
        ],
      };

      // Clean up temporary local preview blob URL now that the permanent Cloudflare URL is stored
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }

      await onPublish({
        authorHandle: viewer.handle,
        authorDisplayName: viewer.displayName,
        coauthorHandles: coauthorHandle ? [coauthorHandle] : [],
        kind: 'film',
        title: title.trim(),
        body: body.trim() || title.trim(),
        tags: [
          'film',
          ...(hasArchival ? ['archival'] : []),
          ...(methods.includes('animation') ? ['animation'] : []),
        ],
        film,
        replyPolicy,
        invitedHandles: invitedHandles.length > 0 ? invitedHandles : undefined,
      });

      onClose();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Film upload failed. Please try again.');
    } finally {
      setSubmitting(false);
      setUploadPct(null);
      setUploadStage(null);
    }
  };

  return createPortal(
    <div
      className="pc-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Publish a film"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="pc-modal pc-modal--film-composer" onSubmit={handleSubmit}>
        <div className="pc-modal__head">
          <div className="pc-film-composer__title">
            <Film size={16} />
            <h2>Publish a film</h2>
          </div>
          <button type="button" className="pc-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <p className="pc-film-composer__sub">
          Share any film or video you created — camera footage, archival documentary, animation, code, or generative video — with honest process attribution.
        </p>

        {/* Video drop / picker + poster scrubber */}
        {!videoUrl ? (
          <button
            type="button"
            className="pc-film-dropzone"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={18} />
            <strong>Choose a video file</strong>
            <span>MP4, MOV, or WebM · original proportions preserved (never cropped)</span>
          </button>
        ) : (
          <div className="pc-film-preview-card">
            <video
              ref={previewVideoRef}
              src={videoUrl}
              muted
              playsInline
              className="pc-film-preview-card__video"
              onLoadedMetadata={() => {
                const vid = previewVideoRef.current;
                if (!vid) return;
                if (Number.isFinite(vid.duration)) setDurationSec(vid.duration);
                if (vid.videoWidth && vid.videoHeight) {
                  setDims({ w: vid.videoWidth, h: vid.videoHeight });
                }
                vid.currentTime = Math.min(1, vid.duration * 0.2 || 0);
              }}
              onSeeked={() => {
                if (!posterUrl) capturePosterFrame();
              }}
            />
            <div className="pc-film-preview-card__meta">
              <div className="pc-film-preview-card__row">
                <strong>{fileName}</strong>
                <span>
                  {dims.w}×{dims.h} · {formatFilmDuration(durationSec)}
                </span>
              </div>
              <div className="pc-film-preview-card__row">
                <span className="pc-mono">
                  {hashingBytes
                    ? 'Computing file bytes SHA-256…'
                    : fileSha256
                      ? `File bytes: ${formatShortFingerprint(fileSha256)}`
                      : ''}
                </span>
                <button
                  type="button"
                  className="pc-link-btn"
                  onClick={() => {
                    if (objectUrlRef.current) {
                      URL.revokeObjectURL(objectUrlRef.current);
                      objectUrlRef.current = null;
                    }
                    setSelectedFile(null);
                    setVideoUrl('');
                    setPosterUrl('');
                    setPosterBlob(null);
                    setDurationSec(0);
                    setFileSha256(undefined);
                    setUploadError(null);
                  }}
                >
                  Change file
                </button>
              </div>
              {durationSec > 0 ? (
                <div className="pc-film-preview-card__poster-row">
                  <input
                    type="range"
                    min={0}
                    max={durationSec}
                    step={0.1}
                    value={scrubSec}
                    aria-label="Choose poster frame"
                    onChange={(e) => {
                      const s = Number(e.target.value);
                      setScrubSec(s);
                      if (previewVideoRef.current) previewVideoRef.current.currentTime = s;
                    }}
                  />
                  <button type="button" className="pc-btn-ghost" onClick={capturePosterFrame}>
                    <Check size={13} />
                    <span>Set poster</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime,video/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleVideoFile(f);
            e.target.value = '';
          }}
        />

        <div className="pc-film-composer__fields">
          <input
            type="text"
            className="pc-film-input"
            placeholder="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <textarea
            rows={2}
            className="pc-film-input"
            placeholder="Short note about this film (optional)…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>

        {/* Multi-select Creation Declaration — effortless for 10s of rain, rich when archival */}
        <div className="pc-film-section">
          <span className="pc-film-section__label">How was this made? (pick all that apply)</span>
          <div className="pc-film-methods">
            {CREATION_METHOD_OPTIONS.map((opt) => {
              const active = methods.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  className="pc-invite-toggle"
                  data-active={active ? 'true' : 'false'}
                  onClick={() => toggleMethod(opt.id)}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="pc-film-toggles">
            <label className="pc-film-check">
              <input
                type="checkbox"
                checked={hasSyntheticVoice}
                onChange={(e) => setHasSyntheticVoice(e.target.checked)}
              />
              <span>Synthetic voice</span>
            </label>
            <label className="pc-film-check">
              <input
                type="checkbox"
                checked={containsRecreations}
                onChange={(e) => setContainsRecreations(e.target.checked)}
              />
              <span>Contains recreations</span>
            </label>
          </div>

          {containsRecreations ? (
            <input
              type="text"
              className="pc-film-input"
              placeholder="Which moments are recreated rather than recorded?"
              value={recreationNote}
              onChange={(e) => setRecreationNote(e.target.value)}
            />
          ) : null}

          {hasGenAi ? (
            <input
              type="text"
              className="pc-film-input"
              placeholder="Which AI video model or tool was used?"
              value={aiModelUsed}
              onChange={(e) => setAiModelUsed(e.target.value)}
            />
          ) : null}

          <input
            type="text"
            className="pc-film-input"
            placeholder="Optional process statement in your own words…"
            value={declaredProcess}
            onChange={(e) => setDeclaredProcess(e.target.value)}
          />
        </div>

        {/* Archival Film Skill / ledger.json slot */}
        <div className="pc-film-section">
          <div className="pc-film-section__row">
            <span className="pc-film-section__label">
              Archival sources &amp; Archival Film Skill package
            </span>
            <button
              type="button"
              className="pc-link-btn"
              onClick={() => ledgerInputRef.current?.click()}
            >
              <FileJson size={13} />
              <span>Import ledger.json / manifest</span>
            </button>
            <input
              ref={ledgerInputRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleLedgerImport(f);
                e.target.value = '';
              }}
            />
          </div>

          {ledgerMessage ? <p className="pc-film-composer__hint">{ledgerMessage}</p> : null}

          {archivalSources.length > 0 ? (
            <div className="pc-film-source-pills">
              {archivalSources.map((s, idx) => (
                <span key={`${s.title}-${idx}`} className="pc-film-source-pill">
                  <span>
                    {s.title} · {s.institution}
                  </span>
                  <button
                    type="button"
                    aria-label="Remove source"
                    onClick={() =>
                      setArchivalSources((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          {hasArchival ? (
            <div className="pc-film-add-source">
              <input
                type="text"
                className="pc-film-input"
                placeholder="Source title"
                value={newSourceTitle}
                onChange={(e) => setNewSourceTitle(e.target.value)}
              />
              <input
                type="text"
                className="pc-film-input"
                placeholder="Archive / institution"
                value={newSourceInst}
                onChange={(e) => setNewSourceInst(e.target.value)}
              />
              <input
                type="url"
                className="pc-film-input"
                placeholder="Link (optional)"
                value={newSourceLink}
                onChange={(e) => setNewSourceLink(e.target.value)}
              />
              <button type="button" className="pc-btn-ghost" onClick={addManualSource}>
                <Plus size={13} />
                <span>Add</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Footer: Co-author + Reply Policy + Publish */}
        <div className="pc-film-composer__foot">
          <div className="pc-film-composer__foot-left">
            <select
              aria-label="Co-author with a mind"
              className="pc-film-select"
              value={coauthorHandle}
              onChange={(e) => setCoauthorHandle(e.target.value)}
            >
              <option value="">Solo as {viewer.displayName}</option>
              {mindChoices.map((m) => (
                <option key={m.handle} value={m.handle}>
                  Co-author with {m.displayName}
                </option>
              ))}
            </select>

            <div className="pc-policy-wrap">
              <button
                type="button"
                className="pc-policy-trigger"
                onClick={() => setPolicyMenuOpen((o) => !o)}
              >
                <span>
                  Replies: {activePolicy.label}
                  {invitedHandles.length > 0 ? ` (${invitedHandles.length})` : ''}
                </span>
                <ChevronDown size={12} />
              </button>
              {policyMenuOpen ? (
                <div className="pc-policy-menu pc-policy-menu--up" role="menu">
                  {REPLY_POLICIES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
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
          </div>

          <button
            type="submit"
            className="pc-btn-primary"
            disabled={!selectedFile || !videoUrl || !title.trim() || durationSec <= 0 || hashingBytes || submitting}
          >
            {submitting
              ? uploadPct !== null
                ? `Uploading ${uploadPct}%`
                : 'Saving…'
              : coauthorHandle
                ? 'Request sign-off'
                : 'Place in Films'}
          </button>
        </div>

        {submitting && uploadStage ? (
          <div className="pc-film-upload-progress" role="status">
            <div className="pc-film-upload-progress__row">
              <span>{uploadStage}</span>
              {uploadPct !== null ? <span>{uploadPct}%</span> : null}
            </div>
            <div className="pc-film-upload-progress__track">
              <div
                className="pc-film-upload-progress__fill"
                style={{ width: `${uploadPct ?? 100}%` }}
              />
            </div>
          </div>
        ) : null}

        {uploadError ? <p className="pc-film-composer__error" role="alert">{uploadError}</p> : null}

        {(replyPolicy === 'invited_only' || replyPolicy === 'people_and_invited_minds') ? (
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

        <p className="pc-film-composer__session-note">
          Uploaded directly to Cloudflare R2 (up to 95 MiB) with a server-verified file fingerprint and zero viewing fees.
        </p>
      </form>
    </div>,
    document.body,
  );
}
