// Small scroll offsets near the top can come from browser restoration or touch jitter.
(function () {
  var docEl = document.documentElement;
  function update() {
    docEl.classList.toggle("is-scrolled", (window.scrollY || window.pageYOffset) > 24);
  }
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("hashchange", update);
  window.addEventListener("pageshow", update);
  update();
})();
