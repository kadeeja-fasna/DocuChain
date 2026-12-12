/* ============================================================
   DocuChain — Sign-out confirmation
   ------------------------------------------------------------
   One shared dialog for both the user dashboard and the admin
   area. Any page that contains a #dashSignOut control only needs
   to include css/logout.css and this script.

   The click is intercepted in the capture phase so the page's
   old "sign out immediately" handler never runs. Confirming calls
   window.DocuChainAPI.logout() and then follows the configured
   logoutUrl.
   ============================================================ */

(function () {
  "use strict";

  var DIALOG_ID = "logoutDialog";
  var TRIGGER_SELECTOR = "#dashSignOut";

  function createDialog() {
    var dialog = document.createElement("dialog");
    dialog.id = DIALOG_ID;
    dialog.className = "logout-dialog";
    dialog.setAttribute("aria-labelledby", "logoutTitle");
    dialog.setAttribute("aria-describedby", "logoutText");

    dialog.innerHTML =
      '<div class="logout-inner">' +
      '  <span class="logout-icon" aria-hidden="true">' +
      '    <svg viewBox="0 0 24 24" fill="none">' +
      '      <path d="M10 4H6.8C5.8 4 5 4.8 5 5.8V18.2C5 19.2 5.8 20 6.8 20H10"' +
      '        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '      <path d="M14 8L18 12L14 16M9.5 12H18"' +
      '        stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      "    </svg>" +
      "  </span>" +
      '  <h2 id="logoutTitle">Sign out of DocuChain?</h2>' +
      '  <p class="logout-text" id="logoutText">' +
      "    You'll need to sign in again to open your documents and verification" +
      "    tools. Any unsaved changes won't be kept." +
      "  </p>" +
      '  <div class="logout-actions">' +
      '    <button type="button" class="logout-btn logout-btn--ghost" id="logoutCancel">' +
      "      Stay signed in" +
      "    </button>" +
      '    <button type="button" class="logout-btn logout-btn--danger" id="logoutConfirm">' +
      '      <span class="logout-spinner" aria-hidden="true"></span>' +
      '      <span id="logoutConfirmLabel">Sign out</span>' +
      "    </button>" +
      "  </div>" +
      "  <p class=\"logout-footnote\">You'll be taken back to the login page.</p>" +
      "</div>";

    document.body.appendChild(dialog);
    return dialog;
  }

  function init() {
    var trigger = document.getElementById("dashSignOut");
    if (!trigger || document.getElementById(DIALOG_ID)) return;

    var dialog = createDialog();
    var cancelBtn = dialog.querySelector("#logoutCancel");
    var confirmBtn = dialog.querySelector("#logoutConfirm");
    var confirmLabel = dialog.querySelector("#logoutConfirmLabel");
    var busy = false;
    var lastFocused = null;

    function setBusy(isBusy) {
      busy = isBusy;
      cancelBtn.disabled = isBusy;
      confirmBtn.disabled = isBusy;
      confirmBtn.classList.toggle("is-busy", isBusy);
      confirmLabel.textContent = isBusy ? "Signing out\u2026" : "Sign out";
    }

    function isVisible(el) {
      if (!el || !document.contains(el)) return false;
      return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    }

    function rememberFocus() {
      lastFocused =
        document.activeElement && document.activeElement !== document.body
          ? document.activeElement
          : trigger;
    }

    function focusTarget() {
      if (lastFocused && isVisible(lastFocused)) return lastFocused;
      if (isVisible(trigger)) return trigger;

      /* The dashboard keeps sign-out inside a dropdown. If it is hidden
         when the dialog closes, return focus to the menu button. */
      var userButton = document.getElementById("dashUserBtn");
      if (isVisible(userButton)) return userButton;

      return null;
    }

    function finishClose() {
      document.body.classList.remove("logout-open");
      var target = focusTarget();
      lastFocused = null;

      /* Run after the browser's own dialog focus restoration. */
      window.setTimeout(function () {
        if (target && typeof target.focus === "function") target.focus();
      }, 0);
    }

    function openDialog() {
      rememberFocus();
      setBusy(false);
      lastFocused = lastFocused || trigger;

      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }

      document.body.classList.add("logout-open");
      window.setTimeout(function () {
        cancelBtn.focus();
      }, 40);
    }

    function closeDialog() {
      if (busy) return;

      /* Clean up and move focus now; some browsers fire the close event
         a little late, which would otherwise leave the page locked. */
      if (typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
      finishClose();
    }

    function redirectAfterSignOut() {
      var config = window.DOCUCHAIN_CONFIG || {};
      var destination =
        config.logoutUrl || config.loginUrl || "login.html";
      window.location.replace(destination);
    }

    dialog.addEventListener("close", finishClose);

    dialog.addEventListener("cancel", function (event) {
      if (busy) {
        event.preventDefault();
        return;
      }
      finishClose();
    });

    /* Clicking the dimmed backdrop (the dialog element itself) closes it. */
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) closeDialog();
    });

    cancelBtn.addEventListener("click", closeDialog);

    confirmBtn.addEventListener("click", function () {
      if (busy) return;
      setBusy(true);

      var api = window.DocuChainAPI;
      var signOut =
        api && typeof api.logout === "function"
          ? Promise.resolve(api.logout())
          : Promise.resolve();

      signOut
        .catch(function () {
          /* Clear the local view even if the endpoint is unavailable. */
        })
        .then(redirectAfterSignOut);
    });

    /* Capture phase stops the per-page "log out immediately" handlers. */
    document.addEventListener(
      "click",
      function (event) {
        var target = event.target;
        if (!target || typeof target.closest !== "function") return;
        if (!target.closest(TRIGGER_SELECTOR)) return;

        event.preventDefault();
        event.stopPropagation();
        openDialog();
      },
      true
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
