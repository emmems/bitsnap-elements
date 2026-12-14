import { css, html, LitElement, type PropertyValues } from "lit";
import {
  cartStoreToExpressLocal,
  ExpressCartSession,
  fetchExpressAvailability,
  fetchInpostPayStatus,
  INPOST_IZI_BUTTON_TAG,
  initInpostWidget,
  inpostIziButtonAttributes,
  inpostLanguage,
  loadInpostWidget,
  pollProviderStatus,
  readExpressCart,
  readInpostPublicConfig,
  startExpressProvider,
  writeExpressCart,
  type ExpressCartLocal,
  type ExpressCartUpload,
} from "@bitsnap/core/express";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { baseStyles } from "../styles";
import { ELEMENTS_CLIENT_TAG } from "../version";

export class BitsnapInpostPayElement extends LitElement {
  static properties = {
    productId: { type: String, attribute: "product-id" },
    quantity: { type: Number },
    _ready: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      :host([hidden]) {
        display: none;
      }
    `,
  ];

  productId?: string;
  quantity = 1;

  private _ready = false;
  private _iziButton: HTMLElement | null = null;
  private _abort: AbortController | null = null;
  private readonly ctrl = new BitsnapStoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    void this.setupWidget();
  }

  override disconnectedCallback(): void {
    this._abort?.abort();
    this._abort = null;
    this.removeLightDomButton();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (
      (changed.has("productId") && changed.get("productId") !== undefined) ||
      (changed.has("quantity") && changed.get("quantity") !== undefined)
    ) {
      void this.setupWidget();
    }
  }

  private removeLightDomButton(): void {
    if (this._iziButton != null) {
      this._iziButton.remove();
      this._iziButton = null;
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

  private async setupWidget(): Promise<void> {
    const cfg = this.ctrl.config;
    const upload = this.buildUpload();
    if (!cfg.projectId || upload == null) {
      this._ready = false;
      this.removeLightDomButton();
      return;
    }

    this._abort?.abort();
    const abort = new AbortController();
    this._abort = abort;

    try {
      const availability = await fetchExpressAvailability(
        {
          projectID: cfg.projectId,
          host: cfg.host,
          fetch: cfg.fetch as ((input: string, init?: RequestInit) => Promise<Response>) | undefined,
          signal: abort.signal,
          clientTag: ELEMENTS_CLIENT_TAG,
        },
        upload,
      );
      if (abort.signal.aborted) return;

      const inpostProvider = availability?.providers?.inpostPay;
      const publicConfig =
        inpostProvider?.available === true
          ? readInpostPublicConfig(
              inpostProvider.publicConfig,
              inpostProvider.environment,
            )
          : undefined;
      if (publicConfig == null) {
        this._ready = false;
        this.removeLightDomButton();
        return;
      }

      const namespace = await loadInpostWidget(publicConfig.environment, {
        scriptUrl: publicConfig.scriptUrl,
      });
      if (abort.signal.aborted) return;

      const session = this.buildSession();
      const clientOpts = {
        projectID: cfg.projectId,
        host: cfg.host,
        fetch: cfg.fetch as ((input: string, init?: RequestInit) => Promise<Response>) | undefined,
        clientTag: ELEMENTS_CLIENT_TAG,
      };

      initInpostWidget({
        namespace,
        owner: {
          projectID: cfg.projectId,
          host: cfg.host,
          merchantClientId: publicConfig.merchantClientId,
        },
        options: {
          merchantClientId: publicConfig.merchantClientId,
          basketBindingApiKey:
            session.getInpostBindingApiKey() ?? publicConfig.basketBindingApiKey,
          apiBaseUrl: publicConfig.apiBaseUrl,
          language: inpostLanguage(cfg.locale),
          unboundWidgetClicked: async () => {
            const started = await session.start("inpostPay", {
              locale: cfg.locale,
              environment:
                publicConfig.environment === "test" ? "test" : "production",
              start: (req) => startExpressProvider(clientOpts, "inpostPay", req),
            });
            if (!started.ok) {
              dispatchBitsnapEvent(this, "bitsnap:error", {
                source: "bitsnap-inpost-pay",
                code: started.code,
                message: started.message,
              });
              throw new Error(started.message);
            }
            const key =
              started.value.start.publicConfig?.basketBindingApiKey ?? "";
            if (key) session.storeInpostBindingApiKey(key);
            return key;
          },
          handleBasketEvent: async (evt) => {
            if (evt === "basketProductChanged") {
              await session.reconcileFromServer();
              return true;
            }
            if (evt === "orderCreated") {
              const status = await pollProviderStatus({
                check: () =>
                  session.status((cartId, cartToken) =>
                    fetchInpostPayStatus(clientOpts, cartId, cartToken),
                  ),
                signal: abort.signal,
              });
              if (status?.ok && status.status === "completed") {
                session.completePurchase();
                dispatchBitsnapEvent(this, "bitsnap:checkout-complete", {
                  orderId: status.orderId,
                  provider: "inpost-pay",
                });
              }
              return true;
            }
            return false;
          },
        },
      });

      this.mountLightDomButton();
      this._ready = true;
    } catch (err) {
      if (!abort.signal.aborted) {
        this._ready = false;
        this.removeLightDomButton();
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-inpost-pay",
          message: err instanceof Error ? err.message : "InPost Pay failed",
          cause: err,
        });
      }
    }
  }

  private mountLightDomButton(): void {
    this.removeLightDomButton();
    const btn = document.createElement(INPOST_IZI_BUTTON_TAG);
    btn.setAttribute("slot", "inpost");
    const attrs = inpostIziButtonAttributes({
      bindingPlace: this.productId ? "PRODUCT_CARD" : "BASKET_SUMMARY",
      ...(this.productId ? { productId: this.productId } : {}),
    });
    for (const [k, v] of Object.entries(attrs)) {
      btn.setAttribute(k, v);
    }
    this._iziButton = btn;
    this.appendChild(btn);
  }

  override render() {
    return html`<slot name="inpost" ?hidden=${!this._ready}></slot>`;
  }
}
