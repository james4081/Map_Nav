/* Runs early: stop the heavy video on phones so Safari doesn't crash. */
(function () {
  var isPhone = window.matchMedia("(max-width: 900px), (hover: none) and (pointer: coarse)").matches;
  if (!isPhone) return;
  document.documentElement.classList.add("is-phone");
  var v = document.getElementById("bg-video");
  if (v) {
    try { v.pause(); } catch (e) {}
    v.removeAttribute("autoplay");
    v.removeAttribute("src");
    v.load();
    v.style.display = "none";
  }
})();
