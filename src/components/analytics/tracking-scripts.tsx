"use client";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { GA_MEASUREMENT_ID, META_PIXEL_ID, TRACKING_DEBUG } from "@/config/tracking";
import { trackPageView } from "@/lib/tracking/client";

/**
 * Loads the Meta Pixel and GA4 on storefront pages only (rendered in app/(store)/layout.tsx, so /admin is never tracked).
 * - Meta: the base snippet sends the first PageView; RouteChangeTracker sends PageView on later client-side navigations.
 * - GA4: `config` sends the first page_view; later navigations are recorded by GA4 enhanced measurement
 *   ("Page changes based on browser history events", on by default). We do NOT send page_view ourselves, to avoid doubles.
 */
export function TrackingScripts() {
  return (
    <>
      {META_PIXEL_ID && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init', ${JSON.stringify(META_PIXEL_ID)});
fbq('track', 'PageView');`}
        </Script>
      )}
      {GA_MEASUREMENT_ID && (
        <>
          <Script id="ga4-src" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`} strategy="afterInteractive" />
          <Script id="ga4-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;
gtag('js', new Date());
gtag('config', ${JSON.stringify(GA_MEASUREMENT_ID)}${TRACKING_DEBUG ? ", { debug_mode: true }" : ""});`}
          </Script>
        </>
      )}
      {META_PIXEL_ID && (
        <Suspense fallback={null}>
          <RouteChangeTracker />
        </Suspense>
      )}
    </>
  );
}

function RouteChangeTracker() {
  const pathname = usePathname();
  const first = useRef(true);
  const last = useRef(pathname);
  useEffect(() => {
    // The base snippet already sent PageView for the first page.
    if (first.current) {
      first.current = false;
      last.current = pathname;
      return;
    }
    if (last.current === pathname) return;
    last.current = pathname;
    trackPageView();
  }, [pathname]);
  return null;
}
