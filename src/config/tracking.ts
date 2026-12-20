/**
 * Tracking settings (Meta Pixel + Conversions API, Google Analytics 4).
 * IDs come from environment variables. Every tracker does nothing when its ID is missing.
 *
 * DECISION (client hasn't answered yet): a "Purchase" is sent when an order is PLACED on the website.
 * WRONGE confirms payment later by phone, so the site never sees the payment itself.
 * If the client wants only paid orders counted, see section 12 of PROMPT.md (needs a database change).
 */
import { PACKAGE_NAME } from "./package";

export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || "";
export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "";
export const TRACKING_DEBUG = process.env.NEXT_PUBLIC_TRACKING_DEBUG === "1";

export const TRACKING_CURRENCY = "BDT";
export const TRACKING_BRAND = "WRONGE";

/** One product is sold (the 4-in-1 package). Size is a variant, not a separate product. */
export const PRODUCT_ID = "wronge-4in1";
export const PRODUCT_NAME = PACKAGE_NAME;

/** Shared by the browser Purchase and the Conversions API Purchase so Meta counts the order once. */
export function purchaseEventId(orderNumber: string): string {
  return `purchase.${orderNumber}`;
}
