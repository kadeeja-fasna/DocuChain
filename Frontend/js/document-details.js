/* ============================================================
   DocuChain — Document details
   ------------------------------------------------------------
   Handles the app shell (sidebar, account menu), the auth guard
   and a single document record: proof, metadata, activity and the
   copy / print actions. Data comes from DocuChainAPI.getDocument.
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
    if (!sidebar || !backdrop || !menuBtn) return;
    sidebar.classList.add("is-open");
    backdrop.classList.add("is-visible");
    body.classList.add("dash-nav-open");
    menuBtn.setAttribute("aria-expanded", "true");
    if (closeBtn) closeBtn.focus();
  };

  const closeSidebar = (returnFocus) => {
    if (!sidebar || !backdrop || !menuBtn) return;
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
     Elements
     ---------------------------------------------------------- */
  const mainEl = document.getElementById("main");
  const stateEl = document.getElementById("ddState");
  const stateIconEl = document.getElementById("ddStateIcon");
  const stateKickerEl = document.getElementById("ddStateKicker");
  const stateTitleEl = document.getElementById("ddStateTitle");
  const stateTextEl = document.getElementById("ddStateText");
  const stateActionsEl = document.getElementById("ddStateActions");
  const skeletonEl = document.getElementById("ddSkeleton");
  const contentEl = document.getElementById("ddContent");
  const toastEl = document.getElementById("ddToast");

  const crumbEl = document.getElementById("ddCrumb");
  const titleEl = document.getElementById("ddTitle");
  const metaEl = document.getElementById("ddMeta");
  const statusEl = document.getElementById("ddStatus");

  const summaryEl = document.getElementById("ddSummary");
  const summaryIconEl = document.getElementById("ddSummaryIcon");
  const summaryKickerEl = document.getElementById("ddSummaryKicker");
  const summaryTitleEl = document.getElementById("ddSummaryTitle");
  const summaryTextEl = document.getElementById("ddSummaryText");

  const networkEl = document.getElementById("ddNetwork");
  const blockEl = document.getElementById("ddBlock");
  const anchoredEl = document.getElementById("ddAnchoredAt");
  const checkedEl = document.getElementById("ddCheckedAt");
  const txEl = document.getElementById("ddTx");
  const fingerprintEl = document.getElementById("ddFingerprint");

  const ownerEl = document.getElementById("ddOwner");
  const issuerEl = document.getElementById("ddIssuer");
  const categoryEl = document.getElementById("ddCategory");
  const referenceEl = document.getElementById("ddReference");
  const fileTypeEl = document.getElementById("ddFileType");
  const fileSizeEl = document.getElementById("ddFileSize");
  const uploadedEl = document.getElementById("ddUploaded");
  const statusTextEl = document.getElementById("ddStatusText");
  const descriptionEl = document.getElementById("ddDescription");

  const timelineEl = document.getElementById("ddTimeline");
  const adminNoteEl = document.getElementById("ddAdminNote");

  const copyButtons = Array.from(document.querySelectorAll("[data-copy]"));
  const copyLinkButtons = [document.getElementById("ddCopyLink"), document.getElementById("ddCopyLinkSide")];
  const printBtn = document.getElementById("ddPrint");

  const userNameEl = document.getElementById("dashUserName");
  const userWorkspaceEl = document.getElementById("dashUserWorkspace");
  const userAvatarEl = document.getElementById("dashUserAvatar");

  const ADMIN_ROLE_VALUES = ["admin", "administrator", "owner", "superadmin", "staff"];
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
  const STATUS_LABELS = {
    verified: "Verified",
    pending: "Pending",
    rejected: "Rejected",
  };

  const ICONS = {
    verified:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3L20 6.4V11.5C20 16.8 16.7 20.6 12 22C7.3 20.6 4 16.8 4 11.5V6.4L12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.8 11.8L11 14L15.4 9.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pending:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    rejected:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3L22 20H2L12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9v5M12 17.2v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    denied:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5" stroke="currentColor" stroke-width="1.8"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 14v2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    missing:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v5h5" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 14h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    error:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V13M12 16.4v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  };

  /* ----------------------------------------------------------
     Helpers
     ---------------------------------------------------------- */
  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

  const categoryLabel = (value) => CATEGORY_LABELS[value] || capitalize(value);

  const parseDate = (value) => {
    if (value == null || value === "") return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value;
    }
    const text = String(value);
    const normalized = text.length === 10 ? text + "T00:00:00" : text;
    const date = new Date(normalized);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const hasTime = (value) =>
    value instanceof Date ||
    (typeof value === "string" && value.length > 10 && value.indexOf("T") !== -1);

  const formatDate = (value, withTime) => {
    const date = parseDate(value);
    if (!date) return "";
    const options = { day: "2-digit", month: "short", year: "numeric" };
    if (withTime) {
      options.hour = "2-digit";
      options.minute = "2-digit";
    }
    return new Intl.DateTimeFormat("en-GB", options).format(date);
  };

  const dateLabel = (value) => {
    if (!value) return "";
    return formatDate(value, hasTime(value));
  };

  const setText = (element, value) => {
    if (!element) return;
    element.textContent = value;
  };

  /* ----------------------------------------------------------
     Toast + clipboard
     ---------------------------------------------------------- */
  let toastTimer = null;

  const showToast = (message, isError) => {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.toggle("is-error", Boolean(isError));
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, 3400);
  };

  const copyText = async (text) => {
    if (!text) throw new Error("Nothing to copy");

    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (error) {
        /* Permission can be denied even on a secure page; try the
           selection-based fallback below before giving up. */
      }
    }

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
    if (!copied) throw new Error("Copy failed");
  };

  const selectContents = (element) => {
    if (!element || !document.createRange || !window.getSelection) return false;
    try {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    } catch (error) {
      return false;
    }
  };

  const copyWithFeedback = async (text, successMessage, options) => {
    const opts = options || {};
    try {
      await copyText(text);
      showToast(successMessage, false);
    } catch (error) {
      /* Clipboard access can be blocked (permissions, older browsers or
         file:// pages). Select the visible value so the person can copy it
         with the keyboard instead of leaving them with a dead end. */
      if (opts.target && selectContents(opts.target)) {
        showToast(
          "Copy isn\u2019t available here. The " +
            (opts.label || "value") +
            " is selected \u2014 press Ctrl+C or Command+C.",
          true
        );
      } else {
        showToast("Couldn\u2019t copy. Select the text and copy it manually.", true);
      }
    }
  };

  let currentDoc = null;

  const recordUrl = () => {
    const url = new URL(window.location.href);
    if (currentDoc && currentDoc.id != null && currentDoc.id !== "") {
      url.searchParams.set("id", currentDoc.id);
    }
    return url.toString();
  };

  copyLinkButtons.forEach((button) => {
    if (!button) return;
    button.addEventListener("click", () => {
      copyWithFeedback(recordUrl(), "Record link copied to your clipboard.");
    });
  });

  copyButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.dataset.value || "";
      if (!value) return;
      const isTransaction = button.dataset.copy === "transaction";
      const message = isTransaction
        ? "Transaction hash copied to your clipboard."
        : "Fingerprint copied to your clipboard.";
      const target = button.dataset.copyTarget
        ? document.querySelector(button.dataset.copyTarget)
        : null;
      copyWithFeedback(value, message, {
        target,
        label: isTransaction ? "transaction hash" : "fingerprint",
      });
    });
  });

  if (printBtn) {
    printBtn.addEventListener("click", () => {
      window.print();
    });
  }

  /* ----------------------------------------------------------
     Page states
     ---------------------------------------------------------- */
  const STATES = {
    "no-id": {
      icon: "missing",
      iconClass: "is-missing",
      kicker: "Document record",
      title: "No document selected",
      text:
        "Open a document from My documents to review its fingerprint, issuer and on-chain proof.",
      actions: [{ label: "Go to My documents", href: "my-documents.html" }],
    },
    "not-found": {
      icon: "missing",
      iconClass: "is-missing",
      kicker: "Record unavailable",
      title: "Document not found",
      text:
        "This record may have been removed, or the link is incomplete. Open it again from your library.",
      actions: [
        { label: "Go to My documents", href: "my-documents.html" },
        { label: "Contact support", href: "contact.html", variant: "btn-outline" },
      ],
    },
    denied: {
      icon: "denied",
      iconClass: "is-denied",
      kicker: "Access restricted",
      title: "You don\u2019t have access to this document",
      text:
        "This record belongs to another workspace member. Ask the owner to share it, or contact an administrator if you think this is a mistake.",
      actions: [
        { label: "Go to My documents", href: "my-documents.html" },
        { label: "Contact support", href: "contact.html", variant: "btn-outline" },
      ],
    },
    error: {
      icon: "error",
      iconClass: "is-error",
      kicker: "Something went wrong",
      title: "We couldn\u2019t load this document",
      text:
        "The record could not be fetched. Check your connection and try again.",
      actions: [
        { label: "Try again", onClick: retryLoad },
        { label: "Go to My documents", href: "my-documents.html", variant: "btn-outline" },
      ],
    },
  };

  const buildStateAction = (action) => {
    if (action.onClick) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn " + (action.variant || "btn-primary");
      button.textContent = action.label;
      button.addEventListener("click", action.onClick);
      return button;
    }

    const link = document.createElement("a");
    link.href = action.href;
    link.className = "btn " + (action.variant || "btn-primary");
    link.textContent = action.label;
    return link;
  };

  const showState = (key) => {
    const definition = STATES[key] || STATES.error;

    if (mainEl) mainEl.removeAttribute("aria-busy");
    if (skeletonEl) skeletonEl.hidden = true;
    if (contentEl) contentEl.hidden = true;
    if (!stateEl) return;

    if (stateIconEl) {
      stateIconEl.className =
        "dd-state-icon" + (definition.iconClass ? " " + definition.iconClass : "");
      stateIconEl.innerHTML = ICONS[definition.icon] || ICONS.error;
    }
    setText(stateKickerEl, definition.kicker);
    setText(stateTitleEl, definition.title);
    setText(stateTextEl, definition.text);

    if (stateActionsEl) {
      stateActionsEl.replaceChildren();
      (definition.actions || []).forEach((action) => {
        stateActionsEl.appendChild(buildStateAction(action));
      });
    }

    stateEl.hidden = false;
    stateEl.tabIndex = -1;
    try {
      stateEl.focus({ preventScroll: true });
    } catch (error) {
      stateEl.focus();
    }
  };

  const showSkeleton = () => {
    if (stateEl) stateEl.hidden = true;
    if (contentEl) contentEl.hidden = true;
    if (skeletonEl) skeletonEl.hidden = false;
    if (mainEl) mainEl.setAttribute("aria-busy", "true");
  };

  const showContent = () => {
    if (stateEl) stateEl.hidden = true;
    if (skeletonEl) skeletonEl.hidden = true;
    if (contentEl) contentEl.hidden = false;
    if (mainEl) mainEl.removeAttribute("aria-busy");
  };

  /* ----------------------------------------------------------
     Rendering
     ---------------------------------------------------------- */
  const renderSummary = (doc) => {
    if (!summaryEl) return;
    const status = doc.status;

    summaryEl.classList.remove("is-verified", "is-pending", "is-rejected");
    summaryEl.classList.add("is-" + status);

    if (summaryIconEl) {
      summaryIconEl.innerHTML = ICONS[status] || ICONS.pending;
    }

    let kicker = "Pending review";
    let title = "Waiting for confirmation";
    let message =
      "The document is registered and is waiting for a reviewer or network confirmation.";

    if (status === "verified") {
      kicker = "Verified";
      title = doc.blockNumber ? "Anchored on-chain" : "Verified";
      message =
        "The file fingerprint matches the record stored on the blockchain.";
    } else if (status === "rejected") {
      kicker = "Rejected";
      title = "Verification failed";
      message =
        "The fingerprint did not match the anchored record. Verify a fresh copy or contact support.";
    }

    setText(summaryKickerEl, kicker);
    setText(summaryTitleEl, title);
    if (doc.message) {
      setText(summaryTextEl, doc.message);
      summaryTextEl.hidden = false;
    } else if (message) {
      setText(summaryTextEl, message);
      summaryTextEl.hidden = false;
    } else if (summaryTextEl) {
      summaryTextEl.hidden = true;
    }
  };

  const renderProof = (doc) => {
    setText(networkEl, doc.network || "Not recorded");
    setText(blockEl, doc.blockNumber ? String(doc.blockNumber) : "Not anchored");
    setText(
      anchoredEl,
      doc.verifiedAt ? dateLabel(doc.verifiedAt) : "Not anchored yet"
    );
    setText(
      checkedEl,
      doc.checkedAt ? dateLabel(doc.checkedAt) : "Not checked yet"
    );

    const hash = doc.transactionHash || "";
    if (txEl) {
      txEl.textContent = hash || "No transaction hash recorded.";
      txEl.classList.toggle("is-empty", !hash);
    }

    const fingerprint = doc.fingerprint || "";
    if (fingerprintEl) {
      fingerprintEl.textContent = fingerprint || "Not recorded yet";
      fingerprintEl.classList.toggle("is-empty", !fingerprint);
    }

    copyButtons.forEach((button) => {
      const field = button.dataset.copy;
      const value =
        field === "transaction" ? hash : field === "fingerprint" ? fingerprint : "";
      button.dataset.value = value;
      button.disabled = !value;
    });
  };

  const renderDetails = (doc) => {
    setText(ownerEl, doc.owner || "Not recorded");
    setText(issuerEl, doc.issuer || "Not recorded");
    setText(categoryEl, doc.category ? categoryLabel(doc.category) : "Uncategorised");
    setText(referenceEl, doc.reference || "None");
    setText(fileTypeEl, doc.fileType || "\u2014");
    setText(fileSizeEl, doc.sizeLabel || "\u2014");
    setText(uploadedEl, doc.uploadedAt ? dateLabel(doc.uploadedAt) : "\u2014");
    setText(statusTextEl, STATUS_LABELS[doc.status] || capitalize(doc.status));

    if (descriptionEl) {
      if (doc.description) {
        descriptionEl.textContent = doc.description;
        descriptionEl.hidden = false;
      } else {
        descriptionEl.textContent = "";
        descriptionEl.hidden = true;
      }
    }
  };

  const timelineStep = (step) => {
    const item = document.createElement("li");

    const marker = document.createElement("span");
    marker.className =
      "dd-step-marker" + (step.state ? " is-" + step.state : "");
    marker.setAttribute("aria-hidden", "true");
    item.appendChild(marker);

    const title = document.createElement("strong");
    title.className = "dd-step-title";
    title.textContent = step.title;
    item.appendChild(title);

    if (step.time) {
      const time = document.createElement("span");
      time.className = "dd-step-time";
      time.textContent = step.time;
      item.appendChild(time);
    }

    if (step.text) {
      const text = document.createElement("p");
      text.className = "dd-step-text";
      text.textContent = step.text;
      item.appendChild(text);
    }

    return item;
  };

  const renderTimeline = (doc) => {
    if (!timelineEl) return;

    const steps = [];
    steps.push({
      title: "Uploaded to DocuChain",
      time: doc.uploadedAt ? dateLabel(doc.uploadedAt) : "Date unavailable",
      text: doc.owner ? "Added by " + doc.owner + "." : "",
      state: "done",
    });

    const rejected = doc.status === "rejected";
    const verified = doc.status === "verified";

    let checkTitle = "Verification requested";
    let checkText =
      "The record is waiting for a reviewer to confirm the file fingerprint.";
    if (verified) {
      checkTitle = "Fingerprint verified";
      checkText = "The file fingerprint matched the anchored record.";
    } else if (rejected) {
      checkTitle = "Verification failed";
      checkText = "The file fingerprint did not match the anchored record.";
    }

    steps.push({
      title: checkTitle,
      time: doc.checkedAt ? dateLabel(doc.checkedAt) : "Not checked yet",
      text: doc.message || checkText,
      state: rejected ? "failed" : verified ? "done" : "current",
    });

    const anchored = Boolean(doc.blockNumber || doc.transactionHash || doc.verifiedAt);
    const anchorMeta = [doc.network, doc.blockNumber ? "Block " + doc.blockNumber : ""]
      .filter(Boolean)
      .join(" \u00b7 ");

    steps.push({
      title: anchored ? "Anchored on-chain" : "Blockchain anchor pending",
      time: doc.verifiedAt
        ? dateLabel(doc.verifiedAt)
        : anchored
          ? "Recorded"
          : "Not anchored yet",
      text: anchored
        ? anchorMeta || "The proof is stored on the blockchain."
        : rejected
          ? "A rejected document is not anchored."
          : "The on-chain proof will appear here once verification completes.",
      state: anchored ? "done" : rejected ? "" : "current",
    });

    timelineEl.replaceChildren();
    steps.forEach((step) => timelineEl.appendChild(timelineStep(step)));
  };

  const renderDocument = (doc) => {
    currentDoc = doc;

    const name = doc.name || "Untitled document";
    if (titleEl) titleEl.textContent = name;
    if (crumbEl) {
      crumbEl.textContent = name;
      crumbEl.title = name;
    }
    document.title = name + " \u2014 DocuChain";

    const metaParts = [];
    if (doc.reference) metaParts.push("Ref " + doc.reference);
    if (doc.category) metaParts.push(categoryLabel(doc.category));
    const fileParts = [doc.fileType, doc.sizeLabel].filter(Boolean);
    if (fileParts.length) metaParts.push(fileParts.join(" \u00b7 "));
    setText(metaEl, metaParts.join(" \u00b7 ") || "No reference or category recorded");

    if (statusEl) {
      statusEl.className = "dash-badge is-" + doc.status;
      statusEl.textContent = STATUS_LABELS[doc.status] || capitalize(doc.status);
    }

    renderSummary(doc);
    renderProof(doc);
    renderDetails(doc);
    renderTimeline(doc);

    showContent();

    try {
      titleEl.focus({ preventScroll: true });
    } catch (error) {
      /* Focus is a nice-to-have; the heading is still announced on load. */
    }
  };

  /* ----------------------------------------------------------
     Data loading
     ---------------------------------------------------------- */
  const applyUser = (user) => {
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

    if (adminNoteEl) {
      const role = String(user.role || "").trim().toLowerCase();
      adminNoteEl.hidden = ADMIN_ROLE_VALUES.indexOf(role) === -1;
    }
  };

  let requestedId = "";

  async function loadDocument(id) {
    requestedId = id;
    showSkeleton();

    try {
      const doc = await api.getDocument(id);
      if (requestedId !== id) return;
      renderDocument(doc);
    } catch (error) {
      if (requestedId !== id) return;

      currentDoc = null;
      if (error && error.status === 401) {
        redirectToLogin();
        return;
      }
      if (error && error.status === 403) {
        showState("denied");
        return;
      }
      if (error && error.status === 404) {
        showState("not-found");
        return;
      }
      showState("error");
    }
  }

  function retryLoad() {
    if (requestedId) {
      loadDocument(requestedId);
    } else {
      showState("no-id");
    }
  }

  async function loadUser() {
    try {
      const user = await api.getCurrentUser();
      applyUser(user);
      return true;
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return false;
      }
      /* The record fetch below will surface a real error if the API is down. */
      return true;
    }
  }

  async function init() {
    const signedIn = await loadUser();
    if (!signedIn) return;

    const params = new URLSearchParams(window.location.search);
    const id = String(params.get("id") || "").trim();

    if (!id) {
      showState("no-id");
      return;
    }

    loadDocument(id);
  }

  /* Focus target for screen readers when the record heading changes. */
  if (titleEl) titleEl.tabIndex = -1;

  init();
});
