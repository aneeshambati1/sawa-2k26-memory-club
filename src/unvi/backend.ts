/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Real Backend Client talking directly to preserved /api/* endpoints.
   Zero mock accounts, zero fake uploads.
   ========================================================================== */

import { getVisitorKey } from "./state";
import { GalleryMediaItem, PublicStats } from "./types";

const API_BASE = "/api";

export interface BackendError extends Error {
  status?: number;
}

async function postJson<T = Record<string, unknown>>(
  route: string,
  payload: Record<string, unknown>,
  timeoutMs = 20000,
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: "Unexpected response from server." };
    }
    if (!res.ok) {
      const err = new Error(String(data.error || `Request failed (${res.status}).`)) as BackendError;
      err.status = res.status;
      throw err;
    }
    return data as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("The server took too long to respond. Please try again.");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface RegisterPayload {
  name: string;
  participant_type: "Student" | "Staff";
  campus: string;
  level?: string | null;
  stream?: string | null;
  cohort?: string | null;
  role?: string | null;
  department?: string | null;
  instagram?: string | null;
  memory_password: string;
  consent_participation: boolean;
  consent_gallery: boolean;
  consent_common_gallery: boolean;
  consent_group: boolean;
  consent_social: boolean;
  consent_directory: boolean;
  form_seconds: number;
  website?: string;
}

export async function registerParticipant(payload: RegisterPayload) {
  return postJson<{
    success: boolean;
    participant_code: string;
    manage_token: string;
    identity: { title: string; message: string };
    message: string;
  }>("register-participant", payload as unknown as Record<string, unknown>);
}

export async function signInWithPin(participantCode: string, pin: string) {
  return postJson<{ success: boolean; manage_token: string }>("manage-participant", {
    action: "authenticate",
    participant_code: participantCode.trim().toUpperCase(),
    password: pin.trim(),
  });
}

export async function lookupParticipant(participantCode: string, manageToken: string) {
  return postJson<{
    success: boolean;
    profile: {
      participant_code: string;
      participant_type: "Student" | "Staff";
      name: string;
      campus: string;
      level: string | null;
      stream: string | null;
      batch: string | null;
      role: string | null;
      department: string | null;
      instagram: string | null;
      has_password: boolean;
      identity: { title: string; message: string };
      consents: {
        gallery: boolean;
        common_gallery: boolean;
        group: boolean;
        social: boolean;
        directory: boolean;
      };
      under_18: boolean;
      status: string;
      created_at: string;
    };
    portrait: {
      media_id: string;
      media_type: "photo" | "video";
      moderation_status: string;
      photo_url: string | null;
      uploaded_at: string;
    } | null;
    storage: {
      bytes_used: number;
      file_count: number;
      quota_bytes: number;
      max_files_per_batch: number;
      max_photo_bytes: number;
      max_video_bytes: number;
    };
    gallery_counts: { approved: number; pending: number };
  }>("manage-participant", {
    action: "my_memories",
    participant_code: participantCode.trim().toUpperCase(),
    manage_token: manageToken.trim(),
  });
}

export async function fetchCertificateData(participantCode: string, manageToken: string) {
  return postJson<{
    success: boolean;
    certificate: {
      name: string;
      registration_id: string;
      campus: string;
      participant_type: "Student" | "Staff";
      category: string;
      identity_title: string;
      registered_on: string;
      years: string;
      event: string;
    };
  }>("manage-participant", {
    action: "certificate",
    participant_code: participantCode,
    manage_token: manageToken,
  });
}

export async function updateParticipantConsents(
  participantCode: string,
  manageToken: string,
  consents: Partial<{
    gallery: boolean;
    common_gallery: boolean;
    group: boolean;
    social: boolean;
    directory: boolean;
  }>,
) {
  return postJson<{
    success: boolean;
    consents: Record<string, boolean>;
    changed: number;
  }>("manage-participant", {
    action: "update_consents",
    participant_code: participantCode,
    manage_token: manageToken,
    consents,
  });
}

export async function listMyUploads(participantCode: string, manageToken: string) {
  return postJson<{
    success: boolean;
    items: Array<{
      media_id: string;
      purpose: string;
      media_type: "photo" | "video";
      moderation_status: string;
      caption: string | null;
      created_at: string;
      size_bytes: number;
      media_url: string | null;
    }>;
    usage: { bytes_used: number; file_count: number; quota_bytes: number };
  }>("upload-photo", {
    action: "list_mine",
    participant_code: participantCode,
    manage_token: manageToken,
  });
}

export async function removeMyMedia(participantCode: string, manageToken: string, mediaId: string) {
  return postJson<{ success: boolean }>("upload-photo", {
    action: "remove_media",
    participant_code: participantCode,
    manage_token: manageToken,
    media_id: mediaId,
  });
}

export async function fetchPublicStats(): Promise<{ success: boolean; stats: PublicStats }> {
  return postJson("public-gallery", { type: "stats" });
}

export async function fetchGallerySection(
  type: "gallery_photos" | "gallery_videos" | "common" | "staff" | "fest_photos" | "fest_videos",
  limit = 24,
  offset = 0,
) {
  return postJson<{
    success: boolean;
    items: Array<Record<string, unknown>>;
    next_offset: number;
    has_more: boolean;
  }>("public-gallery", {
    type,
    limit,
    offset,
    visitor_key: getVisitorKey(),
  });
}

export async function fetchApprovedMemoryItems(): Promise<GalleryMediaItem[]> {
  const categories: Array<{
    type: "gallery_photos" | "gallery_videos" | "common" | "staff" | "fest_photos" | "fest_videos";
    category: GalleryMediaItem["category"];
    defaultType: "photo" | "video";
  }> = [
    { type: "gallery_photos", category: "gallery_photo", defaultType: "photo" },
    { type: "fest_photos", category: "fest_photo", defaultType: "photo" },
    { type: "gallery_videos", category: "gallery_video", defaultType: "video" },
    { type: "fest_videos", category: "fest_video", defaultType: "video" },
    { type: "common", category: "portrait", defaultType: "photo" },
    { type: "staff", category: "staff", defaultType: "photo" },
  ];

  const items: GalleryMediaItem[] = [];
  const seen = new Set<string>();

  await Promise.all(
    categories.map(async (spec) => {
      let offset = 0;
      let hasMore = true;
      while (hasMore && offset < 120) {
        try {
          const res = await fetchGallerySection(spec.type, 30, offset);
          if (!res || !Array.isArray(res.items)) break;
          hasMore = Boolean(res.has_more);
          offset = res.next_offset || offset + 30;
          for (const raw of res.items) {
            const url = String(raw.media_url || raw.photo_url || "");
            const id = String(raw.media_id || url);
            if (!url || seen.has(id)) continue;
            seen.add(id);
            items.push({
              id,
              media_id: raw.media_id ? String(raw.media_id) : undefined,
              media_url: raw.media_url ? String(raw.media_url) : undefined,
              photo_url: raw.photo_url ? String(raw.photo_url) : undefined,
              media_type: raw.media_type === "video" ? "video" : spec.defaultType,
              mime_type: raw.mime_type ? String(raw.mime_type) : null,
              caption: raw.caption ? String(raw.caption) : null,
              contributor_name: raw.contributor_name
                ? String(raw.contributor_name)
                : raw.name
                  ? String(raw.name)
                  : null,
              name: raw.name ? String(raw.name) : null,
              campus: raw.campus ? String(raw.campus) : null,
              batch: raw.batch ? String(raw.batch) : null,
              level: raw.level ? String(raw.level) : null,
              stream: raw.stream ? String(raw.stream) : null,
              role: raw.role ? String(raw.role) : null,
              department: raw.department ? String(raw.department) : null,
              instagram: raw.instagram ? String(raw.instagram) : null,
              instagram_url: raw.instagram_url ? String(raw.instagram_url) : null,
              created_at: raw.created_at ? String(raw.created_at) : null,
              like_count: Number(raw.like_count || 0),
              liked: Boolean(raw.liked),
              category: spec.category,
            });
          }
          if (!res.items.length) break;
        } catch {
          break;
        }
      }
    }),
  );

  return items;
}

export type MemoryWallFilter = "all" | "photos" | "videos" | "portraits";

export function normalizeGalleryRawItem(
  raw: Record<string, unknown>,
  category: GalleryMediaItem["category"],
  defaultType: "photo" | "video",
): GalleryMediaItem | null {
  const url = String(raw.media_url || raw.photo_url || "");
  const id = String(raw.media_id || url);
  if (!url) return null;
  return {
    id,
    media_id: raw.media_id ? String(raw.media_id) : undefined,
    media_url: raw.media_url ? String(raw.media_url) : undefined,
    photo_url: raw.photo_url ? String(raw.photo_url) : undefined,
    media_type: raw.media_type === "video" ? "video" : defaultType,
    mime_type: raw.mime_type ? String(raw.mime_type) : null,
    caption: raw.caption ? String(raw.caption) : null,
    contributor_name: raw.contributor_name
      ? String(raw.contributor_name)
      : raw.name
        ? String(raw.name)
        : null,
    name: raw.name ? String(raw.name) : null,
    campus: raw.campus ? String(raw.campus) : null,
    batch: raw.batch ? String(raw.batch) : null,
    level: raw.level ? String(raw.level) : null,
    stream: raw.stream ? String(raw.stream) : null,
    role: raw.role ? String(raw.role) : null,
    department: raw.department ? String(raw.department) : null,
    instagram: raw.instagram ? String(raw.instagram) : null,
    instagram_url: raw.instagram_url ? String(raw.instagram_url) : null,
    created_at: raw.created_at ? String(raw.created_at) : null,
    like_count: Number(raw.like_count || 0),
    liked: Boolean(raw.liked),
    category,
  };
}

export async function fetchMemoryWallPage(
  filter: MemoryWallFilter,
  offset = 0,
  limit = 12,
): Promise<{ items: GalleryMediaItem[]; nextOffset: number; hasMore: boolean }> {
  const specs: Array<{
    type: "gallery_photos" | "gallery_videos" | "common" | "staff" | "fest_photos" | "fest_videos";
    category: GalleryMediaItem["category"];
    defaultType: "photo" | "video";
  }> =
    filter === "photos"
      ? [
          { type: "gallery_photos", category: "gallery_photo", defaultType: "photo" },
          { type: "fest_photos", category: "fest_photo", defaultType: "photo" },
        ]
      : filter === "videos"
        ? [
            { type: "gallery_videos", category: "gallery_video", defaultType: "video" },
            { type: "fest_videos", category: "fest_video", defaultType: "video" },
          ]
        : filter === "portraits"
          ? [
              { type: "common", category: "portrait", defaultType: "photo" },
              { type: "staff", category: "staff", defaultType: "photo" },
            ]
          : [
              { type: "gallery_photos", category: "gallery_photo", defaultType: "photo" },
              { type: "fest_photos", category: "fest_photo", defaultType: "photo" },
              { type: "gallery_videos", category: "gallery_video", defaultType: "video" },
              { type: "fest_videos", category: "fest_video", defaultType: "video" },
              { type: "common", category: "portrait", defaultType: "photo" },
              { type: "staff", category: "staff", defaultType: "photo" },
            ];

  const perSourceLimit = Math.max(4, Math.ceil(limit / Math.max(1, specs.length)) + 2);
  const perSourceOffset = Math.floor(offset / Math.max(1, specs.length));

  const settled = await Promise.allSettled(
    specs.map((s) => fetchGallerySection(s.type, perSourceLimit, perSourceOffset)),
  );

  const items: GalleryMediaItem[] = [];
  const seen = new Set<string>();
  let anyMore = false;
  let totalAdvanced = 0;

  settled.forEach((res, idx) => {
    if (res.status !== "fulfilled") return;
    if (res.value.has_more) anyMore = true;
    totalAdvanced += res.value.items.length;
    const sp = specs[idx];
    for (const raw of res.value.items) {
      const normalized = normalizeGalleryRawItem(raw, sp.category, sp.defaultType);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      items.push(normalized);
    }
  });

  return {
    items,
    nextOffset: offset + Math.max(perSourceLimit * specs.length, totalAdvanced),
    hasMore: anyMore,
  };
}

export async function likeMedia(mediaId: string) {
  return postJson<{ success: boolean; media_id: string; like_count: number; liked: boolean }>(
    "public-gallery",
    { action: "like", media_id: mediaId, visitor_key: getVisitorKey() },
  );
}

export async function reportMedia(mediaId: string, reason: string, details?: string) {
  return postJson<{ success: boolean; message: string }>("public-gallery", {
    action: "report",
    media_id: mediaId,
    reason,
    details: details || undefined,
    visitor_key: getVisitorKey(),
  });
}

export function uploadFileToSignedUrl(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress?: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    for (const [k, v] of Object.entries(headers || {})) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    xhr.send(file);
  });
}

export async function presignParticipantUpload(
  kind: "portrait" | "gallery",
  participantCode: string,
  manageToken: string,
  files: File[],
  caption?: string,
) {
  return postJson<{
    success: boolean;
    batch_id: string | null;
    uploads: Array<{
      intent_id: string;
      media_id: string;
      upload_url: string;
      headers: Record<string, string>;
      file_name: string;
    }>;
  }>("presign-upload", {
    upload_kind: kind,
    participant_code: participantCode,
    manage_token: manageToken,
    caption: caption || undefined,
    files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
  });
}

export async function confirmParticipantUploads(
  participantCode: string,
  manageToken: string,
  intentIds: string[],
) {
  return postJson<{ success: boolean; accepted: number; message: string }>("upload-photo", {
    action: "confirm_uploads",
    participant_code: participantCode,
    manage_token: manageToken,
    intent_ids: intentIds,
  });
}

export async function prepareCommunityUpload(
  files: File[],
  caption: string,
  name: string,
  consentToPublish: boolean,
) {
  return postJson<{
    success: boolean;
    batch_id: string;
    uploads: Array<{
      intent_id: string;
      media_id: string;
      upload_url: string;
      headers: Record<string, string>;
      file_name: string;
    }>;
  }>("community-upload", {
    action: "prepare",
    consent_to_publish: consentToPublish,
    caption: caption || undefined,
    name: name || undefined,
    files: files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
  });
}

export async function confirmCommunityUpload(intentIds: string[]) {
  return postJson<{ success: boolean; accepted: number; message: string }>("community-upload", {
    action: "confirm",
    intent_ids: intentIds,
  });
}
