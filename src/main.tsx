import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./styles/shell-tokens.css";
import "./styles/shell-frame.css";
import "./styles/shell-chat.css";
import "./styles/shell-places.css";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { installGlobalErrorHandlers } from "@/lib/observability";
import { useThemeStore } from "@/stores/themeStore";

// Apply cached/persisted Black or Paper palette synchronously before mount.
useThemeStore.getState().init();

// Install window.onerror + unhandledrejection handlers before the React tree
// mounts so any boot-time error gets captured. ErrorBoundary catches render
// errors inside the tree.
installGlobalErrorHandlers();

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
