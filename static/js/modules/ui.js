// ==========================================================================
// CineLog - UI, Theming, Navigation & Modals Module
// ==========================================================================

import { state, isUserDatabaseDemo, getActiveEnvMode, fetchWithTimeout, escapeHtml, odmien } from './state.js';
import { PALETTE_CACHE_KEY, buildPalette, normalizeSeed } from './palette.js';

let lastPalettes = null;

function palettesForSeed(colorSeed) {
  const seed = normalizeSeed(colorSeed);
  if (lastPalettes && lastPalettes.seed === seed) return lastPalettes;
  lastPalettes = { seed, dark: buildPalette(seed, "dark"), light: buildPalette(seed, "light") };
  try {
    localStorage.setItem(PALETTE_CACHE_KEY, JSON.stringify(lastPalettes));
  } catch (e) {
    console.warn("Nie zapisano palety startowej (brak miejsca w localStorage):", e);
  }
  return lastPalettes;
}

export function applyMaterial3Theme() {
  try {
    const isSystemDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    let effectiveMode = state.themeMode || "dark";
    if (effectiveMode === "system") {
      effectiveMode = isSystemDark ? "dark" : "light";
    }

    if (document.documentElement) {
      document.documentElement.setAttribute("data-theme", effectiveMode);
      const root = document.documentElement;
      const palette = palettesForSeed(state.colorSeed)[effectiveMode];
      for (const [role, color] of Object.entries(palette)) {
        root.style.setProperty(`--md-sys-color-${role}`, color);
      }
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", palettesForSeed(state.colorSeed)[effectiveMode].surface);
    }

    document.querySelectorAll(".m3-theme-mode-btn").forEach(btn => {
      const modeAttr = btn.getAttribute("data-theme-mode");
      if (modeAttr) btn.classList.toggle("active", modeAttr === state.themeMode);
    });

    document.querySelectorAll(".m3-color-seed-btn").forEach(btn => {
      const seedAttr = btn.getAttribute("data-seed");
      if (seedAttr && state.colorSeed) {
        btn.classList.toggle("active", seedAttr.toLowerCase() === state.colorSeed.toLowerCase());
      }
    });

    const picker = document.getElementById("m3-color-seed-picker");
    if (picker && state.colorSeed) picker.value = state.colorSeed;
  } catch (e) {
    console.warn("applyMaterial3Theme non-fatal error:", e);
  }
}

/**
 * @param {string} message
 * @param {"success"|"error"|"warning"|"info"} [type]
 * @param {{etykieta: string, wykonaj: () => void}} [akcja] przycisk w komunikacie, np. „Cofnij”
 */
export function showToastNotification(message, type = "success", akcja = null) {
  let toast = document.getElementById("m3-toast-notification");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "m3-toast-notification";
    toast.className = "m3-toast-notification";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    document.body.appendChild(toast);
  }

  const iconName = type === "error" ? "error" : (type === "warning" ? "warning" : (type === "info" ? "info" : "check_circle"));
  const iconColor = type === "error" || type === "warning" ? "inherit" : "var(--md-sys-color-inverse-primary)";

  toast.innerHTML = `
    <span class="material-symbols-rounded m3-toast-icon" style="color: ${iconColor};">${iconName}</span>
    <span class="m3-toast-message">${escapeHtml(message)}</span>
    ${akcja ? `<button type="button" class="m3-toast-action">${escapeHtml(akcja.etykieta)}</button>` : ""}
  `;
  toast.querySelector(".m3-toast-action")?.addEventListener("click", () => {
    toast.classList.remove("show");
    akcja.wykonaj();
  });

  toast.classList.remove("show");
  void toast.offsetWidth;
  toast.classList.add("show");

  if (window._m3ToastTimeout) clearTimeout(window._m3ToastTimeout);
  window._m3ToastTimeout = setTimeout(() => {
    toast.classList.remove("show");
  }, akcja ? 7000 : 3200);
}

function openModal(sheetId) {
  const sheet = document.getElementById(sheetId);
  if (sheet) sheet.classList.add("active");
}

function closeModal(sheetId) {
  const sheet = document.getElementById(sheetId);
  if (sheet) sheet.classList.remove("active");
}

export function initBackdropDismiss() {
  document.querySelectorAll(".m3-bottom-sheet").forEach(sheet => {
    sheet.addEventListener("click", (e) => {
      if (e.target === sheet) {
        sheet.classList.remove("active");
      }
    });
  });
}

export function initThemeControls() {
  const sheetThemeSettings = document.getElementById("m3-sheet-theme-settings");
  const openThemeSettings = () => {
    applyMaterial3Theme();
    if (sheetThemeSettings) sheetThemeSettings.classList.add("active");
  };

  const btnThemeToggle = document.getElementById("m3-theme-toggle");
  const btnMobileThemeToggle = document.getElementById("m3-mobile-theme-toggle");
  const btnCloseThemeSettings = document.getElementById("m3-theme-settings-close");

  if (btnThemeToggle) btnThemeToggle.addEventListener("click", openThemeSettings);
  if (btnMobileThemeToggle) btnMobileThemeToggle.addEventListener("click", openThemeSettings);
  if (btnCloseThemeSettings && sheetThemeSettings) {
    btnCloseThemeSettings.addEventListener("click", () => {
      sheetThemeSettings.classList.remove("active");
    });
  }

  document.querySelectorAll(".m3-theme-mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.themeMode = btn.getAttribute("data-theme-mode");
      localStorage.setItem("cinelog_theme_mode", state.themeMode);
      applyMaterial3Theme();
    });
  });

  document.querySelectorAll(".m3-color-seed-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.colorSeed = btn.getAttribute("data-seed");
      localStorage.setItem("cinelog_color_seed", state.colorSeed);
      applyMaterial3Theme();
    });
  });

  const seedPicker = document.getElementById("m3-color-seed-picker");
  if (seedPicker) {
    const customContainer = seedPicker.closest(".m3-color-seed-custom");
    if (customContainer) {
      customContainer.addEventListener("click", () => {
        seedPicker.click();
      });
    }
    seedPicker.addEventListener("input", (e) => {
      state.colorSeed = e.target.value;
      localStorage.setItem("cinelog_color_seed", state.colorSeed);
      applyMaterial3Theme();
    });
  }
}

export function updateDemoBannerVisibility() {
  const banner = document.getElementById("m3-demo-notice-banner");
  if (!banner) return;
  const isDemo = isUserDatabaseDemo();
  const isDismissed = sessionStorage.getItem("cinelog_demo_banner_dismissed") === "true";
  if (isDemo && !isDismissed && !state.backendAvailable) {
    banner.style.display = "flex";
  } else {
    banner.style.display = "none";
  }
}

export function initDemoBannerHandlers(onOpenImporter) {
  const banner = document.getElementById("m3-demo-notice-banner");
  const btnImport = document.getElementById("m3-btn-demo-banner-import");
  const btnKeys = document.getElementById("m3-btn-demo-banner-keys");
  const btnDismiss = document.getElementById("m3-btn-demo-banner-dismiss");

  if (btnImport) {
    btnImport.addEventListener("click", () => {
      if (typeof onOpenImporter === "function") {
        onOpenImporter();
      }
    });
  }

  if (btnKeys) {
    btnKeys.addEventListener("click", () => {
      openEnvStatusModal();
    });
  }

  if (btnDismiss && banner) {
    btnDismiss.addEventListener("click", () => {
      banner.style.display = "none";
      sessionStorage.setItem("cinelog_demo_banner_dismissed", "true");
    });
  }

  updateDemoBannerVisibility();
}

export function updateEnvStatusModalContent(isBackendAvailable) {
  const badge = document.getElementById("m3-env-detected-badge");
  const desc = document.getElementById("m3-env-description-text");
  const list = document.getElementById("m3-env-features-list");
  const toggleText = document.getElementById("m3-env-toggle-text");
  const guideBox = document.getElementById("m3-env-key-guide-box");

  // Raport rozmiaru bazy w localStorage — diagnostyka zbliżania się do kwoty (~5 MB na origin).
  const dbSizeEl = document.getElementById("m3-env-db-size");
  if (dbSizeEl) {
    const sizeSpan = dbSizeEl.querySelector("span:last-child");
    try {
      const raw = localStorage.getItem("cinelog_database") || "";
      const bytes = raw.length * 2; // localStorage liczy znaki jako UTF-16
      const quotaBytes = 5 * 1024 * 1024;
      const pct = Math.min(100, Math.round((bytes / quotaBytes) * 100));
      const fmt = (b) => b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(b / 1024))} kB`;
      if (sizeSpan) {
        const warnColor = pct >= 80 ? "var(--md-sys-color-error)" : (pct >= 50 ? "var(--md-sys-color-warning)" : "inherit");
        sizeSpan.innerHTML = `Baza w localStorage: <strong style="color: ${warnColor};">${fmt(bytes)}</strong> z ~5 MB limitu przeglądarki (${pct}%)`;
      }
    } catch (e) {
      if (sizeSpan) sizeSpan.innerText = "Rozmiar bazy: brak danych";
    }
  }

  const versionEl = document.getElementById("m3-app-version");
  if (versionEl) {
    let version = "";
    const appScript = document.querySelector('script[src*="app.min.js?v="]');
    if (appScript) version = (appScript.src.match(/v=([\d.]+)/) || [])[1] || "";
    if (!version && navigator.serviceWorker?.controller) {
      version = new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get("v") || "";
    }
    versionEl.textContent = version ? `v${version}` : "nieznana";
  }

  const cardFlask = document.getElementById("m3-mode-card-flask");
  const btnFlask = document.getElementById("m3-btn-switch-flask");
  const iconFlask = document.getElementById("m3-flask-card-icon");
  const descFlask = document.getElementById("m3-flask-card-desc");
  const cardDemo = document.getElementById("m3-mode-card-demo");
  const btnDemo = document.getElementById("m3-btn-switch-demo");
  const cardClient = document.getElementById("m3-mode-card-client");
  const btnClient = document.getElementById("m3-btn-switch-client");

  const currentMode = getActiveEnvMode();

  if (currentMode === "flask" && isBackendAvailable) {
    if (toggleText) toggleText.innerText = "Tryb: Flask API";
  } else if (currentMode === "demo") {
    if (toggleText) toggleText.innerText = "Tryb: Demo";
  } else {
    if (toggleText) toggleText.innerText = "Tryb: LocalStorage";
  }

  if (isBackendAvailable) {
    if (badge) {
      badge.innerText = "Połączono (Flask Backend)";
      badge.style.background = "var(--md-sys-color-success-container)";
      badge.style.color = "var(--md-sys-color-success)";
      badge.style.border = "1px solid transparent";
    }
    if (desc) {
      desc.innerHTML = `🟢 <strong>Lokalny serwer Flask jest aktywny.</strong> Aplikacja może korzystać z backendu Python – dostępne jest wyszukiwanie filmów i seriali live z bazy TMDb oraz bezpośredni zapis na dysku.`;
    }
    if (list) {
      list.innerHTML = `
        <li>✅ Wyszukiwanie online i automatyczne pobieranie metadanych (TMDb)</li>
        <li>✅ Rekomendacje "Odkrywaj" i "Trendy" na żywo z TMDb</li>
        <li>✅ Lokalny magazyn JSON w katalogu <code>data/</code></li>
        <li>✅ Przeglądanie biblioteki, statystyki, śledzenie odcinków</li>
        <li>✅ Asystent AI (BYOK) i Google Drive Sync</li>
      `;
    }

    if (cardFlask) {
      cardFlask.style.opacity = "1";
      cardFlask.style.filter = "none";
      cardFlask.style.cursor = "default";
    }
    if (iconFlask) iconFlask.style.color = "var(--md-sys-color-primary)";
    if (descFlask) descFlask.innerHTML = `Baza danych z plików na Twoim dysku (data/)`;
    if (btnFlask) {
      btnFlask.disabled = false;
      btnFlask.style.cursor = "pointer";
      btnFlask.style.opacity = "1";
      btnFlask.innerText = (currentMode === "flask") ? "✓ Aktywny" : "Wczytaj";
    }
  } else {
    if (badge) {
      badge.innerText = "Statyczny (GitHub Pages / Klient)";
      badge.style.background = "var(--md-sys-color-surface-container-high)";
      badge.style.color = "var(--md-sys-color-on-surface)";
      badge.style.border = "1px solid var(--md-sys-color-outline-variant)";
    }
    if (desc) {
      desc.innerHTML = `🌐 <strong>Tryb klienta (statyczny / offline).</strong> Brak aktywnego połączenia z serwerem Flask. Baza danych i wszystkie operacje są w 100% przetwarzane lokalnie w Twojej przeglądarce (LocalStorage).`;
    }
    if (list) {
      list.innerHTML = `
        <li>✅ 100% prywatności – dane przechowywane wyłącznie w Twojej przeglądarce</li>
        <li>✅ Pełne przeglądanie, sortowanie, filtry VOD i statystyki biblioteki</li>
        <li>✅ Wyszukiwarka online TMDb – bezpośrednie dodawanie pozycji po wpisaniu klucza API</li>
        <li>✅ Uniwersalny import (Filmweb, Letterboxd, IMDb, CineLog JSON)</li>
        <li>✅ Eksport do JSON, CSV oraz kalendarza iCal</li>
        <li>✅ Asystent AI (własny klucz API w przeglądarce) i kopia zapasowa Google Drive</li>
      `;
    }

    if (cardFlask) {
      cardFlask.style.opacity = "0.55";
      cardFlask.style.filter = "grayscale(50%)";
      cardFlask.style.cursor = "not-allowed";
    }
    if (iconFlask) iconFlask.style.color = "var(--md-sys-color-outline)";
    if (descFlask) descFlask.innerHTML = `<span style="color: var(--md-sys-color-error); font-weight: 600; font-size: 0.72rem;">Wymaga uruchomienia lokalnego backendu (<code>python app.py</code>)</span>`;
    if (btnFlask) {
      btnFlask.disabled = true;
      btnFlask.style.cursor = "not-allowed";
      btnFlask.style.opacity = "0.6";
      btnFlask.innerText = "Niedostępny (Offline)";
    }
  }

  // Reset all mode cards
  [cardFlask, cardDemo, cardClient].forEach(c => {
    if (c) {
      c.style.border = "1px solid var(--md-sys-color-outline-variant)";
      c.style.background = "var(--md-sys-color-surface-container)";
    }
  });

  if (btnDemo) btnDemo.innerText = (currentMode === "demo") ? "✓ Aktywne Demo" : "Załaduj Demo";
  if (btnClient) btnClient.innerText = (currentMode === "client") ? "✓ Aktywny" : "Wybierz";

  if (currentMode === "flask" && cardFlask && isBackendAvailable) {
    cardFlask.style.border = "1.5px solid var(--md-sys-color-success)";
    cardFlask.style.background = "var(--md-sys-color-success-container)";
  } else if (currentMode === "demo" && cardDemo) {
    cardDemo.style.border = "1.5px solid var(--md-sys-color-warning)";
    cardDemo.style.background = "var(--md-sys-color-warning-container)";
  } else if (currentMode === "client" && cardClient) {
    cardClient.style.border = "1.5px solid var(--md-sys-color-info)";
    cardClient.style.background = "var(--md-sys-color-info-container)";
  }

  // Quick Key Setup Guide
  if (guideBox) {
    guideBox.innerHTML = `
      <div style="padding: 12px 14px; border-radius: var(--md-corner-m); background: var(--md-sys-color-surface-container-high); border: 1px solid var(--md-sys-color-outline-variant); font-size: 0.78rem; line-height: 1.55;">
        <div style="font-weight: 700; margin-bottom: 6px; color: var(--md-sys-color-primary); display: flex; align-items: center; gap: 6px;">
          <span class="material-symbols-rounded" style="font-size: 16px;">key</span> Konfiguracja kluczy API:
        </div>
        <div>• <strong>TMDb API (Odkrywaj & Nadchodzące):</strong> Wprowadź klucz w zakładce <em>Chmura & Asystent AI → Klucze API</em>.</div>
        <div>• <strong>OMDb / IMDb API:</strong> Podaj klucz OMDb w tej samej zakładce, aby pobierać oceny IMDb.</div>
        <div>• <strong>Asystent AI & Google Drive:</strong> Skonfiguruj w oknie <em>Chmura & Asystent AI</em>.</div>
      </div>
    `;
  }
}

export function openEnvStatusModal() {
  // Odśwież treść (m.in. pomiar rozmiaru bazy) przy każdym otwarciu modala.
  updateEnvStatusModalContent(state.backendAvailable);
  openModal("m3-sheet-env-status");
}

export function closeEnvStatusModal() {
  closeModal("m3-sheet-env-status");
}

/**
 * Treść okna potwierdzenia: wszystko jest escapowane, a potem przywracane są wyłącznie
 * znaczniki <b>, </b> i <br> (bez atrybutów). Tytuły z biblioteki i dane z API wstawione
 * do treści pozostają więc tekstem.
 * @param {string} message
 * @returns {string} bezpieczny HTML
 */
function sformatujTrescOkna(message) {
  return escapeHtml(message).replace(/&lt;(\/?b|br)&gt;/g, "<$1>");
}

export function showM3ConfirmDialog({
  title = "Czy na pewno?",
  message = "",
  confirmText = "Potwierdź",
  cancelText = "Anuluj",
  icon = "help_outline",
  isDestructive = false
} = {}) {
  return new Promise((resolve) => {
    let dialogEl = document.getElementById("m3-confirm-dialog-modal");
    if (!dialogEl) {
      dialogEl = document.createElement("div");
      dialogEl.id = "m3-confirm-dialog-modal";
      dialogEl.className = "m3-modal-backdrop";
      document.body.appendChild(dialogEl);
    }

    const iconBg = isDestructive ? "var(--md-sys-color-error-container)" : "var(--md-sys-color-primary-container)";
    const iconFg = isDestructive ? "var(--md-sys-color-on-error-container)" : "var(--md-sys-color-on-primary-container)";
    const confirmBtnBg = isDestructive ? "var(--md-sys-color-error)" : "var(--md-sys-color-primary)";
    const confirmBtnFg = isDestructive ? "var(--md-sys-color-on-error)" : "var(--md-sys-color-on-primary)";

    dialogEl.innerHTML = `
      <div class="m3-dialog-card" role="dialog" aria-modal="true">
        <div style="width: 48px; height: 48px; border-radius: var(--md-corner-l); background: ${iconBg}; color: ${iconFg}; display: flex; align-items: center; justify-content: center; margin-bottom: 14px;">
          <span class="material-symbols-rounded" style="font-size: 26px;">${icon}</span>
        </div>
        <h3 class="m3-dialog-title">${escapeHtml(title)}</h3>
        <div class="m3-dialog-message">${sformatujTrescOkna(message)}</div>
        <div class="m3-dialog-actions">
          <button type="button" class="m3-chip" id="m3-dialog-btn-cancel">${escapeHtml(cancelText)}</button>
          <button type="button" class="m3-btn-action-primary" id="m3-dialog-btn-confirm" style="background: ${confirmBtnBg}; color: ${confirmBtnFg}; padding: 10px 22px; font-weight: 700; border-radius: var(--md-corner-full);">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    dialogEl.classList.add("active");

    const closeDialog = (result) => {
      dialogEl.classList.remove("active");
      document.removeEventListener("keydown", onKeyDown);
      resolve(result);
    };

    const cancelBtn = dialogEl.querySelector("#m3-dialog-btn-cancel");
    const confirmBtn = dialogEl.querySelector("#m3-dialog-btn-confirm");

    if (cancelBtn) cancelBtn.onclick = () => closeDialog(false);
    if (confirmBtn) confirmBtn.onclick = () => closeDialog(true);
    dialogEl.onclick = (e) => {
      if (e.target === dialogEl) closeDialog(false);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") closeDialog(false);
      if (e.key === "Enter") closeDialog(true);
    };
    document.addEventListener("keydown", onKeyDown);
    if (confirmBtn) confirmBtn.focus();
  });
}

window.showM3ConfirmDialog = showM3ConfirmDialog;

const SEARCH_DIAG_ERROR_BUFFER = [];
window.addEventListener("error", (e) => {
  SEARCH_DIAG_ERROR_BUFFER.push(`window.error: ${e.message} @ ${(e.filename || "").split("/").pop()}:${e.lineno}`);
  if (SEARCH_DIAG_ERROR_BUFFER.length > 10) SEARCH_DIAG_ERROR_BUFFER.shift();
});
window.addEventListener("unhandledrejection", (e) => {
  const reason = e.reason && e.reason.message ? e.reason.message : String(e.reason);
  SEARCH_DIAG_ERROR_BUFFER.push(`unhandledrejection: ${reason}`);
  if (SEARCH_DIAG_ERROR_BUFFER.length > 10) SEARCH_DIAG_ERROR_BUFFER.shift();
});

function diagLine(outputEl, text) {
  const line = document.createElement("div");
  line.textContent = text;
  outputEl.appendChild(line);
  return line;
}

export async function runSearchDiagnostics() {
  const output = document.getElementById("m3-diag-output");
  if (!output) return;
  output.innerHTML = "";
  output.style.display = "block";

  const appScript = document.querySelector('script[src*="app.min.js?v="]');
  const bundleVersion = appScript ? ((appScript.src.match(/v=([\d.]+)/) || [])[1] || "?") : "?";
  diagLine(output, `1. Wersja bundla: v${bundleVersion}`);
  diagLine(output, `2. UA: ${navigator.userAgent.slice(0, 90)}`);

  const swCtrl = navigator.serviceWorker ? navigator.serviceWorker.controller : null;
  diagLine(output, `3. Service Worker: ${swCtrl ? "aktywny (" + swCtrl.scriptURL.split("/").pop() + ")" : "BRAK (strona nie jest kontrolowana)"}`);

  const tmdbKey = localStorage.getItem("cinelog_tmdb_key") || "";
  const omdbKey = localStorage.getItem("cinelog_omdb_key") || localStorage.getItem("cinelog_imdb_key") || "";
  diagLine(output, `4. Klucz TMDb: ${tmdbKey ? "jest (" + tmdbKey.length + " znaków)" : "BRAK w localStorage"}`);
  diagLine(output, `5. Klucz OMDb: ${omdbKey ? "jest" : "brak"}`);

  try {
    const r = await fetchWithTimeout(`https://api.themoviedb.org/3/authentication?api_key=${encodeURIComponent(tmdbKey)}`, {}, 6000);
    diagLine(output, `6. TMDb authentication: HTTP ${r.status}${r.ok ? " (klucz OK)" : " (KLUCZ ODRZUCONY)"}`);
  } catch (e) {
    diagLine(output, `6. TMDb authentication: BŁĄD SIECI — ${e.name === "AbortError" ? "timeout 6s" : e.message}`);
    return;
  }

  try {
    const q = encodeURIComponent("Kiedy nikt nie patrzy");
    const t0 = performance.now();
    const r = await fetchWithTimeout(`https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(tmdbKey)}&query=${q}&language=pl-PL&include_adult=false`, {}, 8000);
    const ms = Math.round(performance.now() - t0);
    const data = await r.json();
    const first = (data.results || [])[0];
    diagLine(output, `7. TMDb search PL: HTTP ${r.status}, wyników: ${(data.results || []).length}, ${ms}ms${first ? `, pierwszy: "${first.title || first.name}"` : ""}`);
  } catch (e) {
    diagLine(output, `7. TMDb search PL: BŁĄD — ${e.name === "AbortError" ? "timeout 8s" : e.message}`);
  }

  if (SEARCH_DIAG_ERROR_BUFFER.length) {
    diagLine(output, "8. Złapane błędy JS (ostatnie):");
    SEARCH_DIAG_ERROR_BUFFER.slice(-4).forEach((msg) => diagLine(output, `   • ${msg.slice(0, 140)}`));
  } else {
    diagLine(output, "8. Złapane błędy JS: brak");
  }

  if (typeof window.__cinelogDiagnoseSearchFlow === "function") {
    diagLine(output, "--- Symulacja pełnego przepływu ---");
    await window.__cinelogDiagnoseSearchFlow("Kiedy nikt nie patrzy");
  }
}

/**
 * Pusty wynik na liście biblioteki: co nie pasuje i co można z tym zrobić.
 * @param {HTMLElement} grid
 * @param {string} rodzaj "filmów" albo "seriali"
 * @param {string} zapytanie tekst z pola wyszukiwania
 */
export function renderEmptyState(grid, rodzaj, zapytanie) {
  const filtrVod = state.activeVodFilter !== "all";
  const tytul = zapytanie ? `Brak wyników dla „${escapeHtml(zapytanie)}”` : `Brak ${escapeHtml(rodzaj)} w tym widoku`;
  const opis = filtrVod
    ? "Lista jest dodatkowo zawężona filtrem nad biblioteką."
    : zapytanie ? "Sprawdź pisownię albo dodaj ten tytuł do biblioteki." : "Wybierz inną zakładkę albo dodaj nową pozycję.";

  grid.innerHTML = `
    <div class="m3-empty-state">
      <span class="material-symbols-rounded m3-empty-state-icon" aria-hidden="true">search_off</span>
      <h3>${tytul}</h3>
      <p>${opis}</p>
      <div class="m3-empty-state-actions">
        ${zapytanie ? `<button type="button" class="m3-btn-action-primary" data-action="dodaj-szukany"><span class="material-symbols-rounded" aria-hidden="true">add</span><span>Dodaj tytuł</span></button>` : ""}
        ${zapytanie || filtrVod ? `<button type="button" class="m3-chip" data-action="wyczysc-filtry"><span class="material-symbols-rounded" aria-hidden="true">filter_alt_off</span><span>Wyczyść</span></button>` : ""}
      </div>
    </div>
  `;

  grid.querySelector("[data-action='dodaj-szukany']")?.addEventListener("click", () => window.openAddModalWithQuery(zapytanie));
  grid.querySelector("[data-action='wyczysc-filtry']")?.addEventListener("click", () => {
    const pole = document.getElementById("m3-search-input");
    if (pole && pole.value) {
      pole.value = "";
      pole.dispatchEvent(new Event("input"));
    }
    if (filtrVod) document.querySelector('.m3-vod-chip[data-vod="all"]')?.click();
  });
}

const ZAKRES_ZAKLADKI = {
  watched: "w obejrzanych",
  watching: "w trakcie oglądania",
  watchlist: "na liście do obejrzenia",
  favorites: "w ulubionych",
  top_rated: "z oceną 4★ i wyżej",
};

/**
 * Duża liczba nad listą. Rysowanie listy bywa opóźnione (filtr VOD czeka na sieć), więc wynik
 * dla drugiej, niewidocznej już biblioteki jest pomijany.
 * @param {number} liczba
 * @param {"movies"|"shows"} rodzaj
 */
export function pokazLicznikBiblioteki(liczba, rodzaj) {
  const naglowek = document.getElementById("m3-library-headline");
  if (!naglowek || (state.mode || "movies") !== rodzaj) return;

  const filmy = rodzaj === "movies";
  const zakladka = String((filmy ? state.activeMovieTab : state.activeShowTab) || "all").replace(/_shows$/, "");
  const szukane = document.getElementById("m3-search-input")?.value.trim();
  let zakres = ZAKRES_ZAKLADKI[zakladka] || "w bibliotece";
  if (szukane) zakres = "pasuje do wyszukiwania";
  else if (state.activeVodFilter !== "all") zakres += ", z filtrem";

  naglowek.dataset.rodzaj = rodzaj;
  document.getElementById("m3-visible-count").textContent = String(liczba);
  document.getElementById("m3-library-noun").textContent = filmy
    ? odmien(liczba, "film", "filmy", "filmów")
    : odmien(liczba, "serial", "seriale", "seriali");
  document.getElementById("m3-library-context").textContent = zakres;
}

/**
 * Falisty wskaźnik postępu M3 Expressive.
 * @param {number} procent 0–100
 * @param {string} etykieta nazwa dla czytników ekranu
 * @returns {string} HTML
 */
export function falistyPostep(procent, etykieta) {
  const p = Math.min(Math.max(Math.round(Number(procent) || 0), 0), 100);
  return `<div class="m3-wavy-progress ${p === 100 ? "complete" : ""}" role="progressbar" aria-label="${escapeHtml(etykieta)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" style="--postep: ${p}%;"><span class="m3-wavy-progress-active"></span><span class="m3-wavy-progress-track"></span></div>`;
}

/**
 * Strzałki przewijania karuzeli dla myszy i klawiatury (na ekranach dotykowych chowa je CSS).
 * Znikają, gdy wszystko się mieści, a na końcach toru są nieaktywne.
 * @param {HTMLElement} tor przewijany element
 * @param {HTMLElement} naglowek element, na którego końcu staną przyciski
 */
export function dodajStrzalkiKaruzeli(tor, naglowek) {
  const strzalki = document.createElement("div");
  strzalki.className = "m3-carousel-arrows";
  strzalki.hidden = true;

  const [wstecz, dalej] = [["chevron_left", "Przewiń wstecz", -1], ["chevron_right", "Przewiń dalej", 1]].map(([ikona, nazwa, kierunek]) => {
    const przycisk = document.createElement("button");
    przycisk.type = "button";
    przycisk.className = "m3-icon-btn material-symbols-rounded";
    przycisk.textContent = ikona;
    przycisk.setAttribute("aria-label", nazwa);
    przycisk.addEventListener("click", () => {
      const spokojnie = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      tor.scrollBy({ left: kierunek * tor.clientWidth * 0.8, behavior: spokojnie ? "auto" : "smooth" });
    });
    return przycisk;
  });
  strzalki.append(wstecz, dalej);
  naglowek.append(strzalki);

  const odswiez = () => {
    const zapas = tor.scrollWidth - tor.clientWidth;
    strzalki.hidden = zapas <= 1;
    wstecz.disabled = tor.scrollLeft <= 1;
    dalej.disabled = tor.scrollLeft >= zapas - 1;
  };
  tor.addEventListener("scroll", odswiez, { passive: true });
  new ResizeObserver(odswiez).observe(tor);
  new MutationObserver(odswiez).observe(tor, { childList: true });
}
