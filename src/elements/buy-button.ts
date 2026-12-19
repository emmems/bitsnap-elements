import { css, html, LitElement } from "lit";
import { openComingSoonPage } from "../coming-soon";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { createCheckoutSession } from "../rpc";
import { baseStyles } from "../styles";

export type BitsnapBuyButtonMode = "add" | "checkout";

export class BitsnapBuyButtonElement extends LitElement {
  static properties = {
    productId: { type: String, attribute: "product-id" },
    variantId: { type: String, attribute: "variant-id" },
    quantity: { type: Number },
    openCart: { type: Boolean, attribute: "open-cart" },
    mode: { type: String },
    disabled: { type: Boolean, reflect: true },
    _busy: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
    `,
  ];

  productId = "";
  variantId?: string;
  quantity = 1;
  openCart = false;
  mode: BitsnapBuyButtonMode = "add";
  disabled = false;

  private _busy = false;
  /**
   * Bumped when the element leaves the page. A pending checkout compares it
   * before taking the buyer to the "payments soon" page, so a late `/buy`
   * answer for a removed button does nothing.
   */
  private _lifecycle = 0;
  private readonly ctrl = new BitsnapStoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("data-theme", this.ctrl.config.theme);
  }

  override disconnectedCallback(): void {
    this._lifecycle++;
    super.disconnectedCallback();
  }

  private async handleClick(): Promise<void> {
    const targetId = (this.variantId || this.productId).trim();
    if (!targetId || this.disabled || this._busy) return;
    const qty = Math.max(1, Math.floor(Number(this.quantity) || 1));

    if (this.mode === "checkout") {
      const proceed = dispatchBitsnapEvent(
        this,
        "bitsnap:checkout-start",
        { items: [{ id: targetId, quantity: qty }] },
        { cancelable: true },
      );
      if (!proceed) return;

      this._busy = true;
      const lifecycle = this._lifecycle;
      try {
        const res = await createCheckoutSession(this.ctrl.config, {
          items: [{ id: targetId, quantity: qty }],
          locale: this.ctrl.config.locale,
        });
        if ("url" in res) {
          dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
            url: res.url,
            orderId: res.orderId,
            sessionID: res.sessionID,
            provider: "checkout",
          });
          if (res.url && typeof window !== "undefined") {
            window.location.href = res.url;
          }
        } else if (res.comingSoonUrl != null) {
          // Removed (or moved) while `/buy` was pending: drop the late answer.
          if (this.isConnected && lifecycle === this._lifecycle) {
            openComingSoonPage(this, "bitsnap-buy-button", res);
          }
        } else {
          dispatchBitsnapEvent(this, "bitsnap:error", {
            source: "bitsnap-buy-button",
            code: String(res.type ?? "checkout_error"),
            message: String(res.error ?? "Checkout failed"),
          });
        }
      } catch (err) {
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-buy-button",
          message: err instanceof Error ? err.message : "Checkout failed",
          cause: err,
        });
      } finally {
        this._busy = false;
      }
      return;
    }

    this.ctrl.store.addProduct({
      productID: targetId,
      quantity: qty,
    });
    if (this.openCart) {
      this.ctrl.runtime.openCart();
    }
  }

  override render() {
    const fallbackLabel = this.mode === "checkout" ? "Buy now" : "Add to cart";
    return html`
      <button
        type="button"
        part="button"
        class="bs-btn"
        ?disabled=${this.disabled || this._busy || !(this.variantId || this.productId)}
        @click=${this.handleClick}
      >
        <slot>${fallbackLabel}</slot>
      </button>
    `;
  }
}
