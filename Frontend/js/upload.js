/* ============================================================
   DocuChain — Upload document page
   ------------------------------------------------------------
   Handles the app shell (sidebar, account menu, sign-out), the
   file picker / drag-and-drop, client-side validation, upload
   progress and the success state. Uploads go through
   DocuChainAPI.uploadDocument (js/api.js).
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
      "DocuChain is running on demo data. " +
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
     Upload form
     ---------------------------------------------------------- */
  const form = document.getElementById("uploadForm");
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const fileCard = document.getElementById("fileCard");
  const fileNameEl = document.getElementById("fileName");
  const fileMetaEl = document.getElementById("fileMeta");
  const fileRemove = document.getElementById("fileRemove");
  const alertEl = document.getElementById("uploadAlert");
  const titleInput = document.getElementById("docTitle");
  const categoryInput = document.getElementById("docCategory");
  const categoryField = document.getElementById("categoryField");
  const categoryError = document.getElementById("categoryError");
  const referenceInput = document.getElementById("docReference");
  const notesInput = document.getElementById("docNotes");
  const notesCount = document.getElementById("notesCount");
  const uploadBtn = document.getElementById("uploadBtn");
  const uploadBtnLabel = document.getElementById("uploadBtnLabel");
  const progressWrap = document.getElementById("progressWrap");
  const progressTrack = document.getElementById("progressTrack");
  const progressBar = document.getElementById("progressBar");
  const progressText = document.getElementById("progressText");
  const successEl = document.getElementById("uploadSuccess");
  const successName = document.getElementById("successName");
  const uploadAgain = document.getElementById("uploadAgain");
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

  let selectedFile = null;
  let uploading = false;
  let dragDepth = 0;

  const extensionOf = (name) => {
    const parts = String(name || "").split(".");
    return parts.length > 1 ? parts.pop().toLowerCase() : "";
  };

  const baseName = (name) => {
    const value = String(name || "").replace(/\.[^.]+$/, "").trim();
    return value || "Document";
  };

  const typeLabel = (extension) => String(extension || "").toUpperCase();

  const prefersReducedMotion = () =>
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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

  const setCategoryError = (message) => {
    if (!categoryField || !categoryError) return;
    categoryField.classList.add("is-invalid");
    categoryError.textContent = message;
    categoryError.hidden = false;
    if (categoryInput) categoryInput.setAttribute("aria-invalid", "true");
  };

  const clearCategoryError = () => {
    if (!categoryField || !categoryError) return;
    categoryField.classList.remove("is-invalid");
    categoryError.textContent = "";
    categoryError.hidden = true;
    if (categoryInput) categoryInput.removeAttribute("aria-invalid");
  };

  const updateSubmitState = () => {
    if (uploadBtn) uploadBtn.disabled = uploading || !selectedFile;
  };

  const setProgress = (percent) => {
    const value = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    if (progressBar) progressBar.style.width = value + "%";
    if (progressTrack) {
      progressTrack.setAttribute("aria-valuenow", String(value));
    }
    if (progressText) {
      progressText.textContent =
        value >= 100 ? "Finishing upload\u2026" : "Uploading\u2026 " + value + "%";
    }
  };

  const setUploading = (isUploading) => {
    uploading = isUploading;
    form.classList.toggle("is-uploading", isUploading);

    [
      fileInput,
      titleInput,
      categoryInput,
      referenceInput,
      notesInput,
      fileRemove,
    ].forEach((element) => {
      if (element) element.disabled = isUploading;
    });

    if (isUploading) {
      if (uploadBtn) uploadBtn.disabled = true;
      if (uploadBtnLabel) uploadBtnLabel.textContent = "Uploading\u2026";
      if (progressWrap) progressWrap.hidden = false;
      dropzone.classList.add("is-disabled");
      dropzone.setAttribute("aria-disabled", "true");
      setProgress(0);
    } else {
      if (uploadBtnLabel) uploadBtnLabel.textContent = "Upload document";
      if (progressWrap) progressWrap.hidden = true;
      if (progressBar) progressBar.style.width = "0%";
      if (progressTrack) progressTrack.setAttribute("aria-valuenow", "0");
      dropzone.classList.remove("is-disabled");
      dropzone.removeAttribute("aria-disabled");
      updateSubmitState();
    }
  };

  const validateFile = (file) => {
    if (!file) return "Choose a document to upload.";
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
        "That file is larger than " +
        MAX_MB +
        " MB. Choose a smaller file."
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
    if (titleInput) {
      titleInput.placeholder = "For example, Degree Certificate";
    }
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
    if (uploading) return;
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
        "You can upload one document at a time. The first file was selected.",
        "info"
      );
    }

    renderFile(file);

    if (titleInput && !titleInput.value.trim()) {
      titleInput.placeholder = "For example, " + baseName(file.name);
    }

    /* Allow the same file to be chosen again after removal. */
    fileInput.value = "";
  };

  fileInput.addEventListener("change", () => {
    handleFiles(fileInput.files);
  });

  dropzone.addEventListener("keydown", (event) => {
    if (uploading) return;
    if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
      event.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener("dragenter", (event) => {
    if (uploading) return;
    event.preventDefault();
    dragDepth += 1;
    dropzone.classList.add("is-dragover");
  });

  dropzone.addEventListener("dragover", (event) => {
    if (uploading) return;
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
    if (uploading) return;
    if (event.dataTransfer) handleFiles(event.dataTransfer.files);
  });

  if (fileRemove) {
    fileRemove.addEventListener("click", () => {
      if (uploading) return;
      clearFile();
      clearAlert();
    });
  }

  if (categoryInput) {
    categoryInput.addEventListener("change", clearCategoryError);
  }

  if (notesInput && notesCount) {
    notesInput.addEventListener("input", () => {
      notesCount.textContent = notesInput.value.length + " / 500";
    });
  }

  const resetForm = () => {
    selectedFile = null;
    form.reset();
    if (fileInput) fileInput.value = "";
    if (fileCard) fileCard.hidden = true;
    if (notesCount) notesCount.textContent = "0 / 500";
    clearAlert();
    clearCategoryError();
    if (progressBar) progressBar.style.width = "0%";
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", "0");
    dropzone.classList.remove("has-file", "is-dragover");
    if (titleInput) {
      titleInput.placeholder = "For example, Degree Certificate";
    }
    updateSubmitState();
  };

  const showSuccess = (name) => {
    setUploading(false);
    if (successName) successName.textContent = name || "Your document";
    resetForm();
    if (successEl) {
      successEl.hidden = false;
      try {
        successEl.focus({ preventScroll: true });
      } catch (error) {
        successEl.focus();
      }
      successEl.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
    }
    if (form) form.hidden = true;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (uploading) return;

    clearAlert();
    clearCategoryError();

    if (!selectedFile) {
      setAlert("Choose a document to upload first.");
      dropzone.focus();
      return;
    }

    if (!categoryInput || !categoryInput.value) {
      setCategoryError("Choose the document type.");
      if (categoryInput) categoryInput.focus();
      return;
    }

    const title =
      (titleInput && titleInput.value.trim()) || selectedFile.name;
    const meta = {
      title: title,
      category: categoryInput.value,
      reference: referenceInput ? referenceInput.value.trim() : "",
      description: notesInput ? notesInput.value.trim() : "",
    };

    setUploading(true);

    try {
      await api.uploadDocument(selectedFile, meta, (percent) => {
        setProgress(percent);
      });
      showSuccess(meta.title);
    } catch (error) {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      setUploading(false);
      setAlert(
        error && error.message
          ? error.message
          : "Upload failed. Please try again."
      );
      if (uploadBtn) uploadBtn.focus();
    }
  });

  if (uploadAgain) {
    uploadAgain.addEventListener("click", () => {
      if (successEl) successEl.hidden = true;
      if (form) form.hidden = false;
      resetForm();
      if (titleInput) titleInput.focus();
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
