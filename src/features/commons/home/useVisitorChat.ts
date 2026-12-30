import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ensureGuideSession } from '@/lib/guestChat';
import { useLucaGuideStore } from '@/stores/lucaGuideStore';
import { useSidebarStore } from '@/stores/sidebarStore';

/** A visitor's Chat: the same door as the home page box. It opens the Guide, never the sign-in page. */
export function useVisitorChat() {
  const navigate = useNavigate();
  const going = useRef(false);
  const [opening, setOpening] = useState(false);

  async function openGuide() {
    if (going.current) return;
    going.current = true;
    setOpening(true);
    try {
      await ensureGuideSession();
      useSidebarStore.getState().setVisible(false);
      useLucaGuideStore.getState().setOpen(true);
      navigate('/chat?guide=1');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the Polyphonic Guide right now.');
    } finally {
      going.current = false;
      setOpening(false);
    }
  }

  return { openGuide, opening };
}
