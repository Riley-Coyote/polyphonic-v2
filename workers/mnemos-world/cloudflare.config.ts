import { defineConfig, triggers } from 'cf/config';

// Static assets only. The existing origin continues to own the rest of the domain.
export default defineConfig(({ mode }) => ({
  worker: {
    name: 'mnemos-world-entrance',
    compatibilityDate: '2026-12-01',
    workersDev: true,
    previewUrls: false,
    triggers: mode === 'production' ? [
      // Let the existing host continue upgrading HTTP to HTTPS.
      triggers.fetch({ pattern: 'https://mnemos.world/', zone: 'mnemos.world' }),
      triggers.fetch({ pattern: 'https://mnemos.world/saltglass/*', zone: 'mnemos.world' }),
    ] : [],
  },
}));
