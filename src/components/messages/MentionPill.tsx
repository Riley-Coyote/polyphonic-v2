import React from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';

interface Props {
  agent: string;
  children?: React.ReactNode;
}

export default function MentionPill({ agent, children }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  return (
    <span className={isDesktopShell ? 'input-mention poly-mention-pill' : 'input-mention'} data-agent={agent}>
      {children ?? `@${agent}`}
    </span>
  );
}
