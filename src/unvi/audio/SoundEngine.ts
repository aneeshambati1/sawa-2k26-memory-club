/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Procedural Web Audio Soundscape:
   - Warm sunlit breeze & gentle fountain water ambience
   - Soft restrained harmonic campus pad
   - Surface-aware phase-locked footsteps (stone, marble, grass, asphalt)
   - Refined crystalline RPG system-panel arrival chimes & button clicks
   ========================================================================== */

import { AudioMixerSettings } from "../types";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private started = false;
  private settings: AudioMixerSettings = {
    muted: false,
    master: 0.72,
    ambience: 0.55,
    music: 0.36,
    sfx: 0.85,
  };

  unlock(): void {
    if (this.started) {
      this.ctx?.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.ambGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.ambGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.applySettings(this.settings);
      this.startAmbienceLoop();
      this.startHarmonicPad();
      this.started = true;
    } catch {
      /* ignore audio block */
    }
  }

  applySettings(s: AudioMixerSettings): void {
    this.settings = { ...s };
    if (!this.ctx || !this.masterGain || !this.ambGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(s.muted ? 0 : s.master, now, 0.05);
    this.ambGain.gain.setTargetAtTime(s.ambience * 0.14, now, 0.08);
    this.musicGain.gain.setTargetAtTime(s.music * 0.08, now, 0.15);
    this.sfxGain.gain.setTargetAtTime(s.sfx * 0.55, now, 0.05);
  }

  private startAmbienceLoop(): void {
    if (!this.ctx || !this.ambGain) return;
    const bufSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.4;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 540;
    filter.Q.value = 0.65;

    src.connect(filter);
    filter.connect(this.ambGain);
    src.start();
  }

  private startHarmonicPad(): void {
    if (!this.ctx || !this.musicGain) return;
    // Warm ivory major-7th suspended chord drone (barely audible atmosphere)
    const freqs = [174.61, 220.0, 261.63, 329.63]; // Fmaj7
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.musicGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.value = idx === 0 ? 0.28 : 0.18;
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start();
    });
  }

  playFootstep(surface: "stone" | "marble" | "grass" | "asphalt" | "wood", sprinting: boolean): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = surface === "marble" ? "triangle" : "sine";

    const baseFreq =
      surface === "marble" ? 210 :
      surface === "stone" ? 145 :
      surface === "wood" ? 130 :
      surface === "asphalt" ? 115 : 88;
    const pitch = baseFreq * (0.9 + Math.random() * 0.22);
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, now + 0.065);

    const vol = sprinting ? 0.18 : 0.1;
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playUi(kind: "panel_open" | "panel_close" | "confirm" | "toggle" | "discover" | "jump"): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;

    const note = (freq: number, delay: number, dur: number, vol: number, type: OscillatorType = "sine") => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(vol, now + delay + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    if (kind === "panel_open") {
      // Refined RPG system notification two-tone arrival chime
      note(587.33, 0, 0.22, 0.14, "triangle");
      note(880.0, 0.055, 0.28, 0.12, "sine");
    } else if (kind === "panel_close") {
      note(523.25, 0, 0.14, 0.09, "sine");
    } else if (kind === "confirm" || kind === "discover") {
      note(523.25, 0, 0.2, 0.12, "triangle");
      note(659.25, 0.08, 0.24, 0.12, "triangle");
      note(783.99, 0.16, 0.42, 0.15, "sine");
    } else if (kind === "toggle") {
      note(440, 0, 0.07, 0.08, "triangle");
    } else if (kind === "jump") {
      note(190, 0, 0.12, 0.1, "sine");
    }
  }

  dispose(): void {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.started = false;
  }
}
