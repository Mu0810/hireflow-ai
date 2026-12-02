import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// NOTE: "/" is deliberately NOT in this list. It is handled as an exact match
// below, because `pathname.startsWith("/")` is true for every possible route
// and would silently make the entire app public.
const publicPaths = [
  "/login",
  "/register",
  "/verify-email",
  "/forgot-password",
  "/reset-password",
  "/auth/callback",
];

function isPublicPath(pathname: string): boolean {
  if (pathname === "/") return true;
  return publicPaths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// Must match apps/api/src/utils/client-ip.ts.
const CLIENT_IP_HEADER = "x-hireflow-client-ip";
const PROXY_SECRET_HEADER = "x-hireflow-proxy-secret";

/**
 * The visitor's address, taken from X-Forwarded-For. TRUST_PROXY_HOPS is the
 * number of entries the hosting proxies append (3 on Render); anything to the
 * left of those was written by the client and is ignored.
 */
function visitorIp(request: NextRequest): string | undefined {
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(hops) || hops < 1) return undefined;
  const chain = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return chain.length >= hops ? chain[chain.length - hops] : undefined;
}

/**
 * API calls are proxied to the API by the rewrite in next.config.js, so the API
 * sees this server's address for every visitor. Tell it who the visitor is,
 * with the shared secret proving the header came from here.
 */
function forwardVisitor(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  headers.delete(PROXY_SECRET_HEADER);

  const secret = process.env.PROXY_SHARED_SECRET;
  const ip = visitorIp(request);
  if (secret && ip) {
    headers.set(CLIENT_IP_HEADER, ip);
    headers.set(PROXY_SECRET_HEADER, secret);
  }
  return NextResponse.next({ request: { headers } });
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return forwardVisitor(request);
  }

  const token = request.cookies.get("accessToken")?.value;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  if (!token) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
