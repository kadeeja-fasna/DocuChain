/* ============================================================
   DocuChain dashboard — deployment configuration
   ------------------------------------------------------------
   Change these values when the backend is ready.
   No other dashboard file should need editing to go live.
   ============================================================ */

window.DOCUCHAIN_CONFIG = {
  /* Base URL of the backend API.
     Same origin (recommended for Django): "/api"
     Separate API host: "https://api.example.com" */
  apiBaseUrl: "/api",

  /* When true the dashboard runs on built-in demo data, so it can be
     previewed without a backend. Set to false in production. */
  useMockData: false,

  /* Admin console, reports and blockchain-explorer endpoints belong to
     Person C and are not built yet. Keep demo data on those pages only;
     documents, verification and notifications use the live API. */
  mockAdminData: true,

  /* Where to send a user who is not signed in. */
  loginUrl: "login.html",

  /* Where to send a user after signing out. */
  logoutUrl: "login.html",

  /* Documents requested per page. */
  pageSize: 8,

  /* Largest file a user may upload, in megabytes. Keep in sync with the
     backend's upload limit. */
  maxUploadSizeMb: 10,

  /* Delay (ms) before searching while the user types. */
  searchDebounce: 300,
};
