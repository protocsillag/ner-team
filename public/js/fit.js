// Szöveg automatikus kicsinyítése, hogy beférjen a dobozába (hosszú magyar szavakhoz).
(function () {
  'use strict';
  function fits(el) { return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1; }
  /** el: elem fix méretű dobozzal; max/min px betűméret. */
  function fitText(el, max, min) {
    if (!el || !el.isConnected) return;
    let size = max;
    el.style.fontSize = size + 'px';
    if (!el.clientHeight) return;
    while (size > min && !fits(el)) { size -= 1; el.style.fontSize = size + 'px'; }
  }
  /** Egy lista minden elemének közös betűmérete úgy, hogy egyik se lógjon ki (szót nem tördelünk). */
  function fitList(list, max, min) {
    if (!list || !list.isConnected) return;
    const items = Array.from(list.children);
    let size = max;
    list.style.fontSize = size + 'px';
    if (!list.clientHeight) return;
    const ok = () => items.every((li) => { const t = li.lastElementChild || li; return li.scrollHeight <= li.clientHeight + 1 && t.scrollWidth <= t.clientWidth + 1 && li.scrollWidth <= li.clientWidth + 1; });
    while (size > min && !ok()) { size -= 0.5; list.style.fontSize = size + 'px'; }
  }
  window.NerFit = { fitText, fitList };
})();
