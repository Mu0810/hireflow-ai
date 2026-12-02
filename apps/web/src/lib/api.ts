import axios from "axios";

// Production uses a Next.js rewrite so browser requests remain same-origin.
// NEXT_PUBLIC_API_URL remains available for deployments that intentionally call
// the API directly.
const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "";

export const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

// The demo runs on free Render services that sleep when idle. While the API
// boots (about 90 seconds), Render answers with a gateway error or drops the
// connection after 60 seconds. Reads and sign-in are safe to repeat, so retry
// them; other writes are never retried, so they cannot be applied twice.
const WAKE_RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

export function shouldRetryWhileWaking(error: any): boolean {
  const config = error?.config;
  if (!config || axios.isCancel(error)) return false;
  if ((config._wakeRetries ?? 0) >= WAKE_RETRY_DELAYS_MS.length) return false;

  const method = String(config.method ?? "get").toLowerCase();
  const safeToRepeat = method === "get" || method === "head" || config.url === "/api/auth/login";
  if (!safeToRepeat) return false;

  const status = error.response?.status;
  return status === undefined || status === 502 || status === 504;
}

// A 401 means the access token expired only on routes that check it. The
// /api/auth/* routes never do: a 401 from them is the answer itself (wrong
// password, unverified email, dead refresh token). Refreshing there failed
// and redirected to /login, which reloaded the login page and erased its
// error message.
export function shouldRefreshSession(error: any): boolean {
  const config = error?.config;
  if (!config || config._retry || error.response?.status !== 401) return false;
  return !String(config.url ?? "").startsWith("/api/auth/");
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("accessToken");
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (shouldRetryWhileWaking(error)) {
      const attempt: number = originalRequest._wakeRetries ?? 0;
      originalRequest._wakeRetries = attempt + 1;
      await new Promise((resolve) => setTimeout(resolve, WAKE_RETRY_DELAYS_MS[attempt]));
      return api(originalRequest);
    }

    if (shouldRefreshSession(error)) {
      originalRequest._retry = true;
      try {
        const { data } = await axios.post(
          `${apiBaseUrl}/api/auth/refresh`,
          {},
          { withCredentials: true }
        );
        localStorage.setItem("accessToken", data.data.accessToken);
        api.defaults.headers.common.Authorization = `Bearer ${data.data.accessToken}`;
        return api(originalRequest);
      } catch {
        localStorage.removeItem("accessToken");
        window.location.href = "/login";
      }
    }

    return Promise.reject(error);
  }
);
