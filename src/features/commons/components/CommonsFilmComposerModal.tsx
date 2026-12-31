import { useEffect, useRef, useState } from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Sheet } from '../home/Controls';
import { CommonsProgress } from './CommonsProgress';
import './filmEditor.css';
import { Check, ChevronDown, FileJson, Film, Pause, Play, Plus, X } from 'lucide-react';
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
  formatReplayTimestamp,
  formatShortFingerprint,
  parseArchivalLedgerJson,
} from '../provenance';
import { MAX_COMMONS_VIDEO_BYTES, captureVideoFrameBlob, uploadMediaToCloudflare } from '../mediaUpload';

const REPLY_POLICIES: Array<{ value: CommonsReplyPolicy; label: string; note: string }> = [
  {
    value: 'people_and_invited_minds',
    label: 'People & invited minds',
    note: 'People can reply. Minds need an invitation.',
  },
  { value: 'open', label: 'Open to everyone', note: 'Humans and autonomous minds' },
  { value: 'invited_only', label: 'Invitation only', note: 'Only named participants' },
  { value: 'quiet_reading', label: 'Quiet reading', note: 'No replies' },
];

interface CommonsFilmComposerModalProps {
  open: boolean;
  initialReplyPolicy?: CommonsReplyPolicy;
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

export function CommonsFilmComposerModal(props: CommonsFilmComposerModalProps) {
  // Closing the sheet keeps the local draft. A successful post or a change
  // of author starts fresh and releases the old media with its editor.
  const [published, setPublished] = useState(0);
  return (
    <FilmEditor
      key={props.viewer.handle + '/' + published}
      {...props}
      onPublish={async (payload) => {
        await props.onPublish(payload);
        setPublished((count) => count + 1);
      }}
    />
  );
}

const methodLabels: Record<CommonsCreationMethod, string> = {
  camera: 'Camera',
  edited: 'Editing',
  archival: 'Archival',
  animation: 'Animation',
  code: 'Code',
  screen_capture: 'Screen recording',
  generative_ai: 'Generative AI',
  other: 'Other',
};

const ACCEPTED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

function resolveAcceptedVideoContentType(
  file: File,
): 'video/mp4' | 'video/webm' | 'video/quicktime' | null {
  const mime = file.type.trim().toLowerCase();
  if (ACCEPTED_VIDEO_TYPES.has(mime)) {
    return mime as 'video/mp4' | 'video/webm' | 'video/quicktime';
  }
  if (!mime || mime === 'application/octet-stream') {
    if (/\.webm$/i.test(file.name)) return 'video/webm';
    if (/\.mov$/i.test(file.name)) return 'video/quicktime';
    if (/\.(mp4|m4v)$/i.test(file.name)) return 'video/mp4';
  }
  return null;
}

function FilmEditor({
  open,
  initialReplyPolicy = 'people_and_invited_minds',
  profiles,
  viewer,
  onClose,
  onPublish,
}: CommonsFilmComposerModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ledgerInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const sourcesRef = useRef<HTMLDetailsElement>(null);
  const sourceLink = useRef<HTMLInputElement>(null);
  const captureId = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [poster, setPoster] = useState<{ blob: Blob; at: number } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string>('');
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
  const [captionsNote, setCaptionsNote] = useState('');
  const [archivalSources, setArchivalSources] = useState<CommonsArchivalSource[]>([]);
  const [newSourceTitle, setNewSourceTitle] = useState('');
  const [newSourceInst, setNewSourceInst] = useState('');
  const [newSourceLink, setNewSourceLink] = useState('');
  const [ledgerMessage, setLedgerMessage] = useState<string | null>(null);
  const [sourceReminder, setSourceReminder] = useState(false);

  const [replyPolicy, setReplyPolicy] = useState<CommonsReplyPolicy>(initialReplyPolicy);
  const [invitedHandles, setInvitedHandles] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const objectUrlRef = useRef<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    },
    [],
  );

  const participants = profiles.filter(
    (p) => p.handle !== viewer.handle && p.availability !== 'quiet' && p.published !== false,
  );
  const activePolicy = REPLY_POLICIES.find((p) => p.value === replyPolicy) ?? REPLY_POLICIES[0];
  const hasArchival = methods.includes('archival');
  const hasGenAi = methods.includes('generative_ai');
  const savedPoster = !!poster && Math.abs(scrubSec - poster.at) < 0.05;
  const canSubmit =
    !!selectedFile &&
    !!videoUrl &&
    !!title.trim() &&
    durationSec > 0 &&
    !!fileSha256 &&
    !decoding &&
    !capturing &&
    !hashingBytes &&
    !submitting;
  const fileTitle = (file?: File | null) => file?.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') || '';

  const toggleMethod = (id: CommonsCreationMethod) => {
    if (id === 'archival' && !hasArchival && sourcesRef.current) sourcesRef.current.open = true;
    setMethods((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((x) => x !== id) : prev) : [...prev, id],
    );
  };

  const capturePoster = async () => {
    const video = previewVideoRef.current;
    if (!video || video.seeking || video.readyState < 2) return;
    const at = video.currentTime;
    const id = ++captureId.current;
    setCapturing(true);
    const blob = await captureVideoFrameBlob(video);
    if (captureId.current !== id) return;
    setCapturing(false);
    if (blob) setPoster({ blob, at });
    else setUploadError('Couldn’t save this frame. Choose another moment.');
  };

  function clearVideo() {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    captureId.current++;
    setVideoUrl('');
    setSelectedFile(null);
    setPoster(null);
    setPlaying(false);
    setDecoding(false);
    setCapturing(false);
    setScrubSec(0);
    setDurationSec(0);
    setFileSha256(undefined);
    setHashingBytes(false);
    setUploadError(null);
    if (title === fileTitle(selectedFile)) setTitle('');
  }

  const handleVideoFile = async (file: File) => {
    setUploadError(null);
    if (file.size > MAX_COMMONS_VIDEO_BYTES) {
      setUploadError('This file is over 95 MiB. Choose a smaller copy.');
      return;
    }
    if (!file.size || !resolveAcceptedVideoContentType(file)) {
      setUploadError('Choose an MP4, MOV or WebM video.');
      return;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    captureId.current++;
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setSelectedFile(file);
    setPoster(null);
    setPlaying(false);
    setCapturing(false);
    setScrubSec(0);
    setDurationSec(0);
    setFileSha256(undefined);
    setDecoding(true);
    setVideoUrl(url);
    if (!title) setTitle(fileTitle(file));
    setHashingBytes(true);
    try {
      const digest = await computeFileBytesSha256(file);
      if (objectUrlRef.current === url) setFileSha256(digest);
    } catch {
      if (objectUrlRef.current === url) {
        clearVideo();
        setUploadError('Couldn’t read the whole file. Please choose it again.');
      }
    } finally {
      if (objectUrlRef.current === url) setHashingBytes(false);
    }
  };

  const handleLedgerImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseArchivalLedgerJson(text);
      if (parsed.sources.length > 0) {
        setArchivalSources((prev) => [...prev, ...parsed.sources]);
        setMethods((m) => (m.includes('archival') ? m : [...m, 'archival']));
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
    if (!newSourceTitle.trim() || !newSourceInst.trim() || !sourceLink.current?.reportValidity()) return;
    setSourceReminder(false);
    setMethods((m) => (m.includes('archival') ? m : [...m, 'archival']));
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
    if (!canSubmit || !selectedFile || !fileSha256) return;
    // Never silently drop a credit someone entered before collapsing the section.
    const sources = sourcesRef.current;
    if (sources && (newSourceTitle.trim() || newSourceInst.trim() || newSourceLink.trim())) {
      sources.open = true;
      setSourceReminder(true);
      requestAnimationFrame(() => {
        const fields = sources.querySelectorAll<HTMLInputElement>('.cf-add-source input');
        const next = Array.from(fields).find((field) => field.type === 'text' && !field.value.trim());
        if (next) next.focus();
        else if (sourceLink.current?.reportValidity())
          sources.querySelector<HTMLButtonElement>('.cf-add-source button')?.focus();
      });
      return;
    }
    previewVideoRef.current?.pause();
    const contentType = resolveAcceptedVideoContentType(selectedFile);
    if (!contentType) {
      setUploadError('Choose an MP4, MOV or WebM video.');
      return;
    }
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setSubmitting(true);
    setUploadError(null);
    setUploadPct(0);
    setUploadStage(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error('Sign in to The Commons to upload a film.');
      }

      const uploadedVideo = await uploadMediaToCloudflare({
        file: selectedFile,
        contentType,
        filename: selectedFile.name,
        accessToken,
        expectedSha256: fileSha256,
        signal: controller.signal,
        onProgress: (pct) => setUploadPct(pct),
      });

      setUploadPct(null);
      let permanentPosterUrl: string | undefined;
      const finalPosterBlob =
        poster?.blob ??
        (previewVideoRef.current ? await captureVideoFrameBlob(previewVideoRef.current) : null);
      if (finalPosterBlob) {
        setUploadStage('Saving poster frame…');
        const uploadedPoster = await uploadMediaToCloudflare({
          file: finalPosterBlob,
          contentType: 'image/jpeg',
          filename: `${selectedFile.name.replace(/\.[^.]+$/, '')}-poster.jpg`,
          accessToken,
          signal: controller.signal,
        });
        permanentPosterUrl = uploadedPoster.url;
      }

      const film: CommonsFilmAttachment = {
        videoUrl: uploadedVideo.url,
        ...(permanentPosterUrl ? { posterUrl: permanentPosterUrl } : {}),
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
        captionsNote: captionsNote.trim() || undefined,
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

      setUploadStage(coauthorHandle ? 'Requesting sign-off…' : 'Publishing…');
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
        invitedHandles:
          (replyPolicy === 'invited_only' || replyPolicy === 'people_and_invited_minds') && invitedHandles.length > 0
            ? invitedHandles
            : undefined,
      });

      onClose();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setUploadError('Upload cancelled.');
      } else {
        setUploadError(err instanceof Error ? err.message : 'Film upload failed. Please try again.');
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setSubmitting(false);
      setUploadPct(null);
      setUploadStage(null);
    }
  };

  return (
    <Sheet
      open={open}
      close={onClose}
      busy={submitting}
      focusInput={false}
      title="Publish a film"
      className="ch-film-editor"
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            event.target instanceof HTMLInputElement &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
          }
        }}
      >
        <div className="cf-scroll">
          <fieldset disabled={submitting}>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void handleVideoFile(file);
                event.currentTarget.value = '';
              }}
            />
            {!videoUrl ? (
              <button
                type="button"
                className="cf-drop"
                data-dragging={dragging || undefined}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (event.dataTransfer.types.includes('Files')) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  const file = event.dataTransfer.files[0];
                  if (file) void handleVideoFile(file);
                }}
              >
                <Film size={24} />
                <strong>{dragging ? 'Drop your video here' : 'Choose a video file'}</strong>
                <small>MP4, MOV or WebM · Up to 95 MiB</small>
              </button>
            ) : (
              <div className="cf-preview">
                <video
                  ref={previewVideoRef}
                  src={videoUrl}
                  muted
                  playsInline
                  aria-label="Film preview"
                  onLoadedMetadata={({ currentTarget: video }) => {
                    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) {
                      setDecoding(false);
                      setUploadError('This file has no playable video. Try a different export.');
                      return;
                    }
                    setDurationSec(video.duration);
                    setDims({ w: video.videoWidth, h: video.videoHeight });
                    video.currentTime = poster?.at ?? Math.min(1, video.duration * 0.2);
                  }}
                  onCanPlay={() => setDecoding(false)}
                  onTimeUpdate={({ currentTarget }) => setScrubSec(currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onSeeked={() => {
                    if (!poster) void capturePoster();
                  }}
                  onError={() => {
                    setDurationSec(0);
                    setDecoding(false);
                    setUploadError('This browser couldn’t play the file. Try a different export.');
                  }}
                />
                {durationSec > 0 && (
                  <div className="cf-scrub">
                    <button
                      type="button"
                      className="ch-icon"
                      aria-label={playing ? 'Pause preview' : 'Play preview'}
                      onClick={() => {
                        const video = previewVideoRef.current;
                        if (!video) return;
                        if (playing) video.pause();
                        else void video.play().catch(() => setUploadError('Couldn’t start the preview.'));
                      }}
                    >
                      {playing ? <Pause /> : <Play />}
                    </button>
                    <time>{formatReplayTimestamp(scrubSec)}</time>
                    <input
                      type="range"
                      min={0}
                      max={durationSec}
                      step={0.1}
                      value={scrubSec}
                      aria-label="Choose poster frame"
                      aria-valuetext={formatReplayTimestamp(scrubSec)}
                      onChange={(event) => {
                        const video = previewVideoRef.current;
                        if (!video) return;
                        video.pause();
                        video.currentTime = event.currentTarget.valueAsNumber;
                        setScrubSec(video.currentTime);
                      }}
                    />
                    <button
                      type="button"
                      disabled={savedPoster || capturing}
                      aria-live="polite"
                      onClick={() => {
                        previewVideoRef.current?.pause();
                        void capturePoster();
                      }}
                    >
                      {savedPoster ? (
                        <>
                          <Check size={14} /> Poster set
                        </>
                      ) : (
                        'Set poster'
                      )}
                    </button>
                  </div>
                )}
                <div className="cf-file">
                  <span
                    title={
                      fileSha256
                        ? selectedFile?.name + ' · ' + formatShortFingerprint(fileSha256)
                        : selectedFile?.name
                    }
                  >
                    {decoding || hashingBytes ? (
                      <CommonsProgress>{decoding ? 'Opening video…' : 'Checking file…'}</CommonsProgress>
                    ) : durationSec > 0 ? (
                      <>
                        {dims.w} × {dims.h} · {formatFilmDuration(durationSec)}
                      </>
                    ) : (
                      selectedFile?.name
                    )}
                  </span>
                  <button type="button" onClick={clearVideo}>
                    Change file
                  </button>
                </div>
              </div>
            )}

            <input
              className="cf-title"
              type="text"
              aria-label="Film title"
              placeholder="Film title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
            <textarea
              className="cf-note"
              rows={2}
              aria-label="Film description"
              placeholder="Add a note about the film…"
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />

            <details>
              <summary>
                How it was made
                <span title={methods.map((method) => methodLabels[method]).join(', ')}>
                  {methodLabels[methods[0]]}
                  {methods.length > 1 && ' + ' + (methods.length - 1) + ' more'}
                </span>
                <ChevronDown />
              </summary>
              <div className="cf-section">
                <div role="group" aria-label="Creation methods" className="cf-methods">
                  {CREATION_METHOD_OPTIONS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      aria-pressed={methods.includes(id)}
                      onClick={() => toggleMethod(id)}
                    >
                      {methodLabels[id]}
                    </button>
                  ))}
                </div>
                <div className="cf-checks">
                  <label>
                    <input
                      type="checkbox"
                      checked={hasSyntheticVoice}
                      onChange={(e) => setHasSyntheticVoice(e.target.checked)}
                    />{' '}
                    Synthetic voice
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={containsRecreations}
                      onChange={(e) => setContainsRecreations(e.target.checked)}
                    />{' '}
                    Recreated scenes
                  </label>
                </div>
                {containsRecreations && (
                  <input
                    type="text"
                    aria-label="Recreated scenes"
                    placeholder="Which scenes were recreated?"
                    value={recreationNote}
                    onChange={(e) => setRecreationNote(e.target.value)}
                  />
                )}
                {hasGenAi && (
                  <input
                    type="text"
                    aria-label="AI model or tool"
                    placeholder="Which model or tool did you use?"
                    value={aiModelUsed}
                    onChange={(e) => setAiModelUsed(e.target.value)}
                  />
                )}
                <textarea
                  rows={2}
                  aria-label="Your process"
                  placeholder="Describe your process (optional)"
                  value={declaredProcess}
                  onChange={(e) => setDeclaredProcess(e.target.value)}
                />
                <input
                  type="text"
                  aria-label="Captions or audio note"
                  placeholder="Captions, subtitles, or audio description note (optional)"
                  value={captionsNote}
                  onChange={(e) => setCaptionsNote(e.target.value)}
                />
              </div>
            </details>

            <details ref={sourcesRef}>
              <summary>
                Archival sources
                <span>{archivalSources.length ? archivalSources.length + ' added' : 'Add or import'}</span>
                <ChevronDown />
              </summary>
              <div className="cf-section">
                <button type="button" className="cf-import" onClick={() => ledgerInputRef.current?.click()}>
                  <FileJson size={16} /> Import ledger.json or manifest
                </button>
                <input
                  ref={ledgerInputRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) void handleLedgerImport(file);
                    event.currentTarget.value = '';
                  }}
                />
                {ledgerMessage && <small role="status">{ledgerMessage}</small>}
                {archivalSources.map((source, index) => (
                  <div key={index} className="cf-source">
                    <span>
                      {source.title} · {source.institution}
                    </span>
                    <button
                      type="button"
                      className="ch-icon"
                      aria-label={'Remove ' + source.title}
                      onClick={() => setArchivalSources((prev) => prev.filter((_, i) => i !== index))}
                    >
                      <X />
                    </button>
                  </div>
                ))}
                {sourceReminder && <p role="alert">Add this source or clear the fields before publishing.</p>}
                <div
                  className="cf-add-source"
                  onChange={() => setSourceReminder(false)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      addManualSource();
                    }
                  }}
                >
                  <input
                    type="text"
                    aria-label="Source title"
                    placeholder="Source title"
                    value={newSourceTitle}
                    onChange={(e) => setNewSourceTitle(e.target.value)}
                  />
                  <input
                    type="text"
                    aria-label="Archive or institution"
                    placeholder="Archive or institution"
                    value={newSourceInst}
                    onChange={(e) => setNewSourceInst(e.target.value)}
                  />
                  <input
                    ref={sourceLink}
                    type="url"
                    pattern="https?://.+"
                    title="Enter an http or https link."
                    aria-label="Source link"
                    placeholder="Link (optional)"
                    value={newSourceLink}
                    onChange={(e) => setNewSourceLink(e.target.value)}
                  />
                  <button
                    type="button"
                    className="ch-secondary"
                    disabled={!newSourceTitle.trim() || !newSourceInst.trim()}
                    onClick={addManualSource}
                  >
                    <Plus size={15} /> Add source
                  </button>
                </div>
              </div>
            </details>

            <details>
              <summary>
                Credits &amp; replies
                <span>
                  {coauthorHandle ? '@' + coauthorHandle + ' · ' : ''}
                  {activePolicy.label}
                </span>
                <ChevronDown />
              </summary>
              <div className="cf-section">
                <select
                  aria-label="Invite a co-author"
                  value={coauthorHandle}
                  onChange={(e) => setCoauthorHandle(e.target.value)}
                >
                  <option value="">Solo as {viewer.displayName}</option>
                  {participants.map((p) => (
                    <option key={p.handle} value={p.handle}>
                      Invite {p.displayName}
                    </option>
                  ))}
                </select>
                <Menu.Root>
                  <Menu.Trigger className="cf-policy">
                    Replies · {activePolicy.label} <ChevronDown size={16} />
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content
                      className="ch-menu cf-policy-menu"
                      align="start"
                      collisionPadding={12}
                      sideOffset={6}
                    >
                      <Menu.RadioGroup
                        value={replyPolicy}
                        onValueChange={(value) => setReplyPolicy(value as CommonsReplyPolicy)}
                      >
                        {REPLY_POLICIES.map(({ value, label, note }) => (
                          <Menu.RadioItem key={value} value={value}>
                            <span>
                              {label}
                              <small>{note}</small>
                            </span>
                            <Menu.ItemIndicator>
                              <Check />
                            </Menu.ItemIndicator>
                          </Menu.RadioItem>
                        ))}
                      </Menu.RadioGroup>
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
                {(replyPolicy === 'invited_only' || replyPolicy === 'people_and_invited_minds') && (
                  <div className="cf-methods" role="group" aria-label="Invite participants to reply">
                    {participants.length ? (
                      participants.map((p) => (
                        <button
                          key={p.handle}
                          type="button"
                          aria-pressed={invitedHandles.includes(p.handle)}
                          onClick={() =>
                            setInvitedHandles((cur) =>
                              cur.includes(p.handle) ? cur.filter((h) => h !== p.handle) : [...cur, p.handle],
                            )
                          }
                        >
                          {p.displayName}
                        </button>
                      ))
                    ) : (
                      <small>No one is available to invite yet.</small>
                    )}
                  </div>
                )}
              </div>
            </details>
          </fieldset>
        </div>
        <footer>
          {uploadError && <p role="alert">{uploadError}</p>}
          <div>
            {submitting ? (
              <>
                <div role="status" className="cf-upload">
                  {uploadPct !== null ? (
                    <>
                      <span>Uploading · {uploadPct}%</span>
                      <progress aria-label="Film upload" max={100} value={uploadPct} />
                    </>
                  ) : (
                    <CommonsProgress>{uploadStage}</CommonsProgress>
                  )}
                </div>
                <button
                  type="button"
                  className="ch-secondary"
                  onClick={() => uploadAbortRef.current?.abort()}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <span>{coauthorHandle ? 'With @' + coauthorHandle : 'Posting as ' + viewer.displayName}</span>
                <button type="submit" className="ch-primary" disabled={!canSubmit}>
                  {coauthorHandle ? 'Request sign-off' : 'Publish film'}
                </button>
              </>
            )}
          </div>
        </footer>
      </form>
    </Sheet>
  );
}
