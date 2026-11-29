import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL,
  sessionSecret: required("SESSION_SECRET"),
  adminUsername: process.env.ADMIN_USERNAME,
  adminPassword: process.env.ADMIN_PASSWORD,
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:5174")
    .split(",").map((origin) => origin.trim()).filter(Boolean),
  cookieSameSite: (process.env.COOKIE_SAME_SITE ?? "lax") as "strict" | "lax" | "none",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  adminSessionDays: Number(process.env.ADMIN_SESSION_DAYS ?? 7),
  loginWindowMs: Number(process.env.LOGIN_WINDOW_MS ?? 900_000),
  loginMaxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS ?? 5),
};

if (!["strict", "lax", "none"].includes(env.cookieSameSite)) {
  throw new Error("COOKIE_SAME_SITE must be strict, lax, or none.");
}
if (env.cookieSameSite === "none" && !env.cookieSecure) {
  throw new Error("COOKIE_SECURE=true is required when COOKIE_SAME_SITE=none.");
}
