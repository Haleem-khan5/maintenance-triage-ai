import { afterEach, describe, expect, it, vi } from "vitest";
import { checkAuth } from "../src/web/auth";

const basic = (value: string) => `Basic ${Buffer.from(value).toString("base64")}`;

describe("reviewer login", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses to serve a Vercel deployment that has no password", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("APP_PASSWORD", "");
    expect(checkAuth(null)).toBe("unconfigured");
  });

  it("accepts only the exact user and password", () => {
    vi.stubEnv("APP_USER", "reviewer");
    vi.stubEnv("APP_PASSWORD", "test-only-password");
    expect(checkAuth(basic("reviewer:test-only-password"))).toBe("ok");
    for (const header of [null, "", basic("reviewer:wrong"), basic("admin:test-only-password"), "Bearer x"]) {
      expect(checkAuth(header)).toBe("denied");
    }
  });
});
