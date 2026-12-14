import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import {
  clampPageSize,
  fetchProductList,
  formatProductPrice,
  pageCountFor,
  productCardPrice,
  type PublicListProduct,
} from "@bitsnap/core/catalog";
import { buildProductHrefTemplate } from "../config";
import { BitsnapStoreController } from "../context";
import { dispatchBitsnapEvent } from "../events";
import { baseStyles } from "../styles";
import { ELEMENTS_CLIENT_TAG } from "../version";

type ProductWithVariants = PublicListProduct & {
  variants?: Array<{ id: string; name: string; price?: number; currency?: string }>;
};

export class BitsnapProductsElement extends LitElement {
  static properties = {
    pageSize: { type: Number, attribute: "page-size" },
    showCartOnAdd: { type: Boolean, attribute: "show-cart-on-add" },
    productHref: { type: String, attribute: "product-href" },
    category: { type: String },
    _items: { state: true },
    _totalCount: { state: true },
    _page: { state: true },
    _loading: { state: true },
    _error: { state: true },
    _selectedVariants: { state: true },
  };

  static styles = [
    baseStyles,
    css`
      .bs-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 16px;
      }

      .bs-card {
        display: flex;
        flex-direction: column;
        border: 1px solid var(--bitsnap-border);
        border-radius: var(--bitsnap-radius);
        background: var(--bitsnap-bg);
        overflow: hidden;
      }

      .bs-img-wrap {
        aspect-ratio: 4 / 3;
        background: var(--bitsnap-surface);
        overflow: hidden;
      }

      .bs-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .bs-card-body {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 14px;
        flex: 1;
      }

      .bs-card-title {
        margin: 0;
        font-size: 15px;
        font-weight: 600;
        color: var(--bitsnap-text);
        text-decoration: none;
      }

      .bs-price-row {
        display: flex;
        align-items: baseline;
        gap: 8px;
        font-size: 15px;
        font-weight: 700;
      }

      .bs-compare {
        font-size: 13px;
        font-weight: 400;
        color: var(--bitsnap-muted);
        text-decoration: line-through;
      }

      .bs-card-actions {
        margin-top: auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .bs-pagination {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        margin-top: 20px;
      }
    `,
  ];

  pageSize = 12;
  showCartOnAdd = false;
  productHref?: string;
  category?: string;

  private _items: ProductWithVariants[] = [];
  private _totalCount = 0;
  private _page = 1;
  private _loading = false;
  private _error = "";
  private _selectedVariants: Record<string, string> = {};
  private _abort: AbortController | null = null;

  private readonly ctrl = new BitsnapStoreController(this);

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("data-theme", this.ctrl.config.theme);
    void this.loadProducts();
  }

  override disconnectedCallback(): void {
    this._abort?.abort();
    this._abort = null;
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues): void {
    super.updated(changed);
    const theme = this.ctrl.config.theme;
    if (this.getAttribute("data-theme") !== theme) {
      this.setAttribute("data-theme", theme);
    }
    if (
      (changed.has("pageSize") && changed.get("pageSize") !== undefined) ||
      (changed.has("category") && changed.get("category") !== undefined)
    ) {
      this._page = 1;
      void this.loadProducts();
    }
  }

  async loadProducts(): Promise<void> {
    const cfg = this.ctrl.config;
    if (!cfg.projectId) return;

    this._abort?.abort();
    const abort = new AbortController();
    this._abort = abort;

    const limit = clampPageSize(this.pageSize);
    const offset = (this._page - 1) * limit;

    this._loading = true;
    this._error = "";
    try {
      const data = await fetchProductList(
        {
          projectID: cfg.projectId,
          host: cfg.host,
          locale: cfg.locale,
          limit,
          offset,
          category: this.category,
        },
        {
          signal: abort.signal,
          fetch: cfg.fetch,
          clientTag: ELEMENTS_CLIENT_TAG,
        },
      );
      if (!abort.signal.aborted) {
        this._items = data.items as ProductWithVariants[];
        this._totalCount = data.totalCount;
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        this._error =
          err instanceof Error ? err.message : "Failed to load products";
        dispatchBitsnapEvent(this, "bitsnap:error", {
          source: "bitsnap-products",
          message: this._error,
          cause: err,
        });
      }
    } finally {
      if (!abort.signal.aborted) {
        this._loading = false;
      }
    }
  }

  private handleVariantChange(productId: string, variantId: string): void {
    this._selectedVariants = {
      ...this._selectedVariants,
      [productId]: variantId,
    };
  }

  private handleAdd(product: ProductWithVariants): void {
    const selectedVariantId =
      this._selectedVariants[product.id] ?? product.variants?.[0]?.id;
    const targetId = selectedVariantId || product.cartItemId || product.id;
    this.ctrl.store.addProduct({
      productID: targetId,
      quantity: 1,
    });
    if (this.showCartOnAdd) {
      this.ctrl.runtime.openCart();
    }
  }

  private goToPage(nextPage: number): void {
    const totalPages = pageCountFor(this._totalCount, clampPageSize(this.pageSize));
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    if (clamped !== this._page) {
      this._page = clamped;
      void this.loadProducts();
    }
  }

  override render() {
    const locale = this.ctrl.config.locale;
    const hrefTemplate = this.productHref ?? this.ctrl.config.productHref;
    const totalPages = pageCountFor(this._totalCount, clampPageSize(this.pageSize));

    if (this._loading && this._items.length === 0) {
      return html`<p class="bs-muted" part="loading">Loading products…</p>`;
    }

    if (this._error) {
      return html`<p class="bs-error" part="error" role="alert">
        ${this._error}
      </p>`;
    }

    if (this._items.length === 0) {
      return html`<p class="bs-muted" part="empty">No products available.</p>`;
    }

    return html`
      <div class="bs-grid" part="grid">
        ${this._items.map((product) => {
          const href = buildProductHrefTemplate(hrefTemplate, product);
          const priceInfo = productCardPrice(product, locale);
          const variants = product.variants ?? [];
          const selectedVariantId =
            this._selectedVariants[product.id] ?? variants[0]?.id ?? "";
          const selectedVariant = variants.find((v) => v.id === selectedVariantId);
          const displayPrice =
            selectedVariant?.price != null
              ? formatProductPrice(
                  selectedVariant.price,
                  selectedVariant.currency ?? product.currency,
                  locale,
                )
              : priceInfo.kind === "price"
                ? priceInfo.price
                : "Ask for quote";

          return html`
            <article class="bs-card" part="card">
              ${product.image?.url
                ? html`<div class="bs-img-wrap" part="image">
                    <img
                      class="bs-img"
                      src=${product.image.thumbnailUrl ?? product.image.url}
                      alt=${product.name}
                      loading="lazy"
                    />
                  </div>`
                : nothing}
              <div class="bs-card-body">
                ${href
                  ? html`<a class="bs-card-title" part="title" href=${href}
                      >${product.name}</a
                    >`
                  : html`<h3 class="bs-card-title" part="title">
                      ${product.name}
                    </h3>`}
                <div class="bs-price-row" part="price">
                  <span>
                    ${priceInfo.kind === "price" &&
                    priceInfo.from &&
                    selectedVariant == null
                      ? `from ${displayPrice}`
                      : displayPrice}
                  </span>
                  ${priceInfo.kind === "price" && priceInfo.compareAtPrice
                    ? html`<span class="bs-compare"
                        >${priceInfo.compareAtPrice}</span
                      >`
                    : nothing}
                </div>

                <div class="bs-card-actions">
                  ${variants.length > 0
                    ? html`
                        <select
                          class="bs-select"
                          part="variant-select"
                          aria-label="Select variant"
                          .value=${selectedVariantId}
                          @change=${(e: Event) =>
                            this.handleVariantChange(
                              product.id,
                              (e.target as HTMLSelectElement).value,
                            )}
                        >
                          ${variants.map(
                            (v) =>
                              html`<option
                                value=${v.id}
                                ?selected=${v.id === selectedVariantId}
                              >
                                ${v.name}
                              </option>`,
                          )}
                        </select>
                      `
                    : nothing}

                  ${product.addToCart
                    ? html`
                        <button
                          type="button"
                          part="add-button"
                          class="bs-btn"
                          ?disabled=${!product.available}
                          @click=${() => this.handleAdd(product)}
                        >
                          ${product.available ? "Add to cart" : "Sold out"}
                        </button>
                      `
                    : nothing}
                </div>
              </div>
            </article>
          `;
        })}
      </div>

      ${totalPages > 1
        ? html`
            <nav class="bs-pagination" part="pagination" aria-label="Pagination">
              <button
                type="button"
                class="bs-btn bs-btn-secondary"
                ?disabled=${this._page <= 1}
                @click=${() => this.goToPage(this._page - 1)}
              >
                Previous
              </button>
              <span class="bs-muted">${this._page} / ${totalPages}</span>
              <button
                type="button"
                class="bs-btn bs-btn-secondary"
                ?disabled=${this._page >= totalPages}
                @click=${() => this.goToPage(this._page + 1)}
              >
                Next
              </button>
            </nav>
          `
        : nothing}
    `;
  }
}
