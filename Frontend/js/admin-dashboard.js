/* ============================================================
   DocuChain — Admin overview
   ------------------------------------------------------------
   Handles the admin page chrome (sign-out, live region) and
   renders the overview: platform stats, new-account growth,
   newest accounts, the verification review queue and recent
   admin activity. Data comes from the admin helpers in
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
    users: { page: 1, pageSize: 6, total: 0, search: "" },
    queueTotal: 0,
  };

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
    reviewer: "Reviewer",
    member: "Member",
    staff: "Staff",
  };

  const isAdminRole = (role) => {
    const value = String(role || "").trim().toLowerCase();
    /* An empty role means the backend has not told us yet (or the
       demo is running); the backend still enforces every request. */
    return !value || ["admin", "administrator", "owner", "superadmin", "staff"].indexOf(value) !== -1;
  };

  const announce = (message) => {
    const live = document.getElementById("admLive");
    if (live) live.textContent = message;
  };

  const alertEl = document.getElementById("admAlert");

  const showAlert = (message) => {
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.hidden = false;
  };

  const hideAlert = () => {
    if (alertEl) alertEl.hidden = true;
  };

  const field = (root, name) => root.querySelector('[data-field="' + name + '"]');

  /* ----------------------------------------------------------
     Date + account details
     ---------------------------------------------------------- */
  const dateEl = document.getElementById("admDate");
  if (dateEl) {
    dateEl.textContent = new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
  }

  const userNameEl = document.getElementById("dashUserName");
  const userAvatarEl = document.getElementById("dashUserAvatar");

  const renderUser = (user) => {
    if (!user) return;
    if (userNameEl && user.name) userNameEl.textContent = user.name;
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
     Sign out
     ---------------------------------------------------------- */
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
     Summary stats
     ---------------------------------------------------------- */
  const statEls = {
    users: document.getElementById("admStatUsers"),
    documents: document.getElementById("admStatDocuments"),
    pending: document.getElementById("admStatPending"),
    checks: document.getElementById("admStatChecks"),
  };

  const noteEls = {
    users: document.getElementById("admNoteUsers"),
    documents: document.getElementById("admNoteDocuments"),
    pending: document.getElementById("admNotePending"),
    checks: document.getElementById("admNoteChecks"),
  };

  const renderStats = (stats) => {
    if (!stats) return;
    if (statEls.users) statEls.users.textContent = formatNumber(stats.users);
    if (statEls.documents) statEls.documents.textContent = formatNumber(stats.documents);
    if (statEls.pending) statEls.pending.textContent = formatNumber(stats.pending);
    if (statEls.checks) statEls.checks.textContent = formatNumber(stats.verifications);

    if (noteEls.users) {
      noteEls.users.textContent = stats.newUsers
        ? "+" + formatNumber(stats.newUsers) + " joined this month"
        : "Registered across all workspaces";
    }
    if (noteEls.documents) {
      noteEls.documents.textContent = "Across every workspace";
    }
    if (noteEls.pending) {
      noteEls.pending.textContent = stats.pending
        ? "Waiting for an administrator"
        : "Queue is clear";
    }
    if (noteEls.checks) {
      noteEls.checks.textContent = stats.verifiedRate
        ? stats.verifiedRate + "% matched a stored record"
        : "Verification runs on the platform";
    }
  };

  const loadStats = async () => {
    try {
      renderStats(await api.getAdminStats());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      showAlert("Statistics could not be loaded. Please refresh the page.");
    }
  };

  /* ----------------------------------------------------------
     Growth chart
     ---------------------------------------------------------- */
  const chartEl = document.getElementById("admChart");
  const chartBarsEl = document.getElementById("admChartBars");
  const chartCaptionEl = document.getElementById("admChartCaption");

  const renderGrowth = (items) => {
    if (!chartBarsEl) return;
    chartBarsEl.textContent = "";

    const list = Array.isArray(items) ? items : [];
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "adm-empty";
      empty.textContent = "No account growth recorded yet.";
      chartBarsEl.appendChild(empty);
      return;
    }

    const max = Math.max.apply(
      null,
      list.map((item) => Number(item.value) || 0).concat([1])
    );

    list.forEach((item) => {
      const value = Number(item.value) || 0;
      const col = document.createElement("div");
      col.className = "adm-bar-col";

      const valueEl = document.createElement("span");
      valueEl.className = "adm-bar-value";
      valueEl.textContent = formatNumber(value);

      const track = document.createElement("div");
      track.className = "adm-bar-track";

      const bar = document.createElement("div");
      bar.className = "adm-bar";
      bar.style.height = Math.max(4, Math.round((value / max) * 100)) + "%";
      track.appendChild(bar);

      const labelEl = document.createElement("span");
      labelEl.className = "adm-bar-label";
      labelEl.textContent = item.month;

      col.appendChild(valueEl);
      col.appendChild(track);
      col.appendChild(labelEl);
      chartBarsEl.appendChild(col);
    });

    if (chartEl) {
      chartEl.setAttribute(
        "aria-label",
        "New accounts per month: " +
          list
            .map((item) => item.month + " " + (Number(item.value) || 0))
            .join(", ")
      );
    }

    const latest = list[list.length - 1];
    if (chartCaptionEl && latest) {
      chartCaptionEl.textContent =
        formatNumber(latest.value) +
        " new accounts in " +
        latest.month +
        " · " +
        formatNumber(list.reduce((sum, item) => sum + (Number(item.value) || 0), 0)) +
        " over six months.";
    }
  };

  const loadGrowth = async () => {
    try {
      renderGrowth(await api.getAdminGrowth());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (chartBarsEl) {
        chartBarsEl.textContent = "";
        const empty = document.createElement("p");
        empty.className = "adm-empty";
        empty.textContent = "Growth data is unavailable right now.";
        chartBarsEl.appendChild(empty);
      }
    }
  };

  /* ----------------------------------------------------------
     Newest accounts
     ---------------------------------------------------------- */
  const usersBody = document.getElementById("admUsersBody");
  const usersCountEl = document.getElementById("admUsersCount");
  const usersPager = document.getElementById("admUsersPager");
  const usersLabel = document.getElementById("admUsersLabel");
  const usersPrev = document.getElementById("admUsersPrev");
  const usersNext = document.getElementById("admUsersNext");
  const userRowTemplate = document.getElementById("admUserRowTemplate");

  const setUsersLoading = () => {
    if (!usersBody) return;
    usersBody.textContent = "";
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.className = "dash-state";
    cell.colSpan = 6;
    cell.textContent = "Loading accounts\u2026";
    row.appendChild(cell);
    usersBody.appendChild(row);
    if (usersCountEl) usersCountEl.textContent = "Loading accounts\u2026";
    if (usersPager) usersPager.hidden = true;
  };

  const renderUsers = (result) => {
    if (!usersBody) return;
    const items = result.items || [];
    const total = Number(result.total) || 0;
    const page = Number(result.page) || 1;
    const pageSize = Number(result.pageSize) || state.users.pageSize;
    const pages = Math.max(1, Math.ceil(total / pageSize));

    state.users.page = page;
    state.users.total = total;

    usersBody.textContent = "";

    if (!items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.className = "dash-state";
      cell.colSpan = 6;
      cell.textContent = state.users.search
        ? "No accounts match \u201c" + state.users.search + "\u201d."
        : "No accounts yet.";
      row.appendChild(cell);
      usersBody.appendChild(row);
    } else {
      items.forEach((user) => {
        if (!userRowTemplate) return;
        const row = userRowTemplate.content.firstElementChild.cloneNode(true);

        const avatar = field(row, "initials");
        if (avatar) avatar.textContent = initials(user.name);

        const nameEl = field(row, "name");
        if (nameEl) nameEl.textContent = user.name;

        const emailEl = field(row, "email");
        if (emailEl) emailEl.textContent = user.email;

        const roleEl = field(row, "role");
        if (roleEl) {
          roleEl.textContent = ROLE_LABELS[user.role] || capitalize(user.role);
          roleEl.classList.add(
            ["admin", "reviewer", "member"].indexOf(user.role) !== -1
              ? "is-" + user.role
              : "is-member"
          );
        }

        const docsEl = field(row, "documents");
        if (docsEl) docsEl.textContent = formatNumber(user.documents);

        const joinedEl = field(row, "joined");
        if (joinedEl) {
          joinedEl.dateTime = user.joinedAt || "";
          joinedEl.textContent = formatDate(user.joinedAt);
        }

        const statusEl = field(row, "status");
        if (statusEl) {
          statusEl.classList.add("is-" + (user.status || "active"));
        }
        const statusLabel = field(row, "statusLabel");
        if (statusLabel) statusLabel.textContent = capitalize(user.status || "active");

        const link = field(row, "link");
        if (link) {
          link.setAttribute(
            "href",
            "user-management.html?user=" +
              encodeURIComponent(String(user.id)) +
              (user.email ? "&search=" + encodeURIComponent(user.email) : "")
          );
          link.setAttribute("aria-label", "Manage account for " + user.name);
        }

        usersBody.appendChild(row);
      });
    }

    if (usersCountEl) {
      usersCountEl.textContent = total
        ? "Showing " +
          formatNumber((page - 1) * pageSize + 1) +
          "\u2013" +
          formatNumber(Math.min(total, page * pageSize)) +
          " of " +
          formatNumber(total) +
          " accounts"
        : "No accounts to show";
    }

    if (usersPager) usersPager.hidden = pages <= 1;
    if (usersLabel) usersLabel.textContent = "Page " + page + " of " + pages;
    if (usersPrev) usersPrev.disabled = page <= 1;
    if (usersNext) usersNext.disabled = page >= pages;
  };

  const loadUsers = async (page) => {
    state.users.page = Math.max(1, Number(page) || 1);
    setUsersLoading();
    try {
      renderUsers(
        await api.getAdminUsers({
          page: state.users.page,
          pageSize: state.users.pageSize,
          search: state.users.search,
        })
      );
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (usersBody) {
        usersBody.textContent = "";
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.className = "dash-state is-error";
        cell.colSpan = 6;
        cell.textContent = "Accounts could not be loaded. Try again in a moment.";
        row.appendChild(cell);
        usersBody.appendChild(row);
      }
      if (usersCountEl) usersCountEl.textContent = "Could not load accounts";
      if (usersPager) usersPager.hidden = true;
      showAlert("Accounts could not be loaded. Please refresh the page.");
    }
  };

  if (usersPrev) {
    usersPrev.addEventListener("click", () => {
      if (state.users.page > 1) loadUsers(state.users.page - 1);
    });
  }

  if (usersNext) {
    usersNext.addEventListener("click", () => {
      loadUsers(state.users.page + 1);
    });
  }

  /* ----------------------------------------------------------
     Search
     ---------------------------------------------------------- */
  const searchInput = document.getElementById("admSearch");
  let searchTimer = null;

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        state.users.search = searchInput.value.trim();
        loadUsers(1);
      }, 300);
    });

    searchInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      window.clearTimeout(searchTimer);
      state.users.search = searchInput.value.trim();
      loadUsers(1);
    });
  }

  /* ----------------------------------------------------------
     Review queue
     ---------------------------------------------------------- */
  const queueList = document.getElementById("admQueueList");
  const queueCountEl = document.getElementById("admQueueCount");
  const queueTemplate = document.getElementById("admQueueTemplate");

  const renderQueue = (result) => {
    if (!queueList) return;
    const items = result.items || [];
    const total = Number(result.total) || 0;
    state.queueTotal = total;

    if (queueCountEl) queueCountEl.textContent = formatNumber(total);
    queueList.textContent = "";

    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "adm-empty";
      empty.textContent = "Queue is clear. Every verification has been reviewed.";
      queueList.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      if (!queueTemplate) return;
      const card = queueTemplate.content.firstElementChild.cloneNode(true);
      card.dataset.id = item.id != null ? String(item.id) : "";

      const nameEl = field(card, "name");
      if (nameEl) nameEl.textContent = item.name;

      const ownerEl = field(card, "owner");
      if (ownerEl) ownerEl.textContent = item.owner || "Unknown owner";

      const refEl = field(card, "reference");
      if (refEl) refEl.textContent = item.reference || "No reference";

      const riskEl = field(card, "risk");
      if (riskEl) {
        if (item.risk === "priority" || item.risk === "flagged") {
          riskEl.hidden = false;
          riskEl.textContent = item.risk;
          riskEl.classList.add("is-" + item.risk);
        } else {
          riskEl.hidden = true;
        }
      }

      const categoryEl = field(card, "category");
      if (categoryEl) {
        categoryEl.textContent = String(item.category || "uncategorised").replace(/_/g, " ");
      }

      const submittedEl = field(card, "submitted");
      if (submittedEl) {
        submittedEl.dateTime = item.submittedAt || "";
        submittedEl.textContent = timeAgo(item.submittedAt) || "\u2014";
        submittedEl.title = formatDate(item.submittedAt);
      }

      const approve = card.querySelector('[data-decision="approved"]');
      const reject = card.querySelector('[data-decision="rejected"]');
      if (approve) {
        approve.setAttribute("aria-label", "Approve " + item.name);
      }
      if (reject) {
        reject.setAttribute("aria-label", "Reject " + item.name);
      }

      queueList.appendChild(card);
    });
  };

  const setQueueLoading = () => {
    if (!queueList) return;
    queueList.textContent = "";
    const empty = document.createElement("p");
    empty.className = "adm-empty";
    empty.textContent = "Loading review queue\u2026";
    queueList.appendChild(empty);
  };

  const loadQueue = async () => {
    setQueueLoading();
    try {
      renderQueue(await api.getAdminReviews({ page: 1, pageSize: 6 }));
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (queueList) {
        queueList.textContent = "";
        const empty = document.createElement("p");
        empty.className = "adm-empty";
        empty.textContent = "The review queue could not be loaded.";
        queueList.appendChild(empty);
      }
      if (queueCountEl) queueCountEl.textContent = "\u2014";
      showAlert("The review queue could not be loaded. Please refresh the page.");
    }
  };

  const decide = async (button) => {
    const card = button.closest(".adm-queue-item");
    if (!card) return;

    const id = card.dataset.id;
    const decision = button.dataset.decision === "rejected" ? "rejected" : "approved";
    const name = (field(card, "name") || {}).textContent || "Document";
    const buttons = card.querySelectorAll(".adm-btn");

    buttons.forEach((item) => {
      item.disabled = true;
    });

    try {
      await api.decideAdminReview(id, decision);
      announce(name + " " + decision + ".");
      card.classList.add("is-removing");
      window.setTimeout(() => {
        card.remove();
        state.queueTotal = Math.max(0, state.queueTotal - 1);
        if (queueCountEl) queueCountEl.textContent = formatNumber(state.queueTotal);
        if (!queueList.querySelector(".adm-queue-item")) {
          queueList.textContent = "";
          const empty = document.createElement("p");
          empty.className = "adm-empty";
          empty.textContent = "Queue is clear. Every verification has been reviewed.";
          queueList.appendChild(empty);
        }
      }, 200);

      loadStats();
    } catch (error) {
      buttons.forEach((item) => {
        item.disabled = false;
      });
      if (api.isAuthError(error)) return redirectToLogin();
      showAlert("That decision could not be saved. Please try again.");
      announce("Decision could not be saved.");
    }
  };

  if (queueList) {
    queueList.addEventListener("click", (event) => {
      const button = event.target.closest(".adm-btn");
      if (!button) return;
      decide(button);
    });
  }

  const jumpQueue = document.getElementById("admJumpQueue");
  if (jumpQueue) {
    jumpQueue.addEventListener("click", () => {
      const panel = document.getElementById("admQueueTitle");
      if (!panel) return;
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
      announce("Moved to the review queue.");
    });
  }

  /* ----------------------------------------------------------
     Activity feed
     ---------------------------------------------------------- */
  const activityList = document.getElementById("admActivityList");
  const activityTemplate = document.getElementById("admActivityTemplate");

  const ACTIVITY_DOTS = ["review", "user", "document", "system"];

  const renderActivity = (items) => {
    if (!activityList) return;
    activityList.textContent = "";

    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "adm-empty";
      empty.textContent = "No admin activity recorded yet.";
      activityList.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      if (!activityTemplate) return;
      const row = activityTemplate.content.firstElementChild.cloneNode(true);

      const dot = field(row, "dot");
      if (dot) {
        dot.classList.add(
          ACTIVITY_DOTS.indexOf(item.type) !== -1 ? "is-" + item.type : "is-system"
        );
      }

      const actorEl = field(row, "actor");
      if (actorEl) actorEl.textContent = item.actor;

      const actionEl = field(row, "action");
      if (actionEl) actionEl.textContent = item.action;

      const targetEl = field(row, "target");
      if (targetEl) targetEl.textContent = item.target;

      const timeEl = field(row, "time");
      if (timeEl) {
        timeEl.dateTime = item.createdAt || "";
        timeEl.textContent = timeAgo(item.createdAt) || "\u2014";
        timeEl.title = formatDate(item.createdAt);
      }

      activityList.appendChild(row);
    });
  };

  const loadActivity = async () => {
    try {
      renderActivity(await api.getAdminActivity());
    } catch (error) {
      if (api.isAuthError(error)) return redirectToLogin();
      if (activityList) {
        activityList.textContent = "";
        const empty = document.createElement("li");
        empty.className = "adm-empty";
        empty.textContent = "Activity could not be loaded.";
        activityList.appendChild(empty);
      }
    }
  };

  /* ----------------------------------------------------------
     Access check + first load
     ---------------------------------------------------------- */
  const deniedEl = document.getElementById("admDenied");
  const contentEl = document.getElementById("admContent");

  const showDenied = () => {
    hideAlert();
    if (deniedEl) deniedEl.hidden = false;
    if (contentEl) contentEl.hidden = true;
    announce("Administrator access is required for this page.");
  };

  api
    .getCurrentUser()
    .then((user) => {
      if (!user) return redirectToLogin();
      renderUser(user);

      if (!isAdminRole(user.role)) {
        showDenied();
        return;
      }

      hideAlert();
      loadStats();
      loadGrowth();
      loadUsers(1);
      loadQueue();
      loadActivity();
    })
    .catch((error) => {
      if (api.isAuthError(error)) redirectToLogin();
    });
});
