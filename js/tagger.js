(function (App) {
  "use strict";

  const { state } = App.State;

  const SERVICE_OPTIONS = [
    { val: "Takeout", key: "1" },
    { val: "Delivery", key: "2" },
    { val: "Dine-In", key: "3" },
  ];
  const MEAL_OPTIONS = [
    { val: "Breakfast", key: "4" },
    { val: "Lunch", key: "5" },
    { val: "Dinner", key: "6" },
    { val: "Snack", key: "7" },
  ];
  const CONTEXT_OPTIONS = [
    { val: "Home", key: "8" },
    { val: "While Traveling", key: "9" },
  ];

  const ui = {
    sortBy: "visits2yr",
    deckMode: "all", // 'all' | 'unreviewed'
    currentId: null,
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2200);
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getSortedAll() {
    const copy = state.restaurants.slice();
    if (ui.sortBy === "name") {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    } else if (ui.sortBy === "visitsAll") {
      copy.sort(
        (a, b) =>
          (b.allTimeVisits ?? -1) - (a.allTimeVisits ?? -1) ||
          (b.visitsLast2Yrs ?? -1) - (a.visitsLast2Yrs ?? -1) ||
          a.name.localeCompare(b.name)
      );
    } else {
      // Most Popular (Last 2 Yrs), then All-Time, then Want to Try alphabetically
      copy.sort(
        (a, b) =>
          (b.visitsLast2Yrs ?? -1) - (a.visitsLast2Yrs ?? -1) ||
          (b.allTimeVisits ?? -1) - (a.allTimeVisits ?? -1) ||
          a.name.localeCompare(b.name)
      );
    }
    return copy;
  }

  function getDeck() {
    const sorted = getSortedAll();
    if (ui.deckMode === "unreviewed") {
      return sorted.filter((r) => !r.attributesReviewed);
    }
    return sorted;
  }

  function ensureValidCurrent(deck) {
    if (!deck.length) {
      ui.currentId = null;
      return;
    }
    if (!ui.currentId || !deck.some((r) => r.id === ui.currentId)) {
      ui.currentId = deck[0].id;
    }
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
        <img src="${esc(r.logo)}" alt="" class="logo-img" />
      </span>`;
    }
    return `<span class="logo-badge logo-monogram ${sizeClass}" aria-hidden="true">${esc(getMonogram(r.name))}</span>`;
  }

  function renderProgress() {
    const total = state.restaurants.length;
    const reviewed = state.restaurants.filter((r) => r.attributesReviewed).length;
    const closedCount = state.restaurants.filter((r) => r.permanentlyClosed).length;
    const pct = total ? Math.round((100 * reviewed) / total) : 0;
    document.getElementById("tagger-progress-text").textContent =
      closedCount > 0 ? `${reviewed} / ${total} reviewed · ${closedCount} closed` : `${reviewed} / ${total} reviewed`;
    document.getElementById("tagger-progress-pct").textContent = `${pct}%`;
    document.getElementById("tagger-progress-fill").style.width = `${pct}%`;

    document.getElementById("deck-all-btn").textContent = `All Spots (${total})`;
    document.getElementById("deck-unreviewed-btn").textContent = `Needs Review (${total - reviewed})`;
    document.getElementById("deck-all-btn").classList.toggle("is-active", ui.deckMode === "all");
    document.getElementById("deck-unreviewed-btn").classList.toggle("is-active", ui.deckMode === "unreviewed");
  }

  function renderJumpSelect(sortedAll) {
    const sel = document.getElementById("tagger-jump");
    sel.innerHTML =
      '<option value="">Jump to restaurant...</option>' +
      sortedAll
        .map((r, idx) => {
          const mark = r.permanentlyClosed ? "✕ " : r.attributesReviewed ? "✓ " : "";
          return `<option value="${esc(r.id)}">${idx + 1}. ${mark}${esc(r.name)}</option>`;
        })
        .join("");
    if (ui.currentId && sortedAll.some((r) => r.id === ui.currentId)) {
      sel.value = ui.currentId;
    }
  }

  function renderToggleGroup(title, field, options, activeValues) {
    return `<div class="tagger-group">
      <div class="tagger-group-label">${esc(title)}</div>
      <div class="tagger-pills">
        ${options
          .map((opt) => {
            const active = activeValues.includes(opt.val);
            return `<button type="button" class="habit-pill${active ? " is-active" : ""}" data-toggle-field="${field}" data-toggle-val="${esc(opt.val)}">
              <span class="habit-key">${opt.key}</span>
              <span class="habit-check" aria-hidden="true">${active ? "&#10003;" : "+"}</span>
              <span>${esc(opt.val)}</span>
            </button>`;
          })
          .join("")}
      </div>
    </div>`;
  }

  function renderCard(deck) {
    const mount = document.getElementById("tagger-card-mount");
    const total = state.restaurants.length;
    const reviewed = state.restaurants.filter((r) => r.attributesReviewed).length;

    if (!deck.length) {
      mount.innerHTML = `<div class="tagger-card tagger-complete">
        <div class="spotlight-kicker">All Caught Up</div>
        <h2 class="spotlight-name">All ${total} Restaurants Reviewed!</h2>
        <p class="spotlight-meta">Your selections are saved and synced live with your Dining Guide filters.</p>
        <div class="spotlight-actions">
          <button type="button" class="btn btn-primary" id="switch-all-deck-btn">Browse All ${total} Spots</button>
          <a href="index.html" class="btn btn-secondary">Back to Dining Guide</a>
        </div>
      </div>`;
      return;
    }

    const idx = deck.findIndex((r) => r.id === ui.currentId);
    const r = deck[idx >= 0 ? idx : 0];
    const popLabel =
      r.list === "favorite"
        ? `${r.visitsLast2Yrs ?? 0} visits in 2 yrs · ${r.allTimeVisits ?? 0} all-time`
        : "Want to Try";
    const priceLabel = App.Filters.priceSymbols(r.priceTier);
    const completeBanner =
      reviewed === total
        ? `<div class="handoff-banner" style="margin-bottom:14px">All ${total} spots reviewed! You can keep tweaking any spot or return to the Dining Guide.</div>`
        : "";

    const statusBadge = r.permanentlyClosed
      ? `<span class="tag tag-status-closed">Permanently Closed</span>`
      : `<span class="${r.attributesReviewed ? "tag tag-status-regular" : "tag tag-status-occasional"}">${
          r.attributesReviewed ? "&#10003; Reviewed" : "Best Guess &mdash; Needs Review"
        }</span>`;

    const bodyOrClosed = r.permanentlyClosed
      ? `<div class="closed-banner">
          <div>
            <strong>Marked Permanently Closed</strong>
            <p>Hidden from active Browse &amp; Help Us Decide picks, while preserving historical visits &amp; spend.</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="toggle-closed-card-btn">Reopen</button>
        </div>`
      : `${
          r.guessReason
            ? `<div class="guess-callout"><strong>Why this guess:</strong> ${esc(r.guessReason)}</div>`
            : ""
        }
        <div class="tagger-groups">
          ${renderToggleGroup("How we get it (Service)", "serviceModes", SERVICE_OPTIONS, r.serviceModes || [])}
          ${renderToggleGroup("When we eat it (Meals)", "meals", MEAL_OPTIONS, r.meals || [])}
          ${renderToggleGroup("Context (Where)", "contexts", CONTEXT_OPTIONS, r.contexts || [])}
        </div>`;

    mount.innerHTML = `${completeBanner}
    <div class="tagger-card${r.permanentlyClosed ? " is-closed-card" : ""}">
      <div class="tagger-media">
        <img src="${esc(r.photo)}" alt="${esc(r.name)}" class="tagger-photo" />
        ${logoBadgeHtml(r, "logo-lg tagger-logo-overlay")}
      </div>

      <div class="tagger-card-top">
        <span class="tagger-counter">#${idx + 1} of ${deck.length}</span>
        ${statusBadge}
      </div>

      <div class="tagger-hero">
        <h2 class="tagger-title">${esc(r.name)}</h2>
        <div class="tagger-subtitle">
          ${esc(r.diningStyle)} &middot; ${esc(r.cuisine)} &middot; ${esc(r.location)} &middot; ${priceLabel}
          ${r.website ? ` &middot; <a href="${esc(r.website)}" target="_blank" rel="noopener noreferrer" class="link-btn" style="padding:0">Website</a>` : ""}
        </div>
        <div class="tagger-pop-line">
          <span>${esc(popLabel)}</span>
          <span>&middot;</span>
          <span>${esc(r.status)}</span>
          ${r.peakHint ? `<span>&middot;</span><span>${esc(r.peakHint)}</span>` : ""}
        </div>
      </div>

      ${bodyOrClosed}

      <div class="tagger-nav">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-secondary" id="prev-card-btn" ${deck.length <= 1 ? "disabled" : ""}>
            &larr; Previous
          </button>
          <button type="button" class="btn ${r.permanentlyClosed ? "btn-secondary" : "btn-closed-outline"}" id="toggle-closed-card-btn">
            ${r.permanentlyClosed ? "Reopen Spot" : "Mark Permanently Closed"}
          </button>
        </div>
        <div class="tagger-nav-right">
          <button type="button" class="btn btn-ghost" id="skip-card-btn" ${deck.length <= 1 ? "disabled" : ""}>
            Skip
          </button>
          <button type="button" class="btn btn-primary" id="confirm-next-btn">
            Confirm &amp; Next &rarr;
          </button>
        </div>
      </div>

      <div class="shortcut-strip">
        Shortcuts: Keys <strong>1–9</strong> toggle pills &middot; <strong>C</strong> Permanently Closed &middot; <strong>Enter</strong> / <strong>&rarr;</strong> Confirm &amp; Next &middot; <strong>&larr;</strong> Previous
      </div>
    </div>`;
  }

  function renderMatrix(sortedAll) {
    const tbody = document.getElementById("tagger-matrix-body");
    tbody.innerHTML = sortedAll
      .map((r) => {
        const activeRow = r.id === ui.currentId ? " is-current-row" : "";
        const closedRow = r.permanentlyClosed ? " is-closed-row" : "";
        const visits =
          r.list === "favorite" ? `${r.visitsLast2Yrs ?? 0} / ${r.allTimeVisits ?? 0}` : "WTT";
        const renderChips = (arr, cls) =>
          (arr || []).map((v) => `<span class="chip-xs ${cls}">${esc(v)}</span>`).join("");

        return `<tr class="tagger-row${activeRow}${closedRow}" data-jump-id="${esc(r.id)}">
          <td>
            <span class="rev-dot${r.permanentlyClosed ? " is-closed" : r.attributesReviewed ? " is-done" : ""}" title="${r.permanentlyClosed ? "Permanently Closed" : r.attributesReviewed ? "Reviewed" : "Needs review"}">
              ${r.permanentlyClosed ? "&times;" : r.attributesReviewed ? "&#10003;" : "&#9675;"}
            </span>
          </td>
          <td>
            <div class="matrix-name-cell">
              ${logoBadgeHtml(r, "logo-xs")}
              <div>
                <strong>${esc(r.name)}</strong>
                ${r.permanentlyClosed ? ' <span class="chip-xs chip-closed">Closed</span>' : ""}
                <br><small style="color:var(--ink-muted)">${esc(r.cuisine)} &middot; ${esc(r.location)}</small>
              </div>
            </div>
          </td>
          <td>${esc(visits)}</td>
          <td>${r.permanentlyClosed ? '<span style="color:var(--ink-muted)">—</span>' : `<div class="chip-row">${renderChips(r.serviceModes, "chip-service")}</div>`}</td>
          <td>${r.permanentlyClosed ? '<span style="color:var(--ink-muted)">—</span>' : `<div class="chip-row">${renderChips(r.meals, "chip-meal")}</div>`}</td>
          <td>${r.permanentlyClosed ? '<span style="color:var(--ink-muted)">—</span>' : `<div class="chip-row">${renderChips(r.contexts, "chip-ctx")}</div>`}</td>
        </tr>`;
      })
      .join("");
  }

  function renderAll() {
    const sortedAll = getSortedAll();
    const deck = getDeck();
    ensureValidCurrent(deck);
    renderProgress();
    renderJumpSelect(sortedAll);
    renderCard(deck);
    renderMatrix(sortedAll);
  }

  function toggleHabit(field, value) {
    const cur = state.restaurants.find((r) => r.id === ui.currentId);
    if (!cur) return;
    const arr = (cur[field] || []).slice();
    const idx = arr.indexOf(value);
    if (idx >= 0) {
      if (arr.length === 1) {
        showToast("Keep at least one option selected");
        return;
      }
      arr.splice(idx, 1);
    } else {
      arr.push(value);
    }
    App.State.updateRestaurant(cur.id, { [field]: arr });
    renderAll();
  }

  function stepCard(delta) {
    const deck = getDeck();
    if (!deck.length) return;
    const idx = deck.findIndex((r) => r.id === ui.currentId);
    const nextIdx = (idx + delta + deck.length) % deck.length;
    ui.currentId = deck[nextIdx].id;
    renderAll();
  }

  function confirmAndNext() {
    const deck = getDeck();
    if (!deck.length || !ui.currentId) return;
    const idx = deck.findIndex((r) => r.id === ui.currentId);
    const nextCandidate = deck[(idx + 1) % deck.length];
    const currentId = ui.currentId;

    App.State.updateRestaurant(currentId, { attributesReviewed: true });

    const nextDeck = getDeck();
    if (!nextDeck.length) {
      ui.currentId = null;
    } else if (ui.deckMode === "unreviewed") {
      // Pick the item that followed currentId, or first unreviewed
      ui.currentId = nextDeck.some((r) => r.id === nextCandidate.id)
        ? nextCandidate.id
        : nextDeck[0].id;
    } else {
      ui.currentId = nextCandidate.id;
    }
    renderAll();
  }

  function downloadCsv() {
    const content = App.State.exportCsv("favorite");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "favorite_restaurants_tagged.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Downloaded Favorite Restaurants CSV with habit tags");
  }

  function toggleClosed() {
    const cur = state.restaurants.find((r) => r.id === ui.currentId);
    if (!cur) return;
    const nextClosed = !cur.permanentlyClosed;
    App.State.updateRestaurant(cur.id, {
      permanentlyClosed: nextClosed,
      attributesReviewed: true,
    });
    showToast(nextClosed ? `${cur.name} marked permanently closed` : `${cur.name} reopened`);
    renderAll();
  }

  function bindEvents() {
    document.querySelector(".tagger-deck-tabs").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-deck-mode]");
      if (!btn) return;
      ui.deckMode = btn.dataset.deckMode;
      renderAll();
    });

    document.getElementById("tagger-sort").addEventListener("change", (e) => {
      ui.sortBy = e.target.value;
      const deck = getDeck();
      if (deck.length) ui.currentId = deck[0].id;
      renderAll();
    });

    document.getElementById("tagger-jump").addEventListener("change", (e) => {
      const id = e.target.value;
      if (!id) return;
      const target = state.restaurants.find((r) => r.id === id);
      if (target && target.attributesReviewed && ui.deckMode === "unreviewed") {
        ui.deckMode = "all";
      }
      ui.currentId = id;
      renderAll();
    });

    document.getElementById("tagger-card-mount").addEventListener("click", (e) => {
      const toggleBtn = e.target.closest("[data-toggle-field]");
      if (toggleBtn) {
        toggleHabit(toggleBtn.dataset.toggleField, toggleBtn.dataset.toggleVal);
        return;
      }
      if (e.target.id === "prev-card-btn") {
        stepCard(-1);
      } else if (e.target.id === "skip-card-btn") {
        stepCard(1);
      } else if (e.target.id === "confirm-next-btn") {
        confirmAndNext();
      } else if (e.target.id === "toggle-closed-card-btn") {
        toggleClosed();
      } else if (e.target.id === "switch-all-deck-btn") {
        ui.deckMode = "all";
        renderAll();
      }
    });

    document.getElementById("tagger-matrix-body").addEventListener("click", (e) => {
      const row = e.target.closest("[data-jump-id]");
      if (!row) return;
      const id = row.dataset.jumpId;
      const target = state.restaurants.find((r) => r.id === id);
      if (target && target.attributesReviewed && ui.deckMode === "unreviewed") {
        ui.deckMode = "all";
      }
      ui.currentId = id;
      renderAll();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.getElementById("tagger-export-btn").addEventListener("click", downloadCsv);

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

      const keyMap = {
        "1": ["serviceModes", "Takeout"],
        "2": ["serviceModes", "Delivery"],
        "3": ["serviceModes", "Dine-In"],
        "4": ["meals", "Breakfast"],
        "5": ["meals", "Lunch"],
        "6": ["meals", "Dinner"],
        "7": ["meals", "Snack"],
        "8": ["contexts", "Home"],
        "9": ["contexts", "While Traveling"],
      };
      if (keyMap[e.key]) {
        e.preventDefault();
        toggleHabit(keyMap[e.key][0], keyMap[e.key][1]);
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        confirmAndNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepCard(-1);
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        toggleClosed();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindEvents();
    renderAll();
  });
})((window.EatApp = window.EatApp || {}));
