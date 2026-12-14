/* ============================================================
   DocuChain — shared sign-in / register popup
   ------------------------------------------------------------
   Turns the Login / Register links on public pages into a modal
   dialog, in the same spirit as the sign-out confirmation.

   The dialog loads the real form from login.html / register.html
   and re-uses js/auth.js for validation, so there is only one copy
   of each form. login.html and register.html themselves present
   the same card as a popup and fall back to the home page when
   closed.

   Requires: css/auth.css, css/auth-modal.css, js/auth.js.
   ============================================================ */

(function () {
  "use strict";

  var DIALOG_ID = "authModal";
  var ID_PREFIX = "am-";
  var cardCache = {};
  var dialog = null;
  var view = null;
  var opener = null;
  var currentMode = null;
  var loading = false;

  function isAuthPage() {
    return document.body.classList.contains("auth-page");
  }

  /* Public pages live at the site root or in /pages/. */
  function pageBase() {
    return /\/pages\/[^/]*$/.test(window.location.pathname) ? "" : "pages/";
  }

  function authPageUrl(mode) {
    return pageBase() + (mode === "register" ? "register.html" : "login.html");
  }

  function homeUrl() {
    return pageBase() === "" ? "../index.html" : "index.html";
  }

  function buildDialog() {
    if (dialog) return dialog;

    dialog = document.createElement("dialog");
    dialog.id = DIALOG_ID;
    dialog.className = "auth-modal";
    dialog.setAttribute("aria-label", "Sign in to DocuChain");
    dialog.innerHTML =
      '<button type="button" class="auth-modal-close" id="authModalClose"' +
      ' aria-label="Close sign in">' +
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M6 6L18 18M18 6L6 18" stroke="currentColor" stroke-width="2"' +
      ' stroke-linecap="round"/></svg></button>' +
      '<div class="auth-modal-inner">' +
      '<div class="auth-modal-view" id="authModalView"></div>' +
      "</div>";

    document.body.appendChild(dialog);
    view = dialog.querySelector("#authModalView");

    dialog.querySelector("#authModalClose").addEventListener("click", closeDialog);

    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      closeDialog();
    });

    dialog.addEventListener("click", function (event) {
      var link = event.target.closest ? event.target.closest("a") : null;
      if (link) {
        handleDialogLink(link, event);
        return;
      }
      /* Clicking the dimmed backdrop (the dialog element itself). */
      if (event.target === dialog) closeDialog();
    });

    dialog.addEventListener("close", function () {
      document.body.classList.remove("auth-modal-open");
    });

    return dialog;
  }

  function closeDialog() {
    if (!dialog || !dialog.open) return;

    document.body.classList.remove("auth-modal-open");
    dialog.close();

    if (isAuthPage()) {
      window.location.href = homeUrl();
      return;
    }

    if (opener && document.contains(opener) && opener.offsetParent !== null) {
      opener.focus({ preventScroll: true });
    }
    opener = null;
    currentMode = null;
  }

  function openDialog(mode, trigger) {
    if (isAuthPage() || loading) return;

    if (window.location.protocol === "file:") {
      window.location.href = authPageUrl(mode);
      return;
    }

    buildDialog();
    if (trigger) opener = trigger;

    document.body.classList.add("auth-modal-open");

    if (!dialog.open) {
      dialog.showModal();
    }

    dialog.setAttribute(
      "aria-label",
      mode === "register" ? "Create your DocuChain account" : "Sign in to DocuChain"
    );

    renderCard(mode);
  }

  function renderCard(mode) {
    if (currentMode === mode && view.querySelector(".auth-card")) {
      focusFirstField();
      return;
    }

    currentMode = mode;
    loading = true;
    view.innerHTML =
      '<div class="auth-modal-loader" role="status" aria-live="polite">' +
      "<span></span></div>";

    loadCard(mode)
      .then(function (card) {
        if (currentMode !== mode) return;

        prepareCard(card, mode);
        view.innerHTML = "";
        view.appendChild(document.adoptNode(card));

        if (typeof initPasswordToggles === "function") initPasswordToggles(view);
        if (typeof initLoginForm === "function") initLoginForm(view, ID_PREFIX);
        if (typeof initRegisterForm === "function") initRegisterForm(view, ID_PREFIX);

        focusFirstField();
      })
      .catch(function () {
        if (currentMode !== mode) return;
        view.innerHTML =
          '<div class="auth-modal-fallback">' +
          "<p>We couldn’t load the form here. You can open the full page instead.</p>" +
          '<a class="auth-submit" data-auth-modal-ignore href="' +
          authPageUrl(mode) +
          '">Open the ' +
          (mode === "register" ? "register" : "sign-in") +
          " page</a></div>";
      })
      .then(function () {
        loading = false;
      });
  }

  function loadCard(mode) {
    return new Promise(function (resolve, reject) {
      if (cardCache[mode]) {
        resolve(parseCard(cardCache[mode], mode));
        return;
      }

      fetch(authPageUrl(mode), { credentials: "same-origin" })
        .then(function (response) {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.text();
        })
        .then(function (html) {
          cardCache[mode] = html;
          resolve(parseCard(html, mode));
        })
        .catch(reject);
    });
  }

  function parseCard(html, mode) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var card =
      doc.querySelector(".auth-shell .auth-card") || doc.querySelector(".auth-card");
    if (!card) throw new Error("Auth form not found");

    /* Links inside the card are written relative to the auth page,
       so resolve them before moving the card to another page. */
    var base = new URL(authPageUrl(mode), window.location.href);
    card.querySelectorAll("a[href]").forEach(function (link) {
      var href = link.getAttribute("href");
      if (!href || href.charAt(0) === "#") return;
      try {
        link.setAttribute("href", new URL(href, base).href);
      } catch (error) {
        /* leave the original href */
      }
    });

    return card;
  }

  function prepareCard(card, mode) {
    makeIdsUnique(card);

    var form = card.querySelector("form");
    if (form) {
      /* The card is moved to another page, so "dashboard.html" no longer
         resolves next to it. Point the redirect at /pages/dashboard.html
         for both sign-in and registration. */
      form.setAttribute("data-success-url", pageBase() + "dashboard.html");
    }
  }

  /* Prefix every id so a popup on a page that already has an #email
     field (e.g. forgot-password) never collides with it. */
  function makeIdsUnique(root) {
    var map = {};

    root.querySelectorAll("[id]").forEach(function (element) {
      var next = ID_PREFIX + element.id;
      map[element.id] = next;
      element.id = next;
    });

    root.querySelectorAll("[for]").forEach(function (element) {
      var target = map[element.getAttribute("for")];
      if (target) element.setAttribute("for", target);
    });

    ["aria-describedby", "aria-labelledby", "aria-controls"].forEach(function (attribute) {
      root.querySelectorAll("[" + attribute + "]").forEach(function (element) {
        var next = element
          .getAttribute(attribute)
          .split(/\s+/)
          .map(function (id) {
            return map[id] || id;
          })
          .join(" ");
        element.setAttribute(attribute, next);
      });
    });
  }

  function focusFirstField() {
    var field = view.querySelector(
      "input:not([type='hidden']):not([disabled]), button:not([disabled])"
    );
    if (field) field.focus({ preventScroll: true });
  }

  function handleDialogLink(link, event) {
    if (isAuthPage()) return;
    if (link.hasAttribute("data-auth-modal-ignore")) return;

    var url;
    try {
      url = new URL(link.href, window.location.href);
    } catch (error) {
      return;
    }
    if (url.origin !== window.location.origin) return;

    var file = url.pathname.split("/").pop();
    if (file !== "login.html" && file !== "register.html") return;

    event.preventDefault();
    openDialog(file === "register.html" ? "register" : "login");
    dialog.setAttribute(
      "aria-label",
      file === "register.html"
        ? "Create your DocuChain account"
        : "Sign in to DocuChain"
    );
  }

  function authModeFromLink(link) {
    if (!link || link.id === "dashSignOut") return null;
    if (link.hasAttribute("data-auth-modal-ignore")) return null;
    if (link.target && link.target !== "_self") return null;

    var url;
    try {
      url = new URL(link.href, window.location.href);
    } catch (error) {
      return null;
    }
    if (url.origin !== window.location.origin) return null;
    if (link.closest("#" + DIALOG_ID)) return null;

    var file = url.pathname.split("/").pop();
    if (file === "register.html") return "register";
    if (file === "login.html") return "login";
    return null;
  }

  document.addEventListener("click", function (event) {
    if (isAuthPage()) return;
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    var link = event.target.closest ? event.target.closest("a") : null;
    var mode = authModeFromLink(link);
    if (!mode) return;

    event.preventDefault();
    openDialog(mode, link);
  });

  /* On login.html / register.html the card itself becomes the popup. */
  document.addEventListener("DOMContentLoaded", function () {
    if (!isAuthPage()) return;

    var card = document.querySelector(".auth-shell .auth-card");
    if (!card) return;

    var isRegister = !!card.querySelector("#registerForm");
    buildDialog();
    dialog.setAttribute(
      "aria-label",
      isRegister ? "Create your DocuChain account" : "Sign in to DocuChain"
    );

    document.body.classList.add("auth-popup-page");
    mountHomepageBackground();

    var panel = card.parentElement;
    view.appendChild(card);
    if (panel && !panel.children.length) panel.remove();

    document.body.classList.add("auth-modal-open");
    dialog.showModal();
    focusFirstField();
  });

  /* Put the real home page behind the auth page popup. */
  function mountHomepageBackground() {
    if (document.querySelector(".auth-bg-frame")) return;

    var frame = document.createElement("iframe");
    frame.className = "auth-bg-frame";
    frame.src = homeUrl();
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("title", "");

    frame.addEventListener("load", function () {
      try {
        var doc = frame.contentDocument;
        if (!doc) return;
        var style = doc.createElement("style");
        style.textContent = "html, body { overflow: hidden !important; }";
        doc.head.appendChild(style);
        frame.contentWindow.scrollTo(0, 0);
      } catch (error) {
        /* Background only — ignore if it cannot be styled. */
      }
    });

    document.body.insertBefore(frame, document.body.firstChild);
  }
})();
