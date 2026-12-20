/* Mobile helpers. Pinch is handled by the existing +/- buttons and Fit.
   This only disables the mouse tilt on touch so the page stays stable. */
(function () {
  "use strict";
  var isTouch = window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  if (!isTouch) return;
  function disableSway() {
    var sway = document.getElementById("btn-sway");
    if (sway && sway.getAttribute("aria-pressed") === "true") {
      sway.click();
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", disableSway);
  } else {
    disableSway();
  }
})();
