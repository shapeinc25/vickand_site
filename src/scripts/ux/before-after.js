/* Before / After slider: product-type tabs pick a showcase set; drag anywhere on it, use the arrow buttons or the keyboard. One gentle sweep hints at it the first time it is seen. */
(function () {
  "use strict";
  var sec = document.getElementById("ux-cmp"),
    box = document.getElementById("ux-cmp-box"),
    handle = document.getElementById("ux-cmp-handle");
  if (!sec || !box || !handle) return;
  var reduce = window.__reduced;
  var pos = 50,
    dragging = false,
    tween = 0,
    touched = false;
  function set_pos(p) {
    pos = Math.max(0, Math.min(100, p));
    box.style.setProperty("--p", pos.toFixed(2));
    handle.setAttribute("aria-valuenow", Math.round(pos));
  }
  function ease(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
  function go(to, ms) {
    window.vkCancelRaf(tween);
    to = Math.max(0, Math.min(100, to));
    if (reduce) {
      set_pos(to);
      return;
    }
    var from = pos,
      t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / ms);
      set_pos(from + (to - from) * ease(k));
      if (k < 1) tween = window.vkRaf(step);
    })(t0);
  }
  function fromX(x) {
    var r = box.getBoundingClientRect();
    set_pos(((x - r.left) / r.width) * 100);
  }
  box.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    touched = true;
    window.vkCancelRaf(tween);
    dragging = true;
    box.classList.add("is-dragging");
    fromX(e.clientX);
    try {
      box.setPointerCapture(e.pointerId);
    } catch {}
  });
  box.addEventListener("pointermove", function (e) {
    if (dragging) fromX(e.clientX);
  });
  function end() {
    dragging = false;
    box.classList.remove("is-dragging");
  }
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
  var allSlides = Array.prototype.slice.call(box.querySelectorAll(".ux-cmp-slide")),
    allDots = Array.prototype.slice.call(document.querySelectorAll("#ux-cmp-dots button")),
    tabs = Array.prototype.slice.call(document.querySelectorAll("#ux-cmp-tabs [role=tab]")),
    set = (tabs[0] && tabs[0].dataset.set) || null,
    slides = [],
    dots = [],
    cur = 0;
  var anims = [];
  function inSet(el) {
    return !set || el.dataset.set === set;
  }
  function stopAnims() {
    anims.forEach(function (a) {
      a.cancel();
    });
    anims = [];
    allSlides.forEach(function (s) {
      s.classList.remove("is-out");
    });
  }
  function mark() {
    for (var i = 0; i < slides.length; i++) {
      slides[i].classList.toggle("is-on", i === cur);
      slides[i].setAttribute("aria-hidden", i === cur ? "false" : "true");
      dots[i].classList.toggle("is-on", i === cur);
      dots[i].setAttribute("aria-selected", i === cur);
      dots[i].tabIndex = i === cur ? 0 : -1;
    }
  }
  // switch product type: only that product's slides and dots take part, starting from its first slide
  function useSet(id) {
    set = id;
    stopAnims();
    slides = allSlides.filter(inSet);
    dots = allDots.filter(inSet);
    allSlides.forEach(function (s) {
      if (!inSet(s)) {
        s.classList.remove("is-on");
        s.setAttribute("aria-hidden", "true");
      }
    });
    allDots.forEach(function (d) {
      d.hidden = !inSet(d);
      if (d.hidden) d.classList.remove("is-on");
    });
    tabs.forEach(function (t) {
      var on = t.dataset.set === id;
      t.classList.toggle("is-on", on);
      t.setAttribute("aria-selected", on);
      t.tabIndex = on ? 0 : -1;
    });
    cur = 0;
    mark();
    set_(50);
  }
  function set_(p) {
    window.vkCancelRaf(tween);
    set_pos(p);
  }
  function show(n, dir) {
    n = (n + slides.length) % slides.length;
    if (n === cur) {
      touched = true;
      go(50, 400);
      return;
    }
    stopAnims();
    var out = slides[cur],
      inn = slides[n];
    dir = dir || (n > cur ? 1 : -1);
    cur = n;
    mark();
    touched = true;
    go(50, 400);
    if (reduce || !out.animate) return;
    out.classList.add("is-out");
    var o = { duration: 650, easing: "cubic-bezier(.16,1,.3,1)", fill: "both" };
    var a1 = out.animate([{ transform: "translateX(0)" }, { transform: "translateX(" + -dir * 100 + "%)" }], o);
    var a2 = inn.animate([{ transform: "translateX(" + dir * 100 + "%)" }, { transform: "translateX(0)" }], o);
    anims = [a1, a2];
    a1.onfinish = function () {
      out.classList.remove("is-out");
      a1.cancel();
      a2.cancel();
      anims = [];
    };
  }
  document.getElementById("ux-cmp-prev").addEventListener("click", function () {
    show(cur - 1, -1);
  });
  document.getElementById("ux-cmp-next").addEventListener("click", function () {
    show(cur + 1, 1);
  });
  allDots.forEach(function (dot) {
    dot.addEventListener("click", function () {
      show(dots.indexOf(dot));
    });
    dot.addEventListener("keydown", function (event) {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].indexOf(event.key) < 0) return;
      event.preventDefault();
      var index = dots.indexOf(dot);
      var next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? slides.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + slides.length) % slides.length;
      show(next);
      dots[next].focus();
    });
  });
  tabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () {
      touched = true;
      if (tab.dataset.set !== set) useSet(tab.dataset.set);
    });
    tab.addEventListener("keydown", function (event) {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].indexOf(event.key) < 0) return;
      event.preventDefault();
      var next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? tabs.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      touched = true;
      useSet(tabs[next].dataset.set);
      tabs[next].focus();
    });
  });
  useSet(set);
  handle.addEventListener("keydown", function (e) {
    var d =
      e.key === "ArrowLeft" || e.key === "ArrowDown"
        ? -5
        : e.key === "ArrowRight" || e.key === "ArrowUp"
          ? 5
          : e.key === "Home"
            ? -100
            : e.key === "End"
              ? 100
              : 0;
    if (!d) return;
    e.preventDefault();
    touched = true;
    window.vkCancelRaf(tween);
    set_pos(pos + d);
  });
  // hint: a small sweep to both sides the first time half of the section is in view
  if (!reduce && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (es) {
        if (
          !es.some(function (e) {
            return e.isIntersecting;
          })
        )
          return;
        io.disconnect();
        setTimeout(function () {
          if (touched) return;
          go(36, 700);
          setTimeout(function () {
            if (!touched) go(64, 900);
            setTimeout(function () {
              if (!touched) go(50, 700);
            }, 1000);
          }, 800);
        }, 500);
      },
      { threshold: 0.5 },
    );
    io.observe(sec);
  }
})();
