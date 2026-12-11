import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useShellVersionStore } from '@/stores/shellVersionStore';
import { MediaGalleryGrid } from '@/components/messages/MediaGalleryGrid';
import type { MediaLightboxItem } from '@/components/messages/MediaLightbox';
import MediaGeneratingCard from '@/components/messages/MediaGeneratingCard';
import VideoPlayer, { formatMediaTime } from '@/components/messages/VideoPlayer';
import AudioPlayer from '@/components/messages/AudioPlayer';

function sampleImages(count: number): MediaLightboxItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `img-${index + 1}`,
    kind: 'image' as const,
    src: `https://example.com/photo-${index + 1}.jpg`,
    title: `Study ${index + 1}`,
    alt: `Study ${index + 1}`,
    revisedPrompt: index === 2 ? 'Monochrome afternoon shadow across matte concrete wall' : undefined,
    width: 1600,
    height: 1200,
    sizeBytes: 1_468_006,
    agentName: 'Luca',
  }));
}

describe('Desktop shell media gallery, lightbox, generating card, and players', () => {
  beforeEach(() => {
    useShellVersionStore.setState({ version: 'desktop' });
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('renders adaptive single, 3-image mosaic, and 5-image mosaic with +1 overflow veil', () => {
    const { container, rerender } = render(<MediaGalleryGrid items={sampleImages(1)} />);
    const single = container.querySelector('.poly-media-grid');
    expect(single).toHaveAttribute('data-count', '1');
    expect(container.querySelectorAll('.poly-media-tile')).toHaveLength(1);

    rerender(<MediaGalleryGrid items={sampleImages(3)} />);
    const three = container.querySelector('.poly-media-grid');
    expect(three).toHaveAttribute('data-count', '3');
    expect(container.querySelectorAll('.poly-media-tile')).toHaveLength(3);

    rerender(<MediaGalleryGrid items={sampleImages(5)} />);
    const five = container.querySelector('.poly-media-grid');
    expect(five).toHaveAttribute('data-count', '5+');
    expect(container.querySelectorAll('.poly-media-tile')).toHaveLength(4);
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View 1 more items' })).toBeInTheDocument();
  });

  it('navigates lightbox slides, toggles details panel with i, and cascades Escape', () => {
    render(<MediaGalleryGrid items={sampleImages(3)} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open Study 2' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/2 of 3/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(dialog).getByText(/3 of 3/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'i' });
    const details = screen.getByRole('complementary', { name: 'Media details' });
    expect(
      within(details).getByText('Monochrome afternoon shadow across matte concrete wall'),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Media details' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows Edit only on editable slides in a mixed gallery and collapses the edit input on step', () => {
    const onEditItem = vi.fn();
    const mixed: MediaLightboxItem[] = [
      { ...sampleImages(1)[0], id: 'editable-1', title: 'Generated study', alt: 'Generated study', storagePath: 'generated/study-1.png' },
      { ...sampleImages(2)[1], id: 'readonly-2', title: 'Uploaded snapshot', alt: 'Uploaded snapshot' },
    ];
    render(<MediaGalleryGrid items={mixed} onEditItem={onEditItem} />);

    fireEvent.click(screen.getByRole('button', { name: 'Open Generated study' }));
    const dialog = screen.getByRole('dialog');
    const editBtn = within(dialog).getByRole('button', { name: 'Edit' });
    expect(editBtn).toBeInTheDocument();

    fireEvent.click(editBtn);
    expect(within(dialog).getByLabelText('Describe the change')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Next item' }));
    expect(within(dialog).getByText(/2 of 2/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Describe the change')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Previous item' }));
    expect(within(dialog).getByText(/1 of 2/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Describe the change')).not.toBeInTheDocument();
  });

  it('renders MediaGeneratingCard active details and invokes onRetry on error', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <MediaGeneratingCard
        kind="image"
        prompt="Morning fog resting over cedar eaves"
        elapsedSeconds={6}
      />,
    );

    expect(screen.getByText('Creating image…')).toBeInTheDocument();
    expect(screen.getByText('Morning fog resting over cedar eaves')).toBeInTheDocument();
    expect(screen.getByText('6s')).toBeInTheDocument();

    rerender(<MediaGeneratingCard kind="image" status="error" onRetry={onRetry} />);
    expect(screen.getByText('Couldn’t create image')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders VideoPlayer and AudioPlayer controls with accessible slider scrubbars', () => {
    expect(formatMediaTime(4)).toBe('0:04');
    expect(formatMediaTime(72)).toBe('1:12');
    expect(formatMediaTime(3725)).toBe('1:02:05');

    render(
      <>
        <VideoPlayer
          src="https://example.com/clip.mp4"
          title="Studio test clip"
          durationHint={14}
        />
        <AudioPlayer
          src="https://example.com/memo.mp3"
          title="Evening voice note"
          durationHint={42}
        />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Play Studio test clip' })).toBeInTheDocument();
    const videoSlider = screen.getByRole('slider', { name: 'Seek video' });
    expect(videoSlider).toHaveAttribute('aria-valuemin', '0');
    expect(videoSlider).toHaveAttribute('aria-valuemax', '14');

    expect(screen.getByRole('button', { name: 'Play audio' })).toBeInTheDocument();
    const audioSlider = screen.getByRole('slider', { name: 'Seek audio' });
    expect(audioSlider).toHaveAttribute('aria-valuemin', '0');
    expect(audioSlider).toHaveAttribute('aria-valuemax', '42');
  });
});
