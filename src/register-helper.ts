import { BitsnapApplePayElement } from "./elements/apple-pay";
import { BitsnapBuyButtonElement } from "./elements/buy-button";
import { BitsnapCartElement } from "./elements/cart";
import { BitsnapGooglePayElement } from "./elements/google-pay";
import { BitsnapInpostPayElement } from "./elements/inpost-pay";
import { BitsnapProductsElement } from "./elements/products";
import { BitsnapProviderElement } from "./elements/provider";
import { BitsnapRevolutPayElement } from "./elements/revolut-pay";

export const BITSNAP_ELEMENT_TAGS = {
  provider: "bitsnap-provider",
  cart: "bitsnap-cart",
  products: "bitsnap-products",
  buyButton: "bitsnap-buy-button",
  inpostPay: "bitsnap-inpost-pay",
  googlePay: "bitsnap-google-pay",
  applePay: "bitsnap-apple-pay",
  revolutPay: "bitsnap-revolut-pay",
} as const;

const REGISTRY: ReadonlyArray<readonly [string, CustomElementConstructor]> = [
  [BITSNAP_ELEMENT_TAGS.provider, BitsnapProviderElement],
  [BITSNAP_ELEMENT_TAGS.cart, BitsnapCartElement],
  [BITSNAP_ELEMENT_TAGS.products, BitsnapProductsElement],
  [BITSNAP_ELEMENT_TAGS.buyButton, BitsnapBuyButtonElement],
  [BITSNAP_ELEMENT_TAGS.inpostPay, BitsnapInpostPayElement],
  [BITSNAP_ELEMENT_TAGS.googlePay, BitsnapGooglePayElement],
  [BITSNAP_ELEMENT_TAGS.applePay, BitsnapApplePayElement],
  [BITSNAP_ELEMENT_TAGS.revolutPay, BitsnapRevolutPayElement],
];

/**
 * Idempotently registers all `<bitsnap-*>` Custom Elements.
 * Pure export (does not auto-register on import; use `@bitsnap/elements/register` for side-effectful registration).
 */
export function registerBitsnapElements(): void {
  if (typeof customElements === "undefined") return;
  for (const [tag, ctor] of REGISTRY) {
    if (!customElements.get(tag)) {
      customElements.define(tag, ctor);
    }
  }
}
