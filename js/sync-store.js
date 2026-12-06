(function (App) {
  "use strict";

  const LOCAL_PREFIX = "eat_local_sync_v1:";
  const CHANNEL_NAME = "eat_local_sync_v1";

  function ConflictError(message, current) {
    const err = new Error(message || "This step was already updated by another phone.");
    err.name = "ConflictError";
    err.isConflict = true;
    err.current = current || null;
    return err;
  }

  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  function newSessionId(mode) {
    const prefix = mode === "531" ? "s531_" : "sess_";
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}${Date.now().toString(36)}_${rand}`;
  }

  function detectDriver() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("driver") === "local") return "local";
    if (App.FirebaseConfig && App.FirebaseConfig.projectId) return "firestore";
    return "local";
  }

  function createSyncStore() {
    const listeners = new Set();
    let currentHouseholdKey = null;
    let currentRequestedSessionId = null;
    let currentDriver = detectDriver();

    let stateSnapshot = {
      status: "unconfigured", // unconfigured | connecting | connected | error
      driver: currentDriver,
      householdKey: null,
      activeSession: null,
      error: null,
    };

    // Firestore runtime state
    let fbApp = null;
    let fbDb = null;
    let unsubBoard = null;
    let unsubSession = null;
    let watchedSessionId = null;

    // Local runtime state
    let bc = null;
    let storageListener = null;

    function emit() {
      const snap = Object.assign({}, stateSnapshot);
      listeners.forEach((fn) => {
        try {
          fn(snap);
        } catch (err) {
          console.error("SyncStore listener error:", err);
        }
      });
    }

    function teardownSubscriptions() {
      if (unsubBoard) {
        unsubBoard();
        unsubBoard = null;
      }
      if (unsubSession) {
        unsubSession();
        unsubSession = null;
      }
      watchedSessionId = null;
      if (bc) {
        bc.close();
        bc = null;
      }
      if (storageListener) {
        window.removeEventListener("storage", storageListener);
        storageListener = null;
      }
    }

    // -----------------------------
    // LOCAL BROADCAST DRIVER (QA / Offline)
    // -----------------------------
    function localStorageKey(houseKey) {
      return `${LOCAL_PREFIX}${houseKey}`;
    }

    function readLocalStore(houseKey) {
      try {
        const raw = window.localStorage.getItem(localStorageKey(houseKey));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            return {
              board: parsed.board || { activeSessionId: null, updatedAt: 0, updatedBy: null },
              sessions: parsed.sessions || {},
              participants: parsed.participants || {},
            };
          }
        }
      } catch (e) {
        // Ignore parse failure
      }
      return {
        board: { activeSessionId: null, updatedAt: 0, updatedBy: null },
        sessions: {},
        participants: {},
      };
    }

    function writeLocalStore(houseKey, store) {
      window.localStorage.setItem(localStorageKey(houseKey), JSON.stringify(store));
      if (bc) {
        try {
          bc.postMessage({ type: "sync", householdKey: houseKey, at: Date.now() });
        } catch (e) {
          // Ignore closed channel
        }
      }
    }

    function refreshFromLocal() {
      if (!currentHouseholdKey) return;
      const store = readLocalStore(currentHouseholdKey);
      const targetId = store.board.activeSessionId || currentRequestedSessionId || null;
      const activeSession = targetId && store.sessions[targetId] ? clone(store.sessions[targetId]) : null;
      stateSnapshot = {
        status: "connected",
        driver: "local",
        householdKey: currentHouseholdKey,
        activeSession,
        error: null,
      };
      emit();
    }

    function startLocalDriver(houseKey) {
      stateSnapshot = {
        status: "connecting",
        driver: "local",
        householdKey: houseKey,
        activeSession: null,
        error: null,
      };
      emit();

      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel(CHANNEL_NAME);
        bc.onmessage = (ev) => {
          if (ev.data && ev.data.householdKey === currentHouseholdKey) {
            refreshFromLocal();
          }
        };
      }
      storageListener = (ev) => {
        if (ev.key === localStorageKey(currentHouseholdKey)) {
          refreshFromLocal();
        }
      };
      window.addEventListener("storage", storageListener);
      refreshFromLocal();
    }

    // -----------------------------
    // FIRESTORE DRIVER
    // -----------------------------
    function ensureFirebaseDb() {
      const api = App.FirebaseApi;
      const cfg = App.FirebaseConfig;
      if (!api || !cfg || !cfg.projectId) return null;
      if (!fbApp) {
        fbApp = api.initializeApp(cfg);
        fbDb = api.getFirestore(fbApp);
      }
      return { api, db: fbDb };
    }

    function watchFirestoreSession(api, db, houseKey, sessionId) {
      if (watchedSessionId === sessionId) return;
      if (unsubSession) {
        unsubSession();
        unsubSession = null;
      }
      watchedSessionId = sessionId;
      if (!sessionId) {
        stateSnapshot = Object.assign({}, stateSnapshot, {
          status: "connected",
          activeSession: null,
          error: null,
        });
        emit();
        return;
      }

      const sessRef = api.doc(db, "households", houseKey, "sessions", sessionId);
      unsubSession = api.onSnapshot(
        sessRef,
        (snap) => {
          stateSnapshot = Object.assign({}, stateSnapshot, {
            status: "connected",
            activeSession: snap.exists() ? snap.data() : null,
            error: null,
          });
          emit();
        },
        (err) => {
          stateSnapshot = Object.assign({}, stateSnapshot, {
            status: "error",
            error: err && err.message ? err.message : "Could not read live session.",
          });
          emit();
        }
      );
    }

    function startFirestoreDriver(houseKey) {
      const fb = ensureFirebaseDb();
      if (!fb) {
        stateSnapshot = {
          status: "connecting",
          driver: "firestore",
          householdKey: houseKey,
          activeSession: null,
          error: null,
        };
        emit();
        return;
      }

      const { api, db } = fb;
      stateSnapshot = {
        status: "connecting",
        driver: "firestore",
        householdKey: houseKey,
        activeSession: null,
        error: null,
      };
      emit();

      const boardRef = api.doc(db, "households", houseKey, "meta", "board");
      unsubBoard = api.onSnapshot(
        boardRef,
        (boardSnap) => {
          const boardData = boardSnap.exists() ? boardSnap.data() : null;
          const boardSessionId = boardData && boardData.activeSessionId ? boardData.activeSessionId : null;
          if (boardSessionId && currentRequestedSessionId && boardSessionId !== currentRequestedSessionId) {
            currentRequestedSessionId = null;
          }
          const targetId = boardSessionId || currentRequestedSessionId || null;
          watchFirestoreSession(api, db, houseKey, targetId);
        },
        (err) => {
          stateSnapshot = Object.assign({}, stateSnapshot, {
            status: "error",
            error: err && err.message ? err.message : "Could not connect to Firestore board.",
          });
          emit();
        }
      );
    }

    // -----------------------------
    // PUBLIC API
    // -----------------------------
    function connect(householdKey, requestedSessionId) {
      teardownSubscriptions();
      currentHouseholdKey = householdKey || null;
      currentRequestedSessionId = requestedSessionId || null;
      currentDriver = detectDriver();

      if (!currentHouseholdKey) {
        stateSnapshot = {
          status: "unconfigured",
          driver: currentDriver,
          householdKey: null,
          activeSession: null,
          error: null,
        };
        emit();
        return;
      }

      if (currentDriver === "local") {
        startLocalDriver(currentHouseholdKey);
      } else {
        startFirestoreDriver(currentHouseholdKey);
      }
    }

    function onFirebaseReady() {
      if (currentHouseholdKey && detectDriver() === "firestore" && !unsubBoard) {
        connect(currentHouseholdKey, currentRequestedSessionId);
      }
    }

    window.addEventListener("eat:firebase-ready", onFirebaseReady);

    async function createSession(sessionDoc) {
      if (!currentHouseholdKey) {
        throw new Error("Connect a household before starting a live session.");
      }
      currentRequestedSessionId = null;

      if (currentDriver === "local") {
        const store = readLocalStore(currentHouseholdKey);
        const now = Date.now();
        const docData = clone(sessionDoc);
        docData.createdAt = now;
        docData.updatedAt = now;
        store.sessions[docData.id] = docData;
        store.board = {
          activeSessionId: docData.id,
          updatedAt: now,
          updatedBy: clone(docData.createdBy),
        };
        writeLocalStore(currentHouseholdKey, store);
        refreshFromLocal();
        return docData;
      }

      const fb = ensureFirebaseDb();
      if (!fb) throw new Error("Firebase is still loading. Try again in a moment.");
      const { api, db } = fb;
      const houseKey = currentHouseholdKey;
      const sessRef = api.doc(db, "households", houseKey, "sessions", sessionDoc.id);
      const boardRef = api.doc(db, "households", houseKey, "meta", "board");

      await api.runTransaction(db, async (tx) => {
        const nowTs = api.serverTimestamp();
        const payloadToWrite = Object.assign({}, sessionDoc, {
          createdAt: nowTs,
          updatedAt: nowTs,
        });
        tx.set(sessRef, payloadToWrite);
        tx.set(boardRef, {
          activeSessionId: sessionDoc.id,
          updatedAt: nowTs,
          updatedBy: sessionDoc.createdBy,
        });
      });

      return sessionDoc;
    }

    async function transactSession(sessionId, updaterFn) {
      if (!currentHouseholdKey) {
        throw new Error("No household connected.");
      }

      if (currentDriver === "local") {
        const store = readLocalStore(currentHouseholdKey);
        const current = store.sessions[sessionId];
        if (!current) {
          throw ConflictError("This session no longer exists.", null);
        }
        const next = updaterFn(clone(current));
        next.updatedAt = Date.now();
        store.sessions[sessionId] = next;
        writeLocalStore(currentHouseholdKey, store);
        refreshFromLocal();
        return next;
      }

      const fb = ensureFirebaseDb();
      if (!fb) throw new Error("Firebase is still loading. Try again in a moment.");
      const { api, db } = fb;
      const sessRef = api.doc(db, "households", currentHouseholdKey, "sessions", sessionId);

      let resultData = null;
      await api.runTransaction(db, async (tx) => {
        const snap = await tx.get(sessRef);
        if (!snap.exists()) {
          throw ConflictError("This session no longer exists.", null);
        }
        const current = snap.data();
        const next = updaterFn(current);
        next.createdAt = current.createdAt;
        next.updatedAt = api.serverTimestamp();
        tx.set(sessRef, next);
        resultData = next;
      });
      return resultData;
    }

    async function cancelSession(sessionId, actor) {
      if (!currentHouseholdKey) return;

      if (currentDriver === "local") {
        const store = readLocalStore(currentHouseholdKey);
        const current = store.sessions[sessionId];
        if (current && current.status === "active") {
          current.status = "cancelled";
          current.version = (current.version || 1) + 1;
          current.updatedAt = Date.now();
          if (current.payload) {
            current.payload.cancelledBy = actor;
          }
        }
        if (store.board && store.board.activeSessionId === sessionId) {
          store.board = {
            activeSessionId: null,
            updatedAt: Date.now(),
            updatedBy: actor,
          };
        }
        writeLocalStore(currentHouseholdKey, store);
        currentRequestedSessionId = null;
        refreshFromLocal();
        return;
      }

      const fb = ensureFirebaseDb();
      if (!fb) throw new Error("Firebase is still loading. Try again in a moment.");
      const { api, db } = fb;
      const houseKey = currentHouseholdKey;
      const sessRef = api.doc(db, "households", houseKey, "sessions", sessionId);
      const boardRef = api.doc(db, "households", houseKey, "meta", "board");

      await api.runTransaction(db, async (tx) => {
        const [sessSnap, boardSnap] = await Promise.all([tx.get(sessRef), tx.get(boardRef)]);
        const nowTs = api.serverTimestamp();
        if (sessSnap.exists()) {
          const cur = sessSnap.data();
          if (cur.status === "active") {
            const nextPayload = Object.assign({}, cur.payload || {}, { cancelledBy: actor });
            tx.set(
              sessRef,
              Object.assign({}, cur, {
                status: "cancelled",
                version: (cur.version || 1) + 1,
                updatedAt: nowTs,
                payload: nextPayload,
              })
            );
          }
        }
        if (boardSnap.exists() && boardSnap.data().activeSessionId === sessionId) {
          tx.set(boardRef, {
            activeSessionId: null,
            updatedAt: nowTs,
            updatedBy: actor,
          });
        }
      });
      currentRequestedSessionId = null;
    }

    async function upsertParticipant(sessionId, deviceId, data) {
      if (!currentHouseholdKey || !sessionId || !deviceId) return;
      if (currentDriver === "local") {
        const store = readLocalStore(currentHouseholdKey);
        const key = `${sessionId}:${deviceId}`;
        const prev = store.participants[key] || {};
        store.participants[key] = Object.assign({}, prev, clone(data), {
          joinedAt: prev.joinedAt || Date.now(),
          updatedAt: Date.now(),
        });
        writeLocalStore(currentHouseholdKey, store);
        return;
      }
      const fb = ensureFirebaseDb();
      if (!fb) return;
      const { api, db } = fb;
      const pRef = api.doc(
        db,
        "households",
        currentHouseholdKey,
        "sessions",
        sessionId,
        "participants",
        deviceId
      );
      await api.setDoc(
        pRef,
        Object.assign({}, data, { updatedAt: api.serverTimestamp() }),
        { merge: true }
      );
    }

    function subscribeParticipants(sessionId, cb) {
      if (!currentHouseholdKey || !sessionId) return function () {};
      if (currentDriver === "local") {
        const emitLocal = () => {
          const store = readLocalStore(currentHouseholdKey);
          const prefix = `${sessionId}:`;
          const list = Object.keys(store.participants)
            .filter((k) => k.startsWith(prefix))
            .map((k) => Object.assign({ deviceId: k.slice(prefix.length) }, store.participants[k]));
          cb(list);
        };
        emitLocal();
        const ch = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CHANNEL_NAME) : null;
        if (ch) {
          ch.onmessage = () => emitLocal();
        }
        return function () {
          if (ch) ch.close();
        };
      }
      const fb = ensureFirebaseDb();
      if (!fb) return function () {};
      const { api, db } = fb;
      const colRef = api.collection(db, "households", currentHouseholdKey, "sessions", sessionId, "participants");
      return api.onSnapshot(colRef, (snap) => {
        const list = [];
        snap.forEach((docSnap) => {
          list.push(Object.assign({ deviceId: docSnap.id }, docSnap.data()));
        });
        cb(list);
      });
    }

    function subscribe(fn) {
      listeners.add(fn);
      fn(Object.assign({}, stateSnapshot));
      return function () {
        listeners.delete(fn);
      };
    }

    function getState() {
      return Object.assign({}, stateSnapshot);
    }

    return {
      ConflictError,
      newSessionId,
      detectDriver,
      connect,
      subscribe,
      getState,
      createSession,
      transactSession,
      cancelSession,
      upsertParticipant,
      subscribeParticipants,
    };
  }

  App.SyncStore = createSyncStore();
  App.ConflictError = ConflictError;
})((window.EatApp = window.EatApp || {}));
