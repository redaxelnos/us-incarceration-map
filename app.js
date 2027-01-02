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
  ]);

  const NUMERIC_SORT_KEYS = new Set([
    "population",
    "occupancy",
    "staff_ratio",
    "active_programs",
    "max_custody",
    "prea_incidents",
    "prea_rate",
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
    compareIds: [],
    drawerOpen: false,
    tableDirty: false,
    renderTableCount: 0,
    tableWindow: { start: -1, end: -1 },
    autocompleteResults: [],
    autocompleteActiveIndex: -1,
    validStates: new Set(),
    isRestoringUrl: true,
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
      rollups.push({
        state: bucket.state,
        stateAbbr: bucket.stateAbbr,
        facilityCount: metrics.facilityCount,
        verifiedCount: metrics.verifiedCount,
        unmatchedCount: metrics.unmatchedCount,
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

    const legendHighEl = document.getElementById("legend-high-label");
    if (legendHighEl) {
      legendHighEl.textContent = `High Stress (Dashed Ring, ${formatNumber(highCount)})`;
    }

    const legendStdEl = document.getElementById("legend-standard-label");
    if (legendStdEl) {
      legendStdEl.textContent = `Standard Facility (Solid Ring, ${formatNumber(standardCount)})`;
    }

    const legendUnmatchedEl = document.getElementById("legend-unmatched-label");
    if (legendUnmatchedEl) {
      legendUnmatchedEl.textContent = `Metrics Unavailable (${formatNumber(unmatchedCount)})`;
    }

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

    map.on("popupclose", () => {
      if (
        state.keyboardFocusFacilityId !== null &&
        (!state.filtered.length ||
          !state.filtered.some((f) => f.id === state.keyboardFocusFacilityId))
      ) {
        clearKeyboardMarkerFocus();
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

    return `
      <div class="tooltip-title">${escapeHtml(facility.name)}</div>
      <div class="tooltip-meta">
        ${escapeHtml(facility.state)} &middot; <span class="${tierClass}">${tierLabel}</span> &middot;
        Pop: ${formatNumber(facility.population)} &middot; PREA: ${formatNumber(facility.prea_incidents)} (${formatFixed2(facility.prea_rate)}/100)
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

  const MARKER_PALETTES = {
    dark: {
      high_stress: {
        color: "#ffc107",
        weight: 2,
        opacity: 0.95,
        dashArray: "4, 3",
        fillColor: "#ff5451",
        fillOpacity: 0.85,
        interactive: false,
      },
      high_stress_outer: {
        color: "#ffc107",
        weight: 1.5,
        opacity: 0.9,
        dashArray: "4, 3",
        fillOpacity: 0,
        interactive: false,
      },
      standard: {
        color: "#dae2fd",
        weight: 1.5,
        opacity: 0.95,
        dashArray: null,
        fillColor: "#4d8eff",
        fillOpacity: 0.85,
        interactive: false,
      },
      unmatched: {
        color: "#cbd5e1",
        weight: 1.5,
        opacity: 0.85,
        dashArray: "2, 3",
        fillColor: "#64748b",
        fillOpacity: 0.65,
        interactive: false,
      },
    },
    light: {
      high_stress: {
        color: "#7a3e00",
        weight: 2,
        opacity: 1,
        dashArray: "4, 3",
        fillColor: "#b71c1c",
        fillOpacity: 0.9,
        interactive: false,
      },
      high_stress_outer: {
        color: "#7a3e00",
        weight: 1.8,
        opacity: 1,
        dashArray: "4, 3",
        fillOpacity: 0,
        interactive: false,
      },
      standard: {
        color: "#0b1326",
        weight: 1.8,
        opacity: 1,
        dashArray: null,
        fillColor: "#0d47a1",
        fillOpacity: 0.9,
        interactive: false,
      },
      unmatched: {
        color: "#334155",
        weight: 1.5,
        opacity: 0.9,
        dashArray: "2, 3",
        fillColor: "#64748b",
        fillOpacity: 0.7,
        interactive: false,
      },
    },
  };

  function getMarkerPalette() {
    return MARKER_PALETTES[state.basemapTheme] || MARKER_PALETTES.dark;
  }

  function applyBasemapMarkerPalette(theme) {
    state.basemapTheme = theme === "light" ? "light" : "dark";
    const palette = getMarkerPalette();
    for (const entry of state.facilityIndex) {
      const unmatched = isUnmatchedFacility(entry.facility);
      const isHigh = !unmatched && entry.facility.risk_tier === "high_stress";
      const baseStyle = unmatched
        ? palette.unmatched
        : isHigh
        ? palette.high_stress
        : palette.standard;
      if (entry.visualMarker && typeof entry.visualMarker.setStyle === "function") {
        entry.visualMarker.setStyle(baseStyle);
      }
      if (entry.outerRing && typeof entry.outerRing.setStyle === "function") {
        entry.outerRing.setStyle(palette.high_stress_outer);
      }
    }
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

    const palette = getMarkerPalette();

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
      const baseStyle = unmatched
        ? palette.unmatched
        : isHigh
        ? palette.high_stress
        : palette.standard;

      // 1. Crisp non-interactive Canvas visual marker (dashed stroke for High Stress)
      const visualMarker = L.circleMarker([facility.latitude, facility.longitude], {
        ...baseStyle,
        radius: visualRadius,
      }).addTo(targetLayer);

      // 2. Non-color double dashed outer ring for High Stress facilities (WCAG 1.4.1)
      let outerRing = null;
      if (isHigh) {
        outerRing = L.circleMarker([facility.latitude, facility.longitude], {
          ...palette.high_stress_outer,
          radius: visualRadius + 3.5,
        }).addTo(targetLayer);
      }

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

  function selectFacility(id, options) {
    const opts = Object.assign(
      { panMap: true, openPopup: true, scrollRow: false, syncUrl: true },
      options
    );
    const f = state.facilityById.get(id);
    if (!f) return;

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
          const desiredMarkerY = Math.min(mapHeight - 44, Math.max(mapHeight * 0.72, topClearance + 290));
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
            ? `${formatNumber(s.facilityCount)} <span class="state-coverage-note">(${formatNumber(verifiedCount)} verified)</span>`
            : formatNumber(s.facilityCount);

        const popCell =
          hasVerified && s.totalPopulation !== null && s.totalPopulation !== undefined
            ? `<td class="num">${formatNumber(s.totalPopulation)}</td>`
            : '<td class="num delta-neutral">N/A</td>';
        const occCell =
          hasVerified && s.weightedOccupancy !== null && s.weightedOccupancy !== undefined
            ? `<td class="num">${formatFixed1(s.weightedOccupancy)}%</td>`
            : '<td class="num delta-neutral">N/A</td>';
        const highStressCell =
          hasVerified && s.highStressShare !== null && s.highStressShare !== undefined
            ? `<td class="num">${formatFixed1(s.highStressShare)}%</td>`
            : '<td class="num delta-neutral">N/A</td>';
        const preaCell =
          hasVerified && s.totalPrea !== null && s.totalPrea !== undefined
            ? `<td class="num">${formatNumber(s.totalPrea)}</td>`
            : '<td class="num delta-neutral">N/A</td>';
        const preaRateCell =
          hasVerified && s.preaRate !== null && s.preaRate !== undefined
            ? `<td class="num${rateClass}">${formatFixed2(s.preaRate)}</td>`
            : '<td class="num delta-neutral">N/A</td>';
        const deltaCell =
          hasVerified && s.rateDelta !== null && s.rateDelta !== undefined
            ? `<td class="num ${deltaClass}">${formatSignedFixed2(s.rateDelta)}</td>`
            : '<td class="num delta-neutral">N/A</td>';

        rowsHtml[i] =
          `<tr data-state="${escapeHtml(s.state)}" tabindex="0"${isSelectedState ? ' class="active-row"' : ""} title="Filter facilities to ${escapeHtml(displayName)}">` +
          `<td class="cell-facility">${escapeHtml(displayName)} <span class="state-abbr-pill">${escapeHtml(s.stateAbbr)}</span></td>` +
          `<td class="num"${coverageTitle}>${facilitiesCellHtml}</td>` +
          popCell +
          occCell +
          highStressCell +
          preaCell +
          preaRateCell +
          deltaCell +
          `<td class="col-action"><button type="button" class="state-drill-btn" data-state-drill="${escapeHtml(s.state)}" aria-label="Filter to ${escapeHtml(displayName)}">View</button></td>` +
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

  function applyFilters({ syncUrl = true } = {}) {
    const query = state.filters.query.trim().toLowerCase();
    const {
      verification,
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

      const unmatched = isUnmatchedFacility(f);
      if (verification === "verified" && (unmatched || isFlaggedDuplicate(f))) match = false;
      if (match && verification === "unmatched" && !unmatched) match = false;
      if (match && verification === "flagged" && !isFlaggedDuplicate(f)) match = false;

      if (match && query) {
        const matchName = entry.nameLower.includes(query);
        const matchState = entry.stateLower.includes(query);
        const matchJur = f.jurisdiction.toLowerCase().includes(query);
        const matchAbbr = f.stateAbbr.toLowerCase() === query;
        if (!matchName && !matchState && !matchJur && !matchAbbr) {
          match = false;
        }
      }
      if (match && selectedState !== "all" && f.state !== selectedState) match = false;
      if (match && tier !== "all") {
        if (tier === "unmatched") {
          if (!unmatched) match = false;
        } else if (unmatched || f.risk_tier !== tier) {
          match = false;
        }
      }
      if (match && jurisdiction !== "all" && f.jurisdiction !== jurisdiction) match = false;
      if (match && psych === "yes" && (unmatched || !f.psychiatric_unit)) match = false;
      if (match && psych === "no" && (unmatched || f.psychiatric_unit)) match = false;
      if (match && minOccupancy > 0 && (unmatched || Number(f.occupancy) < minOccupancy)) {
        match = false;
      }
      if (
        match &&
        programs !== "all" &&
        (unmatched || Number(f.active_programs) !== Number(programs))
      ) {
        match = false;
      }
      if (match && minPrea > 0 && (unmatched || f.prea_incidents < minPrea)) match = false;

      if (match) {
        filtered.push(f);
      }
    }

    state.filtered = filtered;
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

    renderMarkers(filtered);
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

    const hasActiveFilters =
      Boolean(query) ||
      verification !== "all" ||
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
    const dirSearchInput = document.getElementById("facility-search");
    if (searchInput) {
      searchInput.value = entry.facility.name;
    }
    if (dirSearchInput) {
      dirSearchInput.value = entry.facility.name;
    }
    state.filters.query = entry.facility.name;
    const selectedUnmatched = isUnmatchedFacility(entry.facility);
    const selectedFlagged = isFlaggedDuplicate(entry.facility);
    if (
      (state.filters.verification === "verified" && (selectedUnmatched || selectedFlagged)) ||
      (state.filters.verification === "unmatched" && !selectedUnmatched) ||
      (state.filters.verification === "flagged" && !selectedFlagged)
    ) {
      state.filters.verification = "all";
      const verificationSelect = document.getElementById("filter-verification");
      if (verificationSelect) verificationSelect.value = "all";
    }
    closeAutocomplete();
    flushSearchFilter();

    // Ensure the selected facility's marker & layer group are visible on the map
    if (!state.map.hasLayer(entry.layerGroup)) {
      entry.layerGroup.addTo(state.map);
    }
    if (!entry.layerGroup.hasLayer(entry.hitMarker)) {
      entry.layerGroup.addLayer(entry.visualMarker);
      if (entry.outerRing) {
        entry.layerGroup.addLayer(entry.outerRing);
      }
      entry.layerGroup.addLayer(entry.hitMarker);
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

    if (state.overlayFocusManager) {
      state.overlayFocusManager.preparePopupFocus({
        element: searchInput,
        fallbackId: "search-input",
      });
    } else {
      state.lastTriggerEl = searchInput;
      state.shouldFocusPopup = true;
    }

    const openSelectedPopup = () => {
      entry.marker.openPopup();
    };
    const currentCenter = state.map.getCenter();
    if (
      currentCenter &&
      currentCenter.distanceTo(offsetCenter) < 1 &&
      state.map.getZoom() === targetZoom
    ) {
      openSelectedPopup();
    } else {
      state.map.once("moveend", openSelectedPopup);
      state.map.flyTo(offsetCenter, targetZoom, { duration: 0.6 });
    }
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

      lines.push(
        [
          formatTitleCase(s.state),
          s.stateAbbr,
          s.facilityCount,
          verifiedCount,
          unmatchedCount,
          hasVerified && s.totalPopulation !== null && s.totalPopulation !== undefined
            ? s.totalPopulation
            : "N/A",
          hasVerified && s.weightedOccupancy !== null && s.weightedOccupancy !== undefined
            ? formatFixed1(s.weightedOccupancy)
            : "N/A",
          hasVerified && s.highStressCount !== null && s.highStressCount !== undefined
            ? s.highStressCount
            : "N/A",
          hasVerified && s.highStressShare !== null && s.highStressShare !== undefined
            ? formatFixed1(s.highStressShare)
            : "N/A",
          hasVerified && s.totalPrea !== null && s.totalPrea !== undefined ? s.totalPrea : "N/A",
          hasVerified && s.preaRate !== null && s.preaRate !== undefined
            ? formatFixed2(s.preaRate)
            : "N/A",
          hasVerified && s.rateDelta !== null && s.rateDelta !== undefined
            ? formatSignedFixed2(s.rateDelta)
            : "N/A",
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

    // Guard Leaflet map clicks and scroll wheel under the floating filter bar
    const filterBarEl = document.getElementById("facility-filter-bar");
    const filterGroupEl = document.getElementById("filter-controls-group");
    if (filterBarEl && typeof L !== "undefined" && L.DomEvent) {
      L.DomEvent.disableClickPropagation(filterBarEl);
      L.DomEvent.disableScrollPropagation(filterBarEl);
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
      closeAutocomplete();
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
