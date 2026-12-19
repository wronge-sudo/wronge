import "server-only";
import { createHash } from "node:crypto";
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

const META_TOKEN = process.env.META_CAPI_ACCESS_TOKEN?.trim() || "";
const META_TEST_CODE = process.env.META_TEST_EVENT_CODE?.trim() || "";
const META_API_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || "v26.0";
const GA_SECRET = process.env.GA_API_SECRET?.trim() || "";

export const isMetaServerConfigured = () => Boolean(META_PIXEL_ID && META_TOKEN);
export const isGaServerConfigured = () => Boolean(GA_MEASUREMENT_ID && GA_SECRET);

export type ServerPurchase = {
  orderNumber: string;
  subtotal: number;
  delivery: number;
  lines: { size: string; qty: number; unitPrice: number }[];
  /** 01XXXXXXXXX (already normalised by normalizeBdPhone) */
  phone: string;
  email?: string | null;
  name: string;
  district: string;
  clientIp?: string;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  eventSourceUrl?: string;
  gaClientId?: string;
  gaSessionId?: string;
};

/** Meta normalisation: trim + lowercase, then SHA-256 hex. */
function sha256(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

/** 01712345678 → 8801712345678 (country code, digits only), as Meta requires before hashing. */
function bdPhoneE164Digits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.startsWith("880") ? digits : `88${digits}`;
}

/** Lowercase letters only (Meta's rule for names and city). Returns "" when nothing usable is left. */
function lettersOnly(value: string): string {
  // Removes spaces, digits and ASCII punctuation; keeps Latin and Bangla letters.
  // (No \p{L} here: tsconfig targets ES2017 and TypeScript rejects Unicode property escapes below ES2018.)
  return value.toLowerCase().normalize("NFKC").replace(/[\s0-9!-/:-@[-`{-~]/g, "");
}

function debug(...args: unknown[]) {
  if (TRACKING_DEBUG) console.info("[tracking:server]", ...args);
}

async function sendMetaPurchase(p: ServerPurchase): Promise<void> {
  if (!isMetaServerConfigured()) return;

  const [first = "", ...rest] = p.name.trim().split(/\s+/);
  const fn = lettersOnly(first);
  const ln = lettersOnly(rest.join(""));
  const ct = lettersOnly(p.district);

  const user_data: Record<string, unknown> = {
    ph: [sha256(bdPhoneE164Digits(p.phone))],
    country: [sha256("bd")],
    external_id: [sha256(bdPhoneE164Digits(p.phone))],
  };
  if (p.email) user_data.em = [sha256(p.email)];
  if (fn) user_data.fn = [sha256(fn)];
  if (ln) user_data.ln = [sha256(ln)];
  if (ct) user_data.ct = [sha256(ct)];
  // These four are sent as-is (never hashed).
  if (p.clientIp) user_data.client_ip_address = p.clientIp;
  if (p.userAgent) user_data.client_user_agent = p.userAgent;
  if (p.fbp) user_data.fbp = p.fbp;
  if (p.fbc) user_data.fbc = p.fbc;

  const body: Record<string, unknown> = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: purchaseEventId(p.orderNumber),
        action_source: "website",
        event_source_url: p.eventSourceUrl,
        user_data,
        custom_data: {
          currency: TRACKING_CURRENCY,
          value: p.subtotal,
          order_id: p.orderNumber,
          content_ids: [PRODUCT_ID],
          content_type: "product",
          contents: p.lines.map((l) => ({ id: PRODUCT_ID, quantity: l.qty, item_price: l.unitPrice })),
          num_items: p.lines.reduce((n, l) => n + l.qty, 0),
        },
      },
    ],
    access_token: META_TOKEN,
  };
  if (META_TEST_CODE) body.test_event_code = META_TEST_CODE;

  const res = await fetch(`https://graph.facebook.com/${META_API_VERSION}/${encodeURIComponent(META_PIXEL_ID)}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    // Log the status and Meta's error message only. Never log the body we sent (it holds the token).
    const text = await res.text().catch(() => "");
    console.error("meta capi purchase failed", p.orderNumber, res.status, text.slice(0, 500));
  } else {
    debug("meta capi purchase sent", p.orderNumber, await res.text().catch(() => ""));
  }
}

/** "GA1.1.123456789.1700000000" → "123456789.1700000000" */
function clientIdFromGaCookie(cookie?: string): string | undefined {
  if (!cookie) return undefined;
  const parts = cookie.split(".");
  return parts.length >= 4 ? parts.slice(-2).join(".") : undefined;
}

async function sendGaPurchase(p: ServerPurchase & { gaCookie?: string }): Promise<void> {
  if (!isGaServerConfigured()) return;

  const clientId =
    p.gaClientId || clientIdFromGaCookie(p.gaCookie) || `${Math.floor(Math.random() * 1e10)}.${Math.floor(Date.now() / 1000)}`;

  const params: Record<string, unknown> = {
    transaction_id: p.orderNumber,
    currency: TRACKING_CURRENCY,
    value: p.subtotal,
    shipping: p.delivery,
    items: p.lines.map((l) => ({
      item_id: PRODUCT_ID,
      item_name: PRODUCT_NAME,
      item_brand: TRACKING_BRAND,
      item_variant: l.size,
      price: l.unitPrice,
      quantity: l.qty,
    })),
    engagement_time_msec: 1,
  };
  if (p.gaSessionId) params.session_id = p.gaSessionId;
  // Only add debug_mode when debugging: GA treats the parameter's presence (even false) as debug traffic.
  if (TRACKING_DEBUG) params.debug_mode = true;

  const body: Record<string, unknown> = { client_id: clientId, events: [{ name: "purchase", params }] };
  if (p.clientIp) body.ip_override = p.clientIp;

  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(GA_MEASUREMENT_ID)}&api_secret=${encodeURIComponent(GA_SECRET)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) console.error("ga4 mp purchase failed", p.orderNumber, res.status);
  else debug("ga4 mp purchase sent", p.orderNumber, res.status);
}

/** Sends the server-side Purchase to Meta and GA4. Never throws. */
export async function trackServerPurchase(p: ServerPurchase & { gaCookie?: string }): Promise<void> {
  const results = await Promise.allSettled([sendMetaPurchase(p), sendGaPurchase(p)]);
  for (const r of results) if (r.status === "rejected") console.error("server tracking error", p.orderNumber, String(r.reason));
}
