/* Design Lab: presentation-only Sosa pairs for osoba.html.
   Uses the cards rendered from o.tablica; never edits genealogical records. */
(function () {
  'use strict';
  function init() {
    document.querySelectorAll('.anc-grid').forEach(function (grid) {
      if (grid.dataset.sosaPairs === '1') return;
      var cards = Array.from(grid.querySelectorAll(':scope > .anc-card'));
      if (!cards.length) return;
      var byNumber = new Map();
      cards.forEach(function (card) {
        var badge = card.querySelector('.anc-sosa');
        var number = badge && Number(badge.textContent.replace(/[^0-9]/g, ''));
        if (Number.isSafeInteger(number) && number >= 16 && !byNumber.has(number)) {
          byNumber.set(number, card);
        }
      });
      if (byNumber.size !== cards.length) return; // no risk of losing or misplacing a record
      var parents = Array.from(new Set(Array.from(byNumber.keys()).map(function (n) { return Math.floor(n / 2); }))).sort(function (a, b) { return a - b; });
      var result = document.createDocumentFragment();
      parents.forEach(function (parent) {
        var pair = document.createElement('section');
        pair.className = 'sosa-pair';
        pair.setAttribute('aria-label', 'Rodzice osoby o numerze Sosa ' + parent);
        var title = document.createElement('div');
        title.className = 'sosa-pair-title';
        title.textContent = 'Rodzice osoby #' + parent;
        var members = document.createElement('div');
        members.className = 'sosa-pair-members';
        [parent * 2, parent * 2 + 1].forEach(function (number, index) {
          var card = byNumber.get(number);
          if (!card) {
            card = document.createElement('div');
            card.className = 'anc-card sosa-missing';
            var label = document.createElement('span');
            label.className = 'anc-sosa';
            label.textContent = '#' + number;
            var name = document.createElement('span');
            name.className = 'anc-name';
            name.textContent = 'Brak rekordu w bazie';
            card.appendChild(label);
            card.appendChild(name);
          }
          card.classList.add(index === 0 ? 'sosa-father' : 'sosa-mother');
          members.appendChild(card);
        });
        pair.appendChild(title);
        pair.appendChild(members);
        result.appendChild(pair);
      });
      grid.replaceChildren(result);
      grid.dataset.sosaPairs = '1';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
