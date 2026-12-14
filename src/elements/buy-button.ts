import { css, html, LitElement } from "lit";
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
  private readonly ctrl = new BitsnapStoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("data-theme", this.ctrl.config.theme);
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
