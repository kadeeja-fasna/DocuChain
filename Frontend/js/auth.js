/* ============================================================
   DocuChain — auth page behaviour (login + register)
   - client-side form validation
   - show / hide password
   - password strength meter (register)
   - subtle network animation behind the page

   NOTE: submit handlers are front-end demos. Replace the blocks
   marked "BACKEND INTEGRATION" with fetch() calls to your Django
   views (e.g. /accounts/login/, /accounts/register/).
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  initNetworkCanvas();
  initPasswordToggles();
  initLoginForm();
  initRegisterForm();
  initForgotPasswordForm();
});

/* ------------------------------------------------------------
   Glowing network mesh (same idea as the home page hero)
   ------------------------------------------------------------ */
function initNetworkCanvas() {
  const canvas = document.getElementById("authCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let particles = [];
  let animationId = null;

  function resizeCanvas() {
    const shell = canvas.parentElement;
    canvas.width = shell.clientWidth;
    canvas.height = shell.clientHeight;
    initParticles();
  }

  function initParticles() {
    const count = Math.min(34, Math.floor(canvas.width / 44));
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.26,
      vy: (Math.random() - 0.5) * 0.26,
      radius: Math.random() * 1.7 + 0.9
    }));
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;

      if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(125, 211, 252, 0.42)";
      ctx.fill();

      for (let j = i + 1; j < particles.length; j++) {
        const q = particles[j];
        const dist = Math.hypot(p.x - q.x, p.y - q.y);

        if (dist < 150) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - dist / 150) * 0.15})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    if (!reduceMotion) {
      animationId = requestAnimationFrame(draw);
    }
  }

  resizeCanvas();
  draw();

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (animationId) cancelAnimationFrame(animationId);
      resizeCanvas();
      draw();
    }, 150);
  });
}

/* ------------------------------------------------------------
   Password visibility (works for every .auth-toggle on the page)
   ------------------------------------------------------------ */
function initPasswordToggles() {
  document.querySelectorAll(".auth-toggle").forEach((toggle) => {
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
function initLoginForm() {
  const form = document.getElementById("loginForm");
  if (!form) return;

  const emailField = document.getElementById("emailField");
  const emailInput = document.getElementById("email");
  const emailError = document.getElementById("emailError");
  const passwordField = document.getElementById("passwordField");
  const passwordInput = document.getElementById("password");
  const passwordError = document.getElementById("passwordError");
  const submitBtn = document.getElementById("loginBtn");
  const submitLabel = document.getElementById("loginBtnLabel");
  const status = document.getElementById("loginStatus");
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

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const emailOk = validateEmail();
    const passwordOk = validatePassword();

    if (!emailOk || !passwordOk) {
      (emailOk ? passwordInput : emailInput).focus();
      return;
    }

    submitBtn.dataset.state = "loading";
    submitLabel.textContent = "Signing in…";
    status.className = "auth-status";
    status.textContent = "";

    /* ------------------ BACKEND INTEGRATION ------------------
       Replace this timer with your Django login request, e.g.:

       const response = await fetch("/accounts/login/", {
         method: "POST",
         headers: {
           "Content-Type": "application/json",
           "X-CSRFToken": getCookie("csrftoken")
         },
         body: JSON.stringify({
           email: emailInput.value.trim(),
           password: passwordInput.value,
           remember: document.getElementById("remember").checked
         })
       });

       if (response.ok) { window.location.href = "dashboard.html"; }
       else { show an "invalid email or password" error }
       --------------------------------------------------------- */
    window.setTimeout(() => {
      setSuccessButton(submitBtn, submitLabel, "Signed in");
      status.className = "auth-status success";
      status.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/>' +
        '<path d="M8.2 12.3L10.8 15L15.8 9.6" stroke="currentColor" stroke-width="1.8" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span>Credentials accepted. <a href="' +
        successUrl +
        '">Continue to dashboard →</a></span>';
    }, 800);
  });
}

/* ------------------------------------------------------------
   Register
   ------------------------------------------------------------ */
function initRegisterForm() {
  const form = document.getElementById("registerForm");
  if (!form) return;

  const nameField = document.getElementById("nameField");
  const nameInput = document.getElementById("fullName");
  const nameError = document.getElementById("nameError");
  const emailField = document.getElementById("emailField");
  const emailInput = document.getElementById("email");
  const emailError = document.getElementById("emailError");
  const passwordField = document.getElementById("passwordField");
  const passwordInput = document.getElementById("password");
  const passwordError = document.getElementById("passwordError");
  const confirmField = document.getElementById("confirmField");
  const confirmInput = document.getElementById("confirmPassword");
  const confirmError = document.getElementById("confirmError");
  const termsField = document.getElementById("termsField");
  const termsInput = document.getElementById("terms");
  const termsError = document.getElementById("termsError");
  const strength = document.getElementById("passwordStrength");
  const strengthText = document.getElementById("passwordStrengthText");
  const submitBtn = document.getElementById("registerBtn");
  const submitLabel = document.getElementById("registerBtnLabel");
  const status = document.getElementById("registerStatus");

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

  form.addEventListener("submit", (event) => {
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
    submitLabel.textContent = "Creating account…";
    status.className = "auth-status";
    status.textContent = "";

    /* ------------------ BACKEND INTEGRATION ------------------
       Replace this timer with your Django register request, e.g.:

       const response = await fetch("/accounts/register/", {
         method: "POST",
         headers: {
           "Content-Type": "application/json",
           "X-CSRFToken": getCookie("csrftoken")
         },
         body: JSON.stringify({
           full_name: nameInput.value.trim(),
           email: emailInput.value.trim(),
           password: passwordInput.value
         })
       });
       --------------------------------------------------------- */
    window.setTimeout(() => {
      setSuccessButton(submitBtn, submitLabel, "Account created");
      status.className = "auth-status success";
      status.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/>' +
        '<path d="M8.2 12.3L10.8 15L15.8 9.6" stroke="currentColor" stroke-width="1.8" ' +
        'stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span>Account created. <a href="login.html">Sign in to continue →</a></span>';
    }, 900);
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

  form.addEventListener("submit", (event) => {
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

    /* ------------------ BACKEND INTEGRATION ------------------
       Replace this timer with your password reset request, e.g.:

       await fetch("/accounts/password-reset/", {
         method: "POST",
         headers: {
           "Content-Type": "application/json",
           "X-CSRFToken": getCookie("csrftoken")
         },
         body: JSON.stringify({ email })
       });

       Always show the same confirmation, even when no account
       exists, so the page never reveals registered addresses.
       --------------------------------------------------------- */
    window.setTimeout(() => {
      submitBtn.dataset.state = "idle";
      submitBtn.disabled = false;
      submitLabel.textContent = "Send reset link";
      showSentState(email);
    }, 900);
  });

  resendBtn.addEventListener("click", () => {
    if (resendBtn.disabled) return;

    resendBtn.disabled = true;
    resendBtn.textContent = "Sending…";
    resendNote.textContent = "";

    window.setTimeout(() => {
      startCooldown(30);
      resendNote.textContent = "A new reset link is on its way.";
    }, 800);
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
