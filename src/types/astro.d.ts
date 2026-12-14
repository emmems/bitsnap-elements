import type { BitsnapIntrinsicElements } from "./jsx.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace astroHTML.JSX {
    interface IntrinsicElements extends BitsnapIntrinsicElements {}
  }
}

export {};
