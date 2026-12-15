import cookieParser from "cookie-parser";
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import helmet from "helmet";
import { config } from "./config.js";
import { authRoutes } from "./auth/routes.js";
import { loadUser, sameOriginOnly } from "./auth/sessions.js";
import type { DB } from "./db/index.js";
import { consoleMailer, type Mailer } from "./lib/mailer.js";
import { errorHandler } from "./lib/http.js";
import { apiRoutes } from "./routes/api.js";

export function createApp(db: DB, mailer: Mailer = consoleMailer) {
  const app = express();
  app.disable("x-powered-by");
  // HTTPS-only headers would break plain-http localhost, so they apply in production only.
  app.use(
    helmet({
      hsts: config.isProd,
      contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), "upgrade-insecure-requests": config.isProd ? [] : null } },
    }),
  );
  app.use(express.json({ limit: "50kb" }));
  app.use(cookieParser());

  app.use("/api", sameOriginOnly, loadUser(db));
  app.use("/api/auth", authRoutes(db, mailer));
  app.use("/api/v1", apiRoutes(db));
  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found" }));

  // In production the built web app is served from the same origin as the API.
  const dist = fileURLToPath(new URL("../../web/dist", import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get("/{*path}", (_req, res) => res.sendFile(`${dist}/index.html`));
  }

  app.use(errorHandler);
  return app;
}
