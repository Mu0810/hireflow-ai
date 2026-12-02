import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";
import { clientIp } from "../utils/client-ip";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 100;
const SWEEP_INTERVAL = 500;

export function rateLimiter(maxRequests = MAX_REQUESTS, windowMs = WINDOW_MS) {
  // Each limiter gets an independent store. Sharing one map made ordinary API
  // traffic consume the much smaller authentication budget.
  const store = new Map<string, RateLimitEntry>();
  let requestsSinceSweep = 0;

  return (req: Request, res: Response, next: NextFunction) => {
    if (env.NODE_ENV !== "production") {
      return next();
    }

    const now = Date.now();
    const key = clientIp(req);

    if (++requestsSinceSweep >= SWEEP_INTERVAL) {
      requestsSinceSweep = 0;
      for (const [storedKey, entry] of store) {
        if (entry.resetAt <= now) store.delete(storedKey);
      }
    }

    const entry = store.get(key);
    if (!entry || now >= entry.resetAt) {
      const resetAt = now + windowMs;
      store.set(key, { count: 1, resetAt });
      res.setHeader("RateLimit-Limit", maxRequests);
      res.setHeader("RateLimit-Remaining", Math.max(0, maxRequests - 1));
      res.setHeader("RateLimit-Reset", Math.ceil(resetAt / 1000));
      return next();
    }

    entry.count += 1;
    res.setHeader("RateLimit-Limit", maxRequests);
    res.setHeader("RateLimit-Remaining", Math.max(0, maxRequests - entry.count));
    res.setHeader("RateLimit-Reset", Math.ceil(entry.resetAt / 1000));

    if (entry.count > maxRequests) {
      res.setHeader("Retry-After", Math.max(1, Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({
        error: "Too many requests, please try again later.",
      });
    }

    return next();
  };
}

export function authRateLimiter() {
  return rateLimiter(10, WINDOW_MS);
}
