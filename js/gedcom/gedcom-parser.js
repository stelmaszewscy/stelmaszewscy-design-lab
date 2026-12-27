/* GEDCOM 5.5.1 parser — prototype for Stelmaszewscy Design Lab. */
(function (global) {
  "use strict";
  function parse(text) {
    var roots = [], stack = [];
    String(text || "").replace(/^\\uFEFF/, "").split(/\\r?\\n/).forEach(function (line, index) {
      if (!line.trim()) return;
      var m = line.match(/^(\\d+)\\s+(?:(@[^@]+@)\\s+)?([A-Za-z0-9_]+)(?:\\s(.*))?$/);
      if (!m) return;
      var level = Number(m[1]), node = { level: level, id: m[2] || null, tag: m[3].toUpperCase(), value: m[4] || "", children: [], line: index + 1 };
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      if (stack.length) stack[stack.length - 1].children.push(node);
      else roots.push(node);
      stack.push(node);
    });
    function child(n, tag) { return (n.children || []).find(function (x) { return x.tag === tag; }) || null; }
    function children(n, tag) { return (n.children || []).filter(function (x) { return x.tag === tag; }); }
    function textValue(n) {
      if (!n) return "";
      var out = n.value || "";
      (n.children || []).forEach(function (c) {
        if (c.tag === "CONT") out += "\\n" + textValue(c);
        else if (c.tag === "CONC") out += textValue(c);
      });
      return out.trim();
    }
    function field(n, tag) { return textValue(child(n, tag)); }
    function event(n, tag) {
      var e = child(n, tag);
      return e ? { date: field(e, "DATE"), place: field(e, "PLAC"), note: field(e, "NOTE") } : null;
    }
    function cleanName(raw) {
      var surname = "", given = raw || "";
      var sm = given.match(/\\/(.*?)\\/);
      if (sm) { surname = sm[1].trim(); given = given.replace(sm[0], " ").replace(/\\s+/g, " ").trim(); }
      return { given: given, surname: surname, display: (given + " " + surname).trim() || "Osoba bez imienia" };
    }
    var individuals = {}, families = {};
    roots.forEach(function (r) {
      if (r.tag === "INDI" && r.id) {
        var nm = cleanName(field(r, "NAME")), birth = event(r, "BIRT"), death = event(r, "DEAT"), burial = event(r, "BURI");
        individuals[r.id] = {
          id: r.id, name: nm.display, given: nm.given, surname: nm.surname,
          sex: field(r, "SEX"), birth: birth, death: death, burial: burial,
          occupation: field(r, "OCCU"), notes: field(r, "NOTE"),
          famc: children(r, "FAMC").map(function (x) { return x.value; }),
          fams: children(r, "FAMS").map(function (x) { return x.value; }),
          deceased: !!(death || burial), raw: r
        };
      } else if (r.tag === "FAM" && r.id) {
        var marr = event(r, "MARR");
        families[r.id] = {
          id: r.id, husband: field(r, "HUSB"), wife: field(r, "WIFE"),
          children: children(r, "CHIL").map(function (x) { return x.value; }),
          marriage: marr, note: field(r, "NOTE"), raw: r
        };
      }
    });
    return { individuals: individuals, families: families, records: roots.length };
  }
  global.GedcomParser = { parse: parse };
})(window);
