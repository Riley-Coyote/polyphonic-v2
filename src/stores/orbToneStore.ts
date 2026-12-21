import { create } from 'zustand';

/** How resting agent orbs read in lists: white water with black ink, or the inverted dark fluid. */
export type OrbTone = 'white' | 'dark';

export const ORB_TONE_KEY = 'polyphonic:orbTone';

function readTone(): OrbTone {
  try {
    return localStorage.getItem(ORB_TONE_KEY) === 'dark' ? 'dark' : 'white';
  } catch {
    return 'white';
  }
}

function applyTone(tone: OrbTone) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-orb-tone', tone);
}

interface OrbToneState {
  tone: OrbTone;
  setTone: (tone: OrbTone) => void;
}

export const useOrbToneStore = create<OrbToneState>((set) => {
  const initial = typeof window === 'undefined' ? 'white' : readTone();
  applyTone(initial);
  return {
    tone: initial,
    setTone: (tone) => {
      try {
        localStorage.setItem(ORB_TONE_KEY, tone);
      } catch {
        /* storage unavailable: keep the choice for this session only */
      }
      applyTone(tone);
      set({ tone });
    },
  };
});
