import { config } from "./config.js";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { createApp } from "./app.js";
import { openDb } from "./db/index.js";
import type { Mailer } from "./lib/mailer.js";

let server: Server;
let base: string;
let cookie = "";
const outbox: { to: string; text: string }[] = [];
const mailer: Mailer = { send: async (to, _subject, text) => void outbox.push({ to, text }) };
const lastToken = () => outbox.at(-1)!.text.match(/token=([\w-]+)/)![1];

before(async () => {
  const app = createApp(openDb(":memory:"), mailer);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://localhost:${(server.address() as any).port}`;
});
after(() => server.close());

const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
  fetch(base + path, {
    ...init,
    body: init.json ? JSON.stringify(init.json) : init.body,
    headers: { "content-type": "application/json", cookie, ...init.headers },
  });

test("signup needs an email, sends a link, and gives no session until it is used", async () => {
  const signup = (json: object) => call("/api/auth/signup", { method: "POST", json });
  assert.equal((await signup({ username: "a", password: "x", email: "a@b.co" })).status, 400);
  assert.equal((await signup({ username: "Dev_1", password: "correct horse" })).status, 400); // email required
  const res = await signup({ username: "Dev_1", password: "correct horse", email: "Dev@Example.com" });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(outbox.at(-1)!.to, "dev@example.com");
  assert.equal((await signup({ username: "dev_1", password: "correct horse", email: "x@example.com" })).status, 409);
  assert.equal((await signup({ username: "other", password: "correct horse", email: "DEV@example.com" })).status, 409); // one account per email
});

test("login is refused until the email is confirmed, then the link signs you in once", async () => {
  const login = (password: string) => call("/api/auth/login", { method: "POST", json: { username: "dev_1", password } });
  assert.equal((await login("wrong password")).status, 401);
  assert.equal((await login("correct horse")).status, 403);
  assert.equal((await call("/api/auth/verify", { method: "POST", json: { token: "not-a-real-token" } })).status, 400);
  const token = lastToken();
  const res = await call("/api/auth/verify", { method: "POST", json: { token } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie")!, /HttpOnly/);
  assert.equal((await call("/api/auth/verify", { method: "POST", json: { token } })).status, 400); // single use
  assert.equal((await login("correct horse")).status, 200);
  cookie = (await login("correct horse")).headers.get("set-cookie")!.split(";")[0];
});

test("the dev web origin may post, other origins may not", async () => {
  const post = (origin: string) => call("/api/auth/resend", { method: "POST", json: { username: "nobody" }, headers: { origin } });
  assert.equal((await post("http://localhost:5273")).status, 204);
  assert.equal((await post("https://evil.example")).status, 403);
});

test("writes need a session and a same-origin request", async () => {
  const anon = await fetch(base + "/api/v1/topics", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Nope" }) });
  assert.equal(anon.status, 401);
  const cross = await call("/api/v1/topics", { method: "POST", json: { title: "Evil topic" }, headers: { origin: "https://evil.example" } });
  assert.equal(cross.status, 403);
});

test("a submitted claim is verified and shows up on the topic", async () => {
  const t = await (await call("/api/v1/topics", { method: "POST", json: { title: "Test topic", description: "d" } })).json();
  const bad = await call(`/api/v1/topics/${t.slug}/cards`, {
    method: "POST", json: { kind: "fact", title: "Water is wet", source: { url: "javascript:alert(1)", relation: "supports" } },
  });
  assert.equal(bad.status, 400);
  const ok = await call(`/api/v1/topics/${t.slug}/cards`, {
    method: "POST", json: { kind: "fact", title: "Water is wet", source: { url: "https://example.org/water", relation: "supports" } },
  });
  assert.equal(ok.status, 201);
  const topic = await (await call(`/api/v1/topics/${t.slug}`)).json();
  assert.equal(topic.cards[0].verdict, "supported");
  const me = await (await call("/api/v1/me")).json();
  assert.equal(me.submissions[0].status, "accepted");
  assert.equal(me.user.passwordHash, undefined);
});

test("PDFs are validated, must be cited with their origin link, and are served as downloads", async () => {
  const t = await (await call("/api/v1/topics", { method: "POST", json: { title: "PDF topic" } })).json();
  const card = await (await call(`/api/v1/topics/${t.slug}/cards`, {
    method: "POST", json: { kind: "theory", title: "A theory", source: { url: "https://example.org/a", relation: "context" } },
  })).json();
  const upload = (body: string) => fetch(base + "/api/v1/documents?name=report.pdf", { method: "POST", headers: { cookie, "content-type": "application/pdf" }, body });
  assert.equal((await upload("not a pdf at all, just text")).status, 400);
  const pdf = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< >>\n%%EOF\n";
  const { id: documentId } = await (await upload(pdf)).json();
  const cite = (json: object) => call(`/api/v1/cards/${card.id}/sources`, { method: "POST", json });
  assert.equal((await cite({ relation: "supports", documentId })).status, 400); // origin link is mandatory
  assert.equal((await cite({ url: "https://example.org/report", relation: "supports", documentId: 9999 })).status, 400); // not yours
  assert.equal((await cite({ url: "https://example.org/report", relation: "supports", documentId })).status, 201);
  const detail = await (await call(`/api/v1/cards/${card.id}`)).json();
  assert.equal(detail.sources.find((s: any) => s.documentId === documentId).documentName, "report.pdf");
  const file = await fetch(`${base}/api/v1/documents/${documentId}`);
  assert.match(file.headers.get("content-disposition")!, /attachment/);
  assert.equal(file.headers.get("content-type"), "application/pdf");
});

/** Make the placeholder verifier slow, so a tie can be caught while it is still pending. */
const slowVerifier = (ms: number) => { config.placeholderLatencyMs = ms; return () => { config.placeholderLatencyMs = 0; }; };

/** Ties verify in the background; wait until none of the topic's strings is pending. */
async function settled(slug: string) {
  for (let i = 0; i < 50; i++) {
    const topic = await (await call(`/api/v1/topics/${slug}`)).json();
    if (!topic.edges.some((e: any) => e.status === "pending")) return topic;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("ties never settled");
}

test("only facts can be tied as evidence, once, within the same topic", async () => {
  const t = await (await call("/api/v1/topics", { method: "POST", json: { title: "Link topic" } })).json();
  const add = async (kind: string, title: string) =>
    (await (await call(`/api/v1/topics/${t.slug}/cards`, { method: "POST", json: { kind, title, source: { url: `https://example.org/${title.replace(/\W/g, "")}`, relation: "supports" } } })).json()).id as number;
  const theory = await add("theory", "Theory one"), fact = await add("fact", "Fact number one"), event = await add("event", "Event number one");
  const link = (to: number, cardId: number, relation = "contradicts") => call(`/api/v1/cards/${to}/links`, { method: "POST", json: { cardId, relation } });
  assert.equal((await link(theory, event)).status, 400); // events can't be evidence
  assert.equal((await link(theory, theory)).status, 400);
  const restore = slowVerifier(150);
  const first = await link(theory, fact);
  assert.equal(first.status, 202); // accepted: the string is pending while it is verified
  const { id: edgeId } = await first.json();
  const dup = await link(theory, fact); // a second attempt while the first is still being checked
  assert.equal(dup.status, 409);
  assert.match((await dup.json()).error, /already being checked/);
  restore();
  const topic = await settled(t.slug);
  assert.equal(topic.edges.length, 1);
  assert.equal(topic.edges[0].status, "verified");
  assert.equal((await (await call(`/api/v1/edges/${edgeId}`)).json()).status, "verified");
  assert.match((await (await call(`/api/v1/cards/${theory}/links`, { method: "POST", json: { cardId: fact, relation: "supports" } })).json()).error, /already tied/);
  assert.match(topic.summary.text, /Fact number one/);
});

test("an appeal is triaged, and an upheld appeal takes the string down", async () => {
  const t = await (await call("/api/v1/topics", { method: "POST", json: { title: "Appeal topic" } })).json();
  const add = async (kind: string, title: string) =>
    (await (await call(`/api/v1/topics/${t.slug}/cards`, { method: "POST", json: { kind, title, source: { url: `https://example.org/${title.replace(/\W/g, "")}`, relation: "supports" } } })).json()).id as number;
  const theory = await add("theory", "Appealed theory"), fact = await add("fact", "Appealed fact");
  const restore = slowVerifier(150);
  const tied = await (await call(`/api/v1/cards/${theory}/links`, { method: "POST", json: { cardId: fact, relation: "contradicts" } })).json();
  assert.equal(tied.status, "pending"); // verification runs in the background
  const edgeId = tied.id;
  assert.equal((await call(`/api/v1/edges/${edgeId}/appeals`, { method: "POST", json: { reason: "Too early to appeal" } })).status, 409);
  restore();
  const board = await settled(t.slug);
  assert.equal(board.edges[0].status, "verified"); // went through the verification pipeline
  assert.equal(board.edges[0].appealed, false);
  assert.equal((await call(`/api/v1/edges/${edgeId}/appeals`, { method: "POST", json: { reason: "no" } })).status, 400); // reason required
  const res = await call(`/api/v1/edges/${edgeId}/appeals`, { method: "POST", json: { reason: "This fact is about something else" } });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).status, "approved"); // placeholder reviewer approves everything
  assert.equal((await (await call(`/api/v1/topics/${t.slug}`)).json()).edges.length, 0);
  // Adding the same fact back is checked against appeal history first.
  const again = await call(`/api/v1/cards/${theory}/links`, { method: "POST", json: { cardId: fact, relation: "contradicts" } });
  assert.equal(again.status, 422);
  assert.match((await again.json()).error, /appealed and removed/);
  assert.equal((await call(`/api/v1/edges/${edgeId}/appeals`, { method: "POST", json: { reason: "Again please" } })).status, 404);
});

test("votes: one per user per card, changeable, and counted on the board", async () => {
  const t = await (await call("/api/v1/topics", { method: "POST", json: { title: "Vote topic" } })).json();
  const card = (await (await call(`/api/v1/topics/${t.slug}/cards`, { method: "POST", json: { kind: "fact", title: "Votable fact", source: { url: "https://example.org/votable", relation: "supports" } } })).json()).id;
  const vote = (value: number) => call(`/api/v1/cards/${card}/vote`, { method: "PUT", json: { value } });
  assert.equal((await vote(2)).status, 400);
  assert.deepEqual(await (await vote(1)).json(), { upvotes: 1, downvotes: 0 });
  assert.deepEqual(await (await vote(1)).json(), { upvotes: 1, downvotes: 0 }); // not counted twice
  assert.deepEqual(await (await vote(-1)).json(), { upvotes: 0, downvotes: 1 }); // changed their mind
  const board = (await (await call(`/api/v1/topics/${t.slug}`)).json()).cards[0];
  assert.deepEqual([board.upvotes, board.downvotes, board.myVote], [0, 1, -1]);
  assert.deepEqual(await (await vote(0)).json(), { upvotes: 0, downvotes: 0 });
});
