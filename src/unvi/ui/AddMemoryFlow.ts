/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Dedicated Add Memory Flow:
   - Entry choice: TAKE PHOTO / VIDEO (live getUserMedia preview + real capture)
                   or CHOOSE FROM GALLERY (multi-file native picker up to 5)
   - PREVIEW screen: aspect-preserved previews, item removal, caption, consents
   - UPLOAD MEMORY: real XHR per-file progress, partial-failure retry without
     duplicating already-uploaded files, backend-confirmed completion
   - Zero fake camera previews or fake success states
   ========================================================================== */

import {
  confirmCommunityUpload,
  confirmParticipantUploads,
  prepareCommunityUpload,
  presignParticipantUpload,
  updateParticipantConsents,
  uploadFileToSignedUrl,
} from "../backend";
import { getFilesNeedingUpload, UploadQueueEntry } from "../interaction";
import { unviStore } from "../state";
import { SystemPanel } from "../types";

export interface AddMemoryCallbacks {
  onClose: () => void;
  onOpenPanel: (panel: SystemPanel, payload?: Record<string, unknown>) => void;
  onToast: (msg: string, ms?: number) => void;
  onPlayUi: (kind: "confirm" | "toggle" | "panel_open" | "panel_close") => void;
  onMemoryPlaced: () => void;
  onRefreshWall: () => void;
}

interface QueuedMemory extends UploadQueueEntry {
  previewUrl: string;
  intentId?: string;
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function pickSupportedRecorderMime(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return null;
  }
  const candidates = [
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export class AddMemoryFlowController {
  private view: "entry" | "camera" | "preview" | "done" = "entry";
  private queue: QueuedMemory[] = [];
  private caption = "";
  private guestName = "";
  private consentPublish = true;
  private consentAttribution = false;
  private enableMemberSharing = true;
  private lastUploadedCount = 0;
  private errorBanner = "";

  // Live camera capture state
  private stream: MediaStream | null = null;
  private facingMode: "environment" | "user" = "environment";
  private cameraError = "";
  private cameraOpening = false;
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private isRecording = false;
  private recordStartedMs = 0;
  private recordTimerId = 0;

  constructor(private cb: AddMemoryCallbacks) {}

  reset(): void {
    this.stopCamera();
    this.view = "entry";
    this.errorBanner = "";
  }

  clearQueue(): void {
    this.stopCamera();
    for (const q of this.queue) {
      try {
        URL.revokeObjectURL(q.previewUrl);
      } catch {
        /* ignore */
      }
    }
    this.queue = [];
    this.caption = "";
    this.errorBanner = "";
  }

  stopCamera(): void {
    window.clearInterval(this.recordTimerId);
    this.recordTimerId = 0;
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {
        /* ignore */
      }
    }
    this.recorder = null;
    this.isRecording = false;
    this.recordedChunks = [];
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      this.stream = null;
    }
    this.cameraOpening = false;
  }

  private addFiles(files: FileList | File[] | null): void {
    if (!files) return;
    const incoming = Array.from(files);
    if (!incoming.length) return;
    const slotsLeft = Math.max(0, 5 - this.queue.length);
    if (slotsLeft <= 0) {
      this.cb.onToast("Batch limit reached (5 items per batch). Upload or remove an item first.", 3600);
      return;
    }
    const accepted = incoming.slice(0, slotsLeft);
    for (const file of accepted) {
      const key = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      this.queue.push({
        key,
        file,
        status: "ready",
        progress: 0,
        previewUrl: URL.createObjectURL(file),
      });
    }
    if (incoming.length > slotsLeft) {
      this.cb.onToast(`Added ${slotsLeft} file(s) (5 items max per upload batch).`, 3600);
    }
    this.errorBanner = "";
  }

  private removeQueueItem(idx: number): void {
    const item = this.queue[idx];
    if (!item) return;
    try {
      URL.revokeObjectURL(item.previewUrl);
    } catch {
      /* ignore */
    }
    this.queue.splice(idx, 1);
  }

  render(panelEl: HTMLElement): void {
    const auth = unviStore.state.auth;
    if (auth?.consents) {
      this.enableMemberSharing = Boolean(auth.consents.common_gallery && auth.consents.gallery);
    }

    let body = "";

    if (this.view === "entry") {
      body = `
        <p style="margin:0 0 14px;font-size:13.5px;color:var(--us-beige);">
          Capture a new moment or choose up to 5 photos/videos per batch. ${
            auth
              ? `Publishing as <strong style="color:var(--us-champagne);">${esc(auth.participantCode)}</strong>.`
              : "Publishing as a community guest."
          }
        </p>
        <div class="us-grid-2 us-stagger" style="margin-bottom:14px;">
          <button type="button" class="us-choice-card" data-open-camera>
            <span class="us-choice-title">TAKE PHOTO / VIDEO</span>
            <span class="us-choice-desc">Open your live camera to snap a photo or record a short video clip.</span>
          </button>
          <label class="us-choice-card" style="cursor:pointer;">
            <span class="us-choice-title">CHOOSE FROM GALLERY</span>
            <span class="us-choice-desc">Select up to 5 JPG, PNG, WebP, MP4, WebM, or MOV files from your device.</span>
            <input type="file" data-pick-gallery multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" style="display:none;" />
          </label>
        </div>
        ${
          this.queue.length
            ? `
            <p class="us-label">Selected Batch (${this.queue.length} / 5)</p>
            <div class="us-media-grid" style="margin-bottom:14px;">
              ${this.queue
                .map((q, i) => {
                  const isVid = q.file.type.startsWith("video/");
                  return `<div class="us-media-card">
                    ${isVid ? `<video src="${q.previewUrl}" muted playsinline></video>` : `<img src="${q.previewUrl}" alt="${esc(q.file.name)}" />`}
                    <div class="us-media-meta">
                      <span title="${esc(q.file.name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isVid ? "VIDEO" : "PHOTO"} · ${fmtBytes(q.file.size)}</span>
                      <button type="button" data-rm-q="${i}" class="us-link-danger">Remove</button>
                    </div>
                  </div>`;
                })
                .join("")}
            </div>
            <div style="display:flex;gap:10px;justify-content:flex-end;">
              <button type="button" class="us-btn" data-go-preview>PREVIEW</button>
            </div>
          `
            : ""
        }
      `;
    } else if (this.view === "camera") {
      const recMime = pickSupportedRecorderMime();
      body = `
        <div class="us-stagger">
          <div class="us-camera-stage">
            ${
              this.cameraError
                ? `<div class="us-camera-fallback">
                    <p class="us-err" role="alert" style="margin-bottom:10px;">${esc(this.cameraError)}</p>
                    <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
                      <button type="button" class="us-btn" data-cam-retry>Retry Camera</button>
                      <label class="us-btn us-btn--secondary" style="cursor:pointer;">
                        CHOOSE FROM GALLERY
                        <input type="file" data-pick-gallery multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" style="display:none;" />
                      </label>
                    </div>
                  </div>`
                : `<video class="us-camera-video" data-cam-video autoplay playsinline muted></video>
                   ${this.cameraOpening ? `<div class="us-camera-status">Starting camera…</div>` : ""}
                   ${this.isRecording ? `<div class="us-camera-rec-pill" data-rec-timer>REC 00:00</div>` : ""}`
            }
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-top:12px;">
            <button type="button" class="us-btn us-btn--secondary" data-cam-back>BACK</button>
            ${
              !this.cameraError
                ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" class="us-btn us-btn--secondary" data-cam-flip ${this.isRecording ? "disabled" : ""}>Flip Camera</button>
                    <button type="button" class="us-btn" data-cam-snap ${this.cameraOpening || this.isRecording ? "disabled" : ""}>Capture Photo</button>
                    ${
                      recMime
                        ? `<button type="button" class="us-btn ${this.isRecording ? "us-btn--danger" : "us-btn--secondary"}" data-cam-rec ${this.cameraOpening ? "disabled" : ""}>${this.isRecording ? "Stop Video" : "Record Video"}</button>`
                        : ""
                    }
                  </div>`
                : ""
            }
          </div>
        </div>
      `;
    } else if (this.view === "preview") {
      const hasFailures = this.queue.some((q) => q.status === "error");
      const anyUploading = this.queue.some((q) => q.status === "uploading");
      const needsMemberConsentSync = Boolean(auth && (!auth.consents?.common_gallery || !auth.consents?.gallery));

      body = `
        <div class="us-stagger">
          <div class="us-media-grid" style="margin-bottom:12px;">
            ${this.queue
              .map((q, i) => {
                const isVid = q.file.type.startsWith("video/");
                const statusTxt =
                  q.status === "uploaded"
                    ? "Uploaded"
                    : q.status === "error"
                      ? "Failed"
                      : q.status === "uploading"
                        ? `${q.progress}%`
                        : "Ready";
                return `<div class="us-media-card">
                  ${isVid ? `<video src="${q.previewUrl}" controls playsinline></video>` : `<img src="${q.previewUrl}" alt="${esc(q.file.name)}" />`}
                  <div class="us-media-meta">
                    <span title="${esc(q.file.name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isVid ? "VIDEO" : "PHOTO"} · ${fmtBytes(q.file.size)}</span>
                    ${q.status !== "uploaded" && !anyUploading ? `<button type="button" data-rm-prev="${i}" class="us-link-danger">Remove</button>` : ""}
                  </div>
                  <div class="us-media-meta" style="padding-top:0;">
                    <span data-up-pct="${i}">${esc(statusTxt)}</span>
                  </div>
                  <div class="us-progress-bar"><div data-up-bar="${i}" style="width:${q.progress}%;"></div></div>
                  ${q.error ? `<p class="us-err" style="margin:0 8px 8px;font-size:11px;">${esc(q.error)}</p>` : ""}
                </div>`;
              })
              .join("")}
          </div>

          ${
            this.queue.length < 5 && !anyUploading
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                  <label class="us-btn us-btn--secondary" style="cursor:pointer;min-height:36px;">
                    + Add More Photos/Videos
                    <input type="file" data-pick-gallery multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" style="display:none;" />
                  </label>
                </div>`
              : ""
          }

          <div class="us-field">
            <label class="us-label" for="mem-cap">Caption (optional)</label>
            <textarea class="us-textarea" id="mem-cap" maxlength="200" placeholder="Write a note or story for this memory…">${esc(this.caption)}</textarea>
          </div>
          ${
            !auth
              ? `<div class="us-field">
                  <label class="us-label" for="mem-guest">Optional Name Attribution</label>
                  <input class="us-input" id="mem-guest" maxlength="60" value="${esc(this.guestName)}" placeholder="Shown if optional attribution is enabled" />
                </div>`
              : ""
          }

          <p class="us-label">Publishing &amp; Consent</p>
          <label class="us-check">
            <input type="checkbox" id="mem-c-pub" ${this.consentPublish ? "checked" : ""} />
            <span><strong>Mandatory Publish Permission:</strong> I confirm I have permission from everyone shown to share these items on the UNVI 2K26 Memory Wall.</span>
          </label>
          ${
            auth
              ? needsMemberConsentSync
                ? `<label class="us-check">
                    <input type="checkbox" id="mem-c-member-share" ${this.enableMemberSharing ? "checked" : ""} />
                    <span><strong>Gallery Sharing Consent:</strong> Turn on Fest &amp; Common Gallery sharing on my member profile so these uploads can publish.</span>
                  </label>`
                : ""
              : `<label class="us-check">
                  <input type="checkbox" id="mem-c-attr" ${this.consentAttribution ? "checked" : ""} />
                  <span><strong>Optional Credit Attribution:</strong> Display my optional name alongside these uploads.</span>
                </label>`
          }

          <p class="us-err" data-mem-err role="alert">${esc(this.errorBanner)}</p>
          <div style="display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;margin-top:12px;">
            <button type="button" class="us-btn us-btn--secondary" data-prev-back ${anyUploading ? "disabled" : ""}>BACK</button>
            <button type="button" class="us-btn" data-mem-upload ${!this.queue.length || anyUploading ? "disabled" : ""}>${
              hasFailures ? "Retry Failed Upload" : "UPLOAD MEMORY"
            }</button>
          </div>
        </div>
      `;
    } else {
      body = `
        <div class="us-stagger" style="text-align:center;padding:18px 0;">
          <p class="us-panel-kicker">Backend Confirmed</p>
          <h3 style="font-family:var(--us-font-display);font-size:26px;margin:6px 0 8px;">Memory Added to Archive</h3>
          <p style="font-size:13.5px;color:var(--us-beige);margin:0 0 20px;">
            ${this.lastUploadedCount} item${this.lastUploadedCount === 1 ? "" : "s"} verified by the server and published to the Memory Wall${auth ? " and My Memories" : ""}.
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="us-btn" data-done-wall>Memory Wall</button>
            ${auth ? `<button type="button" class="us-btn us-btn--secondary" data-done-mm>MY MEMORIES</button>` : ""}
            <button type="button" class="us-btn us-btn--secondary" data-done-more>ADD MEMORY</button>
            <button type="button" class="us-btn us-btn--secondary" data-close-panel>CLOSE</button>
          </div>
        </div>
      `;
    }

    panelEl.innerHTML = `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">Memory Capture &amp; Archive</p>
          <h2 class="us-panel-title">${this.view === "camera" ? "TAKE PHOTO / VIDEO" : this.view === "preview" ? "PREVIEW" : "ADD MEMORY"}</h2>
        </div>
        <button type="button" class="us-close-btn" data-close-panel aria-label="Close">CLOSE</button>
      </div>
      ${body}
    `;

    this.bindEvents(panelEl);
    if (this.view === "camera" && !this.cameraError && this.stream) {
      const vid = panelEl.querySelector("[data-cam-video]") as HTMLVideoElement | null;
      if (vid && vid.srcObject !== this.stream) {
        vid.srcObject = this.stream;
        vid.play().catch(() => {});
      }
    }
  }

  private async openCameraStream(panelEl: HTMLElement): Promise<void> {
    this.stopCamera();
    this.cameraError = "";
    this.cameraOpening = true;
    this.view = "camera";
    this.render(panelEl);

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      this.cameraOpening = false;
      this.cameraError = "Live camera capture is unavailable in this browser context. Please choose photos or videos from your gallery.";
      this.render(panelEl);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: this.facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      this.stream = stream;
      this.cameraOpening = false;
      this.render(panelEl);
    } catch (err) {
      this.cameraOpening = false;
      const name = err instanceof DOMException ? err.name : "";
      this.cameraError =
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "Camera permission was denied. Allow camera access in your browser settings or use CHOOSE FROM GALLERY."
          : "No active camera device could be opened here. Use CHOOSE FROM GALLERY instead.";
      this.render(panelEl);
    }
  }

  private captureStillFromStream(panelEl: HTMLElement): void {
    const vid = panelEl.querySelector("[data-cam-video]") as HTMLVideoElement | null;
    if (!vid || !vid.videoWidth || !vid.videoHeight) {
      this.cb.onToast("Camera frame is still warming up — try again in a moment.");
      return;
    }
    const c = document.createElement("canvas");
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) {
          this.cb.onToast("Could not capture image frame.");
          return;
        }
        const file = new File([blob], `unvi-capture-${Date.now()}.jpg`, { type: "image/jpeg" });
        this.addFiles([file]);
        this.stopCamera();
        this.view = "preview";
        this.cb.onPlayUi("confirm");
        this.render(panelEl);
      },
      "image/jpeg",
      0.92,
    );
  }

  private toggleVideoRecording(panelEl: HTMLElement): void {
    if (!this.stream) return;
    if (this.isRecording && this.recorder) {
      this.recorder.stop();
      return;
    }
    const mime = pickSupportedRecorderMime();
    if (!mime) {
      this.cb.onToast("Video recording is not supported by this browser.");
      return;
    }
    this.recordedChunks = [];
    const rec = new MediaRecorder(this.stream, { mimeType: mime });
    this.recorder = rec;
    this.isRecording = true;
    this.recordStartedMs = Date.now();
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
    };
    rec.onstop = () => {
      window.clearInterval(this.recordTimerId);
      this.recordTimerId = 0;
      this.isRecording = false;
      const ext = mime.includes("mp4") ? "mp4" : "webm";
      const outType = mime.split(";")[0] || "video/webm";
      const blob = new Blob(this.recordedChunks, { type: outType });
      this.recordedChunks = [];
      if (blob.size > 0) {
        const file = new File([blob], `unvi-video-${Date.now()}.${ext}`, { type: outType });
        this.addFiles([file]);
        this.stopCamera();
        this.view = "preview";
        this.cb.onPlayUi("confirm");
        this.render(panelEl);
      }
    };
    rec.start(250);
    this.render(panelEl);
    this.recordTimerId = window.setInterval(() => {
      const el = panelEl.querySelector("[data-rec-timer]");
      if (!el) return;
      const sec = Math.max(0, Math.floor((Date.now() - this.recordStartedMs) / 1000));
      el.textContent = `REC ${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
    }, 300);
  }

  private bindEvents(panelEl: HTMLElement): void {
    panelEl.querySelectorAll("[data-close-panel]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.stopCamera();
        this.cb.onClose();
      }),
    );

    panelEl.querySelector("[data-open-camera]")?.addEventListener("click", () => {
      this.openCameraStream(panelEl);
    });

    panelEl.querySelector("[data-cam-retry]")?.addEventListener("click", () => {
      this.openCameraStream(panelEl);
    });

    panelEl.querySelector("[data-cam-back]")?.addEventListener("click", () => {
      this.stopCamera();
      this.view = "entry";
      this.render(panelEl);
    });

    panelEl.querySelector("[data-cam-flip]")?.addEventListener("click", () => {
      this.facingMode = this.facingMode === "environment" ? "user" : "environment";
      this.openCameraStream(panelEl);
    });

    panelEl.querySelector("[data-cam-snap]")?.addEventListener("click", () => {
      this.captureStillFromStream(panelEl);
    });

    panelEl.querySelector("[data-cam-rec]")?.addEventListener("click", () => {
      this.toggleVideoRecording(panelEl);
    });

    panelEl.querySelectorAll("[data-pick-gallery]").forEach((inp) =>
      inp.addEventListener("change", (e) => {
        const files = (e.currentTarget as HTMLInputElement).files;
        if (!files || !files.length) return;
        this.stopCamera();
        this.addFiles(files);
        if (this.queue.length) this.view = "preview";
        this.render(panelEl);
      }),
    );

    panelEl.querySelectorAll("[data-rm-q]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.removeQueueItem(Number((btn as HTMLElement).dataset.rmQ));
        this.render(panelEl);
      }),
    );

    panelEl.querySelectorAll("[data-rm-prev]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.removeQueueItem(Number((btn as HTMLElement).dataset.rmPrev));
        if (!this.queue.length) this.view = "entry";
        this.render(panelEl);
      }),
    );

    panelEl.querySelector("[data-go-preview]")?.addEventListener("click", () => {
      if (!this.queue.length) return;
      this.view = "preview";
      this.render(panelEl);
    });

    panelEl.querySelector("[data-prev-back]")?.addEventListener("click", () => {
      this.syncPreviewInputs(panelEl);
      this.view = "entry";
      this.render(panelEl);
    });

    panelEl.querySelector("[data-mem-upload]")?.addEventListener("click", () => {
      this.runBatchUpload(panelEl);
    });

    panelEl.querySelector("[data-done-wall]")?.addEventListener("click", () => {
      this.cb.onOpenPanel(SystemPanel.MemoryWall);
    });
    panelEl.querySelector("[data-done-mm]")?.addEventListener("click", () => {
      this.cb.onOpenPanel(SystemPanel.MyMemories);
    });
    panelEl.querySelector("[data-done-more]")?.addEventListener("click", () => {
      this.clearQueue();
      this.view = "entry";
      this.render(panelEl);
    });
  }

  private syncPreviewInputs(panelEl: HTMLElement): void {
    const capEl = panelEl.querySelector("#mem-cap") as HTMLTextAreaElement | null;
    if (capEl) this.caption = capEl.value.trim();
    const guestEl = panelEl.querySelector("#mem-guest") as HTMLInputElement | null;
    if (guestEl) this.guestName = guestEl.value.trim();
    const pubEl = panelEl.querySelector("#mem-c-pub") as HTMLInputElement | null;
    if (pubEl) this.consentPublish = pubEl.checked;
    const attrEl = panelEl.querySelector("#mem-c-attr") as HTMLInputElement | null;
    if (attrEl) this.consentAttribution = attrEl.checked;
    const memShareEl = panelEl.querySelector("#mem-c-member-share") as HTMLInputElement | null;
    if (memShareEl) this.enableMemberSharing = memShareEl.checked;
  }

  private async runBatchUpload(panelEl: HTMLElement): Promise<void> {
    this.syncPreviewInputs(panelEl);
    if (!this.consentPublish) {
      this.errorBanner = "Please confirm publishing permission before uploading.";
      this.render(panelEl);
      return;
    }

    const auth = unviStore.state.auth;
    if (auth && (!auth.consents?.common_gallery || !auth.consents?.gallery)) {
      if (!this.enableMemberSharing) {
        this.errorBanner = "Enable gallery sharing consent to publish under your member profile.";
        this.render(panelEl);
        return;
      }
      try {
        await updateParticipantConsents(auth.participantCode, auth.manageToken, {
          gallery: true,
          common_gallery: true,
        });
        unviStore.setAuth({
          ...auth,
          consents: {
            gallery: true,
            common_gallery: true,
            group: Boolean(auth.consents?.group),
            social: Boolean(auth.consents?.social),
            directory: Boolean(auth.consents?.directory),
          },
        });
      } catch (err) {
        this.errorBanner = err instanceof Error ? err.message : "Could not update sharing consent.";
        this.render(panelEl);
        return;
      }
    }

    const pending = getFilesNeedingUpload(this.queue) as QueuedMemory[];
    if (!pending.length) return;

    this.errorBanner = "";
    for (const q of pending) {
      q.status = "uploading";
      q.progress = 0;
      q.error = undefined;
    }
    this.render(panelEl);

    try {
      const credit = this.consentAttribution ? this.guestName : "";
      const files = pending.map((p) => p.file);

      const pre = auth
        ? await presignParticipantUpload("gallery", auth.participantCode, auth.manageToken, files, this.caption)
        : await prepareCommunityUpload(files, this.caption, credit, this.consentPublish);

      for (let idx = 0; idx < pending.length; idx++) {
        const entry = pending[idx];
        const up = pre.uploads[idx];
        const qIndex = this.queue.indexOf(entry);
        try {
          await uploadFileToSignedUrl(up.upload_url, entry.file, up.headers, (pct) => {
            entry.progress = pct;
            const pctEl = panelEl.querySelector(`[data-up-pct="${qIndex}"]`);
            const barEl = panelEl.querySelector(`[data-up-bar="${qIndex}"]`) as HTMLElement | null;
            if (pctEl) pctEl.textContent = `${pct}%`;
            if (barEl) barEl.style.width = `${pct}%`;
          });
          entry.status = "uploaded";
          entry.intentId = up.intent_id;
          entry.progress = 100;
        } catch (fileErr) {
          entry.status = "error";
          entry.error = fileErr instanceof Error ? fileErr.message : "Upload interrupted.";
        }
      }

      const stillFailed = getFilesNeedingUpload(this.queue);
      if (stillFailed.length > 0) {
        this.errorBanner = `${stillFailed.length} item(s) failed to upload. Tap "Retry Failed Upload" to upload only the remaining item(s).`;
        this.render(panelEl);
        return;
      }

      const allIntentIds = this.queue.map((q) => q.intentId!).filter(Boolean);
      if (auth) {
        await confirmParticipantUploads(auth.participantCode, auth.manageToken, allIntentIds);
      } else {
        await confirmCommunityUpload(allIntentIds);
      }

      this.lastUploadedCount = this.queue.length;
      this.clearQueue();
      this.view = "done";
      unviStore.completeObjective("share_memory");
      this.cb.onPlayUi("confirm");
      this.cb.onMemoryPlaced();
      this.cb.onRefreshWall();
      this.render(panelEl);
    } catch (err) {
      for (const p of pending) {
        if (p.status === "uploading") p.status = "error";
      }
      this.errorBanner = err instanceof Error ? err.message : "Upload failed. Please retry.";
      this.render(panelEl);
    }
  }
}
