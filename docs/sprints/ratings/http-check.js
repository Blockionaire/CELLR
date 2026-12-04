// The HTTP check of ACTIVATION.md (after C3 and C4), run by the owner in a desktop browser signed in to CELLR:
// paste into the DevTools console on the production site and press Enter. 30 read-only searches for known X-Wines
// names and their prefixes, one after another (well under the 600 per hour search budget). It prints one JSON line:
// n, errors, p50/p95/max in ms as the browser saw them (network included), external hits, and external hits without
// a credit (must be 0: a stop-rule incident), and `seq`: every time in the order sent, to match each request with its
// log line (which ones were cold starts: ACTIVATION.md, the owner's decision of 2026-12-04). The route's own server p95 is read from its `catalog_search_timing`
// log lines of the same minutes. Written without template literals so it survives being pasted from a chat.
(async function () {
  var N = [
    "Tignanello",
    "Sassicaia",
    "Opus One",
    "Cloudy Bay Sauvignon",
    "Whispering Angel",
    "Chateau Margaux",
    "Villa Antinori",
    "Peppoli Chianti",
    "Guado al Tasso",
    "Tenuta Tignanello",
  ];
  var Q = [];
  N.forEach(function (n) {
    Q.push(n.slice(0, 4), n.slice(0, 7), n);
  });
  var t = [],
    err = 0,
    ext = 0,
    noCredit = 0;
  for (var i = 0; i < Q.length; i++) {
    var s = performance.now();
    var r = await fetch("/api/v1/catalog/search?q=" + encodeURIComponent(Q[i]) + "&limit=20", {
      cache: "no-store",
    });
    var b = null;
    try {
      b = await r.json();
    } catch (e) {
      /* an empty body counts as an answer without hits */
    }
    t.push(performance.now() - s);
    if (!r.ok) {
      err++;
      continue;
    }
    var h = ((b && b.results) || []).filter(function (x) {
      return x.source === "provider";
    });
    ext += h.length;
    noCredit += h.filter(function (x) {
      return !(x.provider && x.provider.attribution);
    }).length;
  }
  var seq = t.map(function (x) {
    return Math.round(x);
  });
  t.sort(function (a, c) {
    return a - c;
  });
  function p(x) {
    return Math.round(t[Math.ceil(x * t.length) - 1]);
  }
  var o = {
    n: t.length,
    err: err,
    p50: p(0.5),
    p95: p(0.95),
    max: Math.round(t[t.length - 1]),
    ext: ext,
    noCredit: noCredit,
    seq: seq,
  };
  console.log(JSON.stringify(o));
  return o;
})();
