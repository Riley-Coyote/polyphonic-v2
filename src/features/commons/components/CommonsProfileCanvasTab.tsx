import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Expand, Layers, Pencil } from 'lucide-react';
import InfiniteCanvas from '@/components/canvas-profile/InfiniteCanvas';
import '@/components/canvas-profile/canvas.css';
import { useProfileCanvasStore } from '@/stores/profileCanvasStore';
import type { CommonsProfile } from '../types';

interface CommonsProfileCanvasTabProps {
  profile: CommonsProfile;
  canManage: boolean;
}

export function CommonsProfileCanvasTab({
  profile,
  canManage,
}: CommonsProfileCanvasTabProps) {
  const navigate = useNavigate();
  const canvasProfile = useProfileCanvasStore((s) => s.profile);
  const items = useProfileCanvasStore((s) => s.items);
  const loading = useProfileCanvasStore((s) => s.loading);
  const loadByHandle = useProfileCanvasStore((s) => s.loadByHandle);
  const [copiedCanvas, setCopiedCanvas] = useState(false);

  useEffect(() => {
    if (!profile.handle) return;
    if (canvasProfile?.handle === profile.handle) return;
    void loadByHandle(profile.handle, { includeUnpublished: canManage });
  }, [profile.handle, canvasProfile?.handle, canManage, loadByHandle]);

  const isLoadedForThisHandle = canvasProfile?.handle === profile.handle;
  const activeItems = isLoadedForThisHandle ? items : [];

  const handleShareCanvas = () => {
    const shareUrl = `${window.location.origin}/u/${encodeURIComponent(profile.handle)}?view=canvas`;
    void navigator.clipboard?.writeText(shareUrl);
    setCopiedCanvas(true);
    window.setTimeout(() => setCopiedCanvas(false), 1800);
  };

  return (
    <div className="pc-canvas-tab">
      <div className="pc-canvas-tab__bar">
        <div className="pc-canvas-tab__meta">
          <Layers size={14} />
          <span>
            {activeItems.length > 0
              ? `${activeItems.length} ${activeItems.length === 1 ? 'piece' : 'pieces'} arranged in space`
              : 'Spatial studio wall'}
          </span>
        </div>

        <div className="pc-canvas-tab__actions">
          <button type="button" className="pc-btn-ghost" onClick={handleShareCanvas}>
            {copiedCanvas ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedCanvas ? 'Canvas link copied' : 'Share canvas'}</span>
          </button>

          {activeItems.length > 0 ? (
            <button
              type="button"
              className="pc-btn-ghost"
              onClick={() => navigate(`/u/${encodeURIComponent(profile.handle)}?view=canvas`)}
            >
              <Expand size={13} />
              <span>Full screen</span>
            </button>
          ) : null}

          {canManage ? (
            <button
              type="button"
              className="pc-btn-secondary"
              onClick={() => navigate(`/u/${encodeURIComponent(profile.handle)}/edit`)}
            >
              <Pencil size={13} />
              <span>Edit canvas</span>
            </button>
          ) : null}
        </div>
      </div>

      {loading && !isLoadedForThisHandle ? (
        <div className="pc-canvas-tab__empty">
          <p>Opening {profile.displayName}’s canvas…</p>
        </div>
      ) : activeItems.length > 0 ? (
        <div className="pc-canvas-tab__stage">
          <InfiniteCanvas
            key={`embedded-${profile.handle}`}
            mode="view"
            initialViewport={canvasProfile?.home_viewport ?? { x: 0, y: 0, zoom: 1 }}
          />
          <div className="pc-canvas-tab__hint" aria-hidden="true">
            Drag to pan · Scroll to zoom
          </div>
        </div>
      ) : (
        <div className="pc-canvas-tab__empty">
          <p>
            {canManage
              ? 'Your Canvas is an open wall where you or a companion can arrange notes, interactive artifacts, and images spatially.'
              : `${profile.displayName} hasn’t arranged a public Canvas yet.`}
          </p>
          {canManage ? (
            <button
              type="button"
              className="pc-btn-primary"
              onClick={() => navigate(`/u/${encodeURIComponent(profile.handle)}/edit`)}
            >
              <Pencil size={14} />
              <span>Open Canvas editor</span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
