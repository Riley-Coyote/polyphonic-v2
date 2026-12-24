import { defineConfig, type UserConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
export default defineConfig((): UserConfig => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react() as UserConfig["plugins"]],
  // The local Commons preview runs its private conversations in a worker.
  // Preserve the package-relative URLs for its development-only WASM assets.
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
  define: {
    // Publish builds compile from git, where .env is gitignored, so
    // VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY would otherwise bake in
    // as `undefined` and the app crashes at startup ("supabaseUrl is required").
    // These are publishable client values (one backend serves preview + live),
    // so a literal fallback is safe; real env still wins when present.
    ...(process.env.VITE_SUPABASE_URL
      ? {}
      : {
          "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
            "https://kknchdnrujzheulqzowv.supabase.co",
          ),
          "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
            "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtrbmNoZG5ydWp6aGV1bHF6b3d2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjM4MTIyMDgsImV4cCI6MjA3OTM4ODIwOH0.hO6owC0XhR7rLuCaBaSOyjDJjZTz3KB5GCMHyzOSaik",
          ),
        }),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    // The remaining >500 kB lazy chunk is Mermaid's diagram renderer, loaded
    // only for canvas artifacts. Keep the warning budget tight for initial app
    // chunks while avoiding noisy failures on that deliberate lazy engine.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("/node_modules/")) return undefined;

          // Match the package itself, not any path with "/react/" in it:
          // "@elevenlabs/react" once matched here and dragged the voice-call
          // engine (LiveKit) into the chunk every page downloads first.
          const pkg = id.slice(id.lastIndexOf("/node_modules/") + 14);
          if (
            pkg.startsWith("react/") ||
            pkg.startsWith("react-dom/") ||
            pkg.startsWith("react-router/") ||
            pkg.startsWith("react-router-dom/") ||
            pkg.startsWith("scheduler/")
          ) {
            return "vendor-react";
          }

          if (pkg.startsWith("@supabase/")) return "vendor-supabase";

          // Isolate tslib helpers (~2 KB) so Radix/UI chunks never acquire a static
          // import edge into the 210 KB vendor-supabase chunk.
          if (pkg.startsWith("tslib/")) return "vendor-tslib";

          if (
            id.includes("/react-markdown/") ||
            id.includes("/remark-") ||
            id.includes("/unified/") ||
            id.includes("/micromark") ||
            id.includes("/mdast-") ||
            id.includes("/hast-") ||
            id.includes("/unist-") ||
            id.includes("/vfile")
          ) {
            return "vendor-markdown";
          }

          if (id.includes("/recharts/") || id.includes("/d3-")) return "vendor-charts";

          // Radix/cmdk/vaul are no longer statically imported by App.tsx or LandingPage,
          // so keeping them coalesced avoids 25+ micro-chunk RTTs on Slow 4G in app/Commons
          // while staying 100% excluded from initial `/` & entry preloads.
          if (id.includes("/@radix-ui/") || id.includes("/cmdk/") || id.includes("/vaul/")) {
            return "vendor-ui";
          }

          // Keep lucide-react coalesced in one gzip-efficient chunk (16.7 KiB gz) to avoid
          // 80+ micro-chunk HTTP requests on Slow 4G and prevent circular chunk TDZ issues.
          if (id.includes("/lucide-react/")) return "vendor-icons";

          return undefined;
        },
      },
    },
  },
}));
