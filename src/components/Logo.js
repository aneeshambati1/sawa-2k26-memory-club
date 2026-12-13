import { BRAND, LOGO_PATH } from "../lib/constants.js";

// The official Unacademy symbol is an institution-supplied asset.
// Until it exists at LOGO_PATH, a graceful typographic lockup is shown.
// We never fabricate or imitate the official symbol.
export function BrandMark() {
  const wrap = document.createElement("div");
  wrap.className = "brand-mark";
  wrap.innerHTML = `
    <img class="brand-symbol" src="${LOGO_PATH}" alt="Unacademy symbol" />
    <div class="brand-fallback" hidden>
      <span class="brand-word">SAWA <em>2K26</em></span>
      <span class="brand-club">THE MEMORY CLUB</span>
    </div>
    <span class="brand-years">${BRAND.years}</span>`;
  const img = wrap.querySelector(".brand-symbol");
  const fallback = wrap.querySelector(".brand-fallback");
  img.addEventListener("error", () => {
    img.hidden = true;
    fallback.hidden = false;
  });
  return wrap;
}

export function SiteFooter() {
  const footer = document.createElement("footer");
  footer.className = "site-footer";
  footer.appendChild(BrandMark());

  const nav = document.createElement("nav");
  nav.className = "footer-nav";
  nav.setAttribute("aria-label", "Footer");
  nav.innerHTML = `
    <a href="#/gallery">Common Gallery</a>
    <a href="#/staff-wall">Staff Wall</a>
    <a href="#/memories">My Memories</a>
    <a href="#/admin">Admin</a>`;
  footer.appendChild(nav);

  const note = document.createElement("p");
  note.className = "footer-note";
  note.textContent = "Phone numbers and private details never appear publicly. Photos are stored privately and shown only with consent.";
  footer.appendChild(note);

  const line = document.createElement("p");
  line.className = "footer-line";
  line.textContent = `Benz Circle · HT Line · Novotel · Edupugallu — ${BRAND.years}`;
  footer.appendChild(line);

  return footer;
}
