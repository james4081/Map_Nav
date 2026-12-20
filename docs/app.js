/* Topic Network v4 — cluster-slab overview + focus. Interactions. Classic script, works from file://. */
(function () {
  "use strict";

  var D = window.BOARD_DATA;
  if (!D) { console.error("BOARD_DATA missing"); return; }
  var B = D.board;
  var BOARD_W = B.width, BOARD_H = B.height;
  var CARD_W = B.cardW, CARD_H = B.cardH;
  var NS = "http://www.w3.org/2000/svg";
  // v4: the GPU grid backdrop is retired in favour of the looping iceberg video.
  var backdrop = { setPointer: function () {}, setView: function () {}, setMotion: function () {}, setHighContrast: function () {} };

  var $ = function (id) { return document.getElementById(id); };
  var viewport = $("board"), stage = $("stage"), world = $("world"), svg = $("strings"), cardsEl = $("cards"), clustersEl = $("clusters");
  var searchEl = $("search"), searchCount = $("search-count");
  var bgVideo = $("bg-video"), bgSpot = $("bg-spot");
  var inspector = $("inspector"), live = $("live");
  var minimap = $("minimap"), minimapWrap = minimap.parentNode;

  var reduceMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
  var reducedMotion = reduceMQ.matches;

  function announce(msg) { live.textContent = ""; setTimeout(function () { live.textContent = msg; }, 30); }
  function store(key, val) { try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { return null; } }

  /* ---------- model ---------- */
  var nodes = new Map(), adj = new Map(), reasons = new Map(), cardEls = new Map(), edges = [];
  var clusters = D.clusters.slice().sort(function (a, b) { return a.order - b.order; });
  var clusterMap = {};
  clusters.forEach(function (c) { clusterMap[c.id] = c; });
  function zoneInfo(z) { var c = clusterMap[z]; return c ? { label: c.label, color: c.color, order: c.order } : { label: z, color: "#fff", order: 0 }; }

  D.nodes.forEach(function (n) {
    nodes.set(n.id, { id: n.id, title: n.title, zone: n.zone, sub: n.sub || "", context: n.context || "", weird: n.weird || "", religious: Array.isArray(n.religious) ? n.religious : [], x: n.x, y: n.y });
    adj.set(n.id, new Set());
  });
  D.edges.forEach(function (e) {
    if (!nodes.has(e[0]) || !nodes.has(e[1])) return;
    adj.get(e[0]).add(e[1]); adj.get(e[1]).add(e[0]);
    reasons.set([e[0], e[1]].sort().join("|"), e[2] || "");
  });

  world.style.width = BOARD_W + "px";
  world.style.height = BOARD_H + "px";
  svg.setAttribute("width", BOARD_W);
  svg.setAttribute("height", BOARD_H);
  svg.setAttribute("viewBox", "0 0 " + BOARD_W + " " + BOARD_H);
  // v7: top overlay for active/traced topic links so they render above dimmed cards.
  var svgTop = $("strings-top");
  svgTop.setAttribute("width", BOARD_W);
  svgTop.setAttribute("height", BOARD_H);
  svgTop.setAttribute("viewBox", "0 0 " + BOARD_W + " " + BOARD_H);

  /* ---------- cluster backdrops ---------- */
  var clusterEls = {};
  clusters.forEach(function (c) {
    var el = document.createElement("div");
    el.className = "cluster";
    el.id = "slab-" + c.id;
    el.dataset.zone = c.id;
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", "Cluster " + c.order + ": " + c.label + ", " + c.count + " topics. " + c.desc + " Press Enter to open this cluster.");
    el.style.setProperty("--zc", c.color);
    el.style.left = c.rect.x + "px"; el.style.top = c.rect.y + "px";
    el.style.width = c.rect.w + "px"; el.style.height = c.rect.h + "px";
    var head = document.createElement("div"); head.className = "cluster-head";
    var ord = document.createElement("span"); ord.className = "cluster-order"; ord.textContent = c.order;
    var lab = document.createElement("span"); lab.className = "cluster-label"; lab.textContent = c.label;
    var desc = document.createElement("span"); desc.className = "cluster-desc"; desc.textContent = c.desc;
    var cnt = document.createElement("span"); cnt.className = "cluster-count"; cnt.textContent = c.count + " topics";
    head.appendChild(ord); head.appendChild(lab); head.appendChild(desc); head.appendChild(cnt);
    el.appendChild(head);
    var hint = document.createElement("span"); hint.className = "cluster-hint"; hint.textContent = "Click to open";
    el.appendChild(hint);
    clustersEl.appendChild(el);
    clusterEls[c.id] = el;
  });

  /* ---------- build cards ---------- */
  nodes.forEach(function (n) {
    var zi = zoneInfo(n.zone);
    var el = document.createElement("button");
    el.type = "button";
    el.className = "card";
    el.id = "card-" + n.id;
    el.dataset.id = n.id;
    el.dataset.zone = n.zone;
    el.style.left = n.x + "px";
    el.style.top = n.y + "px";
    el.style.setProperty("--zc", zi.color);
    el.innerHTML = '<span class="port port-l" aria-hidden="true"></span><span class="port port-r" aria-hidden="true"></span>' +
      '<span class="port port-t" aria-hidden="true"></span><span class="port port-b" aria-hidden="true"></span>' +
      '<span class="card-title"></span><span class="card-sub"></span>' +
      '<span class="card-foot"><span class="card-badge"></span><span class="card-degree"></span></span>';
    el.querySelector(".card-title").textContent = n.title;
    el.querySelector(".card-sub").textContent = n.sub;
    el.querySelector(".card-badge").textContent = zi.order + " · " + zi.label;
    var deg = adj.get(n.id).size;
    el.querySelector(".card-degree").textContent = deg + " link" + (deg === 1 ? "" : "s");
    el.setAttribute("aria-label", n.title + ", " + zi.label + ". " + (n.context || n.sub) + " " + deg + " connection" + (deg === 1 ? "" : "s"));
    el.setAttribute("aria-pressed", "false");
    el.addEventListener("mouseenter", function () { if (cardInteractive(n) && !selectedId && !searchActive()) preview(n.id); });
    el.addEventListener("mouseleave", function () { if (cardInteractive(n) && !selectedId && !searchActive()) clearHighlight(); });
    el.addEventListener("focus", function () {
      if (!cardInteractive(n)) return;
      if (!selectedId && !searchActive()) preview(n.id);
      ensureVisible(n);
    });
    el.addEventListener("blur", function () { if (cardInteractive(n) && !selectedId && !searchActive()) clearHighlight(); });
    el.addEventListener("click", function (e) { e.stopPropagation(); if (cardInteractive(n)) selectNode(n.id, false); });
    cardsEl.appendChild(el);
    cardEls.set(n.id, el);
  });

  /* ---------- build edges: smooth cubic Bézier curves between card borders ---------- */
  function anchor(n, side) {
    if (side === "l") return { x: n.x - CARD_W / 2 - 5, y: n.y, dx: -1, dy: 0 };
    if (side === "r") return { x: n.x + CARD_W / 2 + 5, y: n.y, dx: 1, dy: 0 };
    if (side === "t") return { x: n.x, y: n.y - CARD_H / 2 - 5, dx: 0, dy: -1 };
    return { x: n.x, y: n.y + CARD_H / 2 + 5, dx: 0, dy: 1 };
  }
  function markPort(id, side) {
    var p = cardEls.get(id).querySelector(".port-" + side);
    if (p) p.classList.add("used");
  }
  var f = function (v) { return v.toFixed(1); };

  D.edges.forEach(function (e) {
    var a = nodes.get(e[0]), b = nodes.get(e[1]);
    if (!a || !b) return;
    var dx = b.x - a.x, dy = b.y - a.y;
    var horiz = Math.abs(dx) > Math.abs(dy) * (CARD_W / CARD_H) * 0.9;
    var p1, p2;
    if (horiz) {
      p1 = anchor(a, dx > 0 ? "r" : "l"); p2 = anchor(b, dx > 0 ? "l" : "r");
      markPort(a.id, dx > 0 ? "r" : "l"); markPort(b.id, dx > 0 ? "l" : "r");
    } else {
      p1 = anchor(a, dy > 0 ? "b" : "t"); p2 = anchor(b, dy > 0 ? "t" : "b");
      markPort(a.id, dy > 0 ? "b" : "t"); markPort(b.id, dy > 0 ? "t" : "b");
    }
    var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    var k = Math.max(40, Math.min(260, dist * 0.45));
    var c1 = { x: p1.x + p1.dx * k, y: p1.y + p1.dy * k };
    var c2 = { x: p2.x + p2.dx * k, y: p2.y + p2.dy * k };
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M " + f(p1.x) + " " + f(p1.y) + " C " + f(c1.x) + " " + f(c1.y) + ", " + f(c2.x) + " " + f(c2.y) + ", " + f(p2.x) + " " + f(p2.y));
    var cross = a.zone !== b.zone;
    path.setAttribute("class", "edge" + (cross ? " cross" : ""));
    svg.appendChild(path);
    edges.push({ a: e[0], b: e[1], el: path, cross: cross });
  });

  $("stats").textContent = D.nodes.length + " topics · " + D.edges.length + " connections · " + clusters.length + " clusters";


  /* ---------- v4: overview (slabs) / focused slab modes ---------- */
  var mode = "overview";       // "overview" | "focus"
  var focusedZone = null;
  var hoverSlab = null;
  var clinksSvg = $("cluster-links");
  clinksSvg.setAttribute("width", BOARD_W);
  clinksSvg.setAttribute("height", BOARD_H);
  clinksSvg.setAttribute("viewBox", "0 0 " + BOARD_W + " " + BOARD_H);

  function cardInteractive(n) { return mode === "focus" && n.zone === focusedZone; }

  // cluster-to-cluster link counts
  var clinkCounts = {};
  var clusterNeighbours = {};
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
    // point on rectangle border from its centre toward (tx, ty)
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
    var d;
    var mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
    if (p1.vertical && p2.vertical) {
      d = "M " + p1.x + " " + p1.y + " C " + p1.x + " " + my + ", " + p2.x + " " + my + ", " + p2.x + " " + p2.y;
    } else {
      d = "M " + p1.x + " " + p1.y + " C " + mx + " " + p1.y + ", " + mx + " " + p2.y + ", " + p2.x + " " + p2.y;
    }
    var path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", "clink");
    var count = clinkCounts[key];
    path.style.strokeWidth = (2 + Math.min(6, count * 0.45)).toFixed(1);
    clinksSvg.appendChild(path);
    var label = document.createElementNS(NS, "text");
    label.setAttribute("x", mx); label.setAttribute("y", my - 10);
    label.setAttribute("class", "clink-label");
    label.textContent = count + (count === 1 ? " link" : " links");
    clinksSvg.appendChild(label);
    clinks.push({ a: a.id, b: b.id, count: count, el: path, label: label });
  });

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
      var open = mode === "focus" && focusedZone === c.id;
      el.setAttribute("aria-expanded", open ? "true" : "false");
    });
    nodes.forEach(function (n) {
      var el = cardEls.get(n.id);
      var interactive = cardInteractive(n);
      el.tabIndex = interactive ? 0 : -1;
      el.setAttribute("aria-hidden", interactive ? "false" : "true");
      el.classList.toggle("card-outside", mode === "focus" && n.zone !== focusedZone);
    });
    updateClusterLinks(active);
    var status = $("mode-status");
    if (mode === "overview") status.textContent = "Overview · hover a cluster to see what it links to · click a cluster to open it";
    else status.textContent = "Focused: " + zoneInfo(focusedZone).label + " · click a topic to trace its links · click another cluster to switch · Esc for overview";
    var hint = $("hint");
    if (hint) hint.innerHTML = mode === "overview"
      ? "Hover a cluster to see its links · Click a cluster to open it · Press <kbd>?</kbd> for shortcuts"
      : "Click a topic to trace its connections · Click another cluster to switch · <kbd>Esc</kbd> back to overview";
  }

  function focusSlabView(c) {
    // Comfortably frame the focused slab while leaving neighbouring slabs visible around it.
    var top = 124, bottom = 70, side = 24;
    var availW = vw() - side * 2, availH = vh() - top - bottom;
    var fitS = Math.min(availW / c.rect.w, availH / c.rect.h);
    var overviewS = Math.min(availW / BOARD_W, availH / BOARD_H);
    var s = clampScale(Math.min(fitS * 0.80, Math.max(overviewS * 1.9, fitS * 0.55)));
    cam.ts = s;
    var cx = vw() / 2;
    if (!inspector.hidden && vw() > 820) cx = (vw() - 370) / 2;
    cam.tx = cx - (c.rect.x + c.rect.w / 2) * s;
    cam.ty = top + availH / 2 - (c.rect.y + c.rect.h / 2) * s;
  }

  function enterFocus(zone, opts) {
    opts = opts || {};
    var c = clusterMap[zone];
    if (!c) return;
    var switching = mode === "focus" && focusedZone !== zone;
    mode = "focus";
    focusedZone = zone;
    hoverSlab = null;
    document.body.classList.remove("mode-overview");
    document.body.classList.add("mode-focus");
    if (selectedId && nodes.get(selectedId).zone !== zone && !opts.keepSelection) deselect(false);
    if (!opts.keepSelection && selectedId && nodes.get(selectedId).zone !== zone) { selectedId = null; }
    clearHighlight();
    if (selectedId) highlightSelected(selectedId);
    updateSlabClasses();
    if (!opts.noZoom) focusSlabView(c);
    var linked = Object.keys(clusterNeighbours[zone]).length;
    announce((switching ? "Switched to " : "Opened ") + c.label + ". " + c.count + " topics. Linked to " + linked + " other cluster" + (linked === 1 ? "" : "s") + ".");
    drawMinimap();
  }

  function exitToOverview(opts) {
    opts = opts || {};
    var prev = focusedZone;
    mode = "overview";
    focusedZone = null;
    hoverSlab = null;
    document.body.classList.add("mode-overview");
    document.body.classList.remove("mode-focus");
    if (selectedId) { selectedId = null; inspector.hidden = true; }
    searchEl.value = ""; clearSearchMatches(true);
    clearHighlight();
    updateSlabClasses();
    fitBoard(false);
    announce("Back to overview. 7 clusters.");
    if (opts.returnFocus && prev && clusterEls[prev]) clusterEls[prev].focus({ preventScroll: true });
    drawMinimap();
  }

  function setHoverSlab(zone) {
    if (hoverSlab === zone) return;
    hoverSlab = zone;
    updateSlabClasses();
  }

  clusters.forEach(function (c) {
    var el = clusterEls[c.id];
    el.addEventListener("mouseenter", function () { setHoverSlab(c.id); });
    el.addEventListener("mouseleave", function () { if (hoverSlab === c.id) setHoverSlab(null); });
    el.addEventListener("focus", function () { setHoverSlab(c.id); });
    el.addEventListener("blur", function () { if (hoverSlab === c.id) setHoverSlab(null); });
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault(); e.stopPropagation();
        if (!(mode === "focus" && focusedZone === c.id)) enterFocus(c.id);
      }
    });
  });

  // Slab clicks: handled on pointer release so dragging to pan still works.
  function slabAt(target) {
    if (!target || !target.closest) return null;
    var el = target.closest(".cluster");
    return el ? el.dataset.zone : null;
  }

  /* ---------- camera ---------- */
  var cam = { x: 0, y: 0, scale: 0.3, tx: 0, ty: 0, ts: 0.3 };
  var MIN_S = 0.08, MAX_S = 2.4;

  function vw() { return window.innerWidth; }
  function vh() { return window.innerHeight; }
  function clampScale(s) { return Math.max(MIN_S, Math.min(MAX_S, s)); }

  function fitBoard(immediate) {
    var top = 124, bottom = 44, side = 24;
    var availW = vw() - side * 2, availH = vh() - top - bottom;
    var s = clampScale(Math.min(availW / BOARD_W, availH / BOARD_H));
    cam.ts = s;
    cam.tx = (vw() - BOARD_W * s) / 2;
    cam.ty = top + (availH - BOARD_H * s) / 2;
    if (immediate || reducedMotion) { cam.x = cam.tx; cam.y = cam.ty; cam.scale = cam.ts; }
  }

  function zoomAt(sx, sy, factor) {
    var ns = clampScale(cam.ts * factor);
    var wx = (sx - cam.tx) / cam.ts, wy = (sy - cam.ty) / cam.ts;
    cam.ts = ns;
    cam.tx = sx - wx * ns;
    cam.ty = sy - wy * ns;
  }

  function focusOn(wx, wy, scale) {
    cam.ts = clampScale(scale);
    var cx = vw() / 2;
    if (!inspector.hidden && vw() > 820) cx = (vw() - 370) / 2;
    cam.tx = cx - wx * cam.ts;
    cam.ty = vh() / 2 - wy * cam.ts;
  }

  function ensureVisible(n) {
    var sx = cam.tx + n.x * cam.ts, sy = cam.ty + n.y * cam.ts;
    var m = 170;
    if (sx < m || sx > vw() - m || sy < m + 60 || sy > vh() - m) focusOn(n.x, n.y, Math.max(cam.ts, 0.75));
  }

  /* ---------- highlight state ---------- */
  var selectedId = null;
  var activeZones = new Set();
  var matches = null;
  function searchActive() { return matches !== null; }

  function applyZoneFilter() {
    var all = activeZones.size === 0;
    nodes.forEach(function (n) {
      cardEls.get(n.id).classList.toggle("filtered-out", !all && !activeZones.has(n.zone));
    });
    edges.forEach(function (e) {
      var ok = all || activeZones.has(nodes.get(e.a).zone) || activeZones.has(nodes.get(e.b).zone);
      e.el.style.display = ok ? "" : "none";
    });
    clusters.forEach(function (c) { clusterEls[c.id].classList.toggle("dimmed", !all && !activeZones.has(c.id)); });
  }

  function setEdgeActive(e, on, focusId) {
    e.el.classList.toggle("active", on);
    e.el.classList.toggle("flow", on && !reducedMotion);
    e.el.classList.toggle("dim", !on);
    if (on) {
      var other = focusId ? (e.a === focusId ? e.b : e.a) : e.a;
      var col = focusId ? zoneInfo(nodes.get(other).zone).color : zoneInfo(nodes.get(e.a).zone).color;
      e.el.style.setProperty("--ec", col);
      svgTop.appendChild(e.el); // v7: active edges go to the overlay above the cards
    } else {
      e.el.style.removeProperty("--ec");
      if (e.el.parentNode !== svg) svg.appendChild(e.el);
    }
  }

  function preview(id) {
    var nb = adj.get(id) || new Set();
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("connected", nb.has(nid));
      el.classList.toggle("dim", nid !== id && !nb.has(nid));
      el.classList.remove("selected");
    });
    edges.forEach(function (e) { setEdgeActive(e, e.a === id || e.b === id, id); });
    svg.classList.add("has-focus"); svgTop.classList.add("has-focus");
    drawMinimap();
  }

  function highlightSelected(id) {
    var nb = adj.get(id) || new Set();
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("selected", nid === id);
      el.classList.toggle("connected", nb.has(nid));
      el.classList.toggle("dim", nid !== id && !nb.has(nid));
      el.setAttribute("aria-pressed", nid === id ? "true" : "false");
    });
    edges.forEach(function (e) { setEdgeActive(e, e.a === id || e.b === id, id); });
    svg.classList.add("has-focus"); svgTop.classList.add("has-focus");
  }

  function clearHighlight() {
    cardEls.forEach(function (el) {
      el.classList.remove("dim", "connected", "selected");
      el.setAttribute("aria-pressed", "false");
    });
    edges.forEach(function (e) { setEdgeActive(e, false); e.el.classList.remove("dim"); });
    svg.classList.remove("has-focus"); svgTop.classList.remove("has-focus");
    drawMinimap();
  }

  /* ---------- inspector ---------- */
  function renderInspector(id) {
    var n = nodes.get(id), zi = zoneInfo(n.zone);
    inspector.style.setProperty("--zc", zi.color);
    $("ins-zone").textContent = zi.order + " · " + zi.label;
    $("ins-title").textContent = n.title;
    $("ins-context").textContent = n.context || "";
    $("ins-sub").textContent = n.sub || "—";
    $("ins-weird").textContent = n.weird || "";
    var deg = adj.get(id).size;
    var groups = {};
    (adj.get(id) || new Set()).forEach(function (t) {
      var z = nodes.get(t).zone;
      (groups[z] = groups[z] || []).push(nodes.get(t));
    });
    var zoneKeys = Object.keys(groups).sort(function (a, b) {
      if (a === n.zone) return -1; if (b === n.zone) return 1;
      return zoneInfo(a).order - zoneInfo(b).order;
    });
    $("ins-degree").textContent = deg + " connection" + (deg === 1 ? "" : "s") + " across " + zoneKeys.length + " cluster" + (zoneKeys.length === 1 ? "" : "s");
    var box = $("ins-links");
    box.innerHTML = "";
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
        var tt = document.createElement("span"); tt.className = "ins-link-title"; tt.textContent = t.title;
        var rs = document.createElement("span"); rs.className = "ins-link-reason"; rs.textContent = why;
        btn.appendChild(tt); btn.appendChild(rs);
        btn.setAttribute("aria-label", "Go to " + t.title + ", " + zoneInfo(t.zone).label + ". Why it links: " + why);
        btn.addEventListener("click", function () { selectNode(t.id, true); });
        li.appendChild(btn);
        ul.appendChild(li);
      });
      g.appendChild(ul);
      box.appendChild(g);
    });
    $("tab-links-count").textContent = deg;
    renderReligious(n);
    $("ins-goto-links").firstChild.nodeValue = "See why it links (" + deg + ") ";
    setInsTab("overview", false);
    inspector.hidden = false;
    inspector.scrollTop = 0;
  }

  function renderReligious(n) {
    var list = $("ins-religious");
    list.innerHTML = "";
    var rel = n.religious || [];
    $("tab-religious-count").textContent = rel.length;
    if (!rel.length) {
      var li = document.createElement("li");
      li.className = "ins-rel-empty";
      li.textContent = "No direct religious link. This topic is secular, with no meaningful historical, scriptural or mythological tie.";
      list.appendChild(li);
      return;
    }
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
      list.appendChild(li);
    });
  }

  /* v6/v7: Inspector tabs (Overview | Links | Religious) */
  var insTabs = [$("tab-overview"), $("tab-links"), $("tab-religious")];
  function tabName(t) { return t.id.replace("tab-", ""); }
  function setInsTab(which, focusTab) {
    insTabs.forEach(function (t) {
      var on = t.id === "tab-" + which;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focusTab) $("tab-" + which).focus();
  }
  insTabs.forEach(function (t, i) {
    t.addEventListener("click", function () { setInsTab(tabName(t), false); });
    t.addEventListener("keydown", function (e) {
      var j = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % insTabs.length;
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + insTabs.length) % insTabs.length;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = insTabs.length - 1;
      if (j === null) return;
      e.preventDefault(); e.stopPropagation();
      setInsTab(tabName(insTabs[j]), true);
    });
  });
  $("ins-goto-links").addEventListener("click", function () { setInsTab("links", true); });

  function selectNode(id, fly) {
    var nz = nodes.get(id).zone;
    if (mode !== "focus" || focusedZone !== nz) enterFocus(nz, { noZoom: true, keepSelection: true });
    selectedId = id;
    clearSearchMatches(true);
    highlightSelected(id);
    renderInspector(id);
    var n = nodes.get(id);
    if (fly) focusOn(n.x, n.y, Math.max(cam.ts, 0.85));
    announce(n.title + " selected. " + adj.get(id).size + " connections.");
    drawMinimap();
  }

  function deselect(returnFocus) {
    var prev = selectedId;
    selectedId = null;
    inspector.hidden = true;
    if (!searchActive()) clearHighlight();
    if (returnFocus && prev && cardEls.get(prev)) cardEls.get(prev).focus();
  }
  $("ins-close").addEventListener("click", function () { deselect(true); });

  /* ---------- search ---------- */
  function norm(s) { return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  var searchOrder = [];

  function clearSearchMatches(keepSelection) {
    matches = null;
    searchOrder = [];
    cardEls.forEach(function (el) { el.classList.remove("match"); });
    searchCount.textContent = "";
    if (!keepSelection && !selectedId) clearHighlight();
  }

  function runSearch() {
    var q = norm(searchEl.value.trim());
    if (!q) { clearSearchMatches(false); if (selectedId) highlightSelected(selectedId); announce("Search cleared"); return; }
    if (selectedId) { selectedId = null; inspector.hidden = true; }
    matches = new Set();
    searchOrder = [];
    nodes.forEach(function (n) {
      var hay = norm(n.title + " " + n.sub + " " + n.context + " " + n.weird + " " + n.religious.map(function (r) { return r.tag + " " + r.note; }).join(" ") + " " + n.zone + " " + zoneInfo(n.zone).label);
      if (hay.indexOf(q) !== -1) { matches.add(n.id); searchOrder.push(n.id); }
    });
    searchOrder.sort(function (a, b) {
      var ta = norm(nodes.get(a).title).indexOf(q) !== -1 ? 0 : 1;
      var tb = norm(nodes.get(b).title).indexOf(q) !== -1 ? 0 : 1;
      return ta - tb;
    });
    cardEls.forEach(function (el, nid) {
      el.classList.toggle("match", matches.has(nid));
      el.classList.toggle("dim", !matches.has(nid));
      el.classList.remove("selected", "connected");
      el.setAttribute("aria-pressed", "false");
    });
    edges.forEach(function (e) {
      var on = matches.has(e.a) && matches.has(e.b);
      setEdgeActive(e, on);
      if (!on) e.el.classList.add("dim");
    });
    svg.classList.toggle("has-focus", matches.size > 0);
    searchCount.textContent = matches.size + " match" + (matches.size === 1 ? "" : "es");
    announce(matches.size + " match" + (matches.size === 1 ? "" : "es") + " for " + searchEl.value);
    drawMinimap();
  }

  var searchTimer = null;
  searchEl.addEventListener("input", function () { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 60); });
  searchEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(searchTimer);
      if (searchEl.value.trim() && matches === null) runSearch();
      if (searchOrder.length) {
        var id = searchOrder[0];
        enterFocus(nodes.get(id).zone, { noZoom: true, keepSelection: true });
        selectNode(id, false);
        focusOn(nodes.get(id).x, nodes.get(id).y, Math.max(cam.ts, 0.9));
        cardEls.get(id).focus({ preventScroll: true });
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      searchEl.value = "";
      clearSearchMatches(false);
      viewport.focus();
    }
    e.stopPropagation();
  });

  /* ---------- cluster pills ---------- */
  var pillsBox = $("zone-pills");
  var allPill = document.createElement("button");
  allPill.type = "button";
  allPill.className = "pill all";
  allPill.setAttribute("aria-pressed", "true");
  allPill.innerHTML = 'All clusters <span class="count">' + D.nodes.length + "</span>";
  pillsBox.appendChild(allPill);
  var zonePills = {};
  clusters.forEach(function (c) {
    var p = document.createElement("button");
    p.type = "button";
    p.className = "pill";
    p.style.setProperty("--zc", c.color);
    p.setAttribute("aria-pressed", "false");
    p.title = c.desc + " (Click to open this cluster)";
    var num = document.createElement("span"); num.className = "num"; num.textContent = c.order;
    var label = document.createElement("span"); label.className = "lbl"; label.textContent = c.short || c.label;
    var cnt = document.createElement("span"); cnt.className = "count"; cnt.textContent = c.count;
    p.appendChild(num); p.appendChild(label); p.appendChild(cnt);
    p.addEventListener("click", function () { enterFocus(c.id); });
    zonePills[c.id] = p;
    pillsBox.appendChild(p);
  });
  allPill.addEventListener("click", function () { activeZones.clear(); refreshPills(); exitToOverview(); });
  function zoomToCluster(c) {
    var top = 124, bottom = 44;
    var s = clampScale(Math.min((vw() - 48) / c.rect.w, (vh() - top - bottom) / c.rect.h));
    cam.ts = s;
    cam.tx = vw() / 2 - (c.rect.x + c.rect.w / 2) * s;
    cam.ty = top + (vh() - top - bottom) / 2 - (c.rect.y + c.rect.h / 2) * s;
    announce("Zoomed to " + c.label);
  }
  function refreshPills() {
    allPill.setAttribute("aria-pressed", activeZones.size === 0 ? "true" : "false");
    Object.keys(zonePills).forEach(function (z) { zonePills[z].setAttribute("aria-pressed", activeZones.has(z) ? "true" : "false"); });
    applyZoneFilter();
    var names = Array.from(activeZones).map(function (z) { return zoneInfo(z).label; });
    announce(names.length ? "Showing " + names.join(", ") : "Showing all clusters");
    drawMinimap();
  }

  /* ---------- toolbar ---------- */
  var btnPush = $("btn-sway"), btnContrast = $("btn-contrast");
  var pushOn = store("tn.push") !== "off"; // default ON
  function setPush(on, silent) {
    pushOn = on;
    btnPush.setAttribute("aria-pressed", on ? "true" : "false");
    store("tn.push", on ? "on" : "off");
    if (!on) { push.ttx = 0; push.tty = 0; push.trx = 0; push.try_ = 0; }
    document.body.classList.toggle("push-on", on && !reducedMotion);
    backdrop.setMotion(on && !reducedMotion);
    if (!silent) announce("Mouse push-in effect " + (on ? "on" : "off"));
  }
  /* push-in state: cursor position in -1..1, tilt targets */
  var push = { nx: 0, ny: 0, tx: 0, ty: 0, rx: 0, ry: 0, ttx: 0, tty: 0, trx: 0, try_: 0, cx: 0, cy: 0, inside: false };

  setPush(reducedMotion ? false : pushOn, true);
  btnPush.addEventListener("click", function () { setPush(!pushOn); });
  if (reducedMotion) document.body.classList.add("reduced-motion");
  reduceMQ.addEventListener && reduceMQ.addEventListener("change", function (e) {
    reducedMotion = e.matches;
    document.body.classList.toggle("reduced-motion", reducedMotion);
    if (reducedMotion) setPush(false, true);
  });

  var contrastOn = store("tn.contrast") === "on";
  function setContrast(on, silent) {
    contrastOn = on;
    document.body.classList.toggle("high-contrast", on);
    btnContrast.setAttribute("aria-pressed", on ? "true" : "false");
    store("tn.contrast", on ? "on" : "off");
    backdrop.setHighContrast(on);
    if (!silent) announce("High contrast " + (on ? "on" : "off"));
  }
  setContrast(contrastOn, true);
  btnContrast.addEventListener("click", function () { setContrast(!contrastOn); });

  $("btn-zoom-in").addEventListener("click", function () { zoomAt(vw() / 2, vh() / 2, 1.25); });
  $("btn-zoom-out").addEventListener("click", function () { zoomAt(vw() / 2, vh() / 2, 0.8); });
  $("btn-fit").addEventListener("click", function () { fitBoard(false); announce("Map fitted to view"); });
  $("btn-reset").addEventListener("click", function () {
    activeZones.clear(); refreshPills();
    exitToOverview();
    announce("View reset");
  });
  $("btn-overview").addEventListener("click", function () { exitToOverview(); });

  var help = $("help");
  $("btn-help").addEventListener("click", function () { if (help.showModal) help.showModal(); else help.setAttribute("open", ""); });
  help.addEventListener("click", function (e) { if (e.target === help) help.close(); });

  /* ---------- pointer: pan, push-in, wheel ---------- */
  var drag = null;
  viewport.addEventListener("pointerdown", function (e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.target.closest(".card") && cardInteractive(nodes.get(e.target.closest(".card").dataset.id))) return;
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: cam.tx, cy: cam.ty, moved: false, slab: slabAt(e.target) };
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add("dragging");
  });
  viewport.addEventListener("pointermove", function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    cam.tx = drag.cx + dx; cam.ty = drag.cy + dy;
    cam.x = cam.tx; cam.y = cam.ty;
  });
  function endDrag(e) {
    if (!drag) return;
    var wasClick = !drag.moved;
    var dragSlab = drag.slab;
    drag = null;
    viewport.classList.remove("dragging");
    if (wasClick) {
      if (dragSlab && !(mode === "focus" && focusedZone === dragSlab)) {
        enterFocus(dragSlab);
      } else if (!dragSlab) {
        if (selectedId) deselect(false);
        else if (mode === "focus") exitToOverview();
      } else if (selectedId) {
        deselect(false);
      }
    }
  }
  viewport.addEventListener("pointerup", endDrag);
  viewport.addEventListener("pointercancel", endDrag);

  function updatePushTargets() {
    // Push-in: the side under the cursor recedes.
    // Verified in Chrome: rotateY(+) sends the RIGHT side back, rotateX(+) sends the TOP side back.
    // Cursor right of centre -> right side goes back; cursor below centre -> bottom goes back.
    var active = pushOn && !reducedMotion && push.inside && !drag;
    var nx = active ? push.nx : 0, ny = active ? push.ny : 0;
    push.try_ = nx * 3.0;          // deg
    push.trx = -ny * 2.6;            // deg
    push.ttx = -nx * 9;             // px, board yields away from the cursor
    push.tty = -ny * 7;
  }

  window.addEventListener("pointermove", function (e) {
    backdrop.setPointer(e.clientX, e.clientY);
    push.cx = e.clientX; push.cy = e.clientY;
    push.inside = !!(e.target && e.target.closest && e.target.closest("#board, .statusbar"));
    push.nx = Math.max(-1, Math.min(1, (e.clientX / vw() - 0.5) * 2));
    push.ny = Math.max(-1, Math.min(1, (e.clientY / vh() - 0.5) * 2));
    updatePushTargets();
  }, { passive: true });
  document.addEventListener("pointerleave", function () { push.inside = false; updatePushTargets(); });

  viewport.addEventListener("wheel", function (e) {
    e.preventDefault();
    var dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    var factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016));
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive: false });

  /* ---------- keyboard ---------- */
  function isTyping(t) { return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable); }
  window.addEventListener("keydown", function (e) {
    if (help.open) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var typing = isTyping(e.target);
    if (e.key === "/" && !typing) { e.preventDefault(); searchEl.focus(); searchEl.select(); return; }
    if (typing) return;
    var pan = 90;
    switch (e.key) {
      case "Escape":
        if (searchEl.value) { searchEl.value = ""; clearSearchMatches(false); if (selectedId) highlightSelected(selectedId); }
        else if (selectedId) deselect(false);
        else if (mode === "focus") exitToOverview({ returnFocus: true });
        break;
      case "0": if (mode === "focus") focusSlabView(clusterMap[focusedZone]); else fitBoard(false); announce("View fitted"); break;
      case "ArrowLeft": if (e.target === minimap) return; e.preventDefault(); cam.tx += pan; cam.x += reducedMotion ? pan : 0; break;
      case "ArrowRight": if (e.target === minimap) return; e.preventDefault(); cam.tx -= pan; cam.x -= reducedMotion ? pan : 0; break;
      case "ArrowUp": if (e.target === minimap) return; e.preventDefault(); cam.ty += pan; cam.y += reducedMotion ? pan : 0; break;
      case "ArrowDown": if (e.target === minimap) return; e.preventDefault(); cam.ty -= pan; cam.y -= reducedMotion ? pan : 0; break;
      case "s": case "S": setPush(!pushOn); break;
      case "h": case "H": setContrast(!contrastOn); break;
      case "m": case "M": toggleMinimap(); break;
      case "?": e.preventDefault(); if (help.showModal) help.showModal(); break;
    }
  });

  /* ---------- minimap ---------- */
  var mmCtx = minimap.getContext("2d");
  var mmToggle = $("minimap-toggle");
  (function sizeMinimap() {
    minimap.width = 480;
    minimap.height = Math.round(480 * BOARD_H / BOARD_W);
  })();
  function toggleMinimap() {
    var collapsed = minimapWrap.classList.toggle("collapsed");
    mmToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    store("tn.minimap", collapsed ? "off" : "on");
  }
  if (store("tn.minimap") === "off") { minimapWrap.classList.add("collapsed"); mmToggle.setAttribute("aria-expanded", "false"); }
  mmToggle.addEventListener("click", toggleMinimap);

  function mmScale() { return minimap.width / BOARD_W; }

  function drawMinimap() {
    var c = mmCtx, W = minimap.width, H = minimap.height, s = mmScale();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = "#050507"; c.fillRect(0, 0, W, H);
    var all = activeZones.size === 0;
    clusters.forEach(function (cl) {
      c.strokeStyle = cl.color; c.globalAlpha = (all || activeZones.has(cl.id)) ? 0.45 : 0.15;
      c.lineWidth = 1.5;
      c.strokeRect(cl.rect.x * s, cl.rect.y * s, cl.rect.w * s, cl.rect.h * s);
    });
    c.globalAlpha = 1;
    edges.forEach(function (e) {
      var a = nodes.get(e.a), b = nodes.get(e.b);
      var active = selectedId && (e.a === selectedId || e.b === selectedId);
      c.strokeStyle = active ? zoneInfo(nodes.get(selectedId).zone).color : "rgba(148,163,184,0.22)";
      c.lineWidth = active ? 2 : 0.8;
      c.beginPath(); c.moveTo(a.x * s, a.y * s); c.lineTo(b.x * s, b.y * s); c.stroke();
    });
    nodes.forEach(function (n) {
      var filtered = !all && !activeZones.has(n.zone);
      c.globalAlpha = filtered ? 0.15 : 1;
      if (matches && !matches.has(n.id)) c.globalAlpha = 0.2;
      c.fillStyle = matches && matches.has(n.id) ? "#ffd84d" : zoneInfo(n.zone).color;
      var r = n.id === selectedId ? 6 : 3.4;
      c.beginPath(); c.arc(n.x * s, n.y * s, r, 0, Math.PI * 2); c.fill();
      if (n.id === selectedId) { c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); }
    });
    c.globalAlpha = 1;
    var vx = -cam.x / cam.scale, vy = -cam.y / cam.scale;
    var vwid = vw() / cam.scale, vhei = vh() / cam.scale;
    c.fillStyle = "rgba(255,255,255,0.06)";
    c.fillRect(vx * s, vy * s, vwid * s, vhei * s);
    c.strokeStyle = "rgba(255,255,255,0.9)"; c.lineWidth = 2;
    c.strokeRect(vx * s + 1, vy * s + 1, vwid * s, vhei * s);
  }

  function mmGo(e) {
    var r = minimap.getBoundingClientRect();
    var s = mmScale();
    var wx = ((e.clientX - r.left) / r.width) * minimap.width / s;
    var wy = ((e.clientY - r.top) / r.height) * minimap.height / s;
    focusOn(wx, wy, cam.ts);
    if (reducedMotion) { cam.x = cam.tx; cam.y = cam.ty; }
  }
  var mmDrag = false;
  minimap.addEventListener("pointerdown", function (e) { mmDrag = true; minimap.setPointerCapture(e.pointerId); mmGo(e); });
  minimap.addEventListener("pointermove", function (e) { if (mmDrag) mmGo(e); });
  minimap.addEventListener("pointerup", function () { mmDrag = false; });
  minimap.addEventListener("keydown", function (e) {
    var step = 300;
    var cx = (vw() / 2 - cam.tx) / cam.ts, cy = (vh() / 2 - cam.ty) / cam.ts;
    if (e.key === "ArrowLeft") cx -= step; else if (e.key === "ArrowRight") cx += step;
    else if (e.key === "ArrowUp") cy -= step; else if (e.key === "ArrowDown") cy += step; else return;
    e.preventDefault(); focusOn(cx, cy, cam.ts);
  });

  /* ---------- local card repulsion (cards near the cursor yield away from it) ---------- */
  var repel = new Map();
  nodes.forEach(function (n) { repel.set(n.id, { x: 0, y: 0 }); });
  function updateRepel() {
    var active = pushOn && !reducedMotion && push.inside && !drag;
    var radius = 260; // screen px
    nodes.forEach(function (n) {
      var r = repel.get(n.id);
      var txp = 0, typ = 0;
      if (active) {
        var sx = cam.x + push.tx + n.x * cam.scale;
        var sy = cam.y + push.ty + n.y * cam.scale;
        var dx = sx - push.cx, dy = sy - push.cy;
        var d = Math.hypot(dx, dy);
        if (d < radius && d > 0.01) {
          var strength = (1 - d / radius);
          strength = strength * strength * 9; // max 9 screen px
          txp = (dx / d) * strength / cam.scale;
          typ = (dy / d) * strength / cam.scale;
        }
      }
      r.x += (txp - r.x) * 0.12;
      r.y += (typ - r.y) * 0.12;
      var el = cardEls.get(n.id);
      if (Math.abs(r.x) > 0.02 || Math.abs(r.y) > 0.02) {
        el.style.translate = r.x.toFixed(2) + "px " + r.y.toFixed(2) + "px";
      } else if (el.style.translate) {
        el.style.translate = "";
      }
    });
  }


  /* ---------- background video ---------- */
  function setupVideo() {
    if (!bgVideo) return;
    bgVideo.muted = true;
    function sync() {
      if (reducedMotion) { bgVideo.pause(); try { bgVideo.currentTime = 0.1; } catch (e) {} $("renderer-badge").textContent = "Background: Iceberg (paused)"; }
      else { var pr = bgVideo.play(); if (pr && pr.catch) pr.catch(function () {}); $("renderer-badge").textContent = "Background: Iceberg loop"; }
    }
    sync();
    reduceMQ.addEventListener && reduceMQ.addEventListener("change", function () { setTimeout(sync, 0); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden && !reducedMotion) sync(); });
  }
  window.addEventListener("pointermove", function (e) {
    if (!bgSpot) return;
    bgSpot.style.setProperty("--mx", e.clientX + "px");
    bgSpot.style.setProperty("--my", e.clientY + "px");
  }, { passive: true });

  /* ---------- render loop ---------- */
  var zoomOut = $("zoom-level");
  var lastZoomText = "";
  var mmTick = 0;
  function tick() {
    requestAnimationFrame(tick);
    updateArrows();
    var ease = reducedMotion ? 1 : 0.14;
    cam.x += (cam.tx - cam.x) * ease;
    cam.y += (cam.ty - cam.y) * ease;
    cam.scale += (cam.ts - cam.scale) * ease;
    updatePushTargets();
    var pe = reducedMotion ? 1 : 0.055; // soft spring-like damping
    push.tx += (push.ttx - push.tx) * pe;
    push.ty += (push.tty - push.ty) * pe;
    push.rx += (push.trx - push.rx) * pe;
    push.ry += (push.try_ - push.ry) * pe;
    var tx = cam.x + push.tx;
    var ty = cam.y + push.ty;
    world.style.transform = "translate3d(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px,0) scale(" + cam.scale.toFixed(4) + ")";
    // Tilt the whole stage around the centre of the screen so the side under the cursor recedes.
    stage.style.transform = (Math.abs(push.rx) > 0.002 || Math.abs(push.ry) > 0.002)
      ? "rotateX(" + push.rx.toFixed(3) + "deg) rotateY(" + push.ry.toFixed(3) + "deg)" : "";
    if ((mmTick & 1) === 0) updateRepel();
    backdrop.setView(tx, ty, cam.scale);
    var zt = Math.round(cam.scale * 100) + "%";
    if (zt !== lastZoomText) { zoomOut.textContent = zt; lastZoomText = zt; }
    if ((mmTick++ & 3) === 0) drawMinimap();
  }

  window.addEventListener("resize", function () { drawMinimap(); });

  document.body.classList.add("mode-overview");
  updateSlabClasses();
  fitBoard(true);
  setupVideo();
  requestAnimationFrame(tick);
  announce("Topic network ready. " + D.nodes.length + " topics and " + D.edges.length + " connections.");


  /* ---------- v5: directional arrows ---------- */
  var dirBtns = {};
  Array.prototype.forEach.call(document.querySelectorAll(".dir-arrow"), function (b) { dirBtns[b.dataset.dir] = b; });
  var DIRS = ["up", "down", "left", "right"];
  var DIR_WORD = { up: "up", down: "down", left: "left", right: "right" };
  var TILES = (function () {
    var b = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    clusters.forEach(function (c) {
      b.l = Math.min(b.l, c.rect.x); b.t = Math.min(b.t, c.rect.y);
      b.r = Math.max(b.r, c.rect.x + c.rect.w); b.b = Math.max(b.b, c.rect.y + c.rect.h);
    });
    return b;
  })();
  function center(c) { return { x: c.rect.x + c.rect.w / 2, y: c.rect.y + c.rect.h / 2 }; }

  // Nearest slab lying in the given direction from slab c (direction must dominate the offset).
  function neighbourInDir(c, dir) {
    var a = center(c), horiz = dir === "left" || dir === "right";
    var cands = [];
    clusters.forEach(function (o) {
      if (o.id === c.id) return;
      var p = center(o), dx = p.x - a.x, dy = p.y - a.y;
      var ok = dir === "left" ? (dx < -40 && -dx >= Math.abs(dy) * 0.6)
             : dir === "right" ? (dx > 40 && dx >= Math.abs(dy) * 0.6)
             : dir === "up" ? (dy < -40 && -dy >= Math.abs(dx) * 0.6)
             : (dy > 40 && dy >= Math.abs(dx) * 0.6);
      if (!ok) return;
      // Prefer slabs in the same row (left/right) or same column (up/down).
      var ov = horiz
        ? Math.min(c.rect.y + c.rect.h, o.rect.y + o.rect.h) - Math.max(c.rect.y, o.rect.y)
        : Math.min(c.rect.x + c.rect.w, o.rect.x + o.rect.w) - Math.max(c.rect.x, o.rect.x);
      var size = horiz ? Math.min(c.rect.h, o.rect.h) : Math.min(c.rect.w, o.rect.w);
      cands.push({ o: o, aligned: ov > size * 0.3, d: Math.sqrt(dx * dx + dy * dy) });
    });
    if (!cands.length) return null;
    var pool = cands.filter(function (k) { return k.aligned; });
    if (!pool.length) pool = cands;
    pool.sort(function (x, y) { return x.d - y.d; });
    return pool[0].o;
  }
  // Is slab c on the outer border of all tiles in this direction?
  function onOuterBorder(c, dir) {
    var e = 4;
    if (dir === "left") return c.rect.x <= TILES.l + e;
    if (dir === "right") return c.rect.x + c.rect.w >= TILES.r - e;
    if (dir === "up") return c.rect.y <= TILES.t + e;
    return c.rect.y + c.rect.h >= TILES.b - e;
  }

  var arrowState = {};
  function setArrow(dir, show, label) {
    var b = dirBtns[dir]; if (!b) return;
    var st = arrowState[dir] || (arrowState[dir] = { show: null, label: null });
    if (st.show !== show) {
      st.show = show;
      b.classList.toggle("is-visible", show);
      b.setAttribute("aria-hidden", show ? "false" : "true");
      b.tabIndex = show ? 0 : -1;
    }
    if (label && st.label !== label) { st.label = label; b.setAttribute("aria-label", label); b.title = label; }
  }

  function updateArrows() {
    document.body.classList.toggle("inspector-open", !inspector.hidden);
    var targets = { up: null, down: null, left: null, right: null };
    if (mode === "focus" && focusedZone) {
      var c = clusterMap[focusedZone];
      DIRS.forEach(function (d) {
        var n = onOuterBorder(c, d) ? null : neighbourInDir(c, d);
        targets[d] = n;
        setArrow(d, !!n, n ? "Go " + DIR_WORD[d] + " to " + n.label : null);
      });
    } else {
      // Free view: an arrow shows while tiles extend past the visible viewport edge in that direction.
      var s = cam.scale;
      var vl = -cam.x / s, vt = -cam.y / s, vr = (vw() - cam.x) / s, vb = (vh() - cam.y) / s;
      var m = 28 / s; // screen-pixel margin so the switch feels exact and never flickers
      var show = {
        left: TILES.l < vl - m,
        right: TILES.r > vr + m,
        up: TILES.t < vt - m,
        down: TILES.b > vb + m
      };
      DIRS.forEach(function (d) { setArrow(d, show[d], "Pan " + DIR_WORD[d] + " to see more of the network"); });
    }
    updateArrows.last = targets;
  }

  function panDir(dir) {
    var stepX = vw() * 0.45 / cam.ts, stepY = vh() * 0.45 / cam.ts;
    var cx = (vw() / 2 - cam.tx) / cam.ts, cy = (vh() / 2 - cam.ty) / cam.ts;
    if (dir === "left") cx -= stepX; else if (dir === "right") cx += stepX;
    else if (dir === "up") cy -= stepY; else cy += stepY;
    // Clamp so the view never travels past the outer tile border (plus a little breathing room).
    var halfW = vw() / 2 / cam.ts, halfH = vh() / 2 / cam.ts, pad = 60;
    cx = Math.max(TILES.l - pad + Math.min(halfW, (TILES.r - TILES.l) / 2), Math.min(TILES.r + pad - Math.min(halfW, (TILES.r - TILES.l) / 2), cx));
    cy = Math.max(TILES.t - pad + Math.min(halfH, (TILES.b - TILES.t) / 2), Math.min(TILES.b + pad - Math.min(halfH, (TILES.b - TILES.t) / 2), cy));
    focusOn(cx, cy, cam.ts);
  }

  DIRS.forEach(function (d) {
    var b = dirBtns[d]; if (!b) return;
    b.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      if (mode === "focus" && focusedZone) {
        var n = onOuterBorder(clusterMap[focusedZone], d) ? null : neighbourInDir(focusedZone && clusterMap[focusedZone], d);
        if (n) { enterFocus(n.id); announce("Moved " + DIR_WORD[d] + " to " + n.label + "."); }
      } else {
        panDir(d);
      }
    });
  });

  // Debug/verification hook (read-only use by tests)
  window.TOPIC_NETWORK = { nodes: nodes, edges: edges, clusters: clusters, push: push, cam: cam, clinks: clinks, getMode: function () { return { mode: mode, focused: focusedZone, hover: hoverSlab }; }, getArrows: function () { var o={}; DIRS.forEach(function(d){o[d]=!!(arrowState[d]&&arrowState[d].show);}); return o; } };
})();
