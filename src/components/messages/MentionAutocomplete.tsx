import React from 'react';
import { AgentOrb } from '@/components/shell/AgentOrb';
import { useShellVersionStore } from '@/stores/shellVersionStore';

interface Option {
  agent: string;
  label: string;
  role?: string;
  working?: boolean;
}

interface Props {
  options: Option[];
  highlighted: number;
  onSelect: (agent: string) => void;
  onHover: (idx: number) => void;
}

export default function MentionAutocomplete({ options, highlighted, onSelect, onHover }: Props) {
  const isDesktopShell = useShellVersionStore((s) => s.version) === 'desktop';
  if (options.length === 0) return null;

  if (isDesktopShell) {
    return (
      <div className="poly-cmp-palette" role="listbox" aria-label="Mention agent" data-kind="mention">
        <div className="poly-cmp-palette__list">
          {options.map((opt, i) => {
            const active = i === highlighted;
            return (
              <button
                key={opt.agent}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={active}
                className="poly-cmp-palette__item"
                data-agent={opt.agent}
                data-highlighted={active ? 'true' : undefined}
                onMouseEnter={() => onHover(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(opt.agent);
                }}
              >
                <span className="poly-cmp-palette__icon" aria-hidden="true">
                  <AgentOrb residentKey={opt.agent} size={18} working={opt.working} />
                </span>
                <span className="poly-cmp-palette__body">
                  <span className="poly-cmp-palette__title">
                    {opt.label}
                    {opt.working ? <span className="poly-cmp-palette__live-dot" aria-hidden="true" /> : null}
                  </span>
                  {opt.role ? <span className="poly-cmp-palette__desc">{opt.role}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="mention-dropdown" role="listbox" aria-label="Mention agent">
      {options.map((opt, i) => (
        <button
          key={opt.agent}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={i === highlighted}
          className="mention-option"
          data-agent={opt.agent}
          data-highlighted={i === highlighted ? 'true' : undefined}
          onMouseEnter={() => onHover(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(opt.agent);
          }}
        >
          <span className="mention-option-dot" aria-hidden="true" />
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}
