import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/shell-tokens.css";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { installGlobalErrorHandlers } from "@/lib/observability";
import { installMediaPlaybackCoordinator } from "@/lib/mediaCoordinator";
import { useShellVersionStore } from "@/stores/shellVersionStore";
import { useThemeStore } from "@/stores/themeStore";
import { useOrbToneStore } from "@/stores/orbToneStore";

// Resolve Classic vs. Desktop shell before applying cached palette tokens.
useShellVersionStore.getState().init();

// Apply cached/persisted Black or Paper palette synchronously before mount.
useThemeStore.getState().init();

// Resting agent orbs: white water with black ink (default) or the dark fluid.
useOrbToneStore.getState();

// Install window.onerror + unhandledrejection handlers before the React tree
// mounts so any boot-time error gets captured. ErrorBoundary catches render
// errors inside the tree.
installGlobalErrorHandlers();
installMediaPlaybackCoordinator();

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
