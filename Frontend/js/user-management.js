/* ============================================================
   DocuChain — User management
   ------------------------------------------------------------
   Admin directory for accounts: search, role/status filters,
   pagination, CSV export, and a dialog that changes a user's
   role or account status. Data comes from the admin helpers in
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

  const state = {
    page: 1,
    pageSize: 8,
    total: 0,
    items: [],
    search: "",
    role: "all",
    status: "all",
    deepLinkUser: "",
    deepLinkHandled: false,
  };

  let currentUser = null;
  let activeUser = null;
  let initialRole = "";
  let initialStatus = "";
  let editingSelf = false;
  let searchTimer = null;
  let toastTimer = null;

  const numberFormat = new Intl.NumberFormat("en-GB");

  const formatNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? numberFormat.format(number) : "0";
  };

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
    if (!value) return "Never";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Never";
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

  const ROLE_LABELS = {
    admin: "Administrator",
    administrator: "Administrator",
    owner: "Owner",
    superadmin: "Super admin",
    staff: "Staff",
    reviewer: "Reviewer",
    member: "Member",
  };

  const ADMIN_ROLE_VALUES = ["admin", "administrator", "owner", "superadmin", "staff"];

  const isAdminRole = (role) => {
    const value = String(role || "").trim().toLowerCase();
    /* An empty role means the backend has not told us yet (or the
       demo is running); the backend still enforces every request. */
    return !value || ADMIN_ROLE_VALUES.indexOf(value) !== -1;
  };

  const roleClass = (role) => {
    const value = String(role || "").toLowerCase();
    if (ADMIN_ROLE_VALUES.indexOf(value) !== -1) return "is-admin";
    if (value === "reviewer") return "is-reviewer";
    return "is-member";
  };

  const roleLabel = (role) => {
    const value = String(role || "").toLowerCase();
    return ROLE_LABELS[value] || capitalize(value) || "Member";
  };

  const roleSelectValue = (role) => {
    const value = String(role || "").toLowerCase();
    if (ADMIN_ROLE_VALUES.indexOf(value) !== -1) return "admin";
    if (value === "reviewer") return "reviewer";
    return "member";
  };

  const ROLE_HINTS = {
    member: "Can upload documents, run verifications and manage their own library.",
    reviewer: "Can open the review queue and approve or reject verification requests.",
    admin: "Full access to accounts, reviews, reports and platform settings.",
  };

  const STATUS_HINTS = {
    active: "The account can sign in and use DocuChain normally.",
    invited: "The invitation is pending; the account exists but is not active yet.",
    suspended: "Sign-in is blocked. The account's existing documents stay in place.",
  };

  const field = (root, name) => root.querySelector('[data-field="' + name + '"]');

  const announce = (message) => {
    const live = document.getElementById("umLive");
    if (live) live.textContent = message;
  };

  /* ----------------------------------------------------------
     Alert + toast
     ---------------------------------------------------------- */
  const alertEl = document.getElementById("umAlert");

  const showAlert = (message) => {
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.hidden = false;
  };

  const hideAlert = () => {
    if (alertEl) alertEl.hidden = true;
  };

  const toastEl = document.getElementById("umToast");
  const toastTextEl = document.getElementById("umToastText");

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

  /* ----------------------------------------------------------
     Directory elements
     ---------------------------------------------------------- */
  const deniedEl = document.getElementById("umDenied");
  const contentEl = document.getElementById("umContent");
  const bodyEl = document.getElementById("umBody");
  const countEl = document.getElementById("umCount");
  const noteEl = document.getElementById("umNote");
  const resultEl = document.getElementById("umResult");
  const pagerEl = document.getElementById("umPager");
  const labelEl = document.getElementById("umLabel");
  const prevEl = document.getElementById("umPrev");
  const nextEl = document.getElementById("umNext");
  const rowTemplate = document.getElementById("umUserRowTemplate");

  const searchInput = document.getElementById("umSearchInput");
  const roleFilter = document.getElementById("umRoleFilter");
  const statusFilter = document.getElementById("umStatusFilter");
  const resetBtn = document.getElementById("umReset");
  const exportBtn = document.getElementById("umExport");
  const exportLabel = document.getElementById("umExportLabel");

  const showDenied = () => {
    hideAlert();
    if (deniedEl) deniedEl.hidden = false;
    if (contentEl) contentEl.hidden = true;
    announce("Administrator access is required for this page.");
  };

  const filtersActive = () =>
    Boolean(state.search) || state.role !== "all" || state.status !== "all";

  const updateResetVisibility = () => {
    if (resetBtn) resetBtn.hidden = !filtersActive();
  };

  /* ----------------------------------------------------------
     Table rendering
     ---------------------------------------------------------- */
  const setLoading = () => {
    if (!bodyEl) return;
    bodyEl.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state";
    cell.colSpan = 6;
    cell.textContent = "Loading accounts\u2026";
    row.appendChild(cell);
    bodyEl.appendChild(row);
    if (countEl) countEl.textContent = "\u2014";
    if (resultEl) resultEl.textContent = "Loading accounts\u2026";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderEmpty = () => {
    if (!bodyEl) return;
    bodyEl.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state";

    if (filtersActive()) {
      cell.appendChild(document.createTextNode("No accounts match these filters. "));
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "um-inline-btn";
      clear.setAttribute("data-reset", "");
      clear.textContent = "Clear filters";
      cell.appendChild(clear);
    } else {
      cell.textContent = "No accounts yet.";
    }

    row.appendChild(cell);
    bodyEl.appendChild(row);
  };

  const renderError = () => {
    if (!bodyEl) return;
    bodyEl.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state is-error";
    cell.textContent = "Accounts could not be loaded. ";

    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "dash-retry";
    retry.setAttribute("data-retry", "");
    retry.textContent = "Try again";
    cell.appendChild(retry);

    row.appendChild(cell);
    bodyEl.appendChild(row);
    if (countEl) countEl.textContent = "0";
    if (resultEl) resultEl.textContent = "Accounts are unavailable right now.";
    if (pagerEl) pagerEl.hidden = true;
  };

  const renderRows = (result) => {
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
      renderEmpty();
    } else {
      items.forEach((user) => {
        if (!rowTemplate) return;
        const row = rowTemplate.content.firstElementChild.cloneNode(true);

        const avatar = field(row, "initials");
        if (avatar) avatar.textContent = initials(user.name);

        const nameEl = field(row, "name");
        if (nameEl) nameEl.textContent = user.name;

        const emailEl = field(row, "email");
        if (emailEl) emailEl.textContent = user.email || "No email on file";

        const roleEl = field(row, "role");
        if (roleEl) {
          roleEl.textContent = roleLabel(user.role);
          roleEl.classList.add(roleClass(user.role));
        }

        const docsEl = field(row, "documents");
        if (docsEl) docsEl.textContent = formatNumber(user.documents);

        const statusEl = field(row, "status");
        if (statusEl) statusEl.classList.add("is-" + (user.status || "active"));
        const statusLabel = field(row, "statusLabel");
        if (statusLabel) statusLabel.textContent = capitalize(user.status || "active");

        const lastActiveEl = field(row, "lastActive");
        if (lastActiveEl) {
          lastActiveEl.dateTime = user.lastActiveAt || "";
          lastActiveEl.textContent = timeAgo(user.lastActiveAt);
          lastActiveEl.title = user.lastActiveAt
            ? formatDate(user.lastActiveAt)
            : "No activity recorded";
        }

        const manage = field(row, "manage");
        if (manage) {
          manage.setAttribute("data-id", String(user.id));
          manage.setAttribute("aria-label", "Manage account for " + user.name);
        }

        bodyEl.appendChild(row);
      });
    }

    if (countEl) countEl.textContent = formatNumber(total);
    if (noteEl) noteEl.textContent = filtersActive() ? "Filtered results" : "Newest first";
    if (resultEl) {
      resultEl.textContent = total
        ? "Showing " +
          formatNumber((page - 1) * pageSize + 1) +
          "\u2013" +
          formatNumber(Math.min(total, page * pageSize)) +
          " of " +
          formatNumber(total) +
          " accounts"
        : "No accounts to show";
    }

    if (pagerEl) pagerEl.hidden = pages <= 1;
    if (labelEl) labelEl.textContent = "Page " + page + " of " + pages;
    if (prevEl) prevEl.disabled = page <= 1;
    if (nextEl) nextEl.disabled = page >= pages;
  };

  /* ----------------------------------------------------------
     Manage dialog
     ---------------------------------------------------------- */
  const dialog = document.getElementById("umDialog");
  const dialogForm = document.getElementById("umDialogForm");
  const dialogClose = document.getElementById("umDialogClose");
  const dialogCancel = document.getElementById("umDialogCancel");
  const dialogSave = document.getElementById("umDialogSave");
  const dialogError = document.getElementById("umDialogError");
  const dialogTitle = document.getElementById("umDialogTitle");
  const dialogAvatar = document.getElementById("umDialogAvatar");
  const dialogEmail = document.getElementById("umDialogEmail");
  const dialogJoined = document.getElementById("umDialogJoined");
  const dialogDocs = document.getElementById("umDialogDocs");
  const dialogActive = document.getElementById("umDialogActive");
  const dialogSelf = document.getElementById("umDialogSelf");
  const roleSelect = document.getElementById("umDialogRole");
  const statusSelect = document.getElementById("umDialogStatus");
  const roleHint = document.getElementById("umRoleHint");
  const statusHint = document.getElementById("umStatusHint");

  const isSelf = (user) => {
    if (!currentUser || !user) return false;
    if (
      currentUser.id != null &&
      user.id != null &&
      String(currentUser.id) === String(user.id)
    ) {
      return true;
    }
    const mine = String(currentUser.email || "").trim().toLowerCase();
    const theirs = String(user.email || "").trim().toLowerCase();
    return Boolean(mine) && mine === theirs;
  };

  const updateHints = () => {
    if (roleHint) roleHint.textContent = ROLE_HINTS[roleSelect.value] || "";
    if (statusHint) statusHint.textContent = STATUS_HINTS[statusSelect.value] || "";
  };

  const updateSaveState = () => {
    if (!dialogSave) return;
    const changed =
      !editingSelf &&
      (roleSelect.value !== initialRole || statusSelect.value !== initialStatus);
    dialogSave.disabled = !changed;
  };

  const clearDialogError = () => {
    if (!dialogError) return;
    dialogError.textContent = "";
    dialogError.hidden = true;
  };

  const showDialogError = (message) => {
    if (!dialogError) return;
    dialogError.textContent = message;
    dialogError.hidden = false;
  };

  const openDialog = (user) => {
    if (!dialog || !user) return;
    if (dialog.open) return;

    activeUser = user;
    editingSelf = isSelf(user);

    if (dialogAvatar) dialogAvatar.textContent = initials(user.name);
    if (dialogTitle) dialogTitle.textContent = user.name || "Account";
    if (dialogEmail) dialogEmail.textContent = user.email || "No email on file";
    if (dialogJoined) dialogJoined.textContent = formatDate(user.joinedAt);
    if (dialogDocs) dialogDocs.textContent = formatNumber(user.documents);
    if (dialogActive) dialogActive.textContent = timeAgo(user.lastActiveAt);

    initialRole = roleSelectValue(user.role);
    roleSelect.value = initialRole;

    initialStatus = user.status || "active";
    statusSelect.value = initialStatus;

    if (dialogSelf) dialogSelf.hidden = !editingSelf;
    roleSelect.disabled = editingSelf;
    statusSelect.disabled = editingSelf;

    clearDialogError();
    updateHints();
    updateSaveState();

    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  };

  const closeDialog = () => {
    if (!dialog) return;
    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  };

  if (dialog) {
    if (dialogClose) dialogClose.addEventListener("click", closeDialog);
    if (dialogCancel) dialogCancel.addEventListener("click", closeDialog);

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) closeDialog();
    });

    dialog.addEventListener("close", () => {
      activeUser = null;
      editingSelf = false;
      clearDialogError();
    });

    roleSelect.addEventListener("change", () => {
      updateHints();
      updateSaveState();
    });

    statusSelect.addEventListener("change", () => {
      updateHints();
      updateSaveState();
    });
  }

  if (dialogForm) {
    dialogForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activeUser || editingSelf || !dialogSave) return;

      const patch = {};
      if (roleSelect.value !== initialRole) patch.role = roleSelect.value;
      if (statusSelect.value !== initialStatus) patch.status = statusSelect.value;

      if (!Object.keys(patch).length) {
        closeDialog();
        return;
      }

      const target = activeUser;
      const originalLabel = dialogSave.textContent;
      dialogSave.disabled = true;
      dialogSave.textContent = "Saving\u2026";
      clearDialogError();

      try {
        await api.updateAdminUser(target.id, patch);
        closeDialog();
        const message = "Saved changes for " + target.name + ".";
        showToast(message);
        announce(message);
        hideAlert();
        await loadUsers(state.page);
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        const message =
          error && error.status === 409
            ? "This account was changed by someone else. Reload the list and try again."
            : (error && error.message) || "Changes could not be saved. Please try again.";
        showDialogError(message);
      } finally {
        dialogSave.textContent = originalLabel;
        updateSaveState();
      }
    });
  }

  /* ----------------------------------------------------------
     Data loading
     ---------------------------------------------------------- */
  const loadUsers = async (page) => {
    state.page = Math.max(1, Number(page) || 1);
    setLoading();

    try {
      const result = await api.getAdminUsers({
        page: state.page,
        pageSize: state.pageSize,
        search: state.search,
        role: state.role,
        status: state.status,
      });

      const total = Number(result.total) || 0;
      const pageSize = Math.max(1, Number(result.pageSize) || state.pageSize);
      const pages = Math.max(1, Math.ceil(total / pageSize));

      /* A filter change or a role update can leave the current page
         empty; step back to the last page that has rows. */
      if (!result.items.length && state.page > pages) {
        return loadUsers(pages);
      }

      renderRows(result);
      updateResetVisibility();
      hideAlert();

      if (state.deepLinkUser && !state.deepLinkHandled) {
        state.deepLinkHandled = true;
        const target = (result.items || []).filter(function (user) {
          return String(user.id) === String(state.deepLinkUser);
        })[0];

        if (target) {
          openDialog(target);
          const url = new URL(window.location.href);
          url.searchParams.delete("user");
          window.history.replaceState({}, "", url);
        }
      }
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      renderError();
      showAlert("Accounts could not be loaded. Check your connection and try again.");
    }
  };

  /* ----------------------------------------------------------
     Search + filters
     ---------------------------------------------------------- */
  const applyFilters = () => {
    state.page = 1;
    updateResetVisibility();
    loadUsers(1);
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

  if (roleFilter) {
    roleFilter.addEventListener("change", () => {
      state.role = roleFilter.value;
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
    state.role = "all";
    state.status = "all";
    if (searchInput) searchInput.value = "";
    if (roleFilter) roleFilter.value = "all";
    if (statusFilter) statusFilter.value = "all";
    hideAlert();
    applyFilters();
  };

  if (resetBtn) resetBtn.addEventListener("click", resetFilters);

  if (prevEl) {
    prevEl.addEventListener("click", () => {
      if (state.page > 1) loadUsers(state.page - 1);
    });
  }

  if (nextEl) {
    nextEl.addEventListener("click", () => {
      if (state.page * state.pageSize < state.total) loadUsers(state.page + 1);
    });
  }

  if (bodyEl) {
    bodyEl.addEventListener("click", (event) => {
      const manage = event.target.closest("[data-manage]");
      if (manage) {
        const id = manage.getAttribute("data-id");
        const user = state.items.filter(function (item) {
          return String(item.id) === String(id);
        })[0];
        if (user) openDialog(user);
        return;
      }

      if (event.target.closest("[data-retry]")) {
        loadUsers(state.page);
        return;
      }

      if (event.target.closest("[data-reset]")) {
        resetFilters();
      }
    });
  }

  /* ----------------------------------------------------------
     CSV export
     ---------------------------------------------------------- */
  const csvCell = (value) => {
    let text = value == null ? "" : String(value);
    /* Stop spreadsheet formulas from being evaluated. */
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  };

  const exportCsv = async () => {
    if (!exportBtn || exportBtn.disabled) return;

    const originalLabel = exportLabel ? exportLabel.textContent : "Export CSV";
    exportBtn.disabled = true;
    if (exportLabel) exportLabel.textContent = "Exporting\u2026";
    hideAlert();

    try {
      const rows = [];
      const pageSize = 200;
      let page = 1;
      let total = Infinity;
      let guard = 0;

      while (rows.length < total && guard < 50) {
        const result = await api.getAdminUsers({
          page: page,
          pageSize: pageSize,
          search: state.search,
          role: state.role,
          status: state.status,
        });
        const items = result.items || [];
        rows.push.apply(rows, items);
        total = Number(result.total) || rows.length;
        if (!items.length) break;
        page += 1;
        guard += 1;
      }

      if (!rows.length) {
        showAlert("There are no accounts to export with these filters.");
        return;
      }

      const lines = [
        ["Name", "Email", "Role", "Status", "Documents", "Joined", "Last active"]
          .map(csvCell)
          .join(","),
      ];

      rows.forEach((user) => {
        lines.push(
          [
            user.name,
            user.email,
            user.role,
            user.status,
            user.documents,
            user.joinedAt || "",
            user.lastActiveAt || "",
          ]
            .map(csvCell)
            .join(",")
        );
      });

      const blob = new Blob(["\ufeff" + lines.join("\r\n")], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "docuchain-users-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      const message =
        "Exported " + formatNumber(rows.length) + " account" + (rows.length === 1 ? "" : "s") + ".";
      showToast(message);
      announce(message);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("The export could not be created. Please try again.");
    } finally {
      exportBtn.disabled = false;
      if (exportLabel) exportLabel.textContent = originalLabel;
    }
  };

  if (exportBtn) exportBtn.addEventListener("click", exportCsv);

  /* ----------------------------------------------------------
     Initial state + access check
     ---------------------------------------------------------- */
  const params = new URLSearchParams(window.location.search);
  const initialSearch = String(params.get("search") || "").trim();
  const deepLinkUser = String(params.get("user") || "").trim();

  if (initialSearch) {
    state.search = initialSearch;
    if (searchInput) searchInput.value = initialSearch;
  }

  if (deepLinkUser) state.deepLinkUser = deepLinkUser;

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
      loadUsers(1);
    })
    .catch((error) => {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      showAlert("Your account could not be loaded. Please refresh the page.");
    });
});
