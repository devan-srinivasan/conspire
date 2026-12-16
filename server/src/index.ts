import { createApp } from "./app.js";
import { config } from "./config.js";
import { openDb } from "./db/index.js";
import { resumePendingTies } from "./services/ties.js";

const db = openDb();
resumePendingTies(db);
createApp(db).listen(config.port, () => console.log(`Redstring API on http://localhost:${config.port}`));
