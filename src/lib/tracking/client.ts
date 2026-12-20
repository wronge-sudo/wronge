/**
 * Browser-side tracking helpers. Safe to call anywhere in client components:
 * they do nothing during SSR, when an ID is missing, or when a blocker removed the scripts.
 */
import {
  GA_MEASUREMENT_ID,
  META_PIXEL_ID,
  PRODUCT_ID,
  PRODUCT_NAME,
  TRACKING_BRAND,
  TRACKING_CURRENCY,
  TRACKING_DEBUG,
  purchaseEventId,
} from "@/config/tracking";

type Fbq = (...args: unknown[]) => void;
type Gtag = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: Fbq;
    gtag?: Gtag;
    dataLayer?: unknown[];
  }
}

export type TrackLine = { size: string; qty: number; unitPrice: number };

function log(...args: unknown[]) {
  if (TRACKING_DEBUG) console.info("[tracking]", ...args);
}

function fbq(...args: unknown[]) {
  if (typeof window === "undefined" || !META_PIXEL_ID || typeof window.fbq !== "function") return;
  try {
    window.fbq(...args);
    log("meta", ...args);
  } catch {}
}

function gtag(...args: unknown[]) {
  if (typeof window === "undefined" || !GA_MEASUREMENT_ID || typeof window.gtag !== "function") return;
  try {
    // DebugView: the current gtag build ignores `debug_mode` set in `config` (and in `set`), but honours it per event.
    if (TRACKING_DEBUG && args[0] === "event") args[2] = { ...((args[2] as Record<string, unknown> | undefined) ?? {}), debug_mode: true };
    window.gtag(...args);
    log("ga4", ...args);
  } catch {}
}

const totalQty = (lines: TrackLine[]) => lines.reduce((n, l) => n + l.qty, 0);
const totalValue = (lines: TrackLine[]) => lines.reduce((n, l) => n + l.unitPrice * l.qty, 0);

function metaContents(lines: TrackLine[]) {
  return lines.map((l) => ({ id: PRODUCT_ID, quantity: l.qty, item_price: l.unitPrice }));
}

function gaItems(lines: TrackLine[]) {
  return lines.map((l) => ({
    item_id: PRODUCT_ID,
    item_name: PRODUCT_NAME,
    item_brand: TRACKING_BRAND,
    item_variant: l.size,
    price: l.unitPrice,
    quantity: l.qty,
  }));
}

/** Meta PageView for client-side route changes (the first page load is sent by the base snippet). */
export function trackPageView() {
  fbq("track", "PageView");
}

/** Product page view. `size` is unknown here, so GA gets no variant. */
export function trackViewContent(unitPrice: number) {
  fbq("track", "ViewContent", {
    content_ids: [PRODUCT_ID],
    content_name: PRODUCT_NAME,
    content_type: "product",
    value: unitPrice,
    currency: TRACKING_CURRENCY,
  });
  gtag("event", "view_item", {
    currency: TRACKING_CURRENCY,
    value: unitPrice,
    items: [{ item_id: PRODUCT_ID, item_name: PRODUCT_NAME, item_brand: TRACKING_BRAND, price: unitPrice, quantity: 1 }],
  });
}

export function trackAddToCart(line: TrackLine) {
  const lines = [line];
  fbq("track", "AddToCart", {
    content_ids: [PRODUCT_ID],
    content_name: PRODUCT_NAME,
    content_type: "product",
    contents: metaContents(lines),
    value: totalValue(lines),
    currency: TRACKING_CURRENCY,
  });
  gtag("event", "add_to_cart", { currency: TRACKING_CURRENCY, value: totalValue(lines), items: gaItems(lines) });
}

export function trackInitiateCheckout(lines: TrackLine[]) {
  if (!lines.length) return;
  fbq("track", "InitiateCheckout", {
    content_ids: [PRODUCT_ID],
    content_type: "product",
    contents: metaContents(lines),
    num_items: totalQty(lines),
    value: totalValue(lines),
    currency: TRACKING_CURRENCY,
  });
  gtag("event", "begin_checkout", { currency: TRACKING_CURRENCY, value: totalValue(lines), items: gaItems(lines) });
}

/**
 * Browser Purchase. Meta: always (deduplicated with the server event by eventID).
 * GA4: only when the server did NOT send it (`gaServerPurchase === false`), so it is never counted twice.
 */
export function trackPurchase(args: {
  orderNumber: string;
  subtotal: number;
  delivery: number;
  lines: TrackLine[];
  gaServerPurchase: boolean;
}) {
  const { orderNumber, subtotal, delivery, lines, gaServerPurchase } = args;
  fbq(
    "track",
    "Purchase",
    {
      content_ids: [PRODUCT_ID],
      content_type: "product",
      contents: metaContents(lines),
      num_items: totalQty(lines),
      value: subtotal,
      currency: TRACKING_CURRENCY,
      order_id: orderNumber,
    },
    { eventID: purchaseEventId(orderNumber) },
  );
  if (!gaServerPurchase) {
    gtag("event", "purchase", {
      transaction_id: orderNumber,
      currency: TRACKING_CURRENCY,
      value: subtotal,
      shipping: delivery,
      items: gaItems(lines),
    });
  }
}

/**
 * GA4 client_id and session_id from gtag, so the server purchase joins the visitor's session.
 * Resolves to {} after 1.5 s if gtag is blocked or not loaded.
 */
export function getGaIds(): Promise<{ gaClientId?: string; gaSessionId?: string }> {
  if (typeof window === "undefined" || !GA_MEASUREMENT_ID || typeof window.gtag !== "function") return Promise.resolve({});
  const g = window.gtag;
  const get = (field: string) =>
    new Promise<string | undefined>((resolve) => {
      const timer = setTimeout(() => resolve(undefined), 1500);
      try {
        g("get", GA_MEASUREMENT_ID, field, (v: unknown) => {
          clearTimeout(timer);
          resolve(v == null ? undefined : String(v));
        });
      } catch {
        clearTimeout(timer);
        resolve(undefined);
      }
    });
  return Promise.all([get("client_id"), get("session_id")]).then(([gaClientId, gaSessionId]) => ({ gaClientId, gaSessionId }));
}
