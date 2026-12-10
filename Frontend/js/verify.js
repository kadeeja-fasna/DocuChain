/* ============================================================
   DocuChain — Verify a document page
   ------------------------------------------------------------
   Handles the app shell (sidebar, account menu, sign-out), the
   file picker / drag-and-drop, browser-side SHA-256 hashing, and
   the verification result states. The actual lookup goes through
   DocuChainAPI.verifyDocument (js/api.js).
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
    const demoHint = document.getElementById("demoHint");
    if (demoHint) demoHint.hidden = false;
    console.warn(
      "DocuChain verification is running on demo data. " +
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
     Verify form
     ---------------------------------------------------------- */
  const form = document.getElementById("verifyForm");
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const fileCard = document.getElementById("fileCard");
  const fileNameEl = document.getElementById("fileName");
  const fileMetaEl = document.getElementById("fileMeta");
  const fileRemove = document.getElementById("fileRemove");
  const alertEl = document.getElementById("verifyAlert");
  const referenceInput = document.getElementById("verifyReference");
  const verifyBtn = document.getElementById("verifyBtn");
  const verifyBtnLabel = document.getElementById("verifyBtnLabel");
  const progressWrap = document.getElementById("progressWrap");
  const progressTrack = document.getElementById("progressTrack");
  const progressBar = document.getElementById("progressBar");
  const progressText = document.getElementById("progressText");
  const resultEl = document.getElementById("verifyResult");
  const resultIcon = document.getElementById("resultIcon");
  const resultKicker = document.getElementById("resultKicker");
  const resultTitle = document.getElementById("resultTitle");
  const resultMessage = document.getElementById("resultMessage");
  const resultMeta = document.getElementById("resultMeta");
  const fingerprintWrap = document.getElementById("resultFingerprintWrap");
  const fingerprintEl = document.getElementById("resultFingerprint");
  const copyBtn = document.getElementById("copyFingerprint");
  const resultPrimary = document.getElementById("resultPrimary");
  const verifyAgain = document.getElementById("verifyAgain");
  const maxSizeLabel = document.getElementById("maxSizeLabel");

  if (!form || !dropzone || !fileInput) return;

  const MAX_MB = Math.max(1, Number(config.maxUploadSizeMb) || 10);
  const MAX_BYTES = MAX_MB * 1024 * 1024;

  if (maxSizeLabel) maxSizeLabel.textContent = MAX_MB + " MB";

  const ALLOWED_TYPES = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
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

  const ICONS = {
    verified:
      '<svg viewBox="0 0 24 24" fill="none"><path d="M5 12.5L9.5 17 19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pending:
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    rejected:
      '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3L22 20H2L12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9v5M12 17.2v.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    not_found:
      '<svg viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="1.8"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M8.3 8.6c.3-.9 1.1-1.5 2.2-1.5 1.3 0 2.3.9 2.3 2.1 0 1.5-2.2 1.6-2.2 3.2M10.6 14.8v.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  const RESULT_CONTENT = {
    verified: {
      kicker: "Verified",
      title: "Document verified",
      message: "This file matches the record stored on DocuChain.",
      primaryLabel: "Back to dashboard",
      primaryHref: "dashboard.html",
    },
    pending: {
      kicker: "Pending review",
      title: "Verification in progress",
      message: "This document is queued for review and is not anchored yet.",
      primaryLabel: "Back to dashboard",
      primaryHref: "dashboard.html",
    },
    rejected: {
      kicker: "Not verified",
      title: "Verification failed",
      message: "The file does not match the record on chain. It may have been altered.",
      primaryLabel: "Upload a fresh copy",
      primaryHref: "upload.html",
    },
    not_found: {
      kicker: "No match",
      title: "No record found",
      message: "No verification record matches this file yet.",
      primaryLabel: "Upload this document",
      primaryHref: "upload.html",
    },
  };

  let selectedFile = null;
  let verifying = false;
  let dragDepth = 0;

  const extensionOf = (name) => {
    const parts = String(name || "").split(".");
    return parts.length > 1 ? parts.pop().toLowerCase() : "";
  };

  const typeLabel = (extension) => String(extension || "").toUpperCase();

  const capitalize = (value) =>
    value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

  const prefersReducedMotion = () =>
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const formatDate = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  };

  const focusAndScroll = (element) => {
    if (!element) return;
    try {
      element.focus({ preventScroll: true });
    } catch (error) {
      element.focus();
    }
    element.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
    });
  };

  const setAlert = (message, kind) => {
    if (!alertEl) return;
    alertEl.textContent = message;
    alertEl.className =
      "upload-alert" + (kind === "info" ? " is-info" : "");
    alertEl.hidden = false;
  };

  const clearAlert = () => {
    if (!alertEl) return;
    alertEl.hidden = true;
    alertEl.textContent = "";
  };

  const updateSubmitState = () => {
    if (verifyBtn) verifyBtn.disabled = verifying || !selectedFile;
  };

  const setProgress = (percent, text) => {
    const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    if (progressBar) progressBar.style.width = value + "%";
    if (progressTrack) {
      progressTrack.setAttribute("aria-valuenow", String(value));
    }
    if (progressText && text) progressText.textContent = text;
  };

  const setBusy = (isBusy) => {
    verifying = isBusy;
    form.classList.toggle("is-verifying", isBusy);

    [fileInput, referenceInput, fileRemove].forEach((element) => {
      if (element) element.disabled = isBusy;
    });

    if (isBusy) {
      if (verifyBtn) verifyBtn.disabled = true;
      if (verifyBtnLabel) verifyBtnLabel.textContent = "Verifying\u2026";
      if (progressWrap) progressWrap.hidden = false;
      dropzone.classList.add("is-disabled");
      dropzone.setAttribute("aria-disabled", "true");
    } else {
      if (verifyBtnLabel) verifyBtnLabel.textContent = "Verify document";
      if (progressWrap) progressWrap.hidden = true;
      if (progressBar) progressBar.style.width = "0%";
      if (progressTrack) progressTrack.setAttribute("aria-valuenow", "0");
      dropzone.classList.remove("is-disabled");
      dropzone.removeAttribute("aria-disabled");
      updateSubmitState();
    }
  };

  const validateFile = (file) => {
    if (!file) return "Choose a document to verify.";

    const extension = extensionOf(file.name);
    const expectedType = ALLOWED_TYPES[extension];

    if (!expectedType) {
      return "That file type isn\u2019t supported. Upload a PDF, PNG or JPG.";
    }

    /* Some browsers report an empty or generic type; only reject when the
       browser gives us a specific type that contradicts the extension. */
    if (
      file.type &&
      file.type !== "application/octet-stream" &&
      file.type !== expectedType
    ) {
      return (
        "That file doesn\u2019t look like a " +
        typeLabel(extension) +
        " file. Choose another one."
      );
    }

    if (!file.size) return "That file is empty. Choose another one.";
    if (file.size > MAX_BYTES) {
      return (
        "That file is larger than " + MAX_MB + " MB. Choose a smaller file."
      );
    }

    return "";
  };

  const clearFile = () => {
    selectedFile = null;
    if (fileInput) fileInput.value = "";
    if (fileCard) fileCard.hidden = true;
    if (fileNameEl) fileNameEl.textContent = "";
    if (fileMetaEl) fileMetaEl.textContent = "";
    dropzone.classList.remove("has-file");
    updateSubmitState();
  };

  const renderFile = (file) => {
    selectedFile = file;
    if (fileNameEl) fileNameEl.textContent = file.name;
    if (fileMetaEl) {
      fileMetaEl.textContent =
        typeLabel(extensionOf(file.name)) +
        " \u00b7 " +
        api.formatSize(file.size);
    }
    if (fileCard) fileCard.hidden = false;
    dropzone.classList.add("has-file");
    updateSubmitState();
  };

  const handleFiles = (fileList) => {
    if (verifying) return;

    const files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;

    clearAlert();

    const file = files[0];
    const problem = validateFile(file);
    if (problem) {
      clearFile();
      setAlert(problem);
      return;
    }

    if (files.length > 1) {
      setAlert(
        "You can verify one document at a time. The first file was selected.",
        "info"
      );
    }

    renderFile(file);

    /* Allow the same file to be chosen again after removal. */
    fileInput.value = "";
  };

  const computeFingerprint = async (file) => {
    if (!file || !window.crypto || !window.crypto.subtle) return "";
    try {
      const buffer = await file.arrayBuffer();
      const digest = await window.crypto.subtle.digest("SHA-256", buffer);
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    } catch (error) {
      return "";
    }
  };

  fileInput.addEventListener("change", () => {
    handleFiles(fileInput.files);
  });

  dropzone.addEventListener("keydown", (event) => {
    if (verifying) return;
    if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener("dragenter", (event) => {
    if (verifying) return;
    event.preventDefault();
    dragDepth += 1;
    dropzone.classList.add("is-dragover");
  });

  dropzone.addEventListener("dragover", (event) => {
    if (verifying) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });

  dropzone.addEventListener("dragleave", (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropzone.classList.remove("is-dragover");
  });

  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    dropzone.classList.remove("is-dragover");
    if (verifying) return;
    if (event.dataTransfer) handleFiles(event.dataTransfer.files);
  });

  if (fileRemove) {
    fileRemove.addEventListener("click", () => {
      if (verifying) return;
      clearFile();
      clearAlert();
    });
  }

  const resetForm = () => {
    selectedFile = null;
    form.reset();
    if (fileInput) fileInput.value = "";
    if (fileCard) fileCard.hidden = true;
    clearAlert();
    if (progressBar) progressBar.style.width = "0%";
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", "0");
    dropzone.classList.remove("has-file", "is-dragover");
    updateSubmitState();
  };

  const addMeta = (fragment, label, value) => {
    const text = String(value == null ? "" : value).trim();
    if (!text) return;

    const row = document.createElement("div");
    row.className = "verify-meta-row";

    const term = document.createElement("dt");
    term.textContent = label;

    const detail = document.createElement("dd");
    detail.textContent = text;

    row.appendChild(term);
    row.appendChild(detail);
    fragment.appendChild(row);
  };

  const renderResult = (result, fileInfo) => {
    const status = result && result.status ? result.status : "not_found";
    const content = RESULT_CONTENT[status] || RESULT_CONTENT.not_found;
    const info = fileInfo || {};

    if (resultEl) {
      resultEl.className = "upload-panel verify-result is-" + status;
    }
    if (resultIcon) {
      resultIcon.className = "verify-result-icon is-" + status;
      resultIcon.innerHTML = ICONS[status] || ICONS.not_found;
    }
    if (resultKicker) resultKicker.textContent = content.kicker;
    if (resultTitle) resultTitle.textContent = content.title;
    if (resultMessage) {
      resultMessage.textContent = result.message || content.message;
    }

    if (resultMeta) {
      const fragment = document.createDocumentFragment();
      const documentName = result.name || info.name || "Document";
      const fileType = result.fileType || info.label || "";
      const sizeLabel = result.sizeLabel || info.size || "";

      addMeta(fragment, "Document", documentName);
      if (info.name && info.name !== documentName) {
        addMeta(fragment, "Your file", info.name);
      }
      addMeta(
        fragment,
        "File",
        [fileType, sizeLabel].filter(Boolean).join(" \u00b7 ")
      );
      addMeta(fragment, "Reference", result.reference || info.reference);
      addMeta(
        fragment,
        "Category",
        CATEGORY_LABELS[result.category] || capitalize(result.category)
      );
      addMeta(fragment, "Owner", result.owner);
      addMeta(fragment, "Issuer", result.issuer);
      addMeta(fragment, "Submitted", formatDate(result.uploadedAt));
      addMeta(fragment, "Verified", formatDate(result.verifiedAt));
      addMeta(fragment, "Network", result.network);
      addMeta(fragment, "Block", result.blockNumber);

      resultMeta.replaceChildren(fragment);
    }

    const fingerprint = result.fingerprint || info.fingerprint || "";
    if (fingerprintWrap && fingerprintEl) {
      if (fingerprint) {
        fingerprintEl.textContent = fingerprint;
        fingerprintWrap.hidden = false;
      } else {
        fingerprintEl.textContent = "";
        fingerprintWrap.hidden = true;
      }
    }
    if (copyBtn) copyBtn.textContent = "Copy";

    if (resultPrimary) {
      resultPrimary.textContent = content.primaryLabel;
      resultPrimary.href = content.primaryHref;
    }
  };

  const showResult = (result, fileInfo) => {
    renderResult(result, fileInfo);
    setBusy(false);
    resetForm();
    if (form) form.hidden = true;
    if (resultEl) resultEl.hidden = false;
    focusAndScroll(resultEl);
  };

  if (copyBtn && fingerprintEl) {
    copyBtn.addEventListener("click", async () => {
      const text = fingerprintEl.textContent || "";
      if (!text) return;

      let copied = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          copied = true;
        } else {
          const helper = document.createElement("textarea");
          helper.value = text;
          helper.setAttribute("readonly", "");
          helper.style.position = "fixed";
          helper.style.opacity = "0";
          document.body.appendChild(helper);
          helper.select();
          copied = document.execCommand("copy");
          helper.remove();
        }
      } catch (error) {
        copied = false;
      }

      copyBtn.textContent = copied ? "Copied" : "Press Ctrl+C";
      window.setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 1800);
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (verifying) return;

    clearAlert();

    if (!selectedFile) {
      setAlert("Choose a document to verify first.");
      dropzone.focus();
      return;
    }

    const fileInfo = {
      name: selectedFile.name,
      label: typeLabel(extensionOf(selectedFile.name)),
      size: api.formatSize(selectedFile.size),
      reference: referenceInput ? referenceInput.value.trim() : "",
      fingerprint: "",
    };

    setBusy(true);
    setProgress(12, "Fingerprinting file\u2026");

    try {
      fileInfo.fingerprint = await computeFingerprint(selectedFile);
    } catch (error) {
      fileInfo.fingerprint = "";
    }

    setProgress(35, "Checking verification records\u2026");

    try {
      const result = await api.verifyDocument(
        selectedFile,
        {
          reference: fileInfo.reference,
          fingerprint: fileInfo.fingerprint,
        },
        (percent) => {
          const value = 35 + Math.round((Number(percent) || 0) * 0.6);
          setProgress(value, "Checking verification records\u2026");
        }
      );
      showResult(result, fileInfo);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      setBusy(false);
      setAlert(
        error && error.message
          ? error.message
          : "Verification failed. Please try again."
      );
      if (verifyBtn) verifyBtn.focus();
    }
  });

  if (verifyAgain) {
    verifyAgain.addEventListener("click", () => {
      if (resultEl) resultEl.hidden = true;
      if (form) form.hidden = false;
      resetForm();
      if (dropzone) {
        try {
          dropzone.focus({ preventScroll: true });
        } catch (error) {
          dropzone.focus();
        }
      }
      if (form) {
        form.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "center",
        });
      }
    });
  }

  updateSubmitState();
});
