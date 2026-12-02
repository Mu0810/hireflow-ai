import type { Request } from "express";
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { env } from "../config/env";

/** Set by the web app's middleware on requests it proxies to the API. */
export const CLIENT_IP_HEADER = "x-hireflow-client-ip";
export const PROXY_SECRET_HEADER = "x-hireflow-proxy-secret";

function secretMatches(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The address a request is attributed to for rate limiting and access logs.
 *
 * Browser traffic reaches the API through the web app's rewrite proxy, so all
 * of it arrives from the web service's outbound address. The web app forwards
 * the visitor's address in CLIENT_IP_HEADER together with a shared secret. The
 * header is honoured only when the secret matches, so someone calling the API
 * directly cannot choose the address they are rate limited under.
 *
 * Everything else uses req.ip, which Express derives from X-Forwarded-For by
 * trusting TRUST_PROXY_HOPS proxy hops (see app.ts).
 */
export function resolveClientIp(req: Request, sharedSecret: string | undefined): string {
  const forwarded = req.get(CLIENT_IP_HEADER)?.trim();
  if (forwarded && isIP(forwarded) && secretMatches(req.get(PROXY_SECRET_HEADER), sharedSecret)) {
    return forwarded;
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

export function clientIp(req: Request): string {
  return resolveClientIp(req, env.PROXY_SHARED_SECRET);
}
