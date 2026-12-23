// ==========================================================================
// CineLog - Google Drive Cloud Sync, Local Backup & AI Configuration Module
// ==========================================================================

import { state, saveLocalDatabase, markUserDatabaseCustom, syncWindowAliases, escapeHtml, zapiszKopieBazy, pobierzKopieBazy, przywrocKopieBazy, trybBazyWPamieci, pobierzUsuniete, zapiszUsuniete, odwolajUsunieciaDla, pobierzStanBazowy, ileFilmow, ileSeriali } from './state.js';
import { showToastNotification, showM3ConfirmDialog } from './ui.js';
import { updateStats } from './stats.js';
import { renderMovies } from './movies.js';
import { renderShows } from './shows.js';
import { getAiConfig, saveAiConfig, testAiConnection, AI_PRESETS } from './ai.js';
import { handleImportFile } from './importer.js';

export function updateDriveModalUI() {
  const boxDisconnected = document.getElementById("m3-drive-disconnected-box");
  const boxConnected = document.getElementById("m3-drive-connected-box");
  const inputClientId = document.getElementById("m3-gdrive-client-id");

  if (!boxDisconnected || !boxConnected) return;

  if (window.googleDriveSync && window.googleDriveSync.isAuthorized()) {
    boxDisconnected.style.display = "none";
    boxConnected.style.display = "flex";
  } else {
    boxDisconnected.style.display = "flex";
    boxConnected.style.display = "none";
    if (inputClientId) inputClientId.value = localStorage.getItem("gdrive_client_id") || (window.CINELOG_CONFIG && window.CINELOG_CONFIG.GOOGLE_CLIENT_ID) || "";
  }
}

function updateAiSettingsUI() {
  const cfg = getAiConfig();
  const provider = cfg.provider || "openai";
  const apiKeyInput = document.getElementById("m3-ai-api-key");
  const modelInput = document.getElementById("m3-ai-model");
  const baseUrlInput = document.getElementById("m3-ai-base-url");
  const statusBox = document.getElementById("m3-ai-test-status");

  if (apiKeyInput) apiKeyInput.value = cfg.apiKey || "";
  if (modelInput) modelInput.value = cfg.model || (AI_PRESETS[provider] ? AI_PRESETS[provider].defaultModel : "gpt-4o-mini");
  if (baseUrlInput) baseUrlInput.value = cfg.baseUrl || (AI_PRESETS[provider] ? AI_PRESETS[provider].baseUrl : "https://api.openai.com/v1");
  if (statusBox) statusBox.style.display = "none";

  // Highlight provider chip
  const providerChips = document.querySelectorAll("#m3-ai-provider-chips [data-provider]");
  providerChips.forEach(chip => {
    if (chip.getAttribute("data-provider") === provider) {
      chip.classList.add("active");
    } else {
      chip.classList.remove("active");
    }
  });

  // Adjust placeholder & hint
  const preset = AI_PRESETS[provider] || AI_PRESETS.openai;
  if (apiKeyInput) apiKeyInput.placeholder = preset.placeholder;
}

function updateApiKeysUI() {
  const tmdbInput = document.getElementById("m3-key-tmdb-input");
  const omdbInput = document.getElementById("m3-key-omdb-input");
  const statusBox = document.getElementById("m3-keys-test-status");

  if (tmdbInput) tmdbInput.value = localStorage.getItem("cinelog_tmdb_key") || "";
  if (omdbInput) omdbInput.value = localStorage.getItem("cinelog_omdb_key") || localStorage.getItem("cinelog_imdb_key") || "";
  if (statusBox) statusBox.style.display = "none";
}

export function openCloudSyncModal(initialTab = "drive") {
  updateDriveModalUI();
  updateApiKeysUI();
  updateAiSettingsUI();

  // 3-way Tab switching
  const tabDrive = document.getElementById("m3-tab-cloud-drive");
  const tabKeys = document.getElementById("m3-tab-cloud-keys");
  const tabAi = document.getElementById("m3-tab-cloud-ai");
  const panelDrive = document.getElementById("m3-panel-cloud-drive");
  const panelKeys = document.getElementById("m3-panel-cloud-keys");
  const panelAi = document.getElementById("m3-panel-cloud-ai");

  const tabs = [
    { name: "drive", tab: tabDrive, panel: panelDrive },
    { name: "keys", tab: tabKeys, panel: panelKeys },
    { name: "ai", tab: tabAi, panel: panelAi }
  ];

  tabs.forEach(t => {
    if (!t.tab || !t.panel) return;
    if (t.name === initialTab) {
      t.tab.classList.add("active");
      t.panel.style.display = "flex";
    } else {
      t.tab.classList.remove("active");
      t.panel.style.display = "none";
    }
  });

  const sheet = document.getElementById("m3-sheet-cloud-sync");
  if (sheet) sheet.classList.add("active");
}

export function initCloudSyncHandlers() {
  initCloudModalShell();
  initApiKeysSection();
  initAiSettingsSection();
  initDriveSection();
}

function initCloudModalShell() {
  // Otwieranie/zamykanie modala i przełącznik zakładek (Drive / Klucze / AI).

const sheetCloudSync = document.getElementById("m3-sheet-cloud-sync");
const btnOpenCloudSync = document.getElementById("m3-btn-open-cloud-sync");
const btnMobileCloudSync = document.getElementById("m3-mobile-cloud-sync");
const btnCloseCloudSync = document.getElementById("m3-cloud-sync-close");
const btnRecAiSettings = document.getElementById("m3-rec-btn-open-ai-settings");

const otworzChmure = () => {
  openCloudSyncModal("drive");
  window.googleDriveSync?.wznowPolaczenie?.();
};
if (btnOpenCloudSync) btnOpenCloudSync.addEventListener("click", otworzChmure);
if (btnMobileCloudSync) btnMobileCloudSync.addEventListener("click", otworzChmure);
if (btnRecAiSettings) btnRecAiSettings.addEventListener("click", () => openCloudSyncModal("ai"));

if (btnCloseCloudSync && sheetCloudSync) {
  btnCloseCloudSync.addEventListener("click", () => {
    sheetCloudSync.classList.remove("active");
  });
}

// Segmented Tabs Switcher (3 Tabs)
const tabDrive = document.getElementById("m3-tab-cloud-drive");
const tabKeys = document.getElementById("m3-tab-cloud-keys");
const tabAi = document.getElementById("m3-tab-cloud-ai");
const panelDrive = document.getElementById("m3-panel-cloud-drive");
const panelKeys = document.getElementById("m3-panel-cloud-keys");
const panelAi = document.getElementById("m3-panel-cloud-ai");

const switchTab = (targetName) => {
  const tabs = [
    { name: "drive", tab: tabDrive, panel: panelDrive },
    { name: "keys", tab: tabKeys, panel: panelKeys },
    { name: "ai", tab: tabAi, panel: panelAi }
  ];
  tabs.forEach(t => {
    if (!t.tab || !t.panel) return;
    if (t.name === targetName) {
      t.tab.classList.add("active");
      t.panel.style.display = "flex";
    } else {
      t.tab.classList.remove("active");
      t.panel.style.display = "none";
    }
  });
  if (targetName === "keys") updateApiKeysUI();
  if (targetName === "ai") updateAiSettingsUI();
};

if (tabDrive) tabDrive.addEventListener("click", () => switchTab("drive"));
if (tabKeys) tabKeys.addEventListener("click", () => switchTab("keys"));
if (tabAi) tabAi.addEventListener("click", () => switchTab("ai"));
}

function setupKeyVisibilityToggle(btnId, inputId) {
  const btn = document.getElementById(btnId);
  const inp = document.getElementById(inputId);
  if (!btn || !inp) return;
  btn.addEventListener("click", () => {
    const isMasked = inp.style.webkitTextSecurity === "disc" || !inp.style.webkitTextSecurity;
    if (isMasked) {
      inp.style.webkitTextSecurity = "none";
      btn.innerText = "visibility_off";
    } else {
      inp.style.webkitTextSecurity = "disc";
      btn.innerText = "visibility";
    }
  });
}

const KEYS_BOX_INFO = { background: "var(--md-sys-color-surface-container)", color: "var(--md-sys-color-on-surface)", border: "1px solid var(--md-sys-color-outline-variant)" };
const KEYS_BOX_BUSY = { background: "var(--md-sys-color-surface-container-high)", color: "var(--md-sys-color-primary)", border: "1px solid var(--md-sys-color-outline-variant)" };
const KEYS_BOX_ERROR = { background: "var(--md-sys-color-error-container)", color: "var(--md-sys-color-on-error-container)", border: "1px solid transparent" };

function setKeysStatusBox(style, html) {
  const box = document.getElementById("m3-keys-test-status");
  if (!box) return;
  box.style.display = "block";
  box.style.background = style.background;
  box.style.color = style.color;
  box.style.border = style.border;
  box.innerHTML = html;
}

async function testTmdbKey(tmdbVal) {
  try {
    const res = await fetch(`https://api.themoviedb.org/3/authentication?api_key=${tmdbVal}`);
    return res.ok
      ? { ok: true, message: "🟢 <strong>TMDb API:</strong> Klucz poprawny (Połączono)" }
      : { ok: false, message: `🔴 <strong>TMDb API:</strong> Błąd autoryzacji (${res.status})` };
  } catch (e) {
    return { ok: false, message: `🟡 <strong>TMDb API:</strong> Błąd sieci: ${e.message}` };
  }
}

async function testOmdbKey(omdbVal) {
  try {
    const res = await fetch(`https://www.omdbapi.com/?apikey=${omdbVal}&s=Inception`);
    const data = await res.json();
    return data.Response === "True"
      ? { ok: true, message: "🟢 <strong>OMDb / IMDb API:</strong> Klucz poprawny (Połączono)" }
      : { ok: false, message: `🔴 <strong>OMDb / IMDb API:</strong> ${data.Error || "Błąd klucza"}` };
  } catch (e) {
    return { ok: false, message: `🟡 <strong>OMDb / IMDb API:</strong> Błąd sieci: ${e.message}` };
  }
}

async function validateApiKeys(tmdbVal, omdbVal) {
  const noStatus = { ok: null, message: "" };
  const [tmdbStatus, omdbStatus] = await Promise.all([
    tmdbVal ? testTmdbKey(tmdbVal) : noStatus,
    omdbVal ? testOmdbKey(omdbVal) : noStatus
  ]);
  return { tmdbStatus, omdbStatus };
}

function clearStoredApiKeys() {
  ["cinelog_tmdb_key", "cinelog_omdb_key", "cinelog_imdb_key"].forEach(k => localStorage.removeItem(k));
}

function refreshKeyDependentViews() {
  if (typeof window.loadRecommendationsHub === "function") {
    window.loadRecommendationsHub(true);
  }
  if (typeof window.renderTopVodFilterBar === "function") {
    window.renderTopVodFilterBar();
  }
}

async function handleSaveApiKeysClick() {
  const tmdbInputEl = document.getElementById("m3-key-tmdb-input");
  const omdbInputEl = document.getElementById("m3-key-omdb-input");
  const btnSaveKeys = document.getElementById("m3-btn-save-api-keys");
  const tmdbVal = tmdbInputEl?.value.trim() || "";
  const omdbVal = omdbInputEl?.value.trim() || "";

  if (!tmdbVal && !omdbVal) {
    clearStoredApiKeys();
    setKeysStatusBox(KEYS_BOX_INFO, "Wyczyszczono wszystkie klucze API.");
    showToastNotification("Wyczyszczono zapisane klucze API.", "info");
    return;
  }

  const origBtnHtml = btnSaveKeys.innerHTML;
  btnSaveKeys.disabled = true;
  btnSaveKeys.innerHTML = `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; font-size: 18px; vertical-align: middle;">sync</span> Sprawdzam klucze...`;

  setKeysStatusBox(KEYS_BOX_BUSY, `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; vertical-align: middle; font-size: 16px;">sync</span> Weryfikuję poprawność wprowadzonych kluczy...`);

  const { tmdbStatus, omdbStatus } = await validateApiKeys(tmdbVal, omdbVal);
  const results = [];
  let anyFailed = false;
  let anySaved = false;

  // Handle TMDb
  if (tmdbVal) {
    if (tmdbStatus.ok) {
      localStorage.setItem("cinelog_tmdb_key", tmdbVal);
      results.push(tmdbStatus.message);
      anySaved = true;
    } else {
      localStorage.removeItem("cinelog_tmdb_key");
      if (tmdbInputEl) tmdbInputEl.value = "";
      results.push(tmdbStatus.message + " — <em>Klucz wyczyszczony (niepoprawny)</em>");
      anyFailed = true;
    }
  } else {
    localStorage.removeItem("cinelog_tmdb_key");
  }

  // Handle OMDb / IMDb
  if (omdbVal) {
    if (omdbStatus.ok) {
      localStorage.setItem("cinelog_omdb_key", omdbVal);
      localStorage.setItem("cinelog_imdb_key", omdbVal);
      results.push(omdbStatus.message);
      anySaved = true;
    } else {
      localStorage.removeItem("cinelog_omdb_key");
      localStorage.removeItem("cinelog_imdb_key");
      if (omdbInputEl) omdbInputEl.value = "";
      results.push(omdbStatus.message + " — <em>Klucz wyczyszczony (niepoprawny)</em>");
      anyFailed = true;
    }
  } else {
    localStorage.removeItem("cinelog_omdb_key");
    localStorage.removeItem("cinelog_imdb_key");
  }

  btnSaveKeys.disabled = false;
  btnSaveKeys.innerHTML = origBtnHtml;

  setKeysStatusBox(anyFailed && !anySaved ? KEYS_BOX_ERROR : KEYS_BOX_INFO, results.join("<br>"));

  if (anyFailed && !anySaved) {
    showToastNotification("Wprowadzony klucz jest niepoprawny i został wyczyszczony.", "error");
  } else if (anyFailed && anySaved) {
    showToastNotification("Zapisano poprawny klucz. Niepoprawne klucze zostały wyczyszczone.", "warning");
  } else {
    showToastNotification("Klucze zweryfikowane pomyślnie! Odświeżono powiązane dane.", "success");
  }

  // Auto-refresh dependent views (Recommendations "Dla Ciebie", VOD bar, etc.)
  if (anySaved) refreshKeyDependentViews();
}

async function handleClearApiKeysClick() {
  const confirmed = await showM3ConfirmDialog({
    title: "Wyczyścić klucze API?",
    message: "Czy na pewno chcesz usunąć zapisane w przeglądarce klucze TMDb i OMDb/IMDb?",
    confirmText: "Wyczyść klucze",
    cancelText: "Anuluj",
    icon: "vpn_key_off",
    isDestructive: true
  });
  if (!confirmed) return;
  clearStoredApiKeys();
  updateApiKeysUI();
  setKeysStatusBox(KEYS_BOX_INFO, "Wyczyszczono zapisane klucze API.");
  showToastNotification("Wyczyszczono zapisane klucze API.", "info");
  refreshKeyDependentViews();
}

async function handleTestApiKeysClick() {
  const tmdbInputEl = document.getElementById("m3-key-tmdb-input");
  const omdbInputEl = document.getElementById("m3-key-omdb-input");
  const tmdbVal = tmdbInputEl?.value.trim() || "";
  const omdbVal = omdbInputEl?.value.trim() || "";

  if (!tmdbVal && !omdbVal) {
    setKeysStatusBox(KEYS_BOX_ERROR, "Wprowadź co najmniej jeden klucz API, aby przeprowadzić test.");
    return;
  }

  setKeysStatusBox(KEYS_BOX_BUSY, `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; vertical-align: middle; font-size: 16px;">sync</span> Testuję połączenie z zewnętrznymi API...`);

  const { tmdbStatus, omdbStatus } = await validateApiKeys(tmdbVal, omdbVal);
  const results = [];
  if (tmdbVal) results.push(tmdbStatus.message);
  if (omdbVal) results.push(omdbStatus.message);

  setKeysStatusBox(KEYS_BOX_INFO, results.join("<br>"));
}

function initApiKeysSection() {
  setupKeyVisibilityToggle("m3-key-tmdb-vis", "m3-key-tmdb-input");
  setupKeyVisibilityToggle("m3-key-omdb-vis", "m3-key-omdb-input");

  const btnSaveKeys = document.getElementById("m3-btn-save-api-keys");
  if (btnSaveKeys) btnSaveKeys.addEventListener("click", handleSaveApiKeysClick);

  const btnClearKeys = document.getElementById("m3-btn-clear-api-keys");
  if (btnClearKeys) btnClearKeys.addEventListener("click", handleClearApiKeysClick);

  const btnTestKeys = document.getElementById("m3-btn-test-api-keys");
  if (btnTestKeys) btnTestKeys.addEventListener("click", handleTestApiKeysClick);
}

function initAiSettingsSection() {
  // Zakładka "Asystent AI": dostawcy, klucz, test, zapis, czyszczenie.

const sheetCloudSync = document.getElementById("m3-sheet-cloud-sync");
// AI Provider Chips Selection
const providerChips = document.querySelectorAll("#m3-ai-provider-chips [data-provider]");
providerChips.forEach(chip => {
  chip.addEventListener("click", () => {
    providerChips.forEach(c => c.classList.remove("active"));
    chip.classList.add("active");
    const pKey = chip.getAttribute("data-provider");
    const preset = AI_PRESETS[pKey] || AI_PRESETS.openai;

    const modelInput = document.getElementById("m3-ai-model");
    const baseUrlInput = document.getElementById("m3-ai-base-url");
    const apiKeyInput = document.getElementById("m3-ai-api-key");

    if (modelInput) modelInput.value = preset.defaultModel;
    if (baseUrlInput) baseUrlInput.value = preset.baseUrl;
    if (apiKeyInput) apiKeyInput.placeholder = preset.placeholder;
  });
});

// Toggle API Key Visibility (without triggering browser password managers)
const toggleKeyBtn = document.getElementById("m3-ai-toggle-key-vis");
const apiKeyInput = document.getElementById("m3-ai-api-key");
if (toggleKeyBtn && apiKeyInput) {
  toggleKeyBtn.addEventListener("click", () => {
    const isMasked = apiKeyInput.style.webkitTextSecurity === "disc" || !apiKeyInput.style.webkitTextSecurity;
    if (isMasked) {
      apiKeyInput.style.webkitTextSecurity = "none";
      toggleKeyBtn.innerText = "visibility_off";
    } else {
      apiKeyInput.style.webkitTextSecurity = "disc";
      toggleKeyBtn.innerText = "visibility";
    }
  });
}

// Test AI Connection
const btnAiTest = document.getElementById("m3-btn-ai-test");
const statusBox = document.getElementById("m3-ai-test-status");
if (btnAiTest) {
  btnAiTest.addEventListener("click", async () => {
    const activeChip = document.querySelector("#m3-ai-provider-chips [data-provider].active");
    const provider = activeChip ? activeChip.getAttribute("data-provider") : "openai";
    const keyVal = apiKeyInput ? apiKeyInput.value.trim() : "";
    const modelVal = document.getElementById("m3-ai-model") ? document.getElementById("m3-ai-model").value.trim() : "gpt-4o-mini";
    const baseUrlVal = document.getElementById("m3-ai-base-url") ? document.getElementById("m3-ai-base-url").value.trim() : "https://api.openai.com/v1";

    if (statusBox) {
      statusBox.style.display = "block";
      statusBox.style.background = "var(--md-sys-color-surface-container-high)";
      statusBox.style.color = "var(--md-sys-color-primary)";
      statusBox.style.border = "1px solid var(--md-sys-color-outline-variant)";
      statusBox.innerHTML = `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; vertical-align: middle; font-size: 16px;">sync</span> Testuję połączenie z modelem <strong>${modelVal}</strong>...`;
    }

    const res = await testAiConnection({
      provider: provider,
      apiKey: keyVal,
      baseUrl: baseUrlVal,
      model: modelVal
    });

    if (statusBox) {
      if (res.success) {
        statusBox.style.background = "var(--md-sys-color-success-container)";
        statusBox.style.color = "var(--md-sys-color-success)";
        statusBox.style.border = "1px solid transparent";
        statusBox.innerHTML = `🟢 <strong>Połączono pomyślnie!</strong> Model <em>${escapeHtml(res.model)}</em> odpowiedział w ${escapeHtml(res.elapsed)}ms.`;
      } else {
        statusBox.style.background = "var(--md-sys-color-error-container)";
        statusBox.style.color = "var(--md-sys-color-on-error-container)";
        statusBox.style.border = "1px solid transparent";
        statusBox.innerHTML = `🔴 <strong>Błąd połączenia:</strong> ${escapeHtml(res.error)}`;
      }
    }
  });
}

// Save AI Config
const btnAiSave = document.getElementById("m3-btn-ai-save");
if (btnAiSave) {
  btnAiSave.addEventListener("click", () => {
    const activeChip = document.querySelector("#m3-ai-provider-chips [data-provider].active");
    const provider = activeChip ? activeChip.getAttribute("data-provider") : "openai";
    const keyVal = apiKeyInput ? apiKeyInput.value.trim() : "";
    const modelVal = document.getElementById("m3-ai-model") ? document.getElementById("m3-ai-model").value.trim() : "gpt-4o-mini";
    const baseUrlVal = document.getElementById("m3-ai-base-url") ? document.getElementById("m3-ai-base-url").value.trim() : "https://api.openai.com/v1";

    saveAiConfig({
      provider: provider,
      apiKey: keyVal,
      baseUrl: baseUrlVal,
      model: modelVal,
      enabled: true
    });

    showToastNotification("Zapisano ustawienia asystenta AI!", "success");
    if (sheetCloudSync) sheetCloudSync.classList.remove("active");
  });
}

// Clear AI Config
const btnAiClear = document.getElementById("m3-btn-ai-clear");
if (btnAiClear) {
  btnAiClear.addEventListener("click", async () => {
    const confirmed = await showM3ConfirmDialog({
      title: "Usunąć konfigurację AI?",
      message: "Czy na pewno chcesz usunąć klucz API i przywrócić domyślne ustawienia asystenta AI?",
      confirmText: "Usuń i zresetuj",
      cancelText: "Anuluj",
      icon: "delete_sweep",
      isDestructive: true
    });
    if (!confirmed) return;
    localStorage.removeItem("cinelog_ai_config");
    updateAiSettingsUI();
    showToastNotification("Usunięto klucz i zresetowano konfigurację AI.", "info");
  });
}
}

// Kształt identyfikatora klienta OAuth typu "Web application":
// 1234567890-xxxxxxxx.apps.googleusercontent.com
const GOOGLE_CLIENT_ID_RE = /^\d{6,}-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

/**
 * Zwraca komunikat problemu z identyfikatorem klienta albo null, gdy wygląda poprawnie.
 *
 * Powód: bez tego dowolny ciąg (numer projektu, klucz API, obcięte wklejenie) szedł
 * prosto do Google, a odpowiedź `401 invalid_client` („The OAuth client was not found")
 * nic nie mówiła o tym, że problem jest w samej wartości.
 */
function zdiagnozujGoogleClientId(wartosc) {
  if (/[\u200b-\u200f\u2028\u2029\ufeff\u00a0]/.test(wartosc)) {
    return "Identyfikator zawiera niewidzialny znak (typowe przy kopiowaniu na telefonie) — wklej go ponownie.";
  }
  if (/\s/.test(wartosc)) {
    return "Identyfikator nie może zawierać spacji — ma być jednym ciągiem znaków.";
  }
  if (!/\.apps\.googleusercontent\.com$/i.test(wartosc)) {
    return "To nie jest identyfikator klienta: musi kończyć się na .apps.googleusercontent.com. Sprawdź, czy nie wkleiłeś numeru projektu, klucza API albo sekretu klienta.";
  }
  if (!GOOGLE_CLIENT_ID_RE.test(wartosc)) {
    return "Nieprawidłowy kształt identyfikatora — oczekiwany format: 1234567890-xxxxxxxx.apps.googleusercontent.com.";
  }
  return null;
}

/**
 * Krótki opis identyfikatora do porównania między urządzeniami.
 *
 * Numer projektu jest ten sam dla wszystkich klientów w projekcie, więc różnicę widać
 * dopiero w części losowej po myślniku — stąd maskowanie tylko jej.
 */
function opisGoogleClientId(wartosc) {
  const bezSufiksu = wartosc.replace(/\.apps\.googleusercontent\.com$/i, "");
  const [projekt, losowa = ""] = bezSufiksu.split("-");
  return `${projekt}-${losowa.slice(0, 6)}…${losowa.slice(-6)} (część losowa: ${losowa.length} znaków)`;
}

function initDriveSection() {
  // Zakładka "Dysk Google": connect/disconnect/pull oraz import z pliku.

const inputClientId = document.getElementById("m3-gdrive-client-id");
// Google Drive Connect
const btnConnect = document.getElementById("m3-btn-gdrive-connect");
const btnWyczyscId = document.getElementById("m3-gdrive-client-id-clear");
if (btnWyczyscId) {
  btnWyczyscId.addEventListener("click", () => {
    // Czyścimy też identyfikatory plików i token: przy zmianie konta Google stare
    // odwołania do cudzego Dysku nie mogą zostać w przeglądarce.
    [
      "gdrive_client_id",
      "gdrive_access_token",
      "gdrive_token_exp",
      "gdrive_file_id",
      "gdrive_settings_file_id",
      "gdrive_last_sync",
    ].forEach((klucz) => localStorage.removeItem(klucz));
    if (inputClientId) inputClientId.value = "";
    if (window.googleDriveSync) {
      window.googleDriveSync.clientId = "";
      window.googleDriveSync.accessToken = null;
      window.googleDriveSync.tokenExpiresAt = 0;
      window.googleDriveSync.databaseFileId = null;
      window.googleDriveSync.settingsFileId = null;
    }
    showToastNotification("Wyczyszczono zapamiętany identyfikator i dane połączenia z Dysk Google.", "info");
    updateDriveModalUI();
  });
}
if (btnConnect) {
  btnConnect.addEventListener("click", () => {
    const inputId = inputClientId ? inputClientId.value.trim() : "";
    const configId = (window.CINELOG_CONFIG && window.CINELOG_CONFIG.GOOGLE_CLIENT_ID) ? window.CINELOG_CONFIG.GOOGLE_CLIENT_ID.trim() : "";
    const savedId = localStorage.getItem("gdrive_client_id") || "";
    const clientId = inputId || configId || savedId;

    if (!clientId) {
      showToastNotification("Wymagany Google OAuth Client ID. Wklej go w sekcji 'Zaawansowane' lub w pliku config.js.", "warning");
      return;
    }

    const problem = zdiagnozujGoogleClientId(clientId);
    if (problem) {
      showToastNotification(problem, "error");
      return;
    }

    const zrodlo = inputId ? "pole w aplikacji" : (configId ? "config.js" : "zapamiętany w przeglądarce");
    console.info(`[gdrive] identyfikator klienta: ${opisGoogleClientId(clientId)} — źródło: ${zrodlo}`);

    if (window.googleDriveSync) {
      try {
        window.googleDriveSync.connect(
          clientId,
          (movies, shows, driveData) => {
            const dyskMaDane = (Array.isArray(movies) && movies.length > 0) || (Array.isArray(shows) && shows.length > 0);
            if (dyskMaDane) {
              // Biblioteka z Dysku zastępuje lokalną w całości. Podmiana samych filmów albo
              // samych seriali zostawiała drugą połowę z bazy demo i wysyłała ją na Dysk.
              zapiszKopieBazy("połączenie z Google Drive");
              state.movies = Array.isArray(movies) ? movies : [];
              state.shows = Array.isArray(shows) ? shows : [];
              // Najpierw tryb, potem zapis: zapis idzie pod klucz trybu biblioteki w pamięci.
              markUserDatabaseCustom();
              zapiszUsuniete(driveData && Array.isArray(driveData.deleted) ? driveData.deleted : []);
              saveLocalDatabase(true);
              window.googleDriveSync.zapamietajStanZsynchronizowany();
            } else if (trybBazyWPamieci() === "client") {
              // Pusta baza na Dysku: zostaje biblioteka użytkownika i to ona trafia na Dysk.
              saveLocalDatabase();
            }
            updateStats();
            if (state.mode === "movies") renderMovies();
            else renderShows();
            updateDriveModalUI();
          },
          // Bez tego brak biblioteki Google albo wyjątek w bibliotece kończyły się tym,
          // że kliknięcie „Zaloguj się przez konto Google" nie robiło nic widocznego.
          (komunikat) => showToastNotification(komunikat, "error"),
        );
      } catch (e) {
        console.error("[gdrive] nie udało się rozpocząć logowania:", e);
        showToastNotification(`Nie udało się rozpocząć logowania Google: ${e && e.message ? e.message : "nieznany błąd"}.`, "error");
      }
    }
  });
}

const opisBledu = (e) => (e && e.message ? e.message : "nieznany błąd");

/**
 * „Wyślij" i „Scal" dotyczą biblioteki użytkownika. Przy otwartej bazie demo albo bazie
 * serwera wysłałyby na Dysk cudzą bazę jako bibliotekę użytkownika — wymagają świadomej zgody.
 * @param {string} operacja nazwa przycisku
 * @returns {Promise<boolean>}
 */
async function potwierdzUzycieCudzejBazy(operacja) {
  const tryb = trybBazyWPamieci();
  if (tryb === "client") return true;
  const nazwaBazy = tryb === "demo" ? "bazę demonstracyjną" : "bazę z serwera Flask";
  return showM3ConfirmDialog({
    title: "To nie jest Twoja biblioteka",
    message: `Masz teraz otwartą <b>${nazwaBazy}</b>. „${operacja}” wyśle ją na Dysk Google i od tej chwili <b>będzie ona Twoją biblioteką</b> — także na innych urządzeniach.<br><br>Jeśli chcesz pracować na własnej bibliotece, anuluj i przełącz się na „Tryb klienta”.`,
    confirmText: "Tak, użyj tej bazy",
    cancelText: "Anuluj",
    icon: "warning",
    isDestructive: true
  });
}

const btnDisconnect = document.getElementById("m3-btn-gdrive-disconnect");
if (btnDisconnect) {
  btnDisconnect.addEventListener("click", () => {
    if (window.googleDriveSync) {
      window.googleDriveSync.disconnect();
      updateDriveModalUI();
    }
  });
}

const btnPull = document.getElementById("m3-btn-gdrive-pull");
if (btnPull) {
  btnPull.addEventListener("click", async () => {
    if (window.googleDriveSync) {
      btnPull.disabled = true;
      const origText = btnPull.innerHTML;
      btnPull.innerHTML = `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; font-size: 16px;">sync</span> Pobieram...`;
      
      try {
        const data = await window.googleDriveSync.downloadFromDrive();
        if (data && (data.movies || data.shows)) {
          const kopiaZapisana = zapiszKopieBazy("Pull z Google Drive");
          state.movies = Array.isArray(data.movies) ? data.movies : [];
          state.shows = Array.isArray(data.shows) ? data.shows : [];
          markUserDatabaseCustom();
          zapiszUsuniete(Array.isArray(data.deleted) ? data.deleted : []);
          // Bez wysyłki z powrotem: to jest dokładnie stan, który przyszedł z Dysku.
          saveLocalDatabase(true);
          window.googleDriveSync.zapamietajStanZsynchronizowany();
          syncWindowAliases();
          updateStats();

          // Re-render library immediately
          if (state.mode === "movies") renderMovies();
          else renderShows();

          // Refresh recommendations if active
          if (typeof window.loadRecommendationsHub === "function") {
            window.loadRecommendationsHub(true);
          }

          // Close sheet and show confirmation
          const sheet = document.getElementById("m3-sheet-cloud-sync");
          if (sheet) sheet.classList.remove("active");

          showToastNotification(`Wczytano z Dysku Google: ${ileFilmow(state.movies.length)}, ${ileSeriali(state.shows.length)}! ✨`, "success");
          if (kopiaZapisana) {
            showToastNotification("Poprzednia biblioteka zapisana jako kopia (sekcja „Kopia i Import z pliku”).", "info");
          }
        } else {
          showToastNotification("Nie znaleziono pliku bazy na Dysku. Upewnij się, że na drugim urządzeniu kliknięto 'Wyślij do Chmury'.", "warning");
        }
      } catch (e) {
        showToastNotification(`Nie udało się pobrać bazy z Dysku Google (${opisBledu(e)}). Biblioteka w przeglądarce zostaje bez zmian.`, "error");
      } finally {
        btnPull.innerHTML = origText;
        btnPull.disabled = false;
      }
    }
  });
}

const btnPush = document.getElementById("m3-btn-gdrive-push");
if (btnPush) {
  btnPush.addEventListener("click", async () => {
    if (window.googleDriveSync) {
      if (!(await potwierdzUzycieCudzejBazy("Wyślij do Chmury"))) return;
      if (trybBazyWPamieci() !== "client") {
        // Po zgodzie otwarta baza staje się biblioteką użytkownika; poprzednia zostaje jako kopia.
        zapiszKopieBazy("wysłanie otwartej bazy na Dysk Google");
        markUserDatabaseCustom();
        saveLocalDatabase(true);
      }
      btnPush.disabled = true;
      const origText = btnPush.innerHTML;
      btnPush.innerHTML = `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; font-size: 18px;">sync</span> Zapisuję na Dysku...`;
      
      try {
        const ok = await window.googleDriveSync.uploadToDrive(state.movies, state.shows);
        if (ok) {
          // Ustawienia VOD mają na Dysku osobny plik (cinelog_settings.json) — dorzucamy je,
          // żeby "Wyślij do Chmury" znaczyło komplet. Wcześniej leciały tylko przy zmianie
          // ustawień w zakładce VOD, więc plik ustawień zostawał stary.
          let ustawieniaOk = false;
          try {
            ustawieniaOk = await window.googleDriveSync.uploadSettingsToDrive(state.userVodCountry, state.userVodSubscriptions);
          } catch (e) {
            ustawieniaOk = false;
          }
          showToastNotification(
            `Przesłano bibliotekę (${ileFilmow(state.movies.length)}, ${ileSeriali(state.shows.length)})${ustawieniaOk ? " i ustawienia VOD" : ""} na Dysk Google! ☁️`,
            "success"
          );
          if (!ustawieniaOk) {
            showToastNotification("Nie udało się wysłać ustawień VOD (biblioteka zapisana poprawnie).", "warning");
          }
        } else {
          showToastNotification(`Biblioteka nie została zapisana na Dysku. ${window.googleDriveSync.powodBleduZapisu}`, "error");
        }
      } catch (e) {
        showToastNotification("Błąd zapisu na Dysku Google.", "error");
      } finally {
        btnPush.innerHTML = origText;
        btnPush.disabled = false;
      }
    }
  });
}

const btnMerge = document.getElementById("m3-btn-gdrive-merge");
if (btnMerge) {
  btnMerge.addEventListener("click", async () => {
    if (window.googleDriveSync) {
      if (!(await potwierdzUzycieCudzejBazy("Scal z Chmurą"))) return;
      btnMerge.disabled = true;
      const origText = btnMerge.innerHTML;
      btnMerge.innerHTML = `<span class="material-symbols-rounded" style="animation: spin 1s linear infinite; font-size: 16px;">sync</span> Scalam...`;

      try {
        const cloudData = await window.googleDriveSync.downloadFromDrive();
        if (cloudData) {
          const kopiaZapisana = zapiszKopieBazy("scalanie z Google Drive");
          // Stan bazowy opisuje bibliotekę użytkownika; otwarta baza demo albo serwera scala się jako suma.
          const bazowe = trybBazyWPamieci() === "client" ? pobierzStanBazowy() : null;
          const merged = window.googleDriveSync.mergeLibraries(state.movies, state.shows, cloudData.movies, cloudData.shows, pobierzUsuniete(), cloudData.deleted, bazowe);
          state.movies = merged.movies;
          state.shows = merged.shows;
          markUserDatabaseCustom();
          zapiszUsuniete(merged.deleted);
          // Wysyłka wyniku scalenia jest niżej (uploadToDrive) — bez drugiej, odroczonej.
          saveLocalDatabase(true);
          syncWindowAliases();
          updateStats();
          if (state.mode === "movies") renderMovies();
          else renderShows();

          if (typeof window.loadRecommendationsHub === "function") {
            window.loadRecommendationsHub(true);
          }
          
          if (!(await window.googleDriveSync.uploadToDrive(state.movies, state.shows))) {
            window.googleDriveSync.oznaczDoWyslania();
            showToastNotification(`Scalono w tej przeglądarce, ale nie zapisano na Dysku. ${window.googleDriveSync.powodBleduZapisu} Wynik czeka na wysłanie.`, "error");
            return;
          }

          const sheet = document.getElementById("m3-sheet-cloud-sync");
          if (sheet) sheet.classList.remove("active");

          showToastNotification(`Pomyślnie scalono bazę! Stan: ${ileFilmow(state.movies.length)}, ${ileSeriali(state.shows.length)}. ✨`, "success");
          if (kopiaZapisana) {
            showToastNotification("Poprzednia biblioteka zapisana jako kopia (sekcja „Kopia i Import z pliku”).", "info");
          }
        } else {
          if (!(await window.googleDriveSync.uploadToDrive(state.movies, state.shows))) {
            showToastNotification(`Nie utworzono bazy na Dysku. ${window.googleDriveSync.powodBleduZapisu}`, "error");
            return;
          }
          showToastNotification("Utworzono nową bazę na Dysku Google z Twojej aktualnej biblioteki.", "success");
        }
      } catch(e) {
        showToastNotification(`Nie udało się scalić z Dyskiem Google (${opisBledu(e)}). Nic nie zostało zmienione.`, "error");
      } finally {
        btnMerge.innerHTML = origText;
        btnMerge.disabled = false;
      }
    }
  });
}

// Local File Import (Universal: JSON, Filmweb CSV, Letterboxd CSV, IMDb CSV)
const fileInput = document.getElementById("m3-import-json-file");
const btnImportTrigger = document.getElementById("m3-btn-import-json");

if (btnImportTrigger && fileInput) {
  btnImportTrigger.addEventListener("click", () => {
    fileInput.click();
  });

  fileInput.addEventListener("change", (evt) => {
    const file = evt.target.files[0];
    if (!file) return;
    handleImportFile(file);
    fileInput.value = "";
  });
}


// Przywracanie kopii bazy sprzed ostatniego nadpisania (Pull, scalanie, tryb serwera, reset demo).
// Kopię zapisuje funkcja zapiszKopieBazy() z state.js — tu tylko UI i wywołanie.
const btnRestoreBackup = document.getElementById("m3-btn-restore-backup");
const hintRestoreBackup = document.getElementById("m3-restore-backup-hint");

function zbudujPayloadEksportu(movies, shows) {
  const teraz = new Date();
  const dwoj = (n) => String(n).padStart(2, "0");
  return {
    // Ten sam kształt co /api/export, żeby pliki były wymienne.
    exported_at: `${teraz.getFullYear()}-${dwoj(teraz.getMonth() + 1)}-${dwoj(teraz.getDate())} ` +
      `${dwoj(teraz.getHours())}:${dwoj(teraz.getMinutes())}:${dwoj(teraz.getSeconds())}`,
    movies,
    shows
  };
}

function updateKopiaBazyHint() {
  if (!hintRestoreBackup) return;
  const kopia = pobierzKopieBazy();
  if (!kopia) {
    hintRestoreBackup.textContent = "Brak kopii — żadna operacja nie nadpisała jeszcze biblioteki.";
    return;
  }
  const kiedy = kopia.saved_at ? new Date(kopia.saved_at).toLocaleString("pl-PL") : "nieznana data";
  hintRestoreBackup.textContent = `Kopia z ${kiedy} (${kopia.source || "operacja"}): ${ileFilmow((kopia.movies || []).length)}, ${ileSeriali((kopia.shows || []).length)}.`;
}

if (btnRestoreBackup) {
  updateKopiaBazyHint();
  btnRestoreBackup.addEventListener("click", async () => {
    const kopia = pobierzKopieBazy();
    if (!kopia) {
      showToastNotification("Brak kopii do przywrócenia — żadna operacja nie nadpisała biblioteki.", "warning");
      return;
    }
    const kiedy = kopia.saved_at ? new Date(kopia.saved_at).toLocaleString("pl-PL") : "nieznana data";
    const confirmed = await showM3ConfirmDialog({
      title: "Przywrócić poprzednią bazę?",
      message: `Kopia z <b>${kiedy}</b> (${kopia.source || "operacja"}) zawiera <b>${ileFilmow((kopia.movies || []).length)}</b> i <b>${ileSeriali((kopia.shows || []).length)}</b>.<br><br>Zastąpi ona obecną bibliotekę i przełączy aplikację na tryb klienta.`,
      confirmText: "Przywróć kopię",
      cancelText: "Anuluj",
      icon: "restore",
      isDestructive: true
    });
    if (!confirmed) return;

    const przywrocone = przywrocKopieBazy();
    if (!przywrocone) {
      showToastNotification("Nie udało się przywrócić kopii.", "error");
      return;
    }
    // Przywrócona biblioteka ma zastąpić tę na Dysku: bez tego następna synchronizacja
    // pobierała z Dysku stan sprzed przywrócenia i po cichu je cofała.
    odwolajUsunieciaDla(przywrocone.movies, przywrocone.shows);
    const naDysku = window.googleDriveSync ? await window.googleDriveSync.zastapNaDysku() : false;
    updateStats();
    if (state.mode === "movies") renderMovies();
    else renderShows();
    updateKopiaBazyHint();
    showToastNotification(`Przywrócono kopię: ${ileFilmow(przywrocone.movies.length)}, ${ileSeriali(przywrocone.shows.length)}${naDysku ? " (zapisano też na Dysku Google)" : ""}.`, "success");
  });
}

// Pobieranie kopii biblioteki wprost z przeglądarki. Serwerowy /api/export działa
// tylko z backendem (na GitHub Pages prowadził do 404 → "plik nie był dostępny
// w witrynie"), a w trybie klienta zwracał bazę serwera, nie bibliotekę użytkownika.
const btnExportBackup = document.getElementById("m3-btn-export-backup");

if (btnExportBackup) {
  btnExportBackup.addEventListener("click", (evt) => {
    evt.preventDefault();
    if (!state.movies.length && !state.shows.length) {
      showToastNotification("Biblioteka jest pusta — nie ma czego zapisywać.", "warning");
      return;
    }
    const eksport = zbudujPayloadEksportu(state.movies, state.shows);
    const blob = new Blob([JSON.stringify(eksport, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cinelog_export_${eksport.exported_at.replace(/:/g, "-").replace(" ", "_")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToastNotification(`Pobrano kopię: ${ileFilmow(state.movies.length)} i ${ileSeriali(state.shows.length)}.`, "success");
  });
}

window.openCloudSyncModal = openCloudSyncModal;
window.updateDriveModalUI = updateDriveModalUI;
window.updateApiKeysUI = updateApiKeysUI;
window.updateAiSettingsUI = updateAiSettingsUI;
window.updateKopiaBazyHint = updateKopiaBazyHint;
}
