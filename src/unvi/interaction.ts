/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Unified Single-Interaction Registry Helpers, Device-Specific Prompt Rules,
   Incremental Gallery Pagination & Partial-Failure Batch Upload State.
   (Pure logic — unit tested directly via node:test)
   ========================================================================== */

import { GalleryMediaItem, InputMode, InteractableDef, SystemPanel } from "./types";

export interface PromptDisplay {
  badge: string;
  title: string;
  subtitle: string;
}

/**
 * Picks at most one unambiguous nearby interactable.
 * Returns null immediately if any panel/modal/notebook is currently open.
 * Uses Euclidean XZ proximity plus a gentle facing-direction bias for adjacent wall frames.
 */
export function selectNearestInteractable(
  playerPos: { x: number; z: number },
  playerYaw: number,
  interactables: ReadonlyArray<InteractableDef>,
  panelOpen: boolean,
): InteractableDef | null {
  if (panelOpen || !interactables.length) return null;

  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);

  let best: InteractableDef | null = null;
  let bestScore = Infinity;

  for (const it of interactables) {
    const dx = it.position.x - playerPos.x;
    const dz = it.position.z - playerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > it.radius) continue;

    // Slight tie-breaker preferring what the character is actually facing, without rejecting side targets
    let alignBonus = 0;
    if (dist > 0.25) {
      const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ; // -1..+1
      alignBonus = (1 - dot) * 0.28;
    }

    // Dedicated kiosks/boards slightly prioritized over nearby decorative frames inside tight overlap
    const kindBonus =
      it.kind === "registration_board" || it.kind === "add_memory_kiosk" || it.kind === "memory_wall_plaque"
        ? -0.22
        : 0;

    const score = dist + alignBonus + kindBonus;
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }

  return best;
}

/**
 * Strictly renders ONE device-specific contextual cue (never desktop + touch simultaneously).
 */
export function formatInteractionPrompt(
  interactable: InteractableDef,
  inputMode: InputMode,
): PromptDisplay {
  const isTouch = inputMode === "touch";
  const isOpenStyle =
    interactable.owningPanel === SystemPanel.MemoryWall ||
    interactable.owningPanel === SystemPanel.MemoryDetail ||
    interactable.owningPanel === SystemPanel.Registration;

  return {
    badge: isTouch ? "TAP" : "E",
    title: isTouch ? (isOpenStyle ? "TAP TO OPEN" : "TAP TO INTERACT") : "PRESS E TO INTERACT",
    subtitle: interactable.label,
  };
}

/**
 * Deduplicating incremental gallery merger preserving order and avoiding duplicates on Load More.
 */
export function mergeGalleryItems(
  existing: ReadonlyArray<GalleryMediaItem>,
  incoming: ReadonlyArray<GalleryMediaItem>,
): GalleryMediaItem[] {
  const out = [...existing];
  const indexById = new Map<string, number>();
  existing.forEach((item, idx) => indexById.set(item.id, idx));

  for (const item of incoming) {
    const existingIdx = indexById.get(item.id);
    if (existingIdx !== undefined) {
      out[existingIdx] = { ...out[existingIdx], ...item };
    } else {
      indexById.set(item.id, out.length);
      out.push(item);
    }
  }
  return out;
}

export type UploadItemStatus = "ready" | "uploading" | "uploaded" | "error";

export interface UploadQueueEntry {
  key: string;
  file: File;
  status: UploadItemStatus;
  progress: number;
  error?: string;
}

/**
 * Filters an upload queue cleanly so retrying after a partial failure ONLY re-sends
 * pending/failed files and never duplicates already confirmed files.
 */
export function getFilesNeedingUpload(queue: ReadonlyArray<UploadQueueEntry>): UploadQueueEntry[] {
  return queue.filter((q) => q.status !== "uploaded");
}

/**
 * Validates registration/notebook required fields + consents without requesting phone/guardian identity.
 */
export function validateNotebookRegistration(input: {
  role: "Student" | "Staff";
  name: string;
  campus: string;
  level?: string;
  stream?: string;
  cohort?: string;
  staffRole?: string;
  pin: string;
  instagram?: string;
  consentParticipation: boolean;
  consentSocial: boolean;
}): string | null {
  if (!input.name.trim()) return "Please write your full name in the notebook.";
  if (!input.campus) return "Please choose your campus.";
  if (input.role === "Student") {
    if (!input.level || !input.stream || !input.cohort) {
      return "Please select your student category, stream, and batch.";
    }
  } else if (!input.staffRole) {
    return "Please select your faculty or staff role.";
  }
  if (!/^\d{4}$/.test(input.pin.trim())) {
    return "Choose a 4-digit numeric Memory PIN.";
  }
  const ig = (input.instagram || "").trim().replace(/^@/, "");
  if (ig && !/^[A-Za-z0-9._]+$/.test(ig)) {
    return "Instagram handle may only contain letters, numbers, dots, and underscores.";
  }
  if (input.consentSocial && !ig) {
    return "Social attribution requires an Instagram handle, or turn that option off.";
  }
  if (!input.consentParticipation) {
    return "Please accept the participation agreement (including under-18 permission if applicable).";
  }
  return null;
}
