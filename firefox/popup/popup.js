import { getCachedRules } from "../core/rules-cache.js";
import { saveWhitelist } from "../core/rules-client.js";
import { getApiToken, setApiToken } from "../core/api-token.js";
import { applyDesktopTheme } from "../core/theme-sync.js";
import { openPausePanel } from "../core/pause-panel.js";

applyDesktopTheme();

// browser.runtime.sendMessage() REJECTS when the background has no answering
// listener (page not up yet, or the handler never responded); chrome's callback
// form just yields an undefined response. Every caller below already treats
// "no response" as a failure, so normalise a rejection to that -- otherwise the
// handler throws midway and leaves its button disabled for good.
async function sendMessageSafe(message) {
  try {
    return await browser.runtime.sendMessage(message);
  } catch (err) {
    console.warn("CARMEN: background did not answer", message?.type, err);
    return undefined;
  }
}

const setupView = document.getElementById("setup-view");
const activeView = document.getElementById("active-view");

const reviewProgressBannerEl = document.getElementById("review-progress-banner");
const waitingSessionsEl = document.getElementById("waiting-sessions");
const waitingListEl = document.getElementById("waiting-list");
const reviewProgressRowEl = document.getElementById("review-progress-row");
const reviewProgressTitleEl = document.getElementById("review-progress-title");
const reviewProgressElapsedEl = document.getElementById("review-progress-elapsed");
const reviewProgressPausedLineEl = document.getElementById("review-progress-paused-line");
const reviewProgressDetailEl = document.getElementById("review-progress-detail");
const reviewProgressSubjectEl = document.getElementById("review-progress-subject");
const reviewProgressPauseBtn = document.getElementById("review-progress-pause-btn");

const presetButtons = document.querySelectorAll(".preset-btn");
const customMinutesInput = document.getElementById("custom-minutes");
const lockSoftBtn = document.getElementById("lock-soft");
const lockHardBtn = document.getElementById("lock-hard");
const whitelistTextarea = document.getElementById("whitelist");
const startBtn = document.getElementById("start-btn");

const countdownEl = document.getElementById("countdown");
const countdownLabelEl = document.getElementById("countdown-label");
const progressRulerEl = document.getElementById("progress-ruler");
const lockModeBadgeEl = document.getElementById("lock-mode-badge");
const pausedBadgeEl = document.getElementById("paused-badge");
const breakBadgeEl = document.getElementById("break-badge");
const pomodoroInfoEl = document.getElementById("pomodoro-info");
const pomodoroChipRowEl = document.getElementById("pomodoro-chip-row");
const pomodoroChipTimeEl = document.getElementById("pomodoro-chip-time");
const pomodoroChipDetailEl = document.getElementById("pomodoro-chip-detail");
const pomodoroCycleTextEl = document.getElementById("pomodoro-cycle-text");
const pomodoroResumeBtn = document.getElementById("pomodoro-resume-btn");
const pauseBtn = document.getElementById("pause-btn");
const allowedSitesEl = document.getElementById("allowed-sites");
const nuclearBtn = document.getElementById("nuclear-btn");
const violationsCountEl = document.getElementById("violations-count");
const viewLogBtn = document.getElementById("view-log-btn");
const eventSourceRowEl = document.getElementById("event-source-row");
const eventSourceIconEl = document.getElementById("event-source-icon");
const eventSourceTitleEl = document.getElementById("event-source-title");
const browserOnlyRowEl = document.getElementById("browser-only-row");
const reviewInfoEl = document.getElementById("review-info");
const reviewInfoTaskEl = document.getElementById("review-info-task");
const reviewInfoNameEl = document.getElementById("review-info-name");
const reviewInfoNameLabelEl = document.getElementById("review-info-name-label");
const reviewInfoSubjectLineEl = document.getElementById("review-info-subject-line");
const reviewInfoSubjectEl = document.getElementById("review-info-subject");

const addSiteInput = document.getElementById("add-site-input");
const addSiteBtn = document.getElementById("add-site-btn");
const addSiteReasonRow = document.getElementById("add-site-reason-row");
const addSiteReasonInput = document.getElementById("add-site-reason");
const addSiteCancelBtn = document.getElementById("add-site-cancel-btn");
const addSiteSubmitBtn = document.getElementById("add-site-submit-btn");
const addSiteStatusEl = document.getElementById("add-site-status");

const allowSuggestionBannerEl = document.getElementById("allow-suggestion-banner");
const allowSuggestionTextEl = document.getElementById("allow-suggestion-text");
const allowSuggestionYesBtn = document.getElementById("allow-suggestion-yes-btn");
const allowSuggestionDismissBtn = document.getElementById("allow-suggestion-dismiss-btn");

const reviewAdditionsBtn = document.getElementById("review-additions-btn");
const saveWhitelistBtn = document.getElementById("save-whitelist-btn");
const saveWhitelistStatusEl = document.getElementById("save-whitelist-status");
const setupViewLogBtn = document.getElementById("setup-view-log-btn");
const screenTimeBtn = document.getElementById("screentime-btn");

const apiTokenInput = document.getElementById("api-token-input");
const saveApiTokenBtn = document.getElementById("save-api-token-btn");
const apiTokenStatusEl = document.getElementById("api-token-status");
const deviceLinkLinkedEl = document.getElementById("device-link-linked");
const deviceLinkUnlinkedEl = document.getElementById("device-link-unlinked");
const deviceLinkNameEl = document.getElementById("device-link-name");
const deviceUnlinkBtn = document.getElementById("device-unlink-btn");

const SESSION_ADDITIONS_KEY = "sessionAddedDomains";
const PENDING_ALLOW_KEY = "pendingAllowSuggestion";
const PENDING_ALLOW_WINDOW_MS = 32000;

const parseLines = (value) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

// Reads from the synced cache (core/rules-cache.js) rather than raw
// storage.local -- background.js's polling keeps it up to date with
// whatever the desktop app has, which may have been edited from a
// different Chrome profile, Edge, or Firefox since this popup last opened.
// The cache version the textarea below was loaded from -- saves are pushed
// against THIS version (not whatever the cache has moved to by the time the
// user clicks), so the desktop merges a change another device made while the
// popup was open instead of overwriting it.
let whitelistBaseVersion;
async function saveEditedWhitelist(domainWhitelist) {
  const result = await saveWhitelist({
    storageApi: browser.storage.local,
    domainWhitelist,
    baseVersion: whitelistBaseVersion,
  });
  if (result.synced) whitelistBaseVersion = result.version;
  return result;
}

const whitelistLoaded = getCachedRules(browser.storage.local).then(({ domainWhitelist, version }) => {
  whitelistBaseVersion = version;
  if (Array.isArray(domainWhitelist) && domainWhitelist.length > 0) {
    whitelistTextarea.value = domainWhitelist.join("\n");
  }
});

async function refreshReviewAdditionsButton() {
  const data = await browser.storage.local.get(SESSION_ADDITIONS_KEY);
  const additions = Array.isArray(data[SESSION_ADDITIONS_KEY]) ? data[SESSION_ADDITIONS_KEY] : [];
  const { domainWhitelist: saved } = await getCachedRules(browser.storage.local);
  const savedSet = new Set(saved.map((d) => (d || "").trim().toLowerCase()));

  const unsavedDomains = new Set(
    additions
      .map((entry) => (entry.domain || "").trim().toLowerCase())
      .filter((domain) => domain && !savedSet.has(domain))
  );

  if (unsavedDomains.size === 0) {
    reviewAdditionsBtn.classList.add("hidden");
    return;
  }
  reviewAdditionsBtn.textContent = `Add ${unsavedDomains.size} site${
    unsavedDomains.size === 1 ? "" : "s"
  } from last session`;
  reviewAdditionsBtn.classList.remove("hidden");
}

reviewAdditionsBtn.addEventListener("click", async () => {
  await whitelistLoaded;
  await saveEditedWhitelist(parseLines(whitelistTextarea.value));
  browser.tabs.create({ url: browser.runtime.getURL("additions/additions.html") });
});

refreshReviewAdditionsButton();

let saveWhitelistStatusTimeout = null;

// Lets you edit the saved whitelist (add or remove sites) and have it sync
// to every other profile/browser without starting a session -- previously
// the only way to persist an edit was via "Start Focus Session" itself.
saveWhitelistBtn.addEventListener("click", async () => {
  await whitelistLoaded;
  saveWhitelistBtn.disabled = true;
  saveWhitelistStatusEl.textContent = "Saving…";
  const result = await saveEditedWhitelist(parseLines(whitelistTextarea.value));
  if (!result.synced) {
    saveWhitelistStatusEl.textContent = "Saved to this device — will sync once the desktop app is reachable.";
  } else if (result.merged) {
    saveWhitelistStatusEl.textContent = "Saved (merged with a change from another device).";
  } else {
    saveWhitelistStatusEl.textContent = "Saved.";
  }
  saveWhitelistBtn.disabled = false;
  refreshReviewAdditionsButton();
  clearTimeout(saveWhitelistStatusTimeout);
  saveWhitelistStatusTimeout = setTimeout(() => {
    saveWhitelistStatusEl.textContent = "";
  }, 3000);
});

// Shown as a placeholder (never echoed back in full) once a token is
// already saved, so re-opening the popup doesn't look like pairing was
// lost -- but also doesn't put the real secret back in a plain, easily
// screenshotted text field.
getApiToken(browser.storage.local).then((token) => {
  if (token) {
    apiTokenInput.placeholder = "Token saved (paste a new one to replace it)";
  }
});

// Confirms the saved token is actually accepted by the desktop app right
// now (not just present in storage) via GET /device/info, and shows which
// computer it's linked to -- rather than a bare "Saved." that never proves
// pairing still works. A failed/unreachable check falls back to the plain
// pairing form, whose placeholder above already covers "token saved but
// couldn't verify this instant" without looking like pairing was lost.
async function refreshDeviceLinkStatus() {
  const response = await sendMessageSafe({ type: "getDeviceInfo" });
  if (response?.ok) {
    deviceLinkNameEl.textContent = response.computerName;
    deviceLinkLinkedEl.classList.remove("hidden");
    deviceLinkUnlinkedEl.classList.add("hidden");
  } else {
    deviceLinkLinkedEl.classList.add("hidden");
    deviceLinkUnlinkedEl.classList.remove("hidden");
  }
}

refreshDeviceLinkStatus();

deviceUnlinkBtn.addEventListener("click", () => {
  deviceLinkLinkedEl.classList.add("hidden");
  deviceLinkUnlinkedEl.classList.remove("hidden");
  apiTokenInput.focus();
});

let apiTokenStatusTimeout = null;

saveApiTokenBtn.addEventListener("click", async () => {
  const value = apiTokenInput.value.trim();
  if (!value) return;
  await setApiToken(browser.storage.local, value);
  apiTokenInput.value = "";
  apiTokenInput.placeholder = "Token saved (paste a new one to replace it)";
  apiTokenStatusEl.textContent = "Saved.";
  clearTimeout(apiTokenStatusTimeout);
  apiTokenStatusTimeout = setTimeout(() => {
    apiTokenStatusEl.textContent = "";
  }, 3000);
  refreshDeviceLinkStatus();
});

let selectedMinutes = null;
let selectedLockMode = "soft";
let countdownInterval = null;
let statusPollInterval = null;

presetButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    presetButtons.forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    selectedMinutes = Number(btn.dataset.minutes);
    customMinutesInput.value = "";
  });
});

customMinutesInput.addEventListener("input", () => {
  if (customMinutesInput.value) {
    presetButtons.forEach((b) => b.classList.remove("selected"));
    selectedMinutes = null;
  }
});

function selectLockMode(mode) {
  selectedLockMode = mode;
  lockSoftBtn.classList.toggle("selected", mode === "soft");
  lockHardBtn.classList.toggle("selected", mode === "hard");
}

lockSoftBtn.addEventListener("click", () => selectLockMode("soft"));
lockHardBtn.addEventListener("click", () => selectLockMode("hard"));

whitelistTextarea.addEventListener("input", () => {
  whitelistTextarea.style.borderColor = "";
});

let awaitingBrowserOnlyConfirm = false;
let browserOnlyArmTimeout = null;
const BROWSER_ONLY_ARM_WINDOW_MS = 5000;

function disarmBrowserOnlyConfirm() {
  awaitingBrowserOnlyConfirm = false;
  clearTimeout(browserOnlyArmTimeout);
  browserOnlyArmTimeout = null;
  startBtn.classList.remove("confirm-browser-only");
  startBtn.textContent = "Start Focus Session";
}

function armBrowserOnlyConfirm() {
  awaitingBrowserOnlyConfirm = true;
  startBtn.classList.add("confirm-browser-only");
  startBtn.textContent = "Desktop unreachable — click again for browser-only";
  clearTimeout(browserOnlyArmTimeout);
  browserOnlyArmTimeout = setTimeout(disarmBrowserOnlyConfirm, BROWSER_ONLY_ARM_WINDOW_MS);
}

startBtn.addEventListener("click", async () => {
  const customValue = Number(customMinutesInput.value);
  const durationMinutes = customValue > 0 ? customValue : selectedMinutes;

  if (!durationMinutes || durationMinutes <= 0) {
    customMinutesInput.style.borderColor = "#e5484d";
    return;
  }

  const domainWhitelist = parseLines(whitelistTextarea.value);

  if (selectedLockMode === "hard" && domainWhitelist.length === 0) {
    whitelistTextarea.style.borderColor = "#e5484d";
    whitelistTextarea.placeholder = "Add at least one site — hard lock needs somewhere to send you";
    return;
  }

  // Pushes to the desktop app (core/rules-client.js) so every other Chrome
  // profile/Edge/Firefox instance's next poll picks up this edit too; if
  // the desktop app is unreachable it still saves to this profile's own
  // cache so the edit isn't lost, it just doesn't propagate yet.
  // Disable BEFORE awaiting the (network) whitelist push -- a second click
  // during that await used to re-enter this handler and start a second session.
  startBtn.disabled = true;
  await saveEditedWhitelist(domainWhitelist);

  const browserOnly = awaitingBrowserOnlyConfirm;

  startBtn.disabled = true;
  // browser.runtime.sendMessage() is promise-only in Firefox -- no callback
  // argument like chrome's -- so this awaits the response instead.
  const response = await sendMessageSafe({
    type: "startSession",
    payload: {
      durationMinutes,
      lockMode: selectedLockMode,
      domainWhitelist,
      browserOnly,
    },
  });
  startBtn.disabled = false;
  if (response?.ok) {
    disarmBrowserOnlyConfirm();
    refreshStatus();
  } else if (response?.desktopUnreachable && !browserOnly) {
    armBrowserOnlyConfirm();
  } else {
    disarmBrowserOnlyConfirm();
    startBtn.textContent = "Desktop app unreachable — try again";
    setTimeout(() => {
      startBtn.textContent = "Start Focus Session";
    }, 2500);
  }
});

pomodoroChipRowEl.addEventListener("click", () => {
  pomodoroInfoEl.classList.toggle("expanded");
  pomodoroChipDetailEl.classList.toggle("hidden");
});

reviewProgressRowEl.addEventListener("click", () => {
  reviewProgressBannerEl.classList.toggle("expanded");
  reviewProgressDetailEl.classList.toggle("hidden");
});

reviewProgressPauseBtn.addEventListener("click", async () => {
  const willPause = reviewProgressPauseBtn.textContent.trim().startsWith("Pause");
  reviewProgressPauseBtn.disabled = true;
  const response = await sendMessageSafe({ type: willPause ? "pauseReview" : "resumeReview" });
  reviewProgressPauseBtn.disabled = false;
  if (response?.ok) {
    refreshStatus();
  } else {
    reviewProgressPauseBtn.textContent = "Desktop app unreachable — try again";
    setTimeout(() => {
      reviewProgressPauseBtn.textContent = willPause ? "Pause" : "Resume";
    }, 2500);
  }
});

pomodoroResumeBtn.addEventListener("click", async () => {
  pomodoroResumeBtn.disabled = true;
  let response = await sendMessageSafe({ type: "pauseReview" });
  if (response?.ok && sessionPausedNow) {
    response = await sendMessageSafe({ type: "resumeSession" });
  }
  pomodoroResumeBtn.disabled = false;
  if (response?.ok) {
    refreshStatus();
  } else {
    pomodoroResumeBtn.textContent = "Desktop app unreachable — try again";
    setTimeout(() => {
      pomodoroResumeBtn.textContent = "Resume pomodoro";
    }, 2500);
  }
});

pauseBtn.addEventListener("click", async () => {
  const willPause = !pauseBtn.classList.contains("is-paused");
  if (willPause && !pauseTargetsReview) {
    // Pausing asks why (and shows the pause budget) before anything is paused.
    openPausePanel(pauseBtn, latestSession, async ({ reason, note, minutes }) => {
      const response = await sendMessageSafe({ type: "pauseSession", reason, note, minutes });
      if (response?.ok) refreshStatus();
      return !!response?.ok;
    });
    return;
  }
  pauseBtn.disabled = true;
  const response = await sendMessageSafe({
    type: pauseTargetsReview ? "pauseReview" : willPause ? "pauseSession" : "resumeSession",
  });
  pauseBtn.disabled = false;
  if (response?.ok) {
    refreshStatus();
  } else {
    pauseBtn.textContent = "Desktop app unreachable — try again";
    setTimeout(() => {
      pauseBtn.textContent = willPause ? "Pause Timer" : "Resume Timer";
    }, 2500);
  }
});

viewLogBtn.addEventListener("click", () => {
  browser.tabs.create({ url: browser.runtime.getURL("log/log.html") });
});

setupViewLogBtn.addEventListener("click", () => {
  browser.tabs.create({ url: browser.runtime.getURL("log/log.html") });
});

screenTimeBtn.addEventListener("click", () => {
  browser.tabs.create({ url: browser.runtime.getURL("screentime/screentime.html") });
});

nuclearBtn.addEventListener("click", async () => {
  nuclearBtn.disabled = true;
  const response = await sendMessageSafe({ type: "endSession" });
  nuclearBtn.disabled = false;
  if (response?.ok) {
    stopStatusPoll();
    stopCountdown();
    showSetupView();
  } else {
    // The desktop can be unreachable (see background.js's endSession
    // handler, which returns { ok: false, error } in that case) -- the
    // session is presumably still running there, so tearing down this
    // popup's active-session view would be a lie. Same inline-error
    // pattern pauseBtn/reviewProgressPauseBtn already use elsewhere in
    // this file.
    nuclearBtn.textContent = "Desktop app unreachable — try again";
    setTimeout(() => {
      nuclearBtn.textContent = "Nuclear — End Session Now";
    }, 2500);
  }
});

let pendingAddSiteDomain = null;

// Past the day's free unblocks the desktop makes each one wait; count it down, then ask again.
let addSiteWaitTimer = null;

function stopAddSiteWait() {
  clearInterval(addSiteWaitTimer);
  addSiteWaitTimer = null;
  addSiteSubmitBtn.disabled = false;
}

function startAddSiteWait(domain, seconds) {
  const until = Date.now() + seconds * 1000;
  addSiteSubmitBtn.disabled = true;
  const show = () => {
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0) {
      stopAddSiteWait();
      addSiteSubmitBtn.click();
      return;
    }
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    addSiteStatusEl.textContent = `Free unblocks used up today. Adding ${domain} in ${clock}. Keep this open.`;
  };
  show();
  addSiteWaitTimer = setInterval(show, 1000);
}

function resetAddSiteForm() {
  stopAddSiteWait();
  pendingAddSiteDomain = null;
  addSiteReasonRow.classList.add("hidden");
  addSiteBtn.disabled = false;
  addSiteInput.disabled = false;
  addSiteInput.value = "";
  addSiteReasonInput.value = "";
}

addSiteBtn.addEventListener("click", () => {
  const domain = addSiteInput.value.trim();
  if (!domain) return;
  pendingAddSiteDomain = domain;
  addSiteReasonRow.classList.remove("hidden");
  addSiteBtn.disabled = true;
  addSiteInput.disabled = true;
  addSiteReasonInput.value = "";
  addSiteStatusEl.textContent = "";
  addSiteReasonInput.focus();
});

addSiteCancelBtn.addEventListener("click", () => {
  resetAddSiteForm();
  addSiteStatusEl.textContent = "";
});

addSiteSubmitBtn.addEventListener("click", async () => {
  const reason = addSiteReasonInput.value.trim();
  if (!pendingAddSiteDomain || !reason) {
    addSiteStatusEl.textContent = "A reason is required.";
    return;
  }

  const domain = pendingAddSiteDomain;
  addSiteSubmitBtn.disabled = true;
  const response = await sendMessageSafe({
    type: "addWhitelistDomain",
    payload: { domain, reason },
  });
  addSiteSubmitBtn.disabled = false;
  if (response?.ok) {
    addSiteStatusEl.textContent = `Added ${domain}.`;
    resetAddSiteForm();
    browser.storage.local.remove(PENDING_ALLOW_KEY);
    refreshStatus();
  } else if (response?.waitSeconds) {
    startAddSiteWait(domain, response.waitSeconds);
  } else if (response?.status === 401) {
    addSiteStatusEl.textContent = "Couldn't add site. Paste the API token again.";
  } else if (response?.status) {
    addSiteStatusEl.textContent = `Couldn't add site: ${response.refusal || "the desktop app refused it"}`;
  } else {
    addSiteStatusEl.textContent = "Couldn't add site — desktop app unreachable.";
  }
});

function showSetupView() {
  countdownEndTime = null;
  reviewClock = null;
  pauseTargetsReview = false;
  activeView.classList.add("hidden");
  setupView.classList.remove("hidden");
  resetAddSiteForm();
  addSiteStatusEl.textContent = "";
  disarmBrowserOnlyConfirm();
  refreshReviewAdditionsButton();
}

function showActiveView() {
  setupView.classList.add("hidden");
  activeView.classList.remove("hidden");
}

function formatElapsed(msElapsed) {
  const totalSeconds = Math.max(0, Math.floor(msElapsed / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

// The tick ruler under the time: elapsed / (elapsed + left) of an ordinary
// timed session. Hidden for anything without one real deadline (burnout,
// review, pomodoro -- there endTime is just the current phase's).
function updateRuler(elapsedMs, remainingMs, show) {
  if (!progressRulerEl || !progressRulerEl.classList || typeof progressRulerEl.classList.toggle !== "function") return;
  const total = elapsedMs + remainingMs;
  const visible = !!show && total > 0;
  progressRulerEl.classList.toggle("hidden", !visible);
  if (visible && progressRulerEl.style && typeof progressRulerEl.style.setProperty === "function") {
    progressRulerEl.style.setProperty("--p", String(Math.min(1, Math.max(0, elapsedMs / total))));
  }
}

let lastZeroRefreshAt = 0;

// /status reports whole seconds, so two polls of the same running timer
// disagree by up to a second. Re-basing the display on every poll made the time
// jump back and forth between two values; a new reading is only adopted when it
// is further off than this from what this popup is already counting.
const REBASE_TOLERANCE_MS = 1500;
let countdownEndTime = null;
let reviewClock = null; // { elapsedMs, at } of the review shown as the big time
let pauseTargetsReview = false;
let sessionPausedNow = false;

// A paused timer is frozen: show its whole seconds, never "endTime - now" floored
// (that is a few milliseconds under the frozen value and flipped between two seconds).
function frozenMs(endTime) {
  return Math.round(Math.max(0, endTime - Date.now()) / 1000) * 1000;
}

function steadyEndTime(endTime) {
  if (countdownEndTime !== null && Math.abs(endTime - countdownEndTime) < REBASE_TOLERANCE_MS) {
    return countdownEndTime;
  }
  return endTime;
}

function steadyReviewClock(previous, elapsedMs) {
  const now = Date.now();
  if (previous && Math.abs(elapsedMs - (previous.elapsedMs + (now - previous.at))) < REBASE_TOLERANCE_MS) {
    return previous;
  }
  return { elapsedMs, at: now };
}

// While a review runs it is the big time (see reviewTakesOver); the pomodoro
// it rides on shrinks to its chip, which keeps showing the phase's time left.
function reviewTakesOver(session) {
  const review = session?.reviewInProgress;
  return !!(
    session?.isActive &&
    session.source !== "review" &&
    review &&
    !review.isPaused
  );
}

function startCountdown(endTime, baseActiveElapsedMs, baseTimestamp, hasNoRealDeadline, review, frozenRemainingMs = null) {
  stopCountdown();
  countdownEndTime = hasNoRealDeadline ? null : endTime;
  reviewClock = review || null;
  const tick = () => {
    const now = Date.now();
    // Burnout sessions, and a review driving its own session (source ===
    // "review" -- see renderActiveSession), both carry an artificial
    // endTime ceiling that isn't a real deadline -- counting up from start
    // is the only display that makes sense for them. Every other session
    // type (manual, task, pomodoro, calendar-event) has a real deadline,
    // so it counts DOWN to it instead -- counting up there would show the
    // wrong thing entirely, not just a cosmetic mismatch.
    if (review) {
      countdownEl.textContent = formatElapsed(review.elapsedMs + (now - review.at));
      updateRuler(0, 0, false);
    } else if (hasNoRealDeadline) {
      const elapsed = baseActiveElapsedMs + (now - baseTimestamp);
      countdownEl.textContent = formatElapsed(elapsed);
      updateRuler(0, 0, false);
    }
    if (hasNoRealDeadline) return;
    if (frozenRemainingMs !== null) {
      // The session itself is paused (a review is the running one): its time stands still.
      if (!pomodoroInfoEl.classList.contains("hidden")) {
        pomodoroChipTimeEl.textContent = formatElapsed(frozenRemainingMs);
      }
      return;
    }
    const msRemaining = Math.max(0, endTime - now);
    if (!review) {
      countdownEl.textContent = formatElapsed(msRemaining);
      updateRuler(baseActiveElapsedMs + (now - baseTimestamp), msRemaining, pomodoroInfoEl.classList.contains("hidden"));
    }
    // Mirrors the phase's time left into the pomodoro chip whenever it's
    // showing -- endTime during a pomodoro is already the current phase's own
    // deadline (see carmen-desktop's session_manager._advance_pomodoro_locked),
    // so this is the literal time-left-in-this-phase value, not a separate one.
    if (!pomodoroInfoEl.classList.contains("hidden")) {
      pomodoroChipTimeEl.textContent = formatElapsed(msRemaining);
    }
    if (msRemaining <= 0) {
      // Don't assume the session is over just because the LOCAL countdown
      // hit zero -- during a pomodoro, endTime is only the current
      // phase's own deadline, so every phase boundary hits this exact branch
      // well before the next scheduled status poll confirms the desktop
      // already rolled to the next phase. Immediately calling showSetupView()
      // here used to flash the popup to "no session running" for a few
      // seconds at every single phase change. Trigger an immediate status
      // refresh instead and let ITS own isActive check decide.
      stopCountdown();
      // Throttled: if the desktop keeps reporting this session as active
      // with no time left (it is still finalizing, or its secondsRemaining
      // is stale), an unconditional immediate refresh re-renders, restarts
      // this countdown, hits zero again and refreshes again -- a tight loop
      // of getStatus round trips. The 3s status poll still picks up the real
      // state.
      if (now - lastZeroRefreshAt >= 2000) {
        lastZeroRefreshAt = now;
        refreshStatus();
      }
    }
  };
  tick();
  countdownInterval = setInterval(tick, 1000);
}

function stopCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

let latestSession = null;

function renderActiveSession(session) {
  latestSession = session;
  showActiveView();
  const isHard = session.lockMode === "hard";
  lockModeBadgeEl.textContent = isHard ? "Hard Lock" : "Soft Lock";
  lockModeBadgeEl.classList.toggle("hard", isHard);
  lockModeBadgeEl.classList.toggle("soft", !isHard);
  const sites = session.domainWhitelist || [];
  allowedSitesEl.innerHTML = "";
  sites.forEach((site) => {
    const li = document.createElement("li");
    li.textContent = site;
    allowedSitesEl.appendChild(li);
  });

  const violationCount = session.violationCount || 0;
  violationsCountEl.textContent = `${violationCount} violation${violationCount === 1 ? "" : "s"}`;
  violationsCountEl.classList.toggle("has-violations", violationCount > 0);

  const reviewMain = reviewTakesOver(session);
  pauseTargetsReview = reviewMain;
  // With a review running the big timer is the review (and it is running), so the paused
  // look and the Resume key belong to the pomodoro chip's own button instead.
  const showPaused = !!session.isPaused && !reviewMain;
  sessionPausedNow = !!session.isPaused;
  pausedBadgeEl.classList.toggle("hidden", !showPaused);
  pauseBtn.classList.toggle("is-paused", showPaused);
  pauseBtn.textContent = showPaused ? "Resume Timer" : "Pause Timer";

  breakBadgeEl.classList.toggle("hidden", !session.isBreak);

  const pomodoro = session.pomodoro;
  pomodoroInfoEl.classList.toggle("hidden", !pomodoro);
  if (pomodoro) {
    // Phase (Focus/Break) is already conveyed by the "On Break" pill above
    // -- this chip's own collapsed row is just the label + time-left (see
    // startCountdown's tick(), which mirrors the value in here), expanding
    // to the cycle count on click.
    pomodoroCycleTextEl.textContent = `${pomodoro.currentCycle} of ${pomodoro.totalCycles}`;
  }
  // Only offered while a review holds the big time: it hands it back.
  pomodoroResumeBtn.classList.toggle("hidden", !(pomodoro && reviewMain));

  const isTaskSourced = session.source === "task";
  const isReviewSourced = session.source === "review";
  const isEventSourced = (session.source === "calendar-event" || isTaskSourced) && !isReviewSourced && !reviewMain;
  eventSourceRowEl.classList.toggle("hidden", !isEventSourced);
  eventSourceIconEl.textContent = isTaskSourced ? "🔁" : "📅";
  eventSourceTitleEl.textContent = isEventSourced
    ? session.eventTitle || (isTaskSourced ? "Task" : "Calendar event")
    : "";

  reviewInfoEl.classList.toggle("hidden", !(isReviewSourced || reviewMain));
  if (reviewMain) {
    // The review rides on this session's own task, so the task line, allowed
    // sites and violations above and below are already the review's.
    const review = session.reviewInProgress;
    reviewInfoTaskEl.textContent = session.eventTitle || "—";
    reviewInfoNameLabelEl.textContent = review.isFirstAttempt ? "Timing" : "Review";
    reviewInfoNameEl.textContent = review.problemName || "—";
    const hasSubject = !!review.subjectName;
    reviewInfoSubjectLineEl.classList.toggle("hidden", !hasSubject);
    reviewInfoSubjectEl.textContent = review.subjectName || "";
  } else if (isReviewSourced) {
    reviewInfoTaskEl.textContent = session.eventTitle || "—";
    // Timing the first go at a new problem: nothing to "review" yet.
    reviewInfoNameLabelEl.textContent = session.isFirstAttempt ? "Timing" : "Review";
    reviewInfoNameEl.textContent = session.isFirstAttempt ? "First attempt" : session.reviewProblemName || "—";
    const hasSubject = !!session.reviewSubjectName;
    reviewInfoSubjectLineEl.classList.toggle("hidden", !hasSubject);
    reviewInfoSubjectEl.textContent = session.reviewSubjectName || "";
  }

  browserOnlyRowEl.classList.toggle("hidden", session.source !== "browser-only");

  // A review driving its own session (source === "review" -- see
  // carmen-desktop's review_tab.py starting it with
  // duration_minutes=tasks_store.BURNOUT_MINUTES, since a review has no
  // fixed length either) has exactly the same "artificial multi-hour
  // ceiling, not a real deadline" shape as an actual burnout session, and
  // must count up for the same reason -- counting DOWN from ~8 hours reads
  // as a real, very long timer instead of what it actually is.
  const hasNoRealDeadline = session.isBurnout || session.source === "review";
  countdownLabelEl.textContent = reviewMain ? "Review time" : hasNoRealDeadline ? "Time elapsed" : "Time left";

  const activeElapsedMs = session.activeElapsedMs || 0;
  if (session.isPaused && !reviewMain) {
    stopCountdown();
    countdownEndTime = null;
    reviewClock = null;
    const pausedText = hasNoRealDeadline
      ? formatElapsed(activeElapsedMs)
      : formatElapsed(frozenMs(session.endTime));
    countdownEl.textContent = pausedText;
    updateRuler(activeElapsedMs, hasNoRealDeadline ? 0 : frozenMs(session.endTime), !hasNoRealDeadline && !pomodoro);
    if (pomodoro) {
      pomodoroChipTimeEl.textContent = pausedText;
    }
  } else {
    const clock = reviewMain
      ? steadyReviewClock(reviewClock, (session.reviewInProgress.elapsedSeconds || 0) * 1000)
      : null;
    startCountdown(
      steadyEndTime(session.endTime), activeElapsedMs, Date.now(), hasNoRealDeadline, clock,
      session.isPaused ? frozenMs(session.endTime) : null,
    );
  }
}

function stopStatusPoll() {
  if (statusPollInterval) {
    clearInterval(statusPollInterval);
    statusPollInterval = null;
  }
}

// background.js records the domain hard lock most recently redirected
// away from or closed (see recordPendingAllowSuggestion there), refreshed
// -- not stacked -- by each new one. Offers a one-click shortcut into the
// existing "Add a site" reason-prompt flow instead of retyping the domain,
// but only for PENDING_ALLOW_WINDOW_MS after the redirect/close, and only
// while a session is actually active (the reason-prompt flow requires
// one). Re-run on every 3s status poll, so it naturally disappears once
// the window elapses even if the popup stays open the whole time.
async function checkAllowSuggestion(session) {
  if (!session?.isActive) {
    allowSuggestionBannerEl.classList.add("hidden");
    return;
  }
  const data = await browser.storage.local.get(PENDING_ALLOW_KEY);
  const pending = data[PENDING_ALLOW_KEY];
  if (!pending || Date.now() - pending.redirectedAt > PENDING_ALLOW_WINDOW_MS) {
    allowSuggestionBannerEl.classList.add("hidden");
    return;
  }
  const alreadyAllowed = (session.domainWhitelist || []).some(
    (d) => (d || "").trim().toLowerCase() === pending.domain
  );
  if (alreadyAllowed) {
    allowSuggestionBannerEl.classList.add("hidden");
    return;
  }
  allowSuggestionTextEl.textContent = `Allow ${pending.domain}?`;
  allowSuggestionBannerEl.dataset.domain = pending.domain;
  allowSuggestionBannerEl.classList.remove("hidden");
}

allowSuggestionYesBtn.addEventListener("click", () => {
  const domain = allowSuggestionBannerEl.dataset.domain;
  allowSuggestionBannerEl.classList.add("hidden");
  if (!domain) return;
  // Reuses the existing "Add a site" flow (input + required reason,
  // logged as a normal mid-session addition) instead of duplicating it --
  // just prefills the domain and triggers it the same way clicking "Add"
  // would.
  addSiteInput.value = domain;
  addSiteBtn.click();
});

allowSuggestionDismissBtn.addEventListener("click", async () => {
  allowSuggestionBannerEl.classList.add("hidden");
  await browser.storage.local.remove(PENDING_ALLOW_KEY);
});

// While a session is active the review chip sits directly under the
// pomodoro chip (compact, same expandable look); with no session running it
// has no pomodoro to hang off of and stays at the top of the popup.
function placeReviewProgressBanner(underPomodoro, headsPaused) {
  if (underPomodoro) {
    if (reviewProgressBannerEl.previousElementSibling !== pomodoroInfoEl) {
      pomodoroInfoEl.insertAdjacentElement("afterend", reviewProgressBannerEl);
    }
  } else if (reviewProgressBannerEl.parentElement.id !== "app") {
    document.querySelector("#app > .header").insertAdjacentElement("afterend", reviewProgressBannerEl);
  }
  reviewProgressBannerEl.classList.toggle("review-chip-compact", underPomodoro);
  // Everything paused sits together: the waiting ones follow this chip wherever it goes, and when the
  // chip is paused too, the one "All paused" heading goes above it.
  if (reviewProgressBannerEl.nextElementSibling !== waitingSessionsEl) {
    reviewProgressBannerEl.insertAdjacentElement("afterend", waitingSessionsEl);
  }
  const title = document.getElementById("waiting-title");
  if (headsPaused) {
    reviewProgressBannerEl.insertAdjacentElement("beforebegin", title);
  } else {
    waitingSessionsEl.insertAdjacentElement("afterbegin", title);
  }
  title.classList.toggle("hidden", waitingSessionsEl.classList.contains("hidden"));
}

// The chip's own elapsed time ticks locally between polls (same steady clock
// as the big time), so it doesn't sit still and then jump every 3 seconds.
let reviewChipClock = null;
let reviewChipInterval = null;

function stopReviewChipTicker() {
  if (reviewChipInterval) {
    clearInterval(reviewChipInterval);
    reviewChipInterval = null;
  }
  reviewChipClock = null;
}

function renderReviewProgressBanner(session) {
  const review = session?.reviewInProgress;
  placeReviewProgressBanner(!!session?.isActive, !!review?.isPaused && !reviewTakesOver(session));
  reviewProgressBannerEl.classList.toggle("hidden", !review || reviewTakesOver(session));
  if (!review) {
    stopReviewChipTicker();
    return;
  }

  reviewProgressTitleEl.textContent = review.isFirstAttempt ? "First attempt" : `Review: ${review.problemName}`;
  if (review.isPaused || reviewTakesOver(session)) {
    stopReviewChipTicker();
    reviewProgressElapsedEl.textContent = formatElapsed((review.elapsedSeconds || 0) * 1000);
  } else {
    reviewChipClock = steadyReviewClock(reviewChipClock, (review.elapsedSeconds || 0) * 1000);
    const showChipTime = () => {
      if (reviewChipClock) {
        reviewProgressElapsedEl.textContent = formatElapsed(reviewChipClock.elapsedMs + (Date.now() - reviewChipClock.at));
      }
    };
    showChipTime();
    if (!reviewChipInterval) reviewChipInterval = setInterval(showChipTime, 1000);
  }
  reviewProgressSubjectEl.textContent = review.subjectName || "—";
  // Colors the chip after the problem's own category color (subjectColor,
  // e.g. "#4A90D9" -- same color already used for it elsewhere, like the
  // Review tab's own subject tags) via a CSS custom property, rather than
  // a fixed color -- see popup.css's .review-chip.
  // Prefers the color of the task the review's topic is linked to (taskColor,
  // from carmen-desktop's /status) so the chip reads as belonging to that
  // task; a topic with no linked task falls back to the subject color.
  reviewProgressBannerEl.style.setProperty(
    "--review-color",
    review.taskColor || review.subjectColor || "#f0d38a"
  );

  reviewProgressPausedLineEl.classList.toggle("hidden", !review.isPaused);
  if (review.isPaused) {
    reviewProgressPausedLineEl.textContent = review.autoPaused ? "Paused (on pomodoro break)" : "Paused";
  }
  // A first attempt has no review_store row, but the desktop now pauses and resumes it on
  // request (POST /review/pause|resume), so it gets the same button as any review.
  reviewProgressPauseBtn.textContent = review.isPaused ? "Resume" : "Pause";
}

// Paused sessions waiting behind the running one (carmen-desktop's
// parkedSessions). Read-only: they enforce nothing and only the desktop can
// bring one back, so this just shows what is waiting.
function pausedWorkedMs(startTime, log) {
  if (!startTime) return 0;
  let total = 0;
  let runStart = Date.parse(startTime);
  for (const entry of log || []) {
    const at = Date.parse(entry.timestamp);
    if (entry.kind === "pause" && runStart !== null) {
      total += at - runStart;
      runStart = null;
    } else if (entry.kind === "resume" && runStart === null) {
      runStart = at;
    }
  }
  return runStart === null ? total : total + (Date.now() - runStart);
}

function waitingSessionLabel(parked) {
  if (parked.reviewProblemName) {
    const firstAttempt =
      typeof parked.isFirstAttempt === "boolean" ? parked.isFirstAttempt : parked.reviewProblemName === "First attempt";
    return firstAttempt ? "First attempt" : `Review: ${parked.reviewProblemName}`;
  }
  return parked.eventTitle || "Focus session";
}

function waitingSessionDetail(parked) {
  const stopwatch = parked.isBurnout || parked.reviewProblemName;
  let text = stopwatch
    ? `${formatElapsed(pausedWorkedMs(parked.startTime, parked.violationLog))} elapsed`
    : `${formatElapsed((parked.secondsRemaining || 0) * 1000)} left`;
  if (parked.pomodoro) {
    text += ` \u00b7 ${parked.isBreak ? "break" : "focus"} ${parked.pomodoro.currentCycle}/${parked.pomodoro.totalCycles}`;
  }
  return text;
}

function renderWaitingSessions(session) {
  const waiting = Array.isArray(session?.parkedSessions) ? session.parkedSessions : [];
  waitingSessionsEl.classList.toggle("hidden", waiting.length === 0);
  waitingListEl.innerHTML = "";
  for (const parked of waiting) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "waiting-name";
    name.textContent = waitingSessionLabel(parked);
    const detail = document.createElement("span");
    detail.className = "waiting-detail";
    detail.textContent = waitingSessionDetail(parked);
    item.appendChild(name);
    item.appendChild(detail);
    waitingListEl.appendChild(item);
  }
}

async function refreshStatus() {
  const response = await sendMessageSafe({ type: "getStatus" });
  const session = response?.session;
  checkAllowSuggestion(session);
  // Shown independent of whichever view (setup/active) is picked below --
  // a review can be running (and keep running) whether or not any other
  // session is active, so it must never be hidden just because the main
  // session view happens to be the setup screen right now.
  renderWaitingSessions(session);
  renderReviewProgressBanner(session);
  // Polling must stay armed for reviewInProgress alone too -- otherwise a
  // review started with no other session active never gets a second
  // refreshStatus() call at all (the interval below only used to arm on
  // isActive), leaving its elapsed time frozen until the popup is
  // reopened.
  if (session?.isActive || session?.reviewInProgress) {
    // Arms polling here rather than unconditionally at the bottom of this
    // file -- refreshStatus() is async, so a plain "refreshStatus();
    // setInterval(refreshStatus, 3000)" pair races: the interval gets
    // created before this first call resolves, and if nothing is active
    // yet (the common case when the popup just opened), the else-branch
    // below calls stopStatusPoll() and kills that interval for good --
    // nothing else ever called setInterval again, so starting a session
    // from that same popup instance would leave violation count, pause
    // state, the connection badge, and the "Allow site?" banner frozen at
    // whatever they were the moment the session started. Arming it here
    // instead means any refreshStatus() call that finds something running
    // guarantees polling is running, regardless of what order things
    // happened in.
    if (!statusPollInterval) {
      statusPollInterval = setInterval(refreshStatus, 3000);
    }
  } else {
    stopStatusPoll();
  }
  if (session?.isActive) {
    renderActiveSession(session);
  } else {
    stopCountdown();
    showSetupView();
  }
}

refreshStatus();
