import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BitsnapBuyButtonElement,
  BitsnapProductsElement,
  BitsnapProviderElement,
  registerBitsnapElements,
  resetDefaultRuntime,
} from "../src/index";

registerBitsnapElements();

describe("<bitsnap-products> and <bitsnap-buy-button>", () => {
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

  it("renders catalog products, formats prices, selects variants, paginates, and adds to cart", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          totalCount: 2,
          items: [
            {
              id: "prod_mug",
              uniqueSlug: "ceramic-mug",
              name: "Ceramic Mug",
              shortDescription: "Nice mug",
              image: null,
              price: 4900,
              currency: "PLN",
              compareAtPrice: null,
              priceFrom: false,
              variantCount: 2,
              isRecurring: false,
              available: true,
              addToCart: true,
              variants: [
                { id: "var_small", name: "Small", price: 4900, currency: "PLN" },
                { id: "var_large", name: "Large", price: 6900, currency: "PLN" },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    document.body.innerHTML = `
      <bitsnap-provider id="p" project-id="proj_cat" storage-key-prefix="cat:">
        <bitsnap-products id="list" page-size="1" product-href="/shop/{slug}" show-cart-on-add></bitsnap-products>
      </bitsnap-provider>
    `;

    const provider = document.getElementById("p") as BitsnapProviderElement;
    const list = document.getElementById("list") as BitsnapProductsElement;
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
    const openSpy = vi.spyOn(provider.runtime, "openCart");

    await list.loadProducts();
    await list.updateComplete;

    const titleLink = list.shadowRoot?.querySelector<HTMLAnchorElement>('[part="title"]');
    expect(titleLink?.textContent).toBe("Ceramic Mug");
    expect(titleLink?.getAttribute("href")).toBe("/shop/ceramic-mug");

    const variantSelect = list.shadowRoot?.querySelector<HTMLSelectElement>(
      '[part="variant-select"]',
    );
    expect(variantSelect).not.toBeNull();
    variantSelect!.value = "var_large";
    variantSelect!.dispatchEvent(new Event("change"));
    await list.updateComplete;

    const addBtn = list.shadowRoot?.querySelector<HTMLButtonElement>(
      '[part="add-button"]',
    );
    addBtn!.click();

    const items = provider.runtime.store.getSnapshot().products;
    expect(items).toHaveLength(1);
    expect(items[0].productID).toBe("var_large");
    expect(openSpy).toHaveBeenCalledTimes(1);

    // Pagination visible since totalCount=2 and pageSize=1
    const pagination = list.shadowRoot?.querySelector('[part="pagination"]');
    expect(pagination).not.toBeNull();
  });

  it("<bitsnap-buy-button> supports default slot, add mode with variant-id/quantity, and checkout mode", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ url: "https://bitsnap.pl/pay/123", orderId: "o1" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    document.body.innerHTML = `
      <bitsnap-provider id="p" project-id="proj_btn" storage-key-prefix="btn:">
        <bitsnap-buy-button id="add-btn" product-id="p1" variant-id="v1" quantity="2" open-cart>Custom Buy</bitsnap-buy-button>
        <bitsnap-buy-button id="buy-btn" product-id="p2" mode="checkout">Instant Checkout</bitsnap-buy-button>
      </bitsnap-provider>
    `;

    const provider = document.getElementById("p") as BitsnapProviderElement;
    provider.runtime.updateConfig({ fetch: fetchMock as typeof fetch });
    const openSpy = vi.spyOn(provider.runtime, "openCart");

    const addBtn = document.getElementById("add-btn") as BitsnapBuyButtonElement;
    const buyBtn = document.getElementById("buy-btn") as BitsnapBuyButtonElement;
    await Promise.all([addBtn.updateComplete, buyBtn.updateComplete]);

    addBtn.shadowRoot?.querySelector<HTMLButtonElement>("button")!.click();
    const products = provider.runtime.store.getSnapshot().products;
    expect(products).toHaveLength(1);
    expect(products[0].productID).toBe("v1");
    expect(products[0].quantity).toBe(2);
    expect(openSpy).toHaveBeenCalledTimes(1);

    const completeSpy = vi.fn();
    buyBtn.addEventListener("bitsnap:checkout-complete", completeSpy);
    buyBtn.shadowRoot?.querySelector<HTMLButtonElement>("button")!.click();
    await new Promise((r) => setTimeout(r, 20));

    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect((completeSpy.mock.calls[0][0] as CustomEvent).detail.orderId).toBe("o1");
  });
});
