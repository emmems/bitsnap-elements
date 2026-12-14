import { css, html, LitElement, type PropertyValues } from "lit";
import {
  mapGooglePayConfiguration,
  type StoredGooglePayConfig,
} from "@bitsnap/core/cart";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { authorizeOneClickPayment, fetchPreOrderDetails } from "../rpc";
import { baseStyles } from "../styles";

const GOOGLE_PAY_SCRIPT_URL = "https://pay.google.com/gp/p/js/pay.js";
const GOOGLE_PAY_SCRIPT_ID = "bitsnap-google-pay-js";

interface GooglePaymentsClient {
  isReadyToPay(request: Record<string, unknown>): Promise<{ result: boolean }>;
  createButton(options: {
    buttonColor?: string;
    buttonType?: string;
    onClick: () => void;
  }): HTMLElement;
  loadPaymentData(request: Record<string, unknown>): Promise<{
    email?: string;
    paymentMethodData?: {
      description?: string;
      tokenizationData?: { token?: string };
      info?: { billingAddress?: Record<string, string> };
    };
    shippingAddress?: Record<string, string>;
    shippingOptionData?: { id?: string };
  }>;
}

interface GooglePayWindow extends Window {
  google?: {
    payments?: {
      api?: {
        PaymentsClient: new (options: {
          environment: "TEST" | "PRODUCTION";
        }) => GooglePaymentsClient;
      };
    };
  };
}

let googlePayLoader: Promise<GooglePayWindow["google"]> | null = null;

export function resetGooglePayLoader(): void {
  googlePayLoader = null;
}

function loadGooglePayScript(): Promise<GooglePayWindow["google"]> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Pay requires a browser."));
  }
  const win = window as GooglePayWindow;
  if (win.google?.payments?.api?.PaymentsClient) {
    return Promise.resolve(win.google);
  }
  if (googlePayLoader) return googlePayLoader;

  googlePayLoader = new Promise((resolve, reject) => {
    let script = document.getElementById(
      GOOGLE_PAY_SCRIPT_ID,
    ) as HTMLScriptElement | null;
    const onLoad = () => {
      if (win.google?.payments?.api?.PaymentsClient) {
        resolve(win.google);
      } else {
        reject(new Error("Google Pay SDK did not initialize."));
      }
    };
    const onError = () => reject(new Error("Failed to load Google Pay SDK."));

    if (!script) {
      script = document.createElement("script");
      script.id = GOOGLE_PAY_SCRIPT_ID;
      script.src = GOOGLE_PAY_SCRIPT_URL;
      script.async = true;
      script.addEventListener("load", onLoad, { once: true });
      script.addEventListener("error", onError, { once: true });
      document.head.appendChild(script);
    } else {
      script.addEventListener("load", onLoad, { once: true });
      script.addEventListener("error", onError, { once: true });
    }
  });

  googlePayLoader.catch(() => {
    googlePayLoader = null;
  });
  return googlePayLoader;
}

export class BitsnapGooglePayElement extends LitElement {
  static properties = {
    productId: { type: String, attribute: "product-id" },
    quantity: { type: Number },
    buttonColor: { type: String, attribute: "button-color" },
    test: { type: Boolean },
    _available: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      .bs-gpay-mount {
        display: inline-flex;
      }
    `,
  ];

  productId?: string;
  quantity = 1;
  buttonColor: "default" | "black" | "white" = "default";
  test = false;

  private _available = false;
  private _gpConfig: StoredGooglePayConfig | null = null;
  private _client: GooglePaymentsClient | null = null;
  private _mounted = false;
  private readonly ctrl = new BitsnapStoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    this._mounted = true;
    void this.initGooglePay();
  }

  override disconnectedCallback(): void {
    this._mounted = false;
    this.clearMount();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      (changed.has("buttonColor") && changed.get("buttonColor") !== undefined) ||
      (changed.has("test") && changed.get("test") !== undefined)
    ) {
      void this.initGooglePay();
    }
  }

  private clearMount(): void {
    const container = this.renderRoot.querySelector(".bs-gpay-mount");
    if (container) container.innerHTML = "";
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

  private async initGooglePay(): Promise<void> {
    const cfg = this.ctrl.config;
    if (!cfg.projectId) return;

    try {
      const gp = await this.ctrl.runtime.walletAvailability.googlePay(
        cfg.projectId,
      );
      if (!this._mounted || !gp.isAvailable) {
        this._available = false;
        this.clearMount();
        return;
      }
      this._gpConfig = gp;

      const google = await loadGooglePayScript();
      if (!this._mounted || !google?.payments?.api?.PaymentsClient) return;

      const client = new google.payments.api.PaymentsClient({
        environment: this.test ? "TEST" : "PRODUCTION",
      });
      const ready = await client.isReadyToPay({
        apiVersion: 2,
        apiVersionMinor: 0,
        allowedPaymentMethods: [
          {
            type: "CARD",
            parameters: {
              allowedAuthMethods: ["PAN_ONLY", "CRYPTOGRAM_3DS"],
              allowedCardNetworks: ["MASTERCARD", "VISA"],
            },
          },
        ],
      });
      if (!this._mounted || !ready.result) {
        this._available = false;
        this.clearMount();
        return;
      }

      this._client = client;
      this._available = true;
      await this.updateComplete;

      const container = this.renderRoot.querySelector(".bs-gpay-mount");
      if (container && this._mounted) {
        container.innerHTML = "";
        const btn = client.createButton({
          buttonColor: this.buttonColor,
          onClick: () => {
            void this.handlePayClick();
          },
        });
        container.appendChild(btn);
      }
    } catch {
      this._available = false;
      this.clearMount();
    }
  }

  private async handlePayClick(): Promise<void> {
    const items = this.getItems();
    if (!this._client || !this._gpConfig || items.length === 0) return;

    const proceed = dispatchBitsnapEvent(
      this,
      "bitsnap:checkout-start",
      {
        items: items.map((i) => ({ id: i.productID, quantity: i.quantity })),
      },
      { cancelable: true },
    );
    if (!proceed) return;

    try {
      const state = this.ctrl.cartState;
      const preview = await fetchPreOrderDetails(this.ctrl.config, {
        items,
        countryCode: state.country,
        couponCode: state.couponCode,
        selectedDeliveryMethod: state.selectedDeliveryMethod,
      });

      const request = mapGooglePayConfiguration({
        items: items.map((i) => ({
          id: i.productID,
          productID: i.productID,
          quantity: i.quantity,
        })),
        googlePayConfig: this._gpConfig,
        checkout: {
          products: [],
          couponCode: state.couponCode,
          country: state.country,
          selectedDeliveryMethod: state.selectedDeliveryMethod,
        },
        result: {
          totalAmount: preview.totalAmount ?? 0,
          currency: preview.currency ?? "PLN",
          country: preview.country ?? "PL",
          methods: (preview.methods ?? []).map((m) => ({
            id: m.id,
            name: m.name,
            description: m.description ?? "",
            amount: m.amount,
          })),
          selectedDeliveryMethod: preview.selectedDeliveryMethod,
          couponValue: preview.couponValue,
        } as Parameters<typeof mapGooglePayConfiguration>[0]["result"],
        cartRequiresShipping: (preview.methods?.length ?? 0) > 0,
        locale: this.ctrl.config.locale,
      });

      if (!request) {
        throw new Error("Could not build Google Pay payment request.");
      }

      const paymentData = await this._client.loadPaymentData(
        request as unknown as Record<string, unknown>,
      );

      const authRes = await authorizeOneClickPayment(this.ctrl.config, {
        gateway: "GOOGLE_PAY",
        paymentData: paymentData.paymentMethodData?.tokenizationData?.token ?? "",
        paymentMethod: paymentData.paymentMethodData?.description ?? "CARD",
        transactionIdentifier: `gp_${Date.now()}`,
        items,
        email: paymentData.email,
        countryCode: state.country,
        couponCode: state.couponCode,
        selectedDeliveryMethod:
          paymentData.shippingOptionData?.id ?? state.selectedDeliveryMethod,
      });

      if (authRes.isSuccess !== true) {
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-google-pay",
          message: "Google Pay authorization failed",
        });
        return;
      }

      if (!this.productId) {
        this.ctrl.store.clear();
      }
      dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
        orderId: authRes.transactionId,
        url: authRes.redirectUrl,
        provider: "google-pay",
      });
    } catch (err) {
      dispatchBitsnapEvent(this, "bitsnap:error", {
        source: "bitsnap-google-pay",
        message: err instanceof Error ? err.message : "Google Pay failed",
        cause: err,
      });
    }
  }

  override render() {
    return html`<div
      class="bs-gpay-mount"
      part="button-container"
      ?hidden=${!this._available}
    ></div>`;
  }
}
