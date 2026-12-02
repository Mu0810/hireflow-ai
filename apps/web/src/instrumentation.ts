/**
 * Free Render services sleep after 15 idle minutes, and the API needs about 90
 * seconds to boot. One visitor wakes both services, so start waking the API as
 * soon as this server starts instead of when the visitor first signs in.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;

  // Same resolution as the rewrite in next.config.js.
  const origin = process.env.API_URL
    ? process.env.API_URL.replace(/\/$/, "")
    : process.env.API_HOST
      ? `https://${process.env.API_HOST.replace(/^https?:\/\//, "").replace(/\/$/, "")}`
      : undefined;
  if (!origin) return;

  void wakeApi(origin);
}

async function wakeApi(origin: string) {
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);

  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(`${origin}/health`, {
        cache: "no-store",
        signal: AbortSignal.timeout(100_000),
      });
      if (res.ok) {
        console.log(`API warm-up: API answered after ${seconds()}s`);
        return;
      }
      console.warn(`API warm-up: attempt ${attempt} got HTTP ${res.status}`);
    } catch (error) {
      console.warn(`API warm-up: attempt ${attempt} failed: ${(error as Error).message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  console.warn(`API warm-up: gave up after ${seconds()}s`);
}
