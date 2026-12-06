import { afterEach, describe, expect, it, vi } from "vitest";

// render.yaml gives the API WEB_HOST, not WEB_URL. Every link the API emails
// must still point at the web app.
describe("invite emails", () => {
  const original = { WEB_URL: process.env.WEB_URL, WEB_HOST: process.env.WEB_HOST };

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.resetModules();
  });

  it("links to the web app when only WEB_HOST is configured", async () => {
    // Deleted rather than blanked: Render does not set WEB_URL at all.
    delete process.env.WEB_URL;
    process.env.WEB_HOST = "hireflow-web.example.com";
    vi.resetModules();
    // NodeNext resolves import() like Node does, so it needs the file extension.
    const { inviteEmailHtml } = await import("../company.service.js");

    const html = inviteEmailHtml("Acme Labs", "tok123");

    expect(html).toContain('href="https://hireflow-web.example.com/invite?token=tok123"');
    expect(html).not.toContain("undefined");
  });
});
