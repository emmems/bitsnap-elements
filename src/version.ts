declare const __BITSNAP_ELEMENTS_VERSION__: string | undefined;

export const ELEMENTS_VERSION: string =
  typeof __BITSNAP_ELEMENTS_VERSION__ === "string"
    ? __BITSNAP_ELEMENTS_VERSION__
    : "0.2.0";

export const ELEMENTS_CLIENT_TAG = `bitsnap-elements@${ELEMENTS_VERSION}`;
