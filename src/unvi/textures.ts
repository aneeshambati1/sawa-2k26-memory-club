/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   High-resolution procedural PBR Texture Suite (1024px albedo/normal/roughness).
   SRGBColorSpace for color maps; linear NoColorSpace for normal/roughness maps.
   Maximum anisotropy clamped up to 16x for razor-sharp grazing angles.
   ========================================================================== */

import * as THREE from "three";

export interface PbrMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function hash2D(x: number, y: number, seed = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function heightToNormal(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const [outC, outCtx] = makeCanvas(w);
  const dst = outCtx.createImageData(w, h);
  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const nz = 1.0;
      const len = Math.hypot(dx, dy, nz);
      const i = (y * w + x) * 4;
      dst.data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      dst.data[i + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      dst.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst.data[i + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return outC;
}

export class UnviTextureLibrary {
  public readonly anisotropy: number;
  private textures: THREE.Texture[] = [];

  constructor(maxAnisotropy: number) {
    this.anisotropy = Math.min(16, Math.max(1, maxAnisotropy || 4));
  }

  private wrap(canvas: HTMLCanvasElement, isColor: boolean, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.textures.push(tex);
    return tex;
  }

  /** Warm ivory travertine limestone used on the Memory Wall & heritage facades */
  makeTravertine(repeatX = 2, repeatY = 2): PbrMapSet {
    const S = 512;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#e6d8c3";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#b8b8b8";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#a8a8a8";
    rctx.fillRect(0, 0, S, S);

    // Subtle sedimentary horizontal veins
    for (let y = 0; y < S; y += 2) {
      const n = Math.sin(y * 0.08) * 6 + (hash2D(1, y, 7) - 0.5) * 10;
      const lum = Math.max(0, Math.min(255, Math.round(224 + n)));
      actx.fillStyle = `rgba(${lum}, ${lum - 14}, ${lum - 32}, 0.28)`;
      actx.fillRect(0, y, S, 2);
      const hv = Math.round(178 + n * 1.4);
      hctx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
      hctx.fillRect(0, y, S, 2);
    }

    // Ashlar block joints
    const rows = 8;
    const rowH = S / rows;
    for (let r = 0; r < rows; r++) {
      const y = Math.round(r * rowH);
      const cols = 4;
      const colW = S / cols;
      const offset = r % 2 === 0 ? 0 : colW / 2;
      for (let c = -1; c <= cols; c++) {
        const x = Math.round(c * colW + offset);
        const shade = (hash2D(c + 10, r + 5, 19) - 0.5) * 16;
        actx.fillStyle = `rgba(${225 + shade}, ${210 + shade}, ${188 + shade}, 0.35)`;
        actx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
        // Mortar groove
        actx.fillStyle = "rgba(138,118,98,0.52)";
        actx.fillRect(x, y, colW, 2);
        actx.fillRect(x, y, 2, rowH);
        hctx.fillStyle = "#525252";
        hctx.fillRect(x, y, colW, 2);
        hctx.fillRect(x, y, 2, rowH);
        rctx.fillStyle = "#dadada";
        rctx.fillRect(x, y, colW, 2);
        rctx.fillRect(x, y, 2, rowH);
      }
    }

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 2.2), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Warm sandstone-terracotta ashlar for district halls (HT Line, Edupugallu) */
  makeTerracotta(repeatX = 2, repeatY = 2): PbrMapSet {
    const S = 512;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#9c6252";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#a0a0a0";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#c8c8c8";
    rctx.fillRect(0, 0, S, S);

    const rows = 16;
    const rh = S / rows;
    const cols = 6;
    const cw = S / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const y = r * rh;
        const t = hash2D(c + 4, r + 9, 41);
        const cr = Math.round(148 + t * 34);
        const cg = Math.round(92 + t * 24);
        const cb = Math.round(76 + t * 20);
        actx.fillStyle = `rgb(${cr},${cg},${cb})`;
        actx.fillRect(x + 2, y + 2, cw - 3, rh - 3);
        const hv = Math.round(145 + t * 48);
        hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hctx.fillRect(x + 2, y + 2, cw - 3, rh - 3);
        const rv = Math.round(170 + t * 45);
        rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rctx.fillRect(x + 2, y + 2, cw - 3, rh - 3);
      }
    }
    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 3.0), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Grand courtyard paving flagstones with delicate rose-beige hue variation */
  makeCourtyardStone(repeatX = 12, repeatY = 12): PbrMapSet {
    const S = 1024;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#b8ab9a";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#484848";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#dcdcdc";
    rctx.fillRect(0, 0, S, S);

    const grid = 8;
    const step = S / grid;
    for (let gy = 0; gy < grid; gy++) {
      const off = (gy % 2) * (step * 0.5);
      for (let gx = -1; gx <= grid; gx++) {
        const x = gx * step + off;
        const y = gy * step;
        const n = hash2D(gx + 3, gy + 7, 13);
        const warm = hash2D(gx + 11, gy + 2, 29);
        const r = Math.round(196 + n * 24 + warm * 8);
        const g = Math.round(182 + n * 22);
        const b = Math.round(166 + n * 18);
        actx.fillStyle = `rgb(${r},${g},${b})`;
        actx.fillRect(x + 3, y + 3, step - 6, step - 6);

        // Micro granite speckles
        for (let k = 0; k < 28; k++) {
          const sx = x + 6 + hash2D(k, gx + gy, 3) * (step - 12);
          const sy = y + 6 + hash2D(k, gy - gx, 9) * (step - 12);
          const alpha = 0.08 + hash2D(k, gx, 17) * 0.1;
          actx.fillStyle = k % 2 ? `rgba(255,248,238,${alpha})` : `rgba(88,72,62,${alpha})`;
          actx.fillRect(sx, sy, 3, 3);
        }

        const hv = Math.round(170 + n * 40);
        hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hctx.fillRect(x + 3, y + 3, step - 6, step - 6);

        const rv = Math.round(125 + n * 60);
        rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rctx.fillRect(x + 3, y + 3, step - 6, step - 6);
      }
    }

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 2.8), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Lush university lawn grass with subtle blades & clover depth */
  makeMeadowGrass(repeatX = 48, repeatY = 48): PbrMapSet {
    const S = 1024;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#526a47";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#707070";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#d8d8d8";
    rctx.fillRect(0, 0, S, S);

    // Broad organic tonal patches
    for (let i = 0; i < 60; i++) {
      const x = hash2D(i, 1, 5) * S;
      const y = hash2D(i, 2, 5) * S;
      const rad = 60 + hash2D(i, 3, 5) * 140;
      const grad = actx.createRadialGradient(x, y, 4, x, y, rad);
      const bright = i % 2 === 0;
      grad.addColorStop(0, bright ? "rgba(102,126,76,0.22)" : "rgba(58,76,48,0.22)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      actx.fillStyle = grad;
      actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Fine directional blades
    for (let i = 0; i < 7500; i++) {
      const x = hash2D(i, 11, 21) * S;
      const y = hash2D(i, 13, 21) * S;
      const h = 5 + hash2D(i, 17, 21) * 10;
      const lean = (hash2D(i, 19, 21) - 0.5) * 6;
      const v = hash2D(i, 23, 21);
      actx.strokeStyle = v > 0.65 ? "#7a9558" : v > 0.3 ? "#567044" : "#3f5734";
      actx.lineWidth = 1.6;
      actx.beginPath();
      actx.moveTo(x, y);
      actx.lineTo(x + lean, y - h);
      actx.stroke();

      const hv = Math.round(110 + v * 120);
      hctx.strokeStyle = `rgb(${hv},${hv},${hv})`;
      hctx.lineWidth = 1.6;
      hctx.beginPath();
      hctx.moveTo(x, y);
      hctx.lineTo(x + lean, y - h);
      hctx.stroke();
    }

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 2.0), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Polished museum ivory-burgundy veined marble floor */
  makeMuseumMarble(repeatX = 6, repeatY = 6): PbrMapSet {
    const S = 512;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#efe7dc";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#c0c0c0";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#3c3c3c"; // glossy polished stone
    rctx.fillRect(0, 0, S, S);

    // Subtle organic veins
    for (let v = 0; v < 22; v++) {
      let x = hash2D(v, 1, 7) * S;
      let y = hash2D(v, 2, 7) * S;
      actx.strokeStyle = v % 3 === 0 ? "rgba(155,112,118,0.16)" : "rgba(130,118,108,0.15)";
      actx.lineWidth = 1 + hash2D(v, 3, 7) * 2.5;
      actx.beginPath();
      actx.moveTo(x, y);
      for (let s = 0; s < 16; s++) {
        x += (hash2D(v, s, 9) - 0.35) * 48;
        y += (hash2D(s, v, 11) - 0.45) * 32;
        actx.lineTo(x, y);
      }
      actx.stroke();
    }

    // Large museum tile seams
    const n = 2;
    const step = S / n;
    for (let i = 0; i < n; i++) {
      const p = i * step;
      actx.fillStyle = "rgba(110,92,84,0.28)";
      actx.fillRect(p, 0, 2, S);
      actx.fillRect(0, p, S, 2);
      hctx.fillStyle = "#686868";
      hctx.fillRect(p, 0, 2, S);
      hctx.fillRect(0, p, S, 2);
      rctx.fillStyle = "#a0a0a0";
      rctx.fillRect(p, 0, 2, S);
      rctx.fillRect(0, p, S, 2);
    }

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 1.4), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Warm espresso walnut timber for pergolas, benches, doors, frames */
  makeWalnutWood(repeatX = 1, repeatY = 1): PbrMapSet {
    const S = 512;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#5b3f33";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#909090";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#9c9c9c";
    rctx.fillRect(0, 0, S, S);

    for (let y = 0; y < S; y++) {
      const w = Math.sin(y * 0.14 + Math.sin(y * 0.03) * 2.5) * 14 + (hash2D(1, y, 31) - 0.5) * 12;
      actx.fillStyle = `rgb(${Math.round(92 + w)},${Math.round(64 + w * 0.7)},${Math.round(52 + w * 0.55)})`;
      actx.fillRect(0, y, S, 1);
      const hv = Math.round(140 + w * 2.2);
      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hctx.fillRect(0, y, S, 1);
      const rv = Math.round(150 - w * 1.4);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(0, y, S, 1);
    }

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 2.0), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Woven gabardine trench-coat fabric texture (for male protagonist coat!) */
  makeGabardineFabric(): PbrMapSet {
    const S = 256;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#2b2021"; // rich deep charcoal-espresso
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#d2d2d2";
    rctx.fillRect(0, 0, S, S);

    // Fine diagonal twill weave
    for (let y = -S; y < S * 2; y += 4) {
      actx.strokeStyle = y % 8 === 0 ? "rgba(62,48,48,0.45)" : "rgba(26,18,19,0.45)";
      actx.lineWidth = 2;
      actx.beginPath();
      actx.moveTo(0, y);
      actx.lineTo(S, y + S);
      actx.stroke();

      hctx.strokeStyle = y % 8 === 0 ? "#a4a4a4" : "#646464";
      hctx.lineWidth = 2;
      hctx.beginPath();
      hctx.moveTo(0, y);
      hctx.lineTo(S, y + S);
      hctx.stroke();
    }

    return {
      map: this.wrap(alb, true, 3, 3),
      normalMap: this.wrap(heightToNormal(hgt, 1.8), false, 3, 3),
      roughnessMap: this.wrap(rgh, false, 3, 3),
    };
  }

  /** Dark warm slate asphalt road/walkway */
  makePromenadeSlate(repeatX = 4, repeatY = 20): PbrMapSet {
    const S = 512;
    const [alb, actx] = makeCanvas(S);
    const [hgt, hctx] = makeCanvas(S);
    const [rgh, rctx] = makeCanvas(S);

    actx.fillStyle = "#484240";
    actx.fillRect(0, 0, S, S);
    hctx.fillStyle = "#808080";
    hctx.fillRect(0, 0, S, S);
    rctx.fillStyle = "#c0c0c0";
    rctx.fillRect(0, 0, S, S);

    for (let i = 0; i < 6000; i++) {
      const x = hash2D(i, 1, 7) * S;
      const y = hash2D(i, 2, 7) * S;
      const v = hash2D(i, 3, 7);
      const lum = Math.round(58 + v * 40);
      actx.fillStyle = `rgb(${lum + 6},${lum + 1},${lum})`;
      actx.fillRect(x, y, 2, 2);
      const hv = Math.round(100 + v * 65);
      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hctx.fillRect(x, y, 2, 2);
    }

    // Subtle champagne-bordered stone kerb seams along left/right edges
    actx.fillStyle = "#cbb79c";
    actx.fillRect(0, 0, 16, S);
    actx.fillRect(S - 16, 0, 16, S);

    return {
      map: this.wrap(alb, true, repeatX, repeatY),
      normalMap: this.wrap(heightToNormal(hgt, 2.0), false, repeatX, repeatY),
      roughnessMap: this.wrap(rgh, false, repeatX, repeatY),
    };
  }

  /** Architectural signage banner (Memory Wall header, district names, kiosks) */
  makeSignTexture(
    title: string,
    subtitle: string,
    theme: "burgundy" | "ivory" | "charcoal" = "burgundy",
  ): THREE.CanvasTexture {
    const [c, ctx] = makeCanvas(1024);
    c.height = 256;
    const bg =
      theme === "burgundy" ? "#2d141c" : theme === "ivory" ? "#f4ece0" : "#1d1617";
    const fg = theme === "ivory" ? "#2b1c1f" : "#f6efe4";
    const sub = theme === "ivory" ? "#7a3b48" : "#d6ba8a";
    const border = theme === "ivory" ? "#7a3b48" : "#d6ba8a";

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // Hairline double architectural border
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, c.width - 28, c.height - 28);
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.55;
    ctx.strokeRect(24, 24, c.width - 48, c.height - 48);
    ctx.globalAlpha = 1;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = fg;
    ctx.font = "600 84px Georgia, 'Times New Roman', serif";
    ctx.fillText(title, c.width / 2, 108);

    ctx.fillStyle = sub;
    ctx.font = "500 32px 'DM Sans', system-ui, sans-serif";
    ctx.fillText(subtitle.toUpperCase(), c.width / 2, 184);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.anisotropy;
    tex.needsUpdate = true;
    this.textures.push(tex);
    return tex;
  }

  /** High-resolution curated placeholder art for frames awaiting real uploaded media. */
  makeMemoryPlaqueTexture(index: number, label: string, sublabel: string): THREE.CanvasTexture {
    // Draw on a 512-unit design grid at 2x physical resolution for crisp text and fine trim.
    const [c, ctx] = makeCanvas(1024);
    ctx.scale(2, 2);
    const tones = [
      ["#24141b", "#63303c", "#d6ba8a"],
      ["#21191b", "#514044", "#c98c98"],
      ["#2c171d", "#784653", "#e6d6be"],
      ["#191317", "#493036", "#d6ba8a"],
    ];
    const [c0, c1, acc] = tones[((index % tones.length) + tones.length) % tones.length];
    const g = ctx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0, c0);
    g.addColorStop(0.58, c1);
    g.addColorStop(1, "#1c1217");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Soft centre illumination keeps the framed art legible without looking neon.
    const glow = ctx.createRadialGradient(256, 194, 24, 256, 194, 270);
    glow.addColorStop(0, "rgba(239,207,171,0.12)");
    glow.addColorStop(1, "rgba(239,207,171,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 512);

    // Double engraved border and fine corner marks.
    ctx.strokeStyle = acc;
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(24, 24, 464, 464);
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1;
    ctx.strokeRect(34, 34, 444, 444);
    ctx.globalAlpha = 0.64;
    for (const x of [48, 464]) {
      for (const y of [48, 464]) {
        const sx = x < 256 ? 1 : -1;
        const sy = y < 256 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(x, y + sy * 24);
        ctx.lineTo(x, y);
        ctx.lineTo(x + sx * 24, y);
        ctx.stroke();
      }
    }

    // A restrained campus arch motif with a central medallion.
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(148, 238);
    ctx.lineTo(148, 182);
    ctx.bezierCurveTo(148, 96, 364, 96, 364, 182);
    ctx.lineTo(364, 238);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(256, 188, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(188, 238);
    ctx.lineTo(324, 238);
    ctx.moveTo(208, 252);
    ctx.lineTo(304, 252);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Clear, high-contrast lettering with measured tracking.
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f6efe4";
    ctx.font = "600 33px Georgia, serif";
    ctx.fillText(label.toUpperCase(), 256, 326, 410);
    ctx.fillStyle = acc;
    ctx.font = "500 19px 'DM Sans', system-ui, sans-serif";
    ctx.fillText(sublabel.toUpperCase(), 256, 370, 410);
    ctx.fillStyle = "rgba(246,239,228,0.74)";
    ctx.font = "400 15px 'DM Sans', system-ui, sans-serif";
    ctx.fillText("A PLACE FOR YOUR MEMORY", 256, 418, 410);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = this.anisotropy;
    tex.needsUpdate = true;
    this.textures.push(tex);
    return tex;
  }

  /** Soft radial contact shadow decal */
  makeContactShadow(): THREE.CanvasTexture {
    const [c, ctx] = makeCanvas(128);
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    g.addColorStop(0, "rgba(24,14,16,0.52)");
    g.addColorStop(0.55, "rgba(24,14,16,0.22)");
    g.addColorStop(1, "rgba(24,14,16,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  /** Window facade texture for university halls (warm interior reflections + mullions) */
  makeGlassWindowGrid(): THREE.CanvasTexture {
    const [c, ctx] = makeCanvas(512);
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, "#7f96a8");
    g.addColorStop(0.5, "#b8a99e");
    g.addColorStop(1, "#5d4c4c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle interior warm lamp glows
    for (let i = 0; i < 6; i++) {
      const gx = (i % 3) * 170 + 85;
      const gy = Math.floor(i / 3) * 256 + 150;
      const rg = ctx.createRadialGradient(gx, gy, 4, gx, gy, 88);
      rg.addColorStop(0, "rgba(255,214,162,0.5)");
      rg.addColorStop(1, "rgba(255,214,162,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(gx - 90, gy - 90, 180, 180);
    }

    // Bronze window mullions
    ctx.fillStyle = "#3a2926";
    for (let x = 0; x <= 512; x += 128) ctx.fillRect(x - 4, 0, 8, 512);
    for (let y = 0; y <= 512; y += 256) ctx.fillRect(0, y - 5, 512, 10);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.anisotropy;
    this.textures.push(tex);
    return tex;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    this.textures = [];
  }
}
