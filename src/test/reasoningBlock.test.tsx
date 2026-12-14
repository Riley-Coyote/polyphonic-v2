// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReasoningBlock } from '@/components/messages/ReasoningBlock';

describe('ReasoningBlock', () => {
  it('does not render a hollow completed disclosure for startup-only activity', () => {
    const { container } = render(
      <ReasoningBlock content={'— Agent activity —\nPreparing Luca.'} state="complete" />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('expands real reasoning with an accessible button', () => {
    render(<ReasoningBlock content="Weighing the two possible interpretations." state="complete" />);
    const trigger = screen.getByRole('button', { name: 'Thought' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Weighing the two possible interpretations.')).toBeVisible();
  });

  it('labels meaningful tool activity without calling it reasoning prose', () => {
    render(
      <ReasoningBlock
        content={'— Agent activity —\nPreparing Luca.\nUsing cloud workspace.\ncloud workspace finished: ok'}
        state="complete"
      />,
    );
    expect(screen.getByRole('button', { name: '2 steps' })).toBeInTheDocument();
  });
});
