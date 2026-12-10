/* ============================================================
   DocuChain — Profile settings
   ------------------------------------------------------------
   Handles the app shell (sidebar, account menu, sign-out), the
   editable profile details, notification preferences and the
   password form. All data goes through DocuChainAPI (js/api.js).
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
      "DocuChain profile settings is running on demo data. " +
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
     Shell account details + sign-out
     ---------------------------------------------------------- */
  const userNameEl = document.getElementById("dashUserName");
  const userWorkspaceEl = document.getElementById("dashUserWorkspace");
  const userAvatarEl = document.getElementById("dashUserAvatar");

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
     Profile references
     ---------------------------------------------------------- */
  const profileForm = document.getElementById("profileForm");
  const profileAlert = document.getElementById("profileAlert");
  const profileSaveState = document.getElementById("profileSaveState");
  const profileSubmit = document.getElementById("profileSubmit");
  const profileSubmitLabel = document.getElementById("profileSubmitLabel");
  const profileReset = document.getElementById("profileReset");

  const profileName = document.getElementById("profileName");
  const profileEmail = document.getElementById("profileEmail");
  const profileRole = document.getElementById("profileRole");
  const profilePhone = document.getElementById("profilePhone");
  const profileLocation = document.getElementById("profileLocation");

  const profileWorkspace = document.getElementById("profileWorkspace");
  const profileAvatar = document.getElementById("profileAvatar");
  const profileSummaryAvatar = document.getElementById("profileSummaryAvatar");
  const profileSummaryName = document.getElementById("profileSummaryName");
  const profileSummaryEmail = document.getElementById("profileSummaryEmail");
  const profileSummaryWorkspace = document.getElementById("profileSummaryWorkspace");
  const profileSummaryRole = document.getElementById("profileSummaryRole");
  const profileSummaryJoinedRow = document.getElementById("profileSummaryJoinedRow");
  const profileSummaryJoined = document.getElementById("profileSummaryJoined");

  const avatarInput = document.getElementById("avatarInput");
  const avatarCameraBtn = document.getElementById("avatarCameraBtn");
  const avatarUploadBtn = document.getElementById("avatarUploadBtn");
  const avatarRemoveBtn = document.getElementById("avatarRemoveBtn");
  const avatarState = document.getElementById("avatarState");

  const passwordForm = document.getElementById("passwordForm");
  const passwordAlert = document.getElementById("passwordAlert");
  const currentPassword = document.getElementById("currentPassword");
  const newPassword = document.getElementById("newPassword");
  const confirmPassword = document.getElementById("confirmPassword");
  const passwordSubmit = document.getElementById("passwordSubmit");
  const passwordSubmitLabel = document.getElementById("passwordSubmitLabel");
  const passwordStrength = document.getElementById("passwordStrength");
  const passwordStrengthLabel = document.getElementById("passwordStrengthLabel");
  const passwordStrengthSr = document.getElementById("passwordStrengthSr");
  const passwordStrengthRules = passwordStrength
    ? Array.from(passwordStrength.querySelectorAll("[data-rule]"))
    : [];

  const preferencesForm = document.getElementById("preferencesForm");
  const preferencesAlert = document.getElementById("preferencesAlert");
  const preferencesState = document.getElementById("preferencesState");
  const preferencesSubmit = document.getElementById("preferencesSubmit");
  const prefVerification = document.getElementById("prefVerification");
  const prefActivity = document.getElementById("prefActivity");
  const prefProduct = document.getElementById("prefProduct");

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phonePattern = /^[+()\d\s.-]{7,30}$/;

  const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
  const AVATAR_MAX_DIM = 512;

  let currentUser = null;
  let savedPreferences = null;
  let savedProfileValues = null;
  let profileBusy = false;

  /* ----------------------------------------------------------
     Small UI helpers
     ---------------------------------------------------------- */
  const setAlert = (element, message, kind) => {
    if (!element) return;
    element.textContent = message;
    element.className =
      "profile-alert" + (kind === "info" ? " is-info" : "");
    element.hidden = false;
  };

  const clearAlert = (element) => {
    if (!element) return;
    element.textContent = "";
    element.hidden = true;
    element.className = "profile-alert";
  };

  const setSaveState = (element, message, isError) => {
    if (!element) return;
    element.textContent = message || "";
    element.classList.toggle("is-error", Boolean(isError));
  };

  const initialsOf = (name) => {
    const parts = String(name || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "DC";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  };

  const setAvatar = (element, name, url) => {
    if (!element) return;
    element.textContent = "";
    if (url) {
      const image = document.createElement("img");
      image.src = url;
      image.alt = "";
      image.decoding = "async";
      element.appendChild(image);
    } else {
      element.textContent = initialsOf(name);
    }
  };

  const setAvatarState = (message, isError) => {
    if (!avatarState) return;
    avatarState.textContent = message || "";
    avatarState.classList.toggle("is-error", Boolean(isError));
  };

  const setAvatarBusy = (busy) => {
    if (avatarCameraBtn) avatarCameraBtn.disabled = busy;
    if (avatarUploadBtn) {
      avatarUploadBtn.disabled = busy;
      avatarUploadBtn.textContent = busy
        ? "Uploading\u2026"
        : currentUser && currentUser.avatarUrl
          ? "Change photo"
          : "Add photo";
    }
    if (avatarRemoveBtn) avatarRemoveBtn.disabled = busy;
    if (avatarInput) avatarInput.disabled = busy;
  };

  const loadImage = (url) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not decode the image."));
      image.src = url;
    });

  /* Shrink the photo before it leaves the browser. This keeps demo
     storage (sessionStorage) small and matches the 512 px avatar the
     backend should store. */
  const prepareAvatar = async (file) => {
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = await loadImage(objectUrl);
      const scale = Math.min(
        1,
        AVATAR_MAX_DIM / Math.max(image.width, image.height)
      );
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9)
      );
      if (!blob) throw new Error("Could not prepare the image.");
      return new File([blob], "avatar.jpg", { type: "image/jpeg" });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const setFieldError = (input, message) => {
    if (!input) return;
    const field = input.closest(".profile-field");
    const error = field ? field.querySelector(".profile-field-error") : null;
    if (field) field.classList.toggle("is-invalid", Boolean(message));
    if (error) {
      error.textContent = message || "";
      error.hidden = !message;
      if (message) {
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", error.id);
      }
    }
    if (!message) {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    }
  };

  const clearFormErrors = (form) => {
    if (!form) return;
    form.querySelectorAll(".profile-field").forEach((field) => {
      field.classList.remove("is-invalid");
    });
    form.querySelectorAll(".profile-field-error").forEach((error) => {
      error.textContent = "";
      error.hidden = true;
    });
    form.querySelectorAll("input").forEach((input) => {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    });
  };

  const formatJoined = (value) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", {
      month: "long",
      year: "numeric",
    }).format(date);
  };

  /* ----------------------------------------------------------
     Render account details
     ---------------------------------------------------------- */
  const renderAccount = (user) => {
    const data = user || {};
    const name = data.name || "My account";
    const email = data.email || "";
    const workspace = data.workspace || "Personal workspace";

    if (userNameEl) userNameEl.textContent = name;
    if (userWorkspaceEl) userWorkspaceEl.textContent = workspace;

    if (profileSummaryName) profileSummaryName.textContent = name;
    if (profileSummaryEmail) {
      profileSummaryEmail.textContent = email || "No email on file";
    }
    if (profileSummaryWorkspace) {
      profileSummaryWorkspace.textContent = workspace;
    }
    if (profileSummaryRole) {
      profileSummaryRole.textContent = data.role || "Not set";
    }
    if (profileWorkspace) profileWorkspace.textContent = workspace;

    const avatarUrl = data.avatarUrl || "";
    setAvatar(profileAvatar, name, avatarUrl);
    setAvatar(profileSummaryAvatar, name, avatarUrl);
    setAvatar(userAvatarEl, name, avatarUrl);
    if (avatarRemoveBtn) avatarRemoveBtn.hidden = !avatarUrl;
    if (avatarCameraBtn) {
      const label = avatarUrl ? "Change profile photo" : "Upload profile photo";
      avatarCameraBtn.setAttribute("aria-label", label);
      avatarCameraBtn.setAttribute("title", label);
    }
    if (avatarUploadBtn && !avatarUploadBtn.disabled) {
      avatarUploadBtn.textContent = avatarUrl ? "Change photo" : "Add photo";
    }

    const joined = formatJoined(data.joinedAt);
    if (profileSummaryJoinedRow && profileSummaryJoined) {
      profileSummaryJoinedRow.hidden = !joined;
      profileSummaryJoined.textContent = joined;
    }
  };

  const fillProfileForm = (user) => {
    const data = user || {};
    if (profileName) {
      profileName.value = data.name && data.name !== "My account" ? data.name : "";
    }
    if (profileEmail) profileEmail.value = data.email || "";
    if (profileRole) profileRole.value = data.role || "";
    if (profilePhone) profilePhone.value = data.phone || "";
    if (profileLocation) profileLocation.value = data.location || "";
  };

  const currentPreferences = () => ({
    verification: Boolean(prefVerification && prefVerification.checked),
    activity: Boolean(prefActivity && prefActivity.checked),
    product: Boolean(prefProduct && prefProduct.checked),
  });

  const samePreferences = (a, b) =>
    Boolean(a && b) &&
    a.verification === b.verification &&
    a.activity === b.activity &&
    a.product === b.product;

  const fillPreferences = (user) => {
    const prefs = (user && user.notifications) || {};
    if (prefVerification) prefVerification.checked = prefs.verification !== false;
    if (prefActivity) prefActivity.checked = prefs.activity !== false;
    if (prefProduct) prefProduct.checked = Boolean(prefs.product);
    savedPreferences = currentPreferences();
    if (preferencesSubmit) preferencesSubmit.disabled = true;
  };

  const updatePreferencesDirty = () => {
    if (!currentUser || !preferencesSubmit) return;
    preferencesSubmit.disabled = samePreferences(currentPreferences(), savedPreferences);
  };

  /* ----------------------------------------------------------
     Load the signed-in user
     ---------------------------------------------------------- */
  if (profileSubmit) profileSubmit.disabled = true;
  if (profileReset) profileReset.disabled = true;
  if (preferencesSubmit) preferencesSubmit.disabled = true;
  if (avatarCameraBtn) avatarCameraBtn.disabled = true;
  if (avatarUploadBtn) avatarUploadBtn.disabled = true;
  if (avatarRemoveBtn) avatarRemoveBtn.disabled = true;

  api
    .getCurrentUser()
    .then((user) => {
      currentUser = user;
      renderAccount(user);
      fillProfileForm(user);
      fillPreferences(user);
      savedProfileValues = readProfileValues();
      updateProfileDirty();
      if (avatarCameraBtn) avatarCameraBtn.disabled = false;
      if (avatarUploadBtn) avatarUploadBtn.disabled = false;
      if (avatarRemoveBtn) avatarRemoveBtn.disabled = false;
    })
    .catch((error) => {
      if (api.isAuthError(error)) {
        redirectToLogin();
        return;
      }
      if (profileSummaryEmail) {
        profileSummaryEmail.textContent = "Could not load your profile";
      }
      setAlert(
        profileAlert,
        "We couldn't load your profile. Refresh the page or try again shortly."
      );
      setSaveState(profileSaveState, "Not available", true);
    });

  /* ----------------------------------------------------------
     Personal information
     ---------------------------------------------------------- */
  const readProfileValues = () => ({
    name: profileName ? profileName.value.trim() : "",
    email: profileEmail ? profileEmail.value.trim() : "",
    role: profileRole ? profileRole.value.trim() : "",
    phone: profilePhone ? profilePhone.value.trim() : "",
    location: profileLocation ? profileLocation.value.trim() : "",
  });

  const profileIsDirty = () => {
    if (!savedProfileValues) return false;
    const values = readProfileValues();
    return Object.keys(values).some(
      (key) => values[key] !== savedProfileValues[key]
    );
  };

  const updateProfileDirty = () => {
    if (!profileSubmit) return;
    const dirty = profileIsDirty();
    profileSubmit.disabled = profileBusy || !dirty;
    if (profileReset) profileReset.disabled = profileBusy || !dirty;
  };

  /* Native "leave site?" prompt protects details the user has typed but
     not saved yet. It only appears while the form actually differs. */
  window.addEventListener("beforeunload", (event) => {
    if (!profileIsDirty()) return;
    event.preventDefault();
    event.returnValue = "";
  });

  const validateProfile = () => {
    if (!profileForm) return null;
    clearFormErrors(profileForm);
    clearAlert(profileAlert);

    const values = readProfileValues();
    let firstInvalid = null;

    const invalid = (input, message) => {
      setFieldError(input, message);
      if (!firstInvalid) firstInvalid = input;
    };

    if (!values.name) {
      invalid(profileName, "Enter your full name.");
    } else if (values.name.length < 2) {
      invalid(profileName, "Use at least 2 characters.");
    }

    if (!values.email) {
      invalid(profileEmail, "Enter your email address.");
    } else if (!emailPattern.test(values.email)) {
      invalid(profileEmail, "Enter a valid email address.");
    }

    if (values.phone && !phonePattern.test(values.phone)) {
      invalid(profilePhone, "Use only digits, spaces and + ( ) - .");
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }

    return values;
  };

  const setProfileBusy = (busy) => {
    profileBusy = busy;
    if (profileSubmitLabel) {
      profileSubmitLabel.textContent = busy ? "Saving\u2026" : "Save changes";
    }
    updateProfileDirty();
  };

  if (profileForm) {
    profileForm.addEventListener("input", (event) => {
      if (!event.target.matches("input")) return;
      setFieldError(event.target, "");
      setSaveState(profileSaveState, "");
      updateProfileDirty();
    });

    profileForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!currentUser) return;

      const values = validateProfile();
      if (!values) return;

      setProfileBusy(true);
      setSaveState(profileSaveState, "");

      try {
        const updated = await api.updateCurrentUser(values);
        const preferences = currentUser.notifications;
        currentUser = Object.assign({}, currentUser, updated || {});
        currentUser.notifications = preferences;
        renderAccount(currentUser);
        fillProfileForm(currentUser);
        savedProfileValues = readProfileValues();
        setSaveState(profileSaveState, "Changes saved");
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        setAlert(
          profileAlert,
          "We couldn't save your changes. Check your connection and try again."
        );
        setSaveState(profileSaveState, "Not saved", true);
      } finally {
        setProfileBusy(false);
      }
    });
  }

  if (profileReset) {
    profileReset.addEventListener("click", (event) => {
      event.preventDefault();
      if (!currentUser) return;
      clearFormErrors(profileForm);
      clearAlert(profileAlert);
      setSaveState(profileSaveState, "");
      fillProfileForm(currentUser);
      savedProfileValues = readProfileValues();
      updateProfileDirty();
      if (profileName) profileName.focus();
    });
  }

  /* ----------------------------------------------------------
     Profile photo
     ---------------------------------------------------------- */
  if (avatarInput) {
    const openAvatarPicker = () => {
      if (!currentUser) return;
      avatarInput.click();
    };

    if (avatarUploadBtn) avatarUploadBtn.addEventListener("click", openAvatarPicker);
    if (avatarCameraBtn) avatarCameraBtn.addEventListener("click", openAvatarPicker);

    avatarInput.addEventListener("change", async () => {
      const file = avatarInput.files && avatarInput.files[0];
      avatarInput.value = "";
      if (!file || !currentUser) return;

      if (AVATAR_TYPES.indexOf(file.type) === -1) {
        setAvatarState("Choose a JPG, PNG or WebP image.", true);
        return;
      }
      if (file.size > AVATAR_MAX_BYTES) {
        setAvatarState("That image is larger than 2 MB. Choose a smaller one.", true);
        return;
      }

      setAvatarState("");
      setAvatarBusy(true);
      try {
        const prepared = await prepareAvatar(file);
        const updated = await api.uploadAvatar(prepared);
        currentUser.avatarUrl =
          (updated && updated.avatarUrl) || currentUser.avatarUrl;
        renderAccount(currentUser);
        setAvatarState("Photo updated");
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        setAvatarState("We couldn't upload that photo. Try again.", true);
      } finally {
        setAvatarBusy(false);
      }
    });
  }

  if (avatarRemoveBtn) {
    avatarRemoveBtn.addEventListener("click", async () => {
      if (!currentUser) return;
      setAvatarState("");
      setAvatarBusy(true);
      try {
        await api.removeAvatar();
        currentUser.avatarUrl = "";
        renderAccount(currentUser);
        setAvatarState("Photo removed");
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        setAvatarState("We couldn't remove the photo. Try again.", true);
      } finally {
        setAvatarBusy(false);
      }
    });
  }

  /* ----------------------------------------------------------
     Notification preferences
     ---------------------------------------------------------- */
  if (preferencesForm) {
    preferencesForm.addEventListener("change", (event) => {
      if (!event.target.matches("input[type='checkbox']")) return;
      clearAlert(preferencesAlert);
      setSaveState(preferencesState, "");
      updatePreferencesDirty();
    });

    preferencesForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!currentUser) return;

      const notifications = currentPreferences();
      if (preferencesSubmit) {
        preferencesSubmit.disabled = true;
        preferencesSubmit.textContent = "Saving\u2026";
      }
      clearAlert(preferencesAlert);
      setSaveState(preferencesState, "");

      try {
        const updated = await api.updateCurrentUser({
          notifications: notifications,
        });
        currentUser = Object.assign({}, currentUser, updated || {});
        currentUser.notifications = notifications;
        savedPreferences = currentPreferences();
        setSaveState(preferencesState, "Preferences saved");
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        setAlert(
          preferencesAlert,
          "We couldn't save your preferences. Try again in a moment."
        );
        setSaveState(preferencesState, "Not saved", true);
      } finally {
        if (preferencesSubmit) {
          preferencesSubmit.textContent = "Save preferences";
        }
        updatePreferencesDirty();
      }
    });
  }

  /* ----------------------------------------------------------
     Password
     ---------------------------------------------------------- */
  const setPasswordBusy = (busy) => {
    if (passwordSubmit) passwordSubmit.disabled = busy;
    if (passwordSubmitLabel) {
      passwordSubmitLabel.textContent = busy ? "Updating\u2026" : "Update password";
    }
    [currentPassword, newPassword, confirmPassword].forEach((input) => {
      if (input) input.disabled = busy;
    });
  };

  const passwordChecks = (value) => {
    const text = value || "";
    return {
      length: text.length >= 8,
      case: /[a-z]/.test(text) && /[A-Z]/.test(text),
      number: /\d/.test(text),
      symbol: /[^A-Za-z0-9]/.test(text),
    };
  };

  const STRENGTH_LABELS = ["Weak", "Weak", "Fair", "Good", "Strong"];

  const updatePasswordStrength = () => {
    if (!passwordStrength) return;
    const value = newPassword ? newPassword.value : "";

    if (!value) {
      passwordStrength.hidden = true;
      passwordStrength.dataset.level = "0";
      if (passwordStrengthSr) passwordStrengthSr.textContent = "";
      passwordStrengthRules.forEach((rule) => rule.classList.remove("is-met"));
      return;
    }

    const checks = passwordChecks(value);
    const met = Object.keys(checks).filter((key) => checks[key]).length;
    const level = Math.max(1, met);
    const label = STRENGTH_LABELS[level] || "Weak";

    passwordStrength.hidden = false;
    passwordStrength.dataset.level = String(level);
    if (passwordStrengthLabel) passwordStrengthLabel.textContent = label;
    if (passwordStrengthSr) {
      passwordStrengthSr.textContent = "Password strength: " + label + ".";
    }
    passwordStrengthRules.forEach((rule) => {
      rule.classList.toggle("is-met", Boolean(checks[rule.dataset.rule]));
    });
  };

  const validatePassword = () => {
    if (!passwordForm) return null;
    clearFormErrors(passwordForm);
    clearAlert(passwordAlert);

    const current = currentPassword ? currentPassword.value : "";
    const next = newPassword ? newPassword.value : "";
    const confirm = confirmPassword ? confirmPassword.value : "";
    let firstInvalid = null;

    const invalid = (input, message) => {
      setFieldError(input, message);
      if (!firstInvalid) firstInvalid = input;
    };

    if (!current) {
      invalid(currentPassword, "Enter your current password.");
    }

    if (!next) {
      invalid(newPassword, "Enter a new password.");
    } else if (next.length < 8) {
      invalid(newPassword, "Use at least 8 characters.");
    } else if (current && next === current) {
      invalid(newPassword, "Choose a password different from your current one.");
    }

    if (!confirm) {
      invalid(confirmPassword, "Repeat the new password.");
    } else if (confirm !== next) {
      invalid(confirmPassword, "The passwords do not match.");
    }

    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }

    return { current_password: current, new_password: next };
  };

  if (passwordForm) {
    passwordForm.addEventListener("input", (event) => {
      if (!event.target.matches("input")) return;
      setFieldError(event.target, "");
      clearAlert(passwordAlert);
      if (event.target === newPassword) updatePasswordStrength();
    });

    passwordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = validatePassword();
      if (!values) return;

      setPasswordBusy(true);

      try {
        await api.updatePassword(values);
        passwordForm.reset();
        updatePasswordStrength();
        document.querySelectorAll("[data-reveal]").forEach((button) => {
          const input = document.getElementById(button.getAttribute("data-reveal"));
          if (!input) return;
          input.type = "password";
          button.setAttribute("aria-pressed", "false");
          button.setAttribute(
            "aria-label",
            "Show " +
              (input === currentPassword
                ? "current password"
                : input === newPassword
                  ? "new password"
                  : "confirmed password")
          );
        });
        setAlert(
          passwordAlert,
          config.useMockData
            ? "Demo mode: the password form works, but nothing is changed on a server."
            : "Your password has been updated.",
          "info"
        );
      } catch (error) {
        if (api.isAuthError(error)) {
          redirectToLogin();
          return;
        }
        setAlert(
          passwordAlert,
          error && error.status === 400
            ? "Your current password may be incorrect. Try again."
            : "We couldn't update your password. Try again in a moment."
        );
      } finally {
        setPasswordBusy(false);
      }
    });
  }

  document.querySelectorAll("[data-reveal]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.getAttribute("data-reveal"));
      if (!input) return;
      const isVisible = button.getAttribute("aria-pressed") === "true";
      input.type = isVisible ? "password" : "text";
      button.setAttribute("aria-pressed", String(!isVisible));
      button.setAttribute(
        "aria-label",
        (isVisible ? "Show " : "Hide ") +
          (input === currentPassword
            ? "current password"
            : input === newPassword
              ? "new password"
              : "confirmed password")
      );
      input.focus();
    });
  });
});
