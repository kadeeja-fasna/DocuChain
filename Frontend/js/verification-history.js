/* ============================================================
   DocuChain — Verification history page
   ------------------------------------------------------------
   Handles the audit trail: summary stats, search, result and date
   filters, pagination, expandable audit details and CSV export.
   Data comes from DocuChainAPI.getVerificationHistory and
   DocuChainAPI.getVerificationStats (js/api.js).
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};
  const api = window.DocuChainAPI;

  if (!api) return;

  const redirectToLogin = () => {
    window.location.replace(config.loginUrl || "login.html");
  };

  /* ----------------------------------------------------------
     Account details
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");

  api
    .getCurrentUser()
    .then((user) => {
      if (!user) return;
      if (userNameEl && user.name) userNameEl.textContent = user.name;
    })
    .catch((error) => {
      if (api.isAuthError(error)) redirectToLogin();
    });

  const signOutEl = document.getElementById("dashSignOut");
  if (signOutEl) {
    signOutEl.addEventListener("click", async (event) => {
      event.preventDefault();
      try {
        await api.logout();
      } finally {
        window.location.replace(
          config.logoutUrl || config.loginUrl || "login.html"
        );
      }
    });
  }

  /* ----------------------------------------------------------
     Page references
     ---------------------------------------------------------- */
  const rowsEl = document.getElementById("vhBody");
  const rowTemplate = document.getElementById("vhRowTemplate");
  const detailsTemplate = document.getElementById("vhDetailsTemplate");
  const countEl = document.getElementById("vhCount");
  const pagerEl = document.getElementById("vhPager");
  const pageLabelEl = document.getElementById("vhPageLabel");
  const prevBtn = document.getElementById("vhPrev");
  const nextBtn = document.getElementById("vhNext");
  const searchInput = document.getElementById("vhSearch");
  const rangeSelect = document.getElementById("vhRange");
  const clearBtn = document.getElementById("vhClear");
  const refreshBtn = document.getElementById("vhRefresh");
  const exportBtn = document.getElementById("vhExport");
  const toastEl = document.getElementById("vhToast");
  const chips = Array.from(
    document.querySelectorAll(".vh-filters .dash-chip")
  );

  if (!rowsEl || !rowTemplate || !detailsTemplate) return;

  const pageSize = Math.max(1, Number(config.pageSize) || 8);
  const STATUS_FILTERS = ["all", "verified", "pending", "rejected", "not_found"];
  const RANGE_FILTERS = ["all", "7", "30", "90"];
  const STATUS_LABELS = {
    verified: "Verified",
    pending: "Pending",
    rejected: "Rejected",
    not_found: "No match",
  };
  const CATEGORY_LABELS = {
    identity: "Identity",
    education: "Education",
    property: "Property",
    medical: "Medical",
    financial: "Financial",
    legal: "Legal",
    employment: "Employment",
    other: "Other",
  };

  const state = { search: "", status: "all", range: "all", page: 1 };
  let historyRequestId = 0;
  let searchTimer = null;
  let toastTimer = null;
  let totalCount = 0;
  let isLoading = false;
  let isExporting = false;

  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

  const categoryLabel = (value) => CATEGORY_LABELS[value] || capitalize(value);

  const statusLabel = (value) =>
    STATUS_LABELS[value] || capitalize(String(value || "").replace(/_/g, " "));

  const formatDate = (date) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);

  const formatTime = (date) =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);

  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const rangeBounds = () => {
    if (state.range === "all") return { from: null, to: null };
    const days = Number(state.range);
    if (!Number.isFinite(days) || days < 1) return { from: null, to: null };

    const now = new Date();
    const from = new Date(now);
    from.setDate(from.getDate() - (days - 1));
    from.setHours(0, 0, 0, 0);

    const to = new Date(now);
    to.setHours(23, 59, 59, 999);

    return { from: from.toISOString(), to: to.toISOString() };
  };

  /* ----------------------------------------------------------
     Filters, URL state and toolbar
     ---------------------------------------------------------- */
  const setActiveChips = () => {
    chips.forEach((chip) => {
      const isActive = (chip.dataset.filter || "all") === state.status;
      chip.classList.toggle("is-active", isActive);
      chip.setAttribute("aria-pressed", String(isActive));
    });
  };

  const updateClearButton = () => {
    if (!clearBtn) return;
    clearBtn.hidden = !(
      state.search ||
      state.status !== "all" ||
      state.range !== "all"
    );
  };

  const updateUrl = () => {
    if (!window.history || !window.history.replaceState) return;
    try {
      const url = new URL(window.location.href);
      if (state.search) url.searchParams.set("search", state.search);
      else url.searchParams.delete("search");
      url.searchParams.delete("q");

      if (state.status !== "all") url.searchParams.set("status", state.status);
      else url.searchParams.delete("status");

      if (state.range !== "all") url.searchParams.set("range", state.range);
      else url.searchParams.delete("range");

      if (state.page > 1) url.searchParams.set("page", String(state.page));
      else url.searchParams.delete("page");

      window.history.replaceState(null, "", url.toString());
    } catch (error) {
      /* Sandboxed previews and file:// can reject history updates. The
         page still works; only the shareable URL is skipped. */
    }
  };

  const readInitialQuery = () => {
    const params = new URLSearchParams(window.location.search);
    const statusParam = String(params.get("status") || "all").toLowerCase();
    const rangeParam = String(params.get("range") || "all").toLowerCase();
    const pageParam = Number(params.get("page"));

    state.search = String(params.get("q") || params.get("search") || "").trim();
    state.status =
      STATUS_FILTERS.indexOf(statusParam) !== -1 ? statusParam : "all";
    state.range =
      RANGE_FILTERS.indexOf(rangeParam) !== -1 ? rangeParam : "all";
    state.page =
      Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

    if (searchInput) searchInput.value = state.search;
    if (rangeSelect) rangeSelect.value = state.range;
    setActiveChips();
    updateClearButton();
    updateUrl();
  };

  readInitialQuery();

  const setRefreshing = (busy) => {
    if (!refreshBtn) return;
    refreshBtn.disabled = busy;
    refreshBtn.classList.toggle("is-busy", busy);
  };

  const updateExportState = () => {
    if (!exportBtn) return;
    exportBtn.disabled = isExporting || isLoading || totalCount <= 0;
    exportBtn.classList.toggle("is-busy", isExporting);
    exportBtn.setAttribute("aria-busy", String(isExporting));
  };

  const showToast = (message, isError) => {
    if (!toastEl) return;
    window.clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.classList.toggle("is-error", Boolean(isError));
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 4200);
  };

  /* ----------------------------------------------------------
     Table states
     ---------------------------------------------------------- */
  const stateRow = (message, options) => {
    const opts = options || {};
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 4;
    td.className = "dash-state" + (opts.error ? " is-error" : "");

    const inner = document.createElement("div");
    inner.className = "vh-state-inner";

    const text = document.createElement("span");
    text.textContent = message;
    inner.appendChild(text);

    if (opts.action) {
      let actionEl;
      if (opts.action.href) {
        actionEl = document.createElement("a");
        actionEl.href = opts.action.href;
        actionEl.className = "vh-state-action";
      } else {
        actionEl = document.createElement("button");
        actionEl.type = "button";
        actionEl.className = opts.action.danger
          ? "dash-retry"
          : "vh-state-action";
        if (opts.action.onClick) {
          actionEl.addEventListener("click", opts.action.onClick);
        }
      }
      actionEl.textContent = opts.action.label;
      inner.appendChild(actionEl);
    }

    td.appendChild(inner);
    tr.appendChild(td);
    return tr;
  };

  const renderLoading = () => {
    isLoading = true;
    updateExportState();
    rowsEl.replaceChildren(stateRow("Loading verification history\u2026"));
    if (countEl) countEl.textContent = "Loading checks\u2026";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderError = () => {
    totalCount = 0;
    rowsEl.replaceChildren(
      stateRow("Couldn\u2019t load your verification history.", {
        error: true,
        action: {
          label: "Try again",
          danger: true,
          onClick: () => {
            loadStats();
            loadHistory();
          },
        },
      })
    );
    if (countEl) countEl.textContent = "Unable to load checks";
    if (pagerEl) pagerEl.hidden = true;
  };

  /* ----------------------------------------------------------
     Rows and expandable audit details
     ---------------------------------------------------------- */
  const setDetail = (details, field, value, fallback) => {
    const el = details.querySelector('[data-field="' + field + '"]');
    if (el) el.textContent = value || fallback;
  };

  const renderCheck = (item, index) => {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    const details = detailsTemplate.content.firstElementChild.cloneNode(true);

    const baseId =
      item.id != null && item.id !== "" ? String(item.id) : String(index);
    const safeId = baseId.replace(/[^a-zA-Z0-9_-]/g, "-");
    const detailsId = "vh-audit-" + safeId + "-" + index;

    row.dataset.status = item.status;

    const nameEl = row.querySelector('[data-field="name"]');
    const metaEl = row.querySelector('[data-field="meta"]');
    const badgeEl = row.querySelector('[data-field="badge"]');
    const dateEl = row.querySelector('[data-field="date"]');
    const clockEl = row.querySelector('[data-field="clock"]');
    const expandBtn = row.querySelector(".vh-expand");
    const expandLabel = expandBtn
      ? expandBtn.querySelector(".visually-hidden")
      : null;
    const expandText = expandBtn
      ? expandBtn.querySelector(".vh-expand-text")
      : null;

    const name = item.name || "Untitled document";
    if (nameEl) {
      nameEl.textContent = name;
      nameEl.title = name;
    }

    if (metaEl) {
      metaEl.textContent =
        (item.reference || "No reference") +
        " \u00b7 " +
        (categoryLabel(item.category) || "Uncategorised");
    }

    if (badgeEl) {
      badgeEl.classList.add("is-" + item.status);
      badgeEl.textContent = statusLabel(item.status);
    }

    const checked = parseDate(item.checkedAt);
    if (dateEl) {
      dateEl.textContent = checked ? formatDate(checked) : "Not recorded";
      if (checked) dateEl.setAttribute("datetime", checked.toISOString());
    }
    if (clockEl) {
      clockEl.textContent = checked ? formatTime(checked) : "";
    }

    /* Audit details */
    details.id = detailsId;
    setDetail(details, "detailStatus", statusLabel(item.status), "Not recorded");
    setDetail(details, "detailReference", item.reference, "No reference");
    setDetail(
      details,
      "detailCategory",
      categoryLabel(item.category),
      "Uncategorised"
    );
    setDetail(details, "detailOwner", item.owner, "Not recorded");
    setDetail(details, "detailIssuer", item.issuer, "Not recorded");
    setDetail(details, "detailBlock", item.blockNumber, "Not recorded");
    setDetail(details, "detailNetwork", item.network, "Not recorded");
    setDetail(details, "detailFingerprint", item.fingerprint, "Not available");

    const messageEl = details.querySelector('[data-field="detailMessage"]');
    if (messageEl) {
      if (item.message) messageEl.textContent = item.message;
      else messageEl.hidden = true;
    }

    if (expandBtn && expandLabel) {
      expandBtn.setAttribute("aria-controls", detailsId);
      expandLabel.textContent = "Show audit details for " + name;

      expandBtn.addEventListener("click", () => {
        const willOpen = details.hidden;
        details.hidden = !willOpen;
        expandBtn.setAttribute("aria-expanded", String(willOpen));
        row.classList.toggle("is-open", willOpen);
        if (expandText) expandText.textContent = willOpen ? "Hide" : "View";
        expandLabel.textContent =
          (willOpen ? "Hide" : "Show") + " audit details for " + name;
      });
    }

    return [row, details];
  };

  const renderHistory = (result) => {
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const currentPage = Number(result.page) || state.page;
    const currentSize = Number(result.pageSize) || pageSize;
    const totalPages = Math.max(1, Math.ceil(total / currentSize));
    const hasFilters =
      Boolean(state.search) || state.status !== "all" || state.range !== "all";

    totalCount = total;

    if (!items.length) {
      rowsEl.replaceChildren(
        stateRow(
          hasFilters
            ? "No checks match your search or filters."
            : "No verification checks yet.",
          hasFilters
            ? { action: { label: "Clear filters", onClick: clearFilters } }
            : {
                action: {
                  label: "Verify a document",
                  href: "verify.html",
                },
              }
        )
      );
    } else {
      const fragment = document.createDocumentFragment();
      items.forEach((item, index) => {
        const [row, details] = renderCheck(item, index);
        fragment.appendChild(row);
        fragment.appendChild(details);
      });
      rowsEl.replaceChildren(fragment);
    }

    if (countEl) {
      if (!total) {
        countEl.textContent = hasFilters ? "No matching checks" : "No checks";
      } else {
        const first = (currentPage - 1) * currentSize + 1;
        const last = Math.min(first + items.length - 1, total);
        countEl.textContent =
          total <= currentSize
            ? "Showing all " + total + " checks"
            : "Showing " +
              first +
              "\u2013" +
              last +
              " of " +
              total +
              " checks";
      }
    }

    if (pagerEl && pageLabelEl && prevBtn && nextBtn) {
      pagerEl.hidden = total <= currentSize;
      pageLabelEl.textContent = "Page " + currentPage + " of " + totalPages;
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= totalPages;
    }
  };

  /* ----------------------------------------------------------
     Data loading
     ---------------------------------------------------------- */
  async function loadHistory() {
    const requestId = ++historyRequestId;
    const bounds = rangeBounds();

    setRefreshing(true);
    renderLoading();

    try {
      const result = await api.getVerificationHistory({
        search: state.search,
        status: state.status,
        from: bounds.from,
        to: bounds.to,
        page: state.page,
        pageSize,
      });
      if (requestId !== historyRequestId) return;

      const currentSize = Number(result.pageSize) || pageSize;
      const totalPages = Math.max(
        1,
        Math.ceil((Number(result.total) || 0) / currentSize)
      );
      if (state.page > totalPages) {
        state.page = totalPages;
        updateUrl();
        loadHistory();
        return;
      }

      renderHistory(result);
    } catch (error) {
      if (requestId !== historyRequestId) return;
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderError();
    } finally {
      if (requestId === historyRequestId) {
        isLoading = false;
        setRefreshing(false);
        updateExportState();
      }
    }
  }

  const statEls = {
    total: document.getElementById("vhStatTotal"),
    verified: document.getElementById("vhStatVerified"),
    pending: document.getElementById("vhStatPending"),
    rejected: document.getElementById("vhStatRejected"),
    notFound: document.getElementById("vhStatNotFound"),
  };

  function setStatsLoading() {
    Object.keys(statEls).forEach((key) => {
      if (statEls[key]) statEls[key].textContent = "\u2014";
    });
  }

  async function loadStats() {
    setStatsLoading();
    try {
      const stats = await api.getVerificationStats();
      if (!stats) return;
      Object.keys(statEls).forEach((key) => {
        if (!statEls[key]) return;
        const value = Number(stats[key]);
        statEls[key].textContent = Number.isFinite(value) ? String(value) : "0";
      });
    } catch (error) {
      if (api.isAuthError(error)) redirectToLogin();
      /* Keep the dashes; the table still works on its own. */
    }
  }

  /* ----------------------------------------------------------
     CSV export
     ---------------------------------------------------------- */
  async function collectExportItems() {
    const bounds = rangeBounds();
    const base = {
      search: state.search,
      status: state.status,
      from: bounds.from,
      to: bounds.to,
      pageSize: 200,
    };

    let items = [];
    let page = 1;
    let total = Infinity;

    while (items.length < total && page <= 100) {
      const result = await api.getVerificationHistory(
        Object.assign({}, base, { page })
      );
      const batch = result.items || [];
      items = items.concat(batch);
      total = Number(result.total) || items.length;
      if (!batch.length) break;
      page += 1;
    }

    return items;
  }

  const csvCell = (value) => {
    const text = String(value == null ? "" : value).replace(/\r?\n/g, " ");
    if (/[",]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  };

  const exportHistory = () => {
    const columns = [
      ["Checked at", (item) => item.checkedAt || ""],
      ["Document", (item) => item.name],
      ["Reference", (item) => item.reference],
      ["Category", (item) => categoryLabel(item.category)],
      ["Result", (item) => statusLabel(item.status)],
      ["Owner", (item) => item.owner],
      ["Issuer", (item) => item.issuer],
      ["Fingerprint (SHA-256)", (item) => item.fingerprint],
      ["Block", (item) => item.blockNumber],
      ["Network", (item) => item.network],
      ["Message", (item) => item.message],
    ];

    return collectExportItems().then((items) => {
      if (!items.length) {
        showToast("There are no checks to export.", false);
        return;
      }

      const lines = [columns.map((column) => csvCell(column[0])).join(",")];
      items.forEach((item) => {
        lines.push(
          columns
            .map((column) => csvCell(column[1](item)))
            .join(",")
        );
      });

      const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "docuchain-verification-history-" +
        new Date().toISOString().slice(0, 10) +
        ".csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      showToast(
        "Exported " +
          items.length +
          (items.length === 1 ? " check." : " checks."),
        false
      );
    });
  };

  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      if (isExporting || totalCount <= 0) return;
      isExporting = true;
      updateExportState();

      exportHistory()
        .catch((error) => {
          if (api.isAuthError(error)) {
            redirectToLogin();
            return;
          }
          showToast("Couldn\u2019t export the history. Try again.", true);
        })
        .finally(() => {
          isExporting = false;
          updateExportState();
        });
    });
  }

  /* ----------------------------------------------------------
     Toolbar actions
     ---------------------------------------------------------- */
  function clearFilters() {
    state.search = "";
    state.status = "all";
    state.range = "all";
    state.page = 1;
    if (searchInput) searchInput.value = "";
    if (rangeSelect) rangeSelect.value = "all";
    setActiveChips();
    updateClearButton();
    updateUrl();
    loadHistory();
    if (searchInput) searchInput.focus();
  }

  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.status = chip.dataset.filter || "all";
      state.page = 1;
      setActiveChips();
      updateClearButton();
      updateUrl();
      loadHistory();
    });
  });

  if (searchInput) {
    const commitSearch = () => {
      state.search = searchInput.value.trim();
      state.page = 1;
      updateClearButton();
      updateUrl();
      loadHistory();
    };

    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(
        commitSearch,
        Math.max(180, Number(config.searchDebounce) || 0)
      );
    });

    searchInput.addEventListener("search", () => {
      window.clearTimeout(searchTimer);
      commitSearch();
    });
  }

  if (rangeSelect) {
    rangeSelect.addEventListener("change", () => {
      state.range =
        RANGE_FILTERS.indexOf(rangeSelect.value) !== -1
          ? rangeSelect.value
          : "all";
      state.page = 1;
      updateClearButton();
      updateUrl();
      loadHistory();
    });
  }

  if (clearBtn) clearBtn.addEventListener("click", clearFilters);

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (state.page <= 1) return;
      state.page -= 1;
      updateUrl();
      loadHistory();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      state.page += 1;
      updateUrl();
      loadHistory();
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      loadStats();
      loadHistory();
    });
  }

  /* ----------------------------------------------------------
     Start
     ---------------------------------------------------------- */
  loadStats();
  loadHistory();
});
