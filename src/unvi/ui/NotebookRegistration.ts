/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Physical Notebook Registration UI + Returning Sign-In + Verified Certificate View
   - Warm ivory ruled notebook paper, muted rose margin line, brass pen motif
   - Preserves all backend schemas, consents & under-18 confirmation
   - Zero phone numbers or guardian identity fields
   - Triggers subtle 3D protagonist writing animation while typing
   ========================================================================== */

import { CAMPUSES, COHORTS, STAFF_ROLES } from "../constants";
import { validateNotebookRegistration } from "../interaction";
import {
  fetchCertificateData,
  lookupParticipant,
  presignParticipantUpload,
  confirmParticipantUploads,
  registerParticipant,
  signInWithPin,
  uploadFileToSignedUrl,
} from "../backend";
import { unviStore } from "../state";
import { SystemPanel } from "../types";
import { CertificateRecord, generateCertificatePDF } from "../../game/certificate";

export interface NotebookCallbacks {
  onClose: () => void;
  onOpenPanel: (panel: SystemPanel, payload?: Record<string, unknown>) => void;
  onTyping: () => void;
  onFinishWriting: () => void;
  onToast: (msg: string, ms?: number) => void;
  onPlayUi: (kind: "confirm" | "toggle" | "panel_open" | "panel_close") => void;
  onRefreshWall: () => void;
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

export class NotebookRegistrationController {
  public mode: "role" | "action" | "register" | "signin" | "success" = "role";
  public role: "Student" | "Staff" | null = null;
  private openedAt = Date.now();
  private lastResult: {
    code: string;
    token: string;
    name: string;
    type: "Student" | "Staff";
    campus: string;
    category: string;
    identityTitle: string;
  } | null = null;
  private certReturnPanel: SystemPanel = SystemPanel.MyMemories;

  constructor(private cb: NotebookCallbacks) {}

  reset(initialMode?: "role" | "action" | "register" | "signin" | "success"): void {
    this.mode = initialMode || "role";
    if (this.mode === "register") this.openedAt = Date.now();
  }

  setCertificateReturnPanel(panel: SystemPanel): void {
    this.certReturnPanel = panel;
  }

  renderNotebook(panelEl: HTMLElement): void {
    const auth = unviStore.state.auth;
    let pageHtml = "";

    if (this.mode === "role") {
      pageHtml = `
        <p class="us-nb-note">Open entry ledger for UNVI 2K26 participants. Select your entry section or sign in with an existing Participant ID.</p>
        <div class="us-grid-2 us-stagger">
          <button type="button" class="us-nb-choice" data-reg-role="Student">
            <span class="us-nb-choice-title">Student</span>
            <span class="us-nb-choice-desc">Register campus &amp; batch, receive a sequential SAWA ID, and unlock your Certificate.</span>
          </button>
          <button type="button" class="us-nb-choice" data-reg-role="Staff">
            <span class="us-nb-choice-title">Faculty / Staff</span>
            <span class="us-nb-choice-desc">Record your teaching or support role and claim your official UNVI appreciation certificate.</span>
          </button>
        </div>
        <div class="us-nb-actions us-stagger us-stagger-2">
          <button type="button" class="us-nb-btn us-nb-btn--secondary" data-go-signin>SIGN IN</button>
          ${auth ? `<button type="button" class="us-nb-btn" data-open-mm>MY MEMORIES (${esc(auth.participantCode)})</button>` : ""}
        </div>
      `;
    } else if (this.mode === "action" && this.role) {
      pageHtml = `
        <p class="us-nb-note">Ledger section: <strong>${esc(this.role === "Staff" ? "Faculty / Staff" : "Student")}</strong></p>
        <div class="us-grid-2 us-stagger">
          <button type="button" class="us-nb-choice" data-go-new>
            <span class="us-nb-choice-title">REGISTER</span>
            <span class="us-nb-choice-desc">Create a new verified Memory Club entry and receive your official Participant ID.</span>
          </button>
          <button type="button" class="us-nb-choice" data-go-signin>
            <span class="us-nb-choice-title">SIGN IN</span>
            <span class="us-nb-choice-desc">Return with your Participant ID (SAWA- / UNVI-) and 4-digit PIN.</span>
          </button>
        </div>
        <div class="us-nb-actions">
          <button type="button" class="us-nb-btn us-nb-btn--secondary" data-back-role>BACK</button>
        </div>
      `;
    } else if (this.mode === "signin") {
      pageHtml = `
        <form data-signin-form class="us-stagger" novalidate>
          <p class="us-nb-note">Enter your issued Participant ID and 4-digit Memory PIN (or recovery key).</p>
          <div class="us-grid-2">
            <div class="us-nb-field">
              <label class="us-nb-label" for="si-id">Participant ID</label>
              <input class="us-nb-input" id="si-id" name="code" placeholder="SAWA-260001 or UNVI-260001" autocomplete="username" required />
            </div>
            <div class="us-nb-field">
              <label class="us-nb-label" for="si-pin">4-digit PIN (or Recovery Key)</label>
              <input class="us-nb-input" id="si-pin" name="secret" type="password" placeholder="4-digit PIN" autocomplete="current-password" required />
            </div>
          </div>
          <p class="us-nb-err" data-si-err role="alert"></p>
          <div class="us-nb-actions">
            <button type="button" class="us-nb-btn us-nb-btn--secondary" data-back-role>BACK</button>
            <button type="submit" class="us-nb-btn" data-si-submit>SIGN IN</button>
          </div>
        </form>
      `;
    } else if (this.mode === "register" && this.role) {
      const isStudent = this.role === "Student";
      pageHtml = `
        <form data-reg-form class="us-stagger" novalidate>
          <input type="text" name="website" style="display:none;" tabindex="-1" autocomplete="off" />
          <div class="us-grid-2">
            <div class="us-nb-field">
              <label class="us-nb-label" for="rg-name">Full Name</label>
              <input class="us-nb-input" id="rg-name" name="name" maxlength="80" placeholder="Write your full name" required />
            </div>
            <div class="us-nb-field">
              <label class="us-nb-label" for="rg-campus">Campus</label>
              <select class="us-nb-select" id="rg-campus" name="campus" required>
                <option value="">Choose campus…</option>
                ${CAMPUSES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
              </select>
            </div>
          </div>
          ${isStudent
            ? `<div class="us-grid-3">
                <div class="us-nb-field">
                  <label class="us-nb-label" for="rg-level">Category</label>
                  <select class="us-nb-select" id="rg-level" name="level" required>
                    <option value="">Select…</option>
                    ${Object.keys(COHORTS).map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join("")}
                  </select>
                </div>
                <div class="us-nb-field">
                  <label class="us-nb-label" for="rg-stream">Stream</label>
                  <select class="us-nb-select" id="rg-stream" name="stream" required>
                    <option value="">Select…</option>
                    <option value="MPC">MPC</option>
                    <option value="BiPC">BiPC</option>
                  </select>
                </div>
                <div class="us-nb-field">
                  <label class="us-nb-label" for="rg-cohort">Batch</label>
                  <select class="us-nb-select" id="rg-cohort" name="cohort" required>
                    <option value="">Choose category &amp; stream</option>
                  </select>
                </div>
              </div>`
            : `<div class="us-grid-2">
                <div class="us-nb-field">
                  <label class="us-nb-label" for="rg-srole">Staff Role</label>
                  <select class="us-nb-select" id="rg-srole" name="role" required>
                    <option value="">Select role…</option>
                    ${STAFF_ROLES.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}
                  </select>
                </div>
                <div class="us-nb-field">
                  <label class="us-nb-label" for="rg-dept">Department (optional)</label>
                  <input class="us-nb-input" id="rg-dept" name="department" maxlength="80" placeholder="e.g., Physics" />
                </div>
              </div>`}
          <div class="us-grid-2">
            <div class="us-nb-field">
              <label class="us-nb-label" for="rg-pin">4-digit Memory PIN</label>
              <input class="us-nb-input" id="rg-pin" name="pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="e.g., 2468" required />
            </div>
            <div class="us-nb-field">
              <label class="us-nb-label" for="rg-ig">Instagram Username (optional)</label>
              <input class="us-nb-input" id="rg-ig" name="instagram" maxlength="30" placeholder="username (without @)" />
            </div>
          </div>
          <div class="us-nb-field">
            <label class="us-nb-label" for="rg-portrait">Portrait Photo (optional)</label>
            <input class="us-nb-input" id="rg-portrait" name="portrait" type="file" accept="image/jpeg,image/png,image/webp" />
          </div>
          <p class="us-nb-section-label">Privacy &amp; Sharing Consents (zero phone number or guardian identity collected)</p>
          <label class="us-nb-check"><input type="checkbox" name="consent_participation" required /><span><strong>Participation Agreement (Required):</strong> I agree to join the UNVI 2K26 Memory Club. If under 18, I confirm I have parent/guardian permission.</span></label>
          <label class="us-nb-check"><input type="checkbox" name="consent_gallery" checked /><span><strong>Fest Gallery:</strong> Allow my uploaded photos and videos to appear on the Memory Wall and Museum.</span></label>
          <label class="us-nb-check"><input type="checkbox" name="consent_common_gallery" checked /><span><strong>Common Gallery:</strong> Display my portrait and name in the Memory Museum hall.</span></label>
          <label class="us-nb-check"><input type="checkbox" name="consent_group" checked /><span><strong>Group Consent:</strong> Allow classmates to link my Participant ID in shared group memories.</span></label>
          <label class="us-nb-check"><input type="checkbox" name="consent_social" /><span><strong>Social Attribution:</strong> Show my optional Instagram handle alongside my gallery card.</span></label>
          ${!isStudent ? `<label class="us-nb-check"><input type="checkbox" name="consent_directory" checked /><span><strong>Staff Directory:</strong> Allow my name, campus, and role on the appreciation wall.</span></label>` : ""}
          <p class="us-nb-err" data-rg-err role="alert"></p>
          <div class="us-nb-actions">
            <button type="button" class="us-nb-btn us-nb-btn--secondary" data-back-role>BACK</button>
            <button type="submit" class="us-nb-btn" data-rg-submit>REGISTER</button>
          </div>
        </form>
      `;
    } else if (this.mode === "success" && this.lastResult) {
      const r = this.lastResult;
      pageHtml = `
        <div class="us-nb-stamp-page us-stagger">
          <p class="us-nb-kicker">Verified Entry Recorded</p>
          <h3 class="us-nb-stamp-name">${esc(r.name)}</h3>
          <p class="us-nb-stamp-id">${esc(r.code)}</p>
          <p class="us-nb-note" style="margin-bottom:18px;">${esc(r.campus)} · ${esc(r.category)} · ${esc(r.identityTitle)}</p>
          <div class="us-nb-actions" style="justify-content:center;">
            <button type="button" class="us-nb-btn" data-open-cert>OPEN CERTIFICATE</button>
            <button type="button" class="us-nb-btn us-nb-btn--secondary" data-open-mm>MY MEMORIES</button>
            <button type="button" class="us-nb-btn us-nb-btn--secondary" data-close-panel>CLOSE</button>
          </div>
        </div>
      `;
    }

    panelEl.innerHTML = `
      <div class="us-notebook">
        <div class="us-nb-spine" aria-hidden="true"></div>
        <div class="us-nb-head">
          <div>
            <p class="us-nb-kicker">Official Registry Notebook</p>
            <h2 class="us-nb-title">UNVI 2K26 — Memory Club</h2>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="us-nb-pen-motif" aria-hidden="true" title="Fountain Nib">✒</span>
            <button type="button" class="us-nb-close" data-close-panel aria-label="Close notebook">CLOSE</button>
          </div>
        </div>
        <div class="us-nb-body">${pageHtml}</div>
      </div>
    `;

    this.bindNotebookEvents(panelEl);
  }

  private bindNotebookEvents(panelEl: HTMLElement): void {
    panelEl.querySelectorAll("[data-close-panel]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onClose();
      }),
    );

    panelEl.querySelectorAll("[data-reg-role]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.role = (btn as HTMLElement).dataset.regRole as "Student" | "Staff";
        this.mode = "action";
        this.cb.onPlayUi("toggle");
        this.renderNotebook(panelEl);
      }),
    );

    panelEl.querySelector("[data-back-role]")?.addEventListener("click", () => {
      this.mode = "role";
      this.renderNotebook(panelEl);
    });

    panelEl.querySelector("[data-go-new]")?.addEventListener("click", () => {
      this.mode = "register";
      this.openedAt = Date.now();
      this.renderNotebook(panelEl);
    });

    panelEl.querySelector("[data-go-signin]")?.addEventListener("click", () => {
      this.mode = "signin";
      this.renderNotebook(panelEl);
    });

    panelEl.querySelector("[data-open-mm]")?.addEventListener("click", () => {
      this.cb.onOpenPanel(SystemPanel.MyMemories);
    });

    panelEl.querySelector("[data-open-cert]")?.addEventListener("click", () => {
      this.certReturnPanel = SystemPanel.Registration;
      this.cb.onOpenPanel(SystemPanel.Certificate);
    });

    // Subtle 3D pen writing animation while user types in notebook inputs (never steals focus!)
    panelEl.querySelectorAll("input, select, textarea").forEach((el) => {
      el.addEventListener("input", () => this.cb.onTyping());
    });

    const levelSel = panelEl.querySelector("#rg-level") as HTMLSelectElement | null;
    const streamSel = panelEl.querySelector("#rg-stream") as HTMLSelectElement | null;
    const cohortSel = panelEl.querySelector("#rg-cohort") as HTMLSelectElement | null;
    const syncCohorts = () => {
      if (!levelSel || !streamSel || !cohortSel) return;
      const list = COHORTS[levelSel.value]?.[streamSel.value] || [];
      cohortSel.innerHTML = list.length
        ? list.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("")
        : `<option value="">Choose category &amp; stream</option>`;
    };
    levelSel?.addEventListener("change", syncCohorts);
    streamSel?.addEventListener("change", syncCohorts);

    panelEl.querySelector("[data-signin-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const fd = new FormData(form);
      const code = String(fd.get("code") || "").trim().toUpperCase();
      const secret = String(fd.get("secret") || "").trim();
      const errEl = form.querySelector("[data-si-err]") as HTMLElement;
      const btn = form.querySelector("[data-si-submit]") as HTMLButtonElement;
      errEl.textContent = "";
      if (!code || !secret) {
        errEl.textContent = "Please enter both your Participant ID and 4-digit PIN.";
        return;
      }
      btn.disabled = true;
      btn.textContent = "Verifying…";
      try {
        let token = secret;
        if (/^\d{4}$/.test(secret)) {
          const authRes = await signInWithPin(code, secret);
          token = authRes.manage_token;
        }
        const prof = await lookupParticipant(code, token);
        const p = prof.profile;
        unviStore.setAuth({
          participantCode: p.participant_code,
          manageToken: token,
          participantType: p.participant_type,
          name: p.name,
          campus: p.campus,
          identityTitle: p.identity?.title,
          identityMessage: p.identity?.message,
          level: p.level,
          stream: p.stream,
          batch: p.batch,
          role: p.role,
          department: p.department,
          instagram: p.instagram,
          consents: p.consents,
        });
        this.cb.onPlayUi("confirm");
        this.cb.onToast(`Signed in as ${p.name} (${p.participant_code})`);
        this.cb.onOpenPanel(SystemPanel.MyMemories);
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Could not sign in. Check ID and PIN.";
      } finally {
        btn.disabled = false;
        btn.textContent = "SIGN IN";
      }
    });

    panelEl.querySelector("[data-reg-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const fd = new FormData(form);
      const errEl = form.querySelector("[data-rg-err]") as HTMLElement;
      const btn = form.querySelector("[data-rg-submit]") as HTMLButtonElement;
      errEl.textContent = "";

      const isStudent = this.role === "Student";
      const regName = String(fd.get("name") || "").trim();
      const regCampus = String(fd.get("campus") || "");
      const level = isStudent ? String(fd.get("level") || "") : undefined;
      const stream = isStudent ? String(fd.get("stream") || "") : undefined;
      const cohort = isStudent ? String(fd.get("cohort") || "") : undefined;
      const staffRole = !isStudent ? String(fd.get("role") || "") : undefined;
      const department = !isStudent ? String(fd.get("department") || "").trim() : undefined;
      const pin = String(fd.get("pin") || "").trim();
      const ig = String(fd.get("instagram") || "").trim().replace(/^@/, "");
      const consentParticipation = fd.get("consent_participation") === "on";
      const consentGallery = fd.get("consent_gallery") === "on";
      const consentCommon = fd.get("consent_common_gallery") === "on";
      const consentGroup = fd.get("consent_group") === "on";
      const consentSocial = fd.get("consent_social") === "on";
      const consentDirectory = fd.get("consent_directory") === "on";

      const validationError = validateNotebookRegistration({
        role: this.role!,
        name: regName,
        campus: regCampus,
        level,
        stream,
        cohort,
        staffRole,
        pin,
        instagram: ig,
        consentParticipation,
        consentSocial,
      });
      if (validationError) {
        errEl.textContent = validationError;
        return;
      }

      btn.disabled = true;
      btn.textContent = "Recording…";
      try {
        const res = await registerParticipant({
          name: regName,
          participant_type: this.role!,
          campus: regCampus,
          level: isStudent ? level || null : null,
          stream: isStudent ? stream || null : null,
          cohort: isStudent ? cohort || null : null,
          role: !isStudent ? staffRole || null : null,
          department: !isStudent ? department || null : null,
          instagram: ig || null,
          memory_password: pin,
          consent_participation: consentParticipation,
          consent_gallery: consentGallery,
          consent_common_gallery: consentCommon,
          consent_group: consentGroup,
          consent_social: consentSocial,
          consent_directory: consentDirectory,
          form_seconds: Math.max(4, Math.round((Date.now() - this.openedAt) / 1000)),
          website: String(fd.get("website") || ""),
        });

        const category = isStudent
          ? [level, stream, cohort].filter(Boolean).join(" · ")
          : [staffRole, department].filter(Boolean).join(" · ");

        unviStore.setAuth({
          participantCode: res.participant_code,
          manageToken: res.manage_token,
          participantType: this.role!,
          name: regName,
          campus: regCampus,
          identityTitle: res.identity.title,
          identityMessage: res.identity.message,
          level: level || null,
          stream: stream || null,
          batch: cohort || null,
          role: staffRole || null,
          department: department || null,
          instagram: ig || null,
          consents: {
            gallery: consentGallery,
            common_gallery: consentCommon,
            group: consentGroup,
            social: consentSocial,
            directory: consentDirectory,
          },
        });

        this.lastResult = {
          code: res.participant_code,
          token: res.manage_token,
          name: regName,
          type: this.role!,
          campus: regCampus,
          category,
          identityTitle: res.identity.title,
        };

        const portrait = (form.querySelector("#rg-portrait") as HTMLInputElement)?.files?.[0];
        if (portrait) {
          try {
            const pre = await presignParticipantUpload("portrait", res.participant_code, res.manage_token, [portrait]);
            const up = pre.uploads[0];
            await uploadFileToSignedUrl(up.upload_url, portrait, up.headers);
            await confirmParticipantUploads(res.participant_code, res.manage_token, [up.intent_id]);
          } catch {
            this.cb.onToast(`Registered as ${res.participant_code}. Portrait can be uploaded later via My Memories.`, 4600);
          }
        }

        // Registration is confirmed by the backend. End the writing pose and
        // return the physical notebook to the board shelf before showing success.
        this.cb.onFinishWriting();
        this.mode = "success";
        this.cb.onPlayUi("confirm");
        this.cb.onRefreshWall();
        this.renderNotebook(panelEl);
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Registration could not be completed.";
      } finally {
        btn.disabled = false;
        btn.textContent = "REGISTER";
      }
    });
  }

  async renderCertificatePanel(panelEl: HTMLElement, seqCheck: () => boolean): Promise<void> {
    const auth = unviStore.state.auth;
    if (!auth) {
      this.mode = "signin";
      this.cb.onOpenPanel(SystemPanel.Registration, { regMode: "signin" });
      return;
    }

    panelEl.innerHTML = `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">Official Record · Verified Credential</p>
          <h2 class="us-panel-title">Certificate</h2>
        </div>
        <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
      </div>
      <p style="color:var(--us-muted);font-size:13.5px;">Retrieving verified certificate record for ${esc(auth.participantCode)}…</p>
    `;
    panelEl.querySelector("[data-close-panel]")?.addEventListener("click", () => this.cb.onClose());

    try {
      const res = await fetchCertificateData(auth.participantCode, auth.manageToken);
      if (!seqCheck()) return;
      const c: CertificateRecord = res.certificate;
      const isStaff = c.participant_type === "Staff";
      const regDate = (() => {
        try {
          return new Date(c.registered_on || Date.now()).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "long",
            year: "numeric",
          });
        } catch {
          return "2026";
        }
      })();

      panelEl.innerHTML = `
        <div class="us-panel-head">
          <div>
            <p class="us-panel-kicker">Verified Credential · ${esc(c.registration_id)}</p>
            <h2 class="us-panel-title">${isStaff ? "Certificate of Appreciation" : "Certificate of Participation"}</h2>
          </div>
          <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
        </div>

        <article class="us-cert-card us-stagger" id="unvi-cert-preview">
          <div class="us-cert-crest">UNVI · 2K26</div>
          <p class="us-cert-kicker">${esc((c.event || "UNVI 2K26 — THE MEMORY CLUB").toUpperCase())}</p>
          <h3 class="us-cert-heading">${isStaff ? "Certificate of Appreciation" : "Certificate of Participation"}</h3>
          <p class="us-cert-sub">This certifies that</p>
          <p class="us-cert-recipient">${esc(c.name)}</p>
          <p class="us-cert-body">${
            isStaff
              ? "is honoured with heartfelt gratitude for the guidance, dedication, and care brought to the UNVI 2K26 community."
              : "is formally recorded as a founding member of the UNVI 2K26 Memory Club archive across our four campuses."
          }</p>
          <p class="us-cert-meta">${esc([c.campus, c.category, c.identity_title].filter(Boolean).join(" · "))}</p>
          <div class="us-cert-id-badge">ID: ${esc(c.registration_id)}</div>
          <div class="us-cert-foot">
            <span>${esc(regDate)}</span>
            <span>Benz Circle · HT Line · Novotel · Edupugallu</span>
            <span>${esc(c.years || "2025 — 2027")}</span>
          </div>
        </article>

        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-top:16px;" class="us-no-print">
          <button type="button" class="us-btn us-btn--secondary" data-cert-back>BACK</button>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="us-btn us-btn--secondary" data-cert-print>Print Certificate</button>
            <button type="button" class="us-btn" data-cert-pdf>Download PDF</button>
          </div>
        </div>
      `;

      panelEl.querySelector("[data-close-panel]")?.addEventListener("click", () => this.cb.onClose());
      panelEl.querySelector("[data-cert-back]")?.addEventListener("click", () => {
        this.cb.onOpenPanel(this.certReturnPanel === SystemPanel.Registration ? SystemPanel.Registration : SystemPanel.MyMemories);
      });
      panelEl.querySelector("[data-cert-pdf]")?.addEventListener("click", () => {
        try {
          generateCertificatePDF(c);
          this.cb.onToast("Certificate PDF downloaded.");
        } catch (err) {
          this.cb.onToast(err instanceof Error ? err.message : "Could not generate PDF certificate.");
        }
      });
      panelEl.querySelector("[data-cert-print]")?.addEventListener("click", () => {
        window.print();
      });
    } catch (err) {
      if (!seqCheck()) return;
      panelEl.innerHTML = `
        <div class="us-panel-head">
          <div>
            <p class="us-panel-kicker">Official Record</p>
            <h2 class="us-panel-title">Certificate Unavailable</h2>
          </div>
          <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
        </div>
        <p class="us-err" role="alert">${esc(err instanceof Error ? err.message : "Could not verify your certificate record.")}</p>
        <div style="display:flex;gap:10px;margin-top:14px;">
          <button type="button" class="us-btn us-btn--secondary" data-cert-back>BACK</button>
          <button type="button" class="us-btn" data-cert-retry>Retry</button>
        </div>
      `;
      panelEl.querySelector("[data-close-panel]")?.addEventListener("click", () => this.cb.onClose());
      panelEl.querySelector("[data-cert-back]")?.addEventListener("click", () => this.cb.onOpenPanel(SystemPanel.MyMemories));
      panelEl.querySelector("[data-cert-retry]")?.addEventListener("click", () => this.renderCertificatePanel(panelEl, seqCheck));
    }
  }
}
