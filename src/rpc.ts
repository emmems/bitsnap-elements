import {
  buyErrorFromResponse,
  PENDING_ORDER_KEY,
  rememberPendingOrder,
  type Err,
  type OneClickAnswer,
  type PendingOrderLine,
} from "@bitsnap/core/cart";
import { prefixStorageKey } from "@bitsnap/core";
import type { LinkRequest } from "@bitsnap/core/models";
import { comingSoonUrlOfBody } from "./coming-soon";
import type { ResolvedShopConfig } from "./config";
import { ELEMENTS_CLIENT_TAG } from "./version";

export interface PreOrderDeliveryMethod {
  id: string;
  name: string;
  description?: string;
  amount: number;
}

export interface PreOrderDetailsResponse {
  methods?: PreOrderDeliveryMethod[];
  couponCode?: string;
  selectedDeliveryMethod?: string;
  totalAmount?: number;
  couponValue?: number;
  currency?: string;
  country?: string;
}

export interface AuthorizeOneClickResponse {
  isSuccess?: boolean;
  redirectUrl?: string;
  transactionId?: string;
  applePayTrackingUrl?: string;
}

/**
 * A failed `/buy`. `comingSoonUrl` is set only for `no-payment-gateway` of a
 * shop that takes no payments yet, and only when it is this shop's
 * "payments soon" page on a Bitsnap origin (see `trustedComingSoonUrl`).
 */
export type CheckoutSessionError = Err & { comingSoonUrl?: string };

export type CheckoutSessionResponse =
  | {
      url: string;
      sessionID?: string;
      orderId?: string;
      projectId?: string;
    }
  | CheckoutSessionError;

function getFetch(config: ResolvedShopConfig) {
  return config.fetch ?? ((input: string | URL | Request, init?: RequestInit) => globalThis.fetch(input, init));
}

function clientHeaders(): Record<string, string> {
  return {
    "X-Bitsnap-Client": ELEMENTS_CLIENT_TAG,
  };
}

/**
 * Calls a unary Connect-Web JSON RPC method on `public_api.v1.PublicApiService`
 * without pulling `@connectrpc/connect` or `@bufbuild/protobuf` into the embed bundle.
 */
export async function callPublicApi<TRes>(
  config: ResolvedShopConfig,
  method: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<TRes> {
  const fetchFn = getFetch(config);
  const url = `${config.host}/api/rpc/public_api.v1.PublicApiService/${method}`;
  const response = await fetchFn(url, {
    method: "POST",
    credentials: "omit",
    headers: {
      ...clientHeaders(),
      "Content-Type": "application/json",
      "Connect-Protocol-Version": "1",
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Bitsnap RPC ${method} failed (${response.status})${text ? `: ${text}` : ""}`,
    );
  }
  return (await response.json()) as TRes;
}

export async function fetchOneClickAvailability(
  config: ResolvedShopConfig,
  projectId: string = config.projectId,
): Promise<OneClickAnswer> {
  try {
    const res = await callPublicApi<{
      applePay?: boolean;
      googlePay?: boolean;
      googlePayConfig?: {
        gateway?: string;
        gatewayMerchantId?: string;
        merchantName?: string;
        merchantId?: string;
      };
    }>(config, "IsOneClickPaymentAvailable", { projectId });

    return {
      applePay: res.applePay === true,
      googlePay: res.googlePay === true,
      ...(res.googlePayConfig != null
        ? {
            googlePayConfig: {
              gateway: res.googlePayConfig.gateway ?? "",
              gatewayMerchantId: res.googlePayConfig.gatewayMerchantId ?? "",
              merchantName: res.googlePayConfig.merchantName ?? "",
              merchantId: res.googlePayConfig.merchantId ?? "",
            },
          }
        : {}),
    };
  } catch {
    return { applePay: false, googlePay: false };
  }
}

export async function fetchPreOrderDetails(
  config: ResolvedShopConfig,
  args: {
    items: ReadonlyArray<{ productID: string; quantity: number }>;
    countryCode?: string;
    postCode?: string;
    couponCode?: string;
    selectedDeliveryMethod?: string;
    email?: string;
  },
  signal?: AbortSignal,
): Promise<PreOrderDetailsResponse> {
  return callPublicApi<PreOrderDetailsResponse>(
    config,
    "GetPreOrderDetails",
    {
      projectId: config.projectId,
      items: args.items.map((item) => ({
        id: item.productID,
        quantity: item.quantity,
      })),
      ...(args.countryCode ? { countryCode: args.countryCode } : {}),
      ...(args.postCode ? { postCode: args.postCode } : {}),
      ...(args.couponCode ? { couponCode: args.couponCode } : {}),
      ...(args.selectedDeliveryMethod
        ? { selectedDeliveryMethod: args.selectedDeliveryMethod }
        : {}),
      ...(args.email ? { email: args.email } : {}),
    },
    signal,
  );
}

export async function validateApplePayMerchant(
  config: ResolvedShopConfig,
  validationUrl: string,
): Promise<unknown> {
  const res = await callPublicApi<{ merchantSession: string }>(
    config,
    "ApplePayValidateMerchant",
    {
      projectId: config.projectId,
      validationUrl,
    },
  );
  return JSON.parse(res.merchantSession);
}

export async function authorizeOneClickPayment(
  config: ResolvedShopConfig,
  input: {
    gateway: "APPLE_PAY" | "GOOGLE_PAY";
    paymentData: string;
    paymentMethod: string;
    transactionIdentifier: string;
    items: ReadonlyArray<{ productID: string; quantity: number }>;
    countryCode?: string;
    postCode?: string;
    couponCode?: string;
    email?: string;
    selectedDeliveryMethod?: string;
    phone?: string;
    shippingAddress?: Record<string, string | undefined>;
    billingAddress?: Record<string, string | undefined>;
    metadata?: string;
  },
): Promise<AuthorizeOneClickResponse> {
  return callPublicApi<AuthorizeOneClickResponse>(
    config,
    "AuthorizeOneClickPayment",
    {
      gateway: input.gateway,
      paymentData: input.paymentData,
      paymentMethod: input.paymentMethod,
      transactionIdentifier: input.transactionIdentifier,
      order: {
        projectId: config.projectId,
        items: input.items.map((item) => ({
          id: item.productID,
          quantity: item.quantity,
        })),
        ...(input.countryCode ? { countryCode: input.countryCode } : {}),
        ...(input.postCode ? { postCode: input.postCode } : {}),
        ...(input.couponCode ? { couponCode: input.couponCode } : {}),
        ...(input.email ? { email: input.email } : {}),
        ...(input.selectedDeliveryMethod
          ? { selectedDeliveryMethod: input.selectedDeliveryMethod }
          : {}),
        ...(input.phone ? { phone: input.phone } : {}),
      },
      ...(input.shippingAddress ? { shippingAddress: input.shippingAddress } : {}),
      ...(input.billingAddress ? { billingAddress: input.billingAddress } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    },
  );
}

export async function createCheckoutSession(
  config: ResolvedShopConfig,
  request: LinkRequest,
  options?: { rememberPending?: boolean; pendingLines?: PendingOrderLine[] },
): Promise<CheckoutSessionResponse> {
  const fetchFn = getFetch(config);
  const url = `${config.host}/api/integrations/${encodeURIComponent(config.projectId)}/public-commerce/buy`;
  const ref = config.storage?.getItem("bitsnap-ref");
  const payload: LinkRequest = {
    ...request,
    locale: request.locale ?? config.locale,
    ...(ref ? { metadata: { ...request.metadata, ref } } : {}),
  };

  const response = await fetchFn(url, {
    method: "POST",
    credentials: "omit",
    headers: {
      ...clientHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (response.status !== 200) {
    const body = await response.text().catch(() => "");
    const err: CheckoutSessionError = buyErrorFromResponse(response.status, body);
    const comingSoonUrl = comingSoonUrlOfBody(body, {
      host: config.host,
      projectId: config.projectId,
      productId: request.items[0]?.id,
    });
    if (comingSoonUrl != null) err.comingSoonUrl = comingSoonUrl;
    return err;
  }

  const data = (await response.json()) as {
    url: string;
    sessionID?: string;
    orderId?: string;
    projectId?: string;
  };

  if (options?.rememberPending !== false && config.storage != null) {
    const lines: PendingOrderLine[] =
      options?.pendingLines ??
      request.items.map((item) => ({ id: item.id, quantity: item.quantity }));
    rememberPendingOrder(data, {
      storage: config.storage,
      storageKey: prefixStorageKey(config.storageKeyPrefix, PENDING_ORDER_KEY),
      cartProjectId: config.projectId,
      lines,
      now: Date.now(),
    });
  }

  return data;
}
