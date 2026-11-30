import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { getMacStatus, macStatusSentence } from '@/lib/mnemosMacBridge';

/** Quiet line above the composer when memory lives on an unreachable Mac. */
export default function MacMemoryNotice() {
  const user = useAuthStore((s) => s.user);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('memory_settings')
        .select('memory_location')
        .eq('user_id', user.id)
        .maybeSingle();
      if (cancelled || data?.memory_location !== 'mac') return setText(null);
      const status = await getMacStatus(user.id);
      if (!cancelled) setText(macStatusSentence(status));
    })();
    return () => { cancelled = true; };
  }, [user]);
  if (!text) return null;
  return (
    <div role="status" style={{ maxWidth: 'var(--thread-measure, 720px)', margin: '0 auto 8px', fontSize: 12.5, color: 'var(--text-tertiary)', textAlign: 'center' }}>
      {text}
    </div>
  );
}
