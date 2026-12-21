import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    "",
    "/offerwalls",
    "/leaderboard",
    "/redeem",
    "/proofs",
    "/faq",
    "/advertise",
    "/auth",
    "/privacy",
    "/terms",
    "/refund-policy",
  ];

  return routes.map((route) => ({
    url: `${SITE_URL}${route}`,
    lastModified: "2026-12-20",
    changeFrequency: route === "" ? "daily" : "weekly",
    priority: route === "" ? 1 : 0.7,
  }));
}
