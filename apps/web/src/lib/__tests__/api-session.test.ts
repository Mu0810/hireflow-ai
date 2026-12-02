import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios, { AxiosError, type AxiosAdapter } from "axios";
import { api, shouldRefreshSession } from "../api";

// Makes every call through `api` get the given status and body.
function answerWith(status: number, data: unknown): AxiosAdapter {
  return async (config) => {
    const response = { status, statusText: "", data, headers: {}, config };
    if (status < 400) return response;
    throw new AxiosError(
      `Request failed with status code ${status}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      response
    );
  };
}

describe("API client after a 401", () => {
  const defaultAdapter = api.defaults.adapter;
  const location = { href: "" };

  beforeEach(() => {
    location.href = "";
    vi.stubGlobal("window", { location });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  });

  afterEach(() => {
    api.defaults.adapter = defaultAdapter;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("hands a wrong-password error to the login page instead of reloading it", async () => {
    api.defaults.adapter = answerWith(401, { error: "Invalid email or password" });
    const refresh = vi.spyOn(axios, "post").mockRejectedValue(new Error("no session"));

    const failure = await api
      .post("/api/auth/login", { email: "casey@example.com", password: "wrong" })
      .catch((error) => error);

    expect(failure.response?.data).toEqual({ error: "Invalid email or password" });
    expect(refresh).not.toHaveBeenCalled();
    expect(location.href).toBe("");
  });

  it("refreshes an expired session and sends the visitor to /login when that fails", async () => {
    api.defaults.adapter = answerWith(401, { error: "Invalid or expired access token" });
    const refresh = vi.spyOn(axios, "post").mockRejectedValue(new Error("no session"));

    await api.get("/api/users/me").catch(() => undefined);

    expect(refresh).toHaveBeenCalledWith("/api/auth/refresh", {}, { withCredentials: true });
    expect(location.href).toBe("/login");
  });

  it("refreshes at most once per call, and only on 401", () => {
    const expired = { config: { url: "/api/users/me" }, response: { status: 401 } };
    expect(shouldRefreshSession(expired)).toBe(true);
    expect(shouldRefreshSession({ ...expired, config: { ...expired.config, _retry: true } })).toBe(false);
    expect(shouldRefreshSession({ ...expired, response: { status: 403 } })).toBe(false);
  });
});
