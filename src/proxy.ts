import { NextResponse, type NextRequest } from "next/server";

const QUEST_ONLY_PREFIXES = [
  "/auth",
  "/admin",
  "/offerwalls",
  "/redeem",
  "/wallet",
  "/profile",
  "/advertise",
  "/survey",
  "/leaderboard",
  "/proofs",
  "/welcome",
];

const STATIC_ASSET_RE =
  /\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|css|js|map|json|txt|xml)$/i;

export function proxy(req: NextRequest) {
  const rawHost =
    req.headers.get("host") || req.headers.get("x-forwarded-host") || "";
  const host = rawHost.split(",")[0].trim().split(":")[0].toLowerCase();
  const pathname = req.nextUrl.pathname;

  if (
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/opengraph-image" ||
    pathname.startsWith("/brand/") ||
    STATIC_ASSET_RE.test(pathname)
  ) {
    return NextResponse.next();
  }

  if (host === "recharge.candyxen.com") {
    if (pathname !== "/recharge") {
      const url = req.nextUrl.clone();
      url.pathname = "/recharge";
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  if (host === "candyxen.com" || host === "www.candyxen.com") {
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/hub";
      return NextResponse.rewrite(url);
    }
    const isQuestRoute = QUEST_ONLY_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
    if (isQuestRoute) {
      return NextResponse.redirect(
        `https://quest.candyxen.com${pathname}${req.nextUrl.search}`,
        307
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|brand/|icon\\.svg|icon-192\\.png|icon-512\\.png|opengraph-image|favicon\\.ico|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|api/).*)",
  ],
};
