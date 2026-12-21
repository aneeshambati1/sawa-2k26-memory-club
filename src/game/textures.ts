/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Procedural PBR Texture & Institutional Signage Library.
   Zero external image dependencies — all maps generated at runtime with
   SRGBColorSpace for albedo, linear space for bump/roughness, and anisotropy.
   ========================================================================== */

import * as THREE from "three";

export interface TextureBundle {
  map: THREE.CanvasTexture;
  bumpMap?: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class TextureLibrary {
  private maxAniso: number;
  private created: THREE.Texture[] = [];

  constructor(maxAniso: number) {
    this.maxAniso = Math.min(16, Math.max(1, maxAniso));
  }

  get anisotropy(): number {
    return this.maxAniso;
  }

  private register(canvas: HTMLCanvasElement, repeatX: number, repeatY: number, isColor: boolean): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    this.created.push(tex);
    return tex;
  }

  /** Ashlar limestone blocks for heritage British university facades */
  ashlarStone(
    baseHex: string,
    mortarHex: string,
    variation = 18,
    seed = 11,
    repeatX = 4,
    repeatY = 2,
    size = 1024,
  ): TextureBundle {
    const c = document.createElement("canvas");
    const b = document.createElement("canvas");
    const r = document.createElement("canvas");
    c.width = b.width = r.width = size;
    c.height = b.height = r.height = size;
    const ctx = c.getContext("2d")!;
    const bctx = b.getContext("2d")!;
    const rctx = r.getContext("2d")!;

    const base = new THREE.Color(baseHex);
    const br = Math.round(base.r * 255);
    const bg = Math.round(base.g * 255);
    const bb = Math.round(base.b * 255);
    const rand = seededRandom(seed);

    ctx.fillStyle = mortarHex;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#404040";
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = "#e8e8e8";
    rctx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 4;
    const rowH = size / rows;
    const colW = size / cols;
    const gap = Math.max(2, Math.round(size * 0.008));

    for (let row = 0; row < rows; row++) {
      const offset = row % 2 === 1 ? colW * 0.5 : 0;
      for (let col = -1; col <= cols; col++) {
        const x = col * colW + offset + gap;
        const y = row * rowH + gap;
        const w = colW - gap * 2;
        const h = rowH - gap * 2;
        const d = Math.round((rand() - 0.5) * variation * 2);
        const rr = Math.min(255, Math.max(0, br + d));
        const gg = Math.min(255, Math.max(0, bg + d));
        const bval = Math.min(255, Math.max(0, bb + d - 2));
        ctx.fillStyle = `rgb(${rr},${gg},${bval})`;
        ctx.fillRect(x, y, w, h);

        // Subtle weathering gradient
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, "rgba(255,255,255,0.06)");
        grad.addColorStop(1, "rgba(35,28,22,0.09)");
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);

        const bumpVal = 175 + Math.round((rand() - 0.5) * 40);
        bctx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
        bctx.fillRect(x, y, w, h);

        const roughVal = 178 + Math.round((rand() - 0.5) * 45);
        rctx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
        rctx.fillRect(x, y, w, h);
      }
    }

    // Fine stone grain speckles
    for (let i = 0; i < 2400; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const a = rand() * 0.08;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,252,240,${a})` : `rgba(42,36,28,${a})`;
      ctx.fillRect(px, py, 2, 2);
      bctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
      bctx.fillRect(px, py, 2, 2);
    }

    return {
      map: this.register(c, repeatX, repeatY, true),
      bumpMap: this.register(b, repeatX, repeatY, false),
      roughnessMap: this.register(r, repeatX, repeatY, false),
    };
  }

  /** Dark slate roof tiles */
  slateRoof(repeatX = 6, repeatY = 4, size = 1024): TextureBundle {
    const c = document.createElement("canvas");
    const b = document.createElement("canvas");
    c.width = b.width = size;
    c.height = b.height = size;
    const ctx = c.getContext("2d")!;
    const bctx = b.getContext("2d")!;
    const rand = seededRandom(42);

    ctx.fillStyle = "#262d36";
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#303030";
    bctx.fillRect(0, 0, size, size);

    const rows = 12;
    const cols = 8;
    const rh = size / rows;
    const cw = size / cols;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 === 1 ? cw * 0.5 : 0;
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + off;
        const y = row * rh;
        const shade = Math.round((rand() - 0.5) * 20);
        ctx.fillStyle = `rgb(${44 + shade},${52 + shade},${63 + shade})`;
        ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        ctx.fillStyle = "rgba(180,196,214,0.08)";
        ctx.fillRect(x + 1, y + rh - 4, cw - 2, 3);
        const bv = 150 + Math.round((rand() - 0.5) * 50);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
      }
    }
    return {
      map: this.register(c, repeatX, repeatY, true),
      bumpMap: this.register(b, repeatX, repeatY, false),
    };
  }

  /** Rich manicured English campus lawn with natural tonal variation */
  campusGrass(repeatX = 28, repeatY = 28, size = 1024): TextureBundle {
    const c = document.createElement("canvas");
    const b = document.createElement("canvas");
    c.width = b.width = size;
    c.height = b.height = size;
    const ctx = c.getContext("2d")!;
    const bctx = b.getContext("2d")!;
    const rand = seededRandom(77);

    // Subtle mown lawn stripes
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 === 0 ? "#4c6b41" : "#547447";
      ctx.fillRect((i * size) / 8, 0, size / 8, size);
    }
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, size, size);

    // Soft organic mottling
    for (let i = 0; i < 90; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const rad = 20 + rand() * 55;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      grad.addColorStop(0, rand() > 0.5 ? "rgba(116,142,84,0.14)" : "rgba(48,72,38,0.14)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp micro blades
    for (let i = 0; i < 6500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 3 + rand() * 5;
      ctx.fillStyle = rand() > 0.45 ? "rgba(126,158,88,0.32)" : "rgba(44,68,34,0.35)";
      ctx.fillRect(x, y, 1.4, h);
      bctx.fillStyle = rand() > 0.5 ? "rgba(210,210,210,0.3)" : "rgba(60,60,60,0.3)";
      bctx.fillRect(x, y, 1.5, h);
    }

    return {
      map: this.register(c, repeatX, repeatY, true),
      bumpMap: this.register(b, repeatX, repeatY, false),
    };
  }

  /** Travertine courtyard flagstone paving */
  flagstone(repeatX = 10, repeatY = 10, size = 1024, warmTint = "#cfc6b4"): TextureBundle {
    const c = document.createElement("canvas");
    const b = document.createElement("canvas");
    c.width = b.width = size;
    c.height = b.height = size;
    const ctx = c.getContext("2d")!;
    const bctx = b.getContext("2d")!;
    const rand = seededRandom(123);
    const base = new THREE.Color(warmTint);

    ctx.fillStyle = "#8a8275";
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#383838";
    bctx.fillRect(0, 0, size, size);

    const grid = 6;
    const cell = size / grid;
    for (let r = 0; r < grid; r++) {
      const off = r % 2 === 1 ? cell * 0.5 : 0;
      for (let col = -1; col <= grid; col++) {
        const x = col * cell + off + 3;
        const y = r * cell + 3;
        const d = Math.round((rand() - 0.5) * 26);
        const rr = Math.min(255, Math.max(0, Math.round(base.r * 255) + d));
        const gg = Math.min(255, Math.max(0, Math.round(base.g * 255) + d));
        const bb = Math.min(255, Math.max(0, Math.round(base.b * 255) + d - 2));
        ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
        ctx.fillRect(x, y, cell - 6, cell - 6);
        const bv = 175 + Math.round((rand() - 0.5) * 35);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x, y, cell - 6, cell - 6);
      }
    }
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = rand() > 0.5 ? "rgba(255,250,240,0.08)" : "rgba(50,44,36,0.08)";
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }
    return {
      map: this.register(c, repeatX, repeatY, true),
      bumpMap: this.register(b, repeatX, repeatY, false),
    };
  }

  /** Veined cream/charcoal marble checkerboard for Museum Grand Hall */
  museumMarble(repeatX = 7, repeatY = 7, size = 1024): TextureBundle {
    const c = document.createElement("canvas");
    const r = document.createElement("canvas");
    c.width = r.width = size;
    c.height = r.height = size;
    const ctx = c.getContext("2d")!;
    const rctx = r.getContext("2d")!;
    const rand = seededRandom(99);

    const tile = size / 4;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const dark = (x + y) % 2 === 1;
        ctx.fillStyle = dark ? "#2a2e34" : "#ece5d8";
        ctx.fillRect(x * tile, y * tile, tile, tile);

        // Veining lines
        ctx.strokeStyle = dark ? "rgba(182,172,154,0.18)" : "rgba(120,114,104,0.16)";
        ctx.lineWidth = 1.4;
        for (let v = 0; v < 4; v++) {
          ctx.beginPath();
          let vx = x * tile + rand() * tile;
          let vy = y * tile;
          ctx.moveTo(vx, vy);
          for (let s = 1; s <= 4; s++) {
            vx += (rand() - 0.5) * 32;
            vy = y * tile + (s * tile) / 4;
            ctx.lineTo(vx, vy);
          }
          ctx.stroke();
        }
        rctx.fillStyle = dark ? "#383838" : "#444444";
        rctx.fillRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
      }
    }

    // Fine brass grout lines
    ctx.strokeStyle = "#8a7a5c";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * tile, 0);
      ctx.lineTo(i * tile, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * tile);
      ctx.lineTo(size, i * tile);
      ctx.stroke();
    }

    return {
      map: this.register(c, repeatX, repeatY, true),
      roughnessMap: this.register(r, repeatX, repeatY, false),
    };
  }

  /** Warm herringbone oak parquet for Museum Gallery Wings */
  herringboneWood(repeatX = 5, repeatY = 5, size = 1024): TextureBundle {
    const c = document.createElement("canvas");
    const b = document.createElement("canvas");
    c.width = b.width = size;
    c.height = b.height = size;
    const ctx = c.getContext("2d")!;
    const bctx = b.getContext("2d")!;
    const rand = seededRandom(55);

    ctx.fillStyle = "#5c3d26";
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#404040";
    bctx.fillRect(0, 0, size, size);

    const pw = size / 8;
    const ph = size / 16;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 8; x++) {
        const shade = Math.round((rand() - 0.5) * 28);
        ctx.fillStyle = `rgb(${112 + shade},${76 + Math.round(shade * 0.7)},${46 + Math.round(shade * 0.5)})`;
        ctx.fillRect(x * pw + 1, y * ph + 1, pw - 2, ph - 2);
        // Subtle grain line
        ctx.fillStyle = "rgba(38,22,10,0.12)";
        ctx.fillRect(x * pw + 1, y * ph + ph * 0.45, pw - 2, 1.5);
        const bv = 160 + Math.round((rand() - 0.5) * 35);
        bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bctx.fillRect(x * pw + 1, y * ph + 1, pw - 2, ph - 2);
      }
    }
    return {
      map: this.register(c, repeatX, repeatY, true),
      bumpMap: this.register(b, repeatX, repeatY, false),
    };
  }

  /** Rich museum plaster wall with subtle vertical damask sheen */
  galleryWall(baseHex = "#24333a", repeatX = 4, repeatY = 2, size = 512): TextureBundle {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    const rand = seededRandom(88);
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    // Subtle vertical woven panel stripes
    for (let x = 0; x < size; x += 32) {
      ctx.fillStyle = "rgba(255,244,218,0.03)";
      ctx.fillRect(x, 0, 14, size);
    }
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.04)";
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }
    return { map: this.register(c, repeatX, repeatY, true) };
  }

  /** Central brass compass rose inlay for main campus plaza */
  compassRose(size = 1024): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    const cx = size / 2;
    const cy = size / 2;

    ctx.fillStyle = "#cfc5b2";
    ctx.fillRect(0, 0, size, size);

    // Outer rings
    ctx.strokeStyle = "#8a7043";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#3a454d";
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#b89658";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
    ctx.stroke();

    // 8-point brass star
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? size * 0.36 : size * 0.24;
      const spread = i % 2 === 0 ? size * 0.055 : size * 0.038;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(spread, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = "#d1af6e";
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(-spread, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = "#8e6c34";
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = "#d8c398";
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.06, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e6d8bc";
    ctx.font = "bold 46px Marcellus, Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("UNVI 2K26", cx, cy + size * 0.26);

    return this.register(c, 1, 1, true);
  }

  /** Crisp architectural plaque texture for building entrances */
  signPlaque(title: string, subtitle: string, accent = "#c8a45e"): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext("2d")!;

    ctx.fillStyle = "#18222a";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(12, 12, c.width - 24, c.height - 24);
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, c.width - 48, c.height - 48);

    ctx.fillStyle = "#f2ead9";
    ctx.font = "bold 70px Marcellus, Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title.toUpperCase(), c.width / 2, 108);

    ctx.fillStyle = accent;
    ctx.font = "500 34px 'DM Sans', sans-serif";
    ctx.fillText(subtitle, c.width / 2, 182);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.created.push(tex);
    return tex;
  }

  /** Detailed physical campus announcement board cork face with layered notices */
  noticeBoardFace(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 560;
    const ctx = c.getContext("2d")!;

    // Deep baize/cork backing
    ctx.fillStyle = "#21322c";
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle woven texture
    ctx.fillStyle = "rgba(255,255,255,0.025)";
    for (let y = 0; y < c.height; y += 6) {
      ctx.fillRect(0, y, c.width, 2);
    }

    // Center brass header banner
    ctx.fillStyle = "#152026";
    ctx.fillRect(36, 28, 952, 74);
    ctx.strokeStyle = "#c8a45e";
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 28, 952, 74);
    ctx.fillStyle = "#f3ebd9";
    ctx.font = "bold 40px Marcellus, Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("UNVI 2K26  ·  THE MEMORY CLUB", 512, 76);

    // Pinned paper notices
    const papers = [
      { x: 56, y: 128, w: 280, h: 368, rot: -0.02, title: "OFFICIAL\nREGISTRY", body: "Students & Faculty\nregister here for your\nSAWA ID & keepsake\ncertificate.", tag: "PRESS E" },
      { x: 372, y: 124, w: 280, h: 376, rot: 0.01, title: "FOUR\nCAMPUSES", body: "Benz Circle\nHT Line\nNovotel\nEdupugallu", tag: "EXPLORE" },
      { x: 688, y: 130, w: 280, h: 366, rot: 0.025, title: "MEMORY\nGALLERY", body: "Walk north through\nthe grand archway to\nenter the Heritage\nMuseum archive.", tag: "OPEN NOW" },
    ];

    for (const p of papers) {
      ctx.save();
      ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
      ctx.rotate(p.rot);
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(-p.w / 2 + 6, -p.h / 2 + 8, p.w, p.h);
      ctx.fillStyle = "#f6efe0";
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.strokeStyle = "#cfc3a8";
      ctx.lineWidth = 2;
      ctx.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h);

      // Brass pushpin
      ctx.fillStyle = "#c8a45e";
      ctx.beginPath();
      ctx.arc(0, -p.h / 2 + 20, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#1d2932";
      ctx.font = "bold 28px Marcellus, Georgia, serif";
      ctx.textAlign = "center";
      p.title.split("\n").forEach((line, idx) => {
        ctx.fillText(line, 0, -p.h / 2 + 76 + idx * 34);
      });

      ctx.strokeStyle = "#b89658";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-64, -p.h / 2 + 132);
      ctx.lineTo(64, -p.h / 2 + 132);
      ctx.stroke();

      ctx.fillStyle = "#484239";
      ctx.font = "500 20px 'DM Sans', sans-serif";
      p.body.split("\n").forEach((line, idx) => {
        ctx.fillText(line, 0, -p.h / 2 + 178 + idx * 32);
      });

      ctx.fillStyle = "#8a682e";
      ctx.font = "bold 18px 'DM Sans', sans-serif";
      ctx.fillText(p.tag, 0, p.h / 2 - 34);
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.created.push(tex);
    return tex;
  }

  /** Curated institutional exhibition plaque canvas for empty museum frames */
  exhibitPlaqueTexture(title: string, subtitle: string, note: string, tone = "#24313b"): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 768;
    c.height = 512;
    const ctx = c.getContext("2d")!;

    ctx.fillStyle = tone;
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle matte vignette
    const grad = ctx.createRadialGradient(384, 256, 60, 384, 256, 440);
    grad.addColorStop(0, "rgba(255,244,218,0.08)");
    grad.addColorStop(1, "rgba(0,0,0,0.38)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = "#c8a45e";
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 28, c.width - 56, c.height - 56);
    ctx.strokeStyle = "rgba(200,164,94,0.4)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(42, 42, c.width - 84, c.height - 84);

    ctx.fillStyle = "#c8a45e";
    ctx.font = "600 20px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("UNVI 2K26 ARCHIVE", 384, 148);

    ctx.fillStyle = "#f4ecdc";
    ctx.font = "bold 46px Marcellus, Georgia, serif";
    ctx.fillText(title, 384, 232);

    ctx.fillStyle = "#dfd4be";
    ctx.font = "500 24px 'DM Sans', sans-serif";
    ctx.fillText(subtitle, 384, 294);

    ctx.fillStyle = "rgba(236,226,204,0.72)";
    ctx.font = "400 20px 'DM Sans', sans-serif";
    ctx.fillText(note, 384, 360);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.created.push(tex);
    return tex;
  }

  /** Soft radial contact shadow decal texture */
  contactShadow(size = 256): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0, "rgba(18,22,16,0.52)");
    grad.addColorStop(0.55, "rgba(18,22,16,0.22)");
    grad.addColorStop(1, "rgba(18,22,16,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.created.push(tex);
    return tex;
  }

  /** Procedural architectural arched window panel */
  windowGlass(size = 256): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size * 2;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createLinearGradient(0, 0, size, c.height);
    grad.addColorStop(0, "#3a5163");
    grad.addColorStop(0.45, "#23323e");
    grad.addColorStop(0.8, "#1b242c");
    grad.addColorStop(1, "#3d3326");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, c.height);

    // Subtle interior warm glow reflected lower panes
    const glow = ctx.createRadialGradient(size * 0.5, c.height * 0.72, 10, size * 0.5, c.height * 0.72, size * 0.75);
    glow.addColorStop(0, "rgba(244,200,126,0.34)");
    glow.addColorStop(1, "rgba(244,200,126,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, c.height);

    // Mullion bars
    ctx.fillStyle = "#e8e0cf";
    ctx.fillRect(size / 2 - 4, 0, 8, c.height);
    ctx.fillRect(0, c.height * 0.33, size, 8);
    ctx.fillRect(0, c.height * 0.66, size, 8);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.created.push(tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.created) t.dispose();
    this.created = [];
  }
}
