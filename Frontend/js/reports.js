/* ============================================================
   DocuChain — Reports & logs
   ------------------------------------------------------------
   Admin reporting view. Loads period totals and activity from
   the report helpers in js/api.js, renders the verification chart
   and log health panel, and lists the audit trail with search,
   category/status filters and pagination. All data falls back to
   built-in sample data while config.useMockData is true.
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};
  const api = window.DocuChainAPI;

  if (!api) return;

  const redirectToLogin = () => {
    window.location.replace(config.loginUrl || "login.html");
  };

  const state = {
    days: 30,
    page: 1,
    pageSize: Number(config.pageSize) || 8,
    total: 0,
    items: [],
    search: "",
    category: "all",
    status: "all",
    from: "",
    to: "",
    summary: null,
    activity: null,
    stats: null,
  };

  let currentUser = null;
  let activeLog = null;
  let searchTimer = null;
  let toastTimer = null;

  /* ----------------------------------------------------------
     Formatting
     ---------------------------------------------------------- */
  const numberFormat = new Intl.NumberFormat("en-GB");

  const formatNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? numberFormat.format(number) : "0";
  };

  const parseDay = (value) => {
    const text = String(value || "");
    if (text.length > 10) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  };

  const toDate = (value) => {
    if (!value) return null;
    const day = parseDay(value);
    if (day) return day;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const formatLongDate = (value) => {
    const date = toDate(value);
    if (!date) return "\u2014";
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  };

  const formatShortDay = (value) => {
    const date = toDate(value);
    if (!date) return "";
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
    }).format(date);
  };

  const formatClock = (value) => {
    const date = toDate(value);
    if (!date) return "\u2014";
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };

  const formatDateTime = (value) => {
    const date = toDate(value);
    if (!date) return "\u2014";
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  };

  const isoDay = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  };

  const fallbackPeriod = (days) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today.getTime());
    start.setDate(start.getDate() - (Math.max(1, days) - 1));
    return { from: isoDay(start), to: isoDay(today) };
  };

  const initials = (name) => {
    const parts = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "?";
    return (parts[0].charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : ""))
      .toUpperCase();
  };

  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

  const humanizeAction = (value) => {
    const text = String(value || "")
      .replace(/[._-]+/g, " ")
      .trim();
    return capitalize(text) || "Activity";
  };

  const ROLE_LABELS = {
    admin: "Administrator",
    administrator: "Administrator",
    owner: "Owner",
    superadmin: "Super admin",
    staff: "Staff",
    reviewer: "Reviewer",
    member: "Member",
    system: "System",
  };

  const CATEGORY_LABELS = {
    document: "Documents",
    verification: "Verifications",
    account: "Accounts",
    auth: "Sign-ins",
    report: "Reports",
    settings: "Settings",
    system: "System",
  };

  const STATUS_LABELS = {
    success: "Success",
    warning: "Warning",
    failed: "Failed",
  };

  const ADMIN_ROLE_VALUES = ["admin", "administrator", "owner", "superadmin", "staff"];

  const isAdminRole = (role) => {
    const value = String(role || "").trim().toLowerCase();
    /* An empty role means the backend has not told us yet (or the
       demo is running); the backend still enforces every request. */
    return !value || ADMIN_ROLE_VALUES.indexOf(value) !== -1;
  };

  const roleLabel = (role) => {
    const value = String(role || "").toLowerCase();
    return ROLE_LABELS[value] || capitalize(value) || "\u2014";
  };

  const categoryLabel = (category) => {
    const value = String(category || "").toLowerCase();
    return CATEGORY_LABELS[value] || capitalize(value) || "System";
  };

  const statusLabel = (status) => {
    const value = String(status || "").toLowerCase();
    return STATUS_LABELS[value] || capitalize(value) || "Success";
  };

  const actionLabel = (log) =>
    (log && (log.actionLabel || humanizeAction(log.action))) || "Activity";

  const field = (root, name) => root.querySelector('[data-field="' + name + '"]');

  const announce = (message) => {
    const live = document.getElementById("rpLive");
    if (live) live.textContent = message;
  };

  /* ----------------------------------------------------------
     Alert + toast
     ---------------------------------------------------------- */
  const alertEl = document.getElementById("rpAlert");

  const showAlert = (message) => {
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.hidden = false;
  };

  const hideAlert = () => {
    if (alertEl) alertEl.hidden = true;
  };

  const toastEl = document.getElementById("rpToast");
  const toastTextEl = document.getElementById("rpToastText");

  const hideToast = () => {
    if (!toastEl) return;
    toastEl.classList.remove("is-visible");
    toastEl.hidden = true;
  };

  const showToast = (message) => {
    if (!toastEl || !toastTextEl) return;
    clearTimeout(toastTimer);
    toastTextEl.textContent = message;
    toastEl.hidden = false;
    window.requestAnimationFrame(() => toastEl.classList.add("is-visible"));
    toastTimer = window.setTimeout(hideToast, 3800);
  };

  /* ----------------------------------------------------------
     Page chrome
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");

  const renderUser = (user) => {
    if (!user) return;
    if (userNameEl && user.name) userNameEl.textContent = user.name;
  };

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

  const deniedEl = document.getElementById("rpDenied");
  const contentEl = document.getElementById("rpContent");

  const showDenied = () => {
    hideAlert();
    if (deniedEl) deniedEl.hidden = false;
    if (contentEl) contentEl.hidden = true;
    announce("Administrator access is required for this page.");
  };

  /* ----------------------------------------------------------
     Reporting period
     ---------------------------------------------------------- */
  const rangeSelect = document.getElementById("rpRange");
  const printBtn = document.getElementById("rpPrint");
  const exportBtn = document.getElementById("rpExport");
  const exportLabel = document.getElementById("rpExportLabel");

  const chartEl = document.getElementById("rpChart");
  const chartBarsEl = document.getElementById("rpChartBars");
  const chartSubEl = document.getElementById("rpChartSub");
  const chartCaptionEl = document.getElementById("rpChartCaption");

  const statVerifications = document.getElementById("rpStatVerifications");
  const statApproval = document.getElementById("rpStatApproval");
  const statAnchored = document.getElementById("rpStatAnchored");
  const statUsers = document.getElementById("rpStatUsers");
  const noteVerifications = document.getElementById("rpNoteVerifications");
  const noteApproval = document.getElementById("rpNoteApproval");
  const noteAnchored = document.getElementById("rpNoteAnchored");
  const noteUsers = document.getElementById("rpNoteUsers");

  const metaVerification = document.getElementById("rpMetaVerification");
  const metaDocuments = document.getElementById("rpMetaDocuments");
  const metaAudit = document.getElementById("rpMetaAudit");

  const healthTotal = document.getElementById("rpHealthTotal");
  const healthSuccess = document.getElementById("rpHealthSuccess");
  const healthWarning = document.getElementById("rpHealthWarning");
  const healthFailed = document.getElementById("rpHealthFailed");

  const setText = (element, value) => {
    if (element) element.textContent = value;
  };

  const setLoadingNotes = () => {
    setText(statVerifications, "\u2014");
    setText(statApproval, "\u2014");
    setText(statAnchored, "\u2014");
    setText(statUsers, "\u2014");
    setText(noteVerifications, "Loading the selected period\u2026");
    setText(noteApproval, "Loading the selected period\u2026");
    setText(noteAnchored, "Loading the selected period\u2026");
    setText(noteUsers, "Loading the selected period\u2026");
  };

  /* A trend note keeps the arrow decorative and the sentence meaningful
     for screen readers. Increase is good for every card on this page. */
  const describeChange = (current, previous, points) => {
    if (!Number.isFinite(previous) || previous <= 0) {
      return { text: "No previous period to compare.", direction: "flat" };
    }
    const diff = current - previous;
    if (!diff) {
      return { text: "Unchanged from the previous period.", direction: "flat" };
    }

    const direction = diff > 0 ? "up" : "down";
    const word = diff > 0 ? "higher" : "lower";

    if (points) {
      const size = Math.abs(diff);
      return {
        text:
          size +
          " point" +
          (size === 1 ? "" : "s") +
          " " +
          word +
          " than the previous period.",
        direction: direction,
      };
    }

    const percent = Math.round((Math.abs(diff) / previous) * 100);
    if (!percent) {
      return { text: "Unchanged from the previous period.", direction: "flat" };
    }
    return {
      text: percent + "% " + word + " than the previous period.",
      direction: direction,
    };
  };

  const renderTrendNote = (element, change) => {
    if (!element) return;
    element.textContent = "";

    const arrow = document.createElement("span");
    arrow.className = "rp-stat-trend is-" + change.direction;
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent =
      change.direction === "up" ? "\u25b2" : change.direction === "down" ? "\u25bc" : "\u25cf";

    element.appendChild(arrow);
    element.appendChild(document.createTextNode(" " + change.text));
  };

  const renderSummary = (summary) => {
    state.summary = summary;

    setText(statVerifications, formatNumber(summary.verifications));
    setText(statApproval, formatNumber(summary.approvalRate) + "%");
    setText(statAnchored, formatNumber(summary.anchored));
    setText(statUsers, formatNumber(summary.activeUsers));

    renderTrendNote(
      noteVerifications,
      describeChange(summary.verifications, summary.previous.verifications)
    );
    renderTrendNote(
      noteApproval,
      describeChange(summary.approvalRate, summary.previous.approvalRate, true)
    );
    renderTrendNote(
      noteAnchored,
      describeChange(summary.anchored, summary.previous.anchored)
    );
    renderTrendNote(
      noteUsers,
      describeChange(summary.activeUsers, summary.previous.activeUsers)
    );

    setText(
      metaVerification,
      formatNumber(summary.verifications) +
        " verification" +
        (summary.verifications === 1 ? "" : "s") +
        " \u00b7 " +
        formatNumber(summary.approvalRate) +
        "% approved"
    );
    setText(
      metaDocuments,
      formatNumber(summary.uploaded) +
        " uploaded \u00b7 " +
        formatNumber(summary.anchored) +
        " anchored"
    );
  };

  const renderSummaryError = () => {
    setText(statVerifications, "\u2014");
    setText(statApproval, "\u2014");
    setText(statAnchored, "\u2014");
    setText(statUsers, "\u2014");
    setText(noteVerifications, "Unavailable right now.");
    setText(noteApproval, "Unavailable right now.");
    setText(noteAnchored, "Unavailable right now.");
    setText(noteUsers, "Unavailable right now.");
  };

  const chartLoading = () => {
    if (chartBarsEl) {
      chartBarsEl.textContent = "";
      const empty = document.createElement("p");
      empty.className = "rp-chart-empty";
      empty.textContent = "Loading activity\u2026";
      chartBarsEl.appendChild(empty);
    }
    setText(chartSubEl, "Loading activity\u2026");
    setText(chartCaptionEl, "Loading the reporting period\u2026");
  };

  const renderChart = (activity) => {
    state.activity = activity;

    const items = (activity && activity.items) || [];
    const interval = (activity && activity.interval) === "week" ? "week" : "day";
    const chartLabel =
      (interval === "week" ? "Weekly" : "Daily") +
      " totals \u00b7 " +
      formatLongDate(state.from) +
      " \u2013 " +
      formatLongDate(state.to);

    setText(chartSubEl, chartLabel);

    if (!chartBarsEl) return;
    chartBarsEl.textContent = "";

    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "rp-chart-empty";
      empty.textContent = "No verification activity in this period.";
      chartBarsEl.appendChild(empty);
      setText(chartCaptionEl, "There were no verification checks in the selected period.");
      if (chartEl) {
        chartEl.setAttribute(
          "aria-label",
          "Verification activity chart. No activity in the selected period."
        );
      }
      return;
    }

    let totals = { verified: 0, rejected: 0 };
    let max = 1;
    items.forEach((item) => {
      totals.verified += Number(item.verified) || 0;
      totals.rejected += Number(item.rejected) || 0;
      max = Math.max(max, Number(item.verified) || 0, Number(item.rejected) || 0);
    });

    const labelStep = items.length <= 8 ? 1 : Math.ceil(items.length / 7);

    items.forEach((item, index) => {
      const col = document.createElement("div");
      col.className = "rp-bar-col";
      col.title =
        formatLongDate(item.date) +
        ": " +
        formatNumber(item.verified) +
        " verified, " +
        formatNumber(item.rejected) +
        " rejected";

      const group = document.createElement("div");
      group.className = "rp-bar-group";

      const verified = document.createElement("span");
      verified.className = "rp-bar is-verified";
      const verifiedValue = Number(item.verified) || 0;
      if (verifiedValue) {
        verified.style.height = Math.round((verifiedValue / max) * 100) + "%";
      } else {
        verified.hidden = true;
      }

      const rejected = document.createElement("span");
      rejected.className = "rp-bar is-rejected";
      const rejectedValue = Number(item.rejected) || 0;
      if (rejectedValue) {
        rejected.style.height = Math.round((rejectedValue / max) * 100) + "%";
      } else {
        rejected.hidden = true;
      }

      group.appendChild(verified);
      group.appendChild(rejected);

      const label = document.createElement("span");
      label.className = "rp-bar-label";
      if (index % labelStep !== 0) label.classList.add("is-empty");
      label.textContent = formatShortDay(item.date);

      col.appendChild(group);
      col.appendChild(label);
      chartBarsEl.appendChild(col);
    });

    const caption =
      formatNumber(totals.verified + totals.rejected) +
      " verification" +
      (totals.verified + totals.rejected === 1 ? "" : "s") +
      " recorded: " +
      formatNumber(totals.verified) +
      " approved and " +
      formatNumber(totals.rejected) +
      " rejected.";

    setText(chartCaptionEl, caption);

    if (chartEl) {
      chartEl.setAttribute(
        "aria-label",
        "Verification activity chart from " +
          formatLongDate(state.from) +
          " to " +
          formatLongDate(state.to) +
          ". " +
          caption
      );
    }
  };

  const renderChartError = () => {
    if (chartBarsEl) {
      chartBarsEl.textContent = "";
      const empty = document.createElement("p");
      empty.className = "rp-chart-empty";
      empty.textContent = "Activity could not be loaded.";
      chartBarsEl.appendChild(empty);
    }
    setText(chartSubEl, "Activity unavailable");
    setText(chartCaptionEl, "Refresh the page or try again in a moment.");
    if (chartEl) {
      chartEl.setAttribute(
        "aria-label",
        "Verification activity chart. Data is currently unavailable."
      );
    }
  };

  const updatePeriodLabels = () => {
    const logsSubEl = document.getElementById("rpLogsSub");
    if (logsSubEl) {
      logsSubEl.textContent =
        state.from && state.to
          ? "Every action recorded between " +
            formatLongDate(state.from) +
            " and " +
            formatLongDate(state.to) +
            "."
          : "Every action recorded in the selected period.";
    }
  };

  /* ----------------------------------------------------------
     Audit logs
     ---------------------------------------------------------- */
  const bodyEl = document.getElementById("rpLogsBody");
  const countEl = document.getElementById("rpLogCount");
  const resultEl = document.getElementById("rpLogsResult");
  const pagerEl = document.getElementById("rpLogsPager");
  const labelEl = document.getElementById("rpLogsLabel");
  const prevEl = document.getElementById("rpLogsPrev");
  const nextEl = document.getElementById("rpLogsNext");
  const rowTemplate = document.getElementById("rpLogRowTemplate");

  const searchInput = document.getElementById("rpLogSearch");
  const categoryFilter = document.getElementById("rpCategoryFilter");
  const statusFilter = document.getElementById("rpStatusFilter");
  const resetBtn = document.getElementById("rpLogsReset");

  const filtersActive = () =>
    Boolean(state.search) || state.category !== "all" || state.status !== "all";

  const updateResetVisibility = () => {
    if (resetBtn) resetBtn.hidden = !filtersActive();
  };

  const setLogsLoading = () => {
    if (!bodyEl) return;
    bodyEl.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state";
    cell.colSpan = 6;
    cell.textContent = "Loading activity logs\u2026";
    row.appendChild(cell);
    bodyEl.appendChild(row);
    setText(countEl, "\u2014");
    setText(resultEl, "Loading activity logs\u2026");
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderLogRows = (result) => {
    if (!bodyEl) return;

    const items = result.items || [];
    const total = Number(result.total) || 0;
    const page = Math.max(1, Number(result.page) || 1);
    const pageSize = Math.max(1, Number(result.pageSize) || state.pageSize);
    const pages = Math.max(1, Math.ceil(total / pageSize));

    state.page = page;
    state.pageSize = pageSize;
    state.total = total;
    state.items = items;

    bodyEl.textContent = "";

    if (!items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "dash-state";

      if (filtersActive()) {
        cell.appendChild(document.createTextNode("No log entries match these filters. "));
        const clear = document.createElement("button");
        clear.type = "button";
        clear.className = "rp-inline-btn";
        clear.setAttribute("data-reset", "");
        clear.textContent = "Clear filters";
        cell.appendChild(clear);
      } else {
        cell.textContent = "No activity has been recorded in this period.";
      }

      row.appendChild(cell);
      bodyEl.appendChild(row);
    } else {
      items.forEach((log) => {
        if (!rowTemplate) return;
        const row = rowTemplate.content.firstElementChild.cloneNode(true);

        const timeEl = field(row, "time");
        if (timeEl) {
          timeEl.dateTime = log.timestamp || "";
          timeEl.textContent = formatClock(log.timestamp);
          const day = document.createElement("span");
          day.textContent = formatShortDay(log.timestamp);
          timeEl.appendChild(day);
          timeEl.title = formatDateTime(log.timestamp);
        }

        const avatarEl = field(row, "initials");
        if (avatarEl) avatarEl.textContent = initials(log.actor);

        const actorEl = field(row, "actor");
        if (actorEl) {
          actorEl.textContent = log.actor || "System";
          actorEl.title = log.actorRole
            ? log.actor + " \u00b7 " + roleLabel(log.actorRole)
            : log.actor || "System";
        }

        const actionEl = field(row, "action");
        if (actionEl) {
          actionEl.textContent = actionLabel(log);
          actionEl.title = log.action || actionLabel(log);
        }

        const targetEl = field(row, "target");
        if (targetEl) {
          targetEl.textContent = log.target || log.reference || "\u2014";
          targetEl.title = log.reference || log.target || "";
        }

        const statusEl = field(row, "status");
        if (statusEl) statusEl.classList.add("is-" + (log.status || "success"));
        const statusTextEl = field(row, "statusLabel");
        if (statusTextEl) statusTextEl.textContent = statusLabel(log.status);

        const viewEl = field(row, "view");
        if (viewEl) {
          viewEl.setAttribute("data-log", String(log.id));
          viewEl.setAttribute(
            "aria-label",
            "View details for " + actionLabel(log) + " by " + (log.actor || "System")
          );
        }

        bodyEl.appendChild(row);
      });
    }

    setText(countEl, formatNumber(total));
    setText(
      resultEl,
      total
        ? "Showing " +
            formatNumber((page - 1) * pageSize + 1) +
            "\u2013" +
            formatNumber(Math.min(total, page * pageSize)) +
            " of " +
            formatNumber(total) +
            " log entr" +
            (total === 1 ? "y" : "ies")
        : "No log entries to show"
    );

    if (pagerEl) pagerEl.hidden = pages <= 1;
    setText(labelEl, "Page " + page + " of " + pages);
    if (prevEl) prevEl.disabled = page <= 1;
    if (nextEl) nextEl.disabled = page >= pages;

    syncUrl();
  };

  const renderLogsError = () => {
    if (!bodyEl) return;
    bodyEl.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state is-error";
    cell.textContent = "Activity logs could not be loaded. ";

    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "dash-retry";
    retry.setAttribute("data-retry", "");
    retry.textContent = "Try again";
    cell.appendChild(retry);

    row.appendChild(cell);
    bodyEl.appendChild(row);
    setText(countEl, "0");
    setText(resultEl, "Activity logs are unavailable right now.");
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderHealth = (stats) => {
    state.stats = stats;
    setText(healthTotal, formatNumber(stats.total));
    setText(healthSuccess, formatNumber(stats.success));
    setText(healthWarning, formatNumber(stats.warning));
    setText(healthFailed, formatNumber(stats.failed));

    setText(
      metaAudit,
      formatNumber(stats.total) +
        " entr" +
        (stats.total === 1 ? "y" : "ies") +
        " \u00b7 " +
        formatNumber(stats.success) +
        " successful"
    );
  };

  const renderHealthError = () => {
    setText(healthTotal, "\u2014");
    setText(healthSuccess, "\u2014");
    setText(healthWarning, "\u2014");
    setText(healthFailed, "\u2014");
    setText(metaAudit, "Log health unavailable.");
  };

  const loadLogStats = async () => {
    try {
      const stats = await api.getAuditLogStats({
        from: state.from,
        to: state.to,
      });
      renderHealth(stats);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderHealthError();
    }
  };

  const loadLogs = async (page) => {
    state.page = Math.max(1, Number(page) || 1);
    setLogsLoading();

    try {
      const result = await api.getAuditLogs({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search,
        category: state.category,
        status: state.status,
        from: state.from,
        to: state.to,
      });

      const total = Number(result.total) || 0;
      const pageSize = Math.max(1, Number(result.pageSize) || state.pageSize);
      const pages = Math.max(1, Math.ceil(total / pageSize));

      /* A filter change can leave the current page empty; step back to
         the last page that still has rows. */
      if (!(result.items || []).length && state.page > pages) {
        return loadLogs(pages);
      }

      renderLogRows(result);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderLogsError();
      showAlert("Activity logs could not be loaded. Check your connection and try again.");
    }
  };

  /* ----------------------------------------------------------
     Loading the reporting period
     ---------------------------------------------------------- */
  const loadReports = async () => {
    hideAlert();
    setLoadingNotes();
    chartLoading();
    updatePeriodLabels();

    const range = fallbackPeriod(state.days);
    state.from = range.from;
    state.to = range.to;

    let summary = null;
    let activity = null;

    try {
      const results = await Promise.all([
        api.getReportSummary({ days: state.days }),
        api.getReportActivity({
          days: state.days,
          interval: state.days >= 90 ? "week" : "day",
        }),
      ]);
      summary = results[0];
      activity = results[1];
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderSummaryError();
      renderChartError();
      showAlert("Report totals could not be loaded. Check your connection and try again.");
    }

    if (summary) {
      if (summary.from) state.from = String(summary.from).slice(0, 10);
      if (summary.to) state.to = String(summary.to).slice(0, 10);
      renderSummary(summary);
    }

    if (activity) {
      renderChart(activity);
    }

    updatePeriodLabels();

    loadLogStats();
    loadLogs(state.page);
    syncUrl();
  };

  /* ----------------------------------------------------------
     Search, filters, pagination
     ---------------------------------------------------------- */
  const applyFilters = () => {
    state.page = 1;
    updateResetVisibility();
    hideAlert();
    loadLogs(1);
  };

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        state.search = searchInput.value.trim();
        applyFilters();
      }, 280);
    });
  }

  if (categoryFilter) {
    categoryFilter.addEventListener("change", () => {
      state.category = categoryFilter.value;
      applyFilters();
    });
  }

  if (statusFilter) {
    statusFilter.addEventListener("change", () => {
      state.status = statusFilter.value;
      applyFilters();
    });
  }

  const resetFilters = () => {
    clearTimeout(searchTimer);
    state.search = "";
    state.category = "all";
    state.status = "all";
    if (searchInput) searchInput.value = "";
    if (categoryFilter) categoryFilter.value = "all";
    if (statusFilter) statusFilter.value = "all";
    applyFilters();
  };

  if (resetBtn) resetBtn.addEventListener("click", resetFilters);

  if (prevEl) {
    prevEl.addEventListener("click", () => {
      if (state.page > 1) loadLogs(state.page - 1);
    });
  }

  if (nextEl) {
    nextEl.addEventListener("click", () => {
      if (state.page * state.pageSize < state.total) loadLogs(state.page + 1);
    });
  }

  if (bodyEl) {
    bodyEl.addEventListener("click", (event) => {
      const view = event.target.closest("[data-log]");
      if (view) {
        const id = view.getAttribute("data-log");
        const log = state.items.filter(function (item) {
          return String(item.id) === String(id);
        })[0];
        if (log) openLogDialog(log);
        return;
      }

      if (event.target.closest("[data-retry]")) {
        loadLogs(state.page);
        return;
      }

      if (event.target.closest("[data-reset]")) {
        resetFilters();
      }
    });
  }

  if (rangeSelect) {
    rangeSelect.addEventListener("change", () => {
      const value = Number(rangeSelect.value);
      state.days = [7, 30, 90].indexOf(value) !== -1 ? value : 30;
      state.page = 1;
      syncUrl();
      loadReports();
    });
  }

  if (printBtn) {
    printBtn.addEventListener("click", () => window.print());
  }

  /* ----------------------------------------------------------
     URL state
     ---------------------------------------------------------- */
  const syncUrl = () => {
    const url = new URL(window.location.href);

    if (state.days !== 30) url.searchParams.set("days", String(state.days));
    else url.searchParams.delete("days");

    if (state.search) url.searchParams.set("search", state.search);
    else url.searchParams.delete("search");

    if (state.category !== "all") url.searchParams.set("category", state.category);
    else url.searchParams.delete("category");

    if (state.status !== "all") url.searchParams.set("status", state.status);
    else url.searchParams.delete("status");

    if (state.page > 1) url.searchParams.set("page", String(state.page));
    else url.searchParams.delete("page");

    try {
      window.history.replaceState({}, "", url);
    } catch (error) {
      /* History can be unavailable in sandboxed previews. */
    }
  };

  /* ----------------------------------------------------------
     CSV exports
     ---------------------------------------------------------- */
  const csvCell = (value) => {
    let text = value == null ? "" : String(value);
    /* Stop spreadsheet formulas from being evaluated. */
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };

  const csvRow = (values) => values.map(csvCell).join(",");

  const downloadCsv = (filename, lines) => {
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fileDate = () => new Date().toISOString().slice(0, 10);

  const periodLabel = () =>
    state.from && state.to
      ? formatLongDate(state.from) + " \u2013 " + formatLongDate(state.to)
      : "Selected period";

  const hasReportData = () => Boolean(state.summary && state.activity);

  const requireReportData = () => {
    if (hasReportData()) return true;
    showAlert("The report is still loading. Try again in a moment.");
    return false;
  };

  const setBusy = (button, label, busy) => {
    if (button) button.disabled = busy;
    if (label) label.textContent = busy ? "Exporting\u2026" : "Export report";
  };

  const exportPeriodReport = () => {
    if (!requireReportData() || !exportBtn) return;
    if (exportBtn.disabled) return;

    const summary = state.summary;
    const activity = state.activity;
    const stats = state.stats;

    setBusy(exportBtn, exportLabel, true);

    try {
      const lines = [
        csvRow(["DocuChain period report"]),
        csvRow(["Period", periodLabel()]),
        csvRow(["Generated", formatDateTime(new Date().toISOString())]),
        "",
        csvRow(["Summary", "This period", "Previous period"]),
        csvRow(["Verifications", summary.verifications, summary.previous.verifications]),
        csvRow(["Approved", summary.verified, ""]),
        csvRow(["Rejected", summary.rejected, ""]),
        csvRow(["Pending reviews", summary.pending, ""]),
        csvRow(["Approval rate (%)", summary.approvalRate, summary.previous.approvalRate]),
        csvRow(["Documents uploaded", summary.uploaded, summary.previous.uploaded]),
        csvRow(["Documents anchored", summary.anchored, summary.previous.anchored]),
        csvRow(["Active users", summary.activeUsers, summary.previous.activeUsers]),
        "",
        csvRow(["Activity", "Date", "Verified", "Rejected", "Uploaded", "Anchored"]),
      ];

      activity.items.forEach((item) => {
        lines.push(
          csvRow([
            "",
            item.date,
            item.verified,
            item.rejected,
            item.uploaded,
            item.anchored,
          ])
        );
      });

      if (stats) {
        lines.push("");
        lines.push(csvRow(["Log health", "Entries"]));
        lines.push(csvRow(["Successful", stats.success]));
        lines.push(csvRow(["Warnings", stats.warning]));
        lines.push(csvRow(["Failures", stats.failed]));
        lines.push(csvRow(["Total", stats.total]));
      }

      downloadCsv("docuchain-report-" + fileDate() + ".csv", lines);
      showToast("Period report exported as CSV.");
      announce("Period report exported as CSV.");
    } catch (error) {
      showAlert("The report could not be exported. Please try again.");
    } finally {
      setBusy(exportBtn, exportLabel, false);
    }
  };

  if (exportBtn) exportBtn.addEventListener("click", exportPeriodReport);

  const downloadVerificationReport = () => {
    if (!requireReportData()) return;

    const summary = state.summary;
    const activity = state.activity;
    const lines = [
      csvRow(["DocuChain verification summary"]),
      csvRow(["Period", periodLabel()]),
      csvRow(["Generated", formatDateTime(new Date().toISOString())]),
      "",
      csvRow(["Metric", "This period", "Previous period"]),
      csvRow(["Total verifications", summary.verifications, summary.previous.verifications]),
      csvRow(["Approved", summary.verified, ""]),
      csvRow(["Rejected", summary.rejected, ""]),
      csvRow(["Pending reviews", summary.pending, ""]),
      csvRow(["Approval rate (%)", summary.approvalRate, summary.previous.approvalRate]),
      "",
      csvRow(["Date", "Verified", "Rejected"]),
    ];

    activity.items.forEach((item) => {
      lines.push(csvRow([item.date, item.verified, item.rejected]));
    });

    downloadCsv("docuchain-verification-report-" + fileDate() + ".csv", lines);
    showToast("Verification summary exported as CSV.");
    announce("Verification summary exported as CSV.");
  };

  const downloadDocumentReport = () => {
    if (!requireReportData()) return;

    const summary = state.summary;
    const activity = state.activity;
    const lines = [
      csvRow(["DocuChain document activity"]),
      csvRow(["Period", periodLabel()]),
      csvRow(["Generated", formatDateTime(new Date().toISOString())]),
      "",
      csvRow(["Metric", "This period", "Previous period"]),
      csvRow(["Documents uploaded", summary.uploaded, summary.previous.uploaded]),
      csvRow(["Documents anchored", summary.anchored, summary.previous.anchored]),
      "",
      csvRow(["Date", "Uploaded", "Anchored"]),
    ];

    activity.items.forEach((item) => {
      lines.push(csvRow([item.date, item.uploaded, item.anchored]));
    });

    downloadCsv("docuchain-document-report-" + fileDate() + ".csv", lines);
    showToast("Document activity exported as CSV.");
    announce("Document activity exported as CSV.");
  };

  const collectLogs = async (filters) => {
    const rows = [];
    let page = 1;
    let total = Infinity;
    let guard = 0;

    while (rows.length < total && guard < 25) {
      const result = await api.getAuditLogs({
        page: page,
        pageSize: 200,
        from: state.from,
        to: state.to,
        search: filters.search || "",
        category: filters.category || "all",
        status: filters.status || "all",
      });
      const items = result.items || [];
      rows.push.apply(rows, items);
      total = Number(result.total) || rows.length;
      if (!items.length) break;
      page += 1;
      guard += 1;
    }

    return rows;
  };

  const auditLines = (logs) => {
    const lines = [
      csvRow(["DocuChain audit trail"]),
      csvRow(["Period", periodLabel()]),
      csvRow(["Generated", formatDateTime(new Date().toISOString())]),
      "",
      csvRow([
        "Time",
        "Actor",
        "Role",
        "Action",
        "Category",
        "Target",
        "Reference",
        "Status",
        "IP address",
        "Description",
      ]),
    ];

    logs.forEach((log) => {
      const stamp = log.timestamp ? new Date(log.timestamp) : null;
      lines.push(
        csvRow([
          stamp && !Number.isNaN(stamp.getTime()) ? stamp.toISOString() : "",
          log.actor,
          roleLabel(log.actorRole),
          actionLabel(log),
          categoryLabel(log.category),
          log.target,
          log.reference,
          statusLabel(log.status),
          log.ip,
          log.description,
        ])
      );
    });

    return lines;
  };

  const exportAuditTrail = async (button, label, useFilters) => {
    if (!state.from) return;
    if (button && button.disabled) return;

    const original = label ? label.textContent : "Export logs";
    if (button) button.disabled = true;
    if (label) label.textContent = "Exporting\u2026";
    hideAlert();

    try {
      const logs = await collectLogs(
        useFilters
          ? {
              search: state.search,
              category: state.category,
              status: state.status,
            }
          : {}
      );

      if (!logs.length) {
        showAlert(
          useFilters
            ? "There are no log entries to export with these filters."
            : "There are no log entries to export in this period."
        );
        return;
      }

      downloadCsv("docuchain-audit-trail-" + fileDate() + ".csv", auditLines(logs));
      const message =
        "Exported " +
        formatNumber(logs.length) +
        " log entr" +
        (logs.length === 1 ? "y" : "ies") +
        ".";
      showToast(message);
      announce(message);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("The audit trail could not be exported. Please try again.");
    } finally {
      if (button) button.disabled = false;
      if (label) label.textContent = original;
    }
  };

  const downloadVerificationBtn = document.getElementById("rpDownloadVerification");
  const downloadDocumentsBtn = document.getElementById("rpDownloadDocuments");
  const downloadAuditBtn = document.getElementById("rpDownloadAudit");
  const logsExportBtn = document.getElementById("rpLogsExport");
  const logsExportLabel = document.getElementById("rpLogsExportLabel");

  if (downloadVerificationBtn) {
    downloadVerificationBtn.addEventListener("click", downloadVerificationReport);
  }

  if (downloadDocumentsBtn) {
    downloadDocumentsBtn.addEventListener("click", downloadDocumentReport);
  }

  if (downloadAuditBtn) {
    downloadAuditBtn.addEventListener("click", () => {
      exportAuditTrail(downloadAuditBtn, null, false);
    });
  }

  if (logsExportBtn) {
    logsExportBtn.addEventListener("click", () => {
      exportAuditTrail(logsExportBtn, logsExportLabel, true);
    });
  }

  /* ----------------------------------------------------------
     Log detail dialog
     ---------------------------------------------------------- */
  const dialog = document.getElementById("rpLogDialog");
  const dialogTitle = document.getElementById("rpLogDialogTitle");
  const dialogSub = document.getElementById("rpLogDialogSub");
  const dialogClose = document.getElementById("rpLogDialogClose");
  const dialogDone = document.getElementById("rpDialogDone");
  const dialogCopy = document.getElementById("rpDialogCopy");

  const setDialogText = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  const logDetailsText = (log) =>
    [
      "DocuChain audit entry",
      "Action: " + actionLabel(log),
      "Actor: " + (log.actor || "System"),
      "Role: " + roleLabel(log.actorRole),
      "Time: " + formatDateTime(log.timestamp),
      "Status: " + statusLabel(log.status),
      "Category: " + categoryLabel(log.category),
      "Target: " + (log.target || "\u2014"),
      "Reference: " + (log.reference || "\u2014"),
      "IP address: " + (log.ip || "\u2014"),
      "Details: " + (log.description || "\u2014"),
      "Entry ID: " + (log.id != null ? log.id : "\u2014"),
    ].join("\n");

  const openLogDialog = (log) => {
    if (!dialog || !log) return;
    if (dialog.open) return;

    activeLog = log;

    setText(dialogTitle, actionLabel(log));
    setText(dialogSub, formatDateTime(log.timestamp) + " \u00b7 " + (log.id != null ? log.id : ""));
    setDialogText("rpDialogActor", log.actor || "System");
    setDialogText("rpDialogRole", roleLabel(log.actorRole));
    setDialogText("rpDialogTime", formatDateTime(log.timestamp));
    setDialogText("rpDialogStatus", statusLabel(log.status));
    setDialogText("rpDialogIp", log.ip || "\u2014");
    setDialogText("rpDialogCategory", categoryLabel(log.category));
    setDialogText("rpDialogCode", log.action || "\u2014");
    setDialogText("rpDialogTarget", log.target || "\u2014");
    setDialogText("rpDialogReference", log.reference || "\u2014");
    setDialogText("rpDialogDescription", log.description || "No extra details were recorded.");

    document.body.classList.add("rp-dialog-open");

    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  };

  const closeLogDialog = () => {
    if (!dialog) return;
    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
      document.body.classList.remove("rp-dialog-open");
    }
  };

  const copyText = async (text) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      /* Fall back to a hidden textarea below. */
    }

    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(area);
      return copied;
    } catch (error) {
      return false;
    }
  };

  if (dialog) {
    if (dialogClose) dialogClose.addEventListener("click", closeLogDialog);
    if (dialogDone) dialogDone.addEventListener("click", closeLogDialog);

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeLogDialog();
    });

    dialog.addEventListener("close", () => {
      activeLog = null;
      document.body.classList.remove("rp-dialog-open");
    });

    if (dialogCopy) {
      dialogCopy.addEventListener("click", async () => {
        if (!activeLog) return;
        const copied = await copyText(logDetailsText(activeLog));
        if (copied) {
          showToast("Log details copied.");
          announce("Log details copied to the clipboard.");
        } else {
          showAlert("The details could not be copied. Select the text and copy it manually.");
        }
      });
    }
  }

  /* ----------------------------------------------------------
     Initial state + access check
     ---------------------------------------------------------- */
  const params = new URLSearchParams(window.location.search);
  const initialDays = Number(params.get("days"));
  const initialPage = Number(params.get("page"));
  const initialSearch = String(params.get("search") || "").trim().slice(0, 200);
  const initialCategory = String(params.get("category") || "").toLowerCase();
  const initialStatus = String(params.get("status") || "").toLowerCase();

  if ([7, 30, 90].indexOf(initialDays) !== -1) state.days = initialDays;
  if (Number.isFinite(initialPage) && initialPage > 0) {
    state.page = Math.floor(initialPage);
  }
  if (initialSearch) state.search = initialSearch;
  if (["document", "verification", "account", "auth", "report", "settings"].indexOf(initialCategory) !== -1) {
    state.category = initialCategory;
  }
  if (["success", "warning", "failed"].indexOf(initialStatus) !== -1) {
    state.status = initialStatus;
  }

  if (rangeSelect) rangeSelect.value = String(state.days);
  if (searchInput) searchInput.value = state.search;
  if (categoryFilter) categoryFilter.value = state.category;
  if (statusFilter) statusFilter.value = state.status;

  updateResetVisibility();

  api
    .getCurrentUser()
    .then((user) => {
      if (!user) return redirectToLogin();
      currentUser = user;
      renderUser(user);

      if (!isAdminRole(user.role)) {
        showDenied();
        return;
      }

      hideAlert();
      loadReports();
    })
    .catch((error) => {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("Your account could not be loaded. Please refresh the page.");
    });
});
