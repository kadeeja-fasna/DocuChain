/* ============================================================
   DocuChain dashboard — behaviour
   ------------------------------------------------------------
   Renders the dashboard from DocuChainAPI (js/api.js). Point the
   API at the real backend in js/config.js when it is ready.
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
     Today's date in the welcome banner
     ---------------------------------------------------------- */
  const dateEl = document.getElementById("dashDate");
  if (dateEl) {
    dateEl.textContent = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
  }

  /* ----------------------------------------------------------
     Dropdowns (notifications + account)
     ---------------------------------------------------------- */
  const popovers = [
    {
      button: document.getElementById("dashUserBtn"),
      panel: document.getElementById("dashUserMenu"),
      wrap: document.querySelector(".dash-user"),
    },
    {
      button: document.getElementById("dashBell"),
      panel: document.getElementById("dashNotifPanel"),
      wrap: document.querySelector(".dash-notif"),
    },
  ].filter((item) => item.button && item.panel && item.wrap);

  const closePopovers = () => {
    popovers.forEach(({ button, panel }) => {
      panel.hidden = true;
      button.setAttribute("aria-expanded", "false");
    });
  };

  popovers.forEach(({ button, panel }) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = panel.hidden;
      closePopovers();
      panel.hidden = !willOpen;
      button.setAttribute("aria-expanded", String(willOpen));
    });
  });

  document.addEventListener("click", (event) => {
    if (!popovers.some(({ wrap }) => wrap.contains(event.target))) {
      closePopovers();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closePopovers();
    if (sidebar && sidebar.classList.contains("is-open")) closeSidebar(true);
  });

  /* ----------------------------------------------------------
     Small helpers
     ---------------------------------------------------------- */
  const ICONS = {
    verified:
      '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5L9.5 17 19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pending:
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    shared:
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="6" cy="12" r="2.5" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="6" r="2.5" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="18" r="2.5" stroke="currentColor" stroke-width="1.8"/><path d="M8.3 10.8l7.4-3.6M8.3 13.2l7.4 3.6" stroke="currentColor" stroke-width="1.8"/></svg>',
    rejected:
      '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3L22 20H2L12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9v5M12 17.2v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  const ICON_CLASS = {
    verified: "is-green",
    pending: "is-amber",
    shared: "is-blue",
    rejected: "is-red",
  };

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

  const timeAgo = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const seconds = Math.round((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return "Just now";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return minutes + " min ago";
    const hours = Math.round(minutes / 60);
    if (hours < 24) return hours + " hour" + (hours === 1 ? "" : "s") + " ago";
    const days = Math.round(hours / 24);
    if (days < 7) return days + " day" + (days === 1 ? "" : "s") + " ago";
    return formatDate(value);
  };

  const redirectToLogin = () => {
    const target = config.loginUrl || "login.html";
    window.location.replace(target);
  };

  /* ----------------------------------------------------------
     Auth guard + user identity
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");
  const userWorkspaceEl = document.getElementById("dashUserWorkspace");
  const userAvatarEl = document.getElementById("dashUserAvatar");
  const adminLinkEl = document.getElementById("navAdminLink");

  const ADMIN_ROLES = ["admin", "administrator", "owner", "superadmin", "staff"];
  const canOpenAdmin = (role) => {
    const value = String(role || "").trim().toLowerCase();
    /* An empty role means the backend has not told us yet (or the
       demo is running); the admin page and the server still enforce
       real permissions. */
    return !value || ADMIN_ROLES.indexOf(value) !== -1;
  };

  const renderUser = (user) => {
    if (!user) return;
    if (userNameEl && user.name) userNameEl.textContent = user.name;
    if (userWorkspaceEl && user.workspace) {
      userWorkspaceEl.textContent = user.workspace;
    }
    if (adminLinkEl) adminLinkEl.hidden = !canOpenAdmin(user.role);
    if (userAvatarEl && user.avatarUrl) {
      userAvatarEl.textContent = "";
      const image = document.createElement("img");
      image.src = user.avatarUrl;
      image.alt = "";
      image.decoding = "async";
      userAvatarEl.appendChild(image);
    }
  };

  /* ----------------------------------------------------------
     Summary cards
     ---------------------------------------------------------- */
  const statEls = {
    total: document.getElementById("statTotal"),
    verified: document.getElementById("statVerified"),
    pending: document.getElementById("statPending"),
    shared: document.getElementById("statShared"),
  };

  const setStatsLoading = () => {
    Object.keys(statEls).forEach((key) => {
      if (statEls[key]) statEls[key].textContent = "\u2014";
    });
  };

  const renderStats = (stats) => {
    if (!stats) return;
    Object.keys(statEls).forEach((key) => {
      if (statEls[key]) {
        const value = Number(stats[key]);
        statEls[key].textContent = Number.isFinite(value) ? String(value) : "0";
      }
    });
  };

  const loadStats = async () => {
    try {
      renderStats(await api.getDocumentStats());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      setStatsLoading();
    }
  };

  /* ----------------------------------------------------------
     Documents table
     ---------------------------------------------------------- */
  const rowsEl = document.getElementById("dashDocsBody");
  const rowTemplate = document.getElementById("docRowTemplate");
  const countEl = document.getElementById("dashDocCount");
  const pagerEl = document.getElementById("dashPager");
  const pageLabelEl = document.getElementById("dashPageLabel");
  const prevBtn = document.getElementById("dashPrev");
  const nextBtn = document.getElementById("dashNext");
  const searchInput = document.getElementById("dashSearch");
  const chips = Array.from(document.querySelectorAll(".dash-chip"));
  const pageSize = Math.max(1, Number(config.pageSize) || 8);

  const state = { search: "", status: "all", page: 1 };
  let docsRequestId = 0;
  let searchTimer = null;

  const stateRow = (message, options) => {
    const opts = options || {};
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 4;
    td.className = "dash-state" + (opts.error ? " is-error" : "");
    td.textContent = message;

    if (opts.retry) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "dash-retry";
      retry.textContent = "Try again";
      retry.addEventListener("click", () => loadDocuments());
      td.appendChild(retry);
    }

    tr.appendChild(td);
    return tr;
  };

  const renderDocumentsLoading = () => {
    if (!rowsEl) return;
    rowsEl.replaceChildren(stateRow("Loading documents\u2026"));
    if (countEl) countEl.textContent = "Loading documents\u2026";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderDocumentsError = () => {
    if (!rowsEl) return;
    rowsEl.replaceChildren(
      stateRow("Couldn\u2019t load your documents.", { error: true, retry: true })
    );
    if (countEl) countEl.textContent = "Unable to load documents";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderDocumentRow = (doc) => {
    const row = rowTemplate.content.firstElementChild.cloneNode(true);
    row.dataset.status = doc.status;
    row.dataset.name = doc.name.toLowerCase();

    const nameEl = row.querySelector('[data-field="name"]');
    const metaEl = row.querySelector('[data-field="meta"]');
    const badgeEl = row.querySelector('[data-field="badge"]');
    const dateCell = row.querySelector('[data-field="date"]');
    const linkEl = row.querySelector('[data-field="link"]');

    if (nameEl) nameEl.textContent = doc.name;

    if (metaEl) {
      const parts = [doc.fileType, doc.sizeLabel].filter(Boolean);
      metaEl.textContent = parts.join(" \u00b7 ");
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
    if (!rowsEl) return;
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const currentPage = Number(result.page) || state.page;
    const currentSize = Number(result.pageSize) || pageSize;
    const totalPages = Math.max(1, Math.ceil(total / currentSize));

    if (!items.length) {
      const hasFilters = state.search || state.status !== "all";
      rowsEl.replaceChildren(
        stateRow(
          hasFilters
            ? "No documents match your search or filter."
            : "You haven\u2019t uploaded any documents yet."
        )
      );
    } else {
      const fragment = document.createDocumentFragment();
      items.forEach((doc) => fragment.appendChild(renderDocumentRow(doc)));
      rowsEl.replaceChildren(fragment);
    }

    if (countEl) {
      if (!total) {
        countEl.textContent = "No documents";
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

  async function loadDocuments() {
    const requestId = ++docsRequestId;
    renderDocumentsLoading();

    try {
      const result = await api.getDocuments({
        search: state.search,
        status: state.status,
        page: state.page,
        pageSize,
      });
      if (requestId !== docsRequestId) return;

      const totalPages = Math.max(
        1,
        Math.ceil((Number(result.total) || 0) / (Number(result.pageSize) || pageSize))
      );
      if (state.page > totalPages) {
        state.page = totalPages;
        return loadDocuments();
      }

      renderDocuments(result);
    } catch (error) {
      if (requestId !== docsRequestId) return;
      if (api.isAuthError(error)) return redirectToLogin();
      renderDocumentsError();
    }
  }

  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      state.status = chip.dataset.filter || "all";
      state.page = 1;
      chips.forEach((item) => {
        const isActive = item === chip;
        item.classList.toggle("is-active", isActive);
        item.setAttribute("aria-pressed", String(isActive));
      });
      loadDocuments();
    });
  });

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        state.search = searchInput.value.trim();
        state.page = 1;
        loadDocuments();
      }, Math.max(0, Number(config.searchDebounce) || 0));
    });
  }

  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      if (state.page <= 1) return;
      state.page -= 1;
      loadDocuments();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      state.page += 1;
      loadDocuments();
    });
  }

  /* ----------------------------------------------------------
     Notifications
     ---------------------------------------------------------- */
  const notifListEl = document.getElementById("dashNotifList");
  const notifDot = document.getElementById("dashNotifDot");
  const markReadBtn = document.getElementById("dashMarkRead");
  let notifications = [];

  const setNotifDot = (hasUnread) => {
    if (!notifDot) return;
    notifDot.hidden = !hasUnread;
  };

  const buildNotifItem = (item) => {
    const type = ICON_CLASS[item.type] ? item.type : "pending";
    const wrap = document.createElement("div");
    wrap.className = "dash-notif-item";

    const icon = document.createElement("span");
    icon.className = "dash-notif-icon " + ICON_CLASS[type];
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = ICONS[type];

    const content = document.createElement("div");
    const text = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = item.documentName;
    text.appendChild(name);
    text.appendChild(document.createTextNode(" " + item.message));

    const time = document.createElement("time");
    time.textContent = item.timeLabel || timeAgo(item.createdAt);

    content.appendChild(text);
    if (time.textContent) content.appendChild(time);
    wrap.appendChild(icon);
    wrap.appendChild(content);
    return wrap;
  };

  const renderNotifications = (list) => {
    notifications = list || [];
    if (!notifListEl) return;
    notifListEl.replaceChildren();

    if (!notifications.length) {
      const empty = document.createElement("p");
      empty.className = "dash-notif-empty";
      empty.textContent = "You have no notifications yet.";
      notifListEl.appendChild(empty);
    } else {
      const fragment = document.createDocumentFragment();
      notifications.forEach((item) => fragment.appendChild(buildNotifItem(item)));
      notifListEl.appendChild(fragment);
    }

    const hasUnread = notifications.some((item) => !item.read);
    setNotifDot(hasUnread);
    if (markReadBtn) {
      markReadBtn.disabled = !hasUnread;
      markReadBtn.textContent = hasUnread ? "Mark all read" : "All read";
    }
  };

  const loadNotifications = async () => {
    try {
      renderNotifications(await api.getNotifications());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (notifListEl) {
        notifListEl.replaceChildren();
        const empty = document.createElement("p");
        empty.className = "dash-notif-empty";
        empty.textContent = "Couldn\u2019t load notifications.";
        notifListEl.appendChild(empty);
      }
      setNotifDot(false);
    }
  };

  if (markReadBtn) {
    markReadBtn.addEventListener("click", async () => {
      if (markReadBtn.disabled) return;
      markReadBtn.disabled = true;
      try {
        await api.markNotificationsRead();
        notifications = notifications.map((item) => ({ ...item, read: true }));
        renderNotifications(notifications);
      } catch (error) {
        if (api.isAuthError(error)) return redirectToLogin();
        markReadBtn.disabled = false;
      }
    });
  }

  /* ----------------------------------------------------------
     Verification activity
     ---------------------------------------------------------- */
  const activityEl = document.getElementById("dashActivityList");

  const buildActivityItem = (item) => {
    const type = ICON_CLASS[item.type] ? item.type : "pending";
    const li = document.createElement("li");
    li.className = "dash-activity-item";

    const icon = document.createElement("span");
    icon.className = "dash-activity-icon " + ICON_CLASS[type];
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = ICONS[type];

    const bodyEl = document.createElement("div");
    bodyEl.className = "dash-activity-body";

    const text = document.createElement("p");
    const name = document.createElement("strong");
    name.textContent = item.documentName;
    text.appendChild(name);
    text.appendChild(document.createTextNode(" " + item.message));

    const time = document.createElement("span");
    time.className = "dash-activity-time";
    time.textContent = item.timeLabel || timeAgo(item.createdAt);

    bodyEl.appendChild(text);
    if (time.textContent) bodyEl.appendChild(time);
    li.appendChild(icon);
    li.appendChild(bodyEl);
    return li;
  };

  const renderActivity = (list) => {
    if (!activityEl) return;
    activityEl.replaceChildren();
    const items = list || [];

    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "dash-activity-empty";
      empty.textContent = "No verification activity yet.";
      activityEl.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach((item) => fragment.appendChild(buildActivityItem(item)));
    activityEl.appendChild(fragment);
  };

  const loadActivity = async () => {
    try {
      renderActivity(await api.getActivity());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (activityEl) {
        activityEl.replaceChildren();
        const empty = document.createElement("li");
        empty.className = "dash-activity-empty";
        empty.textContent = "Couldn\u2019t load activity.";
        activityEl.appendChild(empty);
      }
    }
  };

  /* ----------------------------------------------------------
     Sign out
     ---------------------------------------------------------- */
  const signOutEl = document.getElementById("dashSignOut");
  if (signOutEl) {
    signOutEl.addEventListener("click", async (event) => {
      event.preventDefault();
      try {
        await api.logout();
      } finally {
        window.location.replace(config.logoutUrl || config.loginUrl || "login.html");
      }
    });
  }

  /* ----------------------------------------------------------
     Start
     ---------------------------------------------------------- */
  const start = async () => {
    setStatsLoading();
    renderDocumentsLoading();

    try {
      renderUser(await api.getCurrentUser());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      /* Non-auth failure: keep the generic account label and let the
         individual sections show their own error states. */
    }

    loadStats();
    loadDocuments();
    loadNotifications();
    loadActivity();
  };

  start();
});
