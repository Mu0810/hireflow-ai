import { config } from "dotenv";
import { z } from "zod";

config({ path: "../../.env", quiet: true });

const optionalBoolean = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .optional();

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().max(65_535).default(4000),
    DATABASE_URL: z.string().min(1),
    API_URL: z.string().url().optional(),
    WEB_URL: z.string().url().optional(),
    API_HOST: z.string().min(1).optional(),
    WEB_HOST: z.string().min(1).optional(),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
    JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
    PUBLIC_REGISTRATION_ENABLED: optionalBoolean,
    CODE_EXECUTION_ENABLED: optionalBoolean,
    PASSWORD_RESET_ENABLED: optionalBoolean,
    // Shared with the web app, which proves with it that a forwarded visitor
    // address really came from its own proxy. See utils/client-ip.ts.
    PROXY_SHARED_SECRET: z.string().min(32).optional(),
    // Number of reverse proxies in front of the API that append to
    // X-Forwarded-For. Express uses it to find the client's address.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    SMTP_HOST: z.string().default("smtp.ethereal.email"),
    SMTP_PORT: z.coerce.number().int().positive().max(65_535).default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    EMAIL_FROM: z.string().email().default("noreply@hireflow.ai"),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV !== "production") return;

    if (!value.API_URL && !value.API_HOST) {
      ctx.addIssue({
        code: "custom",
        path: ["API_URL"],
        message: "API_URL or API_HOST is required in production",
      });
    }

    if (!value.WEB_URL && !value.WEB_HOST) {
      ctx.addIssue({
        code: "custom",
        path: ["WEB_URL"],
        message: "WEB_URL or WEB_HOST is required in production",
      });
    }
  });

const rawEnv = rawEnvSchema.parse(process.env);

function publicUrl(explicitUrl: string | undefined, host: string | undefined, fallback: string) {
  if (explicitUrl) return explicitUrl.replace(/\/$/, "");
  if (host) return `https://${host.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  return fallback;
}

export const env = {
  ...rawEnv,
  API_URL: publicUrl(rawEnv.API_URL, rawEnv.API_HOST, "http://localhost:4000"),
  WEB_URL: publicUrl(rawEnv.WEB_URL, rawEnv.WEB_HOST, "http://localhost:3000"),
  // Production defaults fail closed. Render sets both explicitly as documentation.
  PUBLIC_REGISTRATION_ENABLED:
    rawEnv.PUBLIC_REGISTRATION_ENABLED ?? rawEnv.NODE_ENV !== "production",
  CODE_EXECUTION_ENABLED:
    rawEnv.CODE_EXECUTION_ENABLED ?? rawEnv.NODE_ENV !== "production",
  PASSWORD_RESET_ENABLED:
    rawEnv.PASSWORD_RESET_ENABLED ?? Boolean(rawEnv.SMTP_USER && rawEnv.SMTP_PASS),
  TRUST_PROXY_HOPS: rawEnv.TRUST_PROXY_HOPS ?? (rawEnv.NODE_ENV === "production" ? 1 : 0),
};
