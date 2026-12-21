/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   World geometry coordinates, district registry, preserved backend constants.
   ========================================================================== */

import { DistrictDef, ExplorationObjective } from "./types";

/* ---------- Preserved backend enums (must match /api/* validation) ---------- */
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

export const REPORT_REASONS = [
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "not_me", label: "Not me / wrong person" },
  { value: "no_consent", label: "Missing consent / privacy" },
  { value: "spam", label: "Spam or duplicate" },
  { value: "other", label: "Other issue" },
] as const;

/* ---------- Movement tuning (user requested ~3.5 m/s walk, ~6.0 m/s run) ---------- */
export const MOVEMENT = {
  walkSpeed: 3.55,
  runSpeed: 6.05,
  accelGround: 20.0,
  decelGround: 18.0,
  accelAir: 7.5,
  decelAir: 2.2,
  turnRate: 13.5,
  jumpSpeed: 6.9,
  gravity: 19.6,
  playerRadius: 0.42,
  worldBound: 92,
  baseCameraSensitivity: 1.25, // +25% over v1 default (1.0)
} as const;

/* ---------- Grand world layout (north = -Z, spawn looks straight at Memory Wall!) ---------- */
export const WORLD_POS = {
  spawn: { x: 0, y: 0, z: 28, yaw: 0 }, // yaw=0 looks along -Z straight at the Memory Wall!
  memoryWall: { x: 0, z: 0 },
  museumCenter: { x: 0, z: -30 },
  arrivalArch: { x: 0, z: 37 },
  fountain: { x: 0, z: 16.5 },
  registrationBoard: { x: -8.6, z: 18.8 },
  addMemoryKiosk: { x: 8.6, z: 18.8 },
} as const;

export const DISTRICTS: DistrictDef[] = [
  {
    id: "arrival_plaza",
    name: "Arrival Promenade",
    tagline: "Grand Heritage Entrance",
    description: "The ceremonial stone boulevard framing the sunlit reflecting fountain, registration desk, and direct sightline to the Memory Wall.",
    colorHex: "#D6BA8A",
    center: { x: 0, z: 25 },
    radius: 17,
    spawn: { x: 0, z: 27, yaw: 0 },
    mapLabel: "Arrival",
  },
  {
    id: "memory_wall",
    name: "The Memory Wall",
    tagline: "Central Landmark Colonnade",
    description: "A sweeping 28-metre curved travertine and champagne-bronze gallery monument holding approved photos and stories from across all four campuses.",
    colorHex: "#C98C98",
    center: { x: 0, z: 0 },
    radius: 16,
    spawn: { x: 0, z: 6.4, yaw: 0 },
    mapLabel: "Memory Wall",
  },
  {
    id: "memory_museum",
    name: "Memory Museum",
    tagline: "Glass & Sandstone Pavilion",
    description: "Walk directly beneath the colonnade arches into the sunlit marble exhibition hall housing curated portraits, fest films, and tributes.",
    colorHex: "#B46B7A",
    center: { x: 0, z: -30 },
    radius: 19,
    spawn: { x: 0, z: -16.5, yaw: 0 },
    mapLabel: "Museum",
  },
  {
    id: "benz_circle",
    name: "Benz Circle",
    tagline: "Academic Rotunda District",
    description: "West campus district crowned by the limestone Clock Rotunda, curved amphitheatre steps, and shaded stone arcades.",
    colorHex: "#7A3343",
    center: { x: -42, z: 2 },
    radius: 22,
    spawn: { x: -27.5, z: 5.2, yaw: Math.PI * 0.42 },
    mapLabel: "Benz Circle",
  },
  {
    id: "ht_line",
    name: "HT Line",
    tagline: "Innovation Terrace District",
    description: "East campus courtyard featuring terracotta masonry, cantilevered timber pergolas, engineering pavilions, and warm promenade lanterns.",
    colorHex: "#B5785B",
    center: { x: 42, z: 2 },
    radius: 22,
    spawn: { x: 27.5, z: 5.2, yaw: -Math.PI * 0.42 },
    mapLabel: "HT Line",
  },
  {
    id: "novotel",
    name: "Novotel",
    tagline: "Heritage Auditorium Gardens",
    description: "Northwest district showcasing the grand colonnaded Alumni Auditorium, tiered rose-garden beds, and serene reflecting pool.",
    colorHex: "#9F6575",
    center: { x: -34, z: -38 },
    radius: 22,
    spawn: { x: -20.5, z: -23.5, yaw: Math.PI * 0.25 },
    mapLabel: "Novotel",
  },
  {
    id: "edupugallu",
    name: "Edupugallu",
    tagline: "Library Cloister & Grove",
    description: "Northeast sanctuary uniting the sandstone Library Cloister, quiet stone fountain court, reading benches, and lantern-lit canopy grove.",
    colorHex: "#6E856B",
    center: { x: 34, z: -38 },
    radius: 22,
    spawn: { x: 20.5, z: -23.5, yaw: -Math.PI * 0.25 },
    mapLabel: "Edupugallu",
  },
];

export const DISTRICT_MAP: Record<string, DistrictDef> = Object.fromEntries(
  DISTRICTS.map((d) => [d.id, d]),
);

export const INITIAL_OBJECTIVES: ExplorationObjective[] = [
  {
    id: "visit_wall",
    title: "Stand before the Memory Wall",
    detail: "Walk north down the promenade to reach the central colonnade.",
    completed: false,
  },
  {
    id: "visit_museum",
    title: "Enter the Memory Museum",
    detail: "Pass beneath the central arch into the glass exhibition pavilion.",
    completed: false,
  },
  {
    id: "discover_districts",
    title: "Explore all four campus districts",
    detail: "Visit Benz Circle, HT Line, Novotel, and Edupugallu.",
    completed: false,
  },
  {
    id: "register_or_signin",
    title: "Claim your Memory Club ID",
    detail: "Open the Registration Board on the west side of the fountain plaza.",
    completed: false,
  },
  {
    id: "share_memory",
    title: "Contribute a Memory",
    detail: "Add a photo or video at the Memory Kiosk or from the status menu.",
    completed: false,
  },
];
