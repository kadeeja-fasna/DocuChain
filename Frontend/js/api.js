/* ============================================================
   DocuChain dashboard — API layer
   ------------------------------------------------------------
   All backend calls live here. The dashboard only talks to this
   module, so switching from demo data to the real API is a single
   config flag (see js/config.js).

   Expected API contract (JSON):
     GET  /api/me
       -> { name, email, workspace }
     GET  /api/documents?search=&status=&page=&page_size=
       -> { items: [Document], total, page, page_size }
       or a plain array of Document
     GET  /api/documents/stats
       -> { total, verified, pending, shared }
     POST /api/documents   (multipart/form-data)
       fields: file, title, category, description
       -> Document
     GET  /api/notifications
       -> [ { id, document_name, message, type, read, created_at } ]
     POST /api/notifications/read
       -> 204
     GET  /api/activity
       -> [ { id, document_name, message, type, created_at } ]
     POST /api/auth/logout
       -> 204

   Document:
     { id, name, file_type, size, size_label, status,
       uploaded_at, detail_url }
     status is one of: "verified" | "pending" | "rejected"
   ============================================================ */

(function () {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};
  const base = String(config.apiBaseUrl || "/api").replace(/\/+$/, "");

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = "ApiError";
      this.status = status || 0;
    }
  }

  function isAuthError(error) {
    return !!error && (error.status === 401 || error.status === 403);
  }

  /* Django sends the CSRF token in a cookie. It must be echoed in the
     X-CSRFToken header on every write request. */
  function csrfToken() {
    const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }

  async function request(path, options) {
    const opts = options || {};
    const method = opts.method || "GET";
    const headers = { Accept: "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    if (method !== "GET" && method !== "HEAD") {
      const token = csrfToken();
      if (token) headers["X-CSRFToken"] = token;
    }

    const response = await fetch(base + path, {
      method: method,
      credentials: "include",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });

    if (response.status === 401 || response.status === 403) {
      throw new ApiError("Not authenticated", response.status);
    }
    if (!response.ok) {
      throw new ApiError("Request failed (" + response.status + ")", response.status);
    }
    if (response.status === 204) return null;

    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  /* ----------------------------------------------------------
     Helpers
     ---------------------------------------------------------- */

  function formatSize(value) {
    if (typeof value === "string" && value.trim()) return value.trim();
    const bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    const rounded = size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1);
    return rounded + " " + units[unit];
  }

  function normalizeStatus(status) {
    const value = String(status || "pending").toLowerCase();
    return ["verified", "pending", "rejected"].indexOf(value) !== -1
      ? value
      : "pending";
  }

  function normalizeDocument(doc) {
    const item = doc || {};
    return {
      id: item.id != null ? item.id : item.pk,
      name: item.name || item.filename || item.title || "Untitled document",
      fileType: (item.file_type || item.fileType || item.type || "pdf")
        .toString()
        .toUpperCase(),
      sizeLabel: formatSize(item.size_label || item.sizeLabel || item.size),
      status: normalizeStatus(item.status),
      uploadedAt: item.uploaded_at || item.uploadedAt || item.created_at || null,
      detailUrl: item.detail_url || item.detailUrl || "document-details.html",
    };
  }

  function normalizeDocumentList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeDocument);
    return {
      items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize:
        Array.isArray(payload) ? items.length : Number(payload.page_size) || config.pageSize || 8,
    };
  }

  function normalizeNotification(item) {
    const data = item || {};
    return {
      id: data.id != null ? data.id : data.pk,
      documentName: data.document_name || data.documentName || data.document || "Document",
      message: data.message || "",
      type: String(data.type || "verified").toLowerCase(),
      read: Boolean(data.read),
      timeLabel: data.time_label || data.timeLabel || "",
      createdAt: data.created_at || data.createdAt || null,
    };
  }

  function normalizeActivity(item) {
    const data = item || {};
    return {
      id: data.id != null ? data.id : data.pk,
      documentName: data.document_name || data.documentName || data.document || "Document",
      message: data.message || "",
      type: String(data.type || "verified").toLowerCase(),
      timeLabel: data.time_label || data.timeLabel || "",
      createdAt: data.created_at || data.createdAt || null,
    };
  }

  /* ----------------------------------------------------------
     Demo data (used only while config.useMockData is true)
     ---------------------------------------------------------- */

  const MOCK_UPLOAD_KEY = "docuchain.mockUploads";

  function readMockUploads() {
    try {
      const raw = window.sessionStorage.getItem(MOCK_UPLOAD_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function writeMockUploads(list) {
    try {
      window.sessionStorage.setItem(MOCK_UPLOAD_KEY, JSON.stringify(list));
    } catch (error) {
      /* Storage can be unavailable (private mode); demo uploads then live
         only until the page is reloaded. */
    }
  }

  function mockDocuments() {
    return readMockUploads().concat([
      { id: 1, name: "Degree Certificate.pdf", file_type: "pdf", size: 2516582, status: "verified", uploaded_at: "2026-12-06" },
      { id: 2, name: "Property Deed.pdf", file_type: "pdf", size: 1153434, status: "pending", uploaded_at: "2026-12-05" },
      { id: 3, name: "Employment Contract.pdf", file_type: "pdf", size: 798720, status: "verified", uploaded_at: "2026-12-02" },
      { id: 4, name: "Medical Report.pdf", file_type: "pdf", size: 3355443, status: "verified", uploaded_at: "2026-11-28" },
      { id: 5, name: "Invoice #2041.pdf", file_type: "pdf", size: 225280, status: "rejected", uploaded_at: "2026-11-24" },
      { id: 6, name: "Passport Scan.pdf", file_type: "pdf", size: 4823449, status: "verified", uploaded_at: "2026-11-20" },
      { id: 7, name: "Tax Return 2025.pdf", file_type: "pdf", size: 1887437, status: "pending", uploaded_at: "2026-11-15" },
      { id: 8, name: "Degree Transcript.pdf", file_type: "pdf", size: 921600, status: "verified", uploaded_at: "2026-11-09" },
      { id: 9, name: "Rental Agreement.pdf", file_type: "pdf", size: 655360, status: "pending", uploaded_at: "2026-11-04" },
    ]);
  }

  function mockStats() {
    const docs = mockDocuments();
    return {
      total: docs.length,
      verified: docs.filter(function (d) { return d.status === "verified"; }).length,
      pending: docs.filter(function (d) { return d.status === "pending"; }).length,
      shared: 4,
    };
  }

  function mockNotifications() {
    return [
      { id: 1, document_name: "Degree Certificate.pdf", message: "was verified and anchored on-chain.", type: "verified", read: false, time_label: "2 hours ago" },
      { id: 2, document_name: "Property Deed.pdf", message: "is waiting for reviewer approval.", type: "pending", read: false, time_label: "Yesterday" },
      { id: 3, document_name: "Medical Report.pdf", message: "was shared through a secure link.", type: "shared", read: false, time_label: "2 days ago" },
      { id: 4, document_name: "Invoice #2041.pdf", message: "failed verification — the hash does not match.", type: "rejected", read: true, time_label: "4 days ago" },
    ].map(normalizeNotification);
  }

  function mockActivity() {
    return mockNotifications().map(function (n) {
      return {
        id: n.id,
        documentName: n.documentName,
        message: n.message,
        type: n.type,
        timeLabel: n.timeLabel,
        createdAt: n.createdAt,
      };
    });
  }

  /* ----------------------------------------------------------
     Public API
     ---------------------------------------------------------- */

  async function getCurrentUser() {
    if (config.useMockData) {
      return { name: "My account", workspace: "Personal workspace", email: "" };
    }
    const data = await request("/me");
    return {
      name: (data && (data.name || data.full_name)) || "My account",
      workspace: (data && (data.workspace || data.workspace_name)) || "Personal workspace",
      email: (data && data.email) || "",
    };
  }

  async function getDocumentStats() {
    if (config.useMockData) return mockStats();
    const data = (await request("/documents/stats")) || {};
    return {
      total: Number(data.total) || 0,
      verified: Number(data.verified) || 0,
      pending: Number(data.pending) || 0,
      shared: Number(data.shared != null ? data.shared : data.shared_links) || 0,
    };
  }

  async function getDocuments(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || config.pageSize || 8);
    const status = options.status || "all";
    const search = String(options.search || "").trim().toLowerCase();

    if (config.useMockData) {
      let docs = mockDocuments().slice().sort(function (a, b) {
        return String(b.uploaded_at).localeCompare(String(a.uploaded_at));
      });
      if (status !== "all") {
        docs = docs.filter(function (d) { return d.status === status; });
      }
      if (search) {
        docs = docs.filter(function (d) {
          return d.name.toLowerCase().indexOf(search) !== -1;
        });
      }
      const total = docs.length;
      const start = (page - 1) * pageSize;
      return {
        items: docs.slice(start, start + pageSize).map(normalizeDocument),
        total,
        page,
        pageSize,
      };
    }

    const query = new URLSearchParams();
    if (search) query.set("search", options.search.trim());
    if (status !== "all") query.set("status", status);
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeDocumentList(await request("/documents?" + query.toString()));
  }

  async function getNotifications() {
    if (config.useMockData) return mockNotifications();
    const data = await request("/notifications");
    const list = Array.isArray(data) ? data : (data && data.items) || [];
    return list.map(normalizeNotification);
  }

  async function markNotificationsRead() {
    if (config.useMockData) return;
    await request("/notifications/read", { method: "POST" });
  }

  async function getActivity() {
    if (config.useMockData) return mockActivity();
    const data = await request("/activity");
    const list = Array.isArray(data) ? data : (data && data.items) || [];
    return list.map(normalizeActivity);
  }

  /* ----------------------------------------------------------
     Upload
     ---------------------------------------------------------- */

  function fileExtension(name) {
    const parts = String(name || "").split(".");
    return parts.length > 1 ? parts.pop().toLowerCase() : "";
  }

  function simulateUpload(onProgress) {
    return new Promise(function (resolve) {
      let percent = 0;
      if (onProgress) onProgress(0);
      const timer = window.setInterval(function () {
        percent = Math.min(100, percent + 14);
        if (onProgress) onProgress(percent);
        if (percent >= 100) {
          window.clearInterval(timer);
          resolve();
        }
      }, 90);
    });
  }

  async function uploadDocument(file, meta, onProgress) {
    const data = meta || {};

    if (config.useMockData) {
      await simulateUpload(onProgress);
      const uploaded = {
        id: "mock-" + Date.now(),
        name: data.title || file.name,
        file_type: fileExtension(file.name) || "pdf",
        size: file.size,
        status: "pending",
        uploaded_at: new Date().toISOString().slice(0, 10),
        category: data.category || "",
        reference: data.reference || "",
        description: data.description || "",
      };
      writeMockUploads([uploaded].concat(readMockUploads()));
      return normalizeDocument(uploaded);
    }

    return new Promise(function (resolve, reject) {
      const form = new FormData();
      form.append("file", file, file.name);
      form.append("title", data.title || "");
      form.append("category", data.category || "");
      form.append("reference", data.reference || "");
      form.append("description", data.description || "");

      const xhr = new XMLHttpRequest();
      xhr.open("POST", base + "/documents");
      xhr.withCredentials = true;
      xhr.setRequestHeader("Accept", "application/json");

      const token = csrfToken();
      if (token) xhr.setRequestHeader("X-CSRFToken", token);

      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = function (event) {
          if (event.lengthComputable) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
      }

      xhr.onload = function () {
        let payload = null;
        try {
          payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch (error) {
          payload = null;
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          if (onProgress) onProgress(100);
          resolve(normalizeDocument(payload || {}));
          return;
        }

        const message =
          (payload && (payload.detail || payload.message)) ||
          "Upload failed (" + xhr.status + ")";
        reject(new ApiError(message, xhr.status));
      };

      xhr.onerror = function () {
        reject(new ApiError("Network error while uploading", 0));
      };

      xhr.send(form);
    });
  }

  async function logout() {
    if (config.useMockData) return;
    try {
      await request("/auth/logout", { method: "POST" });
    } catch (error) {
      /* Signing out should still clear the local view even if the
         endpoint is unavailable. */
      if (!isAuthError(error)) throw error;
    }
  }

  window.DocuChainAPI = {
    ApiError: ApiError,
    isAuthError: isAuthError,
    request: request,
    getCurrentUser: getCurrentUser,
    getDocumentStats: getDocumentStats,
    getDocuments: getDocuments,
    getNotifications: getNotifications,
    markNotificationsRead: markNotificationsRead,
    getActivity: getActivity,
    uploadDocument: uploadDocument,
    formatSize: formatSize,
    logout: logout,
  };
})();
