export const config = {
  writesPerMinute: Number(process.env.WRITES_PER_MINUTE ?? 20),
  /** Simulated model delay in the placeholder verifier, so "pending" is visible in dev. Real models make this moot. */
  placeholderLatencyMs: Number(process.env.PLACEHOLDER_LATENCY_MS ?? 0),
  port: Number(process.env.PORT ?? 3001),
  isProd: process.env.NODE_ENV === "production",
  dbPath: process.env.DB_PATH ?? "data/redstring.db",
  sessionDays: 30,
  // Where the web app is served in dev. Vite proxies /api, so its Origin differs from the API's Host.
  webOrigins: (process.env.WEB_ORIGINS ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:5273,http://127.0.0.1:5273")).split(",").filter(Boolean),
  // Base URL used in emailed links.
  appUrl: process.env.APP_URL ?? "http://localhost:5273",
  verifyHours: 24,
};
