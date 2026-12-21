/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Procedural Web Audio API Engine.
   Zero external audio dependencies, respects autoplay rules and user channels.
   ========================================================================== */

import { AudioSettings, GameLevel } from "./types";

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private envGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private roomGain: GainNode | null = null;
  private chordTimer = 0;
  private birdTimer = 0;
  private unlocked = false;
  private level: GameLevel = GameLevel.Campus;
  private settings: AudioSettings = {
    master: 0.72,
    music: 0.35,
    environment: 0.55,
    ui: 0.65,
    muted: false,
  };

  applySettings(settings: AudioSettings): void {
    this.settings = { ...settings };
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.envGain || !this.uiGain) return;
    const now = this.ctx.currentTime;
    const m = this.settings.muted ? 0 : this.settings.master;
    this.masterGain.gain.setTargetAtTime(m, now, 0.08);
    this.musicGain.gain.setTargetAtTime(this.settings.music * 0.16, now, 0.1);
    this.envGain.gain.setTargetAtTime(this.settings.environment * 0.25, now, 0.12);
    this.uiGain.gain.setTargetAtTime(this.settings.ui * 0.3, now, 0.06);
  }

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.envGain = this.ctx.createGain();
      this.uiGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.envGain.connect(this.masterGain);
      this.uiGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Build reusable soft pink-ish noise buffer
      const length = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.03 * white) / 1.03;
        lastOut = data[i];
        data[i] *= 2.4;
      }

      // Campus breeze ambience
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = this.noiseBuffer;
      windSource.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.65;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.42;
      windSource.connect(windFilter).connect(this.windGain).connect(this.envGain);
      windSource.start();

      // Museum warm hall tone
      const roomSource = this.ctx.createBufferSource();
      roomSource.buffer = this.noiseBuffer;
      roomSource.loop = true;
      const roomFilter = this.ctx.createBiquadFilter();
      roomFilter.type = "lowpass";
      roomFilter.frequency.value = 180;
      this.roomGain = this.ctx.createGain();
      this.roomGain.gain.value = 0.0;
      roomSource.connect(roomFilter).connect(this.roomGain).connect(this.envGain);
      roomSource.start();

      this.unlocked = true;
      this.applySettings(this.settings);
      this.setLevel(this.level);

      // Gentle ambient university piano/pad cadence
      this.chordTimer = window.setInterval(() => this.playAmbientChord(), 7200);
      this.birdTimer = window.setInterval(() => {
        if (this.level === GameLevel.Campus && Math.random() < 0.52) {
          this.playBirdChirp();
        }
      }, 4800);
    } catch {
      /* gracefully disabled */
    }
  }

  setLevel(level: GameLevel): void {
    this.level = level;
    if (!this.ctx || !this.windGain || !this.roomGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(level === GameLevel.Campus ? 0.45 : 0.03, now, 0.5);
    this.roomGain.gain.setTargetAtTime(level === GameLevel.Museum ? 0.4 : 0.0, now, 0.5);
  }

  private playAmbientChord(): void {
    if (!this.ctx || !this.musicGain || this.ctx.state !== "running" || this.settings.muted || this.settings.music <= 0.01) return;
    const chords =
      this.level === GameLevel.Campus
        ? [
            [261.63, 329.63, 392.0, 493.88],
            [220.0, 261.63, 329.63, 392.0],
            [174.61, 220.0, 261.63, 329.63],
            [196.0, 246.94, 293.66, 392.0],
          ]
        : [
            [220.0, 261.63, 329.63, 440.0],
            [196.0, 246.94, 293.66, 369.99],
            [174.61, 220.0, 261.63, 349.23],
          ];
    const chord = chords[Math.floor(Math.random() * chords.length)];
    const now = this.ctx.currentTime;
    for (let i = 0; i < chord.length; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = chord[i];
      const start = now + i * 0.28;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 1.4);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 6.4);
      osc.connect(gain).connect(this.musicGain);
      osc.start(start);
      osc.stop(start + 6.5);
    }
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.envGain || this.ctx.state !== "running" || this.settings.muted || this.settings.environment <= 0.01) return;
    const now = this.ctx.currentTime;
    const base = 2100 + Math.random() * 1400;
    const notes = Math.random() > 0.5 ? 2 : 3;
    for (let i = 0; i < notes; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      const t = now + i * 0.14;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 1.28, t + 0.06);
      osc.frequency.exponentialRampToValueAtTime(base * 0.92, t + 0.12);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.125);
      osc.connect(gain).connect(this.envGain);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  playFootstep(surface: "stone" | "grass" | "marble", sprinting: boolean): void {
    if (!this.ctx || !this.noiseBuffer || !this.envGain || this.ctx.state !== "running" || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (surface === "grass") {
      filter.type = "bandpass";
      filter.frequency.value = 900 + Math.random() * 250;
      filter.Q.value = 0.9;
    } else if (surface === "marble") {
      filter.type = "bandpass";
      filter.frequency.value = 1650 + Math.random() * 350;
      filter.Q.value = 2.6;
    } else {
      filter.type = "bandpass";
      filter.frequency.value = 1150 + Math.random() * 280;
      filter.Q.value = 1.6;
    }

    const vol = (sprinting ? 0.34 : 0.18) * (surface === "grass" ? 0.8 : 1.0);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(filter).connect(gain).connect(this.envGain);
    src.start(now, Math.random() * 1.4, 0.1);
  }

  playUi(kind: "click" | "board_open" | "board_close" | "portal" | "jump" | "land" | "success"): void {
    if (!this.ctx || !this.uiGain || this.ctx.state !== "running" || this.settings.muted) return;
    const now = this.ctx.currentTime;

    if (kind === "board_open") {
      [392, 523.25, 659.25].forEach((freq, i) => {
        const osc = this.ctx!.createOscillator();
        const gain = this.ctx!.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        gain.gain.setValueAtTime(0.0001, now + i * 0.055);
        gain.gain.linearRampToValueAtTime(0.18, now + i * 0.055 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.42);
        osc.connect(gain).connect(this.uiGain!);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.44);
      });
      return;
    }

    if (kind === "portal") {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(196, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.65);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
      osc.connect(gain).connect(this.uiGain);
      osc.start(now);
      osc.stop(now + 0.74);
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = kind === "jump" || kind === "land" ? "sine" : "triangle";
    if (kind === "click" || kind === "board_close") {
      osc.frequency.setValueAtTime(kind === "click" ? 560 : 340, now);
      osc.frequency.exponentialRampToValueAtTime(kind === "click" ? 410 : 220, now + 0.06);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    } else if (kind === "jump") {
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(290, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    } else if (kind === "land") {
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    } else {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    }
    osc.connect(gain).connect(this.uiGain);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  dispose(): void {
    window.clearInterval(this.chordTimer);
    window.clearInterval(this.birdTimer);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
