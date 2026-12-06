(function (App) {
  "use strict";

  const deciderState = {
    bias: "balanced", // balanced | favorites | rediscover | tonight
    spinning: false,
    winnerId: null,

    // 5-3-1 Showdown state
    s531: {
      step: 1, // 1=pick5, 2=keep3, 3=pick1, 4=done
      picked5: [],
      kept3: [],
      winnerId: null,
    },

    // Head-to-Head Bracket state
    bracket: {
      size: 8,
      rounds: [], // array of rounds, each round is array of { aId, bId, winnerId }
      currentRoundIdx: 0,
      currentMatchIdx: 0,
      history: [],
      championId: null,
    },

    // Live multi-phone session state
    live: {
      status: "unconfigured", // unconfigured | connecting | connected | error
      driver: "local",
      error: null,
      activeSession: null,
      draft531: {
        picked5: [],
        kept3: [],
        selectedWinnerId: null,
        overrideTurn: false,
        submitting: false,
        showTrail: false,
        startingNew: false,
      },
    },
  };

  function getPool(allRestaurants, filters, meta, vetoedIds) {
    const homeFilters = Object.assign({}, filters, { context: "all" });
    const filtered = App.Filters.applyFilters(allRestaurants, homeFilters, meta);
    return filtered.filter(
      (r) => !r.permanentlyClosed && (r.contexts || []).includes("Home") && !vetoedIds.has(r.id)
    );
  }

  function computeWeight(r, bias, meta) {
    if (bias === "favorites") {
      const base = 1 + (r.visitsLast2Yrs || 0) * 0.4 + (r.rating ? r.rating * 1.5 : 0);
      return r.status === "Active Regular" ? base * 1.4 : base;
    }
    if (bias === "rediscover") {
      if (r.list === "want_to_try") return r.tried ? 1 : 6;
      const mo = App.Filters.getRecencyInfo(r, meta).monthsAgo || 0;
      return 1 + Math.min(10, mo * 0.6) + (r.allTimeVisits || 0) * 0.1;
    }
    if (bias === "tonight") {
      const weekend = App.Filters.isWeekendToday();
      if (r.dowStats) {
        const pct = weekend ? r.dowStats.weekendPct : r.dowStats.weekdayPct;
        return Math.max(1, pct / 12);
      }
      if (weekend) return r.dayPattern === "Weekend Staple" ? 6 : 2;
      return r.dayPattern === "Weeknight Favorite" ? 6 : 2.5;
    }
    return 1;
  }

  function weightedPick(pool, bias, meta, excludeId) {
    const candidates = pool.length > 1 && excludeId ? pool.filter((r) => r.id !== excludeId) : pool;
    if (!candidates.length) return null;
    const weights = candidates.map((r) => computeWeight(r, bias, meta));
    const total = weights.reduce((acc, w) => acc + w, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < candidates.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // 5-3-1 helpers
  function reset531() {
    deciderState.s531 = { step: 1, picked5: [], kept3: [], winnerId: null };
  }

  function get531Targets(poolLen) {
    if (poolLen >= 5) return { pickCount: 5, keepCount: 3 };
    if (poolLen === 4) return { pickCount: 4, keepCount: 2 };
    if (poolLen === 3) return { pickCount: 3, keepCount: 2 };
    return { pickCount: poolLen, keepCount: 1 };
  }

  function dealRandom531(pool) {
    const { pickCount } = get531Targets(pool.length);
    const chosen = shuffleArray(pool).slice(0, pickCount).map((r) => r.id);
    deciderState.s531.picked5 = chosen;
    deciderState.s531.kept3 = [];
    deciderState.s531.winnerId = null;
    deciderState.s531.step = chosen.length >= 2 ? 2 : 4;
    if (chosen.length === 1) deciderState.s531.winnerId = chosen[0];
  }

  function togglePick531(id, poolLen) {
    const s = deciderState.s531;
    const { pickCount, keepCount } = get531Targets(poolLen);
    if (s.step === 1) {
      const idx = s.picked5.indexOf(id);
      if (idx >= 0) s.picked5.splice(idx, 1);
      else if (s.picked5.length < pickCount) s.picked5.push(id);
    } else if (s.step === 2) {
      const idx = s.kept3.indexOf(id);
      if (idx >= 0) s.kept3.splice(idx, 1);
      else if (s.kept3.length < keepCount) s.kept3.push(id);
    } else if (s.step === 3) {
      s.winnerId = id;
      s.step = 4;
    }
  }

  function advance531Step(poolLen) {
    const s = deciderState.s531;
    const { pickCount, keepCount } = get531Targets(poolLen);
    if (s.step === 1 && s.picked5.length === pickCount) {
      s.step = 2;
    } else if (s.step === 2 && s.kept3.length === keepCount) {
      if (keepCount === 1) {
        s.winnerId = s.kept3[0];
        s.step = 4;
      } else {
        s.step = 3;
      }
    }
  }

  // Head-to-Head Bracket helpers
  function bestBracketSize(poolLen, preferred) {
    const choices = [16, 8, 4, 2].filter((n) => n <= poolLen);
    if (!choices.length) return 0;
    if (preferred && choices.includes(preferred)) return preferred;
    return choices.includes(8) ? 8 : choices[0];
  }

  function startBracket(pool, preferredSize) {
    const size = bestBracketSize(pool.length, preferredSize || deciderState.bracket.size);
    if (size < 2) {
      deciderState.bracket = {
        size: 0,
        rounds: [],
        currentRoundIdx: 0,
        currentMatchIdx: 0,
        history: [],
        championId: pool.length === 1 ? pool[0].id : null,
      };
      return;
    }
    const seeded = shuffleArray(pool).slice(0, size);
    const round0 = [];
    for (let i = 0; i < seeded.length; i += 2) {
      round0.push({ aId: seeded[i].id, bId: seeded[i + 1].id, winnerId: null });
    }
    deciderState.bracket = {
      size,
      rounds: [round0],
      currentRoundIdx: 0,
      currentMatchIdx: 0,
      history: [],
      championId: null,
    };
  }

  function pickBracketWinner(winnerId) {
    const b = deciderState.bracket;
    if (b.championId || !b.rounds.length) return;

    // Save snapshot for Undo
    b.history.push(
      JSON.stringify({
        rounds: b.rounds,
        currentRoundIdx: b.currentRoundIdx,
        currentMatchIdx: b.currentMatchIdx,
        championId: b.championId,
      })
    );

    const round = b.rounds[b.currentRoundIdx];
    const match = round[b.currentMatchIdx];
    match.winnerId = winnerId;

    if (b.currentMatchIdx + 1 < round.length) {
      b.currentMatchIdx += 1;
      return;
    }

    // Round finished
    if (round.length === 1) {
      b.championId = winnerId;
      return;
    }

    const nextRound = [];
    for (let i = 0; i < round.length; i += 2) {
      nextRound.push({
        aId: round[i].winnerId,
        bId: round[i + 1].winnerId,
        winnerId: null,
      });
    }
    b.rounds.push(nextRound);
    b.currentRoundIdx += 1;
    b.currentMatchIdx = 0;
  }

  function undoBracket() {
    const b = deciderState.bracket;
    if (!b.history.length) return;
    const prev = JSON.parse(b.history.pop());
    b.rounds = prev.rounds;
    b.currentRoundIdx = prev.currentRoundIdx;
    b.currentMatchIdx = prev.currentMatchIdx;
    b.championId = prev.championId;
  }

  function roundLabel(matchCount) {
    if (matchCount === 1) return "Championship Final";
    if (matchCount === 2) return "Semifinals";
    if (matchCount === 4) return "Quarterfinals";
    return "Round of " + matchCount * 2;
  }

  // Live Multi-Phone 5-3-1 helpers
  function isLive531Active(session) {
    return Boolean(session && session.mode === "531" && session.status === "active");
  }

  function isMyTurn531(session, myDeviceId) {
    return Boolean(
      isLive531Active(session) &&
        session.payload &&
        myDeviceId &&
        session.payload.lastActorDeviceId !== myDeviceId
    );
  }

  function canActOn531(session, myDeviceId, overrideTurn) {
    return Boolean(
      isLive531Active(session) &&
        (overrideTurn || (session.payload && session.payload.lastActorDeviceId !== myDeviceId))
    );
  }

  function resetLive531Draft(opts) {
    const o = opts || {};
    const cur = deciderState.live.draft531;
    deciderState.live.draft531 = {
      picked5: o.keepPicked5 ? cur.picked5.slice() : [],
      kept3: [],
      selectedWinnerId: null,
      overrideTurn: false,
      submitting: false,
      showTrail: false,
      startingNew: Boolean(o.startingNew),
    };
  }

  function toggleLiveDraftPick5(id, pickCount) {
    const d = deciderState.live.draft531;
    const max = pickCount || 5;
    const idx = d.picked5.indexOf(id);
    if (idx >= 0) d.picked5.splice(idx, 1);
    else if (d.picked5.length < max) d.picked5.push(id);
  }

  function dealLiveDraft5(pool) {
    const { pickCount } = get531Targets(pool.length);
    deciderState.live.draft531.picked5 = shuffleArray(pool)
      .slice(0, pickCount)
      .map((r) => r.id);
  }

  function toggleLiveDraftKeep3(id, keepCount) {
    const d = deciderState.live.draft531;
    const max = keepCount || 3;
    const idx = d.kept3.indexOf(id);
    if (idx >= 0) d.kept3.splice(idx, 1);
    else if (d.kept3.length < max) d.kept3.push(id);
  }

  function selectLiveWinner(id) {
    const d = deciderState.live.draft531;
    d.selectedWinnerId = d.selectedWinnerId === id ? null : id;
  }

  function cleanActorObj(actor) {
    const a = actor || {};
    return {
      deviceId: String(a.deviceId || "unknown").slice(0, 64),
      name: String(a.name || "Guest").trim().slice(0, 40) || "Guest",
    };
  }

  function build531SessionDoc(opts) {
    const actor = cleanActorObj(opts.actor);
    const picked5 = (opts.picked5 || []).slice(0, 5);
    const isSingle = picked5.length === 1;
    const pickCount = Number(opts.pickCount) || picked5.length;
    const keepCount = isSingle ? 1 : Number(opts.keepCount) || (picked5.length >= 5 ? 3 : 2);

    return {
      id: String(opts.id),
      mode: "531",
      status: "active",
      version: 1,
      createdAt: null,
      updatedAt: null,
      context: {
        meal: String(opts.meal || "all").slice(0, 32),
        serviceMode: String(opts.serviceMode || "all").slice(0, 32),
        poolCount: Number(opts.poolCount) || picked5.length,
        pickCount,
        keepCount,
      },
      createdBy: actor,
      payload: {
        step: isSingle ? "complete" : "awaiting_3",
        picked5,
        picked5By: actor,
        kept3: isSingle ? picked5.slice() : [],
        kept3By: isSingle ? actor : null,
        winnerId: isSingle ? picked5[0] : null,
        winnerBy: isSingle ? actor : null,
        lastActorDeviceId: actor.deviceId,
        lastActorName: actor.name,
        cancelledBy: null,
      },
    };
  }

  function makeConflict(message, current) {
    if (App.ConflictError) return App.ConflictError(message, current);
    const err = new Error(message);
    err.isConflict = true;
    err.current = current;
    return err;
  }

  function apply531Narrow(current, kept3, actor) {
    if (!current || current.mode !== "531") {
      throw makeConflict("This decision session is no longer available.", current);
    }
    const p = current.payload || {};
    if (current.status === "cancelled") {
      throw makeConflict("This 5–3–1 round was cancelled.", current);
    }
    if (current.status === "complete") {
      const who = p.winnerBy && p.winnerBy.name ? p.winnerBy.name : "Someone";
      throw makeConflict(`${who} already crowned tonight's winner!`, current);
    }
    if (p.step !== "awaiting_3") {
      const who = p.kept3By && p.kept3By.name ? p.kept3By.name : "Someone";
      const n = (current.context && current.context.keepCount) || 3;
      throw makeConflict(`${who} already narrowed to ${n} — now pick the winner!`, current);
    }

    const keepCount = (current.context && current.context.keepCount) || 3;
    const validSet = new Set(p.picked5 || []);
    const cleanKept = (kept3 || []).filter((id, i, arr) => validSet.has(id) && arr.indexOf(id) === i);
    if (cleanKept.length !== keepCount) {
      throw new Error(`Select ${keepCount} contenders to continue.`);
    }

    const cleanActor = cleanActorObj(actor);
    const doneNow = keepCount === 1;
    return Object.assign({}, current, {
      status: doneNow ? "complete" : "active",
      version: (current.version || 1) + 1,
      payload: Object.assign({}, p, {
        step: doneNow ? "complete" : "awaiting_1",
        kept3: cleanKept,
        kept3By: cleanActor,
        winnerId: doneNow ? cleanKept[0] : null,
        winnerBy: doneNow ? cleanActor : null,
        lastActorDeviceId: cleanActor.deviceId,
        lastActorName: cleanActor.name,
      }),
    });
  }

  function apply531Winner(current, winnerId, actor) {
    if (!current || current.mode !== "531") {
      throw makeConflict("This decision session is no longer available.", current);
    }
    const p = current.payload || {};
    if (current.status === "cancelled") {
      throw makeConflict("This 5–3–1 round was cancelled.", current);
    }
    if (current.status === "complete") {
      const who = p.winnerBy && p.winnerBy.name ? p.winnerBy.name : "Someone";
      throw makeConflict(`${who} already picked tonight's winner!`, current);
    }
    if (p.step !== "awaiting_1") {
      throw makeConflict("Step 2 hasn't finished yet.", current);
    }
    if (!(p.kept3 || []).includes(winnerId)) {
      throw new Error("Selected winner is not in the finalists.");
    }

    const cleanActor = cleanActorObj(actor);
    return Object.assign({}, current, {
      status: "complete",
      version: (current.version || 1) + 1,
      payload: Object.assign({}, p, {
        step: "complete",
        winnerId,
        winnerBy: cleanActor,
        lastActorDeviceId: cleanActor.deviceId,
        lastActorName: cleanActor.name,
      }),
    });
  }

  App.Decider = {
    deciderState,
    getPool,
    weightedPick,
    reset531,
    get531Targets,
    dealRandom531,
    togglePick531,
    advance531Step,
    bestBracketSize,
    startBracket,
    pickBracketWinner,
    undoBracket,
    roundLabel,
    isLive531Active,
    isMyTurn531,
    canActOn531,
    resetLive531Draft,
    toggleLiveDraftPick5,
    dealLiveDraft5,
    toggleLiveDraftKeep3,
    selectLiveWinner,
    build531SessionDoc,
    apply531Narrow,
    apply531Winner,
  };
})((window.EatApp = window.EatApp || {}));
