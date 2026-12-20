/* ============================================================================
   THE ICEBERG (v9) — Clean, Reliable, Zero-Lag Atlas Engine
   Iceberg Depth Explorer · Hub-and-Spoke Red-String Web · 10 Curated Trails
   ============================================================================ */
(function () {
  "use strict";

  var D = window.BOARD_DATA;
  if (!D) { console.error("BOARD_DATA missing"); return; }

  var NS = "http://www.w3.org/2000/svg";
  var $ = function (id) { return document.getElementById(id); };
  var norm = function (s) { return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) { return null; }
  }
  function announce(msg) {
    var l = $("live"); if (!l) return;
    l.textContent = "";
    setTimeout(function () { l.textContent = msg; }, 30);
  }

  /* ==================== DATA MODEL ==================== */
  var nodes = new Map(), adj = new Map(), reasons = new Map();
  var clusters = D.clusters.slice().sort(function (a, b) { return a.order - b.order; });
  var clusterMap = {};
  clusters.forEach(function (c) { clusterMap[c.id] = c; });

  var depthMap = {};
  (D.depthTiers || []).forEach(function (t) { depthMap[t.tier] = t; });
  var TIER_METERS = { 1: 35, 2: 220, 3: 850, 4: 2400, 5: 4200 };

  function zoneInfo(z) { return clusterMap[z] || { id: z, label: z, short: z, color: "#6ec8ff", order: 0 }; }
  function tierInfo(d) { return depthMap[d] || { tier: d || 1, name: "Tier " + (d || 1), meters: "0m", color: "#8ce0ff" }; }

  D.nodes.forEach(function (n) { nodes.set(n.id, n); adj.set(n.id, new Set()); });
  D.edges.forEach(function (e) {
    if (!nodes.has(e[0]) || !nodes.has(e[1])) return;
    adj.get(e[0]).add(e[1]); adj.get(e[1]).add(e[0]);
    reasons.set([e[0], e[1]].sort().join("|"), e[2] || "");
  });

  /* ==================== STATE ==================== */
  var currentView = "iceberg"; // "iceberg" | "web" | "trails"
  var activeDomain = null;     // null = all
  var selectedId = null;
  var webHubId = null;         // null = 10-domain overview; string = focused hub node
  var webFilter = "all";       // "all" | "cross" | "deeper"
  var webPath = [];            // breadcrumb path inside Connection Web
  var activeTrail = null;      // { trail, index }
  var lastTriggerEl = null;    // for clean keyboard focus restoration

  var visited = new Set();
  var historyTrail = [];
  (function loadJourney() {
    try {
      var s = JSON.parse(store("iceberg.journey") || "{}");
      if (Array.isArray(s.visited)) s.visited.forEach(function (id) { if (nodes.has(id)) visited.add(id); });
      if (Array.isArray(s.history)) historyTrail = s.history.filter(function (id) { return nodes.has(id); });
    } catch (e) {}
  })();

  function saveJourney() {
    store("iceberg.journey", JSON.stringify({ visited: Array.from(visited), history: historyTrail.slice(0, 40) }));
  }

  function recordVisit(id) {
    if (!nodes.has(id)) return;
    visited.add(id);
    historyTrail = [id].concat(historyTrail.filter(function (x) { return x !== id; })).slice(0, 40);
    saveJourney();
    updateJourneyUI();
  }

  function setDepthAtmosphere(tier) {
    var t = Math.max(1, Math.min(5, tier || 1));
    document.body.classList.remove("depth-1", "depth-2", "depth-3", "depth-4", "depth-5");
    document.body.classList.add("depth-" + t);
  }

  /* ==================== VIEW SWITCHING ==================== */
  var workspace = $("workspace");
  function switchView(view) {
    currentView = view;
    $("view-iceberg").hidden = view !== "iceberg";
    $("view-web").hidden = view !== "web";
    $("view-trails").hidden = view !== "trails";

    document.querySelectorAll(".view-tab").forEach(function (t) {
      t.setAttribute("aria-selected", t.dataset.view === view ? "true" : "false");
    });
    document.querySelectorAll(".mnav-btn[data-view]").forEach(function (b) {
      var on = b.dataset.view === view;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (view === "web" && webHubId) requestAnimationFrame(drawWebStrings);
    workspace.scrollTop = 0;
  }

  document.querySelectorAll(".view-tab").forEach(function (t) {
    t.addEventListener("click", function () { switchView(t.dataset.view); });
  });
  document.querySelectorAll(".mnav-btn[data-view]").forEach(function (b) {
    b.addEventListener("click", function () { switchView(b.dataset.view); });
  });
  $("brand-home").addEventListener("click", function () {
    activeDomain = null;
    refreshDomainPills();
    renderIceberg();
    switchView("iceberg");
  });

  /* ==================== VIEW 1: ICEBERG EXPLORER ==================== */
  function buildStarterChips() {
    var box = $("starter-chips");
    if (!box) return;
    box.innerHTML = "";
    var picks = [
      { id: "canaanites_baal_moloch", label: "Canaanites, Baal & Moloch" },
      { id: "epstein_network", label: "Jeffrey Epstein & Elite Ties" },
      { id: "cult_psychology", label: "Cult Mechanics (BITE)" },
      { id: "mkultra", label: "MK-Ultra (Declassified)" },
      { id: "templars", label: "Knights Templar" },
      { id: "area51", label: "Area 51" }
    ];
    picks.forEach(function (item) {
      var n = nodes.get(item.id);
      if (!n) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "starter-chip";
      btn.style.setProperty("--sc", zoneInfo(n.zone).color);
      btn.textContent = item.label + " →";
      btn.addEventListener("click", function () { openDossier(n.id); });
      box.appendChild(btn);
    });
  }

  function buildDomainPills() {
    var box = $("domain-pills");
    box.innerHTML = "";
    var all = document.createElement("button");
    all.type = "button";
    all.className = "pill all";
    all.dataset.zone = "";
    all.setAttribute("aria-pressed", "true");
    all.innerHTML = 'All Domains <span class="count">' + D.nodes.length + '</span>';
    all.addEventListener("click", function () { activeDomain = null; refreshDomainPills(); renderIceberg(); });
    box.appendChild(all);

    clusters.forEach(function (c) {
      var p = document.createElement("button");
      p.type = "button";
      p.className = "pill";
      p.dataset.zone = c.id;
      p.style.setProperty("--zc", c.color);
      p.setAttribute("aria-pressed", "false");
      p.innerHTML = '<span></span> <span class="count">' + c.count + '</span>';
      p.firstChild.textContent = c.short;
      p.addEventListener("click", function () {
        activeDomain = (activeDomain === c.id) ? null : c.id;
        refreshDomainPills();
        renderIceberg();
      });
      box.appendChild(p);
    });
  }

  function refreshDomainPills() {
    document.querySelectorAll("#domain-pills .pill").forEach(function (p) {
      var z = p.dataset.zone || null;
      p.setAttribute("aria-pressed", activeDomain === z ? "true" : "false");
    });
  }

  function renderIceberg() {
    var jumps = $("tier-jumps");
    var container = $("iceberg-tiers");
    jumps.innerHTML = "";
    container.innerHTML = "";

    (D.depthTiers || []).forEach(function (t) {
      var list = D.nodes.filter(function (n) {
        return n.depth === t.tier && (!activeDomain || n.zone === activeDomain);
      });

      var j = document.createElement("button");
      j.type = "button";
      j.className = "tier-jump";
      j.style.setProperty("--tc", t.color);
      j.innerHTML = 'T' + t.tier + ' ' + t.name + '<span>' + list.length + '</span>';
      j.addEventListener("click", function () {
        var el = $("tier-sec-" + t.tier);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      jumps.appendChild(j);

      if (t.tier === 2) {
        var wl = document.createElement("div");
        wl.className = "waterline-divider";
        wl.innerHTML = '<span class="waterline-pill">▼ WATERLINE · SUBMERGED BELOW SURFACE ▼</span>';
        container.appendChild(wl);
      }

      if (!list.length) return;

      var sec = document.createElement("section");
      sec.className = "tier-section";
      sec.id = "tier-sec-" + t.tier;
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
        '<div class="card-grid"></div>';

      var grid = sec.querySelector(".card-grid");
      list.sort(function (a, b) { return zoneInfo(a.zone).order - zoneInfo(b.zone).order || a.title.localeCompare(b.title); })
        .forEach(function (n) {
          var zi = zoneInfo(n.zone);
          var deg = adj.get(n.id).size;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "dossier-card" + (visited.has(n.id) ? " visited" : "") + (selectedId === n.id ? " active-card" : "");
          btn.dataset.id = n.id;
          btn.style.setProperty("--zc", zi.color);
          btn.innerHTML =
            '<div class="dc-top"><span class="dc-zone"></span><span class="dc-era"></span></div>' +
            '<h3 class="dc-title"></h3>' +
            '<p class="dc-excerpt"></p>' +
            '<div class="dc-foot"><span class="dc-links">' + deg + ' links</span><span class="dc-seen">' + (visited.has(n.id) ? "✓ Seen" : "Open →") + '</span></div>';
          btn.querySelector(".dc-zone").textContent = zi.short;
          btn.querySelector(".dc-era").textContent = n.era || ("Tier " + n.depth);
          btn.querySelector(".dc-title").textContent = n.title;
          btn.querySelector(".dc-excerpt").textContent = n.weird || n.context;
          btn.addEventListener("click", function () { openDossier(n.id); });
          grid.appendChild(btn);
        });

      container.appendChild(sec);
    });
  }

  workspace.addEventListener("scroll", function () {
    if (currentView !== "iceberg") return;
    var max = Math.max(1, workspace.scrollHeight - workspace.clientHeight);
    var r = workspace.scrollTop / max;
    setDepthAtmosphere(r < 0.16 ? 1 : r < 0.4 ? 2 : r < 0.65 ? 3 : r < 0.85 ? 4 : 5);
  }, { passive: true });

  /* ==================== VIEW 2: CLEAN HUB-AND-SPOKE RED-STRING WEB ==================== */
  function renderWebDomains() {
    var box = $("web-domains");
    box.innerHTML = "";
    clusters.forEach(function (c) {
      var list = D.nodes.filter(function (n) { return n.zone === c.id; })
        .sort(function (a, b) { return adj.get(b.id).size - adj.get(a.id).size; });
      var card = document.createElement("article");
      card.className = "domain-card";
      card.style.setProperty("--zc", c.color);
      card.innerHTML =
        '<div class="domain-head"><span class="domain-num">DOMAIN 0' + c.order + '</span><span class="domain-cnt">' + c.count + ' topics</span></div>' +
        '<h2 class="domain-title"></h2>' +
        '<p class="domain-desc"></p>' +
        '<div class="domain-topics"></div>';
      card.querySelector(".domain-title").textContent = c.label;
      card.querySelector(".domain-desc").textContent = c.desc;
      var topicsWrap = card.querySelector(".domain-topics");
      list.slice(0, 8).forEach(function (n) {
        var chip = document.createElement("button");
        chip.type = "button";
        chip.className = "domain-topic-chip";
        chip.textContent = n.title;
        chip.addEventListener("click", function () { focusWebOn(n.id, true); });
        topicsWrap.appendChild(chip);
      });
      if (list.length > 8) {
        var more = document.createElement("button");
        more.type = "button";
        more.className = "domain-topic-chip";
        more.textContent = "+" + (list.length - 8) + " more in Iceberg →";
        more.addEventListener("click", function () {
          activeDomain = c.id;
          refreshDomainPills();
          renderIceberg();
          switchView("iceberg");
        });
        topicsWrap.appendChild(more);
      }
      box.appendChild(card);
    });
  }

  function renderWebCrumbs() {
    var box = $("web-crumbs");
    box.innerHTML = "";
    if (!webPath.length) {
      var span = document.createElement("span");
      span.style.color = "var(--text-3)";
      span.style.fontSize = "12.5px";
      span.textContent = "Pick any topic below to trace its red-string web";
      box.appendChild(span);
      return;
    }
    webPath.slice(-6).forEach(function (id, idx, arr) {
      var n = nodes.get(id);
      if (!n) return;
      if (idx > 0) {
        var sep = document.createElement("span");
        sep.className = "crumb-sep";
        sep.textContent = "→";
        box.appendChild(sep);
      }
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "crumb-btn" + (id === webHubId ? " current" : "");
      btn.textContent = n.title;
      btn.addEventListener("click", function () { focusWebOn(id, true); });
      box.appendChild(btn);
    });
  }

  function showWebDomains() {
    webHubId = null;
    $("web-domains").hidden = false;
    $("web-focus").hidden = true;
    renderWebCrumbs();
  }

  function focusWebOn(id, alsoOpenDossier) {
    var n = nodes.get(id);
    if (!n) return;
    webHubId = id;
    if (webPath[webPath.length - 1] !== id) webPath.push(id);
    $("web-domains").hidden = true;
    $("web-focus").hidden = false;
    renderWebCrumbs();

    var zi = zoneInfo(n.zone);
    var ti = tierInfo(n.depth);
    var allNbs = Array.from(adj.get(id) || []).map(function (tid) { return nodes.get(tid); }).filter(Boolean)
      .sort(function (a, b) { return zoneInfo(a.zone).order - zoneInfo(b.zone).order || a.title.localeCompare(b.title); });

    var nbs = allNbs.filter(function (t) {
      if (webFilter === "cross") return t.zone !== n.zone;
      if (webFilter === "deeper") return t.depth > n.depth;
      return true;
    });
    if (!nbs.length && webFilter !== "all") {
      // Gracefully show all if current filter yields 0 for this hub
      webFilter = "all";
      document.querySelectorAll(".wfilter-chip").forEach(function (c) { c.classList.toggle("active", c.dataset.wfilter === "all"); });
      nbs = allNbs;
    }
    var cntEl = $("web-filter-count");
    if (cntEl) cntEl.textContent = "Showing " + nbs.length + " of " + allNbs.length + " links";

    // Render Center Hub Card
    var center = $("web-center");
    center.innerHTML = "";
    var hub = document.createElement("button");
    hub.type = "button";
    hub.className = "hub-card";
    hub.id = "web-hub-card";
    hub.style.setProperty("--zc", zi.color);
    hub.innerHTML =
      '<div class="hub-top"><span class="hub-badge"></span><span class="hub-tier">TIER ' + n.depth + ' · ' + ti.name + '</span></div>' +
      '<h2 class="hub-title"></h2>' +
      '<p class="hub-context"></p>' +
      '<div class="hub-foot">' + allNbs.length + ' direct red-string connection' + (allNbs.length === 1 ? '' : 's') + ' · Click to inspect dossier</div>';
    hub.querySelector(".hub-badge").textContent = zi.label;
    hub.querySelector(".hub-title").textContent = n.title;
    hub.querySelector(".hub-context").textContent = n.weird || n.context;
    hub.addEventListener("click", function () { openDossier(n.id); });
    center.appendChild(hub);

    // Render Connected Neighbor Spoke Cards
    var nbBox = $("web-neighbors");
    nbBox.innerHTML = "";
    nbs.forEach(function (t, idx) {
      var tzi = zoneInfo(t.zone);
      var why = reasons.get([id, t.id].sort().join("|")) || t.sub;
      var isCross = t.zone !== n.zone;
      var card = document.createElement("button");
      card.type = "button";
      card.className = "spoke-card";
      card.dataset.idx = idx;
      card.style.setProperty("--zc", tzi.color);
      card.innerHTML =
        '<div class="spoke-top"><span class="spoke-zone"></span>' + (isCross ? '<span class="spoke-bridge-tag">Cross-Domain</span>' : '<span class="spoke-tier">TIER ' + t.depth + '</span>') + '</div>' +
        '<h3 class="spoke-title"></h3>' +
        '<p class="spoke-reason"></p>' +
        '<span class="spoke-cta">Follow red string →</span>';
      card.querySelector(".spoke-zone").textContent = tzi.short + " · T" + t.depth;
      card.querySelector(".spoke-title").textContent = t.title;
      card.querySelector(".spoke-reason").textContent = why;
      card.addEventListener("mouseenter", function () {
        var p = $("web-svg").querySelector('path[data-idx="' + idx + '"]');
        if (p) p.classList.add("hot");
      });
      card.addEventListener("mouseleave", function () {
        var p = $("web-svg").querySelector('path[data-idx="' + idx + '"]');
        if (p) p.classList.remove("hot");
      });
      card.addEventListener("click", function () { focusWebOn(t.id, true); });
      nbBox.appendChild(card);
    });

    if (alsoOpenDossier) openDossier(id);
    requestAnimationFrame(drawWebStrings);
  }

  function drawWebStrings() {
    var stage = $("web-stage"), hub = $("web-hub-card"), svgEl = $("web-svg");
    if (!stage || !hub || !svgEl || $("view-web").hidden || $("web-focus").hidden) return;
    var sr = stage.getBoundingClientRect();
    var hr = hub.getBoundingClientRect();
    var hx = hr.left - sr.left + hr.width / 2;
    var hy = hr.bottom - sr.top;

    svgEl.setAttribute("viewBox", "0 0 " + sr.width + " " + sr.height);
    svgEl.innerHTML = "";

    var spokes = $("web-neighbors").querySelectorAll(".spoke-card");
    spokes.forEach(function (el) {
      var r = el.getBoundingClientRect();
      var tx = r.left - sr.left + r.width / 2;
      var ty = r.top - sr.top;
      var midY = hy + Math.min(48, Math.max(20, (ty - hy) * 0.45));
      var path = document.createElementNS(NS, "path");
      path.setAttribute("class", "web-string");
      path.setAttribute("data-idx", el.dataset.idx);
      path.setAttribute("d", "M " + hx.toFixed(1) + " " + hy.toFixed(1) + " C " + hx.toFixed(1) + " " + midY.toFixed(1) + ", " + tx.toFixed(1) + " " + midY.toFixed(1) + ", " + tx.toFixed(1) + " " + ty.toFixed(1));
      svgEl.appendChild(path);
    });
  }

  if (window.ResizeObserver) {
    new ResizeObserver(function () { if (currentView === "web" && webHubId) drawWebStrings(); }).observe($("web-stage"));
  }
  window.addEventListener("resize", function () { if (currentView === "web" && webHubId) drawWebStrings(); });

  $("web-domains-btn").addEventListener("click", showWebDomains);
  $("web-random-btn").addEventListener("click", function () {
    var pick = D.nodes[Math.floor(Math.random() * D.nodes.length)];
    focusWebOn(pick.id, true);
  });
  document.querySelectorAll(".wfilter-chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      webFilter = chip.dataset.wfilter;
      document.querySelectorAll(".wfilter-chip").forEach(function (x) { x.classList.toggle("active", x === chip); });
      if (webHubId) focusWebOn(webHubId, false);
    });
  });

  /* ==================== VIEW 3: CURATED RABBIT HOLE TRAILS ==================== */
  function startTrail(trailId) {
    var trail = D.trails.find(function (t) { return t.id === trailId; });
    if (!trail) return;
    activeTrail = { trail: trail, index: 0 };
    switchView("web");
    goToTrailStep(0);
  }

  function goToTrailStep(idx) {
    if (!activeTrail) return;
    var steps = activeTrail.trail.steps;
    activeTrail.index = Math.max(0, Math.min(steps.length - 1, idx));
    updateTrailBar();
    focusWebOn(steps[activeTrail.index].id, true);
  }

  function updateTrailBar() {
    var bar = $("trail-bar");
    if (!activeTrail) { bar.hidden = true; return; }
    var t = activeTrail.trail, i = activeTrail.index, steps = t.steps;
    bar.hidden = false;
    $("trail-bar-title").textContent = t.title;
    $("trail-bar-step").textContent = "Step " + (i + 1) + " / " + steps.length;
    $("trail-bar-bridge").textContent = steps[i].bridge;
    var dots = $("trail-bar-dots");
    dots.innerHTML = "";
    steps.forEach(function (s, idx) {
      var d = document.createElement("span");
      d.className = "trail-dot" + (idx < i ? " done" : idx === i ? " current" : "");
      dots.appendChild(d);
    });
    $("trail-prev").disabled = i === 0;
    $("trail-next").textContent = (i === steps.length - 1) ? "Finish Trail ✓" : "Next Stop →";
  }

  $("trail-prev").addEventListener("click", function () { if (activeTrail && activeTrail.index > 0) goToTrailStep(activeTrail.index - 1); });
  $("trail-next").addEventListener("click", function () {
    if (!activeTrail) return;
    if (activeTrail.index < activeTrail.trail.steps.length - 1) goToTrailStep(activeTrail.index + 1);
    else { activeTrail = null; updateTrailBar(); switchView("trails"); }
  });
  $("trail-exit").addEventListener("click", function () { activeTrail = null; updateTrailBar(); });

  function renderTrails() {
    var grid = $("trails-grid");
    grid.innerHTML = "";
    D.trails.forEach(function (t) {
      var card = document.createElement("article");
      card.className = "trail-card";
      card.style.setProperty("--tc", t.color);
      var chain = t.steps.map(function (s) {
        var n = nodes.get(s.id);
        return '<span class="trail-chip">' + (n ? n.title : s.id) + '</span>';
      }).join('<span class="trail-arrow">→</span>');
      card.innerHTML =
        '<div class="trail-meta"><span class="trail-pill">' + t.depthRange + ' · ' + t.steps.length + ' Stops</span><span style="color:var(--text-3)">~' + t.estimatedMins + '</span></div>' +
        '<h2 class="trail-title"></h2>' +
        '<p class="trail-tagline"></p>' +
        '<div class="trail-chain">' + chain + '</div>' +
        '<button type="button" class="btn primary-red trail-start-btn">Start Guided Trail →</button>';
      card.querySelector(".trail-title").textContent = t.title;
      card.querySelector(".trail-tagline").textContent = t.tagline;
      card.querySelector(".trail-start-btn").addEventListener("click", function () { startTrail(t.id); });
      grid.appendChild(card);
    });
  }

  /* ==================== DOCKED 4-TAB DOSSIER INSPECTOR ==================== */
  var inspector = $("inspector"), insBackdrop = $("inspector-backdrop");
  var insTabs = [$("tab-overview"), $("tab-links"), $("tab-religious"), $("tab-sources")];

  function setInsTab(which) {
    insTabs.forEach(function (t) {
      var on = t.id === "tab-" + which;
      t.setAttribute("aria-selected", on ? "true" : "false");
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
  }
  insTabs.forEach(function (t) { t.addEventListener("click", function () { setInsTab(t.id.replace("tab-", "")); }); });

  function computeSmartHops(n) {
    var nbs = Array.from(adj.get(n.id) || []).map(function (tid) { return nodes.get(tid); }).filter(Boolean);
    var picks = [], used = new Set();
    function add(node, tag, color) {
      if (!node || used.has(node.id)) return;
      used.add(node.id);
      picks.push({ node: node, tag: tag, color: color, why: reasons.get([n.id, node.id].sort().join("|")) || node.sub });
    }
    var deeper = nbs.filter(function (x) { return x.depth > n.depth; }).sort(function (a, b) { return b.depth - a.depth; });
    if (deeper.length) add(deeper[0], "Deeper · T" + deeper[0].depth, "#ff4d6d");
    var cross = nbs.filter(function (x) { return x.zone !== n.zone && !used.has(x.id); });
    if (cross.length) add(cross[0], zoneInfo(cross[0].zone).short, zoneInfo(cross[0].zone).color);
    var rest = nbs.filter(function (x) { return !used.has(x.id); });
    if (rest.length) add(rest[0], "Next Link", "#6ec8ff");
    return picks;
  }

  function openDossier(id) {
    var n = nodes.get(id);
    if (!n) return;
    if (document.activeElement && !document.activeElement.closest("#inspector")) lastTriggerEl = document.activeElement;
    selectedId = id;
    recordVisit(id);
    setDepthAtmosphere(n.depth);

    var zi = zoneInfo(n.zone), ti = tierInfo(n.depth);
    inspector.style.setProperty("--zc", zi.color);
    $("ins-zone").textContent = zi.short;
    $("ins-depth").textContent = "TIER " + n.depth + " · " + ti.name;
    $("ins-title").textContent = n.title;
    $("ins-meta-line").textContent = [n.categoryTag, n.era].filter(Boolean).join(" · ") || zi.label;

    $("ins-context").textContent = n.context || "";
    $("ins-weird").textContent = n.weird || "";
    $("ins-weird-box").hidden = !n.weird;
    $("ins-beliefs").textContent = n.beliefs || "";
    $("ins-beliefs-box").hidden = !n.beliefs;
    $("ins-cult").textContent = n.cultDynamics || "";
    $("ins-cult-box").hidden = !n.cultDynamics;
    $("ins-sub").textContent = n.sub || "—";

    var hopsBox = $("ins-hops-list");
    hopsBox.innerHTML = "";
    computeSmartHops(n).forEach(function (h) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "hop-btn"; b.style.setProperty("--hc", h.color);
      b.innerHTML = '<span class="hop-tag"></span><span class="hop-info"><span class="hop-title"></span><span class="hop-why"></span></span><span class="hop-arrow">→</span>';
      b.querySelector(".hop-tag").textContent = h.tag;
      b.querySelector(".hop-title").textContent = h.node.title;
      b.querySelector(".hop-why").textContent = h.why;
      b.addEventListener("click", function () {
        if (currentView === "web") focusWebOn(h.node.id, true);
        else openDossier(h.node.id);
      });
      hopsBox.appendChild(b);
    });

    // Links tab
    var deg = adj.get(id).size;
    var groups = {};
    (adj.get(id) || new Set()).forEach(function (tid) {
      var z = nodes.get(tid).zone;
      (groups[z] = groups[z] || []).push(nodes.get(tid));
    });
    var zKeys = Object.keys(groups).sort(function (a, b) { return zoneInfo(a).order - zoneInfo(b).order; });
    $("tab-links-count").textContent = deg;
    $("ins-degree").textContent = deg + " connections across " + zKeys.length + " domain" + (zKeys.length === 1 ? "" : "s");
    var linksBox = $("ins-links");
    linksBox.innerHTML = "";
    zKeys.forEach(function (z) {
      var g = document.createElement("div"); g.className = "ins-group";
      var h = document.createElement("p"); h.className = "ins-group-title";
      h.style.setProperty("--zc", zoneInfo(z).color);
      h.textContent = zoneInfo(z).label + " · " + groups[z].length;
      g.appendChild(h);
      var ul = document.createElement("ul"); ul.className = "ins-links";
      groups[z].sort(function (a, b) { return a.title.localeCompare(b.title); }).forEach(function (t) {
        var li = document.createElement("li");
        var btn = document.createElement("button");
        btn.type = "button"; btn.className = "ins-link"; btn.style.setProperty("--zc", zoneInfo(t.zone).color);
        btn.innerHTML = '<span class="ins-link-title"></span><span class="ins-link-arrow">→</span><span class="ins-link-reason"></span>';
        btn.querySelector(".ins-link-title").textContent = t.title + " (T" + t.depth + ")";
        btn.querySelector(".ins-link-reason").textContent = reasons.get([id, t.id].sort().join("|")) || "";
        btn.addEventListener("click", function () {
          if (currentView === "web") focusWebOn(t.id, true);
          else openDossier(t.id);
        });
        li.appendChild(btn); ul.appendChild(li);
      });
      g.appendChild(ul); linksBox.appendChild(g);
    });

    // Faiths & Cults tab
    var relList = $("ins-religious");
    relList.innerHTML = "";
    var rel = n.religious || [];
    var faithNbs = Array.from(adj.get(id) || []).map(function (tid) { return nodes.get(tid); })
      .filter(function (x) { return x && (x.zone === "religions" || x.zone === "esoteric" || x.zone === "cults"); });
    $("tab-religious-count").textContent = rel.length + faithNbs.length;

    faithNbs.forEach(function (fn) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.type = "button"; btn.className = "ins-link"; btn.style.setProperty("--zc", zoneInfo(fn.zone).color);
      btn.innerHTML = '<span class="ins-link-title"></span><span class="ins-link-arrow">→</span><span class="ins-link-reason"></span>';
      btn.querySelector(".ins-link-title").textContent = fn.title + " · " + zoneInfo(fn.zone).short;
      btn.querySelector(".ins-link-reason").textContent = reasons.get([id, fn.id].sort().join("|")) || fn.sub;
      btn.addEventListener("click", function () { openDossier(fn.id); });
      li.appendChild(btn); relList.appendChild(li);
    });
    rel.forEach(function (r) {
      var li = document.createElement("li"); li.className = "ins-rel";
      var tag = document.createElement("span"); tag.className = "ins-rel-tag"; tag.textContent = r.tag;
      var note = document.createElement("p"); note.className = "ins-rel-note"; note.textContent = r.note;
      li.appendChild(tag); li.appendChild(note); relList.appendChild(li);
    });
    if (!rel.length && !faithNbs.length) {
      var emp = document.createElement("li"); emp.className = "ins-rel-empty";
      emp.textContent = "No direct religious or cult linkage recorded for this topic.";
      relList.appendChild(emp);
    }

    // Online Research tab
    var sources = n.sources || [];
    $("tab-sources-count").textContent = sources.length;
    var sBox = $("ins-sources");
    sBox.innerHTML = "";
    var labels = { wiki: "WIKI", archive: "FOIA / ARCHIVE", encyclopedia: "BRITANNICA", academic: "ACADEMIC", research: "RESEARCH" };
    sources.forEach(function (s) {
      var a = document.createElement("a");
      a.className = "source-link"; a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.innerHTML = '<span class="source-badge ' + (s.type || "wiki") + '">' + (labels[s.type] || "LINK") + '</span><span class="source-label"></span><span>↗</span>';
      a.querySelector(".source-label").textContent = s.label;
      sBox.appendChild(a);
    });
    var q = encodeURIComponent(n.title);
    var dsBox = $("ins-search-links");
    dsBox.innerHTML = "";
    [
      { label: "Google Scholar ↗", url: "https://scholar.google.com/scholar?q=" + q },
      { label: "Internet Archive ↗", url: "https://archive.org/search?query=" + q },
      { label: "CIA FOIA Vault ↗", url: "https://www.cia.gov/readingroom/search/site/" + q },
      { label: "Britannica ↗", url: "https://www.britannica.com/search?query=" + q }
    ].forEach(function (ds) {
      var a = document.createElement("a");
      a.className = "deep-search-pill"; a.href = ds.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = ds.label;
      dsBox.appendChild(a);
    });

    setInsTab("overview");
    inspector.hidden = false;
    insBackdrop.hidden = false;
    inspector.querySelector(".ins-body").scrollTop = 0;

    // Highlight active card in Iceberg view
    document.querySelectorAll(".dossier-card").forEach(function (c) {
      c.classList.toggle("active-card", c.dataset.id === id);
      if (c.dataset.id === id) {
        c.classList.add("visited");
        var s = c.querySelector(".dc-seen"); if (s) s.textContent = "✓ Seen";
      }
    });
    if (currentView === "web" && webHubId) requestAnimationFrame(drawWebStrings);
    announce(n.title + " dossier opened.");
  }

  function closeDossier() {
    selectedId = null;
    inspector.hidden = true;
    insBackdrop.hidden = true;
    document.querySelectorAll(".dossier-card.active-card").forEach(function (c) { c.classList.remove("active-card"); });
    if (currentView === "web" && webHubId) requestAnimationFrame(drawWebStrings);
    if (lastTriggerEl && document.body.contains(lastTriggerEl)) {
      try { lastTriggerEl.focus({ preventScroll: true }); } catch (e) {}
      lastTriggerEl = null;
    }
  }

  $("ins-close").addEventListener("click", closeDossier);
  insBackdrop.addEventListener("click", closeDossier);
  $("ins-open-web").addEventListener("click", function () {
    if (!selectedId) return;
    var id = selectedId;
    switchView("web");
    focusWebOn(id, false);
  });

  /* ==================== LIVE SEARCH ==================== */
  var searchEl = $("search"), searchDropdown = $("search-results");
  var searchOrder = [], searchIdx = -1;

  function hideSearch() { searchDropdown.hidden = true; searchEl.setAttribute("aria-expanded", "false"); searchIdx = -1; }
  function runSearch() {
    var raw = searchEl.value.trim(), q = norm(raw);
    if (!q) { searchOrder = []; hideSearch(); return; }
    searchOrder = D.nodes.filter(function (n) {
      var hay = norm(n.title + " " + n.sub + " " + (n.categoryTag || "") + " " + n.context + " " + n.weird + " " + (n.beliefs || "") + " " + (n.cultDynamics || "") + " " + zoneInfo(n.zone).label);
      return hay.indexOf(q) !== -1;
    }).sort(function (a, b) {
      var ta = norm(a.title).indexOf(q) !== -1 ? 0 : 1;
      var tb = norm(b.title).indexOf(q) !== -1 ? 0 : 1;
      return ta - tb || a.depth - b.depth;
    });

    searchDropdown.innerHTML = "";
    if (!searchOrder.length) {
      searchDropdown.innerHTML = '<div class="search-empty">No topics match "' + raw.replace(/</g, "&lt;") + '"</div>';
    } else {
      searchOrder.slice(0, 14).forEach(function (n) {
        var zi = zoneInfo(n.zone);
        var btn = document.createElement("button");
        btn.type = "button"; btn.className = "search-item"; btn.style.setProperty("--zc", zi.color);
        btn.innerHTML = '<span class="search-item-dot"></span><span class="search-item-main"><span class="search-item-title"></span><span class="search-item-sub"></span></span><span class="search-item-tier">T' + n.depth + '</span>';
        btn.querySelector(".search-item-title").textContent = n.title;
        btn.querySelector(".search-item-sub").textContent = zi.short + " · " + (n.sub || n.era);
        btn.addEventListener("click", function () {
          hideSearch();
          if (currentView === "web") focusWebOn(n.id, true);
          else openDossier(n.id);
        });
        searchDropdown.appendChild(btn);
      });
    }
    searchDropdown.hidden = false;
    searchEl.setAttribute("aria-expanded", "true");
    searchIdx = -1;
  }

  var st = null;
  searchEl.addEventListener("input", function () { clearTimeout(st); st = setTimeout(runSearch, 50); });
  searchEl.addEventListener("focus", function () { if (searchEl.value.trim()) runSearch(); });
  searchEl.addEventListener("keydown", function (e) {
    var items = searchDropdown.querySelectorAll(".search-item");
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault(); searchIdx = (searchIdx + 1) % items.length;
      items.forEach(function (el, i) { el.classList.toggle("active", i === searchIdx); });
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault(); searchIdx = (searchIdx - 1 + items.length) % items.length;
      items.forEach(function (el, i) { el.classList.toggle("active", i === searchIdx); });
    } else if (e.key === "Enter") {
      e.preventDefault();
      var pick = searchIdx >= 0 ? searchOrder[searchIdx] : searchOrder[0];
      if (pick) {
        hideSearch();
        if (currentView === "web") focusWebOn(pick.id, true);
        else openDossier(pick.id);
      }
    } else if (e.key === "Escape") { searchEl.value = ""; hideSearch(); searchEl.blur(); }
  });
  document.addEventListener("click", function (e) { if (!e.target.closest(".search-wrap")) hideSearch(); });

  /* ==================== MODALS, JOURNEY & CONTROLS ==================== */
  function openModal(id) {
    var d = $(id); if (!d) return;
    if (id === "journey-dialog") updateJourneyUI();
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function closeModal(id) { var d = $(id); if (!d) return; if (d.close) d.close(); else d.removeAttribute("open"); }
  document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", function () { closeModal(b.dataset.close); }); });
  document.querySelectorAll(".modal-dialog").forEach(function (d) { d.addEventListener("click", function (e) { if (e.target === d) closeModal(d.id); }); });

  function updateJourneyUI() {
    $("journey-stat").textContent = visited.size + "/" + D.nodes.length;
    var maxTier = 0, doms = new Set();
    visited.forEach(function (id) { var n = nodes.get(id); if (n) { if (n.depth > maxTier) maxTier = n.depth; doms.add(n.zone); } });
    $("jm-explored").textContent = visited.size + " / " + D.nodes.length;
    $("jm-depth").textContent = maxTier ? (TIER_METERS[maxTier].toLocaleString() + "m · T" + maxTier) : "0m";
    $("jm-clusters").textContent = doms.size + " / " + clusters.length;
    $("jm-bar").style.width = Math.round((visited.size / D.nodes.length) * 100) + "%";
    var hb = $("journey-history"); hb.innerHTML = "";
    if (!historyTrail.length) {
      hb.innerHTML = '<p class="ins-rel-empty">Open any topic to start recording your path.</p>';
    } else {
      historyTrail.forEach(function (id) {
        var n = nodes.get(id);
        var btn = document.createElement("button");
        btn.type = "button"; btn.className = "history-chip"; btn.style.setProperty("--zc", zoneInfo(n.zone).color);
        btn.textContent = n.title;
        btn.addEventListener("click", function () { closeModal("journey-dialog"); openDossier(id); });
        hb.appendChild(btn);
      });
    }
  }

  function randomTopic() {
    var pool = D.nodes.filter(function (n) { return !visited.has(n.id); });
    if (!pool.length) pool = D.nodes;
    var pick = pool[Math.floor(Math.random() * pool.length)];
    if (currentView === "web") focusWebOn(pick.id, true);
    else openDossier(pick.id);
  }

  $("btn-random").addEventListener("click", randomTopic);
  $("trails-random").addEventListener("click", randomTopic);
  $("btn-chart").addEventListener("click", function () { openModal("chart-dialog"); });
  $("trails-open-chart").addEventListener("click", function () { openModal("chart-dialog"); });
  $("mnav-chart").addEventListener("click", function () { openModal("chart-dialog"); });
  $("btn-journey").addEventListener("click", function () { openModal("journey-dialog"); });
  $("journey-clear").addEventListener("click", function () { visited.clear(); historyTrail = []; saveJourney(); updateJourneyUI(); renderIceberg(); });

  var contrastOn = store("iceberg.contrast") === "on";
  function setContrast(on) {
    contrastOn = on;
    document.body.classList.toggle("high-contrast", on);
    $("btn-contrast").setAttribute("aria-pressed", on ? "true" : "false");
    store("iceberg.contrast", on ? "on" : "off");
  }
  setContrast(contrastOn);
  $("btn-contrast").addEventListener("click", function () { setContrast(!contrastOn); });

  window.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.key === "/") { e.preventDefault(); searchEl.focus(); searchEl.select(); }
    else if (e.key === "Escape") { closeDossier(); }
  });

  // Smooth-fade video once decoded so LCP renders instantaneously over glacial fallback
  var bgVideo = $("bg-video");
  if (bgVideo) {
    bgVideo.muted = true;
    var showVid = function () { bgVideo.classList.add("ready"); };
    if (bgVideo.readyState >= 2) showVid();
    else {
      bgVideo.addEventListener("loadeddata", showVid, { once: true });
      bgVideo.addEventListener("canplay", showVid, { once: true });
    }
    var pr = bgVideo.play(); if (pr && pr.catch) pr.catch(function () {});
  }

  /* ==================== INIT ==================== */
  buildStarterChips();
  buildDomainPills();
  renderIceberg();
  renderWebDomains();
  renderTrails();
  updateJourneyUI();
  setDepthAtmosphere(1);
  switchView("iceberg");
})();
