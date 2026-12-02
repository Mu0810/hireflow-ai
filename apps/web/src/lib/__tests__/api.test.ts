import { describe, it, expect } from "vitest";
import { shouldRetryWhileWaking } from "../api";

const failure = (method: string, url: string, status?: number, retries = 0) => ({
  config: { method, url, _wakeRetries: retries },
  response: status === undefined ? undefined : { status },
});

describe("shouldRetryWhileWaking", () => {
  it("retries reads on gateway errors and dropped connections", () => {
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 502))).toBe(true);
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 504))).toBe(true);
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs"))).toBe(true);
  });

  it("retries sign-in, which is safe to repeat", () => {
    expect(shouldRetryWhileWaking(failure("post", "/api/auth/login", 502))).toBe(true);
  });

  it("never retries other writes", () => {
    expect(shouldRetryWhileWaking(failure("post", "/api/interviews", 502))).toBe(false);
    expect(shouldRetryWhileWaking(failure("patch", "/api/jobs/applications/status"))).toBe(false);
  });

  it("does not retry answers from the API itself", () => {
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 503))).toBe(false);
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 401))).toBe(false);
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 500))).toBe(false);
  });

  it("stops after three retries", () => {
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 502, 2))).toBe(true);
    expect(shouldRetryWhileWaking(failure("get", "/api/jobs", 502, 3))).toBe(false);
  });
});
