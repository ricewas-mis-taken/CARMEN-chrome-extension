// Regression: the extension enforces the desktop's guide deny list in the same way as its whitelist, says "Set by <name>"
// on the overlay, never fails open on a 503, and behaves exactly as before with the family features off (chrome + firefox).
import { loadBackground } from "./harness.mjs";
let failed = false; const fail = (m) => { failed = true; console.log("FAIL", m); };
for (const dir of ["chrome", "firefox"]) {
  let rules = { enabled: false, allow: [], deny: [], byGuide: [], version: "", status: "off", studyBlock: null, classWindow: null }, rulesStatus = 200, guide = null;
  const fetchImpl = async (url) => {
    const p = String(url).replace("http://127.0.0.1:5847", "");
    if (p.startsWith("/family/rules")) return { ok: rulesStatus === 200, status: rulesStatus, json: async () => rulesStatus === 200 ? rules : { error: "family rules unavailable" } };
    const body = p.startsWith("/status")
      ? { isActive: true, isPaused: false, secondsRemaining: 1800, startTime: new Date().toISOString(), lockMode: "soft", domainWhitelist: ["school.com"], violationLog: [], guide }
      : p.startsWith("/api/focus/rules") ? { version: 1, updatedAt: "t", domainWhitelist: ["school.com"] } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  const tabs = [{ id: 1, active: true, windowId: 1, url: "https://www.school.com/lesson", groupId: -1 }];
  const { fire, runTimers } = await loadBackground(dir, { tabs, fetch: fetchImpl });
  const api = dir === "firefox" ? globalThis.browser : globalThis.chrome;
  const overlays = [];
  api.tabs.sendMessage = async (_id, m) => { if (m?.type === "showOverlay") overlays.push(m.overlayMessage); };
  const tick = async () => { for (let i = 0; i < 4; i++) { await runTimers(); await new Promise((r) => setTimeout(r, 20)); } };
  const visit = async (url) => { tabs[0].url = url; await fire("tabs.onUpdated", 1, { status: "complete", url }, tabs[0]); await fire("tabs.onActivated", { tabId: 1, windowId: 1 }); await tick(); };

  await visit("https://www.school.com/lesson");
  if (overlays.length) fail(`${dir}: family off, an allowed site must not be flagged`);
  await visit("https://other.com/");
  const offOverlays = overlays.length;
  if (offOverlays !== 1 || /Set by/.test(overlays[0])) fail(`${dir}: family off must behave as before (one plain overlay), got ${JSON.stringify(overlays)}`);

  rules = { enabled: true, allow: [], deny: ["school.com"], byGuide: [{ guideId: "g", name: "Okafor", allow: [], deny: ["school.com"], note: "" }], version: "v1", status: "ok", studyBlock: null, classWindow: null };
  guide = { name: "Ms. Okafor", kind: "parent" };
  await tick(); await visit("https://www.school.com/lesson");
  if (overlays.length < 2 || !/Set by Ms\. Okafor/.test(overlays[overlays.length - 1])) fail(`${dir}: a denied site must be flagged with "Set by Ms. Okafor", got ${JSON.stringify(overlays)}`);

  rulesStatus = 503; const seen = overlays.length;
  await tick(); await visit("https://news.school.com/x"); await visit("https://www.school.com/again");
  if (overlays.length <= seen) fail(`${dir}: a 503 must keep the cached deny list (never fail open)`);

  rulesStatus = 200; rules = { enabled: false, allow: [], deny: [], byGuide: [], version: "", status: "off", studyBlock: null, classWindow: null }; guide = null;
  await tick(); const before = overlays.length; await visit("https://www.school.com/free");
  if (overlays.length !== before) fail(`${dir}: guide off again, the site must be allowed again`);
}
if (!failed) console.log("ok guide rules enforced, attributed, cached on 503, off is identical");
process.exit(failed ? 1 : 0);
