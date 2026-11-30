(function (App) {
  "use strict";

  function isWeekendToday(date) {
    const d = (date || new Date()).getDay(); // 0=Sun, 5=Fri, 6=Sat
    return d === 0 || d === 5 || d === 6;
  }

  function getDayName(date) {
    return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][
      (date || new Date()).getDay()
    ];
  }

  function getReferenceYearMonth(meta) {
    const now = new Date();
    const nowYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const baseline = (meta && meta.referenceMonth) || "2026-11";
    return nowYm > baseline ? nowYm : baseline;
  }

  function monthsSince(ym, refYm) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
    const [y1, m1] = ym.split("-").map(Number);
    const [y2, m2] = refYm.split("-").map(Number);
    return Math.max(0, (y2 - y1) * 12 + (m2 - m1));
  }

  function formatYearMonth(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || "—";
    const [y, m] = ym.split("-").map(Number);
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${names[m - 1]} ${y}`;
  }

  function getRecencyInfo(r, meta) {
    if (r.list === "want_to_try") {
      return {
        label: r.tried ? "Tried!" : "Want to Try",
        overdue: false,
        monthsAgo: null,
      };
    }
    const refYm = getReferenceYearMonth(meta);
    const diff = monthsSince(r.lastVisit, refYm);
    if (diff === null) {
      return { label: "No date", overdue: false, monthsAgo: null };
    }
    if (diff <= 1) {
      return { label: formatYearMonth(r.lastVisit), overdue: false, monthsAgo: diff };
    }
    if (diff >= 12) {
      const yrs = Math.floor(diff / 12);
      return {
        label: `${formatYearMonth(r.lastVisit)} (${yrs}+ yr${yrs > 1 ? "s" : ""} ago)`,
        overdue: true,
        monthsAgo: diff,
      };
    }
    if (diff >= 4) {
      return {
        label: `${formatYearMonth(r.lastVisit)} (${diff} mo ago)`,
        overdue: true,
        monthsAgo: diff,
      };
    }
    return {
      label: `${formatYearMonth(r.lastVisit)} (${diff} mo ago)`,
      overdue: false,
      monthsAgo: diff,
    };
  }

  function getMoodPresets(meta) {
    const weekend = isWeekendToday();
    const dayName = getDayName();
    const presets = [
      {
        id: "fits_tonight",
        label: weekend ? `Fits Tonight (${dayName} · Weekend)` : `Fits Tonight (${dayName} · Weeknight)`,
        match: (r) => {
          if (weekend) {
            if (r.list === "want_to_try") return !r.tried && r.dayPattern === "Weekend Staple";
            return (
              r.status !== "Past Favorite" &&
              ((r.dowStats && r.dowStats.weekendPct >= 75) || r.dayPattern === "Weekend Staple")
            );
          }
          if (r.list === "want_to_try") return !r.tried && r.dayPattern !== "Weekend Staple";
          return (
            r.status !== "Past Favorite" &&
            ((r.dowStats && r.dowStats.weekdayPct >= 30) || r.dayPattern === "Weeknight Favorite" || r.dayPattern === "Any Day")
          );
        },
        sortBy: weekend ? "weekendFit" : "weekdayFit",
      },
      {
        id: "quick_weeknight",
        label: "Quick Weeknight",
        match: (r) => {
          if (r.status === "Past Favorite") return false;
          const closeSouthBay = r.cities.some((c) =>
            ["Sunnyvale", "Cupertino", "Mountain View", "Santa Clara"].includes(c)
          );
          const provenWeekday = r.dowStats && r.dowStats.weekdayPct >= 28;
          const easyCasual =
            ["Fast Casual", "Cafe / Bakery"].includes(r.diningStyle) && r.priceTier <= 2 && closeSouthBay;
          return provenWeekday || easyCasual;
        },
        sortBy: "weekdayFit",
      },
      {
        id: "weekend_ritual",
        label: "Weekend Ritual",
        match: (r) =>
          r.list === "favorite" &&
          r.status !== "Past Favorite" &&
          r.dowStats &&
          r.dowStats.weekendPct >= 75,
        sortBy: "recent",
      },
      {
        id: "date_night",
        label: "Date Night",
        match: (r) => {
          if (r.list === "want_to_try") {
            return /date|anniversary|special|fine|tasting/i.test(r.occasionVibe || "");
          }
          return r.diningStyle === "Sit-Down" && r.priceTier >= 3;
        },
        sortBy: "priceDesc",
      },
      {
        id: "close_sunnyvale",
        label: "Close to Sunnyvale",
        match: (r) => r.cities.includes("Sunnyvale"),
        sortBy: "visits2yr",
      },
      {
        id: "overdue_favorite",
        label: "Overdue Favorite",
        match: (r) => {
          if (r.list !== "favorite") return false;
          const info = getRecencyInfo(r, meta);
          return info.monthsAgo !== null && info.monthsAgo >= 4;
        },
        sortBy: "visitsAll",
      },
      {
        id: "try_new",
        label: "Try Somewhere New",
        match: (r) => r.list === "want_to_try" && !r.tried,
        sortBy: "name",
      },
      {
        id: "coffee_treats",
        label: "Coffee & Treats",
        match: (r) => r.diningStyle === "Cafe / Bakery" || r.diningStyle === "Dessert",
        sortBy: "visits2yr",
      },
    ];
    return presets.map((p) => ({
      ...p,
      match: (r) => !r.permanentlyClosed && p.match(r),
    }));
  }

  function applyFilters(restaurants, filters, meta) {
    const presets = getMoodPresets(meta);
    const activePreset = filters.moodPreset
      ? presets.find((p) => p.id === filters.moodPreset)
      : null;

    const q = (filters.search || "").trim().toLowerCase();

    const filtered = restaurants.filter((r) => {
      if (r.permanentlyClosed && !filters.showClosed && filters.status !== "Permanently Closed") {
        return false;
      }
      if (activePreset && !activePreset.match(r)) return false;
      if (filters.list !== "all" && r.list !== filters.list) return false;
      if (filters.diningStyle !== "all" && r.diningStyle !== filters.diningStyle) return false;
      if (filters.cuisineGroup !== "all" && !r.cuisineGroups.includes(filters.cuisineGroup)) {
        return false;
      }
      if (filters.city !== "all" && !r.cities.includes(filters.city)) return false;
      if (filters.priceTiers && filters.priceTiers.length > 0 && !filters.priceTiers.includes(r.priceTier)) {
        return false;
      }
      if (filters.status === "Permanently Closed") {
        if (!r.permanentlyClosed) return false;
      } else if (filters.status !== "all") {
        if (r.permanentlyClosed || r.status !== filters.status) return false;
      }
      if (filters.dayPattern !== "all" && r.dayPattern !== filters.dayPattern) return false;
      if (filters.serviceMode && filters.serviceMode !== "all") {
        const modes = r.serviceModes || [];
        if (filters.serviceMode === "takeout_delivery") {
          if (!modes.includes("Takeout") && !modes.includes("Delivery")) return false;
        } else if (!modes.includes(filters.serviceMode)) {
          return false;
        }
      }
      if (filters.meal && filters.meal !== "all" && !(r.meals || []).includes(filters.meal)) {
        return false;
      }
      if (filters.context && filters.context !== "all" && !(r.contexts || []).includes(filters.context)) {
        return false;
      }

      if (q) {
        const hay = [
          r.name,
          r.cuisine,
          r.location,
          r.diningStyle,
          r.notes,
          r.occasionVibe,
          r.recommendedBy,
          r.peakHint,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortKey = filters.sortBy || "recent";
    filtered.sort((a, b) => compareRestaurants(a, b, sortKey, meta));
    return filtered;
  }

  function compareRestaurants(a, b, sortKey, meta) {
    if (sortKey === "name") return a.name.localeCompare(b.name);
    if (sortKey === "priceAsc") return (a.priceTier - b.priceTier) || a.name.localeCompare(b.name);
    if (sortKey === "priceDesc") return (b.priceTier - a.priceTier) || a.name.localeCompare(b.name);
    if (sortKey === "rating") {
      return ((b.rating || 0) - (a.rating || 0)) || ((b.visitsLast2Yrs || 0) - (a.visitsLast2Yrs || 0));
    }
    if (sortKey === "visits2yr") {
      return ((b.visitsLast2Yrs ?? -1) - (a.visitsLast2Yrs ?? -1)) || ((b.allTimeVisits ?? 0) - (a.allTimeVisits ?? 0));
    }
    if (sortKey === "visitsAll") {
      return ((b.allTimeVisits ?? -1) - (a.allTimeVisits ?? -1)) || a.name.localeCompare(b.name);
    }
    if (sortKey === "overdue") {
      const ma = getRecencyInfo(a, meta).monthsAgo ?? -1;
      const mb = getRecencyInfo(b, meta).monthsAgo ?? -1;
      return (mb - ma) || ((b.allTimeVisits ?? 0) - (a.allTimeVisits ?? 0));
    }
    if (sortKey === "weekendFit") {
      const wa = a.dowStats ? a.dowStats.weekendPct : a.dayPattern === "Weekend Staple" ? 80 : 40;
      const wb = b.dowStats ? b.dowStats.weekendPct : b.dayPattern === "Weekend Staple" ? 80 : 40;
      return (wb - wa) || ((b.visitsLast2Yrs ?? 0) - (a.visitsLast2Yrs ?? 0));
    }
    if (sortKey === "weekdayFit") {
      const wa = a.dowStats ? a.dowStats.weekdayPct : a.dayPattern === "Weeknight Favorite" ? 50 : 20;
      const wb = b.dowStats ? b.dowStats.weekdayPct : b.dayPattern === "Weeknight Favorite" ? 50 : 20;
      return (wb - wa) || ((b.visitsLast2Yrs ?? 0) - (a.visitsLast2Yrs ?? 0));
    }
    // Default: recently visited (Want to Try sits after active recent visits unless filtered)
    const la = a.lastVisit || "0000-00";
    const lb = b.lastVisit || "0000-00";
    if (la !== lb) return lb.localeCompare(la);
    return ((b.visitsLast2Yrs ?? 0) - (a.visitsLast2Yrs ?? 0)) || a.name.localeCompare(b.name);
  }

  function extractFilterOptions(restaurants) {
    const cuisineCounts = new Map();
    const cityCounts = new Map();
    restaurants.forEach((r) => {
      (r.cuisineGroups || []).forEach((g) => {
        cuisineCounts.set(g, (cuisineCounts.get(g) || 0) + 1);
      });
      (r.cities || []).forEach((c) => {
        cityCounts.set(c, (cityCounts.get(c) || 0) + 1);
      });
    });

    const cuisines = Array.from(cuisineCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));

    const cities = Array.from(cityCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));

    return { cuisines, cities };
  }

  function priceSymbols(tier) {
    return "$".repeat(Math.max(1, Math.min(4, Number(tier) || 2)));
  }

  App.Filters = {
    isWeekendToday,
    getDayName,
    getRecencyInfo,
    getMoodPresets,
    applyFilters,
    extractFilterOptions,
    priceSymbols,
    formatYearMonth,
  };
})((window.EatApp = window.EatApp || {}));
