import { css, html, LitElement, type PropertyValues } from "lit";
import {
  cartStoreToExpressLocal,
  createRevolutPayments,
  ExpressCartSession,
  fetchExpressAvailability,
  fetchRevolutPayStatus,
  loadRevolutCheckout,
  pollProviderStatus,
  readExpressCart,
  readRevolutPublicConfig,
  revolutLocale,
  revolutOrderToken,
  startExpressProvider,
  withExpressReturn,
  writeExpressCart,
  type ExpressCartLocal,
  type ExpressCartUpload,
  type RevolutPayModule,
} from "@bitsnap/core/express";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { fetchPreOrderDetails } from "../rpc";
import { baseStyles } from "../styles";
import { ELEMENTS_CLIENT_TAG } from "../version";

export class BitsnapRevolutPayElement extends LitElement {
  static properties = {
    productId: { type: String, attribute: "product-id" },
    quantity: { type: Number },
    test: { type: Boolean },
    _available: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      .bs-revolut-mount {
        min-width: 160px;
      }
    `,
  ];

  productId?: string;
  quantity = 1;
  test = false;

  private _available = false;
  private _revolutPay: RevolutPayModule | null = null;
  private _abort: AbortController | null = null;
  private _mounted = false;

  private readonly ctrl = new BitsnapStoreController(this);

  private get mountContainerEl(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".bs-revolut-mount");
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this._mounted = true;
    void this.setupRevolutPay();
  }

  override disconnectedCallback(): void {
    this._mounted = false;
    this._abort?.abort();
    this._abort = null;
    this.destroyRevolut();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      (changed.has("productId") && changed.get("productId") !== undefined) ||
      (changed.has("quantity") && changed.get("quantity") !== undefined) ||
      (changed.has("test") && changed.get("test") !== undefined)
    ) {
      void this.setupRevolutPay();
    }
  }

  private destroyRevolut(): void {
    if (this._revolutPay != null) {
      try {
        this._revolutPay.destroy();
      } catch {
        // Ignore teardown errors from third-party SDK.
      }
      this._revolutPay = null;
    }
  }

  private buildUpload(): ExpressCartUpload | undefined {
    const locale = this.ctrl.config.locale;
    if (this.productId?.trim()) {
      return {
        locale,
        items: [
          {
            id: this.productId.trim(),
            quantity: Math.max(1, Math.floor(Number(this.quantity) || 1)),
          },
        ],
      };
    }
    return this.ctrl.store.buildLocalCartUpload(locale);
  }

  private buildSession(): ExpressCartSession {
    const cfg = this.ctrl.config;
    const productId = this.productId?.trim();
    const qty = Math.max(1, Math.floor(Number(this.quantity) || 1));

    const local: ExpressCartLocal = productId
      ? {
          lines: () => [{ id: productId, quantity: qty }],
          signature: () => `${productId}:${qty}`,
          upload: (locale) => ({
            locale,
            items: [{ id: productId, quantity: qty }],
          }),
          adoptSnapshot: () => {},
          appendLines: () => {},
          removeLines: () => {},
        }
      : cartStoreToExpressLocal({
          cart: this.ctrl.store,
          host: cfg.host,
          projectID: cfg.projectId,
        });

    const clientOpts = {
      projectID: cfg.projectId,
      host: cfg.host,
      fetch: cfg.fetch as ((input: string, init?: RequestInit) => Promise<Response>) | undefined,
      clientTag: ELEMENTS_CLIENT_TAG,
    };

    return new ExpressCartSession({
      projectID: cfg.projectId,
      host: cfg.host,
      local,
      storage: cfg.storage ?? undefined,
      write: (upload, current) => writeExpressCart(clientOpts, upload, current),
      read: (cartId, cartToken) => readExpressCart(clientOpts, cartId, cartToken),
    });
  }

  private async setupRevolutPay(): Promise<void> {
    const cfg = this.ctrl.config;
    const upload = this.buildUpload();
    if (!cfg.projectId || upload == null) {
      this._available = false;
      this.destroyRevolut();
      return;
    }

    this._abort?.abort();
    const abort = new AbortController();
    this._abort = abort;

    try {
      const clientOpts = {
        projectID: cfg.projectId,
        host: cfg.host,
        fetch: cfg.fetch as ((input: string, init?: RequestInit) => Promise<Response>) | undefined,
        signal: abort.signal,
        clientTag: ELEMENTS_CLIENT_TAG,
      };

      const availability = await fetchExpressAvailability(clientOpts, upload);
      if (abort.signal.aborted || !this._mounted) return;

      const provider = availability?.providers?.revolutPay;
      const publicConfig =
        provider?.available === true
          ? readRevolutPublicConfig(provider.publicConfig)
          : undefined;
      if (publicConfig == null) {
        this._available = false;
        this.destroyRevolut();
        return;
      }

      const mode = this.test ? "sandbox" : publicConfig.mode;
      const namespace = await loadRevolutCheckout(mode);
      if (abort.signal.aborted || !this._mounted) return;

      const payments = await createRevolutPayments(namespace, {
        publicKey: publicConfig.publicKey,
        mode,
        locale: revolutLocale(cfg.locale),
      });
      if (abort.signal.aborted || !this._mounted) return;

      this.destroyRevolut();
      this._available = true;
      await this.updateComplete;

      const target = this.mountContainerEl;
      if (!target || !this._mounted) return;

      const session = this.buildSession();
      const currentHref =
        typeof window !== "undefined" ? window.location.href : "https://localhost/";
      const cartId = session.getRecord()?.cartId ?? "pending";

      const revolutPay = payments.revolutPay;
      this._revolutPay = revolutPay;

      revolutPay.on("payment", (event) => {
        if (event.type === "success") {
          void pollProviderStatus({
            check: () =>
              session.status((id, token) =>
                fetchRevolutPayStatus(clientOpts, id, token),
              ),
            signal: abort.signal,
          }).then((status) => {
            if (status?.ok && status.status === "completed") {
              session.completePurchase();
              dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
                orderId: status.orderId ?? event.orderId,
                provider: "revolut-pay",
              });
            }
          });
        } else if (event.type === "error") {
          session.keepCart();
          dispatchBitsnapEvent(this, "bitsnap:error", {
            source: "bitsnap-revolut-pay",
            message: event.error?.message || "Revolut Pay failed",
          });
        } else if (event.type === "cancel") {
          session.keepCart();
        }
      });

      const state = this.ctrl.cartState;
      const preview = await fetchPreOrderDetails(
        cfg,
        {
          items: upload.items.map((item) => ({
            productID: item.id,
            quantity: item.quantity,
          })),
          countryCode: state.country,
          couponCode: state.couponCode,
          selectedDeliveryMethod: state.selectedDeliveryMethod,
        },
        abort.signal,
      );
      if (abort.signal.aborted || !this._mounted) return;

      // Pass direct HTMLElement ref inside Shadow DOM (never a string selector)
      const currency = preview.currency || "PLN";
      const totalAmount = preview.totalAmount ?? 0;
      revolutPay.mount(target, {
        currency,
        totalAmount,
        mobileRedirectUrls: {
          success: withExpressReturn(currentHref, {
            provider: "revolutPay",
            cartId,
            result: "success",
          }),
          failure: withExpressReturn(currentHref, {
            provider: "revolutPay",
            cartId,
            result: "failure",
          }),
          cancel: withExpressReturn(currentHref, {
            provider: "revolutPay",
            cartId,
            result: "cancel",
          }),
        },
        createOrder: async () => {
          const started = await session.start("revolutPay", {
            locale: cfg.locale,
            environment: mode === "sandbox" ? "test" : "production",
            returnUrl: currentHref,
            cancelUrl: currentHref,
            start: (req) => startExpressProvider(clientOpts, "revolutPay", req),
          });
          if (!started.ok) {
            dispatchBitsnapEvent(this, "bitsnap:error", {
              source: "bitsnap-revolut-pay",
              code: started.code,
              message: started.message,
            });
            throw new Error(started.message);
          }
          return { publicId: revolutOrderToken(started.value.start) };
        },
      });
    } catch (err) {
      if (!abort.signal.aborted && this._mounted) {
        this._available = false;
        this.destroyRevolut();
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-revolut-pay",
          message: err instanceof Error ? err.message : "Revolut Pay failed",
          cause: err,
        });
      }
    }
  }

  override render() {
    return html`<div
      class="bs-revolut-mount"
      part="button-container"
      ?hidden=${!this._available}
    ></div>`;
  }
}
