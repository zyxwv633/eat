(function (App) {
  "use strict";

  function computeInsights(restaurants, meta, dowInsights) {
    const favs = restaurants.filter((r) => r.list === "favorite");
    const wtts = restaurants.filter((r) => r.list === "want_to_try");

    const totalFavs = favs.length;
    const totalAllVisits = favs.reduce((s, r) => s + (r.allTimeVisits || 0), 0);
    const totalRecentVisits = favs.reduce((s, r) => s + (r.visitsLast2Yrs || 0), 0);

    function weightedAvgSpend(items) {
      let weightedSum = 0;
      let visitSum = 0;
      items.forEach((r) => {
        if (r.avgSpend !== null && r.avgSpend !== undefined && (r.allTimeVisits || 0) > 0) {
          weightedSum += r.avgSpend * r.allTimeVisits;
          visitSum += r.allTimeVisits;
        }
      });
      return visitSum > 0 ? weightedSum / visitSum : 0;
    }

    const avgSpend = weightedAvgSpend(favs);
    const recentShare = totalAllVisits > 0 ? (100 * totalRecentVisits) / totalAllVisits : 0;

    const styles = ["Sit-Down", "Fast Casual", "Cafe / Bakery", "Dessert"];
    const byStyle = styles.map((style) => {
      const items = favs.filter((r) => r.diningStyle === style);
      const visits = items.reduce((s, r) => s + (r.allTimeVisits || 0), 0);
      const recent = items.reduce((s, r) => s + (r.visitsLast2Yrs || 0), 0);
      return {
        label: style,
        count: items.length,
        visits,
        recent,
        avg: weightedAvgSpend(items),
      };
    });

    const statuses = ["Active Regular", "Occasional", "Past Favorite"];
    const byStatus = statuses.map((st) => {
      const items = favs.filter((r) => r.status === st);
      const visits = items.reduce((s, r) => s + (r.allTimeVisits || 0), 0);
      const recent = items.reduce((s, r) => s + (r.visitsLast2Yrs || 0), 0);
      return {
        label: st,
        count: items.length,
        visits,
        recent,
        avg: weightedAvgSpend(items),
        visitShare: totalAllVisits > 0 ? (100 * visits) / totalAllVisits : 0,
      };
    });

    const topRegulars = favs
      .slice()
      .sort((a, b) => (b.visitsLast2Yrs || 0) - (a.visitsLast2Yrs || 0))
      .slice(0, 5);

    const topSplurges = favs
      .filter((r) => r.avgSpend !== null)
      .slice()
      .sort((a, b) => b.avgSpend - a.avgSpend)
      .slice(0, 5);

    const mostOverdue = favs
      .filter((r) => !r.permanentlyClosed)
      .map((r) => ({ r, info: App.Filters.getRecencyInfo(r, meta) }))
      .filter((x) => x.info.monthsAgo !== null && x.info.monthsAgo >= 4)
      .sort((a, b) => (b.r.allTimeVisits || 0) - (a.r.allTimeVisits || 0))
      .slice(0, 5);

    const topWeeknight = favs
      .filter((r) => !r.permanentlyClosed && r.dowStats && r.status !== "Past Favorite")
      .slice()
      .sort((a, b) => b.dowStats.weekdayPct - a.dowStats.weekdayPct || (b.visitsLast2Yrs || 0) - (a.visitsLast2Yrs || 0))
      .slice(0, 5);

    const topWeekend = favs
      .filter((r) => !r.permanentlyClosed && r.dowStats && r.status !== "Past Favorite" && (r.visitsLast2Yrs || 0) >= 5)
      .slice()
      .sort((a, b) => b.dowStats.weekendPct - a.dowStats.weekendPct || (b.visitsLast2Yrs || 0) - (a.visitsLast2Yrs || 0))
      .slice(0, 5);

    return {
      kpis: {
        totalFavs,
        wantToTryCount: wtts.filter((w) => !w.tried).length,
        activeRegulars: favs.filter((r) => r.status === "Active Regular").length,
        occasional: favs.filter((r) => r.status === "Occasional").length,
        pastFavorites: favs.filter((r) => r.status === "Past Favorite").length,
        totalAllVisits,
        totalRecentVisits,
        avgSpend,
        recentShare,
      },
      byStyle,
      byStatus,
      dowInsights,
      highlights: {
        topRegulars,
        topSplurges,
        mostOverdue,
        topWeeknight,
        topWeekend,
      },
    };
  }

  App.Insights = { computeInsights };
})((window.EatApp = window.EatApp || {}));
