import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDb } from "./db/index.js";

createApp(openDb()).listen(config.port, () => console.log(`Redstring API on http://localhost:${config.port}`));
