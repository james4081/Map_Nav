/* Mobile touch helpers for Topic Network.
   Pinch-to-zoom via synthetic wheel events, and disable mouse tilt on touch devices.
   Loaded after app.js. */
(function () {
  "use strict";
  var viewport = document.getElementById("board");
  if (!viewport) return;

  function dist(t1, t2) {
    var dx = t1.clientX - t2.clientX, dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  }
  function mid(t1, t2) {
    return { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
  }

  var lastDist = 0;
  viewport.addEventListener("touchstart", function (e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      lastDist = dist(e.touches[0], e.touches[1]);
    }
  }, { passive: false });

  viewport.addEventListener("touchmove", function (e) {
    if (e.touches.length === 2 && lastDist > 0) {
      e.preventDefault();
      var d = dist(e.touches[0], e.touches[1]);
      var m = mid(e.touches[0], e.touches[1]);
      var delta = (lastDist - d) * 1.4; // positive = zoom out
      lastDist = d;
      var evt = new WheelEvent("wheel", {
        deltaY: delta,
        clientX: m.x,
        clientY: m.y,
        bubbles: true,
        cancelable: true
      });
      viewport.dispatchEvent(evt);
    }
  }, { passive: false });

  viewport.addEventListener("touchend", function () { lastDist = 0; });
  viewport.addEventListener("touchcancel", function () { lastDist = 0; });

  // Disable the mouse push-in tilt on pure touch devices
  if (window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches) {
    var sway = document.getElementById("btn-sway");
    if (sway && sway.getAttribute("aria-pressed") === "true") {
      sway.click();
    }
  }
})();
