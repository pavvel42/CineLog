import globals from "globals";

// Tylko reguły na błędy, których nie widzi ani esbuild, ani `node --check`: użycie nazwy, której nie ma,
// kończy się wyjątkiem dopiero po kliknięciu. Stylu kodu ESLint tu nie pilnuje.
const reguly = {
  "no-undef": "error",
  "no-const-assign": "error",
  "no-dupe-keys": "error",
  "no-unreachable": "error",
};

export default [
  { ignores: ["static/dist/**", "static/js/vendor/**", "static/js/config.js"] },
  {
    files: ["static/js/**/*.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: { ...globals.browser, google: "readonly", Chart: "readonly" } },
    rules: reguly,
  },
  { files: ["sw.js"], languageOptions: { ecmaVersion: 2024, sourceType: "script", globals: globals.serviceworker }, rules: reguly },
];
