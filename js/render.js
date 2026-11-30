(function (App) {
  "use strict";

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtCurrency(num) {
    if (num === null || num === undefined || Number.isNaN(num)) return "—";
    return "$" + Number(num).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatExactDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
    const [y, m, d] = iso.split("-").map(Number);
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${names[m - 1]} ${d}, ${y}`;
  }

  function statusTagClass(status, isClosed) {
    if (isClosed) return "tag tag-status-closed";
    if (status === "Active Regular") return "tag tag-status-regular";
    if (status === "Occasional") return "tag tag-status-occasional";
    if (status === "Past Favorite") return "tag tag-status-past";
    return "tag tag-status-wtt";
  }

  function getMonogram(name) {
    const words = String(name || "")
      .replace(/[^A-Za-z0-9\s]/g, " ")
      .trim()
      .split(/\s+/)
      .filter((w) => w && !["the", "a", "an", "and", "of"].includes(w.toLowerCase()));
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function logoBadgeHtml(r, sizeClass) {
    if (r.logo) {
      return `<span class="logo-badge ${sizeClass}">
        <img src="${esc(r.logo)}" alt="" class="logo-img" loading="lazy" />
      </span>`;
    }
    return `<span class="logo-badge logo-monogram ${sizeClass}" aria-hidden="true">${esc(getMonogram(r.name))}</span>`;
  }

  function dayTagHtml(r) {
    if (r.dayPattern === "Weekend Staple") {
      return `<span class="tag tag-day-weekend">${esc(r.peakHint || "Weekend Staple")}</span>`;
    }
    if (r.dayPattern === "Weeknight Favorite") {
      return `<span class="tag tag-day-weeknight">${esc(r.peakHint || "Weeknight Go-To")}</span>`;
    }
    return "";
  }

  function starsHtml(rating) {
    if (!rating) return '<span style="opacity:0.55">Unrated</span>';
    return `<span class="stars-inline" aria-label="${rating} out of 5 stars">${"★".repeat(rating)}${"☆".repeat(5 - rating)}</span>`;
  }

  function renderMoodStrip(container, state, restaurants) {
    const presets = App.Filters.getMoodPresets(state.meta);
    container.innerHTML = presets
      .map((p) => {
        const count = restaurants.filter((r) => p.match(r)).length;
        const active = state.filters.moodPreset === p.id ? " is-active" : "";
        return `<button type="button" class="mood-pill${active}" data-preset="${esc(p.id)}">
          <span>${esc(p.label)}</span>
          <span class="mood-count">${count}</span>
        </button>`;
      })
      .join("");
  }

  function renderFilterDropdowns(restaurants, filters) {
    const { cuisines, cities } = App.Filters.extractFilterOptions(restaurants);

    const cuisineSel = document.getElementById("filter-cuisine");
    const prevCuisine = filters.cuisineGroup;
    cuisineSel.innerHTML =
      '<option value="all">All Cuisines</option>' +
      cuisines.map((c) => `<option value="${esc(c.name)}">${esc(c.name)} (${c.count})</option>`).join("");
    cuisineSel.value = cuisines.some((c) => c.name === prevCuisine) ? prevCuisine : "all";

    const citySel = document.getElementById("filter-city");
    const prevCity = filters.city;
    citySel.innerHTML =
      '<option value="all">All Cities</option>' +
      cities.map((c) => `<option value="${esc(c.name)}">${esc(c.name)} (${c.count})</option>`).join("");
    citySel.value = cities.some((c) => c.name === prevCity) ? prevCity : "all";
  }

  function renderBrowseGrid(container, filtered, state) {
    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">
        <h3>No restaurants match these filters</h3>
        <p>Try clearing a price tier, city, or mood preset to widen the options.</p>
        <button type="button" class="btn btn-primary" id="empty-reset-btn">Reset All Filters</button>
      </div>`;
      return;
    }

    container.innerHTML = filtered
      .map((r) => {
        const recency = App.Filters.getRecencyInfo(r, state.meta);
        const priceStr = App.Filters.priceSymbols(r.priceTier);
        const priceClass = r.priceEstimated ? "price-badge is-est" : "price-badge";
        const priceTitle = r.priceEstimated ? "Estimated price tier" : "Based on average spend";
        const notesSnippet = r.notes || (r.occasionVibe ? `Vibe: ${r.occasionVibe}` : "");
        const recClass = recency.overdue ? "recency-overdue" : "";
        const closedClass = r.permanentlyClosed ? " is-closed-card" : "";
        const statusLabel = r.permanentlyClosed ? "Permanently Closed" : r.status;

        return `<button type="button" class="spot-card${closedClass}" data-open-id="${esc(r.id)}">
          <div class="card-media">
            <img src="${esc(r.photo)}" alt="${esc(r.name)}" class="card-photo" loading="lazy" />
            <span class="${priceClass} card-price-overlay" title="${esc(priceTitle)}">${r.priceEstimated ? "~" : ""}${priceStr}</span>
            ${logoBadgeHtml(r, "logo-sm card-logo-overlay")}
          </div>
          <div class="card-body-inner">
            <div>
              <div class="spot-card-top">
                <h3 class="spot-title">${esc(r.name)}</h3>
              </div>
              <div class="spot-subline">${esc(r.cuisine)} &middot; ${esc(r.location)}</div>
              <div class="spot-tags">
                <span class="${statusTagClass(r.status, r.permanentlyClosed)}">${esc(statusLabel)}</span>
                <span class="tag">${esc(r.diningStyle)}</span>
                ${dayTagHtml(r)}
              </div>
              ${notesSnippet ? `<p class="spot-notes">${esc(notesSnippet)}</p>` : ""}
            </div>
            <div class="spot-card-foot">
              <span>${starsHtml(r.rating)}</span>
              <span class="${recClass}">${recency.overdue ? "Overdue &middot; " : ""}${esc(recency.label)}</span>
            </div>
          </div>
        </button>`;
      })
      .join("");
  }

  function renderDecide(container, state) {
    const pool = App.Decider.getPool(state.restaurants, state.filters, state.meta, state.vetoedIds);
    const byId = new Map(state.restaurants.map((r) => [r.id, r]));
    const ds = App.Decider.deciderState;

    const presets = App.Filters.getMoodPresets(state.meta);
    const activePreset = state.filters.moodPreset
      ? presets.find((p) => p.id === state.filters.moodPreset)
      : null;

    const filterLabel = activePreset
      ? `Preset: <strong>${esc(activePreset.label)}</strong>`
      : "Synced with Browse filters";

    const mealButtons = [
      { val: "all", label: "All" },
      { val: "Breakfast", label: "Breakfast" },
      { val: "Lunch", label: "Lunch" },
      { val: "Dinner", label: "Dinner" },
      { val: "Snack", label: "Snack" },
    ]
      .map(
        (m) =>
          `<button type="button" class="seg-btn${state.filters.meal === m.val ? " is-active" : ""}" data-decide-meal="${m.val}">${m.label}</button>`
      )
      .join("");

    const serviceButtons = [
      { val: "all", label: "All" },
      { val: "takeout_delivery", label: "Takeout / Delivery" },
      { val: "Dine-In", label: "Dine-In" },
    ]
      .map(
        (s) =>
          `<button type="button" class="seg-btn${state.filters.serviceMode === s.val ? " is-active" : ""}" data-decide-service="${s.val}">${s.label}</button>`
      )
      .join("");

    const hasNarrowFilters =
      state.filters.moodPreset ||
      state.filters.meal !== "all" ||
      state.filters.serviceMode !== "all" ||
      state.filters.search ||
      state.filters.list !== "all" ||
      state.filters.diningStyle !== "all" ||
      state.filters.cuisineGroup !== "all" ||
      state.filters.city !== "all" ||
      (state.filters.priceTiers && state.filters.priceTiers.length > 0) ||
      state.filters.status !== "all" ||
      state.filters.dayPattern !== "all";

    let stageHtml = "";
    if (state.decideMode === "spin") {
      stageHtml = renderSpinStage(pool, byId, state, ds);
    } else if (state.decideMode === "531") {
      stageHtml = render531Stage(pool, byId, state, ds);
    } else {
      stageHtml = renderBracketStage(pool, byId, state, ds);
    }

    container.innerHTML = `<div class="decide-shell">
      <div class="decide-top-bar">
        <div class="decide-mode-tabs" role="tablist" aria-label="Decision Mode">
          <button type="button" class="mode-tab${state.decideMode === "spin" ? " is-active" : ""}" data-decide-mode="spin">
            Spin &amp; Veto
          </button>
          <button type="button" class="mode-tab${state.decideMode === "531" ? " is-active" : ""}" data-decide-mode="531">
            5&ndash;3&ndash;1 Showdown
          </button>
          <button type="button" class="mode-tab${state.decideMode === "bracket" ? " is-active" : ""}" data-decide-mode="bracket">
            Head-to-Head Bracket
          </button>
        </div>

        <div class="pool-banner">
          <span>Deciding from <strong>${pool.length}</strong> Home spots</span>
          <span class="tag tag-home-lock">Home only</span>
          <span style="opacity:0.8">&middot; ${filterLabel}</span>
          ${
            hasNarrowFilters
              ? `<button type="button" class="link-btn" id="decide-clear-filters">Use All Home Spots</button>`
              : ""
          }
        </div>
      </div>

      <div class="decide-filter-bar" aria-label="Filter Decide Pool">
        <div class="quick-group">
          <span class="quick-group-label">Meal</span>
          <div class="seg-group" id="decide-meal-group" role="group" aria-label="Decide Meal Selector">
            ${mealButtons}
          </div>
        </div>

        <div class="quick-group">
          <span class="quick-group-label">Service</span>
          <div class="seg-group" id="decide-service-group" role="group" aria-label="Decide Service Selector">
            ${serviceButtons}
          </div>
        </div>
      </div>

      <div class="decide-stage">${stageHtml}</div>
    </div>`;
  }

  function renderSpinStage(pool, byId, state, ds) {
    const dayName = App.Filters.getDayName();
    const biases = [
      { id: "balanced", label: "Balanced" },
      { id: "tonight", label: `Fits ${dayName}` },
      { id: "favorites", label: "Favorites Bias" },
      { id: "rediscover", label: "Rediscover / New" },
    ];

    const winner =
      ds.winnerId && pool.some((r) => r.id === ds.winnerId)
        ? byId.get(ds.winnerId)
        : null;

    let centerHtml = "";
    if (!pool.length) {
      centerHtml = `<div class="spotlight-card">
        <div class="spotlight-kicker">Empty Pool</div>
        <h2 class="spotlight-name">All matching spots are vetoed or filtered out</h2>
        <p class="spotlight-meta">Clear tonight's vetoes or reset filters to spin again.</p>
        <div class="spotlight-actions">
          ${state.vetoedIds.size ? '<button type="button" class="btn btn-primary" id="clear-vetoes-btn">Clear Vetoes</button>' : ""}
          <button type="button" class="btn btn-secondary" id="decide-clear-filters">Reset Filters</button>
        </div>
      </div>`;
    } else if (winner) {
      const rec = App.Filters.getRecencyInfo(winner, state.meta);
      centerHtml = `<div class="spotlight-card${ds.spinning ? " is-spinning" : ""}">
        <div class="spotlight-media">
          <img src="${esc(winner.photo)}" alt="${esc(winner.name)}" class="spotlight-photo" />
          ${logoBadgeHtml(winner, "logo-lg spotlight-logo")}
        </div>
        <div class="spotlight-kicker">${ds.spinning ? "Picking..." : "Tonight's Pick"}</div>
        <h2 class="spotlight-name">${esc(winner.name)}</h2>
        <div class="spotlight-meta">
          ${esc(winner.diningStyle)} &middot; ${esc(winner.cuisine)} &middot; ${esc(winner.location)} &middot; ${App.Filters.priceSymbols(winner.priceTier)}
        </div>
        <div class="spot-tags" style="justify-content:center">
          <span class="${statusTagClass(winner.status, winner.permanentlyClosed)}">${esc(winner.status)}</span>
          ${dayTagHtml(winner)}
          ${winner.list === "favorite" ? `<span class="tag">${esc(rec.label)}</span>` : ""}
        </div>
        ${winner.notes ? `<p style="margin:12px auto 0;max-width:460px;color:var(--ink-walnut)">${esc(winner.notes)}</p>` : ""}
        <div class="spotlight-actions">
          <button type="button" class="btn btn-primary" id="spin-now-btn">Spin Again</button>
          <button type="button" class="btn btn-secondary" data-open-id="${esc(winner.id)}">Open Details</button>
          <button type="button" class="btn btn-danger-outline" data-veto-id="${esc(winner.id)}">Veto for Tonight</button>
        </div>
      </div>`;
    } else {
      const seenPhotos = new Set();
      const previewSpots = [];
      for (const item of pool) {
        if (!seenPhotos.has(item.photo)) {
          seenPhotos.add(item.photo);
          previewSpots.push(item);
        }
        if (previewSpots.length >= 4) break;
      }
      while (previewSpots.length < Math.min(4, pool.length)) {
        previewSpots.push(pool[previewSpots.length]);
      }
      const logoSpots = pool.slice(0, 5);

      centerHtml = `<div class="spotlight-card">
        ${
          previewSpots.length
            ? `<div class="spin-preview-wrap">
                <div class="spin-preview-mosaic" style="grid-template-columns:repeat(${previewSpots.length}, minmax(0, 1fr))">
                  ${previewSpots
                    .map(
                      (s) =>
                        `<div class="spin-preview-tile"><img src="${esc(s.photo)}" alt="${esc(s.name)}" class="spotlight-photo" /></div>`
                    )
                    .join("")}
                </div>
                <div class="spin-preview-logos">
                  ${logoSpots.map((s) => logoBadgeHtml(s, "logo-sm")).join("")}
                </div>
              </div>`
            : ""
        }
        <div class="spotlight-kicker">Ready When You Are</div>
        <h2 class="spotlight-name">Pick a Winner from ${pool.length} Spots</h2>
        <p class="spotlight-meta">Choose a weighting bias above or spin straight away.</p>
        <div class="spotlight-actions">
          <button type="button" class="btn btn-primary" id="spin-now-btn">Spin for Tonight</button>
        </div>
      </div>`;
    }

    const vetoedList = Array.from(state.vetoedIds)
      .map((id) => byId.get(id))
      .filter(Boolean);

    const vetoBarHtml = vetoedList.length
      ? `<div class="veto-bar">
          <span style="font-size:12.5px;font-weight:700;color:var(--ink-muted)">Vetoed Tonight:</span>
          ${vetoedList
            .map(
              (v) => `<button type="button" class="veto-chip" data-unveto-id="${esc(v.id)}" title="Restore">${esc(v.name)} &times;</button>`
            )
            .join("")}
          <button type="button" class="link-btn" id="clear-vetoes-btn">Clear all</button>
        </div>`
      : "";

    return `
      <div class="spin-controls">
        <div class="bias-pills">
          ${biases
            .map(
              (b) => `<button type="button" class="bias-pill${ds.bias === b.id ? " is-active" : ""}" data-spin-bias="${b.id}">${esc(b.label)}</button>`
            )
            .join("")}
        </div>
        <button type="button" class="btn btn-primary" id="spin-now-btn-top">Spin Now</button>
      </div>
      ${centerHtml}
      ${vetoBarHtml}
    `;
  }

  function renderPickCard(r, isSelected, subline, notesText) {
    return `<button type="button" class="pick-card${isSelected ? " is-selected" : ""}" data-pick-contender="${esc(r.id)}">
      <div class="pick-media">
        <img src="${esc(r.photo)}" alt="${esc(r.name)}" class="pick-photo" loading="lazy" />
        <span class="price-badge card-price-overlay">${App.Filters.priceSymbols(r.priceTier)}</span>
        ${isSelected ? '<span class="pick-selected-check" aria-hidden="true">&#10003; Picked</span>' : ""}
        ${logoBadgeHtml(r, "logo-sm pick-logo-overlay")}
      </div>
      <div class="pick-body-inner">
        <strong>${esc(r.name)}</strong>
        <div class="pick-sub">${subline}</div>
        ${notesText ? `<div class="pick-notes">${esc(notesText)}</div>` : ""}
      </div>
    </button>`;
  }

  function render531Stage(pool, byId, state, ds) {
    const s = ds.s531;
    if (pool.length < 2) {
      return `<div class="spotlight-card">
        <h2 class="spotlight-name">Need at least 2 spots</h2>
        <p class="spotlight-meta">Widen your filters to play 5&ndash;3&ndash;1 Showdown.</p>
      </div>`;
    }

    const { pickCount, keepCount } = App.Decider.get531Targets(pool.length);

    if (s.step === 4 && s.winnerId && byId.has(s.winnerId)) {
      const w = byId.get(s.winnerId);
      return `<div class="spotlight-card">
        <div class="spotlight-media">
          <img src="${esc(w.photo)}" alt="${esc(w.name)}" class="spotlight-photo" />
          ${logoBadgeHtml(w, "logo-lg spotlight-logo")}
        </div>
        <div class="spotlight-kicker">5&ndash;3&ndash;1 Winner</div>
        <h2 class="spotlight-name">${esc(w.name)}</h2>
        <div class="spotlight-meta">${esc(w.diningStyle)} &middot; ${esc(w.cuisine)} &middot; ${esc(w.location)} &middot; ${App.Filters.priceSymbols(w.priceTier)}</div>
        ${w.notes ? `<p style="color:var(--ink-walnut)">${esc(w.notes)}</p>` : ""}
        <div class="spotlight-actions">
          <button type="button" class="btn btn-primary" data-open-id="${esc(w.id)}">Open Details</button>
          <button type="button" class="btn btn-secondary" id="reset-531-btn">Play Again</button>
        </div>
      </div>`;
    }

    if (s.step === 1) {
      return `<div class="step-header">
        <div>
          <h2 class="step-title">Step 1: Person 1 picks ${pickCount} contenders</h2>
          <p class="step-subtitle">Selected ${s.picked5.length} of ${pickCount} from ${pool.length} matching spots.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary" id="deal-531-btn">Deal ${pickCount} Random</button>
          <button type="button" class="btn btn-primary" id="next-531-btn" ${s.picked5.length !== pickCount ? "disabled" : ""}>
            Continue &rarr;
          </button>
        </div>
      </div>
      <div class="pick-grid">
        ${pool
          .map((r) =>
            renderPickCard(
              r,
              s.picked5.includes(r.id),
              `${esc(r.cuisine)} &middot; ${esc(r.location)}`,
              ""
            )
          )
          .join("")}
      </div>`;
    }

    if (s.step === 2) {
      const contenders = s.picked5.map((id) => byId.get(id)).filter(Boolean);
      return `<div class="handoff-banner">Pass the screen to Person 2! Narrow these ${contenders.length} down to ${keepCount}.</div>
      <div class="step-header">
        <div>
          <h2 class="step-title">Step 2: Person 2 keeps ${keepCount}</h2>
          <p class="step-subtitle">Selected ${s.kept3.length} of ${keepCount}.</p>
        </div>
        <div style="display:flex;gap:8px">
          <button type="button" class="btn btn-secondary" id="reset-531-btn">Start Over</button>
          <button type="button" class="btn btn-primary" id="next-531-btn" ${s.kept3.length !== keepCount ? "disabled" : ""}>
            Lock In ${keepCount} &rarr;
          </button>
        </div>
      </div>
      <div class="pick-grid">
        ${contenders
          .map((r) =>
            renderPickCard(
              r,
              s.kept3.includes(r.id),
              `${esc(r.diningStyle)} &middot; ${esc(r.cuisine)} &middot; ${esc(r.location)}`,
              ""
            )
          )
          .join("")}
      </div>`;
    }

    // Step 3: Person 1 picks final winner
    const finalists = s.kept3.map((id) => byId.get(id)).filter(Boolean);
    return `<div class="handoff-banner">Pass back to Person 1! Tap tonight's winner from the final ${finalists.length}.</div>
      <div class="step-header">
        <div>
          <h2 class="step-title">Step 3: Pick the Winner</h2>
          <p class="step-subtitle">Tap one spot below to crown tonight's dinner.</p>
        </div>
        <button type="button" class="btn btn-secondary" id="reset-531-btn">Start Over</button>
      </div>
      <div class="pick-grid">
        ${finalists
          .map((r) =>
            renderPickCard(
              r,
              false,
              `${esc(r.diningStyle)} &middot; ${esc(r.cuisine)} &middot; ${esc(r.location)}`,
              r.notes || ""
            )
          )
          .join("")}
      </div>`;
  }

  function renderBracketStage(pool, byId, state, ds) {
    const b = ds.bracket;
    if (pool.length < 2) {
      return `<div class="spotlight-card">
        <h2 class="spotlight-name">Need at least 2 spots</h2>
        <p class="spotlight-meta">Widen your filters to run a Head-to-Head Bracket.</p>
      </div>`;
    }

    if (!b.rounds.length && !b.championId) {
      App.Decider.startBracket(pool, b.size);
    }

    const sizes = [4, 8, 16].filter((n) => n <= pool.length);
    const sizeButtons = sizes
      .map(
        (n) => `<button type="button" class="bias-pill${b.size === n ? " is-active" : ""}" data-bracket-size="${n}">${n}-Spot Bracket</button>`
      )
      .join("");

    if (b.championId && byId.has(b.championId)) {
      const champ = byId.get(b.championId);
      return `<div class="spin-controls">
        <div class="bias-pills">${sizeButtons}</div>
        <button type="button" class="btn btn-secondary" id="restart-bracket-btn">New Bracket</button>
      </div>
      <div class="spotlight-card">
        <div class="spotlight-media">
          <img src="${esc(champ.photo)}" alt="${esc(champ.name)}" class="spotlight-photo" />
          ${logoBadgeHtml(champ, "logo-lg spotlight-logo")}
        </div>
        <div class="spotlight-kicker">Bracket Champion</div>
        <h2 class="spotlight-name">${esc(champ.name)}</h2>
        <div class="spotlight-meta">${esc(champ.diningStyle)} &middot; ${esc(champ.cuisine)} &middot; ${esc(champ.location)} &middot; ${App.Filters.priceSymbols(champ.priceTier)}</div>
        ${champ.notes ? `<p style="color:var(--ink-walnut)">${esc(champ.notes)}</p>` : ""}
        <div class="spotlight-actions">
          <button type="button" class="btn btn-primary" data-open-id="${esc(champ.id)}">Open Details</button>
          <button type="button" class="btn btn-secondary" id="restart-bracket-btn-2">Play New Bracket</button>
        </div>
      </div>`;
    }

    const round = b.rounds[b.currentRoundIdx];
    const match = round && round[b.currentMatchIdx];
    const a = match && byId.get(match.aId);
    const opp = match && byId.get(match.bId);
    if (!a || !opp) {
      App.Decider.startBracket(pool, b.size);
      return renderBracketStage(pool, byId, state, ds);
    }

    const rLabel = App.Decider.roundLabel(round.length);
    return `<div class="spin-controls">
      <div class="bias-pills">${sizeButtons}</div>
      <div style="display:flex;gap:8px">
        <button type="button" class="btn btn-secondary" id="undo-bracket-btn" ${!b.history.length ? "disabled" : ""}>Undo</button>
        <button type="button" class="btn btn-secondary" id="restart-bracket-btn">Reshuffle</button>
      </div>
    </div>
    <div class="step-header" style="margin-bottom:8px">
      <div>
        <h2 class="step-title">${esc(rLabel)} &middot; Match ${b.currentMatchIdx + 1} of ${round.length}</h2>
        <p class="step-subtitle">Tap the restaurant you'd rather go to tonight.</p>
      </div>
    </div>
    <div class="vs-arena">
      ${[a, opp]
        .map((c, idx) => {
          const rec = App.Filters.getRecencyInfo(c, state.meta);
          const card = `<button type="button" class="vs-card" data-bracket-win="${esc(c.id)}">
            <div>
              <div class="vs-media">
                <img src="${esc(c.photo)}" alt="${esc(c.name)}" class="vs-photo" />
                ${logoBadgeHtml(c, "logo-sm vs-logo")}
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
                <span class="${statusTagClass(c.status, c.permanentlyClosed)}">${esc(c.status)}</span>
                <span class="price-badge">${App.Filters.priceSymbols(c.priceTier)}</span>
              </div>
              <h3>${esc(c.name)}</h3>
              <div style="color:var(--ink-walnut);margin-bottom:10px">${esc(c.diningStyle)} &middot; ${esc(c.cuisine)}</div>
              <div style="font-size:13.5px;color:var(--ink-muted)">${esc(c.location)} &middot; ${esc(rec.label)}</div>
              ${c.notes ? `<p style="font-size:13.5px;color:var(--ink-walnut);margin-top:10px">${esc(c.notes)}</p>` : ""}
            </div>
            <div style="margin-top:16px;font-weight:700;color:var(--accent-terracotta)">Choose ${esc(c.name)} &rarr;</div>
          </button>`;
          return idx === 0 ? card + '<div class="vs-badge">vs</div>' : card;
        })
        .join("")}
    </div>`;
  }

  function renderInsights(container, state) {
    const data = App.Insights.computeInsights(state.restaurants, state.meta, state.dayOfWeekInsights);
    const k = data.kpis;
    const dow = data.dowInsights;

    let dowSectionHtml = "";
    if (dow) {
      const ov = dow.overall;
      const maxDayCount = Math.max(...dow.trueDateBaseline.days.map((d) => d.count), 1);

      dowSectionHtml = `<section class="insight-panel">
        <h2>Day-of-Week Dining Rhythm</h2>
        <p class="insight-lead">
          Adjusted for Fidelity Credit Card business-day posting lag (where Fri&ndash;Sat charges batch-post Monday and Sunday charges post Mon/Tue, leaving zero Sat/Sun raw postings from 2017&ndash;2026). Across <strong>${ov.totalTx.toLocaleString()}</strong> Dining Out transactions:
        </p>

        <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:700;margin-bottom:4px">
          <span style="color:var(--accent-terracotta)">Weekend (Fri&ndash;Sun): ${ov.weekendPct}% (${ov.weekendTx.toLocaleString()} tx &middot; avg ${fmtCurrency(ov.avgWeekendSpend)})</span>
          <span style="color:var(--accent-forest)">Weekday (Mon&ndash;Thu): ${ov.weekdayPct}% (${ov.weekdayTx.toLocaleString()} tx &middot; avg ${fmtCurrency(ov.avgWeekdaySpend)})</span>
        </div>
        <div class="split-bar-track">
          <div class="split-bar-weekend" style="width:${ov.weekendPct}%"></div>
          <div class="split-bar-weekday" style="width:${ov.weekdayPct}%"></div>
        </div>

        <div style="margin-top:16px;font-size:12.5px;font-weight:700;color:var(--ink-walnut)">
          True-Date Baseline (${dow.trueDateBaseline.totalTx} Chase, Amex &amp; 2015 Fidelity transactions with exact purchase dates):
        </div>
        <div class="dow-mini-grid">
          ${dow.trueDateBaseline.days
            .map((d) => {
              const h = Math.max(10, Math.round((d.count / maxDayCount) * 62));
              const wknd = ["Fri", "Sat", "Sun"].includes(d.day) ? " is-weekend" : "";
              return `<div class="dow-col${wknd}">
                <div class="dow-col-pct">${d.pct}%</div>
                <div class="dow-col-bar" style="height:${h}px"></div>
                <div class="dow-col-label">${d.day}</div>
              </div>`;
            })
            .join("")}
        </div>

        <table class="breakdown-table" style="margin-top:16px">
          <thead>
            <tr>
              <th>Dining Style</th>
              <th>Matched Visits</th>
              <th>Weekend (Fri&ndash;Sun)</th>
              <th>Weekday (Mon&ndash;Thu)</th>
            </tr>
          </thead>
          <tbody>
            ${dow.byDiningStyle
              .map(
                (s) => `<tr>
                  <td><strong>${esc(s.diningStyle)}</strong></td>
                  <td>${s.totalMatched.toLocaleString()}</td>
                  <td>
                    <span class="mini-bar-wrap"><span class="mini-bar-fill" style="width:${s.weekendPct}%"></span></span>
                    ${s.weekendPct}%
                  </td>
                  <td>${s.weekdayPct}%</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </section>`;
    }

    container.innerHTML = `<div class="insights-stack">
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Tracked Favorites</div>
          <div class="kpi-value">${k.totalFavs}</div>
          <div class="kpi-sub">${k.activeRegulars} Regulars &middot; ${k.occasional} Occasional &middot; ${k.pastFavorites} Past</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Want to Try</div>
          <div class="kpi-value">${k.wantToTryCount}</div>
          <div class="kpi-sub">Untried spots on deck</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">All-Time Visits</div>
          <div class="kpi-value">${k.totalAllVisits.toLocaleString()}</div>
          <div class="kpi-sub">${k.totalRecentVisits} in last 2 yrs (${k.recentShare.toFixed(1)}%)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Overall Avg / Visit</div>
          <div class="kpi-value">${fmtCurrency(k.avgSpend)}</div>
          <div class="kpi-sub">Across ${k.totalFavs} tracked favorites</div>
        </div>
      </div>

      ${dowSectionHtml}

      <div class="highlights-grid">
        <section class="insight-panel">
          <h2>Breakdown by Dining Style</h2>
          <table class="breakdown-table">
            <thead>
              <tr><th>Style</th><th>Spots</th><th>Visits</th><th>Avg / Visit</th></tr>
            </thead>
            <tbody>
              ${data.byStyle
                .map(
                  (row) => `<tr>
                    <td><strong>${esc(row.label)}</strong></td>
                    <td>${row.count}</td>
                    <td>${row.visits.toLocaleString()}</td>
                    <td>${fmtCurrency(row.avg)}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </section>

        <section class="insight-panel">
          <h2>Breakdown by Status</h2>
          <table class="breakdown-table">
            <thead>
              <tr><th>Status</th><th>Spots</th><th>Visits (2 Yrs)</th><th>Avg / Visit</th></tr>
            </thead>
            <tbody>
              ${data.byStatus
                .map(
                  (row) => `<tr>
                    <td><strong>${esc(row.label)}</strong></td>
                    <td>${row.count}</td>
                    <td>${row.visits.toLocaleString()} (${row.recent})</td>
                    <td>${fmtCurrency(row.avg)}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </section>
      </div>

      <div class="highlights-grid">
        <section class="insight-panel">
          <h2>Top Weeknight Go-Tos</h2>
          <p class="insight-lead">Spots you actually visit Mon&ndash;Thu.</p>
          <ul class="highlight-list">
            ${data.highlights.topWeeknight
              .map(
                (r) => `<li><button type="button" class="highlight-item" data-open-id="${esc(r.id)}">
                  <span><strong>${esc(r.name)}</strong><br><small style="color:var(--ink-muted)">${esc(r.cuisine)}</small></span>
                  <span style="font-weight:700;color:var(--accent-forest)">${r.dowStats.weekdayPct}% wkdy</span>
                </button></li>`
              )
              .join("")}
          </ul>
        </section>

        <section class="insight-panel">
          <h2>Top Weekend Rituals</h2>
          <p class="insight-lead">Regular spots dominated by Fri&ndash;Sun visits.</p>
          <ul class="highlight-list">
            ${data.highlights.topWeekend
              .map(
                (r) => `<li><button type="button" class="highlight-item" data-open-id="${esc(r.id)}">
                  <span><strong>${esc(r.name)}</strong><br><small style="color:var(--ink-muted)">${esc(r.peakHint)}</small></span>
                  <span style="font-weight:700;color:var(--accent-terracotta)">${r.dowStats.weekendPct}% wknd</span>
                </button></li>`
              )
              .join("")}
          </ul>
        </section>

        <section class="insight-panel">
          <h2>Most Overdue Favorites</h2>
          <p class="insight-lead">High-visit classics you haven't visited lately.</p>
          <ul class="highlight-list">
            ${data.highlights.mostOverdue
              .map(
                ({ r, info }) => `<li><button type="button" class="highlight-item" data-open-id="${esc(r.id)}">
                  <span><strong>${esc(r.name)}</strong><br><small style="color:var(--ink-muted)">${r.allTimeVisits} all-time visits</small></span>
                  <span style="font-weight:600;color:var(--accent-terracotta-dark)">${esc(info.label)}</span>
                </button></li>`
              )
              .join("")}
          </ul>
        </section>
      </div>
    </div>`;
  }

  function renderDetailDrawer(container, r, state) {
    if (!r) {
      container.innerHTML = "";
      return;
    }
    const isFav = r.list === "favorite";
    const rec = App.Filters.getRecencyInfo(r, state.meta);

    const starButtons = [1, 2, 3, 4, 5]
      .map(
        (n) => `<button type="button" class="star-btn${(r.rating || 0) >= n ? " is-lit" : ""}" data-rate="${n}" aria-label="Rate ${n} stars">&#9733;</button>`
      )
      .join("");

    const dowBlock = r.dowStats
      ? `<div class="drawer-section">
          <h3>When You Usually Go (${r.dowStats.matchedVisits} matched transactions)</h3>
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700">
            <span style="color:var(--accent-terracotta)">Weekend (Fri&ndash;Sun): ${r.dowStats.weekendPct}%</span>
            <span style="color:var(--accent-forest)">Weekday (Mon&ndash;Thu): ${r.dowStats.weekdayPct}%</span>
          </div>
          <div class="split-bar-track">
            <div class="split-bar-weekend" style="width:${r.dowStats.weekendPct}%"></div>
            <div class="split-bar-weekday" style="width:${r.dowStats.weekdayPct}%"></div>
          </div>
          <div style="font-size:12.5px;color:var(--ink-walnut)">Pattern: <strong>${esc(r.peakHint)}</strong></div>
        </div>`
      : "";

    const favHistoryBlock = isFav
      ? `<div class="drawer-section">
          <h3>Visit &amp; Spend History</h3>
          <div class="stats-grid-2">
            <div class="stat-box"><div class="stat-box-label">Avg Spend / Visit</div><div class="stat-box-val">${fmtCurrency(r.avgSpend)}</div></div>
            <div class="stat-box"><div class="stat-box-label">All-Time Visits</div><div class="stat-box-val">${r.allTimeVisits ?? "—"}</div></div>
            <div class="stat-box"><div class="stat-box-label">Visits (Last 2 Yrs)</div><div class="stat-box-val">${r.visitsLast2Yrs ?? "—"}</div></div>
            <div class="stat-box"><div class="stat-box-label">First Visit</div><div class="stat-box-val">${esc(App.Filters.formatYearMonth(r.firstVisit))}</div></div>
            <div class="stat-box">
              <div class="stat-box-label">Last Visit</div>
              <div class="stat-box-val">${esc(r.lastVisitDate ? formatExactDate(r.lastVisitDate) : rec.label)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px">
            <input type="month" id="drawer-last-visit-input" value="${esc(r.lastVisit || "")}" style="padding:6px 10px;border:1px solid var(--border-sand);border-radius:var(--radius-sm);background:var(--bg-linen);font-size:13px" aria-label="Update Last Visit Month" />
            <button type="button" class="btn btn-secondary btn-sm" id="drawer-went-now-btn">Went This Month</button>
          </div>
        </div>`
      : `<div class="drawer-section">
          <h3>Want to Try Details</h3>
          <div class="stats-grid-2">
            <div class="stat-box"><div class="stat-box-label">Recommended By</div><div class="stat-box-val" style="font-size:14px">${esc(r.recommendedBy || "—")}</div></div>
            <div class="stat-box"><div class="stat-box-label">Occasion / Vibe</div><div class="stat-box-val" style="font-size:14px">${esc(r.occasionVibe || "—")}</div></div>
          </div>
        </div>`;

    const statusControl = isFav
      ? `<label class="field">
          <span>Status</span>
          <select id="drawer-status-select">
            <option value="Active Regular" ${r.status === "Active Regular" ? "selected" : ""}>Active Regular</option>
            <option value="Occasional" ${r.status === "Occasional" ? "selected" : ""}>Occasional</option>
            <option value="Past Favorite" ${r.status === "Past Favorite" ? "selected" : ""}>Past Favorite</option>
          </select>
        </label>`
      : `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <label class="checkbox-row" style="margin:0">
            <input type="checkbox" id="drawer-tried-check" ${r.tried ? "checked" : ""} />
            <span><strong>Tried?</strong> (mark visited)</span>
          </label>
          <button type="button" class="btn btn-accent-outline btn-sm" id="drawer-promote-btn">Move to Favorites</button>
        </div>
        <label class="field" style="margin-top:10px">
          <span>Estimated Price Tier</span>
          <select id="drawer-price-select">
            <option value="1" ${r.priceTier === 1 ? "selected" : ""}>$ — Casual (Under $35)</option>
            <option value="2" ${r.priceTier === 2 ? "selected" : ""}>$$ — Moderate ($35–$79)</option>
            <option value="3" ${r.priceTier === 3 ? "selected" : ""}>$$$ — Upscale ($80–$149)</option>
            <option value="4" ${r.priceTier === 4 ? "selected" : ""}>$$$$ — Special Occasion ($150+)</option>
          </select>
        </label>`;

    container.innerHTML = `
      <div class="drawer-media">
        <img src="${esc(r.photo)}" alt="${esc(r.name)}" class="drawer-photo" />
        ${logoBadgeHtml(r, "logo-md drawer-logo")}
      </div>

      <div class="drawer-header">
        <div>
          <h2 id="drawer-title" class="drawer-title">${esc(r.name)}</h2>
          <div style="color:var(--ink-walnut);font-size:14px">
            ${esc(r.diningStyle)} &middot; ${esc(r.cuisine)} &middot; ${esc(r.location)}
            ${r.website ? ` &middot; <a href="${esc(r.website)}" target="_blank" rel="noopener noreferrer" class="link-btn" style="padding:0">Website</a>` : ""}
          </div>
        </div>
        <button type="button" class="icon-close" id="close-drawer-btn" aria-label="Close">&times;</button>
      </div>

      <div class="spot-tags">
        <span class="${statusTagClass(r.status, r.permanentlyClosed)}">${esc(r.permanentlyClosed ? "Permanently Closed" : r.status)}</span>
        <span class="price-badge">${r.priceEstimated ? "~" : ""}${App.Filters.priceSymbols(r.priceTier)}</span>
        ${dayTagHtml(r)}
      </div>

      <div class="drawer-section">
        <h3>My Rating &amp; Status</h3>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px">
          <div class="star-picker" role="group" aria-label="My Rating">${starButtons}</div>
          ${r.rating ? '<button type="button" class="link-btn" id="clear-rating-btn">Clear rating</button>' : ""}
        </div>
        ${statusControl}
        <label class="checkbox-row" style="margin-top:12px;margin-bottom:0">
          <input type="checkbox" id="drawer-closed-check" ${r.permanentlyClosed ? "checked" : ""} />
          <span><strong>Permanently Closed</strong> (hide from active picks &amp; Browse)</span>
        </label>
      </div>

      <div class="drawer-section">
        <h3>How &amp; When We Use It</h3>
        <div class="drawer-habit-group">
          <div class="drawer-habit-label">Service</div>
          <div class="drawer-habit-pills">
            ${["Takeout", "Delivery", "Dine-In"]
              .map(
                (m) =>
                  `<button type="button" class="habit-pill-sm${(r.serviceModes || []).includes(m) ? " is-active" : ""}" data-drawer-habit="serviceModes" data-habit-val="${esc(m)}">${esc(m)}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="drawer-habit-group">
          <div class="drawer-habit-label">Meal</div>
          <div class="drawer-habit-pills">
            ${["Breakfast", "Lunch", "Dinner", "Snack"]
              .map(
                (m) =>
                  `<button type="button" class="habit-pill-sm${(r.meals || []).includes(m) ? " is-active" : ""}" data-drawer-habit="meals" data-habit-val="${esc(m)}">${esc(m)}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="drawer-habit-group">
          <div class="drawer-habit-label">Where</div>
          <div class="drawer-habit-pills">
            ${["Home", "While Traveling"]
              .map(
                (m) =>
                  `<button type="button" class="habit-pill-sm${(r.contexts || []).includes(m) ? " is-active" : ""}" data-drawer-habit="contexts" data-habit-val="${esc(m)}">${esc(m)}</button>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="drawer-section">
        <h3>Go-To Dishes / Notes</h3>
        <textarea id="drawer-notes-input" rows="3" style="width:100%;padding:10px;border:1px solid var(--border-sand);border-radius:var(--radius-sm);background:var(--bg-linen)" placeholder="Add favorite dishes, parking tips, or thoughts...">${esc(r.notes || "")}</textarea>
        <div style="display:flex;justify-content:flex-end;margin-top:8px">
          <button type="button" class="btn btn-primary btn-sm" id="save-notes-btn">Save Notes</button>
        </div>
      </div>

      ${dowBlock}
      ${favHistoryBlock}
    `;
  }

  App.Render = {
    renderMoodStrip,
    renderFilterDropdowns,
    renderBrowseGrid,
    renderDecide,
    renderInsights,
    renderDetailDrawer,
  };
})((window.EatApp = window.EatApp || {}));
