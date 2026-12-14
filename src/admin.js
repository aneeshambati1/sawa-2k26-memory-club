/* ==========================================================================
   SAWA 2K26 — THE MEMORY CLUB
   Back office. Role-gated. No public signup.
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
  { key: "overview", label: "Overview", roles: ALL_ROLES },
  { key: "registrations", label: "Registrations", roles: ["super_admin", "registration_admin"] },
  { key: "photos", label: "Photo desk", roles: ["super_admin", "photo_moderator", "gallery_manager", "staff_coordinator"] },
  { key: "reports", label: "Reports", roles: ["super_admin", "photo_moderator", "gallery_manager"] },
  { key: "groups", label: "Group photos", roles: ["super_admin", "photo_moderator", "gallery_manager"] },
  { key: "notes", label: "Staff notes", roles: ["super_admin", "staff_coordinator", "gallery_manager"] },
  { key: "deletions", label: "Deletions", roles: ["super_admin", "registration_admin"] },
  { key: "storage", label: "Storage & limits", roles: ["super_admin", "registration_admin", "gallery_manager"] },
  { key: "publish", label: "Publish", roles: ["super_admin", "gallery_manager", "staff_coordinator"] },
  { key: "team", label: "Team", roles: ["super_admin"] },
  { key: "audit", label: "Audit", roles: ["super_admin"] }
];

export function createAdminPage(deps) {
  const {
    sb, configured, invoke, toast, esc, initReveals, reduced,
    CAMPUSES, ALL_BATCHES, fmtDate, SUPABASE_URL, SUPABASE_ANON_KEY
  } = deps;

  async function accessToken() {
    const { data } = await sb.auth.getSession();
    return data?.session?.access_token || "";
  }

  async function call(action, extra = {}) {
    return invoke("admin", { action, ...extra }, 40000);
  }

  return function renderAdmin(root) {
    let alive = true;
    let role = null;
    let userEmail = "";
    let active = "overview";

    if (!configured) {
      root.innerHTML = `<div class="page"><div class="empty-state">
        <h2>Back office unavailable</h2>
        <p>The Supabase connection is not configured. Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in Vercel for the Preview/Production environment, or in the root <code>.env</code> file for local development.</p>
        <a class="btn btn--primary" href="#/">Back to the club</a>
      </div></div>`;
      return;
    }

    root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Checking your access…</p></div></div>`;

    function signInScreen(message) {
      root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <p class="eyebrow reveal">THE BACK OFFICE</p>
          <h1 class="page-title tracking-in">Where the club is kept safe.</h1>
          <p class="page-sub reveal">Sign in with the account the institution created for you. There is no public administrator signup.</p>
        </div>
        <form class="panel gate reveal" id="signIn">
          ${message ? `<p class="form-error" role="alert">${esc(message)}</p>` : ""}
          <div class="field">
            <label class="field-label" for="a-email">Email</label>
            <input class="input" id="a-email" type="email" autocomplete="username" placeholder="you@institution" />
          </div>
          <div class="field">
            <label class="field-label" for="a-pass">Password</label>
            <input class="input" id="a-pass" type="password" autocomplete="current-password" placeholder="Your password" />
          </div>
          <p class="form-error" id="signError" role="alert"></p>
          <button class="btn-submit" type="submit" id="signBtn"><span id="signLabel">Sign in</span></button>
          <p class="submit-note">Access is granted per role. Every action you take is written to the audit log.</p>
        </form>
      </div>`;

      const form = root.querySelector("#signIn");
      const btn = root.querySelector("#signBtn");
      const label = root.querySelector("#signLabel");
      const err = root.querySelector("#signError");

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        err.textContent = "";
        const email = root.querySelector("#a-email").value.trim();
        const password = root.querySelector("#a-pass").value;
        if (!email || !password) { err.textContent = "Enter your email and password."; return; }
        btn.disabled = true;
        label.textContent = "Signing in…";
        try {
          const { error } = await sb.auth.signInWithPassword({ email, password });
          if (error) throw new Error(error.message);
          await boot();
        } catch (e2) {
          err.textContent = e2.message || "Sign-in failed.";
          btn.disabled = false;
          label.textContent = "Sign in";
        }
      });
      initReveals(root);
    }

    function shell() {
      const allowed = SECTIONS.filter((s) => role === "super_admin" || s.roles.includes(role));
      if (!allowed.some((s) => s.key === active)) active = allowed[0]?.key || "overview";

      root.innerHTML = `
      <div class="page">
        <div class="admin-shell">
          <aside class="admin-rail">
            <span class="admin-rail-brand">SAWA <em>2K26</em></span>
            <span class="admin-rail-sub">BACK OFFICE</span>
            <span class="role-badge">${esc(ROLE_LABELS[role] || role)}</span>
            <nav class="admin-nav" aria-label="Back office sections">
              ${allowed.map((s) => `<button class="admin-nav-btn${s.key === active ? " is-active" : ""}" data-sec="${s.key}">${esc(s.label)}</button>`).join("")}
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

    function openSection() {
      const w = work();
      if (!w) return;
      if (active === "overview") return sectionOverview(w);
      if (active === "registrations") return sectionRegistrations(w);
      if (active === "photos") return sectionPhotos(w);
      if (active === "reports") return sectionReports(w);
      if (active === "groups") return sectionGroups(w);
      if (active === "notes") return sectionNotes(w);
      if (active === "deletions") return sectionDeletions(w);
      if (active === "storage") return sectionStorage(w);
      if (active === "publish") return sectionPublish(w);
      if (active === "team") return sectionTeam(w);
      if (active === "audit") return sectionAudit(w);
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
        const tiles = [
          ["Students", o.students], ["Staff", o.staff],
          ["Photos awaiting review", o.media_pending],
          ["Group photos awaiting review", o.group_media_pending],
          ["Staff notes awaiting review", o.staff_messages_pending],
          ["Deletion requests open", o.deletion_requests_pending],
          ["Records marked for deletion", o.deletion_requested_participants]
        ];
        w.innerHTML = head("Overview", "Live counts across every campus.") + `
          <div class="stat-grid">
            ${tiles.map(([label, value]) => `
              <article class="stat">
                <strong>${Number(value || 0)}</strong>
                <span>${esc(label)}</span>
              </article>`).join("")}
          </div>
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
        w.innerHTML = head("Overview", "Live counts across every campus.") + failure(err.message, "retryOv");
        w.querySelector("#retryOv")?.addEventListener("click", () => sectionOverview(w));
      }
    }

    /* ---------- REGISTRATIONS ---------- */
    function sectionRegistrations(w) {
      let filters = { type: "", campus: "", status: "active", search: "" };
      let offset = 0;

      w.innerHTML = head("Registrations", "Students and staff are kept separate. Private credentials are never shown in this registration list.") + `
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
        <section class="panel" id="passRecoveryPanel">
          <h3>Reissue a lost participant pass</h3>
          <p>Use this only after verifying the participant in person or through the institution's official records. Reissuing immediately invalidates the previous secret token.</p>
          <div class="field">
            <label class="field-label" for="recoveryCode">Participant ID</label>
            <input class="input" id="recoveryCode" maxlength="20" placeholder="SAWA-260001" autocapitalize="characters" />
          </div>
          <div class="field">
            <label class="field-label" for="recoveryNote">How was the participant's identity verified?</label>
            <textarea class="input" id="recoveryNote" maxlength="300" rows="2" placeholder="Example: Institution ID checked in person; details match the registration record."></textarea>
            <p class="field-help">Record the verification method only. Do not enter ID numbers, phone numbers, addresses or copies of documents.</p>
          </div>
          <p class="form-error" id="recoveryError" role="alert"></p>
          <button class="btn btn--soft" type="button" id="recoveryBtn">Verify and issue a new pass</button>
          <div id="recoveryOut" aria-live="polite"></div>
        </section>
        <section class="panel">
          <h3>Consent history</h3>
          <p>Every grant and withdrawal for one participant, newest first.</p>
          <div class="admin-filters">
            <input class="input" id="histCode" placeholder="SAWA-260001 or SAWA-7K29P" autocapitalize="characters" />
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
          if (!items.length && offset === 0) {
            rows.innerHTML = empty("Nothing matches", "Adjust the filters above.");
            return;
          }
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
        btn.disabled = true;
        btn.textContent = "Preparing…";
        try {
          const token = await accessToken();
          const res = await fetch(`${SUPABASE_URL}/functions/v1/admin`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action: "export_registrations", ...filters })
          });
          if (!res.ok) {
            let msg = "Export failed.";
            try { msg = (await res.json()).error || msg; } catch { /* non-JSON */ }
            throw new Error(msg);
          }
          const csv = await res.text();
          const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = `sawa-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          toast("Export downloaded. This action was logged.", "success", 4000);
        } catch (err) {
          toast(err.message, "error", 6000);
        } finally {
          btn.disabled = false;
          btn.textContent = "Export CSV";
        }
      });

      w.querySelector("#histBtn").addEventListener("click", async () => {
        const out = w.querySelector("#histOut");
        const code = w.querySelector("#histCode").value.trim().toUpperCase();
        if (!/^SAWA-(?:[A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/.test(code)) { out.innerHTML = `<p class="error-text">IDs look like SAWA-260001 or SAWA-7K29P.</p>`; return; }
        out.innerHTML = loading("Reading consent history…");
        try {
          const data = await call("consent_history", { participant_code: code });
          if (!alive || !out.isConnected) return;
          const events = data.events || [];
          out.innerHTML = `
            <p style="font-size:13px;margin:0 0 12px"><strong>${esc(data.participant.full_name)}</strong> · ${esc(code)}</p>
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

      const recoveryBtn = w.querySelector("#recoveryBtn");
      const recoveryError = w.querySelector("#recoveryError");
      const recoveryOut = w.querySelector("#recoveryOut");

      recoveryBtn.addEventListener("click", async () => {
        recoveryError.textContent = "";
        recoveryOut.replaceChildren();
        const participantCode = w.querySelector("#recoveryCode").value.trim().toUpperCase();
        const verificationNote = w.querySelector("#recoveryNote").value.trim();

        if (!/^SAWA-(?:[A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/.test(participantCode)) {
          recoveryError.textContent = "Enter a valid ID such as SAWA-260001.";
          return;
        }
        if (verificationNote.length < 12) {
          recoveryError.textContent = "Please record how the participant's identity was verified.";
          return;
        }
        if (!window.confirm("Issue a new pass for " + participantCode + "? The old secret token will stop working immediately.")) return;

        recoveryBtn.disabled = true;
        recoveryBtn.textContent = "Verifying and issuing…";
        try {
          const result = await call("reissue_access", {
            participant_code: participantCode,
            verification_note: verificationNote
          });
          if (!result?.success || !result.secret_token || !result.participant_code) {
            throw new Error("The server did not return a complete replacement pass.");
          }

          const card = document.createElement("section");
          card.className = "panel";
          card.style.marginTop = "16px";

          const heading = document.createElement("h3");
          heading.textContent = "New pass issued for " + result.participant_name;
          card.appendChild(heading);

          const warning = document.createElement("p");
          warning.className = "field-help";
          warning.textContent = "This is the only time the new secret token will be shown. Give this pass directly to the verified participant through a secure, private handover.";
          card.appendChild(warning);

          const codeLabel = document.createElement("label");
          codeLabel.className = "field-label";
          codeLabel.textContent = "Participant ID";
          const codeField = document.createElement("input");
          codeField.className = "input";
          codeField.readOnly = true;
          codeField.value = result.participant_code;
          codeLabel.appendChild(codeField);
          card.appendChild(codeLabel);

          const tokenLabel = document.createElement("label");
          tokenLabel.className = "field-label";
          tokenLabel.style.marginTop = "12px";
          tokenLabel.textContent = "NEW SECRET TOKEN · PRIVATE";
          const tokenField = document.createElement("input");
          tokenField.className = "input";
          tokenField.readOnly = true;
          tokenField.autocomplete = "off";
          tokenField.value = result.secret_token;
          tokenField.setAttribute("aria-label", "New private secret token");
          tokenLabel.appendChild(tokenField);
          card.appendChild(tokenLabel);

          const profileText = [
            "SAWA 2K26 — THE MEMORY CLUB",
            "Replacement memory pass",
            "Participant: " + result.participant_name,
            "Participant ID: " + result.participant_code,
            "Secret token: " + result.secret_token,
            "",
            "Keep this token private. It unlocks the participant's memories and permissions.",
            "The previous secret token has been invalidated."
          ].join("\n");

          const actions = document.createElement("div");
          actions.className = "pass-actions";
          actions.style.marginTop = "14px";

          const copyToken = document.createElement("button");
          copyToken.type = "button";
          copyToken.className = "btn btn--soft btn--sm";
          copyToken.textContent = "Copy secret token";
          copyToken.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(result.secret_token);
              toast("New secret token copied.", "success", 2500);
            } catch {
              tokenField.focus();
              tokenField.select();
              toast("Select and copy the highlighted token manually.", "info", 3500);
            }
          });
          actions.appendChild(copyToken);

          const copyPass = document.createElement("button");
          copyPass.type = "button";
          copyPass.className = "btn btn--soft btn--sm";
          copyPass.textContent = "Copy complete pass";
          copyPass.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(profileText);
              toast("Replacement pass copied.", "success", 2500);
            } catch {
              tokenField.focus();
              tokenField.select();
              toast("Clipboard unavailable. Copy the token field manually.", "info", 3500);
            }
          });
          actions.appendChild(copyPass);

          const download = document.createElement("button");
          download.type = "button";
          download.className = "btn btn--soft btn--sm";
          download.textContent = "Download pass";
          download.addEventListener("click", () => {
            const url = URL.createObjectURL(new Blob([profileText], { type: "text/plain;charset=utf-8" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = "sawa-" + result.participant_code.toLowerCase() + "-replacement-pass.txt";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1500);
            toast("Replacement pass downloaded. Keep it private.", "success", 3500);
          });
          actions.appendChild(download);

          const clear = document.createElement("button");
          clear.type = "button";
          clear.className = "btn btn--sm";
          clear.textContent = "Clear secret from screen";
          clear.addEventListener("click", () => {
            tokenField.value = "";
            recoveryOut.replaceChildren();
            toast("The replacement token was cleared from this screen.", "info", 2500);
          });
          actions.appendChild(clear);

          card.appendChild(actions);
          recoveryOut.replaceChildren(card);
          w.querySelector("#recoveryCode").value = result.participant_code;
          w.querySelector("#recoveryNote").value = "";
          toast("A replacement pass was issued and audited.", "success", 4000);
        } catch (err) {
          recoveryError.textContent = err.message || "Couldn't issue the replacement pass.";
        } finally {
          recoveryBtn.disabled = false;
          recoveryBtn.textContent = "Verify and issue a new pass";
        }
      });

      load(true);
    }

    /* ---------- PHOTO DESK ---------- */
    async function sectionPhotos(w) {
      w.innerHTML = head("Photo desk", "Nothing reaches a public gallery until it is approved here.") + loading("Loading the review queue…");
      try {
        const data = await call("pending_media");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Photo desk", "Nothing reaches a public gallery until it is approved here.") +
          (items.length ? `<div class="queue">${items.map((m) => `
            <article class="review-card" data-id="${esc(m.media_id)}">
              <div class="review-photo">${m.preview_url ? `<img src="${esc(m.preview_url)}" alt="Submission awaiting review" loading="lazy" />` : ""}</div>
              <div class="review-side">
                <strong>${esc(m.participant_name || "Institution upload")}</strong>
                <span>${esc(m.participant_code || "")} ${esc(m.participant_type || "")}</span>
                <span class="badge badge--pending">${esc(m.purpose)}</span>
                ${m.caption ? `<p class="review-caption">${esc(m.caption)}</p>` : ""}
                <span class="review-date">${esc(fmtDate(m.created_at))}</span>
                <input class="input review-reason" placeholder="Reason (only if rejecting)" maxlength="300" />
                <div class="pass-actions">
                  <button class="btn btn--soft btn--sm" data-decision="approve">Approve</button>
                  <button class="btn btn--danger btn--sm" data-decision="reject">Reject</button>
                </div>
              </div>
            </article>`).join("")}</div>` : empty("Queue is clear", "Every submitted photograph has been reviewed."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-decision]");
          if (!btn) return;
          const card = btn.closest("[data-id]");
          const reason = card.querySelector(".review-reason").value.trim();
          btn.disabled = true;
          btn.textContent = "Saving…";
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

    /* ---------- GROUPS ---------- */
    async function sectionGroups(w) {
      w.innerHTML = head("Group photos", "Approval counts show who has agreed to appear. Moderation removes unsafe content for everyone.") + loading("Loading group photographs…");
      try {
        const data = await call("group_overview");
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Group photos", "Approval counts show who has agreed to appear. Moderation removes unsafe content for everyone.") +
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
              <div class="pass-actions">
                <input class="input review-reason" placeholder="Reason (only if rejecting)" maxlength="300" />
                <button class="btn btn--soft btn--sm" data-decision="approve">Approve</button>
                <button class="btn btn--danger btn--sm" data-decision="reject">Reject</button>
              </div>
            </article>`).join("")}</div>` : empty("No group photographs", "Group uploads will appear here."));

        w.querySelector(".queue")?.addEventListener("click", async (e) => {
          const btn = e.target.closest("[data-decision]");
          if (!btn) return;
          const row = btn.closest("[data-id]");
          const reason = row.querySelector(".review-reason").value.trim();
          btn.disabled = true;
          btn.textContent = "Saving…";
          try {
            await call("moderate_media", { media_id: row.dataset.id, decision: btn.dataset.decision, reason: reason || null });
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
          btn.disabled = true;
          btn.textContent = "Saving…";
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
      w.innerHTML = head("Deletion requests", "Requesters are already hidden publicly. Completing a request erases their record and files permanently.") + loading("Loading requests…");
      try {
        const data = await call("deletion_requests", { status: "pending" });
        if (!alive || !w.isConnected) return;
        const items = data.items || [];
        w.innerHTML = head("Deletion requests", "Requesters are already hidden publicly. Completing a request erases their record and files permanently.") +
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
          const row = btn.closest("[data-id]");
          if (btn.dataset.act === "complete" && btn.dataset.confirm !== "yes") {
            btn.dataset.confirm = "yes";
            btn.textContent = "Tap again to erase permanently";
            setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ""; btn.textContent = "Erase permanently"; } }, 4000);
            return;
          }
          btn.disabled = true;
          btn.textContent = "Working…";
          try {
            await call("process_deletion", { request_id: row.dataset.id, decision: btn.dataset.act });
            toast(btn.dataset.act === "complete" ? "Record erased. Logged in the audit trail." : "Request cancelled.", "success", 4000);
            sectionDeletions(w);
          } catch (err) {
            btn.disabled = false;
            btn.dataset.confirm = "";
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
    async function sectionPublish(w) {
      w.innerHTML = head("Publish", "Institution uploads are trusted and published immediately, with your name recorded against them.") + loading("Checking current upload limits…");
      try {
        const settingsData = await call("upload_settings");
        if (!alive || !w.isConnected) return;
        const settings = settingsData.settings || {};
        const photoTypes = settings.allowed_photo_types || ["image/jpeg", "image/png", "image/webp"];
        const videoTypes = settings.allowed_video_types || ["video/mp4", "video/webm", "video/quicktime"];
        const purposes = role === "staff_coordinator"
          ? [["staff_team", "Staff team photograph"]]
          : [["fest_photo", "Fest photograph"], ...(videoTypes.length ? [["fest_video", "Fest video"]] : []), ["staff_team", "Staff team photograph"]];

        const formatBytes = (value) => {
          const bytes = Math.max(0, Number(value) || 0);
          if (bytes < 1024) return bytes + " B";
          const units = ["KB", "MB", "GB"];
          let amount = bytes / 1024;
          let unit = 0;
          while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
          return amount.toFixed(amount >= 10 ? 1 : 2) + " " + units[unit];
        };
        const formatNames = (types) => types.map((type) => ({
          "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP",
          "video/mp4": "MP4", "video/webm": "WebM", "video/quicktime": "MOV"
        }[type] || type)).join(", ");

        w.innerHTML = head("Publish", "Institution uploads are trusted and published immediately, with your name recorded against them.") + `
          <section class="panel" style="margin-top:0">
            <h3>Add to a gallery</h3>
            <p>Tag a campus or batch so the item appears in those galleries too. The current upload limits are loaded from the same settings used by participant uploads.</p>
            <div class="field-row">
              <div class="field">
                <label class="field-label" for="pPurpose">Type</label>
                <select class="select" id="pPurpose">${purposes.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join("")}</select>
              </div>
              <div class="field">
                <label class="field-label" for="pCampus">Campus <span>(optional)</span></label>
                <select class="select" id="pCampus"><option value="">None</option>${CAMPUSES.map((campus) => `<option>${esc(campus)}</option>`).join("")}</select>
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label class="field-label" for="pBatch">Batch <span>(optional)</span></label>
                <select class="select" id="pBatch"><option value="">None</option>${ALL_BATCHES.map((batch) => `<option>${esc(batch)}</option>`).join("")}</select>
              </div>
              <div class="field">
                <label class="field-label" for="pCaption">Caption <span>(optional)</span></label>
                <input class="input" id="pCaption" maxlength="200" placeholder="What is this moment?" />
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="pFile">File</label>
              <input class="input" id="pFile" type="file" />
              <p class="field-help" id="pFileHelp"></p>
            </div>
            <p class="form-error" id="pubError" role="alert"></p>
            <button class="btn btn--soft" id="pubBtn">Publish to the gallery</button>
          </section>`;

        const purposeSelect = w.querySelector("#pPurpose");
        const fileInput = w.querySelector("#pFile");
        const fileHelp = w.querySelector("#pFileHelp");
        const syncFilePolicy = () => {
          const isVideo = purposeSelect.value === "fest_video";
          const types = isVideo ? videoTypes : photoTypes;
          fileInput.accept = types.join(",");
          const max = isVideo ? settings.max_video_bytes : settings.max_photo_bytes;
          fileHelp.textContent = `${isVideo ? "Videos" : "Photographs"}: up to ${formatBytes(max)} · ${formatNames(types)}.`;
        };
        purposeSelect.addEventListener("change", () => {
          fileInput.value = "";
          syncFilePolicy();
        });
        syncFilePolicy();

        w.querySelector("#pubBtn").addEventListener("click", async (event) => {
          const btn = event.currentTarget;
          const err = w.querySelector("#pubError");
          err.textContent = "";
          const file = fileInput.files?.[0];
          if (!file) { err.textContent = "Choose a file first."; return; }
          const isVideo = purposeSelect.value === "fest_video";
          const allowedTypes = isVideo ? videoTypes : photoTypes;
          if (!allowedTypes.includes(file.type)) {
            err.textContent = `This file format isn't allowed for ${isVideo ? "videos" : "photographs"}.`;
            return;
          }
          const maxBytes = Number(isVideo ? settings.max_video_bytes : settings.max_photo_bytes);
          if (!file.size || file.size > maxBytes) {
            err.textContent = file.size
              ? `This file is larger than the current limit of ${formatBytes(maxBytes)}.`
              : "That file is empty.";
            return;
          }

          const fd = new FormData();
          fd.append("action", "upload_fest_media");
          fd.append("purpose", purposeSelect.value);
          fd.append("campus", w.querySelector("#pCampus").value);
          fd.append("cohort", w.querySelector("#pBatch").value);
          fd.append("caption", w.querySelector("#pCaption").value.trim());
          fd.append("file", file);

          btn.disabled = true;
          btn.textContent = "Uploading…";
          try {
            const token = await accessToken();
            const res = await fetch(`${SUPABASE_URL}/functions/v1/admin`, {
              method: "POST",
              headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
              body: fd
            });
            let data = {};
            try { data = await res.json(); } catch { /* non-JSON */ }
            if (!res.ok || data.success !== true) throw new Error(data.error || "Upload failed.");
            toast("Published to the gallery.", "success", 4000);
            fileInput.value = "";
            w.querySelector("#pCaption").value = "";
          } catch (uploadError) {
            err.textContent = uploadError.message;
          } finally {
            btn.disabled = false;
            btn.textContent = "Publish to the gallery";
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Publish", "") + failure(err.message, "retryPublish");
        w.querySelector("#retryPublish")?.addEventListener("click", () => sectionPublish(w));
      }
    }

    /* ---------- REPORTS ---------- */
    async function sectionReports(w) {
      w.innerHTML = head("Reports", "Review reports submitted against gallery media. Removing an item hides it from every gallery.") + `
        <div class="admin-filters">
          <select class="select" id="reportStatus">
            <option value="open">Open reports</option>
            <option value="reviewing">Under review</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
          <button class="btn btn--soft btn--sm" id="refreshReports">Refresh</button>
        </div>
        <div id="reportRows"></div>`;

      const out = w.querySelector("#reportRows");
      const statusSelect = w.querySelector("#reportStatus");

      async function load() {
        out.innerHTML = loading("Loading reports…");
        try {
          const data = await call("reports", { status: statusSelect.value });
          if (!alive || !out.isConnected) return;
          const items = data.items || [];
          if (!items.length) {
            out.innerHTML = empty("No reports in this queue", "Reported gallery items will appear here.");
            return;
          }
          out.innerHTML = `<div class="queue">${items.map((item) => `
            <article class="review-card" data-report-id="${esc(item.report_id)}">
              <div class="review-photo">
                ${item.preview_url
                  ? (item.media_type === "video"
                    ? `<video controls preload="metadata" src="${esc(item.preview_url)}"></video>`
                    : `<img src="${esc(item.preview_url)}" alt="Reported gallery submission" loading="lazy" />`)
                  : `<span class="field-help">${item.already_removed ? "Media already removed" : "Preview unavailable"}</span>`}
              </div>
              <div class="review-side">
                <strong>${esc(item.participant_name || "Institution upload")}</strong>
                <span>${esc(item.participant_code || "No participant ID")} · ${esc(item.purpose || "media")}</span>
                <span class="badge badge--pending">Reason: ${esc(String(item.reason || "").replace(/_/g, " "))}</span>
                ${item.caption ? `<p class="review-caption">${esc(item.caption)}</p>` : ""}
                ${item.details ? `<p class="review-caption">${esc(item.details)}</p>` : ""}
                <span class="review-date">Reported ${esc(fmtDate(item.created_at))}</span>
                <input class="input report-resolution" placeholder="Resolution note (optional)" maxlength="300" />
                <div class="pass-actions">
                  ${item.status === "open" ? '<button class="btn btn--soft btn--sm" data-report-decision="review">Mark reviewing</button>' : ""}
                  ${item.status === "reviewing" ? '<span class="badge badge--pending">UNDER REVIEW</span>' : ""}
                  <button class="btn btn--danger btn--sm" data-report-decision="remove" ${item.already_removed || !["open", "reviewing"].includes(item.status) ? "disabled" : ""}>Remove media</button>
                  <button class="btn btn--soft btn--sm" data-report-decision="dismiss" ${!["open", "reviewing"].includes(item.status) ? "disabled" : ""}>Dismiss report</button>
                </div>
              </div>
            </article>`).join("")}</div>`;
        } catch (err) {
          if (!alive || !out.isConnected) return;
          out.innerHTML = failure(err.message, "retryReports");
          out.querySelector("#retryReports")?.addEventListener("click", load);
        }
      }

      statusSelect.addEventListener("change", load);
      w.querySelector("#refreshReports").addEventListener("click", load);
      out.addEventListener("click", async (event) => {
        const btn = event.target.closest("[data-report-decision]");
        if (!btn) return;
        if (btn.dataset.reportDecision === "remove" && btn.dataset.confirm !== "yes") {
          btn.dataset.confirm = "yes";
          btn.textContent = "Tap again to remove";
          setTimeout(() => {
            if (btn.isConnected) {
              btn.dataset.confirm = "";
              btn.textContent = "Remove media";
            }
          }, 4000);
          return;
        }
        const card = btn.closest("[data-report-id]");
        const resolution = card.querySelector(".report-resolution").value.trim();
        btn.disabled = true;
        btn.textContent = "Saving…";
        try {
          await call("resolve_report", {
            report_id: card.dataset.reportId,
            decision: btn.dataset.reportDecision === "review" ? "review" : btn.dataset.reportDecision,
            resolution: resolution || null
          });
          toast(
            btn.dataset.reportDecision === "remove" ? "Media removed and reports resolved."
              : btn.dataset.reportDecision === "review" ? "Report moved to the review queue."
              : "Report dismissed.",
            "success",
            3500
          );
          await load();
        } catch (err) {
          btn.disabled = false;
          btn.dataset.confirm = "";
          btn.textContent = btn.dataset.reportDecision === "remove" ? "Remove media" : btn.dataset.reportDecision === "review" ? "Mark reviewing" : "Dismiss report";
          toast(err.message, "error", 5000);
        }
      });
      await load();
    }

    /* ---------- STORAGE & UPLOAD LIMITS ---------- */
    async function sectionStorage(w) {
      w.innerHTML = head("Storage & limits", "See participant upload usage and the limits applied to new uploads.") + loading("Reading storage usage…");
      try {
        const [usageData, settingsData] = await Promise.all([
          call("storage_overview"),
          call("upload_settings")
        ]);
        if (!alive || !w.isConnected) return;
        const totals = usageData.totals || {};
        const settings = settingsData.settings || {};
        const items = usageData.items || [];
        const fmtBytes = (value) => {
          const bytes = Math.max(0, Number(value) || 0);
          if (bytes < 1024) return bytes + " B";
          const units = ["KB", "MB", "GB", "TB"];
          let amount = bytes / 1024;
          let unit = 0;
          while (amount >= 1024 && unit < units.length - 1) {
            amount /= 1024;
            unit++;
          }
          return amount.toFixed(amount >= 10 ? 1 : 2) + " " + units[unit];
        };
        const allowedTypes = (name, available, current) =>
          available.map(([value, label]) => `<label class="consent-item"><input type="checkbox" name="${name}" value="${value}" ${current.includes(value) ? "checked" : ""} ${editable ? "" : "disabled"} /><span class="consent-copy">${label}</span></label>`).join("");
        const photoTypes = [["image/jpeg", "JPG"], ["image/png", "PNG"], ["image/webp", "WebP"]];
        const videoTypes = [["video/mp4", "MP4"], ["video/webm", "WebM"], ["video/quicktime", "MOV"]];
        const editable = role === "super_admin";
        w.innerHTML = head("Storage & limits", "Participant usage is shown for the 100 highest-usage accounts returned by this view.") + `
          <div class="stat-grid">
            <article class="stat"><strong>${fmtBytes(totals.bytes_used)}</strong><span>Combined storage · displayed accounts</span></article>
            <article class="stat"><strong>${Number(totals.file_count || 0)}</strong><span>Files · displayed accounts</span></article>
            <article class="stat"><strong>${fmtBytes(usageData.quota_bytes)}</strong><span>Quota per participant</span></article>
          </div>
          <section class="panel" style="margin-top:18px">
            <h3>Upload limits</h3>
            <p>${editable ? "Only the Super Admin can change these settings." : "These settings are read-only for your role."}</p>
            <div class="field-row">
              <div class="field"><label class="field-label" for="storagePhotoMb">Maximum photo size (MB)</label><input class="input" id="storagePhotoMb" type="number" min="1" max="200" step="1" value="${Math.round(Number(settings.max_photo_bytes || 52428800) / 1048576)}" ${editable ? "" : "disabled"} /></div>
              <div class="field"><label class="field-label" for="storageVideoMb">Maximum video size (MB)</label><input class="input" id="storageVideoMb" type="number" min="1" max="200" step="1" value="${Math.round(Number(settings.max_video_bytes || 209715200) / 1048576)}" ${editable ? "" : "disabled"} /></div>
            </div>
            <div class="field-row">
              <div class="field"><label class="field-label" for="storageBatch">Files per batch</label><input class="input" id="storageBatch" type="number" min="1" max="10" step="1" value="${Number(settings.max_files_per_batch || 5)}" ${editable ? "" : "disabled"} /></div>
            </div>
            <div class="field"><label class="field-label" for="storageQuota">Storage quota per participant (GB)</label><input class="input" id="storageQuota" type="number" min="1" max="20" step="0.5" value="${(Number(settings.participant_quota_bytes || 1073741824) / 1073741824).toFixed(1)}" ${editable ? "" : "disabled"} /></div>
            <div class="field-row">
              <div class="field"><span class="field-label">Allowed photo formats</span>${allowedTypes("photoTypes", photoTypes, settings.allowed_photo_types || [])}</div>
              <div class="field"><span class="field-label">Allowed video formats</span>${allowedTypes("videoTypes", videoTypes, settings.allowed_video_types || [])}</div>
            </div>
            ${editable ? `<p class="form-error" id="storageError" role="alert"></p><button class="btn btn--soft" id="saveStorage">Save upload limits</button>` : ""}
          </section>
          <section class="panel">
            <h3>Participant usage</h3>
            <p>Showing up to 100 accounts, highest usage first. Empty accounts are not listed.</p>
            ${items.length ? `<div class="queue">${items.map((item) => `
              <article class="admin-row">
                <div class="admin-row-main"><strong>${esc(item.participant_name || "Participant")}</strong><span class="admin-code">${esc(item.participant_code || "")} · ${esc(item.campus || "")}</span></div>
                <div class="admin-row-meta"><span>${esc(item.participant_type || "")}</span><span>${fmtBytes(item.bytes_used)} / ${fmtBytes(item.quota_bytes)}</span><span>${Number(item.file_count || 0)} files</span><span>${Number(item.percent || 0)}% used</span></div>
              </article>`).join("")}</div>` : empty("No participant uploads yet", "Storage usage appears after a participant uploads a photo or gallery file.")}
          </section>`;

        if (editable) {
          w.querySelector("#saveStorage").addEventListener("click", async (event) => {
            const btn = event.currentTarget;
            const errorEl = w.querySelector("#storageError");
            errorEl.textContent = "";
            const number = (id) => Number(w.querySelector("#" + id).value);
            const photoMb = number("storagePhotoMb");
            const videoMb = number("storageVideoMb");
            const quotaGb = number("storageQuota");
            const maxFiles = number("storageBatch");
            const chosenPhotos = Array.from(w.querySelectorAll('input[name="photoTypes"]:checked')).map((input) => input.value);
            const chosenVideos = Array.from(w.querySelectorAll('input[name="videoTypes"]:checked')).map((input) => input.value);
            if (![photoMb, videoMb, quotaGb, maxFiles].every(Number.isFinite) ||
                photoMb < 1 || photoMb > 200 || videoMb < 1 || videoMb > 200 ||
                quotaGb < 1 || quotaGb > 20 || maxFiles < 1 || maxFiles > 10) {
              errorEl.textContent = "Check the size, quota and file-count values.";
              return;
            }
            if (!chosenPhotos.length || !chosenVideos.length) {
              errorEl.textContent = "Keep at least one photo format and one video format enabled.";
              return;
            }
            btn.disabled = true;
            btn.textContent = "Saving…";
            try {
              await call("update_upload_settings", {
                max_photo_bytes: Math.round(photoMb * 1048576),
                max_video_bytes: Math.round(videoMb * 1048576),
                max_files_per_batch: Math.round(maxFiles),
                participant_quota_bytes: Math.round(quotaGb * 1073741824),
                allowed_photo_types: chosenPhotos,
                allowed_video_types: chosenVideos
              });
              toast("Upload limits saved.", "success", 3000);
              await sectionStorage(w);
            } catch (err) {
              errorEl.textContent = err.message;
              btn.disabled = false;
              btn.textContent = "Save upload limits";
            }
          });
        }
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Storage & limits", "") + failure(err.message, "retryStorage");
        w.querySelector("#retryStorage")?.addEventListener("click", () => sectionStorage(w));
      }
    }

    /* ---------- TEAM ---------- */
    function sectionTeam(w) {
      w.innerHTML = head("Team", "Grant or revoke back-office roles. Create the person's login first in Supabase → Authentication → Users, then paste their UUID here.") + `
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
        btn.disabled = true;
        btn.textContent = "Applying…";
        try {
          await call("set_admin_role", { user_id: userId, role: roleValue || null });
          toast(roleValue ? "Role granted." : "Access removed.", "success", 3500);
        } catch (e2) {
          err.textContent = e2.message;
        } finally {
          btn.disabled = false;
          btn.textContent = "Apply role";
        }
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
          btn.disabled = true;
          btn.textContent = "Clearing…";
          try {
            await call("purge_rate_limits");
            toast("Expired rate-limit rows cleared.", "success", 3000);
          } catch (err) {
            toast(err.message, "error", 5000);
          } finally {
            btn.disabled = false;
            btn.textContent = "Clear expired rate limits";
          }
        });
      } catch (err) {
        if (!alive || !w.isConnected) return;
        w.innerHTML = head("Audit", "") + failure(err.message, "retryAu");
        w.querySelector("#retryAu")?.addEventListener("click", () => sectionAudit(w));
      }
    }

    /* ---------- BOOT ---------- */
    async function boot() {
      const { data } = await sb.auth.getSession();
      const session = data?.session;
      if (!session) { signInScreen(); return; }
      userEmail = session.user?.email || "";
      try {
        const res = await call("overview");
        role = res.your_role;
        shell();
      } catch (err) {
        await sb.auth.signOut();
        role = null;
        signInScreen(err.message || "This account has no back-office access.");
      }
    }

    boot();
    return () => { alive = false; };
  };
}
