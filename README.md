# @bitsnap/elements

Lightweight, framework-agnostic Web Components and two-stage embeddable shop runtime for [Bitsnap](https://bitsnap.pl). Built on Lit 3 and `@bitsnap/core` with zero React, Tailwind, Radix, or Zod dependencies.

## Installation

```bash
pnpm add @bitsnap/elements @bitsnap/core
```

> **Note (pre-publish):** Until `@bitsnap/core` is published to npm, `package.json` references `"@bitsnap/core": "file:../bitsnap-core"`. Switch it to `"^0.1.0"` after publishing `@bitsnap/core`; `prepublishOnly` blocks publishing while any `file:` dependency remains.

## Quick Start (Custom Elements)

```ts
import "@bitsnap/elements/register";
```

```html
<bitsnap-provider project-id="your-project-id" locale="pl-PL" theme="auto" accent="#111827">
  <bitsnap-products page-size="12" show-cart-on-add></bitsnap-products>
  <bitsnap-cart mode="floating"></bitsnap-cart>
</bitsnap-provider>
```

## Script Embed (Two-Stage Loader)

```html
<script
  async
  src="https://bitsnap.pl/embed/shop.js"
  data-project="your-project-id"
  data-locale="pl-PL"
  data-theme="auto"
></script>

<button data-bitsnap-add="prod_123">Add to cart</button>
<button data-bitsnap-cart-open>Cart (<span data-bitsnap-cart-count>0</span>)</button>
```

## Custom Elements

- `<bitsnap-provider>` — Multi-project context provider (`project-id`, `host`, `locale`, `theme`, `accent`, `storage-key-prefix`)
- `<bitsnap-cart>` — Native `<dialog>` cart drawer (`mode="floating|trigger|headless"`, `open`, `.show()`, `.close()`, `.toggle()`)
- `<bitsnap-products>` — Product catalog grid with variant selector and pagination (`page-size`, `show-cart-on-add`, `product-href`, `category`)
- `<bitsnap-buy-button>` — Add-to-cart or instant checkout button (`product-id`, `variant-id`, `quantity`, `open-cart`, `mode="add|checkout"`, `disabled`)
- `<bitsnap-inpost-pay>` — InPost Pay express button with Light DOM `<inpost-izi-button slot="inpost">` (`product-id`, `quantity`)
- `<bitsnap-google-pay>` — Google Pay express button (`product-id`, `quantity`, `button-color`, `test`)
- `<bitsnap-apple-pay>` — Apple Pay express button (`product-id`, `quantity`)
- `<bitsnap-revolut-pay>` — Revolut Pay express button (`product-id`, `quantity`, `test`)

## Framework Type Declarations

The framework subpaths are types-only. Add the matching reference directive (or `import type`) once in your app's `env.d.ts`:

- React / Preact / Solid JSX: `/// <reference types="@bitsnap/elements/jsx" />` (or `import type {} from "@bitsnap/elements/jsx";`)
- Vue 3: `/// <reference types="@bitsnap/elements/vue" />` (or `import type {} from "@bitsnap/elements/vue";`)
- Svelte: `/// <reference types="@bitsnap/elements/svelte" />` (or `import type {} from "@bitsnap/elements/svelte";`)
- Astro: `/// <reference types="@bitsnap/elements/astro" />` (or `import type {} from "@bitsnap/elements/astro";`)

## Custom Events

All custom events bubble and cross Shadow DOM boundaries (`bubbles: true, composed: true`):

- `bitsnap:cart-change`
- `bitsnap:checkout-start` (`cancelable: true`)
- `bitsnap:checkout-complete`
- `bitsnap:error`

## License

MIT
