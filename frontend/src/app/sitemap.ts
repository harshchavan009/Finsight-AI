import type { MetadataRoute } from "next";

const STATIC_ROUTES = [
  "/",
  "/markets",
  "/screener",
  "/compare",
  "/calendar/earnings",
  "/calendar/economic",
  "/analyst",
  "/reports",
  "/providers",
  "/status",
  "/credits",
  "/privacy",
  "/terms",
  "/company/AAPL",
  "/company/MSFT",
  "/company/NVDA",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
  const now = new Date();
  return STATIC_ROUTES.map((route) => ({
    url: `${siteUrl}${route}`,
    lastModified: now,
    changeFrequency: route === "/" || route === "/markets" ? "hourly" : "daily",
    priority: route === "/" ? 1.0 : route.startsWith("/company/") ? 0.9 : 0.7,
  }));
}
