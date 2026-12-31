// Regression: an AI agent's own tab (Claude in Chrome: a group named "Claude (MCP)", or "Claude", or any group the
// agent has put its state marker on) must be left alone during a session -- no violation, no overlay, no cover, no
// switch away -- while every other tab is judged exactly as before. Exit 1 = an agent tab was disturbed, or a
// group that is not an agent's was let through.
import { loadBackground } from "./harness.mjs";
let failed = false;
const fail = (dir, why) => { console.log(dir, "FAIL:", why); failed = true; };

const GROUPS = {
  10: { id: 10, title: "Claude (MCP)" },
  11: { id: 11, title: "Claude" },
  12: { id: 12, title: "⌛ Book flights to Rome" },     // a state marker only the agent puts on its group
  13: { id: 13, title: "✅ Done" },
  14: { id: 14, title: "Claude notes" },                    // somebody's own group: not an agent
  15: { id: 15, title: "Focus" },
  16: { id: 16, title: "" },
};
const AGENT_GROUPS = [10, 11, 12, 13];
const OTHER_GROUPS = [14, 15, 16];

async function run(dir, lockMode, groupId, { allow = true, rename = null } = {}) {
  const fetchImpl = async (url) => {
    const p = String(url).replace("http://127.0.0.1:5847", "");
    const body = p.startsWith("/status")
      ? { isActive: true, isPaused: false, isBreak: false, secondsRemaining: 1800, startTime: new Date().toISOString(), lockMode, allowAiAgents: allow, domainWhitelist: ["work.com"], violationLog: [] }
      : p.startsWith("/api/focus/rules") ? { version: 1, updatedAt: "t", domainWhitelist: ["work.com"] } : {};
    return { ok: true, status: 200, json: async () => body };
  };
  const tabs = [
    { id: 1, active: true, windowId: 1, url: "https://shop.example/cart", groupId },     // the tab under test, in front
    { id: 2, active: false, windowId: 1, url: "https://work.com", groupId: -1 },
    { id: 3, active: false, windowId: 1, url: "https://news.example/a", groupId },       // a background tab in the same group
    { id: 4, active: false, windowId: 1, url: "https://video.example/b", groupId: -1 },  // a background tab outside any group
  ];
  const { fire, runTimers } = await loadBackground(dir, { tabs, fetch: fetchImpl });
  const api = dir === "firefox" ? globalThis.browser : globalThis.chrome;
  api.tabGroups = { query: async () => [], get: async (id) => { if (!GROUPS[id]) throw new Error("none"); return GROUPS[id]; } };
  const seen = { cloak: [], overlay: [], switched: [], violations: 0 };
  api.tabs.sendMessage = async (id, m) => {
    if (m?.type === "cloakTab") seen.cloak.push(id);
    if (m?.type === "showOverlay") seen.overlay.push(id);
  };
  api.tabs.update = async (id, p) => { if (p?.active) seen.switched.push(id); };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes("/violation") && !String(url).includes("resolved")) seen.violations++;
    return realFetch(url, opts);
  };
  if (rename) {
    // the agent's group is seen under its own name first, then renamed to the plain task title once the task is done
    await fire("tabs.onActivated", { tabId: 1, windowId: 1 });
    await runTimers();
    GROUPS[groupId] = { id: groupId, title: rename };
    seen.cloak.length = seen.overlay.length = seen.switched.length = 0;
    seen.violations = 0;
    tabs[0].url = "https://shop.example/checkout";
    await new Promise((r) => setTimeout(r, 2200));           // past the short title cache, so the new name is really looked at
  }
  await fire("tabs.onActivated", { tabId: 1, windowId: 1 });
  for (let i = 0; i < 3; i++) { await runTimers(); await new Promise((r) => setTimeout(r, 120)); }
  return seen;
}

for (const dir of ["chrome", "firefox"]) {
  for (const lockMode of ["hard", "soft"]) {
    for (const groupId of AGENT_GROUPS) {
      const seen = await run(dir, lockMode, groupId);
      const where = `${dir} ${lockMode} lock, group "${GROUPS[groupId].title}"`;
      if (seen.cloak.includes(1) || seen.cloak.includes(3)) fail(where, `an agent tab was covered: ${JSON.stringify(seen.cloak)}`);
      if (seen.overlay.length) fail(where, `an agent tab got the off-task overlay: ${JSON.stringify(seen.overlay)}`);
      if (seen.switched.length) fail(where, `focus was moved off an agent tab: ${JSON.stringify(seen.switched)}`);
      if (seen.violations) fail(where, `an agent tab was reported as a violation (${seen.violations})`);
      if (lockMode === "hard" && !seen.cloak.includes(4)) fail(where, "a background tab outside the group was not covered as before");
    }
    for (const groupId of [...OTHER_GROUPS, -1]) {
      const seen = await run(dir, lockMode, groupId);
      const name = groupId < 0 ? "(no group)" : `"${GROUPS[groupId].title}"`;
      const where = `${dir} ${lockMode} lock, ${name}`;
      const disturbed = lockMode === "hard" ? seen.switched.length > 0 || seen.cloak.includes(1) || seen.cloak.includes(4) : seen.overlay.includes(1);
      if (!disturbed) fail(where, "a tab that is not an agent's was let through");
    }
  }
}

for (const dir of ["chrome", "firefox"]) {
  for (const lockMode of ["hard", "soft"]) {
    const off = await run(dir, lockMode, 10, { allow: false });
    const where = `${dir} ${lockMode} lock, option off`;
    const disturbed = lockMode === "hard" ? off.switched.length > 0 || off.cloak.includes(1) : off.overlay.includes(1);
    if (!disturbed) fail(where, "agent tab let through although the option is off");
    const done = await run(dir, lockMode, 10, { rename: "Book flights to Rome" });
    const w2 = `${dir} ${lockMode} lock, group renamed to a plain title`;
    if (done.cloak.includes(1) || done.overlay.length || done.switched.length || done.violations) fail(w2, "a finished agent group was enforced");
  }
}

if (!failed) console.log("ok agent tabs are left alone, everything else is still enforced");
process.exit(failed ? 1 : 0);
