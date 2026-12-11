import React from 'react';
import { ImagePlus } from 'lucide-react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

interface Props {
  visible: boolean;
  text?: string;
}

export default function AttachmentDropOverlay({ visible, text = 'Drop files to attach' }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';

  if (isDesktopShell) {
    return (
      <div
        className="drag-overlay drag-overlay--desktop"
        data-visible={visible ? 'true' : undefined}
        aria-hidden={!visible}
      >
        <div className="drag-overlay__frame">
          <span className="drag-overlay__icon" aria-hidden="true">
            <ImagePlus size={24} strokeWidth={1.6} />
          </span>
          <span className="drag-overlay-text">{text}</span>
          <span className="drag-overlay__sub">Photos, videos, audio, and documents</span>
        </div>
      </div>
    );
  }

  return (
    <div className="drag-overlay" data-visible={visible ? 'true' : undefined} aria-hidden={!visible}>
      <span className="drag-overlay-text">{text}</span>
    </div>
  );
}
