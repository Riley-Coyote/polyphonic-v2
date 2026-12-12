import React from 'react';
import '@/styles/shell-messaging-wave2.css';

export function ConnectionBanner({
  isOnline,
  reconnecting,
}: {
  isOnline: boolean;
  reconnecting: boolean;
}) {
  if (isOnline && !reconnecting) return null;

  const state = !isOnline ? 'offline' : 'reconnecting';
  const text = !isOnline
    ? 'You’re offline — new messages will pause until you reconnect.'
    : 'Reconnecting and catching up…';

  return (
    <div className="poly-connection-banner" data-state={state} role="status" aria-live="polite">
      <span className="poly-connection-banner__dot" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
