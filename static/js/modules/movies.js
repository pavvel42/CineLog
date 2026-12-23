// ==========================================================================
// CineLog - Movies Management & Details Modal Module
// ==========================================================================

import { state, getGradientForTitle, saveLocalDatabase, syncWindowAliases, escapeHtml, safeUrl, renderListInChunks, apiFetch, isRealDetail, clientTmdbKey, szukajWTmdbPoStronieKlienta, localTimestamp, getActiveEnvMode, wybierzTrafienieWTmdb, pozycjaDoUsuniecia, oznaczUsuniecie, trybBazyWPamieci, bibliotekaNaSerwerze } from './state.js';
import { showToastNotification, showM3ConfirmDialog, renderEmptyState, pokazLicznikBiblioteki } from './ui.js';
import { updateStats } from './stats.js';
import { getWatchProvidersForTitle, matchVodFilter, ensureVodDataForVisible, getUserLanguage, getCountryDisplayName } from './vod.js';
import { renderCastRail } from './cast.js';

function getItemWatchDate(item, type) {
  if (type === "movie") {
    // user_date to data dodania z wpisów zapisanych przed poprawką (tylko ona była
    // nadawana klientowi) — bez niej takie wpisy sortowały się na końcu listy.
    return item.watch_date || item.follow_date || item.created_at || item.updated_at || item.user_date || "";
  } else {
    if (item.episodes_watched && item.episodes_watched.length > 0) {
      let maxEpDate = "";
      for (const ep of item.episodes_watched) {
        if (ep.created_at && ep.created_at > maxEpDate) {
          maxEpDate = ep.created_at;
        }
      }
      if (maxEpDate) return maxEpDate;
    }
    return item.updated_at || item.created_at || item.follow_date || item.user_date || "";
  }
}

export function sortItems(items, sortMode, type = "movie") {
  return [...items].sort((a, b) => {
    if (sortMode === "default" || sortMode === "watched_desc") {
      const dateA = getItemWatchDate(a, type);
      const dateB = getItemWatchDate(b, type);
      if (dateA && !dateB) return -1;
      if (!dateA && dateB) return 1;
      if (dateA && dateB && dateA !== dateB) {
        return dateB.localeCompare(dateA);
      }
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "watched_asc") {
      const dateA = getItemWatchDate(a, type);
      const dateB = getItemWatchDate(b, type);
      if (dateA && !dateB) return -1;
      if (!dateA && dateB) return 1;
      if (dateA && dateB && dateA !== dateB) {
        return dateA.localeCompare(dateB);
      }
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "title_asc") {
      return (a.title || "").localeCompare(b.title || "", "pl", { sensitivity: "base" });
    }
    if (sortMode === "title_desc") {
      return (b.title || "").localeCompare(a.title || "", "pl", { sensitivity: "base" });
    }
    if (sortMode === "rating_desc") {
      const rA = a.rating !== null && a.rating !== undefined ? a.rating : -1;
      const rB = b.rating !== null && b.rating !== undefined ? b.rating : -1;
      if (rB !== rA) return rB - rA;
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "rating_asc") {
      const rA = a.rating !== null && a.rating !== undefined ? a.rating : 99;
      const rB = b.rating !== null && b.rating !== undefined ? b.rating : 99;
      if (rA !== rB) return rA - rB;
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "year_desc" || sortMode === "release_desc") {
      const yA = a.release_date || (a.release_year ? `${a.release_year}-01-01` : "") || "";
      const yB = b.release_date || (b.release_year ? `${b.release_year}-01-01` : "") || "";
      if (yA && !yB) return -1;
      if (!yA && yB) return 1;
      if (yA && yB && yA !== yB) return yB.localeCompare(yA);
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "year_asc" || sortMode === "release_asc") {
      const yA = a.release_date || (a.release_year ? `${a.release_year}-01-01` : "") || "";
      const yB = b.release_date || (b.release_year ? `${b.release_year}-01-01` : "") || "";
      if (yA && !yB) return -1;
      if (!yA && yB) return 1;
      if (yA && yB && yA !== yB) return yA.localeCompare(yB);
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    if (sortMode === "episodes_desc" || sortMode === "episodes_asc") {
      const liczba = (it) => (it.episodes_watched ? it.episodes_watched.length : 0);
      const epA = liczba(a);
      const epB = liczba(b);
      if (epA !== epB) return sortMode === "episodes_desc" ? epB - epA : epA - epB;
      return (a.title || "").localeCompare(b.title || "", "pl");
    }
    return 0;
  });
}

export async function renderMovies() {
  const grid = document.getElementById("m3-movies-grid");
  if (!grid) return;
  const searchInput = document.getElementById("m3-search-input");
  const searchQuery = searchInput ? searchInput.value.toLowerCase().trim() : "";

  let filtered = (state.movies || []).filter(m => {
    if (!m) return false;
    if (state.activeMovieTab === "watched" && m.status !== "watched") return false;
    if (state.activeMovieTab === "watchlist" && m.status !== "watchlist") return false;
    if (state.activeMovieTab === "favorites" && !m.is_favorite) return false;
    if (state.activeVodFilter === "fav" && !m.is_favorite) return false;
    if (state.activeMovieTab === "top_rated" && (m.rating === null || m.rating < 4)) return false;
    
    if (searchQuery) {
      return m.title && m.title.toLowerCase().includes(searchQuery);
    }
    return true;
  });

  if (state.activeVodFilter !== "all" && state.activeVodFilter !== "fav") {
    await ensureVodDataForVisible(filtered, "movie");
    filtered = filtered.filter(m => matchVodFilter(m.title, "movie"));
  }

  filtered = sortItems(filtered, state.sortMode, "movie");

  pokazLicznikBiblioteki(filtered.length, "movies");

  grid.innerHTML = "";

  if (filtered.length === 0) {
    renderEmptyState(grid, "filmów", searchInput ? searchInput.value.trim() : "");
    return;
  }

  const buildMovieCard = (m) => {
    const card = document.createElement("article");
    card.className = "m3-card";

    let coverHtml = "";
    if (m.poster_url) {
      coverHtml = `
        <img src="${safeUrl(m.poster_url)}" alt="${escapeHtml(m.title)}" loading="lazy">
        <div class="m3-card-cover-fallback" style="background: ${getGradientForTitle(m.title)}; display: none;">${escapeHtml(m.title)}</div>
      `;
    } else {
      coverHtml = `<div class="m3-card-cover-fallback" style="background: ${getGradientForTitle(m.title)}">${escapeHtml(m.title)}</div>`;
    }

    let starsHtml = "";
    for (let i = 1; i <= 5; i++) {
      const active = (m.rating && i <= m.rating) ? "active" : "";
      starsHtml += `<span class="material-symbols-rounded m3-star ${active}" data-val="${i}">star</span>`;
    }

    const isFav = Boolean(m.is_favorite);
    const favActiveClass = isFav ? "is-fav active" : "";
    const favIconStyle = isFav ? "font-variation-settings: 'FILL' 1; color: var(--md-sys-color-favorite);" : "";

    let statusText = "Do obejrzenia";
    let statusColor = "var(--md-sys-color-primary)";
    if (m.status === "watched") {
      statusText = "Obejrzane";
      statusColor = "var(--md-sys-color-success)";
    }

    card.innerHTML = `
      <div class="m3-card-cover">
        ${coverHtml}
        <button class="m3-card-fav-btn ${favActiveClass}" data-uuid="${m.uuid}" title="${isFav ? 'Usuń z ulubionych' : 'Dodaj do ulubionych'}">
          <span class="material-symbols-rounded" style="${favIconStyle}">favorite</span>
        </button>
      </div>
      <div class="m3-card-body">
        <div class="m3-card-title">${escapeHtml(m.title)}</div>
        <div class="m3-card-meta">
          <span>${escapeHtml(m.release_date ? m.release_date.split("-")[0] : (m.release_year || ''))}</span>
          <span class="m3-status-btn" style="cursor: pointer; font-weight: 700; color: ${statusColor}; display: inline-flex; align-items: center; gap: 4px;">
            <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: ${statusColor};"></span>
            ${statusText}
          </span>
        </div>
        <div class="m3-stars" data-uuid="${m.uuid}">
          ${starsHtml}
        </div>
      </div>
    `;

    card.addEventListener("click", () => {
      openMovieDetail(m);
    });

    const coverImg = card.querySelector(".m3-card-cover > img");
    if (coverImg) {
      coverImg.addEventListener("error", () => {
        coverImg.style.display = "none";
        if (coverImg.nextElementSibling) coverImg.nextElementSibling.style.display = "flex";
      });
    }

    const favBtn = card.querySelector(".m3-card-fav-btn");
    favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMovieFavorite(m.uuid, isFav);
    });

    const statusBtn = card.querySelector(".m3-status-btn");
    statusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const nextStatus = m.status === "watched" ? "watchlist" : "watched";
      updateMovieStatus(m.uuid, nextStatus);
    });

    const starSpans = card.querySelectorAll(".m3-star");
    starSpans.forEach(star => {
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        const val = parseInt(star.getAttribute("data-val"), 10);
        const nextVal = m.rating === val ? null : val;
        updateMovieRating(m.uuid, nextVal);
      });
    });

    return card;
  };

  renderListInChunks(grid, filtered, buildMovieCard);
}

/**
 * Rozwiązuje pełne metadane filmu online: backend /api/search_detail,
 * następnie fallbacki klienta (TMDb find/search/detail -> OMDb).
 * @param {object} movie pozycja z biblioteki
 * @returns {Promise<object|null>>} detail lub null gdy nic nie znaleziono
 */
async function resolveMovieDetailOnline(movie) {
    const localTmdbKey = localStorage.getItem("cinelog_tmdb_key") || "";
    const localOmdbKey = localStorage.getItem("cinelog_omdb_key") || localStorage.getItem("cinelog_imdb_key") || "";
    const movieYear = movie.release_year || (movie.release_date ? movie.release_date.split("-")[0] : "");
    const tmdbParam = movie.tmdb_id ? `&tmdb_id=${movie.tmdb_id}` : "";
    const yearParam = movieYear ? `&year=${movieYear}` : "";
    const posterParam = movie.poster_url ? `&poster_url=${encodeURIComponent(movie.poster_url)}` : "";
    const detailFetchUrl = `/api/search_detail?title=${encodeURIComponent(movie.title)}&type=movie&lang=${getUserLanguage()}${tmdbParam}${yearParam}${posterParam}`;


    let detail = null;
    const detailRes = await apiFetch(detailFetchUrl).catch(() => ({ ok: false }));
    if (detailRes && detailRes.ok) {
      const body = await detailRes.json();
      detail = isRealDetail(body) ? body : null;
    }

    // 1. Direct client TMDb lookup
    if (!detail && localTmdbKey) {
      try {
        let resolvedTmdbId = movie.tmdb_id;

        // Lookup by IMDb ID if available
        if (!resolvedTmdbId && movie.imdb_id) {
          try {
            const findRes = await fetch(`https://api.themoviedb.org/3/find/${encodeURIComponent(movie.imdb_id)}?api_key=${encodeURIComponent(localTmdbKey)}&external_source=imdb_id&language=${getUserLanguage()}`);
            if (findRes.ok) {
              const findJson = await findRes.json();
              if (findJson.movie_results && findJson.movie_results.length > 0) {
                resolvedTmdbId = findJson.movie_results[0].id;
                movie.tmdb_id = resolvedTmdbId;
              }
            }
          } catch (e) { console.debug("CineLog: szczegóły filmu: TMDb /find po IMDb ID nie odpowiedział", e); }
        }

        // Lookup by Title + Year
        if (!resolvedTmdbId) {
          const cleanTitle = (movie.title || "").replace(/\s*\([^)]*\)/g, "").trim();
          const queryParams = new URLSearchParams({
            api_key: localTmdbKey,
            query: cleanTitle,
            language: getUserLanguage(),
            include_adult: "false"
          });
          if (movieYear) queryParams.set("year", movieYear);

          const searchRes = await fetch(`https://api.themoviedb.org/3/search/movie?${queryParams.toString()}`);
          if (searchRes.ok) {
            const sData = await searchRes.json();
            // Tylko pewne trafienie (tytuł + rok): pierwszy wynik z wyszukiwania mylił
            // filmy o tym samym tytule (remaki, inne wersje) i podmieniał identyfikator.
            const trafienie = wybierzTrafienieWTmdb(sData.results, movie.title, movieYear || movie.year);
            if (trafienie) {
              resolvedTmdbId = trafienie.id;
              movie.tmdb_id = resolvedTmdbId;
            }
          }
        }

        // Fetch full details with credits & release_dates
        if (resolvedTmdbId) {
          const tmdbRes = await fetch(`https://api.themoviedb.org/3/movie/${resolvedTmdbId}?api_key=${encodeURIComponent(localTmdbKey)}&language=${getUserLanguage()}&append_to_response=credits,release_dates`);
          if (tmdbRes.ok) {
            const tData = await tmdbRes.json();
            let plot = tData.overview || "";
            if (!plot) {
              try {
                const tmdbResEn = await fetch(`https://api.themoviedb.org/3/movie/${resolvedTmdbId}?api_key=${encodeURIComponent(localTmdbKey)}&language=en-US`);
                if (tmdbResEn.ok) {
                  const tDataEn = await tmdbResEn.json();
                  plot = tDataEn.overview || "";
                }
              } catch (e) { console.debug("CineLog: szczegóły filmu: angielski opis z TMDb niedostępny", e); }
            }

            detail = {
              plot: plot || movie.plot || "",
              genre: (tData.genres || []).map(g => g.name).join(", "),
              year: (tData.release_date || movie.release_year || "").substring(0, 4),
              runtime: tData.runtime,
              vote_average: tData.vote_average,
              cast: (tData.credits && tData.credits.cast) ? tData.credits.cast.slice(0, 10).map(c => ({
                id: c.id,
                name: c.name,
                character: c.character,
                profile_url: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
              })) : [],
              directors: (tData.credits && tData.credits.crew) ? tData.credits.crew.filter(c => c.job === "Director").map(c => ({
                id: c.id,
                name: c.name,
                job: "Reżyser",
                profile_url: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null
              })) : []
            };
          }
        }
      } catch (e) { console.debug("CineLog: szczegóły filmu: angielski opis z TMDb niedostępny", e); }
    }

    // 2. Direct client OMDb API fallback
    if ((!detail || !detail.plot) && localOmdbKey) {
      try {
        const cleanTitle = (movie.title || "").replace(/\s*\([^)]*\)/g, "").trim();
        const omdbParam = movie.imdb_id ? `i=${encodeURIComponent(movie.imdb_id)}` : `t=${encodeURIComponent(cleanTitle)}${movieYear ? `&y=${movieYear}` : ''}`;
        const omdbRes = await fetch(`https://www.omdbapi.com/?apikey=${encodeURIComponent(localOmdbKey)}&${omdbParam}&plot=full`);
        if (omdbRes.ok) {
          const omdbData = await omdbRes.json();
          if (omdbData.Response === "True") {
            if (!detail) detail = {};
            if (!detail.plot && omdbData.Plot && omdbData.Plot !== "N/A") detail.plot = omdbData.Plot;
            if (!detail.genre && omdbData.Genre && omdbData.Genre !== "N/A") detail.genre = omdbData.Genre;
            if (!detail.year && omdbData.Year && omdbData.Year !== "N/A") detail.year = omdbData.Year;
            if (!detail.runtime && omdbData.Runtime && omdbData.Runtime !== "N/A") {
              const parsedMins = parseInt(omdbData.Runtime, 10);
              if (!isNaN(parsedMins)) detail.runtime = parsedMins;
            }
            if (!detail.vote_average && omdbData.imdbRating && omdbData.imdbRating !== "N/A") {
              detail.vote_average = parseFloat(omdbData.imdbRating);
            }
            if (!detail.cast || detail.cast.length === 0) {
              if (omdbData.Actors && omdbData.Actors !== "N/A") {
                detail.cast = omdbData.Actors.split(",").map(a => ({ name: a.trim(), character: "Aktor", profile_url: null }));
              }
            }
            if (!detail.directors || detail.directors.length === 0) {
              if (omdbData.Director && omdbData.Director !== "N/A") {
                detail.directors = omdbData.Director.split(",").map(d => ({ name: d.trim(), job: "Reżyser", profile_url: null }));
              }
            }
          }
        }
      } catch (e) { console.debug("CineLog: szczegóły filmu: OMDb niedostępny", e); }
    }

  return detail;
}

function renderMovieDetailHeader(movie) {
  document.getElementById("m3-detail-title").innerText = movie.title;
  document.getElementById("m3-detail-meta").innerText = `${movie.release_date ? movie.release_date.split("-")[0] : 'Film'} • Film kinowy`;
  document.getElementById("m3-detail-plot").innerText = "Wczytywanie szczegółów filmu...";

  const badgesRow = document.getElementById("m3-detail-badges-row");
  if (badgesRow) {
    badgesRow.innerHTML = "";
    const y = movie.release_year || (movie.release_date ? movie.release_date.split("-")[0] : null);
    if (y) badgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">calendar_today</span> ${y}</span>`;
    if (movie.watch_date && movie.status === "watched") {
      const formattedDate = movie.watch_date.split(" ")[0];
      badgesRow.innerHTML += `<span class="m3-meta-badge highlight" title="Data oznaczenia jako obejrzany: ${movie.watch_date}"><span class="material-symbols-rounded" style="font-size: 13px;">visibility</span> Obejrzano: ${formattedDate}</span>`;
    }
  }
  return badgesRow;
}

function renderMovieDetailPoster(movie) {
  const imgEl = document.getElementById("m3-detail-img");
  if (movie.poster_url) {
    imgEl.src = movie.poster_url;
    imgEl.style.display = "block";
  } else {
    imgEl.style.display = "none";
  }
}

function initMovieFavoriteButton(movie) {
  const favBtn = document.getElementById("m3-detail-fav-btn");
  if (!favBtn) return;
  const updateFavBtnUI = () => {
    const isFav = Boolean(movie.is_favorite);
    favBtn.className = `m3-card-fav-btn ${isFav ? 'is-fav active' : ''}`;
    favBtn.innerHTML = `<span class="material-symbols-rounded" style="${isFav ? 'font-variation-settings: \'FILL\' 1; color: var(--md-sys-color-favorite);' : ''}">favorite</span>`;
    favBtn.title = isFav ? "Usuń z ulubionych" : "Dodaj do ulubionych";
  };
  updateFavBtnUI();
  favBtn.onclick = async () => {
    // Stan zmienia wyłącznie toggleMovieFavorite; arkusz tylko go odczytuje. Wcześniej pole
    // było odwracane tu drugi raz (arkusz trzyma ten sam obiekt co biblioteka) i serce gasło.
    const zapis = toggleMovieFavorite(movie.uuid, Boolean(movie.is_favorite), movie);
    updateFavBtnUI();
    await zapis; // serwer mógł odrzucić zapis — wtedy zmiana jest już cofnięta
    updateFavBtnUI();
  };
}

function initMovieStatusButtons(movie, btnWatched, btnWatchlist, starsContainer) {
  const updateStatusUI = () => {
    if (movie.status === "watched") {
      btnWatched.classList.add("active");
      btnWatchlist.classList.remove("active");
      starsContainer.style.opacity = "1";
      starsContainer.style.pointerEvents = "auto";
      starsContainer.title = "Kliknij gwiazdkę, aby ocenić film (1-5★)";
    } else {
      btnWatchlist.classList.add("active");
      btnWatched.classList.remove("active");
      starsContainer.style.opacity = "0.35";
      starsContainer.style.pointerEvents = "none";
      starsContainer.title = "Oznacz film jako obejrzany, aby wystawić ocenę";
    }
  };

  btnWatched.onclick = () => {
    if (movie.status !== "watched") {
      updateMovieStatus(movie.uuid, "watched");
      // Arkusz może trzymać starszą kopię wpisu (synchronizacja podmienia bibliotekę).
      Object.assign(movie, znajdzFilm(movie.uuid), { status: "watched" });
      updateStatusUI();
      renderMovieRatingStars(movie, starsContainer);
      renderMovies();
      updateStats();
    }
  };

  btnWatchlist.onclick = () => {
    if (movie.status !== "watchlist") {
      updateMovieStatus(movie.uuid, "watchlist", { wyczyscOcene: Boolean(movie.rating) });
      movie.status = "watchlist";
      movie.rating = null;
      openMovieDetail(movie);
      renderMovies();
      updateStats();
    }
  };

  updateStatusUI();
}

function initMovieDeleteButton(movie) {
  const deleteBtn = document.getElementById("m3-detail-delete-btn");
  if (!deleteBtn) return;
  deleteBtn.onclick = async () => {
    const confirmed = await showM3ConfirmDialog({
      title: "Usunąć film z biblioteki?",
      message: `Czy na pewno chcesz usunąć film <b>"${movie.title}"</b>? Ta operacja usunie go z Twojej kolekcji.`,
      confirmText: "Usuń film",
      cancelText: "Anuluj",
      icon: "delete_forever",
      isDestructive: true
    });
    if (!confirmed) return;
    await deleteMovie(movie);
  };
}

function renderMovieRatingStars(movie, starsContainer) {
  starsContainer.innerHTML = "";
  for (let i = 1; i <= 5; i++) {
    const active = (movie.status === "watched" && movie.rating && i <= movie.rating) ? "active" : "";
    const star = document.createElement("span");
    star.className = `material-symbols-rounded m3-star ${active}`;
    star.innerText = "star";
    star.addEventListener("click", () => {
      if (movie.status !== "watched") return;
      const nextRating = movie.rating === i ? null : i;
      updateMovieRating(movie.uuid, nextRating);
      movie.rating = nextRating;
      openMovieDetail(movie);
      renderMovies();
    });
    starsContainer.appendChild(star);
  }
}

function showMovieDetailVodChrome(movie) {
  const regionEl = document.getElementById("m3-detail-vod-region");
  if (regionEl) regionEl.innerText = getCountryDisplayName(state.userVodCountry);

  const refs = {
    vodLoading: document.getElementById("m3-detail-vod-loading"),
    vodResults: document.getElementById("m3-detail-vod-results"),
    boxFlat: document.getElementById("m3-vod-box-flatrate"),
    boxRent: document.getElementById("m3-vod-box-rent"),
    boxFree: document.getElementById("m3-vod-box-free"),
    boxEmpty: document.getElementById("m3-vod-box-empty")
  };

  refs.vodLoading.style.display = "flex";
  refs.vodResults.style.display = "none";
  refs.boxFlat.style.display = "none";
  refs.boxRent.style.display = "none";
  document.getElementById("m3-sheet-movie-detail").classList.add("active");

  const rematchBtn = document.getElementById("m3-detail-rematch-btn");
  if (rematchBtn) {
    rematchBtn.onclick = () => {
      openMovieRematchPicker(movie);
    };
  }

  return refs;
}

function renderMovieDetailEnrichment(detail, movie, badgesRow) {
  if (detail.plot) document.getElementById("m3-detail-plot").innerText = detail.plot;
  else if (movie.plot) document.getElementById("m3-detail-plot").innerText = movie.plot;
  else document.getElementById("m3-detail-plot").innerText = "Brak szczegółowego opisu filmu.";

  if (detail.genre) document.getElementById("m3-detail-meta").innerText = `${detail.year || ''} • ${detail.genre}`;

  if (badgesRow) {
    badgesRow.innerHTML = "";
    const y = detail.year || movie.release_year || (movie.release_date ? movie.release_date.split("-")[0] : null);
    if (y) badgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">calendar_today</span> ${y}</span>`;
    if (detail.runtime) {
      const hrs = Math.floor(detail.runtime / 60);
      const mins = detail.runtime % 60;
      const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins} min`;
      badgesRow.innerHTML += `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 13px;">schedule</span> ${timeStr}</span>`;
    }
    if (detail.vote_average && detail.vote_average > 0) {
      badgesRow.innerHTML += `<span class="m3-meta-badge tmdb-score"><span class="material-symbols-rounded" style="font-size: 13px;">star</span> ${detail.vote_average.toFixed(1)}</span>`;
    }
    if (detail.genre) {
      const firstGenre = detail.genre.split(",")[0].trim();
      badgesRow.innerHTML += `<span class="m3-meta-badge highlight">${firstGenre}</span>`;
    }
  }

  const castSection = document.getElementById("m3-detail-cast-section");
  if (castSection) {
    if (detail.cast && detail.cast.length > 0) {
      renderCastRail("m3-detail-cast-rail", detail.cast, detail.directors);
      castSection.style.display = "block";
    } else {
      castSection.style.display = "none";
    }
  }
}

function renderMoviePlotFallback(movie) {
  if (movie.plot) document.getElementById("m3-detail-plot").innerText = movie.plot;
  else document.getElementById("m3-detail-plot").innerText = "Brak szczegółowego opisu.";
}

function renderMovieVodResults(vodData, refs) {
  const { vodLoading, vodResults, boxFlat, boxRent, boxFree, boxEmpty } = refs;

  vodLoading.style.display = "none";
  vodResults.style.display = "flex";

  const flatrates = vodData.flatrate || [];
  const rents = [...(vodData.rent || []), ...(vodData.buy || [])];
  const uniqueRents = [];
  const seen = new Set();
  rents.forEach(r => {
    if (!seen.has(r.name)) {
      seen.add(r.name);
      uniqueRents.push(r);
    }
  });
  const frees = vodData.free || [];

  const renderLogos = (containerId, list) => {
    const cont = document.getElementById(containerId);
    cont.innerHTML = "";
    list.forEach(p => {
      const badge = document.createElement("div");
      badge.className = "m3-vod-logo-badge";
      badge.title = p.name;
      badge.innerHTML = `
        ${p.logo_url ? `<img src="${escapeHtml(safeUrl(p.logo_url))}" alt="${escapeHtml(p.name)}">` : `<span class="material-symbols-rounded" style="font-size: 18px;">movie</span>`}
        <span>${escapeHtml(p.name)}</span>
      `;
      cont.appendChild(badge);
    });
  };

  let hasAny = false;
  if (flatrates.length > 0) {
    boxFlat.style.display = "block";
    renderLogos("m3-vod-logos-flatrate", flatrates);
    hasAny = true;
  }
  if (uniqueRents.length > 0) {
    boxRent.style.display = "block";
    renderLogos("m3-vod-logos-rent", uniqueRents);
    hasAny = true;
  }
  if (frees.length > 0) {
    boxFree.style.display = "block";
    renderLogos("m3-vod-logos-free", frees);
    hasAny = true;
  }

  if (!hasAny) {
    boxEmpty.style.display = "block";
  } else {
    boxEmpty.style.display = "none";
  }

  const jwBtn = document.getElementById("m3-btn-justwatch-link");
  if (jwBtn) {
    if (vodData && vodData.link) {
      jwBtn.href = vodData.link;
      jwBtn.style.display = "inline-flex";
    } else {
      jwBtn.style.display = "none";
    }
  }
}

export async function openMovieDetail(movie) {
  filmWArkuszu = movie;
  const badgesRow = renderMovieDetailHeader(movie);
  renderMovieDetailPoster(movie);
  initMovieFavoriteButton(movie);

  const btnWatched = document.getElementById("m3-detail-btn-watched");
  const btnWatchlist = document.getElementById("m3-detail-btn-watchlist");
  const starsContainer = document.getElementById("m3-detail-stars");

  initMovieStatusButtons(movie, btnWatched, btnWatchlist, starsContainer);
  initMovieDeleteButton(movie);
  renderMovieRatingStars(movie, starsContainer);

  const vodRefs = showMovieDetailVodChrome(movie);

  try {
    const [detail, vodData] = await Promise.all([
      resolveMovieDetailOnline(movie),
      getWatchProvidersForTitle(movie.title, "movie", movie.tmdb_id)
    ]);

    if (detail) {
      renderMovieDetailEnrichment(detail, movie, badgesRow);
    } else {
      renderMoviePlotFallback(movie);
    }

    renderMovieVodResults(vodData, vodRefs);

  } catch (err) {
    console.warn("Error rendering VOD detail:", err);
    renderMoviePlotFallback(movie);
    vodRefs.vodLoading.style.display = "none";
    vodRefs.vodResults.style.display = "flex";
  }
}

/**
 * Przełącza „ulubione" filmu: biblioteka w pamięci, zapis lokalny, serwer (tryb Flask).
 * @param {string} uuid
 * @param {boolean} currentFav stan sprzed kliknięcia
 * @param {object} [widok] obiekt pokazywany w arkuszu, gdy nie jest wpisem biblioteki (dostaje ten sam stan)
 */
async function toggleMovieFavorite(uuid, currentFav, widok = null) {
  const nextFav = !currentFav;
  const found = state.movies.find(m => m.uuid === uuid || m.id === uuid || String(m.tmdb_id) === String(uuid));
  const ustaw = (wartosc) => {
    if (found) found.is_favorite = wartosc;
    if (widok && widok !== found) widok.is_favorite = wartosc;
  };
  ustaw(nextFav);
  renderMovies();
  updateStats();
  saveLocalDatabase();

  if (window.location.protocol !== "file:" && !window.location.hostname.includes("github.io")) {
    try {
      await apiFetch(`/api/movies/${encodeURIComponent(uuid)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_favorite: nextFav })
      });
    } catch (e) {
      if (getActiveEnvMode() === "flask") {
        // Backend istnieje, a zapisu nie przyjął: cofamy optymistyczną zmianę,
        // żeby UI nie pokazywało stanu, którego serwer nie ma.
        ustaw(currentFav);
        renderMovies();
        updateStats();
        saveLocalDatabase();
        showToastNotification("Nie udało się zapisać zmiany na serwerze.", "error");
      } else {
        // Tryb klienta / demo (brak backendu, GitHub Pages, offline): zmiana została
        // zapisana lokalnie i taka ma zostać — to normalny tryb pracy, nie błąd.
        console.warn("Zapis ulubionych filmu nieudany (sieć):", e);
      }
    }
  }
}

/** Film pokazany w arkuszu szczegółów (arkusz jest jeden, zawartość się zmienia). */
let filmWArkuszu = null;

const znajdzFilm = (uuid) => state.movies.find(m => m.uuid === uuid || m.id === uuid || String(m.tmdb_id) === String(uuid));

/** Wpisuje pola do wpisu biblioteki; `undefined` oznacza, że wpis tego pola nie miał. */
function ustawPola(film, pola) {
  for (const [pole, wartosc] of Object.entries(pola)) {
    if (wartosc === undefined) delete film[pole];
    else film[pole] = wartosc;
  }
}

/**
 * Zmienia pola filmu: biblioteka w pamięci, zapis lokalny (i Dysk), serwer w trybie Flask.
 * @param {string} uuid
 * @param {object} zmiany nowe wartości pól
 * @param {{komunikat: string, blad: string, moznaCofnac?: boolean}} opcje
 *   moznaCofnac: komunikat dostaje przycisk „Cofnij”, który przywraca poprzednie wartości tych pól
 */
async function zmienFilm(uuid, zmiany, { komunikat, blad, moznaCofnac = false }) {
  const film = znajdzFilm(uuid);
  // Kopia sprzed zmiany: dla „Cofnij” i na wypadek, gdy serwer odrzuci zapis.
  const poprzednie = film ? Object.fromEntries(Object.keys(zmiany).map(pole => [pole, film[pole]])) : null;
  const zastosuj = (pola) => {
    if (film) ustawPola(film, pola);
    renderMovies();
    updateStats();
    saveLocalDatabase();
  };
  zastosuj(zmiany);
  showToastNotification(komunikat, "success", moznaCofnac && poprzednie ? {
    etykieta: "Cofnij",
    wykonaj: () => {
      zmienFilm(uuid, poprzednie, { komunikat: "Cofnięto zmianę.", blad });
      const arkusz = document.getElementById("m3-sheet-movie-detail");
      const aktualny = znajdzFilm(uuid);
      if (aktualny && filmWArkuszu?.uuid === aktualny.uuid && arkusz?.classList.contains("active")) openMovieDetail(aktualny);
    },
  } : null);

  if (window.location.protocol !== "file:" && !window.location.hostname.includes("github.io")) {
    try {
      await apiFetch(`/api/movies/${encodeURIComponent(uuid)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(zmiany, (_, wartosc) => (wartosc === undefined ? null : wartosc))
      });
    } catch (e) {
      if (getActiveEnvMode() === "flask") {
        // Backend istnieje, a zapisu nie przyjął: cofamy optymistyczną zmianę.
        zastosuj(poprzednie || {});
        showToastNotification(blad, "error");
      } else {
        // Tryb klienta / demo: zmiana zostaje lokalnie.
        console.warn("Zapis filmu nieudany (sieć):", e);
      }
    }
  }
}

// Seans zdjęty przed chwilą z „Obejrzane”: szybki powrót to cofnięcie pomyłki, a nie nowy seans.
const CZAS_NA_POWROT_MS = 10 * 60 * 1000;
// W localStorage, żeby przetrwać odświeżenie strony. Tylko na tym urządzeniu: nie jedzie na Dysk.
const KLUCZ_ZDJETYCH_SEANSOW = "cinelog_zdjete_seanse";

/** @returns {Map<string, {ocena?: number|null, data?: string, czas: number}>} wpisy, na które jest jeszcze czas */
function wczytajZdjeteSeanse() {
  let zapis = null;
  try {
    zapis = JSON.parse(localStorage.getItem(KLUCZ_ZDJETYCH_SEANSOW) || "{}");
  } catch (e) {
    console.warn("Uszkodzony zapis zdjętych seansów, pomijam:", e);
  }
  return new Map(Object.entries(zapis || {}).filter(([, seans]) => seans && Date.now() - seans.czas < CZAS_NA_POWROT_MS));
}

function zapiszZdjeteSeanse(seanse) {
  try {
    if (seanse.size) localStorage.setItem(KLUCZ_ZDJETYCH_SEANSOW, JSON.stringify(Object.fromEntries(seanse)));
    else localStorage.removeItem(KLUCZ_ZDJETYCH_SEANSOW);
  } catch (e) {
    // Pełna pamięć przeglądarki nie może zablokować samej zmiany statusu.
    console.warn("Nie udało się zapamiętać zdjętego seansu:", e);
  }
}

function zapamietajSeans(film) {
  if (!film.rating && !film.watch_date) return;
  const seanse = wczytajZdjeteSeanse();
  seanse.set(film.uuid, { ocena: film.rating, data: film.watch_date, czas: Date.now() });
  zapiszZdjeteSeanse(seanse);
}

/** Oddaje zapamiętany seans tylko raz: po „Cofnij” kolejne „Obejrzane” oznacza już nowy seans. */
function odbierzSeans(film) {
  const seanse = wczytajZdjeteSeanse();
  const seans = seanse.get(film.uuid) || null;
  seanse.delete(film.uuid);
  zapiszZdjeteSeanse(seanse);
  return seans;
}

function opisSeansu({ ocena, data }) {
  const [rok, miesiac, dzien] = String(data || "").slice(0, 10).split("-");
  const czesci = ["obejrzane", ocena ? `${ocena}★` : "", dzien ? `${dzien}.${miesiac}.${rok}` : ""].filter(Boolean);
  return `Przywrócono: ${czesci.join(", ")}`;
}

/**
 * @param {string} uuid
 * @param {"watched"|"watchlist"} status
 * @param {{wyczyscOcene?: boolean}} [opcje]
 */
function updateMovieStatus(uuid, status, { wyczyscOcene = false } = {}) {
  const film = znajdzFilm(uuid);
  const zmiany = { status };
  if (film && film.status === "watched" && status !== "watched") zapamietajSeans(film);
  const przywracany = film && status === "watched" ? odbierzSeans(film) : null;
  if (przywracany) {
    zmiany.watch_date = przywracany.data;
    if (przywracany.ocena) zmiany.rating = przywracany.ocena;
  } else if (status === "watched") {
    // Data obejrzenia jest odświeżana przy KAŻDYM oznaczeniu jako obejrzany (poza powrotem wyżej).
    // Warunek "tylko gdy pusta" zostawiał stare daty z importu TVTime, więc film
    // oznaczony dzisiaj nadal sortował się według daty sprzed lat.
    zmiany.watch_date = localTimestamp();
  }
  if (wyczyscOcene) zmiany.rating = null;
  const komunikatObejrzane = przywracany ? opisSeansu(przywracany) : "Oznaczono jako obejrzane! 🎉";
  return zmienFilm(uuid, zmiany, {
    komunikat: status === "watched" ? komunikatObejrzane : "Przeniesiono na listę „Do obejrzenia”.",
    blad: "Nie udało się zapisać zmiany statusu na serwerze.",
    moznaCofnac: true,
  });
}

function updateMovieRating(uuid, rating) {
  return zmienFilm(uuid, { rating }, {
    komunikat: rating ? `Oceniono na ${rating}★` : "Usunięto ocenę.",
    blad: "Nie udało się zapisać oceny na serwerze.",
    moznaCofnac: Boolean(znajdzFilm(uuid)?.rating), // pierwsza ocena niczego nie nadpisuje
  });
}

async function deleteMovie(itemOrUuid) {
  const isObj = typeof itemOrUuid === "object" && itemOrUuid !== null;
  const targetUuid = isObj ? itemOrUuid.uuid : itemOrUuid;
  const targetId = isObj ? itemOrUuid.id : itemOrUuid;
  const targetTmdb = isObj ? itemOrUuid.tmdb_id : null;

  const usuwane = state.movies.filter(m => pozycjaDoUsuniecia(m, itemOrUuid));
  state.movies = state.movies.filter(m => !usuwane.includes(m));
  // Ślad po usunięciu jedzie na Dysk: bez niego pozycja wracała z drugiego urządzenia.
  if (trybBazyWPamieci() === "client") usuwane.forEach(m => oznaczUsuniecie(m, "movie"));

  saveLocalDatabase();
  syncWindowAliases();
  updateStats();
  renderMovies();

  const sheet = document.getElementById("m3-sheet-movie-detail");
  if (sheet) sheet.classList.remove("active");

  showToastNotification("Film został usunięty z biblioteki.", "info");

  const backendId = targetUuid || targetId || targetTmdb;
  // Tylko biblioteka serwera jest usuwana na serwerze. W trybie klienta nieudane usunięcie
  // „odświeżało listę z serwera”, czyli podmieniało bibliotekę użytkownika cudzą.
  if (backendId && trybBazyWPamieci() === "flask") {
    try {
      await apiFetch(`/api/movies/${encodeURIComponent(backendId)}`, { method: "DELETE" });
    } catch (err) {
      // Usunięcie na serwerze nie powiodło się: odświeżamy listę z backendu,
      // żeby lokalny stan nie udawał, że zapis się udał.
      showToastNotification("Nie udało się usunąć filmu na serwerze. Odświeżam listę.", "error");
      try {
        const res = await apiFetch("/api/movies");
        state.movies = await res.json();
        saveLocalDatabase(true);
        updateStats();
        renderMovies();
      } catch (refreshErr) { console.warn("CineLog: nie udało się odświeżyć listy filmów z serwera", refreshErr); }
    }
  }
}

function openMovieRematchPicker(movie) {
  openRematchPicker(movie, "movie");
}

export async function openRematchPicker(item, itemType = "movie") {
  if (itemType === "movie") {
    const movieSheet = document.getElementById("m3-sheet-movie-detail");
    if (movieSheet) movieSheet.classList.remove("active");
  } else {
    const showSheet = document.getElementById("m3-sheet-episodes");
    if (showSheet) showSheet.classList.remove("active");
  }

  const sheetRematch = document.getElementById("m3-sheet-rematch");
  const titleEl = document.getElementById("m3-rematch-title");
  const inputEl = document.getElementById("m3-rematch-search-input");
  const loadingEl = document.getElementById("m3-rematch-loading");
  const resultsContainer = document.getElementById("m3-rematch-results-list");
  const closeBtn = document.getElementById("m3-rematch-close-btn");
  const searchBtn = document.getElementById("m3-rematch-search-btn");

  const cleanTitle = (item.title || "").replace(/\s*\([^)]*\)/g, "").trim();
  titleEl.innerText = `Zmień wersję: ${item.title}`;
  inputEl.value = cleanTitle;
  resultsContainer.innerHTML = "";
  loadingEl.style.display = "flex";

  closeBtn.onclick = () => {
    sheetRematch.classList.remove("active");
    if (itemType === "movie") {
      openMovieDetail(item);
    } else if (window.openEpisodeTracker) {
      window.openEpisodeTracker(item);
    }
  };

  const doSearch = async (query) => {
    if (!query) return;
    loadingEl.style.display = "flex";
    resultsContainer.innerHTML = "";

    let results = [];

    try {
      const typeParam = itemType === "series" ? "series" : "movie";
      let data = null;
      try {
        const res = await apiFetch(`/api/search_preview?q=${encodeURIComponent(query)}&type=${typeParam}&lang=${getUserLanguage()}`);
        data = await res.json().catch(() => null);
      } catch (err) {
        // Backend niedostępny (tryb demo, offline) — niżej szukamy kluczem z przeglądarki.
        console.warn("Podgląd wersji z backendu nie odpowiedział:", err);
      }

      results = (data && (data.results || (data.item ? [data.item] : []))) || [];

      // Backend bez klucza odpowiada `needs_key` (prośba o klucz, nie dane) i nie zna
      // innych wersji — a użytkownik może mieć własny klucz TMDb. Wtedy szukamy nim
      // wprost u dostawcy, zamiast pokazywać „brak innych wersji”.
      if (results.length === 0 && (!data || data.needs_key || data.key_rejected)) {
        const wynikiKlienta = await szukajWTmdbPoStronieKlienta(query, typeParam, getUserLanguage());
        if (wynikiKlienta && wynikiKlienta.length) results = wynikiKlienta;
      }

      loadingEl.style.display = "none";

      if (results.length === 0) {
        // Backend bez klucza nie zna innych wersji, a klient nie ma czym szukać —
        // powiedzmy to wprost, zamiast sugerować, że innych wersji nie ma.
        const backendBezKlucza = data && (data.needs_key || data.key_rejected) && !clientTmdbKey();
        resultsContainer.innerHTML = backendBezKlucza
          ? `<div style="padding: 16px; text-align: center; color: var(--md-sys-color-on-surface-variant); font-size: 0.85rem;">Wyszukiwanie innych wersji wymaga klucza TMDb — dodaj go w sekcji „Klucze API”.</div>`
          : `<div style="padding: 16px; text-align: center; color: var(--md-sys-color-on-surface-variant); font-size: 0.85rem;">Brak innych wersji pasujących do "${query}".</div>`;
        return;
      }

    results.forEach(it => {
      const card = document.createElement("div");
      const pUrl = it.poster_url || "";
      const yearStr = it.year || (it.release_date ? it.release_date.split("-")[0] : "");
      const isCurrentMatch = (it.tmdb_id && item.tmdb_id && String(it.tmdb_id) === String(item.tmdb_id)) || (it.poster_url && item.poster_url && it.poster_url === item.poster_url);
        card.className = `m3-rematch-card ${isCurrentMatch ? 'is-active-match' : ''}`;

        card.innerHTML = `
          <div class="m3-rematch-poster">
            ${pUrl ? `<img src="${escapeHtml(safeUrl(pUrl))}" alt="${escapeHtml(it.title)}" loading="lazy">` : `<span class="material-symbols-rounded" style="font-size: 26px; color: var(--md-sys-color-on-surface-variant);">${itemType === 'series' ? 'tv' : 'movie'}</span>`}
          </div>
          <div class="m3-rematch-body">
            <div class="m3-rematch-title-row">
              <span class="m3-rematch-card-title">${escapeHtml(it.title)}</span>
              ${isCurrentMatch ? `<span class="m3-meta-badge highlight" style="font-size: 0.6875rem; padding: 2px 8px;"><span class="material-symbols-rounded" style="font-size: 13px;">check_circle</span> Aktualna wersja</span>` : ''}
            </div>
            <div class="m3-rematch-badges-row">
              ${yearStr ? `<span class="m3-meta-badge"><span class="material-symbols-rounded" style="font-size: 12px;">calendar_today</span> ${yearStr}</span>` : ''}
              ${it.original_title && it.original_title !== it.title ? `<span class="m3-meta-badge">${escapeHtml(it.original_title)}</span>` : ''}
              ${it.vote_average && it.vote_average > 0 ? `<span class="m3-meta-badge tmdb-score"><span class="material-symbols-rounded" style="font-size: 12px;">star</span> ${Number(it.vote_average).toFixed(1)}</span>` : ''}
            </div>
            <p class="m3-rematch-plot">${escapeHtml(it.overview || it.plot || 'Brak opisu fabuły w bazie TMDb.')}</p>
          </div>
          <button type="button" class="m3-rematch-select-btn ${isCurrentMatch ? 'is-current' : ''}">
            <span class="material-symbols-rounded" style="font-size: 16px;">${isCurrentMatch ? 'check' : 'sync'}</span>
            <span>${isCurrentMatch ? 'Wybrana' : 'Wybierz'}</span>
          </button>
        `;

        card.addEventListener("click", async () => {
          const payload = {
            title: it.title,
            poster_url: it.poster_url || item.poster_url,
            release_date: it.release_date || item.release_date,
            tmdb_id: it.tmdb_id || it.id
          };

          const applyRematch = (updated) => {
            Object.assign(item, updated);
            sheetRematch.classList.remove("active");

            if (itemType === "series") {
              if (window.renderShows) window.renderShows();
              updateStats();
              if (window.openEpisodeTracker) window.openEpisodeTracker(item);
            } else {
              renderMovies();
              updateStats();
              openMovieDetail(item);
            }
            showToastNotification(`Zaktualizowano wersję ${itemType === "series" ? "serialu" : "filmu"}: "${item.title}" (${yearStr})! ✨`);
            saveLocalDatabase();
          };

          let saved = false;
          if (bibliotekaNaSerwerze()) {
            try {
              const endpoint = itemType === "series" ? `/api/shows/${item.uuid}` : `/api/movies/${item.uuid}`;
              const updateRes = await apiFetch(endpoint, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
              });
              applyRematch(await updateRes.json());
              saved = true;
            } catch (err) {
              console.error("Error saving rematch:", err);
              showToastNotification("Nie udało się zapisać nowej wersji na serwerze.", "error");
            }
          }

          if (!saved) {
            // Tryb klienta / demo / brak serwera: aktualizacja w przeglądarce.
            applyRematch(payload);
          }
        });

        resultsContainer.appendChild(card);
      });
    } catch (e) {
      console.error("Error executing rematch search:", e);
      loadingEl.style.display = "none";
      // Błąd backendu (apiFetch rzuca przy statusie innym niż 2xx): ten sam komunikat co wcześniej przy !res.ok.
      resultsContainer.innerHTML = `<div style="padding: 16px; text-align: center; color: var(--md-sys-color-on-surface-variant); font-size: 0.85rem;">Nie znaleziono pozycji w TMDb.</div>`;
    }
  };

  searchBtn.onclick = () => doSearch(inputEl.value.trim());
  inputEl.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      doSearch(inputEl.value.trim());
    }
  };

  sheetRematch.classList.add("active");
  doSearch(cleanTitle);
}

window.openMovieDetail = openMovieDetail;
window.renderMovies = renderMovies;
