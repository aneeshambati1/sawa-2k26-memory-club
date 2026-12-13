import { CAMPUSES, BRAND } from "../lib/constants.js";
import { api } from "../lib/api.js";
import { initReveals, revealWords, countUp, initParallax } from "../lib/motion.js";
import { SiteFooter } from "../components/Logo.js";

const ART = {
  polaroid: `<svg viewBox="0 0 80 92" class="keepsake-art" aria-hidden="true"><rect x="6" y="10" width="68" height="78" rx="6" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><rect x="14" y="18" width="52" height="50" rx="3" fill="#F2CDD3"/><circle cx="34" cy="38" r="8" fill="#C4838F" opacity=".55"/><path d="M14 60 L30 48 L44 58 L56 46 L66 54 L66 68 L14 68 Z" fill="#E9DCC8"/><rect x="26" y="2" width="28" height="10" rx="2" fill="#F5EBDD" transform="rotate(-4 40 7)"/></svg>`,
  ticket: `<svg viewBox="0 0 96 56" class="keepsake-art" aria-hidden="true"><rect x="4" y="8" width="88" height="40" rx="8" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><circle cx="4" cy="28" r="6" fill="var(--paper)"/><circle cx="92" cy="28" r="6" fill="var(--paper)"/><line x1="62" y1="12" x2="62" y2="44" stroke="rgba(67,56,47,.25)" stroke-dasharray="3 4"/><text x="16" y="33" font-size="11" font-family="DM Sans, sans-serif" fill="#A96672" font-weight="700">ADMIT ONE</text></svg>`,
  sparkle: `<svg viewBox="0 0 48 48" class="keepsake-art" aria-hidden="true"><path d="M24 4 C26 16 32 22 44 24 C32 26 26 32 24 44 C22 32 16 26 4 24 C16 22 22 16 24 4 Z" fill="#C4838F" opacity=".8"/></svg>`,
  plane: `<svg viewBox="0 0 64 64" class="keepsake-art" aria-hidden="true"><path d="M6 30 L58 10 L40 54 L30 38 Z" fill="#FFFDF7" stroke="rgba(67,56,47,.2)" stroke-linejoin="round"/><path d="M30 38 L58 10 L34 42 Z" fill="#E9DCC8"/></svg>`,
  laurel: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 50 C10 38 12 22 24 12" fill="none" stroke="#9DB29B" stroke-width="2.5" stroke-linecap="round"/><path d="M44 50 C54 38 52 22 40 12" fill="none" stroke="#9DB29B" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="26" r="7" fill="none" stroke="#A9814F" stroke-width="2.5"/><path d="M32 33 L32 46" stroke="#A9814F" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  card: `<svg viewBox="0 0 72 52" aria-hidden="true"><rect x="4" y="6" width="64" height="40" rx="8" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><path d="M36 14 C37 20 40 23 46 24 C40 25 37 28 36 34 C35 28 32 25 26 24 C32 23 35 20 36 14 Z" fill="#C4838F"/><line x1="14" y1="38" x2="58" y2="38" stroke="rgba(67,56,47,.2)"/></svg>`,
  envelope: `<svg viewBox="0 0 72 52" aria-hidden="true"><rect x="4" y="10" width="64" height="36" rx="6" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><path d="M6 14 L36 32 L66 14" fill="none" stroke="#C4838F" stroke-width="2"/><circle cx="36" cy="32" r="5" fill="#F2CDD3" stroke="#C4838F"/></svg>`,
  gallery: `<svg viewBox="0 0 72 52" aria-hidden="true"><rect x="8" y="12" width="34" height="30" rx="4" fill="#F2CDD3" transform="rotate(-5 25 27)"/><rect x="32" y="10" width="34" height="30" rx="4" fill="#E9DCC8" transform="rotate(4 49 25)"/><rect x="22" y="16" width="30" height="26" rx="4" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/></svg>`
};

export function renderWelcome(container) {
  const campusLine = CAMPUSES.map((c) => `<span>${c}</span><i>✦</i>`).join("");
  container.innerHTML = `
  <div class="page page--welcome">
    <header class="topbar">
      <a class="topbar-brand" href="#/">SAWA <em>2K26</em></a>
      <nav class="topbar-nav" aria-label="Primary">
        <a href="#/gallery">Gallery</a>
        <a href="#/staff-wall">Staff Wall</a>
        <a href="#/memories">My Memories</a>
      </nav>
    </header>

    <main class="welcome">
      <section class="hero">
        <span class="keepsake keepsake--polaroid" data-depth="22">${ART.polaroid}</span>
        <span class="keepsake keepsake--ticket" data-depth="14">${ART.ticket}</span>
        <span class="keepsake keepsake--sparkle" data-depth="30">${ART.sparkle}</span>
        <span class="keepsake keepsake--plane" data-depth="18">${ART.plane}</span>

        <p class="eyebrow reveal">FOUR CAMPUSES · ONE THOUSAND STORIES</p>
        <h1 class="hero-title">
          <span class="hero-line" id="heroLine1">SAWA 2K26</span>
          <span class="hero-line hero-line--italic" id="heroLine2">The Memory Club.</span>
        </h1>
        <p class="hero-tagline reveal">${BRAND.tagline.replace("Zero chance", "<br/>Zero chance")}</p>

        <p class="stats-chip reveal"><span class="stats-dot" aria-hidden="true"></span><span id="statsText">Opening the album…</span></p>

        <div class="choice-grid">
          <a class="choice choice--student reveal" href="#/student">
            <span class="choice-art">${ART.polaroid}</span>
            <span class="choice-title">I'm a Student</span>
            <span class="choice-copy">Your card, your photo, your people.</span>
            <span class="choice-arrow" aria-hidden="true">→</span>
          </a>
          <a class="choice choice--faculty reveal" href="#/faculty">
            <span class="choice-art">${ART.laurel}</span>
            <span class="choice-title">I'm Faculty / Staff</span>
            <span class="choice-copy">A quieter door, built with respect.</span>
            <span class="choice-arrow" aria-hidden="true">→</span>
          </a>
        </div>
      </section>

      <div class="campus-marquee reveal" aria-label="Our campuses">
        <div class="marquee-track">${campusLine}${campusLine}</div>
      </div>

      <section class="inside">
        <p class="eyebrow reveal">WHAT'S INSIDE</p>
        <h2 class="inside-title reveal">A club made of <em>small, keepsake things.</em></h2>
        <div class="inside-grid">
          <article class="inside-block inside-block--a reveal">
            <span class="inside-num">01</span>
            <span class="inside-art">${ART.card}</span>
            <h3>The Identity Card</h3>
            <p>Register, and the club hands you a title you didn't choose — THE MAIN CHARACTER, THE PLOT TWIST, THE DAY ONE — sealed into your memory pouch.</p>
          </article>
          <article class="inside-block inside-block--b reveal">
            <span class="inside-num">02</span>
            <span class="inside-art">${ART.envelope}</span>
            <h3>The Photo Envelope</h3>
            <p>No boring upload box. Your photo slips into a paper sleeve, gets reviewed by the team, and only then joins the wall.</p>
          </article>
          <article class="inside-block inside-block--c reveal">
            <span class="inside-num">03</span>
            <span class="inside-art">${ART.gallery}</span>
            <h3>The Common Gallery</h3>
            <p>Opt in, and your name, campus, batch and Instagram become a door for your batchmates to find you. Opt out, and you're invisible. Your call, always.</p>
          </article>
        </div>
        <p class="stage-note reveal">Development stage — Batch 3 of 7: the doors, the living background and the live counter are real. Registration opens in the next update.</p>
      </section>
    </main>
  </div>`;

  container.appendChild(SiteFooter());

  revealWords(container.querySelector("#heroLine1"));
  revealWords(container.querySelector("#heroLine2"));
  initReveals(container);
  initParallax(container);
  loadStats(container);
}

async function loadStats(container) {
  const el = container.querySelector("#statsText");
  if (!el) return;
  const stats = await api.fetchStats();
  if (!el.isConnected) return;
  if (stats && stats.total > 0) {
    el.innerHTML = `<strong id="statsCount">0</strong>&nbsp;memories already inside`;
    countUp(container.querySelector("#statsCount"), stats.total);
  } else if (stats) {
    el.textContent = "The album is open — be the first memory.";
  } else {
    el.textContent = "The album opens soon.";
  }
}
