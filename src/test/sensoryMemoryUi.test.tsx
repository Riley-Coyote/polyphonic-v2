import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAttachmentStore } from '@/stores/attachmentStore';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useThreadStore } from '@/stores/threadStore';
import type { SensoryMemoryItem } from '@/features/sensory-memory/types';

const mockUploadChatAttachment = vi.fn();
const mockCancelChatAttachment = vi.fn();
vi.mock('@/lib/attachmentApi', () => ({
  uploadChatAttachment: (...args: unknown[]) => mockUploadChatAttachment(...args),
  cancelChatAttachment: (...args: unknown[]) => mockCancelChatAttachment(...args),
}));

const mockListSensoryMemories = vi.fn();
const mockSignSensoryMemoryUrl = vi.fn();
const mockDeleteSensoryMemory = vi.fn();
const mockRecordVoiceNoteMemory = vi.fn();
vi.mock('@/features/sensory-memory/api', () => ({
  listSensoryMemories: (...args: unknown[]) => mockListSensoryMemories(...args),
  signSensoryMemoryUrl: (...args: unknown[]) => mockSignSensoryMemoryUrl(...args),
  deleteSensoryMemory: (...args: unknown[]) => mockDeleteSensoryMemory(...args),
  recordVoiceNoteMemory: (...args: unknown[]) => mockRecordVoiceNoteMemory(...args),
}));

import { Composer } from '@/components/composer/Composer';
import { SensoryAudioPlayer } from '@/features/sensory-memory/SensoryAudioPlayer';
import { SensoryMemoryGallery } from '@/features/sensory-memory/SensoryMemoryGallery';
import { SensoryMemoryLightbox } from '@/features/sensory-memory/SensoryMemoryLightbox';
import { VoiceNoteRecorder } from '@/features/sensory-memory/VoiceNoteRecorder';

function makeItem(overrides: Partial<SensoryMemoryItem> = {}): SensoryMemoryItem {
  return {
    id: overrides.id ?? 'sm-1',
    user_id: overrides.user_id ?? 'u-1',
    agent_id: overrides.agent_id ?? 'luca',
    modality: overrides.modality ?? 'image',
    attachment_id: null,
    has_thumbnail: overrides.has_thumbnail ?? false,
    mime_type: overrides.mime_type ?? 'image/png',
    byte_size: 2048,
    width: 800,
    height: 600,
    duration_seconds: overrides.duration_seconds ?? null,
    sha256: null,
    perceptual_summary: overrides.perceptual_summary ?? 'Evening cedar desk with brass calipers.',
    transcript: overrides.transcript ?? null,
    sensory_tags: overrides.sensory_tags ?? ['desk', 'cedar'],
    emotional_tone: overrides.emotional_tone ?? 'calm',
    source_kind: overrides.source_kind ?? 'chat_attachment',
    source_thread_id: null,
    source_message_id: null,
    source_ref: null,
    untrusted_origin: overrides.untrusted_origin ?? false,
    metadata: {},
    strength: 0.8,
    accessibility: 1,
    last_accessed_at: null,
    created_at: '2026-12-19T12:00:00.000Z',
    linked_engrams: overrides.linked_engrams ?? [],
  };
}

class FakeMediaRecorder {
  static isTypeSupported = vi.fn(() => false);
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/ogg;codecs=opus';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  requestData = vi.fn(() => {
    this.ondataavailable?.({ data: new Blob(['OggS-audio'], { type: 'audio/ogg' }) });
  });
  start = vi.fn(() => {
    this.state = 'recording';
  });
  stop = vi.fn(() => {
    this.state = 'inactive';
    this.onstop?.();
  });
}

describe('Sensory Memory UI — VoiceNoteRecorder & Composer mount', () => {
  const stopTrack = vi.fn();
  const origMediaRecorder = globalThis.MediaRecorder;
  const origMediaDevices = navigator.mediaDevices;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  const origResizeObserver = globalThis.ResizeObserver;
  let pauseSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useAttachmentStore.getState().clear();
    useThreadStore.setState({ currentThreadId: 'thread-1', threads: [] } as never);
    useShellVersionStore.setState({ version: 'desktop' } as never);

    Object.defineProperty(globalThis, 'MediaRecorder', {
      configurable: true,
      writable: true,
      value: FakeMediaRecorder,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopTrack }],
        })),
      },
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    });
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:voice-preview-1');
    URL.revokeObjectURL = vi.fn();
    mockUploadChatAttachment.mockResolvedValue({
      id: 'att-remote-1',
      kind: 'audio',
      status: 'ready',
      preview: { url: 'https://signed.example/audio.ogg' },
    });
    mockCancelChatAttachment.mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'MediaRecorder', {
      configurable: true,
      writable: true,
      value: origMediaRecorder,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
    pauseSpy?.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: origResizeObserver,
    });
  });

  it('records audio, syncs actual recorder.mimeType extension, resets on send, and reports skipped/failed Keep honestly', async () => {
    render(<VoiceNoteRecorder />);

    const recordBtn = screen.getByTestId('voice-note-record-btn');
    fireEvent.click(recordBtn);

    await waitFor(() => {
      expect(screen.getByTestId('voice-note-tray')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Finish recording voice note' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Finish recording voice note' }));

    await waitFor(() => {
      expect(screen.getByText('Ready to send')).toBeInTheDocument();
    });

    // Must sync file extension & MIME to actual `recorder.mimeType` (`audio/ogg;codecs=opus` -> `.ogg`)
    expect(mockUploadChatAttachment).toHaveBeenCalledTimes(1);
    const uploadedFile = mockUploadChatAttachment.mock.calls[0][0] as File;
    expect(uploadedFile.name).toMatch(/\.ogg$/);
    expect(uploadedFile.type).toBe('audio/ogg');
    expect(useAttachmentStore.getState().pending).toHaveLength(1);
    expect(stopTrack).toHaveBeenCalled();

    // Credit-chat skipped response must NOT falsely display "Kept"
    mockRecordVoiceNoteMemory.mockResolvedValueOnce({
      ok: true,
      skipped: true,
      skip_reason: 'credit_chat_isolated',
    });
    fireEvent.click(screen.getByRole('button', { name: /Keep/i }));
    await waitFor(() => {
      expect(screen.getByText(/Credit chats stay isolated/i)).toBeInTheDocument();
    });
    expect(screen.queryByText('Kept')).not.toBeInTheDocument();

    // Real persisted response displays "Kept"
    mockRecordVoiceNoteMemory.mockResolvedValueOnce({
      ok: true,
      sensory_memory_id: 'sm-voice-1',
    });
    fireEvent.click(screen.getByRole('button', { name: /Keep/i }));
    await waitFor(() => {
      expect(screen.getByText('Kept')).toBeInTheDocument();
    });

    // Clearing pending attachments (on message send) resets tray cleanly & revokes object URL
    act(() => {
      useAttachmentStore.getState().clear();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('voice-note-tray')).not.toBeInTheDocument();
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:voice-preview-1');
  });

  it('cleans up previous attachment when re-recording from ready state', async () => {
    render(<VoiceNoteRecorder />);

    fireEvent.click(screen.getByTestId('voice-note-record-btn'));
    await waitFor(() => expect(screen.getByTestId('voice-note-tray')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Finish recording voice note' }));
    await waitFor(() => expect(screen.getByText('Ready to send')).toBeInTheDocument());
    expect(useAttachmentStore.getState().pending).toHaveLength(1);

    // Clicking record again removes the prior draft instead of orphaning it
    fireEvent.click(screen.getByTestId('voice-note-record-btn'));
    await waitFor(() => expect(mockCancelChatAttachment).toHaveBeenCalledWith('att-remote-1'));
    expect(useAttachmentStore.getState().pending).toHaveLength(0);
  });

  it('mounts VoiceNoteRecorder in desktop Composer even when trailing prop is omitted', async () => {
    render(
      <Composer
        value=""
        onChange={() => {}}
        onSend={() => {}}
        ariaLabel="Message Luca"
        sendLabel="Send"
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('voice-note-record-btn')).toBeInTheDocument();
    });
  });
});

describe('Sensory Memory UI — Gallery, Lightbox portal, and AudioPlayer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignSensoryMemoryUrl.mockResolvedValue({
      url: 'https://signed.example/media-1',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      ttlSeconds: 600,
      variant: 'original',
    });
    mockDeleteSensoryMemory.mockResolvedValue(undefined);
  });

  it('ignores stale out-of-order filter responses and respects isPreview mode', async () => {
    const { rerender } = render(
      <SensoryMemoryGallery agentId="luca" agentName="Luca" isPreview={true} />,
    );
    expect(screen.getByText(/Sign in to browse photos, sketches, and voice notes/i)).toBeInTheDocument();
    expect(mockListSensoryMemories).not.toHaveBeenCalled();

    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;
    mockListSensoryMemories
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    rerender(<SensoryMemoryGallery agentId="luca" agentName="Luca" isPreview={false} />);
    fireEvent.click(screen.getByTestId('sensory-filter-audio'));

    // Second (Voice & Audio) resolves FIRST; first (All) resolves LATE and must be discarded
    await act(async () => {
      resolveSecond({
        items: [makeItem({ id: 'voice-win', modality: 'voice_note', perceptual_summary: 'Acoustic note' })],
        total: 1,
        macMemoryMode: false,
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId('sensory-tile-voice-win')).toBeInTheDocument();
    });

    await act(async () => {
      resolveFirst({
        items: [makeItem({ id: 'stale-photo', modality: 'image', perceptual_summary: 'Stale photo' })],
        total: 1,
        macMemoryMode: false,
      });
    });
    expect(screen.getByTestId('sensory-tile-voice-win')).toBeInTheDocument();
    expect(screen.queryByTestId('sensory-tile-stale-photo')).not.toBeInTheDocument();
  });

  it('portals Lightbox to document.body, stops Escape propagation, handles static linked engrams, and confirms delete', async () => {
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    const parentEsc = vi.fn();
    window.addEventListener('keydown', parentEsc);

    const item = makeItem({
      id: 'sm-portal-1',
      perceptual_summary: 'Sunlit drafting table.',
      sensory_tags: ['drafting', 'sunlight'],
      linked_engrams: [
        {
          engram_id: 'eng-1',
          relation: 'depicts',
          content: 'Working on studio desk layout',
          engram_type: 'episodic',
          created_at: '2026-12-19T12:00:00.000Z',
        },
      ],
    });

    const { container } = render(
      <SensoryMemoryLightbox item={item} onClose={onClose} onDeleted={onDeleted} />,
    );

    // Must portal to document.body rather than staying inside container
    const backdrop = screen.getByTestId('sensory-memory-lightbox');
    expect(container.contains(backdrop)).toBe(false);
    expect(document.body.contains(backdrop)).toBe(true);
    expect(backdrop.classList.contains('poly-sensory')).toBe(true);

    // Without onOpenEngram, linked engram is rendered as static non-button text
    expect(screen.getByText('Working on studio desk layout').tagName).toBe('DIV');

    // Escape closes lightbox without propagating to parent bubble listener
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(parentEsc).not.toHaveBeenCalled();
    window.removeEventListener('keydown', parentEsc);

    // Delete requires explicit confirmation step
    fireEvent.click(screen.getByTestId('sensory-delete-btn'));
    fireEvent.click(screen.getByTestId('sensory-delete-confirm'));
    await waitFor(() => {
      expect(mockDeleteSensoryMemory).toHaveBeenCalledWith('sm-portal-1');
      expect(onDeleted).toHaveBeenCalledWith('sm-portal-1');
    });
  });

  it('signs audio URL on demand, renders transcript, and refreshes URL after playback error', async () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    render(
      <SensoryAudioPlayer
        sensoryMemoryId="sm-audio-1"
        durationSeconds={42}
        transcript="Check the cedar varnish tomorrow."
      />,
    );

    expect(screen.getByText('Check the cedar varnish tomorrow.')).toBeInTheDocument();
    expect(mockSignSensoryMemoryUrl).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Play voice memory' }));
    await waitFor(() => {
      expect(mockSignSensoryMemoryUrl).toHaveBeenCalledWith('sm-audio-1', 'original');
    });

    // Simulate expired/broken URL triggering <audio onError>
    const audioEl = document.querySelector('audio')!;
    fireEvent.error(audioEl);
    await waitFor(() => {
      expect(screen.getByText(/Audio playback interrupted/i)).toBeInTheDocument();
    });

    // Clicking play again re-fetches a fresh signed URL
    fireEvent.click(screen.getByRole('button', { name: 'Play voice memory' }));
    await waitFor(() => {
      expect(mockSignSensoryMemoryUrl).toHaveBeenCalledTimes(2);
    });
    playSpy.mockRestore();
  });
});
