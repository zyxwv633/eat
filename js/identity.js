(function (App) {
  "use strict";

  const STORAGE_KEY = "eat_identity_v1";
  const TAB_STORAGE_KEY = "eat_identity_tab_v1";
  const HOUSEHOLD_KEY_RE = /^[a-zA-Z0-9_-]{12,64}$/;

  const WORDS_A = [
    "saffron",
    "terracotta",
    "bistro",
    "basil",
    "olive",
    "ginger",
    "citrus",
    "cardamom",
    "truffle",
    "linen",
    "velvet",
    "copper",
  ];

  const WORDS_B = [
    "table",
    "patio",
    "kitchen",
    "pantry",
    "supper",
    "harvest",
    "hearth",
    "cellar",
    "market",
    "banquet",
    "corner",
    "garden",
  ];

  function generateUuid() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, "");
    }
    const bytes = new Uint8Array(16);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function randomHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, len);
  }

  function generateHouseholdKey() {
    const idxBytes = new Uint8Array(2);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(idxBytes);
    } else {
      idxBytes[0] = Math.floor(Math.random() * 256);
      idxBytes[1] = Math.floor(Math.random() * 256);
    }
    const w1 = WORDS_A[idxBytes[0] % WORDS_A.length];
    const w2 = WORDS_B[idxBytes[1] % WORDS_B.length];
    return `${w1}-${w2}-${randomHex(10)}`;
  }

  function sanitizeDeviceId(raw) {
    const clean = String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (clean.length >= 8 && clean.length <= 64) return clean;
    return "";
  }

  function sanitizeDisplayName(raw) {
    return String(raw || "").trim().replace(/\s+/g, " ").slice(0, 40);
  }

  function normalizeHouseholdKey(raw) {
    let candidate = String(raw || "").trim();
    if (!candidate) return null;
    if (candidate.includes("house=") || /^https?:\/\//i.test(candidate)) {
      try {
        const parsed = new URL(candidate, window.location.origin);
        candidate = (parsed.searchParams.get("house") || "").trim();
      } catch (e) {
        const m = candidate.match(/[?&]house=([^&#]+)/);
        candidate = m ? decodeURIComponent(m[1]).trim() : candidate;
      }
    }
    return HOUSEHOLD_KEY_RE.test(candidate) ? candidate : null;
  }

  function readJson(storage, key) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeJson(storage, key, val) {
    try {
      storage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  // Per-tab override lets automated multi-tab testing simulate multiple phones in one browser
  function getTabOverrides() {
    const params = new URLSearchParams(window.location.search);
    const savedTab = readJson(window.sessionStorage, TAB_STORAGE_KEY) || {};
    const devParam = sanitizeDeviceId(params.get("dev"));
    const asParam = sanitizeDisplayName(params.get("as"));

    if (devParam || asParam) {
      const next = Object.assign({}, savedTab);
      if (devParam) next.deviceId = devParam;
      if (asParam) next.displayName = asParam;
      next.isTabIsolated = true;
      writeJson(window.sessionStorage, TAB_STORAGE_KEY, next);
      return next;
    }
    return savedTab;
  }

  function loadIdentity() {
    const tab = getTabOverrides();
    let stored = readJson(window.localStorage, STORAGE_KEY);
    if (!stored || typeof stored !== "object") stored = {};

    let deviceId = sanitizeDeviceId(tab.deviceId) || sanitizeDeviceId(stored.deviceId);
    if (!deviceId) {
      deviceId = "dev_" + generateUuid().slice(0, 24);
      stored.deviceId = deviceId;
      writeJson(window.localStorage, STORAGE_KEY, stored);
    }

    const displayName =
      tab.isTabIsolated && tab.displayName !== undefined
        ? sanitizeDisplayName(tab.displayName)
        : sanitizeDisplayName(stored.displayName);

    const householdKey =
      tab.isTabIsolated && tab.householdKey !== undefined
        ? normalizeHouseholdKey(tab.householdKey)
        : normalizeHouseholdKey(stored.householdKey);

    return {
      deviceId,
      displayName,
      householdKey,
      isTabIsolated: Boolean(tab.isTabIsolated),
    };
  }

  let identity = loadIdentity();

  function persistIdentity() {
    if (identity.isTabIsolated) {
      writeJson(window.sessionStorage, TAB_STORAGE_KEY, {
        isTabIsolated: true,
        deviceId: identity.deviceId,
        displayName: identity.displayName,
        householdKey: identity.householdKey,
      });
      return;
    }
    writeJson(window.localStorage, STORAGE_KEY, {
      deviceId: identity.deviceId,
      displayName: identity.displayName,
      householdKey: identity.householdKey,
    });
  }

  function getIdentity() {
    return Object.assign({}, identity);
  }

  function getActor() {
    return {
      deviceId: identity.deviceId,
      name: identity.displayName || "Guest",
    };
  }

  function setDisplayName(name) {
    identity.displayName = sanitizeDisplayName(name);
    persistIdentity();
    return getIdentity();
  }

  function setHouseholdKey(rawKey) {
    const clean = rawKey === null ? null : normalizeHouseholdKey(rawKey);
    if (rawKey !== null && !clean) {
      throw new Error("Household code must be 12-64 letters, numbers, dashes, or underscores.");
    }
    identity.householdKey = clean;
    persistIdentity();
    return getIdentity();
  }

  function createHousehold() {
    const key = generateHouseholdKey();
    setHouseholdKey(key);
    return key;
  }

  function disconnectHousehold() {
    setHouseholdKey(null);
  }

  function consumeUrlInvite() {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    const rawHouse = params.get("house");
    const rawSession = params.get("session");
    const hash = (window.location.hash || "").toLowerCase();

    let joinedHouse = null;
    if (rawHouse) {
      const normalized = normalizeHouseholdKey(rawHouse);
      if (normalized) {
        setHouseholdKey(normalized);
        joinedHouse = normalized;
      }
      params.delete("house");
    }

    let requestedSessionId = null;
    if (rawSession) {
      const cleanSession = String(rawSession).trim();
      if (/^[a-zA-Z0-9_-]{8,80}$/.test(cleanSession)) {
        requestedSessionId = cleanSession;
      }
      params.delete("session");
    }

    if (rawHouse || rawSession) {
      const qs = params.toString();
      const cleaned = `${url.pathname}${qs ? "?" + qs : ""}${url.hash || ""}`;
      try {
        window.history.replaceState(null, "", cleaned);
      } catch (e) {
        // Ignore history restrictions
      }
    }

    return {
      joinedHouse,
      requestedSessionId,
      shouldOpenDecide: Boolean(joinedHouse || requestedSessionId || hash === "#decide"),
    };
  }

  function buildInviteUrl(sessionId) {
    if (!identity.householdKey) return "";
    const url = new URL(window.location.href);
    const nextParams = new URLSearchParams();
    if (url.searchParams.get("driver") === "local") {
      nextParams.set("driver", "local");
    }
    nextParams.set("house", identity.householdKey);
    if (sessionId && /^[a-zA-Z0-9_-]{8,80}$/.test(sessionId)) {
      nextParams.set("session", sessionId);
    }
    return `${url.origin}${url.pathname}?${nextParams.toString()}#decide`;
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {
        // Fallback below
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  async function shareOrCopy(opts) {
    const title = (opts && opts.title) || "Where to Eat";
    const text = (opts && opts.text) || "";
    const url = (opts && opts.url) || window.location.href;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        return { method: "share" };
      } catch (err) {
        if (err && err.name === "AbortError") {
          return { method: "cancelled" };
        }
      }
    }
    const ok = await copyText(text ? `${text}\n${url}` : url);
    return { method: ok ? "copy" : "failed" };
  }

  App.Identity = {
    HOUSEHOLD_KEY_RE,
    getIdentity,
    getActor,
    setDisplayName,
    setHouseholdKey,
    createHousehold,
    disconnectHousehold,
    normalizeHouseholdKey,
    generateHouseholdKey,
    consumeUrlInvite,
    buildInviteUrl,
    shareOrCopy,
    copyText,
  };
})((window.EatApp = window.EatApp || {}));
