(() => {
  "use strict";

  const FACILITIES_URL = "data/facilities.json";
  const MANIFEST_URL = "data/data_manifest.json";
  const MOBILE_BREAKPOINT = 768;
  const DEFAULT_MAP_CENTER = [39.8283, -98.5795];
  const DEFAULT_MAP_ZOOM = 4;

  const state = {
    facilities: [],
    facilityIndex: [],
    filtered: [],
    manifest: null,
    map: null,
    highStressLayer: null,
    standardLayer: null,
    layerControl: null,
    autocompleteResults: [],
    autocompleteActiveIndex: -1,
    filters: {
      query: "",
      state: "all",
      tier: "all",
      jurisdiction: "all",
      psych: "all",
      minOccupancy: 0,
      programs: "all",
      minPrea: 0,
    },
  };

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatNumber(num) {
    return Number(num).toLocaleString("en-US");
  }

  function formatTitleCase(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function computeRadius(population) {
    return Math.max(4, Math.sqrt(Math.max(0, Number(population) || 0)) * 0.1);
  }

  function showError(message) {
    const banner = document.getElementById("status-banner");
    if (!banner) return;
    banner.textContent = message;
    banner.classList.remove("is-hidden");
  }

  function renderManifest(manifest) {
    const total = manifest.total_facilities;
    const highCount = manifest.tier_counts.high_stress;
    const standardCount = manifest.tier_counts.standard;

    const subtitleEl = document.getElementById("manifest-subtitle");
    if (subtitleEl) {
      subtitleEl.textContent = `${formatNumber(total)} Mapped Facilities \u00b7 BJS CSFCF & PREA Dataset (v${manifest.dataset_version})`;
    }

    const countsEl = document.getElementById("manifest-counts");
    if (countsEl) {
      countsEl.textContent = `${formatNumber(total)} Mapped (${formatNumber(highCount)} High Stress, ${formatNumber(standardCount)} Standard)`;
    }

    const legendHighEl = document.getElementById("legend-high-label");
    if (legendHighEl) {
      legendHighEl.textContent = `High Stress (${formatNumber(highCount)})`;
    }

    const legendStdEl = document.getElementById("legend-standard-label");
    if (legendStdEl) {
      legendStdEl.textContent = `Standard Facility (${formatNumber(standardCount)})`;
    }

    const tierSelect = document.getElementById("filter-tier");
    if (tierSelect) {
      const highOpt = tierSelect.querySelector('option[value="high_stress"]');
      const stdOpt = tierSelect.querySelector('option[value="standard"]');
      if (highOpt) highOpt.textContent = `High Stress (${formatNumber(highCount)})`;
      if (stdOpt) stdOpt.textContent = `Standard (${formatNumber(standardCount)})`;
    }

    const methodologyEl = document.getElementById("manifest-methodology-body");
    if (methodologyEl) {
      const sourcesHtml = (manifest.sources || [])
        .map(
          (src) => `
          <li>
            <span class="provenance-meta-label">${escapeHtml(src.short_name)}</span>
            <span class="provenance-meta-value">${escapeHtml(src.name)}</span>
            <span class="provenance-meta-value"><strong>Vintage:</strong> ${escapeHtml(src.vintage)}</span>
          </li>`
        )
        .join("");

      const notes = manifest.methodology_notes || {};
      methodologyEl.innerHTML = `
        <ul class="provenance-meta-list">
          ${sourcesHtml}
          <li>
            <span class="provenance-meta-label">Sample Counts (Mapped vs. Regression)</span>
            <span class="provenance-meta-value">${escapeHtml(notes.regression_vs_mapped_counts || "")}</span>
          </li>
          <li>
            <span class="provenance-meta-label">PREA Incident Scaling</span>
            <span class="provenance-meta-value">${escapeHtml(notes.prea_scaling || "")}</span>
          </li>
          <li>
            <span class="provenance-meta-label">Vintage Transparency</span>
            <span class="provenance-meta-value">${escapeHtml(notes.vintage_transparency || "")}</span>
          </li>
        </ul>
      `;
    }

    const sampleNoteEl = document.getElementById("regression-sample-note");
    if (sampleNoteEl) {
      sampleNoteEl.textContent = `Published offline multivariate regression (n = ${formatNumber(manifest.regression_sample_size)} inner-joined facilities); static reference values, not live calculations.`;
    }

    renderCoefficientsChart(manifest.published_model_coefficients || []);
  }

  function renderCoefficientsChart(coefficients) {
    const container = document.getElementById("coefficients-chart");
    if (!container) return;

    const maxAbs = Math.max(
      ...coefficients.map((c) => Math.abs(Number(c.coefficient) || 0)),
      2.0
    );

    container.innerHTML = coefficients
      .map((item) => {
        const val = Number(item.coefficient);
        const absPct = Math.max(3, Math.min(95, (Math.abs(val) / maxAbs) * 95));
        const formattedVal = val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
        let toneClass = "is-protective";
        if (val > 0) {
          toneClass = "is-risk";
        } else if (Math.abs(val) < 0.1) {
          toneClass = "is-neutral";
        }

        const leftBar =
          val < 0
            ? `<div class="coef-bar ${toneClass}" style="width: ${absPct.toFixed(1)}%;"></div>`
            : "";
        const rightBar =
          val > 0
            ? `<div class="coef-bar ${toneClass}" style="width: ${absPct.toFixed(1)}%;"></div>`
            : "";

        return `
          <div class="coef-row" role="listitem">
            <div class="coef-header">
              <span class="coef-factor">${escapeHtml(item.factor)}</span>
              <span class="coef-value ${toneClass} tabular-nums">
                ${escapeHtml(formattedVal)}<span class="coef-pvalue">(p ${escapeHtml(item.p_value)})</span>
              </span>
            </div>
            <div class="coef-track" aria-hidden="true">
              <div class="coef-half coef-half-left">${leftBar}</div>
              <div class="coef-centerline"></div>
              <div class="coef-half coef-half-right">${rightBar}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function setupBasemapFailover(
    map,
    { primaryGroup, primaryTileLayers, fallbackLayer, lightLayer }
  ) {
    const TILE_ERROR_THRESHOLD = 3;
    let hasFailedOver = false;
    let primaryErrors = 0;
    let fallbackErrors = 0;
    let lightErrors = 0;

    const statusBanner = document.getElementById("basemap-status-banner");
    const retryButton = document.getElementById("basemap-retry-btn");

    function showStatusBanner() {
      if (statusBanner) {
        statusBanner.hidden = false;
      }
    }

    function hideStatusBanner() {
      if (statusBanner) {
        statusBanner.hidden = true;
      }
    }

    function switchToFallback(activeLayer) {
      if (!hasFailedOver) {
        hasFailedOver = true;
        fallbackErrors = 0;
        map.removeLayer(activeLayer);
        fallbackLayer.addTo(map);
      } else {
        showStatusBanner();
      }
    }

    for (const layer of primaryTileLayers) {
      layer.on("tileload", () => {
        primaryErrors = 0;
        if (map.hasLayer(primaryGroup)) {
          hideStatusBanner();
        }
      });

      layer.on("tileerror", () => {
        if (!map.hasLayer(primaryGroup)) return;
        primaryErrors += 1;
        if (primaryErrors >= TILE_ERROR_THRESHOLD) {
          switchToFallback(primaryGroup);
        }
      });
    }

    lightLayer.on("tileload", () => {
      lightErrors = 0;
      if (map.hasLayer(lightLayer)) {
        hideStatusBanner();
      }
    });

    lightLayer.on("tileerror", () => {
      if (!map.hasLayer(lightLayer)) return;
      lightErrors += 1;
      if (lightErrors >= TILE_ERROR_THRESHOLD) {
        switchToFallback(lightLayer);
      }
    });

    fallbackLayer.on("tileload", () => {
      fallbackErrors = 0;
      if (map.hasLayer(fallbackLayer)) {
        hideStatusBanner();
      }
    });

    fallbackLayer.on("tileerror", () => {
      if (!map.hasLayer(fallbackLayer)) return;
      fallbackErrors += 1;
      if (fallbackErrors >= TILE_ERROR_THRESHOLD) {
        showStatusBanner();
      }
    });

    map.on("baselayerchange", () => {
      primaryErrors = 0;
      fallbackErrors = 0;
      lightErrors = 0;
      hideStatusBanner();
    });

    if (retryButton) {
      retryButton.addEventListener("click", () => {
        hideStatusBanner();
        hasFailedOver = false;
        primaryErrors = 0;
        fallbackErrors = 0;
        lightErrors = 0;

        if (map.hasLayer(fallbackLayer)) {
          map.removeLayer(fallbackLayer);
        }
        if (map.hasLayer(lightLayer)) {
          map.removeLayer(lightLayer);
        }
        if (!map.hasLayer(primaryGroup)) {
          primaryGroup.addTo(map);
        } else {
          for (const layer of primaryTileLayers) {
            layer.redraw();
          }
        }
      });
    }
  }

  function initMap() {
    const map = L.map("map-container", {
      center: DEFAULT_MAP_CENTER,
      zoom: DEFAULT_MAP_ZOOM,
      minZoom: 3,
      maxZoom: 18,
      zoomControl: true,
      preferCanvas: true,
    });

    map.zoomControl.setPosition("topright");

    const ResetViewControl = L.Control.extend({
      options: { position: "topright" },
      onAdd(leafletMap) {
        const container = L.DomUtil.create(
          "div",
          "leaflet-bar leaflet-control leaflet-control-reset"
        );
        const button = L.DomUtil.create("a", "leaflet-control-reset-btn", container);
        button.href = "#";
        button.role = "button";
        button.title = "Reset map view";
        button.setAttribute("aria-label", "Reset map view");
        button.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>' +
          '<polyline points="3 3 3 8 8 8"></polyline>' +
          "</svg>";

        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);
        L.DomEvent.on(button, "click", (e) => {
          L.DomEvent.preventDefault(e);
          leafletMap.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
        });

        return container;
      },
    });
    new ResetViewControl().addTo(map);

    const darkBaseTiles = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
        maxZoom: 16,
      }
    );
    const darkRefTiles = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "",
        maxZoom: 16,
      }
    );
    const darkBasemap = L.layerGroup([darkBaseTiles, darkRefTiles]);

    const osmDarkBasemap = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
        className: "dark-basemap-tiles",
        maxZoom: 18,
        maxNativeZoom: 19,
      }
    );

    const lightBasemap = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
        maxZoom: 16,
      }
    );

    darkBasemap.addTo(map);

    setupBasemapFailover(map, {
      primaryGroup: darkBasemap,
      primaryTileLayers: [darkBaseTiles, darkRefTiles],
      fallbackLayer: osmDarkBasemap,
      lightLayer: lightBasemap,
    });

    const standardLayer = L.featureGroup().addTo(map);
    const highStressLayer = L.featureGroup().addTo(map);

    const baseLayers = {
      "Dark Gray (Esri)": darkBasemap,
      "Dark Street (OSM)": osmDarkBasemap,
      "Light Gray (Esri)": lightBasemap,
    };

    const overlays = {
      '<span class="layer-swatch layer-swatch-high" aria-hidden="true"></span> High Stress / PREA Concern':
        highStressLayer,
      '<span class="layer-swatch layer-swatch-standard" aria-hidden="true"></span> Standard Facility':
        standardLayer,
    };

    const layerControl = L.control
      .layers(baseLayers, overlays, {
        position: "topright",
        collapsed: true,
        autoZIndex: true,
      })
      .addTo(map);

    state.map = map;
    state.highStressLayer = highStressLayer;
    state.standardLayer = standardLayer;
    state.layerControl = layerControl;
  }

  function buildTooltipHtml(facility) {
    const isHigh = facility.risk_tier === "high_stress";
    const tierLabel = isHigh ? "High Stress" : "Standard";
    const tierClass = isHigh ? "tooltip-tier-high" : "tooltip-tier-standard";

    return `
      <div class="tooltip-title">${escapeHtml(facility.name)}</div>
      <div class="tooltip-meta">
        ${escapeHtml(facility.state)} &middot; <span class="${tierClass}">${tierLabel}</span> &middot;
        Pop: ${formatNumber(facility.population)} &middot; PREA: ${formatNumber(facility.prea_incidents)}
      </div>
    `;
  }

  function buildPopupHtml(facility) {
    const isHigh = facility.risk_tier === "high_stress";
    const eyebrowClass = isHigh ? "is-high" : "is-standard";
    const psychText = facility.psychiatric_unit ? "Yes" : "No";
    const psychClass = facility.psychiatric_unit ? "is-positive" : "";
    const ratePer100 =
      facility.population > 0
        ? ((facility.prea_incidents / facility.population) * 100).toFixed(2)
        : "0.00";

    return `
      <div class="facility-popup">
        <div class="popup-header">
          <div class="popup-eyebrow ${eyebrowClass}">
            ${escapeHtml(facility.jurisdiction)} | ${escapeHtml(facility.state)}
          </div>
          <h3 class="popup-title">${escapeHtml(facility.name)}</h3>
        </div>
        <div class="popup-grid">
          <div class="popup-tile">
            <div class="popup-tile-label">Population</div>
            <div class="popup-tile-value tabular-nums">${formatNumber(facility.population)}</div>
          </div>
          <div class="popup-tile">
            <div class="popup-tile-label">Occupancy</div>
            <div class="popup-tile-value tabular-nums">${Number(facility.occupancy).toFixed(1)}%</div>
          </div>
          <div class="popup-tile">
            <div class="popup-tile-label">Staff per 100</div>
            <div class="popup-tile-value tabular-nums">${Number(facility.staff_ratio).toFixed(1)} Guards</div>
          </div>
          <div class="popup-tile">
            <div class="popup-tile-label">Psych Unit</div>
            <div class="popup-tile-value ${psychClass}">${psychText}</div>
          </div>
          <div class="popup-tile">
            <div class="popup-tile-label">Active Programs</div>
            <div class="popup-tile-value tabular-nums">${formatNumber(facility.active_programs)}</div>
          </div>
          <div class="popup-tile">
            <div class="popup-tile-label">Max Custody</div>
            <div class="popup-tile-value tabular-nums">${Number(facility.max_custody).toFixed(1)}%</div>
          </div>
          <div class="popup-tile popup-tile-wide">
            <span class="popup-tile-label">PREA Abuse Incidents</span>
            <span class="popup-tile-value is-alert tabular-nums">
              ${formatNumber(facility.prea_incidents)}
              <span class="popup-rate">(${escapeHtml(ratePer100)} / 100 inmates)</span>
            </span>
          </div>
        </div>
        <div class="popup-source-note">
          <span>Source: BJS Census (CSFCF) &amp; PREA</span>
          <span>${isHigh ? "High Stress Tier" : "Standard Tier"}</span>
        </div>
        <div class="popup-glossary">
          <strong>PREA:</strong> Prison Rape Elimination Act &middot;
          <strong>BJS CSFCF:</strong> Bureau of Justice Statistics Census of State &amp; Federal Adult Correctional Facilities
        </div>
      </div>
    `;
  }

  const MARKER_STYLES = {
    high_stress: {
      color: "#ffc107",
      weight: 2,
      opacity: 0.95,
      fillColor: "#ff5451",
      fillOpacity: 0.85,
    },
    standard: {
      color: "#dae2fd",
      weight: 1.5,
      opacity: 0.95,
      fillColor: "#4d8eff",
      fillOpacity: 0.85,
    },
  };

  const TOOLTIP_OPTIONS = {
    sticky: true,
    direction: "top",
    offset: [0, -6],
    className: "facility-tooltip",
  };

  const POPUP_OPTIONS = {
    maxWidth: 340,
  };

  function buildFacilityIndex(facilities) {
    if (state.map) {
      state.map.closePopup();
    }
    state.highStressLayer.clearLayers();
    state.standardLayer.clearLayers();

    state.facilityIndex = facilities.map((facility) => {
      const isHigh = facility.risk_tier === "high_stress";
      const baseStyle = isHigh ? MARKER_STYLES.high_stress : MARKER_STYLES.standard;
      const marker = L.circleMarker([facility.latitude, facility.longitude], {
        ...baseStyle,
        radius: computeRadius(facility.population),
      });

      marker.bindTooltip(() => buildTooltipHtml(facility), TOOLTIP_OPTIONS);
      marker.bindPopup(() => buildPopupHtml(facility), POPUP_OPTIONS);

      const layerGroup = isHigh ? state.highStressLayer : state.standardLayer;
      return {
        facility,
        marker,
        layerGroup,
        nameLower: facility.name.toLowerCase(),
        stateLower: facility.state.toLowerCase(),
      };
    });
  }

  function populateStateFilter(facilities) {
    const stateSelect = document.getElementById("filter-state");
    if (!stateSelect) return;

    const uniqueStates = Array.from(
      new Set(facilities.map((f) => f.state).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    stateSelect.innerHTML = `<option value="all">State: All (${uniqueStates.length})</option>`;
    for (const st of uniqueStates) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = formatTitleCase(st);
      stateSelect.appendChild(opt);
    }
  }

  function applyFilters() {
    const query = state.filters.query.trim().toLowerCase();
    const {
      state: selectedState,
      tier,
      jurisdiction,
      psych,
      minOccupancy,
      programs,
      minPrea,
    } = state.filters;

    const filtered = [];

    for (const entry of state.facilityIndex) {
      const f = entry.facility;
      let match = true;

      if (query) {
        if (!entry.nameLower.includes(query) && !entry.stateLower.includes(query)) {
          match = false;
        }
      }
      if (match && selectedState !== "all" && f.state !== selectedState) match = false;
      if (match && tier !== "all" && f.risk_tier !== tier) match = false;
      if (match && jurisdiction !== "all" && f.jurisdiction !== jurisdiction) match = false;
      if (match && psych === "yes" && !f.psychiatric_unit) match = false;
      if (match && psych === "no" && f.psychiatric_unit) match = false;
      if (match && minOccupancy > 0 && Number(f.occupancy) < minOccupancy) match = false;
      if (match && programs !== "all" && Number(f.active_programs) !== Number(programs)) {
        match = false;
      }
      if (match && f.prea_incidents < minPrea) match = false;

      const isPresent = entry.layerGroup.hasLayer(entry.marker);
      if (match) {
        filtered.push(f);
        if (!isPresent) {
          entry.layerGroup.addLayer(entry.marker);
        }
      } else if (isPresent) {
        if (entry.marker.isPopupOpen && entry.marker.isPopupOpen()) {
          entry.marker.closePopup();
        }
        entry.layerGroup.removeLayer(entry.marker);
      }
    }

    state.filtered = filtered;

    const badge = document.getElementById("visible-count-badge");
    if (badge) {
      badge.textContent = `${formatNumber(filtered.length)} / ${formatNumber(state.facilities.length)}`;
    }

    const fitBtn = document.getElementById("fit-results-btn");
    if (fitBtn) {
      fitBtn.disabled = filtered.length === 0;
    }

    const exportBtn = document.getElementById("export-csv-btn");
    if (exportBtn) {
      exportBtn.disabled = filtered.length === 0;
    }

    const emptyStateEl = document.getElementById("filter-empty-state");
    if (emptyStateEl) {
      emptyStateEl.classList.toggle(
        "is-hidden",
        !(state.facilities.length > 0 && filtered.length === 0)
      );
    }

    const hasActiveFilters =
      Boolean(query) ||
      selectedState !== "all" ||
      tier !== "all" ||
      jurisdiction !== "all" ||
      psych !== "all" ||
      minOccupancy > 0 ||
      programs !== "all" ||
      minPrea > 0;

    const resetBtn = document.getElementById("reset-filters-btn");
    if (resetBtn) {
      resetBtn.classList.toggle("is-hidden", !hasActiveFilters);
    }
  }

  function closeAutocomplete() {
    const listEl = document.getElementById("facility-autocomplete");
    const searchInput = document.getElementById("search-input");
    state.autocompleteResults = [];
    state.autocompleteActiveIndex = -1;
    if (listEl) {
      listEl.classList.add("is-hidden");
      listEl.innerHTML = "";
    }
    if (searchInput) {
      searchInput.setAttribute("aria-expanded", "false");
    }
  }

  function updateAutocompleteHighlight() {
    const listEl = document.getElementById("facility-autocomplete");
    if (!listEl) return;
    const items = listEl.querySelectorAll(".autocomplete-item");
    items.forEach((item, idx) => {
      const isActive = idx === state.autocompleteActiveIndex;
      item.classList.toggle("is-active", isActive);
      item.setAttribute("aria-selected", String(isActive));
      if (isActive) {
        item.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function selectAutocompleteFacility(entry) {
    if (!entry || !state.map) return;

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
      searchInput.value = entry.facility.name;
    }
    state.filters.query = entry.facility.name;
    closeAutocomplete();
    applyFilters();

    // Ensure the selected facility's marker & layer group are visible on the map
    if (!state.map.hasLayer(entry.layerGroup)) {
      entry.layerGroup.addTo(state.map);
    }
    if (!entry.layerGroup.hasLayer(entry.marker)) {
      entry.layerGroup.addLayer(entry.marker);
    }

    const targetLatLng = L.latLng(entry.facility.latitude, entry.facility.longitude);
    const targetZoom = Math.max(state.map.getZoom(), 9);

    // Offset slightly upward so the popup opens cleanly below the floating filter bar
    const filterBarEl = document.getElementById("facility-filter-bar");
    const barHeight = filterBarEl ? filterBarEl.getBoundingClientRect().height : 0;
    const projected = state.map.project(targetLatLng, targetZoom);
    const offsetCenter = state.map.unproject(
      projected.subtract([0, Math.round(barHeight * 0.45)]),
      targetZoom
    );

    state.map.once("moveend", () => {
      entry.marker.openPopup();
    });
    state.map.flyTo(offsetCenter, targetZoom, { duration: 0.6 });
  }

  function renderAutocomplete(rawQuery) {
    const listEl = document.getElementById("facility-autocomplete");
    const searchInput = document.getElementById("search-input");
    if (!listEl || !searchInput) return;

    const query = rawQuery.trim().toLowerCase();
    if (!query) {
      closeAutocomplete();
      return;
    }

    const prefixMatches = [];
    const nameMatches = [];
    const stateMatches = [];

    for (const entry of state.facilityIndex) {
      if (entry.nameLower.startsWith(query)) {
        prefixMatches.push(entry);
      } else if (entry.nameLower.includes(query)) {
        nameMatches.push(entry);
      } else if (entry.stateLower.includes(query)) {
        stateMatches.push(entry);
      }
    }

    const results = [...prefixMatches, ...nameMatches, ...stateMatches].slice(0, 8);
    state.autocompleteResults = results;
    state.autocompleteActiveIndex = -1;

    if (!results.length) {
      closeAutocomplete();
      return;
    }

    listEl.innerHTML = results
      .map((entry, idx) => {
        const f = entry.facility;
        const dotClass = f.risk_tier === "high_stress" ? "is-high" : "is-standard";
        return `
          <li class="autocomplete-item" role="option" aria-selected="false" data-idx="${idx}">
            <div class="autocomplete-main">
              <span class="autocomplete-name">${escapeHtml(f.name)}</span>
              <span class="autocomplete-meta">${escapeHtml(f.jurisdiction)} &middot; ${escapeHtml(formatTitleCase(f.state))} &middot; Pop ${formatNumber(f.population)}</span>
            </div>
            <span class="autocomplete-dot ${dotClass}" aria-hidden="true"></span>
          </li>
        `;
      })
      .join("");

    listEl.classList.remove("is-hidden");
    searchInput.setAttribute("aria-expanded", "true");
  }

  function fitToResults() {
    if (!state.map || !state.filtered.length) return;

    const latLngs = state.filtered.map((f) => [f.latitude, f.longitude]);
    const bounds = L.latLngBounds(latLngs);
    const filterBarEl = document.getElementById("facility-filter-bar");
    const barHeight = filterBarEl ? filterBarEl.getBoundingClientRect().height : 64;

    state.map.fitBounds(bounds, {
      paddingTopLeft: [28, Math.round(barHeight) + 28],
      paddingBottomRight: [40, 64],
      maxZoom: 11,
      animate: true,
    });
  }

  function csvEscape(value) {
    const str = String(value ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportFilteredCsv() {
    if (!state.filtered.length) return;

    const headers = [
      "name",
      "jurisdiction",
      "state",
      "latitude",
      "longitude",
      "population",
      "occupancy",
      "staff_ratio",
      "psychiatric_unit",
      "active_programs",
      "max_custody",
      "prea_incidents",
      "risk_tier",
    ];

    const lines = [headers.join(",")];
    for (const row of state.filtered) {
      lines.push(headers.map((h) => csvEscape(row[h])).join(","));
    }

    const csvContent = lines.join("\r\n") + "\r\n";
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = `us-incarceration-facilities-${state.filtered.length}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setDrawerCollapsed(collapsed) {
    const panel = document.getElementById("narrative-panel");
    const toggleBtn = document.getElementById("drawer-toggle");
    const backdrop = document.getElementById("drawer-backdrop");
    if (!panel || !toggleBtn) return;

    panel.classList.toggle("is-collapsed", collapsed);
    toggleBtn.setAttribute("aria-expanded", String(!collapsed));

    if (backdrop) {
      const isMobile = window.innerWidth <= MOBILE_BREAKPOINT;
      backdrop.classList.toggle("is-visible", isMobile && !collapsed);
    }

    if (state.map) {
      window.setTimeout(() => state.map.invalidateSize(), 240);
    }
  }

  function wireControls() {
    const panel = document.getElementById("narrative-panel");
    const toggleBtn = document.getElementById("drawer-toggle");
    const mobileOpenBtn = document.getElementById("mobile-drawer-open");
    const backdrop = document.getElementById("drawer-backdrop");

    // Start collapsed on narrow mobile viewports so the map is immediately usable
    setDrawerCollapsed(window.innerWidth <= MOBILE_BREAKPOINT);

    if (toggleBtn && panel) {
      toggleBtn.addEventListener("click", () => {
        const currentlyCollapsed = panel.classList.contains("is-collapsed");
        setDrawerCollapsed(!currentlyCollapsed);
      });
    }

    if (mobileOpenBtn) {
      mobileOpenBtn.addEventListener("click", () => setDrawerCollapsed(false));
    }

    if (backdrop) {
      backdrop.addEventListener("click", () => setDrawerCollapsed(true));
    }

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (backdrop && panel) {
        const isMobile = window.innerWidth <= MOBILE_BREAKPOINT;
        const isCollapsed = panel.classList.contains("is-collapsed");
        backdrop.classList.toggle("is-visible", isMobile && !isCollapsed);
      }
      if (state.map) {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => state.map.invalidateSize(), 150);
      }
    });

    // Mobile filter drawer toggle
    const mobileFiltersToggle = document.getElementById("mobile-filters-toggle");
    const filterControlsGroup = document.getElementById("filter-controls-group");
    if (mobileFiltersToggle && filterControlsGroup) {
      mobileFiltersToggle.addEventListener("click", () => {
        const isOpen = filterControlsGroup.classList.toggle("is-open");
        mobileFiltersToggle.setAttribute("aria-expanded", String(isOpen));
      });
    }

    // Navigation link highlighting & opening methodology details when clicked
    const navLinks = document.querySelectorAll(".drawer-nav .nav-link");
    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.forEach((l) => l.classList.remove("is-active"));
        link.classList.add("is-active");
        if (link.dataset.section === "methodology") {
          const details = document.getElementById("methodology-details");
          if (details) details.open = true;
        }
      });
    });

    const footerSourcesLink = document.getElementById("footer-sources-link");
    if (footerSourcesLink) {
      footerSourcesLink.addEventListener("click", () => {
        const details = document.getElementById("methodology-details");
        if (details) details.open = true;
      });
    }

    // Guard Leaflet map clicks and scroll wheel under the floating filter bar
    const filterBarEl = document.getElementById("facility-filter-bar");
    if (filterBarEl && typeof L !== "undefined" && L.DomEvent) {
      L.DomEvent.disableClickPropagation(filterBarEl);
      L.DomEvent.disableScrollPropagation(filterBarEl);
    }

    // Desktop collapse/expand toggle for the floating filter bar
    const toggleFiltersBtn = document.getElementById("toggle-filters-btn");
    if (toggleFiltersBtn && filterBarEl) {
      toggleFiltersBtn.addEventListener("click", () => {
        const isCollapsed = filterBarEl.classList.toggle("is-collapsed");
        toggleFiltersBtn.setAttribute("aria-expanded", String(!isCollapsed));
      });
    }

    // Search and filter inputs
    const searchInput = document.getElementById("search-input");
    const autocompleteList = document.getElementById("facility-autocomplete");
    const stateSelect = document.getElementById("filter-state");
    const tierSelect = document.getElementById("filter-tier");
    const jurSelect = document.getElementById("filter-jurisdiction");
    const psychSelect = document.getElementById("filter-psych");
    const occupancySelect = document.getElementById("filter-occupancy");
    const programsSelect = document.getElementById("filter-programs");
    const preaSelect = document.getElementById("filter-prea");
    const fitBtn = document.getElementById("fit-results-btn");
    const resetBtn = document.getElementById("reset-filters-btn");
    const emptyResetBtn = document.getElementById("empty-reset-btn");
    const exportBtn = document.getElementById("export-csv-btn");

    function resetAllFilters() {
      state.filters = {
        query: "",
        state: "all",
        tier: "all",
        jurisdiction: "all",
        psych: "all",
        minOccupancy: 0,
        programs: "all",
        minPrea: 0,
      };
      if (searchInput) searchInput.value = "";
      if (stateSelect) stateSelect.value = "all";
      if (tierSelect) tierSelect.value = "all";
      if (jurSelect) jurSelect.value = "all";
      if (psychSelect) psychSelect.value = "all";
      if (occupancySelect) occupancySelect.value = "0";
      if (programsSelect) programsSelect.value = "all";
      if (preaSelect) preaSelect.value = "0";
      closeAutocomplete();
      applyFilters();
    }

    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.filters.query = e.target.value;
        applyFilters();
        renderAutocomplete(e.target.value);
      });

      searchInput.addEventListener("focus", (e) => {
        if (e.target.value.trim()) {
          renderAutocomplete(e.target.value);
        }
      });

      searchInput.addEventListener("keydown", (e) => {
        if (!state.autocompleteResults.length) {
          if (e.key === "Escape") {
            closeAutocomplete();
          }
          return;
        }
        if (e.key === "ArrowDown") {
          e.preventDefault();
          state.autocompleteActiveIndex =
            (state.autocompleteActiveIndex + 1) % state.autocompleteResults.length;
          updateAutocompleteHighlight();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          state.autocompleteActiveIndex =
            (state.autocompleteActiveIndex - 1 + state.autocompleteResults.length) %
            state.autocompleteResults.length;
          updateAutocompleteHighlight();
        } else if (e.key === "Enter") {
          e.preventDefault();
          const idx = state.autocompleteActiveIndex >= 0 ? state.autocompleteActiveIndex : 0;
          const chosen = state.autocompleteResults[idx];
          if (chosen) {
            selectAutocompleteFacility(chosen);
          }
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeAutocomplete();
        }
      });
    }

    if (autocompleteList) {
      autocompleteList.addEventListener("mousedown", (e) => {
        const item = e.target.closest(".autocomplete-item");
        if (!item) return;
        e.preventDefault();
        const idx = Number(item.dataset.idx);
        const chosen = state.autocompleteResults[idx];
        if (chosen) {
          selectAutocompleteFacility(chosen);
        }
      });
    }

    document.addEventListener("click", (e) => {
      if (filterBarEl && !filterBarEl.contains(e.target)) {
        closeAutocomplete();
      }
    });

    if (stateSelect) {
      stateSelect.addEventListener("change", (e) => {
        state.filters.state = e.target.value;
        applyFilters();
      });
    }

    if (tierSelect) {
      tierSelect.addEventListener("change", (e) => {
        state.filters.tier = e.target.value;
        applyFilters();
      });
    }

    if (jurSelect) {
      jurSelect.addEventListener("change", (e) => {
        state.filters.jurisdiction = e.target.value;
        applyFilters();
      });
    }

    if (psychSelect) {
      psychSelect.addEventListener("change", (e) => {
        state.filters.psych = e.target.value;
        applyFilters();
      });
    }

    if (occupancySelect) {
      occupancySelect.addEventListener("change", (e) => {
        state.filters.minOccupancy = Number(e.target.value) || 0;
        applyFilters();
      });
    }

    if (programsSelect) {
      programsSelect.addEventListener("change", (e) => {
        state.filters.programs = e.target.value;
        applyFilters();
      });
    }

    if (preaSelect) {
      preaSelect.addEventListener("change", (e) => {
        state.filters.minPrea = Number(e.target.value) || 0;
        applyFilters();
      });
    }

    if (fitBtn) {
      fitBtn.addEventListener("click", fitToResults);
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", resetAllFilters);
    }

    if (emptyResetBtn) {
      emptyResetBtn.addEventListener("click", resetAllFilters);
    }

    if (exportBtn) {
      exportBtn.addEventListener("click", exportFilteredCsv);
    }
  }

  async function bootstrap() {
    initMap();
    wireControls();

    try {
      const [facilitiesRes, manifestRes] = await Promise.all([
        fetch(FACILITIES_URL),
        fetch(MANIFEST_URL),
      ]);

      if (!facilitiesRes.ok) {
        throw new Error(`Failed to load ${FACILITIES_URL} (${facilitiesRes.status})`);
      }
      if (!manifestRes.ok) {
        throw new Error(`Failed to load ${MANIFEST_URL} (${manifestRes.status})`);
      }

      const [facilities, manifest] = await Promise.all([
        facilitiesRes.json(),
        manifestRes.json(),
      ]);

      state.facilities = facilities;
      state.manifest = manifest;

      renderManifest(manifest);
      populateStateFilter(facilities);
      buildFacilityIndex(facilities);
      applyFilters();
    } catch (err) {
      console.error("Failed to initialize US Incarceration Map:", err);
      showError("Unable to load facility dataset. Ensure this page is served over HTTP.");
    }
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
