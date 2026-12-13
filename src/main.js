import "./style.css";
import { supabase, isSupabaseConfigured } from "./supabase.js";

const app = document.querySelector("#app");

const campuses = [
  "Benz Circle",
  "HT Line",
  "Novotel",
  "Edupugallu"
];

const cohorts = {
  Junior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"]
  },
  Senior: {
    MPC: ["NRG", "Mains", "Advanced"],
    BiPC: ["NRG", "Mains", "Advanced"]
  },
  "Long Term": {
    MPC: ["MPC Long Term"],
    BiPC: [
      "Bio Long Term",
      "Bio First Year Mains",
      "Bio Second Year Mains"
    ]
  }
};

const cardMessages = [
  ["THE MAIN CHARACTER", "Your story was never meant to be ordinary. ✨"],
  ["THE CHAOS CREATOR", "Somehow, you made every normal day unforgettable."],
  ["THE MEMORY MAKER", "You turned random moments into core memories. 💗"],
  ["THE PLOT TWIST", "Nobody saw you coming. That's the point."],
  ["THE DAY ONE", "The people around you are lucky to have you."],
  ["THE LEGEND", "No explanation needed. Your presence says enough."]
];

const state = {
  type: "",
  campus: "",
  level: "",
  stream: "",
  cohort: "",
  photo: null,
  card: null
};

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function renderWelcome() {
  app.innerHTML = `
    <main class="page welcome-page">
      <nav class="topbar">
        <a class="brand" href="#">SAWA <span>2K26</span></a>
        <span class="top-note">A little corner of forever 💌</span>
      </nav>

      <section class="hero">
        <div class="floating-emoji emoji-one">💗</div>
        <div class="floating-emoji emoji-two">✨</div>
        <div class="floating-emoji emoji-three">🦋</div>

        <p class="eyebrow">FOUR CAMPUSES · ONE BIG MEMORY</p>
        <h1>THE MEMORY<br /><span>CLUB.</span></h1>
        <p class="hero-copy">
          Four campuses. A thousand stories.<br />
          Zero chance we're forgetting this.
        </p>

        <div class="welcome-sticker">made of memories & a little chaos ♡</div>

        <div class="choice-panel">
          <h2>First things first...</h2>
          <p>Which part of the Memory Club are you joining?</p>
          <div class="choice-grid">
            <button class="choice-card" data-type="Student">
              <span class="choice-emoji">🎀</span>
              <strong>I'm a student</strong>
              <small>Here for the memories</small>
            </button>
            <button class="choice-card" data-type="Staff">
              <span class="choice-emoji">🌷</span>
              <strong>I'm faculty / staff</strong>
              <small>Here for the people</small>
            </button>
          </div>
        </div>
        <p class="tiny-note">A SAWA 2K26 experience · Made with love 💗</p>
      </section>
    </main>
  `;

  app.querySelectorAll("[data-type]").forEach((button) => {
    button.addEventListener("click", () => {
      state.type = button.dataset.type;
      renderRegistration();
    });
  });
}

function renderRegistration() {
  const isStudent = state.type === "Student";

  app.innerHTML = `
    <main class="page form-page">
      <nav class="topbar">
        <a class="brand" href="#">SAWA <span>2K26</span></a>
        <button class="text-button" id="back">← Start again</button>
      </nav>

      <section class="form-shell">
        <div class="form-heading">
          <span class="section-emoji">${isStudent ? "🎀" : "🌷"}</span>
          <p class="eyebrow">YOUR STORY STARTS HERE</p>
          <h1>Let's get to<br /><span>know you.</span></h1>
          <p>
            ${isStudent
              ? "A few little details before we make this memory official."
              : "A little about you, and the people who make this place special."}
          </p>
        </div>

        <form id="registration-form" class="registration-form">
          <label>
            Your name *
            <input name="name" required maxlength="80" placeholder="What should we call you?" />
          </label>

          <label>
            Your campus *
            <select name="campus" required>
              <option value="">Choose your campus</option>
              ${campuses.map((campus) =>
                `<option value="${escapeHTML(campus)}">${escapeHTML(campus)}</option>`
              ).join("")}
            </select>
          </label>

          ${isStudent ? `
            <div class="field-grid">
              <label>
                Your category *
                <select name="level" id="level" required>
                  <option value="">Choose one</option>
                  <option>Junior</option>
                  <option>Senior</option>
                  <option>Long Term</option>
                </select>
              </label>

              <label>
                Your stream *
                <select name="stream" id="stream" required>
                  <option value="">Choose one</option>
                  <option>MPC</option>
                  <option>BiPC</option>
                </select>
              </label>
            </div>

            <label id="cohort-field" class="hidden">
              Your batch *
              <select name="cohort" id="cohort">
                <option value="">Choose your batch</option>
              </select>
            </label>
          ` : `
            <label>
              Your role *
              <select name="role" required>
                <option value="">Choose your role</option>
                <option>Teaching Faculty</option>
                <option>Management</option>
                <option>Administration</option>
                <option>Support Staff</option>
                <option>Other</option>
              </select>
            </label>

            <label>
              Department (optional)
              <input name="department" maxlength="80" placeholder="Your department" />
            </label>
          `}

          <div class="divider"><span>THE OPTIONAL BITS</span></div>

          <label>
            Phone number (optional)
            <input name="phone" type="tel" maxlength="20" placeholder="Only if you want us to contact you" />
          </label>

          <label>
            Instagram username (optional)
            <input name="instagram" maxlength="30" placeholder="@yourusername" />
          </label>

          <div class="photo-box">
            <div>
              <strong>Your photo 📸</strong>
              <p>Upload a picture if you'd like to be part of the memory gallery.</p>
            </div>
            <input id="photo" type="file" accept="image/jpeg,image/png,image/webp" />
            <div id="photo-preview" class="photo-preview">
              <span>YOUR PHOTO WILL APPEAR HERE ✨</span>
            </div>
          </div>

          <div class="consent-box">
            <label class="consent">
              <input type="checkbox" name="consent_gallery" />
              <span>I agree to let the fest team use my photo in the fest gallery. (Optional)</span>
            </label>
            <label class="consent">
              <input type="checkbox" name="consent_contact" />
              <span>I agree to be contacted using the phone number I provided. (Optional)</span>
            </label>
            <label class="consent">
              <input type="checkbox" name="consent_directory" />
              <span>I agree to appear in an opt-in participant directory. (Optional)</span>
            </label>
          </div>

          <p class="privacy-note">
            Your phone number and private details won't appear publicly.
            You can leave optional fields and permissions blank.
          </p>

          <button class="primary-button" type="submit">
            Make this memory official 💗
          </button>
        </form>
      </section>
    </main>
  `;

  app.querySelector("#back").addEventListener("click", renderWelcome);

  if (isStudent) {
    const level = app.querySelector("#level");
    const stream = app.querySelector("#stream");
    const cohortField = app.querySelector("#cohort-field");
    const cohort = app.querySelector("#cohort");

    function updateCohorts() {
      const choices = cohorts[level.value]?.[stream.value] || [];
      cohort.innerHTML = `
        <option value="">Choose your batch</option>
        ${choices.map((choice) =>
          `<option value="${escapeHTML(choice)}">${escapeHTML(choice)}</option>`
        ).join("")}
      `;
      cohortField.classList.toggle("hidden", choices.length === 0);
      cohort.required = choices.length > 0;
    }

    level.addEventListener("change", updateCohorts);
    stream.addEventListener("change", updateCohorts);
  }

  app.querySelector("#photo").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      alert("Please choose a JPG, PNG, or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      alert("Please choose an image smaller than 5 MB.");
      event.target.value = "";
      return;
    }

    state.photo = file;
    const preview = app.querySelector("#photo-preview");
    const url = URL.createObjectURL(file);
    preview.innerHTML = `<img src="${url}" alt="Your selected photo" />`;
  });

  app.querySelector("#registration-form").addEventListener("submit", handleRegistration);
}

async function handleRegistration(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const data = new FormData(form);

  const participant = {
    name: data.get("name").trim(),
    participant_type: state.type,
    campus: data.get("campus"),
    level: data.get("level") || null,
    stream: data.get("stream") || null,
    cohort: data.get("cohort") || null,
    role: data.get("role") || null,
    department: data.get("department") || null,
    phone: data.get("phone") || null,
    instagram: data.get("instagram") || null,
    consent_gallery: data.get("consent_gallery") === "on",
    consent_contact: data.get("consent_contact") === "on",
    consent_directory: data.get("consent_directory") === "on"
  };

  if (!participant.name || !participant.campus) {
    alert("Please complete your name and campus.");
    return;
  }

  if (participant.participant_type === "Student" &&
      (!participant.level || !participant.stream || !participant.cohort)) {
    alert("Please select your category, stream, and batch.");
    return;
  }

  if (isSupabaseConfigured) {
    alert(
      "Your Supabase project is connected, but secure registration upload has not been enabled yet. This version will not send your personal information."
    );
    return;
  }

  // Demo mode: store only on this device. This is not a real registration.
  const demoRecord = {
    ...participant,
    demo_id: `DEMO-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    created_at: new Date().toISOString()
  };

  localStorage.setItem("sawa-demo-registration", JSON.stringify(demoRecord));
  state.card = cardMessages[Math.floor(Math.random() * cardMessages.length)];

  renderMemoryCard(demoRecord);
}

function renderMemoryCard(participant) {
  app.innerHTML = `
    <main class="page result-page">
      <nav class="topbar">
        <a class="brand" href="#">SAWA <span>2K26</span></a>
      </nav>

      <section class="result-shell">
        <p class="eyebrow">IT'S OFFICIAL (WELL, DEMO OFFICIAL) 💌</p>
        <h1>Welcome to<br /><span>the club.</span></h1>

        <div class="memory-card">
          <span class="card-top">THE MEMORY CLUB · SAWA 2K26</span>
          <div class="card-icon">💗</div>
          <p class="card-name">${escapeHTML(state.card[0])}</p>
          <h2>${escapeHTML(participant.name)}</h2>
          <p class="card-message">${escapeHTML(state.card[1])}</p>
          <div class="card-bottom">
            <span>${escapeHTML(participant.campus)}</span>
            <span>${escapeHTML(participant.demo_id)}</span>
          </div>
        </div>

        <p class="result-copy">
          ${escapeHTML(participant.name)}, this is just the beginning.
          Here's to the people, the chaos, and all the little moments. 🦋
        </p>

        <p class="demo-warning">
          DEMO MODE: This card is saved only in this browser.
          Your registration has not been sent to the fest team.
        </p>

        <button class="primary-button" id="again">Back to the beginning ↗</button>
      </section>
    </main>
  `;

  app.querySelector("#again").addEventListener("click", () => {
    Object.assign(state, {
      type: "",
      campus: "",
      level: "",
      stream: "",
      cohort: "",
      photo: null,
      card: null
    });
    renderWelcome();
  });
}

renderWelcome();
