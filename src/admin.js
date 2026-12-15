/* ==========================================================================
   UNVI 2K26 — THE MEMORY CLUB
   Back office UI. Role-gated. No public signup.
   Dependencies are injected by main.js — this module imports nothing.
   ========================================================================== */

const ROLE_LABELS = {
  super_admin: "Super Admin",
  registration_admin: "Registration Admin",
  photo_moderator: "Photo Moderator",
  staff_coordinator: "Staff Coordinator",
  gallery_manager: "Gallery Manager"
};

const ALL_ROLES = ["super_admin", "registration_admin", "photo_moderator", "staff_coordinator", "gallery_manager"];

const SECTIONS = [
  { key: "overview",    label: "Overview",        roles: ALL_ROLES },
  { key: "registrations", label: "Registrations", roles: ["super_admin", "registration_admin"] },
  { key: "photos",      label: "Photo desk",      roles: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"] },
  { key: "published",   label: "Published",       roles: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"] },
  { key: "reports",     label: "Reports",         roles: ["super_admin", "photo_moderator", "gallery_manager"] },
  { key: "groups",      label: "Group photos",    roles: ["super_admin", "photo_moderator", "gallery_manager"] },
  { key: "notes",       label: "Staff notes",     roles: ["super_admin", "staff_coordinator", "gallery_manager"] },
  { key: "deletions",   label: "Deletions",       roles: ["super_admin", "registration_admin"] },
  { key: "publish",     label: "Publish",         roles: ["super_admin", "gallery_manager", "staff_coordinator"] },
  { key: "storage",     label: "Storage",         roles: ["super_admin", "registration_admin", "gallery_manager"] },
  { key: "settings",    label: "Upload limits",   roles: ALL_ROLES },
  { key: "team",        label: "Team",            roles: ["super_admin"] },
  { key: "audit",       label: "Audit",           roles: ["super_admin"] }
];

export function createAdminPage(deps) {
  const {
    sb, configured, invoke, presignAndUpload, toast, esc, initReveals, reduced,
    CAMPUSES, ALL_BATCHES, fmtDate
  } = deps;

  async function accessToken() {
    try {
      const { data } = await sb.auth.getSession();
      return data?.session?.access_token || "";
    } catch { return ""; }
  }

  function call(action, extra = {}) {
    return invoke("admin", { action, ...extra }, 45000);
  }

  // Larger admin media goes directly to private Neon storage, then is published by ID.
  async function adminUpload(formData) {
    const file = formData.get("file");
    if (!(file instanceof File)) throw new Error("Choose a file first.");
    const prepared = await presignAndUpload("admin", [file], {
      purpose: String(formData.get("purpose") || ""),
      campus: String(formData.get("campus") || ""),
      cohort: String(formData.get("cohort") || ""),
      caption: String(formData.get("caption") || "")
    });
    return invoke("admin", {
      action: "confirm_upload_fest_media",
      intent_id: prepared.uploads[0].intent_id
    });
  }

  async function adminCsv(action, filters) {
    const token = await accessToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch("/api/admin", {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...filters })
    });
    if (!res.ok) {
      let msg = "Export failed.";
      try { msg = (await res.json()).error || msg; } catch { /* non-JSON */ }
      throw new Error(msg);
    }
    return res.text();
  }

  return function renderAdmin(root) {
    let alive = true;
    let role = null;
    let userEmail = "";
    let active = "overview";

    if (!configured) {
      root.innerHTML = `<div class="page"><div class="empty-state">
        <h2>Back office unavailable</h2>
        <p>The Neon connection isn't configured. Check the VITE_NEON_URL deployment setting and reload.</p>
        <a class="btn btn--primary" href="#/">Back to the club</a>
      </div></div>`;
      return;
    }

    root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Checking your access…</p></div></div>`;

    /* ---------- SIGN-IN ---------- */
    function signInScreen(message) {
      root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <p class="eyebrow reveal">THE BACK OFFICE</p>
          <h1 class="page-title tracking-in">Where the club is kept safe.</h1>
          <p class="page-sub reveal">Sign in with your invited administrator email. A one-time code keeps this door private; there is no public signup.</p>
        </div>
        <form class="panel gate reveal" id="signIn">
          ${message ? `<p class="form-error" role="alert">${esc(message)}</p>` : ""}
          <div class="field">
            <label class="field-label" for="a-email">Administrator email</label>
            <input class="input" id="a-email" type="email" autocomplete="username" placeholder="you@institution" required />
          </div>
          <div class="field" id="otpField" hidden>
            <label class="field-label" for="a-otp">One-time code</label>
            <input class="input" id="a-otp" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Enter the email code" />
          </div>
          <p class="form-error" id="signError" role="alert"></p>
          <button class="btn-submit" type="submit" id="signBtn"><span id="signLabel">Send sign-in code</span></button>
          <p class="submit-note" id="signHelp">Only accounts already added to the UNVI admin team can sign in. New account creation is disabled.</p>
        </form>
      </div>`;

      const form = root.querySelector("#signIn");
      const btn = root.querySelector("#signBtn");
      const label = root.querySelector("#signLabel");
      const err = root.querySelector("#signError");
      const emailInput = root.querySelector("#a-email");
      const otpField = root.querySelector("#otpField");
      const otpInput = root.querySelector("#a-otp");
      const help = root.querySelector("#signHelp");
      let codeSent = false;

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        err.textContent = "";
        const email = emailInput.value.trim().toLowerCase();
        if (!email) { err.textContent = "Enter your administrator email."; return; }
        if (codeSent && !otpInput.value.trim()) { err.textContent = "Enter the one-time code from your email."; return; }
        btn.disabled = true;
        label.textContent = codeSent ? "Verifying…" : "Sending code…";
        try {
          if (!codeSent) {
            const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
            if (error) throw new Error(error.message);
            codeSent = true;
            emailInput.readOnly = true;
            otpField.hidden = false;
            otpInput.required = true;
            label.textContent = "Verify and sign in";
            help.textContent = "Check your inbox for the one-time sign-in code. It expires shortly.";
            otpInput.focus();
            btn.disabled = false;
            return;
          }
          const { error } = await sb.auth.verifyOtp({ email, token: otpInput.value.trim(), type: "email" });
          if (error) throw new Error(error.message);
          await boot();
        } catch (e2) {
          err.textContent = e2.message || "Sign-in failed.";
          btn.disabled = false;
          label.textContent = codeSent ? "Verify and sign in" : "Send sign-in code";
        }
      });
      initReveals(root);
    }

    /* ---------- SHELL ---------- */
    function shell() {
      const allowed = SECTIONS.filter((s) => role === "super_admin" || s.roles.includes(role));
      if (!allowed.some((s) => s.key === active)) active = allowed[0]?.key || "overview";

      const navGroups = [
        { label: "Start", keys: ["overview"] },
        { label: "People", keys: ["registrations", "notes"] },
        { label: "Media", keys: ["photos", "published", "groups", "reports"] },
        { label: "Operations", keys: ["deletions", "publish", "storage", "settings"] },
        { label: "System", keys: ["team", "audit"] }
      ];
      const navMarkup = navGroups.map((group) => {
        const items = allowed.filter((item) => group.keys.includes(item.key));
        if (!items.length) return "";
        const buttons = items.map((item) => '<button class="admin-nav-btn' +
          (item.key === active ? ' is-active' : '') +
          '" data-sec="' + item.key + '">' + esc(item.label) + '</button>').join("");
        if (group.keys.length === 1) return '<div class="admin-nav-primary">' + buttons + '</div>';
        return '<details class="admin-nav-group"' +
          (items.some((item) => item.key === active) ? ' open' : '') +
          '><summary>' + esc(group.label) + '</summary><div class="admin-nav-group-items">' +
          buttons + '</div></details>';
      }).join("");

      root.innerHTML = `
      <div class="page">
        <div class="admin-shell">
          <aside class="admin-rail">
            <span class="admin-rail-brand">UNVI <em>2K26</em></span>
            <span class="admin-rail-sub">BACK OFFICE</span>
            <span class="role-badge">${esc(ROLE_LABELS[role] || role)}</span>
            <nav class="admin-nav" aria-label="Back office sections">
              ${navMarkup}
            </nav>
            <div class="admin-rail-foot">
              <span class="admin-user" title="${esc(userEmail)}">${esc(userEmail)}</span>
              <button class="link-btn link-btn--danger" id="signOut">Sign out</button>
            </div>
          </aside>
          <section class="admin-work" id="work"></section>
        </div>
      </div>`;

      root.querySelector(".admin-nav").addEventListener("click", (e) => {
        const b = e.target.closest("[data-sec]");
        if (!b) return;
        active = b.dataset.sec;
        root.querySelectorAll("[data-sec]").forEach((x) => x.classList.toggle("is-active", x.dataset.sec === active));
        openSection();
      });

      root.querySelector("#signOut").addEventListener("click", async () => {
        await sb.auth.signOut();
        role = null;
        userEmail = "";
        toast("Signed out.", "info", 2500);
        signInScreen();
      });

      openSection();
    }

    function work() { return root.querySelector("#work"); }

    function head(title, sub) {
      return `<header class="admin-head"><h2>${esc(title)}</h2><p>${esc(sub)}</p></header>`;
    }
    function loading(text) {
      return `<div class="loading-state" style="margin:24px 0"><span class="spinner spinner--dark"></span><p>${esc(text)}</p></div>`;
    }
    function empty(title, body) {
      return `<div class="empty-state empty-state--inline"><h2>${esc(title)}</h2><p>${esc(body)}</p></div>`;
    }
    function failure(message, retryId) {
      return `<div class="empty-state empty-state--inline"><h2>Couldn't load</h2><p>${esc(message)}</p><button class="btn btn--primary" id="${retryId}">Try again</button></div>`;
    }
    function mediaPreview(item) {
      if (item.media_type === "video") {
        return `<video src="${esc(item.preview_url)}" controls preload="metadata" playsinline muted></video>`;
      }
      return `<img src="${esc(item.preview_url)}" alt="Submission awaiting review" loading="lazy" />`;
    }

    function openSection() {
      const w = work();
      if (!w) return;
      const map = {
        overview: sectionOverview, registrations: sectionRegistrations, photos: sectionPhotos,
        published: sectionPublished, reports: sectionReports, groups: sectionGroups,
        notes: sectionNotes, deletions: sectionDeletions, publish: sectionPublish,
        storage: sectionStorage, settings: sectionSettings, team: sectionTeam, audit: sectionAudit
      };
      (map[active] || sectionOverview)(w);
    }

    /* ---------- OVERVIEW ---------- */
    async function sectionOverview(w) {
      w.innerHTML = head("Overview", "Live counts across every campus.") + loading("Counting the club…");
      try {
        const data = await call("overview");
        if (!alive || !w.isConnected) return;
        const o = data.overview || {};
        const campuses = o.campuses || {};
        const max = Math.max(1, ...Object.values(campuses).map(Number));
        const primaryTiles = [
          ["Students", o.students],
          ["Staff", o.staff],
          ["Awaiting photo & video review", o.media_pending],
          ["Open reports", o.reports_open]
        ];
        const moreTiles = [
          ["Community uploads pending", o.gallery_pending],
          ["Videos pending", o.videos_pending],
          ["Group photos awaiting review", o.group_media_pending],
          ["Staff notes awaiting review", o.staff_messages_pending],
          ["Deletion requests open", o.deletion_requests_pending],
          ["Records marked for deletion", o.deletion_requested_participants],
          ["Media removed to date", o.media_removed]
        ];
        const tileMarkup = (tiles) => tiles.map(([label, value]) => `
          <article class="stat"><strong>${Number(value || 0)}</strong><span>${esc(label)}</span></article>`).join("");
        w.innerHTML = head("Overview", "The four things to check first. Open the extra checks only when you need them.") + `
          <div class="stat-grid">
            ${tileMarkup(primaryTiles)}
          </div>
          <details class="admin-more-counts">
            <summary>More operating checks</summary>
            <div class="stat-grid">${tileMarkup(moreTiles)}</div>
          </details>
          <section class="panel">
            <h3>By campus</h3>
            <p>Active registrations only.</p>
            ${Object.keys(campuses).length ? Object.entries(campuses).map(([name, n]) => `
              <div class="bar-row">
                <span class="bar-label">${esc(name)}</span>
                <span class="bar-track"><span class="bar-fill" style="width:${Math.round((Number(n) / max) * 100)}%"></span></span>
                <span class="bar-value">${Number(n)}</span>
              </div>`).join("") : empty("No registrations yet", "Counts appear as people join.")}
          </section>`;
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Overview", "") + failure(err.message, "retryOv");
        w.querySelector("#retryOv")?.addEventListener("click", () => sectionOverview(w));
      }
    }

    /* ---------- REGISTRATIONS ---------- */
    function sectionRegistrations(w) {
      let filters = { type: "", campus: "", status: "active", search: "" };
      let offset = 0;

      w.innerHTML = head("Registrations", "Students and staff are kept separate. Phone numbers are not collected.") + `
        <div class="admin-filters">
          <select class="select" id="fType">
            <option value="">Students &amp; staff</option><option value="Student">Students</option><option value="Staff">Staff</option>
          </select>
          <select class="select" id="fCampus"><option value="">All campuses</option>${CAMPUSES.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
          <select class="select" id="fStatus">
            <option value="active">Active</option><option value="deletion_requested">Deletion requested</option><option value="">Any status</option>
          </select>
          <input class="input" id="fSearch" placeholder="Search name or ID" />
          <button class="btn btn--soft btn--sm" id="apply">Apply</button>
          <button class="btn btn--sm" id="export">Export CSV</button>
        </div>
        <div id="rows"></div>
        <div class="load-more"><button class="btn btn--sm" id="more" hidden>Load more</button></div>
        <section class="panel">
          <h3>Consent history</h3>
          <p>Every grant and withdrawal for one participant, newest first.</p>
          <div class="admin-filters">
            <input class="input" id="histCode" placeholder="UNVI-260001" autocapitalize="characters" />
            <button class="btn btn--soft btn--sm" id="histBtn">Look up</button>
          </div>
          <div id="histOut"></div>
        </section>`;

      const rows = w.querySelector("#rows");
      const more = w.querySelector("#more");

      async function load(reset) {
        if (reset) { offset = 0; rows.innerHTML = loading("Loading registrations…"); }
        more.hidden = true;
        try {
          const data = await call("registrations", { ...filters, limit: 50, offset });
          if (!alive || !rows.isConnected) return;
          const items = data.items || [];
          if (reset) rows.innerHTML = "";
          if (!items.length && offset === 0) { rows.innerHTML = empty("Nothing matches", "Adjust the filters above."); return; }
          const html = items.map((p) => `
            <article class="admin-row">
              <div class="admin-row-main">
                <strong>${esc(p.full_name)}</strong>
                <span class="admin-code">${esc(p.participant_code)}</span>
              </div>
              <div class="admin-row-meta">
                <span>${esc(p.participant_type)}</span>
                <span>${esc(p.campus)}</span>
                <span>${esc(p.participant_type === "Student" ? [p.level, p.stream, p.cohort].filter(Boolean).join(" · ") : [p.role, p.department].filter(Boolean).join(" · "))}</span>
                <span>${esc(p.instagram ? "@" + p.instagram : "no instagram")}</span>
                <span class="badge badge--${p.status === "active" ? "approved" : "pending"}">${esc(p.status)}</span>
                ${p.under_18 ? `<span class="badge badge--pending">under 18${p.minor_permission_confirmed ? " · permission confirmed" : ""}</span>` : ""}
              </div>
              <div class="admin-row-consents">
                ${[["gallery", p.consent_gallery], ["common", p.consent_common_gallery], ["group", p.consent_group], ["social", p.consent_social], ["directory", p.consent_directory]]
                  .map(([k, v]) => `<span class="consent-pill${v ? " is-on" : ""}">${esc(k)}</span>`).join("")}
              </div>
            </article>`).join("");
          const holder = document.createElement("div");
          holder.innerHTML = html;
          Array.from(holder.children).forEach((n) => rows.appendChild(n));
          offset += items.length;
          more.hidden = items.length < 50;
        } catch (err) {
          if (!alive || !rows.isConnected) return;
          rows.innerHTML = failure(err.message, "retryReg");
          rows.querySelector("#retryReg")?.addEventListener("click", () => load(true));
        }
      }

      w.querySelector("#apply").addEventListener("click", () => {
        filters = {
          type: w.querySelector("#fType").value,
          campus: w.querySelector("#fCampus").value,
          status: w.querySelector("#fStatus").value,
          search: w.querySelector("#fSearch").value.trim()
        };
        load(true);
      });
      more.addEventListener("click", () => load(false));

      w.querySelector("#export").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true; btn.textContent = "Preparing…";
        try {
          const csv = await adminCsv("export_registrations", filters);
          const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = `unvi-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          toast("Export downloaded. This action was logged.", "success", 4000);
        } catch (err) { toast(err.message, "error", 6000); }
        finally { btn.disabled = false; btn.textContent = "Export CSV"; }
      });

      w.querySelector("#histBtn").addEventListener("click", async () => {
        const out = w.querySelector("#histOut");
        const code = w.querySelector("#histCode").value.trim().toUpperCase();
        if (!/^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/.test(code)) {
          out.innerHTML = `<p class="error-text">Enter a valid UNVI participant ID. Previously issued participant IDs remain valid.</p>`;
          return;
        }
        out.innerHTML = loading("Reading consent history…");
        try {
          const data = await call("consent_history", { participant_code: code });
          if (!alive || !out.isConnected) return;
          const events = data.events || [];
          out.innerHTML = `
            <p style="font-size:13px;margin:12px 0"><strong>${esc(data.participant.full_name)}</strong> · ${esc(code)}</p>
            ${events.length ? `<div class="audit-list">${events.map((ev) => `
              <div class="audit-row">
                <span class="dot dot--${ev.granted ? "approved" : "rejected"}"></span>
                <span>${esc(ev.consent_type)} — ${ev.granted ? "granted" : "withdrawn"}</span>
                <span class="audit-time">${esc(fmtDate(ev.created_at))}</span>
              </div>`).join("")}</div>` : empty("No consent events", "This participant has not changed any permissions yet.")}`;
        } catch (err) {
          if (!alive || !out.isConnected) return;
          out.innerHTML = `<p class="error-text">${esc(err.message)}</p>`;
        }
      });

      load(true);
    }

    /* ---------- PHOTO / VIDEO MODERATION ---------- */
    async function sectionPhotos(w) {
      w.innerHTML = head("Photo desk", "Uploads with matching sharing permission publish automatically. This desk shows items that still need a permission or moderation decision. Videos play inline for review.") + loading("Loading the review queue…");
      try {
        const data = await call("pending_media");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Photo desk", "Uploads with matching sharing permission publish automatically. This desk shows items that still need a permission or moderation decision. Videos play inline for review.") +
          (items.length ? `<div class="queue">${items.map((m) => `
            <article class="review-card" data-id="${esc(m.media_id)}">
              <div class="review-photo">${m.preview_url ? mediaPreview(m) : ""}</div>
              <div class="review-side">
                <strong>${esc(m.participant_name || (m.is_guest_upload ? "Community upload" : "Institution upload"))}</strong>
                <span>${m.is_guest_upload ? "Guest upload · no registration required" : esc((m.participant_code || "") + " " + (m.participant_type || ""))}</span>
                <span class="badge badge--pending">${esc(m.purpose)} · ${esc(m.media_type)}</span>
                ${m.caption ? `<p class="review-caption">${esc(m.caption)}</p>` : ""}
                <span class="review-date">${esc(fmtDate(m.created_at))} · ${Math.round((m.size_bytes || 0) / 1048576 * 10) / 10} MB</span>
                ${["gallery_photo", "gallery_video"].includes(m.purpose) ? `
                  <span class="review-date">${m.has_gallery_consent ? "✓ permission to publish confirmed" : "⚠ no publication permission on file"}</span>` : ""}
                <input class="input review-reason" placeholder="Reason (only if rejecting)" maxlength="300" />
                <div class="pass-actions">
                  <button class="btn btn--soft btn--sm" data-decision="approve">Approve</button>
                  <button class="btn btn--danger btn--sm" data-decision="reject">Reject</button>
                </div>
              </div>
            </article>`).join("")}</div>` : empty("Queue is clear", "No uploads currently need moderator attention. Eligible consented media publishes automatically."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-decision]");
          if (!btn) return;
          const card = btn.closest("[data-id]");
          const reason = card.querySelector(".review-reason").value.trim();
          btn.disabled = true; btn.textContent = "Saving…";
          try {
            await call("moderate_media", { media_id: card.dataset.id, decision: btn.dataset.decision, reason: reason || null });
            toast(btn.dataset.decision === "approve" ? "Approved." : "Rejected.", "success", 2500);
            card.remove();
            if (!w.querySelector(".review-card")) sectionPhotos(w);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = btn.dataset.decision === "approve" ? "Approve" : "Reject";
            toast(err.message, "error", 5000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Photo desk", "") + failure(err.message, "retryPh");
        w.querySelector("#retryPh")?.addEventListener("click", () => sectionPhotos(w));
      }
    }

    /* ---------- PUBLISHED MEDIA (removal) ---------- */
    async function sectionPublished(w) {
      w.innerHTML = head("Published", "Approved media that is live right now. Remove anything that should come down.") + loading("Loading published media…");
      try {
        const data = await call("approved_media");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Published", "Approved media that is live right now. Remove anything that should come down.") +
          (items.length ? `<div class="queue">${items.map((m) => `
            <article class="review-card" data-id="${esc(m.media_id)}">
              <div class="review-photo">${m.preview_url ? mediaPreview(m) : ""}</div>
              <div class="review-side">
                <strong>${esc(m.participant_name || "Institution upload")}</strong>
                <span class="admin-code">${esc(m.participant_code || "")}</span>
                <span class="badge badge--approved">${esc(m.purpose)} · ${esc(m.media_type)}</span>
                ${m.caption ? `<p class="review-caption">${esc(m.caption)}</p>` : ""}
                <span class="review-date">${esc(fmtDate(m.created_at))} · ${Math.round((m.size_bytes || 0) / 1048576 * 10) / 10} MB</span>
                ${m.open_reports ? `<span class="badge badge--rejected">${m.open_reports} open report${m.open_reports === 1 ? "" : "s"}</span>` : ""}
                <input class="input review-reason" placeholder="Reason for removal (optional)" maxlength="300" />
                <div class="pass-actions">
                  <button class="btn btn--danger btn--sm" data-remove>Remove from site</button>
                </div>
              </div>
            </article>`).join("")}</div>` : empty("Nothing published", "Approved media will appear here once it goes live."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-remove]");
          if (!btn) return;
          const card = btn.closest("[data-id]");
          if (btn.dataset.confirm !== "yes") {
            btn.dataset.confirm = "yes";
            btn.textContent = "Tap again to remove permanently";
            setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ""; btn.textContent = "Remove from site"; } }, 4000);
            return;
          }
          const reason = card.querySelector(".review-reason").value.trim();
          btn.disabled = true; btn.textContent = "Removing…";
          try {
            await call("remove_media", { media_id: card.dataset.id, reason: reason || null });
            toast("Removed. The file is gone and the quota was refunded.", "success", 3500);
            sectionPublished(w);
          } catch (err) {
            btn.disabled = false; btn.dataset.confirm = "";
            btn.textContent = "Remove from site";
            toast(err.message, "error", 5000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Published", "") + failure(err.message, "retryPub");
        w.querySelector("#retryPub")?.addEventListener("click", () => sectionPublished(w));
      }
    }

    /* ---------- REPORTS ---------- */
    async function sectionReports(w) {
      w.innerHTML = head("Reports", "Visitor reports. Dismiss, or remove the media outright.") + loading("Loading reports…");
      try {
        const data = await call("reports", { status: "open" });
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Reports", "Visitor reports. Dismiss, or remove the media outright.") +
          (items.length ? `<div class="queue">${items.map((r) => `
            <article class="review-card" data-id="${esc(r.report_id)}">
              <div class="review-photo">${r.preview_url ? mediaPreview({ preview_url: r.preview_url, media_type: r.media_type }) : ""}</div>
              <div class="review-side">
                <span class="badge badge--rejected">${esc(r.reason)}</span>
                ${r.details ? `<p class="review-caption">${esc(r.details)}</p>` : ""}
                <span class="review-date">Reported ${esc(fmtDate(r.created_at))} · ${esc(r.purpose || "")} · ${esc(r.media_type || "")}</span>
                ${r.participant_name ? `<span class="review-date">Owner: ${esc(r.participant_name)} (${esc(r.participant_code || "")})</span>` : ""}
                ${r.already_removed ? `<span class="badge badge--approved">already removed</span>` : ""}
                <input class="input review-resolution" placeholder="Resolution note (optional)" maxlength="300" />
                <div class="pass-actions">
                  <button class="btn btn--danger btn--sm" data-resolve="remove" ${r.already_removed ? "disabled" : ""}>Remove media</button>
                  <button class="btn btn--sm" data-resolve="dismiss">Dismiss report</button>
                </div>
              </div>
            </article>`).join("")}</div>` : empty("No open reports", "Nothing has been flagged by visitors."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-resolve]");
          if (!btn) return;
          const card = btn.closest("[data-id]");
          const resolution = card.querySelector(".review-resolution").value.trim();
          btn.disabled = true; btn.textContent = "Working…";
          try {
            await call("resolve_report", { report_id: card.dataset.id, decision: btn.dataset.resolve, resolution: resolution || null });
            toast(btn.dataset.resolve === "remove" ? "Media removed and report resolved." : "Report dismissed.", "success", 3000);
            sectionReports(w);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = btn.dataset.resolve === "remove" ? "Remove media" : "Dismiss report";
            toast(err.message, "error", 5000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Reports", "") + failure(err.message, "retryRp");
        w.querySelector("#retryRp")?.addEventListener("click", () => sectionReports(w));
      }
    }

    /* ---------- GROUP PHOTOS ---------- */
    async function sectionGroups(w) {
      w.innerHTML = head("Group photos", "Approval counts show who agreed to appear. Moderation removes unsafe content for everyone.") + loading("Loading group photographs…");
      try {
        const data = await call("group_overview");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Group photos", "Approval counts show who agreed to appear. Moderation removes unsafe content for everyone.") +
          (items.length ? `<div class="queue">${items.map((g) => `
            <article class="admin-row admin-row--group" data-id="${esc(g.media_id)}">
              <div class="admin-row-main">
                <strong>${esc(g.caption || "Group photograph")}</strong>
                <span class="admin-code">${esc(g.uploader_code || "")} · ${esc(g.uploaded_by || "")}</span>
              </div>
              <div class="admin-row-meta">
                <span class="badge badge--approved">${g.approved} approved</span>
                <span class="badge badge--pending">${g.pending} pending</span>
                <span class="badge badge--rejected">${g.rejected} declined</span>
                <span class="badge badge--${g.moderation_status === "approved" ? "approved" : g.moderation_status === "pending" ? "pending" : "rejected"}">${esc(g.moderation_status)}</span>
                <span>${esc(fmtDate(g.created_at))}</span>
              </div>
              ${g.moderation_status === "pending" ? `
              <div class="pass-actions">
                <input class="input review-reason" placeholder="Reason (only if rejecting)" maxlength="300" />
                <button class="btn btn--soft btn--sm" data-decision="approve">Approve</button>
                <button class="btn btn--danger btn--sm" data-decision="reject">Reject</button>
              </div>` : ""}
            </article>`).join("")}</div>` : empty("No group photographs", "Group uploads will appear here."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-decision]");
          if (!btn) return;
          const rowEl = btn.closest("[data-id]");
          const reason = rowEl.querySelector(".review-reason")?.value.trim() || "";
          btn.disabled = true; btn.textContent = "Saving…";
          try {
            await call("moderate_media", { media_id: rowEl.dataset.id, decision: btn.dataset.decision, reason: reason || null });
            toast("Decision saved.", "success", 2500);
            sectionGroups(w);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = btn.dataset.decision === "approve" ? "Approve" : "Reject";
            toast(err.message, "error", 5000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Group photos", "") + failure(err.message, "retryGr");
        w.querySelector("#retryGr")?.addEventListener("click", () => sectionGroups(w));
      }
    }

    /* ---------- STAFF NOTES ---------- */
    async function sectionNotes(w) {
      w.innerHTML = head("Staff notes", "Notes of thanks appear on the wall only after approval.") + loading("Loading notes…");
      try {
        const data = await call("staff_messages");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Staff notes", "Notes of thanks appear on the wall only after approval.") +
          (items.length ? `<div class="note-grid">${items.map((n) => `
            <article class="note-card" data-id="${esc(n.id)}">
              <p class="note-quote">“${esc(n.message)}”</p>
              <p class="note-by">— <strong>${esc(n.author_name)}</strong> · ${esc(fmtDate(n.created_at))}</p>
              <p class="note-to">For ${esc(n.participants?.full_name || "")} · ${esc(n.participants?.campus || "")}</p>
              <div class="pass-actions" style="margin-top:12px">
                <button class="btn btn--soft btn--sm" data-decision="approve">Approve</button>
                <button class="btn btn--danger btn--sm" data-decision="reject">Reject</button>
              </div>
            </article>`).join("")}</div>` : empty("No notes waiting", "Every submitted note has been reviewed."));

        w.querySelector(".note-grid")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-decision]");
          if (!btn) return;
          const card = btn.closest("[data-id]");
          btn.disabled = true; btn.textContent = "Saving…";
          try {
            await call("moderate_staff_message", { message_id: card.dataset.id, decision: btn.dataset.decision });
            toast("Decision saved.", "success", 2500);
            card.remove();
            if (!w.querySelector(".note-card")) sectionNotes(w);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = btn.dataset.decision === "approve" ? "Approve" : "Reject";
            toast(err.message, "error", 5000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Staff notes", "") + failure(err.message, "retryNt");
        w.querySelector("#retryNt")?.addEventListener("click", () => sectionNotes(w));
      }
    }

    /* ---------- DELETIONS ---------- */
    async function sectionDeletions(w) {
      w.innerHTML = head("Deletion requests", "Requesters are already hidden publicly. Completing erases the record and files permanently.") + loading("Loading requests…");
      try {
        const data = await call("deletion_requests", { status: "pending" });
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Deletion requests", "Requesters are already hidden publicly. Completing erases the record and files permanently.") +
          (items.length ? `<div class="queue">${items.map((r) => `
            <article class="admin-row" data-id="${esc(r.id)}">
              <div class="admin-row-main">
                <strong>${esc(r.participants?.full_name || "Participant")}</strong>
                <span class="admin-code">${esc(r.participants?.participant_code || "")} · ${esc(r.participants?.campus || "")}</span>
              </div>
              <div class="admin-row-meta">
                <span>${esc(r.participants?.participant_type || "")}</span>
                <span>Requested ${esc(fmtDate(r.requested_at))}</span>
              </div>
              ${r.reason ? `<p class="review-caption">${esc(r.reason)}</p>` : ""}
              <div class="pass-actions">
                <button class="btn btn--danger btn--sm" data-act="complete">Erase permanently</button>
                <button class="btn btn--sm" data-act="cancel">Cancel request</button>
              </div>
            </article>`).join("")}</div>` : empty("No open requests", "Nothing is waiting to be erased."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-act]");
          if (!btn) return;
          const rowEl = btn.closest("[data-id]");
          if (btn.dataset.act === "complete" && btn.dataset.confirm !== "yes") {
            btn.dataset.confirm = "yes";
            btn.textContent = "Tap again to erase permanently";
            setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ""; btn.textContent = "Erase permanently"; } }, 4000);
            return;
          }
          btn.disabled = true; btn.textContent = "Working…";
          try {
            await call("process_deletion", { request_id: rowEl.dataset.id, decision: btn.dataset.act });
            toast(btn.dataset.act === "complete" ? "Record erased. Logged in the audit trail." : "Request cancelled.", "success", 4000);
            sectionDeletions(w);
          } catch (err) {
            btn.disabled = false; btn.dataset.confirm = "";
            btn.textContent = btn.dataset.act === "complete" ? "Erase permanently" : "Cancel request";
            toast(err.message, "error", 6000);
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Deletion requests", "") + failure(err.message, "retryDl");
        w.querySelector("#retryDl")?.addEventListener("click", () => sectionDeletions(w));
      }
    }

    /* ---------- PUBLISH ---------- */
    function sectionPublish(w) {
      const purposes = role === "staff_coordinator"
        ? [["staff_team", "Staff team photograph"]]
        : [["fest_photo", "Fest photograph"], ["fest_video", "Fest video (MP4 / WebM / MOV)"], ["staff_team", "Staff team photograph"]];

      w.innerHTML = head("Publish", "Institution uploads are trusted and published immediately, with your name recorded against them.") + `
        <section class="panel" style="margin-top:0">
          <h3>Add to a gallery</h3>
          <p>Tag a campus or batch so the item appears in those galleries too.</p>
          <div class="field-row">
            <div class="field">
              <label class="field-label" for="pPurpose">Type</label>
              <select class="select" id="pPurpose">${purposes.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>
            </div>
            <div class="field">
              <label class="field-label" for="pCampus">Campus <span>(optional)</span></label>
              <select class="select" id="pCampus"><option value="">None</option>${CAMPUSES.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label class="field-label" for="pBatch">Batch <span>(optional)</span></label>
              <select class="select" id="pBatch"><option value="">None</option>${ALL_BATCHES.map((b) => `<option>${esc(b)}</option>`).join("")}</select>
            </div>
            <div class="field">
              <label class="field-label" for="pCaption">Caption <span>(optional)</span></label>
              <input class="input" id="pCaption" maxlength="200" placeholder="What is this moment?" />
            </div>
          </div>
          <div class="field">
            <label class="field-label" for="pFile">File</label>
            <input class="input" id="pFile" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" />
            <p class="field-help">Photo or video. Limits are set in “Upload limits”.</p>
          </div>
          <p class="form-error" id="pubError" role="alert"></p>
          <button class="btn btn--soft" id="pubBtn">Publish to the gallery</button>
        </section>`;

      w.querySelector("#pubBtn").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        const err = w.querySelector("#pubError");
        err.textContent = "";
        const file = w.querySelector("#pFile").files?.[0];
        if (!file) { err.textContent = "Choose a file first."; return; }

        const fd = new FormData();
        fd.append("action", "upload_fest_media");
        fd.append("purpose", w.querySelector("#pPurpose").value);
        fd.append("campus", w.querySelector("#pCampus").value);
        fd.append("cohort", w.querySelector("#pBatch").value);
        fd.append("caption", w.querySelector("#pCaption").value.trim());
        fd.append("file", file);

        btn.disabled = true; btn.textContent = "Uploading…";
        try {
          await adminUpload(fd);
          toast("Published to the gallery.", "success", 4000);
          w.querySelector("#pFile").value = "";
          w.querySelector("#pCaption").value = "";
        } catch (e2) { err.textContent = e2.message; }
        finally { btn.disabled = false; btn.textContent = "Publish to the gallery"; }
      });
    }

    /* ---------- STORAGE ---------- */
    async function sectionStorage(w) {
      w.innerHTML = head("Storage", "Per-participant usage against the quota.") + loading("Reading storage usage…");
      try {
        const data = await call("storage_overview");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        const totalGB = Math.round((data.totals?.bytes_used || 0) / 1073741824 * 100) / 100;
        const quotaGB = Math.round((data.quota_bytes || 0) / 1073741824 * 10) / 10;
        w.innerHTML = head("Storage", "Per-participant usage against the quota.") + `
          <section class="panel" style="margin-top:0">
            <h3>Totals</h3>
            <p>${totalGB} GB used across ${data.totals?.file_count || 0} files · per-person quota ${quotaGB} GB</p>
          </section>
          ${items.length ? `<div class="upload-list">${items.map((u) => `
            <div class="upload-row">
              <div class="upload-info">
                <p>${esc(u.participant_name || "Unknown")} · ${esc(u.participant_code || "")}</p>
                <span>${esc(u.campus || "")} · ${esc(u.participant_type || "")} · ${u.file_count} files · ${Math.round(u.bytes_used / 1048576 * 10) / 10} MB (${u.percent}% of quota)</span>
              </div>
              <span class="badge badge--${u.percent > 90 ? "rejected" : u.percent > 70 ? "pending" : "approved"}">${u.percent}%</span>
            </div>`).join("")}</div>` : empty("No uploads yet", "Usage appears once participants add photos or videos.")}`;
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Storage", "") + failure(err.message, "retrySt");
        w.querySelector("#retrySt")?.addEventListener("click", () => sectionStorage(w));
      }
    }

    /* ---------- UPLOAD SETTINGS ---------- */
    async function sectionSettings(w) {
      w.innerHTML = head("Upload limits", "Global caps enforced on the server for every upload.") + loading("Loading settings…");
      try {
        const data = await call("upload_settings");
        if (!alive || !w.isConnected) return;
        const s = data.settings || {};
        const canEdit = role === "super_admin";
        w.innerHTML = head("Upload limits", "Global caps enforced on the server for every upload.") + `
          <section class="panel" style="margin-top:0">
            <h3>Limits</h3>
            ${canEdit ? "" : `<p>Only a Super Admin can change these. You have read access.</p>`}
            <div class="field-row">
              <div class="field"><label class="field-label" for="uPhoto">Max photo (MB)</label>
                <input class="input" id="uPhoto" type="number" min="1" max="200" value="${Math.round((s.max_photo_bytes || 0) / 1048576)}" ${canEdit ? "" : "disabled"} /></div>
              <div class="field"><label class="field-label" for="uVideo">Max video (MB)</label>
                <input class="input" id="uVideo" type="number" min="1" max="200" value="${Math.round((s.max_video_bytes || 0) / 1048576)}" ${canEdit ? "" : "disabled"} /></div>
            </div>
            <div class="field-row">
              <div class="field"><label class="field-label" for="uBatch">Files per batch</label>
                <input class="input" id="uBatch" type="number" min="1" max="5" value="${Math.min(5, Number(s.max_files_per_batch) || 5)}" ${canEdit ? "" : "disabled"} /></div>
              <div class="field"><label class="field-label" for="uSeconds">Max video length (s)</label>
                <input class="input" id="uSeconds" type="number" min="5" max="3600" value="${s.max_video_seconds || 180}" ${canEdit ? "" : "disabled"} /></div>
            </div>
            <div class="field"><label class="field-label" for="uQuota">Per-person quota (MB)</label>
              <input class="input" id="uQuota" type="number" min="1" max="20480" value="${Math.round((s.participant_quota_bytes || 0) / 1048576)}" ${canEdit ? "" : "disabled"} /></div>
            <p class="form-error" id="setError" role="alert"></p>
            ${canEdit ? `<button class="btn btn--soft" id="setBtn">Save limits</button>` : ""}
          </section>`;

        w.querySelector("#setBtn")?.addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          const err = w.querySelector("#setError");
          err.textContent = "";
          btn.disabled = true; btn.textContent = "Saving…";
          try {
            await call("update_upload_settings", {
              max_photo_bytes: Number(w.querySelector("#uPhoto").value) * 1048576,
              max_video_bytes: Number(w.querySelector("#uVideo").value) * 1048576,
              max_files_per_batch: Number(w.querySelector("#uBatch").value),
              max_video_seconds: Number(w.querySelector("#uSeconds").value),
              participant_quota_bytes: Number(w.querySelector("#uQuota").value) * 1048576
            });
            toast("Upload limits saved.", "success", 3000);
          } catch (e2) { err.textContent = e2.message; }
          finally { btn.disabled = false; btn.textContent = "Save limits"; }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Upload limits", "") + failure(err.message, "retrySet");
        w.querySelector("#retrySet")?.addEventListener("click", () => sectionSettings(w));
      }
    }

    /* ---------- TEAM ---------- */
    function sectionTeam(w) {
      w.innerHTML = head("Team", "Grant or revoke back-office roles. Create the person's login first in Supabase → Authentication, then paste their UUID here.") + `
        <section class="panel" style="margin-top:0">
          <h3>Set a role</h3>
          <p>Super Admin can do everything. The last Super Admin cannot be removed.</p>
          <div class="field">
            <label class="field-label" for="tUser">Auth user UUID</label>
            <input class="input" id="tUser" placeholder="00000000-0000-0000-0000-000000000000" />
          </div>
          <div class="field">
            <label class="field-label" for="tRole">Role</label>
            <select class="select" id="tRole">
              ${ALL_ROLES.map((r) => `<option value="${r}">${esc(ROLE_LABELS[r])}</option>`).join("")}
              <option value="">Remove all access</option>
            </select>
          </div>
          <p class="form-error" id="teamError" role="alert"></p>
          <button class="btn btn--soft" id="teamBtn">Apply role</button>
        </section>`;

      w.querySelector("#teamBtn").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        const err = w.querySelector("#teamError");
        err.textContent = "";
        const userId = w.querySelector("#tUser").value.trim();
        const roleValue = w.querySelector("#tRole").value;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
          err.textContent = "Paste the full user UUID from the Authentication table.";
          return;
        }
        btn.disabled = true; btn.textContent = "Applying…";
        try {
          await call("set_admin_role", { user_id: userId, role: roleValue || null });
          toast(roleValue ? "Role granted." : "Access removed.", "success", 3500);
        } catch (e2) { err.textContent = e2.message; }
        finally { btn.disabled = false; btn.textContent = "Apply role"; }
      });
    }

    /* ---------- AUDIT ---------- */
    async function sectionAudit(w) {
      w.innerHTML = head("Audit", "Every administrative mutation, newest first.") + loading("Reading the audit log…");
      try {
        const data = await call("audit_log");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Audit", "Every administrative mutation, newest first.") + `
          <div class="pass-actions" style="margin-bottom:16px">
            <button class="btn btn--sm" id="purge">Clear expired rate limits</button>
          </div>
          ${items.length ? `<div class="audit-list">${items.map((a) => `
            <div class="audit-row">
              <span class="dot dot--approved"></span>
              <span><strong>${esc(a.action)}</strong>${a.target_id ? ` · ${esc(String(a.target_id).slice(0, 8))}` : ""}</span>
              <span class="audit-time">${esc(fmtDate(a.created_at))}</span>
            </div>`).join("")}</div>` : empty("Nothing logged yet", "Administrative actions will appear here.")}`;

        w.querySelector("#purge").addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true; btn.textContent = "Clearing…";
          try {
            await call("purge_rate_limits");
            toast("Expired rate-limit rows cleared.", "success", 3000);
          } catch (err) { toast(err.message, "error", 5000); }
          finally { btn.disabled = false; btn.textContent = "Clear expired rate limits"; }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Audit", "") + failure(err.message, "retryAu");
        w.querySelector("#retryAu")?.addEventListener("click", () => sectionAudit(w));
      }
    }

    /* ---------- BOOT ---------- */
    async function boot() {
      try {
        const { data } = await sb.auth.getSession();
        const session = data?.session;
        if (!session) { signInScreen(); return; }
        userEmail = session.user?.email || "";
        const res = await call("overview");
        role = res.your_role;
        shell();
      } catch (err) {
        await sb.auth.signOut().catch(() => {});
        role = null;
        signInScreen(err.message || "This account has no back-office access.");
      }
    }

    boot();
    return () => { alive = false; };
  };
}
