/* ============================================================
   DocuChain — My documents page
   ------------------------------------------------------------
   Handles the app shell (sidebar, account menu, sign-out) and the
   document library: search, status filters, pagination and the
   loading / error / empty states. Data comes from
   DocuChainAPI.getDocuments (js/api.js).
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};
  const api = window.DocuChainAPI;
  const body = document.body;

  if (!api) {
    console.error("DocuChain: js/api.js did not load.");
    return;
  }

  if (config.useMockData) {
    const demoBadge = document.getElementById("dashDemoBadge");
    if (demoBadge) demoBadge.hidden = false;
    console.warn(
      "DocuChain document library is running on demo data. " +
        "Set useMockData: false in js/config.js to use the real API."
    );
  }

  const redirectToLogin = () => {
    window.location.replace(config.loginUrl || "login.html");
  };

  /* ----------------------------------------------------------
     Mobile sidebar
     ---------------------------------------------------------- */
  const sidebar = document.getElementById("dashSidebar");
  const backdrop = document.getElementById("dashBackdrop");
  const menuBtn = document.getElementById("dashMenu");
  const closeBtn = document.getElementById("dashClose");

  const openSidebar = () => {
    sidebar.classList.add("is-open");
    backdrop.classList.add("is-visible");
    body.classList.add("dash-nav-open");
    menuBtn.setAttribute("aria-expanded", "true");
    if (closeBtn) closeBtn.focus();
  };

  const closeSidebar = (returnFocus) => {
    sidebar.classList.remove("is-open");
    backdrop.classList.remove("is-visible");
    body.classList.remove("dash-nav-open");
    menuBtn.setAttribute("aria-expanded", "false");
    if (returnFocus) menuBtn.focus();
  };

  if (sidebar && backdrop && menuBtn) {
    menuBtn.addEventListener("click", openSidebar);
    backdrop.addEventListener("click", () => closeSidebar(true));
    if (closeBtn) closeBtn.addEventListener("click", () => closeSidebar(true));

    sidebar.querySelectorAll(".dash-nav-link").forEach((link) => {
      link.addEventListener("click", () => {
        if (window.innerWidth <= 1024) closeSidebar(false);
      });
    });

    window.addEventListener("resize", () => {
      if (window.innerWidth > 1024 && sidebar.classList.contains("is-open")) {
        closeSidebar(false);
      }
    });
  }

  /* ----------------------------------------------------------
     Account menu
     ---------------------------------------------------------- */
  const userBtn = document.getElementById("dashUserBtn");
  const userMenu = document.getElementById("dashUserMenu");
  const userWrap = userBtn ? userBtn.closest(".dash-user") : null;

  const closeAccountMenu = () => {
    if (!userBtn || !userMenu) return;
    userMenu.hidden = true;
    userBtn.setAttribute("aria-expanded", "false");
  };

  if (userBtn && userMenu && userWrap) {
    userBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = userMenu.hidden;
      userMenu.hidden = !willOpen;
      userBtn.setAttribute("aria-expanded", String(willOpen));
    });

    document.addEventListener("click", (event) => {
      if (!userWrap.contains(event.target)) closeAccountMenu();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeAccountMenu();
    if (sidebar && sidebar.classList.contains("is-open")) closeSidebar(true);
  });

  /* ----------------------------------------------------------
     Auth guard + account details
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");
  const userWorkspaceEl = document.getElementById("dashUserWorkspace");
  const userAvatarEl = document.getElementById("dashUserAvatar");

  api
    .getCurrentUser()
    .then((user) => {
      if (!user) return;
      if (userNameEl && user.name) userNameEl.textContent = user.name;
      if (userWorkspaceEl && user.workspace) {
        userWorkspaceEl.textContent = user.workspace;
      }
      if (userAvatarEl && user.avatarUrl) {
        userAvatarEl.textContent = "";
        const image = document.createElement("img");
        image.src = user.avatarUrl;
        image.alt = "";
        image.decoding = "async";
        userAvatarEl.appendChild(image);
      }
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
     Library references
     ---------------------------------------------------------- */
  const rowsEl = document.getElementById("docsBody");
  const rowTemplate = document.getElementById("docRowTemplate");
  const countEl = document.getElementById("docsCount");
  const pagerEl = document.getElementById("docsPager");
  const pageLabelEl = document.getElementById("docsPageLabel");
  const prevBtn = document.getElementById("docsPrev");
  const nextBtn = document.getElementById("docsNext");
  const searchInput = document.getElementById("docsSearch");
  const clearBtn = document.getElementById("docsClear");
  const refreshBtn = document.getElementById("docsRefresh");
  const chips = Array.from(document.querySelectorAll(".docs-filters .dash-chip"));

  if (!rowsEl || !rowTemplate) return;

  const pageSize = Math.max(1, Number(config.pageSize) || 8);
  const STATUS_FILTERS = ["all", "verified", "pending", "rejected"];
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

  const state = { search: "", status: "all", page: 1 };
  let docsRequestId = 0;
  let searchTimer = null;

  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

  const formatDate = (value) => {
    if (!value) return "\u2014";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "\u2014";
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  };

  const categoryLabel = (value) =>
    CATEGORY_LABELS[value] || capitalize(value);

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
    clearBtn.hidden = !(state.search || state.status !== "all");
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
    const pageParam = Number(params.get("page"));

    state.search = String(params.get("q") || params.get("search") || "").trim();
    state.status =
      STATUS_FILTERS.indexOf(statusParam) !== -1 ? statusParam : "all";
    state.page =
      Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

    if (searchInput) searchInput.value = state.search;
    setActiveChips();
    updateClearButton();
    updateUrl();
  };

  readInitialQuery();

  const setRefreshing = (isBusy) => {
    if (!refreshBtn) return;
    refreshBtn.disabled = isBusy;
    refreshBtn.classList.toggle("is-busy", isBusy);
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
    inner.className = "docs-state-inner";

    const text = document.createElement("span");
    text.textContent = message;
    inner.appendChild(text);

    if (opts.action) {
      let actionEl;
      if (opts.action.href) {
        actionEl = document.createElement("a");
        actionEl.href = opts.action.href;
        actionEl.className = "docs-state-action";
      } else {
        actionEl = document.createElement("button");
        actionEl.type = "button";
        actionEl.className = opts.action.danger
          ? "dash-retry"
          : "docs-state-action";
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
    rowsEl.replaceChildren(stateRow("Loading your documents\u2026"));
    if (countEl) countEl.textContent = "Loading documents\u2026";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderError = () => {
    rowsEl.replaceChildren(
      stateRow("Couldn\u2019t load your documents.", {
        error: true,
        action: {
          label: "Try again",
          danger: true,
          onClick: () => {
            loadStats();
            loadDocuments();
          },
        },
      })
    );
    if (countEl) countEl.textContent = "Unable to load documents";
    if (pagerEl) pagerEl.hidden = true;
  };

  /* ----------------------------------------------------------
     Rows
     ---------------------------------------------------------- */
  const renderRow = (doc) => {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.status = doc.status;
    row.dataset.name = String(doc.name || "").toLowerCase();

    const nameEl = row.querySelector('[data-field="name"]');
    const metaEl = row.querySelector('[data-field="meta"]');
    const badgeEl = row.querySelector('[data-field="badge"]');
    const dateCell = row.querySelector('[data-field="date"]');
    const linkEl = row.querySelector('[data-field="link"]');

    if (nameEl) {
      nameEl.textContent = doc.name;
      nameEl.title = doc.name;
    }

    if (metaEl) {
      const parts = [
        doc.fileType,
        doc.sizeLabel,
        categoryLabel(doc.category),
      ].filter(Boolean);
      metaEl.textContent = parts.join(" \u00b7 ");
      if (doc.reference) metaEl.title = "Reference: " + doc.reference;
    }

    if (badgeEl) {
      badgeEl.classList.add("is-" + doc.status);
      badgeEl.textContent = capitalize(doc.status);
    }

    if (dateCell) {
      dateCell.textContent = formatDate(doc.uploadedAt);
      if (doc.uploadedAt) dateCell.setAttribute("datetime", doc.uploadedAt);
    }

    if (linkEl) {
      let href = doc.detailUrl || "document-details.html";
      if (
        href === "document-details.html" &&
        doc.id != null &&
        doc.id !== ""
      ) {
        href = "document-details.html?id=" + encodeURIComponent(doc.id);
      }
      linkEl.href = href;
      linkEl.setAttribute("aria-label", "Open " + doc.name);
    }

    return row;
  };

  const renderDocuments = (result) => {
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const currentPage = Number(result.page) || state.page;
    const currentSize = Number(result.pageSize) || pageSize;
    const totalPages = Math.max(1, Math.ceil(total / currentSize));
    const hasFilters = Boolean(state.search) || state.status !== "all";

    if (!items.length) {
      rowsEl.replaceChildren(
        stateRow(
          hasFilters
            ? "No documents match your search or filter."
            : "You haven\u2019t uploaded any documents yet.",
          hasFilters
            ? { action: { label: "Clear filters", onClick: clearFilters } }
            : { action: { label: "Upload your first document", href: "upload.html" } }
        )
      );
    } else {
      const fragment = document.createDocumentFragment();
      items.forEach((doc) => fragment.appendChild(renderRow(doc)));
      rowsEl.replaceChildren(fragment);
    }

    if (countEl) {
      if (!total) {
        countEl.textContent = hasFilters ? "No matching documents" : "No documents";
      } else {
        const first = (currentPage - 1) * currentSize + 1;
        const last = Math.min(first + items.length - 1, total);
        countEl.textContent =
          total <= currentSize
            ? "Showing all " + total + " documents"
            : "Showing " + first + "\u2013" + last + " of " + total + " documents";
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
  async function loadDocuments() {
    const requestId = ++docsRequestId;
    setRefreshing(true);
    renderLoading();

    try {
      const result = await api.getDocuments({
        search: state.search,
        status: state.status,
        page: state.page,
        pageSize,
      });
      if (requestId !== docsRequestId) return;

      const currentSize = Number(result.pageSize) || pageSize;
      const totalPages = Math.max(
        1,
        Math.ceil((Number(result.total) || 0) / currentSize)
      );
      if (state.page > totalPages) {
        state.page = totalPages;
        updateUrl();
        loadDocuments();
        return;
      }

      renderDocuments(result);
    } catch (error) {
      if (requestId !== docsRequestId) return;
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderError();
    } finally {
      if (requestId === docsRequestId) setRefreshing(false);
    }
  }

  const statEls = {
    total: document.getElementById("docsStatTotal"),
    verified: document.getElementById("docsStatVerified"),
    pending: document.getElementById("docsStatPending"),
    rejected: document.getElementById("docsStatRejected"),
  };

  function setStatsLoading() {
    Object.keys(statEls).forEach((key) => {
      if (statEls[key]) statEls[key].textContent = "\u2014";
    });
  }

  async function loadStats() {
    setStatsLoading();
    try {
      const stats = await api.getDocumentStats();
      if (!stats) return;
      Object.keys(statEls).forEach((key) => {
        if (!statEls[key]) return;
        const value = Number(stats[key]);
        statEls[key].textContent = Number.isFinite(value) ? String(value) : "0";
      });
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      /* Keep the dashes; the table still works on its own. */
    }
  }

  /* ----------------------------------------------------------
     Toolbar actions
     ---------------------------------------------------------- */
  function clearFilters() {
    state.search = "";
    state.status = "all";
    state.page = 1;
    if (searchInput) searchInput.value = "";
    setActiveChips();
    updateClearButton();
    updateUrl();
    loadDocuments();
    if (searchInput) searchInput.focus();
  }

  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.status = chip.dataset.filter || "all";
      state.page = 1;
      setActiveChips();
      updateClearButton();
      updateUrl();
      loadDocuments();
    });
  });

  if (searchInput) {
    const commitSearch = () => {
      state.search = searchInput.value.trim();
      state.page = 1;
      updateClearButton();
      updateUrl();
      loadDocuments();
    };

    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(
        commitSearch,
        Math.max(0, Number(config.searchDebounce) || 0)
      );
    });

    searchInput.addEventListener("search", () => {
      window.clearTimeout(searchTimer);
      commitSearch();
    });
  }

  if (clearBtn) clearBtn.addEventListener("click", clearFilters);

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (state.page <= 1) return;
      state.page -= 1;
      updateUrl();
      loadDocuments();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      state.page += 1;
      updateUrl();
      loadDocuments();
    });
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      loadStats();
      loadDocuments();
    });
  }

  /* ----------------------------------------------------------
     Start
     ---------------------------------------------------------- */
  loadStats();
  loadDocuments();
});
