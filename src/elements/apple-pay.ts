import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import {
  buildApplePayPaymentRequest,
  isApplePayBrowserSupported,
  type ApplePayPaymentRequestPayload,
} from "@bitsnap/core/cart";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import {
  authorizeOneClickPayment,
  fetchPreOrderDetails,
  validateApplePayMerchant,
  type PreOrderDetailsResponse,
} from "../rpc";
import { baseStyles } from "../styles";

interface ApplePaySessionInstance {
  begin(): void;
  abort(): void;
  completeMerchantValidation(session: unknown): void;
  completePayment(status: number): void;
  onvalidatemerchant: ((event: { validationURL: string }) => void) | null;
  onpaymentauthorized:
    | ((event: {
        payment: {
          token?: {
            paymentData?: unknown;
            paymentMethod?: unknown;
            transactionIdentifier?: string;
          };
          shippingContact?: {
            emailAddress?: string;
            phoneNumber?: string;
            givenName?: string;
            familyName?: string;
            addressLines?: string[];
            locality?: string;
            postalCode?: string;
            countryCode?: string;
          };
        };
      }) => void)
    | null;
  oncancel: (() => void) | null;
}

interface ApplePaySessionConstructor {
  new (
    version: number,
    paymentRequest: ApplePayPaymentRequestPayload,
  ): ApplePaySessionInstance;
  STATUS_SUCCESS: number;
  STATUS_FAILURE: number;
  canMakePayments(): boolean;
}

export class BitsnapApplePayElement extends LitElement {
  static properties = {
    productId: { type: String, attribute: "product-id" },
    quantity: { type: Number },
    _available: { state: true },
    _prefetchedRequest: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }

      .bs-apple-pay-btn {
        display: inline-block;
        -webkit-appearance: -apple-pay-button;
        appearance: -apple-pay-button;
        -apple-pay-button-type: buy;
        -apple-pay-button-style: black;
        min-width: 160px;
        min-height: 44px;
        border: 0;
        border-radius: var(--bitsnap-radius);
        cursor: pointer;
      }
    `,
  ];

  productId?: string;
  quantity = 1;

  private _available = false;
  private _prefetchedRequest: ApplePayPaymentRequestPayload | null = null;
  private _mounted = false;
  private _abort: AbortController | null = null;

  private readonly ctrl = new BitsnapStoreController(this, {
    onChange: () => {
      if (!this.productId && this._available) {
        void this.prefetchPreview();
      }
    },
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this._mounted = true;
    void this.checkAvailabilityAndPrefetch();
  }

  override disconnectedCallback(): void {
    this._mounted = false;
    this._abort?.abort();
    this._abort = null;
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      (changed.has("productId") && changed.get("productId") !== undefined) ||
      (changed.has("quantity") && changed.get("quantity") !== undefined)
    ) {
      void this.checkAvailabilityAndPrefetch();
    }
  }

  private getItems(): Array<{ productID: string; quantity: number }> {
    if (this.productId?.trim()) {
      return [
        {
          productID: this.productId.trim(),
          quantity: Math.max(1, Math.floor(Number(this.quantity) || 1)),
        },
      ];
    }
    return this.ctrl.cartState.products.map((p) => ({
      productID: p.productID,
      quantity: p.quantity,
    }));
  }

  private async checkAvailabilityAndPrefetch(): Promise<void> {
    if (!isApplePayBrowserSupported()) {
      this._available = false;
      this._prefetchedRequest = null;
      return;
    }

    const cfg = this.ctrl.config;
    if (!cfg.projectId) {
      this._available = false;
      return;
    }

    const backendOk = await this.ctrl.runtime.walletAvailability.applePay(
      cfg.projectId,
    );
    if (!this._mounted) return;
    this._available = backendOk;
    if (backendOk) {
      await this.prefetchPreview();
    }
  }

  private async prefetchPreview(): Promise<void> {
    const items = this.getItems();
    const cfg = this.ctrl.config;
    if (!cfg.projectId || items.length === 0) {
      this._prefetchedRequest = null;
      return;
    }

    this._abort?.abort();
    const abort = new AbortController();
    this._abort = abort;

    try {
      const state = this.ctrl.cartState;
      const preview: PreOrderDetailsResponse = await fetchPreOrderDetails(
        cfg,
        {
          items,
          countryCode: state.country,
          couponCode: state.couponCode,
          selectedDeliveryMethod: state.selectedDeliveryMethod,
        },
        abort.signal,
      );
      if (abort.signal.aborted || !this._mounted) return;

      this._prefetchedRequest =
        buildApplePayPaymentRequest({
          result: {
            totalAmount: preview.totalAmount,
            country: preview.country ?? "PL",
            currency: preview.currency ?? "PLN",
            methods: (preview.methods ?? []).map((m) => ({
              id: m.id,
              name: m.name,
              description: m.description ?? "",
              amount: m.amount,
            })),
          } as Parameters<typeof buildApplePayPaymentRequest>[0]["result"],
          totalLabel: "Total",
          requiresShipping: (preview.methods?.length ?? 0) > 0,
        }) ?? null;
    } catch {
      if (!abort.signal.aborted) {
        this._prefetchedRequest = null;
      }
    }
  }

  private handleClick(): void {
    const SessionCtor = (
      window as unknown as { ApplePaySession?: ApplePaySessionConstructor }
    ).ApplePaySession;
    const paymentRequest = this._prefetchedRequest;
    const items = this.getItems();

    if (!SessionCtor || !paymentRequest || items.length === 0) {
      return;
    }

    const proceed = dispatchBitsnapEvent(
      this,
      "bitsnap:checkout-start",
      {
        items: items.map((i) => ({ id: i.productID, quantity: i.quantity })),
      },
      { cancelable: true },
    );
    if (!proceed) return;

    // Must be constructed synchronously inside the click gesture handler
    const session = new SessionCtor(3, paymentRequest);

    session.onvalidatemerchant = (event) => {
      void validateApplePayMerchant(this.ctrl.config, event.validationURL)
        .then((merchantSession) => {
          session.completeMerchantValidation(merchantSession);
        })
        .catch((err) => {
          session.abort();
          dispatchBitsnapEvent(this, "bitsnap:error", {
            source: "bitsnap-apple-pay",
            message:
              err instanceof Error
                ? err.message
                : "Apple Pay merchant validation failed",
            cause: err,
          });
        });
    };

    session.onpaymentauthorized = (event) => {
      const state = this.ctrl.cartState;
      const token = event.payment.token;
      const contact = event.payment.shippingContact;

      void authorizeOneClickPayment(this.ctrl.config, {
        gateway: "APPLE_PAY",
        paymentData: JSON.stringify(token?.paymentData ?? {}),
        paymentMethod: JSON.stringify(token?.paymentMethod ?? {}),
        transactionIdentifier:
          token?.transactionIdentifier ?? `ap_${Date.now()}`,
        items,
        email: contact?.emailAddress,
        phone: contact?.phoneNumber,
        countryCode: contact?.countryCode ?? state.country,
        postCode: contact?.postalCode ?? state.postalCode,
        couponCode: state.couponCode,
        selectedDeliveryMethod: state.selectedDeliveryMethod,
      })
        .then((res) => {
          if (res.isSuccess !== true) {
            session.completePayment(SessionCtor.STATUS_FAILURE);
            dispatchBitsnapEvent(this, "bitsnap:error", {
              source: "bitsnap-apple-pay",
              message: "Apple Pay authorization failed",
            });
            return;
          }
          session.completePayment(SessionCtor.STATUS_SUCCESS);
          if (!this.productId) {
            this.ctrl.store.clear();
          }
          dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
            orderId: res.transactionId,
            url: res.redirectUrl,
            provider: "apple-pay",
          });
        })
        .catch((err) => {
          session.completePayment(SessionCtor.STATUS_FAILURE);
          dispatchBitsnapEvent(this, "bitsnap:error", {
            source: "bitsnap-apple-pay",
            message:
              err instanceof Error ? err.message : "Apple Pay authorization failed",
            cause: err,
          });
        });
    };

    session.begin();
  }

  override render() {
    if (!this._available) return nothing;
    return html`
      <button
        type="button"
        part="button"
        class="bs-apple-pay-btn"
        aria-label="Apple Pay"
        ?disabled=${this._prefetchedRequest == null}
        @click=${this.handleClick}
      ></button>
    `;
  }
}
