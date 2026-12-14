import { css } from "lit";

export const baseStyles = css`
  :host {
    all: initial;
    display: block;
    box-sizing: border-box;
    --bitsnap-accent: #111827;
    --bitsnap-accent-fg: #ffffff;
    --bitsnap-bg: #ffffff;
    --bitsnap-surface: #f9fafb;
    --bitsnap-text: #111827;
    --bitsnap-muted: #6b7280;
    --bitsnap-border: #e5e7eb;
    --bitsnap-danger: #dc2626;
    --bitsnap-radius: 10px;
    --bitsnap-font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --bitsnap-z-index: 9999;
    font-family: var(--bitsnap-font);
    color: var(--bitsnap-text);
    line-height: 1.4;
    -webkit-font-smoothing: antialiased;
  }

  :host([data-theme="dark"]) {
    --bitsnap-bg: #111827;
    --bitsnap-surface: #1f2937;
    --bitsnap-text: #f9fafb;
    --bitsnap-muted: #9ca3af;
    --bitsnap-border: #374151;
    --bitsnap-danger: #f87171;
  }

  @media (prefers-color-scheme: dark) {
    :host([data-theme="auto"]) {
      --bitsnap-bg: #111827;
      --bitsnap-surface: #1f2937;
      --bitsnap-text: #f9fafb;
      --bitsnap-muted: #9ca3af;
      --bitsnap-border: #374151;
      --bitsnap-danger: #f87171;
    }
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  button,
  input,
  select {
    font: inherit;
    color: inherit;
  }

  .bs-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 16px;
    border-radius: var(--bitsnap-radius);
    border: 1px solid transparent;
    background: var(--bitsnap-accent);
    color: var(--bitsnap-accent-fg);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity 0.15s ease, transform 0.1s ease;
    text-decoration: none;
  }

  .bs-btn:hover:not(:disabled) {
    opacity: 0.92;
  }

  .bs-btn:active:not(:disabled) {
    transform: scale(0.99);
  }

  .bs-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .bs-btn-secondary {
    background: var(--bitsnap-surface);
    color: var(--bitsnap-text);
    border-color: var(--bitsnap-border);
  }

  .bs-btn-ghost {
    background: transparent;
    color: var(--bitsnap-text);
    padding: 6px;
  }

  .bs-input,
  .bs-select {
    width: 100%;
    padding: 8px 10px;
    border-radius: calc(var(--bitsnap-radius) - 2px);
    border: 1px solid var(--bitsnap-border);
    background: var(--bitsnap-bg);
    color: var(--bitsnap-text);
    font-size: 14px;
  }

  .bs-error {
    color: var(--bitsnap-danger);
    font-size: 13px;
    margin: 6px 0 0;
  }

  .bs-muted {
    color: var(--bitsnap-muted);
    font-size: 13px;
  }

  .bs-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
`;
