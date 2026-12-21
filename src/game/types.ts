/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Shared types, enums, constants, and canonical world-coordinate layout.
   ========================================================================== */

export enum GameLevel {
  Campus = "campus",
  Museum = "museum",
}

export enum AnimState {
  WakeUp = "wake_up",
  StandUp = "stand_up",
  Idle = "idle",
  Walk = "walk",
  Run = "run",
  StartRun = "start_run",
  StopRun = "stop_run",
  Turn = "turn",
  Jump = "jump",
  Fall = "fall",
  Land = "land",
  Interact = "interact",
  Inspect = "inspect",
}

export enum QualityPreset {
  Auto = "auto",
  Performance = "performance",
  Balanced = "balanced",
  Quality = "quality",
}

export enum UIFocus {
  Title = "title",
  None = "none",
  Cinematic = "cinematic",
  Board = "board",
  Exhibit = "exhibit",
  Upload = "upload",
  MyMemories = "my_memories",
  Map = "map",
  Pause = "pause",
  Admin = "admin",
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SavedTransform {
  x: number;
  y: number;
  z: number;
  yaw: number;
  camYaw: number;
  camPitch: number;
}

export interface CampusLandmark {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  x: number;
  z: number;
  doorX: number;
  doorZ: number;
  facingYaw: number;
  footprintW: number;
  footprintD: number;
  color: string;
  architecturalStyle: string;
}

export interface InteractionTarget {
  id: string;
  kind: "board" | "portal_museum" | "portal_campus" | "building" | "exhibit" | "upload_kiosk";
  label: string;
  hint: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  data?: Record<string, unknown>;
}

export interface AuthSession {
  participantCode: string;
  manageToken: string;
  participantType: "Student" | "Staff";
  name: string;
  campus: string;
  identityTitle?: string;
  identityMessage?: string;
  level?: string | null;
  stream?: string | null;
  batch?: string | null;
  role?: string | null;
  department?: string | null;
  instagram?: string | null;
  consents?: {
    gallery: boolean;
    common_gallery: boolean;
    group: boolean;
    social: boolean;
    directory: boolean;
  };
}

export interface GalleryMediaItem {
  id: string;
  media_id?: string;
  media_url?: string;
  photo_url?: string;
  media_type?: "photo" | "video";
  mime_type?: string | null;
  caption?: string | null;
  contributor_name?: string | null;
  name?: string | null;
  campus?: string | null;
  batch?: string | null;
  level?: string | null;
  stream?: string | null;
  role?: string | null;
  department?: string | null;
  instagram?: string | null;
  instagram_url?: string | null;
  created_at?: string | null;
  like_count?: number;
  liked?: boolean;
  category: "portrait" | "staff" | "gallery_photo" | "gallery_video" | "fest_photo" | "fest_video";
}

export interface AudioSettings {
  master: number;
  music: number;
  environment: number;
  ui: number;
  muted: boolean;
}

export interface UserSettings {
  quality: QualityPreset;
  cameraSensitivity: number;
  reducedMotion: boolean;
  showDebug: boolean;
  showControlsHint: boolean;
  hasSeenIntro: boolean;
  hasSeenTutorial: boolean;
  audio: AudioSettings;
}

export interface PhysicsTelemetry {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  sprinting: boolean;
  animState: AnimState;
  surface: "stone" | "grass" | "marble";
  contacts: number;
  fps: number;
  stepMs: number;
  renderMs: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
  devDpr: number;
  bufW: number;
  bufH: number;
  cssW: number;
  cssH: number;
  animClip: string;
  animTimeScale: number;
  colliders: number;
}

export interface GameStateSnapshot {
  level: GameLevel;
  playerPos: Vec3;
  playerYaw: number;
  playerVel: Vec3;
  grounded: boolean;
  sprinting: boolean;
  animState: AnimState;
  interactionTarget: InteractionTarget | null;
  isInteracting: boolean;
  uiFocus: UIFocus;
  activeExhibitIndex: number;
  exhibitItems: GalleryMediaItem[];
  auth: AuthSession | null;
  savedCampusTransform: SavedTransform | null;
  camYaw: number;
  camPitch: number;
  loadingProgress: number;
  loadingLabel: string;
  paused: boolean;
  locationLabel: string;
  settings: UserSettings;
  telemetry: PhysicsTelemetry;
  stats: { students: number; staff: number; total: number; campuses: Record<string, number> };
}

/* ---------- EXISTING PROJECT DATA VALUES (PRESERVED EXACTLY) ---------- */
export const CAMPUSES = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"] as const;
export const STAFF_ROLES = [
  "Teaching Faculty",
  "Management",
  "Administration",
  "Support Staff",
  "Other",
] as const;

export const COHORTS: Record<string, Record<string, string[]>> = {
  Junior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"],
  },
  Senior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"],
  },
  "Long Term": {
    MPC: ["MPC Long Term"],
    BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"],
  },
};

export const CODE_RE = /^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
export const TOKEN_RE = /^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/;

/* ---------- CANONICAL CAMPUS WORLD COORDINATES (Right-handed Y-up) ---------- */
export const WORLD_COORDS = {
  campusHalfExtent: 105,
  spawn: { x: 0, y: 0.0, z: 14.5, yaw: Math.PI }, // Facing -Z straight at the Notice Board
  board: { x: 0, y: 0, z: 4.5 },
  plazaCenter: { x: 0, y: 0, z: -12 },
  plazaRadius: 19,
  museumPortal: { x: 0, y: 0, z: -42 },
  museumSpawn: { x: 0, y: 0.0, z: 22.5, yaw: Math.PI }, // Facing -Z into Mansion Grand Hall
  museumReturnPortal: { x: 0, y: 0, z: -31.5 }, // Inside North Rotunda
  museumFrontPortal: { x: 0, y: 0, z: 26.5 }, // Outside Mansion Entrance
  uploadKiosk: { x: -13.5, y: 0, z: 6.5 },
} as const;

export const CAMPUS_LANDMARKS: CampusLandmark[] = [
  {
    id: "benz-circle",
    name: "Benz Circle",
    subtitle: "The Rotunda Hall",
    description: "Neoclassical Bath-stone rotunda with a ribbed copper dome, Corinthian portico, and marble atrium.",
    x: -60,
    z: -12,
    doorX: -46,
    doorZ: -12,
    facingYaw: Math.PI / 2,
    footprintW: 24,
    footprintD: 26,
    color: "#3F7368",
    architecturalStyle: "Neoclassical Rotunda",
  },
  {
    id: "ht-line",
    name: "HT Line",
    subtitle: "The Cloister Hall",
    description: "Collegiate Gothic hall with warm limestone tracery, pitched slate roofs, twin towers, and rose window.",
    x: 60,
    z: -12,
    doorX: 46,
    doorZ: -12,
    facingYaw: -Math.PI / 2,
    footprintW: 24,
    footprintD: 28,
    color: "#8B5E3C",
    architecturalStyle: "Collegiate Gothic",
  },
  {
    id: "novotel",
    name: "Novotel",
    subtitle: "The Senate House",
    description: "Grand Edwardian Senate House framing the ceremonial boulevard and entrance to the Memory Gallery.",
    x: 0,
    z: -74,
    doorX: 0,
    doorZ: -59,
    facingYaw: 0,
    footprintW: 36,
    footprintD: 24,
    color: "#2C4B6E",
    architecturalStyle: "Edwardian Baroque",
  },
  {
    id: "edupugallu",
    name: "Edupugallu",
    subtitle: "The Observatory Pavilion",
    description: "Sunlit ochre-stone conservatory and loggia library crowned with a glazed iron lantern roof.",
    x: 0,
    z: 58,
    doorX: 0,
    doorZ: 45,
    facingYaw: Math.PI,
    footprintW: 28,
    footprintD: 22,
    color: "#9A6F32",
    architecturalStyle: "Venetian Collegiate",
  },
];

export const MUSEUM_ROOMS = [
  { name: "Grand Reception Hall", x: 0, z: 4, w: 28, d: 22 },
  { name: "Portrait & People Wing", x: -24, z: 4, w: 20, d: 22 },
  { name: "Fest Chronicle & Video Hall", x: 24, z: 4, w: 20, d: 22 },
  { name: "North Rotunda", x: 0, z: -20, w: 24, d: 24 },
  { name: "Upper Mezzanine Gallery", x: 0, z: 4, y: 5.4, w: 28, d: 22 },
] as const;

export const REPORT_REASONS = [
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "not_me", label: "Incorrectly identifies me" },
  { value: "no_consent", label: "Shared without consent" },
  { value: "spam", label: "Spam or duplicate" },
  { value: "other", label: "Other concern" },
] as const;
