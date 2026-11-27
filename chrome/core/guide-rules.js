// Consumes the desktop's GET /family/rules: the site rules linked guides set. Zero chrome.*/browser.* dependency
// (storageApi and fetchImpl are passed in), shared unchanged between browsers like rules-client.js.
//
// Fail-secure, same as the whitelist: a 503 ("unreachable, keep what you have"), a network error, a non-JSON or
// malformed reply, all leave the cached guide rules exactly as they were. Only a well-formed reply replaces the cache,
// and only a well-formed reply saying `enabled: false` clears it (the student signed out / turned the features off).
// With the family features off the cache is the empty "off" shape and every helper below returns "no guide", so the
// extension behaves exactly as it did before this module existed.
import { API_BASE, FAMILY_RULES_PATH, GUIDE_RULES_KEY } from "./constants.js";
import { REQUEST_TIMEOUT_MS } from "./rules-client.js";

export function offRules() {
  return { enabled: false, allow: [], deny: [], byGuide: [], version: "", status: "off", studyBlock: null, classWindow: null };
}

const hostList = (v) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? v.map((x) => x.trim()).filter(Boolean) : null);

// A reply that is not exactly the documented shape is "unreachable", never "no rules" (returns null).
export function sanitizeGuideRules(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.enabled !== "boolean") return null;
  if (!body.enabled) return offRules();
  const allow = hostList(body.allow);
  const deny = hostList(body.deny);
  if (!allow || !deny || !Array.isArray(body.byGuide)) return null;
  const byGuide = [];
  for (const g of body.byGuide) {
    if (!g || typeof g !== "object") return null;
    const gAllow = hostList(g.allow ?? []);
    const gDeny = hostList(g.deny ?? []);
    if (!gAllow || !gDeny) return null;
    byGuide.push({ guideId: String(g.guideId ?? ""), name: String(g.name ?? ""), allow: gAllow, deny: gDeny, note: String(g.note ?? "") });
  }
  let classWindow = null;
  if (body.classWindow && typeof body.classWindow === "object") {
    const cd = hostList(body.classWindow.deny ?? []);
    if (!cd) return null;
    classWindow = { name: String(body.classWindow.name ?? ""), by: String(body.classWindow.by ?? ""), endsAt: String(body.classWindow.endsAt ?? ""), deny: cd };
  }
  return {
    enabled: true,
    allow,
    deny,
    byGuide,
    version: String(body.version ?? ""),
    status: ["ok", "stale", "none"].includes(body.status) ? body.status : "none",
    studyBlock: body.studyBlock && typeof body.studyBlock === "object" ? body.studyBlock : null,
    classWindow,
  };
}

export async function getGuideRules(storageApi) {
  try {
    const data = await storageApi.get(GUIDE_RULES_KEY);
    return sanitizeGuideRules(data[GUIDE_RULES_KEY]) || offRules();
  } catch (err) {
    return offRules();
  }
}

// One poll. Returns { changed, rules, unreachable }.
export async function pollGuideRules({ storageApi, fetchImpl = fetch, apiBase = API_BASE, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const cached = await getGuideRules(storageApi);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(`${apiBase}${FAMILY_RULES_PATH}`, { method: "GET", signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`GET ${FAMILY_RULES_PATH} responded with ${res.status}`);
    const rules = sanitizeGuideRules(await res.json());
    if (!rules) throw new Error(`GET ${FAMILY_RULES_PATH} returned a malformed document`);
    const changed = JSON.stringify(rules) !== JSON.stringify(cached);
    if (changed) await storageApi.set({ [GUIDE_RULES_KEY]: rules });
    return { changed, rules, unreachable: false };
  } catch (err) {
    // 503, desktop closed, an older desktop without the route (404), garbage: keep what we have.
    return { changed: false, rules: cached, unreachable: true };
  }
}

// Hosts to refuse during a session, deny first: every guide's deny list plus the deny of a class that is on now.
export function guideDenyList(rules, nowMs = Date.now()) {
  if (!rules || !rules.enabled) return [];
  const out = [...rules.deny];
  const w = rules.classWindow;
  if (w && w.deny.length && !(Date.parse(w.endsAt) <= nowMs)) out.push(...w.deny);
  return out;
}

// "Set by Ms. Okafor" for a session a guide set (desktop GET /status `guide`), or "".
export function guideAttribution(session) {
  const g = session && session.guide;
  if (!g || typeof g !== "object") return "";
  const name = String(g.name || "").trim();
  return name ? `Set by ${name}` : "Set by your guide";
}

// Who set the deny rule that blocks this host, for the overlay ("Blocked by <name>"), or "" if unknown.
export function denyOwner(rules, matches) {
  if (!rules || !rules.enabled) return "";
  const owners = rules.byGuide.filter((g) => g.deny.length && matches(g.deny));
  return owners.length === 1 ? owners[0].name : "";
}

// Allow-or-not with deny applied FIRST, using the caller's own list matcher (background.js isWhitelisted), so a
// guide's deny entry matches exactly like a whitelist entry does (subdomains, equivalents, paths).
export function isAllowedWithGuide(url, whitelist, deny, isWhitelisted) {
  if (url && Array.isArray(deny) && deny.length > 0 && isWhitelisted(url, deny)) return false;
  return isWhitelisted(url, whitelist);
}
