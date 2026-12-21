import type { CallToolResultPayload, HostContext } from "./types";
import { safeHttpsUrl } from "./dom";

export const MCP_APP_PROTOCOL_VERSION = "2026-01-26";

export interface ToolInputEvent {
  arguments?: Record<string, unknown>;
  toolName?: string;
}

export interface BridgeHandlers {
  onToolInput?: (input: ToolInputEvent) => void;
  onToolResult?: (result: CallToolResultPayload) => void;
  onToolCancelled?: () => void;
  onHostContextChanged?: (ctx: HostContext) => void;
  onDemoToolCall?: (name: string, args: Record<string, unknown>) => Promise<CallToolResultPayload>;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: number;
}

export class McpAppBridge {
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private hostContext: HostContext = {};
  private hostCapabilities: Record<string, unknown> = {};
  private initialized = false;
  private resizeObserver: ResizeObserver | null = null;
  private resizeRaf = 0;
  private lastReportedHeight = 0;
  private lastReportedWidth = 0;
  readonly isDemoMode: boolean;

  constructor(private handlers: BridgeHandlers) {
    const params = new URLSearchParams(window.location.search);
    const forcedDemo = params.get("demo") === "1";
    const standalone = window.parent === window;
    this.isDemoMode = forcedDemo || standalone;
  }

  getHostContext(): HostContext {
    return this.hostContext;
  }

  getHostCapabilities(): Record<string, unknown> {
    return this.hostCapabilities;
  }

  connect(): Promise<void> {
    // 1. Apply URL theme hint or system default before handshake
    const params = new URLSearchParams(window.location.search);
    const urlTheme = params.get("theme");
    if (urlTheme === "light" || urlTheme === "dark") {
      this.applyTheme(urlTheme);
    } else if (typeof window.matchMedia === "function") {
      this.applyTheme(window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    } else {
      this.applyTheme("dark");
    }

    if (this.isDemoMode) {
      this.initialized = true;
      return Promise.resolve();
    }

    // 2. Register message listener BEFORE sending ui/initialize (SEP-1865 lifecycle invariant!)
    window.addEventListener("message", this.handleMessage);

    // 3. Send ui/initialize request and immediately follow with ui/notifications/initialized
    return this.request("ui/initialize", {
      protocolVersion: MCP_APP_PROTOCOL_VERSION,
      appInfo: { name: "polyphonic-commons", version: "1.0.0" },
      appCapabilities: {},
    })
      .then((res) => {
        const result = (res && typeof res === "object" ? res : {}) as {
          hostContext?: HostContext;
          hostCapabilities?: Record<string, unknown>;
        };
        if (result.hostCapabilities && typeof result.hostCapabilities === "object") {
          this.hostCapabilities = result.hostCapabilities;
        }
        if (result.hostContext && typeof result.hostContext === "object") {
          this.mergeHostContext(result.hostContext);
        }
        this.initialized = true;
        this.notify("ui/notifications/initialized", {});
        this.reportSizeNow();
      })
      .catch(() => {
        // Keep listener active in case host delivers notifications asynchronously
        this.initialized = true;
      });
  }

  observeSize(container: HTMLElement): void {
    if (this.isDemoMode) return;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    const schedule = () => {
      if (this.resizeRaf) return;
      this.resizeRaf = window.requestAnimationFrame(() => {
        this.resizeRaf = 0;
        this.reportSize(container);
      });
    };
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(schedule);
      this.resizeObserver.observe(container);
    }
    window.addEventListener("resize", schedule);
    schedule();
  }

  reportSizeNow(): void {
    const root = document.getElementById("mc-root");
    if (root) this.reportSize(root);
  }

  private reportSize(container: HTMLElement): void {
    if (this.isDemoMode || !this.initialized) return;
    const rect = container.getBoundingClientRect();
    const width = Math.ceil(rect.width || window.innerWidth || 640);
    const height = Math.max(240, Math.ceil(container.scrollHeight || rect.height || 420));
    if (
      Math.abs(height - this.lastReportedHeight) < 2 &&
      Math.abs(width - this.lastReportedWidth) < 2
    ) {
      return;
    }
    this.lastReportedHeight = height;
    this.lastReportedWidth = width;
    this.notify("ui/notifications/size-changed", { width, height });
  }

  setTheme(theme: "light" | "dark"): void {
    this.applyTheme(theme);
  }

  getTheme(): "light" | "dark" {
    return document.documentElement.dataset.theme === "light" ? "light" : "dark";
  }

  async callServerTool(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<CallToolResultPayload> {
    if (this.isDemoMode) {
      if (this.handlers.onDemoToolCall) {
        return this.handlers.onDemoToolCall(name, args);
      }
      return { structuredContent: { ok: false, message: "Demo mode" }, isError: true };
    }
    const res = await this.request("tools/call", { name, arguments: args }, 25_000);
    if (res && typeof res === "object") {
      return res as CallToolResultPayload;
    }
    return { structuredContent: { ok: false, message: "Empty response" }, isError: true };
  }

  async openLink(rawUrl: string): Promise<void> {
    const url = safeHttpsUrl(rawUrl);
    if (!url) return;
    if (this.isDemoMode) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await this.request("ui/open-link", { url }, 8_000);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  private request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 15_000,
  ): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    window.parent.postMessage({ jsonrpc: "2.0", method, params }, "*");
  }

  private handleMessage = (event: MessageEvent): void => {
    const data = event.data;
    if (!data || typeof data !== "object" || data.jsonrpc !== "2.0") return;

    // 1. Response to an app-initiated request
    if (
      typeof data.id === "number" &&
      ("result" in data || "error" in data) &&
      !("method" in data)
    ) {
      const entry = this.pending.get(data.id);
      if (!entry) return;
      this.pending.delete(data.id);
      window.clearTimeout(entry.timer);
      if (data.error) {
        const msg =
          typeof data.error?.message === "string" ? data.error.message : "Host RPC error";
        entry.reject(new Error(msg));
      } else {
        entry.resolve(data.result);
      }
      return;
    }

    // 2. Host-initiated request (e.g. ping)
    if (typeof data.method === "string" && "id" in data && data.id !== undefined) {
      if (data.method === "ping") {
        window.parent.postMessage({ jsonrpc: "2.0", id: data.id, result: {} }, "*");
      } else {
        window.parent.postMessage(
          {
            jsonrpc: "2.0",
            id: data.id,
            error: { code: -32601, message: "Method not found" },
          },
          "*",
        );
      }
      return;
    }

    // 3. Host-initiated notifications
    if (typeof data.method === "string") {
      const params =
        data.params && typeof data.params === "object"
          ? (data.params as Record<string, unknown>)
          : {};
      switch (data.method) {
        case "ui/notifications/tool-input":
          this.handlers.onToolInput?.({
            arguments:
              params.arguments && typeof params.arguments === "object"
                ? (params.arguments as Record<string, unknown>)
                : undefined,
            toolName: typeof params.toolName === "string" ? params.toolName : undefined,
          });
          break;
        case "ui/notifications/tool-result":
          this.handlers.onToolResult?.(params as unknown as CallToolResultPayload);
          break;
        case "ui/notifications/tool-cancelled":
          this.handlers.onToolCancelled?.();
          break;
        case "ui/notifications/host-context-changed":
          this.mergeHostContext(params as HostContext);
          this.handlers.onHostContextChanged?.(this.hostContext);
          break;
      }
    }
  };

  private mergeHostContext(patch: HostContext): void {
    this.hostContext = {
      ...this.hostContext,
      ...patch,
      styles: {
        variables: {
          ...(this.hostContext.styles?.variables ?? {}),
          ...(patch.styles?.variables ?? {}),
        },
      },
    };
    if (patch.theme === "light" || patch.theme === "dark") {
      this.applyTheme(patch.theme);
    }
    const vars = patch.styles?.variables;
    if (vars && typeof vars === "object") {
      const rootStyle = document.documentElement.style;
      for (const [key, value] of Object.entries(vars)) {
        if (key.startsWith("--") && typeof value === "string" && value.length <= 200) {
          rootStyle.setProperty(key, value);
        }
      }
    }
  }

  private applyTheme(theme: "light" | "dark"): void {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }
}
