/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Strictly Separated Memory Functions:
   1. Memory Wall Browser (incremental Load More pagination, category filters)
   2. Memory Details Viewer (aspect-preserved photo/video, attribution, Prev/Next,
      one-time Like, Report, predictable CLOSE back to originating panel)
   3. My Memories Personal Hub (own uploads, statuses, consent controls, remove,
      Participant ID, OPEN CERTIFICATE, ADD MEMORY, SIGN OUT, CLOSE)
   ========================================================================== */

import { REPORT_REASONS } from "../constants";
import {
  fetchMemoryWallPage,
  likeMedia,
  listMyUploads,
  lookupParticipant,
  MemoryWallFilter,
  removeMyMedia,
  reportMedia,
  updateParticipantConsents,
} from "../backend";
import { unviStore } from "../state";
import { GalleryMediaItem, SystemPanel } from "../types";

export interface MemoryGalleryCallbacks {
  onClose: () => void;
  onOpenPanel: (panel: SystemPanel, payload?: Record<string, unknown>) => void;
  onOpenCertificateFromMyMemories: () => void;
  onAppendGalleryItems: (items: GalleryMediaItem[]) => GalleryMediaItem[];
  onRefreshWall: () => void;
  onToast: (msg: string, ms?: number) => void;
  onPlayUi: (kind: "confirm" | "toggle" | "panel_open" | "panel_close") => void;
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

export class MemoryGalleryController {
  private wallFilter: MemoryWallFilter = "all";
  private wallOffset = 0;
  private wallHasMore = true;
  private wallLoading = false;

  constructor(private cb: MemoryGalleryCallbacks) {}

  /* ================== 1. MEMORY WALL BROWSER ================== */
  renderMemoryWall(panelEl: HTMLElement, resetPagination = false): void {
    if (resetPagination) {
      this.wallOffset = 30;
      this.wallHasMore = true;
    }

    const allItems = unviStore.state.exhibitItems;
    const filtered = allItems.filter((it) => {
      if (this.wallFilter === "photos") return it.media_type === "photo" && it.category !== "portrait" && it.category !== "staff";
      if (this.wallFilter === "videos") return it.media_type === "video";
      if (this.wallFilter === "portraits") return it.category === "portrait" || it.category === "staff";
      return true;
    });

    panelEl.innerHTML = `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">Approved Campus Collection</p>
          <h2 class="us-panel-title">Memory Wall</h2>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button type="button" class="us-btn" style="min-height:38px;" data-mw-add>ADD MEMORY</button>
          <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
        </div>
      </div>

      <div class="us-tab-strip" role="tablist" aria-label="Memory Wall categories">
        ${(["all", "photos", "videos", "portraits"] as MemoryWallFilter[])
          .map((tab) => {
            const label =
              tab === "all" ? "All" : tab === "photos" ? "Photos" : tab === "videos" ? "Videos" : "Portraits";
            return `<button type="button" role="tab" aria-selected="${this.wallFilter === tab}" class="us-tab-btn ${this.wallFilter === tab ? "is-active" : ""}" data-mw-tab="${tab}">${label}</button>`;
          })
          .join("")}
      </div>

      ${
        filtered.length
          ? `<div class="us-wall-grid us-stagger">
              ${filtered
                .map((item) => {
                  const globalIdx = allItems.indexOf(item);
                  const src = item.media_url || item.photo_url || "";
                  const credit = item.contributor_name || item.name || "UNVI Contributor";
                  return `<button type="button" class="us-wall-card" data-mw-open="${globalIdx}">
                    <div class="us-wall-thumb">
                      ${
                        item.media_type === "video"
                          ? `<video src="${esc(src)}" muted playsinline preload="metadata"></video><span class="us-wall-badge">VIDEO</span>`
                          : `<img src="${esc(src)}" alt="${esc(item.caption || credit)}" loading="lazy" decoding="async" />`
                      }
                    </div>
                    <div class="us-wall-card-foot">
                      <strong>${esc(item.caption || credit)}</strong>
                      <span>${esc(credit)}${item.campus ? ` · ${esc(item.campus)}` : ""}</span>
                    </div>
                  </button>`;
                })
                .join("")}
            </div>`
          : `<p style="font-size:13.5px;color:var(--us-muted);margin:14px 0;">No approved memories loaded in this filter yet.</p>`
      }

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:16px;flex-wrap:wrap;">
        <span style="font-size:12px;color:var(--us-muted);">Showing ${filtered.length} approved ${filtered.length === 1 ? "item" : "items"}</span>
        <div style="display:flex;gap:10px;">
          ${
            this.wallHasMore
              ? `<button type="button" class="us-btn us-btn--secondary" data-mw-more ${this.wallLoading ? "disabled" : ""}>${this.wallLoading ? "Loading…" : "Load More"}</button>`
              : ""
          }
          <button type="button" class="us-btn us-btn--secondary" data-close-panel>CLOSE</button>
        </div>
      </div>
    `;

    panelEl.querySelectorAll("[data-close-panel]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onClose();
      }),
    );

    panelEl.querySelector("[data-mw-add]")?.addEventListener("click", () => {
      this.cb.onOpenPanel(SystemPanel.AddMemory);
    });

    panelEl.querySelectorAll("[data-mw-tab]").forEach((tab) =>
      tab.addEventListener("click", () => {
        this.wallFilter = (tab as HTMLElement).dataset.mwTab as MemoryWallFilter;
        this.wallOffset = 30;
        this.wallHasMore = true;
        this.cb.onPlayUi("toggle");
        this.renderMemoryWall(panelEl);
      }),
    );

    panelEl.querySelectorAll("[data-mw-open]").forEach((card) =>
      card.addEventListener("click", () => {
        const idx = Number((card as HTMLElement).dataset.mwOpen);
        unviStore.patch({ activeExhibitIndex: idx, memoryDetailReturnTo: SystemPanel.MemoryWall });
        this.cb.onOpenPanel(SystemPanel.MemoryDetail);
      }),
    );

    panelEl.querySelector("[data-mw-more]")?.addEventListener("click", async () => {
      if (this.wallLoading) return;
      this.wallLoading = true;
      this.renderMemoryWall(panelEl);
      try {
        const page = await fetchMemoryWallPage(this.wallFilter, this.wallOffset, 12);
        this.wallOffset = page.nextOffset;
        this.wallHasMore = page.hasMore;
        this.cb.onAppendGalleryItems(page.items);
      } catch (err) {
        this.cb.onToast(err instanceof Error ? err.message : "Could not load more gallery items.");
      } finally {
        this.wallLoading = false;
        this.renderMemoryWall(panelEl);
      }
    });
  }

  /* ================== 2. MEMORY DETAIL VIEWER ================== */
  renderMemoryDetail(panelEl: HTMLElement): void {
    const items = unviStore.state.exhibitItems;
    const returnTarget = unviStore.state.memoryDetailReturnTo;

    const handleDetailClose = () => {
      if (returnTarget && returnTarget !== SystemPanel.None && returnTarget !== SystemPanel.MemoryDetail) {
        this.cb.onOpenPanel(returnTarget);
      } else {
        this.cb.onClose();
      }
    };

    if (!items.length) {
      panelEl.innerHTML = `
        <div class="us-panel-head">
          <div>
            <p class="us-panel-kicker">Memory Details</p>
            <h2 class="us-panel-title">Archive Awaiting First Memory</h2>
          </div>
          <button type="button" class="us-close-btn" data-md-close aria-label="Close">CLOSE</button>
        </div>
        <p class="us-stagger" style="color:var(--us-beige);font-size:14px;margin:0 0 18px;">
          No approved photos or videos are currently loaded in the gallery. Add the first campus story!
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="us-btn" data-md-add>ADD MEMORY</button>
          <button type="button" class="us-btn us-btn--secondary" data-md-close>CLOSE</button>
        </div>
      `;
      panelEl.querySelectorAll("[data-md-close]").forEach((b) => b.addEventListener("click", handleDetailClose));
      panelEl.querySelector("[data-md-add]")?.addEventListener("click", () => this.cb.onOpenPanel(SystemPanel.AddMemory));
      return;
    }

    const idx = ((unviStore.state.activeExhibitIndex % items.length) + items.length) % items.length;
    const item = items[idx];
    const src = item.media_url || item.photo_url || "";
    const attributionParts = [
      item.contributor_name || item.name,
      item.campus,
      item.batch || item.role,
      item.instagram ? `@${item.instagram}` : null,
    ].filter(Boolean);
    const meta = attributionParts.join(" · ") || "UNVI 2K26 Memory Archive";

    panelEl.innerHTML = `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">${esc(meta)}</p>
          <h2 class="us-panel-title">${esc(item.caption || item.contributor_name || item.name || "Memory Entry")}</h2>
        </div>
        <button type="button" class="us-close-btn" data-md-close aria-label="Close">CLOSE</button>
      </div>
      <div class="us-detail-stage us-stagger">
        ${
          item.media_type === "video"
            ? `<video src="${esc(src)}" controls playsinline></video>`
            : `<img src="${esc(src)}" alt="${esc(item.caption || "Memory")}" />`
        }
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="us-btn us-btn--secondary" data-md-prev>← Prev</button>
          <button type="button" class="us-btn us-btn--secondary" data-md-next>Next →</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="us-btn" data-md-like ${!item.media_id || item.liked ? "disabled" : ""}>${item.liked ? "Liked" : "Like"} · ${item.like_count || 0}</button>
          <button type="button" class="us-btn us-btn--secondary" data-md-report>Report</button>
          <button type="button" class="us-btn us-btn--secondary" data-md-close>CLOSE</button>
        </div>
      </div>
      <div data-md-report-slot style="margin-top:10px;"></div>
    `;

    panelEl.querySelectorAll("[data-md-close]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        handleDetailClose();
      }),
    );

    panelEl.querySelector("[data-md-prev]")?.addEventListener("click", () => {
      unviStore.patch({ activeExhibitIndex: (idx - 1 + items.length) % items.length });
      this.renderMemoryDetail(panelEl);
    });
    panelEl.querySelector("[data-md-next]")?.addEventListener("click", () => {
      unviStore.patch({ activeExhibitIndex: (idx + 1) % items.length });
      this.renderMemoryDetail(panelEl);
    });

    panelEl.querySelector("[data-md-like]")?.addEventListener("click", async (e) => {
      if (!item.media_id || item.liked) return;
      const btn = e.currentTarget as HTMLButtonElement;
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        const res = await likeMedia(item.media_id);
        item.like_count = res.like_count;
        item.liked = true;
        this.renderMemoryDetail(panelEl);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = `Like · ${item.like_count || 0}`;
        this.cb.onToast(err instanceof Error ? err.message : "Could not record like.");
      }
    });

    panelEl.querySelector("[data-md-report]")?.addEventListener("click", () => {
      if (!item.media_id) {
        this.cb.onToast("Reports apply to community media uploads.");
        return;
      }
      const slot = panelEl.querySelector("[data-md-report-slot]")!;
      slot.innerHTML = `
        <form data-rep-form style="display:flex;gap:8px;flex-wrap:wrap;padding:10px;border:1px solid var(--us-champagne-line);background:rgba(18,10,12,0.85);">
          <select class="us-select" name="reason" style="flex:1;min-width:160px;">
            ${REPORT_REASONS.map((r) => `<option value="${r.value}">${esc(r.label)}</option>`).join("")}
          </select>
          <input class="us-input" name="details" placeholder="Optional note" style="flex:2;min-width:160px;" />
          <button type="submit" class="us-btn" data-rep-submit>Submit Report</button>
        </form>
      `;
      slot.querySelector("[data-rep-form]")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.currentTarget as HTMLFormElement;
        const submitBtn = form.querySelector("[data-rep-submit]") as HTMLButtonElement;
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
        submitBtn.textContent = "Sending…";
        const fd = new FormData(form);
        try {
          const res = await reportMedia(item.media_id!, String(fd.get("reason")), String(fd.get("details") || ""));
          slot.innerHTML = "";
          this.cb.onToast(res.message || "Report submitted.");
        } catch (err) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Submit Report";
          this.cb.onToast(err instanceof Error ? err.message : "Could not submit report.");
        }
      });
    });
  }

  /* ================== 3. MY MEMORIES PERSONAL HUB ================== */
  async renderMyMemories(panelEl: HTMLElement, seqCheck: () => boolean): Promise<void> {
    const auth = unviStore.state.auth;
    if (!auth) {
      this.cb.onOpenPanel(SystemPanel.Registration, { regMode: "signin" });
      return;
    }

    panelEl.innerHTML = `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">Personal Archive</p>
          <h2 class="us-panel-title">MY MEMORIES — ${esc(auth.participantCode)}</h2>
        </div>
        <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
      </div>
      <p style="color:var(--us-muted);">Loading your verified profile and uploaded memories…</p>
    `;
    panelEl.querySelector("[data-close-panel]")?.addEventListener("click", () => this.cb.onClose());

    try {
      const [profRes, upRes] = await Promise.all([
        lookupParticipant(auth.participantCode, auth.manageToken),
        listMyUploads(auth.participantCode, auth.manageToken),
      ]);
      if (!seqCheck()) return;

      const p = profRes.profile;
      const items = upRes.items || [];
      unviStore.setAuth({
        ...auth,
        consents: p.consents,
        name: p.name,
        campus: p.campus,
        identityTitle: p.identity?.title,
      });

      panelEl.innerHTML = `
        <div class="us-panel-head">
          <div>
            <p class="us-panel-kicker">${esc(p.participant_type)} · ${esc(p.campus)}</p>
            <h2 class="us-panel-title">${esc(p.name)}</h2>
          </div>
          <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
        </div>

        <div class="us-grid-2 us-stagger" style="margin-bottom:14px;">
          <div class="us-card-box">
            <p class="us-label">Participant ID</p>
            <p style="font-family:var(--us-font-mono);font-size:20px;color:var(--us-champagne);margin:2px 0 8px;">${esc(p.participant_code)}</p>
            <p style="margin:0 0 12px;font-size:12.5px;color:var(--us-muted);">${esc(p.identity?.title || "Memory Club Member")} · ${profRes.gallery_counts.approved} approved · ${profRes.gallery_counts.pending} pending</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="us-btn" data-mm-cert>OPEN CERTIFICATE</button>
              <button type="button" class="us-btn us-btn--secondary" data-mm-add>ADD MEMORY</button>
              <button type="button" class="us-btn us-btn--danger" data-mm-signout>SIGN OUT</button>
            </div>
          </div>
          <div class="us-card-box">
            <p class="us-label">Consent Preferences</p>
            <label class="us-check"><input type="checkbox" data-mc="gallery" ${p.consents.gallery ? "checked" : ""} /><span>Fest Gallery &amp; Memory Wall</span></label>
            <label class="us-check"><input type="checkbox" data-mc="common_gallery" ${p.consents.common_gallery ? "checked" : ""} /><span>Common Gallery sharing</span></label>
            <label class="us-check"><input type="checkbox" data-mc="group" ${p.consents.group ? "checked" : ""} /><span>Group-photo tagging</span></label>
            <label class="us-check"><input type="checkbox" data-mc="social" ${p.consents.social ? "checked" : ""} /><span>Social attribution</span></label>
            <button type="button" class="us-btn us-btn--secondary" style="margin-top:6px;min-height:36px;" data-mm-save>Save Consents</button>
          </div>
        </div>

        <p class="us-label">Your Uploads (${items.length})</p>
        ${
          items.length
            ? `<div class="us-media-grid">
                ${items
                  .map(
                    (it, idx) => `
                  <div class="us-media-card">
                    ${
                      it.media_url
                        ? it.media_type === "video"
                          ? `<video src="${esc(it.media_url)}" controls playsinline></video>`
                          : `<img src="${esc(it.media_url)}" alt="${esc(it.caption || "Memory")}" />`
                        : `<div style="height:112px;display:grid;place-items:center;color:var(--us-muted);font-size:12px;">Stored</div>`
                    }
                    <div class="us-media-meta">
                      <span class="us-status-tag">${esc(it.moderation_status)}</span>
                      <div style="display:flex;gap:8px;align-items:center;">
                        ${it.media_url ? `<button type="button" data-mm-view="${idx}" class="us-link-champagne">View</button>` : ""}
                        <button type="button" data-rm-up="${esc(it.media_id)}" class="us-link-danger">Remove</button>
                      </div>
                    </div>
                  </div>
                `,
                  )
                  .join("")}
              </div>`
            : `<p style="font-size:13px;color:var(--us-muted);">No uploads yet. Tap ADD MEMORY to contribute photos or videos.</p>`
        }
      `;

      panelEl.querySelectorAll("[data-close-panel]").forEach((b) =>
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          this.cb.onClose();
        }),
      );

      panelEl.querySelector("[data-mm-cert]")?.addEventListener("click", () => {
        this.cb.onOpenCertificateFromMyMemories();
      });

      panelEl.querySelector("[data-mm-add]")?.addEventListener("click", () => {
        this.cb.onOpenPanel(SystemPanel.AddMemory);
      });

      panelEl.querySelector("[data-mm-signout]")?.addEventListener("click", () => {
        unviStore.setAuth(null);
        this.cb.onClose();
        this.cb.onToast("Signed out.");
      });

      panelEl.querySelector("[data-mm-save]")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = "Saving…";
        const consents: Record<string, boolean> = {};
        panelEl.querySelectorAll("[data-mc]").forEach((el) => {
          const cb = el as HTMLInputElement;
          consents[cb.dataset.mc!] = cb.checked;
        });
        try {
          const res = await updateParticipantConsents(auth.participantCode, auth.manageToken, consents);
          unviStore.setAuth({
            ...auth,
            consents: {
              gallery: Boolean(res.consents.gallery),
              common_gallery: Boolean(res.consents.common_gallery),
              group: Boolean(res.consents.group),
              social: Boolean(res.consents.social),
              directory: Boolean(res.consents.directory),
            },
          });
          this.cb.onToast("Consent preferences saved.");
        } catch (err) {
          this.cb.onToast(err instanceof Error ? err.message : "Could not save consents.");
        } finally {
          btn.disabled = false;
          btn.textContent = "Save Consents";
        }
      });

      panelEl.querySelectorAll("[data-mm-view]").forEach((b) =>
        b.addEventListener("click", () => {
          const item = items[Number((b as HTMLElement).dataset.mmView)];
          if (!item || !item.media_url) return;
          const mapped: GalleryMediaItem = {
            id: item.media_id,
            media_id: item.media_id,
            media_url: item.media_url,
            media_type: item.media_type,
            caption: item.caption,
            contributor_name: p.name,
            campus: p.campus,
            created_at: item.created_at,
            like_count: 0,
            category: item.media_type === "video" ? "gallery_video" : "gallery_photo",
          };
          const merged = this.cb.onAppendGalleryItems([mapped]);
          const idx = Math.max(0, merged.findIndex((m) => m.id === mapped.id));
          unviStore.patch({ activeExhibitIndex: idx, memoryDetailReturnTo: SystemPanel.MyMemories });
          this.cb.onOpenPanel(SystemPanel.MemoryDetail);
        }),
      );

      panelEl.querySelectorAll("[data-rm-up]").forEach((b) =>
        b.addEventListener("click", async () => {
          const btn = b as HTMLButtonElement;
          if (btn.disabled) return;
          btn.disabled = true;
          const id = btn.dataset.rmUp!;
          try {
            await removeMyMedia(auth.participantCode, auth.manageToken, id);
            this.cb.onToast("Memory removed.");
            this.cb.onRefreshWall();
            this.renderMyMemories(panelEl, seqCheck);
          } catch (err) {
            btn.disabled = false;
            this.cb.onToast(err instanceof Error ? err.message : "Could not remove item.");
          }
        }),
      );
    } catch (err) {
      if (!seqCheck()) return;
      this.cb.onToast(err instanceof Error ? err.message : "Session expired — please sign in again.");
      unviStore.setAuth(null);
      this.cb.onClose();
    }
  }
}
