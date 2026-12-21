/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Strongly typed state, districts, interactions, system panels, telemetry.
   ========================================================================== */

export enum QualityTier {
  Auto = "auto",
  Performance = "performance",
  Balanced = "balanced",
  Quality = "quality",
}

export enum GameState {
  Boot = "BOOT",
  Loading = "LOADING",
  Title = "TITLE",
  Playing = "PLAYING",
  Interacting = "INTERACTING",
  Paused = "PAUSED",
  Transitioning = "TRANSITIONING",
  Error = "ERROR",
}

export enum GameMode {
  Loading = "loading",
  Opening = "opening",
  Playing = "playing",
}

export type InputMode = "touch" | "desktop";

export enum SystemPanel {
  None = "none",
  Status = "status",
  Map = "map",
  Objectives = "objectives",
  Registration = "registration",
  AddMemory = "add_memory",
  MemoryWall = "memory_wall",
  MemoryDetail = "memory_detail",
  MyMemories = "my_memories",
  Certificate = "certificate",
  DistrictInfo = "district_info",
  Pause = "pause",
}

export enum LocomotionState {
  Idle = "idle",
  Start = "start",
  Walk = "walk",
  Run = "run",
  Stop = "stop",
  Turn = "turn",
  Jump = "jump",
  Fall = "fall",
  Land = "land",
  Interact = "interact",
  Crouch = "crouch",
}

export type DistrictId =
  | "arrival_plaza"
  | "memory_wall"
  | "memory_museum"
  | "benz_circle"
  | "ht_line"
  | "novotel"
  | "edupugallu";

export interface DistrictDef {
  id: DistrictId;
  name: string;
  tagline: string;
  description: string;
  colorHex: string;
  center: { x: number; z: number };
  radius: number;
  spawn: { x: number; z: number; yaw: number };
  mapLabel: string;
}

export interface InteractableDef {
  id: string;
  kind:
    | "memory_wall_frame"
    | "memory_wall_plaque"
    | "registration_board"
    | "museum_exhibit"
    | "district_pylon"
    | "add_memory_kiosk"
    | "npc_guide";
  label: string;
  actionText: string;
  openNoun?: string;
  subtitle?: string;
  owningPanel: SystemPanel;
  position: { x: number; y: number; z: number };
  facingYaw?: number;
  radius: number;
  exhibitIndex?: number;
  districtId?: DistrictId;
}

export interface GalleryMediaItem {
  id: string;
  media_id?: string;
  media_url?: string;
  photo_url?: string;
  media_type: "photo" | "video";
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
  like_count: number;
  liked?: boolean;
  category: "gallery_photo" | "fest_photo" | "gallery_video" | "fest_video" | "portrait" | "staff";
  aspectRatio?: number;
}

export interface AuthProfile {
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

export interface AudioMixerSettings {
  muted: boolean;
  master: number;
  ambience: number;
  music: number;
  sfx: number;
}

export interface UserSettings {
  quality: QualityTier;
  cameraSensitivity: number; // 1.25 default (+25% baseline over v1)
  reducedMotion: boolean;
  showPerfHud: boolean;
  rotatedLandscapeFallback: boolean;
  audio: AudioMixerSettings;
}

export interface ExplorationObjective {
  id: string;
  title: string;
  detail: string;
  completed: boolean;
}

export interface PublicStats {
  students: number;
  staff: number;
  total: number;
  campuses: Record<string, number>;
}

export interface EngineTelemetry {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
  devDpr: number;
  bufW: number;
  bufH: number;
  cssW: number;
  cssH: number;
  adaptiveScale: number;
  isSoftwareGl: boolean;
  playerX: number;
  playerY: number;
  playerZ: number;
  playerSpeed: number;
  playerYaw: number;
  locomotion: LocomotionState;
  animClip: string;
  animTimeScale: number;
  grounded: boolean;
  isSprinting: boolean;
  surface: "stone" | "marble" | "grass" | "asphalt" | "wood";
  district: DistrictId;
}

export interface UnviAppState {
  gameState: GameState;
  mode: GameMode;
  inputMode: InputMode;
  errorMessage: string | null;
  loadingProgress: number;
  loadingMessage: string;
  activePanel: SystemPanel;
  memoryDetailReturnTo: SystemPanel;
  panelPayload?: Record<string, unknown> | null;
  isSprinting: boolean; // Persistent TOGGLE state
  currentDistrict: DistrictId;
  discoveredDistricts: DistrictId[];
  nearestInteractable: InteractableDef | null;
  exhibitItems: GalleryMediaItem[];
  activeExhibitIndex: number;
  stats: PublicStats;
  auth: AuthProfile | null;
  tutorialDismissed: boolean;
  orientationBannerDismissed: boolean;
  objectives: ExplorationObjective[];
  settings: UserSettings;
  telemetry: EngineTelemetry;
}
