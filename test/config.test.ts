import { describe, expect, it } from "vitest";
import {
  buildProductHrefTemplate,
  contrastForeground,
  DEFAULT_ACCENT,
  DEFAULT_HOST,
  DEFAULT_LOCALE,
  mergeShopConfig,
  normalizeHost,
  parseTheme,
  readScriptConfig,
  safeHexColor,
} from "../src/config";

describe("config helpers", () => {
  it("validates and expands hex colors safely", () => {
    expect(safeHexColor("#abc")).toBe("#aabbcc");
    expect(safeHexColor("#112233")).toBe("#112233");
    expect(safeHexColor("  #FFF  ")).toBe("#ffffff");
    expect(safeHexColor("red")).toBe(DEFAULT_ACCENT);
    expect(safeHexColor("javascript:alert(1)")).toBe(DEFAULT_ACCENT);
    expect(safeHexColor("#12345; background:url(x)")).toBe(DEFAULT_ACCENT);
  });

  it("computes readable contrast foregrounds", () => {
    expect(contrastForeground("#000000")).toBe("#ffffff");
    expect(contrastForeground("#111827")).toBe("#ffffff");
    expect(contrastForeground("#ffffff")).toBe("#111111");
    expect(contrastForeground("#facc15")).toBe("#111111");
  });

  it("normalizes hosts and rejects unsafe schemes", () => {
    expect(normalizeHost("https://bitsnap.pl///")).toBe("https://bitsnap.pl");
    expect(normalizeHost("http://localhost:4321/")).toBe("http://localhost:4321");
    expect(normalizeHost("")).toBe("");
    expect(normalizeHost("javascript:alert(1)")).toBe(DEFAULT_HOST);
    expect(normalizeHost("not-a-url")).toBe(DEFAULT_HOST);
  });

  it("parses theme values", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("LIGHT")).toBe("light");
    expect(parseTheme("auto")).toBe("auto");
    expect(parseTheme("sepia")).toBe("auto");
  });

  it("reads data-* config from script element", () => {
    const script = document.createElement("script");
    script.setAttribute("data-project", "proj_123");
    script.setAttribute("data-host", "https://shop.example.com/");
    script.setAttribute("data-locale", "en");
    script.setAttribute("data-theme", "dark");
    script.setAttribute("data-accent", "#0af");
    script.setAttribute("data-storage-key-prefix", "shopA:");
    script.setAttribute("data-product-href", "/products/{slug}");

    const parsed = readScriptConfig(script);
    expect(parsed).toEqual({
      projectId: "proj_123",
      host: "https://shop.example.com",
      locale: "en",
      theme: "dark",
      accent: "#00aaff",
      storageKeyPrefix: "shopA:",
      productHref: "/products/{slug}",
    });
  });

  it("merges shop configs with defaults", () => {
    const merged = mergeShopConfig(
      { projectId: "p1", locale: "en", accent: "#fff" },
      { theme: "dark" },
    );
    expect(merged.projectId).toBe("p1");
    expect(merged.host).toBe(DEFAULT_HOST);
    expect(merged.locale).toBe("en-US");
    expect(merged.theme).toBe("dark");
    expect(merged.accent).toBe("#ffffff");
    expect(merged.accentFg).toBe("#111111");

    const defaults = mergeShopConfig();
    expect(defaults.locale).toBe(DEFAULT_LOCALE);
    expect(defaults.accent).toBe(DEFAULT_ACCENT);
  });

  it("builds safe product hrefs and blocks unsafe schemes", () => {
    expect(
      buildProductHrefTemplate("/p/{slug}?id={id}", {
        id: "prod 1",
        uniqueSlug: "cool-mug",
      }),
    ).toBe("/p/cool-mug?id=prod%201");

    expect(
      buildProductHrefTemplate("https://store.example.com/item/{id}", {
        id: "42",
      }),
    ).toBe("https://store.example.com/item/42");

    expect(
      buildProductHrefTemplate("javascript:alert({id})", { id: "1" }),
    ).toBeUndefined();
    expect(
      buildProductHrefTemplate("//evil.example.com/{id}", { id: "1" }),
    ).toBeUndefined();
  });
});
