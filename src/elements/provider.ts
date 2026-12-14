import { css, html, LitElement, type PropertyValues } from "lit";
import {
  contrastForeground,
  parseTheme,
  safeHexColor,
  type ShopConfig,
  type ShopTheme,
} from "../config";
import {
  BITSNAP_CONTEXT_EVENT,
  createBitsnapRuntime,
  type BitsnapContextRequestDetail,
  type BitsnapRuntime,
} from "../context";

export class BitsnapProviderElement extends LitElement {
  static properties = {
    projectId: { type: String, attribute: "project-id" },
    host: { type: String },
    locale: { type: String },
    theme: { type: String },
    accent: { type: String },
    storageKeyPrefix: { type: String, attribute: "storage-key-prefix" },
  };

  static styles = css`
    :host {
      display: contents;
    }
  `;

  projectId = "";
  host?: string;
  locale?: string;
  theme?: ShopTheme;
  accent?: string;
  storageKeyPrefix?: string;

  private _runtime: BitsnapRuntime | null = null;

  private readonly handleContextRequest = (event: Event): void => {
    const custom = event as CustomEvent<BitsnapContextRequestDetail>;
    if (typeof custom.detail?.callback !== "function") return;
    event.stopPropagation();
    custom.detail.callback(this.runtime);
  };

  get runtime(): BitsnapRuntime {
    if (this._runtime == null) {
      this._runtime = createBitsnapRuntime(this.buildConfig());
    }
    return this._runtime;
  }

  private buildConfig(): Partial<ShopConfig> {
    return {
      ...(this.projectId ? { projectId: this.projectId } : {}),
      ...(this.host !== undefined ? { host: this.host } : {}),
      ...(this.locale ? { locale: this.locale } : {}),
      ...(this.theme ? { theme: parseTheme(this.theme) } : {}),
      ...(this.accent ? { accent: safeHexColor(this.accent) } : {}),
      ...(this.storageKeyPrefix !== undefined
        ? { storageKeyPrefix: this.storageKeyPrefix }
        : {}),
    };
  }

  private applyHostTheme(): void {
    const resolvedTheme = parseTheme(this.theme);
    this.setAttribute("data-theme", resolvedTheme);
    if (this.accent) {
      const hex = safeHexColor(this.accent);
      this.style.setProperty("--bitsnap-accent", hex);
      this.style.setProperty("--bitsnap-accent-fg", contrastForeground(hex));
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener(BITSNAP_CONTEXT_EVENT, this.handleContextRequest);
    this.applyHostTheme();
    // Ensure runtime exists on connect
    void this.runtime;
  }

  override disconnectedCallback(): void {
    this.removeEventListener(BITSNAP_CONTEXT_EVENT, this.handleContextRequest);
    this._runtime?.destroy();
    this._runtime = null;
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      changed.has("projectId") ||
      changed.has("host") ||
      changed.has("locale") ||
      changed.has("theme") ||
      changed.has("accent") ||
      changed.has("storageKeyPrefix")
    ) {
      this.applyHostTheme();
      this._runtime?.updateConfig(this.buildConfig());
    }
  }

  override render() {
    return html`<slot></slot>`;
  }
}
