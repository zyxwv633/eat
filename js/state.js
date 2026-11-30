(function (App) {
  "use strict";

  const STORAGE_KEY = "eat_tracker_v1";

  function loadStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { overrides: {}, customRestaurants: [], importedRows: {} };
      const parsed = JSON.parse(raw);
      return {
        overrides: parsed.overrides || {},
        customRestaurants: Array.isArray(parsed.customRestaurants) ? parsed.customRestaurants : [],
        importedRows: parsed.importedRows || {},
      };
    } catch (_) {
      return { overrides: {}, customRestaurants: [], importedRows: {} };
    }
  }

  function saveStorage(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {
      // Ignore quota errors cleanly
    }
  }

  function slugify(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function mapCuisineGroups(cuisine, diningStyle) {
    const c = String(cuisine || "").toLowerCase();
    const groups = [];
    const add = (tag) => {
      if (!groups.includes(tag)) groups.push(tag);
    };
    if (c.includes("pizza")) add("Pizza");
    if (c.includes("italian")) add("Italian");
    if (/burger|melt|american|bbq|chicken|diner|brunch|breakfast/.test(c)) add("American & Burgers");
    if (/pub|beer garden|gastropub|cocktails/.test(c)) add("Pub & Beer Garden");
    if (c.includes("thai")) add("Thai");
    if (/ramen|japanese|poke/.test(c)) add("Japanese & Poke");
    if (/indian|pakistani/.test(c)) add("Indian & Pakistani");
    if (/chinese|asian/.test(c)) add("Chinese & Asian");
    if (/mexican|tapas|latin/.test(c)) add("Mexican & Latin");
    if (/mediterranean|persian/.test(c)) add("Mediterranean");
    if (c.includes("seafood")) add("Seafood");
    if (/sandwich|deli|bakery|bagel/.test(c)) add("Sandwiches & Bakery");
    if (/salad|healthy/.test(c)) add("Salads & Healthy");
    if (/coffee|ice cream|frozen yogurt|dessert/.test(c)) add("Coffee & Dessert");
    if (c.includes("french")) add("French");
    if (!groups.length) {
      if (diningStyle === "Dessert") add("Coffee & Dessert");
      else if (diningStyle === "Cafe / Bakery") add("Sandwiches & Bakery");
      else add("American & Burgers");
    }
    return groups;
  }

  function parseCities(location) {
    const out = [];
    String(location || "")
      .split("/")
      .forEach((part) => {
        const clean = part.replace(/\s*\([^)]*\)/g, "").trim();
        if (clean && !out.includes(clean)) out.push(clean);
      });
    return out;
  }

  function derivePriceTier(avgSpend, diningStyle) {
    if (typeof avgSpend === "number" && !Number.isNaN(avgSpend)) {
      if (avgSpend < 35) return 1;
      if (avgSpend < 80) return 2;
      if (avgSpend < 150) return 3;
      return 4;
    }
    const map = { Dessert: 1, "Cafe / Bakery": 1, "Fast Casual": 2, "Sit-Down": 3 };
    return map[diningStyle] || 2;
  }

  function getDefaultMealForTime(date) {
    const hr = (date || new Date()).getHours();
    return hr < 15 ? "Lunch" : "Dinner";
  }

  function defaultFilters(options) {
    const useTimeDefault = Boolean(options && options.useTimeDefault);
    return {
      search: "",
      list: "all",
      diningStyle: "all",
      cuisineGroup: "all",
      city: "all",
      priceTiers: [],
      status: "all",
      dayPattern: "all",
      serviceMode: "all",
      meal: useTimeDefault ? getDefaultMealForTime() : "all",
      context: "all",
      showClosed: false,
      moodPreset: null,
      sortBy: "recent",
    };
  }

  const baseData = window.RESTAURANT_DATA || {
    meta: { trackingPeriod: "Mar 2015 – Nov 2026", referenceMonth: "2026-11" },
    restaurants: [],
    dayOfWeekInsights: null,
  };

  let persisted = loadStorage();

  const state = {
    meta: baseData.meta,
    dayOfWeekInsights: baseData.dayOfWeekInsights,
    restaurants: [],
    activeTab: "browse",
    decideMode: "spin",
    filters: defaultFilters({ useTimeDefault: true }),
    vetoedIds: new Set(),
    selectedId: null,
    mobileFiltersOpen: false,
  };

  function rebuildRestaurants() {
    const byId = new Map();
    baseData.restaurants.forEach((item) => {
      byId.set(item.id, Object.assign({}, item));
    });

    Object.keys(persisted.importedRows || {}).forEach((id) => {
      const imp = persisted.importedRows[id];
      const existing = byId.get(id);
      if (existing) {
        byId.set(id, Object.assign({}, existing, imp));
      } else {
        byId.set(id, Object.assign({}, imp));
      }
    });

    (persisted.customRestaurants || []).forEach((item) => {
      byId.set(item.id, Object.assign({}, item));
    });

    const list = [];
    byId.forEach((item, id) => {
      const ov = (persisted.overrides || {})[id];
      const merged = ov ? Object.assign({}, item, ov) : item;
      if (!merged.cuisineGroups || !merged.cuisineGroups.length) {
        merged.cuisineGroups = mapCuisineGroups(merged.cuisine, merged.diningStyle);
      }
      if (!merged.cities || !merged.cities.length) {
        merged.cities = parseCities(merged.location);
      }
      if (!Array.isArray(merged.serviceModes) || !merged.serviceModes.length) {
        merged.serviceModes = merged.diningStyle === "Sit-Down" ? ["Dine-In"] : ["Takeout"];
      }
      if (!Array.isArray(merged.meals) || !merged.meals.length) {
        merged.meals = merged.diningStyle === "Dessert" ? ["Snack"] : ["Dinner"];
      }
      if (!Array.isArray(merged.contexts) || !merged.contexts.length) {
        merged.contexts = ["Home"];
      }
      merged.attributesReviewed = Boolean(merged.attributesReviewed);
      merged.permanentlyClosed = Boolean(merged.permanentlyClosed);
      if (!merged.photo) {
        merged.photo =
          merged.diningStyle === "Dessert"
            ? "assets/cuisines/dessert.jpg"
            : merged.diningStyle === "Cafe / Bakery"
              ? "assets/cuisines/coffee_bakery.jpg"
              : "assets/cuisines/burgers_pub.jpg";
      }
      list.push(merged);
    });

    state.restaurants = list;
  }

  rebuildRestaurants();

  function updateRestaurant(id, patch) {
    const current = state.restaurants.find((r) => r.id === id);
    if (!current) return null;

    if (current.isCustom) {
      persisted.customRestaurants = persisted.customRestaurants.map((c) =>
        c.id === id ? Object.assign({}, c, patch) : c
      );
    } else {
      persisted.overrides[id] = Object.assign({}, persisted.overrides[id] || {}, patch);
    }
    saveStorage(persisted);
    rebuildRestaurants();
    return state.restaurants.find((r) => r.id === id);
  }

  function addCustomRestaurant(input) {
    const baseSlug = slugify(input.name) || "spot";
    let id = baseSlug;
    let counter = 2;
    while (state.restaurants.some((r) => r.id === id)) {
      id = `${baseSlug}-${counter++}`;
    }

    const isFav = input.list === "favorite";
    const priceTier = Number(input.priceTier) || 2;
    const item = {
      id,
      name: input.name.trim(),
      list: isFav ? "favorite" : "want_to_try",
      status: isFav ? input.status || "Active Regular" : "Want to Try",
      diningStyle: input.diningStyle || "Sit-Down",
      cuisine: input.cuisine.trim(),
      cuisineGroups: mapCuisineGroups(input.cuisine, input.diningStyle),
      location: input.location.trim(),
      cities: parseCities(input.location),
      allTimeVisits: isFav ? 1 : null,
      visitsLast2Yrs: isFav ? 1 : null,
      totalSpend: null,
      avgSpend: null,
      priceTier,
      priceEstimated: true,
      firstVisit: isFav ? currentYearMonth() : null,
      lastVisit: isFav ? currentYearMonth() : null,
      rating: input.rating ? Number(input.rating) : null,
      notes: (input.notes || "").trim(),
      recommendedBy: (input.recommendedBy || "").trim(),
      occasionVibe: (input.occasionVibe || "").trim(),
      tried: isFav,
      dayPattern: "Any Day",
      peakHint: "Added in App",
      dowStats: null,
      serviceModes: input.diningStyle === "Sit-Down" ? ["Dine-In"] : ["Takeout"],
      meals: input.diningStyle === "Dessert" ? ["Snack"] : input.diningStyle === "Cafe / Bakery" ? ["Breakfast", "Snack"] : ["Lunch", "Dinner"],
      contexts: ["Home"],
      guessReason: "Added in app",
      attributesReviewed: true,
      permanentlyClosed: false,
      photo:
        input.diningStyle === "Dessert"
          ? "assets/cuisines/dessert.jpg"
          : input.diningStyle === "Cafe / Bakery"
            ? "assets/cuisines/coffee_bakery.jpg"
            : "assets/cuisines/burgers_pub.jpg",
      photoIsReal: false,
      logo: null,
      website: "",
      isCustom: true,
    };

    persisted.customRestaurants.push(item);
    saveStorage(persisted);
    rebuildRestaurants();
    return item;
  }

  function promoteToFavorite(id) {
    const r = state.restaurants.find((x) => x.id === id);
    if (!r) return null;
    const ym = currentYearMonth();
    return updateRestaurant(id, {
      list: "favorite",
      status: "Active Regular",
      tried: true,
      allTimeVisits: r.allTimeVisits || 1,
      visitsLast2Yrs: r.visitsLast2Yrs || 1,
      firstVisit: r.firstVisit || ym,
      lastVisit: r.lastVisit || ym,
    });
  }

  function currentYearMonth() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  function resetAllEdits() {
    persisted = { overrides: {}, customRestaurants: [], importedRows: {} };
    saveStorage(persisted);
    rebuildRestaurants();
  }

  // RFC 4180 CSV helpers
  function csvCell(val) {
    const s = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function formatMoneyCsv(num) {
    if (num === null || num === undefined || Number.isNaN(num)) return "";
    return (
      "$" +
      Number(num).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  function parseMultiCell(val) {
    return String(val || "")
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function exportCsv(kind) {
    if (kind === "want_to_try") {
      const headers = [
        "Restaurant",
        "Cuisine",
        "Location",
        "Dining Style",
        "Recommended By / Source",
        "Occasion / Vibe",
        "Tried?",
        "Notes",
        "Service Modes",
        "Meals",
        "Home / Travel",
        "Permanently Closed",
      ];
      const rows = state.restaurants
        .filter((r) => r.list === "want_to_try")
        .map((r) => [
          r.name,
          r.cuisine,
          r.location,
          r.diningStyle,
          r.recommendedBy || "",
          r.occasionVibe || "",
          r.tried ? "Yes" : "No",
          r.notes || "",
          (r.serviceModes || []).join("; "),
          (r.meals || []).join("; "),
          (r.contexts || []).join("; "),
          r.permanentlyClosed ? "Yes" : "No",
        ]);
      return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    }

    const headers = [
      "Restaurant",
      "Status",
      "Dining Style",
      "Cuisine",
      "Location",
      "All-Time Visits",
      "Visits (Last 2 Yrs)",
      "Total Spend",
      "Avg Spend / Visit",
      "First Visit",
      "Last Visit",
      "My Rating (1-5)",
      "Go-To Dishes / Notes",
      "Service Modes",
      "Meals",
      "Home / Travel",
      "Permanently Closed",
    ];
    const rows = state.restaurants
      .filter((r) => r.list === "favorite")
      .map((r) => [
        r.name,
        r.status,
        r.diningStyle,
        r.cuisine,
        r.location,
        r.allTimeVisits ?? "",
        r.visitsLast2Yrs ?? "",
        formatMoneyCsv(r.totalSpend),
        formatMoneyCsv(r.avgSpend),
        r.firstVisit || "",
        r.lastVisit || "",
        r.rating ?? "",
        r.notes || "",
        (r.serviceModes || []).join("; "),
        (r.meals || []).join("; "),
        (r.contexts || []).join("; "),
        r.permanentlyClosed ? "Yes" : "No",
      ]);
    return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  }

  function parseCsvText(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") {
        cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter((r) => r.some((c) => c.trim() !== ""));
  }

  function parseMoney(str) {
    const clean = String(str || "").replace(/[$,\s]/g, "");
    if (!clean) return null;
    const n = Number(clean);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  function parseIntOrNull(str) {
    const clean = String(str || "").replace(/[,\s]/g, "");
    if (!clean) return null;
    const n = parseInt(clean, 10);
    return Number.isFinite(n) ? n : null;
  }

  function importCsvText(text, preserveLocal) {
    const rows = parseCsvText(text);
    if (rows.length < 2) {
      throw new Error("CSV appears empty or missing rows.");
    }
    const headers = rows[0].map((h) => h.trim());
    const isFav = headers.includes("All-Time Visits") || headers.includes("Status");
    const isWtt = headers.includes("Occasion / Vibe") || headers.includes("Tried?");
    if (!isFav && !isWtt) {
      throw new Error("Unrecognized CSV format. Expected Favorite Restaurants or Want to Try headers.");
    }

    let updatedCount = 0;
    let addedCount = 0;

    for (let i = 1; i < rows.length; i++) {
      const rec = {};
      headers.forEach((h, idx) => {
        rec[h] = (rows[i][idx] || "").trim();
      });
      const name = rec["Restaurant"];
      if (!name || name.toLowerCase() === "total") continue;

      const existing = state.restaurants.find(
        (r) => r.name.toLowerCase() === name.toLowerCase()
      );
      const id = existing ? existing.id : slugify(name);

      if (isFav) {
        const avgSpend = parseMoney(rec["Avg Spend / Visit"]);
        const totalSpend = parseMoney(rec["Total Spend"]);
        const csvRating = parseIntOrNull(rec["My Rating (1-5)"]);
        const csvNotes = rec["Go-To Dishes / Notes"] || "";
        const style = rec["Dining Style"] || (existing ? existing.diningStyle : "Sit-Down");

        const nextObj = {
          id,
          name,
          list: "favorite",
          status: rec["Status"] || "Active Regular",
          diningStyle: style,
          cuisine: rec["Cuisine"] || "",
          cuisineGroups: mapCuisineGroups(rec["Cuisine"] || "", style),
          location: rec["Location"] || "",
          cities: parseCities(rec["Location"] || ""),
          allTimeVisits: parseIntOrNull(rec["All-Time Visits"]) ?? 0,
          visitsLast2Yrs: parseIntOrNull(rec["Visits (Last 2 Yrs)"]) ?? 0,
          totalSpend: totalSpend ?? 0,
          avgSpend,
          priceTier: derivePriceTier(avgSpend, style),
          priceEstimated: avgSpend === null,
          firstVisit: rec["First Visit"] || null,
          lastVisit: rec["Last Visit"] || null,
          rating: csvRating ?? (preserveLocal && existing ? existing.rating : null),
          notes: csvNotes || (preserveLocal && existing ? existing.notes : ""),
          tried: true,
          serviceModes: parseMultiCell(rec["Service Modes"]).length
            ? parseMultiCell(rec["Service Modes"])
            : existing
              ? existing.serviceModes
              : undefined,
          meals: parseMultiCell(rec["Meals"]).length
            ? parseMultiCell(rec["Meals"])
            : existing
              ? existing.meals
              : undefined,
          contexts: parseMultiCell(rec["Home / Travel"]).length
            ? parseMultiCell(rec["Home / Travel"])
            : existing
              ? existing.contexts
              : undefined,
          permanentlyClosed:
            rec["Permanently Closed"] !== undefined && rec["Permanently Closed"] !== ""
              ? rec["Permanently Closed"].toLowerCase() === "yes"
              : existing
                ? Boolean(existing.permanentlyClosed)
                : false,
        };

        persisted.importedRows[id] = Object.assign({}, existing || {}, nextObj);
        if (persisted.overrides[id]) {
          if (csvRating !== null || !preserveLocal) persisted.overrides[id].rating = nextObj.rating;
          if (csvNotes || !preserveLocal) persisted.overrides[id].notes = nextObj.notes;
          persisted.overrides[id].status = nextObj.status;
        }
      } else {
        const style = rec["Dining Style"] || (existing ? existing.diningStyle : "Sit-Down");
        const csvNotes = rec["Notes"] || "";
        const nextObj = {
          id,
          name,
          list: "want_to_try",
          status: "Want to Try",
          diningStyle: style,
          cuisine: rec["Cuisine"] || "",
          cuisineGroups: mapCuisineGroups(rec["Cuisine"] || "", style),
          location: rec["Location"] || "",
          cities: parseCities(rec["Location"] || ""),
          priceTier: existing ? existing.priceTier : derivePriceTier(null, style),
          priceEstimated: true,
          recommendedBy: rec["Recommended By / Source"] || "",
          occasionVibe: rec["Occasion / Vibe"] || "",
          tried: (rec["Tried?"] || "").toLowerCase() === "yes",
          notes: csvNotes || (preserveLocal && existing ? existing.notes : ""),
          serviceModes: parseMultiCell(rec["Service Modes"]).length
            ? parseMultiCell(rec["Service Modes"])
            : existing
              ? existing.serviceModes
              : undefined,
          meals: parseMultiCell(rec["Meals"]).length
            ? parseMultiCell(rec["Meals"])
            : existing
              ? existing.meals
              : undefined,
          contexts: parseMultiCell(rec["Home / Travel"]).length
            ? parseMultiCell(rec["Home / Travel"])
            : existing
              ? existing.contexts
              : undefined,
          permanentlyClosed:
            rec["Permanently Closed"] !== undefined && rec["Permanently Closed"] !== ""
              ? rec["Permanently Closed"].toLowerCase() === "yes"
              : existing
                ? Boolean(existing.permanentlyClosed)
                : false,
        };
        persisted.importedRows[id] = Object.assign({}, existing || {}, nextObj);
      }

      if (existing) updatedCount++;
      else addedCount++;
    }

    saveStorage(persisted);
    rebuildRestaurants();
    return { updatedCount, addedCount };
  }

  App.State = {
    state,
    defaultFilters,
    updateRestaurant,
    addCustomRestaurant,
    promoteToFavorite,
    resetAllEdits,
    exportCsv,
    importCsvText,
  };
})((window.EatApp = window.EatApp || {}));
