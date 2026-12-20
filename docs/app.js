/* ============================================================================
   THE ICEBERG (v8) — Interactive Connection Atlas Engine
   Hybrid Evidence Map · Iceberg Depth Explorer · Rabbit Hole Trails · Mobile UI
   Classic offline-capable script (works cleanly from file:// and http://).
   ============================================================================ */
(function () {
  "use strict";

  var D = window.BOARD_DATA;
  if (!D) { console.error("BOARD_DATA missing"); return; }

  var B = D.board;
  var BOARD_W = B.width, BOARD_H = B.height;
  var CARD_W = B.cardW, CARD_H = B.cardH;
  var NS = "http://www.w3.org/2000/svg";

  var $ = function (id) { return document.getElementById(id); };
  var viewport = $("board"), stage = $("stage"), world = $("world");
  var svg = $("strings"), svgTop = $("strings-top"), clinksSvg = $("cluster-links");
  var cardsEl = $("cards"), clustersEl = $("clusters");
  var inspector = $("inspector"), insBackdrop = $("inspector-backdrop");
  var searchEl = $("search"), searchCount = $("search-count"), searchDropdown = $("search-results");
  var bgVideo = $("bg-video"), bgSpot = $("bg-spot");
  var minimap = $("minimap"), minimapWrap = minimap.parentNode;
  var live = $("live");
  var icebergScroll = $("view-iceberg"), trailsView = $("view-trails"), atlasView = $("view-atlas");

  var reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var reducedMotion = reduceMQ.matches;
  var isMobile = function () { return window.innerWidth <= 820; };

  function announce(msg) { live.textContent = ""; setTimeout(function () { live.textContent = msg; }, 30); }
  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) { return null; }
  }
  function norm(s) { return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }

  /* ==================== DATA MODEL & GRAPH ==================== */
  var nodes = new Map(), adj = new Map(), reasons = new Map(), cardEls = new Map(), edges = [];
  var clusters = D.clusters.slice().sort(function (a, b) { return a.order - b.order; });
  var clusterMap = {};
  clusters.forEach(function (c) { clusterMap[c.id] = c; });

  var depthMap = {};
  (D.depthTiers || []).forEach(function (t) { depthMap[t.tier] = t; });
  var TIER_METERS = { 1: 35, 2: 220, 3: 850, 4: 2400, 5: 4200 };

  function zoneInfo(z) {
    var c = clusterMap[z];
    return c ? c : { id: z, label: z, short: z, color: "#6ec8ff", order: 0 };
  }
  function tierInfo(d) {
    return depthMap[d] || { tier: d || 1, name: "Tier " + (d || 1), meters: "0m", color: "#8ce0ff" };
  }

  D.nodes.forEach(function (n) {
    nodes.set(n.id, n);
    adj.set(n.id, new Set());
  });
  D.edges.forEach(function (e) {
    if (!nodes.has(e[0]) || !nodes.has(e[1])) return;
    adj.get(e[0]).add(e[1]);
    adj.get(e[1]).add(e[0]);
    reasons.set([e[0], e[1]].sort().join("|"), e[2] || "");
  });

  /* ==================== EXPLORATION TELEMETRY ==================== */
  var visited = new Set();
  var historyTrail = [];
  (function loadJourney() {
    try {
      var saved = JSON.parse(store("iceberg.journey") || "{}");
      if (Array.isArray(saved.visited)) saved.visited.forEach(function (id) { if (nodes.has(id)) visited.add(id); });
      if (Array.isArray(saved.history)) historyTrail = saved.history.filter(function (id) { return nodes.has(id); });
    } catch (e) {}
  })();

  function saveJourney() {
    store("iceberg.journey", JSON.stringify({
      visited: Array.from(visited),
      history: historyTrail.slice(0, 40)
    }));
  }

  function recordVisit(id) {
    if (!nodes.has(id)) return;
    visited.add(id);
    historyTrail = [id].concat(historyTrail.filter(function (x) { return x !== id; })).slice(0, 40);
    saveJourney();
    var cEl = cardEls.get(id);
    if (cEl) cEl.classList.add("visited");
    updateJourneyUI();
  }

  function updateJourneyUI() {
    $("journey-stat").textContent = visited.size + "/" + D.nodes.length;
    var maxTier = 0;
    var doms = new Set();
    visited.forEach(function (id) {
      var n = nodes.get(id);
      if (n) {
        if (n.depth > maxTier) maxTier = n.depth;
        doms.add(n.zone);
      }
    });
    $("jm-explored").textContent = visited.size + " / " + D.nodes.length;
    $("jm-depth").textContent = maxTier ? (TIER_METERS[maxTier].toLocaleString() + "m · T" + maxTier) : "0m";
    $("jm-clusters").textContent = doms.size + " / " + clusters.length;
    $("jm-bar").style.width = Math.round((visited.size / D.nodes.length) * 100) + "%";

    var histBox = $("journey-history");
    histBox.innerHTML = "";
    if (!historyTrail.length) {
      var p = document.createElement("p");
      p.className = "ins-rel-empty";
      p.textContent = "No dossiers opened yet. Click any topic on the Evidence Map, Iceberg Depth, or start a Rabbit Hole Trail to track your descent.";
      histBox.appendChild(p);
    } else {
      historyTrail.forEach(function (id) {
        var n = nodes.get(id);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "history-chip";
        btn.style.setProperty("--zc", zoneInfo(n.zone).color);
        btn.textContent = n.title;
        btn.addEventListener("click", function () {
          closeModal("journey-dialog");
          openDossier(id, { fly: currentView === "map" });
        });
        histBox.appendChild(btn);
      });
    }
  }

  /* ==================== ATMOSPHERIC DEPTH STATE ==================== */
  function setDepthAtmosphere(tier) {
    var t = Math.max(1, Math.min(5, tier || 1));
    document.body.classList.remove("depth-1", "depth-2", "depth-3", "depth-4", "depth-5");
    document.body.classList.add("depth-" + t);
    var ti = tierInfo(t);
    var badge = $("depth-badge");
    if (badge) badge.textContent = ti.name + " · Tier " + t + " (" + ti.meters + ")";
  }

  /* ==================== BUILD EVIDENCE MAP DOM ==================== */
  world.style.width = BOARD_W + "px";
  world.style.height = BOARD_H + "px";
  [svg, svgTop, clinksSvg].forEach(function (s) {
    s.setAttribute("width", BOARD_W);
    s.setAttribute("height", BOARD_H);
    s.setAttribute("viewBox", "0 0 " + BOARD_W + " " + BOARD_H);
  });

  // Build Cluster Slabs
  var clusterEls = {};
  clusters.forEach(function (c) {
    var el = document.createElement("div");
    el.className = "cluster";
    el.id = "slab-" + c.id;
    el.dataset.zone = c.id;
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", "Cluster " + c.order + ": " + c.label + ", " + c.count + " topics. Press Enter to zoom in.");
    el.style.setProperty("--zc", c.color);
    el.style.left = c.rect.x + "px";
    el.style.top = c.rect.y + "px";
    el.style.width = c.rect.w + "px";
    el.style.height = c.rect.h + "px";

    el.innerHTML =
      '<div class="cluster-head">' +
        '<span class="cluster-order">' + c.order + '</span>' +
        '<div class="cluster-label-wrap">' +
          '<span class="cluster-label"></span>' +
          '<span class="cluster-desc"></span>' +
        '</div>' +
        '<span class="cluster-count">' + c.count + ' dossiers</span>' +
      '</div>' +
      '<span class="cluster-hint">Click to zoom in →</span>';
    el.querySelector(".cluster-label").textContent = c.label;
    el.querySelector(".cluster-desc").textContent = c.desc;
    clustersEl.appendChild(el);
    clusterEls[c.id] = el;
  });

  // Build Node Cards
  nodes.forEach(function (n) {
    var zi = zoneInfo(n.zone);
    var deg = adj.get(n.id).size;
    var el = document.createElement("button");
    el.type = "button";
    el.className = "card" + (visited.has(n.id) ? " visited" : "");
    el.id = "card-" + n.id;
    el.dataset.id = n.id;
    el.dataset.zone = n.zone;
    el.style.left = n.x + "px";
    el.style.top = n.y + "px";
    el.style.setProperty("--zc", zi.color);

    el.innerHTML =
      '<span class="port port-l" aria-hidden="true"></span>' +
      '<span class="port port-r" aria-hidden="true"></span>' +
      '<span class="port port-t" aria-hidden="true"></span>' +
      '<span class="port port-b" aria-hidden="true"></span>' +
      '<span class="card-top-row">' +
        '<span class="card-tier t' + n.depth + '">TIER ' + n.depth + '</span>' +
        '<span class="card-visited" title="Explored">✓ SEEN</span>' +
      '</span>' +
      '<span class="card-title"></span>' +
      '<span class="card-sub"></span>' +
      '<span class="card-foot">' +
        '<span class="card-badge"></span>' +
        '<span class="card-degree">' + deg + ' link' + (deg === 1 ? '' : 's') + '</span>' +
      '</span>';
    el.querySelector(".card-title").textContent = n.title;
    el.querySelector(".card-sub").textContent = n.sub;
    el.querySelector(".card-badge").textContent = zi.short;
    el.setAttribute("aria-label", n.title + ", " + zi.label + ", Tier " + n.depth + ", " + deg + " connections");
    el.setAttribute("aria-pressed", "false");

    el.addEventListener("mouseenter", function () { if (cardInteractive(n) && !selectedId) previewNode(n.id); });
    el.addEventListener("mouseleave", function () { if (cardInteractive(n) && !selectedId) clearHighlight(); });
    el.addEventListener("click", function (e) {
      e.stopPropagation();
      if (cardInteractive(n)) openDossier(n.id, { fly: false });
    });
    cardsEl.appendChild(el);
    cardEls.set(n.id, el);
  });

  // Build Smooth Bézier Edges
  function anchor(n, side) {
    if (side === "l") return { x: n.x - CARD_W / 2 - 4, y: n.y, dx: -1, dy: 0 };
    if (side === "r") return { x: n.x + CARD_W / 2 + 4, y: n.y, dx: 1, dy: 0 };
    if (side === "t") return { x: n.x, y: n.y - CARD_H / 2 - 4, dx: 0, dy: -1 };
    return { x: n.x, y: n.y + CARD_H / 2 + 4, dx: 0, dy: 1 };
  }
  function markPort(id, side) {
    var p = cardEls.get(id).querySelector(".port-" + side);
    if (p) p.classList.add("used");
  }
  var fmt = function (v) { return v.toFixed(1); };

  D.edges.forEach(function (e) {
    var a = nodes.get(e[0]), b = nodes.get(e[1]);
    if (!a || !b) return;
    var dx = b.x - a.x, dy = b.y - a.y;
    var horiz = Math.abs(dx) > Math.abs(dy) * (CARD_W / CARD_H) * 0.88;
    var p1, p2;
    if (horiz) {
      p1 = anchor(a, dx > 0 ? "r" : "l"); p2 = anchor(b, dx > 0 ? "l" : "r");
      markPort(a.id, dx > 0 ? "r" : "l"); markPort(b.id, dx > 0 ? "l" : "r");
    } else {
      p1 = anchor(a, dy > 0 ? "b" : "t"); p2 = anchor(b, dy > 0 ? "t" : "b");
      markPort(a.id, dy > 0 ? "b" : "t"); markPort(b.id, dy > 0 ? "t" : "b");
    }
    var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    var k = Math.max(40, Math.min(260, dist * 0.42));
    var c1 = { x: p1.x + p1.dx * k, y: p1.y + p1.dy * k };
    var c2 = { x: p2.x + p2.dx * k, y: p2.y + p2.dy * k };
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M " + fmt(p1.x) + " " + fmt(p1.y) + " C " + fmt(c1.x) + " " + fmt(c1.y) + ", " + fmt(c2.x) + " " + fmt(c2.y) + ", " + fmt(p2.x) + " " + fmt(p2.y));
    var cross = a.zone !== b.zone;
    path.setAttribute("class", "edge" + (cross ? " cross" : ""));
    svg.appendChild(path);
    edges.push({ a: e[0], b: e[1], el: path, cross: cross });
  });

  // Build Cluster-to-Cluster Optic Fibers
  var clinkCounts = {}, clusterNeighbours = {};
  clusters.forEach(function (c) { clusterNeighbours[c.id] = {}; });
  D.edges.forEach(function (e) {
    var za = nodes.get(e[0]).zone, zb = nodes.get(e[1]).zone;
    if (za === zb) return;
    var key = [za, zb].sort().join("|");
    clinkCounts[key] = (clinkCounts[key] || 0) + 1;
    clusterNeighbours[za][zb] = (clusterNeighbours[za][zb] || 0) + 1;
    clusterNeighbours[zb][za] = (clusterNeighbours[zb][za] || 0) + 1;
  });

  function rectAnchor(r, tx, ty) {
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return { x: cx, y: cy };
    var sx = dx ? (r.w / 2) / Math.abs(dx) : Infinity;
    var sy = dy ? (r.h / 2) / Math.abs(dy) : Infinity;
    var t = Math.min(sx, sy);
    return { x: cx + dx * t, y: cy + dy * t, vertical: sy < sx };
  }

  var clinks = [];
  Object.keys(clinkCounts).forEach(function (key) {
    var parts = key.split("|"), a = clusterMap[parts[0]], b = clusterMap[parts[1]];
    var ca = { x: a.rect.x + a.rect.w / 2, y: a.rect.y + a.rect.h / 2 };
    var cb = { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 };
    var p1 = rectAnchor(a.rect, cb.x, cb.y), p2 = rectAnchor(b.rect, ca.x, ca.y);
    var mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    var d = (p1.vertical && p2.vertical)
      ? "M " + p1.x + " " + p1.y + " C " + p1.x + " " + my + ", " + p2.x + " " + my + ", " + p2.x + " " + p2.y
      : "M " + p1.x + " " + p1.y + " C " + mx + " " + p1.y + ", " + mx + " " + p2.y + ", " + p2.x + " " + p2.y;
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", "clink");
    var count = clinkCounts[key];
    path.style.strokeWidth = (2 + Math.min(5.5, count * 0.35)).toFixed(1);
    clinksSvg.appendChild(path);
    var label = document.createElementNS(NS, "text");
    label.setAttribute("x", mx); label.setAttribute("y", my - 8);
    label.setAttribute("class", "clink-label");
    label.textContent = count;
    clinksSvg.appendChild(label);
    clinks.push({ a: a.id, b: b.id, count: count, el: path, label: label });
  });

  $("stats").textContent = D.nodes.length + " dossiers · " + D.edges.length + " links · " + clusters.length + " domains · " + D.trails.length + " trails";

  /* ==================== MAP MODES & CAMERA ==================== */
  var currentView = "map"; // "map" | "iceberg" | "trails" | "atlas"
  var mode = "overview";   // "overview" | "focus"
  var focusedZone = null;
  var hoverSlab = null;
  var selectedId = null;
  var icebergFilterZone = null; // null = all clusters

  var cam = { x: 0, y: 0, scale: 0.25, tx: 0, ty: 0, ts: 0.25 };
  var MIN_S = 0.08, MAX_S = 2.4;
  var vw = function () { return window.innerWidth; };
  var vh = function () { return window.innerHeight; };
  var clampScale = function (s) { return Math.max(MIN_S, Math.min(MAX_S, s)); };

  function cardInteractive(n) { return mode === "focus" && n.zone === focusedZone; }

  function updateClusterLinks(activeZone) {
    clinks.forEach(function (l) {
      var hot = !!activeZone && (l.a === activeZone || l.b === activeZone);
      l.el.classList.toggle("hot", hot);
      l.el.classList.toggle("cold", !!activeZone && !hot);
      l.label.classList.toggle("hot", hot);
      if (hot) {
        var other = l.a === activeZone ? l.b : l.a;
        var col = zoneInfo(other).color;
        l.el.style.setProperty("--lc", col);
        l.label.style.setProperty("--lc", col);
      } else {
        l.el.style.removeProperty("--lc");
      }
    });
  }

  function updateSlabClasses() {
    var active = mode === "overview" ? hoverSlab : focusedZone;
    clusters.forEach(function (c) {
      var el = clusterEls[c.id];
      el.classList.remove("slab-hover", "slab-linked", "slab-unlinked", "slab-focused", "slab-neighbour", "slab-other");
      if (hoverSlab === c.id && !(mode === "focus" && focusedZone === c.id)) el.classList.add("slab-hover");
      if (mode === "overview") {
        if (hoverSlab && hoverSlab !== c.id) {
          el.classList.add(clusterNeighbours[hoverSlab][c.id] ? "slab-linked" : "slab-unlinked");
        }
      } else {
        if (focusedZone === c.id) el.classList.add("slab-focused");
        else if (clusterNeighbours[focusedZone][c.id]) el.classList.add("slab-neighbour");
        else el.classList.add("slab-other");
      }
    });
    nodes.forEach(function (n) {
      var el = cardEls.get(n.id);
      var interactive = cardInteractive(n);
      el.tabIndex = interactive ? 0 : -1;
      el.classList.toggle("card-outside", mode === "focus" && n.zone !== focusedZone);
    });
    updateClusterLinks(active);
    var hint = $("hint");
    if (hint) {
      hint.innerHTML = mode === "overview"
        ? "Hover a cluster to trace cross-links · Click any cluster to zoom in · Press <kbd>C</kbd> for Interest Compass"
        : "Focused: <strong>" + zoneInfo(focusedZone).label + "</strong> · Click any dossier to trace its red-string links · <kbd>Esc</kbd> for Overview";
    }
  }

  function fitBoard(immediate) {
    var top = isMobile() ? 104 : 114;
    var bottom = isMobile() ? 76 : 62;
    var side = isMobile() ? 12 : 36;
    var availW = vw() - side * 2, availH = vh() - top - bottom;
    var s = clampScale(Math.min(availW / BOARD_W, availH / BOARD_H));
    cam.ts = s;
    cam.tx = (vw() - BOARD_W * s) / 2;
    cam.ty = top + (availH - BOARD_H * s) / 2;
    if (immediate || reducedMotion) { cam.x = cam.tx; cam.y = cam.ty; cam.scale = cam.ts; }
  }

  function focusSlabView(c) {
    var top = isMobile() ? 104 : 114;
    var bottom = isMobile() ? 76 : 56;
    var side = isMobile() ? 12 : 24;
    var availW = vw() - side * 2, availH = vh() - top - bottom;
    var fitS = Math.min(availW / c.rect.w, availH / c.rect.h);
    var s = clampScale(fitS * (isMobile() ? 0.92 : 0.82));
    cam.ts = s;
    var cx = vw() / 2;
    if (!inspector.hidden && !isMobile()) cx = (vw() - 416) / 2;
    cam.tx = cx - (c.rect.x + c.rect.w / 2) * s;
    cam.ty = top + availH / 2 - (c.rect.y + c.rect.h / 2) * s;
  }

  function focusOn(wx, wy, scale) {
    cam.ts = clampScale(scale);
    var cx = vw() / 2;
    if (!inspector.hidden && !isMobile()) cx = (vw() - 416) / 2;
    cam.tx = cx - wx * cam.ts;
    cam.ty = (isMobile() ? vh() * 0.34 : vh() / 2) - wy * cam.ts;
  }

  function zoomAt(sx, sy, factor) {
    var ns = clampScale(cam.ts * factor);
    var wx = (sx - cam.tx) / cam.ts, wy = (sy - cam.ty) / cam.ts;
    cam.ts = ns;
    cam.tx = sx - wx * ns;
    cam.ty = sy - wy * ns;
  }

  function enterFocus(zone, opts) {
    opts = opts || {};
    var c = clusterMap[zone];
    if (!c) return;
    mode = "focus";
    focusedZone = zone;
    hoverSlab = null;
    document.body.classList.remove("mode-overview");
    document.body.classList.add("mode-focus");
    if (selectedId && nodes.get(selectedId).zone !== zone && !opts.keepSelection) closeDossier(false);
    clearHighlight();
    if (selectedId) highlightSelected(selectedId);
    updateSlabClasses();
    refreshZonePillsUI();
    if (!opts.noZoom) focusSlabView(c);
    drawMinimap();
  }

  function exitToOverview() {
    mode = "overview";
    focusedZone = null;
    hoverSlab = null;
    document.body.classList.add("mode-overview");
    document.body.classList.remove("mode-focus");
    if (selectedId) closeDossier(false);
    clearHighlight();
    updateSlabClasses();
    refreshZonePillsUI();
    fitBoard(false);
    drawMinimap();
  }

  clusters.forEach(function (c) {
    var el = clusterEls[c.id];
    el.addEventListener("mouseenter", function () { hoverSlab = c.id; updateSlabClasses(); });
    el.addEventListener("mouseleave", function () { if (hoverSlab === c.id) { hoverSlab = null; updateSlabClasses(); } });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        if (!(mode === "focus" && focusedZone === c.id)) enterFocus(c.id);
      }
    });
  });

  function slabAt(target) {
    if (!target || !target.closest) return null;
    var el = target.closest(".cluster");
    return el ? el.dataset.zone : null;
  }

  /* ==================== HIGHLIGHTING & TRAIL FIBERS ==================== */
  var activeTrail = null; // { trail, index }

  function getTrailEdgeSet() {
    var set = new Set();
    if (!activeTrail) return set;
    var steps = activeTrail.trail.steps;
    for (var i = 0; i < steps.length - 1; i++) {
      set.add([steps[i].id, steps[i + 1].id].sort().join("|"));
    }
    return set;
  }

  function getTrailNodeSet() {
    var set = new Set();
    if (!activeTrail) return set;
    activeTrail.trail.steps.forEach(function (s) { set.add(s.id); });
    return set;
  }

  function setEdgeActive(e, on, focusId, isTrailEdge) {
    e.el.classList.toggle("active", on);
    e.el.classList.toggle("trail-edge", !!isTrailEdge);
    e.el.classList.toggle("flow", on && !reducedMotion);
    e.el.classList.toggle("dim", !on && !isTrailEdge);
    if (on || isTrailEdge) {
      var other = focusId ? (e.a === focusId ? e.b : e.a) : e.a;
      var col = isTrailEdge ? "#ff4d6d" : zoneInfo(nodes.get(other).zone).color;
      e.el.style.setProperty("--ec", col);
      svgTop.appendChild(e.el);
    } else {
      e.el.style.removeProperty("--ec");
      if (e.el.parentNode !== svg) svg.appendChild(e.el);
    }
  }

  function previewNode(id) {
    var nb = adj.get(id) || new Set();
    var tEdges = getTrailEdgeSet();
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("connected", nb.has(nid));
      el.classList.toggle("dim", nid !== id && !nb.has(nid));
    });
    edges.forEach(function (e) {
      var key = [e.a, e.b].sort().join("|");
      setEdgeActive(e, e.a === id || e.b === id, id, tEdges.has(key));
    });
    svg.classList.add("has-focus"); svgTop.classList.add("has-focus");
  }

  function highlightSelected(id) {
    var nb = adj.get(id) || new Set();
    var tEdges = getTrailEdgeSet();
    var tNodes = getTrailNodeSet();
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("selected", nid === id);
      el.classList.toggle("connected", nb.has(nid));
      el.classList.toggle("trail-node", tNodes.has(nid) && nid !== id);
      el.classList.toggle("dim", nid !== id && !nb.has(nid) && !tNodes.has(nid));
      el.setAttribute("aria-pressed", nid === id ? "true" : "false");
    });
    edges.forEach(function (e) {
      var key = [e.a, e.b].sort().join("|");
      setEdgeActive(e, e.a === id || e.b === id, id, tEdges.has(key));
    });
    svg.classList.add("has-focus"); svgTop.classList.add("has-focus");
  }

  function clearHighlight() {
    var tEdges = getTrailEdgeSet();
    var tNodes = getTrailNodeSet();
    cardEls.forEach(function (el, nid) {
      el.classList.remove("dim", "connected", "selected");
      el.classList.toggle("trail-node", tNodes.has(nid));
      el.setAttribute("aria-pressed", "false");
    });
    edges.forEach(function (e) {
      var key = [e.a, e.b].sort().join("|");
      setEdgeActive(e, false, null, tEdges.has(key));
      e.el.classList.remove("dim");
    });
    svg.classList.remove("has-focus"); svgTop.classList.remove("has-focus");
    drawMinimap();
  }

  /* ==================== 4-TAB DOSSIER INSPECTOR & PUSH-ME-DEEPER ==================== */
  var insTabs = [$("tab-overview"), $("tab-links"), $("tab-religious"), $("tab-sources")];
  function setInsTab(which, focusTab) {
    insTabs.forEach(function (t) {
      var on = t.id === "tab-" + which;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focusTab) $("tab-" + which).focus();
  }
  insTabs.forEach(function (t) {
    t.addEventListener("click", function () { setInsTab(t.id.replace("tab-", ""), false); });
  });

  function computeSmartHops(n) {
    var nbs = Array.from(adj.get(n.id) || []).map(function (tid) { return nodes.get(tid); }).filter(Boolean);
    var picks = [];
    var used = new Set();

    function addPick(node, tag, color) {
      if (!node || used.has(node.id)) return;
      used.add(node.id);
      picks.push({ node: node, tag: tag, color: color, why: reasons.get([n.id, node.id].sort().join("|")) || node.sub });
    }

    // 1. Dive Deeper (higher iceberg tier, preferring unvisited)
    var deeper = nbs.filter(function (x) { return x.depth > n.depth; })
      .sort(function (a, b) { return (visited.has(a.id) ? 1 : 0) - (visited.has(b.id) ? 1 : 0) || b.depth - a.depth; });
    if (deeper.length) addPick(deeper[0], "Dive Deeper · T" + deeper[0].depth, "#ff4d6d");

    // 2. Cross-Domain Bridge (different cluster, prioritizing Religions / Esoteric / Cults or unvisited)
    var cross = nbs.filter(function (x) { return x.zone !== n.zone && !used.has(x.id); })
      .sort(function (a, b) {
        var scoreA = (visited.has(a.id) ? 0 : 3) + (a.zone === "cults" || a.zone === "religions" || a.zone === "esoteric" ? 2 : 0);
        var scoreB = (visited.has(b.id) ? 0 : 3) + (b.zone === "cults" || b.zone === "religions" || b.zone === "esoteric" ? 2 : 0);
        return scoreB - scoreA;
      });
    if (cross.length) addPick(cross[0], "Cross-Jump · " + zoneInfo(cross[0].zone).short, zoneInfo(cross[0].zone).color);

    // 3. Unvisited Next Thread or Surface Context
    var remaining = nbs.filter(function (x) { return !used.has(x.id); })
      .sort(function (a, b) { return (visited.has(a.id) ? 1 : 0) - (visited.has(b.id) ? 1 : 0) || a.depth - b.depth; });
    if (remaining.length) {
      var lbl = remaining[0].depth < n.depth ? "Historical Anchor · T" + remaining[0].depth : "Next Thread";
      addPick(remaining[0], lbl, "#6ec8ff");
    }
    return picks;
  }

  function renderInspector(id) {
    var n = nodes.get(id);
    var zi = zoneInfo(n.zone);
    var ti = tierInfo(n.depth);
    inspector.style.setProperty("--zc", zi.color);

    $("ins-zone").textContent = zi.order + " · " + zi.short;
    $("ins-depth").textContent = "TIER " + n.depth + " · " + ti.name;
    $("ins-title").textContent = n.title;
    $("ins-meta-line").textContent = [n.categoryTag, n.era].filter(Boolean).join("  ·  ") || zi.label;

    $("ins-context").textContent = n.context || "";
    $("ins-weird").textContent = n.weird || "";
    $("ins-weird-box").hidden = !n.weird;

    $("ins-beliefs").textContent = n.beliefs || "";
    $("ins-beliefs-box").hidden = !n.beliefs;

    $("ins-cult").textContent = n.cultDynamics || "";
    $("ins-cult-box").hidden = !n.cultDynamics;

    $("ins-sub").textContent = n.sub || "—";

    // Render "Push Deeper" Smart Hops
    var hopsBox = $("ins-hops-list");
    hopsBox.innerHTML = "";
    computeSmartHops(n).forEach(function (h) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hop-btn";
      btn.style.setProperty("--hc", h.color);
      btn.innerHTML =
        '<span class="hop-tag"></span>' +
        '<span class="hop-info"><span class="hop-title"></span><span class="hop-why"></span></span>' +
        '<span class="hop-arrow" aria-hidden="true">→</span>';
      btn.querySelector(".hop-tag").textContent = h.tag;
      btn.querySelector(".hop-title").textContent = h.node.title;
      btn.querySelector(".hop-why").textContent = h.why;
      btn.addEventListener("click", function () { openDossier(h.node.id, { fly: currentView === "map" }); });
      hopsBox.appendChild(btn);
    });

    // Render Links Tab
    var deg = adj.get(id).size;
    var groups = {};
    (adj.get(id) || new Set()).forEach(function (tid) {
      var z = nodes.get(tid).zone;
      (groups[z] = groups[z] || []).push(nodes.get(tid));
    });
    var zoneKeys = Object.keys(groups).sort(function (a, b) {
      if (a === n.zone) return -1; if (b === n.zone) return 1;
      return zoneInfo(a).order - zoneInfo(b).order;
    });
    $("tab-links-count").textContent = deg;
    $("ins-degree").textContent = deg + " connection" + (deg === 1 ? "" : "s") + " spanning " + zoneKeys.length + " domain" + (zoneKeys.length === 1 ? "" : "s");

    var linksBox = $("ins-links");
    linksBox.innerHTML = "";
    zoneKeys.forEach(function (z) {
      var g = document.createElement("div");
      g.className = "ins-group";
      var h = document.createElement("p");
      h.className = "ins-group-title";
      h.style.setProperty("--zc", zoneInfo(z).color);
      h.textContent = zoneInfo(z).label + (z === n.zone ? " (same cluster)" : "") + " · " + groups[z].length;
      g.appendChild(h);
      var ul = document.createElement("ul");
      ul.className = "ins-links";
      groups[z].sort(function (a, b) { return a.title.localeCompare(b.title); }).forEach(function (t) {
        var li = document.createElement("li");
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ins-link";
        btn.style.setProperty("--zc", zoneInfo(t.zone).color);
        var why = reasons.get([id, t.id].sort().join("|")) || "";
        btn.innerHTML = '<span class="ins-link-title"></span><span class="ins-link-arrow">→</span><span class="ins-link-reason"></span>';
        btn.querySelector(".ins-link-title").textContent = t.title + " (T" + t.depth + ")";
        btn.querySelector(".ins-link-reason").textContent = why;
        btn.addEventListener("click", function () { openDossier(t.id, { fly: currentView === "map" }); });
        li.appendChild(btn);
        ul.appendChild(li);
      });
      g.appendChild(ul);
      linksBox.appendChild(g);
    });

    // Render Faiths & Cults Tab
    var relList = $("ins-religious");
    relList.innerHTML = "";
    var rel = n.religious || [];
    var faithNeighbors = Array.from(adj.get(id) || [])
      .map(function (tid) { return nodes.get(tid); })
      .filter(function (x) { return x && (x.zone === "religions" || x.zone === "esoteric" || x.zone === "cults"); });
    $("tab-religious-count").textContent = rel.length + faithNeighbors.length;

    if (faithNeighbors.length) {
      faithNeighbors.forEach(function (fn) {
        var li = document.createElement("li");
        li.className = "ins-rel";
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ins-link";
        btn.style.setProperty("--zc", zoneInfo(fn.zone).color);
        btn.innerHTML = '<span class="ins-link-title"></span><span class="ins-link-arrow">→</span><span class="ins-link-reason"></span>';
        btn.querySelector(".ins-link-title").textContent = fn.title + " · " + zoneInfo(fn.zone).short;
        btn.querySelector(".ins-link-reason").textContent = reasons.get([id, fn.id].sort().join("|")) || fn.sub;
        btn.addEventListener("click", function () { openDossier(fn.id, { fly: currentView === "map" }); });
        li.style.padding = "0"; li.style.border = "0"; li.style.background = "transparent";
        li.appendChild(btn);
        relList.appendChild(li);
      });
    }
    if (rel.length) {
      rel.forEach(function (r) {
        var li = document.createElement("li");
        li.className = "ins-rel";
        var tag = document.createElement("span");
        tag.className = "ins-rel-tag";
        tag.textContent = r.tag;
        var note = document.createElement("p");
        note.className = "ins-rel-note";
        note.textContent = r.note;
        li.appendChild(tag); li.appendChild(note);
        relList.appendChild(li);
      });
    }
    if (!rel.length && !faithNeighbors.length) {
      var emp = document.createElement("li");
      emp.className = "ins-rel-empty";
      emp.textContent = "No direct religious or cult linkage recorded for this topic. Open the Religions & Atlas view to explore all 14 world religions, 12 esoteric traditions, and 16 documented cults.";
      relList.appendChild(emp);
    }

    // Render Online Research Tab
    var sources = n.sources || [];
    $("tab-sources-count").textContent = sources.length;
    var sBox = $("ins-sources");
    sBox.innerHTML = "";
    var badgeLabels = { wiki: "WIKI", archive: "FOIA / ARCHIVE", encyclopedia: "BRITANNICA", academic: "ACADEMIC", research: "RESEARCH" };
    sources.forEach(function (s) {
      var a = document.createElement("a");
      a.className = "source-link";
      a.href = s.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.innerHTML = '<span class="source-badge ' + (s.type || "wiki") + '">' + (badgeLabels[s.type] || "LINK") + '</span><span class="source-label"></span><span class="source-ext" aria-hidden="true">↗</span>';
      a.querySelector(".source-label").textContent = s.label;
      sBox.appendChild(a);
    });

    var q = encodeURIComponent(n.title);
    var deepSearches = [
      { label: "Google Scholar ↗", url: "https://scholar.google.com/scholar?q=" + q },
      { label: "Internet Archive ↗", url: "https://archive.org/search?query=" + q },
      { label: "CIA FOIA Vault ↗", url: "https://www.cia.gov/readingroom/search/site/" + q },
      { label: "Britannica Search ↗", url: "https://www.britannica.com/search?query=" + q }
    ];
    var dsBox = $("ins-search-links");
    dsBox.innerHTML = "";
    deepSearches.forEach(function (ds) {
      var a = document.createElement("a");
      a.className = "deep-search-pill";
      a.href = ds.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = ds.label;
      dsBox.appendChild(a);
    });

    setInsTab("overview", false);
    inspector.hidden = false;
    insBackdrop.hidden = false;
    document.body.classList.add("inspector-open");
    inspector.querySelector(".ins-body").scrollTop = 0;
  }

  function openDossier(id, opts) {
    opts = opts || {};
    var n = nodes.get(id);
    if (!n) return;
    selectedId = id;
    recordVisit(id);
    setDepthAtmosphere(n.depth);

    if (currentView === "map") {
      if (mode !== "focus" || focusedZone !== n.zone) enterFocus(n.zone, { noZoom: true, keepSelection: true });
      highlightSelected(id);
      if (opts.fly !== false) focusOn(n.x, n.y, Math.max(cam.ts, isMobile() ? 0.65 : 0.82));
      drawMinimap();
    }
    renderInspector(id);
    // Sync visited markers in scroll views
    document.querySelectorAll('.dossier-card[data-id="' + id + '"]').forEach(function (el) {
      el.classList.add("visited");
      var v = el.querySelector(".dc-visited");
      if (v) v.textContent = "✓ Explored";
    });
    announce(n.title + " dossier opened. Tier " + n.depth + ".");
  }

  function closeDossier(returnFocus) {
    var prev = selectedId;
    selectedId = null;
    inspector.hidden = true;
    insBackdrop.hidden = true;
    document.body.classList.remove("inspector-open");
    clearHighlight();
    if (returnFocus && prev && cardEls.get(prev) && currentView === "map") cardEls.get(prev).focus();
  }

  $("ins-close").addEventListener("click", function () { closeDossier(true); });
  insBackdrop.addEventListener("click", function () { closeDossier(false); });
  $("ins-locate").addEventListener("click", function () {
    if (!selectedId) return;
    var id = selectedId;
    switchView("map");
    openDossier(id, { fly: true });
  });

  /* ==================== HYBRID VIEW SWITCHER ==================== */
  function switchView(view) {
    currentView = view;
    document.body.classList.remove("view-map", "view-iceberg", "view-trails", "view-atlas");
    document.body.classList.add("view-" + view);

    icebergScroll.hidden = view !== "iceberg";
    trailsView.hidden = view !== "trails";
    atlasView.hidden = view !== "atlas";

    document.querySelectorAll(".view-tab").forEach(function (t) {
      t.setAttribute("aria-selected", t.dataset.view === view ? "true" : "false");
    });
    document.querySelectorAll(".mnav-btn[data-view]").forEach(function (b) {
      var on = b.dataset.view === view;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });

    refreshZonePillsUI();
    var hint = $("hint");
    if (view === "map") {
      if (mode === "overview") fitBoard(false);
      updateSlabClasses();
      drawMinimap();
    } else if (view === "iceberg") {
      updateIcebergScrollDepth();
      if (hint) hint.innerHTML = "Scroll past the Waterline from 0m to 4,500m · Click any domain pill above to filter · Press <kbd>C</kbd> for Compass";
    } else if (view === "trails") {
      if (hint) hint.innerHTML = "Pick any guided Rabbit Hole Trail to trace the glowing red-string path step by step";
    } else if (view === "atlas") {
      if (hint) hint.innerHTML = "Browse all 14 World Religions, 15 Esoteric Traditions, 16 Documented Cults &amp; 119 Follow-the-White-Rabbit Dossiers";
    }
    announce("Switched to " + view + " view.");
  }

  document.querySelectorAll(".view-tab").forEach(function (t) {
    t.addEventListener("click", function () { switchView(t.dataset.view); });
  });
  document.querySelectorAll(".mnav-btn[data-view]").forEach(function (b) {
    b.addEventListener("click", function () { switchView(b.dataset.view); });
  });
  $("brand-home").addEventListener("click", function () {
    if (currentView !== "map") switchView("map");
    exitToOverview();
  });

  /* ==================== CLUSTER RIBBON PILLS ==================== */
  var pillsBox = $("zone-pills");
  var allPill = document.createElement("button");
  allPill.type = "button";
  allPill.className = "pill all";
  allPill.setAttribute("aria-pressed", "true");
  allPill.innerHTML = 'All Domains <span class="count">' + D.nodes.length + '</span>';
  pillsBox.appendChild(allPill);

  var zonePills = {};
  clusters.forEach(function (c) {
    var p = document.createElement("button");
    p.type = "button";
    p.className = "pill";
    p.style.setProperty("--zc", c.color);
    p.setAttribute("aria-pressed", "false");
    p.title = c.label + " — " + c.desc;
    p.innerHTML = '<span></span><span class="count">' + c.count + '</span>';
    p.firstChild.textContent = c.short;
    p.addEventListener("click", function () {
      if (currentView === "map") {
        enterFocus(c.id);
      } else if (currentView === "iceberg") {
        icebergFilterZone = (icebergFilterZone === c.id) ? null : c.id;
        renderIcebergTiers();
        refreshZonePillsUI();
      }
    });
    zonePills[c.id] = p;
    pillsBox.appendChild(p);
  });

  allPill.addEventListener("click", function () {
    if (currentView === "map") {
      exitToOverview();
    } else if (currentView === "iceberg") {
      icebergFilterZone = null;
      renderIcebergTiers();
      refreshZonePillsUI();
    }
  });

  function refreshZonePillsUI() {
    var active = currentView === "map" ? focusedZone : icebergFilterZone;
    allPill.setAttribute("aria-pressed", !active ? "true" : "false");
    Object.keys(zonePills).forEach(function (z) {
      zonePills[z].setAttribute("aria-pressed", active === z ? "true" : "false");
    });
  }

  /* ==================== BUILD VIEW 2: ICEBERG DEPTH EXPLORER ==================== */
  function makeDossierCard(n) {
    var zi = zoneInfo(n.zone);
    var deg = adj.get(n.id).size;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dossier-card" + (visited.has(n.id) ? " visited" : "");
    btn.dataset.id = n.id;
    btn.style.setProperty("--zc", zi.color);
    btn.innerHTML =
      '<div class="dc-top">' +
        '<span class="dc-zone"></span>' +
        '<span class="dc-era"></span>' +
      '</div>' +
      '<h3 class="dc-title"></h3>' +
      '<p class="dc-excerpt"></p>' +
      '<div class="dc-foot">' +
        '<span class="dc-links-pill">' + deg + ' links · T' + n.depth + '</span>' +
        '<span class="dc-visited">' + (visited.has(n.id) ? "✓ Explored" : "Open dossier →") + '</span>' +
      '</div>';
    btn.querySelector(".dc-zone").textContent = zi.short;
    btn.querySelector(".dc-era").textContent = n.era || ("Tier " + n.depth);
    btn.querySelector(".dc-title").textContent = n.title;
    btn.querySelector(".dc-excerpt").textContent = n.weird || n.context;
    btn.addEventListener("click", function () { openDossier(n.id, { fly: false }); });
    return btn;
  }

  function renderIcebergTiers() {
    var jumps = $("iceberg-tier-jumps");
    var container = $("iceberg-tiers");
    jumps.innerHTML = "";
    container.innerHTML = "";

    (D.depthTiers || []).forEach(function (t) {
      var list = D.nodes.filter(function (n) {
        return n.depth === t.tier && (!icebergFilterZone || n.zone === icebergFilterZone);
      });

      var jBtn = document.createElement("button");
      jBtn.type = "button";
      jBtn.className = "tier-jump-btn";
      jBtn.style.setProperty("--tc", t.color);
      jBtn.innerHTML = 'T' + t.tier + ' ' + t.name + ' <span>' + list.length + '</span>';
      jBtn.addEventListener("click", function () {
        var target = $("tier-sec-" + t.tier);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      jumps.appendChild(jBtn);

      if (t.tier === 2) {
        var wl = document.createElement("div");
        wl.className = "waterline-divider";
        wl.innerHTML = '<span class="waterline-pill">▼ WATERLINE · SUBMERGED BELOW PUBLIC SURFACE ▼</span>';
        container.appendChild(wl);
      }

      if (!list.length) return;

      var sec = document.createElement("section");
      sec.className = "tier-section";
      sec.id = "tier-sec-" + t.tier;
      sec.dataset.tier = t.tier;
      sec.style.setProperty("--tc", t.color);
      sec.innerHTML =
        '<div class="tier-header">' +
          '<div>' +
            '<div class="tier-kicker">TIER 0' + t.tier + ' · ' + t.meters + ' · ' + t.subtitle + '</div>' +
            '<h2 class="tier-title">' + t.name + '</h2>' +
            '<p class="tier-desc">' + t.desc + '</p>' +
          '</div>' +
          '<span class="tier-count">' + list.length + ' dossier' + (list.length === 1 ? '' : 's') + '</span>' +
        '</div>' +
        '<div class="tier-grid"></div>';
      var grid = sec.querySelector(".tier-grid");
      list.sort(function (a, b) { return zoneInfo(a.zone).order - zoneInfo(b.zone).order || a.title.localeCompare(b.title); })
        .forEach(function (n) { grid.appendChild(makeDossierCard(n)); });
      container.appendChild(sec);
    });
  }

  function updateIcebergScrollDepth() {
    if (currentView !== "iceberg") return;
    var maxScroll = Math.max(1, icebergScroll.scrollHeight - icebergScroll.clientHeight);
    var ratio = Math.max(0, Math.min(1, icebergScroll.scrollTop / maxScroll));
    var meters = Math.round(ratio * 4500);
    $("depth-rail-fill").style.height = Math.max(6, Math.round(ratio * 100)) + "%";
    $("depth-rail-readout").textContent = meters.toLocaleString() + "m";
    var tier = ratio < 0.16 ? 1 : ratio < 0.40 ? 2 : ratio < 0.65 ? 3 : ratio < 0.84 ? 4 : 5;
    setDepthAtmosphere(tier);
  }
  icebergScroll.addEventListener("scroll", updateIcebergScrollDepth, { passive: true });

  /* ==================== BUILD VIEW 3: CURATED RABBIT HOLE TRAILS ==================== */
  function startTrail(trailId, startIdx) {
    var trail = D.trails.find(function (t) { return t.id === trailId; });
    if (!trail) return;
    activeTrail = { trail: trail, index: startIdx || 0 };
    if (currentView !== "map" && !isMobile()) switchView("map");
    updateTrailHUD();
    goToTrailStep(activeTrail.index);
  }

  function goToTrailStep(idx) {
    if (!activeTrail) return;
    var steps = activeTrail.trail.steps;
    activeTrail.index = Math.max(0, Math.min(steps.length - 1, idx));
    updateTrailHUD();
    var step = steps[activeTrail.index];
    openDossier(step.id, { fly: currentView === "map" });
  }

  function updateTrailHUD() {
    var hud = $("trail-hud");
    document.body.classList.toggle("trail-active", !!activeTrail);
    if (!activeTrail) { hud.hidden = true; clearHighlight(); return; }
    var t = activeTrail.trail;
    var i = activeTrail.index;
    var steps = t.steps;
    hud.hidden = false;
    $("trail-hud-title").textContent = t.title;
    $("trail-hud-step").textContent = "Step " + (i + 1) + " / " + steps.length;
    $("trail-hud-bridge").textContent = steps[i].bridge;
    var dots = $("trail-hud-dots");
    dots.innerHTML = "";
    steps.forEach(function (s, idx) {
      var d = document.createElement("span");
      d.className = "trail-dot" + (idx < i ? " done" : idx === i ? " current" : "");
      dots.appendChild(d);
    });
    $("trail-prev").disabled = i === 0;
    $("trail-next").textContent = (i === steps.length - 1) ? "Complete Trail ✓" : "Next Stop →";
  }

  $("trail-prev").addEventListener("click", function () { if (activeTrail && activeTrail.index > 0) goToTrailStep(activeTrail.index - 1); });
  $("trail-next").addEventListener("click", function () {
    if (!activeTrail) return;
    if (activeTrail.index < activeTrail.trail.steps.length - 1) {
      goToTrailStep(activeTrail.index + 1);
    } else {
      activeTrail = null;
      updateTrailHUD();
      announce("Rabbit Hole Trail completed!");
      switchView("trails");
    }
  });
  $("trail-hud-close").addEventListener("click", function () { activeTrail = null; updateTrailHUD(); });

  function renderTrails() {
    var grid = $("trails-grid");
    grid.innerHTML = "";
    D.trails.forEach(function (t) {
      var card = document.createElement("article");
      card.className = "trail-card";
      card.style.setProperty("--tc", t.color);
      var chainHtml = t.steps.map(function (s) {
        var n = nodes.get(s.id);
        return '<span class="trail-node-chip">' + (n ? n.title : s.id) + '</span>';
      }).join('<span class="trail-arrow">→</span>');

      card.innerHTML =
        '<div class="trail-meta-row">' +
          '<span class="trail-depth-pill">' + t.depthRange + ' · ' + t.steps.length + ' Stops</span>' +
          '<span class="trail-time">~' + t.estimatedMins + '</span>' +
        '</div>' +
        '<h2 class="trail-title"></h2>' +
        '<p class="trail-tagline"></p>' +
        '<div class="trail-chain">' + chainHtml + '</div>' +
        '<div class="trail-card-foot">' +
          '<button type="button" class="btn primary-red trail-start-btn">Begin Descent →</button>' +
        '</div>';
      card.querySelector(".trail-title").textContent = t.title;
      card.querySelector(".trail-tagline").textContent = t.tagline;
      card.querySelector(".trail-start-btn").addEventListener("click", function () { startTrail(t.id, 0); });
      grid.appendChild(card);
    });
  }

  /* ==================== BUILD VIEW 4: RELIGIONS, CULTS & ATLAS ==================== */
  var atlasFilter = "all";
  function renderAtlas() {
    var box = $("atlas-sections");
    box.innerHTML = "";
    var list = clusters.filter(function (c) {
      if (atlasFilter === "all") return true;
      if (atlasFilter === "conspiracies") return c.id !== "religions" && c.id !== "esoteric" && c.id !== "cults";
      return c.id === atlasFilter;
    });
    // Put Religions, Esoteric & Cults first in Atlas view for instant discoverability!
    if (atlasFilter === "all") {
      var prio = { religions: 1, cults: 2, esoteric: 3 };
      list = list.slice().sort(function (a, b) {
        return (prio[a.id] || 10 + a.order) - (prio[b.id] || 10 + b.order);
      });
    }

    list.forEach(function (c) {
      var sec = document.createElement("section");
      sec.className = "atlas-cluster-block";
      sec.style.setProperty("--zc", c.color);
      sec.innerHTML =
        '<div class="atlas-cluster-head">' +
          '<div>' +
            '<h2 class="atlas-cluster-title"></h2>' +
            '<p class="atlas-cluster-desc"></p>' +
          '</div>' +
          '<button type="button" class="btn small">Open on Map →</button>' +
        '</div>' +
        '<div class="tier-grid"></div>';
      sec.querySelector(".atlas-cluster-title").textContent = c.label + " (" + c.count + ")";
      sec.querySelector(".atlas-cluster-desc").textContent = c.desc;
      sec.querySelector("button").addEventListener("click", function () {
        switchView("map");
        enterFocus(c.id);
      });
      var grid = sec.querySelector(".tier-grid");
      D.nodes.filter(function (n) { return n.zone === c.id; })
        .sort(function (a, b) { return a.depth - b.depth || a.title.localeCompare(b.title); })
        .forEach(function (n) { grid.appendChild(makeDossierCard(n)); });
      box.appendChild(sec);
    });
  }

  document.querySelectorAll(".atlas-chip[data-atlas]").forEach(function (chip) {
    chip.addEventListener("click", function () {
      atlasFilter = chip.dataset.atlas;
      document.querySelectorAll(".atlas-chip[data-atlas]").forEach(function (x) { x.classList.toggle("active", x === chip); });
      renderAtlas();
    });
  });
  var btnChart = $("btn-open-chart");
  if (btnChart) btnChart.addEventListener("click", function () { openModal("chart-dialog"); });

  /* ==================== INTEREST COMPASS & MODALS ==================== */
  function openModal(id) {
    var d = $(id);
    if (!d) return;
    if (id === "journey-dialog") updateJourneyUI();
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function closeModal(id) {
    var d = $(id);
    if (!d) return;
    if (d.close) d.close(); else d.removeAttribute("open");
  }
  document.querySelectorAll("[data-close]").forEach(function (btn) {
    btn.addEventListener("click", function () { closeModal(btn.dataset.close); });
  });
  document.querySelectorAll(".modal-dialog").forEach(function (d) {
    d.addEventListener("click", function (e) { if (e.target === d) closeModal(d.id); });
  });

  function renderCompass() {
    var grid = $("compass-grid");
    grid.innerHTML = "";
    (D.compass || []).forEach(function (cp) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "compass-card";
      btn.style.setProperty("--cc", cp.color);
      btn.innerHTML =
        '<span class="compass-badge">' + cp.badge + '</span>' +
        '<span class="compass-card-title"></span>' +
        '<span class="compass-card-sub"></span>';
      btn.querySelector(".compass-card-title").textContent = cp.title;
      btn.querySelector(".compass-card-sub").textContent = cp.subtitle;
      btn.addEventListener("click", function () {
        closeModal("compass-dialog");
        hideWelcomeNudge();
        startTrail(cp.trailId, 0);
      });
      grid.appendChild(btn);
    });
  }

  function randomDeepDive() {
    var unvisited = D.nodes.filter(function (n) { return !visited.has(n.id); });
    var pool = unvisited.length ? unvisited : D.nodes;
    var pick = pool[Math.floor(Math.random() * pool.length)];
    openDossier(pick.id, { fly: currentView === "map" });
  }

  $("btn-compass").addEventListener("click", function () { openModal("compass-dialog"); });
  $("mnav-compass").addEventListener("click", function () { openModal("compass-dialog"); });
  $("btn-random").addEventListener("click", randomDeepDive);
  $("compass-random").addEventListener("click", function () { closeModal("compass-dialog"); randomDeepDive(); });
  $("btn-journey").addEventListener("click", function () { openModal("journey-dialog"); });
  $("btn-help").addEventListener("click", function () { openModal("help"); });
  $("journey-clear").addEventListener("click", function () {
    visited.clear(); historyTrail = []; saveJourney();
    cardEls.forEach(function (el) { el.classList.remove("visited"); });
    updateJourneyUI();
    renderIcebergTiers(); renderAtlas();
  });

  // Welcome Nudge
  function hideWelcomeNudge() {
    $("welcome-nudge").hidden = true;
    store("iceberg.nudge", "dismissed");
  }
  $("nudge-compass").addEventListener("click", function () { hideWelcomeNudge(); openModal("compass-dialog"); });
  $("nudge-iceberg").addEventListener("click", function () { hideWelcomeNudge(); switchView("iceberg"); });
  $("nudge-close").addEventListener("click", hideWelcomeNudge);
  if (store("iceberg.nudge") !== "dismissed" && visited.size === 0) {
    $("welcome-nudge").hidden = false;
  }

  /* ==================== INSTANT LIVE SEARCH DROPDOWN ==================== */
  var searchOrder = [];
  var searchActiveIdx = -1;

  function hideSearchDropdown() {
    searchDropdown.hidden = true;
    searchEl.setAttribute("aria-expanded", "false");
    searchActiveIdx = -1;
  }

  function runSearch() {
    var rawQ = searchEl.value.trim();
    var q = norm(rawQ);
    if (!q) {
      searchOrder = [];
      searchCount.textContent = "";
      hideSearchDropdown();
      cardEls.forEach(function (el) { el.classList.remove("match", "dim"); });
      return;
    }
    searchOrder = [];
    D.nodes.forEach(function (n) {
      var hay = norm(
        n.title + " " + n.sub + " " + (n.categoryTag || "") + " " + n.context + " " +
        n.weird + " " + (n.beliefs || "") + " " + (n.cultDynamics || "") + " " +
        (n.religious || []).map(function (r) { return r.tag + " " + r.note; }).join(" ") + " " +
        zoneInfo(n.zone).label
      );
      if (hay.indexOf(q) !== -1) searchOrder.push(n);
    });
    searchOrder.sort(function (a, b) {
      var ta = norm(a.title).indexOf(q) !== -1 ? 0 : 1;
      var tb = norm(b.title).indexOf(q) !== -1 ? 0 : 1;
      return ta - tb || a.depth - b.depth;
    });

    searchCount.textContent = searchOrder.length;
    var matchIds = new Set(searchOrder.map(function (x) { return x.id; }));
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("match", matchIds.has(nid));
    });

    searchDropdown.innerHTML = "";
    if (!searchOrder.length) {
      searchDropdown.innerHTML = '<div class="search-empty">No dossiers match "' + rawQ.replace(/</g, "&lt;") + '"</div>';
    } else {
      searchOrder.slice(0, 14).forEach(function (n, idx) {
        var zi = zoneInfo(n.zone);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "search-item";
        btn.role = "option";
        btn.style.setProperty("--zc", zi.color);
        btn.innerHTML =
          '<span class="search-item-dot"></span>' +
          '<span class="search-item-main"><span class="search-item-title"></span><span class="search-item-sub"></span></span>' +
          '<span class="search-item-tier">T' + n.depth + '</span>';
        btn.querySelector(".search-item-title").textContent = n.title;
        btn.querySelector(".search-item-sub").textContent = zi.short + " · " + (n.sub || n.era);
        btn.addEventListener("click", function () {
          hideSearchDropdown();
          openDossier(n.id, { fly: currentView === "map" });
        });
        searchDropdown.appendChild(btn);
      });
    }
    searchDropdown.hidden = false;
    searchEl.setAttribute("aria-expanded", "true");
    searchActiveIdx = -1;
  }

  var searchTimer = null;
  searchEl.addEventListener("input", function () { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 50); });
  searchEl.addEventListener("focus", function () { if (searchEl.value.trim()) runSearch(); });
  searchEl.addEventListener("keydown", function (e) {
    var items = searchDropdown.querySelectorAll(".search-item");
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      searchActiveIdx = (searchActiveIdx + 1) % items.length;
      items.forEach(function (el, i) { el.classList.toggle("active", i === searchActiveIdx); });
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      searchActiveIdx = (searchActiveIdx - 1 + items.length) % items.length;
      items.forEach(function (el, i) { el.classList.toggle("active", i === searchActiveIdx); });
    } else if (e.key === "Enter") {
      e.preventDefault();
      var pick = searchActiveIdx >= 0 ? searchOrder[searchActiveIdx] : searchOrder[0];
      if (pick) { hideSearchDropdown(); openDossier(pick.id, { fly: currentView === "map" }); }
    } else if (e.key === "Escape") {
      searchEl.value = ""; runSearch(); searchEl.blur();
    }
    e.stopPropagation();
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".search-wrap")) hideSearchDropdown();
  });

  /* ==================== POINTER PAN + TRUE 2-FINGER PINCH-ZOOM ==================== */
  var activePointers = new Map();
  var drag = null;
  var pinch = null;

  viewport.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (e.target.closest(".card") && cardInteractive(nodes.get(e.target.closest(".card").dataset.id))) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.setPointerCapture(e.pointerId);

    if (activePointers.size === 2) {
      var pts = Array.from(activePointers.values());
      pinch = {
        dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
        cx: (pts[0].x + pts[1].x) / 2,
        cy: (pts[0].y + pts[1].y) / 2
      };
      drag = null;
    } else if (activePointers.size === 1) {
      drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: cam.tx, cy: cam.ty, moved: false, slab: slabAt(e.target) };
      viewport.classList.add("dragging");
    }
  });

  viewport.addEventListener("pointermove", function (e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2 && pinch) {
      var pts = Array.from(activePointers.values());
      var dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      var cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
      if (pinch.dist > 5) {
        var factor = dist / pinch.dist;
        zoomAt(cx, cy, factor);
        cam.tx += cx - pinch.cx; cam.ty += cy - pinch.cy;
        cam.x = cam.tx; cam.y = cam.ty; cam.scale = cam.ts;
      }
      pinch = { dist: dist, cx: cx, cy: cy };
      return;
    }

    if (drag && drag.id === e.pointerId) {
      var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      cam.tx = drag.cx + dx; cam.ty = drag.cy + dy;
      cam.x = cam.tx; cam.y = cam.ty;
    }
  });

  function endPointer(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinch = null;
    if (!drag || drag.id !== e.pointerId) return;
    var wasClick = !drag.moved;
    var dragSlab = drag.slab;
    drag = null;
    viewport.classList.remove("dragging");
    if (wasClick) {
      if (dragSlab && !(mode === "focus" && focusedZone === dragSlab)) {
        enterFocus(dragSlab);
      } else if (!dragSlab) {
        if (selectedId) closeDossier(false);
        else if (mode === "focus") exitToOverview();
      } else if (selectedId) {
        closeDossier(false);
      }
    }
  }
  viewport.addEventListener("pointerup", endPointer);
  viewport.addEventListener("pointercancel", endPointer);

  viewport.addEventListener("wheel", function (e) {
    e.preventDefault();
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });

  /* ==================== 3D PUSH-IN, ACCESSIBILITY & TOOLBAR ==================== */
  var btnPush = $("btn-sway"), btnContrast = $("btn-contrast");
  var pushOn = store("iceberg.push") !== "off" && !reducedMotion;
  var push = { nx: 0, ny: 0, tx: 0, ty: 0, rx: 0, ry: 0, ttx: 0, tty: 0, trx: 0, try_: 0, inside: false };

  function setPush(on) {
    pushOn = on && !reducedMotion;
    btnPush.setAttribute("aria-pressed", pushOn ? "true" : "false");
    store("iceberg.push", pushOn ? "on" : "off");
    document.body.classList.toggle("push-on", pushOn);
    if (!pushOn) { push.ttx = push.tty = push.trx = push.try_ = 0; }
  }
  setPush(pushOn);
  btnPush.addEventListener("click", function () { setPush(!pushOn); });

  var contrastOn = store("iceberg.contrast") === "on";
  function setContrast(on) {
    contrastOn = on;
    document.body.classList.toggle("high-contrast", on);
    btnContrast.setAttribute("aria-pressed", on ? "true" : "false");
    store("iceberg.contrast", on ? "on" : "off");
  }
  setContrast(contrastOn);
  btnContrast.addEventListener("click", function () { setContrast(!contrastOn); });

  $("btn-zoom-in").addEventListener("click", function () { zoomAt(vw() / 2, vh() / 2, 1.28); });
  $("btn-zoom-out").addEventListener("click", function () { zoomAt(vw() / 2, vh() / 2, 0.78); });
  $("btn-fit").addEventListener("click", function () { fitBoard(false); });
  $("btn-overview").addEventListener("click", function () { exitToOverview(); });

  window.addEventListener("pointermove", function (e) {
    if (bgSpot) {
      bgSpot.style.setProperty("--mx", e.clientX + "px");
      bgSpot.style.setProperty("--my", e.clientY + "px");
    }
    push.inside = currentView === "map" && !isMobile() && !!(e.target && e.target.closest && e.target.closest("#board"));
    push.nx = Math.max(-1, Math.min(1, (e.clientX / vw() - 0.5) * 2));
    push.ny = Math.max(-1, Math.min(1, (e.clientY / vh() - 0.5) * 2));
  }, { passive: true });
  document.addEventListener("pointerleave", function () { push.inside = false; });

  /* ==================== MINIMAP & DIRECTIONAL ARROWS ==================== */
  var mmCtx = minimap.getContext("2d");
  minimap.width = 440;
  minimap.height = Math.round(440 * BOARD_H / BOARD_W);
  $("minimap-toggle").addEventListener("click", function () {
    var col = minimapWrap.classList.toggle("collapsed");
    $("minimap-toggle").setAttribute("aria-expanded", col ? "false" : "true");
  });

  function drawMinimap() {
    if (currentView !== "map" || isMobile()) return;
    var c = mmCtx, W = minimap.width, H = minimap.height, s = W / BOARD_W;
    c.fillStyle = "#04070d"; c.fillRect(0, 0, W, H);
    clusters.forEach(function (cl) {
      c.strokeStyle = cl.color; c.globalAlpha = (!focusedZone || focusedZone === cl.id) ? 0.55 : 0.2;
      c.lineWidth = 1.6;
      c.strokeRect(cl.rect.x * s, cl.rect.y * s, cl.rect.w * s, cl.rect.h * s);
    });
    c.globalAlpha = 1;
    nodes.forEach(function (n) {
      c.fillStyle = n.id === selectedId ? "#ffffff" : zoneInfo(n.zone).color;
      c.beginPath(); c.arc(n.x * s, n.y * s, n.id === selectedId ? 5 : 2.8, 0, Math.PI * 2); c.fill();
    });
    var vx = -cam.x / cam.scale, vy = -cam.y / cam.scale;
    c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 2;
    c.strokeRect(vx * s, vy * s, (vw() / cam.scale) * s, (vh() / cam.scale) * s);
  }

  var mmDrag = false;
  function mmGo(e) {
    var r = minimap.getBoundingClientRect();
    var wx = ((e.clientX - r.left) / r.width) * BOARD_W;
    var wy = ((e.clientY - r.top) / r.height) * BOARD_H;
    focusOn(wx, wy, cam.ts);
  }
  minimap.addEventListener("pointerdown", function (e) { mmDrag = true; minimap.setPointerCapture(e.pointerId); mmGo(e); });
  minimap.addEventListener("pointermove", function (e) { if (mmDrag) mmGo(e); });
  minimap.addEventListener("pointerup", function () { mmDrag = false; });

  // Directional pan arrows
  var dirBtns = {};
  document.querySelectorAll(".dir-arrow").forEach(function (b) {
    dirBtns[b.dataset.dir] = b;
    b.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      var step = 280 / cam.ts;
      var cx = (vw() / 2 - cam.tx) / cam.ts, cy = (vh() / 2 - cam.ty) / cam.ts;
      if (b.dataset.dir === "left") cx -= step;
      else if (b.dataset.dir === "right") cx += step;
      else if (b.dataset.dir === "up") cy -= step;
      else cy += step;
      focusOn(cx, cy, cam.ts);
    });
  });

  function updateArrows() {
    if (currentView !== "map" || isMobile()) return;
    var s = cam.scale;
    var vl = -cam.x / s, vt = -cam.y / s, vr = (vw() - cam.x) / s, vb = (vh() - cam.y) / s;
    var m = 20 / s;
    dirBtns.left.classList.toggle("is-visible", 80 < vl - m);
    dirBtns.right.classList.toggle("is-visible", BOARD_W - 80 > vr + m);
    dirBtns.up.classList.toggle("is-visible", 80 < vt - m);
    dirBtns.down.classList.toggle("is-visible", BOARD_H - 80 > vb + m);
  }

  /* ==================== KEYBOARD SHORTCUTS ==================== */
  function isTyping(t) { return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable); }
  window.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    var typing = isTyping(e.target);
    if (e.key === "/" && !typing) { e.preventDefault(); searchEl.focus(); searchEl.select(); return; }
    if (typing) return;
    var pan = 100;
    switch (e.key) {
      case "1": switchView("map"); break;
      case "2": switchView("iceberg"); break;
      case "3": switchView("trails"); break;
      case "4": switchView("atlas"); break;
      case "c": case "C": openModal("compass-dialog"); break;
      case "r": case "R": randomDeepDive(); break;
      case "Escape":
        if (selectedId) closeDossier(false);
        else if (currentView === "map" && mode === "focus") exitToOverview();
        break;
      case "0": if (currentView === "map") fitBoard(false); break;
      case "+": case "=": if (currentView === "map") zoomAt(vw() / 2, vh() / 2, 1.25); break;
      case "-": if (currentView === "map") zoomAt(vw() / 2, vh() / 2, 0.8); break;
      case "ArrowLeft": if (currentView === "map") { e.preventDefault(); cam.tx += pan; } break;
      case "ArrowRight": if (currentView === "map") { e.preventDefault(); cam.tx -= pan; } break;
      case "ArrowUp": if (currentView === "map") { e.preventDefault(); cam.ty += pan; } break;
      case "ArrowDown": if (currentView === "map") { e.preventDefault(); cam.ty -= pan; } break;
      case "s": case "S": setPush(!pushOn); break;
      case "h": case "H": setContrast(!contrastOn); break;
      case "m": case "M": $("minimap-toggle").click(); break;
      case "?": e.preventDefault(); openModal("help"); break;
    }
  });

  /* ==================== BACKGROUND VIDEO & RENDER LOOP ==================== */
  function setupVideo() {
    if (!bgVideo) return;
    bgVideo.muted = true;
    function sync() {
      if (reducedMotion) { bgVideo.pause(); }
      else { var p = bgVideo.play(); if (p && p.catch) p.catch(function () {}); }
    }
    sync();
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !reducedMotion) sync(); });
  }

  var zoomOut = $("zoom-level"), lastZoomText = "", mmTick = 0;
  function tick() {
    requestAnimationFrame(tick);
    if (currentView !== "map") return;
    var ease = reducedMotion ? 1 : 0.15;
    cam.x += (cam.tx - cam.x) * ease;
    cam.y += (cam.ty - cam.y) * ease;
    cam.scale += (cam.ts - cam.scale) * ease;

    var active = pushOn && push.inside && !drag && !pinch;
    push.try_ = active ? push.nx * 2.6 : 0;
    push.trx = active ? -push.ny * 2.2 : 0;
    push.ttx = active ? -push.nx * 8 : 0;
    push.tty = active ? -push.ny * 6 : 0;
    var pe = reducedMotion ? 1 : 0.06;
    push.tx += (push.ttx - push.tx) * pe;
    push.ty += (push.tty - push.ty) * pe;
    push.rx += (push.trx - push.rx) * pe;
    push.ry += (push.try_ - push.ry) * pe;

    world.style.transform = "translate3d(" + (cam.x + push.tx).toFixed(2) + "px," + (cam.y + push.ty).toFixed(2) + "px,0) scale(" + cam.scale.toFixed(4) + ")";
    stage.style.transform = (Math.abs(push.rx) > 0.002 || Math.abs(push.ry) > 0.002)
      ? "rotateX(" + push.rx.toFixed(3) + "deg) rotateY(" + push.ry.toFixed(3) + "deg)" : "";

    var zt = Math.round(cam.scale * 100) + "%";
    if (zt !== lastZoomText) { zoomOut.textContent = zt; lastZoomText = zt; }
    if ((mmTick++ & 3) === 0) { drawMinimap(); updateArrows(); }
  }

  window.addEventListener("resize", function () {
    if (currentView === "map" && mode === "overview") fitBoard(true);
    drawMinimap();
  });

  /* ==================== INIT ==================== */
  renderIcebergTiers();
  renderTrails();
  renderAtlas();
  renderCompass();
  updateJourneyUI();
  updateSlabClasses();
  fitBoard(true);
  setupVideo();
  setDepthAtmosphere(1);

  // Seamless Device-Adapted Entry: Mobile opens straight into graphic Iceberg Depth Explorer; Desktop opens into 10-Cluster Evidence Map!
  if (isMobile()) {
    switchView("iceberg");
  } else {
    switchView("map");
  }

  requestAnimationFrame(tick);
  window.ICEBERG_ATLAS = { nodes: nodes, edges: edges, clusters: clusters, switchView: switchView, openDossier: openDossier, startTrail: startTrail };
})();
