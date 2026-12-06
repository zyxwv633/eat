(function (App) {
  "use strict";

  const { state } = App.State;
  let spinTimer = null;
  let toastTimer = null;
  let resetConfirmTimer = null;
  let resetArmed = false;
  let lastSessionKey = "none";
  let pendingActionAfterName = null;

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2800);
  }

  function updateTurnBadge() {
    const badge = document.getElementById("decide-turn-badge");
    if (!badge || !App.Identity) return;
    const ident = App.Identity.getIdentity();
    const live = App.Decider.deciderState.live;
    const myTurn = Boolean(ident.householdKey && App.Decider.isMyTurn531(live.activeSession, ident.deviceId));
    badge.hidden = !myTurn;
  }

  function hasActiveFilters() {
    const f = state.filters;
    return Boolean(
      f.search ||
        f.list !== "all" ||
        f.diningStyle !== "all" ||
        f.cuisineGroup !== "all" ||
        f.city !== "all" ||
        (f.priceTiers && f.priceTiers.length > 0) ||
        f.status !== "all" ||
        f.dayPattern !== "all" ||
        f.serviceMode !== "all" ||
        f.meal !== "all" ||
        f.context !== "all" ||
        f.moodPreset
    );
  }

  function syncFilterInputs() {
    const f = state.filters;
    document.getElementById("filter-search").value = f.search;
    document.getElementById("filter-list").value = f.list;
    document.getElementById("filter-style").value = f.diningStyle;
    document.getElementById("filter-cuisine").value = f.cuisineGroup;
    document.getElementById("filter-city").value = f.city;
    document.getElementById("filter-status").value = f.status;
    document.getElementById("filter-day").value = f.dayPattern;
    document.getElementById("filter-context").value = f.context;
    document.getElementById("filter-sort").value = f.sortBy;

    document.querySelectorAll("[data-quick-meal]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.quickMeal === f.meal);
    });
    document.querySelectorAll("[data-quick-service]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.quickService === f.serviceMode);
    });

    document.querySelectorAll(".price-pill").forEach((btn) => {
      const tier = Number(btn.dataset.price);
      btn.classList.toggle("is-active", f.priceTiers.includes(tier));
    });

    const active = hasActiveFilters();
    document.getElementById("clear-filters-btn").hidden = !active;
    document.getElementById("active-filter-badge").hidden = !active;

    const closedCount = state.restaurants.filter((r) => r.permanentlyClosed).length;
    const toggleClosedBtn = document.getElementById("toggle-closed-btn");
    toggleClosedBtn.hidden = closedCount === 0;
    toggleClosedBtn.textContent = f.showClosed
      ? `Hide Closed (${closedCount})`
      : `Show Closed (${closedCount})`;
  }

  function renderAll() {
    const dayName = App.Filters.getDayName();
    const activeSpots = state.restaurants.filter((r) => !r.permanentlyClosed).length;
    document.getElementById("masthead-kicker").textContent =
      `${dayName} \u00B7 ${activeSpots} Active Bay Area Spots`;

    // Tabs
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.tab === state.activeTab);
    });
    document.getElementById("view-browse").hidden = state.activeTab !== "browse";
    document.getElementById("view-decide").hidden = state.activeTab !== "decide";
    document.getElementById("view-insights").hidden = state.activeTab !== "insights";

    App.Render.renderFilterDropdowns(state.restaurants, state.filters);
    syncFilterInputs();

    const totalActive = state.restaurants.filter((r) => !r.permanentlyClosed).length;
    const filtered = App.Filters.applyFilters(state.restaurants, state.filters, state.meta);
    document.getElementById("results-meta").textContent =
      state.filters.showClosed || state.filters.status === "Permanently Closed"
        ? `Showing ${filtered.length} of ${state.restaurants.length} spots`
        : `Showing ${filtered.length} of ${totalActive} active spots`;

    if (state.activeTab === "browse") {
      App.Render.renderMoodStrip(document.getElementById("mood-strip"), state, state.restaurants);
      App.Render.renderBrowseGrid(document.getElementById("restaurant-grid"), filtered, state);
    } else if (state.activeTab === "decide") {
      App.Render.renderDecide(document.getElementById("decide-mount"), state);
    } else if (state.activeTab === "insights") {
      App.Render.renderInsights(document.getElementById("insights-mount"), state);
    }

    updateTurnBadge();

    if (state.selectedId) {
      const r = state.restaurants.find((x) => x.id === state.selectedId);
      App.Render.renderDetailDrawer(document.getElementById("drawer-content"), r, state);
    }
  }

  function openHouseholdModal(focusSelector) {
    const modalBody = document.getElementById("household-modal-body");
    if (modalBody && App.Identity) {
      App.Render.renderHouseholdModal(
        modalBody,
        App.Decider.deciderState.live,
        App.Identity.getIdentity()
      );
    }
    openModal("household");
    if (focusSelector) {
      setTimeout(() => {
        const el = document.querySelector(focusSelector);
        if (el) el.focus();
      }, 30);
    }
  }

  function openDrawer(id) {
    const r = state.restaurants.find((x) => x.id === id);
    if (!r) return;
    state.selectedId = id;
    App.Render.renderDetailDrawer(document.getElementById("drawer-content"), r, state);
    document.getElementById("drawer-backdrop").hidden = false;
    document.getElementById("detail-drawer").hidden = false;
  }

  function closeDrawer() {
    state.selectedId = null;
    document.getElementById("drawer-backdrop").hidden = true;
    document.getElementById("detail-drawer").hidden = true;
  }

  function openModal(which) {
    document.getElementById("modal-backdrop").hidden = false;
    document.getElementById(`${which}-modal`).hidden = false;
  }

  function closeModals() {
    document.getElementById("modal-backdrop").hidden = true;
    document.getElementById("add-modal").hidden = true;
    document.getElementById("sync-modal").hidden = true;
    const hModal = document.getElementById("household-modal");
    if (hModal) hModal.hidden = true;
    pendingActionAfterName = null;
    resetArmed = false;
    clearTimeout(resetConfirmTimer);
    const rbtn = document.getElementById("reset-local-btn");
    if (rbtn) rbtn.textContent = "Reset Local Changes";
  }

  function resetFilters() {
    state.filters = App.State.defaultFilters();
    App.Decider.reset531();
    App.Decider.deciderState.bracket.rounds = [];
    App.Decider.deciderState.bracket.championId = null;
    renderAll();
  }

  function runSpin() {
    const pool = App.Decider.getPool(state.restaurants, state.filters, state.meta, state.vetoedIds);
    if (!pool.length) return;

    clearInterval(spinTimer);
    const ds = App.Decider.deciderState;
    ds.spinning = true;
    let ticks = 0;

    const step = () => {
      const sample = pool[Math.floor(Math.random() * pool.length)];
      ds.winnerId = sample.id;
      renderAll();
      ticks++;
      if (ticks >= 7) {
        clearInterval(spinTimer);
        ds.spinning = false;
        const winner = App.Decider.weightedPick(pool, ds.bias, state.meta, ds.winnerId);
        ds.winnerId = winner ? winner.id : sample.id;
        renderAll();
      }
    };
    step();
    spinTimer = setInterval(step, 85);
  }

  function downloadFile(filename, content) {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    // Primary tabs
    document.querySelector(".primary-tabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tab]");
      if (!btn) return;
      state.activeTab = btn.dataset.tab;
      renderAll();
    });

    // Mood presets
    document.getElementById("mood-strip").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-preset]");
      if (!btn) return;
      const pid = btn.dataset.preset;
      if (state.filters.moodPreset === pid) {
        state.filters.moodPreset = null;
        state.filters.sortBy = "recent";
      } else {
        state.filters = App.State.defaultFilters();
        state.filters.moodPreset = pid;
        const preset = App.Filters.getMoodPresets(state.meta).find((p) => p.id === pid);
        if (preset && preset.sortBy) state.filters.sortBy = preset.sortBy;
      }
      renderAll();
    });

    // Search & filter inputs
    document.getElementById("filter-search").addEventListener("input", (e) => {
      state.filters.search = e.target.value;
      renderAll();
    });

    const selectBindings = [
      ["filter-list", "list"],
      ["filter-style", "diningStyle"],
      ["filter-cuisine", "cuisineGroup"],
      ["filter-city", "city"],
      ["filter-status", "status"],
      ["filter-day", "dayPattern"],
      ["filter-context", "context"],
      ["filter-sort", "sortBy"],
    ];
    selectBindings.forEach(([elId, key]) => {
      document.getElementById(elId).addEventListener("change", (e) => {
        state.filters[key] = e.target.value;
        renderAll();
      });
    });

    document.getElementById("quick-meal-group").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quick-meal]");
      if (!btn) return;
      const val = btn.dataset.quickMeal;
      state.filters.meal = val !== "all" && state.filters.meal === val ? "all" : val;
      renderAll();
    });

    document.getElementById("quick-service-group").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-quick-service]");
      if (!btn) return;
      const val = btn.dataset.quickService;
      state.filters.serviceMode = val !== "all" && state.filters.serviceMode === val ? "all" : val;
      renderAll();
    });

    document.querySelector(".price-group").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-price]");
      if (!btn) return;
      const tier = Number(btn.dataset.price);
      const idx = state.filters.priceTiers.indexOf(tier);
      if (idx >= 0) state.filters.priceTiers.splice(idx, 1);
      else state.filters.priceTiers.push(tier);
      renderAll();
    });

    document.getElementById("toggle-filters-btn").addEventListener("click", () => {
      state.mobileFiltersOpen = !state.mobileFiltersOpen;
      document.getElementById("filter-controls-row").classList.toggle("is-open", state.mobileFiltersOpen);
    });

    document.getElementById("clear-filters-btn").addEventListener("click", resetFilters);

    document.getElementById("toggle-closed-btn").addEventListener("click", () => {
      state.filters.showClosed = !state.filters.showClosed;
      renderAll();
    });

    document.getElementById("decide-from-filtered-btn").addEventListener("click", () => {
      state.activeTab = "decide";
      App.Decider.reset531();
      App.Decider.deciderState.bracket.rounds = [];
      App.Decider.deciderState.bracket.championId = null;
      renderAll();
    });

    // Global delegated clicks for cards, decide controls, highlights
    document.querySelector(".main-content").addEventListener("click", (e) => {
      const openBtn = e.target.closest("[data-open-id]");
      if (openBtn) {
        openDrawer(openBtn.dataset.openId);
        return;
      }
      if (e.target.id === "empty-reset-btn" || e.target.id === "decide-clear-filters") {
        resetFilters();
        return;
      }

      const modeBtn = e.target.closest("[data-decide-mode]");
      if (modeBtn) {
        state.decideMode = modeBtn.dataset.decideMode;
        renderAll();
        return;
      }

      const decideMealBtn = e.target.closest("[data-decide-meal]");
      if (decideMealBtn) {
        const val = decideMealBtn.dataset.decideMeal;
        state.filters.meal = val !== "all" && state.filters.meal === val ? "all" : val;
        App.Decider.reset531();
        App.Decider.deciderState.live.draft531.picked5 = [];
        App.Decider.deciderState.bracket.rounds = [];
        App.Decider.deciderState.bracket.championId = null;
        renderAll();
        return;
      }

      const decideServiceBtn = e.target.closest("[data-decide-service]");
      if (decideServiceBtn) {
        const val = decideServiceBtn.dataset.decideService;
        state.filters.serviceMode = val !== "all" && state.filters.serviceMode === val ? "all" : val;
        App.Decider.reset531();
        App.Decider.deciderState.live.draft531.picked5 = [];
        App.Decider.deciderState.bracket.rounds = [];
        App.Decider.deciderState.bracket.championId = null;
        renderAll();
        return;
      }

      // Live household & sharing actions
      if (
        e.target.id === "connect-household-btn" ||
        e.target.id === "open-household-btn" ||
        e.target.id === "open-household-btn-banner"
      ) {
        openHouseholdModal("#household-name-input");
        return;
      }

      if (e.target.id === "jump-live-session-btn") {
        state.decideMode = "531";
        App.Decider.deciderState.live.draft531.startingNew = false;
        renderAll();
        return;
      }

      if (e.target.id === "share-household-btn" || e.target.id === "share-session-btn" || e.target.id === "share-winner-btn") {
        const live = App.Decider.deciderState.live;
        const sess = live.activeSession;
        const sessId = e.target.id === "share-household-btn" ? null : sess && sess.id;
        const inviteUrl = App.Identity.buildInviteUrl(sessId);
        if (!inviteUrl) {
          openHouseholdModal();
          return;
        }
        let text = "Join our Where to Eat household to decide dinner together:";
        if (e.target.id === "share-session-btn" && App.Decider.isLive531Active(sess)) {
          text = "Your turn on 5-3-1 Where to Eat!";
        } else if (e.target.id === "share-winner-btn" && sess && sess.payload && sess.payload.winnerId) {
          const w = state.restaurants.find((r) => r.id === sess.payload.winnerId);
          text = w ? `Tonight's 5-3-1 dinner pick: ${w.name}` : "See tonight's 5-3-1 dinner pick:";
        }
        App.Identity.shareOrCopy({ title: "Where to Eat — 5-3-1", text, url: inviteUrl }).then((res) => {
          if (res.method === "copy") showToast("Invite link copied!");
          else if (res.method === "failed") showToast("Could not copy invite link");
        });
        return;
      }

      const biasBtn = e.target.closest("[data-spin-bias]");
      if (biasBtn) {
        App.Decider.deciderState.bias = biasBtn.dataset.spinBias;
        renderAll();
        return;
      }

      if (e.target.id === "spin-now-btn" || e.target.id === "spin-now-btn-top") {
        runSpin();
        return;
      }

      const vetoBtn = e.target.closest("[data-veto-id]");
      if (vetoBtn) {
        state.vetoedIds.add(vetoBtn.dataset.vetoId);
        App.Decider.deciderState.winnerId = null;
        renderAll();
        runSpin();
        return;
      }

      const unvetoBtn = e.target.closest("[data-unveto-id]");
      if (unvetoBtn) {
        state.vetoedIds.delete(unvetoBtn.dataset.unvetoId);
        renderAll();
        return;
      }

      if (e.target.id === "clear-vetoes-btn") {
        state.vetoedIds.clear();
        renderAll();
        return;
      }

      // Solo 5-3-1 handlers
      const pool = App.Decider.getPool(state.restaurants, state.filters, state.meta, state.vetoedIds);
      const pick531 = e.target.closest("[data-pick-contender]");
      if (pick531) {
        App.Decider.togglePick531(pick531.dataset.pickContender, pool.length);
        renderAll();
        return;
      }
      if (e.target.id === "deal-531-btn") {
        App.Decider.dealRandom531(pool);
        renderAll();
        return;
      }
      if (e.target.id === "next-531-btn") {
        App.Decider.advance531Step(pool.length);
        renderAll();
        return;
      }
      if (e.target.id === "reset-531-btn") {
        App.Decider.reset531();
        renderAll();
        return;
      }

      // Live multi-phone 5-3-1 handlers
      const livePick5 = e.target.closest("[data-live-pick5]");
      if (livePick5) {
        const { pickCount } = App.Decider.get531Targets(pool.length);
        App.Decider.toggleLiveDraftPick5(livePick5.dataset.livePick5, pickCount);
        renderAll();
        return;
      }
      if (e.target.id === "deal-live-531-btn") {
        App.Decider.dealLiveDraft5(pool);
        renderAll();
        return;
      }
      if (e.target.id === "clear-live-draft-btn") {
        App.Decider.deciderState.live.draft531.picked5 = [];
        renderAll();
        return;
      }
      if (e.target.id === "start-new-live-531-btn") {
        App.Decider.resetLive531Draft({ startingNew: true });
        renderAll();
        return;
      }
      if (e.target.id === "cancel-new-live-draft-btn") {
        App.Decider.resetLive531Draft({ startingNew: false });
        renderAll();
        return;
      }
      if (e.target.id === "override-531-turn-btn") {
        App.Decider.deciderState.live.draft531.overrideTurn = true;
        renderAll();
        return;
      }
      if (e.target.id === "cancel-live-531-btn") {
        const sess = App.Decider.deciderState.live.activeSession;
        if (!sess) return;
        const actor = App.Identity.getActor();
        App.Decider.deciderState.live.draft531.submitting = true;
        renderAll();
        App.SyncStore.cancelSession(sess.id, actor)
          .then(() => {
            App.Decider.resetLive531Draft();
            renderAll();
            showToast("Cancelled 5-3-1 round");
          })
          .catch((err) => {
            App.Decider.deciderState.live.draft531.submitting = false;
            renderAll();
            showToast(err && err.message ? err.message : "Could not cancel round");
          });
        return;
      }
      const liveKeep3 = e.target.closest("[data-live-keep3]");
      if (liveKeep3) {
        const sess = App.Decider.deciderState.live.activeSession;
        const keepCount = (sess && sess.context && sess.context.keepCount) || 3;
        App.Decider.toggleLiveDraftKeep3(liveKeep3.dataset.liveKeep3, keepCount);
        renderAll();
        return;
      }
      const liveWin1 = e.target.closest("[data-live-win1]");
      if (liveWin1) {
        App.Decider.selectLiveWinner(liveWin1.dataset.liveWin1);
        renderAll();
        return;
      }

      if (e.target.id === "submit-live-5-btn") {
        submitLiveStep1(pool);
        return;
      }
      if (e.target.id === "submit-live-3-btn") {
        submitLiveStep2();
        return;
      }
      if (e.target.id === "submit-live-1-btn") {
        submitLiveStep3();
        return;
      }

      // Bracket handlers
      const sizeBtn = e.target.closest("[data-bracket-size]");
      if (sizeBtn) {
        App.Decider.startBracket(pool, Number(sizeBtn.dataset.bracketSize));
        renderAll();
        return;
      }
      const winBtn = e.target.closest("[data-bracket-win]");
      if (winBtn) {
        App.Decider.pickBracketWinner(winBtn.dataset.bracketWin);
        renderAll();
        return;
      }
      if (e.target.id === "undo-bracket-btn") {
        App.Decider.undoBracket();
        renderAll();
        return;
      }
      if (e.target.id === "restart-bracket-btn" || e.target.id === "restart-bracket-btn-2") {
        App.Decider.startBracket(pool, App.Decider.deciderState.bracket.size);
        renderAll();
        return;
      }
    });

    // Detail drawer events
    document.getElementById("detail-drawer").addEventListener("click", (e) => {
      if (e.target.id === "close-drawer-btn") {
        closeDrawer();
        return;
      }
      if (!state.selectedId) return;

      const rateBtn = e.target.closest("[data-rate]");
      if (rateBtn) {
        const val = Number(rateBtn.dataset.rate);
        const cur = state.restaurants.find((x) => x.id === state.selectedId);
        const nextRating = cur && cur.rating === val ? null : val;
        App.State.updateRestaurant(state.selectedId, { rating: nextRating });
        renderAll();
        showToast(nextRating ? `Rated ${nextRating}/5 stars` : "Rating cleared");
        return;
      }

      if (e.target.id === "clear-rating-btn") {
        App.State.updateRestaurant(state.selectedId, { rating: null });
        renderAll();
        showToast("Rating cleared");
        return;
      }

      if (e.target.id === "save-notes-btn") {
        const notes = document.getElementById("drawer-notes-input").value.trim();
        App.State.updateRestaurant(state.selectedId, { notes });
        renderAll();
        showToast("Saved notes");
        return;
      }

      if (e.target.id === "drawer-promote-btn") {
        App.State.promoteToFavorite(state.selectedId);
        renderAll();
        showToast("Moved to Favorites!");
        return;
      }

      if (e.target.id === "drawer-went-now-btn") {
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const iso = `${ym}-${String(now.getDate()).padStart(2, "0")}`;
        const cur = state.restaurants.find((x) => x.id === state.selectedId);
        if (!cur) return;
        App.State.updateRestaurant(state.selectedId, {
          lastVisit: ym,
          lastVisitDate: iso,
          allTimeVisits: (cur.allTimeVisits || 0) + 1,
          visitsLast2Yrs: (cur.visitsLast2Yrs || 0) + 1,
        });
        renderAll();
        showToast("Logged visit for this month!");
        return;
      }

      const habitBtn = e.target.closest("[data-drawer-habit]");
      if (habitBtn) {
        const field = habitBtn.dataset.drawerHabit;
        const val = habitBtn.dataset.habitVal;
        const cur = state.restaurants.find((x) => x.id === state.selectedId);
        if (!cur) return;
        const arr = (cur[field] || []).slice();
        const idx = arr.indexOf(val);
        if (idx >= 0) {
          if (arr.length === 1) {
            showToast("Keep at least one option selected");
            return;
          }
          arr.splice(idx, 1);
        } else {
          arr.push(val);
        }
        App.State.updateRestaurant(state.selectedId, {
          [field]: arr,
          attributesReviewed: true,
        });
        renderAll();
      }
    });

    document.getElementById("detail-drawer").addEventListener("change", (e) => {
      if (!state.selectedId) return;
      if (e.target.id === "drawer-status-select") {
        App.State.updateRestaurant(state.selectedId, { status: e.target.value });
        renderAll();
        showToast(`Status updated to ${e.target.value}`);
      } else if (e.target.id === "drawer-tried-check") {
        App.State.updateRestaurant(state.selectedId, { tried: e.target.checked });
        renderAll();
        showToast(e.target.checked ? "Marked as tried" : "Marked as untried");
      } else if (e.target.id === "drawer-price-select") {
        App.State.updateRestaurant(state.selectedId, {
          priceTier: Number(e.target.value),
          priceEstimated: true,
        });
        renderAll();
        showToast("Estimated price updated");
      } else if (e.target.id === "drawer-closed-check") {
        App.State.updateRestaurant(state.selectedId, {
          permanentlyClosed: e.target.checked,
          attributesReviewed: true,
        });
        renderAll();
        showToast(e.target.checked ? "Marked permanently closed" : "Reopened restaurant");
      } else if (e.target.id === "drawer-last-visit-input") {
        const ym = e.target.value;
        if (!ym) return;
        App.State.updateRestaurant(state.selectedId, {
          lastVisit: ym,
          lastVisitDate: null,
        });
        renderAll();
        showToast(`Last visit updated to ${ym}`);
      }
    });

    document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);

    // Modals
    document.getElementById("open-add-btn").addEventListener("click", () => openModal("add"));
    document.getElementById("open-sync-btn").addEventListener("click", () => openModal("sync"));
    document.getElementById("modal-backdrop").addEventListener("click", closeModals);
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", closeModals);
    });

    document.getElementById("add-list-select").addEventListener("change", (e) => {
      const isFav = e.target.value === "favorite";
      document.getElementById("add-status-wrap").hidden = !isFav;
      document.getElementById("add-vibe-wrap").hidden = isFav;
      document.getElementById("add-rec-wrap").hidden = isFav;
    });

    document.getElementById("add-spot-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const created = App.State.addCustomRestaurant({
        name: fd.get("name"),
        list: fd.get("list"),
        diningStyle: fd.get("diningStyle"),
        cuisine: fd.get("cuisine"),
        location: fd.get("location"),
        priceTier: fd.get("priceTier"),
        status: fd.get("status"),
        occasionVibe: fd.get("occasionVibe"),
        recommendedBy: fd.get("recommendedBy"),
        rating: fd.get("rating"),
        notes: fd.get("notes"),
      });
      e.target.reset();
      document.getElementById("add-status-wrap").hidden = true;
      document.getElementById("add-vibe-wrap").hidden = false;
      document.getElementById("add-rec-wrap").hidden = false;
      closeModals();
      renderAll();
      showToast(`Added ${created.name}`);
    });

    // CSV Sync actions
    document.getElementById("export-fav-csv-btn").addEventListener("click", () => {
      downloadFile("favorite_restaurants.csv", App.State.exportCsv("favorite"));
      showToast("Exported Favorite Restaurants CSV");
    });

    document.getElementById("export-wtt-csv-btn").addEventListener("click", () => {
      downloadFile("want_to_try.csv", App.State.exportCsv("want_to_try"));
      showToast("Exported Want to Try CSV");
    });

    document.getElementById("import-csv-input").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const preserve = document.getElementById("preserve-local-edits").checked;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const res = App.State.importCsvText(String(reader.result || ""), preserve);
          closeModals();
          renderAll();
          showToast(`Imported CSV: ${res.updatedCount} updated, ${res.addedCount} added`);
        } catch (err) {
          showToast(err.message || "Could not import CSV");
        }
        e.target.value = "";
      };
      reader.readAsText(file);
    });

    document.getElementById("reset-local-btn").addEventListener("click", (e) => {
      const btn = e.currentTarget;
      if (!resetArmed) {
        resetArmed = true;
        btn.textContent = "Click again to confirm reset";
        clearTimeout(resetConfirmTimer);
        resetConfirmTimer = setTimeout(() => {
          resetArmed = false;
          btn.textContent = "Reset Local Changes";
        }, 4000);
        return;
      }
      resetArmed = false;
      clearTimeout(resetConfirmTimer);
      btn.textContent = "Reset Local Changes";
      App.State.resetAllEdits();
      closeModals();
      renderAll();
      showToast("Restored bundled snapshot");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDrawer();
        closeModals();
      }
    });

    // Household modal handlers
    const hModal = document.getElementById("household-modal");
    if (hModal) {
      hModal.addEventListener("submit", (e) => {
        if (e.target.id === "household-name-form") {
          e.preventDefault();
          const inp = document.getElementById("household-name-input");
          const val = inp ? inp.value.trim() : "";
          if (!val) {
            showToast("Enter your first name");
            return;
          }
          App.Identity.setDisplayName(val);
          const resumeFn = pendingActionAfterName;
          pendingActionAfterName = null;
          if (resumeFn) {
            closeModals();
            renderAll();
            resumeFn();
          } else {
            App.Render.renderHouseholdModal(
              document.getElementById("household-modal-body"),
              App.Decider.deciderState.live,
              App.Identity.getIdentity()
            );
            renderAll();
            showToast(`Saved name: ${val}`);
          }
          return;
        }

        if (e.target.id === "join-household-form") {
          e.preventDefault();
          const nameInput = document.getElementById("household-name-input");
          if (nameInput && nameInput.value.trim()) {
            App.Identity.setDisplayName(nameInput.value.trim());
          }
          const codeInput = document.getElementById("join-household-input");
          const cleanKey = App.Identity.normalizeHouseholdKey(codeInput ? codeInput.value : "");
          if (!cleanKey) {
            showToast("Enter a valid household code or invite link");
            return;
          }
          App.Identity.setHouseholdKey(cleanKey);
          App.Decider.resetLive531Draft();
          App.SyncStore.connect(cleanKey);
          App.Render.renderHouseholdModal(
            document.getElementById("household-modal-body"),
            App.Decider.deciderState.live,
            App.Identity.getIdentity()
          );
          renderAll();
          showToast("Connected to household!");
        }
      });

      hModal.addEventListener("click", (e) => {
        if (e.target.id === "create-household-btn") {
          const nameInput = document.getElementById("household-name-input");
          if (nameInput && nameInput.value.trim()) {
            App.Identity.setDisplayName(nameInput.value.trim());
          }
          const key = App.Identity.createHousehold();
          App.Decider.resetLive531Draft();
          App.SyncStore.connect(key);
          App.Render.renderHouseholdModal(
            document.getElementById("household-modal-body"),
            App.Decider.deciderState.live,
            App.Identity.getIdentity()
          );
          renderAll();
          showToast("Household created! Share the link with your partner.");
          return;
        }

        if (e.target.id === "disconnect-household-btn") {
          App.Identity.disconnectHousehold();
          App.Decider.resetLive531Draft();
          App.SyncStore.connect(null);
          App.Render.renderHouseholdModal(
            document.getElementById("household-modal-body"),
            App.Decider.deciderState.live,
            App.Identity.getIdentity()
          );
          renderAll();
          showToast("Disconnected — switched to Solo Mode");
          return;
        }

        if (e.target.id === "modal-share-invite-btn") {
          const url = App.Identity.buildInviteUrl();
          App.Identity.shareOrCopy({
            title: "Where to Eat — Join Our Household",
            text: "Open this link to join our Where to Eat 5-3-1 board:",
            url,
          }).then((res) => {
            if (res.method === "copy") showToast("Invite link copied!");
            else if (res.method === "failed") showToast("Could not copy invite link");
          });
          return;
        }

        if (e.target.id === "modal-copy-code-btn") {
          const ident = App.Identity.getIdentity();
          if (ident.householdKey) {
            App.Identity.copyText(ident.householdKey).then((ok) => {
              showToast(ok ? "Household code copied!" : "Could not copy code");
            });
          }
        }
      });
    }
  }

  function ensureDisplayNameThen(fn) {
    const ident = App.Identity.getIdentity();
    if (ident.displayName) {
      fn();
      return;
    }
    pendingActionAfterName = fn;
    openHouseholdModal("#household-name-input");
    showToast("Enter your first name so others know it's you!");
  }

  function submitLiveStep1(pool) {
    const draft = App.Decider.deciderState.live.draft531;
    const { pickCount, keepCount } = App.Decider.get531Targets(pool.length);
    if (draft.picked5.length !== pickCount || draft.submitting) return;

    ensureDisplayNameThen(async () => {
      draft.submitting = true;
      renderAll();
      try {
        const actor = App.Identity.getActor();
        const sessionDoc = App.Decider.build531SessionDoc({
          id: App.SyncStore.newSessionId("531"),
          picked5: draft.picked5,
          meal: state.filters.meal,
          serviceMode: state.filters.serviceMode,
          poolCount: pool.length,
          pickCount,
          keepCount,
          actor,
        });
        await App.SyncStore.createSession(sessionDoc);
        App.Decider.resetLive531Draft();
        renderAll();
        showToast("Sent! Share the link or have another phone open Decide.");
      } catch (err) {
        draft.submitting = false;
        renderAll();
        showToast(err && err.message ? err.message : "Could not start live 5-3-1 round");
      }
    });
  }

  function submitLiveStep2() {
    const live = App.Decider.deciderState.live;
    const sess = live.activeSession;
    const draft = live.draft531;
    const keepCount = (sess && sess.context && sess.context.keepCount) || 3;
    if (!sess || draft.kept3.length !== keepCount || draft.submitting) return;

    ensureDisplayNameThen(async () => {
      draft.submitting = true;
      renderAll();
      try {
        const actor = App.Identity.getActor();
        await App.SyncStore.transactSession(sess.id, (cur) =>
          App.Decider.apply531Narrow(cur, draft.kept3, actor)
        );
        App.Decider.resetLive531Draft();
        renderAll();
        showToast(`Submitted top ${keepCount}! Passing to next phone.`);
      } catch (err) {
        draft.submitting = false;
        renderAll();
        showToast(err && err.message ? err.message : "Could not submit finalists");
      }
    });
  }

  function submitLiveStep3() {
    const live = App.Decider.deciderState.live;
    const sess = live.activeSession;
    const draft = live.draft531;
    if (!sess || !draft.selectedWinnerId || draft.submitting) return;

    ensureDisplayNameThen(async () => {
      draft.submitting = true;
      renderAll();
      try {
        const actor = App.Identity.getActor();
        const pickedId = draft.selectedWinnerId;
        await App.SyncStore.transactSession(sess.id, (cur) =>
          App.Decider.apply531Winner(cur, pickedId, actor)
        );
        App.Decider.resetLive531Draft();
        renderAll();
        const spot = state.restaurants.find((r) => r.id === pickedId);
        showToast(spot ? `Dinner is locked in: ${spot.name}!` : "Winner locked in!");
      } catch (err) {
        draft.submitting = false;
        renderAll();
        showToast(err && err.message ? err.message : "Could not lock in winner");
      }
    });
  }

  function sessionStateKey(sess) {
    if (!sess) return "none";
    const step = sess.payload ? sess.payload.step : "";
    return `${sess.id}:${sess.status}:${step}:${sess.version || 0}`;
  }

  function initLiveSync(invite) {
    if (!App.Identity || !App.SyncStore) return;
    App.SyncStore.subscribe((snap) => {
      const live = App.Decider.deciderState.live;
      live.status = snap.status;
      live.driver = snap.driver;
      live.error = snap.error;
      live.activeSession = snap.activeSession;

      const nextKey = sessionStateKey(snap.activeSession);
      if (nextKey !== lastSessionKey) {
        const hadPrev = lastSessionKey !== "none";
        lastSessionKey = nextKey;
        live.draft531.kept3 = [];
        live.draft531.selectedWinnerId = null;
        live.draft531.overrideTurn = false;
        live.draft531.submitting = false;
        if (snap.activeSession && snap.activeSession.status === "active") {
          live.draft531.startingNew = false;
          live.draft531.picked5 = [];
        } else if (hadPrev && snap.activeSession && snap.activeSession.status === "complete") {
          live.draft531.startingNew = false;
        }
      }

      updateTurnBadge();
      if (state.activeTab === "decide") {
        renderAll();
      }
      const hModal = document.getElementById("household-modal");
      if (hModal && !hModal.hidden && !hModal.contains(document.activeElement)) {
        App.Render.renderHouseholdModal(
          document.getElementById("household-modal-body"),
          live,
          App.Identity.getIdentity()
        );
      }
    });

    const ident = App.Identity.getIdentity();
    App.SyncStore.connect(ident.householdKey, invite && invite.requestedSessionId);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const invite = App.Identity ? App.Identity.consumeUrlInvite() : { shouldOpenDecide: false };
    if (invite.shouldOpenDecide) {
      state.activeTab = "decide";
      state.decideMode = "531";
    }
    bindEvents();
    initLiveSync(invite);
    renderAll();

    if (invite.joinedHouse) {
      const ident = App.Identity.getIdentity();
      if (!ident.displayName) {
        openHouseholdModal("#household-name-input");
        showToast("Joined household! Enter your first name to begin.");
      } else {
        showToast("Joined household board!");
      }
    }
  });
})((window.EatApp = window.EatApp || {}));
