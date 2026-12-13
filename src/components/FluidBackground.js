// Two independent fluid bodies — beige and dusty rose (sage and forest in
// faculty theme). They drift on separate clocks, overlap with multiply
// blending, and recolour automatically through CSS theme variables.
export function mountFluidBackground() {
  if (document.querySelector(".fluid-stage")) return;
  const stage = document.createElement("div");
  stage.className = "fluid-stage";
  stage.setAttribute("aria-hidden", "true");
  stage.innerHTML = `
    <svg class="fluid fluid--a" viewBox="0 0 600 600" focusable="false">
      <defs>
        <radialGradient id="sawaFluidA" cx="35%" cy="35%" r="78%">
          <stop class="stop-a1" offset="0%" />
          <stop class="stop-a2" offset="100%" />
        </radialGradient>
      </defs>
      <path fill="url(#sawaFluidA)" d="M300 52 C424 34 546 128 552 252 C558 376 470 476 348 514 C226 552 104 500 62 388 C20 276 84 136 196 84 C230 68 264 58 300 52 Z" />
    </svg>
    <svg class="fluid fluid--b" viewBox="0 0 600 600" focusable="false">
      <defs>
        <radialGradient id="sawaFluidB" cx="62%" cy="38%" r="80%">
          <stop class="stop-b1" offset="0%" />
          <stop class="stop-b2" offset="100%" />
        </radialGradient>
      </defs>
      <path fill="url(#sawaFluidB)" d="M310 70 C430 96 540 190 528 316 C516 442 402 532 280 522 C158 512 60 420 66 296 C72 172 190 44 310 70 Z" />
    </svg>
    <svg class="fluid-thread" viewBox="0 0 1200 800" preserveAspectRatio="none" focusable="false">
      <path d="M-40 560 C220 420 420 660 640 520 C860 380 1020 560 1260 420" fill="none" />
    </svg>
    <div class="grain"></div>`;
  document.body.prepend(stage);
}
