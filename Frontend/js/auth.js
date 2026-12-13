/* ============================================================
   DocuChain — auth page behaviour (login, register, reset, contact)
   - client-side form validation
   - show / hide password
   - password strength meter (register)
   - real Django API calls (/api/auth/*, /api/contact)

   The API lives on the same origin under /api. Django owns the
   session cookie and the csrftoken cookie; every write sends
   X-CSRFToken, exactly like js/api.js does.
   ============================================================ */

const API_BASE = "/api";

document.addEventListener("DOMContentLoaded", () => {
  initPasswordToggles();
  initLoginForm();
  initRegisterForm();
  initForgotPasswordForm();
  initResetConfirmForm();
  initContactForm();
});

/* ------------------------------------------------------------
   API helpers
   ------------------------------------------------------------ */
function getCookie(name) {
  const match = document.cookie.match(
    new RegExp("(?:^|;\\s*)" + name + "=([^;]+)")
  );
  return match ? decodeURIComponent(match[1]) : "";
}

/* Django sets csrftoken on GET /api/health. Fetch it before the
   first POST so a fresh visitor can submit a form. */
async function ensureCsrfCookie() {
  if (getCookie("csrftoken")) return;
  try {
    await fetch(API_BASE + "/health", { credentials: "include" });
  } catch (error) {
    /* the submit itself will report a network problem */
  }
}

async function apiPost(path, body) {
  const response = await fetch(API_BASE + path, {
    method: "POST",
    credentials: "include",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-CSRFToken": getCookie("csrftoken")
    },
    body: JSON.stringify(body)
  });

  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }
  return { ok: response.ok, status: response.status, data: data };
}

/* Turn DRF's {"detail": ...} or {"field": ["message"]} into one line. */
function apiMessage(result, fallback) {
  const data = result && result.data;
  if (!data) return fallback;
  if (typeof data.detail === "string") return data.detail;

  const keys = Object.keys(data);
  for (let i = 0; i < keys.length; i++) {
    const value = data[keys[i]];
    if (Array.isArray(value) && value.length) return String(value[0]);
    if (typeof value === "string" && value) return value;
  }
  return fallback;
}

function showFormError(statusEl, message) {
  statusEl.className = "auth-status error";
  statusEl.textContent = message;
}

function showFormSuccess(statusEl, html) {
  statusEl.className = "auth-status success";
  statusEl.innerHTML = html;
}


/* ------------------------------------------------------------
   Password visibility (works for every .auth-toggle on the page)
   ------------------------------------------------------------ */
function initPasswordToggles(root = document) {
  root.querySelectorAll(".auth-toggle").forEach((toggle) => {
    const wrap = toggle.closest(".auth-input-wrap");
    const input = wrap ? wrap.querySelector("input") : null;
    if (!input) return;

    toggle.addEventListener("click", () => {
      const isVisible = input.type === "text";
      input.type = isVisible ? "password" : "text";
      toggle.setAttribute("aria-pressed", String(!isVisible));
      toggle.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
      input.focus({ preventScroll: true });
    });
  });
}

/* Shared validation helper */
function makeFieldValidator(field, errorEl) {
  return function (message) {
    if (message) {
      field.classList.add("invalid");
      errorEl.textContent = message;
      return false;
    }
    field.classList.remove("invalid");
    errorEl.textContent = "";
    return true;
  };
}

function clearFieldError(field, errorEl) {
  if (field.classList.contains("invalid")) {
    field.classList.remove("invalid");
    errorEl.textContent = "";
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function setSuccessButton(btn, label, text) {
  btn.dataset.state = "success";
  btn.disabled = true;
  label.textContent = text;
}

function resetButton(btn, label, text) {
  btn.dataset.state = "idle";
  btn.disabled = false;
  label.textContent = text;
}

/* ------------------------------------------------------------
   Login
   ------------------------------------------------------------ */
function initLoginForm(root = document, idPrefix = "") {
  const byId = (id) => root.querySelector("#" + idPrefix + id);
  const form = byId("loginForm");
  if (!form) return;

  const emailField = byId("emailField");
  const emailInput = byId("email");
  const emailError = byId("emailError");
  const passwordField = byId("passwordField");
  const passwordInput = byId("password");
  const passwordError = byId("passwordError");
  const submitBtn = byId("loginBtn");
  const submitLabel = byId("loginBtnLabel");
  const status = byId("loginStatus");
  const successUrl = form.getAttribute("data-success-url") || "dashboard.html";

  const setEmailError = makeFieldValidator(emailField, emailError);
  const setPasswordError = makeFieldValidator(passwordField, passwordError);

  function validateEmail() {
    const value = emailInput.value.trim();
    if (!value) return setEmailError("Enter your email address.");
    if (!EMAIL_PATTERN.test(value)) {
      return setEmailError("Enter a valid email, like name@example.com.");
    }
    return setEmailError("");
  }

  function validatePassword() {
    const value = passwordInput.value;
    if (!value) return setPasswordError("Enter your password.");
    if (value.length < 6) {
      return setPasswordError("Password must be at least 6 characters.");
    }
    return setPasswordError("");
  }

  emailInput.addEventListener("blur", () => {
    if (emailInput.value.trim()) validateEmail();
  });
  passwordInput.addEventListener("blur", () => {
    if (passwordInput.value) validatePassword();
  });

  [emailInput, passwordInput].forEach((input) => {
    input.addEventListener("input", () => {
      const field = input === emailInput ? emailField : passwordField;
      const errorEl = input === emailInput ? emailError : passwordError;
      clearFieldError(field, errorEl);

      if (submitBtn.dataset.state === "success") {
        resetButton(submitBtn, submitLabel, "Sign in");
        status.textContent = "";
        status.className = "auth-status";
      }
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const emailOk = validateEmail();
    const passwordOk = validatePassword();

    if (!emailOk || !passwordOk) {
      (emailOk ? passwordInput : emailInput).focus();
      return;
    }

    submitBtn.dataset.state = "loading";
    submitBtn.disabled = true;
    submitLabel.textContent = "Signing in…";
    status.className = "auth-status";
    status.textContent = "";

    await ensureCsrfCookie();

    try {
      const rememberInput = byId("remember");
      const result = await apiPost("/auth/login", {
        email: emailInput.value.trim(),
        password: passwordInput.value,
        remember: rememberInput ? rememberInput.checked : false
      });

      if (result.ok) {
        setSuccessButton(submitBtn, submitLabel, "Signed in");
        showFormSuccess(
          status,
          '<span>Signed in. <a href="' +
            successUrl +
            '">Continue to dashboard →</a></span>'
        );
        window.setTimeout(() => {
          window.location.href = successUrl;
        }, 700);
        return;
      }

      resetButton(submitBtn, submitLabel, "Sign in");
      showFormError(
        status,
        result.status === 429
          ? apiMessage(result, "Too many attempts. Try again in 15 minutes.")
          : "Email or password is incorrect."
      );
      passwordInput.focus();
      passwordInput.select();
    } catch (error) {
      resetButton(submitBtn, submitLabel, "Sign in");
      showFormError(status, "Cannot reach the server. Is the API running?");
    }
  });
}

/* ------------------------------------------------------------
   Register
   ------------------------------------------------------------ */
function initRegisterForm(root = document, idPrefix = "") {
  const byId = (id) => root.querySelector("#" + idPrefix + id);
  const form = byId("registerForm");
  if (!form) return;

  const nameField = byId("nameField");
  const nameInput = byId("fullName");
  const nameError = byId("nameError");
  const emailField = byId("emailField");
  const emailInput = byId("email");
  const emailError = byId("emailError");
  const passwordField = byId("passwordField");
  const passwordInput = byId("password");
  const passwordError = byId("passwordError");
  const confirmField = byId("confirmField");
  const confirmInput = byId("confirmPassword");
  const confirmError = byId("confirmError");
  const termsField = byId("termsField");
  const termsInput = byId("terms");
  const termsError = byId("termsError");
  const strength = byId("passwordStrength");
  const strengthText = byId("passwordStrengthText");
  const submitBtn = byId("registerBtn");
  const submitLabel = byId("registerBtnLabel");
  const status = byId("registerStatus");

  const setNameError = makeFieldValidator(nameField, nameError);
  const setEmailError = makeFieldValidator(emailField, emailError);
  const setPasswordError = makeFieldValidator(passwordField, passwordError);
  const setConfirmError = makeFieldValidator(confirmField, confirmError);

  const STRENGTH_LABELS = {
    0: "Use 8+ characters with a number and a symbol.",
    1: "Weak password — add a number or symbol.",
    2: "Medium password — add mixed case or a symbol.",
    3: "Strong password."
  };

  function updateStrength() {
    const value = passwordInput.value;
    if (!value) {
      strength.dataset.level = "0";
      strengthText.textContent = STRENGTH_LABELS[0];
      return;
    }

    let score = 0;
    if (value.length >= 8) score++;
    if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
    if (/\d/.test(value)) score++;
    if (/[^A-Za-z0-9]/.test(value)) score++;

    const level = Math.max(1, Math.min(3, score));
    strength.dataset.level = String(level);
    strengthText.textContent = STRENGTH_LABELS[level];
  }

  function validateName() {
    const value = nameInput.value.trim();
    if (!value) return setNameError("Enter your full name.");
    if (value.length < 2) return setNameError("Name is too short.");
    return setNameError("");
  }

  function validateEmail() {
    const value = emailInput.value.trim();
    if (!value) return setEmailError("Enter your email address.");
    if (!EMAIL_PATTERN.test(value)) {
      return setEmailError("Enter a valid email, like name@example.com.");
    }
    return setEmailError("");
  }

  function validatePassword() {
    const value = passwordInput.value;
    if (!value) return setPasswordError("Choose a password.");
    if (value.length < 8) {
      return setPasswordError("Use at least 8 characters.");
    }
    return setPasswordError("");
  }

  function validateConfirm() {
    if (!confirmInput.value) return setConfirmError("Re-enter your password.");
    if (confirmInput.value !== passwordInput.value) {
      return setConfirmError("Passwords do not match.");
    }
    return setConfirmError("");
  }

  function validateTerms() {
    if (!termsInput.checked) {
      termsField.classList.add("invalid");
      termsError.textContent = "Please accept the terms to continue.";
      return false;
    }
    termsField.classList.remove("invalid");
    termsError.textContent = "";
    return true;
  }

  passwordInput.addEventListener("input", updateStrength);

  const validators = [
    [nameInput, nameField, nameError, validateName],
    [emailInput, emailField, emailError, validateEmail],
    [passwordInput, passwordField, passwordError, validatePassword],
    [confirmInput, confirmField, confirmError, validateConfirm]
  ];

  validators.forEach(([input, field, errorEl, validate]) => {
    input.addEventListener("blur", () => {
      if (input.value) validate();
    });
    input.addEventListener("input", () => {
      clearFieldError(field, errorEl);
      if (submitBtn.dataset.state === "success") {
        resetButton(submitBtn, submitLabel, "Create account");
        status.textContent = "";
        status.className = "auth-status";
      }
    });
  });

  termsInput.addEventListener("change", () => {
    if (termsInput.checked) {
      termsField.classList.remove("invalid");
      termsError.textContent = "";
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const checks = [
      [validateName(), nameInput],
      [validateEmail(), emailInput],
      [validatePassword(), passwordInput],
      [validateConfirm(), confirmInput],
      [validateTerms(), termsInput]
    ];

    const firstInvalid = checks.find(([ok]) => !ok);
    if (firstInvalid) {
      firstInvalid[1].focus();
      return;
    }

    submitBtn.dataset.state = "loading";
    submitBtn.disabled = true;
    submitLabel.textContent = "Creating account…";
    status.className = "auth-status";
    status.textContent = "";

    await ensureCsrfCookie();

    try {
      const successUrl = form.getAttribute("data-success-url") || "dashboard.html";
      const result = await apiPost("/auth/register", {
        name: nameInput.value.trim(),
        email: emailInput.value.trim(),
        password: passwordInput.value
      });

      if (result.ok) {
        setSuccessButton(submitBtn, submitLabel, "Account created");
        showFormSuccess(
          status,
          '<span>Account created. <a href="' +
            successUrl +
            '">Continue to dashboard →</a></span>'
        );
        window.setTimeout(() => {
          window.location.href = successUrl;
        }, 900);
        return;
      }

      resetButton(submitBtn, submitLabel, "Create account");
      const data = result.data || {};
      if (Array.isArray(data.name)) setNameError(String(data.name[0]));
      if (Array.isArray(data.email)) setEmailError(String(data.email[0]));
      if (Array.isArray(data.password)) setPasswordError(String(data.password[0]));
      showFormError(status, apiMessage(result, "Could not create the account."));
      if (Array.isArray(data.password)) passwordInput.focus();
      else if (Array.isArray(data.email)) emailInput.focus();
    } catch (error) {
      resetButton(submitBtn, submitLabel, "Create account");
      showFormError(status, "Cannot reach the server. Is the API running?");
    }
  });
}

/* ------------------------------------------------------------
   Forgot password
   ------------------------------------------------------------ */
function initForgotPasswordForm() {
  const form = document.getElementById("forgotForm");
  if (!form) return;

  const card = document.getElementById("resetCard");
  const emailField = document.getElementById("emailField");
  const emailInput = document.getElementById("email");
  const emailError = document.getElementById("emailError");
  const submitBtn = document.getElementById("resetBtn");
  const submitLabel = document.getElementById("resetBtnLabel");
  const status = document.getElementById("resetStatus");
  const sentTitle = document.getElementById("resetSentTitle");
  const sentEmail = document.getElementById("sentEmail");
  const resendBtn = document.getElementById("resendBtn");
  const resendNote = document.getElementById("resendNote");
  const changeEmailBtn = document.getElementById("changeEmailBtn");

  if (
    !card ||
    !emailField ||
    !emailInput ||
    !emailError ||
    !submitBtn ||
    !submitLabel ||
    !status ||
    !sentTitle ||
    !sentEmail ||
    !resendBtn ||
    !resendNote ||
    !changeEmailBtn
  ) {
    return;
  }

  const setEmailError = makeFieldValidator(emailField, emailError);
  let cooldownTimer = null;

  function validateEmail() {
    const value = emailInput.value.trim();
    if (!value) return setEmailError("Enter your email address.");
    if (!EMAIL_PATTERN.test(value)) {
      return setEmailError("Enter a valid email, like name@example.com.");
    }
    return setEmailError("");
  }

  function setResendLabel(seconds) {
    resendBtn.textContent = seconds > 0 ? "Resend in " + seconds + "s" : "Resend email";
    resendBtn.disabled = seconds > 0;
  }

  function startCooldown(seconds) {
    window.clearInterval(cooldownTimer);
    let remaining = seconds;
    setResendLabel(remaining);

    cooldownTimer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(cooldownTimer);
        cooldownTimer = null;
        setResendLabel(0);
        return;
      }
      setResendLabel(remaining);
    }, 1000);
  }

  function showSentState(email) {
    sentEmail.textContent = email;
    resendNote.textContent = "";
    card.classList.add("is-sent");
    status.className = "auth-status";
    status.textContent = "";
    startCooldown(30);
    window.setTimeout(() => sentTitle.focus(), 80);
  }

  emailInput.addEventListener("blur", () => {
    if (emailInput.value.trim()) validateEmail();
  });

  emailInput.addEventListener("input", () => {
    clearFieldError(emailField, emailError);
    if (submitBtn.dataset.state !== "idle") {
      submitBtn.dataset.state = "idle";
      submitBtn.disabled = false;
      submitLabel.textContent = "Send reset link";
    }
    status.className = "auth-status";
    status.textContent = "";
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitBtn.dataset.state === "loading") return;

    if (!validateEmail()) {
      emailInput.focus();
      return;
    }

    const email = emailInput.value.trim();

    submitBtn.dataset.state = "loading";
    submitBtn.disabled = true;
    submitLabel.textContent = "Sending link…";
    status.className = "auth-status";
    status.textContent = "";

    const sent = await sendResetLink(email);

    submitBtn.dataset.state = "idle";
    submitBtn.disabled = false;
    submitLabel.textContent = "Send reset link";
    if (sent) showSentState(email);
  });

  /* 204 for every address, so this page never reveals which emails
     have accounts. Only a network/rate-limit failure changes the UI. */
  async function sendResetLink(email) {
    await ensureCsrfCookie();
    try {
      const result = await apiPost("/auth/password-reset", { email: email });
      if (result.status === 429) {
        showFormError(
          status,
          apiMessage(result, "Too many requests. Try again shortly.")
        );
        return false;
      }
      return true;
    } catch (error) {
      showFormError(status, "Cannot reach the server. Is the API running?");
      return false;
    }
  }

  resendBtn.addEventListener("click", async () => {
    if (resendBtn.disabled) return;

    resendBtn.disabled = true;
    resendBtn.textContent = "Sending…";
    resendNote.textContent = "";

    const sent = await sendResetLink(emailInput.value.trim());
    if (sent) {
      startCooldown(30);
      resendNote.textContent = "A new reset link is on its way.";
      return;
    }

    resendBtn.disabled = false;
    resendBtn.textContent = "Resend email";
  });

  changeEmailBtn.addEventListener("click", () => {
    window.clearInterval(cooldownTimer);
    cooldownTimer = null;
    setResendLabel(0);
    resendNote.textContent = "";
    card.classList.remove("is-sent");
    emailInput.focus();
    emailInput.select();
  });
}

/* ------------------------------------------------------------
   Step 3 of the reset flow: the emailed link carries ?uid=..&token=..
   ------------------------------------------------------------ */
function initResetConfirmForm() {
  const byId = (id) => document.getElementById(id);

  const form = byId("newPasswordForm");
  if (!form) return;

  const params = new URLSearchParams(window.location.search);
  const uid = params.get("uid") || "";
  const token = params.get("token") || "";
  if (!uid || !token) return;

  const card = byId("resetCard");
  if (card) {
    card.classList.add("is-resetting");
    card.classList.remove("is-sent");
    card.querySelectorAll(".fp-step").forEach((step) => {
      step.classList.toggle("is-active", step.dataset.step === "3");
    });
  }

  const passwordInput = byId("newPassword");
  const confirmInput = byId("newPasswordConfirm");
  const passwordError = byId("newPasswordError");
  const confirmError = byId("newPasswordConfirmError");
  const submitBtn = byId("newPasswordBtn");
  const submitLabel = byId("newPasswordBtnLabel");
  const status = byId("newPasswordStatus");

  [passwordInput, confirmInput].forEach((input) => {
    input.addEventListener("input", () => {
      passwordError.textContent = "";
      confirmError.textContent = "";
      status.textContent = "";
      status.className = "auth-status";
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    passwordError.textContent = "";
    confirmError.textContent = "";
    status.className = "auth-status";
    status.textContent = "";

    const password = passwordInput.value;
    let valid = true;

    if (password.length < 8) {
      passwordError.textContent = "Use at least 8 characters.";
      valid = false;
    }
    if (confirmInput.value !== password) {
      confirmError.textContent = "The two passwords do not match.";
      valid = false;
    }
    if (!valid) {
      (password.length < 8 ? passwordInput : confirmInput).focus();
      return;
    }

    submitBtn.dataset.state = "loading";
    submitBtn.disabled = true;
    submitLabel.textContent = "Saving…";

    await ensureCsrfCookie();

    try {
      const result = await apiPost("/auth/password-reset/confirm", {
        uid: uid,
        token: token,
        new_password: password
      });

      if (result.ok) {
        form.reset();
        form.querySelectorAll(".auth-field, .auth-submit").forEach((el) => {
          el.style.display = "none";
        });
        showFormSuccess(
          status,
          '<span>Password changed. <a href="login.html">Sign in with the new password →</a></span>'
        );
        return;
      }

      const data = result.data || {};
      if (Array.isArray(data.new_password)) {
        passwordError.textContent = String(data.new_password[0]);
      }
      showFormError(
        status,
        apiMessage(result, "That reset link is invalid or has already been used.")
      );
      resetButton(submitBtn, submitLabel, "Save new password");
    } catch (error) {
      showFormError(status, "Cannot reach the server. Is the API running?");
      resetButton(submitBtn, submitLabel, "Save new password");
    }
  });
}

/* ------------------------------------------------------------
   Contact page (pages/contact.html) -> POST /api/contact
   ------------------------------------------------------------ */
function initContactForm() {
  const byId = (id) => document.getElementById(id);

  const form = byId("contactForm");
  if (!form) return;

  const nameInput = byId("contactName");
  const emailInput = byId("contactEmail");
  const subjectInput = byId("contactSubject");
  const messageInput = byId("contactMessage");
  const submitBtn = byId("contactSubmit");
  const status = byId("contactStatus");

  const errors = {
    name: byId("contactNameError"),
    email: byId("contactEmailError"),
    subject: byId("contactSubjectError"),
    message: byId("contactMessageError")
  };

  function clearErrors() {
    Object.keys(errors).forEach((key) => {
      if (errors[key]) errors[key].textContent = "";
    });
    status.textContent = "";
    status.className = "contact-form-status";
  }

  [nameInput, emailInput, subjectInput, messageInput].forEach((input) => {
    if (!input) return;
    input.addEventListener("input", clearErrors);
    input.addEventListener("change", clearErrors);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErrors();

    const payload = {
      name: nameInput.value.trim(),
      email: emailInput.value.trim(),
      subject: subjectInput.value,
      message: messageInput.value.trim()
    };

    let valid = true;
    if (payload.name.length < 2) {
      errors.name.textContent = "Please enter your name.";
      valid = false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) {
      errors.email.textContent = "Please enter a valid email address.";
      valid = false;
    }
    if (!payload.subject) {
      errors.subject.textContent = "Please choose a topic.";
      valid = false;
    }
    if (payload.message.length < 10) {
      errors.message.textContent = "Please write a little more detail.";
      valid = false;
    }
    if (!valid) {
      const first = form.querySelector(".contact-form-error:not(:empty)");
      if (first) first.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Sending…";

    await ensureCsrfCookie();

    try {
      const result = await apiPost("/contact", payload);

      if (result.ok) {
        form.reset();
        status.className = "contact-form-status";
        status.textContent =
          (result.data && result.data.detail) ||
          "Thanks — your message reached us. We reply within 1–2 days.";
        return;
      }

      const data = result.data || {};
      Object.keys(errors).forEach((key) => {
        const value = data[key];
        if (errors[key] && Array.isArray(value) && value.length) {
          errors[key].textContent = String(value[0]);
        }
      });
      status.className = "contact-form-status error";
      status.textContent = apiMessage(result, "Could not send your message.");
    } catch (error) {
      status.className = "contact-form-status error";
      status.textContent = "Cannot reach the server. Is the API running?";
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Send message";
    }
  });
}
