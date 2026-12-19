import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/navigation", () => ({ openPage: vi.fn() }));

import { trustedComingSoonUrl } from "../src/coming-soon";
import { openPage } from "../src/navigation";
import {
  BitsnapBuyButtonElement,
  BitsnapCartElement,
  BitsnapProviderElement,
  registerBitsnapElements,
  resetDefaultRuntime,
} from "../src/index";

registerBitsnapElements();

const PROJECT = "proj_soon";
const SOON = `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon&product=p2`;

describe("trustedComingSoonUrl", () => {
  const context = { host: "https://sklep.example.pl", projectId: PROJECT, productId: "p2" };

  it("accepts this shop's page on bitsnap.pl, also when requests go through a shop domain", () => {
    expect(trustedComingSoonUrl(SOON, context)).toBe(SOON);
    expect(
      trustedComingSoonUrl(`https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon`, context),
    ).toBe(`https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon`);
  });

  it("accepts the configured host's origin (a self-hosted or local backend)", () => {
    const local = { host: "http://localhost:4321", projectId: PROJECT, productId: "p2" };
    const url = `http://localhost:4321/payment/unavailable/${PROJECT}?reason=soon&product=p2`;
    expect(trustedComingSoonUrl(url, local)).toBe(url);
  });

  it.each([
    ["another host", `https://evil.example/payment/unavailable/${PROJECT}?reason=soon&product=p2`],
    ["a look-alike host", `https://bitsnap.pl.evil.example/payment/unavailable/${PROJECT}?reason=soon`],
    ["plain http on bitsnap.pl", `http://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon`],
    ["another port", `https://bitsnap.pl:8443/payment/unavailable/${PROJECT}?reason=soon`],
    ["user info", `https://user@bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon`],
    ["another shop", "https://bitsnap.pl/payment/unavailable/other_proj?reason=soon&product=p2"],
    ["another product", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon&product=p9`],
    ["two products", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon&product=p2&product=p2`],
    ["another reason", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=gone&product=p2`],
    ["no reason", `https://bitsnap.pl/payment/unavailable/${PROJECT}?product=p2`],
    ["two reasons", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon&reason=soon`],
    ["an extra parameter", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon&next=https://evil.example`],
    ["a fragment", `https://bitsnap.pl/payment/unavailable/${PROJECT}?reason=soon#x`],
    ["another path", `https://bitsnap.pl/payment/unavailable/${PROJECT}/x?reason=soon`],
    ["a path that walks out", `https://bitsnap.pl/payment/unavailable/${PROJECT}/../../login?reason=soon`],
    ["a relative path", `/payment/unavailable/${PROJECT}?reason=soon`],
    ["a protocol-relative URL", `//evil.example/payment/unavailable/${PROJECT}?reason=soon`],
    ["javascript:", "javascript:alert(1)"],
    ["data:", "data:text/html,<script>alert(1)</script>"],
    ["an empty string", ""],
  ])("rejects %s", (_name, url) => {
    expect(trustedComingSoonUrl(url, context)).toBeUndefined();
  });

  it("trusts the page's own origin when host is empty (same-origin setup)", () => {
    const own = `${window.location.origin}/payment/unavailable/${PROJECT}?reason=soon&product=p2`;
    const sameOrigin = { host: "", projectId: PROJECT, productId: "p2" };
    expect(trustedComingSoonUrl(own, sameOrigin)).toBe(new URL(own).href);
    expect(trustedComingSoonUrl(SOON, sameOrigin)).toBe(SOON);
    expect(
      trustedComingSoonUrl(`https://evil.example/payment/unavailable/${PROJECT}?reason=soon`, sameOrigin),
    ).toBeUndefined();
  });

  it("rejects a product parameter when the request named no product, and non-strings", () => {
    expect(
      trustedComingSoonUrl(SOON, { host: "https://bitsnap.pl", projectId: PROJECT }),
    ).toBeUndefined();
    expect(trustedComingSoonUrl(42, context)).toBeUndefined();
    expect(trustedComingSoonUrl({ href: SOON }, context)).toBeUndefined();
  });
});

type BuyAnswer = { status: number; body: unknown };

function mountWithBuyAnswer(answer: BuyAnswer, markup: string) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/public-commerce/buy")) {
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("GetPreOrderDetails")) {
      return new Response(JSON.stringify({ totalAmount: 5000, currency: "PLN", country: "PL" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("{}", { status: 200 });
  });
  document.body.innerHTML = `
    <bitsnap-provider id="p" project-id="${PROJECT}" storage-key-prefix="soon:">${markup}</bitsnap-provider>
  `;
  const provider = document.getElementById("p") as BitsnapProviderElement;
  provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
  const buyCalls = () =>
    fetchMock.mock.calls.filter(([u]) => String(u).includes("/public-commerce/buy")).length;
  return { provider, fetchMock, buyCalls };
}

function listen(target: EventTarget) {
  const seen: Record<string, CustomEvent[]> = {
    "bitsnap:payments-soon": [],
    "bitsnap:error": [],
    "bitsnap:checkout-complete": [],
  };
  for (const type of Object.keys(seen)) {
    target.addEventListener(type, (event) => seen[type].push(event as CustomEvent));
  }
  return seen;
}

const settle = () => new Promise((r) => setTimeout(r, 20));
const noGateway = (extra: Record<string, unknown> = {}): BuyAnswer => ({
  status: 400,
  body: { success: false, code: "no-payment-gateway", error: "Brak bramki", ...extra },
});

describe("<bitsnap-buy-button mode=checkout> on a shop without payments", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    resetDefaultRuntime();
    vi.mocked(openPage).mockClear();
  });
  afterEach(() => {
    document.body.innerHTML = "";
    resetDefaultRuntime();
  });

  async function clickBuy(answer: BuyAnswer) {
    const env = mountWithBuyAnswer(
      answer,
      `<bitsnap-buy-button id="buy" product-id="p2" mode="checkout">Kup</bitsnap-buy-button>`,
    );
    const button = document.getElementById("buy") as BitsnapBuyButtonElement;
    await button.updateComplete;
    const seen = listen(document);
    button.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    return { ...env, seen, button };
  }

  it("opens the shop's payments soon page once, with no error, success or second request", async () => {
    const { seen, buyCalls } = await clickBuy(noGateway({ comingSoonUrl: SOON }));
    expect(buyCalls()).toBe(1);
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(openPage).toHaveBeenCalledWith(SOON);
    expect(seen["bitsnap:payments-soon"].map((e) => e.detail)).toEqual([
      { source: "bitsnap-buy-button", url: SOON },
    ]);
    expect(seen["bitsnap:error"]).toHaveLength(0);
    expect(seen["bitsnap:checkout-complete"]).toHaveLength(0);
    expect(localStorage.getItem("soon:bitsnap-pending-order")).toBeNull();
  });

  it("stays on the page when a listener cancels bitsnap:payments-soon", async () => {
    document.addEventListener("bitsnap:payments-soon", (e) => e.preventDefault(), { once: true });
    const { seen } = await clickBuy(noGateway({ comingSoonUrl: SOON }));
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:payments-soon"]).toHaveLength(1);
    expect(seen["bitsnap:error"]).toHaveLength(0);
  });

  it("reports the error as before when the server sends no address (older backend)", async () => {
    const { seen } = await clickBuy(noGateway());
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:payments-soon"]).toHaveLength(0);
    expect(seen["bitsnap:error"].map((e) => e.detail)).toEqual([
      { source: "bitsnap-buy-button", code: "badInput", message: "no-payment-gateway" },
    ]);
  });

  it.each([
    ["another host", "https://evil.example/payment/unavailable/proj_soon?reason=soon&product=p2"],
    ["another shop", "https://bitsnap.pl/payment/unavailable/other?reason=soon&product=p2"],
    ["another product", "https://bitsnap.pl/payment/unavailable/proj_soon?reason=soon&product=p9"],
    ["javascript:", "javascript:alert(1)"],
  ])("ignores a forged address (%s) and reports the error", async (_name, url) => {
    const { seen } = await clickBuy(noGateway({ comingSoonUrl: url }));
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:payments-soon"]).toHaveLength(0);
    expect(seen["bitsnap:error"]).toHaveLength(1);
  });

  it("does not follow an address that comes with another code", async () => {
    const { seen } = await clickBuy({
      status: 400,
      body: { success: false, code: "gateway-not-configured", error: "x", comingSoonUrl: SOON },
    });
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:error"].map((e) => e.detail.message)).toEqual(["gateway-not-configured"]);
  });
});

describe("<bitsnap-cart> on a shop without payments", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    resetDefaultRuntime();
    vi.mocked(openPage).mockClear();
  });
  afterEach(() => {
    document.body.innerHTML = "";
    resetDefaultRuntime();
  });

  async function checkout(answer: BuyAnswer) {
    const env = mountWithBuyAnswer(answer, `<bitsnap-cart id="cart" mode="floating"></bitsnap-cart>`);
    const cart = document.getElementById("cart") as BitsnapCartElement;
    await cart.updateComplete;
    env.provider.runtime.store.addProduct({ productID: "p2", quantity: 2 });
    await cart.updateComplete;
    const dialog = cart.shadowRoot!.querySelector("dialog") as HTMLDialogElement;
    vi.spyOn(dialog, "showModal").mockImplementation(() => dialog.setAttribute("open", ""));
    cart.show();
    await cart.updateComplete;
    const seen = listen(document);
    cart.shadowRoot!.querySelector<HTMLButtonElement>('[part="checkout"]')!.click();
    await settle();
    await cart.updateComplete;
    return { ...env, cart, seen };
  }

  it("opens the page, keeps the cart and shows no error", async () => {
    const { cart, seen, provider, buyCalls } = await checkout(noGateway({ comingSoonUrl: SOON }));
    expect(buyCalls()).toBe(1);
    expect(openPage).toHaveBeenCalledWith(SOON);
    expect(seen["bitsnap:payments-soon"].map((e) => e.detail)).toEqual([
      { source: "bitsnap-cart", url: SOON },
    ]);
    expect(seen["bitsnap:error"]).toHaveLength(0);
    expect(seen["bitsnap:checkout-complete"]).toHaveLength(0);
    expect(provider.runtime.store.getSnapshot().products).toMatchObject([
      { productID: "p2", quantity: 2 },
    ]);
    expect(cart.shadowRoot!.querySelector(".bs-error")).toBeNull();
    expect(localStorage.getItem("soon:bitsnap-pending-order")).toBeNull();
  });

  it("shows the error as before without an address", async () => {
    const { cart, seen } = await checkout(noGateway());
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:error"]).toHaveLength(1);
    expect(cart.shadowRoot!.querySelector(".bs-error")?.textContent).toBe("no-payment-gateway");
  });
});

/**
 * Mounts with a `/buy` that stays pending until `answer()` is called, so a test
 * can close, reopen or remove the element while the request is in flight.
 */
function mountWithPendingBuy(markup: string) {
  let release!: (answer: BuyAnswer) => void;
  const pending = new Promise<BuyAnswer>((resolve) => {
    release = resolve;
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/public-commerce/buy")) {
      const answer = await pending;
      return new Response(JSON.stringify(answer.body), {
        status: answer.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.includes("GetPreOrderDetails")) {
      return new Response(JSON.stringify({ totalAmount: 5000, currency: "PLN", country: "PL" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("{}", { status: 200 });
  });
  document.body.innerHTML = `
    <bitsnap-provider id="p" project-id="${PROJECT}" storage-key-prefix="soon:">${markup}</bitsnap-provider>
  `;
  const provider = document.getElementById("p") as BitsnapProviderElement;
  provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
  const answer = async (a: BuyAnswer) => {
    release(a);
    await settle();
  };
  return { provider, answer };
}

describe("a late /buy answer after the buyer moved on", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    resetDefaultRuntime();
    vi.mocked(openPage).mockClear();
  });
  afterEach(() => {
    document.body.innerHTML = "";
    resetDefaultRuntime();
  });

  async function startCartCheckout() {
    const env = mountWithPendingBuy(`<bitsnap-cart id="cart" mode="floating"></bitsnap-cart>`);
    const cart = document.getElementById("cart") as BitsnapCartElement;
    await cart.updateComplete;
    env.provider.runtime.store.addProduct({ productID: "p2", quantity: 2 });
    await cart.updateComplete;
    const dialog = cart.shadowRoot!.querySelector("dialog") as HTMLDialogElement;
    vi.spyOn(dialog, "showModal").mockImplementation(() => dialog.setAttribute("open", ""));
    cart.show();
    await cart.updateComplete;
    const seen = listen(document);
    const own = listen(cart);
    cart.shadowRoot!.querySelector<HTMLButtonElement>('[part="checkout"]')!.click();
    await settle();
    return { ...env, cart, seen, own };
  }

  function expectNothingHappened(seen: ReturnType<typeof listen>) {
    expect(openPage).not.toHaveBeenCalled();
    expect(seen["bitsnap:payments-soon"]).toHaveLength(0);
    expect(seen["bitsnap:error"]).toHaveLength(0);
    expect(seen["bitsnap:checkout-complete"]).toHaveLength(0);
  }

  it("cart: does not open the page when the buyer closed the drawer meanwhile", async () => {
    const { cart, seen, own, provider, answer } = await startCartCheckout();
    cart.close();
    await cart.updateComplete;
    await answer(noGateway({ comingSoonUrl: SOON }));
    await cart.updateComplete;
    expectNothingHappened(seen);
    expectNothingHappened(own);
    expect(provider.runtime.store.getSnapshot().products).toMatchObject([
      { productID: "p2", quantity: 2 },
    ]);
    expect(cart.shadowRoot!.querySelector(".bs-error")).toBeNull();
    // The busy guard is released: a new checkout can start.
    expect(
      cart.shadowRoot!.querySelector<HTMLButtonElement>('[part="checkout"]')!.disabled,
    ).toBe(false);
  });

  it("cart: does not open the page when the drawer was closed and opened again", async () => {
    const { cart, seen, own, answer } = await startCartCheckout();
    cart.close();
    await cart.updateComplete;
    cart.show();
    await cart.updateComplete;
    await answer(noGateway({ comingSoonUrl: SOON }));
    expectNothingHappened(seen);
    expectNothingHappened(own);
  });

  it("cart: does not open the page when the cart was removed from the page", async () => {
    const { cart, seen, own, provider, answer } = await startCartCheckout();
    cart.remove();
    await answer(noGateway({ comingSoonUrl: SOON }));
    expectNothingHappened(seen);
    expectNothingHappened(own);
    expect(provider.runtime.store.getSnapshot().products).toMatchObject([
      { productID: "p2", quantity: 2 },
    ]);
  });

  it("cart: still opens the page when the drawer stayed open", async () => {
    const { seen, answer } = await startCartCheckout();
    await answer(noGateway({ comingSoonUrl: SOON }));
    expect(openPage).toHaveBeenCalledWith(SOON);
    expect(seen["bitsnap:payments-soon"]).toHaveLength(1);
  });

  async function startBuy() {
    const env = mountWithPendingBuy(
      `<bitsnap-buy-button id="buy" product-id="p2" mode="checkout">Kup</bitsnap-buy-button>`,
    );
    const button = document.getElementById("buy") as BitsnapBuyButtonElement;
    await button.updateComplete;
    const seen = listen(document);
    const own = listen(button);
    button.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    return { ...env, button, seen, own };
  }

  it("buy button: does not open the page when the button was removed from the page", async () => {
    const { button, seen, own, answer } = await startBuy();
    button.remove();
    await answer(noGateway({ comingSoonUrl: SOON }));
    expectNothingHappened(seen);
    expectNothingHappened(own);
  });

  it("buy button: does not open the page when it was removed and put back meanwhile", async () => {
    const { button, provider, seen, own, answer } = await startBuy();
    button.remove();
    provider.append(button);
    await button.updateComplete;
    await answer(noGateway({ comingSoonUrl: SOON }));
    expectNothingHappened(seen);
    expectNothingHappened(own);
  });

  it("buy button: still opens the page when it stayed on the page", async () => {
    const { button, seen, answer } = await startBuy();
    await answer(noGateway({ comingSoonUrl: SOON }));
    await button.updateComplete;
    expect(openPage).toHaveBeenCalledWith(SOON);
    expect(seen["bitsnap:payments-soon"]).toHaveLength(1);
    expect(button.shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false);
  });
});
