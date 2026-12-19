"use client";
import { useEffect, useRef } from "react";
import { useStoreData } from "@/components/store/store-data";
import { trackViewContent } from "@/lib/tracking/client";

/** Fires ViewContent / view_item once when a product page opens. Renders nothing. */
export function TrackViewContent() {
  const { settings } = useStoreData();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    // Wait a moment so the pixel/gtag base scripts (afterInteractive) have defined fbq/gtag.
    // `sent` is set inside the timer, so React Strict Mode's mount → cleanup → mount in dev doesn't swallow the event.
    const t = setTimeout(() => {
      sent.current = true;
      trackViewContent(settings.jacket_price);
    }, 800);
    return () => clearTimeout(t);
  }, [settings.jacket_price]);
  return null;
}
