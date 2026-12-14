import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetInpostWidgetLoader,
  resetRevolutLoader,
} from "@bitsnap/core/express";
import {
  BitsnapApplePayElement,
  BitsnapInpostPayElement,
  BitsnapProviderElement,
  BitsnapRevolutPayElement,
  registerBitsnapElements,
  resetDefaultRuntime,
  resetGooglePayLoader,
} from "../src/index";

registerBitsnapElements();

describe("express payment Custom Elements", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    document.head.innerHTML = "";
    localStorage.clear();
    resetDefaultRuntime();
    resetInpostWidgetLoader();
    resetRevolutLoader();
    resetGooglePayLoader();
    delete (window as unknown as { ApplePaySession?: unknown }).ApplePaySession;
    delete (window as unknown as { InPostPayWidget?: unknown }).InPostPayWidget;
    delete (window as unknown as { __INPOST_PAY_WIDGET__?: unknown })
      .__INPOST_PAY_WIDGET__;
    delete window.RevolutCheckout;
    delete (window as unknown as { google?: unknown }).google;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    resetDefaultRuntime();
    vi.restoreAllMocks();
  });

  it("<bitsnap-inpost-pay> appends <inpost-izi-button slot='inpost'> in Light DOM and cleans it up on disconnect", async () => {
    (window as unknown as { InPostPayWidget: unknown }).InPostPayWidget = {
      init: vi.fn(() => ({ refresh: vi.fn(), rerender: vi.fn() })),
    };

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          environment: "production",
          providers: {
            inpostPay: {
              available: true,
              environment: "production",
              reasons: [],
              publicConfig: {
                merchantClientId: "merchant_123",
                environment: "production",
              },
            },
            revolutPay: { available: false, environment: "production", reasons: [] },
            adyen: { available: false, environment: "production", reasons: [] },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_inpost");
    provider.setAttribute("storage-key-prefix", "inp:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });

    const el = document.createElement(
      "bitsnap-inpost-pay",
    ) as BitsnapInpostPayElement;
    el.setAttribute("product-id", "prod_1");
    el.setAttribute("quantity", "1");
    provider.appendChild(el);
    await new Promise((r) => setTimeout(r, 30));
    await el.updateComplete;

    // Must be queryable in Light DOM via document.querySelector
    const lightBtn = document.querySelector("inpost-izi-button");
    expect(lightBtn).not.toBeNull();
    expect(lightBtn?.getAttribute("slot")).toBe("inpost");
    expect(lightBtn?.parentElement).toBe(el);

    // Shadow DOM exposes the named slot
    expect(el.shadowRoot?.querySelector('slot[name="inpost"]')).not.toBeNull();

    // Disconnecting removes the Light DOM child cleanly
    el.remove();
    expect(document.querySelector("inpost-izi-button")).toBeNull();
  });

  it("<bitsnap-apple-pay> stays hidden when unavailable and constructs ApplePaySession synchronously on click when available", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("IsOneClickPaymentAvailable")) {
        return new Response(
          JSON.stringify({ applePay: true, googlePay: false }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("GetPreOrderDetails")) {
        return new Response(
          JSON.stringify({
            totalAmount: 2500,
            country: "PL",
            currency: "PLN",
            methods: [],
            requiresShipping: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200 });
    });

    // 1. Browser without ApplePaySession -> button stays hidden
    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_ap");
    provider.setAttribute("storage-key-prefix", "ap:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });

    const ap = document.createElement(
      "bitsnap-apple-pay",
    ) as BitsnapApplePayElement;
    ap.setAttribute("product-id", "prod_ap");
    provider.appendChild(ap);
    await new Promise((r) => setTimeout(r, 20));
    await ap.updateComplete;
    expect(ap.shadowRoot?.querySelector("button")).toBeNull();

    // 2. Browser WITH ApplePaySession -> button renders and constructs session synchronously on click
    const beginSpy = vi.fn();
    const ctorSpy = vi.fn();
    class MockApplePaySession {
      static STATUS_SUCCESS = 0;
      static STATUS_FAILURE = 1;
      static canMakePayments() {
        return true;
      }
      onvalidatemerchant: unknown = null;
      onpaymentauthorized: unknown = null;
      oncancel: unknown = null;
      constructor(version: number, req: unknown) {
        ctorSpy(version, req);
      }
      begin() {
        beginSpy();
      }
      abort() {}
      completeMerchantValidation() {}
      completePayment() {}
    }
    (window as unknown as { ApplePaySession: unknown }).ApplePaySession =
      MockApplePaySession;

    ap.remove();
    provider.appendChild(ap);
    await new Promise((r) => setTimeout(r, 30));
    await ap.updateComplete;

    const btn = ap.shadowRoot?.querySelector<HTMLButtonElement>("button");
    expect(btn).not.toBeNull();
    expect(btn!.disabled).toBe(false);

    // Click must construct ApplePaySession synchronously (zero awaits before ctorSpy!)
    btn!.click();
    expect(ctorSpy).toHaveBeenCalledTimes(1);
    expect(beginSpy).toHaveBeenCalledTimes(1);
  });

  it("<bitsnap-revolut-pay> mounts with direct HTMLElement ref inside Shadow DOM and calls destroy() on disconnect", async () => {
    const mountSpy = vi.fn();
    const destroySpy = vi.fn();
    const onSpy = vi.fn();

    window.RevolutCheckout = {
      payments: vi.fn(async () => ({
        revolutPay: {
          mount: mountSpy,
          on: onSpy,
          destroy: destroySpy,
        },
      })),
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("GetPreOrderDetails")) {
        return new Response(
          JSON.stringify({
            totalAmount: 4200,
            currency: "PLN",
            country: "PL",
            methods: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          environment: "production",
          providers: {
            inpostPay: { available: false, environment: "production", reasons: [] },
            revolutPay: {
              available: true,
              environment: "production",
              reasons: [],
              publicConfig: {
                publicKey: "pk_live_123",
                mode: "prod",
              },
            },
            adyen: { available: false, environment: "production", reasons: [] },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_rev");
    provider.setAttribute("storage-key-prefix", "rev:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });

    const rev = document.createElement(
      "bitsnap-revolut-pay",
    ) as BitsnapRevolutPayElement;
    rev.setAttribute("product-id", "prod_rev");
    provider.appendChild(rev);
    await new Promise((r) => setTimeout(r, 30));
    await rev.updateComplete;

    expect(mountSpy).toHaveBeenCalledTimes(1);
    const [mountTarget, mountOpts] = mountSpy.mock.calls[0];
    expect(mountTarget).toBeInstanceOf(HTMLElement);
    expect(mountTarget.getRootNode()).toBe(rev.shadowRoot);
    expect(mountOpts.totalAmount).toBe(4200);
    expect(mountOpts.currency).toBe("PLN");
    expect(mountOpts.mobileRedirectUrls.success).toContain("bitsnap_express=revolutPay");

    rev.remove();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it("<bitsnap-google-pay> mounts PaymentsClient.createButton inside Shadow DOM", async () => {
    const createButtonSpy = vi.fn(() => {
      const btn = document.createElement("button");
      btn.textContent = "Google Pay";
      return btn;
    });
    const isReadySpy = vi.fn(async () => ({ result: true }));

    (window as unknown as { google: unknown }).google = {
      payments: {
        api: {
          PaymentsClient: class {
            isReadyToPay = isReadySpy;
            createButton = createButtonSpy;
            loadPaymentData = vi.fn();
          },
        },
      },
    };

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          applePay: false,
          googlePay: true,
          googlePayConfig: {
            gateway: "stripe",
            gatewayMerchantId: "gm_1",
            merchantName: "Test Shop",
            merchantId: "m_1",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_gp");
    provider.setAttribute("storage-key-prefix", "gp:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });

    const gp = document.createElement("bitsnap-google-pay") as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    gp.setAttribute("product-id", "prod_gp");
    gp.setAttribute("button-color", "black");
    gp.setAttribute("test", "");
    provider.appendChild(gp);
    await new Promise((r) => setTimeout(r, 30));
    await gp.updateComplete;

    expect(isReadySpy).toHaveBeenCalledTimes(1);
    expect(createButtonSpy).toHaveBeenCalledTimes(1);
    expect(gp.shadowRoot?.querySelector(".bs-gpay-mount button")?.textContent).toBe(
      "Google Pay",
    );
  });

  it("<bitsnap-apple-pay> handles AuthorizeOneClickPayment isSuccess: false and isSuccess: true", async () => {
    let authResponse: Record<string, unknown> = { isSuccess: false };
    const authBodies: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("IsOneClickPaymentAvailable")) {
        return new Response(
          JSON.stringify({ applePay: true, googlePay: false }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("GetPreOrderDetails")) {
        return new Response(
          JSON.stringify({
            totalAmount: 2500,
            country: "PL",
            currency: "PLN",
            methods: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("AuthorizeOneClickPayment")) {
        authBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify(authResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    });

    const completePaymentSpy = vi.fn();
    let lastSession: {
      onpaymentauthorized: ((event: { payment: { token?: { paymentData?: unknown; paymentMethod?: unknown; transactionIdentifier?: string } } }) => void) | null;
    } | null = null;

    class MockApplePaySession {
      static STATUS_SUCCESS = 0;
      static STATUS_FAILURE = 1;
      static canMakePayments() {
        return true;
      }
      onvalidatemerchant: unknown = null;
      onpaymentauthorized:
        | ((event: { payment: { token?: { paymentData?: unknown; paymentMethod?: unknown; transactionIdentifier?: string } } }) => void)
        | null = null;
      oncancel: unknown = null;
      constructor() {
        lastSession = this;
      }
      begin() {}
      abort() {}
      completeMerchantValidation() {}
      completePayment(status: number) {
        completePaymentSpy(status);
      }
    }
    (window as unknown as { ApplePaySession: unknown }).ApplePaySession =
      MockApplePaySession;

    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_ap_auth");
    provider.setAttribute("storage-key-prefix", "apauth:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
    provider.runtime.store.addProduct({ productID: "prod_ap", quantity: 1 });

    const ap = document.createElement(
      "bitsnap-apple-pay",
    ) as BitsnapApplePayElement;
    provider.appendChild(ap);
    await new Promise((r) => setTimeout(r, 30));
    await ap.updateComplete;

    const errorSpy = vi.fn();
    const completeSpy = vi.fn();
    ap.addEventListener("bitsnap:error", errorSpy);
    ap.addEventListener("bitsnap:checkout-complete", completeSpy);

    const btn = ap.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
    btn.click();

    // Case 1: isSuccess: false -> STATUS_FAILURE, bitsnap:error, cart intact, no checkout-complete
    lastSession!.onpaymentauthorized!({
      payment: {
        token: {
          paymentData: { data: "enc" },
          paymentMethod: { network: "Visa" },
          transactionIdentifier: "tx_ap_1",
        },
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(authBodies[0]?.gateway).toBe("APPLE_PAY");
    expect(completePaymentSpy).toHaveBeenCalledWith(MockApplePaySession.STATUS_FAILURE);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(completeSpy).not.toHaveBeenCalled();
    expect(provider.runtime.store.getSnapshot().products).toHaveLength(1);

    // Case 2: isSuccess: true -> STATUS_SUCCESS, cart cleared, checkout-complete with orderId = transactionId
    authResponse = {
      isSuccess: true,
      transactionId: "txn_ap_ok",
      redirectUrl: "https://bitsnap.pl/thanks",
    };
    btn.click();
    lastSession!.onpaymentauthorized!({
      payment: {
        token: {
          paymentData: { data: "enc2" },
          paymentMethod: { network: "Visa" },
          transactionIdentifier: "tx_ap_2",
        },
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(completePaymentSpy).toHaveBeenLastCalledWith(
      MockApplePaySession.STATUS_SUCCESS,
    );
    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect((completeSpy.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      orderId: "txn_ap_ok",
      url: "https://bitsnap.pl/thanks",
      provider: "apple-pay",
    });
    expect(provider.runtime.store.getSnapshot().products).toHaveLength(0);
  });

  it("<bitsnap-google-pay> handles AuthorizeOneClickPayment isSuccess: false and isSuccess: true", async () => {
    let authResponse: Record<string, unknown> = { isSuccess: false };
    const authBodies: Array<Record<string, unknown>> = [];
    let onClickHandler: (() => void) | null = null;

    (window as unknown as { google: unknown }).google = {
      payments: {
        api: {
          PaymentsClient: class {
            isReadyToPay = vi.fn(async () => ({ result: true }));
            createButton = vi.fn((opts: { onClick: () => void }) => {
              onClickHandler = opts.onClick;
              return document.createElement("button");
            });
            loadPaymentData = vi.fn(async () => ({
              email: "buyer@example.com",
              paymentMethodData: {
                description: "Visa •••• 4242",
                tokenizationData: { token: "tok_gp_123" },
              },
            }));
          },
        },
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("IsOneClickPaymentAvailable")) {
        return new Response(
          JSON.stringify({
            applePay: false,
            googlePay: true,
            googlePayConfig: {
              gateway: "stripe",
              gatewayMerchantId: "gm_1",
              merchantName: "Test Shop",
              merchantId: "m_1",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("GetPreOrderDetails")) {
        return new Response(
          JSON.stringify({
            totalAmount: 3000,
            country: "PL",
            currency: "PLN",
            methods: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("AuthorizeOneClickPayment")) {
        authBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify(authResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    });

    const provider = document.createElement(
      "bitsnap-provider",
    ) as BitsnapProviderElement;
    provider.setAttribute("project-id", "proj_gp_auth");
    provider.setAttribute("storage-key-prefix", "gpauth:");
    document.body.appendChild(provider);
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
    provider.runtime.store.addProduct({ productID: "prod_gp", quantity: 1 });

    const gp = document.createElement("bitsnap-google-pay") as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    provider.appendChild(gp);
    await new Promise((r) => setTimeout(r, 30));
    await gp.updateComplete;

    const errorSpy = vi.fn();
    const completeSpy = vi.fn();
    gp.addEventListener("bitsnap:error", errorSpy);
    gp.addEventListener("bitsnap:checkout-complete", completeSpy);

    // Case 1: isSuccess: false -> bitsnap:error, cart intact, no checkout-complete
    onClickHandler!();
    await new Promise((r) => setTimeout(r, 30));

    expect(authBodies[0]?.gateway).toBe("GOOGLE_PAY");
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(completeSpy).not.toHaveBeenCalled();
    expect(provider.runtime.store.getSnapshot().products).toHaveLength(1);

    // Case 2: isSuccess: true -> cart cleared, checkout-complete with orderId = transactionId
    authResponse = {
      isSuccess: true,
      transactionId: "txn_gp_ok",
      redirectUrl: "https://bitsnap.pl/gp-thanks",
    };
    onClickHandler!();
    await new Promise((r) => setTimeout(r, 30));

    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect((completeSpy.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      orderId: "txn_gp_ok",
      url: "https://bitsnap.pl/gp-thanks",
      provider: "google-pay",
    });
    expect(provider.runtime.store.getSnapshot().products).toHaveLength(0);
  });
});
