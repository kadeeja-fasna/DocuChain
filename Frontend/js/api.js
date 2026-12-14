/* ============================================================
   DocuChain dashboard — API layer
   ------------------------------------------------------------
   All backend calls live here. The dashboard only talks to this
   module, so switching from demo data to the real API is a single
   config flag (see js/config.js).

   Expected API contract (JSON):
     GET  /api/me
       -> { name, email, workspace, role?, phone?, location?,
            joined_at?, notifications?, avatar_url? }
     PATCH /api/me
       body: { name?, email?, role?, phone?, location?, notifications? }
       -> the updated user (same shape as GET /api/me)
     POST /api/me/avatar   (multipart/form-data)
       fields: avatar (image file)
       -> the updated user (including avatar_url) or { avatar_url }
     DELETE /api/me/avatar
       -> the updated user or 204
     POST /api/auth/password
       body: { current_password, new_password }
       -> 204
     GET  /api/documents?search=&status=&page=&page_size=
       -> { items: [Document], total, page, page_size }
       or a plain array of Document
     GET  /api/documents/{id}
       -> { id, name, file_type, size, status, category, reference,
            uploaded_at, verified_at, checked_at, fingerprint,
            owner, issuer, block_number, network, transaction_hash,
            message, detail_url }
       (owner or an admin/reviewer; otherwise 403)
     GET  /api/documents/stats
       -> { total, verified, pending, rejected?, shared }
     POST /api/documents   (multipart/form-data)
       fields: file, title, category, reference, description
       -> Document
     POST /api/documents/verify   (multipart/form-data)
       fields: file, reference, fingerprint
       -> { status: "verified" | "pending" | "rejected" | "not_found",
            name, file_type, size, reference, category, fingerprint,
            owner, issuer, uploaded_at, verified_at, block_number,
            network, message, detail_url }
     GET  /api/verifications?search=&status=&page=&page_size=
       -> { items: [VerificationHistory], total, page, page_size }
       or a plain array of VerificationHistory
     GET  /api/verifications/stats
       -> { total, verified, pending, rejected, not_found }
     GET  /api/notifications
       -> [ { id, document_name, message, type, read, created_at } ]
     POST /api/notifications/read
       -> 204
     GET  /api/activity
       -> [ { id, document_name, message, type, created_at } ]
     POST /api/auth/logout
       -> 204
     GET  /api/admin/activity
       -> [ { id, actor, action, target, type, created_at } ]
     GET  /api/admin/reports/summary?days=30
       -> { from, to, verifications, verified, rejected, pending,
            approval_rate, documents_uploaded, documents_anchored,
            active_users, previous: { ...same fields } }
     GET  /api/admin/reports/activity?days=30&interval=day
       -> { interval: "day" | "week",
            items: [ { date, verified, rejected, uploaded, anchored } ] }
     GET  /api/admin/logs?search=&category=&status=&from=&to=&page=&page_size=
       -> { items: [AuditLog], total, page, page_size }
     GET  /api/admin/logs/stats?from=&to=
       -> { total, success, warning, failed }
     GET  /api/explorer/stats
       -> { block_height, transactions, documents, avg_block_time,
            chain_id, network, consensus, validator, latest_block_at,
            status }
     GET  /api/explorer/blocks?page=&page_size=
       -> { items: [Block], total, page, page_size }
     GET  /api/explorer/blocks/{height-or-hash}
       -> Block
     GET  /api/explorer/anchors?search=&page=&page_size=
       -> { items: [AnchoredDocument], total, page, page_size }
     GET  /api/explorer/search?q=
       -> { type: "block" | "transaction" | "document" | "address",
            block?, transaction?, document?, address? }
       -> 404 when nothing matches

   Document:
     { id, name, file_type, size, size_label, status, category,
       reference, uploaded_at, detail_url }
     status is one of: "verified" | "pending" | "rejected"

   VerificationHistory:
     { id, name, file_type, reference, category, status, owner, issuer,
       fingerprint, block_number, network, checked_at, message, detail_url }
     status is one of: "verified" | "pending" | "rejected" | "not_found"

   AuditLog:
     { id, timestamp, actor, actor_role, action, action_label, category,
       target, reference, status, ip, description }
     category is one of: document | verification | account | auth | report | settings
     status is one of: success | warning | failed
   ============================================================ */

(function () {
  "use strict";

  const config = window.DOCUCHAIN_CONFIG || {};

  /* Admin, reports and explorer pages keep their built-in demo data
     until Person C's endpoints exist. Member pages (documents,
     verification, notifications) go live as soon as useMockData is
     false. Set mockAdminData to false once those endpoints land. */
  const adminMock = () => config.useMockData || config.mockAdminData;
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
    const hasForm = opts.formData instanceof FormData;
    const headers = { Accept: "application/json" };
    if (!hasForm && opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (method !== "GET" && method !== "HEAD") {
      const token = csrfToken();
      if (token) headers["X-CSRFToken"] = token;
    }

    const response = await fetch(base + path, {
      method: method,
      credentials: "include",
      headers,
      body: hasForm
        ? opts.formData
        : opts.body !== undefined
          ? JSON.stringify(opts.body)
          : undefined,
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
      category: String(item.category || "").toLowerCase(),
      reference: item.reference || item.verification_code || "",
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

  /* A single record, including the proof fields shown on the details
     page. The list endpoint intentionally stays light. */
  function normalizeDocumentDetail(payload) {
    const data = payload || {};
    const base = normalizeDocument(data);
    return Object.assign({}, base, {
      owner: data.owner || data.holder || data.owner_name || "",
      issuer: data.issuer || data.issued_by || "",
      description: data.description || "",
      fingerprint: data.fingerprint || data.sha256 || data.hash || "",
      blockNumber: data.block_number || data.blockNumber || "",
      network: data.network || data.chain || data.blockchain || "",
      transactionHash:
        data.transaction_hash || data.transactionHash || data.tx_hash || data.txHash || "",
      verifiedAt: data.verified_at || data.verifiedAt || null,
      checkedAt:
        data.checked_at ||
        data.checkedAt ||
        data.last_checked_at ||
        data.verified_at ||
        data.verifiedAt ||
        null,
      message: data.message || data.detail || "",
    });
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

  function normalizeUser(payload) {
    const data = payload || {};
    const prefs = data.notifications || data.notification_preferences || {};
    const pref = function (value, fallback) {
      return value == null ? fallback : Boolean(value);
    };

    return {
      id: data.id != null ? data.id : (data.pk != null ? data.pk : null),
      name: data.name || data.full_name || "My account",
      email: data.email || "",
      workspace: data.workspace || data.workspace_name || "Personal workspace",
      role: data.role || data.job_title || "",
      phone: data.phone || data.phone_number || "",
      location: data.location || "",
      joinedAt: data.joined_at || data.joinedAt || data.created_at || null,
      avatarUrl: data.avatar_url || data.avatarUrl || data.photo_url || "",
      notifications: {
        verification: pref(
          prefs.verification != null ? prefs.verification : prefs.verification_results,
          true
        ),
        activity: pref(
          prefs.activity != null ? prefs.activity : prefs.shared_activity,
          true
        ),
        product: pref(
          prefs.product != null ? prefs.product : prefs.product_updates,
          false
        ),
      },
    };
  }

  function normalizeVerification(payload) {
    const data = payload || {};
    const status = String(data.status || "").toLowerCase();
    const allowed = ["verified", "pending", "rejected", "not_found"];

    return {
      status: allowed.indexOf(status) !== -1 ? status : "not_found",
      name: data.name || data.document_name || data.title || "",
      fileType: (data.file_type || data.fileType || data.type || "")
        .toString()
        .toUpperCase(),
      sizeLabel: formatSize(data.size_label || data.sizeLabel || data.size),
      fingerprint: data.fingerprint || data.sha256 || data.hash || "",
      reference: data.reference || data.verification_code || data.code || "",
      category: String(data.category || "").toLowerCase(),
      owner: data.owner || data.holder || data.owner_name || "",
      issuer: data.issuer || data.issued_by || "",
      uploadedAt: data.uploaded_at || data.uploadedAt || data.created_at || null,
      verifiedAt: data.verified_at || data.verifiedAt || null,
      blockNumber: data.block_number || data.blockNumber || "",
      network: data.network || data.chain || data.blockchain || "",
      message: data.message || data.detail || "",
      detailUrl: data.detail_url || data.detailUrl || "",
    };
  }

  function normalizeVerificationHistory(item) {
    const data = item || {};
    const status = String(data.status || "").toLowerCase();
    const allowed = ["verified", "pending", "rejected", "not_found"];

    return {
      id: data.id != null ? data.id : data.pk,
      name: data.name || data.document_name || data.title || "Untitled document",
      fileType: (data.file_type || data.fileType || data.type || "pdf")
        .toString()
        .toUpperCase(),
      reference: data.reference || data.verification_code || data.code || "",
      category: String(data.category || "").toLowerCase(),
      status: allowed.indexOf(status) !== -1 ? status : "not_found",
      owner: data.owner || data.holder || data.owner_name || "",
      issuer: data.issuer || data.issued_by || data.verified_by || "",
      fingerprint: data.fingerprint || data.sha256 || data.hash || "",
      blockNumber: data.block_number || data.blockNumber || "",
      network: data.network || data.chain || data.blockchain || "",
      checkedAt:
        data.checked_at ||
        data.checkedAt ||
        data.verified_at ||
        data.verifiedAt ||
        data.created_at ||
        null,
      message: data.message || data.detail || "",
      detailUrl: data.detail_url || data.detailUrl || "",
    };
  }

  function normalizeVerificationHistoryList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeVerificationHistory);
    return {
      items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize:
        Array.isArray(payload)
          ? items.length
          : Number(payload.page_size) || config.pageSize || 8,
    };
  }

  /* ----------------------------------------------------------
     Demo data (used only while config.useMockData is true)
     ---------------------------------------------------------- */

  const MOCK_UPLOAD_KEY = "docuchain.mockUploads";
  const MOCK_USER_KEY = "docuchain.mockUser";

  function defaultMockUser() {
    return {
      name: "My account",
      email: "",
      workspace: "Personal workspace",
      role: "",
      phone: "",
      location: "",
      joined_at: "",
      avatar_url: "",
      notifications: {
        verification: true,
        activity: true,
        product: false,
      },
    };
  }

  function readMockUser() {
    try {
      const raw = window.sessionStorage.getItem(MOCK_USER_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      return normalizeUser(Object.assign(defaultMockUser(), saved || {}));
    } catch (error) {
      return normalizeUser(defaultMockUser());
    }
  }

  function writeMockUser(user) {
    try {
      window.sessionStorage.setItem(MOCK_USER_KEY, JSON.stringify(user));
    } catch (error) {
      /* Storage can be unavailable (private mode); edits then last only
         until the page is reloaded. */
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || ""));
      };
      reader.onerror = function () {
        reject(reader.error || new Error("Could not read the image."));
      };
      reader.readAsDataURL(file);
    });
  }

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
      {
        id: 1,
        name: "Degree Certificate.pdf",
        file_type: "pdf",
        size: 2516582,
        status: "verified",
        category: "education",
        reference: "DOC-2024-018",
        uploaded_at: "2026-12-06",
      },
      {
        id: 2,
        name: "Property Deed.pdf",
        file_type: "pdf",
        size: 1153434,
        status: "pending",
        category: "property",
        reference: "DOC-2026-021",
        uploaded_at: "2026-12-05",
      },
      {
        id: 3,
        name: "Employment Contract.pdf",
        file_type: "pdf",
        size: 798720,
        status: "verified",
        category: "employment",
        reference: "DOC-2026-007",
        uploaded_at: "2026-12-02",
      },
      {
        id: 4,
        name: "Medical Report.pdf",
        file_type: "pdf",
        size: 3355443,
        status: "verified",
        category: "medical",
        reference: "DOC-2026-003",
        uploaded_at: "2026-11-28",
      },
      {
        id: 5,
        name: "Invoice #2041.pdf",
        file_type: "pdf",
        size: 225280,
        status: "rejected",
        category: "financial",
        reference: "DOC-2026-001",
        uploaded_at: "2026-11-24",
      },
      {
        id: 6,
        name: "Passport Scan.pdf",
        file_type: "pdf",
        size: 4823449,
        status: "verified",
        category: "identity",
        reference: "DOC-2025-112",
        uploaded_at: "2026-11-20",
      },
      {
        id: 7,
        name: "Tax Return 2025.pdf",
        file_type: "pdf",
        size: 1887437,
        status: "pending",
        category: "financial",
        reference: "DOC-2026-017",
        uploaded_at: "2026-11-15",
      },
      {
        id: 8,
        name: "Degree Transcript.pdf",
        file_type: "pdf",
        size: 921600,
        status: "verified",
        category: "education",
        reference: "DOC-2025-098",
        uploaded_at: "2026-11-09",
      },
      {
        id: 9,
        name: "Rental Agreement.pdf",
        file_type: "pdf",
        size: 655360,
        status: "pending",
        category: "property",
        reference: "DOC-2026-024",
        uploaded_at: "2026-11-04",
      },
    ]);
  }

  /* A small, fixed set of records used to preview each verification
     result in demo mode. Matched by file name first, then reference. */
  const MOCK_VERIFY_RECORDS = [
    {
      name: "Degree Certificate.pdf",
      status: "verified",
      category: "education",
      reference: "DOC-2024-018",
      owner: "A. Rahman",
      issuer: "University of Calicut",
      uploaded_at: "2026-12-06",
      verified_at: "2026-12-06",
      block_number: "1048231",
      network: "Polygon Amoy",
      transaction_hash:
        "0x4a7f2c9e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b1d3f5a7c9e2b4d6f8a",
      detail_url: "document-details.html",
    },
    {
      name: "Property Deed.pdf",
      status: "pending",
      category: "property",
      reference: "DOC-2026-021",
      owner: "A. Rahman",
      issuer: "Sub-Registrar, Calicut",
      uploaded_at: "2026-12-05",
    },
    {
      name: "Employment Contract.pdf",
      status: "verified",
      category: "employment",
      reference: "DOC-2026-007",
      owner: "A. Rahman",
      issuer: "Northwind Technologies",
      uploaded_at: "2026-12-02",
      verified_at: "2026-12-02",
      block_number: "1046107",
      network: "Polygon Amoy",
      transaction_hash:
        "0x7c1e3a5b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a1c3e5b7d9f2a4c6e8b0d1f3a5c",
    },
    {
      name: "Medical Report.pdf",
      status: "verified",
      category: "medical",
      reference: "DOC-2026-003",
      owner: "A. Rahman",
      issuer: "Baby Memorial Hospital",
      uploaded_at: "2026-11-28",
      verified_at: "2026-11-28",
      block_number: "1044820",
      network: "Polygon Amoy",
      fingerprint:
        "5d41402abc4b2a76b9719d911017c592d0f1e3b5a7c9e1d3f5b7a9c1e3d5f7a9",
      transaction_hash:
        "0x2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d",
    },
    {
      name: "Invoice #2041.pdf",
      status: "rejected",
      category: "financial",
      reference: "DOC-2026-001",
      owner: "A. Rahman",
      issuer: "Calicut Traders",
      uploaded_at: "2026-11-24",
    },
    {
      name: "Passport Scan.pdf",
      status: "verified",
      category: "identity",
      reference: "DOC-2025-112",
      owner: "A. Rahman",
      issuer: "Ministry of External Affairs",
      uploaded_at: "2026-11-20",
      verified_at: "2026-11-20",
      block_number: "1041988",
      network: "Polygon Amoy",
      transaction_hash:
        "0x9e2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b",
    },
    {
      name: "Tax Return 2025.pdf",
      status: "pending",
      category: "financial",
      reference: "DOC-2026-017",
      owner: "A. Rahman",
      issuer: "Income Tax Department",
      uploaded_at: "2026-11-15",
    },
    {
      name: "Degree Transcript.pdf",
      status: "verified",
      category: "education",
      reference: "DOC-2025-098",
      owner: "A. Rahman",
      issuer: "University of Calicut",
      uploaded_at: "2026-11-09",
      verified_at: "2026-11-09",
      block_number: "1039820",
      network: "Polygon Amoy",
      fingerprint:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      transaction_hash:
        "0x1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a3c",
    },
    {
      name: "Rental Agreement.pdf",
      status: "pending",
      category: "property",
      reference: "DOC-2026-024",
      owner: "A. Rahman",
      issuer: "Calicut Properties",
      uploaded_at: "2026-11-04",
    },
  ];

  /* Audit-trail samples for the verification history page. Each entry
     mirrors one completed check, including checks that found no record. */
  const MOCK_VERIFICATION_HISTORY = [
    {
      id: "mock-vh-1",
      name: "Degree Certificate.pdf",
      file_type: "pdf",
      reference: "DOC-2024-018",
      category: "education",
      status: "verified",
      owner: "A. Rahman",
      issuer: "University of Calicut",
      fingerprint:
        "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      block_number: "1048231",
      network: "Polygon Amoy",
      checked_at: "2026-12-09T14:32:00Z",
      message: "File hash matches the anchored record.",
    },
    {
      id: "mock-vh-2",
      name: "Employment Contract.pdf",
      file_type: "pdf",
      reference: "DOC-2026-007",
      category: "employment",
      status: "verified",
      owner: "A. Rahman",
      issuer: "Northwind Technologies",
      fingerprint: "3f9a1c7e5b2d8f406a1e9c3b7d5f2a8c4e6b1d9f0a3c7e5b2d8f4a6c1e9b3d7f",
      block_number: "1046107",
      network: "Polygon Amoy",
      checked_at: "2026-12-08T11:05:00Z",
      message: "File hash matches the anchored record.",
    },
    {
      id: "mock-vh-3",
      name: "Property Deed.pdf",
      file_type: "pdf",
      reference: "DOC-2026-021",
      category: "property",
      status: "pending",
      owner: "A. Rahman",
      issuer: "Sub-Registrar, Calicut",
      fingerprint: "7c4e2a9d1b6f8e3a5c0d9b7f2e4a6c8d1b3f5e7a9c0d2b4f6e8a1c3d5b7f9e2a",
      block_number: "",
      network: "",
      checked_at: "2026-12-08T16:40:00Z",
      message: "Record found; the check is still under review.",
    },
    {
      id: "mock-vh-4",
      name: "Passport Scan.pdf",
      file_type: "pdf",
      reference: "DOC-2025-112",
      category: "identity",
      status: "verified",
      owner: "A. Rahman",
      issuer: "Ministry of External Affairs",
      fingerprint: "b1d3f5a7c9e2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a3c5e7b9d2f4a6c8e0b1d3",
      block_number: "1041988",
      network: "Polygon Amoy",
      checked_at: "2026-12-07T07:55:00Z",
      message: "File hash matches the anchored record.",
    },
    {
      id: "mock-vh-5",
      name: "Invoice #2041.pdf",
      file_type: "pdf",
      reference: "DOC-2026-001",
      category: "financial",
      status: "rejected",
      owner: "A. Rahman",
      issuer: "Calicut Traders",
      fingerprint: "e8c6a4b2d0f1e3c5a7b9d2f4e6c8a0b1d3f5e7c9a2b4d6f8e0c1a3b5d7f9e2c4",
      block_number: "1038720",
      network: "Polygon Amoy",
      checked_at: "2026-12-06T12:20:00Z",
      message: "File hash does not match the anchored record.",
    },
    {
      id: "mock-vh-6",
      name: "Medical Report.pdf",
      file_type: "pdf",
      reference: "DOC-2026-003",
      category: "medical",
      status: "verified",
      owner: "A. Rahman",
      issuer: "Baby Memorial Hospital",
      fingerprint: "2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c",
      block_number: "1044820",
      network: "Polygon Amoy",
      checked_at: "2026-12-05T10:18:00Z",
      message: "File hash matches the anchored record.",
    },
    {
      id: "mock-vh-7",
      name: "Tax Return 2025.pdf",
      file_type: "pdf",
      reference: "DOC-2026-017",
      category: "financial",
      status: "pending",
      owner: "A. Rahman",
      issuer: "Income Tax Department",
      fingerprint: "6d8f0a2c4e6b8d1f3a5c7e9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a2c4e6b8d1f",
      block_number: "",
      network: "",
      checked_at: "2026-12-04T15:42:00Z",
      message: "Record found; the check is still under review.",
    },
    {
      id: "mock-vh-8",
      name: "Degree Transcript.pdf",
      file_type: "pdf",
      reference: "DOC-2025-098",
      category: "education",
      status: "verified",
      owner: "A. Rahman",
      issuer: "University of Calicut",
      fingerprint: "1c3e5a7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b5d7f9a2c4e6b8d0f1a3c",
      block_number: "1039820",
      network: "Polygon Amoy",
      checked_at: "2026-12-03T08:12:00Z",
      message: "File hash matches the anchored record.",
    },
    {
      id: "mock-vh-9",
      name: "Rental Agreement.pdf",
      file_type: "pdf",
      reference: "DOC-2026-024",
      category: "property",
      status: "pending",
      owner: "A. Rahman",
      issuer: "Calicut Properties",
      fingerprint: "5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a5c7e9b2d4f6a8c0e1b3d5f7",
      block_number: "",
      network: "",
      checked_at: "2026-12-02T13:55:00Z",
      message: "Record found; the check is still under review.",
    },
    {
      id: "mock-vh-10",
      name: "Unknown Document.pdf",
      file_type: "pdf",
      reference: "",
      category: "",
      status: "not_found",
      owner: "",
      issuer: "",
      fingerprint: "",
      block_number: "",
      network: "",
      checked_at: "2026-12-01T17:20:00Z",
      message: "No record matches this file.",
    },
    {
      id: "mock-vh-11",
      name: "Vendor Agreement.pdf",
      file_type: "pdf",
      reference: "DOC-2026-011",
      category: "legal",
      status: "verified",
      owner: "A. Rahman",
      issuer: "Calicut Traders",
      fingerprint: "9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a5c7e9b2d",
      block_number: "1039140",
      network: "Polygon Amoy",
      checked_at: "2026-11-29T06:35:00Z",
      message: "File hash matches the anchored record.",
    },
  ];

  function mockVerificationHistory() {
    /* Keep the sample audit trail anchored to "today" so the date
       filters stay meaningful whenever the demo is opened. */
    const now = new Date();
    return MOCK_VERIFICATION_HISTORY.map(function (item, index) {
      const copy = Object.assign({}, item);
      const clock = String(item.checked_at || "").slice(11, 16).split(":");
      const date = new Date(now);
      date.setDate(date.getDate() - index - 1);
      date.setHours(Number(clock[0]) || 12, Number(clock[1]) || 0, 0, 0);
      copy.checked_at = date.toISOString();
      return normalizeVerificationHistory(copy);
    });
  }

  function mockVerificationStats() {
    const items = mockVerificationHistory();
    const count = function (status) {
      return items.filter(function (item) {
        return item.status === status;
      }).length;
    };
    return {
      total: items.length,
      verified: count("verified"),
      pending: count("pending"),
      rejected: count("rejected"),
      notFound: count("not_found"),
    };
  }

  function mockVerification(file, meta) {
    const data = meta || {};
    const target = String((file && file.name) || "").trim().toLowerCase();
    const reference = String(data.reference || "").trim().toLowerCase();

    let record = MOCK_VERIFY_RECORDS.filter(function (item) {
      return target && item.name.toLowerCase() === target;
    })[0];

    if (!record && reference) {
      record = MOCK_VERIFY_RECORDS.filter(function (item) {
        return String(item.reference || "").toLowerCase() === reference;
      })[0];
    }

    const base = {
      name: record ? record.name : (file && file.name) || "Document",
      file_type: fileExtension((file && file.name) || (record && record.name)),
      size: file ? file.size : 0,
      reference: (record && record.reference) || data.reference || "",
      fingerprint: data.fingerprint || "",
    };

    if (!record) {
      return Object.assign(base, {
        status: "not_found",
        message: reference
          ? "No record matches that file and verification code."
          : "No verification record matches this file yet.",
      });
    }

    const messages = {
      verified: "This file matches the record stored on DocuChain.",
      pending: "This document is queued for review and is not anchored yet.",
      rejected: "The file does not match the record on chain. It may have been altered.",
    };

    return Object.assign({}, record, base, {
      status: record.status,
      message: messages[record.status] || "",
    });
  }

  function mockStats() {
    const docs = mockDocuments();
    return {
      total: docs.length,
      verified: docs.filter(function (d) { return d.status === "verified"; }).length,
      pending: docs.filter(function (d) { return d.status === "pending"; }).length,
      rejected: docs.filter(function (d) { return d.status === "rejected"; }).length,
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
     Admin console demo data
     ---------------------------------------------------------- */

  const MOCK_ADMIN_DECISIONS_KEY = "docuchain.mockAdminDecisions";
  const MOCK_ADMIN_USER_CHANGES_KEY = "docuchain.mockAdminUserChanges";

  const MOCK_ADMIN_USERS = [
    { id: 101, name: "Aisha Rahman", email: "aisha.rahman@gmail.com", role: "member", status: "active", documents: 14, joined_at: "2026-11-02", last_active_at: "2026-12-11T08:40:00Z" },
    { id: 102, name: "Rahul Menon", email: "rahul.menon@gmail.com", role: "member", status: "active", documents: 9, joined_at: "2026-11-14", last_active_at: "2026-12-10T19:22:00Z" },
    { id: 103, name: "Fatima Noor", email: "fatima.noor@gmail.com", role: "reviewer", status: "active", documents: 22, joined_at: "2026-10-21", last_active_at: "2026-12-11T07:05:00Z" },
    { id: 104, name: "Arjun Nair", email: "arjun.nair@gmail.com", role: "member", status: "active", documents: 6, joined_at: "2026-11-28", last_active_at: "2026-12-09T15:48:00Z" },
    { id: 105, name: "Sneha Pillai", email: "sneha.pillai@gmail.com", role: "member", status: "suspended", documents: 3, joined_at: "2026-09-09", last_active_at: "2026-11-30T10:12:00Z" },
    { id: 106, name: "Mohammed Shafi", email: "mohammed.shafi@gmail.com", role: "admin", status: "active", documents: 31, joined_at: "2026-08-17", last_active_at: "2026-12-11T09:10:00Z" },
    { id: 107, name: "Divya Krishnan", email: "divya.krishnan@gmail.com", role: "member", status: "active", documents: 5, joined_at: "2026-12-04", last_active_at: "2026-12-11T06:30:00Z" },
    { id: 108, name: "Karan Das", email: "karan.das@gmail.com", role: "member", status: "invited", documents: 0, joined_at: "2026-12-09", last_active_at: "" },
    { id: 109, name: "Nikhil Varma", email: "nikhil.varma@gmail.com", role: "member", status: "active", documents: 8, joined_at: "2026-12-10", last_active_at: "2026-12-11T09:25:00Z" },
    { id: 110, name: "Anjali Menon", email: "anjali.menon@gmail.com", role: "reviewer", status: "active", documents: 12, joined_at: "2026-12-08", last_active_at: "2026-12-10T18:10:00Z" },
    { id: 111, name: "Vivek Thomas", email: "vivek.thomas@gmail.com", role: "member", status: "active", documents: 2, joined_at: "2026-12-06", last_active_at: "2026-12-09T11:42:00Z" },
    { id: 112, name: "Meera Krishnan", email: "meera.krishnan@gmail.com", role: "member", status: "suspended", documents: 7, joined_at: "2026-11-30", last_active_at: "2026-12-04T08:15:00Z" },
  ];

  const MOCK_ADMIN_REVIEWS = [
    { id: "rev-4101", name: "Property Deed.pdf", owner: "Rahul Menon", reference: "DOC-2026-118", category: "property", risk: "standard", submitted_at: "2026-12-11T07:20:00Z" },
    { id: "rev-4102", name: "Employment Contract.pdf", owner: "Arjun Nair", reference: "DOC-2026-114", category: "employment", risk: "standard", submitted_at: "2026-12-10T16:05:00Z" },
    { id: "rev-4103", name: "Degree Certificate.pdf", owner: "Divya Krishnan", reference: "DOC-2026-109", category: "education", risk: "priority", submitted_at: "2026-12-10T09:12:00Z" },
    { id: "rev-4104", name: "Medical Report.pdf", owner: "Fatima Noor", reference: "DOC-2026-103", category: "medical", risk: "priority", submitted_at: "2026-12-09T14:44:00Z" },
    { id: "rev-4105", name: "Invoice #2041.pdf", owner: "Karan Das", reference: "DOC-2026-098", category: "financial", risk: "flagged", submitted_at: "2026-12-09T08:30:00Z" },
  ];

  const MOCK_ADMIN_ACTIVITY = [
    { id: "aa-1", actor: "Mohammed Shafi", action: "approved", target: "Property Deed.pdf", type: "review", created_at: "2026-12-11T09:02:00Z" },
    { id: "aa-2", actor: "Divya Krishnan", action: "created an account", target: "", type: "user", created_at: "2026-12-11T06:18:00Z" },
    { id: "aa-3", actor: "Fatima Noor", action: "flagged a duplicate hash on", target: "Invoice #2041.pdf", type: "review", created_at: "2026-12-10T17:41:00Z" },
    { id: "aa-4", actor: "Arjun Nair", action: "uploaded", target: "Employment Contract.pdf", type: "document", created_at: "2026-12-10T16:05:00Z" },
    { id: "aa-5", actor: "Mohammed Shafi", action: "suspended", target: "Sneha Pillai's account", type: "user", created_at: "2026-12-10T11:26:00Z" },
  ];

  const MOCK_ADMIN_GROWTH = [
    { month: "Jul", value: 12 },
    { month: "Aug", value: 17 },
    { month: "Sep", value: 14 },
    { month: "Oct", value: 23 },
    { month: "Nov", value: 28 },
    { month: "Dec", value: 34 },
  ];

  function readMockAdminDecisions() {
    try {
      const raw = window.sessionStorage.getItem(MOCK_ADMIN_DECISIONS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function writeMockAdminDecisions(list) {
    try {
      window.sessionStorage.setItem(MOCK_ADMIN_DECISIONS_KEY, JSON.stringify(list));
    } catch (error) {
      /* Storage can be unavailable (private mode); decisions then live
         only until the page is reloaded. */
    }
  }

  function readMockAdminUserChanges() {
    try {
      const raw = window.sessionStorage.getItem(MOCK_ADMIN_USER_CHANGES_KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === "object" ? data : {};
    } catch (error) {
      return {};
    }
  }

  function writeMockAdminUserChanges(changes) {
    try {
      window.sessionStorage.setItem(
        MOCK_ADMIN_USER_CHANGES_KEY,
        JSON.stringify(changes)
      );
    } catch (error) {
      /* Storage can be unavailable (private mode); changes then live
         only until the page is reloaded. */
    }
  }

  function mockAdminReviews() {
    const decided = readMockAdminDecisions().map(function (item) {
      return item.id;
    });
    return MOCK_ADMIN_REVIEWS.filter(function (item) {
      return decided.indexOf(item.id) === -1;
    });
  }

  function normalizeAdminUser(item) {
    const data = item || {};
    return {
      id: data.id != null ? data.id : data.pk,
      name: data.name || data.full_name || data.email || "Account",
      email: data.email || "",
      role: String(data.role || "member").toLowerCase(),
      status: String(data.status || "active").toLowerCase(),
      documents: Number(data.documents != null ? data.documents : data.document_count) || 0,
      joinedAt: data.joined_at || data.joinedAt || data.created_at || null,
      lastActiveAt: data.last_active_at || data.lastActiveAt || data.last_seen || null,
    };
  }

  function applyMockAdminUserChange(user) {
    const changes = readMockAdminUserChanges();
    const patch = changes[String(user.id)];
    return patch ? normalizeAdminUser(Object.assign({}, user, patch)) : user;
  }

  function normalizeAdminUsersList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeAdminUser);
    return {
      items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize: Array.isArray(payload)
        ? items.length
        : Number(payload.page_size) || config.pageSize || 8,
    };
  }

  function normalizeAdminReview(item) {
    const data = item || {};
    return {
      id: data.id != null ? data.id : data.pk,
      name: data.name || data.document_name || data.title || "Untitled document",
      owner: data.owner || data.owner_name || data.submitted_by || "",
      reference: data.reference || data.verification_code || "",
      category: String(data.category || "").toLowerCase(),
      risk: String(data.risk || "standard").toLowerCase(),
      submittedAt: data.submitted_at || data.submittedAt || data.created_at || null,
    };
  }

  function normalizeAdminReviewsList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeAdminReview);
    return {
      items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize: Array.isArray(payload)
        ? items.length
        : Number(payload.page_size) || config.pageSize || 8,
    };
  }

  function normalizeAdminActivity(item) {
    const data = item || {};
    return {
      id: data.id != null ? data.id : data.pk,
      actor: data.actor || data.user || data.user_name || "System",
      action: data.action || data.message || "",
      target: data.target || data.document_name || "",
      type: String(data.type || "system").toLowerCase(),
      createdAt: data.created_at || data.createdAt || data.time || null,
    };
  }

  function normalizeAdminGrowth(item) {
    const data = item || {};
    return {
      month: String(data.month || data.label || ""),
      value: Number(data.value != null ? data.value : data.users) || 0,
    };
  }

  function mockAdminStats() {
    return {
      users: 128,
      documents: 1042,
      pending: mockAdminReviews().length,
      verifications: 386,
      newUsers: 34,
      verifiedRate: 91,
    };
  }

  /* ----------------------------------------------------------
     Public API
     ---------------------------------------------------------- */

  async function getCurrentUser() {
    if (config.useMockData) return readMockUser();
    const data = await request("/me");
    return normalizeUser(data);
  }

  async function updateCurrentUser(patch) {
    const updates = patch || {};

    if (config.useMockData) {
      const current = readMockUser();
      const next = normalizeUser(
        Object.assign({}, current, updates, {
          notifications: Object.assign(
            {},
            current.notifications,
            updates.notifications || {}
          ),
        })
      );
      writeMockUser(next);
      return next;
    }

    const data = await request("/me", { method: "PATCH", body: updates });
    return normalizeUser(data);
  }

  async function updatePassword(payload) {
    const body = payload || {};
    if (config.useMockData) return;
    await request("/auth/password", { method: "POST", body: body });
  }

  async function uploadAvatar(file) {
    if (!file) throw new Error("No image selected.");

    if (config.useMockData) {
      const dataUrl = await readFileAsDataUrl(file);
      const next = normalizeUser(
        Object.assign({}, readMockUser(), { avatar_url: dataUrl })
      );
      writeMockUser(next);
      return next;
    }

    const form = new FormData();
    form.append("avatar", file, file.name || "avatar.jpg");
    const data = await request("/me/avatar", {
      method: "POST",
      formData: form,
    });
    return data ? normalizeUser(data) : getCurrentUser();
  }

  async function removeAvatar() {
    if (config.useMockData) {
      const next = normalizeUser(
        Object.assign({}, readMockUser(), { avatar_url: "", avatarUrl: "" })
      );
      writeMockUser(next);
      return next;
    }

    const data = await request("/me/avatar", { method: "DELETE" });
    return data ? normalizeUser(data) : getCurrentUser();
  }

  async function getDocumentStats() {
    if (config.useMockData) return mockStats();
    const data = (await request("/documents/stats")) || {};
    const total = Number(data.total) || 0;
    const verified = Number(data.verified) || 0;
    const pending = Number(data.pending) || 0;
    const rejected =
      data.rejected != null
        ? Number(data.rejected) || 0
        : Math.max(0, total - verified - pending);
    return {
      total,
      verified,
      pending,
      rejected,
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

  function mockDocumentDetail(id) {
    const doc = mockDocuments().find(function (item) {
      return String(item.id) === String(id);
    });
    if (!doc) return null;

    const matches = function (item) {
      if (!item) return false;
      if (doc.reference && item.reference) return item.reference === doc.reference;
      return item.name === doc.name;
    };
    const record = MOCK_VERIFY_RECORDS.find(matches) || {};
    const history = MOCK_VERIFICATION_HISTORY.find(matches) || {};

    return normalizeDocumentDetail(
      Object.assign({}, doc, record, {
        fingerprint: history.fingerprint || record.fingerprint || "",
        checked_at:
          history.checked_at ||
          record.checked_at ||
          record.verified_at ||
          "",
        message: history.message || record.message || "",
        verified_at: record.verified_at || history.verified_at || "",
        size: doc.size != null ? doc.size : record.size,
      })
    );
  }

  async function getDocument(id) {
    if (id == null || String(id).trim() === "") {
      throw new ApiError("No document selected", 404);
    }

    if (config.useMockData) {
      const doc = mockDocumentDetail(id);
      if (!doc) throw new ApiError("Document not found", 404);
      return doc;
    }

    const data = await request("/documents/" + encodeURIComponent(String(id)));
    return normalizeDocumentDetail(data);
  }

  async function getVerificationHistory(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || config.pageSize || 8);
    const status = options.status || "all";
    const search = String(options.search || "").trim().toLowerCase();
    const from = options.from ? new Date(options.from) : null;
    const to = options.to ? new Date(options.to) : null;

    if (config.useMockData) {
      let items = mockVerificationHistory().slice().sort(function (a, b) {
        return String(b.checkedAt).localeCompare(String(a.checkedAt));
      });
      if (status !== "all") {
        items = items.filter(function (item) {
          return item.status === status;
        });
      }
      if (search) {
        items = items.filter(function (item) {
          return [item.name, item.reference, item.owner, item.issuer]
            .join(" ")
            .toLowerCase()
            .indexOf(search) !== -1;
        });
      }
      if (from || to) {
        items = items.filter(function (item) {
          const checked = item.checkedAt ? new Date(item.checkedAt) : null;
          if (!checked || Number.isNaN(checked.getTime())) return false;
          if (from && checked < from) return false;
          if (to && checked > to) return false;
          return true;
        });
      }
      const total = items.length;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize),
        total,
        page,
        pageSize,
      };
    }

    const query = new URLSearchParams();
    if (search) query.set("search", options.search.trim());
    if (status !== "all") query.set("status", status);
    if (from) query.set("from", from.toISOString());
    if (to) query.set("to", to.toISOString());
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeVerificationHistoryList(await request("/verifications?" + query.toString()));
  }

  async function getVerificationStats() {
    if (config.useMockData) return mockVerificationStats();

    const data = (await request("/verifications/stats")) || {};
    const total = Number(data.total) || 0;
    const verified = Number(data.verified) || 0;
    const pending = Number(data.pending) || 0;
    const rejected = Number(data.rejected) || 0;
    const notFound =
      data.not_found != null
        ? Number(data.not_found) || 0
        : data.notFound != null
        ? Number(data.notFound) || 0
        : Math.max(0, total - verified - pending - rejected);
    return { total, verified, pending, rejected, notFound };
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
     Admin console
     ---------------------------------------------------------- */

  async function getAdminStats() {
    if (adminMock()) return mockAdminStats();

    const data = (await request("/admin/stats")) || {};
    return {
      users: Number(data.users != null ? data.users : data.total_users) || 0,
      documents: Number(data.documents != null ? data.documents : data.total_documents) || 0,
      pending: Number(data.pending != null ? data.pending : data.pending_reviews) || 0,
      verifications: Number(data.verifications != null ? data.verifications : data.checks) || 0,
      newUsers: Number(data.new_users != null ? data.new_users : data.newUsers) || 0,
      verifiedRate:
        Number(data.verified_rate != null ? data.verified_rate : data.verifiedRate) || 0,
    };
  }

  async function getAdminGrowth() {
    if (adminMock()) {
      return MOCK_ADMIN_GROWTH.map(normalizeAdminGrowth);
    }

    const data = await request("/admin/stats/growth");
    const list = Array.isArray(data) ? data : (data && data.items) || [];
    return list.map(normalizeAdminGrowth);
  }

  async function getAdminUsers(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || 6);
    const search = String(options.search || "").trim();
    const role = String(options.role || "all").toLowerCase();
    const status = String(options.status || "all").toLowerCase();

    if (adminMock()) {
      let users = MOCK_ADMIN_USERS.map(normalizeAdminUser).map(applyMockAdminUserChange);
      if (search) {
        const needle = search.toLowerCase();
        users = users.filter(function (user) {
          return [user.name, user.email].join(" ").toLowerCase().indexOf(needle) !== -1;
        });
      }
      if (role !== "all") {
        const adminRoles = ["admin", "administrator", "owner", "superadmin", "staff"];
        if (role === "admin") {
          users = users.filter(function (user) {
            return adminRoles.indexOf(user.role) !== -1;
          });
        } else {
          users = users.filter(function (user) { return user.role === role; });
        }
      }
      if (status !== "all") {
        users = users.filter(function (user) { return user.status === status; });
      }
      users = users.slice().sort(function (a, b) {
        const left = a.joinedAt ? Date.parse(a.joinedAt) : 0;
        const right = b.joinedAt ? Date.parse(b.joinedAt) : 0;
        return (Number.isNaN(right) ? 0 : right) - (Number.isNaN(left) ? 0 : left);
      });
      const total = users.length;
      const start = (page - 1) * pageSize;
      return {
        items: users.slice(start, start + pageSize),
        total,
        page,
        pageSize,
      };
    }

    const query = new URLSearchParams();
    if (search) query.set("search", search);
    if (role !== "all") query.set("role", role);
    if (status !== "all") query.set("status", status);
    query.set("ordering", "-joined_at");
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeAdminUsersList(await request("/admin/users?" + query.toString()));
  }

  async function updateAdminUser(id, patch) {
    const updates = patch || {};
    const next = {};

    if (updates.role != null) {
      const role = String(updates.role).trim().toLowerCase();
      if (["member", "reviewer", "admin"].indexOf(role) === -1) {
        throw new Error("Unknown role: " + updates.role);
      }
      next.role = role;
    }

    if (updates.status != null) {
      const status = String(updates.status).trim().toLowerCase();
      if (["active", "suspended", "invited"].indexOf(status) === -1) {
        throw new Error("Unknown status: " + updates.status);
      }
      next.status = status;
    }

    if (!Object.keys(next).length) {
      throw new Error("Nothing to update.");
    }

    if (adminMock()) {
      const changes = readMockAdminUserChanges();
      const key = String(id);
      changes[key] = Object.assign({}, changes[key], next);
      writeMockAdminUserChanges(changes);

      const base = MOCK_ADMIN_USERS.filter(function (user) {
        return String(user.id) === key;
      })[0];
      return normalizeAdminUser(Object.assign({}, base || { id: id }, changes[key]));
    }

    const data = await request("/admin/users/" + encodeURIComponent(String(id)), {
      method: "PATCH",
      body: next,
    });
    return data ? normalizeAdminUser(data) : Object.assign({ id: id }, next);
  }

  async function getAdminReviews(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || 6);

    if (adminMock()) {
      const items = mockAdminReviews()
        .slice()
        .sort(function (a, b) {
          return String(b.submitted_at).localeCompare(String(a.submitted_at));
        })
        .map(normalizeAdminReview);
      const total = items.length;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize),
        total,
        page,
        pageSize,
      };
    }

    const query = new URLSearchParams();
    query.set("status", options.status || "pending");
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeAdminReviewsList(await request("/admin/reviews?" + query.toString()));
  }

  async function getAdminActivity() {
    if (adminMock()) {
      return MOCK_ADMIN_ACTIVITY.map(normalizeAdminActivity);
    }
    const data = await request("/admin/activity");
    const list = Array.isArray(data) ? data : (data && data.items) || [];
    return list.map(normalizeAdminActivity);
  }

  async function decideAdminReview(id, decision) {
    const value = decision === "rejected" ? "rejected" : "approved";

    if (adminMock()) {
      const decisions = readMockAdminDecisions().filter(function (item) {
        return item.id !== id;
      });
      decisions.push({ id: id, decision: value });
      writeMockAdminDecisions(decisions);
      return { id: id, decision: value };
    }

    return request("/admin/reviews/" + encodeURIComponent(String(id)) + "/decision", {
      method: "POST",
      body: { decision: value },
    });
  }

  /* ----------------------------------------------------------
     Reports & audit logs
     ---------------------------------------------------------- */

  const MOCK_LOG_DOCUMENTS = [
    ["Degree Certificate.pdf", "DC-EDU-2026-1042"],
    ["Property Deed 2026.pdf", "DC-PRP-2026-2210"],
    ["Medical Record Summary.pdf", "DC-MED-2026-3311"],
    ["B.Tech Marksheet.pdf", "DC-EDU-2026-1188"],
    ["Employment Contract.pdf", "DC-EMP-2026-4420"],
    ["Vehicle Registration.pdf", "DC-LGL-2026-5531"],
    ["Bank Statement Q3.pdf", "DC-FIN-2026-6642"],
    ["Internship Certificate.pdf", "DC-EDU-2026-8864"],
  ];

  const MOCK_LOG_TEMPLATES = [
    { action: "document.upload", label: "Document uploaded", category: "document", status: "success", targetType: "document", description: "A new document was added to the workspace library." },
    { action: "document.download", label: "Document downloaded", category: "document", status: "success", targetType: "document", description: "The original file was downloaded from storage." },
    { action: "document.delete", label: "Document deleted", category: "document", status: "warning", targetType: "document", description: "A document was removed from the library. The on-chain anchor is unchanged." },
    { action: "verification.verified", label: "Verification approved", category: "verification", status: "success", targetType: "document", description: "The submitted fingerprint matched an anchored document." },
    { action: "verification.rejected", label: "Verification rejected", category: "verification", status: "warning", targetType: "document", description: "The submitted fingerprint did not match the anchored record." },
    { action: "verification.pending", label: "Verification queued", category: "verification", status: "warning", targetType: "document", description: "The verification was sent to the reviewer queue for a manual check." },
    { action: "account.invited", label: "Account invited", category: "account", status: "success", targetType: "account", description: "An invitation was sent to join the workspace." },
    { action: "account.suspended", label: "Account suspended", category: "account", status: "warning", targetType: "account", description: "Sign-in was blocked. Existing documents remain available to administrators." },
    { action: "account.reactivated", label: "Account restored", category: "account", status: "success", targetType: "account", description: "The account can sign in and use DocuChain again." },
    { action: "account.role_changed", label: "Role changed", category: "account", status: "success", targetType: "account", description: "An administrator changed the permissions for this account." },
    { action: "auth.login", label: "Signed in", category: "auth", status: "success", targetType: "auth", description: "A successful sign-in from a recognised device." },
    { action: "auth.failed", label: "Sign-in failed", category: "auth", status: "failed", targetType: "auth", description: "An incorrect password or expired session was rejected." },
    { action: "auth.logout", label: "Signed out", category: "auth", status: "success", targetType: "auth", description: "The session ended and the authentication cookie was cleared." },
    { action: "report.exported", label: "Report exported", category: "report", status: "success", targetType: "report", description: "A CSV export was generated from the current reporting period." },
    { action: "settings.updated", label: "Settings updated", category: "settings", status: "success", targetType: "settings", description: "Workspace security or upload settings were changed." },
  ];

  function reportAddDays(date, amount) {
    const next = new Date(date.getTime());
    next.setDate(next.getDate() + amount);
    return next;
  }

  function reportStartOfDay(date) {
    const next = new Date(date.getTime());
    next.setHours(0, 0, 0, 0);
    return next;
  }

  function reportIsoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return year + "-" + month + "-" + day;
  }

  function reportDaySeed(date) {
    return Math.abs(
      date.getFullYear() * 372 + (date.getMonth() + 1) * 31 + date.getDate()
    );
  }

  /* One deterministic day of activity. Using the date as the seed keeps
     totals stable across reloads and consistent between the summary and
     the activity chart. */
  function mockDailyMetrics(date) {
    const seed = reportDaySeed(date);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    let verified = 7 + (seed % 15);
    let rejected = 1 + (seed % 4);
    if (weekend) {
      verified = Math.max(2, Math.round(verified * 0.45));
      rejected = Math.max(0, Math.round(rejected * 0.5));
    }
    return {
      verified: verified,
      rejected: rejected,
      uploaded: verified + rejected + 2 + (seed % 6),
      anchored: Math.max(0, verified - (seed % 3)),
    };
  }

  function mockMetricsForRange(days, offsetDays) {
    const totals = { verified: 0, rejected: 0, uploaded: 0, anchored: 0 };
    const today = reportStartOfDay(new Date());
    for (let i = 0; i < days; i += 1) {
      const metrics = mockDailyMetrics(reportAddDays(today, -(offsetDays + i)));
      totals.verified += metrics.verified;
      totals.rejected += metrics.rejected;
      totals.uploaded += metrics.uploaded;
      totals.anchored += metrics.anchored;
    }
    return totals;
  }

  function mockReportSummary(days) {
    const span = Math.max(1, Math.min(366, Number(days) || 30));
    const today = reportStartOfDay(new Date());
    const current = mockMetricsForRange(span, 0);
    const previous = mockMetricsForRange(span, span);
    const verifications = current.verified + current.rejected;
    const previousVerifications = previous.verified + previous.rejected;
    const activeUsers = Math.round(22 + span * 0.46 + (span % 4));

    return {
      from: reportIsoDate(reportAddDays(today, -(span - 1))),
      to: reportIsoDate(today),
      verifications: verifications,
      verified: current.verified,
      rejected: current.rejected,
      pending: mockAdminReviews().length,
      approvalRate: verifications
        ? Math.round((current.verified / verifications) * 100)
        : 0,
      uploaded: current.uploaded,
      anchored: current.anchored,
      activeUsers: activeUsers,
      previous: {
        verifications: previousVerifications,
        verified: previous.verified,
        rejected: previous.rejected,
        approvalRate: previousVerifications
          ? Math.round((previous.verified / previousVerifications) * 100)
          : 0,
        uploaded: previous.uploaded,
        anchored: previous.anchored,
        activeUsers: Math.max(10, Math.round(activeUsers * 0.88)),
      },
    };
  }

  function mockReportActivity(days, interval) {
    const span = Math.max(1, Math.min(366, Number(days) || 30));
    const today = reportStartOfDay(new Date());
    const items = [];

    if (interval === "week") {
      const weeks = Math.max(1, Math.ceil(span / 7));
      for (let w = weeks - 1; w >= 0; w -= 1) {
        const end = reportAddDays(today, -w * 7);
        const start = reportAddDays(end, -6);
        const bucket = { verified: 0, rejected: 0, uploaded: 0, anchored: 0 };
        for (let d = 0; d < 7; d += 1) {
          const metrics = mockDailyMetrics(reportAddDays(start, d));
          bucket.verified += metrics.verified;
          bucket.rejected += metrics.rejected;
          bucket.uploaded += metrics.uploaded;
          bucket.anchored += metrics.anchored;
        }
        items.push({
          date: reportIsoDate(start),
          verified: bucket.verified,
          rejected: bucket.rejected,
          uploaded: bucket.uploaded,
          anchored: bucket.anchored,
        });
      }
      return { interval: "week", items: items };
    }

    for (let i = span - 1; i >= 0; i -= 1) {
      const date = reportAddDays(today, -i);
      const metrics = mockDailyMetrics(date);
      items.push({
        date: reportIsoDate(date),
        verified: metrics.verified,
        rejected: metrics.rejected,
        uploaded: metrics.uploaded,
        anchored: metrics.anchored,
      });
    }
    return { interval: "day", items: items };
  }

  function mockAuditLogs() {
    const today = reportStartOfDay(new Date());
    const now = Date.now();
    const logs = [];

    for (let i = 0; i < 84; i += 1) {
      const template = MOCK_LOG_TEMPLATES[i % MOCK_LOG_TEMPLATES.length];
      const actorRecord =
        MOCK_ADMIN_USERS[(i * 3 + 1) % MOCK_ADMIN_USERS.length];
      const systemEntry = i % 13 === 0;
      const actor = systemEntry ? "DocuChain system" : actorRecord.name;
      const actorRole = systemEntry ? "system" : actorRecord.role;
      const document =
        MOCK_LOG_DOCUMENTS[(i * 5 + 2) % MOCK_LOG_DOCUMENTS.length];
      const account =
        MOCK_ADMIN_USERS[(i * 7 + 3) % MOCK_ADMIN_USERS.length];

      let target = "";
      let reference = "";
      if (template.targetType === "document") {
        target = document[0];
        reference = document[1];
      } else if (template.targetType === "account") {
        target = account.name;
        reference = account.email;
      } else if (template.targetType === "report") {
        target = i % 2 ? "Audit log export" : "Verification report";
        reference = reportIsoDate(today);
      } else if (template.targetType === "settings") {
        target = "Workspace settings";
        reference = "security";
      } else {
        target = "DocuChain workspace";
        reference = "session";
      }

      /* Spread the trail over roughly five weeks so the 7, 30 and 90 day
         filters each return a useful slice. */
      const offsetMinutes = 20 + i * 610 + (i % 5) * 37;

      logs.push({
        id: "log-" + (5200 - i),
        timestamp: new Date(now - offsetMinutes * 60000).toISOString(),
        actor: actor,
        actorRole: actorRole,
        action: template.action,
        actionLabel: template.label,
        category: template.category,
        target: target,
        reference: reference,
        status: template.status,
        ip: "203.0.113." + (12 + ((i * 17) % 210)),
        description: template.description,
      });
    }

    return logs.slice().sort(function (a, b) {
      return Date.parse(b.timestamp) - Date.parse(a.timestamp);
    });
  }

  function normalizeReportSummary(payload) {
    const data = payload || {};
    const previous = data.previous || data.previous_period || {};
    return {
      from: data.from || data.period_start || null,
      to: data.to || data.period_end || null,
      verifications:
        Number(data.verifications != null ? data.verifications : data.total_verifications) || 0,
      verified: Number(data.verified != null ? data.verified : data.approved) || 0,
      rejected: Number(data.rejected != null ? data.rejected : data.declined) || 0,
      pending: Number(data.pending != null ? data.pending : data.pending_reviews) || 0,
      approvalRate:
        Number(data.approval_rate != null ? data.approval_rate : data.approvalRate) || 0,
      uploaded:
        Number(
          data.documents_uploaded != null ? data.documents_uploaded : data.uploaded
        ) || 0,
      anchored:
        Number(
          data.documents_anchored != null ? data.documents_anchored : data.anchored
        ) || 0,
      activeUsers:
        Number(data.active_users != null ? data.active_users : data.activeUsers) || 0,
      previous: {
        verifications:
          Number(
            previous.verifications != null
              ? previous.verifications
              : previous.total_verifications
          ) || 0,
        approvalRate:
          Number(
            previous.approval_rate != null
              ? previous.approval_rate
              : previous.approvalRate
          ) || 0,
        uploaded:
          Number(
            previous.documents_uploaded != null
              ? previous.documents_uploaded
              : previous.uploaded
          ) || 0,
        anchored:
          Number(
            previous.documents_anchored != null
              ? previous.documents_anchored
              : previous.anchored
          ) || 0,
        activeUsers:
          Number(
            previous.active_users != null ? previous.active_users : previous.activeUsers
          ) || 0,
      },
    };
  }

  function normalizeReportPoint(item) {
    const data = item || {};
    return {
      date: data.date || data.day || data.period || data.label || "",
      verified: Number(data.verified != null ? data.verified : data.approved) || 0,
      rejected: Number(data.rejected != null ? data.rejected : data.declined) || 0,
      uploaded:
        Number(
          data.uploaded != null ? data.uploaded : data.documents_uploaded
        ) || 0,
      anchored:
        Number(
          data.anchored != null ? data.anchored : data.documents_anchored
        ) || 0,
    };
  }

  function normalizeReportActivity(payload) {
    const list = Array.isArray(payload)
      ? payload
      : (payload && (payload.items || payload.series)) || [];
    return {
      interval: (payload && payload.interval) || "day",
      items: list.map(normalizeReportPoint),
    };
  }

  function logCategoryFromAction(action) {
    const value = String(action || "").toLowerCase();
    if (value.indexOf("verif") === 0) return "verification";
    if (value.indexOf("document") === 0 || value.indexOf("upload") === 0) {
      return "document";
    }
    if (value.indexOf("account") === 0 || value.indexOf("user") === 0) {
      return "account";
    }
    if (
      value.indexOf("auth") === 0 ||
      value.indexOf("login") === 0 ||
      value.indexOf("sign") === 0
    ) {
      return "auth";
    }
    if (value.indexOf("report") === 0 || value.indexOf("export") === 0) {
      return "report";
    }
    if (value.indexOf("setting") === 0) return "settings";
    return "system";
  }

  function normalizeAuditLog(item) {
    const data = item || {};
    const action = String(
      data.action || data.event || data.action_code || ""
    ).toLowerCase();
    return {
      id: data.id != null ? data.id : data.pk,
      timestamp: data.timestamp || data.created_at || data.time || null,
      actor: data.actor || data.user || data.user_name || "System",
      actorRole: String(data.actor_role || data.actorRole || data.role || "").toLowerCase(),
      action: action,
      actionLabel: data.action_label || data.actionLabel || "",
      category: String(data.category || logCategoryFromAction(action)).toLowerCase(),
      target: data.target || data.target_name || data.document_name || "",
      reference: data.reference || data.document_reference || "",
      status: String(data.status || "success").toLowerCase(),
      ip: data.ip || data.ip_address || "",
      description: data.description || data.message || "",
    };
  }

  function normalizeAuditLogsList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeAuditLog);
    return {
      items: items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize: Array.isArray(payload)
        ? items.length
        : Number(payload.page_size) || config.pageSize || 8,
    };
  }

  function normalizeAuditLogStats(payload) {
    const data = payload || {};
    return {
      total: Number(data.total != null ? data.total : data.entries) || 0,
      success: Number(data.success) || 0,
      warning: Number(data.warning != null ? data.warning : data.warnings) || 0,
      failed: Number(data.failed != null ? data.failed : data.failures) || 0,
    };
  }

  function filterMockLogsByDate(logs, from, to) {
    return logs.filter(function (log) {
      const day = String(log.timestamp || "").slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      return true;
    });
  }

  function mockAuditLogStats(from, to) {
    const logs = filterMockLogsByDate(mockAuditLogs(), from, to);
    const stats = { total: logs.length, success: 0, warning: 0, failed: 0 };
    logs.forEach(function (log) {
      if (stats[log.status] != null) stats[log.status] += 1;
    });
    return stats;
  }

  async function getReportSummary(params) {
    const options = params || {};
    const days = Math.max(1, Math.min(366, Number(options.days) || 30));

    if (adminMock()) return mockReportSummary(days);

    const query = new URLSearchParams();
    query.set("days", String(days));
    return normalizeReportSummary(
      await request("/admin/reports/summary?" + query.toString())
    );
  }

  async function getReportActivity(params) {
    const options = params || {};
    const days = Math.max(1, Math.min(366, Number(options.days) || 30));
    const interval = options.interval === "week" ? "week" : "day";

    if (adminMock()) return mockReportActivity(days, interval);

    const query = new URLSearchParams();
    query.set("days", String(days));
    query.set("interval", interval);
    return normalizeReportActivity(
      await request("/admin/reports/activity?" + query.toString())
    );
  }

  async function getAuditLogs(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || 6);
    const search = String(options.search || "").trim().toLowerCase();
    const category = String(options.category || "all").toLowerCase();
    const status = String(options.status || "all").toLowerCase();
    const from = String(options.from || "").trim();
    const to = String(options.to || "").trim();

    if (adminMock()) {
      let logs = filterMockLogsByDate(mockAuditLogs(), from, to);
      if (category !== "all") {
        logs = logs.filter(function (log) {
          return log.category === category;
        });
      }
      if (status !== "all") {
        logs = logs.filter(function (log) {
          return log.status === status;
        });
      }
      if (search) {
        logs = logs.filter(function (log) {
          return [
            log.actor,
            log.action,
            log.actionLabel,
            log.category,
            log.target,
            log.reference,
            log.description,
            log.ip,
          ]
            .join(" ")
            .toLowerCase()
            .indexOf(search) !== -1;
        });
      }
      const total = logs.length;
      const start = (page - 1) * pageSize;
      return {
        items: logs.slice(start, start + pageSize).map(normalizeAuditLog),
        total: total,
        page: page,
        pageSize: pageSize,
      };
    }

    const query = new URLSearchParams();
    if (search) query.set("search", search);
    if (category !== "all") query.set("category", category);
    if (status !== "all") query.set("status", status);
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeAuditLogsList(
      await request("/admin/logs?" + query.toString())
    );
  }

  async function getAuditLogStats(params) {
    const options = params || {};
    const from = String(options.from || "").trim();
    const to = String(options.to || "").trim();

    if (adminMock()) return mockAuditLogStats(from, to);

    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    const suffix = query.toString();
    return normalizeAuditLogStats(
      await request("/admin/logs/stats" + (suffix ? "?" + suffix : ""))
    );
  }

  /* ----------------------------------------------------------
     Blockchain explorer
     ---------------------------------------------------------- */

  const EXPLORER_BASE_HEIGHT = 1048231;
  const EXPLORER_BASE_TIME = Date.now() - 60000;
  const EXPLORER_BLOCK_TIME = 12400;
  const EXPLORER_VALIDATOR = "0x8f3c9b1a2d4e6f0b8a7c5d3e1f9a2b4c6d8e0f2a";

  /* Deterministic hex generator so the sample chain looks like real
     hashes but stays identical on every render. */
  function explorerHex(seed, length) {
    let state = 0;
    const text = String(seed || "docuchain");
    for (let i = 0; i < text.length; i += 1) {
      state = (Math.imul(state, 31) + text.charCodeAt(i)) >>> 0;
    }
    if (!state) state = 0x9e3779b9;
    let out = "";
    while (out.length < length) {
      state ^= state << 13;
      state >>>= 0;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      out += state.toString(16).padStart(8, "0");
    }
    return out.slice(0, length);
  }

  function explorerBlockTime(height) {
    const diff = EXPLORER_BASE_HEIGHT - Number(height);
    return new Date(EXPLORER_BASE_TIME - diff * EXPLORER_BLOCK_TIME).toISOString();
  }

  const MOCK_EXPLORER_ANCHOR_SEEDS = [
    ["Degree Certificate.pdf", "Aisha Rahman", "education", "DC-EDU-2026-1042", 1048231],
    ["Property Deed 2026.pdf", "Rahul Menon", "property", "DC-PRP-2026-2210", 1048231],
    ["Medical Record Summary.pdf", "Sneha Pillai", "medical", "DC-MED-2026-3311", 1048230],
    ["B.Tech Marksheet.pdf", "Arjun Nair", "education", "DC-EDU-2026-1188", 1048229],
    ["Employment Contract.pdf", "Fatima Noor", "employment", "DC-EMP-2026-4420", 1048227],
    ["Vehicle Registration.pdf", "Mohammed Shafi", "legal", "DC-LGL-2026-5531", 1048226],
    ["Bank Statement Q3.pdf", "Divya Krishnan", "financial", "DC-FIN-2026-6642", 1048224],
    ["Ownership Affidavit.pdf", "Meera Krishnan", "legal", "DC-LGL-2026-7753", 1048221],
    ["Internship Certificate.pdf", "Vivek Thomas", "education", "DC-EDU-2026-8864", 1048219],
    ["Insurance Policy.pdf", "Anjali Menon", "financial", "DC-FIN-2026-9975", 1048217],
    ["Land Tax Receipt.pdf", "Karan Das", "property", "DC-PRP-2026-2086", 1048215],
    ["Medical Fitness Certificate.pdf", "Nikhil Varma", "medical", "DC-MED-2026-3197", 1048212],
  ];

  const MOCK_EXPLORER_ANCHORS = MOCK_EXPLORER_ANCHOR_SEEDS.map(function (seed, index) {
    const name = seed[0];
    const owner = seed[1];
    const category = seed[2];
    const reference = seed[3];
    const blockHeight = seed[4];
    return {
      id: "anchor-" + (index + 1),
      name: name,
      owner: owner,
      category: category,
      reference: reference,
      fingerprint: explorerHex("fingerprint:" + reference, 64),
      txHash: "0x" + explorerHex("tx:" + reference, 64),
      blockHeight: blockHeight,
      anchoredAt: new Date(
        Date.parse(explorerBlockTime(blockHeight)) - 1200 * (index % 3)
      ).toISOString(),
      status: "anchored",
    };
  });

  const MOCK_EXPLORER_BLOCKS = Array.from({ length: 24 }, function (_, index) {
    const height = EXPLORER_BASE_HEIGHT - index;
    const anchors = MOCK_EXPLORER_ANCHORS.filter(function (anchor) {
      return anchor.blockHeight === height;
    });
    const transactions = 8 + ((index * 7) % 19) + anchors.length;
    return {
      height: height,
      hash: "0x" + explorerHex("block:" + height, 64),
      timestamp: explorerBlockTime(height),
      transactions: transactions,
      size: (12.4 + ((index * 13) % 47) / 10).toFixed(1) + " KB",
      proposer: EXPLORER_VALIDATOR,
      gasUsed: transactions * 21000 + 15000 + index * 3211,
      previousHash:
        height > 1
          ? "0x" + explorerHex("block:" + (height - 1), 64)
          : "0x" + "0".repeat(64),
      anchors: anchors,
    };
  });

  function mockExplorerStats() {
    const latest = MOCK_EXPLORER_BLOCKS[0];
    return normalizeExplorerStats({
      block_height: latest.height,
      transactions: 48213,
      documents: 1042,
      avg_block_time: 12.4,
      chain_id: "docuchain-mainnet",
      network: "DocuChain Mainnet",
      consensus: "Proof of Authority",
      validator: EXPLORER_VALIDATOR,
      latest_block_at: latest.timestamp,
      status: "operational",
    });
  }

  function normalizeExplorerStats(item) {
    const data = item || {};
    return {
      blockHeight:
        Number(data.block_height != null ? data.block_height : data.height) || 0,
      transactions:
        Number(
          data.transactions != null ? data.transactions : data.total_transactions
        ) || 0,
      documents:
        Number(
          data.documents != null ? data.documents : data.anchored_documents
        ) || 0,
      avgBlockTime:
        Number(data.avg_block_time != null ? data.avg_block_time : data.block_time) ||
        0,
      chainId: data.chain_id || data.chainId || "",
      network: data.network || data.network_name || "",
      consensus: data.consensus || data.consensus_algorithm || "",
      validator: data.validator || data.validator_address || "",
      latestBlockAt: data.latest_block_at || data.latestBlockAt || null,
      status: String(data.status || "operational").toLowerCase(),
    };
  }

  function normalizeExplorerAnchor(item) {
    const data = item || {};
    const reference =
      data.reference || data.verification_code || data.document_reference || "";
    return {
      id: data.id != null ? data.id : reference || data.tx_hash || "",
      name: data.name || data.document_name || data.title || "Document",
      owner: data.owner || data.owner_name || data.submitted_by || "",
      category: String(data.category || "").toLowerCase(),
      reference: reference,
      fingerprint: data.fingerprint || data.sha256 || data.hash || "",
      txHash: data.tx_hash || data.txHash || data.transaction_hash || "",
      blockHeight:
        Number(data.block_height != null ? data.block_height : data.blockHeight) || 0,
      anchoredAt:
        data.anchored_at || data.anchoredAt || data.created_at || data.timestamp || null,
      status: String(data.status || "anchored").toLowerCase(),
    };
  }

  function normalizeExplorerBlock(item) {
    const data = item || {};
    const hasTransactionList = Array.isArray(data.transactions);
    const links =
      data.anchors ||
      data.documents ||
      (hasTransactionList ? data.transactions : null);
    const rawSize = data.size_label || data.size || "";
    const txCount = hasTransactionList ? data.transactions.length : data.transactions;
    return {
      height: Number(data.height != null ? data.height : data.block_number) || 0,
      hash: data.hash || data.block_hash || "",
      timestamp: data.timestamp || data.created_at || data.anchored_at || null,
      transactions:
        Number(txCount != null ? txCount : data.tx_count) || 0,
      size: typeof rawSize === "number" ? formatSize(rawSize) : String(rawSize || ""),
      proposer: data.proposer || data.validator || "",
      gasUsed: Number(data.gas_used != null ? data.gas_used : data.gasUsed) || 0,
      previousHash: data.previous_hash || data.parent_hash || "",
      anchors: Array.isArray(links) ? links.map(normalizeExplorerAnchor) : [],
    };
  }

  function normalizeExplorerBlocksList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeExplorerBlock);
    return {
      items: items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize: Array.isArray(payload)
        ? items.length
        : Number(payload.page_size) || config.pageSize || 6,
    };
  }

  function normalizeExplorerAnchorsList(payload) {
    const list = Array.isArray(payload) ? payload : (payload && payload.items) || [];
    const items = list.map(normalizeExplorerAnchor);
    return {
      items: items,
      total: Array.isArray(payload) ? items.length : Number(payload.total) || items.length,
      page: Array.isArray(payload) ? 1 : Number(payload.page) || 1,
      pageSize: Array.isArray(payload)
        ? items.length
        : Number(payload.page_size) || config.pageSize || 6,
    };
  }

  function normalizeExplorerTransaction(item) {
    const data = item || {};
    return {
      hash: data.hash || data.tx_hash || data.transaction_hash || "",
      blockHeight:
        Number(data.block_height != null ? data.block_height : data.blockHeight) || 0,
      timestamp: data.timestamp || data.created_at || data.anchored_at || null,
      status: String(data.status || "confirmed").toLowerCase(),
      from: data.from || data.sender || "",
      to: data.to || data.recipient || "",
      method: data.method || data.function || "anchorDocument",
      document: data.document ? normalizeExplorerAnchor(data.document) : null,
    };
  }

  function normalizeExplorerAddress(item) {
    const data = item || {};
    return {
      address: data.address || data.wallet || "",
      balance: data.balance != null ? String(data.balance) : "",
      transactions: Number(data.transactions != null ? data.transactions : data.tx_count) || 0,
      documents:
        Number(data.documents != null ? data.documents : data.anchored_documents) || 0,
      firstSeen: data.first_seen || data.firstSeen || data.joined_at || null,
      role: data.role || data.type || "Wallet",
    };
  }

  function normalizeExplorerSearch(payload) {
    const source = payload || {};
    let type = String(source.type || "").toLowerCase();

    if (!type) {
      if (source.block) type = "block";
      else if (source.transaction) type = "transaction";
      else if (source.document || source.anchor) type = "document";
      else if (source.address) type = "address";
      else if (source.height) type = "block";
      else type = "none";
    }

    const body = source.result || source.item || source.data || source;

    if (type === "block") {
      return {
        type: "block",
        block: normalizeExplorerBlock(source.block || body),
      };
    }
    if (type === "transaction") {
      return {
        type: "transaction",
        transaction: normalizeExplorerTransaction(source.transaction || body),
      };
    }
    if (type === "document") {
      return {
        type: "document",
        document: normalizeExplorerAnchor(source.document || source.anchor || body),
      };
    }
    if (type === "address") {
      const raw =
        source.address && typeof source.address === "object" ? source.address : body;
      return {
        type: "address",
        address: normalizeExplorerAddress(raw),
      };
    }
    return { type: "none" };
  }

  function mockExplorerTransaction(anchor) {
    return normalizeExplorerTransaction({
      hash: anchor.txHash,
      block_height: anchor.blockHeight,
      timestamp: anchor.anchoredAt,
      status: "confirmed",
      from: EXPLORER_VALIDATOR,
      to: "0x" + explorerHex("recipient:" + anchor.reference, 40),
      method: "anchorDocument(bytes32,string)",
      document: anchor,
    });
  }

  function mockExplorerAddress() {
    return normalizeExplorerAddress({
      address: EXPLORER_VALIDATOR,
      balance: "12,480.55 DOC",
      transactions: 48213,
      documents: 1042,
      first_seen: "2024-01-12",
      role: "Validator",
    });
  }

  function mockExplorerSearch(query) {
    const text = String(query || "").trim();
    if (!text) return { type: "none" };

    const lower = text.toLowerCase();
    const bare = lower.replace(/^0x/, "");

    if (/^\d+$/.test(text)) {
      const height = Number(text);
      const block = MOCK_EXPLORER_BLOCKS.filter(function (item) {
        return item.height === height;
      })[0];
      return block
        ? { type: "block", block: normalizeExplorerBlock(block) }
        : { type: "none" };
    }

    if (/^[0-9a-f]{64}$/.test(bare)) {
      const block = MOCK_EXPLORER_BLOCKS.filter(function (item) {
        return item.hash.toLowerCase().replace(/^0x/, "") === bare;
      })[0];
      if (block) return { type: "block", block: normalizeExplorerBlock(block) };

      const txAnchor = MOCK_EXPLORER_ANCHORS.filter(function (item) {
        return item.txHash.toLowerCase().replace(/^0x/, "") === bare;
      })[0];
      if (txAnchor) {
        return { type: "transaction", transaction: mockExplorerTransaction(txAnchor) };
      }

      const docAnchor = MOCK_EXPLORER_ANCHORS.filter(function (item) {
        return item.fingerprint.toLowerCase() === bare;
      })[0];
      if (docAnchor) {
        return { type: "document", document: normalizeExplorerAnchor(docAnchor) };
      }
      return { type: "none" };
    }

    if (/^[0-9a-f]{40}$/.test(bare)) {
      return bare === EXPLORER_VALIDATOR.slice(2)
        ? { type: "address", address: mockExplorerAddress() }
        : { type: "none" };
    }

    let anchor = MOCK_EXPLORER_ANCHORS.filter(function (item) {
      return item.reference.toLowerCase() === lower;
    })[0];

    if (!anchor && lower.length >= 3) {
      anchor = MOCK_EXPLORER_ANCHORS.filter(function (item) {
        return (
          item.name.toLowerCase().indexOf(lower) !== -1 ||
          item.owner.toLowerCase().indexOf(lower) !== -1 ||
          item.reference.toLowerCase().indexOf(lower) !== -1
        );
      })[0];
    }

    return anchor
      ? { type: "document", document: normalizeExplorerAnchor(anchor) }
      : { type: "none" };
  }

  async function getExplorerStats() {
    if (adminMock()) return mockExplorerStats();
    return normalizeExplorerStats(await request("/explorer/stats"));
  }

  async function getExplorerBlocks(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || 6);

    if (adminMock()) {
      const items = MOCK_EXPLORER_BLOCKS.slice().sort(function (a, b) {
        return b.height - a.height;
      });
      const total = items.length;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize),
        total: total,
        page: page,
        pageSize: pageSize,
      };
    }

    const query = new URLSearchParams();
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeExplorerBlocksList(
      await request("/explorer/blocks?" + query.toString())
    );
  }

  async function getExplorerBlock(identifier) {
    const value = String(identifier || "").trim();
    if (!value) throw new ApiError("Block not found", 404);

    if (adminMock()) {
      const lower = value.toLowerCase();
      const block = /^\d+$/.test(value)
        ? MOCK_EXPLORER_BLOCKS.filter(function (item) {
            return item.height === Number(value);
          })[0]
        : MOCK_EXPLORER_BLOCKS.filter(function (item) {
            return (
              item.hash.toLowerCase() === lower ||
              item.hash.toLowerCase().replace(/^0x/, "") === lower.replace(/^0x/, "")
            );
          })[0];

      if (!block) throw new ApiError("Block not found", 404);
      return normalizeExplorerBlock(block);
    }

    return normalizeExplorerBlock(
      await request("/explorer/blocks/" + encodeURIComponent(value))
    );
  }

  async function getExplorerAnchors(params) {
    const options = params || {};
    const page = Math.max(1, Number(options.page) || 1);
    const pageSize = Math.max(1, Number(options.pageSize) || 6);
    const search = String(options.search || "").trim().toLowerCase();

    if (adminMock()) {
      let items = MOCK_EXPLORER_ANCHORS.slice().sort(function (a, b) {
        return Date.parse(b.anchoredAt) - Date.parse(a.anchoredAt);
      });
      if (search) {
        items = items.filter(function (item) {
          return (
            item.name.toLowerCase().indexOf(search) !== -1 ||
            item.owner.toLowerCase().indexOf(search) !== -1 ||
            item.reference.toLowerCase().indexOf(search) !== -1
          );
        });
      }
      const total = items.length;
      const start = (page - 1) * pageSize;
      return {
        items: items.slice(start, start + pageSize).map(normalizeExplorerAnchor),
        total: total,
        page: page,
        pageSize: pageSize,
      };
    }

    const query = new URLSearchParams();
    if (search) query.set("search", search);
    query.set("page", String(page));
    query.set("page_size", String(pageSize));
    return normalizeExplorerAnchorsList(
      await request("/explorer/anchors?" + query.toString())
    );
  }

  async function searchExplorer(query) {
    const text = String(query || "").trim();
    if (!text) return { type: "none" };
    if (adminMock()) return mockExplorerSearch(text);

    try {
      return normalizeExplorerSearch(
        await request("/explorer/search?q=" + encodeURIComponent(text))
      );
    } catch (error) {
      if (error && error.status === 404) return { type: "none" };
      throw error;
    }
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

  /* ----------------------------------------------------------
     Verify
     ---------------------------------------------------------- */

  function simulateVerification(onProgress) {
    return new Promise(function (resolve) {
      let percent = 0;
      if (onProgress) onProgress(0);
      const timer = window.setInterval(function () {
        percent = Math.min(100, percent + 10);
        if (onProgress) onProgress(percent);
        if (percent >= 100) {
          window.clearInterval(timer);
          resolve();
        }
      }, 70);
    });
  }

  async function verifyDocument(file, meta, onProgress) {
    const data = meta || {};

    if (config.useMockData) {
      await simulateVerification(onProgress);
      const result = mockVerification(file, data);
      if (onProgress) onProgress(100);
      return normalizeVerification(result);
    }

    return new Promise(function (resolve, reject) {
      const form = new FormData();
      form.append("file", file, file.name);
      form.append("reference", data.reference || "");
      if (data.fingerprint) form.append("fingerprint", data.fingerprint);

      const xhr = new XMLHttpRequest();
      xhr.open("POST", base + "/documents/verify");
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
          resolve(normalizeVerification(payload || {}));
          return;
        }

        if (xhr.status === 404) {
          if (onProgress) onProgress(100);
          resolve(
            normalizeVerification(
              Object.assign({ status: "not_found" }, payload || {})
            )
          );
          return;
        }

        if (xhr.status === 401 || xhr.status === 403) {
          reject(new ApiError("Not authenticated", xhr.status));
          return;
        }

        const message =
          (payload && (payload.detail || payload.message)) ||
          "Verification failed (" + xhr.status + ")";
        reject(new ApiError(message, xhr.status));
      };

      xhr.onerror = function () {
        reject(new ApiError("Network error while verifying", 0));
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
    updateCurrentUser: updateCurrentUser,
    updatePassword: updatePassword,
    uploadAvatar: uploadAvatar,
    removeAvatar: removeAvatar,
    getDocumentStats: getDocumentStats,
    getDocuments: getDocuments,
    getDocument: getDocument,
    getVerificationHistory: getVerificationHistory,
    getVerificationStats: getVerificationStats,
    getNotifications: getNotifications,
    markNotificationsRead: markNotificationsRead,
    getActivity: getActivity,
    getAdminStats: getAdminStats,
    getAdminGrowth: getAdminGrowth,
    getAdminUsers: getAdminUsers,
    updateAdminUser: updateAdminUser,
    getAdminReviews: getAdminReviews,
    getAdminActivity: getAdminActivity,
    decideAdminReview: decideAdminReview,
    getReportSummary: getReportSummary,
    getReportActivity: getReportActivity,
    getAuditLogs: getAuditLogs,
    getAuditLogStats: getAuditLogStats,
    getExplorerStats: getExplorerStats,
    getExplorerBlocks: getExplorerBlocks,
    getExplorerBlock: getExplorerBlock,
    getExplorerAnchors: getExplorerAnchors,
    searchExplorer: searchExplorer,
    uploadDocument: uploadDocument,
    verifyDocument: verifyDocument,
    formatSize: formatSize,
    logout: logout,
  };
})();
