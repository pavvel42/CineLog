// Motyw i paleta przed pierwszym renderem (bez błysku). Paletę zapisuje moduł ui.js.
(function () {
  var root = document.documentElement;
  var mode = "dark";
  try {
    mode = localStorage.getItem("cinelog_theme_mode") || "dark";
    if (mode === "system") {
      mode = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    root.setAttribute("data-rail", localStorage.getItem("cinelog_rail") || "expanded");
    var seed = (localStorage.getItem("cinelog_color_seed") || "#9333ea").toLowerCase();
    var cache = JSON.parse(localStorage.getItem("cinelog_palette") || "null");
    if (cache && cache.seed === seed && cache[mode]) {
      Object.keys(cache[mode]).forEach(function (role) {
        root.style.setProperty("--md-sys-color-" + role, cache[mode][role]);
      });
    }
  } catch (e) {
    console.warn("Motyw startowy: używam domyślnej palety", e);
  }
  root.setAttribute("data-theme", mode);
})();
