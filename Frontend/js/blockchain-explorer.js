/* ============================================================
   DocuChain — Blockchain explorer
   ------------------------------------------------------------
   Read-only view of the DocuChain ledger: network summary,
   latest blocks, recently anchored documents and a universal
   chain search. Data comes from the explorer helpers in
   js/api.js, which fall back to built-in sample data while
   config.useMockData is true.
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};
  const api = window.DocuChainAPI;

  if (!api) return;

  const redirectToLogin = () => {
    window.location.replace(config.loginUrl || "login.html");
  };

  const numberFormat = new Intl.NumberFormat("en-GB");
  const formatNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? numberFormat.format(number) : "0";
  };

  const parseDate = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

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

  const formatDateTime = (date) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);

  const timeAgo = (value) => {
    const date = parseDate(value);
    if (!date) return "\u2014";
    const seconds = Math.round((Date.now() - date.getTime()) / 1000);
    if (seconds < 5) return "Just now";
    if (seconds < 60) return seconds + " sec ago";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return minutes + " min ago";
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + " hour" + (hours === 1 ? "" : "s") + " ago";
    const days = Math.round(hours / 24);
    if (days < 7) return days + " day" + (days === 1 ? "" : "s") + " ago";
    return formatDate(date);
  };

  const shortValue = (value, head, tail) => {
    const text = String(value || "");
    const start = head == null ? 10 : head;
    const end = tail == null ? 6 : tail;
    if (!text) return "\u2014";
    if (text.length <= start + end + 1) return text;
    return text.slice(0, start) + "\u2026" + text.slice(-end);
  };

  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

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

  const categoryLabel = (value) => {
    const key = String(value || "").toLowerCase();
    return CATEGORY_LABELS[key] || capitalize(key.replace(/_/g, " ")) || "General";
  };

  const STATUS_LABELS = {
    anchored: "Anchored",
    confirmed: "Confirmed",
    pending: "Pending",
    revoked: "Revoked",
    failed: "Failed",
    reverted: "Reverted",
  };

  const statusLabel = (value) => {
    const key = String(value || "").toLowerCase();
    return STATUS_LABELS[key] || capitalize(key.replace(/_/g, " ")) || "Recorded";
  };

  /* ----------------------------------------------------------
     Page references
     ---------------------------------------------------------- */
  const blocksBody = document.getElementById("exBlocksBody");
  const blockTemplate = document.getElementById("exBlockRowTemplate");
  const blocksCount = document.getElementById("exBlocksCount");
  const blocksPager = document.getElementById("exBlocksPager");
  const blocksLabel = document.getElementById("exBlocksLabel");
  const blocksPrev = document.getElementById("exBlocksPrev");
  const blocksNext = document.getElementById("exBlocksNext");

  const anchorsBody = document.getElementById("exAnchorsBody");
  const anchorTemplate = document.getElementById("exAnchorRowTemplate");
  const anchorsCount = document.getElementById("exAnchorsCount");
  const anchorsPager = document.getElementById("exAnchorsPager");
  const anchorsLabel = document.getElementById("exAnchorsLabel");
  const anchorsPrev = document.getElementById("exAnchorsPrev");
  const anchorsNext = document.getElementById("exAnchorsNext");
  const anchorSearchInput = document.getElementById("exAnchorSearch");
  const anchorClearBtn = document.getElementById("exAnchorClear");

  const searchForm = document.getElementById("exSearchForm");
  const searchInput = document.getElementById("exSearchInput");
  const searchBtn = document.getElementById("exSearchBtn");
  const searchNote = document.getElementById("exSearchNote");
  const suggestionsEl = document.getElementById("exSuggestions");
  const refreshBtn = document.getElementById("exRefresh");
  const alertEl = document.getElementById("exAlert");
  const liveEl = document.getElementById("exLive");
  const updatedEl = document.getElementById("exUpdated");
  const toastEl = document.getElementById("exToast");
  const toastText = document.getElementById("exToastText");

  const dialog = document.getElementById("exDialog");
  const dialogType = document.getElementById("exDialogType");
  const dialogTitle = document.getElementById("exDialogTitle");
  const dialogSub = document.getElementById("exDialogSub");
  const dialogBody = document.getElementById("exDialogBody");
  const dialogClose = document.getElementById("exDialogClose");
  const dialogDone = document.getElementById("exDialogDone");
  const dialogShare = document.getElementById("exDialogShare");

  if (!blocksBody || !blockTemplate || !anchorsBody || !anchorTemplate) return;

  const pageSize = Math.max(1, Number(config.pageSize) || 6);
  const MAX_SEARCH_LENGTH = 200;

  const state = {
    blocksPage: 1,
    anchorsPage: 1,
    blocksTotal: 0,
    anchorsTotal: 0,
    blocks: [],
    anchors: [],
    anchorsSearch: "",
    query: "",
    stats: null,
  };

  const blocksByHeight = new Map();
  const anchorsById = new Map();

  let searchBusy = false;
  let toastTimer = null;
  let ageTimer = null;
  let anchorSearchTimer = null;
  let dialogShareValue = "";

  /* ----------------------------------------------------------
     Chrome helpers
     ---------------------------------------------------------- */
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };

  const announce = (message) => {
    if (liveEl) liveEl.textContent = message;
  };

  const showAlert = (message) => {
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.hidden = false;
  };

  const hideAlert = () => {
    if (alertEl) alertEl.hidden = true;
  };

  const showSearchNote = (message) => {
    if (!searchNote) return;
    searchNote.textContent = message;
    searchNote.hidden = !message;
  };

  const showToast = (message) => {
    if (!toastEl || !toastText) return;
    window.clearTimeout(toastTimer);
    toastText.textContent = message;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 3200);
  };

  const copyText = async (value, label) => {
    const text = String(value || "");
    if (!text) return;

    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (error) {
      copied = false;
    }

    if (!copied) {
      try {
        const field = document.createElement("textarea");
        field.value = text;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.top = "-1000px";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        field.setSelectionRange(0, text.length);
        copied = document.execCommand("copy");
        field.remove();
      } catch (error) {
        copied = false;
      }
    }

    showToast(
      copied
        ? (label || "Value") + " copied to clipboard."
        : "Couldn\u2019t copy. Select the value manually."
    );
  };

  const setSearchBusy = (busy) => {
    searchBusy = busy;
    if (searchBtn) {
      searchBtn.disabled = busy;
      searchBtn.classList.toggle("is-busy", busy);
      searchBtn.setAttribute("aria-busy", String(busy));
      const label = searchBtn.querySelector("span");
      if (label) label.textContent = busy ? "Searching\u2026" : "Search";
    }
    if (refreshBtn) refreshBtn.disabled = busy;
  };

  const setRefreshBusy = (busy) => {
    if (!refreshBtn) return;
    refreshBtn.disabled = busy;
    refreshBtn.classList.toggle("is-busy", busy);
    refreshBtn.setAttribute("aria-busy", String(busy));
    const label = refreshBtn.querySelector("span");
    if (label) label.textContent = busy ? "Refreshing\u2026" : "Refresh";
  };

  /* ----------------------------------------------------------
     URL state
     ---------------------------------------------------------- */
  const updateUrl = () => {
    if (!window.history || !window.history.replaceState) return;
    try {
      const url = new URL(window.location.href);
      if (state.blocksPage > 1) {
        url.searchParams.set("bpage", String(state.blocksPage));
      } else {
        url.searchParams.delete("bpage");
      }
      if (state.anchorsPage > 1) {
        url.searchParams.set("apage", String(state.anchorsPage));
      } else {
        url.searchParams.delete("apage");
      }
      if (state.query) url.searchParams.set("q", state.query);
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url.toString());
    } catch (error) {
      /* Sandboxed previews and file:// can reject history updates. The
         page still works; only the shareable URL is skipped. */
    }
  };

  const readUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const bPage = Number(params.get("bpage"));
    const aPage = Number(params.get("apage"));
    state.blocksPage =
      Number.isFinite(bPage) && bPage >= 1 ? Math.floor(bPage) : 1;
    state.anchorsPage =
      Number.isFinite(aPage) && aPage >= 1 ? Math.floor(aPage) : 1;
    state.query = String(params.get("q") || "").trim().slice(0, MAX_SEARCH_LENGTH);
    if (searchInput && state.query) searchInput.value = state.query;
  };

  /* ----------------------------------------------------------
     Table state rows
     ---------------------------------------------------------- */
  const stateRow = (message, options) => {
    const opts = options || {};
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = opts.colSpan || 6;
    td.className = "dash-state" + (opts.error ? " is-error" : "");
    td.textContent = message;

    if (opts.action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = opts.action.danger ? "dash-retry" : "ex-state-link";
      button.textContent = opts.action.label;
      if (opts.action.onClick) button.addEventListener("click", opts.action.onClick);
      td.appendChild(button);
    }

    tr.appendChild(td);
    return tr;
  };

  /* ----------------------------------------------------------
     Network summary
     ---------------------------------------------------------- */
  const renderNetworkStatus = (status) => {
    const value = String(status || "").toLowerCase();
    const statusEl = document.getElementById("exNetworkStatus");
    const labelEl = document.getElementById("exNetworkStatusLabel");
    if (!statusEl || !labelEl) return;

    statusEl.classList.remove("is-ok", "is-warn", "is-down");
    if (["operational", "online", "healthy", "ok", "synced"].indexOf(value) !== -1) {
      statusEl.classList.add("is-ok");
      labelEl.textContent = "Operational";
    } else if (["degraded", "maintenance", "syncing", "warning"].indexOf(value) !== -1) {
      statusEl.classList.add("is-warn");
      labelEl.textContent = capitalize(value === "maintenance" ? "maintenance" : value);
    } else if (["offline", "down", "failed", "error"].indexOf(value) !== -1) {
      statusEl.classList.add("is-down");
      labelEl.textContent = "Degraded";
    } else {
      statusEl.classList.add("is-ok");
      labelEl.textContent = statusLabel(value) || "Operational";
    }
  };

  const renderStats = (stats) => {
    if (!stats) return;
    state.stats = stats;

    setText("exStatHeight", formatNumber(stats.blockHeight));
    setText("exStatTransactions", formatNumber(stats.transactions));
    setText("exStatDocuments", formatNumber(stats.documents));
    setText(
      "exStatBlockTime",
      stats.avgBlockTime > 0 ? stats.avgBlockTime.toFixed(1) + "s" : "\u2014"
    );

    setText("exNetChainId", stats.chainId || "\u2014");
    setText("exNetName", stats.network || "\u2014");
    setText("exNetConsensus", stats.consensus || "\u2014");

    const latest = parseDate(stats.latestBlockAt);
    setText("exNetLatest", latest ? formatDateTime(latest) : "\u2014");

    const validatorEl = document.getElementById("exNetValidator");
    if (validatorEl) {
      validatorEl.textContent = stats.validator
        ? shortValue(stats.validator, 10, 6)
        : "\u2014";
      validatorEl.title = stats.validator || "";
    }

    const netLabel = stats.network || stats.chainId || "Mainnet";
    setText("exNetPillLabel", netLabel.replace(/\s+mainnet$/i, "") || "Mainnet");

    renderNetworkStatus(stats.status);

    if (updatedEl && latest) {
      updatedEl.textContent = "Updated " + formatDateTime(latest);
    }
  };

  /* ----------------------------------------------------------
     Blocks table
     ---------------------------------------------------------- */
  const setAge = (el, value) => {
    const date = parseDate(value);
    if (!el) return;
    if (!date) {
      el.textContent = "\u2014";
      el.removeAttribute("datetime");
      el.removeAttribute("data-ts");
      return;
    }
    el.textContent = timeAgo(date);
    el.setAttribute("datetime", date.toISOString());
    el.setAttribute("title", formatDateTime(date));
    el.dataset.ts = date.toISOString();
  };

  const refreshAges = () => {
    document.querySelectorAll(".ex-age[data-ts]").forEach((el) => {
      const date = parseDate(el.dataset.ts);
      if (date) el.textContent = timeAgo(date);
    });
  };

  const openBlockFromId = async (identifier) => {
    const key = String(identifier);
    const cached =
      blocksByHeight.get(key) ||
      state.blocks.filter((item) => String(item.height) === key)[0];

    if (cached) {
      openBlockDialog(cached);
      return;
    }

    try {
      const block = await api.getExplorerBlock(key);
      blocksByHeight.set(String(block.height), block);
      openBlockDialog(block);
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      showAlert("That block could not be loaded. Please try again.");
    }
  };

  const renderBlocks = (result) => {
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const currentPage = Number(result.page) || state.blocksPage;
    const currentSize = Number(result.pageSize) || pageSize;
    const totalPages = Math.max(1, Math.ceil(total / currentSize));

    state.blocks = items;
    state.blocksTotal = total;

    blocksByHeight.clear();
    items.forEach((block) => blocksByHeight.set(String(block.height), block));

    if (!items.length) {
      blocksBody.replaceChildren(
        stateRow("No blocks have been returned by the chain yet.", { colSpan: 6 })
      );
    } else {
      const fragment = document.createDocumentFragment();
      items.forEach((block) => {
        const row = blockTemplate.content.firstElementChild.cloneNode(true);

        const heightBtn = row.querySelector('[data-field="height"]');
        const hashEl = row.querySelector('[data-field="hash"]');
        const ageEl = row.querySelector('[data-field="age"]');
        const txEl = row.querySelector('[data-field="transactions"]');
        const sizeEl = row.querySelector('[data-field="size"]');
        const viewBtn = row.querySelector('[data-field="view"]');

        if (heightBtn) {
          heightBtn.textContent = formatNumber(block.height);
          heightBtn.dataset.block = String(block.height);
          heightBtn.setAttribute(
            "aria-label",
            "View block " + formatNumber(block.height) + " details"
          );
          heightBtn.addEventListener("click", () => openBlockDialog(block));
        }

        if (hashEl) {
          hashEl.textContent = shortValue(block.hash, 12, 8);
          hashEl.title = block.hash || "";
        }

        setAge(ageEl, block.timestamp);

        if (txEl) txEl.textContent = formatNumber(block.transactions);
        if (sizeEl) sizeEl.textContent = block.size || "\u2014";

        if (viewBtn) {
          viewBtn.dataset.block = String(block.height);
          viewBtn.setAttribute(
            "aria-label",
            "View block " + formatNumber(block.height) + " details"
          );
          viewBtn.addEventListener("click", () => openBlockDialog(block));
        }

        fragment.appendChild(row);
      });
      blocksBody.replaceChildren(fragment);
    }

    if (blocksCount) {
      if (!total) {
        blocksCount.textContent = "No blocks";
      } else {
        const first = (currentPage - 1) * currentSize + 1;
        const last = Math.min(first + items.length - 1, total);
        blocksCount.textContent =
          total <= currentSize
            ? "Showing the latest " + total + " blocks"
            : "Showing " + first + "\u2013" + last + " of " + total + " blocks";
      }
    }

    if (blocksPager && blocksLabel && blocksPrev && blocksNext) {
      blocksPager.hidden = total <= currentSize;
      blocksLabel.textContent = "Page " + currentPage + " of " + totalPages;
      blocksPrev.disabled = currentPage <= 1;
      blocksNext.disabled = currentPage >= totalPages;
    }
  };

  const renderBlocksLoading = () => {
    blocksBody.replaceChildren(stateRow("Loading the latest blocks\u2026"));
    if (blocksCount) blocksCount.textContent = "Loading blocks\u2026";
    if (blocksPager) blocksPager.hidden = true;
  };

  const renderBlocksError = () => {
    state.blocks = [];
    state.blocksTotal = 0;
    blocksBody.replaceChildren(
      stateRow("Couldn\u2019t load the latest blocks.", {
        error: true,
        action: {
          label: "Try again",
          danger: true,
          onClick: () => loadBlocks(state.blocksPage),
        },
      })
    );
    if (blocksCount) blocksCount.textContent = "Unable to load blocks";
    if (blocksPager) blocksPager.hidden = true;
  };

  async function loadBlocks(page) {
    const nextPage = Math.max(1, Number(page) || 1);
    renderBlocksLoading();
    try {
      const result = await api.getExplorerBlocks({
        page: nextPage,
        pageSize,
      });
      const currentSize = Number(result.pageSize) || pageSize;
      const totalPages = Math.max(
        1,
        Math.ceil((Number(result.total) || 0) / currentSize)
      );
      if (nextPage > totalPages) {
        state.blocksPage = totalPages;
        updateUrl();
        return loadBlocks(totalPages);
      }
      state.blocksPage = Number(result.page) || nextPage;
      renderBlocks(result);
      return result;
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return null;
      }
      renderBlocksError();
      return null;
    }
  }

  /* ----------------------------------------------------------
     Anchored documents table
     ---------------------------------------------------------- */
  const clearAnchorFilter = () => {
    state.anchorsSearch = "";
    if (anchorSearchInput) anchorSearchInput.value = "";
    if (anchorClearBtn) anchorClearBtn.hidden = true;
    window.clearTimeout(anchorSearchTimer);
    state.anchorsPage = 1;
    updateUrl();
    loadAnchors(1);
    if (anchorSearchInput) anchorSearchInput.focus();
  };

  const renderAnchors = (result) => {
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const currentPage = Number(result.page) || state.anchorsPage;
    const currentSize = Number(result.pageSize) || pageSize;
    const totalPages = Math.max(1, Math.ceil(total / currentSize));

    state.anchors = items;
    state.anchorsTotal = total;

    anchorsById.clear();
    items.forEach((anchor) => {
      anchorsById.set(String(anchor.id), anchor);
    });

    if (!items.length) {
      const filtered = Boolean(state.anchorsSearch);
      const emptyRow = stateRow(
        filtered
          ? "No anchored documents match \u201c" + state.anchorsSearch + "\u201d."
          : "No documents have been anchored yet.",
        { colSpan: 6 }
      );
      const actionCell = emptyRow.querySelector("td");
      if (actionCell) {
        if (filtered) {
          const clear = document.createElement("button");
          clear.type = "button";
          clear.className = "ex-state-link";
          clear.textContent = "Clear filter";
          clear.addEventListener("click", clearAnchorFilter);
          actionCell.appendChild(clear);
        } else {
          const link = document.createElement("a");
          link.href = "verify.html";
          link.className = "ex-state-link";
          link.textContent = "Verify a document";
          actionCell.appendChild(link);
        }
      }
      anchorsBody.replaceChildren(emptyRow);
    } else {
      const fragment = document.createDocumentFragment();
      items.forEach((anchor) => {
        const row = anchorTemplate.content.firstElementChild.cloneNode(true);

        const docBtn = row.querySelector('[data-field="document"]');
        const nameEl = row.querySelector('[data-field="name"]');
        const ownerEl = row.querySelector('[data-field="owner"]');
        const refEl = row.querySelector('[data-field="reference"]');
        const txEl = row.querySelector('[data-field="tx"]');
        const blockBtn = row.querySelector('[data-field="block"]');
        const timeEl = row.querySelector('[data-field="time"]');
        const statusEl = row.querySelector('[data-field="status"]');

        if (nameEl) {
          nameEl.textContent = anchor.name || "Untitled document";
          nameEl.title = anchor.name || "";
        }
        if (ownerEl) ownerEl.textContent = anchor.owner || "Owner not recorded";

        if (docBtn) {
          docBtn.dataset.anchor = String(anchor.id);
          docBtn.setAttribute(
            "aria-label",
            "View anchored document " + (anchor.name || anchor.reference)
          );
          docBtn.addEventListener("click", () => openAnchorDialog(anchor));
        }

        if (refEl) {
          refEl.textContent = anchor.reference || "\u2014";
          refEl.title = anchor.reference || "";
        }

        if (txEl) {
          txEl.textContent = shortValue(anchor.txHash, 10, 8);
          txEl.title = anchor.txHash || "";
        }

        if (blockBtn) {
          blockBtn.textContent = anchor.blockHeight
            ? formatNumber(anchor.blockHeight)
            : "\u2014";
          blockBtn.dataset.block = String(anchor.blockHeight || "");
          blockBtn.setAttribute(
            "aria-label",
            "View block " + formatNumber(anchor.blockHeight)
          );
          blockBtn.addEventListener("click", () => openBlockFromId(anchor.blockHeight));
        }

        setAge(timeEl, anchor.anchoredAt);

        if (statusEl) {
          statusEl.classList.add("is-" + (anchor.status || "anchored"));
          statusEl.textContent = statusLabel(anchor.status);
        }

        fragment.appendChild(row);
      });
      anchorsBody.replaceChildren(fragment);
    }

    if (anchorsCount) {
      if (!total) {
        anchorsCount.textContent = state.anchorsSearch
          ? "No documents match this filter"
          : "No anchored documents";
      } else {
        const first = (currentPage - 1) * currentSize + 1;
        const last = Math.min(first + items.length - 1, total);
        anchorsCount.textContent =
          total <= currentSize
            ? "Showing all " +
              total +
              " anchored " +
              (total === 1 ? "document" : "documents")
            : "Showing " +
              first +
              "\u2013" +
              last +
              " of " +
              total +
              " anchored documents";
      }
    }

    if (anchorsPager && anchorsLabel && anchorsPrev && anchorsNext) {
      anchorsPager.hidden = total <= currentSize;
      anchorsLabel.textContent = "Page " + currentPage + " of " + totalPages;
      anchorsPrev.disabled = currentPage <= 1;
      anchorsNext.disabled = currentPage >= totalPages;
    }
  };

  const renderAnchorsLoading = () => {
    anchorsBody.replaceChildren(
      stateRow("Loading recently anchored documents\u2026")
    );
    if (anchorsCount) anchorsCount.textContent = "Loading anchored documents\u2026";
    if (anchorsPager) anchorsPager.hidden = true;
  };

  const renderAnchorsError = () => {
    state.anchors = [];
    state.anchorsTotal = 0;
    anchorsBody.replaceChildren(
      stateRow("Couldn\u2019t load anchored documents.", {
        error: true,
        action: {
          label: "Try again",
          danger: true,
          onClick: () => loadAnchors(state.anchorsPage),
        },
      })
    );
    if (anchorsCount) anchorsCount.textContent = "Unable to load anchored documents";
    if (anchorsPager) anchorsPager.hidden = true;
  };

  async function loadAnchors(page) {
    const nextPage = Math.max(1, Number(page) || 1);
    renderAnchorsLoading();
    try {
      const result = await api.getExplorerAnchors({
        page: nextPage,
        pageSize,
        search: state.anchorsSearch,
      });
      const currentSize = Number(result.pageSize) || pageSize;
      const totalPages = Math.max(
        1,
        Math.ceil((Number(result.total) || 0) / currentSize)
      );
      if (nextPage > totalPages) {
        state.anchorsPage = totalPages;
        updateUrl();
        return loadAnchors(totalPages);
      }
      state.anchorsPage = Number(result.page) || nextPage;
      renderAnchors(result);
      return result;
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return null;
      }
      renderAnchorsError();
      return null;
    }
  }

  /* ----------------------------------------------------------
     Search suggestions
     ---------------------------------------------------------- */
  const setSuggestion = (name, value, label) => {
    const button = suggestionsEl
      ? suggestionsEl.querySelector('[data-suggest="' + name + '"]')
      : null;
    if (!button) return;
    if (!value) {
      button.hidden = true;
      button.removeAttribute("data-value");
      return;
    }
    button.hidden = false;
    button.dataset.value = String(value);
    button.textContent = label;
    button.setAttribute("aria-label", "Search " + label);
  };

  const renderSuggestions = () => {
    if (!suggestionsEl) return;

    const latestBlock = state.blocks[0];
    const latestAnchor = state.anchors[0];

    setSuggestion(
      "block",
      latestBlock ? latestBlock.height : "",
      latestBlock ? "Block " + formatNumber(latestBlock.height) : ""
    );
    setSuggestion(
      "document",
      latestAnchor ? latestAnchor.reference : "",
      latestAnchor ? latestAnchor.reference : ""
    );
    setSuggestion(
      "transaction",
      latestAnchor ? latestAnchor.txHash : "",
      latestAnchor ? shortValue(latestAnchor.txHash, 8, 6) : ""
    );

    const visible = Array.from(
      suggestionsEl.querySelectorAll(".ex-suggestion")
    ).some((button) => !button.hidden);
    suggestionsEl.hidden = !visible;
  };

  /* ----------------------------------------------------------
     Detail dialog
     ---------------------------------------------------------- */
  const detailRow = (label, value, options) => {
    const opts = options || {};
    const row = document.createElement("div");
    row.className = "ex-detail-row";

    const dt = document.createElement("dt");
    dt.textContent = label;

    const dd = document.createElement("dd");
    if (opts.code) {
      const code = document.createElement("code");
      code.className = "ex-detail-code";
      code.textContent = value || "\u2014";
      if (opts.title) code.title = opts.title;
      dd.appendChild(code);
      if (opts.copy && value) {
        const copy = document.createElement("button");
        copy.type = "button";
        copy.className = "ex-copy";
        copy.textContent = "Copy";
        copy.setAttribute("aria-label", "Copy " + label.toLowerCase());
        copy.addEventListener("click", () => copyText(value, label));
        dd.appendChild(copy);
      }
    } else if (opts.link) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ex-detail-link";
      button.textContent = value || "\u2014";
      button.addEventListener("click", opts.link);
      dd.appendChild(button);
    } else {
      dd.textContent = value || "\u2014";
    }

    row.appendChild(dt);
    row.appendChild(dd);
    return row;
  };

  const detailSection = (title, node) => {
    const section = document.createElement("section");
    section.className = "ex-detail-section";
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.appendChild(heading);
    section.appendChild(node);
    return section;
  };

  const shareUrl = (query) => {
    const text = String(query || "").trim();
    if (!text) return "";
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("q", text);
      url.searchParams.delete("bpage");
      url.searchParams.delete("apage");
      return url.toString();
    } catch (error) {
      return "";
    }
  };

  const openDialog = (payload) => {
    if (!dialog || !dialogBody) return;
    dialogType.textContent = payload.type || "Record";
    dialogTitle.textContent = payload.title || "Record";
    dialogSub.textContent = payload.sub || "";
    dialogBody.replaceChildren(payload.body);
    dialogBody.scrollTop = 0;

    dialogShareValue = payload.share || "";
    if (dialogShare) dialogShare.hidden = !dialogShareValue;

    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    document.body.classList.add("ex-dialog-open");
  };

  const closeDialog = () => {
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
    if (dialogShare) dialogShare.hidden = true;
    dialogShareValue = "";
    document.body.classList.remove("ex-dialog-open");
  };

  const openBlockDialog = (block) => {
    const list = document.createElement("dl");
    list.className = "ex-detail-list";
    list.appendChild(detailRow("Block height", formatNumber(block.height)));
    list.appendChild(
      detailRow("Block hash", block.hash, { code: true, copy: true })
    );
    list.appendChild(
      detailRow("Previous hash", block.previousHash, { code: true, copy: true })
    );

    const time = parseDate(block.timestamp);
    list.appendChild(
      detailRow("Timestamp", time ? formatDateTime(time) : "\u2014")
    );
    list.appendChild(detailRow("Transactions", formatNumber(block.transactions)));
    list.appendChild(detailRow("Size", block.size || "\u2014"));
    list.appendChild(
      detailRow("Gas used", block.gasUsed ? formatNumber(block.gasUsed) : "\u2014")
    );
    list.appendChild(
      detailRow("Proposer", block.proposer ? shortValue(block.proposer, 12, 8) : "\u2014", {
        code: true,
        title: block.proposer || "",
        copy: Boolean(block.proposer),
      })
    );

    const body = document.createDocumentFragment();
    body.appendChild(detailSection("Block details", list));

    const anchors = Array.isArray(block.anchors) ? block.anchors : [];
    if (anchors.length) {
      const anchorList = document.createElement("ul");
      anchorList.className = "ex-detail-anchors";
      anchors.forEach((anchor) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "ex-detail-anchor";
        button.addEventListener("click", () => openAnchorDialog(anchor));

        const name = document.createElement("strong");
        name.textContent = anchor.name || "Anchored document";
        const meta = document.createElement("span");
        meta.textContent =
          (anchor.reference || "No reference") +
          " \u00b7 " +
          (anchor.owner || "Owner not recorded");

        button.appendChild(name);
        button.appendChild(meta);
        item.appendChild(button);
        anchorList.appendChild(item);
      });
      body.appendChild(detailSection("Documents in this block", anchorList));
    } else {
      const empty = document.createElement("p");
      empty.className = "ex-detail-empty";
      empty.textContent = "No anchored documents are attached to this block.";
      body.appendChild(detailSection("Documents in this block", empty));
    }

    openDialog({
      type: "Block",
      title: "#" + formatNumber(block.height),
      sub: "Confirmed on the DocuChain ledger",
      body: body,
      share: shareUrl(block.hash || String(block.height)),
    });
    announce("Opened block " + formatNumber(block.height) + " details.");
  };

  const openAnchorDialog = (anchor) => {
    const list = document.createElement("dl");
    list.className = "ex-detail-list";
    list.appendChild(detailRow("Document", anchor.name || "Untitled document"));
    list.appendChild(detailRow("Owner", anchor.owner || "Not recorded"));
    list.appendChild(detailRow("Category", categoryLabel(anchor.category)));
    list.appendChild(
      detailRow("Reference", anchor.reference, { code: true, copy: true })
    );
    list.appendChild(
      detailRow("SHA-256 fingerprint", anchor.fingerprint, {
        code: true,
        copy: true,
      })
    );
    list.appendChild(
      detailRow("Transaction hash", anchor.txHash, { code: true, copy: true })
    );
    list.appendChild(
      detailRow("Block", anchor.blockHeight ? formatNumber(anchor.blockHeight) : "\u2014", {
        link: anchor.blockHeight
          ? () => openBlockFromId(anchor.blockHeight)
          : null,
      })
    );

    const time = parseDate(anchor.anchoredAt);
    list.appendChild(
      detailRow("Anchored at", time ? formatDateTime(time) : "\u2014")
    );
    list.appendChild(detailRow("Status", statusLabel(anchor.status)));

    const body = document.createDocumentFragment();
    body.appendChild(detailSection("Anchored document", list));

    const note = document.createElement("p");
    note.className = "ex-detail-empty";
    note.textContent =
      "The fingerprint above is the SHA-256 digest stored on chain. Re-hashing the original file must reproduce it exactly.";
    body.appendChild(detailSection("How verification works", note));

    openDialog({
      type: "Anchored document",
      title: anchor.name || "Anchored document",
      sub: anchor.reference || "On-chain record",
      body: body,
      share: shareUrl(anchor.fingerprint || anchor.reference || anchor.txHash),
    });
    announce("Opened details for " + (anchor.name || "the anchored document") + ".");
  };

  const openTransactionDialog = (transaction) => {
    const list = document.createElement("dl");
    list.className = "ex-detail-list";
    list.appendChild(
      detailRow("Transaction hash", transaction.hash, {
        code: true,
        copy: true,
      })
    );
    list.appendChild(detailRow("Status", statusLabel(transaction.status)));
    list.appendChild(
      detailRow(
        "Block",
        transaction.blockHeight ? formatNumber(transaction.blockHeight) : "\u2014",
        {
          link: transaction.blockHeight
            ? () => openBlockFromId(transaction.blockHeight)
            : null,
        }
      )
    );

    const time = parseDate(transaction.timestamp);
    list.appendChild(
      detailRow("Timestamp", time ? formatDateTime(time) : "\u2014")
    );
    list.appendChild(
      detailRow("From", transaction.from ? shortValue(transaction.from, 12, 8) : "\u2014", {
        code: true,
        title: transaction.from || "",
        copy: Boolean(transaction.from),
      })
    );
    list.appendChild(
      detailRow("To", transaction.to ? shortValue(transaction.to, 12, 8) : "\u2014", {
        code: true,
        title: transaction.to || "",
        copy: Boolean(transaction.to),
      })
    );
    list.appendChild(detailRow("Method", transaction.method || "\u2014"));

    const body = document.createDocumentFragment();
    body.appendChild(detailSection("Transaction details", list));

    if (transaction.document) {
      const docRecord = transaction.document;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ex-detail-anchor";
      const name = document.createElement("strong");
      name.textContent = docRecord.name || "Anchored document";
      const meta = document.createElement("span");
      meta.textContent =
        (docRecord.reference || "No reference") +
        " \u00b7 " +
        (docRecord.owner || "Owner not recorded");
      button.appendChild(name);
      button.appendChild(meta);
      button.addEventListener("click", () => openAnchorDialog(docRecord));
      body.appendChild(detailSection("Anchored document", button));
    }

    openDialog({
      type: "Transaction",
      title: shortValue(transaction.hash, 12, 8),
      sub:
        transaction.hash && transaction.hash.length > 20
          ? transaction.hash
          : "On-chain transaction",
      body: body,
      share: shareUrl(transaction.hash),
    });
    announce("Opened transaction details.");
  };

  const openAddressDialog = (address) => {
    const list = document.createElement("dl");
    list.className = "ex-detail-list";
    list.appendChild(
      detailRow("Address", address.address, { code: true, copy: true })
    );
    list.appendChild(detailRow("Role", address.role || "Wallet"));
    list.appendChild(detailRow("Balance", address.balance || "\u2014"));
    list.appendChild(
      detailRow("Transactions", formatNumber(address.transactions))
    );
    list.appendChild(
      detailRow("Anchored documents", formatNumber(address.documents))
    );

    const firstSeen = parseDate(address.firstSeen);
    list.appendChild(
      detailRow("First seen", firstSeen ? formatDate(firstSeen) : "\u2014")
    );

    const body = document.createDocumentFragment();
    body.appendChild(detailSection("Wallet summary", list));

    openDialog({
      type: "Address",
      title: shortValue(address.address, 12, 8),
      sub: "Wallet on the DocuChain network",
      body: body,
      share: shareUrl(address.address),
    });
    announce("Opened address details.");
  };

  /* ----------------------------------------------------------
     Universal search
     ---------------------------------------------------------- */
  async function runSearch(rawQuery) {
    const query = String(rawQuery || "").trim().slice(0, MAX_SEARCH_LENGTH);
    if (!query) {
      showSearchNote(
        "Enter a block height, hash, document reference, fingerprint or address."
      );
      if (searchInput) searchInput.focus();
      return;
    }
    if (searchBusy) return;

    if (searchInput) searchInput.value = query;
    hideAlert();
    showSearchNote("");
    setSearchBusy(true);

    try {
      const result = await api.searchExplorer(query);
      if (!result || result.type === "none") {
        showSearchNote(
          "No block, transaction, document or address matches \u201c" +
            query +
            "\u201d."
        );
        announce("No results for " + query + ".");
        return;
      }

      state.query = query;
      updateUrl();

      if (result.type === "block" && result.block) openBlockDialog(result.block);
      else if (result.type === "transaction" && result.transaction) {
        openTransactionDialog(result.transaction);
      } else if (result.type === "document" && result.document) {
        openAnchorDialog(result.document);
      } else if (result.type === "address" && result.address) {
        openAddressDialog(result.address);
      } else {
        showSearchNote("That record could not be opened. Try another identifier.");
      }
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("The chain search failed. Please try again.");
    } finally {
      setSearchBusy(false);
    }
  }

  /* ----------------------------------------------------------
     Load everything
     ---------------------------------------------------------- */
  const loadStats = async () => {
    try {
      renderStats(await api.getExplorerStats());
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("Network summary could not be loaded.");
    }
  };

  async function loadAll() {
    setRefreshBusy(true);
    hideAlert();
    await Promise.allSettled([loadStats(), loadBlocks(state.blocksPage), loadAnchors(state.anchorsPage)]);
    renderSuggestions();
    setRefreshBusy(false);
    refreshAges();
  }

  /* ----------------------------------------------------------
     Events
     ---------------------------------------------------------- */
  if (searchForm) {
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      runSearch(searchInput ? searchInput.value : "");
    });
  }

  if (suggestionsEl) {
    suggestionsEl.addEventListener("click", (event) => {
      const button = event.target.closest(".ex-suggestion");
      if (!button || button.hidden) return;
      const value = button.dataset.value || button.textContent;
      if (searchInput) searchInput.value = value;
      runSearch(value);
    });
  }

  const onBlocksPrev = () => {
    if (state.blocksPage <= 1) return;
    state.blocksPage -= 1;
    updateUrl();
    loadBlocks(state.blocksPage);
  };

  const onBlocksNext = () => {
    if (state.blocksPage >= Math.ceil(state.blocksTotal / pageSize)) return;
    state.blocksPage += 1;
    updateUrl();
    loadBlocks(state.blocksPage);
  };

  const onAnchorsPrev = () => {
    if (state.anchorsPage <= 1) return;
    state.anchorsPage -= 1;
    updateUrl();
    loadAnchors(state.anchorsPage);
  };

  const onAnchorsNext = () => {
    if (state.anchorsPage >= Math.ceil(state.anchorsTotal / pageSize)) return;
    state.anchorsPage += 1;
    updateUrl();
    loadAnchors(state.anchorsPage);
  };

  if (blocksPrev) blocksPrev.addEventListener("click", onBlocksPrev);
  if (blocksNext) blocksNext.addEventListener("click", onBlocksNext);
  if (anchorsPrev) anchorsPrev.addEventListener("click", onAnchorsPrev);
  if (anchorsNext) anchorsNext.addEventListener("click", onAnchorsNext);

  if (anchorSearchInput) {
    anchorSearchInput.addEventListener("input", () => {
      const value = anchorSearchInput.value.trim();
      state.anchorsSearch = value;
      if (anchorClearBtn) anchorClearBtn.hidden = !value;
      window.clearTimeout(anchorSearchTimer);
      anchorSearchTimer = window.setTimeout(() => {
        state.anchorsPage = 1;
        updateUrl();
        loadAnchors(1);
      }, 260);
    });

    anchorSearchInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && anchorSearchInput.value) {
        event.preventDefault();
        clearAnchorFilter();
      }
    });
  }

  if (anchorClearBtn) {
    anchorClearBtn.addEventListener("click", clearAnchorFilter);
  }

  if (refreshBtn) {
    refreshBtn.addEventListener("click", async () => {
      await loadAll();
      announce("Explorer refreshed.");
    });
  }

  if (dialogClose) dialogClose.addEventListener("click", closeDialog);
  if (dialogDone) dialogDone.addEventListener("click", closeDialog);
  if (dialogShare) {
    dialogShare.addEventListener("click", () => {
      if (!dialogShareValue) return;
      copyText(dialogShareValue, "Share link");
    });
  }

  if (dialog) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog();
    });
    dialog.addEventListener("close", () => {
      document.body.classList.remove("ex-dialog-open");
    });
  }

  /* ----------------------------------------------------------
     Account, access check and first load
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");
  const signOutEl = document.getElementById("dashSignOut");

  if (signOutEl) {
    signOutEl.addEventListener("click", async (event) => {
      event.preventDefault();
      try {
        await api.logout();
      } catch (error) {
        /* Signing out should still clear the local view. */
      }
      window.location.replace(config.logoutUrl || config.loginUrl || "login.html");
    });
  }

  const isAdminRole = (role) => {
    const value = String(role || "").trim().toLowerCase();
    /* An empty role means the backend has not told us yet (or the
       demo is running); the backend still enforces every request. */
    return (
      !value ||
      ["admin", "administrator", "owner", "superadmin", "staff"].indexOf(value) !==
        -1
    );
  };

  const deniedEl = document.getElementById("exDenied");
  const contentEl = document.getElementById("exContent");

  const showDenied = () => {
    hideAlert();
    if (deniedEl) deniedEl.hidden = false;
    if (contentEl) contentEl.hidden = true;
    announce("Administrator access is required for the blockchain explorer.");
  };

  api
    .getCurrentUser()
    .then((user) => {
      if (!user) return redirectToLogin();
      if (userNameEl && user.name) userNameEl.textContent = user.name;

      if (!isAdminRole(user.role)) {
        showDenied();
        return;
      }

      readUrl();
      loadAll().then(() => {
        if (state.query) runSearch(state.query);
      });

      ageTimer = window.setInterval(refreshAges, 30000);
      window.addEventListener("pagehide", () => {
        window.clearInterval(ageTimer);
      });
    })
    .catch((error) => {
      if (api.isAuthError(error)) redirectToLogin();
    });
});
