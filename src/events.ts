import type { CartState } from "@bitsnap/core/cart";

export interface BitsnapCartChangeDetail {
  state: CartState;
  count: number;
}

export interface BitsnapCheckoutStartDetail {
  items: ReadonlyArray<{ id: string; quantity: number }>;
  couponCode?: string;
  country?: string;
  deliveryMethod?: string;
}

export interface BitsnapCheckoutCompleteDetail {
  url?: string;
  orderId?: string;
  sessionID?: string;
  provider?: "checkout" | "apple-pay" | "google-pay" | "inpost-pay" | "revolut-pay";
}

export interface BitsnapErrorDetail {
  source: string;
  code?: string;
  message: string;
  cause?: unknown;
}

/**
 * The shop takes no payments yet and the buyer is about to go to its
 * "payments soon" page (`url`, already checked to be that shop's page on a
 * Bitsnap origin). Cancelable: `preventDefault()` keeps the buyer on the page.
 * No `bitsnap:error` or `bitsnap:checkout-complete` follows, and the cart stays.
 */
export interface BitsnapPaymentsSoonDetail {
  source: "bitsnap-buy-button" | "bitsnap-cart";
  url: string;
}

export function dispatchBitsnapEvent<T>(
  target: EventTarget,
  type:
    | "bitsnap:cart-change"
    | "bitsnap:checkout-start"
    | "bitsnap:checkout-complete"
    | "bitsnap:payments-soon"
    | "bitsnap:error",
  detail: T,
  options?: { cancelable?: boolean },
): boolean {
  const event = new CustomEvent<T>(type, {
    detail,
    bubbles: true,
    composed: true,
    cancelable: options?.cancelable ?? false,
  });
  return target.dispatchEvent(event);
}
