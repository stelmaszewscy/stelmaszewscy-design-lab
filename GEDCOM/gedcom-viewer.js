/* SVG genealogy viewer — no external libraries or CDN. */
(function (global) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, text) {
    var el = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function html(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function dateLabel(e) { return e && e.date ? e.date : ""; }
  function buildView(data, rootId, mode, depth, collapsed) {
    var people = data.individuals, families = data.families, nodes = {}, edges = [], spouseKeys = {};
    function isFamilyCollapsed(familyId, side) { return !!collapsed[familyId + "|" + side]; }
    function add(id, gen) {
      if (!id || !people[id]) return null;
      if (!nodes[id]) nodes[id] = { person: people[id], gen: gen };
      else if (Math.abs(gen) < Math.abs(nodes[id].gen)) nodes[id].gen = gen;
      return nodes[id];
    }
    function edge(a, b, type, familyId) {
      if (!a || !b || a === b || !nodes[a] || !nodes[b]) return;
      var key = [a, b, type, familyId || ""].join("|");
      if (!edges.some(function (e) { return e.key === key; })) edges.push({ a: a, b: b, type: type, familyId: familyId || null, key: key });
    }
    function spouse(a, b, gen, familyId) {
      if (!a || !b || a === b || !people[a] || !people[b]) return;
      add(b, gen);
      var key = [a, b].sort().join("|") + "|" + (familyId || "");
      if (!spouseKeys[key]) { spouseKeys[key] = true; edge(a, b, "spouse", familyId); }
    }
    add(rootId, 0);
    if (mode === "ancestors" || mode === "all") {
      var frontier = [rootId];
      for (var level = 1; level <= depth; level++) {
        var next = [];
        frontier.forEach(function (id) {
          var p = people[id];
          (p ? p.famc : []).forEach(function (fid) {
            if (isFamilyCollapsed(fid, "up")) return;
            var f = families[fid]; if (!f) return;
            [f.husband, f.wife].forEach(function (pid) {
              if (pid && people[pid]) { add(pid, -level); edge(pid, id, "parent", fid); next.push(pid); }
            });
            if (f.husband && f.wife) spouse(f.husband, f.wife, -level, fid);
          });
        });
        frontier = Array.from(new Set(next));
      }
    }
    // Each FAM record owns its own expand/collapse state. This lets a
    // person reveal children from one marriage without opening every union.
    var down = Object.keys(nodes);
    var processedDownFamilies = {};
    for (var d = 1; d <= depth && down.length; d++) {
      var dn = [];
      down.forEach(function (id) {
        var p = people[id], parentGen = nodes[id].gen;
        (p ? p.fams : []).forEach(function (fid) {
          if (isFamilyCollapsed(fid, "down") || processedDownFamilies[fid]) return;
          var f = families[fid]; if (!f) return;
          processedDownFamilies[fid] = true;
          if (f.husband && f.wife) spouse(f.husband, f.wife, parentGen, fid);
          (f.children || []).forEach(function (cid) {
            if (!people[cid]) return;
            add(cid, parentGen + 1);
            if (f.husband) edge(f.husband, cid, "parent", fid);
            if (f.wife) edge(f.wife, cid, "parent", fid);
            if (!f.husband && !f.wife) edge(id, cid, "parent", fid);
            dn.push(cid);
          });
        });
      });
      down = Array.from(new Set(dn));
    }
    // Show the root's parents and siblings as one family group.
    var root = people[rootId];
    if ((mode === "ancestors" || mode === "all") && root) {
      (root.famc || []).forEach(function (fid) {
        if (isFamilyCollapsed(fid, "up")) return;
        var f = families[fid]; if (!f) return;
        [f.husband, f.wife].forEach(function (pid) {
          if (pid && people[pid]) { add(pid, -1); edge(pid, rootId, "parent", fid); }
        });
        f.children.forEach(function (cid) {
          if (cid !== rootId && people[cid]) { add(cid, 0); [f.husband, f.wife].forEach(function (pid) { if (pid && people[pid]) edge(pid, cid, "parent", fid); }); }
        });
      });
    }
    // Include partners of visible people only when their family is in the active direction.
    Object.keys(nodes).slice().forEach(function (id) {
      var p = people[id], gen = nodes[id].gen;
      if (mode === "descendants" || mode === "all") {
        (p.fams || []).forEach(function (fid) {
          var f = families[fid]; if (!f) return;
          spouse(id, f.husband === id ? f.wife : f.husband, gen, fid);
        });
      }
    });
    edges = edges.filter(function (e) { return nodes[e.a] && nodes[e.b]; });
    // Build explicit family units from the GEDCOM FAM records. A family is
    // the relationship hub; children are never connected to one another.
    var familyUnits = [];
    Object.keys(families).forEach(function (fid) {
      var f = families[fid];
      var parents = [f.husband, f.wife].filter(function (id) { return id && nodes[id]; });
      var children = (f.children || []).filter(function (id) { return nodes[id]; });
      if (parents.length && children.length) {
        familyUnits.push({ id: fid, parents: parents, children: children });
      }
    });

    // Lay out each generation from the root outwards. Ordering is based on
    // the center of the connected family in the adjacent generation, rather
    // than alphabetical order. Parents sharing children consequently remain
    // together as a couple, and sibling groups stay beneath their family.
    var generations = {};
    Object.keys(nodes).forEach(function (id) {
      var g = nodes[id].gen;
      (generations[g] || (generations[g] = [])).push(id);
    });
    var levels = Object.keys(generations).map(Number);
    function linkedInLevel(id, targetLevel) {
      var linked = [];
      edges.forEach(function (e) {
        if (e.a === id && nodes[e.b] && nodes[e.b].gen === targetLevel) linked.push(e.b);
        else if (e.b === id && nodes[e.a] && nodes[e.a].gen === targetLevel) linked.push(e.a);
      });
      return Array.from(new Set(linked));
    }
    function familyRole(id, targetLevel) {
      var role = 1;
      familyUnits.forEach(function (unit) {
        if (unit.parents.indexOf(id) < 0) return;
        var hasTargetChild = unit.children.some(function (child) { return nodes[child].gen === targetLevel; });
        if (hasTargetChild) role = Math.min(role, unit.parents[0] === id ? 0 : 1);
      });
      return role;
    }
    function placeLevel(g) {
      var arr = generations[g];
      var innerLevel = g < 0 ? g + 1 : g - 1;
      if (!generations[innerLevel]) innerLevel = 0;
      arr.sort(function (a, b) {
        function score(id) {
          var linked = linkedInLevel(id, innerLevel);
          if (!linked.length) return 0;
          return linked.reduce(function (sum, other) { return sum + nodes[other].x; }, 0) / linked.length;
        }
        var delta = score(a) - score(b);
        if (Math.abs(delta) > 0.01) return delta;
        var roleDelta = familyRole(a, innerLevel) - familyRole(b, innerLevel);
        if (roleDelta) return roleDelta;
        return nodes[a].person.name.localeCompare(nodes[b].person.name, "pl");
      });
      var rootIndex = g === 0 ? arr.indexOf(rootId) : -1;
      arr.forEach(function (id, i) {
        nodes[id].x = (rootIndex >= 0 ? i - rootIndex : i - (arr.length - 1) / 2) * 252;
        nodes[id].y = g * 190;
      });
    }
    if (generations[0]) placeLevel(0);
    var upLevels = levels.filter(function (g) { return g < 0; }).sort(function (a, b) { return b - a; });
    var downLevels = levels.filter(function (g) { return g > 0; }).sort(function (a, b) { return a - b; });
    upLevels.forEach(placeLevel);
    downLevels.forEach(placeLevel);
    return { nodes: nodes, edges: edges, familyUnits: familyUnits };
  }
  function init(opts) {
    var host = typeof opts.container === "string" ? document.querySelector(opts.container) : opts.container;
    if (!host) return;
    host.innerHTML = "";
    var section = html("section", "gedcom-section");
    var header = html("div", "gedcom-heading");
    var title = html("h2", "", "Interaktywne drzewo genealogiczne");
    var subtitle = html("p", "gedcom-subtitle", "Dane z pliku GEDCOM · " + opts.file);
    header.appendChild(title); header.appendChild(subtitle);
    section.appendChild(header);
    var toolbar = html("div", "gedcom-toolbar");
    var modes = html("div", "gedcom-modes");
    var viewport = html("div", "gedcom-viewport");
    viewport.setAttribute("aria-label", "Interaktywne drzewo genealogiczne");
    var svg = svgEl("svg", { class: "gedcom-svg", role: "img", "aria-label": "Drzewo genealogiczne", preserveAspectRatio: "none" });
    var world = svgEl("g", { class: "gedcom-world" }); svg.appendChild(world); viewport.appendChild(svg);
    var detail = html("aside", "gedcom-detail"); detail.setAttribute("aria-live", "polite");
    detail.appendChild(html("p", "gedcom-detail-empty", "Kliknij osobę w drzewie, aby zobaczyć dostępne informacje."));
    var status = html("p", "gedcom-status", "Wczytywanie pliku GEDCOM…");
    var controls = [
      ["−", "Pomniejsz", function () { zoomAt(0.82); }],
      ["+", "Powiększ", function () { zoomAt(1.22); }],
      ["Dopasuj", "Dopasuj drzewo do okna", function () { fit(); }],
      ["Centruj", "Wyśrodkuj osobę centralną", function () { centerRoot(); }],
      ["Pełny ekran", "Przełącz pełny ekran", function () { toggleFullscreen(); }]
    ];
    controls.forEach(function (c) {
      var b = html("button", "gedcom-button", c[0]); b.type = "button"; b.title = c[1]; b.addEventListener("click", c[2]); toolbar.appendChild(b);
    });
    [["ancestors", "Przodkowie"], ["descendants", "Potomkowie"], ["all", "Całe drzewo"]].forEach(function (m, i) {
      var b = html("button", "gedcom-mode" + (i === 0 ? " active" : ""), m[1]); b.type = "button";
      b.addEventListener("click", function () {
        mode = m[0];
        (data.individuals[rootId].famc || []).forEach(function (fid) { collapsed[fid + "|up"] = mode === "descendants"; });
        (data.individuals[rootId].fams || []).forEach(function (fid) { collapsed[fid + "|down"] = mode === "ancestors"; });
        modes.querySelectorAll("button").forEach(function (x) { x.classList.toggle("active", x === b); });
        draw();
      });
      modes.appendChild(b);
    });
    section.appendChild(toolbar); section.appendChild(modes);
    section.appendChild(viewport); section.appendChild(detail); section.appendChild(status);
    host.appendChild(section);
    var data = null, mode = "ancestors", view = null, scale = 1, tx = 0, ty = 0, bounds = null, rootId = opts.root;
    var collapsed = {}, previousPositions = {};
    function transform() { world.setAttribute("transform", "translate(" + tx + " " + ty + ") scale(" + scale + ")"); }
    function zoomAt(factor) { scale = Math.max(.25, Math.min(3, scale * factor)); transform(); }
    function centerRoot() {
      if (!view || !view.nodes[rootId]) return;
      var r = view.nodes[rootId], rect = viewport.getBoundingClientRect();
      tx = rect.width / 2 - r.x * scale; ty = rect.height / 2 - r.y * scale; transform();
    }
    function fit() {
      if (!bounds) return;
      var rect = viewport.getBoundingClientRect(), pad = 50;
      scale = Math.max(.25, Math.min(1.5, Math.min((rect.width - pad) / bounds.w, (rect.height - pad) / bounds.h)));
      tx = rect.width / 2 - (bounds.x + bounds.w / 2) * scale;
      ty = rect.height / 2 - (bounds.y + bounds.h / 2) * scale;
      transform();
    }
    function toggleFullscreen() {
      if (!document.fullscreenElement) {
        if (section.requestFullscreen) section.requestFullscreen().then(fit).catch(function () {});
      } else if (document.exitFullscreen) document.exitFullscreen();
    }
    function showDetails(p) {
      detail.innerHTML = "";
      var privateRecord = opts.hideUndeceased !== false && !p.deceased;
      detail.appendChild(html("h3", "", privateRecord ? "Osoba prywatna" : p.name));
      var lines = [];
      if (p.deceased) {
        if (p.birth && p.birth.date) lines.push(["Urodzenie", p.birth.date + (p.birth.place ? " · " + p.birth.place : "")]);
        if (p.death && p.death.date) lines.push(["Śmierć", p.death.date + (p.death.place ? " · " + p.death.place : "")]);
        if (p.burial && (p.burial.date || p.burial.place)) lines.push(["Pochówek", [p.burial.date, p.burial.place].filter(Boolean).join(" · ")]);
      } else {
        lines.push(["Prywatność", "Szczegóły dat i miejsc ukryte (brak potwierdzonego rekordu zgonu)."]);
      }
      if (p.deceased && p.occupation) lines.push(["Zawód", p.occupation]);
      lines.forEach(function (x) { var row = html("p", "gedcom-detail-row"); row.appendChild(html("b", "", x[0] + ": ")); row.appendChild(document.createTextNode(x[1])); detail.appendChild(row); });
      var mappedId = (opts.people || {})[p.id] || (p.id === rootId ? opts.personId : null);
      var card = (window.OSOBY || []).find(function (x) { return x.id === mappedId || x.gedcomId === p.id; });
      if (card) { var a = html("a", "gedcom-person-link", "Otwórz kartę osoby →"); a.href = "osoba.html?id=" + encodeURIComponent(card.id); detail.appendChild(a); }
    }
    // Independent implementation inspired by Topola's branch expanders and animated layout updates.
    function draw(preserveView) {
      view = buildView(data, rootId, mode, 4, collapsed);
      world.innerHTML = "";
      var ids = Object.keys(view.nodes);
      if (!ids.length) { status.textContent = "Brak osób do wyświetlenia."; return; }
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      ids.forEach(function (id) {
        var n = view.nodes[id];
        minX = Math.min(minX, n.x - 132); maxX = Math.max(maxX, n.x + 132);
        minY = Math.min(minY, n.y - 72); maxY = Math.max(maxY, n.y + 72);
      });
      bounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
      // A family is drawn as a shared bus. Children are not linked to each other.
      var familyGroups = {};
      view.edges.forEach(function (e) {
        if (e.type !== "parent") return;
        var key = e.familyId || ("pair:" + [e.a, e.b].sort().join("|"));
        var group = familyGroups[key] || (familyGroups[key] = { parents: {}, children: {} });
        group.parents[e.a] = true;
        group.children[e.b] = true;
      });
      var drawnCouples = {};
      view.edges.forEach(function (e) {
        if (e.type !== "spouse") return;
        var a = view.nodes[e.a], b = view.nodes[e.b];
        if (!a || !b) return;
        var pairKey = [e.a, e.b].sort().join("|");
        if (drawnCouples[pairKey]) return;
        drawnCouples[pairKey] = true;
        var left = a.x <= b.x ? a : b, right = a.x <= b.x ? b : a;
        var spousePath = svgEl("path", {
          d: "M " + (left.x + 108) + " " + left.y + " L " + (right.x - 108) + " " + right.y,
          class: "gedcom-edge spouse"
        });
        world.appendChild(spousePath);
      });
      Object.keys(familyGroups).forEach(function (familyKey) {
        var group = familyGroups[familyKey];
        var parents = Object.keys(group.parents).map(function (id) { return view.nodes[id]; }).filter(Boolean);
        var children = Object.keys(group.children).map(function (id) { return view.nodes[id]; }).filter(Boolean);
        if (!parents.length || !children.length) return;
        parents.sort(function (a, b) { return a.x - b.x; });
        children.sort(function (a, b) { return a.x - b.x; });
        var parentCenter = parents.reduce(function (sum, p) { return sum + p.x; }, 0) / parents.length;
        var parentBottom = Math.max.apply(null, parents.map(function (p) { return p.y + 44; }));
        var childTop = Math.min.apply(null, children.map(function (p) { return p.y - 44; }));
        var busY = parentBottom + Math.max(26, (childTop - parentBottom) * 0.48);
        var d = "M " + parentCenter + " " + parentBottom + " L " + parentCenter + " " + busY;
        if (children.length > 1) d += " M " + children[0].x + " " + busY + " L " + children[children.length - 1].x + " " + busY;
        children.forEach(function (child) {
          d += " M " + child.x + " " + busY + " L " + child.x + " " + (child.y - 44);
        });
        var familyPath = svgEl("path", { d: d, class: "gedcom-edge family" });
        if (typeof familyPath.animate === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          familyPath.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: 300, easing: "ease-out" });
        }
        world.appendChild(familyPath);
      });
      var nextPositions = {};
      ids.forEach(function (id) {
        var n = view.nodes[id], p = n.person;
        nextPositions[id] = { x: n.x, y: n.y };
        var g = svgEl("g", {
          class: "gedcom-node" + (id === rootId ? " root" : ""),
          transform: "translate(" + n.x + " " + n.y + ")",
          tabindex: "0", role: "button",
          "aria-label": (opts.hideUndeceased !== false && !p.deceased) ? "Osoba prywatna" : p.name
        });
        g.appendChild(svgEl("rect", { x: -108, y: -44, width: 216, height: 88, rx: 9, class: "gedcom-card" }));
        var privateRecord = opts.hideUndeceased !== false && !p.deceased;
        var displayName = privateRecord ? "Osoba prywatna" : p.name;
        g.appendChild(svgEl("text", { x: 0, y: -8, class: "gedcom-name" }, displayName.length > 25 ? displayName.slice(0, 23) + "…" : displayName));
        var meta = p.deceased ? [dateLabel(p.birth), dateLabel(p.death)].filter(Boolean).join(" – ") : "dane prywatne / nieustalone";
        g.appendChild(svgEl("text", { x: 0, y: 17, class: "gedcom-meta" }, meta));
        var place = p.deceased && p.birth && p.birth.place ? p.birth.place : "";
        if (place) g.appendChild(svgEl("text", { x: 0, y: 32, class: "gedcom-place" }, place.length > 27 ? place.slice(0, 25) + "…" : place));
        g.addEventListener("click", function (ev) { ev.stopPropagation(); showDetails(p); });
        g.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); showDetails(p); } });
        function expander(side, x, y, label) {
          var has = side === "up" ? (p.famc || []).length > 0 : (p.fams || []).length > 0;
          if (!has || (side === "up" && mode === "descendants")) return;
          var familyIds = side === "up" ? (p.famc || []) : (p.fams || []);
          familyIds.forEach(function (familyId, familyIndex) {
            var family = data.families[familyId];
            if (!family) return;
            // A descendant-family expander is shown once, on the first
            // available parent card, not duplicated on both spouses.
            if (side === "down" && family.children && family.children.indexOf(rootId) >= 0) return;
            if (side === "down" && family.husband && view.nodes[family.husband] && family.husband !== id) return;
            var key = familyId + "|" + side, folded = !!collapsed[key];
            var offset = (familyIndex - (familyIds.length - 1) / 2) * 28;
            var control = svgEl("g", { class: "gedcom-expander " + (folded ? "collapsed" : "expanded"), transform: "translate(" + (x + offset) + " " + y + ")", role: "button", tabindex: "0", "aria-label": (folded ? "Rozwiń " : "Zwiń ") + (side === "up" ? "rodzinę rodziców" : "dzieci rodziny") });
          control.appendChild(svgEl("circle", { cx: 0, cy: 0, r: 12 }));
          control.appendChild(svgEl("text", { x: 0, y: 4, "text-anchor": "middle" }, folded ? "+" : "−"));
            function toggle(ev) {
              ev.stopPropagation(); collapsed[key] = !collapsed[key]; draw(true);
            }
            control.addEventListener("click", toggle);
            control.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggle(ev); } });
            g.appendChild(control);
          });
        }
        expander("up", 0, -55);
        expander("down", 0, 55);
        var old = previousPositions[id];
        if (typeof g.animate === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          var from = old ? "translate(" + old.x + "px, " + old.y + "px)" : "translate(" + n.x + "px, " + (n.y + 18) + "px)";
          g.style.transformBox = "view-box";
          g.animate([{ transform: from, opacity: old ? 0.75 : 0 }, { transform: "translate(" + n.x + "px, " + n.y + "px)", opacity: 1 }], {
            duration: old ? 420 : 260, easing: "cubic-bezier(.2,.75,.25,1)", fill: "both"
          });
        }
        world.appendChild(g);
      });
      previousPositions = nextPositions;
      status.textContent = ids.length + " osób widocznych · " + Object.keys(data.individuals).length + " osób w pliku · " + Object.keys(data.families).length + " rodzin · kliknij +/−, aby rozwijać gałęzie";
      if (!preserveView) fit();
    }
    var pointers = {}, drag = null, pinch = null;
    function pointerList() { return Object.keys(pointers).map(function (k) { return pointers[k]; }); }
    function distance(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
    viewport.addEventListener("pointerdown", function (e) {
      var onNode = !!(e.target.closest && e.target.closest(".gedcom-node"));
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY, onNode: onNode };
      var pts = pointerList();
      if (pts.length === 1) {
        // A single press on a person remains a click; background presses pan.
        if (!onNode) {
          try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
          drag = { x: e.clientX, y: e.clientY, tx: tx, ty: ty };
        } else {
          drag = null;
        }
      }
      if (pts.length === 2) {
        // Capture both pointers only after a two-finger gesture is established.
        // This also allows pinch gestures that begin on top of person cards.
        Object.keys(pointers).forEach(function (id) {
          try { viewport.setPointerCapture(Number(id)); } catch (_) {}
        });
        var rect = viewport.getBoundingClientRect(), cx = (pts[0].x + pts[1].x) / 2 - rect.left, cy = (pts[0].y + pts[1].y) / 2 - rect.top;
        pinch = { distance: Math.max(1, distance(pts[0], pts[1])), scale: scale, worldX: (cx - tx) / scale, worldY: (cy - ty) / scale };
        drag = null;
      }
    });
    viewport.addEventListener("pointermove", function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY, onNode: pointers[e.pointerId].onNode };
      var pts = pointerList();
      if (pts.length >= 2 && pinch) {
        var rect = viewport.getBoundingClientRect(), cx = (pts[0].x + pts[1].x) / 2 - rect.left, cy = (pts[0].y + pts[1].y) / 2 - rect.top;
        scale = Math.max(.25, Math.min(3, pinch.scale * distance(pts[0], pts[1]) / pinch.distance));
        tx = cx - pinch.worldX * scale; ty = cy - pinch.worldY * scale; transform();
      } else if (pts.length === 1 && drag) {
        tx = drag.tx + e.clientX - drag.x; ty = drag.ty + e.clientY - drag.y; transform();
      }
    });
    function endPointer(e) {
      delete pointers[e.pointerId];
      var pts = pointerList();
      if (pts.length < 2) pinch = null;
      if (pts.length === 1) drag = pts[0].onNode ? null : { x: pts[0].x, y: pts[0].y, tx: tx, ty: ty };
      else drag = null;
    }
    viewport.addEventListener("pointerup", endPointer);
    viewport.addEventListener("pointercancel", endPointer);
    viewport.addEventListener("wheel", function (e) { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.1 : .9); }, { passive: false });
    fetch(opts.file).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (text) {
        data = global.GedcomParser.parse(text);
        if (!data.individuals[rootId]) throw new Error("Nie znaleziono osoby centralnej " + rootId);
        Object.keys(data.families).forEach(function (fid) {
          collapsed[fid + "|up"] = true;
          collapsed[fid + "|down"] = true;
        });
        (data.individuals[rootId].famc || []).forEach(function (fid) { collapsed[fid + "|up"] = false; });
        draw();
      })
      .catch(function (err) { status.className = "gedcom-status error"; status.textContent = "Nie udało się wczytać drzewa: " + err.message; });
    document.addEventListener("fullscreenchange", function () { setTimeout(function () { var r = viewport.getBoundingClientRect(); svg.setAttribute("viewBox", "0 0 " + Math.max(1, r.width) + " " + Math.max(1, r.height)); fit(); }, 120); });
    global.addEventListener("resize", function () { var r = viewport.getBoundingClientRect(); svg.setAttribute("viewBox", "0 0 " + Math.max(1, r.width) + " " + Math.max(1, r.height)); fit(); });
    return { element: section };
  }
  global.GedcomViewer = { init: init };
})(window);
