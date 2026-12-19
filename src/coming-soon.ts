import { DEFAULT_HOST } from "@bitsnap/core";
import { dispatchBitsnapEvent, type BitsnapPaymentsSoonDetail } from "./events";
import { openPage } from "./navigation";

/** The only `/buy` code whose answer may carry a "payments soon" page. */
export const NO_PAYMENT_GATEWAY = "no-payment-gateway";

/**
 * The origin requests go to: `host`, or the page's own origin when `host` is
 * empty (same-origin setup). `undefined` when neither can be read.
 */
function originOf(host: string): string | undefined {
  try {
    if (host.trim().length > 0) return new URL(host).origin;
    if (typeof window !== "undefined") return window.location.origin;
  } catch {
    // Not a URL: nothing is trusted from it.
  }
  return undefined;
}

/**
 * Returns the "payments soon" page a failed `/buy` named, only when it is the
 * page of this shop on a Bitsnap origin; `undefined` for anything else.
 *
 * The backend answers `no-payment-gateway` of a live cart of a shop with no
 * payment method with `comingSoonUrl`: an absolute address on its app origin
 * (`https://bitsnap.pl` even when the request came through a shop domain). So
 * the address is trusted only when:
 * - its origin is the configured host's or the default `https://bitsnap.pl`;
 * - its path is exactly `/payment/unavailable/<projectId>`;
 * - its query is `reason=soon` and at most `product=<the first item>`, each once;
 * - it has no user info and no fragment.
 *
 * Nothing else (another host, shop or product, `javascript:`, a relative path,
 * an extra parameter) is followed: this is never an open redirect.
 */
export function trustedComingSoonUrl(
  raw: unknown,
  context: { host: string; projectId: string; productId?: string },
): string | undefined {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const trusted = new Set<string>([new URL(DEFAULT_HOST).origin]);
  const own = originOf(context.host);
  if (own != null) trusted.add(own);
  if (!trusted.has(url.origin)) return undefined;
  if (url.username !== "" || url.password !== "" || url.hash !== "") return undefined;
  if (url.pathname !== `/payment/unavailable/${encodeURIComponent(context.projectId)}`) {
    return undefined;
  }
  const keys = [...url.searchParams.keys()];
  if (keys.some((key) => key !== "reason" && key !== "product")) return undefined;
  const reasons = url.searchParams.getAll("reason");
  if (reasons.length !== 1 || reasons[0] !== "soon") return undefined;
  const products = url.searchParams.getAll("product");
  if (products.length > 1) return undefined;
  if (products.length === 1 && products[0] !== context.productId) return undefined;
  return url.href;
}

/** Reads `comingSoonUrl` of a failed `/buy` body; `undefined` for other codes or bodies. */
export function comingSoonUrlOfBody(
  bodyText: string,
  context: { host: string; projectId: string; productId?: string },
): string | undefined {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return undefined;
  }
  if (typeof body !== "object" || body == null || Array.isArray(body)) return undefined;
  const { code, comingSoonUrl } = body as { code?: unknown; comingSoonUrl?: unknown };
  if (code !== NO_PAYMENT_GATEWAY) return undefined;
  return trustedComingSoonUrl(comingSoonUrl, context);
}

/**
 * Takes over a failed checkout that named a trusted "payments soon" page:
 * announces `bitsnap:payments-soon` and, unless a listener cancels it, opens
 * the page. Returns `false` (nothing done) when `result` names no such page,
 * so the caller reports the error as before.
 */
export function openComingSoonPage(
  target: EventTarget,
  source: BitsnapPaymentsSoonDetail["source"],
  result: { comingSoonUrl?: string },
): boolean {
  const url = result.comingSoonUrl;
  if (url == null) return false;
  const proceed = dispatchBitsnapEvent<BitsnapPaymentsSoonDetail>(
    target,
    "bitsnap:payments-soon",
    { source, url },
    { cancelable: true },
  );
  if (proceed) openPage(url);
  return true;
}
