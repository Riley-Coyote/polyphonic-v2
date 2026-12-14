import { describe, expect, it } from 'vitest';
import { resolvePendingProjectId } from '@/lib/draftOwnership';

describe('unsaved chat project ownership', () => {
  it('keeps a project only while its project draft URL is active', () => {
    expect(resolvePendingProjectId(new URLSearchParams('project=project-1'), false)).toBe('project-1');
    expect(resolvePendingProjectId(new URLSearchParams('agent=luca'), false)).toBeNull();
    expect(resolvePendingProjectId(new URLSearchParams(), false)).toBeNull();
  });

  it('never carries draft ownership into an existing thread', () => {
    expect(resolvePendingProjectId(new URLSearchParams('project=project-1'), true)).toBeNull();
  });
});
