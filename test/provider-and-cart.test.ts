import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BitsnapCartElement,
  BitsnapProviderElement,
  registerBitsnapElements,
  resetDefaultRuntime,
} from "../src/index";

registerBitsnapElements();

describe("<bitsnap-provider> and <bitsnap-cart>", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    resetDefaultRuntime();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    resetDefaultRuntime();
    vi.restoreAllMocks();
  });

  it("isolates cart state across multiple <bitsnap-provider> instances", async () => {
    document.body.innerHTML = `
      <bitsnap-provider id="p1" project-id="proj_one" storage-key-prefix="one:">
        <bitsnap-cart id="c1" mode="trigger"></bitsnap-cart>
      </bitsnap-provider>
      <bitsnap-provider id="p2" project-id="proj_two" storage-key-prefix="two:">
        <bitsnap-cart id="c2" mode="trigger"></bitsnap-cart>
      </bitsnap-provider>
    `;

    const p1 = document.getElementById("p1") as BitsnapProviderElement;
    const p2 = document.getElementById("p2") as BitsnapProviderElement;
    const c1 = document.getElementById("c1") as BitsnapCartElement;
    const c2 = document.getElementById("c2") as BitsnapCartElement;

    await Promise.all([
      p1.updateComplete,
      p2.updateComplete,
      c1.updateComplete,
      c2.updateComplete,
    ]);

    p1.runtime.store.addProduct({ productID: "sku_alpha", quantity: 2 });
    await Promise.all([c1.updateComplete, c2.updateComplete]);

    expect(p1.runtime.store.getSnapshot().products).toHaveLength(1);
    expect(p2.runtime.store.getSnapshot().products).toHaveLength(0);
    expect(c1.shadowRoot?.querySelector(".bs-badge")?.textContent).toBe("2");
    expect(c2.shadowRoot?.querySelector(".bs-badge")?.textContent).toBe("0");
  });

  it("opens native <dialog> via show()/close()/toggle() and emits cart & checkout events", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("GetPreOrderDetails")) {
        return new Response(
          JSON.stringify({
            totalAmount: 5000,
            subtotalAmount: 5000,
            currency: "PLN",
            country: "PL",
            methods: [{ id: "inpost", name: "InPost", amount: 1200 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/public-commerce/buy")) {
        return new Response(
          JSON.stringify({
            url: "https://bitsnap.pl/checkout/sess_1",
            orderId: "ord_1",
            sessionID: "sess_1",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200 });
    });

    document.body.innerHTML = `
      <bitsnap-provider id="p" project-id="proj_cart" storage-key-prefix="carttest:">
        <bitsnap-cart id="cart" mode="floating"></bitsnap-cart>
      </bitsnap-provider>
    `;
    const provider = document.getElementById("p") as BitsnapProviderElement;
    const cart = document.getElementById("cart") as BitsnapCartElement;
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
    await cart.updateComplete;

    const cartChangeSpy = vi.fn();
    cart.addEventListener("bitsnap:cart-change", cartChangeSpy);

    provider.runtime.store.addProduct({ productID: "prod_1", quantity: 1 });
    await cart.updateComplete;
    expect(cartChangeSpy).toHaveBeenCalledTimes(1);

    const dialog = cart.shadowRoot?.querySelector("dialog") as HTMLDialogElement;
    expect(dialog).not.toBeNull();
    const showModalSpy = vi.spyOn(dialog, "showModal").mockImplementation(() => {
      dialog.setAttribute("open", "");
    });
    const closeSpy = vi.spyOn(dialog, "close").mockImplementation(() => {
      dialog.removeAttribute("open");
    });

    cart.show();
    await cart.updateComplete;
    expect(cart.open).toBe(true);
    expect(showModalSpy).toHaveBeenCalledTimes(1);

    cart.toggle();
    await cart.updateComplete;
    expect(cart.open).toBe(false);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Cancelable bitsnap:checkout-start prevents checkout request
    cart.show();
    await cart.updateComplete;
    const cancelHandler = (e: Event) => e.preventDefault();
    cart.addEventListener("bitsnap:checkout-start", cancelHandler);

    const checkoutBtn = cart.shadowRoot?.querySelector<HTMLButtonElement>(
      '[part="checkout"]',
    );
    expect(checkoutBtn).not.toBeNull();
    checkoutBtn!.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("/public-commerce/buy")),
    ).toBe(false);

    // Without preventDefault, checkout succeeds and emits bitsnap:checkout-complete
    cart.removeEventListener("bitsnap:checkout-start", cancelHandler);
    const completeSpy = vi.fn();
    cart.addEventListener("bitsnap:checkout-complete", completeSpy);
    checkoutBtn!.click();
    await new Promise((r) => setTimeout(r, 20));
    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect((completeSpy.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      url: "https://bitsnap.pl/checkout/sess_1",
      orderId: "ord_1",
      provider: "checkout",
    });
  });
});
