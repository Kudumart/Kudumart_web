const SITE_ORIGIN = "https://kudumart.com";

const PAGE_META = {
  "/": {
    title: "KuduMart — Shop Verified Products, Auctions & Services in Nigeria",
    description:
      "Discover verified products, live auctions, flexible installments, and trusted services on KuduMart Nigeria.",
  },
  "/auctions": {
    title: "Live Auctions — Bid Online | KuduMart",
    description:
      "Browse ongoing, upcoming, and completed live auctions on KuduMart Nigeria. Bid on verified items and win great deals.",
  },
  "/services": {
    title: "Marketplace Services | KuduMart",
    description:
      "Find trusted professionals and services across Nigeria on KuduMart.",
  },
  "/catalog": {
    title: "Shop All Products | KuduMart",
    description:
      "Explore electronics, fashion, home essentials, and more from verified sellers on KuduMart Nigeria.",
  },
  "/about": {
    title: "About KuduMart",
    description:
      "Learn about KuduMart — a trusted marketplace connecting buyers, verified sellers, and service providers.",
  },
  "/contact": {
    title: "Contact Us | KuduMart",
    description: "Get in touch with KuduMart customer support.",
  },
  "/faqs": {
    title: "Frequently Asked Questions | KuduMart",
    description:
      "Answers to common questions about shopping, selling, deliveries, installments, and returns on KuduMart.",
  },
  "/return-policy": {
    title: "Return and Refund Policy | KuduMart",
    description:
      "Read KuduMart's Return and Refund Policy covering return windows, eligibility, and refund timelines.",
  },
  "/installment-agreement": {
    title: "Installment & Layaway Agreement | KuduMart",
    description:
      "Read KuduMart's Installment & Layaway Agreement covering deposits, milestone schedules, and grace periods.",
  },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default async function handler(request, context) {
  const url = new URL(request.url);
  const pathname = url.pathname;

  // Skip /product/* (handled by product-seo.js) and any static asset paths
  if (
    pathname.startsWith("/product/") ||
    pathname.startsWith("/assets/") ||
    /\.[a-z0-9]{2,5}$/i.test(pathname)
  ) {
    return context.next();
  }

  const response = await context.next();
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return response;
  }

  let html = await response.text();
  // Do not duplicate canonical if already injected
  if (/<link\s+rel=["']canonical["']/i.test(html)) {
    return new Response(html, {
      status: response.status,
      headers: response.headers,
    });
  }

  const cleanPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const canonicalUrl = `${SITE_ORIGIN}${cleanPath === "/" ? "" : cleanPath}`;
  const meta = PAGE_META[cleanPath];

  if (meta) {
    html = html
      .replace(
        /<title>.*?<\/title>/i,
        `<title>${escapeHtml(meta.title)}</title>`,
      )
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${escapeHtml(meta.description)}" />`,
      );
  }

  const headInject = `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`;
  html = html.replace("</head>", `${headInject}</head>`);

  const headers = new Headers(response.headers);
  headers.set("content-type", "text/html; charset=UTF-8");
  return new Response(html, { status: response.status, headers });
}
