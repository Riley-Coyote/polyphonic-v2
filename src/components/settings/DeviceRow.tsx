import React from 'react';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { useIsMobile } from '@/hooks/use-mobile';

/* ======================================================================
   DeviceRow — compact row for a connected runtime in the devices list.

   Status: 'online' | 'offline' | 'revoked'
   ====================================================================== */

type DeviceStatus = 'online' | 'offline' | 'revoked';

interface DeviceRowProps {
  name: string;
  platform?: string | null; // "macOS · M4 Max"
  lastSeen?: string | null; // "just now", "4h ago", "12d ago"
  status: DeviceStatus;
  version?: string | null; // "0.4.2"
  isDefault?: boolean;
  actionLabel?: string;
  onAction?: () => void; // ⋯ menu trigger or revoke action
}

export function DeviceRow({
  name,
  platform,
  lastSeen,
  status,
  version,
  isDefault,
  actionLabel = 'Device options',
  onAction,
}: DeviceRowProps) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  const isMobile = useIsMobile();
  const statusColor =
    status === 'online'
      ? 'var(--green-accent)'
      : status === 'revoked'
      ? 'var(--red-accent)'
      : 'var(--text-soft)';

  const statusLabel =
    status === 'online' ? 'Online' : status === 'revoked' ? 'Revoked' : 'Offline';

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: isMobile
          ? (onAction ? '28px minmax(0, 1fr) auto' : '28px minmax(0, 1fr)')
          : (onAction ? '28px minmax(0, 1fr) 90px 80px 28px' : '28px minmax(0, 1fr) 90px 80px'),
        gap: isMobile ? 12 : 16,
        alignItems: 'center',
        padding: isMobile ? '14px 4px' : '14px 16px',
        margin: isMobile ? 0 : '0 -16px',
        borderBottom: isDesktopShell ? '0.5px solid hsl(var(--mn-ink) / 0.08)' : '1px solid var(--hairline)',
        borderRadius: 'var(--radius-md)',
        transition: 'background var(--dur-fast) var(--ease-out)',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = 'var(--overlay-hover)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent';
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: 28,
          height: 28,
          borderRadius: 7,
          background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-2)',
          border: isDesktopShell ? 'none' : '1px solid var(--hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'var(--font-mono)',
          fontSize: 12,
          color: 'var(--text-soft)',
        }}
      >
        ⌘
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          minWidth: 0,
        }}
      >
        <div
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--settings-body-size)',
            fontWeight: 'var(--weight-medium)',
            color: 'var(--ink)',
            letterSpacing: 'var(--track-body-tight)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
          {isDefault && (
            <span
              style={{
                padding: '2px 7px',
                fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
                fontSize: isDesktopShell ? 11 : 8.5,
                fontWeight: 'var(--weight-medium)',
                color: 'var(--text-secondary)',
                letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
                textTransform: isDesktopShell ? 'none' : 'uppercase',
                background: isDesktopShell ? 'hsl(var(--mn-raised))' : 'var(--surface-2)',
                border: isDesktopShell ? 'none' : '1px solid var(--hairline)',
                borderRadius: 999,
                flexShrink: 0,
              }}
            >
              Default
            </span>
          )}
        </div>
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 10,
            color: 'var(--text-soft)',
            letterSpacing: 'var(--track-body-tight)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span>
            {platform ? `${platform}` : ''}
            {platform && lastSeen ? ' · ' : ''}
            {lastSeen ? `last seen ${lastSeen}` : ''}
          </span>
          {isMobile && (
            <>
              <span
                style={{
                  fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
                  fontSize: isDesktopShell ? 11 : 9.5,
                  fontWeight: 'var(--weight-medium)',
                  color: statusColor,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: '50%',
                    background: statusColor,
                  }}
                />
                {statusLabel}
              </span>
              {version ? <span>· v {version}</span> : null}
            </>
          )}
        </div>
      </div>

      {!isMobile && (
        <>
          <span
            style={{
              fontFamily: isDesktopShell ? 'var(--font-ui)' : 'var(--font-mono)',
              fontSize: isDesktopShell ? 12 : 9.5,
              fontWeight: 'var(--weight-medium)',
              color: statusColor,
              letterSpacing: isDesktopShell ? '-0.004em' : 'var(--track-folio)',
              textTransform: isDesktopShell ? 'none' : 'uppercase',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: statusColor,
              }}
            />
            {statusLabel}
          </span>

          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 10,
              color: 'var(--text-tertiary)',
              letterSpacing: 'var(--track-body-tight)',
              textAlign: 'right',
            }}
          >
            {version ? `v ${version}` : ''}
          </span>
        </>
      )}

      {onAction ? (
        <button
          type="button"
          onClick={onAction}
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 14,
            color: 'var(--text-tertiary)',
            background: 'transparent',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            width: 28,
            height: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 4,
            transition: 'color var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--ink)';
            e.currentTarget.style.background = 'var(--overlay-hover)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--text-tertiary)';
            e.currentTarget.style.background = 'transparent';
          }}
          aria-label={actionLabel}
        >
          ⋯
        </button>
      ) : null}
    </div>
  );
}
