# @bitsnap/elements

## 0.2.1

### Patch Changes

- Version-only release, made to publish the package from GitHub Actions through npm trusted publishing (OIDC) with npm provenance. No runtime behavior, API or bundle contents change apart from the version number.

## 0.2.0

### Minor Changes

- `<bitsnap-buy-button mode="checkout">` and `<bitsnap-cart>`: a `no-payment-gateway` failure that names the shop's "payments soon" page (`comingSoonUrl`) now opens that page instead of reporting an error. The new cancelable `bitsnap:payments-soon` event comes first; the cart keeps its products, and no `bitsnap:error` or `bitsnap:checkout-complete` is sent. Only this shop's `/payment/unavailable/<project-id>?reason=soon` page on the configured host's origin (the page's own origin when `host` is empty) or `https://bitsnap.pl` is followed. A late answer after the buyer closed the cart drawer or the element left the page is dropped without an event. New exports: `BitsnapPaymentsSoonDetail` and `trustedComingSoonUrl`.

## 0.1.0

- Initial release of `@bitsnap/elements` Web Components (`<bitsnap-provider>`, `<bitsnap-cart>`, `<bitsnap-products>`, `<bitsnap-buy-button>`, `<bitsnap-inpost-pay>`, `<bitsnap-google-pay>`, `<bitsnap-apple-pay>`, `<bitsnap-revolut-pay>`).
- Two-stage embeddable shop runtime (`dist/embed/shop.js` + `dist/embed/shop-ui.js`).
- Framework type declarations for JSX/React, Vue, Svelte, and Astro.
