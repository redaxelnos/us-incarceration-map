(() => {
  "use strict";

  const FACILITIES_URL = "data/facilities.json";
  const MANIFEST_URL = "data/data_manifest.json";
  const MOBILE_BREAKPOINT = 768;
  const DEFAULT_MAP_CENTER = [39.8283, -98.5795];
  const DEFAULT_MAP_ZOOM = 4;
  const MIN_MAP_ZOOM = 3;
  const MAX_MAP_ZOOM = 18;
  const PAN_STEP_PX = 160;
  const HIT_TARGET_RADIUS = 12.5;
  const MAX_COMPARE = 4;
  const SEARCH_DEBOUNCE_MS = 150;

  const VALID_TIERS = new Set(["high_stress", "standard", "unmatched"]);
  const VALID_JURISDICTIONS = new Set(["STATE", "FEDERAL", "COUNTY"]);
  const VALID_PSYCH = new Set(["yes", "no"]);
  const VALID_MIN_OCCUPANCY = new Set([75, 90, 100, 125, 150]);
  const VALID_PROGRAMS = new Set(["0", "1", "2", "3", "4"]);
  const VALID_MIN_PREA = new Set([12, 24]);
  const DEFAULT_COLOR_BY = "risk_tier";
  const VALID_COLOR_BY = new Set([
    "risk_tier",
    "occupancy",
    "staff_ratio",
    "prea_incidents",
    "max_custody",
    "active_programs",
    "psychiatric_unit",
    "model_residual",
  ]);
  const VALID_REG_OUTCOMES = new Set(["linear", "log"]);
  const VALID_REG_SE = new Set(["hc3", "ols"]);

  const STATE_ABBR_MAP = {
    ALABAMA: "AL", ALASKA: "AK", ARIZONA: "AZ", ARKANSAS: "AR", CALIFORNIA: "CA",
    COLORADO: "CO", CONNECTICUT: "CT", DELAWARE: "DE", "DISTRICT OF COLUMBIA": "DC",
    FLORIDA: "FL", GEORGIA: "GA", HAWAII: "HI", IDAHO: "ID", ILLINOIS: "IL",
    INDIANA: "IN", IOWA: "IA", KANSAS: "KS", KENTUCKY: "KY", LOUISIANA: "LA",
    MAINE: "ME", MARYLAND: "MD", MASSACHUSETTS: "MA", MICHIGAN: "MI", MINNESOTA: "MN",
    MISSISSIPPI: "MS", MISSOURI: "MO", MONTANA: "MT", NEBRASKA: "NE", NEVADA: "NV",
    "NEW HAMPSHIRE": "NH", "NEW JERSEY": "NJ", "NEW MEXICO": "NM", "NEW YORK": "NY",
    "NORTH CAROLINA": "NC", "NORTH DAKOTA": "ND", OHIO: "OH", OKLAHOMA: "OK",
    OREGON: "OR", PENNSYLVANIA: "PA", "RHODE ISLAND": "RI", "SOUTH CAROLINA": "SC",
    "SOUTH DAKOTA": "SD", TENNESSEE: "TN", TEXAS: "TX", UTAH: "UT", VERMONT: "VT",
    VIRGINIA: "VA", WASHINGTON: "WA", "WEST VIRGINIA": "WV", WISCONSIN: "WI", WYOMING: "WY",
  };

  const LEGACY_SORT_KEY_MAP = {
    authority: "jurisdiction",
    staffPer100: "staff_ratio",
    psychUnit: "psychiatric_unit",
    programs: "active_programs",
    maxCustody: "max_custody",
    preaIncidents: "prea_incidents",
    preaRate: "prea_rate",
  };

  const VALID_SORT_KEYS = new Set([
    "name",
    "state",
    "jurisdiction",
    "population",
    "occupancy",
    "staff_ratio",
    "psychiatric_unit",
    "active_programs",
    "max_custody",
    "prea_incidents",
    "prea_rate",
    "model_residual",
  ]);

  const NUMERIC_SORT_KEYS = new Set([
    "population",
    "occupancy",
    "staff_ratio",
    "active_programs",
    "max_custody",
    "prea_incidents",
    "prea_rate",
    "model_residual",
  ]);

  const VALID_STATE_SORT_KEYS = new Set([
    "state",
    "facilityCount",
    "totalPopulation",
    "weightedOccupancy",
    "highStressShare",
    "totalPrea",
    "preaRate",
    "rateDelta",
  ]);

  const NUMERIC_STATE_SORT_KEYS = new Set([
    "facilityCount",
    "totalPopulation",
    "weightedOccupancy",
    "highStressShare",
    "totalPrea",
    "preaRate",
    "rateDelta",
  ]);

  const LINK_ICON_SVG =
    '<svg width="13" height="13" aria-hidden="true"><use href="#icon-link"></use></svg>';

  const TABLE_ROW_HEIGHT = 34;
  const TABLE_OVERSCAN = 8;
  const TABLE_DEFAULT_VIEWPORT_HEIGHT = 260;

  const CHECK_ICON_SVG =
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="20 6 9 17 4 12"></polyline>' +
    "</svg>";

  const state = {
    facilities: [],
    facilityIndex: [],
    filtered: [],
    sortedFiltered: [],
    facilityById: new Map(),
    markerById: new Map(),
    manifest: null,
    map: null,
    highStressLayer: null,
    standardLayer: null,
    unmatchedLayer: null,
    layerControl: null,
    markerMap: new Map(),
    lastTriggerEl: null,
    shouldFocusPopup: false,
    keyboardFocusIndex: -1,
    keyboardFocusFacilityId: null,
    keyboardFocusRing: null,
    basemapTheme: "dark",
    colorBy: DEFAULT_COLOR_BY,
    hasAppliedFilters: false,
    activeTooltipMarker: null,
    tooltipCloseTimer: null,
    autocompleteAnnounceTimer: null,
    exportMenuController: null,
    tableVirtualController: null,
    overlayFocusManager: null,
    layerControlEnhancer: null,
    sortKey: "prea_incidents",
    sortDir: "desc",
    stateSortKey: "preaRate",
    stateSortDir: "desc",
    drawerView: "facilities",
    nationalBaseline: null,
    filteredMetrics: null,
    stateRollups: [],
    activeFacilityId: null,
    isSelectingFacility: false,
    compareIds: [],
    drawerOpen: false,
    factSheet: {
      isOpen: false,
      scope: "filtered",
      stateName: null,
      facilityId: null,
      triggerEl: null,
      currentModel: null,
    },
    tableDirty: false,
    renderTableCount: 0,
    tableWindow: { start: -1, end: -1 },
    autocompleteResults: [],
    autocompleteActiveIndex: -1,
    validStates: new Set(),
    isRestoringUrl: true,
    regression: {
      outcome: "linear",
      seType: "hc3",
      predictors: [
        "psychiatric_unit",
        "active_programs",
        "max_custody",
        "occupancy",
        "staff_ratio",
      ],
      result: null,
      predictionsById: new Map(),
    },
    filters: {
      query: "",
      verification: "all",
      state: "all",
      tier: "all",
      jurisdiction: "all",
      psych: "all",
      minOccupancy: 0,
      programs: "all",
      minPrea: 0,
    },
  };

  function announce(message) {
    const region = document.getElementById("map-live-region");
    if (!region) return;
    region.textContent = "";
    window.setTimeout(() => {
      region.textContent = message;
    }, 20);
  }

  const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

  function isElementVisible(el) {
    if (!el || !document.contains(el)) return false;
    if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  }

  function getFocusableElements(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isElementVisible);
  }

  function getRowControlSelector(el) {
    if (!el || !el.classList) return null;
    if (el.classList.contains("facility-name-btn")) return ".facility-name-btn";
    if (el.classList.contains("compare-checkbox")) return ".compare-checkbox";
    if (el.classList.contains("row-copy-btn")) return ".row-copy-btn";
    return "button, input, a[href]";
  }

  /**
   * Shared accessible virtualized window controller (WCAG 2.2 SC 2.1.1, 2.4.3, 1.4.4).
   * Reconciles row DOM nodes by data-id, preserves activeElement across window shifts,
   * tracks logical { facilityId, controlSelector } focus targets, and measures dynamic
   * row heights with ResizeObserver + prefix-sum offsets.
   */
  class VirtualWindowController {
    constructor(options) {
      this.containerEl = options.containerEl;
      this.scrollEl = options.scrollEl;
      this.getItems = options.getItems;
      this.getKey = options.getKey || ((item) => String(item.id));
      this.createRow = options.createRow;
      this.updateRow = options.updateRow;
      this.createEmptyRow = options.createEmptyRow;
      this.createSpacer = options.createSpacer;
      this.updateSpacer = options.updateSpacer;
      this.defaultRowHeight = options.defaultRowHeight || TABLE_ROW_HEIGHT;
      this.overscan = options.overscan != null ? options.overscan : TABLE_OVERSCAN;
      this.defaultViewportHeight = options.defaultViewportHeight || TABLE_DEFAULT_VIEWPORT_HEIGHT;
      this.onWindowChange = options.onWindowChange || null;
      this.getHeaderHeight = options.getHeaderHeight || (() => 0);
      this.getRenderContext = options.getRenderContext || (() => null);

      this.rowNodes = new Map();
      this.heightCache = new Map();
      this.offsets = [0];
      this.totalHeight = 0;
      this.windowStart = -1;
      this.windowEnd = -1;
      this.topSpacerEl = null;
      this.bottomSpacerEl = null;
      this.emptyEl = null;
      this.lastFocusedLogical = null;
      this.measureRaf = 0;
      this.resizeObserver = null;

      this._initResizeObserver();
      this._bindFocusTracking();
    }

    _initResizeObserver() {
      if (typeof window.ResizeObserver !== "function") return;
      this.resizeObserver = new window.ResizeObserver((entries) => {
        let changed = false;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const el = entry.target;
          const key = el.getAttribute("data-id");
          if (!key || this.rowNodes.get(key) !== el) continue;
          let measured = 0;
          if (entry.borderBoxSize && entry.borderBoxSize.length > 0) {
            measured = entry.borderBoxSize[0].blockSize;
          } else if (entry.contentRect) {
            measured = el.getBoundingClientRect().height || entry.contentRect.height;
          }
          if (measured > 0) {
            const rounded = Math.ceil(measured);
            const prev = this.heightCache.get(key) || this.defaultRowHeight;
            if (Math.abs(rounded - prev) >= 1) {
              this.heightCache.set(key, rounded);
              changed = true;
            }
          }
        }
        if (changed && !this.measureRaf) {
          this.measureRaf = window.requestAnimationFrame(() => {
            this.measureRaf = 0;
            this.rebuildOffsets();
            this._syncSpacers();
            this.render(false);
          });
        }
      });
    }

    _bindFocusTracking() {
      if (!this.containerEl) return;
      this.containerEl.addEventListener("focusin", (e) => {
        const row = e.target && e.target.closest ? e.target.closest("[data-id]") : null;
        if (!row || !this.containerEl.contains(row)) return;
        const facilityId = row.getAttribute("data-id");
        if (!facilityId) return;
        this.lastFocusedLogical = {
          facilityId,
          controlSelector: getRowControlSelector(e.target),
        };
      });
      this.containerEl.addEventListener("focusout", (e) => {
        const next = e.relatedTarget;
        if (next && next !== document.body && !this.containerEl.contains(next)) {
          this.lastFocusedLogical = null;
        }
      });
    }

    getRowHeight(item) {
      const key = this.getKey(item);
      return this.heightCache.get(key) || this.defaultRowHeight;
    }

    rebuildOffsets() {
      const items = this.getItems();
      const len = items.length;
      const offsets = new Array(len + 1);
      offsets[0] = 0;
      for (let i = 0; i < len; i++) {
        offsets[i + 1] = offsets[i] + this.getRowHeight(items[i]);
      }
      this.offsets = offsets;
      this.totalHeight = offsets[len];
      return offsets;
    }

    getRowMetrics(index) {
      const items = this.getItems();
      if (this.offsets.length !== items.length + 1) {
        this.rebuildOffsets();
      }
      if (index < 0 || index >= items.length) {
        return { top: 0, height: this.defaultRowHeight };
      }
      const top = this.offsets[index];
      const height = this.offsets[index + 1] - top;
      return { top, height };
    }

    _findIndexAtOffset(targetY) {
      const offsets = this.offsets;
      const len = offsets.length - 1;
      if (len <= 0 || targetY <= 0) return 0;
      if (targetY >= offsets[len]) return len - 1;
      let lo = 0;
      let hi = len - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (offsets[mid + 1] <= targetY) {
          lo = mid + 1;
        } else if (offsets[mid] > targetY) {
          hi = mid - 1;
        } else {
          return mid;
        }
      }
      return Math.max(0, Math.min(len - 1, lo));
    }

    _syncSpacers() {
      const items = this.getItems();
      const total = items.length;
      if (total === 0 || this.windowStart < 0 || this.windowEnd < 0) return;
      const topHeight = this.offsets[this.windowStart] || 0;
      const bottomHeight = Math.max(0, this.totalHeight - (this.offsets[this.windowEnd] || 0));
      if (this.topSpacerEl) {
        this.updateSpacer(this.topSpacerEl, topHeight);
      }
      if (this.bottomSpacerEl) {
        this.updateSpacer(this.bottomSpacerEl, bottomHeight);
      }
    }

    _unobserveAll() {
      if (this.resizeObserver) {
        this.rowNodes.forEach((node) => this.resizeObserver.unobserve(node));
      }
    }

    resetWindow() {
      this.windowStart = -1;
      this.windowEnd = -1;
    }

    invalidateHeights() {
      this.heightCache.clear();
      this.rebuildOffsets();
      this.resetWindow();
    }

    scrollToKey(key, options) {
      const items = this.getItems();
      const rowIdx = items.findIndex((item) => this.getKey(item) === key);
      if (rowIdx === -1) return -1;
      if (this.scrollEl) {
        const { top, height } = this.getRowMetrics(rowIdx);
        const headerHeight = this.getHeaderHeight();
        const visibleHeight = Math.max(
          this.defaultRowHeight,
          (this.scrollEl.clientHeight || this.defaultViewportHeight) - headerHeight
        );
        const rowBottom = top + height;
        if (top < this.scrollEl.scrollTop || rowBottom > this.scrollEl.scrollTop + visibleHeight) {
          const align = options && options.align ? options.align : "center";
          if (align === "nearest") {
            this.scrollEl.scrollTop =
              top < this.scrollEl.scrollTop
                ? Math.max(0, top)
                : Math.max(0, rowBottom - visibleHeight);
          } else {
            this.scrollEl.scrollTop = Math.max(
              0,
              top - Math.floor(visibleHeight / 2) + Math.floor(height / 2)
            );
          }
        }
      }
      this.render(true);
      return rowIdx;
    }

    focusControl(facilityId, controlSelector) {
      if (!facilityId) return false;
      const idx = this.scrollToKey(facilityId, { align: "nearest" });
      if (idx === -1) return false;
      const row = this.rowNodes.get(facilityId);
      if (!row || !document.contains(row)) return false;
      const target =
        (controlSelector && row.querySelector(controlSelector)) ||
        row.querySelector(".facility-name-btn") ||
        row.querySelector(FOCUSABLE_SELECTOR);
      if (target && typeof target.focus === "function") {
        target.focus({ preventScroll: false });
        return true;
      }
      return false;
    }

    render(force, renderContext) {
      if (!this.containerEl) return;
      const ctx = renderContext !== undefined ? renderContext : this.getRenderContext();
      const items = this.getItems();
      const total = items.length;

      if (total === 0) {
        if (force || this.windowStart !== 0 || this.windowEnd !== 0 || !this.emptyEl) {
          this._unobserveAll();
          this.rowNodes.clear();
          this.topSpacerEl = null;
          this.bottomSpacerEl = null;
          this.windowStart = 0;
          this.windowEnd = 0;
          this.offsets = [0];
          this.totalHeight = 0;
          this.containerEl.textContent = "";
          this.emptyEl = this.createEmptyRow();
          if (this.emptyEl) {
            this.containerEl.appendChild(this.emptyEl);
          }
          if (this.onWindowChange) {
            this.onWindowChange(0, 0);
          }
        }
        return;
      }

      if (this.offsets.length !== total + 1) {
        this.rebuildOffsets();
      }

      const scrollTop = this.scrollEl ? this.scrollEl.scrollTop : 0;
      const viewportHeight =
        this.scrollEl && this.scrollEl.clientHeight > 0
          ? this.scrollEl.clientHeight
          : this.defaultViewportHeight;

      const firstVisible = this._findIndexAtOffset(scrollTop);
      const lastVisible = this._findIndexAtOffset(scrollTop + viewportHeight);
      const startIdx = Math.max(0, firstVisible - this.overscan);
      const endIdx = Math.min(total, lastVisible + 1 + this.overscan);

      if (!force && startIdx === this.windowStart && endIdx === this.windowEnd) {
        return;
      }

      // Capture active focus inside container before reconciling DOM nodes
      let savedFocus = null;
      const activeEl = document.activeElement;
      if (activeEl && this.containerEl.contains(activeEl)) {
        const activeRow = activeEl.closest ? activeEl.closest("[data-id]") : null;
        if (activeRow) {
          savedFocus = {
            el: activeEl,
            facilityId: activeRow.getAttribute("data-id"),
            controlSelector: getRowControlSelector(activeEl),
          };
          this.lastFocusedLogical = {
            facilityId: savedFocus.facilityId,
            controlSelector: savedFocus.controlSelector,
          };
        }
      }

      if (this.emptyEl && this.emptyEl.parentNode === this.containerEl) {
        this.containerEl.removeChild(this.emptyEl);
        this.emptyEl = null;
      }

      this.windowStart = startIdx;
      this.windowEnd = endIdx;

      const desiredKeys = new Set();
      const desiredNodes = [];

      const topHeight = this.offsets[startIdx] || 0;
      if (topHeight > 0) {
        if (!this.topSpacerEl) {
          this.topSpacerEl = this.createSpacer(topHeight, "top");
        } else {
          this.updateSpacer(this.topSpacerEl, topHeight);
        }
        desiredNodes.push(this.topSpacerEl);
      } else if (this.topSpacerEl && this.topSpacerEl.parentNode === this.containerEl) {
        this.containerEl.removeChild(this.topSpacerEl);
      }

      for (let i = startIdx; i < endIdx; i++) {
        const item = items[i];
        const key = this.getKey(item);
        desiredKeys.add(key);
        let rowEl = this.rowNodes.get(key);
        if (rowEl) {
          this.updateRow(rowEl, item, i, ctx);
        } else {
          rowEl = this.createRow(item, i, ctx);
          this.rowNodes.set(key, rowEl);
          if (this.resizeObserver) {
            this.resizeObserver.observe(rowEl);
          }
        }
        desiredNodes.push(rowEl);
      }

      const bottomHeight = Math.max(0, this.totalHeight - (this.offsets[endIdx] || 0));
      if (bottomHeight > 0) {
        if (!this.bottomSpacerEl) {
          this.bottomSpacerEl = this.createSpacer(bottomHeight, "bottom");
        } else {
          this.updateSpacer(this.bottomSpacerEl, bottomHeight);
        }
        desiredNodes.push(this.bottomSpacerEl);
      } else if (this.bottomSpacerEl && this.bottomSpacerEl.parentNode === this.containerEl) {
        this.containerEl.removeChild(this.bottomSpacerEl);
      }

      // Remove rows that left the active window
      for (const [key, node] of this.rowNodes.entries()) {
        if (!desiredKeys.has(key)) {
          if (this.resizeObserver) {
            this.resizeObserver.unobserve(node);
          }
          if (node.parentNode === this.containerEl) {
            this.containerEl.removeChild(node);
          }
          this.rowNodes.delete(key);
        }
      }

      // Reconcile order in-place without moving nodes that are already positioned correctly
      let cursor = this.containerEl.firstChild;
      for (let i = 0; i < desiredNodes.length; i++) {
        const node = desiredNodes[i];
        if (cursor === node) {
          cursor = cursor.nextSibling;
        } else {
          this.containerEl.insertBefore(node, cursor);
        }
      }

      // Remove any stray nodes
      while (cursor) {
        const next = cursor.nextSibling;
        this.containerEl.removeChild(cursor);
        cursor = next;
      }

      // Restore focus if sorting/reordering moved the active element or if a focused row re-entered
      if (savedFocus && document.activeElement !== savedFocus.el) {
        const row = this.rowNodes.get(savedFocus.facilityId);
        if (row && document.contains(row)) {
          const target =
            (savedFocus.controlSelector && row.querySelector(savedFocus.controlSelector)) ||
            row.querySelector(".facility-name-btn");
          if (target && typeof target.focus === "function") {
            target.focus({ preventScroll: true });
          }
        }
      } else if (
        !savedFocus &&
        this.lastFocusedLogical &&
        (document.activeElement === document.body || !document.activeElement)
      ) {
        const row = this.rowNodes.get(this.lastFocusedLogical.facilityId);
        if (row && document.contains(row)) {
          const target =
            (this.lastFocusedLogical.controlSelector &&
              row.querySelector(this.lastFocusedLogical.controlSelector)) ||
            row.querySelector(".facility-name-btn");
          if (target && typeof target.focus === "function") {
            target.focus({ preventScroll: true });
          }
        }
      }

      if (this.onWindowChange) {
        this.onWindowChange(startIdx, endIdx);
      }
    }
  }

  /**
   * Shared overlay & focus coordinator (WCAG 2.2 SC 2.1.1, 2.4.3, 1.4.10).
   * Coordinates mobile #narrative-panel modal focus trap + inert background,
   * map popup logical focus restoration, autocomplete popup focus, and mobile filters.
   */
  function createOverlayFocusManager() {
    let modalActive = false;
    let modalReturnEl = null;
    let pendingPopupTarget = null;
    let shouldFocusPopup = false;

    function isMobileViewport() {
      return window.innerWidth <= MOBILE_BREAKPOINT;
    }

    function setBackgroundInert(isInert) {
      const workspace = document.getElementById("map-workspace");
      const skipLinks = document.querySelector(".skip-links");
      [workspace, skipLinks].forEach((el) => {
        if (!el) return;
        if ("inert" in el) {
          el.inert = isInert;
        }
        if (isInert) {
          el.setAttribute("aria-hidden", "true");
        } else {
          el.removeAttribute("aria-hidden");
        }
      });
    }

    function collapseMobileFilters(restoreFocus) {
      const filterBarEl = document.getElementById("facility-filter-bar");
      const filterGroupEl = document.getElementById("filter-controls-group");
      const toggleFiltersBtn = document.getElementById("toggle-filters-btn");
      if (!filterBarEl || filterBarEl.classList.contains("is-collapsed")) return false;
      filterBarEl.classList.add("is-collapsed");
      if (filterGroupEl) filterGroupEl.classList.remove("is-open");
      if (toggleFiltersBtn) {
        toggleFiltersBtn.setAttribute("aria-expanded", "false");
        if (restoreFocus && isElementVisible(toggleFiltersBtn)) {
          toggleFiltersBtn.focus({ preventScroll: true });
        }
      }
      return true;
    }

    function openMobileDrawerModal(openerEl) {
      const panel = document.getElementById("narrative-panel");
      if (!panel) return;
      if (!isMobileViewport()) {
        exitMobileDrawerModal(false);
        return;
      }
      collapseMobileFilters(false);
      modalActive = true;
      modalReturnEl = openerEl || document.getElementById("mobile-drawer-open");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "true");
      setBackgroundInert(true);

      const toggleBtn = document.getElementById("drawer-toggle");
      const focusTarget =
        (toggleBtn && isElementVisible(toggleBtn) ? toggleBtn : null) ||
        getFocusableElements(panel)[0] ||
        panel;
      if (focusTarget === panel && !panel.hasAttribute("tabindex")) {
        panel.setAttribute("tabindex", "-1");
      }
      window.requestAnimationFrame(() => {
        if (modalActive && focusTarget && typeof focusTarget.focus === "function") {
          focusTarget.focus({ preventScroll: true });
        }
      });
    }

    function exitMobileDrawerModal(restoreFocus) {
      const panel = document.getElementById("narrative-panel");
      const wasModal = modalActive;
      modalActive = false;
      if (panel) {
        panel.removeAttribute("role");
        panel.removeAttribute("aria-modal");
      }
      setBackgroundInert(false);

      if (restoreFocus) {
        const mobileOpenBtn = document.getElementById("mobile-drawer-open");
        const desktopToggleBtn = document.getElementById("drawer-toggle");
        const target = isMobileViewport()
          ? (modalReturnEl && isElementVisible(modalReturnEl) ? modalReturnEl : mobileOpenBtn)
          : desktopToggleBtn;
        modalReturnEl = null;
        if (target && isElementVisible(target)) {
          window.requestAnimationFrame(() => {
            target.focus({ preventScroll: true });
          });
        }
      } else if (wasModal) {
        modalReturnEl = null;
      }
    }

    function syncViewportMode() {
      const panel = document.getElementById("narrative-panel");
      if (!panel) return;
      const isCollapsed = panel.classList.contains("is-collapsed");
      if (!isMobileViewport() && modalActive) {
        exitMobileDrawerModal(false);
      } else if (isMobileViewport() && !isCollapsed && !modalActive) {
        openMobileDrawerModal(document.getElementById("mobile-drawer-open"));
      }
    }

    function preparePopupFocus(target) {
      pendingPopupTarget = target || null;
      shouldFocusPopup = true;
      state.shouldFocusPopup = true;
      state.lastTriggerEl = target && target.element ? target.element : null;
    }

    function handlePopupOpen(e) {
      const popupEl = e.popup && e.popup.getElement();
      if (!popupEl) return;
      const wrapper = popupEl.querySelector(".leaflet-popup-content-wrapper");
      if (wrapper) {
        wrapper.setAttribute("tabindex", "-1");
        if (shouldFocusPopup || state.shouldFocusPopup) {
          wrapper.focus({ preventScroll: true });
          shouldFocusPopup = false;
          state.shouldFocusPopup = false;
        }
      }
      const closeBtn = popupEl.querySelector(".leaflet-popup-close-button");
      if (closeBtn && !closeBtn.dataset.a11yBound) {
        closeBtn.dataset.a11yBound = "true";
        closeBtn.setAttribute("aria-label", "Close facility details popup");
        closeBtn.addEventListener("keydown", (ev) => {
          if (ev.key === " ") {
            ev.preventDefault();
            closeBtn.click();
          }
        });
      }
    }

    function restorePopupTriggerFocus() {
      const target = pendingPopupTarget;
      const legacyTrigger = state.lastTriggerEl;
      pendingPopupTarget = null;
      state.lastTriggerEl = null;
      shouldFocusPopup = false;
      state.shouldFocusPopup = false;

      window.requestAnimationFrame(() => {
        if (target && target.element && isElementVisible(target.element)) {
          target.element.focus({ preventScroll: true });
          return;
        }
        if (target && target.facilityId && state.tableVirtualController) {
          const restored = state.tableVirtualController.focusControl(
            target.facilityId,
            target.controlSelector
          );
          if (restored) return;
        }
        if (legacyTrigger && isElementVisible(legacyTrigger)) {
          legacyTrigger.focus({ preventScroll: true });
          return;
        }
        if (target && target.fallbackId) {
          const fallbackEl = document.getElementById(target.fallbackId);
          if (fallbackEl && isElementVisible(fallbackEl)) {
            fallbackEl.focus({ preventScroll: true });
          }
        }
      });
    }

    function handleGlobalKeydown(e) {
      if (state.factSheet && state.factSheet.isOpen) {
        const fsModal = document.getElementById("fact-sheet-modal");
        if (e.key === "Escape") {
          e.preventDefault();
          closeFactSheet({ restoreFocus: true });
          return;
        }
        if (e.key === "Tab" && fsModal) {
          const focusables = getFocusableElements(fsModal);
          if (!focusables.length) {
            e.preventDefault();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (!fsModal.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
            return;
          }
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
          return;
        }
      }

      const panel = document.getElementById("narrative-panel");
      // 1. Focus trap for modal mobile narrative drawer (also acts as fallback when inert is unsupported)
      if (e.key === "Tab" && modalActive && panel && !panel.classList.contains("is-collapsed")) {
        const focusables = getFocusableElements(panel);
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!panel.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
          return;
        }
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }

      if (e.key !== "Escape") return;

      // 2. Escape priority: Mobile narrative drawer -> Leaflet layer control -> Map popup/tooltip -> Expanded mobile filters
      if (modalActive && panel && !panel.classList.contains("is-collapsed")) {
        e.preventDefault();
        setDrawerCollapsed(true, { restoreFocus: true });
        return;
      }

      if (state.layerControlEnhancer && state.layerControlEnhancer.isExpanded()) {
        e.preventDefault();
        state.layerControlEnhancer.collapse({ restoreFocus: true });
        return;
      }

      if (
        state.activeTooltipMarker &&
        typeof state.activeTooltipMarker.isTooltipOpen === "function" &&
        state.activeTooltipMarker.isTooltipOpen()
      ) {
        cancelTooltipClose();
        state.activeTooltipMarker.closeTooltip();
      }

      if (state.map && state.map._popup) {
        e.preventDefault();
        state.map.closePopup();
        return;
      }

      const filterBarEl = document.getElementById("facility-filter-bar");
      if (
        filterBarEl &&
        !filterBarEl.classList.contains("is-collapsed") &&
        (filterBarEl.contains(document.activeElement) || isMobileViewport())
      ) {
        e.preventDefault();
        collapseMobileFilters(true);
      }
    }

    document.addEventListener("keydown", handleGlobalKeydown);

    return {
      isMobileViewport,
      isModalActive: () => modalActive,
      openMobileDrawerModal,
      exitMobileDrawerModal,
      syncViewportMode,
      collapseMobileFilters,
      preparePopupFocus,
      handlePopupOpen,
      restorePopupTriggerFocus,
    };
  }

  /**
   * Enhances L.control.layers with Space/Enter activation, Escape dismissal,
   * focus return, and synced aria-expanded (WCAG 2.2 SC 2.1.1, SC 4.1.2).
   */
  function enhanceLeafletLayerControl(layerControl) {
    if (!layerControl || typeof layerControl.getContainer !== "function") {
      return { isExpanded: () => false, collapse: () => {} };
    }
    const container = layerControl.getContainer();
    if (!container) return { isExpanded: () => false, collapse: () => {} };

    const toggle = container.querySelector(".leaflet-control-layers-toggle");
    const list = container.querySelector(".leaflet-control-layers-list");
    const listId = "leaflet-layers-list";
    if (list && !list.id) {
      list.id = listId;
    }

    function isExpanded() {
      return container.classList.contains("leaflet-control-layers-expanded");
    }

    function syncAriaExpanded() {
      if (toggle) {
        toggle.setAttribute("aria-expanded", String(isExpanded()));
      }
    }

    function expandPanel(focusFirstInput) {
      if (typeof layerControl.expand === "function") {
        layerControl.expand();
      } else {
        container.classList.add("leaflet-control-layers-expanded");
      }
      syncAriaExpanded();
      if (focusFirstInput && list) {
        const firstInput = list.querySelector("input");
        if (firstInput) {
          window.requestAnimationFrame(() => firstInput.focus({ preventScroll: true }));
        }
      }
    }

    function collapsePanel(options) {
      const wasExpanded = isExpanded();
      if (typeof layerControl.collapse === "function") {
        layerControl.collapse();
      } else {
        container.classList.remove("leaflet-control-layers-expanded");
      }
      syncAriaExpanded();
      if (wasExpanded && options && options.restoreFocus && toggle) {
        window.requestAnimationFrame(() => toggle.focus({ preventScroll: true }));
      }
    }

    if (toggle) {
      toggle.setAttribute("role", "button");
      toggle.setAttribute("aria-label", "Map layers");
      if (list && list.id) {
        toggle.setAttribute("aria-controls", list.id);
      }
      syncAriaExpanded();

      toggle.addEventListener(
        "keydown",
        (e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            if (isExpanded()) {
              collapsePanel({ restoreFocus: false });
            } else {
              expandPanel(true);
            }
          }
        },
        true
      );
    }

    container.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isExpanded()) {
        e.preventDefault();
        e.stopPropagation();
        collapsePanel({ restoreFocus: true });
      }
    });

    if (typeof window.MutationObserver === "function") {
      const observer = new window.MutationObserver(syncAriaExpanded);
      observer.observe(container, { attributes: true, attributeFilter: ["class"] });
    }

    return {
      isExpanded,
      expand: () => expandPanel(true),
      collapse: collapsePanel,
      syncAriaExpanded,
    };
  }

  function slugify(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function getStateAbbr(stateName) {
    const upper = String(stateName || "").trim().toUpperCase();
    return STATE_ABBR_MAP[upper] || upper.slice(0, 2);
  }

  function formatTitleCase(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/\b([a-z])/g, (m, ch) => ch.toUpperCase());
  }

  function formatFixed1(num) {
    return Number(num).toFixed(1);
  }

  function formatFixed2(num) {
    return Number(num).toFixed(2);
  }

  function formatSignedFixed2(num) {
    const val = Number(num);
    if (Math.abs(val) < 0.005) return "0.00";
    return val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
  }

  function isFlaggedDuplicate(facility) {
    return Boolean(facility && facility.metrics_status === "unverified_duplicate_join");
  }

  function isUnmatchedFacility(facility) {
    return Boolean(facility && facility.metrics_status === "unmatched");
  }

  function enrichFacilities(rawFacilities) {
    const seenIds = new Set();
    const groupSizes = new Map();
    const groupStates = new Map();

    for (const raw of rawFacilities) {
      if (raw.collision_group_id) {
        const gid = raw.collision_group_id;
        groupSizes.set(gid, (groupSizes.get(gid) || 0) + 1);
        if (!groupStates.has(gid)) {
          groupStates.set(gid, new Set());
        }
        if (raw.state) {
          groupStates.get(gid).add(raw.state);
        }
      }
    }

    state.facilityById.clear();
    return rawFacilities.map((raw, idx) => {
      const stateAbbr = getStateAbbr(raw.state);
      const baseId = slugify(`${raw.name}-${stateAbbr}`) || `facility-${idx}`;
      let id = baseId;
      let suffix = 2;
      while (seenIds.has(id)) {
        id = `${baseId}-${suffix}`;
        suffix += 1;
      }
      seenIds.add(id);

      const unmatched = isUnmatchedFacility(raw);
      const population = unmatched ? null : Number(raw.population) || 0;
      const preaIncidents = unmatched ? null : Number(raw.prea_incidents) || 0;
      const prea_rate =
        !unmatched && population > 0 ? (preaIncidents / population) * 100 : null;

      const gid = raw.collision_group_id || null;
      const collisionGroupSize = gid ? groupSizes.get(gid) || 1 : 1;
      const collisionStateCount = gid && groupStates.has(gid) ? groupStates.get(gid).size : 1;
      const flagged = isFlaggedDuplicate(raw);
      const nameTitle = formatTitleCase(raw.name);
      const idEsc = escapeHtml(id);
      const nameEsc = escapeHtml(raw.name);
      const nameTitleEsc = escapeHtml(nameTitle);
      const stateEsc = escapeHtml(raw.state);
      const stateTitleEsc = escapeHtml(formatTitleCase(raw.state));
      const stateAbbrEsc = escapeHtml(stateAbbr);
      const jurisdictionEsc = escapeHtml(raw.jurisdiction);
      const jurisdictionTitleEsc = escapeHtml(formatTitleCase(raw.jurisdiction));
      const populationFmt = unmatched ? "\u2014" : formatNumber(raw.population);
      const occupancyFmt = unmatched ? "\u2014" : `${formatFixed1(raw.occupancy)}%`;
      const staffRatioFmt = unmatched ? "\u2014" : formatFixed1(raw.staff_ratio);
      const activeProgramsFmt = unmatched ? "\u2014" : formatNumber(raw.active_programs);
      const maxCustodyFmt = unmatched ? "\u2014" : `${formatFixed1(raw.max_custody)}%`;
      const preaIncidentsFmt = unmatched ? "\u2014" : formatNumber(raw.prea_incidents);
      const preaRateFmt = unmatched ? "\u2014" : formatFixed2(prea_rate);
      const psychText = unmatched ? "\u2014" : raw.psychiatric_unit ? "Yes" : "No";
      const psychClass = unmatched
        ? " cell-muted"
        : raw.psychiatric_unit
        ? " cell-psych-yes"
        : " cell-muted";
      const preaClass = !unmatched && raw.prea_incidents >= 12 ? " cell-prea-high" : "";
      const isHighStress = !unmatched && raw.risk_tier === "high_stress";
      const tableFlagBadgeHtml = unmatched
        ? '<span class="metric-unmatched-badge" title="Metrics unavailable: no verified composite BJS CSFCF/PREA match.">Unavailable</span>'
        : flagged
        ? `<span class="metric-flag-badge" title="Unverified duplicate metrics: identical values shared across ${formatNumber(collisionGroupSize)} facilities in the source export (${escapeHtml(gid || "")}).">Unverified Duplicate</span>`
        : "";

      const enriched = Object.assign({}, raw, {
        id,
        idx,
        stateAbbr,
        prea_rate,
        collisionGroupSize,
        collisionStateCount,
        collisionCrossState: collisionStateCount > 1,
        isFlagged: flagged,
        isUnmatched: unmatched,
        idEsc,
        nameTitle,
        nameEsc,
        nameTitleEsc,
        stateEsc,
        stateTitleEsc,
        stateAbbrEsc,
        jurisdictionEsc,
        jurisdictionTitleEsc,
        populationFmt,
        occupancyFmt,
        staffRatioFmt,
        activeProgramsFmt,
        maxCustodyFmt,
        preaIncidentsFmt,
        preaRateFmt,
        psychText,
        psychClass,
        preaClass,
        isHighStress,
        tableFlagBadgeHtml,
      });
      state.facilityById.set(id, enriched);
      return enriched;
    });
  }

  function computeAggregateMetrics(facilities) {
    const list = Array.isArray(facilities) ? facilities : [];
    const facilityCount = list.length;
    if (facilityCount === 0) {
      return {
        facilityCount: 0,
        verifiedCount: 0,
        unmatchedCount: 0,
        stateCount: 0,
        totalPopulation: 0,
        weightedOccupancy: 0,
        highStressCount: 0,
        highStressShare: 0,
        totalPrea: 0,
        preaRate: 0,
      };
    }

    const states = new Set();
    let verifiedCount = 0;
    let unmatchedCount = 0;
    let totalPopulation = 0;
    let weightedOccSum = 0;
    let highStressCount = 0;
    let totalPrea = 0;

    for (let i = 0; i < facilityCount; i++) {
      const f = list[i];
      if (f.state) states.add(f.state);
      if (isUnmatchedFacility(f) || f.population === null || f.population === undefined) {
        unmatchedCount += 1;
        continue;
      }
      verifiedCount += 1;
      const pop = Math.max(0, Number(f.population) || 0);
      const occ = Number(f.occupancy) || 0;
      const prea = Math.max(0, Number(f.prea_incidents) || 0);
      totalPopulation += pop;
      weightedOccSum += occ * pop;
      totalPrea += prea;
      if (f.risk_tier === "high_stress") {
        highStressCount += 1;
      }
    }

    return {
      facilityCount,
      verifiedCount,
      unmatchedCount,
      stateCount: states.size,
      totalPopulation,
      weightedOccupancy: totalPopulation > 0 ? weightedOccSum / totalPopulation : 0,
      highStressCount,
      highStressShare: verifiedCount > 0 ? (highStressCount / verifiedCount) * 100 : 0,
      totalPrea,
      preaRate: totalPopulation > 0 ? (totalPrea / totalPopulation) * 100 : 0,
    };
  }

  function computeStateRollups(facilities, baseline) {
    const list = Array.isArray(facilities) ? facilities : [];
    const hasBaseline = !baseline || baseline.verifiedCount !== 0;
    const baselineRate = baseline && hasBaseline ? Number(baseline.preaRate) || 0 : 0;
    const grouped = new Map();

    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const st = f.state || "UNKNOWN";
      let bucket = grouped.get(st);
      if (!bucket) {
        bucket = {
          state: st,
          stateAbbr: f.stateAbbr || getStateAbbr(st),
          facilities: [],
        };
        grouped.set(st, bucket);
      }
      bucket.facilities.push(f);
    }

    const rollups = [];
    for (const bucket of grouped.values()) {
      const metrics = computeAggregateMetrics(bucket.facilities);
      const hasVerified = metrics.verifiedCount > 0;
      const coverageStatus =
        metrics.verifiedCount === 0
          ? "unmatched"
          : metrics.unmatchedCount > 0
            ? "partial"
            : "verified";
      rollups.push({
        state: bucket.state,
        stateAbbr: bucket.stateAbbr,
        facilityCount: metrics.facilityCount,
        verifiedCount: metrics.verifiedCount,
        unmatchedCount: metrics.unmatchedCount,
        coverageStatus,
        totalPopulation: hasVerified ? metrics.totalPopulation : null,
        weightedOccupancy: hasVerified ? metrics.weightedOccupancy : null,
        highStressCount: hasVerified ? metrics.highStressCount : null,
        highStressShare: hasVerified ? metrics.highStressShare : null,
        totalPrea: hasVerified ? metrics.totalPrea : null,
        preaRate: hasVerified ? metrics.preaRate : null,
        rateDelta: hasVerified && hasBaseline ? metrics.preaRate - baselineRate : null,
      });
    }

    return rollups;
  }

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

  function computeRadius(population) {
    if (population === null || population === undefined) return 5.5;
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
    const unmatchedTierCount =
      typeof manifest.tier_counts.unmatched === "number" ? manifest.tier_counts.unmatched : 0;
    const collisionSummary = manifest.metric_collision_summary || {};
    const verifiedCount =
      typeof collisionSummary.verified_facilities === "number"
        ? collisionSummary.verified_facilities
        : total;
    const unmatchedCount =
      typeof collisionSummary.unmatched_facilities === "number"
        ? collisionSummary.unmatched_facilities
        : unmatchedTierCount;

    const subtitleEl = document.getElementById("manifest-subtitle");
    if (subtitleEl) {
      subtitleEl.textContent = `${formatNumber(total)} Mapped Facilities (${formatNumber(verifiedCount)} Verified, ${formatNumber(unmatchedCount)} Unavailable) \u00b7 BJS CSFCF & PREA Dataset (v${manifest.dataset_version})`;
    }

    const countsEl = document.getElementById("manifest-counts");
    if (countsEl) {
      countsEl.textContent = `${formatNumber(total)} Mapped (${formatNumber(verifiedCount)} Verified, ${formatNumber(unmatchedCount)} Unavailable)`;
    }

    const verificationSelect = document.getElementById("filter-verification");
    if (verificationSelect) {
      const verifiedOpt = verificationSelect.querySelector('option[value="verified"]');
      const allOpt = verificationSelect.querySelector('option[value="all"]');
      const unmatchedOpt = verificationSelect.querySelector('option[value="unmatched"]');
      if (allOpt) allOpt.textContent = `Metrics: All Mapped (${formatNumber(total)})`;
      if (verifiedOpt) verifiedOpt.textContent = `Metrics: Verified Only (${formatNumber(verifiedCount)})`;
      if (unmatchedOpt) {
        unmatchedOpt.textContent = `Metrics: Metrics Unavailable (${formatNumber(unmatchedCount)})`;
      }
    }

    renderMapLegend();

    const tierSelect = document.getElementById("filter-tier");
    if (tierSelect) {
      const highOpt = tierSelect.querySelector('option[value="high_stress"]');
      const stdOpt = tierSelect.querySelector('option[value="standard"]');
      const unmatchedOpt = tierSelect.querySelector('option[value="unmatched"]');
      if (highOpt) highOpt.textContent = `High Stress (${formatNumber(highCount)})`;
      if (stdOpt) stdOpt.textContent = `Standard (${formatNumber(standardCount)})`;
      if (unmatchedOpt) {
        unmatchedOpt.textContent = `Metrics Unavailable (${formatNumber(unmatchedCount)})`;
      }
    }

    const methodologyEl = document.getElementById("manifest-methodology-body");
    if (methodologyEl) {
      const sourcesHtml = (manifest.sources || [])
        .map((src) => {
          const rawUrl = typeof src.url === "string" ? src.url.trim() : "";
          const hasHttpsUrl = /^https:\/\//i.test(rawUrl);
          const urlHtml = hasHttpsUrl
            ? `<span class="provenance-meta-value"><strong>Source URL:</strong> <a class="provenance-source-link" href="${escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(rawUrl)}</a></span>`
            : "";
          return `
          <li>
            <span class="provenance-meta-label">${escapeHtml(src.short_name)}</span>
            <span class="provenance-meta-value">${escapeHtml(src.name)}</span>
            <span class="provenance-meta-value"><strong>Vintage:</strong> ${escapeHtml(src.vintage)}</span>
            ${urlHtml}
          </li>`;
        })
        .join("");

      const lastVerified =
        typeof manifest.last_verified === "string" ? manifest.last_verified.trim() : "";
      const lastVerifiedHtml = lastVerified
        ? `
          <li>
            <span class="provenance-meta-label">Last Verified</span>
            <span class="provenance-meta-value tabular-nums">${escapeHtml(lastVerified)}</span>
          </li>`
        : "";

      const notes = manifest.methodology_notes || {};
      methodologyEl.innerHTML = `
        <ul class="provenance-meta-list">
          <li class="provenance-meta-warning">
            <span class="provenance-meta-label">Duplicate Metric Disclosure</span>
            <span class="provenance-meta-value">${escapeHtml(notes.duplicate_metrics || "")}</span>
          </li>
          ${sourcesHtml}
          ${lastVerifiedHtml}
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
      sampleNoteEl.textContent = `Baseline verified OLS (HC3 SE, n = ${formatNumber(manifest.regression_sample_size)}); recalculates live with active filters.`;
    }

    renderCoefficientsChart(manifest.published_model_coefficients || []);
  }

  const REGRESSION_LABELS = {
    psychiatric_unit: "Mental Health Unit",
    active_programs: "Program Richness",
    max_custody: "Max Custody Ratio",
    occupancy: "Overcrowding",
    staff_ratio: "Staff Ratio (per 100)",
  };

  function logGamma(z) {
    const p = [
      676.5203681218851, -1259.1392167224028, 771.32342877765313,
      -176.61502916214059, 12.507343278686905, -0.13857109526572012,
      9.9843695780195716e-6, 1.5056327351493116e-7,
    ];
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    z -= 1;
    let x = 0.99999999999980993;
    for (let i = 0; i < p.length; i++) x += p[i] / (z + i + 1);
    const t = z + p.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
  }

  function betacf(a, b, x) {
    const MAXIT = 200;
    const EPS = 3e-12;
    const FPMIN = 1e-30;
    const qab = a + b;
    const qap = a + 1;
    const qam = a - 1;
    let c = 1;
    let d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    let h = d;
    for (let m = 1; m <= MAXIT; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      const del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  function twoTailedTPValue(tVal, df) {
    if (!Number.isFinite(tVal) || df <= 0) return NaN;
    const x = df / (df + tVal * tVal);
    const a = df / 2;
    const b = 0.5;
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(
      logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
    );
    return x < (a + 1) / (a + b + 2)
      ? (bt * betacf(a, b, x)) / a
      : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }

  function invertMatrix(matrix) {
    const n = matrix.length;
    const aug = matrix.map((row, i) => [
      ...row,
      ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
    ]);
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
      }
      if (Math.abs(aug[pivot][col]) < 1e-12) return null;
      [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
      const div = aug[col][col];
      for (let j = 0; j < 2 * n; j++) aug[col][j] /= div;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = aug[r][col];
        for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[col][j];
      }
    }
    return aug.map((row) => row.slice(n));
  }

  function fitLiveOls(facilities, options) {
    const opts = options || {};
    const outcome = opts.outcome === "log" ? "log" : "linear";
    const seType = opts.seType === "ols" ? "ols" : "hc3";
    const requestedPreds = Array.isArray(opts.predictors)
      ? opts.predictors
      : state.regression.predictors;

    const rows = (Array.isArray(facilities) ? facilities : []).filter(
      (f) =>
        !isUnmatchedFacility(f) &&
        !isFlaggedDuplicate(f) &&
        f.prea_rate !== null &&
        Number.isFinite(f.prea_rate) &&
        requestedPreds.every((key) => f[key] !== null && f[key] !== undefined)
    );

    const n = rows.length;
    const toNum = (f, key) =>
      typeof f[key] === "boolean" ? (f[key] ? 1 : 0) : Number(f[key]);

    const activePreds = requestedPreds.filter((key) => {
      if (n < 2) return false;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < n; i++) {
        const v = toNum(rows[i], key);
        if (v < min) min = v;
        if (v > max) max = v;
      }
      return max - min > 1e-9;
    });

    const k = activePreds.length + 1;
    if (n <= k + 1 || activePreds.length === 0) {
      return {
        ok: false,
        sampleSize: n,
        outcome,
        seType,
        error: `Insufficient verified facilities with varying covariates (n = ${n}) to estimate live OLS.`,
        coefficients: [],
        predictionsById: new Map(),
      };
    }

    const X = rows.map((f) => [1, ...activePreds.map((key) => toNum(f, key))]);
    const y = rows.map((f) => (outcome === "log" ? Math.log1p(f.prea_rate) : f.prea_rate));

    const xtx = Array.from({ length: k }, () => Array(k).fill(0));
    const xty = Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < k; a++) {
        xty[a] += X[i][a] * y[i];
        for (let b = 0; b < k; b++) xtx[a][b] += X[i][a] * X[i][b];
      }
    }

    const xtxInv = invertMatrix(xtx);
    if (!xtxInv) {
      return {
        ok: false,
        sampleSize: n,
        outcome,
        seType,
        error: "Collinear covariates in current filter slice; broaden filters to estimate live OLS.",
        coefficients: [],
        predictionsById: new Map(),
      };
    }

    const beta = xtxInv.map((row) => row.reduce((s, v, j) => s + v * xty[j], 0));
    const yhat = X.map((xi) => xi.reduce((s, v, j) => s + v * beta[j], 0));
    const resid = y.map((yi, i) => yi - yhat[i]);

    const yMean = y.reduce((a, b) => a + b, 0) / n;
    const sse = resid.reduce((s, e) => s + e * e, 0);
    const sst = y.reduce((s, yi) => s + (yi - yMean) ** 2, 0);
    const rSquared = sst > 0 ? 1 - sse / sst : 0;
    const adjRSquared = 1 - ((1 - rSquared) * (n - 1)) / (n - k);

    let cov;
    if (seType === "hc3") {
      const meat = Array.from({ length: k }, () => Array(k).fill(0));
      for (let i = 0; i < n; i++) {
        let h = 0;
        for (let a = 0; a < k; a++) {
          let tmp = 0;
          for (let b = 0; b < k; b++) tmp += xtxInv[a][b] * X[i][b];
          h += X[i][a] * tmp;
        }
        const denom = Math.max(1e-6, 1 - h);
        const w = (resid[i] * resid[i]) / (denom * denom);
        for (let a = 0; a < k; a++) {
          for (let b = 0; b < k; b++) meat[a][b] += w * X[i][a] * X[i][b];
        }
      }
      const left = Array.from({ length: k }, (_, a) =>
        Array.from({ length: k }, (_, b) =>
          xtxInv[a].reduce((s, v, m) => s + v * meat[m][b], 0)
        )
      );
      cov = Array.from({ length: k }, (_, a) =>
        Array.from({ length: k }, (_, b) =>
          left[a].reduce((s, v, m) => s + v * xtxInv[m][b], 0)
        )
      );
    } else {
      const s2 = sse / (n - k);
      cov = xtxInv.map((row) => row.map((v) => v * s2));
    }

    const df = n - k;
    const coefficients = activePreds.map((key, idx) => {
      const cIdx = idx + 1;
      const coef = beta[cIdx];
      const se = Math.sqrt(Math.max(0, cov[cIdx][cIdx]));
      const tStat = se > 0 ? coef / se : NaN;
      const pVal = twoTailedTPValue(tStat, df);
      return {
        key,
        factor: REGRESSION_LABELS[key] || key,
        coefficient: coef,
        se,
        tStat,
        pValueNum: pVal,
        p_value: pVal < 0.001 ? "< 0.001" : `= ${pVal.toFixed(3)}`,
        direction: pVal >= 0.05 ? "neutral" : coef > 0 ? "risk" : "protective",
      };
    });

    const predictionsById = new Map();
    for (let i = 0; i < n; i++) {
      const predRate = outcome === "log" ? Math.expm1(yhat[i]) : yhat[i];
      const actualRate = rows[i].prea_rate;
      predictionsById.set(rows[i].id, {
        predicted: predRate,
        residual: actualRate - predRate,
      });
    }

    return {
      ok: true,
      sampleSize: n,
      df,
      outcome,
      seType,
      rSquared,
      adjRSquared,
      intercept: beta[0],
      smallSampleWarning: n < 30,
      droppedZeroVar: requestedPreds.filter((key) => !activePreds.includes(key)),
      coefficients,
      predictionsById,
    };
  }

  function renderLiveFindings(liveReg) {
    const aboutEl = document.getElementById("about");
    if (!aboutEl) return;
    if (!liveReg || !liveReg.ok) {
      aboutEl.innerHTML = `<p>${escapeHtml(
        (liveReg && liveReg.error) || "Broaden active filters to view live multivariate findings."
      )}</p>`;
      return;
    }

    const sigProtective = liveReg.coefficients
      .filter((c) => c.direction === "protective")
      .sort((a, b) => Math.abs(b.coefficient) - Math.abs(a.coefficient));
    const sigRisk = liveReg.coefficients
      .filter((c) => c.direction === "risk")
      .sort((a, b) => Math.abs(b.coefficient) - Math.abs(a.coefficient));
    const nonSig = liveReg.coefficients.filter((c) => c.direction === "neutral");

    const unitLabel =
      liveReg.outcome === "log" ? "ln(1 + PREA Rate)" : "PREA allegations per 100 inmates";

    const p1 = sigProtective.length
      ? `Across <strong>${formatNumber(liveReg.sampleSize)} verified facilities</strong> (${escapeHtml(
          liveReg.seType.toUpperCase()
        )} SE), statistically significant protective predictors on ${escapeHtml(unitLabel)} include ${sigProtective
          .map(
            (c) =>
              `<span class="text-protective">${escapeHtml(c.factor)} (${c.coefficient.toFixed(
                2
              )}, p ${escapeHtml(c.p_value)})</span>`
          )
          .join(", ")}.`
      : `In this filtered cohort (<strong>n = ${formatNumber(
          liveReg.sampleSize
        )}</strong>), no covariates reach protective significance at p &lt; 0.05.`;

    const riskPart = sigRisk.length
      ? `Significant positive risk correlates: ${sigRisk
          .map(
            (c) =>
              `<span class="text-risk">${escapeHtml(c.factor)} (+${c.coefficient.toFixed(
                2
              )}, p ${escapeHtml(c.p_value)})</span>`
          )
          .join(", ")}. `
      : "";
    const nsPart = nonSig.length
      ? `Not statistically significant (p &ge; 0.05): ${nonSig
          .map(
            (c) =>
              `${escapeHtml(c.factor)} (${c.coefficient >= 0 ? "+" : ""}${c.coefficient.toFixed(
                2
              )}, p ${escapeHtml(c.p_value)})`
          )
          .join(", ")}.`
      : "";

    aboutEl.innerHTML = `<p>${p1}</p><p>${riskPart}${nsPart}</p>`;
  }

  function renderLiveRegressionPanel(liveReg) {
    const sampleNoteEl = document.getElementById("regression-sample-note");
    if (!liveReg || !liveReg.ok) {
      if (sampleNoteEl) {
        sampleNoteEl.textContent =
          (liveReg && liveReg.error) || "Live regression unavailable for current slice.";
      }
      renderCoefficientsChart([]);
      renderLiveFindings(liveReg);
      return;
    }

    const modeLabel = liveReg.outcome === "log" ? "ln(1 + Rate)" : "Rate / 100";
    const seLabel = liveReg.seType.toUpperCase();
    const warnSuffix = liveReg.smallSampleWarning
      ? " · Small sample (n < 30): exploratory only."
      : "";
    const droppedSuffix = liveReg.droppedZeroVar.length
      ? ` · Constant covariate(s) excluded: ${liveReg.droppedZeroVar
          .map((k) => REGRESSION_LABELS[k] || k)
          .join(", ")}.`
      : "";

    if (sampleNoteEl) {
      sampleNoteEl.textContent =
        `Live OLS (${modeLabel}, ${seLabel} SE) on n = ${formatNumber(liveReg.sampleSize)} verified facilities ` +
        `· R² = ${liveReg.rSquared.toFixed(3)} (Adj. R² = ${liveReg.adjRSquared.toFixed(3)})${warnSuffix}${droppedSuffix}`;
    }

    renderCoefficientsChart(liveReg.coefficients);
    renderLiveFindings(liveReg);
  }

  function renderCoefficientsChart(coefficients) {
    const container = document.getElementById("coefficients-chart");
    if (!container) return;

    if (!Array.isArray(coefficients) || coefficients.length === 0) {
      container.innerHTML =
        '<div class="coef-row" role="listitem"><span class="coef-factor">Broaden filters to estimate multivariate coefficients.</span></div>';
      return;
    }

    const maxAbs = Math.max(
      ...coefficients.map((c) => Math.abs(Number(c.coefficient) || 0)),
      0.5
    );

    container.innerHTML = coefficients
      .map((item) => {
        const val = Number(item.coefficient);
        const absPct = Math.max(3, Math.min(95, (Math.abs(val) / maxAbs) * 95));
        const formattedVal = val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
        let toneClass = "is-neutral";
        if (item.direction === "risk") {
          toneClass = "is-risk";
        } else if (item.direction === "protective") {
          toneClass = "is-protective";
        } else if (!item.direction) {
          toneClass = val > 0 ? "is-risk" : Math.abs(val) < 0.1 ? "is-neutral" : "is-protective";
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

  function createPanResetControl(map) {
    const PanResetControl = L.Control.extend({
      options: { position: "bottomright" },
      onAdd() {
        const container = L.DomUtil.create("div", "map-pan-toolbar leaflet-bar");
        container.id = "map-pan-toolbar";
        container.setAttribute("role", "group");
        container.setAttribute("aria-label", "Map pan and reset controls");

        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);

        const actions = [
          {
            key: "north",
            symbol: "\u2191",
            label: "Pan map north",
            run: () => {
              map.panBy([0, -PAN_STEP_PX]);
              announce("Panned map north");
            },
          },
          {
            key: "west",
            symbol: "\u2190",
            label: "Pan map west",
            run: () => {
              map.panBy([-PAN_STEP_PX, 0]);
              announce("Panned map west");
            },
          },
          {
            key: "reset",
            symbol: "\u2302",
            label: "Reset map view",
            run: () => {
              map.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
              announce("Reset map view to continental United States");
            },
          },
          {
            key: "east",
            symbol: "\u2192",
            label: "Pan map east",
            run: () => {
              map.panBy([PAN_STEP_PX, 0]);
              announce("Panned map east");
            },
          },
          {
            key: "south",
            symbol: "\u2193",
            label: "Pan map south",
            run: () => {
              map.panBy([0, PAN_STEP_PX]);
              announce("Panned map south");
            },
          },
        ];

        for (const action of actions) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "map-pan-btn";
          btn.dataset.pan = action.key;
          btn.setAttribute("aria-label", action.label);
          btn.title = action.label;
          btn.textContent = action.symbol;
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            action.run();
          });
          container.appendChild(btn);
        }

        return container;
      },
    });

    return new PanResetControl().addTo(map);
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
        applyBasemapMarkerPalette("dark");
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
        applyBasemapMarkerPalette("dark");
      });
    }
  }

  function initMap() {
    const map = L.map("map-container", {
      center: DEFAULT_MAP_CENTER,
      zoom: DEFAULT_MAP_ZOOM,
      minZoom: MIN_MAP_ZOOM,
      maxZoom: MAX_MAP_ZOOM,
      zoomControl: true,
      preferCanvas: true,
    });

    map.zoomControl.setPosition("topright");

    // Ensure Space activates Leaflet zoom anchors in addition to Enter
    const zoomContainer = map.zoomControl.getContainer();
    if (zoomContainer) {
      zoomContainer.querySelectorAll("a").forEach((anchor) => {
        anchor.addEventListener("keydown", (e) => {
          if (e.key === " ") {
            e.preventDefault();
            anchor.click();
          }
        });
      });
    }

    map.on("zoomend", () => {
      announce(`Map zoom level ${map.getZoom()}`);
    });

    map.on("moveend", () => {
      if (state.isRestoringUrl) return;
      syncUrlState();
    });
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
    const unmatchedLayer = L.featureGroup().addTo(map);

    const baseLayers = {
      "Dark Gray (Esri)": darkBasemap,
      "Dark Street (OSM)": osmDarkBasemap,
      "Light Gray (Esri)": lightBasemap,
    };

    const overlays = {
      '<span class="layer-swatch layer-swatch-high" aria-hidden="true"></span> High Stress / PREA Concern (Dashed Ring)':
        highStressLayer,
      '<span class="layer-swatch layer-swatch-standard" aria-hidden="true"></span> Standard Facility (Solid Ring)':
        standardLayer,
      '<span class="layer-swatch layer-swatch-unmatched" aria-hidden="true"></span> Metrics Unavailable (Unmatched)':
        unmatchedLayer,
    };

    const layerControl = L.control
      .layers(baseLayers, overlays, {
        position: "topright",
        collapsed: true,
        autoZIndex: true,
      })
      .addTo(map);

    state.layerControlEnhancer = enhanceLeafletLayerControl(layerControl);
    if (!state.overlayFocusManager) {
      state.overlayFocusManager = createOverlayFocusManager();
    }

    createPanResetControl(map);

    map.on("baselayerchange", (e) => {
      applyBasemapMarkerPalette(e.layer === lightBasemap ? "light" : "dark");
    });

    // Reusable Canvas focus ring for O(1) keyboard marker navigation
    state.keyboardFocusRing = L.circleMarker(DEFAULT_MAP_CENTER, {
      radius: HIT_TARGET_RADIUS + 3,
      color: "#38bdf8",
      weight: 3,
      opacity: 1,
      fillOpacity: 0,
      interactive: false,
    });

    const mapContainer = map.getContainer();
    if (mapContainer) {
      mapContainer.addEventListener("keydown", (e) => {
        if (e.target !== mapContainer) return;

        if (e.key === "]" || e.key === "[") {
          e.preventDefault();
          if (!state.filtered.length) {
            clearKeyboardMarkerFocus();
            announce("No visible facilities to navigate");
            return;
          }
          if (e.key === "]") {
            state.keyboardFocusIndex =
              state.keyboardFocusIndex < 0
                ? 0
                : (state.keyboardFocusIndex + 1) % state.filtered.length;
          } else {
            state.keyboardFocusIndex =
              state.keyboardFocusIndex <= 0
                ? state.filtered.length - 1
                : state.keyboardFocusIndex - 1;
          }
          const facility = state.filtered[state.keyboardFocusIndex];
          state.keyboardFocusFacilityId = facility.id;
          showKeyboardMarkerFocus(facility);
        } else if (e.key === "Enter" || e.key === " ") {
          if (
            state.keyboardFocusIndex < 0 ||
            state.keyboardFocusIndex >= state.filtered.length
          ) {
            return;
          }
          e.preventDefault();
          const facility = state.filtered[state.keyboardFocusIndex];
          const entry = state.markerMap.get(facility);
          if (!entry) return;
          if (!map.hasLayer(entry.layerGroup)) {
            entry.layerGroup.addTo(map);
          }
          if (state.overlayFocusManager) {
            state.overlayFocusManager.preparePopupFocus({
              element: mapContainer,
              fallbackId: "map-container",
            });
          } else {
            state.lastTriggerEl = mapContainer;
            state.shouldFocusPopup = true;
          }
          entry.hitMarker.openPopup();
          announce(`Opened details for ${entry.ariaLabel}`);
        } else if (e.key === "Escape" && !map._popup) {
          clearKeyboardMarkerFocus();
        }
      });
    }

    map.on("click", () => {
      clearKeyboardMarkerFocus();
    });

    // Manage focus on popup open/close via OverlayFocusManager (WCAG 2.2 SC 2.1.1, SC 2.4.3)
    map.on("popupopen", (e) => {
      if (state.overlayFocusManager) {
        state.overlayFocusManager.handlePopupOpen(e);
      }
    });

    map.on("popupclose", (e) => {
      if (
        state.keyboardFocusFacilityId !== null &&
        (!state.filtered.length ||
          !state.filtered.some((f) => f.id === state.keyboardFocusFacilityId))
      ) {
        clearKeyboardMarkerFocus();
      }
      const closedMarker = e && e.popup ? e.popup._source : null;
      const activeMarker =
        state.activeFacilityId !== null ? state.markerById.get(state.activeFacilityId) : null;
      if (
        !state.isSelectingFacility &&
        state.activeFacilityId !== null &&
        activeMarker &&
        closedMarker === activeMarker
      ) {
        clearFacilitySelection({ closePopup: false, syncUrl: true });
      }
      if (state.overlayFocusManager) {
        state.overlayFocusManager.restorePopupTriggerFocus();
      }
    });

    state.map = map;
    state.highStressLayer = highStressLayer;
    state.standardLayer = standardLayer;
    state.unmatchedLayer = unmatchedLayer;
    state.layerControl = layerControl;
  }

  function buildTooltipHtml(facility) {
    if (isUnmatchedFacility(facility)) {
      return `
        <div class="tooltip-title">${escapeHtml(facility.name)}</div>
        <div class="tooltip-meta">
          ${escapeHtml(facility.state)} &middot; <span class="tooltip-tier-unmatched">Metrics Unavailable</span>
        </div>
        <div class="tooltip-meta">No verified composite BJS CSFCF / PREA match</div>
      `;
    }

    const isHigh = facility.risk_tier === "high_stress";
    const tierLabel = isHigh ? "High Stress" : "Standard";
    const tierClass = isHigh ? "tooltip-tier-high" : "tooltip-tier-standard";
    const flagLine = isFlaggedDuplicate(facility)
      ? `<div class="tooltip-flag">Unverified duplicate metrics (${formatNumber(facility.collisionGroupSize)} facilities share values)</div>`
      : "";
    const activeMetric = COLOR_METRICS[state.colorBy] || COLOR_METRICS[DEFAULT_COLOR_BY];
    const metricHighlightLine =
      state.colorBy !== DEFAULT_COLOR_BY && activeMetric && typeof activeMetric.formatTooltip === "function"
        ? `<div class="tooltip-metric-highlight">${escapeHtml(activeMetric.formatTooltip(facility))}</div>`
        : "";

    return `
      <div class="tooltip-title">${escapeHtml(facility.name)}</div>
      ${metricHighlightLine}
      <div class="tooltip-meta">
        ${escapeHtml(facility.state)} &middot; <span class="${tierClass}">${escapeHtml(tierLabel)}</span> &middot;
        Pop: ${escapeHtml(formatNumber(facility.population))} &middot; PREA: ${escapeHtml(formatNumber(facility.prea_incidents))} (${escapeHtml(formatFixed2(facility.prea_rate))}/100)
      </div>
      ${flagLine}
    `;
  }

  function buildPopupHtml(facility) {
    if (isUnmatchedFacility(facility)) {
      return `
        <div class="facility-popup">
          <div class="popup-header">
            <div class="popup-eyebrow is-standard">
              ${escapeHtml(facility.jurisdiction)} | ${escapeHtml(facility.state)}
            </div>
            <h3 class="popup-title">${escapeHtml(facility.name)}</h3>
            <div class="popup-risk-row">
              <span class="risk-badge risk-badge-unmatched">Metrics Unavailable</span>
            </div>
          </div>
          <div class="popup-info-banner" role="note">
            <strong>Metrics withheld (no verified composite match):</strong>
            This facility could not be uniquely matched on (name, state, jurisdiction) to upstream BJS CSFCF and PREA tables, so cloned values from the legacy export are omitted.
          </div>
          <div class="popup-grid">
            <div class="popup-tile">
              <div class="popup-tile-label">Population</div>
              <div class="popup-tile-value tabular-nums">Unavailable</div>
            </div>
            <div class="popup-tile">
              <div class="popup-tile-label">Occupancy</div>
              <div class="popup-tile-value tabular-nums">Unavailable</div>
            </div>
            <div class="popup-tile">
              <div class="popup-tile-label">Staff per 100</div>
              <div class="popup-tile-value tabular-nums">Unavailable</div>
            </div>
            <div class="popup-tile">
              <div class="popup-tile-label">Psych Unit</div>
              <div class="popup-tile-value">Unavailable</div>
            </div>
            <div class="popup-tile">
              <div class="popup-tile-label">Active Programs</div>
              <div class="popup-tile-value tabular-nums">Unavailable</div>
            </div>
            <div class="popup-tile">
              <div class="popup-tile-label">Max Custody</div>
              <div class="popup-tile-value tabular-nums">Unavailable</div>
            </div>
            <div class="popup-tile popup-tile-wide">
              <span class="popup-tile-label">PREA Abuse Incidents</span>
              <span class="popup-tile-value tabular-nums">Unavailable</span>
            </div>
          </div>
          <div class="popup-source-note">
            <span>Source: BJS Census (CSFCF) &amp; PREA</span>
            <span>Unmatched Record</span>
          </div>
          <div class="popup-actions">
            <button
              type="button"
              class="popup-fact-sheet-btn"
              data-fact-sheet-facility="${escapeHtml(facility.id)}"
              aria-label="Open printable fact sheet for ${escapeHtml(formatTitleCase(facility.name))}"
            >
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                <polyline points="14 2 14 8 20 8"></polyline>
                <line x1="16" y1="13" x2="8" y2="13"></line>
                <line x1="16" y1="17" x2="8" y2="17"></line>
              </svg>
              <span>Fact Sheet</span>
            </button>
          </div>
          <div class="popup-glossary">
            <strong>PREA:</strong> Prison Rape Elimination Act &middot;
            <strong>BJS CSFCF:</strong> Bureau of Justice Statistics Census of State &amp; Federal Adult Correctional Facilities
          </div>
        </div>
      `;
    }

    const isHigh = facility.risk_tier === "high_stress";
    const flagged = isFlaggedDuplicate(facility);
    const eyebrowClass = isHigh ? "is-high" : "is-standard";
    const riskBadgeClass = isHigh ? "risk-badge-high" : "risk-badge-standard";
    const riskLabel = isHigh ? "High Stress / PREA Concern" : "Standard Facility";
    const psychText = facility.psychiatric_unit ? "Yes" : "No";
    const psychClass = facility.psychiatric_unit ? "is-positive" : "";
    const ratePer100 = formatFixed2(facility.prea_rate);
    const verificationBadge = flagged
      ? '<span class="risk-badge risk-badge-flagged">Unverified Duplicate</span>'
      : '<span class="risk-badge risk-badge-verified">Verified Metrics</span>';
    const warningBanner = flagged
      ? `<div class="popup-warning-banner" role="note">
          <strong>Unverified duplicate metrics (${escapeHtml(facility.collision_group_id || "")}):</strong>
          Metrics are shared identically across ${formatNumber(facility.collisionGroupSize)} mapped facilities${
          facility.collisionCrossState
            ? ` in ${formatNumber(facility.collisionStateCount)} states`
            : ""
        } from the source export. Verify with agency records before citing.
        </div>`
      : "";

    return `
      <div class="facility-popup">
        <div class="popup-header">
          <div class="popup-eyebrow ${eyebrowClass}">
            ${escapeHtml(facility.jurisdiction)} | ${escapeHtml(facility.state)}
          </div>
          <h3 class="popup-title">${escapeHtml(facility.name)}</h3>
          <div class="popup-risk-row">
            <span class="risk-badge ${riskBadgeClass}">${riskLabel}</span>
            ${verificationBadge}
          </div>
        </div>
        ${warningBanner}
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
          ${(() => {
            const predObj = state.regression.predictionsById.get(facility.id);
            if (!predObj) return "";
            const tone =
              predObj.residual > 0.5
                ? "is-alert"
                : predObj.residual < -0.5
                ? "is-positive"
                : "";
            return `<div class="popup-tile popup-tile-wide">
            <span class="popup-tile-label">Live Model Residual (Actual &minus; Pred)</span>
            <span class="popup-tile-value ${tone} tabular-nums">
              ${escapeHtml(formatSignedFixed2(predObj.residual))}
              <span class="popup-rate">(Pred ${escapeHtml(formatFixed2(predObj.predicted))} / 100)</span>
            </span>
          </div>`;
          })()}
        </div>
        <div class="popup-source-note">
          <span>Source: BJS Census (CSFCF) &amp; PREA</span>
          <span>${isHigh ? "High Stress Tier" : "Standard Tier"}</span>
        </div>
        <div class="popup-actions">
          <button
            type="button"
            class="popup-fact-sheet-btn"
            data-fact-sheet-facility="${escapeHtml(facility.id)}"
            aria-label="Open printable fact sheet for ${escapeHtml(formatTitleCase(facility.name))}"
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
            </svg>
            <span>Fact Sheet</span>
          </button>
        </div>
        <div class="popup-glossary">
          <strong>PREA:</strong> Prison Rape Elimination Act &middot;
          <strong>BJS CSFCF:</strong> Bureau of Justice Statistics Census of State &amp; Federal Adult Correctional Facilities
        </div>
      </div>
    `;
  }

  const INACTIVE_OUTER_RING_STYLE = {
    stroke: false,
    fill: false,
    opacity: 0,
    fillOpacity: 0,
    dashArray: null,
    interactive: false,
  };

  function makeVisualStyle(fillColor, color, opts) {
    const o = opts || {};
    return {
      stroke: true,
      fill: true,
      color,
      weight: o.weight != null ? o.weight : 1.5,
      opacity: o.opacity != null ? o.opacity : 0.95,
      dashArray: o.dashArray !== undefined ? o.dashArray : null,
      fillColor,
      fillOpacity: o.fillOpacity != null ? o.fillOpacity : 0.85,
      interactive: false,
    };
  }

  function makeOuterRingStyle(color, opts) {
    const o = opts || {};
    return {
      stroke: true,
      fill: false,
      color,
      weight: o.weight != null ? o.weight : 1.5,
      opacity: o.opacity != null ? o.opacity : 0.9,
      dashArray: o.dashArray !== undefined ? o.dashArray : "4, 3",
      fillOpacity: 0,
      interactive: false,
    };
  }

  const MARKER_PALETTES = {
    dark: {
      high_stress: makeVisualStyle("#ff5451", "#ffc107", {
        weight: 2,
        opacity: 0.95,
        dashArray: "4, 3",
        fillOpacity: 0.85,
      }),
      high_stress_outer: makeOuterRingStyle("#ffc107", {
        weight: 1.5,
        opacity: 0.9,
        dashArray: "4, 3",
      }),
      standard: makeVisualStyle("#4d8eff", "#dae2fd", {
        weight: 1.5,
        opacity: 0.95,
        dashArray: null,
        fillOpacity: 0.85,
      }),
      unmatched: makeVisualStyle("#64748b", "#cbd5e1", {
        weight: 1.5,
        opacity: 0.85,
        dashArray: "2, 3",
        fillOpacity: 0.65,
      }),
    },
    light: {
      high_stress: makeVisualStyle("#b71c1c", "#7a3e00", {
        weight: 2,
        opacity: 1,
        dashArray: "4, 3",
        fillOpacity: 0.9,
      }),
      high_stress_outer: makeOuterRingStyle("#7a3e00", {
        weight: 1.8,
        opacity: 1,
        dashArray: "4, 3",
      }),
      standard: makeVisualStyle("#0d47a1", "#0b1326", {
        weight: 1.8,
        opacity: 1,
        dashArray: null,
        fillOpacity: 0.9,
      }),
      unmatched: makeVisualStyle("#64748b", "#334155", {
        weight: 1.5,
        opacity: 0.9,
        dashArray: "2, 3",
        fillOpacity: 0.7,
      }),
    },
  };

  function makeSequentialBins(specs) {
    return specs.map((spec) => ({
      key: spec.key,
      label: spec.label,
      ringStyle: spec.dashed ? "dashed" : "solid",
      dark: {
        visual: makeVisualStyle(spec.darkFill, spec.darkStroke, {
          weight: spec.dashed ? 2 : 1.5,
          opacity: 0.95,
          dashArray: spec.dashed ? "4, 3" : null,
          fillOpacity: 0.88,
        }),
        outer: spec.dashed
          ? makeOuterRingStyle(spec.darkRing || spec.darkStroke, {
              weight: 1.5,
              opacity: 0.9,
              dashArray: "4, 3",
            })
          : INACTIVE_OUTER_RING_STYLE,
      },
      light: {
        visual: makeVisualStyle(spec.lightFill, spec.lightStroke, {
          weight: spec.dashed ? 2 : 1.7,
          opacity: 1,
          dashArray: spec.dashed ? "4, 3" : null,
          fillOpacity: 0.9,
        }),
        outer: spec.dashed
          ? makeOuterRingStyle(spec.lightRing || spec.lightStroke, {
              weight: 1.8,
              opacity: 1,
              dashArray: "4, 3",
            })
          : INACTIVE_OUTER_RING_STYLE,
      },
    }));
  }

  const COLOR_METRICS = {
    risk_tier: {
      label: "Risk Tier",
      formatTooltip: (f) =>
        `Risk Tier: ${f.risk_tier === "high_stress" ? "High Stress" : "Standard"}`,
      getBinKey: (f) => (f.risk_tier === "high_stress" ? "high_stress" : "standard"),
      bins: [
        {
          key: "high_stress",
          label: "High Stress (Dashed Ring)",
          ringStyle: "dashed",
          dark: {
            visual: MARKER_PALETTES.dark.high_stress,
            outer: MARKER_PALETTES.dark.high_stress_outer,
          },
          light: {
            visual: MARKER_PALETTES.light.high_stress,
            outer: MARKER_PALETTES.light.high_stress_outer,
          },
        },
        {
          key: "standard",
          label: "Standard Facility (Solid Ring)",
          ringStyle: "solid",
          dark: {
            visual: MARKER_PALETTES.dark.standard,
            outer: INACTIVE_OUTER_RING_STYLE,
          },
          light: {
            visual: MARKER_PALETTES.light.standard,
            outer: INACTIVE_OUTER_RING_STYLE,
          },
        },
      ],
    },
    occupancy: {
      label: "Occupancy (%)",
      formatTooltip: (f) => `Occupancy: ${formatFixed1(f.occupancy)}%`,
      getBinKey: (f) => {
        const val = Number(f.occupancy);
        if (val < 75) return "lt75";
        if (val < 90) return "75_90";
        if (val < 100) return "90_100";
        if (val < 125) return "100_125";
        return "gte125";
      },
      bins: makeSequentialBins([
        {
          key: "lt75",
          label: "<75%",
          darkFill: "#3b82f6",
          darkStroke: "#dbeafe",
          lightFill: "#1d4ed8",
          lightStroke: "#0f172a",
        },
        {
          key: "75_90",
          label: "75–90%",
          darkFill: "#2dd4bf",
          darkStroke: "#ccfbf1",
          lightFill: "#0f766e",
          lightStroke: "#0f172a",
        },
        {
          key: "90_100",
          label: "90–100%",
          darkFill: "#facc15",
          darkStroke: "#fef9c3",
          lightFill: "#a16207",
          lightStroke: "#0f172a",
        },
        {
          key: "100_125",
          label: "100–125%",
          darkFill: "#fb923c",
          darkStroke: "#ffedd5",
          lightFill: "#c2410c",
          lightStroke: "#0f172a",
        },
        {
          key: "gte125",
          label: "≥125%",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
      ]),
    },
    staff_ratio: {
      label: "Staff per 100",
      formatTooltip: (f) => `Staff per 100: ${formatFixed1(f.staff_ratio)}`,
      getBinKey: (f) => {
        const val = Number(f.staff_ratio);
        if (val < 15) return "lt15";
        if (val < 25) return "15_25";
        if (val < 35) return "25_35";
        if (val < 50) return "35_50";
        return "gte50";
      },
      bins: makeSequentialBins([
        {
          key: "lt15",
          label: "<15",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
        {
          key: "15_25",
          label: "15–25",
          darkFill: "#fb923c",
          darkStroke: "#ffedd5",
          lightFill: "#c2410c",
          lightStroke: "#0f172a",
        },
        {
          key: "25_35",
          label: "25–35",
          darkFill: "#facc15",
          darkStroke: "#fef9c3",
          lightFill: "#a16207",
          lightStroke: "#0f172a",
        },
        {
          key: "35_50",
          label: "35–50",
          darkFill: "#2dd4bf",
          darkStroke: "#ccfbf1",
          lightFill: "#0f766e",
          lightStroke: "#0f172a",
        },
        {
          key: "gte50",
          label: "≥50",
          darkFill: "#3b82f6",
          darkStroke: "#dbeafe",
          lightFill: "#1d4ed8",
          lightStroke: "#0f172a",
        },
      ]),
    },
    prea_incidents: {
      label: "PREA Incidents",
      formatTooltip: (f) =>
        `PREA Incidents: ${formatNumber(f.prea_incidents)} (${formatFixed2(f.prea_rate)}/100)`,
      getBinKey: (f) => {
        const val = Number(f.prea_incidents);
        if (val < 12) return "lt12";
        if (val < 24) return "12_23";
        return "gte24";
      },
      bins: makeSequentialBins([
        {
          key: "lt12",
          label: "<12",
          darkFill: "#38bdf8",
          darkStroke: "#e0f2fe",
          lightFill: "#0369a1",
          lightStroke: "#0f172a",
        },
        {
          key: "12_23",
          label: "12–23",
          darkFill: "#f59e0b",
          darkStroke: "#fef3c7",
          lightFill: "#b45309",
          lightStroke: "#0f172a",
        },
        {
          key: "gte24",
          label: "≥24",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
      ]),
    },
    max_custody: {
      label: "Max Custody (%)",
      formatTooltip: (f) => `Max Custody: ${formatFixed1(f.max_custody)}%`,
      getBinKey: (f) => {
        const val = Number(f.max_custody);
        if (val <= 0) return "eq0";
        if (val < 10) return "0_10";
        if (val < 25) return "10_25";
        if (val < 50) return "25_50";
        return "gte50";
      },
      bins: makeSequentialBins([
        {
          key: "eq0",
          label: "0%",
          darkFill: "#3b82f6",
          darkStroke: "#dbeafe",
          lightFill: "#1d4ed8",
          lightStroke: "#0f172a",
        },
        {
          key: "0_10",
          label: ">0–10%",
          darkFill: "#2dd4bf",
          darkStroke: "#ccfbf1",
          lightFill: "#0f766e",
          lightStroke: "#0f172a",
        },
        {
          key: "10_25",
          label: "10–25%",
          darkFill: "#facc15",
          darkStroke: "#fef9c3",
          lightFill: "#a16207",
          lightStroke: "#0f172a",
        },
        {
          key: "25_50",
          label: "25–50%",
          darkFill: "#fb923c",
          darkStroke: "#ffedd5",
          lightFill: "#c2410c",
          lightStroke: "#0f172a",
        },
        {
          key: "gte50",
          label: "≥50%",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
      ]),
    },
    active_programs: {
      label: "Active Programs",
      formatTooltip: (f) => `Active Programs: ${formatNumber(f.active_programs)}`,
      getBinKey: (f) => {
        const val = Number(f.active_programs);
        if (val <= 0) return "0";
        if (val === 1) return "1";
        if (val === 2) return "2";
        if (val === 3) return "3";
        return "4";
      },
      bins: makeSequentialBins([
        {
          key: "0",
          label: "0",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
        {
          key: "1",
          label: "1",
          darkFill: "#fb923c",
          darkStroke: "#ffedd5",
          lightFill: "#c2410c",
          lightStroke: "#0f172a",
        },
        {
          key: "2",
          label: "2",
          darkFill: "#facc15",
          darkStroke: "#fef9c3",
          lightFill: "#a16207",
          lightStroke: "#0f172a",
        },
        {
          key: "3",
          label: "3",
          darkFill: "#2dd4bf",
          darkStroke: "#ccfbf1",
          lightFill: "#0f766e",
          lightStroke: "#0f172a",
        },
        {
          key: "4",
          label: "4",
          darkFill: "#3b82f6",
          darkStroke: "#dbeafe",
          lightFill: "#1d4ed8",
          lightStroke: "#0f172a",
        },
      ]),
    },
    psychiatric_unit: {
      label: "Psychiatric Unit",
      formatTooltip: (f) =>
        `Psychiatric Unit: ${f.psychiatric_unit ? "Yes (Dedicated Unit)" : "No"}`,
      getBinKey: (f) => (f.psychiatric_unit ? "yes" : "no"),
      bins: makeSequentialBins([
        {
          key: "yes",
          label: "Psych Unit (Dashed Ring)",
          dashed: true,
          darkFill: "#14b8a6",
          darkStroke: "#99f6e4",
          darkRing: "#5eead4",
          lightFill: "#0f766e",
          lightStroke: "#042f2e",
          lightRing: "#0f766e",
        },
        {
          key: "no",
          label: "No Psych Unit (Solid Ring)",
          darkFill: "#c084fc",
          darkStroke: "#f3e8ff",
          lightFill: "#6d28d9",
          lightStroke: "#1e1b4b",
        },
      ]),
    },
    model_residual: {
      label: "Model Residual (Actual − Pred)",
      formatTooltip: (f) => {
        const res = state.regression.predictionsById.get(f.id);
        return res
          ? `Model Residual: ${formatSignedFixed2(res.residual)} (Pred ${formatFixed2(res.predicted)}/100)`
          : "Model Residual: Unavailable for current slice";
      },
      getBinKey: (f) => {
        const res = state.regression.predictionsById.get(f.id);
        if (!res || !Number.isFinite(res.residual)) return "near_zero";
        if (res.residual <= -1.0) return "much_lower";
        if (res.residual < -0.25) return "lower";
        if (res.residual <= 0.5) return "near_zero";
        if (res.residual <= 2.0) return "higher";
        return "much_higher";
      },
      bins: makeSequentialBins([
        {
          key: "much_lower",
          label: "≤ −1.0 (Better)",
          darkFill: "#10b981",
          darkStroke: "#d1fae5",
          lightFill: "#047857",
          lightStroke: "#0f172a",
        },
        {
          key: "lower",
          label: "−1.0 to −0.25",
          darkFill: "#2dd4bf",
          darkStroke: "#ccfbf1",
          lightFill: "#0f766e",
          lightStroke: "#0f172a",
        },
        {
          key: "near_zero",
          label: "−0.25 to +0.5",
          darkFill: "#94a3b8",
          darkStroke: "#e2e8f0",
          lightFill: "#475569",
          lightStroke: "#0f172a",
        },
        {
          key: "higher",
          label: "+0.5 to +2.0",
          darkFill: "#fb923c",
          darkStroke: "#ffedd5",
          lightFill: "#c2410c",
          lightStroke: "#0f172a",
        },
        {
          key: "much_higher",
          label: "> +2.0 (Oversight)",
          dashed: true,
          darkFill: "#ef4444",
          darkStroke: "#fef08a",
          darkRing: "#fef08a",
          lightFill: "#991b1b",
          lightStroke: "#7a3e00",
          lightRing: "#7a3e00",
        },
      ]),
    },
  };

  function getMarkerPalette() {
    return MARKER_PALETTES[state.basemapTheme] || MARKER_PALETTES.dark;
  }

  function getFacilityMarkerStyles(facility, colorBy, theme) {
    const activeTheme = theme === "light" ? "light" : "dark";
    const palette = MARKER_PALETTES[activeTheme] || MARKER_PALETTES.dark;
    if (isUnmatchedFacility(facility)) {
      return {
        binKey: "unmatched",
        visualStyle: palette.unmatched,
        outerStyle: INACTIVE_OUTER_RING_STYLE,
      };
    }
    const metric = COLOR_METRICS[colorBy] || COLOR_METRICS[DEFAULT_COLOR_BY];
    const binKey = metric.getBinKey(facility);
    const bin = metric.bins.find((b) => b.key === binKey) || metric.bins[0];
    const themeSpec = bin[activeTheme] || bin.dark;
    return {
      binKey: bin.key,
      visualStyle: themeSpec.visual,
      outerStyle: themeSpec.outer || INACTIVE_OUTER_RING_STYLE,
    };
  }

  function applyMarkerStyles() {
    const colorBy = state.colorBy;
    const theme = state.basemapTheme;
    for (const entry of state.facilityIndex) {
      const { visualStyle, outerStyle } = getFacilityMarkerStyles(entry.facility, colorBy, theme);
      if (entry.visualMarker && typeof entry.visualMarker.setStyle === "function") {
        entry.visualMarker.setStyle(visualStyle);
      }
      if (entry.outerRing && typeof entry.outerRing.setStyle === "function") {
        entry.outerRing.setStyle(outerStyle);
      }
    }
  }

  function renderMapLegend(facilitiesOverride) {
    const container = document.getElementById("legend-swatches");
    const legendEl = document.getElementById("map-legend");
    if (legendEl) {
      legendEl.classList.toggle("is-light-basemap", state.basemapTheme === "light");
    }
    if (!container) return;

    const activeTheme = state.basemapTheme === "light" ? "light" : "dark";
    const metric = COLOR_METRICS[state.colorBy] || COLOR_METRICS[DEFAULT_COLOR_BY];
    const source =
      facilitiesOverride !== undefined
        ? facilitiesOverride
        : state.hasAppliedFilters
        ? state.filtered
        : state.facilities;

    const counts = new Map();
    for (const bin of metric.bins) {
      counts.set(bin.key, 0);
    }
    let unmatchedCount = 0;
    for (let i = 0; i < source.length; i++) {
      const f = source[i];
      if (isUnmatchedFacility(f)) {
        unmatchedCount += 1;
      } else {
        const key = metric.getBinKey(f);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }

    const parts = [];
    for (const bin of metric.bins) {
      const themeSpec = bin[activeTheme] || bin.dark;
      const visual = themeSpec.visual;
      const outer = themeSpec.outer;
      const dotClass =
        bin.ringStyle === "dashed" ? "legend-dot legend-dot-dashed" : "legend-dot";
      const ringColor = outer && outer.stroke ? outer.color : visual.color;
      const styleAttr = `--swatch-fill:${visual.fillColor};--swatch-stroke:${visual.color};--swatch-ring:${ringColor};`;
      const count = counts.get(bin.key) || 0;
      parts.push(
        `<div class="legend-item" data-bin-key="${escapeHtml(bin.key)}">` +
          `<span class="${dotClass}" style="${escapeHtml(styleAttr)}" aria-hidden="true"></span>` +
          `<span>${escapeHtml(bin.label)} <span class="legend-swatch-count tabular-nums">(${escapeHtml(formatNumber(count))})</span></span>` +
          `</div>`
      );
    }

    if (unmatchedCount > 0 || state.colorBy === DEFAULT_COLOR_BY) {
      const unmatchedVisual = (MARKER_PALETTES[activeTheme] || MARKER_PALETTES.dark).unmatched;
      const unmatchedStyleAttr = `--swatch-fill:${unmatchedVisual.fillColor};--swatch-stroke:${unmatchedVisual.color};`;
      parts.push(
        `<div class="legend-item" data-bin-key="unmatched">` +
          `<span class="legend-dot legend-dot-dotted" style="${escapeHtml(unmatchedStyleAttr)}" aria-hidden="true"></span>` +
          `<span>Metrics Unavailable <span class="legend-swatch-count tabular-nums">(${escapeHtml(formatNumber(unmatchedCount))})</span></span>` +
          `</div>`
      );
    }

    container.innerHTML = parts.join("");
  }

  function updateResetButtonVisibility() {
    const {
      query,
      verification,
      state: selectedState,
      tier,
      jurisdiction,
      psych,
      minOccupancy,
      programs,
      minPrea,
    } = state.filters;

    const hasActiveFilters =
      Boolean(query.trim()) ||
      verification !== "all" ||
      selectedState !== "all" ||
      tier !== "all" ||
      jurisdiction !== "all" ||
      psych !== "all" ||
      minOccupancy > 0 ||
      programs !== "all" ||
      minPrea > 0 ||
      state.colorBy !== DEFAULT_COLOR_BY ||
      state.regression.outcome !== "linear" ||
      state.regression.seType !== "hc3";

    const resetBtn = document.getElementById("reset-filters-btn");
    if (resetBtn) {
      resetBtn.classList.toggle("is-hidden", !hasActiveFilters);
    }
  }

  function setColorBy(metricKey, options) {
    const opts = options || {};
    const syncUrl = opts.syncUrl !== undefined ? opts.syncUrl : true;
    const announceChange = Boolean(opts.announceChange);
    const normalized =
      typeof metricKey === "string" && VALID_COLOR_BY.has(metricKey.trim().toLowerCase())
        ? metricKey.trim().toLowerCase()
        : DEFAULT_COLOR_BY;

    state.colorBy = normalized;
    const selectEl = document.getElementById("color-by-select");
    if (selectEl && selectEl.value !== normalized) {
      selectEl.value = normalized;
    }

    applyMarkerStyles();
    renderMapLegend();
    updateResetButtonVisibility();

    if (
      state.activeTooltipMarker &&
      typeof state.activeTooltipMarker.getTooltip === "function"
    ) {
      const tip = state.activeTooltipMarker.getTooltip();
      if (tip) {
        const activeEntry = state.facilityIndex.find(
          (item) => item.hitMarker === state.activeTooltipMarker
        );
        if (activeEntry) {
          tip.setContent(buildTooltipHtml(activeEntry.facility));
        }
      }
    }

    if (syncUrl) {
      syncUrlState();
    }

    if (announceChange) {
      const metric = COLOR_METRICS[normalized] || COLOR_METRICS[DEFAULT_COLOR_BY];
      announce(`Map markers colored by ${metric.label}.`);
    }
  }

  function applyBasemapMarkerPalette(theme) {
    state.basemapTheme = theme === "light" ? "light" : "dark";
    applyMarkerStyles();
    renderMapLegend();
  }

  const TOOLTIP_OPTIONS = {
    sticky: false,
    interactive: true,
    direction: "top",
    offset: [0, -8],
    className: "facility-tooltip",
  };

  function cancelTooltipClose() {
    if (state.tooltipCloseTimer) {
      window.clearTimeout(state.tooltipCloseTimer);
      state.tooltipCloseTimer = null;
    }
  }

  function scheduleTooltipClose(marker, delayMs) {
    cancelTooltipClose();
    state.tooltipCloseTimer = window.setTimeout(() => {
      state.tooltipCloseTimer = null;
      if (marker && typeof marker.closeTooltip === "function") {
        marker.closeTooltip();
      }
    }, delayMs);
  }

  const POPUP_OPTIONS = {
    maxWidth: 340,
    autoPanPaddingTopLeft: L.point(24, 150),
    autoPanPaddingBottomRight: L.point(140, 140),
  };

  function ensureMarkerUnobscured(hitMarker) {
    if (!state.map || !hitMarker || typeof hitMarker.getLatLng !== "function") return;
    const mapContainer = state.map.getContainer();
    if (!mapContainer) return;

    const mapRect = mapContainer.getBoundingClientRect();
    if (mapRect.width <= 0 || mapRect.height <= 0) return;

    const pt = state.map.latLngToContainerPoint(hitMarker.getLatLng());
    const markerX = mapRect.left + pt.x;
    const markerY = mapRect.top + pt.y;
    const pad = (hitMarker.options.radius || HIT_TARGET_RADIUS) + 10;

    let safeTop = mapRect.top + pad;
    let safeBottom = mapRect.bottom - pad;
    let safeLeft = mapRect.left + pad;
    let safeRight = mapRect.right - pad;

    const filterBar = document.getElementById("facility-filter-bar");
    if (filterBar) {
      const rect = filterBar.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && markerX >= rect.left - pad && markerX <= rect.right + pad) {
        safeTop = Math.max(safeTop, rect.bottom + pad);
      }
    }

    const legend = document.getElementById("map-legend");
    if (legend) {
      const rect = legend.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && markerX >= rect.left - pad && markerX <= rect.right + pad) {
        safeBottom = Math.min(safeBottom, rect.top - pad);
      }
    }

    const panToolbar = document.getElementById("map-pan-toolbar");
    if (panToolbar) {
      const rect = panToolbar.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && markerY >= rect.top - pad && markerY <= rect.bottom + pad) {
        safeRight = Math.min(safeRight, rect.left - pad);
      }
    }

    const topRightControls = mapContainer.querySelector(".leaflet-top.leaflet-right");
    if (topRightControls) {
      const rect = topRightControls.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && markerY >= rect.top - pad && markerY <= rect.bottom + pad) {
        safeRight = Math.min(safeRight, rect.left - pad);
      }
    }

    let targetX = markerX;
    let targetY = markerY;

    if (safeLeft <= safeRight) {
      if (markerX < safeLeft) targetX = safeLeft;
      else if (markerX > safeRight) targetX = safeRight;
    } else {
      targetX = (mapRect.left + mapRect.right) / 2;
    }

    if (safeTop <= safeBottom) {
      if (markerY < safeTop) targetY = safeTop;
      else if (markerY > safeBottom) targetY = safeBottom;
    } else {
      targetY = (safeTop + safeBottom) / 2;
    }

    const dx = Math.round(markerX - targetX);
    const dy = Math.round(markerY - targetY);
    if (dx !== 0 || dy !== 0) {
      state.map.panBy([dx, dy], { animate: false });
    }
  }

  function buildUniqueMarkerLabel(facility, labelCounts) {
    const riskLabel = isUnmatchedFacility(facility)
      ? "Metrics Unavailable"
      : facility.risk_tier === "high_stress"
      ? "High Stress / PREA Concern"
      : "Standard Facility";
    const base = `${facility.name}, ${facility.state}, ${riskLabel}`;
    const seen = labelCounts.get(base) || 0;
    labelCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base} (${facility.jurisdiction} #${seen + 1})`;
  }

  function clearKeyboardMarkerFocus() {
    state.keyboardFocusIndex = -1;
    state.keyboardFocusFacilityId = null;
    if (state.map && state.keyboardFocusRing && state.map.hasLayer(state.keyboardFocusRing)) {
      state.map.removeLayer(state.keyboardFocusRing);
    }
  }

  function showKeyboardMarkerFocus(facility) {
    const entry = state.markerMap.get(facility);
    if (!entry || !state.map || !state.keyboardFocusRing) {
      clearKeyboardMarkerFocus();
      return;
    }
    const latLng = [facility.latitude, facility.longitude];
    const visualRadius = computeRadius(facility.population);
    state.keyboardFocusRing.setLatLng(latLng);
    state.keyboardFocusRing.setRadius(Math.max(HIT_TARGET_RADIUS, visualRadius) + 3);
    if (!state.map.hasLayer(state.keyboardFocusRing)) {
      state.keyboardFocusRing.addTo(state.map);
    }
    state.keyboardFocusRing.bringToFront();
    if (!state.map.getBounds().contains(latLng)) {
      state.map.panTo(latLng, { animate: false });
    }
    announce(
      `${entry.ariaLabel} (${state.keyboardFocusIndex + 1} of ${state.filtered.length}). Press Enter or Space for details.`
    );
  }

  function buildFacilityIndex(facilities) {
    if (state.map) {
      state.map.closePopup();
    }
    clearKeyboardMarkerFocus();
    state.highStressLayer.clearLayers();
    state.standardLayer.clearLayers();
    state.unmatchedLayer.clearLayers();
    state.markerMap.clear();
    state.markerById.clear();

    const labelCounts = new Map();

    state.facilityIndex = facilities.map((facility) => {
      const unmatched = isUnmatchedFacility(facility);
      const isHigh = !unmatched && facility.risk_tier === "high_stress";
      const targetLayer = unmatched
        ? state.unmatchedLayer
        : isHigh
        ? state.highStressLayer
        : state.standardLayer;
      const visualRadius = computeRadius(facility.population);
      const ariaLabel = buildUniqueMarkerLabel(facility, labelCounts);
      const { visualStyle, outerStyle } = getFacilityMarkerStyles(
        facility,
        state.colorBy,
        state.basemapTheme
      );

      // 1. Crisp non-interactive Canvas visual marker
      const visualMarker = L.circleMarker([facility.latitude, facility.longitude], {
        ...visualStyle,
        radius: visualRadius,
      }).addTo(targetLayer);

      // 2. Non-color double dashed outer ring for highlighted/categorical facilities (WCAG 1.4.1)
      const outerRing = L.circleMarker([facility.latitude, facility.longitude], {
        ...outerStyle,
        radius: visualRadius + 3.5,
      }).addTo(targetLayer);

      // 3. Transparent >= 24x24px Canvas interactive hit-target ring (WCAG 2.5.8)
      const hitMarker = L.circleMarker([facility.latitude, facility.longitude], {
        radius: Math.max(HIT_TARGET_RADIUS, visualRadius),
        color: "#000000",
        weight: 1,
        opacity: 0,
        fillColor: "#000000",
        fillOpacity: 0,
        interactive: true,
      });

      hitMarker.bindTooltip(() => buildTooltipHtml(facility), TOOLTIP_OPTIONS);
      hitMarker.off("mouseout", hitMarker.closeTooltip, hitMarker);
      hitMarker.on("mouseover", () => {
        cancelTooltipClose();
        if (state.activeTooltipMarker && state.activeTooltipMarker !== hitMarker) {
          state.activeTooltipMarker.closeTooltip();
        }
      });
      hitMarker.on("mouseout", () => {
        scheduleTooltipClose(hitMarker, 250);
      });
      hitMarker.on("tooltipopen", (e) => {
        state.activeTooltipMarker = hitMarker;
        const tipEl = e.tooltip && e.tooltip.getElement();
        if (tipEl && !tipEl.dataset.hoverBound) {
          tipEl.dataset.hoverBound = "true";
          tipEl.addEventListener("mouseenter", cancelTooltipClose);
          tipEl.addEventListener("mouseleave", () => {
            scheduleTooltipClose(hitMarker, 200);
          });
        }
      });
      hitMarker.on("tooltipclose", () => {
        if (state.activeTooltipMarker === hitMarker) {
          state.activeTooltipMarker = null;
        }
      });
      hitMarker.bindPopup(() => buildPopupHtml(facility), POPUP_OPTIONS);

      hitMarker.on("click", () => {
        selectFacility(facility.id, {
          panMap: false,
          openPopup: false,
          scrollRow: true,
          syncUrl: true,
        });
      });

      hitMarker.addTo(targetLayer);

      state.markerById.set(facility.id, hitMarker);
      state.markerMap.set(facility, {
        hitMarker,
        visualMarker,
        outerRing,
        facility,
        ariaLabel,
        layerGroup: targetLayer,
      });

      return {
        facility,
        marker: hitMarker,
        hitMarker,
        visualMarker,
        outerRing,
        layerGroup: targetLayer,
        ariaLabel,
        nameLower: facility.name.toLowerCase(),
        stateLower: facility.state.toLowerCase(),
      };
    });
  }

  function renderMarkers(visibleFacilities) {
    const visibleSet = new Set(visibleFacilities);
    for (const entry of state.facilityIndex) {
      const shouldShow = visibleSet.has(entry.facility);
      const isPresent = entry.layerGroup.hasLayer(entry.hitMarker);
      if (shouldShow && !isPresent) {
        entry.layerGroup.addLayer(entry.visualMarker);
        if (entry.outerRing) {
          entry.layerGroup.addLayer(entry.outerRing);
        }
        entry.layerGroup.addLayer(entry.hitMarker);
      } else if (!shouldShow && isPresent) {
        if (entry.hitMarker.isPopupOpen && entry.hitMarker.isPopupOpen()) {
          entry.hitMarker.closePopup();
        }
        entry.layerGroup.removeLayer(entry.visualMarker);
        if (entry.outerRing) {
          entry.layerGroup.removeLayer(entry.outerRing);
        }
        entry.layerGroup.removeLayer(entry.hitMarker);
      }
    }
  }

  function getSortedFacilities(sourceList) {
    const list = sourceList || state.filtered;
    const key = state.sortKey;
    const mult = state.sortDir === "asc" ? 1 : -1;

    return list.slice().sort((a, b) => {
      const aVal = a[key];
      const bVal = b[key];
      const aMissing = aVal === null || aVal === undefined;
      const bMissing = bVal === null || bVal === undefined;
      if (aMissing !== bMissing) return aMissing ? 1 : -1;

      let cmp = 0;
      if (!aMissing && !bMissing) {
        if (key === "psychiatric_unit") {
          cmp = (a.psychiatric_unit ? 1 : 0) - (b.psychiatric_unit ? 1 : 0);
        } else if (NUMERIC_SORT_KEYS.has(key)) {
          cmp = Number(aVal) - Number(bVal);
        } else {
          cmp = String(aVal).localeCompare(String(bVal));
        }
      }
      if (cmp !== 0) return cmp * mult;
      const aPop = a.population === null || a.population === undefined ? -1 : a.population;
      const bPop = b.population === null || b.population === undefined ? -1 : b.population;
      if (aPop !== bPop) return bPop - aPop;
      return a.idx - b.idx;
    });
  }

  function updateSortHeaders() {
    const headerCells = document.querySelectorAll("#facility-table thead th.sortable");
    headerCells.forEach((th) => {
      const key = th.getAttribute("data-sort");
      const arrow = th.querySelector(".sort-arrow");
      if (!arrow) return;
      if (key === state.sortKey) {
        th.classList.add("sort-active");
        th.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
        arrow.textContent = state.sortDir === "asc" ? "\u25b2" : "\u25bc";
      } else {
        th.classList.remove("sort-active");
        th.removeAttribute("aria-sort");
        arrow.textContent = "\u2195";
      }
    });
  }

  function parseFiniteNumber(raw) {
    if (raw === null || raw === undefined) return null;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function isDefaultViewport(center, zoom) {
    if (
      !center ||
      !Number.isFinite(center.lat) ||
      !Number.isFinite(center.lng) ||
      !Number.isFinite(zoom)
    ) {
      return true;
    }
    const latMatches = Math.abs(center.lat - DEFAULT_MAP_CENTER[0]) < 0.05;
    const lngMatches = Math.abs(center.lng - DEFAULT_MAP_CENTER[1]) < 0.05;
    const zoomMatches = Math.abs(zoom - DEFAULT_MAP_ZOOM) < 0.001;
    return latMatches && lngMatches && zoomMatches;
  }

  function buildUrlParams(overrideFacilityId) {
    const params = new URLSearchParams();
    const facId = overrideFacilityId !== undefined ? overrideFacilityId : state.activeFacilityId;
    if (facId) params.set("facility", facId);
    if (state.compareIds.length > 0) params.set("compare", state.compareIds.join(","));
    if (state.filters.verification !== "all") {
      params.set("verification", state.filters.verification);
    }
    params.set("sort", state.sortKey);
    params.set("dir", state.sortDir);
    params.set("drawer", state.drawerOpen ? "open" : "closed");
    if (state.drawerView === "states") params.set("view", "states");

    const trimmedQuery = state.filters.query.trim();
    if (trimmedQuery) params.set("q", trimmedQuery);
    if (state.filters.state !== "all") params.set("state", state.filters.state);
    if (state.filters.tier !== "all") params.set("tier", state.filters.tier);
    if (state.filters.jurisdiction !== "all") {
      params.set("jurisdiction", state.filters.jurisdiction);
    }
    if (state.filters.psych !== "all") params.set("psych", state.filters.psych);
    if (state.filters.minOccupancy > 0) {
      params.set("minOccupancy", String(state.filters.minOccupancy));
    }
    if (state.filters.programs !== "all") {
      params.set("programs", String(state.filters.programs));
    }
    if (state.filters.minPrea > 0) {
      params.set("minPrea", String(state.filters.minPrea));
    }
    if (state.colorBy !== DEFAULT_COLOR_BY) {
      params.set("colorBy", state.colorBy);
    }
    if (state.regression.outcome !== "linear") {
      params.set("regOutcome", state.regression.outcome);
    }
    if (state.regression.seType !== "hc3") {
      params.set("regSe", state.regression.seType);
    }

    if (state.map) {
      const center = state.map.getCenter();
      const zoom = state.map.getZoom();
      if (!isDefaultViewport(center, zoom)) {
        params.set("lat", center.lat.toFixed(4));
        params.set("lng", center.lng.toFixed(4));
        params.set("zoom", String(Number(zoom.toFixed(2))));
      }
    }

    return params;
  }

  function buildShareUrl(overrideFacilityId) {
    const params = buildUrlParams(overrideFacilityId);
    const base = window.location.href.split("?")[0].split("#")[0];
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  function syncUrlState() {
    const params = buildUrlParams();
    const qs = params.toString();
    const nextRelative = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    try {
      window.history.replaceState(null, "", nextRelative);
    } catch (err) {
      // Graceful no-op on restrictive origins
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch (e) {
      // Ignore copy fallback errors
    }
    document.body.removeChild(ta);
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function flashCopiedFeedback(btnEl, labelEl, originalContent, announceMessage) {
    btnEl.classList.add("copied");
    if (labelEl) {
      labelEl.textContent = "Copied";
    } else {
      btnEl.innerHTML = `${CHECK_ICON_SVG} Copied`;
    }
    announce(announceMessage || "Link copied to clipboard");
    window.clearTimeout(btnEl._copyTimer);
    btnEl._copyTimer = window.setTimeout(() => {
      btnEl.classList.remove("copied");
      if (labelEl) {
        labelEl.textContent = originalContent;
      } else {
        btnEl.innerHTML = originalContent;
      }
    }, 1600);
  }

  function updateTableMetadata() {
    const rowCountEl = document.getElementById("drawer-row-count");
    const exportAllCountEl = document.getElementById("export-all-count");
    const exportAllBtn = document.getElementById("export-all-csv-btn");

    state.sortedFiltered = getSortedFacilities(state.filtered);
    const totalFiltered = state.sortedFiltered.length;

    if (rowCountEl) {
      const total = state.facilities.length;
      const shown = state.filtered.length;
      let unavailableShown = 0;
      for (const f of state.filtered) {
        if (isUnmatchedFacility(f) || isFlaggedDuplicate(f)) unavailableShown += 1;
      }
      const verifiedShown = shown - unavailableShown;

      if (shown === 0) {
        rowCountEl.textContent = `0 / ${formatNumber(total)} Mapped Facilities`;
      } else if (shown === total) {
        rowCountEl.textContent = `${formatNumber(total)} Mapped Facilities (${formatNumber(verifiedShown)} Verified, ${formatNumber(unavailableShown)} Unavailable)`;
      } else if (unavailableShown === 0) {
        rowCountEl.textContent = `${formatNumber(verifiedShown)} Verified / ${formatNumber(total)} Mapped Facilities`;
      } else if (verifiedShown === 0) {
        rowCountEl.textContent = `${formatNumber(unavailableShown)} Unavailable / ${formatNumber(total)} Mapped Facilities`;
      } else {
        rowCountEl.textContent = `${formatNumber(shown)} / ${formatNumber(total)} Mapped (${formatNumber(verifiedShown)} Verified, ${formatNumber(unavailableShown)} Unavailable)`;
      }
    }

    if (exportAllCountEl) {
      exportAllCountEl.textContent = `${formatNumber(totalFiltered)} ${totalFiltered === 1 ? "row" : "rows"}`;
    }
    if (exportAllBtn) {
      exportAllBtn.disabled = totalFiltered === 0;
    }

    updateSortHeaders();
  }

  function syncTableHeaderScrollPadding() {
    const wrap = document.getElementById("facility-table-wrap") || document.querySelector(".drawer-table-wrap");
    const thead = document.querySelector("#facility-table thead");
    if (wrap && thead && thead.offsetHeight > 0) {
      wrap.style.setProperty("--table-header-height", `${thead.offsetHeight}px`);
    }
  }

  function buildFacilityRowElement(f, ctx) {
    const isChecked = ctx.compareSet.has(f.id);
    const isDisabled = !isChecked && ctx.atLimit;
    const isActive = f.id === state.activeFacilityId;
    const rowClasses = [];
    if (isActive) rowClasses.push("active-row");
    if (f.isFlagged) rowClasses.push("flagged-row");
    const rowClassAttr = rowClasses.length ? ` class="${rowClasses.join(" ")}"` : "";
    const preaRateClass =
      f.prea_rate !== null && f.prea_rate > ctx.baselineRate ? " cell-prea-high" : "";
    const checkboxTitle = isDisabled
      ? "Maximum 4 facilities can be compared"
      : isChecked
      ? "Remove from comparison"
      : "Add to comparison";

    const holder = document.createElement("tbody");
    holder.innerHTML =
      `<tr data-id="${f.idEsc}"${rowClassAttr}>` +
      `<td class="col-check"><input type="checkbox" class="compare-checkbox target-min" data-id="${f.idEsc}" aria-label="Compare ${f.nameTitleEsc}" title="${checkboxTitle}"${isChecked ? " checked" : ""}${isDisabled ? " disabled" : ""}></td>` +
      `<th scope="row" class="cell-facility"><button type="button" class="facility-name-btn" data-id="${f.idEsc}" title="Inspect ${f.nameTitleEsc} on map"><span class="cell-facility-name">${f.nameTitleEsc}</span>${f.tableFlagBadgeHtml}</button></th>` +
      `<td class="cell-muted" title="${f.stateTitleEsc}">${f.stateAbbrEsc}</td>` +
      `<td class="cell-muted">${f.jurisdictionTitleEsc}</td>` +
      `<td class="num">${f.populationFmt}</td>` +
      `<td class="num">${f.occupancyFmt}</td>` +
      `<td class="num">${f.staffRatioFmt}</td>` +
      `<td class="${f.psychClass}">${f.psychText}</td>` +
      `<td class="num">${f.activeProgramsFmt}</td>` +
      `<td class="num">${f.maxCustodyFmt}</td>` +
      `<td class="num${f.preaClass}">${f.preaIncidentsFmt}</td>` +
      `<td class="num${preaRateClass}">${f.preaRateFmt}</td>` +
      `<td class="col-action"><button type="button" class="row-copy-btn target-min" data-id="${f.idEsc}" title="Copy direct link to this facility" aria-label="Copy link to ${f.nameTitleEsc}">${LINK_ICON_SVG}</button></td>` +
      "</tr>";
    return holder.firstElementChild;
  }

  function updateFacilityRowElement(tr, f, ctx) {
    const isChecked = ctx.compareSet.has(f.id);
    const isDisabled = !isChecked && ctx.atLimit;
    const isActive = f.id === state.activeFacilityId;
    tr.classList.toggle("active-row", isActive);
    tr.classList.toggle("flagged-row", Boolean(f.isFlagged));
    const cb = tr.querySelector(".compare-checkbox");
    if (cb) {
      cb.checked = isChecked;
      cb.disabled = isDisabled;
      cb.title = isDisabled
        ? "Maximum 4 facilities can be compared"
        : isChecked
        ? "Remove from comparison"
        : "Add to comparison";
    }
  }

  function ensureTableVirtualController() {
    if (state.tableVirtualController) return state.tableVirtualController;
    const tbodyEl = document.getElementById("facility-tbody");
    const wrapEl =
      document.getElementById("facility-table-wrap") || document.querySelector(".drawer-table-wrap");
    if (!tbodyEl) return null;

    state.tableVirtualController = new VirtualWindowController({
      containerEl: tbodyEl,
      scrollEl: wrapEl,
      getItems: () => state.sortedFiltered,
      getKey: (f) => f.id,
      defaultRowHeight: TABLE_ROW_HEIGHT,
      overscan: TABLE_OVERSCAN,
      defaultViewportHeight: TABLE_DEFAULT_VIEWPORT_HEIGHT,
      getHeaderHeight: () => {
        const thead = document.querySelector("#facility-table thead");
        return thead ? thead.offsetHeight : 36;
      },
      getRenderContext: () => ({
        compareSet: new Set(state.compareIds),
        atLimit: state.compareIds.length >= MAX_COMPARE,
        baselineRate: state.nationalBaseline ? state.nationalBaseline.preaRate : 1.24,
      }),
      createRow: (f, _idx, ctx) => buildFacilityRowElement(f, ctx),
      updateRow: (tr, f, _idx, ctx) => updateFacilityRowElement(tr, f, ctx),
      createEmptyRow: () => {
        const holder = document.createElement("tbody");
        holder.innerHTML =
          '<tr class="facility-table-empty-row"><td colspan="13" class="facility-table-empty">No facilities match the active filters.</td></tr>';
        return holder.firstElementChild;
      },
      createSpacer: (height) => {
        const tr = document.createElement("tr");
        tr.className = "table-spacer-row";
        tr.setAttribute("aria-hidden", "true");
        const td = document.createElement("td");
        td.colSpan = 13;
        td.style.height = `${height}px`;
        tr.appendChild(td);
        return tr;
      },
      updateSpacer: (tr, height) => {
        const td = tr.firstElementChild;
        if (td) td.style.height = `${height}px`;
      },
      onWindowChange: (start, end) => {
        state.tableWindow.start = start;
        state.tableWindow.end = end;
      },
    });
    return state.tableVirtualController;
  }

  function renderTableWindow(force) {
    const controller = ensureTableVirtualController();
    if (!controller) return;
    syncTableHeaderScrollPadding();
    const ctx = {
      compareSet: new Set(state.compareIds),
      atLimit: state.compareIds.length >= MAX_COMPARE,
      baselineRate: state.nationalBaseline ? state.nationalBaseline.preaRate : 1.24,
    };
    controller.render(Boolean(force), ctx);
  }

  function renderTable(options) {
    const opts = options || {};
    state.renderTableCount += 1;
    if (!opts.skipSort) {
      updateTableMetadata();
    }
    state.tableDirty = false;
    state.tableWindow.start = -1;
    state.tableWindow.end = -1;
    const controller = ensureTableVirtualController();
    if (controller) {
      controller.rebuildOffsets();
      controller.resetWindow();
    }
    if (opts.resetScroll) {
      const wrap =
        document.getElementById("facility-table-wrap") ||
        document.querySelector(".drawer-table-wrap");
      if (wrap) wrap.scrollTop = 0;
    }
    renderTableWindow(true);
  }

  function syncCompareCheckboxes() {
    const tbodyEl = document.getElementById("facility-tbody");
    if (!tbodyEl) return;
    const compareSet = new Set(state.compareIds);
    const atLimit = state.compareIds.length >= MAX_COMPARE;
    const checkboxes = tbodyEl.querySelectorAll(".compare-checkbox");
    for (let i = 0; i < checkboxes.length; i++) {
      const cb = checkboxes[i];
      const id = cb.getAttribute("data-id");
      const isChecked = compareSet.has(id);
      const isDisabled = !isChecked && atLimit;
      cb.checked = isChecked;
      cb.disabled = isDisabled;
      cb.title = isDisabled
        ? "Maximum 4 facilities can be compared"
        : isChecked
        ? "Remove from comparison"
        : "Add to comparison";
    }
  }

  function renderCompareTray() {
    const compareTrayEl = document.getElementById("compare-tray");
    const compareTrayTitleEl = document.getElementById("compare-tray-title");
    const compareCardsGridEl = document.getElementById("compare-cards-grid");
    const drawerCompareBadgeEl = document.getElementById("drawer-compare-badge");
    const exportComparedCountEl = document.getElementById("export-compared-count");
    const exportComparedBtn = document.getElementById("export-compared-csv-btn");

    const count = state.compareIds.length;
    if (exportComparedCountEl) {
      exportComparedCountEl.textContent = `${count} ${count === 1 ? "row" : "rows"}`;
    }
    if (exportComparedBtn) {
      exportComparedBtn.disabled = count === 0;
    }

    if (drawerCompareBadgeEl) {
      if (count > 0) {
        drawerCompareBadgeEl.textContent = `Compare (${count})`;
        drawerCompareBadgeEl.classList.remove("is-hidden");
      } else {
        drawerCompareBadgeEl.classList.add("is-hidden");
      }
    }

    if (!compareTrayEl || !compareCardsGridEl) return;

    if (count === 0) {
      compareTrayEl.classList.remove("visible");
      compareCardsGridEl.innerHTML = "";
      return;
    }

    compareTrayEl.classList.add("visible");
    if (compareTrayTitleEl) {
      compareTrayTitleEl.textContent = `COMPARE (${count} / ${MAX_COMPARE})`;
    }

    compareCardsGridEl.innerHTML = state.compareIds
      .map((id) => {
        const f = state.facilityById.get(id);
        if (!f) return "";
        const unmatched = isUnmatchedFacility(f);
        const preaClass = !unmatched && f.prea_incidents >= 12 ? " prea-high" : "";
        const psychClass = !unmatched && f.psychiatric_unit ? " psych-yes" : "";
        const flagNote = unmatched
          ? '<div class="compare-card-unmatched">Metrics unavailable (unmatched composite key)</div>'
          : isFlaggedDuplicate(f)
          ? `<div class="compare-card-flag">Unverified duplicate metrics (${escapeHtml(f.collision_group_id || "")})</div>`
          : "";
        return (
          `<div class="compare-card" data-id="${escapeHtml(f.id)}">` +
          '<div class="compare-card-top">' +
          "<div>" +
          `<button type="button" class="compare-card-name" data-focus-id="${escapeHtml(f.id)}" title="Center map on facility">${escapeHtml(formatTitleCase(f.name))}</button>` +
          `<div class="compare-card-sub">${escapeHtml(formatTitleCase(f.jurisdiction))} &middot; ${escapeHtml(f.stateAbbr)}</div>` +
          flagNote +
          "</div>" +
          `<button type="button" class="compare-remove-btn target-min" data-remove-id="${escapeHtml(f.id)}" title="Remove from comparison" aria-label="Remove ${escapeHtml(formatTitleCase(f.name))}">&times;</button>` +
          "</div>" +
          '<div class="compare-metrics-grid">' +
          `<div class="compare-metric"><span class="compare-metric-label">Pop</span><span class="compare-metric-val">${f.populationFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">Occ</span><span class="compare-metric-val">${f.occupancyFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">Staff/100</span><span class="compare-metric-val">${f.staffRatioFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">PREA</span><span class="compare-metric-val${preaClass}">${f.preaIncidentsFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">PREA/100</span><span class="compare-metric-val${preaClass}">${f.preaRateFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">Psych</span><span class="compare-metric-val${psychClass}">${f.psychText}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">Programs</span><span class="compare-metric-val">${f.activeProgramsFmt}</span></div>` +
          `<div class="compare-metric"><span class="compare-metric-label">Max Cust</span><span class="compare-metric-val">${f.maxCustodyFmt}</span></div>` +
          "</div>" +
          "</div>"
        );
      })
      .join("");
  }

  function clearFacilitySelection({ closePopup = false, syncUrl = true } = {}) {
    state.activeFacilityId = null;

    const tbodyEl = document.getElementById("facility-tbody");
    if (tbodyEl) {
      tbodyEl.querySelectorAll("tr.active-row").forEach((row) => {
        row.classList.remove("active-row");
      });
    }

    if (closePopup && state.map) {
      state.map.closePopup();
    }

    if (syncUrl) {
      syncUrlState();
    }
  }

  function selectFacility(id, options) {
    const opts = Object.assign(
      { panMap: true, openPopup: true, scrollRow: false, syncUrl: true },
      options
    );
    const f = state.facilityById.get(id);
    if (!f) return;

    state.isSelectingFacility = true;
    try {
      state.activeFacilityId = id;

      const tbodyEl = document.getElementById("facility-tbody");
      if (tbodyEl) {
        if (opts.scrollRow && state.drawerOpen) {
          const controller = ensureTableVirtualController();
          if (controller) {
            controller.scrollToKey(id, { align: "center" });
            renderTableWindow(true);
          }
        }
        const prevActive = tbodyEl.querySelector("tr.active-row");
        if (prevActive && prevActive.getAttribute("data-id") !== id) {
          prevActive.classList.remove("active-row");
        }
        const nextActive = tbodyEl.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
        if (nextActive) {
          nextActive.classList.add("active-row");
        }
      }

      const marker = state.markerById.get(id);
      if (marker && state.map) {
        const targetGroup = isUnmatchedFacility(f)
          ? state.unmatchedLayer
          : f.risk_tier === "high_stress"
          ? state.highStressLayer
          : state.standardLayer;
        if ((opts.panMap || opts.openPopup) && !state.map.hasLayer(targetGroup)) {
          targetGroup.addTo(state.map);
        }
        if (opts.panMap) {
          const targetZoom = Math.max(state.map.getZoom(), 6);
          state.map.setView([f.latitude, f.longitude], targetZoom, { animate: false });
          if (opts.openPopup) {
            const pt = state.map.project([f.latitude, f.longitude], targetZoom);
            const mapHeight = state.map.getSize().y;
            const filterBar = document.querySelector(".filter-bar");
            const topClearance = filterBar ? filterBar.getBoundingClientRect().height + 24 : 24;
            const desiredMarkerY = Math.min(
              mapHeight - 44,
              Math.max(mapHeight * 0.72, topClearance + 290)
            );
            const offsetY = desiredMarkerY - mapHeight / 2;
            const offsetPt = L.point(pt.x, pt.y - Math.round(offsetY));
            const targetLatLng = state.map.unproject(offsetPt, targetZoom);
            state.map.setView(targetLatLng, targetZoom, { animate: false });
          }
        }
        if (opts.openPopup) {
          marker.openPopup();
        }
      }
    } finally {
      state.isSelectingFacility = false;
    }

    if (opts.syncUrl) {
      syncUrlState();
    }
  }

  function populateStateFilter(facilities) {
    const stateSelect = document.getElementById("filter-state");
    if (!stateSelect) return;

    const uniqueStates = Array.from(
      new Set(facilities.map((f) => f.state).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    state.validStates = new Set(uniqueStates);

    stateSelect.innerHTML = `<option value="all">State: All (${uniqueStates.length})</option>`;
    for (const st of uniqueStates) {
      const opt = document.createElement("option");
      opt.value = st;
      opt.textContent = formatTitleCase(st);
      stateSelect.appendChild(opt);
    }
  }

  function populatePreaFilter(facilities) {
    const thresholds = Array.from(
      new Set(
        (Array.isArray(facilities) ? facilities : [])
          .filter(
            (f) =>
              !isUnmatchedFacility(f) &&
              typeof f.prea_incidents === "number" &&
              Number.isFinite(f.prea_incidents) &&
              f.prea_incidents > 0
          )
          .map((f) => f.prea_incidents)
      )
    ).sort((a, b) => a - b);

    VALID_MIN_PREA.clear();
    for (const threshold of thresholds) {
      VALID_MIN_PREA.add(threshold);
    }

    const preaSelect = document.getElementById("filter-prea");
    if (!preaSelect) return;

    preaSelect.innerHTML = '<option value="0">Min PREA: Any</option>';
    for (const threshold of thresholds) {
      const opt = document.createElement("option");
      opt.value = String(threshold);
      opt.textContent = `PREA \u2265 ${formatNumber(threshold)}`;
      preaSelect.appendChild(opt);
    }

    if (state.filters.minPrea > 0 && !VALID_MIN_PREA.has(state.filters.minPrea)) {
      state.filters.minPrea = 0;
    }
    preaSelect.value = String(state.filters.minPrea);
  }

  function toggleCompare(id, checked) {
    const facility = state.facilityById.get(id);
    if (!facility) return;
    const idx = state.compareIds.indexOf(id);
    let action = null;
    if (checked) {
      if (idx === -1 && state.compareIds.length < MAX_COMPARE) {
        state.compareIds.push(id);
        action = "added";
      }
    } else if (idx !== -1) {
      state.compareIds.splice(idx, 1);
      action = "removed";
    }
    if (action === "added" && !state.drawerOpen) {
      setFacilityDrawerOpen(true, false);
    }
    renderCompareTray();
    syncCompareCheckboxes();
    syncUrlState();
    if (action === "added") {
      announce(
        `Added ${formatTitleCase(facility.name)} to comparison. ${state.compareIds.length} of ${MAX_COMPARE} facilities selected.`
      );
    } else if (action === "removed") {
      announce(
        `Removed ${formatTitleCase(facility.name)} from comparison. ${state.compareIds.length} of ${MAX_COMPARE} facilities selected.`
      );
    }
  }

  function setFacilityDrawerOpen(open, syncUrl, skipRender) {
    const drawerEl = document.getElementById("facility-drawer");
    const toggleBtn = document.getElementById("facility-drawer-toggle-btn");
    state.drawerOpen = Boolean(open);
    if (drawerEl) {
      drawerEl.classList.toggle("collapsed", !state.drawerOpen);
    }
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", state.drawerOpen ? "true" : "false");
    }
    if (state.drawerOpen && !skipRender && state.tableDirty && state.drawerView === "facilities") {
      renderTable({ skipSort: true });
    }
    if (state.map) {
      window.setTimeout(() => state.map.invalidateSize({ animate: false }), 240);
    }
    if (syncUrl !== false) {
      syncUrlState();
    }
  }

  function getDeltaToneClass(delta) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) {
      return "delta-neutral";
    }
    if (delta > 0.005) return "delta-higher";
    if (delta < -0.005) return "delta-lower";
    return "delta-neutral";
  }

  function renderKpiBenchmark(metrics, baseline) {
    const scopeBadgeEl = document.getElementById("kpi-scope-badge");
    const facValEl = document.getElementById("kpi-facilities-val");
    const facSubEl = document.getElementById("kpi-facilities-sub");
    const inmatesValEl = document.getElementById("kpi-inmates-val");
    const inmatesSubEl = document.getElementById("kpi-inmates-sub");
    const rateValEl = document.getElementById("kpi-prea-rate-val");
    const rateDeltaEl = document.getElementById("kpi-prea-rate-delta");
    const occValEl = document.getElementById("kpi-occ-val");
    const highStressSubEl = document.getElementById("kpi-high-stress-sub");
    const drawerSummaryEl = document.getElementById("drawer-kpi-summary");
    const stateBaselineNoteEl = document.getElementById("state-baseline-note");

    if (!metrics || !baseline) return;

    const isFiltered = metrics.facilityCount !== baseline.facilityCount;

    if (scopeBadgeEl) {
      scopeBadgeEl.textContent = isFiltered ? "Filtered View" : "National Baseline";
      scopeBadgeEl.classList.toggle("is-filtered", isFiltered);
    }

    if (stateBaselineNoteEl) {
      stateBaselineNoteEl.textContent = `Nat'l baseline: ${formatFixed2(baseline.preaRate)} / 100 inmates (${formatNumber(baseline.totalPopulation)} inmates)`;
    }

    if (metrics.facilityCount === 0) {
      if (facValEl) facValEl.textContent = "0";
      if (facSubEl) facSubEl.textContent = `of ${formatNumber(baseline.facilityCount)} mapped`;
      if (inmatesValEl) inmatesValEl.textContent = "0";
      if (inmatesSubEl) inmatesSubEl.textContent = "0.0% of mapped";
      if (rateValEl) rateValEl.textContent = "—";
      if (rateDeltaEl) {
        rateDeltaEl.textContent = `Nat'l ${formatFixed2(baseline.preaRate)} / 100`;
        rateDeltaEl.className = "kpi-sub tabular-nums delta-neutral";
      }
      if (occValEl) occValEl.textContent = "—";
      if (highStressSubEl) highStressSubEl.textContent = "No matching facilities";
      if (drawerSummaryEl) {
        drawerSummaryEl.textContent = `0 inmates \u00b7 Nat'l ${formatFixed2(baseline.preaRate)} PREA/100`;
      }
      return;
    }

    const inmateSharePct =
      baseline.totalPopulation > 0
        ? (metrics.totalPopulation / baseline.totalPopulation) * 100
        : 0;
    const rateDelta = metrics.preaRate - baseline.preaRate;
    const deltaClass = isFiltered ? getDeltaToneClass(rateDelta) : "delta-neutral";

    if (facValEl) facValEl.textContent = formatNumber(metrics.facilityCount);
    if (facSubEl) {
      const stateWord = metrics.stateCount === 1 ? "state" : "states";
      facSubEl.textContent = isFiltered
        ? `of ${formatNumber(baseline.facilityCount)} \u00b7 ${metrics.stateCount} ${stateWord}`
        : `${metrics.stateCount} ${stateWord} \u00b7 BJS CSFCF`;
    }

    if (metrics.verifiedCount === 0) {
      if (inmatesValEl) inmatesValEl.textContent = "\u2014";
      if (inmatesSubEl) inmatesSubEl.textContent = "Metrics unavailable";
      if (rateValEl) rateValEl.textContent = "\u2014";
      if (rateDeltaEl) {
        rateDeltaEl.textContent = `Nat'l ${formatFixed2(baseline.preaRate)} / 100`;
        rateDeltaEl.className = "kpi-sub tabular-nums delta-neutral";
      }
      if (occValEl) occValEl.textContent = "\u2014";
      if (highStressSubEl) highStressSubEl.textContent = "Metrics unavailable";
      if (drawerSummaryEl) {
        drawerSummaryEl.textContent = `${formatNumber(metrics.facilityCount)} mapped (metrics unavailable) \u00b7 Nat'l ${formatFixed2(baseline.preaRate)} PREA/100`;
      }
      return;
    }

    if (inmatesValEl) inmatesValEl.textContent = formatNumber(metrics.totalPopulation);
    if (inmatesSubEl) {
      inmatesSubEl.textContent = isFiltered
        ? `${formatFixed1(inmateSharePct)}% of ${formatNumber(baseline.totalPopulation)}`
        : `${formatNumber(metrics.totalPrea)} PREA incidents`;
    }

    if (rateValEl) rateValEl.textContent = formatFixed2(metrics.preaRate);
    if (rateDeltaEl) {
      rateDeltaEl.textContent = isFiltered
        ? `${formatSignedFixed2(rateDelta)} vs nat'l (${formatFixed2(baseline.preaRate)})`
        : `Nat'l baseline (${formatFixed2(baseline.preaRate)})`;
      rateDeltaEl.className = `kpi-sub tabular-nums ${deltaClass}`;
    }

    if (occValEl) occValEl.textContent = `${formatFixed1(metrics.weightedOccupancy)}%`;
    if (highStressSubEl) {
      highStressSubEl.textContent = `${formatFixed1(metrics.highStressShare)}% high stress`;
    }

    if (drawerSummaryEl) {
      if (isFiltered) {
        drawerSummaryEl.innerHTML =
          `${formatNumber(metrics.totalPopulation)} inmates &middot; ` +
          `${formatFixed2(metrics.preaRate)} PREA/100 ` +
          `<span class="drawer-delta ${deltaClass}">(${formatSignedFixed2(rateDelta)} vs nat'l)</span>`;
      } else {
        drawerSummaryEl.textContent = `${formatNumber(metrics.totalPopulation)} inmates \u00b7 ${formatFixed2(metrics.preaRate)} PREA/100 (nat'l)`;
      }
    }
  }

  function getSortedStateRollups(sourceList) {
    const list = sourceList || state.stateRollups;
    const key = state.stateSortKey;
    const mult = state.stateSortDir === "asc" ? 1 : -1;

    return list.slice().sort((a, b) => {
      const aVal = a[key];
      const bVal = b[key];
      const aMissing = aVal === null || aVal === undefined;
      const bMissing = bVal === null || bVal === undefined;
      if (aMissing !== bMissing) return aMissing ? 1 : -1;

      let cmp = 0;
      if (!aMissing && !bMissing) {
        if (NUMERIC_STATE_SORT_KEYS.has(key)) {
          cmp = Number(aVal) - Number(bVal);
        } else {
          cmp = String(aVal).localeCompare(String(bVal));
        }
      }
      if (cmp !== 0) return cmp * mult;
      const aPop =
        a.totalPopulation === null || a.totalPopulation === undefined ? -1 : a.totalPopulation;
      const bPop =
        b.totalPopulation === null || b.totalPopulation === undefined ? -1 : b.totalPopulation;
      if (aPop !== bPop) return bPop - aPop;
      return a.state.localeCompare(b.state);
    });
  }

  function updateStateSortHeaders() {
    const headerCells = document.querySelectorAll("#state-table thead th.sortable");
    headerCells.forEach((th) => {
      const key = th.getAttribute("data-state-sort");
      const arrow = th.querySelector(".sort-arrow");
      if (!arrow) return;
      if (key === state.stateSortKey) {
        th.classList.add("sort-active");
        th.setAttribute("aria-sort", state.stateSortDir === "asc" ? "ascending" : "descending");
        arrow.textContent = state.stateSortDir === "asc" ? "\u25b2" : "\u25bc";
      } else {
        th.classList.remove("sort-active");
        th.removeAttribute("aria-sort");
        arrow.textContent = "\u2195";
      }
    });
  }

  function renderStateTable() {
    const tbodyEl = document.getElementById("state-tbody");
    const exportStateCountEl = document.getElementById("export-state-count");
    const exportStateBtn = document.getElementById("export-state-summary-csv-btn");
    const sorted = getSortedStateRollups(state.stateRollups);

    if (exportStateCountEl) {
      exportStateCountEl.textContent = `${formatNumber(sorted.length)} ${sorted.length === 1 ? "state" : "states"}`;
    }
    if (exportStateBtn) {
      exportStateBtn.disabled = sorted.length === 0;
    }

    if (!tbodyEl) return;

    if (sorted.length === 0) {
      tbodyEl.innerHTML =
        '<tr><td colspan="9" class="facility-table-empty">No states match the active filters.</td></tr>';
    } else {
      const rowsHtml = new Array(sorted.length);
      for (let i = 0; i < sorted.length; i++) {
        const s = sorted[i];
        const hasVerified =
          typeof s.verifiedCount === "number"
            ? s.verifiedCount > 0
            : s.totalPopulation !== null && s.totalPopulation !== undefined;
        const unmatchedCount =
          typeof s.unmatchedCount === "number"
            ? s.unmatchedCount
            : Math.max(0, (Number(s.facilityCount) || 0) - (Number(s.verifiedCount) || 0));
        const verifiedCount =
          typeof s.verifiedCount === "number"
            ? s.verifiedCount
            : hasVerified
              ? s.facilityCount
              : 0;
        const deltaClass = getDeltaToneClass(s.rateDelta);
        const rateClass =
          hasVerified && s.rateDelta !== null && s.rateDelta !== undefined && s.rateDelta > 0.005
            ? " cell-prea-high"
            : "";
        const isSelectedState = state.filters.state === s.state;
        const displayName = formatTitleCase(s.state);

        const coverageTitle =
          unmatchedCount > 0
            ? ` title="${escapeHtml(`${formatNumber(verifiedCount)} verified, ${formatNumber(unmatchedCount)} unmatched of ${formatNumber(s.facilityCount)} mapped facilities`)}"`
            : "";
        const facilitiesCellHtml =
          unmatchedCount > 0
            ? `${formatNumber(verifiedCount)}/${formatNumber(s.facilityCount)} <span class="state-coverage-note">verified</span>`
            : formatNumber(s.facilityCount);
        const unmatchedBadgeHtml = !hasVerified
          ? '<span class="metric-unmatched-badge" title="Metrics unavailable: no verified composite BJS CSFCF/PREA matches in this state.">Unavailable</span>'
          : "";

        const popCell =
          hasVerified && s.totalPopulation !== null && s.totalPopulation !== undefined
            ? `<td class="num">${formatNumber(s.totalPopulation)}</td>`
            : '<td class="num delta-neutral">\u2014</td>';
        const occCell =
          hasVerified && s.weightedOccupancy !== null && s.weightedOccupancy !== undefined
            ? `<td class="num">${formatFixed1(s.weightedOccupancy)}%</td>`
            : '<td class="num delta-neutral">\u2014</td>';
        const highStressCell =
          hasVerified && s.highStressShare !== null && s.highStressShare !== undefined
            ? `<td class="num">${formatFixed1(s.highStressShare)}%</td>`
            : '<td class="num delta-neutral">\u2014</td>';
        const preaCell =
          hasVerified && s.totalPrea !== null && s.totalPrea !== undefined
            ? `<td class="num">${formatNumber(s.totalPrea)}</td>`
            : '<td class="num delta-neutral">\u2014</td>';
        const preaRateCell =
          hasVerified && s.preaRate !== null && s.preaRate !== undefined
            ? `<td class="num${rateClass}">${formatFixed2(s.preaRate)}</td>`
            : '<td class="num delta-neutral">\u2014</td>';
        const deltaCell =
          hasVerified && s.rateDelta !== null && s.rateDelta !== undefined
            ? `<td class="num ${deltaClass}">${formatSignedFixed2(s.rateDelta)}</td>`
            : '<td class="num delta-neutral">\u2014</td>';

        rowsHtml[i] =
          `<tr data-state="${escapeHtml(s.state)}" tabindex="0"${isSelectedState ? ' class="active-row"' : ""} title="Filter facilities to ${escapeHtml(displayName)}">` +
          `<td class="cell-facility">${escapeHtml(displayName)} <span class="state-abbr-pill">${escapeHtml(s.stateAbbr)}</span>${unmatchedBadgeHtml}</td>` +
          `<td class="num"${coverageTitle}>${facilitiesCellHtml}</td>` +
          popCell +
          occCell +
          highStressCell +
          preaCell +
          preaRateCell +
          deltaCell +
          `<td class="col-action"><div class="state-row-actions"><button type="button" class="state-drill-btn" data-state-drill="${escapeHtml(s.state)}" aria-label="Filter to ${escapeHtml(displayName)}">View</button><button type="button" class="state-fact-sheet-btn" data-state-fact-sheet="${escapeHtml(s.state)}" aria-label="Open fact sheet for ${escapeHtml(displayName)}">Fact Sheet</button></div></td>` +
          "</tr>";
      }
      tbodyEl.innerHTML = rowsHtml.join("");
    }

    updateStateSortHeaders();
  }

  function setDrawerView(view, syncUrl, skipRender) {
    const nextView = view === "states" ? "states" : "facilities";
    state.drawerView = nextView;

    const facBtn = document.getElementById("view-facilities-btn");
    const stBtn = document.getElementById("view-states-btn");
    const facWrap = document.getElementById("facility-table-wrap");
    const stWrap = document.getElementById("state-table-wrap");
    const compareTray = document.getElementById("compare-tray");

    if (facBtn) {
      const isFac = nextView === "facilities";
      facBtn.classList.toggle("is-active", isFac);
      facBtn.setAttribute("aria-selected", String(isFac));
    }
    if (stBtn) {
      const isSt = nextView === "states";
      stBtn.classList.toggle("is-active", isSt);
      stBtn.setAttribute("aria-selected", String(isSt));
    }
    if (facWrap) {
      const hideFac = nextView !== "facilities";
      facWrap.classList.toggle("is-hidden", hideFac);
      facWrap.hidden = hideFac;
    }
    if (stWrap) {
      const hideSt = nextView !== "states";
      stWrap.classList.toggle("is-hidden", hideSt);
      stWrap.hidden = hideSt;
    }
    if (compareTray) {
      compareTray.classList.toggle(
        "visible",
        nextView === "facilities" && state.compareIds.length > 0
      );
    }

    if (!skipRender) {
      if (nextView === "states") {
        renderStateTable();
      } else if (state.drawerOpen) {
        if (state.tableDirty) {
          renderTable({ skipSort: true });
        } else {
          renderTableWindow(true);
        }
      }
    }

    if (syncUrl !== false) {
      syncUrlState();
    }
  }

  function drillDownState(stateName) {
    if (!stateName) return;
    const stateSelect = document.getElementById("filter-state");
    state.filters.state = stateName;
    if (stateSelect) {
      stateSelect.value = stateName;
    }
    setDrawerView("facilities", true, true);
    flushSearchFilter();
    announce(
      `Filtered to ${formatTitleCase(stateName)} (${formatNumber(state.filtered.length)} facilities)`
    );
  }

  function createMenuController({ triggerEl, menuEl, itemSelector }) {
    if (!triggerEl || !menuEl) {
      return {
        isOpen: () => false,
        open: () => {},
        close: () => {},
      };
    }

    function getEnabledItems() {
      return Array.from(menuEl.querySelectorAll(itemSelector)).filter(
        (item) => !item.disabled && item.getAttribute("aria-disabled") !== "true"
      );
    }

    function isOpen() {
      return menuEl.classList.contains("open");
    }

    function focusItem(index) {
      const items = getEnabledItems();
      if (!items.length) return;
      const safeIndex = ((index % items.length) + items.length) % items.length;
      items[safeIndex].focus();
    }

    function open(focusMode) {
      menuEl.classList.add("open");
      triggerEl.setAttribute("aria-expanded", "true");
      const items = getEnabledItems();
      if (!items.length) return;
      if (focusMode === "last") {
        items[items.length - 1].focus();
      } else {
        items[0].focus();
      }
    }

    function close(options) {
      const wasOpen = isOpen();
      menuEl.classList.remove("open");
      triggerEl.setAttribute("aria-expanded", "false");
      if (wasOpen && options && options.restoreFocus) {
        triggerEl.focus();
      }
    }

    triggerEl.addEventListener("click", (e) => {
      e.stopPropagation();
      if (isOpen()) {
        close({ restoreFocus: false });
      } else {
        open("first");
      }
    });

    triggerEl.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open("first");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        open("last");
      } else if (e.key === "Escape" && isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        close({ restoreFocus: true });
      }
    });

    menuEl.addEventListener("keydown", (e) => {
      const items = getEnabledItems();
      const currentIdx = items.indexOf(document.activeElement);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        focusItem(currentIdx === -1 ? 0 : currentIdx + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        focusItem(currentIdx === -1 ? items.length - 1 : currentIdx - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        focusItem(0);
      } else if (e.key === "End") {
        e.preventDefault();
        focusItem(items.length - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close({ restoreFocus: true });
      } else if (e.key === "Tab") {
        close({ restoreFocus: false });
      }
    });

    document.addEventListener("click", (e) => {
      if (isOpen() && !menuEl.contains(e.target) && !triggerEl.contains(e.target)) {
        close({ restoreFocus: false });
      }
    });

    return { isOpen, open, close };
  }

  function closeExportMenu(options) {
    if (state.exportMenuController) {
      state.exportMenuController.close(options);
      return;
    }
    const exportCsvMenu = document.getElementById("export-csv-menu");
    const drawerExportBtn = document.getElementById("drawer-export-csv-btn");
    if (exportCsvMenu) exportCsvMenu.classList.remove("open");
    if (drawerExportBtn) drawerExportBtn.setAttribute("aria-expanded", "false");
  }

  let searchDebounceTimer = null;

  function scheduleSearchFilter(options = {}) {
    const includeAutocomplete = Boolean(options.includeAutocomplete);
    if (searchDebounceTimer !== null) {
      window.clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = window.setTimeout(() => {
      searchDebounceTimer = null;
      applyFilters();
      if (includeAutocomplete) {
        renderAutocomplete(state.filters.query);
      }
    }, SEARCH_DEBOUNCE_MS);
  }

  function flushSearchFilter(options = {}) {
    const includeAutocomplete = Boolean(options.includeAutocomplete);
    if (searchDebounceTimer !== null) {
      window.clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    applyFilters();
    if (includeAutocomplete) {
      renderAutocomplete(state.filters.query);
    }
  }

  function matchesNonQueryFilters(f, filters = state.filters) {
    const {
      verification,
      state: selectedState,
      tier,
      jurisdiction,
      psych,
      minOccupancy,
      programs,
      minPrea,
    } = filters;

    const unmatched = isUnmatchedFacility(f);
    if (verification === "verified" && (unmatched || isFlaggedDuplicate(f))) return false;
    if (verification === "unmatched" && !unmatched) return false;
    if (verification === "flagged" && !isFlaggedDuplicate(f)) return false;

    if (selectedState !== "all" && f.state !== selectedState) return false;
    if (tier !== "all") {
      if (tier === "unmatched") {
        if (!unmatched) return false;
      } else if (unmatched || f.risk_tier !== tier) {
        return false;
      }
    }
    if (jurisdiction !== "all" && f.jurisdiction !== jurisdiction) return false;
    if (psych === "yes" && (unmatched || !f.psychiatric_unit)) return false;
    if (psych === "no" && (unmatched || f.psychiatric_unit)) return false;
    if (minOccupancy > 0 && (unmatched || Number(f.occupancy) < minOccupancy)) return false;
    if (programs !== "all" && (unmatched || Number(f.active_programs) !== Number(programs))) {
      return false;
    }
    if (minPrea > 0 && (unmatched || f.prea_incidents < minPrea)) return false;

    return true;
  }

  function applyFilters({ syncUrl = true } = {}) {
    const query = state.filters.query.trim().toLowerCase();
    const filtered = [];

    for (const entry of state.facilityIndex) {
      const f = entry.facility;
      if (!matchesNonQueryFilters(f, state.filters)) continue;

      if (query) {
        const matchName = entry.nameLower.includes(query);
        const matchState = entry.stateLower.includes(query);
        const matchJur = f.jurisdiction.toLowerCase().includes(query);
        const matchAbbr = f.stateAbbr.toLowerCase() === query;
        if (!matchName && !matchState && !matchJur && !matchAbbr) {
          continue;
        }
      }

      filtered.push(f);
    }

    state.filtered = filtered;
    if (
      state.activeFacilityId !== null &&
      !filtered.some((f) => f.id === state.activeFacilityId)
    ) {
      clearFacilitySelection({ closePopup: true, syncUrl: false });
    }
    state.hasAppliedFilters = true;
    if (filtered.length === 0) {
      clearKeyboardMarkerFocus();
    } else if (state.keyboardFocusFacilityId !== null) {
      const nextIdx = filtered.findIndex((f) => f.id === state.keyboardFocusFacilityId);
      if (nextIdx >= 0) {
        state.keyboardFocusIndex = nextIdx;
      } else {
        clearKeyboardMarkerFocus();
      }
    }
    state.filteredMetrics = computeAggregateMetrics(filtered);
    state.stateRollups = computeStateRollups(filtered, state.nationalBaseline);

    const liveReg = fitLiveOls(filtered, {
      outcome: state.regression.outcome,
      seType: state.regression.seType,
      predictors: state.regression.predictors,
    });
    state.regression.result = liveReg;
    state.regression.predictionsById = liveReg.predictionsById;
    for (let i = 0; i < state.facilities.length; i++) {
      const fac = state.facilities[i];
      const predObj = liveReg.predictionsById.get(fac.id);
      fac.model_predicted = predObj ? predObj.predicted : null;
      fac.model_residual = predObj ? predObj.residual : null;
    }
    if (state.colorBy === "model_residual") {
      applyMarkerStyles();
    }
    renderLiveRegressionPanel(liveReg);

    renderMarkers(filtered);
    renderMapLegend(filtered);
    updateTableMetadata();
    renderStateTable();
    renderKpiBenchmark(state.filteredMetrics, state.nationalBaseline);
    if (state.drawerOpen && state.drawerView === "facilities") {
      renderTable({ skipSort: true, resetScroll: true });
    } else {
      state.tableDirty = true;
      const wrap = document.querySelector(".drawer-table-wrap");
      if (wrap) wrap.scrollTop = 0;
    }

    const badge = document.getElementById("visible-count-badge");
    if (badge) {
      badge.textContent = `${formatNumber(filtered.length)} / ${formatNumber(state.facilities.length)}`;
    }

    const fitBtn = document.getElementById("fit-results-btn");
    if (fitBtn) {
      fitBtn.disabled = filtered.length === 0;
    }

    const emptyStateEl = document.getElementById("filter-empty-state");
    if (emptyStateEl) {
      emptyStateEl.classList.toggle(
        "is-hidden",
        !(state.facilities.length > 0 && filtered.length === 0)
      );
    }

    updateResetButtonVisibility();

    if (syncUrl) {
      syncUrlState();
    }
  }

  function closeAutocomplete() {
    const listEl = document.getElementById("facility-autocomplete");
    const searchInput = document.getElementById("search-input");
    if (state.autocompleteAnnounceTimer) {
      window.clearTimeout(state.autocompleteAnnounceTimer);
      state.autocompleteAnnounceTimer = null;
    }
    state.autocompleteResults = [];
    state.autocompleteActiveIndex = -1;
    if (listEl) {
      listEl.classList.add("is-hidden");
      listEl.innerHTML = "";
    }
    if (searchInput) {
      searchInput.setAttribute("aria-expanded", "false");
      searchInput.removeAttribute("aria-activedescendant");
    }
  }

  function updateAutocompleteHighlight() {
    const listEl = document.getElementById("facility-autocomplete");
    const searchInput = document.getElementById("search-input");
    if (!listEl) return;
    const items = listEl.querySelectorAll(".autocomplete-item");
    let activeId = "";
    items.forEach((item, idx) => {
      const isActive = idx === state.autocompleteActiveIndex;
      item.classList.toggle("is-active", isActive);
      item.setAttribute("aria-selected", String(isActive));
      if (isActive) {
        activeId = item.id;
        item.scrollIntoView({ block: "nearest" });
      }
    });
    if (searchInput) {
      if (activeId) {
        searchInput.setAttribute("aria-activedescendant", activeId);
      } else {
        searchInput.removeAttribute("aria-activedescendant");
      }
    }
  }

  function selectAutocompleteFacility(entry) {
    if (!entry || !state.map) return;

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
      searchInput.value = entry.facility.name;
    }
    state.filters.query = entry.facility.name;
    closeAutocomplete();
    flushSearchFilter();

    if (state.overlayFocusManager) {
      state.overlayFocusManager.preparePopupFocus({
        element: searchInput,
        fallbackId: "search-input",
      });
    } else {
      state.lastTriggerEl = searchInput;
      state.shouldFocusPopup = true;
    }

    selectFacility(entry.facility.id, {
      panMap: true,
      openPopup: true,
      scrollRow: true,
      syncUrl: true,
    });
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
      if (!matchesNonQueryFilters(entry.facility, state.filters)) continue;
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
    searchInput.removeAttribute("aria-activedescendant");

    if (state.autocompleteAnnounceTimer) {
      window.clearTimeout(state.autocompleteAnnounceTimer);
      state.autocompleteAnnounceTimer = null;
    }

    if (!results.length) {
      closeAutocomplete();
      const trimmed = rawQuery.trim();
      state.autocompleteAnnounceTimer = window.setTimeout(() => {
        state.autocompleteAnnounceTimer = null;
        announce(`No matching facilities found for ${trimmed}.`);
      }, 250);
      return;
    }

    listEl.innerHTML = results
      .map((entry, idx) => {
        const f = entry.facility;
        const isHigh = f.risk_tier === "high_stress";
        const dotClass = isHigh ? "is-high" : "is-standard";
        const tierBadgeClass = isHigh ? "risk-badge-high" : "risk-badge-standard";
        const tierLabel = isHigh ? "High Stress" : "Standard";
        const dupMeta = isFlaggedDuplicate(f) ? " &middot; Unverified Duplicate" : "";
        return `
          <li id="autocomplete-option-${idx}" class="autocomplete-item" role="option" aria-selected="false" data-idx="${idx}">
            <div class="autocomplete-main">
              <span class="autocomplete-name">${escapeHtml(f.name)}</span>
              <span class="autocomplete-meta">${escapeHtml(f.jurisdiction)} &middot; ${escapeHtml(formatTitleCase(f.state))} &middot; Pop ${formatNumber(f.population)}${dupMeta}</span>
            </div>
            <span class="autocomplete-tier">
              <span class="autocomplete-dot ${dotClass}" aria-hidden="true"></span>
              <span class="risk-badge ${tierBadgeClass}">${tierLabel}</span>
            </span>
          </li>
        `;
      })
      .join("");

    listEl.classList.remove("is-hidden");
    searchInput.setAttribute("aria-expanded", "true");

    const matchCount = results.length;
    state.autocompleteAnnounceTimer = window.setTimeout(() => {
      state.autocompleteAnnounceTimer = null;
      announce(
        `${matchCount} matching ${matchCount === 1 ? "facility" : "facilities"} available. Use Up and Down arrow keys to navigate.`
      );
    }, 250);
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

  function generateCsv(rows) {
    const headers = [
      "Facility",
      "State",
      "State Abbr",
      "Authority",
      "Population",
      "Occupancy (%)",
      "Staff per 100",
      "Psych Unit",
      "Work & Rehab Programs Active",
      "Max Custody (%)",
      "PREA Incidents",
      "PREA per 100 Inmates",
      "Latitude",
      "Longitude",
      "Risk Layer",
      "Metrics Status",
      "Match Confidence",
      "Upstream CSFCF ID",
      "Upstream PREA ID",
      "Collision Group",
      "Data Quality Note",
      "Source",
      "Live Model Predicted Rate",
      "Live Model Residual",
    ];

    const lines = [headers.map(csvEscape).join(",")];
    for (const f of rows) {
      const unmatched = isUnmatchedFacility(f);
      const flagged = isFlaggedDuplicate(f);
      const qualityNote = unmatched
        ? "No verified composite BJS CSFCF/PREA match; metrics withheld"
        : flagged
        ? `Shared 8-metric profile across ${f.collisionGroupSize} facilities in source export`
        : "";
      lines.push(
        [
          f.name,
          f.state,
          f.stateAbbr,
          f.jurisdiction,
          unmatched ? "" : f.population,
          unmatched ? "" : formatFixed1(f.occupancy),
          unmatched ? "" : formatFixed1(f.staff_ratio),
          unmatched ? "" : f.psychiatric_unit ? "Yes" : "No",
          unmatched ? "" : f.active_programs,
          unmatched ? "" : formatFixed1(f.max_custody),
          unmatched ? "" : f.prea_incidents,
          unmatched ? "" : formatFixed2(f.prea_rate),
          f.latitude,
          f.longitude,
          unmatched
            ? "Metrics Unavailable"
            : f.risk_tier === "high_stress"
            ? "High Stress / PREA Concern"
            : "Standard Facility",
          f.metrics_status || "verified",
          f.match_confidence || "",
          f.upstream_csfcf_id || "",
          f.upstream_prea_id || "",
          f.collision_group_id || "",
          qualityNote,
          "BJS CSFCF",
          !unmatched && f.model_predicted !== null && f.model_predicted !== undefined
            ? formatFixed2(f.model_predicted)
            : "",
          !unmatched && f.model_residual !== null && f.model_residual !== undefined
            ? formatSignedFixed2(f.model_residual)
            : "",
        ]
          .map(csvEscape)
          .join(",")
      );
    }

    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function generateStateSummaryCsv(stateRows) {
    const headers = [
      "State",
      "State Abbr",
      "Mapped Facilities",
      "Verified Facilities",
      "Unmatched Facilities",
      "Coverage Status",
      "Total Inmates",
      "Weighted Occupancy (%)",
      "High Stress Facilities",
      "High Stress Share (%)",
      "Total PREA Incidents",
      "PREA per 100 Inmates",
      "Delta vs National Baseline",
      "Scope Note",
    ];

    const scopeNote =
      "Mapped BJS CSFCF facilities aggregate only; not total state resident incarceration rate";
    const lines = [headers.map(csvEscape).join(",")];

    for (const s of stateRows) {
      const hasVerified =
        typeof s.verifiedCount === "number"
          ? s.verifiedCount > 0
          : s.totalPopulation !== null && s.totalPopulation !== undefined;
      const verifiedCount =
        typeof s.verifiedCount === "number"
          ? s.verifiedCount
          : hasVerified
            ? s.facilityCount
            : 0;
      const unmatchedCount =
        typeof s.unmatchedCount === "number"
          ? s.unmatchedCount
          : Math.max(0, (Number(s.facilityCount) || 0) - verifiedCount);
      const coverageStatus =
        typeof s.coverageStatus === "string" && s.coverageStatus
          ? s.coverageStatus
          : verifiedCount === 0
            ? "unmatched"
            : unmatchedCount > 0
              ? "partial"
              : "verified";

      lines.push(
        [
          formatTitleCase(s.state),
          s.stateAbbr,
          s.facilityCount,
          verifiedCount,
          unmatchedCount,
          coverageStatus,
          hasVerified && s.totalPopulation !== null && s.totalPopulation !== undefined
            ? s.totalPopulation
            : "",
          hasVerified && s.weightedOccupancy !== null && s.weightedOccupancy !== undefined
            ? formatFixed1(s.weightedOccupancy)
            : "",
          hasVerified && s.highStressCount !== null && s.highStressCount !== undefined
            ? s.highStressCount
            : "",
          hasVerified && s.highStressShare !== null && s.highStressShare !== undefined
            ? formatFixed1(s.highStressShare)
            : "",
          hasVerified && s.totalPrea !== null && s.totalPrea !== undefined ? s.totalPrea : "",
          hasVerified && s.preaRate !== null && s.preaRate !== undefined
            ? formatFixed2(s.preaRate)
            : "",
          hasVerified && s.rateDelta !== null && s.rateDelta !== undefined
            ? formatSignedFixed2(s.rateDelta)
            : "",
          scopeNote,
        ]
          .map(csvEscape)
          .join(",")
      );
    }

    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  function triggerCsvDownload(csvContent, filename) {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadCsv(rows, filename) {
    if (!rows.length) return;
    triggerCsvDownload(generateCsv(rows), filename);
  }

  function exportFilteredCsv() {
    const sorted = getSortedFacilities(state.filtered);
    if (!sorted.length) return;
    downloadCsv(sorted, `us-incarceration-facilities-${sorted.length}.csv`);
  }

  function exportStateSummaryCsv() {
    const sorted = getSortedStateRollups(state.stateRollups);
    if (!sorted.length) return;
    triggerCsvDownload(
      generateStateSummaryCsv(sorted),
      `us-incarceration-state-summary-${sorted.length}.csv`
    );
  }

  /* ==========================================================================
     Client-Side Printable Fact Sheet Generator
     ========================================================================== */

  function formatManifestDate(isoDate) {
    if (!isoDate) return "Unverified";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return String(isoDate);
    const year = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    const day = Number(parts[2]);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return String(isoDate);
    }
    const dt = new Date(Date.UTC(year, month, day));
    if (Number.isNaN(dt.getTime())) return String(isoDate);
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  }

  function getFactSheetDeltaClass(delta) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) {
      return "fs-delta-neutral";
    }
    if (delta > 0.005) return "fs-delta-higher";
    if (delta < -0.005) return "fs-delta-lower";
    return "fs-delta-neutral";
  }

  function getFactSheetCandidateState(overrideState) {
    if (overrideState && overrideState !== "all") return overrideState;
    if (state.factSheet.stateName && state.factSheet.stateName !== "all") {
      return state.factSheet.stateName;
    }
    if (state.filters.state && state.filters.state !== "all") {
      return state.filters.state;
    }
    const fac = getFactSheetCandidateFacility();
    return fac && fac.state ? fac.state : null;
  }

  function getFactSheetCandidateFacility(overrideId) {
    const id = overrideId || state.factSheet.facilityId || state.activeFacilityId;
    return id ? state.facilityById.get(id) || null : null;
  }

  function rankFacilitiesForFactSheet(facilities) {
    return facilities.slice().sort((a, b) => {
      const aUnmatched = isUnmatchedFacility(a);
      const bUnmatched = isUnmatchedFacility(b);
      if (aUnmatched !== bUnmatched) return aUnmatched ? 1 : -1;
      if (!aUnmatched && !bUnmatched) {
        const aHigh = a.risk_tier === "high_stress" ? 1 : 0;
        const bHigh = b.risk_tier === "high_stress" ? 1 : 0;
        if (aHigh !== bHigh) return bHigh - aHigh;
        const aRate = Number(a.prea_rate) || 0;
        const bRate = Number(b.prea_rate) || 0;
        if (Math.abs(aRate - bRate) > 0.001) return bRate - aRate;
        const aOcc = Number(a.occupancy) || 0;
        const bOcc = Number(b.occupancy) || 0;
        if (Math.abs(aOcc - bOcc) > 0.01) return bOcc - aOcc;
      }
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
  }

  function buildFactSheetShareUrl(scope, targetState, targetFacility) {
    const base = window.location.href.split("?")[0].split("#")[0];
    if (scope === "facility" && targetFacility) {
      return buildShareUrl(targetFacility.id);
    }
    if (scope === "state" && targetState) {
      const params = buildUrlParams();
      params.set("state", targetState);
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    }
    return buildShareUrl();
  }

  function buildFactSheetDataQualityNotes(facilities, scopeLabel) {
    const notes = [];
    let unmatchedCount = 0;
    let flaggedCount = 0;
    const collisionGroups = new Set();

    for (const f of facilities) {
      if (isUnmatchedFacility(f)) {
        unmatchedCount += 1;
      } else if (isFlaggedDuplicate(f)) {
        flaggedCount += 1;
        if (f.collision_group_id) collisionGroups.add(f.collision_group_id);
      }
    }

    if (unmatchedCount > 0) {
      const unit = unmatchedCount === 1 ? "facility" : "facilities";
      notes.push(
        `${formatNumber(unmatchedCount)} unmatched ${unit} in ${scopeLabel} ${
          unmatchedCount === 1 ? "has" : "have"
        } withheld metrics because no verified composite (name, state, jurisdiction) upstream BJS CSFCF & PREA match exists; unmatched records are excluded from population-weighted rate calculations.`
      );
    }

    if (flaggedCount > 0) {
      const unit = flaggedCount === 1 ? "facility" : "facilities";
      const groupSuffix =
        collisionGroups.size > 0
          ? ` (${Array.from(collisionGroups).slice(0, 5).join(", ")})`
          : "";
      notes.push(
        `${formatNumber(flaggedCount)} flagged duplicate ${unit}${groupSuffix} share identical 8-metric profiles from the legacy source export. Verify against primary agency records before citing.`
      );
    }

    return { notes, unmatchedCount, flaggedCount };
  }

  function buildFactSheetModel(requestedScope, options) {
    const opts = options || {};
    const manifest = state.manifest || {};
    const baseline =
      state.nationalBaseline || computeAggregateMetrics(state.facilities);
    const datasetVersion = manifest.dataset_version || "2.0.0";
    const lastVerified = formatManifestDate(manifest.last_verified);
    const datasetSha256 = manifest.dataset_sha256 || "Unavailable";
    const sources = Array.isArray(manifest.sources) ? manifest.sources : [];
    const liveReg = state.regression && state.regression.result && state.regression.result.ok
      ? state.regression.result
      : null;
    const regressionSampleSize = liveReg
      ? liveReg.sampleSize
      : manifest.regression_sample_size || 359;
    const publishedCoeffs = liveReg
      ? liveReg.coefficients
      : Array.isArray(manifest.published_model_coefficients)
      ? manifest.published_model_coefficients
      : [];
    const regressionIsLive = Boolean(liveReg);
    const regressionNote = liveReg
      ? `Live client-side OLS (${liveReg.outcome === "log" ? "ln(1 + Rate)" : "PREA Rate / 100"}, ${liveReg.seType.toUpperCase()} SE) estimated on n = ${formatNumber(liveReg.sampleSize)} verified facilities in the active view (R² = ${liveReg.rSquared.toFixed(3)}, Adj. R² = ${liveReg.adjRSquared.toFixed(3)}).`
      : (manifest.methodology_notes &&
          manifest.methodology_notes.regression_vs_mapped_counts) ||
        `Baseline multivariate regression (n = ${regressionSampleSize} verified facilities).`;

    const candidateState = getFactSheetCandidateState(opts.stateName);
    const candidateFacility = getFactSheetCandidateFacility(opts.facilityId);
    const comparedFacilities = state.compareIds
      .map((id) => state.facilityById.get(id))
      .filter(Boolean);

    let scope = requestedScope || "filtered";
    if (scope === "facility" && !candidateFacility) scope = "filtered";
    if (scope === "compare" && comparedFacilities.length === 0) scope = "filtered";
    if (scope === "state" && !candidateState) scope = "filtered";

    const eyebrow = "US Incarceration Map · Policy Fact Sheet";
    let title = "";
    let subtitle = "";
    let scopeCaption =
      "Population-weighted aggregates of mapped BJS CSFCF facilities (not total state resident incarceration rates).";
    let slug = "filtered-view";
    let kpis = [];
    let tableTitle = "Top High-Stress Facilities";
    let tableMeta = "Ranked by risk tier, PREA rate, and occupancy";
    let tableColumns = [];
    let tableRows = [];
    let scopeFacilities = [];

    if (scope === "facility" && candidateFacility) {
      const f = candidateFacility;
      scopeFacilities = [f];
      const unmatched = isUnmatchedFacility(f);
      const flagged = isFlaggedDuplicate(f);
      const stateTitle = formatTitleCase(f.state);
      const facTitle = formatTitleCase(f.name);
      const stateFacilities = state.facilities.filter((item) => item.state === f.state);
      const stateRollups = computeStateRollups(stateFacilities, baseline);
      const stateRollup = stateRollups.length ? stateRollups[0] : null;
      const hasStateVerified = Boolean(stateRollup && stateRollup.verifiedCount > 0);

      title = facTitle;
      subtitle = `${formatTitleCase(f.jurisdiction)} Facility · ${stateTitle} (${f.stateAbbr}) · Dataset v${datasetVersion} · Verified ${lastVerified}`;
      scopeCaption =
        "Single-facility BJS CSFCF & PREA profile compared against state mapped-facility aggregate and national baseline.";
      slug = `facility-${slugify(f.id)}`;

      const rateDelta =
        !unmatched && f.prea_rate !== null ? f.prea_rate - baseline.preaRate : null;
      const occDelta =
        !unmatched && f.occupancy !== null
          ? Number(f.occupancy) - baseline.weightedOccupancy
          : null;

      kpis = [
        {
          label: "Population",
          value: unmatched ? "Unavailable" : formatNumber(f.population),
          sub: `${formatTitleCase(f.jurisdiction)} · ${f.stateAbbr}`,
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "Occupancy Rate",
          value: unmatched ? "Unavailable" : `${formatFixed1(f.occupancy)}%`,
          sub:
            occDelta !== null
              ? `${occDelta >= 0 ? "+" : ""}${formatFixed1(occDelta)} pp vs nat'l (${formatFixed1(baseline.weightedOccupancy)}%)`
              : `Nat'l ${formatFixed1(baseline.weightedOccupancy)}%`,
          deltaClass:
            occDelta !== null
              ? occDelta > 0.05
                ? "fs-delta-higher"
                : occDelta < -0.05
                ? "fs-delta-lower"
                : "fs-delta-neutral"
              : "fs-delta-neutral",
        },
        {
          label: "PREA / 100 Inmates",
          value: unmatched ? "Unavailable" : formatFixed2(f.prea_rate),
          sub:
            rateDelta !== null
              ? `${formatSignedFixed2(rateDelta)} vs nat'l (${formatFixed2(baseline.preaRate)})`
              : `Nat'l baseline (${formatFixed2(baseline.preaRate)})`,
          deltaClass: getFactSheetDeltaClass(rateDelta),
        },
        {
          label: "Risk & Verification",
          value: unmatched
            ? "Unmatched"
            : f.risk_tier === "high_stress"
            ? "High Stress"
            : "Standard",
          sub: unmatched
            ? "Metrics withheld"
            : flagged
            ? `Flagged duplicate (${f.collision_group_id || "unverified"})`
            : "Verified composite match",
          deltaClass: unmatched
            ? "fs-delta-neutral"
            : f.risk_tier === "high_stress"
            ? "fs-delta-higher"
            : "fs-delta-lower",
        },
      ];

      tableTitle = "Facility Operational & Clinical Profile";
      tableMeta = `Benchmarking ${facTitle} against ${stateTitle} and national mapped facilities`;
      tableColumns = [
        { label: "Metric", align: "left" },
        { label: "Facility Value", align: "right" },
        { label: `${f.stateAbbr} Mapped Avg`, align: "right" },
        { label: "National Baseline", align: "right" },
      ];
      tableRows = [
        [
          { text: "Inmate Population", strong: true },
          { text: unmatched ? "Unavailable" : formatNumber(f.population), num: true },
          {
            text: hasStateVerified
              ? `${formatNumber(Math.round(stateRollup.totalPopulation / stateRollup.verifiedCount))} avg`
              : "N/A",
            num: true,
          },
          {
            text:
              baseline.verifiedCount > 0
                ? `${formatNumber(Math.round(baseline.totalPopulation / baseline.verifiedCount))} avg`
                : "N/A",
            num: true,
          },
        ],
        [
          { text: "Capacity Occupancy", strong: true },
          {
            text: unmatched ? "Unavailable" : `${formatFixed1(f.occupancy)}%`,
            num: true,
            highOcc: !unmatched && Number(f.occupancy) >= 100,
          },
          {
            text: hasStateVerified ? `${formatFixed1(stateRollup.weightedOccupancy)}%` : "N/A",
            num: true,
          },
          { text: `${formatFixed1(baseline.weightedOccupancy)}%`, num: true },
        ],
        [
          { text: "PREA Abuse Incidents", strong: true },
          { text: unmatched ? "Unavailable" : formatNumber(f.prea_incidents), num: true },
          {
            text: hasStateVerified ? `${formatNumber(stateRollup.totalPrea)} total` : "N/A",
            num: true,
          },
          { text: `${formatNumber(baseline.totalPrea)} total`, num: true },
        ],
        [
          { text: "PREA Rate per 100 Inmates", strong: true },
          {
            text: unmatched ? "Unavailable" : formatFixed2(f.prea_rate),
            num: true,
            preaStrong: !unmatched,
          },
          {
            text: hasStateVerified ? formatFixed2(stateRollup.preaRate) : "N/A",
            num: true,
          },
          { text: formatFixed2(baseline.preaRate), num: true },
        ],
        [
          { text: "Staff per 100 Inmates", strong: true },
          { text: unmatched ? "Unavailable" : `${formatFixed1(f.staff_ratio)} guards`, num: true },
          { text: "—", num: true },
          { text: "—", num: true },
        ],
        [
          { text: "Dedicated Psychiatric Unit", strong: true },
          { text: unmatched ? "Unavailable" : f.psychiatric_unit ? "Yes" : "No", num: true },
          { text: "—", num: true },
          { text: "—", num: true },
        ],
        [
          { text: "Active Work & Rehab Programs", strong: true },
          { text: unmatched ? "Unavailable" : formatNumber(f.active_programs), num: true },
          { text: "—", num: true },
          { text: "—", num: true },
        ],
        [
          { text: "Maximum Custody Share", strong: true },
          { text: unmatched ? "Unavailable" : `${formatFixed1(f.max_custody)}%`, num: true },
          { text: "—", num: true },
          { text: "—", num: true },
        ],
      ];
    } else if (scope === "compare" && comparedFacilities.length > 0) {
      scopeFacilities = comparedFacilities;
      const metrics = computeAggregateMetrics(comparedFacilities);
      const hasVerified = metrics.verifiedCount > 0;
      const rateDelta = hasVerified ? metrics.preaRate - baseline.preaRate : null;

      title = `Facility Comparison Cohort (${formatNumber(comparedFacilities.length)} ${
        comparedFacilities.length === 1 ? "Facility" : "Facilities"
      })`;
      subtitle = `Dataset v${datasetVersion} · Verified ${lastVerified} · ${formatNumber(metrics.stateCount)} ${
        metrics.stateCount === 1 ? "State" : "States"
      } Represented`;
      slug = `compare-${comparedFacilities.length}-facilities`;

      kpis = [
        {
          label: "Compared Facilities",
          value: formatNumber(metrics.facilityCount),
          sub: `${formatNumber(metrics.verifiedCount)} Verified${
            metrics.unmatchedCount > 0 ? ` · ${formatNumber(metrics.unmatchedCount)} Unmatched` : ""
          }`,
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "Cohort Inmates",
          value: hasVerified ? formatNumber(metrics.totalPopulation) : "N/A",
          sub: hasVerified
            ? `${formatNumber(metrics.totalPrea)} PREA incidents`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "PREA / 100 Inmates",
          value: hasVerified ? formatFixed2(metrics.preaRate) : "N/A",
          sub:
            rateDelta !== null
              ? `${formatSignedFixed2(rateDelta)} vs nat'l (${formatFixed2(baseline.preaRate)})`
              : `Nat'l baseline (${formatFixed2(baseline.preaRate)})`,
          deltaClass: getFactSheetDeltaClass(rateDelta),
        },
        {
          label: "Weighted Occupancy",
          value: hasVerified ? `${formatFixed1(metrics.weightedOccupancy)}%` : "N/A",
          sub: hasVerified
            ? `${formatFixed1(metrics.highStressShare)}% High Stress`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
      ];

      tableTitle = "Compared Facility Breakdown";
      tableMeta = "Side-by-side operational, clinical, and PREA indicators";
      tableColumns = [
        { label: "Facility", align: "left" },
        { label: "State", align: "left" },
        { label: "Pop.", align: "right" },
        { label: "Occ.", align: "right" },
        { label: "Staff/100", align: "right" },
        { label: "Psych", align: "left" },
        { label: "PREA / 100", align: "right" },
        { label: "Status", align: "left" },
      ];
      tableRows = comparedFacilities.map((f) => {
        const unmatched = isUnmatchedFacility(f);
        const flagged = isFlaggedDuplicate(f);
        const badge = unmatched
          ? { text: "Unmatched", cls: "fs-badge-unmatched" }
          : flagged
          ? { text: "Flagged Dup.", cls: "fs-badge-flagged" }
          : f.risk_tier === "high_stress"
          ? { text: "High Stress", cls: "fs-badge-high" }
          : { text: "Standard", cls: "fs-badge-standard" };
        return [
          { text: formatTitleCase(f.name), strong: true },
          { text: f.stateAbbr },
          { text: unmatched ? "N/A" : formatNumber(f.population), num: true },
          {
            text: unmatched ? "N/A" : `${formatFixed1(f.occupancy)}%`,
            num: true,
            highOcc: !unmatched && Number(f.occupancy) >= 100,
          },
          { text: unmatched ? "N/A" : formatFixed1(f.staff_ratio), num: true },
          { text: unmatched ? "N/A" : f.psychiatric_unit ? "Yes" : "No" },
          {
            text: unmatched ? "N/A" : formatFixed2(f.prea_rate),
            num: true,
            preaStrong: !unmatched,
          },
          { badge },
        ];
      });
    } else if (scope === "state" && candidateState) {
      const stateFacilities = state.facilities.filter((f) => f.state === candidateState);
      scopeFacilities = stateFacilities;
      const metrics = computeAggregateMetrics(stateFacilities);
      const rollups = computeStateRollups(stateFacilities, baseline);
      const rollup = rollups.length ? rollups[0] : null;
      const hasVerified = metrics.verifiedCount > 0;
      const stateTitle = formatTitleCase(candidateState);
      const stateAbbr = rollup ? rollup.stateAbbr : getStateAbbr(candidateState);
      const rateDelta = rollup ? rollup.rateDelta : null;

      title = `${stateTitle} Policy Fact Sheet (${formatNumber(metrics.facilityCount)} Mapped ${
        metrics.facilityCount === 1 ? "Facility" : "Facilities"
      })`;
      subtitle = `Dataset v${datasetVersion} · Verified ${lastVerified} · State Scope (${stateAbbr})`;
      slug = `state-${slugify(candidateState)}`;

      kpis = [
        {
          label: "Mapped Facilities",
          value: formatNumber(metrics.facilityCount),
          sub: `${formatNumber(metrics.verifiedCount)} Verified${
            metrics.unmatchedCount > 0 ? ` · ${formatNumber(metrics.unmatchedCount)} Unmatched` : ""
          }`,
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "Total Inmates",
          value: hasVerified ? formatNumber(metrics.totalPopulation) : "N/A",
          sub: hasVerified
            ? `${formatNumber(metrics.totalPrea)} PREA incidents`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "PREA / 100 Inmates",
          value: hasVerified ? formatFixed2(metrics.preaRate) : "N/A",
          sub:
            rateDelta !== null
              ? `${formatSignedFixed2(rateDelta)} vs nat'l (${formatFixed2(baseline.preaRate)})`
              : `Nat'l baseline (${formatFixed2(baseline.preaRate)})`,
          deltaClass: getFactSheetDeltaClass(rateDelta),
        },
        {
          label: "Weighted Occupancy",
          value: hasVerified ? `${formatFixed1(metrics.weightedOccupancy)}%` : "N/A",
          sub: hasVerified
            ? `${formatFixed1(metrics.highStressShare)}% High Stress`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
      ];

      const ranked = rankFacilitiesForFactSheet(stateFacilities);
      const maxRows = 15;
      const shown = ranked.slice(0, maxRows);
      tableTitle =
        ranked.length > maxRows
          ? `Top High-Stress Facilities in ${stateTitle}`
          : `Mapped Facilities in ${stateTitle}`;
      tableMeta =
        ranked.length > maxRows
          ? `Showing top ${maxRows} of ${formatNumber(ranked.length)} facilities ranked by risk tier, PREA rate, and occupancy`
          : `All ${formatNumber(ranked.length)} mapped ${ranked.length === 1 ? "facility" : "facilities"} ranked by risk tier and PREA rate`;
      tableColumns = [
        { label: "Facility", align: "left" },
        { label: "Authority", align: "left" },
        { label: "Population", align: "right" },
        { label: "Occupancy", align: "right" },
        { label: "PREA / 100", align: "right" },
        { label: "Status", align: "left" },
      ];
      tableRows = shown.map((f) => {
        const unmatched = isUnmatchedFacility(f);
        const flagged = isFlaggedDuplicate(f);
        const badge = unmatched
          ? { text: "Unmatched", cls: "fs-badge-unmatched" }
          : flagged
          ? { text: "Flagged Dup.", cls: "fs-badge-flagged" }
          : f.risk_tier === "high_stress"
          ? { text: "High Stress", cls: "fs-badge-high" }
          : { text: "Standard", cls: "fs-badge-standard" };
        return [
          { text: formatTitleCase(f.name), strong: true },
          { text: formatTitleCase(f.jurisdiction) },
          { text: unmatched ? "N/A" : formatNumber(f.population), num: true },
          {
            text: unmatched ? "N/A" : `${formatFixed1(f.occupancy)}%`,
            num: true,
            highOcc: !unmatched && Number(f.occupancy) >= 100,
          },
          {
            text: unmatched ? "N/A" : formatFixed2(f.prea_rate),
            num: true,
            preaStrong: !unmatched,
          },
          { badge },
        ];
      });
    } else {
      scope = "filtered";
      scopeFacilities = state.filtered.slice();
      const metrics = computeAggregateMetrics(scopeFacilities);
      const hasVerified = metrics.verifiedCount > 0;
      const isNational = metrics.facilityCount === baseline.facilityCount;
      const rateDelta = hasVerified && !isNational ? metrics.preaRate - baseline.preaRate : null;

      title = isNational
        ? `National Facility Overview (${formatNumber(metrics.facilityCount)} Mapped Facilities)`
        : `Filtered Facility Brief (${formatNumber(metrics.facilityCount)} of ${formatNumber(baseline.facilityCount)} Mapped Facilities)`;
      subtitle = `Dataset v${datasetVersion} · Verified ${lastVerified} · ${formatNumber(metrics.stateCount)} ${
        metrics.stateCount === 1 ? "State" : "States"
      }`;
      slug = isNational ? "national-overview" : `filtered-${metrics.facilityCount}-facilities`;

      kpis = [
        {
          label: "Mapped Facilities",
          value: formatNumber(metrics.facilityCount),
          sub: `${formatNumber(metrics.verifiedCount)} Verified${
            metrics.unmatchedCount > 0 ? ` · ${formatNumber(metrics.unmatchedCount)} Unmatched` : ""
          }`,
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "Total Inmates",
          value: hasVerified ? formatNumber(metrics.totalPopulation) : "N/A",
          sub: hasVerified
            ? `${formatNumber(metrics.totalPrea)} PREA incidents`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
        {
          label: "PREA / 100 Inmates",
          value: hasVerified ? formatFixed2(metrics.preaRate) : "N/A",
          sub: isNational
            ? "Nat'l Baseline"
            : rateDelta !== null
            ? `${formatSignedFixed2(rateDelta)} vs nat'l (${formatFixed2(baseline.preaRate)})`
            : `Nat'l baseline (${formatFixed2(baseline.preaRate)})`,
          deltaClass: isNational ? "fs-delta-neutral" : getFactSheetDeltaClass(rateDelta),
        },
        {
          label: "Weighted Occupancy",
          value: hasVerified ? `${formatFixed1(metrics.weightedOccupancy)}%` : "N/A",
          sub: hasVerified
            ? `${formatFixed1(metrics.highStressShare)}% High Stress`
            : "Metrics unavailable",
          deltaClass: "fs-delta-neutral",
        },
      ];

      const ranked = rankFacilitiesForFactSheet(scopeFacilities);
      const maxRows = 12;
      const shown = ranked.slice(0, maxRows);
      tableTitle = "Top High-Stress Facilities";
      tableMeta =
        ranked.length > maxRows
          ? `Showing top ${maxRows} of ${formatNumber(ranked.length)} facilities ranked by composite occupancy & PREA incidence`
          : `Ranked by composite occupancy & PREA incidence`;
      tableColumns = [
        { label: "Facility", align: "left" },
        { label: "State", align: "left" },
        { label: "Population", align: "right" },
        { label: "Occupancy", align: "right" },
        { label: "PREA / 100", align: "right" },
      ];
      tableRows = shown.map((f) => {
        const unmatched = isUnmatchedFacility(f);
        return [
          { text: formatTitleCase(f.name), strong: true },
          { text: f.stateAbbr },
          { text: unmatched ? "N/A" : formatNumber(f.population), num: true },
          {
            text: unmatched ? "N/A" : `${formatFixed1(f.occupancy)}%`,
            num: true,
            highOcc: !unmatched && Number(f.occupancy) >= 100,
          },
          {
            text: unmatched ? "N/A" : formatFixed2(f.prea_rate),
            num: true,
            preaStrong: !unmatched,
          },
        ];
      });
    }

    const scopeLabel =
      scope === "state" && candidateState
        ? formatTitleCase(candidateState)
        : scope === "facility" && candidateFacility
        ? formatTitleCase(candidateFacility.name)
        : scope === "compare"
        ? "the compared cohort"
        : "this view";
    const dataQuality = buildFactSheetDataQualityNotes(scopeFacilities, scopeLabel);
    const shareUrl = buildFactSheetShareUrl(scope, candidateState, candidateFacility);

    return {
      scope,
      eyebrow,
      title,
      subtitle,
      scopeCaption,
      slug,
      kpis,
      tableTitle,
      tableMeta,
      tableColumns,
      tableRows,
      dataQualityNotes: dataQuality.notes,
      unmatchedCount: dataQuality.unmatchedCount,
      flaggedCount: dataQuality.flaggedCount,
      regressionContext: {
        sampleSize: regressionSampleSize,
        note: regressionNote,
        coefficients: publishedCoeffs,
        isLive: regressionIsLive,
      },
      provenance: {
        datasetVersion,
        lastVerified,
        lastVerifiedRaw: manifest.last_verified || "",
        datasetSha256,
        sources,
        shareUrl,
      },
    };
  }

  function buildFactSheetInnerHtml(model, options) {
    const opts = options || {};
    const titleIdAttr = opts.includeTitleId ? ' id="fact-sheet-doc-title"' : "";

    const kpiHtml = model.kpis
      .map(
        (kpi) =>
          '<div class="fs-kpi-item">' +
          `<div class="fs-kpi-label">${escapeHtml(kpi.label)}</div>` +
          `<div class="fs-kpi-value">${escapeHtml(kpi.value)}</div>` +
          `<div class="fs-kpi-sub ${escapeHtml(kpi.deltaClass || "fs-delta-neutral")}">${escapeHtml(kpi.sub)}</div>` +
          "</div>"
      )
      .join("");

    const theadHtml = model.tableColumns
      .map(
        (col) =>
          `<th${col.align === "right" ? ' class="fs-num"' : ""}>${escapeHtml(col.label)}</th>`
      )
      .join("");

    const tbodyHtml =
      model.tableRows.length > 0
        ? model.tableRows
            .map(
              (row) =>
                "<tr>" +
                row
                  .map((cell) => {
                    const classes = [];
                    if (cell.num) classes.push("fs-num");
                    if (cell.strong) classes.push("fs-facility-name");
                    if (cell.highOcc) classes.push("fs-occ-high");
                    if (cell.preaStrong) classes.push("fs-prea-strong");
                    const clsAttr = classes.length ? ` class="${classes.join(" ")}"` : "";
                    if (cell.badge) {
                      return `<td${clsAttr}><span class="fs-badge ${escapeHtml(cell.badge.cls)}">${escapeHtml(cell.badge.text)}</span></td>`;
                    }
                    return `<td${clsAttr}>${escapeHtml(cell.text)}</td>`;
                  })
                  .join("") +
                "</tr>"
            )
            .join("")
        : `<tr><td colspan="${Math.max(1, model.tableColumns.length)}">No facilities match the active scope.</td></tr>`;

    const qualityHtml =
      model.dataQualityNotes.length > 0
        ? '<section class="fs-callout" role="note" aria-label="Data quality disclosures">' +
          '<div class="fs-callout-title">Data Quality &amp; Coverage Disclosures</div>' +
          model.dataQualityNotes.map((note) => `<p>${escapeHtml(note)}</p>`).join("") +
          "</section>"
        : "";

    const coeffs = model.regressionContext.coefficients || [];
    const regressionHtml =
      coeffs.length > 0
        ? '<section class="fs-regression-box" aria-label="Published regression context">' +
          '<div class="fs-section-head">' +
          `<h2 class="fs-section-title">${model.regressionContext.isLive ? "Live Multivariate Regression Context (HC3 Robust SE)" : "Multivariate Regression Context"}</h2>` +
          `<span class="fs-section-meta">${model.regressionContext.isLive ? "Live client-side OLS" : "Verified baseline model"} (n = ${escapeHtml(String(model.regressionContext.sampleSize))})</span>` +
          "</div>" +
          `<p class="fs-regression-note">${escapeHtml(model.regressionContext.note)}</p>` +
          '<div class="fs-coeff-grid">' +
          coeffs
            .map((item) => {
              const val = Number(item.coefficient);
              const valText = val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
              const toneCls =
                item.direction === "risk"
                  ? "fs-coeff-risk"
                  : item.direction === "neutral"
                  ? "fs-coeff-neutral"
                  : "fs-coeff-protective";
              const dirLabel =
                item.direction === "risk"
                  ? "Risk factor"
                  : item.direction === "neutral"
                  ? "Not significant"
                  : "Protective";
              return (
                '<div class="fs-coeff-card">' +
                `<div class="fs-coeff-factor">${escapeHtml(item.factor)}</div>` +
                `<div class="fs-coeff-val ${toneCls}">${escapeHtml(valText)}</div>` +
                `<div class="fs-coeff-meta">${escapeHtml(dirLabel)} · p ${escapeHtml(item.p_value || "")}</div>` +
                "</div>"
              );
            })
            .join("") +
          "</div>" +
          "</section>"
        : "";

    const sourcesHtml =
      model.provenance.sources.length > 0
        ? model.provenance.sources
            .map(
              (src) =>
                `<strong>${escapeHtml(src.short_name || src.name)}</strong> (${escapeHtml(src.vintage || "")})` +
                (src.url
                  ? ` — <a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.url)}</a>`
                  : "")
            )
            .join("; ")
        : "<strong>BJS CSFCF</strong> (2019, published 2021); <strong>PREA / BJS SSV</strong> (2019-2020)";

    return (
      '<div class="fs-doc">' +
      '<header class="fs-doc-header">' +
      `<div class="fs-doc-eyebrow">${escapeHtml(model.eyebrow)}</div>` +
      `<h1${titleIdAttr} class="fs-doc-title">${escapeHtml(model.title)}</h1>` +
      `<p class="fs-doc-subtitle">${escapeHtml(model.subtitle)}</p>` +
      "</header>" +
      '<section class="fs-kpi-band" aria-label="Executive summary metrics">' +
      `<div class="fs-kpi-grid">${kpiHtml}</div>` +
      `<p class="fs-scope-caption">${escapeHtml(model.scopeCaption)}</p>` +
      "</section>" +
      '<section class="fs-section">' +
      '<div class="fs-section-head">' +
      `<h2 class="fs-section-title">${escapeHtml(model.tableTitle)}</h2>` +
      `<span class="fs-section-meta">${escapeHtml(model.tableMeta)}</span>` +
      "</div>" +
      '<div class="fs-table-wrap">' +
      '<table class="fs-table">' +
      `<thead><tr>${theadHtml}</tr></thead>` +
      `<tbody>${tbodyHtml}</tbody>` +
      "</table>" +
      "</div>" +
      "</section>" +
      qualityHtml +
      regressionHtml +
      '<footer class="fs-footer">' +
      '<div class="fs-footer-title">Data Quality, Provenance &amp; Citation</div>' +
      `<p>Sources: ${sourcesHtml}.</p>` +
      `<p>Dataset Version: <strong>v${escapeHtml(model.provenance.datasetVersion)}</strong> · Verified <strong>${escapeHtml(model.provenance.lastVerified)}</strong></p>` +
      `<p class="fs-footer-mono">SHA-256 Verification: ${escapeHtml(model.provenance.datasetSha256)}</p>` +
      `<p class="fs-footer-mono">Shareable View URL: ${escapeHtml(model.provenance.shareUrl)}</p>` +
      "</footer>" +
      "</div>"
    );
  }

  function buildStandaloneFactSheetHtml(model) {
    const innerHtml = buildFactSheetInnerHtml(model, { includeTitleId: false });
    const inlineCss =
      "*{box-sizing:border-box}" +
      "html,body{margin:0;padding:0;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;line-height:1.5;-webkit-font-smoothing:antialiased}" +
      "main{max-width:780px;margin:0 auto;padding:32px 36px 40px}" +
      ".fs-doc{display:flex;flex-direction:column;gap:20px}" +
      ".fs-doc-header{border-bottom:2px solid #0f172a;padding-bottom:14px}" +
      ".fs-doc-eyebrow{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.09em;color:#1d4ed8}" +
      ".fs-doc-title{margin:4px 0 0;font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.25;color:#0f172a}" +
      ".fs-doc-subtitle{margin:6px 0 0;font-size:12.5px;font-weight:500;color:#475569}" +
      ".fs-kpi-band{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px}" +
      ".fs-kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}" +
      ".fs-kpi-item{padding-left:14px;border-left:1px solid #e2e8f0}" +
      ".fs-kpi-item:first-child{padding-left:0;border-left:none}" +
      ".fs-kpi-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b}" +
      ".fs-kpi-value{margin-top:3px;font-size:19px;font-weight:700;color:#0f172a;font-variant-numeric:tabular-nums}" +
      ".fs-kpi-sub{margin-top:2px;font-size:11.5px;color:#475569;font-variant-numeric:tabular-nums}" +
      ".fs-delta-higher{color:#b91c1c;font-weight:600}" +
      ".fs-delta-lower{color:#047857;font-weight:600}" +
      ".fs-delta-neutral{color:#475569}" +
      ".fs-scope-caption{margin:10px 0 0;padding-top:8px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b}" +
      ".fs-section{display:flex;flex-direction:column;gap:10px}" +
      ".fs-section-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}" +
      ".fs-section-title{margin:0;font-size:13.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#0f172a}" +
      ".fs-section-meta{font-size:11.5px;color:#64748b}" +
      ".fs-table-wrap{border:1px solid #e2e8f0;border-radius:8px;overflow:hidden}" +
      ".fs-table{width:100%;border-collapse:collapse;font-size:12px;text-align:left;color:#1e293b}" +
      ".fs-table thead tr{background:#f1f5f9;border-bottom:1px solid #e2e8f0}" +
      ".fs-table th{padding:9px 11px;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#475569}" +
      ".fs-table td{padding:9px 11px;border-top:1px solid #e2e8f0}" +
      ".fs-table tbody tr:first-child td{border-top:none}" +
      ".fs-num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}" +
      ".fs-facility-name{font-weight:600;color:#0f172a}" +
      ".fs-occ-high{color:#b91c1c;font-weight:700}" +
      ".fs-prea-strong{font-weight:700;color:#0f172a}" +
      ".fs-badge{display:inline-block;padding:2px 6px;border-radius:4px;font-size:10.5px;font-weight:600}" +
      ".fs-badge-high{background:#fee2e2;color:#991b1b}" +
      ".fs-badge-standard{background:#dbeafe;color:#1e40af}" +
      ".fs-badge-unmatched{background:#f1f5f9;color:#475569}" +
      ".fs-badge-flagged{background:#fef3c7;color:#92400e}" +
      ".fs-callout{padding:12px 14px;border-radius:8px;border:1px solid #fcd34d;background:#fffbeb;color:#78350f;font-size:12px}" +
      ".fs-callout-title{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#92400e;margin-bottom:4px}" +
      ".fs-callout p{margin:4px 0 0}" +
      ".fs-regression-box{padding:13px 15px;border-radius:8px;border:1px solid #e2e8f0;background:#f8fafc}" +
      ".fs-regression-note{margin:4px 0 10px;font-size:11.5px;color:#475569}" +
      ".fs-coeff-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}" +
      ".fs-coeff-card{padding:8px 10px;border-radius:6px;border:1px solid #e2e8f0;background:#ffffff}" +
      ".fs-coeff-factor{font-size:11px;font-weight:600;color:#334155}" +
      ".fs-coeff-val{margin-top:2px;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}" +
      ".fs-coeff-protective{color:#047857}" +
      ".fs-coeff-neutral{color:#475569}" +
      ".fs-coeff-risk{color:#b91c1c}" +
      ".fs-coeff-meta{font-size:10.5px;color:#64748b}" +
      ".fs-footer{padding-top:14px;border-top:1px solid #cbd5e1;font-size:11.5px;color:#475569;display:flex;flex-direction:column;gap:6px}" +
      ".fs-footer-title{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#1e293b}" +
      ".fs-footer p{margin:0}" +
      ".fs-footer strong{color:#0f172a}" +
      ".fs-footer a{color:#1d4ed8;text-decoration:underline;word-break:break-all}" +
      ".fs-footer-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:10.5px;color:#475569;word-break:break-all}" +
      "@page{size:letter;margin:0.5in}" +
      "@media print{main{max-width:none;padding:0}.fs-kpi-band,.fs-callout,.fs-regression-box,.fs-footer,.fs-table tr{break-inside:avoid;page-break-inside:avoid}.fs-table thead{display:table-header-group}}";

    return (
      "<!DOCTYPE html>\n" +
      '<html lang="en">\n' +
      "<head>\n" +
      '  <meta charset="utf-8" />\n' +
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
      `  <title>${escapeHtml(model.title)} — US Incarceration Map</title>\n` +
      `  <style>${inlineCss}</style>\n` +
      "</head>\n" +
      "<body>\n" +
      `  <main>${innerHtml}</main>\n` +
      "</body>\n" +
      "</html>\n"
    );
  }

  function buildFactSheetCitation(model) {
    const prov = model.provenance;
    const sourceLabels =
      prov.sources.length > 0
        ? prov.sources
            .map((s) => `${s.short_name || s.name} (${s.vintage || ""})`)
            .join(" and ")
        : "BJS CSFCF (2019, published 2021) and PREA Audits (2019-2020)";
    return (
      `US Incarceration Map. "${model.title}." ` +
      `Dataset v${prov.datasetVersion} (verified ${prov.lastVerified}; SHA-256: ${prov.datasetSha256}). ` +
      `Sources: ${sourceLabels}. ` +
      `Retrieved from ${prov.shareUrl}`
    );
  }

  function syncFactSheetScopeButtons() {
    const stateBtn = document.getElementById("fact-sheet-scope-state");
    const facBtn = document.getElementById("fact-sheet-scope-facility");
    const compareBtn = document.getElementById("fact-sheet-scope-compare");
    const filteredBtn = document.getElementById("fact-sheet-scope-filtered");

    const candidateState = getFactSheetCandidateState();
    const candidateFacility = getFactSheetCandidateFacility();
    const compareCount = state.compareIds.length;
    const activeScope = state.factSheet.scope;

    if (stateBtn) {
      stateBtn.disabled = !candidateState;
      stateBtn.textContent = candidateState
        ? `State: ${getStateAbbr(candidateState)}`
        : "Active State";
      stateBtn.title = candidateState
        ? `Fact sheet for ${formatTitleCase(candidateState)}`
        : "Select a state filter or state row to enable";
      const active = activeScope === "state";
      stateBtn.classList.toggle("is-active", active);
      stateBtn.setAttribute("aria-selected", String(active));
    }

    if (facBtn) {
      facBtn.disabled = !candidateFacility;
      facBtn.title = candidateFacility
        ? `Fact sheet for ${formatTitleCase(candidateFacility.name)}`
        : "Select a facility on the map or table to enable";
      const active = activeScope === "facility";
      facBtn.classList.toggle("is-active", active);
      facBtn.setAttribute("aria-selected", String(active));
    }

    if (compareBtn) {
      compareBtn.disabled = compareCount === 0;
      compareBtn.textContent = `Compared (${compareCount})`;
      compareBtn.title =
        compareCount > 0
          ? `Fact sheet for ${compareCount} compared ${compareCount === 1 ? "facility" : "facilities"}`
          : "Add facilities to Compare tray to enable";
      const active = activeScope === "compare";
      compareBtn.classList.toggle("is-active", active);
      compareBtn.setAttribute("aria-selected", String(active));
    }

    if (filteredBtn) {
      const active = activeScope === "filtered";
      filteredBtn.classList.toggle("is-active", active);
      filteredBtn.setAttribute("aria-selected", String(active));
    }
  }

  function renderFactSheet() {
    const paperEl = document.getElementById("fact-sheet-paper");
    const printRootEl = document.getElementById("fact-sheet-print-root");
    const model = buildFactSheetModel(state.factSheet.scope, {
      stateName: state.factSheet.stateName,
      facilityId: state.factSheet.facilityId,
    });
    state.factSheet.scope = model.scope;
    state.factSheet.currentModel = model;

    if (paperEl) {
      paperEl.innerHTML = buildFactSheetInnerHtml(model, { includeTitleId: true });
    }
    if (printRootEl) {
      printRootEl.innerHTML = buildFactSheetInnerHtml(model, { includeTitleId: false });
    }
    syncFactSheetScopeButtons();
    return model;
  }

  function openFactSheet(options) {
    const opts = options || {};
    const modalEl = document.getElementById("fact-sheet-modal");
    const appShellEl = document.getElementById("app-shell");
    if (!modalEl) return null;

    if (opts.triggerEl) {
      state.factSheet.triggerEl = opts.triggerEl;
    } else if (!state.factSheet.isOpen) {
      state.factSheet.triggerEl = document.activeElement;
    }

    if (opts.stateName) {
      state.factSheet.stateName = opts.stateName;
    } else if (state.filters.state && state.filters.state !== "all") {
      state.factSheet.stateName = state.filters.state;
    }

    if (opts.facilityId) {
      state.factSheet.facilityId = opts.facilityId;
      const fac = state.facilityById.get(opts.facilityId);
      if (fac && fac.state) {
        state.factSheet.stateName = fac.state;
      }
    } else if (state.activeFacilityId) {
      state.factSheet.facilityId = state.activeFacilityId;
    }

    let initialScope = opts.scope;
    if (!initialScope) {
      if (state.filters.state && state.filters.state !== "all") {
        initialScope = "state";
      } else {
        initialScope = "filtered";
      }
    }
    state.factSheet.scope = initialScope;
    state.factSheet.isOpen = true;

    const model = renderFactSheet();

    modalEl.hidden = false;
    if (appShellEl) {
      appShellEl.setAttribute("aria-hidden", "true");
      if ("inert" in appShellEl) {
        appShellEl.inert = true;
      }
    }

    const scrollBody = modalEl.querySelector(".fact-sheet-scroll-body");
    if (scrollBody) {
      scrollBody.scrollTop = 0;
    }

    const focusTarget =
      modalEl.querySelector(".fact-sheet-scope-btn.is-active:not(:disabled)") ||
      document.getElementById("fact-sheet-print-btn") ||
      document.getElementById("fact-sheet-close-btn");
    if (focusTarget) {
      window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
    }

    announce(`Opened policy fact sheet preview: ${model.title}`);
    return model;
  }

  function closeFactSheet(options) {
    const opts = options || {};
    const modalEl = document.getElementById("fact-sheet-modal");
    const appShellEl = document.getElementById("app-shell");
    if (!state.factSheet.isOpen) return;

    state.factSheet.isOpen = false;
    if (modalEl) {
      modalEl.hidden = true;
    }
    if (appShellEl) {
      appShellEl.removeAttribute("aria-hidden");
      if ("inert" in appShellEl) {
        appShellEl.inert = false;
      }
    }

    const triggerEl = state.factSheet.triggerEl;
    state.factSheet.triggerEl = null;
    if (opts.restoreFocus !== false) {
      window.requestAnimationFrame(() => {
        if (triggerEl && isElementVisible(triggerEl)) {
          triggerEl.focus({ preventScroll: true });
        } else {
          const fallbackBtn = document.getElementById("toolbar-fact-sheet-btn");
          if (fallbackBtn && isElementVisible(fallbackBtn)) {
            fallbackBtn.focus({ preventScroll: true });
          }
        }
      });
    }
    announce("Closed policy fact sheet preview.");
  }

  function downloadFactSheetHtml() {
    const model = state.factSheet.currentModel || renderFactSheet();
    const htmlContent = buildStandaloneFactSheetHtml(model);
    const filename = `us-incarceration-fact-sheet-${model.slug}.html`;
    const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(`Downloaded standalone HTML fact sheet: ${filename}`);
  }

  function copyFactSheetCitation(btnEl) {
    const model = state.factSheet.currentModel || renderFactSheet();
    const citation = buildFactSheetCitation(model);
    const labelEl = btnEl ? btnEl.querySelector("span") : null;
    return copyTextToClipboard(citation).then(() => {
      if (btnEl) {
        flashCopiedFeedback(
          btnEl,
          labelEl,
          "Copy Citation",
          `Copied citation for ${model.title} (Dataset v${model.provenance.datasetVersion}).`
        );
      } else {
        announce(`Copied citation for ${model.title} (Dataset v${model.provenance.datasetVersion}).`);
      }
      return citation;
    });
  }

  function printFactSheet() {
    renderFactSheet();
    window.print();
  }

  function setDrawerCollapsed(collapsed, options) {
    const opts = options || {};
    const panel = document.getElementById("narrative-panel");
    const toggleBtn = document.getElementById("drawer-toggle");
    const mobileOpenBtn = document.getElementById("mobile-drawer-open");
    const backdrop = document.getElementById("drawer-backdrop");
    if (!panel || !toggleBtn) return;

    const wasCollapsed = panel.classList.contains("is-collapsed");
    panel.classList.toggle("is-collapsed", collapsed);
    const expandedStr = String(!collapsed);
    toggleBtn.setAttribute("aria-expanded", expandedStr);
    if (mobileOpenBtn) {
      mobileOpenBtn.setAttribute("aria-expanded", expandedStr);
    }

    const isMobile = window.innerWidth <= MOBILE_BREAKPOINT;
    if (backdrop) {
      backdrop.classList.toggle("is-visible", isMobile && !collapsed);
    }

    if (state.overlayFocusManager) {
      if (!collapsed && isMobile) {
        state.overlayFocusManager.openMobileDrawerModal(opts.openerEl || mobileOpenBtn);
      } else if (collapsed) {
        const shouldRestore =
          opts.restoreFocus !== undefined
            ? Boolean(opts.restoreFocus)
            : !wasCollapsed && isMobile;
        state.overlayFocusManager.exitMobileDrawerModal(shouldRestore);
      }
    }

    if (state.map) {
      window.setTimeout(() => state.map.invalidateSize(), 240);
    }
  }

  function wireControls() {
    if (!state.overlayFocusManager) {
      state.overlayFocusManager = createOverlayFocusManager();
    }
    const panel = document.getElementById("narrative-panel");
    const toggleBtn = document.getElementById("drawer-toggle");
    const mobileOpenBtn = document.getElementById("mobile-drawer-open");
    const backdrop = document.getElementById("drawer-backdrop");

    // Start collapsed on narrow mobile viewports so the map is immediately usable
    setDrawerCollapsed(window.innerWidth <= MOBILE_BREAKPOINT, { restoreFocus: false });

    if (toggleBtn && panel) {
      toggleBtn.addEventListener("click", () => {
        const currentlyCollapsed = panel.classList.contains("is-collapsed");
        setDrawerCollapsed(!currentlyCollapsed, {
          openerEl: toggleBtn,
          restoreFocus: !currentlyCollapsed,
        });
      });
    }

    if (mobileOpenBtn) {
      mobileOpenBtn.addEventListener("click", () =>
        setDrawerCollapsed(false, { openerEl: mobileOpenBtn })
      );
    }

    if (backdrop) {
      backdrop.addEventListener("click", () => setDrawerCollapsed(true, { restoreFocus: true }));
    }

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (backdrop && panel) {
        const isMobile = window.innerWidth <= MOBILE_BREAKPOINT;
        const isCollapsed = panel.classList.contains("is-collapsed");
        backdrop.classList.toggle("is-visible", isMobile && !isCollapsed);
      }
      if (state.overlayFocusManager) {
        state.overlayFocusManager.syncViewportMode();
      }
      if (state.map) {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => state.map.invalidateSize(), 150);
      }
    });

    // Navigation link highlighting, aria-current="location", & opening methodology details
    const navLinks = document.querySelectorAll(".drawer-nav .nav-link");
    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        navLinks.forEach((l) => {
          l.classList.remove("is-active");
          l.removeAttribute("aria-current");
        });
        link.classList.add("is-active");
        link.setAttribute("aria-current", "location");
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

    // Guard Leaflet map clicks and scroll wheel under the floating filter bar and map legend
    const filterBarEl = document.getElementById("facility-filter-bar");
    const filterGroupEl = document.getElementById("filter-controls-group");
    const mapLegendEl = document.getElementById("map-legend");
    if (typeof L !== "undefined" && L.DomEvent) {
      if (filterBarEl) {
        L.DomEvent.disableClickPropagation(filterBarEl);
        L.DomEvent.disableScrollPropagation(filterBarEl);
      }
      if (mapLegendEl) {
        L.DomEvent.disableClickPropagation(mapLegendEl);
        L.DomEvent.disableScrollPropagation(mapLegendEl);
      }
    }

    const colorBySelect = document.getElementById("color-by-select");
    if (colorBySelect) {
      colorBySelect.addEventListener("change", (e) => {
        setColorBy(e.target.value, { syncUrl: true, announceChange: true });
      });
    }

    const regOutcomeSelect = document.getElementById("regression-outcome-select");
    if (regOutcomeSelect) {
      regOutcomeSelect.addEventListener("change", (e) => {
        const next = VALID_REG_OUTCOMES.has(e.target.value) ? e.target.value : "linear";
        state.regression.outcome = next;
        flushSearchFilter();
        announce(
          `Recalculated live regression using ${next === "log" ? "log-transformed PREA rate" : "linear PREA rate per 100 inmates"}.`
        );
      });
    }

    const regSeSelect = document.getElementById("regression-se-select");
    if (regSeSelect) {
      regSeSelect.addEventListener("change", (e) => {
        const next = VALID_REG_SE.has(e.target.value) ? e.target.value : "hc3";
        state.regression.seType = next;
        flushSearchFilter();
        announce(
          `Recalculated live regression standard errors using ${next === "hc3" ? "HC3 robust" : "classical OLS"} estimator.`
        );
      });
    }

    // Unified collapse/expand toggle for the floating filter bar (desktop and mobile)
    const toggleFiltersBtn = document.getElementById("toggle-filters-btn");
    if (toggleFiltersBtn && filterBarEl) {
      toggleFiltersBtn.addEventListener("click", () => {
        const isCollapsed = filterBarEl.classList.toggle("is-collapsed");
        if (filterGroupEl) {
          filterGroupEl.classList.toggle("is-open", !isCollapsed);
        }
        toggleFiltersBtn.setAttribute("aria-expanded", String(!isCollapsed));
      });
    }

    // Search and filter inputs
    const searchInput = document.getElementById("search-input");
    const autocompleteList = document.getElementById("facility-autocomplete");
    const verificationSelect = document.getElementById("filter-verification");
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

    // Skip links focus routing
    const skipToDirectory = document.getElementById("skip-to-directory");
    if (skipToDirectory) {
      skipToDirectory.addEventListener("click", (e) => {
        e.preventDefault();
        if (searchInput) {
          searchInput.focus();
        }
      });
    }

    const skipToDrawer = document.getElementById("skip-to-drawer");
    if (skipToDrawer) {
      skipToDrawer.addEventListener("click", (e) => {
        e.preventDefault();
        const drawerToggleBtn = document.getElementById("facility-drawer-toggle-btn");
        if (drawerToggleBtn) {
          drawerToggleBtn.focus();
        }
      });
    }

    const skipToMapControls = document.getElementById("skip-to-map-controls");
    if (skipToMapControls) {
      skipToMapControls.addEventListener("click", (e) => {
        e.preventDefault();
        const firstPanBtn = document.querySelector("#map-pan-toolbar button");
        if (firstPanBtn) firstPanBtn.focus();
      });
    }

    const skipToLayerControls = document.getElementById("skip-to-layer-controls");
    if (skipToLayerControls) {
      skipToLayerControls.addEventListener("click", (e) => {
        e.preventDefault();
        const layerInput = document.querySelector(".leaflet-control-layers input");
        const layerToggle = document.querySelector(".leaflet-control-layers-toggle");
        if (layerInput && layerInput.offsetParent !== null) {
          layerInput.focus();
        } else if (layerToggle) {
          layerToggle.focus();
        }
      });
    }

    function resetAllFilters() {
      state.filters = {
        query: "",
        verification: "all",
        state: "all",
        tier: "all",
        jurisdiction: "all",
        psych: "all",
        minOccupancy: 0,
        programs: "all",
        minPrea: 0,
      };
      if (searchInput) searchInput.value = "";
      if (verificationSelect) verificationSelect.value = "all";
      if (stateSelect) stateSelect.value = "all";
      if (tierSelect) tierSelect.value = "all";
      if (jurSelect) jurSelect.value = "all";
      if (psychSelect) psychSelect.value = "all";
      if (occupancySelect) occupancySelect.value = "0";
      if (programsSelect) programsSelect.value = "all";
      if (preaSelect) preaSelect.value = "0";
      state.colorBy = DEFAULT_COLOR_BY;
      if (colorBySelect) colorBySelect.value = DEFAULT_COLOR_BY;
      state.regression.outcome = "linear";
      state.regression.seType = "hc3";
      if (regOutcomeSelect) regOutcomeSelect.value = "linear";
      if (regSeSelect) regSeSelect.value = "hc3";
      applyMarkerStyles();
      closeAutocomplete();
      clearFacilitySelection({ closePopup: true, syncUrl: false });
      flushSearchFilter();
    }

    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.filters.query = e.target.value;
        applyFilters();
        renderAutocomplete(e.target.value);
        if (e.target.value === "") {
          flushSearchFilter({ includeAutocomplete: true });
        } else {
          scheduleSearchFilter({ includeAutocomplete: true });
        }
      });

      searchInput.addEventListener("focus", (e) => {
        if (e.target.value.trim()) {
          renderAutocomplete(e.target.value);
        }
      });

      searchInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (searchDebounceTimer !== null || !state.autocompleteResults.length) {
            flushSearchFilter({ includeAutocomplete: true });
            return;
          }
          const idx = state.autocompleteActiveIndex >= 0 ? state.autocompleteActiveIndex : 0;
          const chosen = state.autocompleteResults[idx];
          if (chosen) {
            selectAutocompleteFacility(chosen);
          }
          return;
        }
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
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeAutocomplete();
        }
      });
    }

    if (autocompleteList) {
      autocompleteList.addEventListener("click", (e) => {
        const item = e.target.closest(".autocomplete-item");
        if (!item) return;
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

    if (verificationSelect) {
      verificationSelect.addEventListener("change", (e) => {
        state.filters.verification = e.target.value;
        flushSearchFilter();
        syncUrlState();
      });
    }

    if (stateSelect) {
      stateSelect.addEventListener("change", (e) => {
        state.filters.state = e.target.value;
        flushSearchFilter();
      });
    }

    if (tierSelect) {
      tierSelect.addEventListener("change", (e) => {
        state.filters.tier = e.target.value;
        flushSearchFilter();
      });
    }

    if (jurSelect) {
      jurSelect.addEventListener("change", (e) => {
        state.filters.jurisdiction = e.target.value;
        flushSearchFilter();
      });
    }

    if (psychSelect) {
      psychSelect.addEventListener("change", (e) => {
        state.filters.psych = e.target.value;
        flushSearchFilter();
      });
    }

    if (occupancySelect) {
      occupancySelect.addEventListener("change", (e) => {
        state.filters.minOccupancy = Number(e.target.value) || 0;
        flushSearchFilter();
      });
    }

    if (programsSelect) {
      programsSelect.addEventListener("change", (e) => {
        state.filters.programs = e.target.value;
        flushSearchFilter();
      });
    }

    if (preaSelect) {
      preaSelect.addEventListener("change", (e) => {
        state.filters.minPrea = Number(e.target.value) || 0;
        flushSearchFilter();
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

    // Bottom facility drawer controls
    const facilityDrawerToggleBtn = document.getElementById("facility-drawer-toggle-btn");
    const toolbarCopyLinkBtn = document.getElementById("toolbar-copy-link-btn");
    const compareCopyLinkBtn = document.getElementById("compare-copy-link-btn");
    const compareClearBtn = document.getElementById("compare-clear-btn");
    const drawerExportCsvBtn = document.getElementById("drawer-export-csv-btn");
    const exportCsvMenu = document.getElementById("export-csv-menu");
    const exportAllCsvBtn = document.getElementById("export-all-csv-btn");
    const exportComparedCsvBtn = document.getElementById("export-compared-csv-btn");
    const exportStateSummaryCsvBtn = document.getElementById("export-state-summary-csv-btn");
    const viewFacilitiesBtn = document.getElementById("view-facilities-btn");
    const viewStatesBtn = document.getElementById("view-states-btn");
    const tbodyEl = document.getElementById("facility-tbody");
    const stateTbodyEl = document.getElementById("state-tbody");
    const tableWrapEl = document.querySelector(".drawer-table-wrap");
    const compareCardsGridEl = document.getElementById("compare-cards-grid");

    if (tableWrapEl) {
      let tableScrollRaf = 0;
      tableWrapEl.addEventListener(
        "scroll",
        () => {
          if (!state.drawerOpen || tableScrollRaf) return;
          tableScrollRaf = window.requestAnimationFrame(() => {
            tableScrollRaf = 0;
            renderTableWindow(false);
          });
        },
        { passive: true }
      );
    }

    if (facilityDrawerToggleBtn) {
      facilityDrawerToggleBtn.addEventListener("click", () => {
        setFacilityDrawerOpen(!state.drawerOpen, true);
      });
    }

    if (viewFacilitiesBtn) {
      viewFacilitiesBtn.addEventListener("click", () => {
        if (!state.drawerOpen) setFacilityDrawerOpen(true, false);
        setDrawerView("facilities", true);
        announce(`Showing facilities table (${formatNumber(state.filtered.length)} facilities)`);
      });
    }

    if (viewStatesBtn) {
      viewStatesBtn.addEventListener("click", () => {
        if (!state.drawerOpen) setFacilityDrawerOpen(true, false);
        setDrawerView("states", true);
        announce(`Showing state rollup table (${formatNumber(state.stateRollups.length)} states)`);
      });
    }

    document.querySelectorAll("#facility-table thead th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.getAttribute("data-sort");
        if (!VALID_SORT_KEYS.has(key)) return;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortKey = key;
          state.sortDir = NUMERIC_SORT_KEYS.has(key) ? "desc" : "asc";
        }
        if (state.drawerOpen && state.drawerView === "facilities") {
          renderTable({ resetScroll: true });
        } else {
          updateTableMetadata();
          state.tableDirty = true;
        }
        syncUrlState();
        const label = (th.querySelector(".sort-btn") || th).textContent.replace(/[\u25b2\u25bc\u2195]/g, "").trim();
        announce(`Sorted facilities by ${label}, ${state.sortDir === "asc" ? "ascending" : "descending"}.`);
      });
    });

    function handleStateSort(th) {
      const key = th.getAttribute("data-state-sort");
      if (!VALID_STATE_SORT_KEYS.has(key)) return;
      if (state.stateSortKey === key) {
        state.stateSortDir = state.stateSortDir === "asc" ? "desc" : "asc";
      } else {
        state.stateSortKey = key;
        state.stateSortDir = NUMERIC_STATE_SORT_KEYS.has(key) ? "desc" : "asc";
      }
      renderStateTable();
      announce(
        `Sorted states by ${th.textContent.replace(/[▲▼↕]/g, "").trim()} ${state.stateSortDir === "asc" ? "ascending" : "descending"}`
      );
    }

    document.querySelectorAll("#state-table thead th.sortable").forEach((th) => {
      th.addEventListener("click", () => handleStateSort(th));
      th.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleStateSort(th);
        }
      });
    });

    if (stateTbodyEl) {
      stateTbodyEl.addEventListener("click", (e) => {
        const factSheetBtn = e.target.closest("[data-state-fact-sheet]");
        if (factSheetBtn) {
          e.stopPropagation();
          const targetState = factSheetBtn.getAttribute("data-state-fact-sheet");
          openFactSheet({
            scope: "state",
            stateName: targetState,
            triggerEl: factSheetBtn,
          });
          return;
        }
        const drillBtn = e.target.closest("[data-state-drill]");
        if (drillBtn) {
          e.stopPropagation();
          drillDownState(drillBtn.getAttribute("data-state-drill"));
          return;
        }
        const row = e.target.closest("tr[data-state]");
        if (row) {
          drillDownState(row.getAttribute("data-state"));
        }
      });

      stateTbodyEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const row = e.target.closest("tr[data-state]");
          if (row && !e.target.closest("button")) {
            e.preventDefault();
            drillDownState(row.getAttribute("data-state"));
          }
        }
      });
    }

    if (tbodyEl) {
      tbodyEl.addEventListener("click", (e) => {
        const copyBtn = e.target.closest(".row-copy-btn");
        if (copyBtn) {
          e.stopPropagation();
          const fid = copyBtn.getAttribute("data-id");
          const facility = state.facilityById.get(fid);
          const shareUrl = buildShareUrl(fid);
          const msg = facility
            ? `Copied shareable link for ${formatTitleCase(facility.name)}.`
            : "Copied shareable facility link.";
          copyTextToClipboard(shareUrl).then(() => {
            flashCopiedFeedback(copyBtn, null, LINK_ICON_SVG, msg);
          });
          return;
        }
        if (e.target.closest(".col-check")) {
          return;
        }
        const nameBtn = e.target.closest(".facility-name-btn");
        if (nameBtn) {
          const fid = nameBtn.getAttribute("data-id");
          if (state.overlayFocusManager) {
            state.overlayFocusManager.preparePopupFocus({
              element: nameBtn,
              facilityId: fid,
              controlSelector: ".facility-name-btn",
              fallbackId: "facility-drawer-toggle-btn",
            });
          } else {
            state.lastTriggerEl = nameBtn;
            state.shouldFocusPopup = true;
          }
          selectFacility(fid, {
            panMap: true,
            openPopup: true,
            scrollRow: false,
            syncUrl: true,
          });
          return;
        }
        const row = e.target.closest("tr[data-id]");
        if (row) {
          const fid = row.getAttribute("data-id");
          const rowBtn = row.querySelector(".facility-name-btn");
          if (state.overlayFocusManager) {
            state.overlayFocusManager.preparePopupFocus({
              element: rowBtn,
              facilityId: fid,
              controlSelector: ".facility-name-btn",
              fallbackId: "facility-drawer-toggle-btn",
            });
          }
          selectFacility(fid, {
            panMap: true,
            openPopup: true,
            scrollRow: false,
            syncUrl: true,
          });
        }
      });

      tbodyEl.addEventListener("change", (e) => {
        if (e.target.classList.contains("compare-checkbox")) {
          const fid = e.target.getAttribute("data-id");
          toggleCompare(fid, e.target.checked);
        }
      });
    }

    if (compareCardsGridEl) {
      compareCardsGridEl.addEventListener("click", (e) => {
        const removeBtn = e.target.closest(".compare-remove-btn");
        if (removeBtn) {
          toggleCompare(removeBtn.getAttribute("data-remove-id"), false);
          return;
        }
        const nameEl = e.target.closest("[data-focus-id]");
        if (nameEl) {
          const fid = nameEl.getAttribute("data-focus-id");
          if (state.overlayFocusManager) {
            state.overlayFocusManager.preparePopupFocus({
              element: nameEl,
              facilityId: fid,
              controlSelector: ".facility-name-btn",
              fallbackId: "facility-drawer-toggle-btn",
            });
          } else {
            state.lastTriggerEl = nameEl;
            state.shouldFocusPopup = true;
          }
          selectFacility(fid, {
            panMap: true,
            openPopup: true,
            scrollRow: true,
            syncUrl: true,
          });
        }
      });
    }

    if (compareClearBtn) {
      compareClearBtn.addEventListener("click", () => {
        state.compareIds = [];
        renderCompareTray();
        syncCompareCheckboxes();
        syncUrlState();
        announce("Cleared all facilities from comparison.");
      });
    }

    const toolbarFactSheetBtn = document.getElementById("toolbar-fact-sheet-btn");
    const compareFactSheetBtn = document.getElementById("compare-fact-sheet-btn");
    const factSheetModalEl = document.getElementById("fact-sheet-modal");
    const factSheetPrintBtn = document.getElementById("fact-sheet-print-btn");
    const factSheetDownloadBtn = document.getElementById("fact-sheet-download-btn");
    const factSheetCopyCitationBtn = document.getElementById("fact-sheet-copy-citation-btn");
    const factSheetCloseBtn = document.getElementById("fact-sheet-close-btn");
    const mapContainerEl = document.getElementById("map-container");

    if (toolbarFactSheetBtn) {
      toolbarFactSheetBtn.addEventListener("click", () => {
        openFactSheet({ triggerEl: toolbarFactSheetBtn });
      });
    }

    if (compareFactSheetBtn) {
      compareFactSheetBtn.addEventListener("click", () => {
        if (state.compareIds.length === 0) return;
        openFactSheet({
          scope: "compare",
          triggerEl: compareFactSheetBtn,
        });
      });
    }

    if (mapContainerEl) {
      mapContainerEl.addEventListener("click", (e) => {
        const popupFsBtn = e.target.closest("[data-fact-sheet-facility]");
        if (!popupFsBtn) return;
        e.stopPropagation();
        const fid = popupFsBtn.getAttribute("data-fact-sheet-facility");
        if (fid) {
          openFactSheet({
            scope: "facility",
            facilityId: fid,
            triggerEl: popupFsBtn,
          });
        }
      });
    }

    if (factSheetModalEl) {
      factSheetModalEl.addEventListener("click", (e) => {
        if (e.target === factSheetModalEl) {
          closeFactSheet({ restoreFocus: true });
          return;
        }
        const scopeBtn = e.target.closest("[data-fact-sheet-scope]");
        if (scopeBtn && !scopeBtn.disabled) {
          const nextScope = scopeBtn.getAttribute("data-fact-sheet-scope");
          if (nextScope && nextScope !== state.factSheet.scope) {
            state.factSheet.scope = nextScope;
            const model = renderFactSheet();
            announce(`Switched fact sheet scope to ${model.title}`);
          }
        }
      });
    }

    if (factSheetPrintBtn) {
      factSheetPrintBtn.addEventListener("click", printFactSheet);
    }

    if (factSheetDownloadBtn) {
      factSheetDownloadBtn.addEventListener("click", downloadFactSheetHtml);
    }

    if (factSheetCopyCitationBtn) {
      factSheetCopyCitationBtn.addEventListener("click", () => {
        copyFactSheetCitation(factSheetCopyCitationBtn);
      });
    }

    if (factSheetCloseBtn) {
      factSheetCloseBtn.addEventListener("click", () => {
        closeFactSheet({ restoreFocus: true });
      });
    }

    window.addEventListener("beforeprint", () => {
      if (!state.factSheet.currentModel) {
        renderFactSheet();
      }
    });

    if (toolbarCopyLinkBtn) {
      toolbarCopyLinkBtn.addEventListener("click", () => {
        const shareUrl = buildShareUrl();
        const label = toolbarCopyLinkBtn.querySelector("span");
        copyTextToClipboard(shareUrl).then(() => {
          flashCopiedFeedback(
            toolbarCopyLinkBtn,
            label,
            "Copy Link",
            "Shareable view link copied to clipboard."
          );
        });
      });
    }

    if (compareCopyLinkBtn) {
      compareCopyLinkBtn.addEventListener("click", () => {
        const shareUrl = buildShareUrl();
        const label = compareCopyLinkBtn.querySelector("span");
        copyTextToClipboard(shareUrl).then(() => {
          flashCopiedFeedback(
            compareCopyLinkBtn,
            label,
            "Copy Link",
            "Comparison link copied to clipboard."
          );
        });
      });
    }

    if (drawerExportCsvBtn && exportCsvMenu) {
      state.exportMenuController = createMenuController({
        triggerEl: drawerExportCsvBtn,
        menuEl: exportCsvMenu,
        itemSelector: ".export-menu-item",
      });
    }

    if (exportAllCsvBtn) {
      exportAllCsvBtn.addEventListener("click", () => {
        closeExportMenu({ restoreFocus: true });
        exportFilteredCsv();
      });
    }

    if (exportComparedCsvBtn) {
      exportComparedCsvBtn.addEventListener("click", () => {
        if (state.compareIds.length === 0) return;
        closeExportMenu({ restoreFocus: true });
        const comparedRows = state.compareIds
          .map((id) => state.facilityById.get(id))
          .filter(Boolean);
        downloadCsv(
          comparedRows,
          `us-incarceration-facilities-compared-${comparedRows.length}.csv`
        );
      });
    }

    if (exportStateSummaryCsvBtn) {
      exportStateSummaryCsvBtn.addEventListener("click", () => {
        if (state.stateRollups.length === 0) return;
        closeExportMenu({ restoreFocus: true });
        exportStateSummaryCsv();
      });
    }

    window.addEventListener("resize", () => {
      if (state.map) {
        state.map.invalidateSize({ animate: false });
      }
      if (state.drawerOpen && state.sortedFiltered.length > 0) {
        syncTableHeaderScrollPadding();
        if (state.tableVirtualController) {
          state.tableVirtualController.invalidateHeights();
        }
        renderTableWindow(true);
      }
    });
  }

  function syncFilterControlsFromState() {
    const searchInput = document.getElementById("search-input");
    const stateSelect = document.getElementById("filter-state");
    const tierSelect = document.getElementById("filter-tier");
    const jurSelect = document.getElementById("filter-jurisdiction");
    const psychSelect = document.getElementById("filter-psych");
    const occupancySelect = document.getElementById("filter-occupancy");
    const programsSelect = document.getElementById("filter-programs");
    const preaSelect = document.getElementById("filter-prea");

    if (searchInput) searchInput.value = state.filters.query;
    if (stateSelect) stateSelect.value = state.filters.state;
    if (tierSelect) tierSelect.value = state.filters.tier;
    if (jurSelect) jurSelect.value = state.filters.jurisdiction;
    if (psychSelect) psychSelect.value = state.filters.psych;
    if (occupancySelect) occupancySelect.value = String(state.filters.minOccupancy);
    if (programsSelect) programsSelect.value = String(state.filters.programs);
    if (preaSelect) preaSelect.value = String(state.filters.minPrea);
  }

  function parseUrlState() {
    const params = new URLSearchParams(window.location.search);

    const rawQuery = params.get("q");
    if (rawQuery !== null) {
      const trimmedQuery = rawQuery.trim();
      if (trimmedQuery) {
        state.filters.query = trimmedQuery;
      }
    }

    const rawState = params.get("state");
    if (rawState !== null) {
      const normalizedState = rawState.trim().toUpperCase();
      if (state.validStates.has(normalizedState)) {
        state.filters.state = normalizedState;
      }
    }

    const rawTier = params.get("tier");
    if (rawTier !== null) {
      const normalizedTier = rawTier.trim().toLowerCase();
      if (VALID_TIERS.has(normalizedTier)) {
        state.filters.tier = normalizedTier;
      }
    }

    const rawJurisdiction = params.get("jurisdiction");
    if (rawJurisdiction !== null) {
      const normalizedJurisdiction = rawJurisdiction.trim().toUpperCase();
      if (VALID_JURISDICTIONS.has(normalizedJurisdiction)) {
        state.filters.jurisdiction = normalizedJurisdiction;
      }
    }

    const rawPsych = params.get("psych");
    if (rawPsych !== null) {
      const normalizedPsych = rawPsych.trim().toLowerCase();
      if (VALID_PSYCH.has(normalizedPsych)) {
        state.filters.psych = normalizedPsych;
      }
    }

    const parsedMinOccupancy = parseFiniteNumber(params.get("minOccupancy"));
    if (parsedMinOccupancy !== null && VALID_MIN_OCCUPANCY.has(parsedMinOccupancy)) {
      state.filters.minOccupancy = parsedMinOccupancy;
    }

    const rawPrograms = params.get("programs");
    if (rawPrograms !== null) {
      const normalizedPrograms = rawPrograms.trim();
      if (VALID_PROGRAMS.has(normalizedPrograms)) {
        state.filters.programs = normalizedPrograms;
      }
    }

    const parsedMinPrea = parseFiniteNumber(params.get("minPrea"));
    if (parsedMinPrea !== null && VALID_MIN_PREA.has(parsedMinPrea)) {
      state.filters.minPrea = parsedMinPrea;
    }

    const rawColorBy = params.get("colorBy");
    if (rawColorBy !== null) {
      const normalizedColorBy = rawColorBy.trim().toLowerCase();
      state.colorBy = VALID_COLOR_BY.has(normalizedColorBy)
        ? normalizedColorBy
        : DEFAULT_COLOR_BY;
    } else {
      state.colorBy = DEFAULT_COLOR_BY;
    }
    const colorBySelect = document.getElementById("color-by-select");
    if (colorBySelect) {
      colorBySelect.value = state.colorBy;
    }

    const rawRegOutcome = params.get("regOutcome");
    state.regression.outcome =
      rawRegOutcome && VALID_REG_OUTCOMES.has(rawRegOutcome.trim().toLowerCase())
        ? rawRegOutcome.trim().toLowerCase()
        : "linear";
    const regOutcomeSelect = document.getElementById("regression-outcome-select");
    if (regOutcomeSelect) {
      regOutcomeSelect.value = state.regression.outcome;
    }

    const rawRegSe = params.get("regSe");
    state.regression.seType =
      rawRegSe && VALID_REG_SE.has(rawRegSe.trim().toLowerCase())
        ? rawRegSe.trim().toLowerCase()
        : "hc3";
    const regSeSelect = document.getElementById("regression-se-select");
    if (regSeSelect) {
      regSeSelect.value = state.regression.seType;
    }

    applyMarkerStyles();

    const verificationParam = params.get("verification");
    const normalizedVerification =
      verificationParam === "flagged" ? "unmatched" : verificationParam;
    const hasExplicitVerification =
      normalizedVerification === "verified" ||
      normalizedVerification === "all" ||
      normalizedVerification === "unmatched";
    if (hasExplicitVerification) {
      state.filters.verification = normalizedVerification;
    }

    syncFilterControlsFromState();
    const rawSort = params.get("sort");
    const mappedSort = rawSort ? LEGACY_SORT_KEY_MAP[rawSort] || rawSort : null;
    if (mappedSort && VALID_SORT_KEYS.has(mappedSort)) {
      state.sortKey = mappedSort;
    }

    const dirParam = params.get("dir");
    if (dirParam === "asc" || dirParam === "desc") {
      state.sortDir = dirParam;
    }

    const compareParam = params.get("compare");
    if (compareParam) {
      const seen = new Set();
      compareParam.split(",").forEach((rawId) => {
        const id = rawId.trim();
        if (
          id &&
          !seen.has(id) &&
          state.facilityById.has(id) &&
          state.compareIds.length < MAX_COMPARE
        ) {
          seen.add(id);
          state.compareIds.push(id);
        }
      });
    }

    const drawerParam = params.get("drawer");
    if (drawerParam === "closed") {
      state.drawerOpen = false;
    } else if (drawerParam === "open" || state.compareIds.length > 0) {
      state.drawerOpen = true;
    } else if (window.innerWidth <= MOBILE_BREAKPOINT) {
      state.drawerOpen = false;
    }

    const viewParam = params.get("view");
    const restoredView = viewParam === "states" ? "states" : "facilities";

    const facilityParam = params.get("facility");
    if (!hasExplicitVerification && state.filters.verification === "verified") {
      const targetFac = facilityParam ? state.facilityById.get(facilityParam) : null;
      const hasUnavailableCompare = state.compareIds.some((id) => {
        const fac = state.facilityById.get(id);
        return isUnmatchedFacility(fac) || isFlaggedDuplicate(fac);
      });
      if (
        isUnmatchedFacility(targetFac) ||
        isFlaggedDuplicate(targetFac) ||
        hasUnavailableCompare
      ) {
        state.filters.verification = "all";
      }
    }

    const verificationSelect = document.getElementById("filter-verification");
    if (verificationSelect && verificationSelect.value !== state.filters.verification) {
      verificationSelect.value = state.filters.verification;
    }

    setFacilityDrawerOpen(state.drawerOpen, false, true);
    renderCompareTray();
    setDrawerView(restoredView, false, true);

    const hasValidFacility = Boolean(facilityParam && state.facilityById.has(facilityParam));

    if (!hasValidFacility && state.map) {
      const lat = parseFiniteNumber(params.get("lat"));
      const lng = parseFiniteNumber(params.get("lng"));
      const zoom = parseFiniteNumber(params.get("zoom"));
      if (
        lat !== null &&
        lng !== null &&
        zoom !== null &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180 &&
        zoom >= MIN_MAP_ZOOM &&
        zoom <= MAX_MAP_ZOOM
      ) {
        state.map.setView([lat, lng], zoom, { animate: false });
      }
    }

    return facilityParam;
  }

  async function bootstrap() {
    try {
      const dataPromise = Promise.all([
        fetch(FACILITIES_URL),
        fetch(MANIFEST_URL),
      ]);
      // Prevent unhandled rejection if synchronous setup throws before awaiting dataPromise.
      dataPromise.catch(() => {});

      initMap();
      wireControls();

      const [facilitiesRes, manifestRes] = await dataPromise;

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

      state.facilities = enrichFacilities(facilities);
      state.nationalBaseline = computeAggregateMetrics(state.facilities);
      state.manifest = manifest;

      renderManifest(manifest);
      populateStateFilter(state.facilities);
      populatePreaFilter(state.facilities);
      buildFacilityIndex(state.facilities);
      const facilityParam = parseUrlState();
      applyFilters({ syncUrl: false });
      state.isRestoringUrl = false;

      if (facilityParam && state.facilityById.has(facilityParam)) {
        window.setTimeout(() => {
          if (state.map) state.map.invalidateSize({ animate: false });
          selectFacility(facilityParam, {
            panMap: true,
            openPopup: true,
            scrollRow: true,
            syncUrl: false,
          });
        }, 80);
      }

      window.__US_INCARCERATION_APP__ = {
        facilities: state.facilities,
        map: state.map,
        getState: () =>
          Object.assign({}, state, {
            compareIds: state.compareIds.slice(),
            stateRollups: state.stateRollups.slice(),
          }),
        getMetrics: () => ({
          renderTableCount: state.renderTableCount,
          tableWindow: Object.assign({}, state.tableWindow),
        }),
        generateCsv,
        generateStateSummaryCsv,
        computeAggregateMetrics,
        computeStateRollups,
        getSortedStateRollups,
        populatePreaFilter,
        openFactSheet,
        closeFactSheet,
        buildFactSheetModel,
        buildStandaloneFactSheetHtml,
        buildFactSheetCitation,
        setColorBy,
        applyBasemapMarkerPalette,
        buildTooltipHtml,
        fitLiveOls,
        getFacilityIndex: () => state.facilityIndex,
      };
    } catch (err) {
      console.error("Failed to initialize US Incarceration Map:", err);
      showError("Unable to load facility dataset. Ensure this page is served over HTTP.");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
