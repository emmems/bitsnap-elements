import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { formatCurrency } from "@bitsnap/core/cart";
import { openComingSoonPage } from "../coming-soon";
import { BitsnapStoreController, cartItemCount } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { cartIcon, closeIcon, minusIcon, plusIcon, trashIcon } from "../icons";
import {
  createCheckoutSession,
  fetchPreOrderDetails,
  type PreOrderDetailsResponse,
} from "../rpc";
import { baseStyles } from "../styles";

export type BitsnapCartMode = "floating" | "trigger" | "headless";

const DEFAULT_COUNTRIES = [
  { code: "PL", label: "Polska (PL)" },
  { code: "DE", label: "Deutschland (DE)" },
  { code: "CZ", label: "Česko (CZ)" },
  { code: "SK", label: "Slovensko (SK)" },
  { code: "GB", label: "United Kingdom (GB)" },
  { code: "US", label: "United States (US)" },
];

export class BitsnapCartElement extends LitElement {
  static properties = {
    mode: { type: String, reflect: true },
    open: { type: Boolean, reflect: true },
    _couponInput: { state: true },
    _loadingCheckout: { state: true },
    _error: { state: true },
    _preview: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }

      .bs-floating-trigger {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: var(--bitsnap-z-index);
        border-radius: 999px;
        padding: 12px 18px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
      }

      .bs-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 20px;
        height: 20px;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--bitsnap-bg);
        color: var(--bitsnap-text);
        font-size: 12px;
        font-weight: 700;
      }

      dialog {
        margin: 0 0 0 auto;
        padding: 0;
        border: 0;
        border-left: 1px solid var(--bitsnap-border);
        width: min(420px, 100vw);
        max-width: 100vw;
        height: 100dvh;
        max-height: 100dvh;
        background: var(--bitsnap-bg);
        color: var(--bitsnap-text);
        box-shadow: -8px 0 32px rgba(0, 0, 0, 0.2);
      }

      dialog::backdrop {
        background: rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(2px);
      }

      .bs-drawer {
        display: flex;
        flex-direction: column;
        height: 100%;
      }

      .bs-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 20px;
        border-bottom: 1px solid var(--bitsnap-border);
      }

      .bs-title {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      .bs-body {
        flex: 1;
        overflow-y: auto;
        padding: 16px 20px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .bs-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px;
        border: 1px solid var(--bitsnap-border);
        border-radius: var(--bitsnap-radius);
        background: var(--bitsnap-surface);
      }

      .bs-item-info {
        min-width: 0;
        flex: 1;
      }

      .bs-item-name {
        font-size: 14px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .bs-qty {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .bs-qty-btn {
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 6px;
      }

      .bs-qty-val {
        min-width: 24px;
        text-align: center;
        font-size: 13px;
        font-weight: 600;
      }

      .bs-row {
        display: flex;
        gap: 8px;
        align-items: center;
      }

      .bs-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .bs-label {
        font-size: 12px;
        font-weight: 600;
        color: var(--bitsnap-muted);
      }

      .bs-footer {
        padding: 16px 20px;
        border-top: 1px solid var(--bitsnap-border);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .bs-summary-line {
        display: flex;
        justify-content: space-between;
        font-size: 14px;
      }

      .bs-summary-total {
        font-size: 16px;
        font-weight: 700;
      }

      .bs-empty {
        text-align: center;
        padding: 40px 16px;
        color: var(--bitsnap-muted);
      }
    `,
  ];

  mode: BitsnapCartMode = "floating";
  open = false;

  private _couponInput = "";
  private _loadingCheckout = false;
  private _error = "";
  private _preview: PreOrderDetailsResponse | null = null;
  private _unregisterCart: (() => void) | null = null;
  private _previewAbort: AbortController | null = null;
  /**
   * Bumped whenever the drawer closes or the element leaves the page. A
   * pending checkout compares it before taking the buyer to the "payments
   * soon" page, so a late `/buy` answer does nothing once the buyer moved on.
   */
  private _lifecycle = 0;

  private readonly ctrl = new BitsnapStoreController(this, {
    onChange: (state) => {
      dispatchBitsnapEvent(this, "bitsnap:cart-change", {
        state,
        count: cartItemCount(state),
      });
      if (this.open) {
        void this.refreshPreview();
      }
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this._unregisterCart = this.ctrl.runtime.registerCart(this);
    this._couponInput = this.ctrl.cartState.couponCode ?? "";
    this.syncThemeAttr();
  }

  override disconnectedCallback(): void {
    this._lifecycle++;
    this._unregisterCart?.();
    this._unregisterCart = null;
    this._previewAbort?.abort();
    this._previewAbort = null;
    super.disconnectedCallback();
  }

  private syncThemeAttr(): void {
    const theme = this.ctrl.config.theme;
    if (this.getAttribute("data-theme") !== theme) {
      this.setAttribute("data-theme", theme);
    }
  }

  private get dialogEl(): HTMLDialogElement | null {
    return this.renderRoot.querySelector("dialog");
  }

  show(): void {
    if (!this.open) {
      this.open = true;
    }
  }

  close(): void {
    if (this.open) {
      this._lifecycle++;
      this.open = false;
    }
  }

  toggle(): void {
    if (this.open) {
      this.close();
    } else {
      this.show();
    }
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    this.syncThemeAttr();
    if (changed.has("open")) {
      // Also covers `open` set directly or through the attribute.
      if (!this.open) this._lifecycle++;
      const dialog = this.dialogEl;
      if (dialog) {
        if (this.open) {
          if (!dialog.open) {
            if (typeof dialog.showModal === "function") {
              try {
                dialog.showModal();
              } catch {
                dialog.setAttribute("open", "");
              }
            } else {
              dialog.setAttribute("open", "");
            }
          }
          void this.refreshPreview();
        } else if (dialog.open) {
          if (typeof dialog.close === "function") {
            dialog.close();
          } else {
            dialog.removeAttribute("open");
          }
        }
      }
    }
  }

  private async refreshPreview(): Promise<void> {
    const state = this.ctrl.cartState;
    const cfg = this.ctrl.config;
    if (!cfg.projectId || state.products.length === 0) {
      this._preview = null;
      return;
    }

    this._previewAbort?.abort();
    const abort = new AbortController();
    this._previewAbort = abort;

    try {
      const preview = await fetchPreOrderDetails(
        cfg,
        {
          items: state.products.map((p) => ({
            productID: p.productID,
            quantity: p.quantity,
          })),
          countryCode: state.country,
          couponCode: state.couponCode,
          selectedDeliveryMethod: state.selectedDeliveryMethod,
        },
        abort.signal,
      );
      if (!abort.signal.aborted) {
        this._preview = preview;
      }
    } catch {
      // Non-fatal: cart remains usable even if preview RPC is offline.
    }
  }

  private handleDialogCancel(e: Event): void {
    e.preventDefault();
    this.close();
  }

  private handleDialogClick(e: MouseEvent): void {
    if (e.target === this.dialogEl) {
      this.close();
    }
  }

  private handleApplyCoupon(e: Event): void {
    e.preventDefault();
    const code = this._couponInput.trim();
    this.ctrl.store.setCouponCode(code || undefined);
  }

  private handleCountryChange(e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    this.ctrl.store.setCountry(val || undefined);
  }

  private handleDeliveryChange(e: Event): void {
    const val = (e.target as HTMLSelectElement).value;
    this.ctrl.store.setDeliveryMethod(val || undefined);
  }

  private async handleCheckout(): Promise<void> {
    const state = this.ctrl.cartState;
    if (state.products.length === 0 || this._loadingCheckout) return;

    const items = state.products.map((p) => ({
      id: p.productID,
      quantity: p.quantity,
      ...(p.priceVersion ? { priceVersion: p.priceVersion } : {}),
      ...(p.amount != null ? { amount: p.amount } : {}),
    }));

    const proceed = dispatchBitsnapEvent(
      this,
      "bitsnap:checkout-start",
      {
        items: items.map((i) => ({ id: i.id, quantity: i.quantity })),
        couponCode: state.couponCode,
        country: state.country,
        deliveryMethod: state.selectedDeliveryMethod,
      },
      { cancelable: true },
    );
    if (!proceed) return;

    this._error = "";
    this._loadingCheckout = true;
    const lifecycle = this._lifecycle;
    try {
      const result = await createCheckoutSession(this.ctrl.config, {
        items,
        locale: this.ctrl.config.locale,
        ...(state.couponCode ? { couponCode: state.couponCode } : {}),
        ...(state.country ? { countries: [state.country] } : {}),
        ...(state.selectedDeliveryMethod
          ? { deliveryMethod: state.selectedDeliveryMethod }
          : {}),
      });

      if ("url" in result) {
        dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
          url: result.url,
          orderId: result.orderId,
          sessionID: result.sessionID,
          provider: "checkout",
        });
        if (result.url && typeof window !== "undefined") {
          window.location.href = result.url;
        }
      } else if (result.comingSoonUrl != null) {
        // The buyer closed the drawer or the cart left the page while `/buy`
        // was pending: drop the late answer (no page, no event, cart kept).
        if (this.isConnected && this.open && lifecycle === this._lifecycle) {
          openComingSoonPage(this, "bitsnap-cart", result);
        }
      } else {
        this._error = String(result.error ?? "Checkout failed");
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-cart",
          code: String(result.type ?? "checkout_error"),
          message: this._error,
        });
      }
    } catch (err) {
      this._error = err instanceof Error ? err.message : "Checkout failed";
      dispatchBitsnapEvent(this, "bitsnap:error", {
        source: "bitsnap-cart",
        message: this._error,
        cause: err,
      });
    } finally {
      this._loadingCheckout = false;
    }
  }

  private renderTrigger() {
    if (this.mode === "headless") return nothing;
    const count = this.ctrl.totalCount;
    const cls =
      this.mode === "floating" ? "bs-btn bs-floating-trigger" : "bs-btn";
    return html`
      <button
        type="button"
        part="trigger"
        class=${cls}
        aria-label="Open cart"
        @click=${() => this.toggle()}
      >
        ${cartIcon}
        <span part="badge" class="bs-badge">${count}</span>
      </button>
    `;
  }

  private renderCouponForm() {
    return html`
      <form
        class="bs-row"
        part="coupon"
        @submit=${this.handleApplyCoupon}
      >
        <input
          type="text"
          class="bs-input"
          placeholder="Coupon code"
          .value=${this._couponInput}
          @input=${(e: Event) => {
            this._couponInput = (e.target as HTMLInputElement).value;
          }}
        >
        <button type="submit" class="bs-btn bs-btn-secondary">
          Apply
        </button>
      </form>
    `;
  }

  private renderSummary() {
    const preview = this._preview;
    const locale = this.ctrl.config.locale;
    const currency = preview?.currency || "PLN";
    const total = preview?.totalAmount;

    if (total == null) return nothing;

    return html`
      <div part="summary">
        ${preview?.couponValue != null && preview.couponValue > 0
          ? html`<div class="bs-summary-line">
              <span class="bs-muted">Discount</span>
              <span>-${formatCurrency(preview.couponValue, currency, locale)}</span>
            </div>`
          : nothing}
        <div class="bs-summary-line bs-summary-total">
          <span>Total</span>
          <span>${formatCurrency(total, currency, locale)}</span>
        </div>
      </div>
    `;
  }

  override render() {
    const state = this.ctrl.cartState;
    const locale = this.ctrl.config.locale;
    const methods = this._preview?.methods ?? [];
    const countries = DEFAULT_COUNTRIES;

    return html`
      ${this.renderTrigger()}
      <dialog
        part="dialog"
        aria-label="Shopping cart"
        @cancel=${this.handleDialogCancel}
        @click=${this.handleDialogClick}
      >
        <div class="bs-drawer">
          <div class="bs-header" part="header">
            <h2 class="bs-title">Cart (${this.ctrl.totalCount})</h2>
            <button
              type="button"
              part="close"
              class="bs-btn bs-btn-ghost"
              aria-label="Close cart"
              @click=${() => this.close()}
            >
              ${closeIcon}
            </button>
          </div>

          <div class="bs-body" part="items">
            ${state.products.length === 0
              ? html`<div class="bs-empty" part="empty">Your cart is empty.</div>`
              : html`
                  ${state.products.map((item) => {
                    const label = item.productID;
                    return html`
                      <div class="bs-item" part="item">
                        <div class="bs-item-info">
                          <div class="bs-item-name">${label}</div>
                          ${item.amount != null
                            ? html`<div class="bs-muted">
                                ${formatCurrency(
                                  item.amount,
                                  this._preview?.currency || "PLN",
                                  locale,
                                )}
                              </div>`
                            : nothing}
                        </div>
                        <div class="bs-qty">
                          <button
                            type="button"
                            class="bs-btn bs-btn-secondary bs-qty-btn"
                            aria-label="Decrease quantity"
                            @click=${() =>
                              this.ctrl.store.updateQuantity(
                                item.id,
                                item.quantity - 1,
                              )}
                          >
                            ${minusIcon}
                          </button>
                          <span class="bs-qty-val">${item.quantity}</span>
                          <button
                            type="button"
                            class="bs-btn bs-btn-secondary bs-qty-btn"
                            aria-label="Increase quantity"
                            @click=${() =>
                              this.ctrl.store.updateQuantity(
                                item.id,
                                item.quantity + 1,
                              )}
                          >
                            ${plusIcon}
                          </button>
                          <button
                            type="button"
                            class="bs-btn bs-btn-ghost"
                            aria-label="Remove item"
                            @click=${() =>
                              this.ctrl.store.removeProduct(item.id)}
                          >
                            ${trashIcon}
                          </button>
                        </div>
                      </div>
                    `;
                  })}

                  ${this.renderCouponForm()}

                  <div class="bs-field" part="country">
                    <label class="bs-label" for="bs-country">Country</label>
                    <select
                      id="bs-country"
                      class="bs-select"
                      .value=${state.country ?? ""}
                      @change=${this.handleCountryChange}
                    >
                      <option value="">Select country</option>
                      ${countries.map(
                        (c) =>
                          html`<option
                            value=${c.code}
                            ?selected=${state.country === c.code}
                          >
                            ${c.label}
                          </option>`,
                      )}
                    </select>
                  </div>

                  ${methods.length > 0
                    ? html`
                        <div class="bs-field" part="delivery">
                          <label class="bs-label" for="bs-delivery"
                            >Delivery</label
                          >
                          <select
                            id="bs-delivery"
                            class="bs-select"
                            .value=${state.selectedDeliveryMethod ??
                            this._preview?.selectedDeliveryMethod ??
                            ""}
                            @change=${this.handleDeliveryChange}
                          >
                            ${methods.map(
                              (m) =>
                                html`<option
                                  value=${m.id}
                                  ?selected=${(state.selectedDeliveryMethod ??
                                    this._preview?.selectedDeliveryMethod) ===
                                  m.id}
                                >
                                  ${m.name} —
                                  ${formatCurrency(
                                    m.amount,
                                    this._preview?.currency || "PLN",
                                    locale,
                                  )}
                                </option>`,
                            )}
                          </select>
                        </div>
                      `
                    : nothing}
                `}
          </div>

          ${state.products.length > 0
            ? html`
                <div class="bs-footer" part="footer">
                  ${this.renderSummary()}
                  ${this._error
                    ? html`<p class="bs-error" role="alert">${this._error}</p>`
                    : nothing}
                  <button
                    type="button"
                    part="checkout"
                    class="bs-btn"
                    ?disabled=${this._loadingCheckout}
                    @click=${this.handleCheckout}
                  >
                    ${this._loadingCheckout ? "Redirecting…" : "Checkout"}
                  </button>
                </div>
              `
            : nothing}
        </div>
      </dialog>
    `;
  }
}
