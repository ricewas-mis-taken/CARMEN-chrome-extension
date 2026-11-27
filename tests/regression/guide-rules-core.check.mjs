// Regression: core/guide-rules.js (the desktop's GET /family/rules). Never fails open: 503 / network error / garbage keep the
// cache; only a well-formed reply replaces it; "off" is the empty shape; deny is applied first. Exit 1 on any failure.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
const ROOT = process.env.CARMEN_ROOT || path.resolve(import.meta.dirname, "../..");
let bad = 0; const fail = (m) => { bad++; console.log("FAIL", m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };

for (const f of ["guide-rules.js", "constants.js"]) {
  const a = fs.readFileSync(path.join(ROOT, "core", f), "utf8");
  for (const d of ["chrome", "firefox"]) if (fs.readFileSync(path.join(ROOT, d, "core", f), "utf8") !== a) fail(`${d}/core/${f} drifted from core/${f}`);
}
const G = await import(pathToFileURL(path.join(ROOT, "core", "guide-rules.js")).href);
const store = {}; const storage = { async get(k) { return k in store ? { [k]: structuredClone(store[k]) } : {}; }, async set(o) { Object.assign(store, structuredClone(o)); } };
const reply = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => { if (body === "garbage") throw new Error("not json"); return body; } });
const ON = { enabled: true, allow: ["a.com"], deny: ["tiktok.com"], byGuide: [{ guideId: "g", name: "Okafor", allow: ["a.com"], deny: ["tiktok.com"], note: "" }], version: "v1", status: "ok", studyBlock: null, classWindow: null };

eq(await G.getGuideRules(storage), G.offRules(), "empty storage is the off shape");
let r = await G.pollGuideRules({ storageApi: storage, fetchImpl: reply(200, ON) });
if (!r.changed || r.rules.deny[0] !== "tiktok.com") fail("a good reply is cached");
for (const [name, impl] of [["503", reply(503, { error: "x" })], ["404 (old desktop)", reply(404, {})], ["garbage", reply(200, "garbage")],
  ["wrong service", reply(200, { hello: 1 })], ["malformed deny", reply(200, { ...ON, deny: "tiktok.com" })], ["network", async () => { throw new Error("down"); }]]) {
  r = await G.pollGuideRules({ storageApi: storage, fetchImpl: impl });
  if (!r.unreachable || r.changed || r.rules.deny[0] !== "tiktok.com" || (await G.getGuideRules(storage)).deny[0] !== "tiktok.com") fail(`${name} must keep the cached deny list`);
}
r = await G.pollGuideRules({ storageApi: storage, fetchImpl: reply(200, { enabled: false, allow: [], deny: [], byGuide: [], status: "off" }) });
if (!r.changed || (await G.getGuideRules(storage)).deny.length !== 0 || (await G.getGuideRules(storage)).enabled) fail("enabled:false clears the cache");

const rules = G.sanitizeGuideRules({ ...ON, classWindow: { name: "Algebra", by: "Okafor", endsAt: "2999-01-01T00:00:00Z", deny: ["games.com"] } });
eq(G.guideDenyList(rules), ["tiktok.com", "games.com"], "class window deny joins the list");
eq(G.guideDenyList(rules, Date.parse("3000-01-01")), ["tiktok.com"], "an ended class window stops denying");
eq(G.guideDenyList(G.offRules()), [], "off means no deny");
eq(G.guideAttribution({ guide: { name: "Ms. Okafor" } }), "Set by Ms. Okafor", "attribution");
eq(G.guideAttribution({ guide: null }), "", "no guide, no attribution");
eq(G.guideAttribution({}), "", "old desktop, no attribution");
const m = (u, l) => l.some((e) => u.includes(e));
eq(G.isAllowedWithGuide("https://x.com/tiktok.com", ["x.com", "tiktok.com"], ["tiktok.com"], m), false, "deny beats allow");
eq(G.isAllowedWithGuide("https://x.com", ["x.com"], [], m), true, "no deny leaves the whitelist alone");
if (!bad) console.log("ok guide-rules core");
process.exit(bad ? 1 : 0);
