/* Topola 4 chart engine integration for the Stelmaszewscy GEDCOM viewer.
 * Topola is Apache-2.0; the version is pinned to keep the runtime reproducible.
 */
(function () {
  "use strict";

  var params = new URLSearchParams(location.search);
  var personPageId = params.get("id");
  var cfg = (window.GEDCOM_CONFIG || {})[personPageId];
  if (!cfg) return;

  var app = document.getElementById("app");
  if (!app) return;

  var host = document.createElement("div");
  host.id = "gedcom-viewer";
  var headings = Array.from(app.querySelectorAll("h2"));
  var before = headings.find(function (h) {
    return /^(Powiązane rody i miejsca|Dzieci Jana i Ewy|Źródła)$/.test(h.textContent.trim());
  });
  if (before) {
    var anchor = before;
    while (anchor.parentElement && anchor.parentElement !== app) anchor = anchor.parentElement;
    app.insertBefore(host, anchor);
  } else {
    var nav = app.querySelector(".nav");
    if (nav) app.insertBefore(host, nav);
    else app.appendChild(host);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function svgEl(tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  }

  var section = el("section", "gedcom-section gedcom-topola");
  var header = el("div", "gedcom-heading");
  header.appendChild(el("h2", "", "Interaktywne drzewo genealogiczne"));
  header.appendChild(el("p", "gedcom-subtitle", "Silnik układu Topola · dane z pliku GEDCOM"));
  section.appendChild(header);

  var toolbar = el("div", "gedcom-toolbar");
  var modes = el("div", "gedcom-modes");
  var viewport = el("div", "gedcom-viewport");
  viewport.setAttribute("aria-label", "Interaktywne drzewo genealogiczne");
  var svg = svgEl("svg", { class: "gedcom-svg", role: "img", "aria-label": "Drzewo genealogiczne", preserveAspectRatio: "none" });
  var world = svgEl("g", { class: "gedcom-world" });
  var chartTarget = svgEl("g", { class: "gedcom-topola-chart" });
  world.appendChild(chartTarget);
  svg.appendChild(world);
  viewport.appendChild(svg);

  var detail = el("aside", "gedcom-detail");
  detail.setAttribute("aria-live", "polite");
  detail.appendChild(el("p", "gedcom-detail-empty", "Kliknij osobę w drzewie, aby zobaczyć dostępne informacje."));
  var status = el("p", "gedcom-status", "Uruchamianie silnika Topola…");
  section.appendChild(toolbar);
  section.appendChild(modes);
  section.appendChild(viewport);
  section.appendChild(detail);
  section.appendChild(status);
  host.appendChild(section);

  var zoom = 1, tx = 0, ty = 0, layout = null, chart = null;
  var collapsed = new Set();
  var currentMode = "ancestors";
  var model = null, graph = null, peopleById = {}, familiesById = {};
  var pointerPoints = {}, drag = null, pinch = null;
  var rootId = String(cfg.root || "").replace(/^@|@$/g, "");
  var modeSpecs = {
    ancestors: { chart: "relatives", maxAncestorGenerations: 4, maxDescendantGenerations: 4 },
    descendants: { chart: "hourglass", maxAncestorGenerations: 0, maxDescendantGenerations: 4 },
    all: { chart: "relatives", maxAncestorGenerations: 4, maxDescendantGenerations: 4 }
  };

  function setTransform() {
    world.setAttribute("transform", "translate(" + tx + " " + ty + ") scale(" + zoom + ")");
  }
  function fit() {
    if (!layout || !layout.size) return;
    var rect = viewport.getBoundingClientRect();
    var w = Math.max(1, layout.size[0]), h = Math.max(1, layout.size[1]);
    zoom = Math.max(.12, Math.min(1.6, Math.min((rect.width - 44) / w, (rect.height - 44) / h)));
    tx = (rect.width - w * zoom) / 2;
    ty = (rect.height - h * zoom) / 2;
    setTransform();
  }
  function centerRoot() {
    if (!layout) return;
    var rootNode = layout.nodes.find(function (n) { return n.indiId === rootId; });
    if (!rootNode) return fit();
    var rect = viewport.getBoundingClientRect();
    var origin = layout.origin || [0, 0];
    tx = rect.width / 2 - (rootNode.x + origin[0]) * zoom;
    ty = rect.height / 2 - (rootNode.y + origin[1]) * zoom;
    setTransform();
  }
  function zoomAt(factor, clientX, clientY) {
    var rect = viewport.getBoundingClientRect();
    var px = clientX === undefined ? rect.width / 2 : clientX - rect.left;
    var py = clientY === undefined ? rect.height / 2 : clientY - rect.top;
    var worldX = (px - tx) / zoom, worldY = (py - ty) / zoom;
    zoom = Math.max(.12, Math.min(3, zoom * factor));
    tx = px - worldX * zoom;
    ty = py - worldY * zoom;
    setTransform();
  }

  [
    ["−", "Pomniejsz", function () { zoomAt(.82); }],
    ["+", "Powiększ", function () { zoomAt(1.22); }],
    ["Dopasuj", "Dopasuj drzewo do okna", fit],
    ["Centruj", "Wyśrodkuj osobę centralną", centerRoot]
  ].forEach(function (item) {
    var button = el("button", "gedcom-button", item[0]);
    button.type = "button";
    button.title = item[1];
    button.addEventListener("click", item[2]);
    toolbar.appendChild(button);
  });

  var modeButtons = {};
  [["ancestors", "Przodkowie"], ["descendants", "Potomkowie"], ["all", "Całe drzewo"]].forEach(function (item) {
    var button = el("button", "gedcom-mode" + (item[0] === currentMode ? " active" : ""), item[1]);
    button.type = "button";
    button.addEventListener("click", function () { if (chart) setMode(item[0]); });
    modeButtons[item[0]] = button;
    modes.appendChild(button);
  });

  function dateText(eventRecord) {
    if (!eventRecord) return "";
    var d = eventRecord.date || {};
    if (d.text) return d.text;
    var months = ["", "sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
    var parts = [];
    if (d.day) parts.push(d.day);
    if (d.month && months[d.month]) parts.push(months[d.month]);
    if (d.year) parts.push(d.year);
    if (parts.length) return parts.join(" ");
    if (eventRecord.dateRange) {
      var range = eventRecord.dateRange;
      return [range.from && (range.from.text || range.from.year), range.to && (range.to.text || range.to.year)].filter(Boolean).join(" – ");
    }
    return "";
  }
  function isDeceased(person) {
    return !!(person && (person.death || (person.events || []).some(function (e) { return /^(BURI|CREM)$/i.test(e.type || ""); })));
  }
  function personName(person) {
    return [person && person.firstName, person && person.lastName].filter(Boolean).join(" ").trim() || "Osoba bez imienia";
  }
  function showPerson(id) {
    var p = peopleById[id];
    if (!p) return;
    detail.innerHTML = "";
    var deceased = isDeceased(p);
    detail.appendChild(el("h3", "", deceased ? personName(p) : "Osoba prywatna"));
    if (!deceased) {
      detail.appendChild(el("p", "gedcom-detail-row", "Szczegóły dat i miejsc są ukryte — brak potwierdzonego rekordu zgonu."));
    } else {
      [["Urodzenie", p.birth], ["Śmierć", p.death]].forEach(function (pair) {
        var date = dateText(pair[1]);
        var place = pair[1] && pair[1].place;
        if (date || place) detail.appendChild(el("p", "gedcom-detail-row", pair[0] + ": " + [date, place].filter(Boolean).join(" · ")));
      });
      (p.events || []).filter(function (e) { return /^(BURI|CREM)$/i.test(e.type || ""); }).forEach(function (e) {
        detail.appendChild(el("p", "gedcom-detail-row", "Pochówek: " + [dateText(e), e.place].filter(Boolean).join(" · ")));
      });
    }
    var personLinks = cfg.people || {};
    var mappedId = personLinks["@" + id + "@"] || personLinks[id] || (id === rootId ? cfg.personId : null);
    var card = (window.OSOBY || []).find(function (x) { return x.id === mappedId || x.gedcomId === id || x.gedcomId === "@" + id + "@"; });
    if (card) {
      var link = el("a", "gedcom-person-link", "Otwórz kartę osoby →");
      link.href = "osoba.html?id=" + encodeURIComponent(card.id);
      detail.appendChild(link);
    }
  }

  function updateStatus() {
    if (!layout) return;
    var visible = new Set();
    layout.nodes.forEach(function (n) {
      if (n.indiId) visible.add(n.indiId);
      if (n.spouseId) visible.add(n.spouseId);
    });
    var warnings = (layout.problems || []).some(function (p) { return p.code === "NODE_LIMIT_REACHED"; });
    status.textContent = visible.size + " osób widocznych · " + model.indis.length + " osób w pliku · " + model.fams.length + " rodzin" + (warnings ? " · osiągnięto limit widoku" : "") + " · rozwijaj i zwijaj gałęzie przyciskami +/−";
  }

  function initialCollapsed(resultLayout, mode) {
    var next = new Set();
    resultLayout.nodes.forEach(function (node) {
      var rootNode = node.indiId === rootId;
      Object.keys(node.expanders || {}).forEach(function (slot) {
        var keepOpen = rootNode && (
          (slot === "indiParents" && mode !== "descendants") ||
          (slot === "children" && mode !== "ancestors")
        );
        if (!keepOpen) next.add(Topola.expanderKey(node.id, slot));
      });
    });
    return next;
  }

  function applyMode(mode, animate) {
    currentMode = mode;
    Object.keys(modeButtons).forEach(function (key) { modeButtons[key].classList.toggle("active", key === mode); });
    var spec = modeSpecs[mode];
    var resetState = { startIndi: rootId, baseGeneration: 0, collapsed: new Set() };
    var result = chart.patchConfig({
      chart: spec.chart,
      maxAncestorGenerations: spec.maxAncestorGenerations,
      maxDescendantGenerations: spec.maxDescendantGenerations
    }, resetState, { animate: false });
    if (!result) result = chart.update(resetState, { animate: false });
    var firstLayout = result.layout;
    collapsed = initialCollapsed(firstLayout, mode);
    var next = chart.update({ startIndi: rootId, baseGeneration: 0, collapsed: collapsed }, { animate: !!animate });
    layout = next.layout;
    updateStatus();
    next.finished.then(function () { if (mode === currentMode) fit(); }).catch(function () {});
  }
  function setMode(mode) {
    if (!modeSpecs[mode] || mode === currentMode) return;
    section.classList.add("gedcom-is-loading");
    applyMode(mode, true);
    var activeMode = mode;
    Promise.resolve().then(function () {
      requestAnimationFrame(function () {
        if (activeMode === currentMode) section.classList.remove("gedcom-is-loading");
      });
    });
  }

  function showFamily(id) {
    var family = familiesById[id];
    if (!family) return;
    detail.innerHTML = "";
    detail.appendChild(el("h3", "", "Rodzina " + id));
    if (family.marriage) {
      var marriage = dateText(family.marriage);
      if (marriage || family.marriage.place) detail.appendChild(el("p", "gedcom-detail-row", "Małżeństwo: " + [marriage, family.marriage.place].filter(Boolean).join(" · ")));
    }
  }

  function setupInteractions() {
    var pointers = {};
    function points() { return Object.keys(pointers).map(function (id) { return pointers[id]; }); }
    function distance(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
    viewport.addEventListener("pointerdown", function (event) {
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      var interactive = event.target.closest && event.target.closest(".person-region,.family-region,.expander");
      var list = points();
      if (list.length === 1 && !interactive) {
        try { viewport.setPointerCapture(event.pointerId); } catch (_) {}
        drag = { x: event.clientX, y: event.clientY, tx: tx, ty: ty };
      }
      if (list.length === 2) {
        Object.keys(pointers).forEach(function (id) { try { viewport.setPointerCapture(Number(id)); } catch (_) {} });
        var rect = viewport.getBoundingClientRect();
        var cx = (list[0].x + list[1].x) / 2 - rect.left;
        var cy = (list[0].y + list[1].y) / 2 - rect.top;
        pinch = { distance: Math.max(1, distance(list[0], list[1])), zoom: zoom, worldX: (cx - tx) / zoom, worldY: (cy - ty) / zoom };
        drag = null;
      }
    });
    viewport.addEventListener("pointermove", function (event) {
      if (!pointers[event.pointerId]) return;
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      var list = points();
      if (list.length >= 2 && pinch) {
        var rect = viewport.getBoundingClientRect();
        var cx = (list[0].x + list[1].x) / 2 - rect.left;
        var cy = (list[0].y + list[1].y) / 2 - rect.top;
        zoom = Math.max(.12, Math.min(3, pinch.zoom * distance(list[0], list[1]) / pinch.distance));
        tx = cx - pinch.worldX * zoom;
        ty = cy - pinch.worldY * zoom;
        setTransform();
      } else if (list.length === 1 && drag) {
        tx = drag.tx + event.clientX - drag.x;
        ty = drag.ty + event.clientY - drag.y;
        setTransform();
      }
    });
    function endPointer(event) {
      delete pointers[event.pointerId];
      var list = points();
      if (list.length < 2) pinch = null;
      if (list.length === 1) drag = { x: list[0].x, y: list[0].y, tx: tx, ty: ty };
      else drag = null;
    }
    viewport.addEventListener("pointerup", endPointer);
    viewport.addEventListener("pointercancel", endPointer);
    viewport.addEventListener("wheel", function (event) {
      event.preventDefault();
      zoomAt(event.deltaY < 0 ? 1.1 : .9, event.clientX, event.clientY);
    }, { passive: false });
  }
  setupInteractions();

  function fail(error) {
    status.classList.add("error");
    status.textContent = "Nie udało się uruchomić drzewa Topola: " + (error && error.message ? error.message : String(error));
    console.error("GEDCOM Topola viewer:", error);
  }

  import("https://cdn.jsdelivr.net/npm/topola@4.4.0/+esm").then(function (lib) {
    window.Topola = lib;
    return fetch(cfg.file).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status + " podczas pobierania GEDCOM");
      return response.text();
    }).then(function (gedcomText) {
      var rawModel = lib.gedcomToModel(gedcomText);
      model = rawModel;
      model.indis.forEach(function (p) { peopleById[p.id] = p; });
      model.fams.forEach(function (f) { familiesById[f.id] = f; });

      var safeModel = {
        indis: rawModel.indis.map(function (p) {
          if (isDeceased(p)) return Object.assign({}, p);
          return Object.assign({}, p, {
            firstName: "Osoba prywatna",
            lastName: "",
            maidenName: "",
            birth: undefined,
            death: undefined,
            occupations: [],
            titles: [],
            events: [],
            notes: []
          });
        }),
        fams: rawModel.fams.map(function (f) { return Object.assign({}, f); })
      };
      graph = lib.createModelGraph(safeModel);

      var plugin = lib.createSimpleNodePlugin({ model: graph, namespace: "stelma-box", unnamedLabel: "Osoba prywatna" });
      chart = lib.createChart({
        svg: chartTarget,
        config: {
          graph: graph,
          chart: "relatives",
          direction: "down",
          maxAncestorGenerations: 4,
          maxDescendantGenerations: 0,
          maxNodes: 2500,
          expanders: true,
          animate: true,
          updateSvgSize: false,
          keyboard: true,
          nodePlugin: plugin,
          theme: {
            fontFamily: "Georgia, serif",
            siblingSpacing: 34,
            generationSpacing: 64,
            margin: 30,
            linkColor: "#80633a",
            linkStrokeWidth: 2,
            additionalMarriageDash: "none",
            expanderFill: "#8b1e1e",
            expanderStroke: "#e9dcc0",
            expanderStrokeWidth: 2,
            colorTarget: "background",
            boxFill: "#dccba5",
            boxStroke: "#6b4f2a",
            boxStrokeWidth: 1.5,
            underlayFill: "#e9dcc0",
            textColor: "#2b1d12",
            cornerRadius: 8,
            minWidth: 172,
            minHeight: 54,
            padding: { top: 7, right: 9, bottom: 7, left: 9 },
            symbolColumnWidth: 0,
            badgeGap: 8,
            imageWidth: 0,
            imageMinHeight: 0,
            roles: {
              name: { fontSize: 14, fontWeight: "bold", lineHeight: 18, align: "center" },
              details: { fontSize: 11, lineHeight: 14, align: "center" }
            }
          },
          overrideCss: [
            "{scope} .stelma-box .background { fill: #dccba5; }",
            "{scope} .stelma-box .frame { fill: none; stroke: #6b4f2a; stroke-width: 1.6px; }",
            "{scope} .stelma-box text { fill: #2b1d12; }",
            "{scope} .person-region.is-root .stelma-box .background { fill: #2b1d12; }",
            "{scope} .person-region.is-root .stelma-box text { fill: #e9dcc0; }",
            "{scope} .person-region.is-root .stelma-box .frame { stroke: #8b1e1e; stroke-width: 2.5px; }",
            "{scope} .link { stroke: #80633a; }",
            "{scope} .expander { cursor: pointer; }"
          ].join("\n"),
          expanderLabel: function (info) {
            var subject = info.slot === "children" ? "potomków" : "przodków";
            return (info.state === "plus" ? "Rozwiń " : "Zwiń ") + subject;
          },
          personLabel: function (info) {
            var p = peopleById[info.personId];
            return p && isDeceased(p) ? personName(p) : "Osoba prywatna";
          },
          onPersonClick: function (info) { showPerson(info.id); },
          onFamilyClick: function (info) { showFamily(info.id); },
          onExpanderClick: function (info) {
            var key = lib.expanderKey(info.nodeId, info.slot);
            if (collapsed.has(key)) collapsed.delete(key);
            else collapsed.add(key);
            var result = chart.update({ startIndi: rootId, baseGeneration: 0, collapsed: collapsed });
            layout = result.layout;
            updateStatus();
          }
        }
      });

      svg.style.visibility = "hidden";
      var first = chart.update({ startIndi: rootId, baseGeneration: 0, collapsed: new Set() }, { animate: false });
      layout = first.layout;
      collapsed = initialCollapsed(layout, currentMode);
      var initial = chart.update({ startIndi: rootId, baseGeneration: 0, collapsed: collapsed }, { animate: false });
      layout = initial.layout;
      updateStatus();
      var rect = viewport.getBoundingClientRect();
      svg.setAttribute("viewBox", "0 0 " + Math.max(1, rect.width) + " " + Math.max(1, rect.height));
      fit();
      section.classList.remove("gedcom-is-loading");
      Object.keys(modeButtons).forEach(function (key) { modeButtons[key].disabled = false; });
    });
  }).catch(fail);

  window.addEventListener("resize", function () {
    var rect = viewport.getBoundingClientRect();
    svg.setAttribute("viewBox", "0 0 " + Math.max(1, rect.width) + " " + Math.max(1, rect.height));
    fit();
  });
})();
