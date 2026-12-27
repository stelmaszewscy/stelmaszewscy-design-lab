/* Attach the GEDCOM viewer after the ancestor tables on a person page. */
(function () {
  var id = new URLSearchParams(location.search).get("id");
  var cfg = (window.GEDCOM_CONFIG || {})[id];
  if (!cfg || !window.GedcomParser || !window.GedcomViewer) return;
  var app = document.getElementById("app");
  if (!app) return;
  var section = document.createElement("div");
  section.id = "gedcom-viewer";
  var headings = Array.from(app.querySelectorAll("h2"));
  var before = headings.find(function (h) {
    return /^(Powiązane rody i miejsca|Dzieci Jana i Ewy|Źródła)$/.test(h.textContent.trim());
  });
  if (before) {
    // The matching heading may be nested (e.g. inside the children box).
    // insertBefore requires a direct child of app, so climb to that child.
    var anchor = before;
    while (anchor.parentElement && anchor.parentElement !== app) {
      anchor = anchor.parentElement;
    }
    app.insertBefore(section, anchor);
  }
  else {
    var nav = app.querySelector(".nav");
    if (nav) app.insertBefore(section, nav);
    else app.appendChild(section);
  }
  window.GedcomViewer.init({ container: section, file: cfg.file, root: cfg.root });
})();
