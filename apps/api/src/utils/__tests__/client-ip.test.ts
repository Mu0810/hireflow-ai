import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER, resolveClientIp } from "../client-ip";

const SECRET = "s".repeat(48);

function appWith(trustHops: number, { secret }: { secret?: string } = { secret: SECRET }) {
  const app = express();
  if (trustHops > 0) app.set("trust proxy", trustHops);
  app.get("/ip", (req, res) => {
    res.json({ ip: resolveClientIp(req, secret) });
  });
  return app;
}

// What Render delivers for a direct request: Cloudflare appends the visitor,
// Render's ingress appends Cloudflare's edge, then one more internal hop.
const RENDER_CHAIN = "203.0.113.50, 198.51.100.2, 10.0.0.3";

describe("resolveClientIp", () => {
  it("finds the visitor three hops back in Render's forwarding chain", async () => {
    const res = await request(appWith(3)).get("/ip").set("X-Forwarded-For", RENDER_CHAIN);
    expect(res.body.ip).toBe("203.0.113.50");
  });

  it("ignores addresses a client prepends to X-Forwarded-For", async () => {
    const res = await request(appWith(3))
      .get("/ip")
      .set("X-Forwarded-For", `6.6.6.6, 7.7.7.7, ${RENDER_CHAIN}`);
    expect(res.body.ip).toBe("203.0.113.50");
  });

  it("returns a proxy address when too few hops are trusted", async () => {
    const res = await request(appWith(1)).get("/ip").set("X-Forwarded-For", RENDER_CHAIN);
    expect(res.body.ip).toBe("10.0.0.3");
  });

  it("uses the web app's forwarded address when the shared secret matches", async () => {
    const res = await request(appWith(3))
      .get("/ip")
      .set("X-Forwarded-For", RENDER_CHAIN)
      .set(CLIENT_IP_HEADER, "198.51.100.77")
      .set(PROXY_SECRET_HEADER, SECRET);
    expect(res.body.ip).toBe("198.51.100.77");
  });

  it("ignores a forwarded address sent with the wrong secret", async () => {
    const res = await request(appWith(3))
      .get("/ip")
      .set("X-Forwarded-For", RENDER_CHAIN)
      .set(CLIENT_IP_HEADER, "198.51.100.77")
      .set(PROXY_SECRET_HEADER, "x".repeat(48));
    expect(res.body.ip).toBe("203.0.113.50");
  });

  it("ignores a forwarded address when no secret is configured", async () => {
    const res = await request(appWith(3, {}))
      .get("/ip")
      .set("X-Forwarded-For", RENDER_CHAIN)
      .set(CLIENT_IP_HEADER, "198.51.100.77")
      .set(PROXY_SECRET_HEADER, SECRET);
    expect(res.body.ip).toBe("203.0.113.50");
  });

  it("ignores a forwarded value that is not an IP address", async () => {
    const res = await request(appWith(3))
      .get("/ip")
      .set("X-Forwarded-For", RENDER_CHAIN)
      .set(CLIENT_IP_HEADER, "not-an-ip")
      .set(PROXY_SECRET_HEADER, SECRET);
    expect(res.body.ip).toBe("203.0.113.50");
  });
});
