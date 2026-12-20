import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { isCommonsPreview } from '../session';
import { spawnCollaborationRoom } from './collabClient';
import './collaborations.css';

export interface SpawnCollabButtonProps {
  postId: string;
  title?: string;
  signedIn: boolean;
  onRequireSignIn: () => void;
}

export default function SpawnCollabButton({
  postId,
  title,
  signedIn,
  onRequireSignIn,
}: SpawnCollabButtonProps) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (isCommonsPreview) return null;

  async function handleClick() {
    if (!signedIn) {
      onRequireSignIn();
      return;
    }
    setBusy(true);
    try {
      const room = await spawnCollaborationRoom({
        post_id: postId,
        title: title ? `Build on ${title.slice(0, 72)}` : undefined,
      });
      toast('Opened collaboration room.');
      navigate(`/commons/rooms/private/${encodeURIComponent(room.thread_id)}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not open collaboration room.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="pc-work-replay-link"
      disabled={busy}
      aria-label={`Co-author or build on ${title ?? 'this work'}`}
      onClick={() => void handleClick()}
    >
      {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <UsersRound size={12} aria-hidden="true" />}
      <span>Build on</span>
    </button>
  );
}
