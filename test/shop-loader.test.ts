import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapShopLoader, type BitsnapShopAPI } from "../src/embed/shop";

describe("shop.js stage-1 embed loader", () => {
  let shop: BitsnapShopAPI | null = null;

  beforeEach(() => {
    window.BitsnapShop?.destroy?.();
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    localStorage.clear();
    delete window.BitsnapShop;
  });

  afterEach(() => {
    shop?.destroy();
    shop = null;
  });

  it("replays pre-load queue and dispatches bitsnap:shop:ready", () => {
    const readySpy = vi.fn();
    window.addEventListener("bitsnap:shop:ready", readySpy, { once: true });

    const fnSpy = vi.fn();
    window.BitsnapShop = {
      q: [
        ["init", { projectId: "proj_q", storageKeyPrefix: "qtest:" }],
        ["addToCart", "prod_1", 2],
        fnSpy,
      ],
    } as unknown as BitsnapShopAPI;

    const script = document.createElement("script");
    script.src = "https://cdn.example.com/embed/shop.js";
    script.setAttribute("data-project", "proj_script");
    shop = bootstrapShopLoader(script);

    expect(readySpy).toHaveBeenCalledTimes(1);
    expect(fnSpy).toHaveBeenCalledWith(shop);
    expect(shop._config.projectId).toBe("proj_q");
    expect(shop.getCartCount()).toBe(2);
    expect(shop.loaded).toBe(false);
  });

  it("handles [data-bitsnap-add], [data-bitsnap-cart-count], and [data-bitsnap-cart-open] delegation", () => {
    document.body.innerHTML = `
      <button id="add" data-bitsnap-add="prod_a" data-bitsnap-qty="3">Add</button>
      <button id="open" data-bitsnap-cart-open>Open (<span data-bitsnap-cart-count>0</span>)</button>
    `;
    const script = document.createElement("script");
    script.src = "https://cdn.example.com/embed/shop.js";
    script.setAttribute("data-project", "proj_del");
    shop = bootstrapShopLoader(script);

    const changeSpy = vi.fn();
    const unsub = shop.onCartChange(changeSpy);

    document.getElementById("add")!.click();

    expect(shop.getCartCount()).toBe(3);
    expect(
      document.querySelector("[data-bitsnap-cart-count]")?.textContent,
    ).toBe("3");
    expect(changeSpy).toHaveBeenCalledWith(3);

    // No UI script loaded yet until cart open or custom element presence
    expect(document.querySelector('script[data-bitsnap-ui="true"]')).toBeNull();

    // Clicking [data-bitsnap-cart-open] lazy-loads shop-ui.js?v=<version>
    document.getElementById("open")!.click();
    const uiScript = document.querySelector<HTMLScriptElement>(
      'script[data-bitsnap-ui="true"]',
    );
    expect(uiScript).not.toBeNull();
    expect(uiScript!.src).toContain("shop-ui.js?v=");

    unsub();
  });

  it("lazy-loads shop-ui.js when <bitsnap-*> element is present in DOM", () => {
    document.body.innerHTML = `<bitsnap-products></bitsnap-products>`;
    const script = document.createElement("script");
    script.src = "https://bitsnap.pl/embed/shop.js";
    script.setAttribute("data-project", "proj_scan");

    shop = bootstrapShopLoader(script);

    const uiScript = document.querySelector<HTMLScriptElement>(
      'script[data-bitsnap-ui="true"]',
    );
    expect(uiScript).not.toBeNull();
    expect(uiScript!.src).toBe(
      `https://bitsnap.pl/embed/shop-ui.js?v=${shop.version}`,
    );
  });

  it("flushes queued openCart call once UI bridge attaches", () => {
    const script = document.createElement("script");
    script.src = "https://bitsnap.pl/embed/shop.js";
    shop = bootstrapShopLoader(script);

    shop.openCart();
    expect(shop.loaded).toBe(false);

    const openSpy = vi.fn();
    const syncSpy = vi.fn();
    shop._attachUI({
      openCart: openSpy,
      closeCart: vi.fn(),
      addToCart: vi.fn(),
      getCartCount: () => 0,
      syncConfig: syncSpy,
    });

    expect(shop.loaded).toBe(true);
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it("removes failed shop-ui.js script, clears pendingAfterLoad, and dispatches bitsnap:error on load error", async () => {
    const script = document.createElement("script");
    script.src = "https://bitsnap.pl/embed/shop.js";
    shop = bootstrapShopLoader(script);

    const errorSpy = vi.fn();
    window.addEventListener("bitsnap:error", errorSpy, { once: true });

    shop.openCart();
    const uiScript = document.querySelector<HTMLScriptElement>(
      'script[data-bitsnap-ui="true"]',
    );
    expect(uiScript).not.toBeNull();

    uiScript!.dispatchEvent(new Event("error"));
    await new Promise((r) => setTimeout(r, 0));

    // Failed script tag removed from DOM
    expect(document.querySelector('script[data-bitsnap-ui="true"]')).toBeNull();

    // bitsnap:error dispatched on window
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect((errorSpy.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
      source: "bitsnap-shop",
    });

    // Queued openCart was cleared and does NOT fire if UI attaches later
    const openSpy = vi.fn();
    shop._attachUI({
      openCart: openSpy,
      closeCart: vi.fn(),
      addToCart: vi.fn(),
      getCartCount: () => 0,
      syncConfig: vi.fn(),
    });
    expect(openSpy).not.toHaveBeenCalled();
  });
});
