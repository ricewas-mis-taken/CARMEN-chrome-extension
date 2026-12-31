// Regression: a tab already open on a blocked site when a session starts is not a violation and shows no
// overlay during the first moments; once they pass, it is judged normally. Exit 1 = it counted at once, or never.
import { loadBackground } from "./harness.mjs";
globalThis.__carmenGraceMs = 400;
let failed = false;
for (const dir of ["chrome", "firefox"]) {
  let phase = "off";
  const posts = [];
  const fetchImpl = async (url, opts = {}) => {
    const p = String(url).replace("http://127.0.0.1:5847", "");
    if ((opts.method || "GET") === "POST") posts.push(p);
    const base = { isActive: true, isPaused: false, secondsRemaining: 1800, startTime: new Date().toISOString(),
      lockMode: "soft", domainWhitelist: ["work.com"], violationLog: [] };
    const body = p.startsWith("/status") ? (phase === "off" ? { isActive: false } : base)
      : p.startsWith("/api/focus/rules") ? { version: 1, updatedAt: "t", domainWhitelist: ["work.com"] } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  const tabs = [{ id: 1, active: true, windowId: 1, url: "https://instagram.com/direct", groupId: -1 }];
  const { fire, runTimers } = await loadBackground(dir, { tabs, fetch: fetchImpl });
  const api = dir === "firefox" ? globalThis.browser : globalThis.chrome;
  let overlays = 0;
  api.tabs.sendMessage = async (_id, m) => { if (m?.type === "showOverlay") overlays++; };
  const tick = async () => { for (let i = 0; i < 3; i++) { await runTimers(); await new Promise((r) => setTimeout(r, 20)); } };

  await fire("tabs.onActivated", { tabId: 1, windowId: 1 });
  phase = "focus"; await tick();                                   // the session just started
  const early = posts.filter((p) => p.startsWith("/violation")).length;
  if (early !== 0 || overlays !== 0) { console.log(dir, "FAIL: counted or warned inside the quiet moments", { early, overlays }); failed = true; }
  await new Promise((r) => setTimeout(r, 650));                    // past the grace
  await tick();
  const late = posts.filter((p) => p.startsWith("/violation") && !p.includes("resolved")).length;
  if (late !== 1 || overlays !== 1) { console.log(dir, "FAIL: after the moments it should count once and warn once", { late, overlays }); failed = true; }
}
if (failed) process.exit(1);
console.log("ok");
