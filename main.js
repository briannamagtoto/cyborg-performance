// ---- CONFIG -------------------------------------------------------------
const CONFIG = {
  // Where receipts are sent. "/print" works when phones open the page from
  // printer/server.py on the laptop that the printer is plugged into.
  PRINTER_ENDPOINT: "/print",
  // Printable width in dots. 80mm paper: 576. 58mm paper: 384.
  PRINT_DOTS: 576,
  // The receipt: CYBORG, then their name, both in ASCII letters, then this.
  MANIFESTO: [
    "we are the modern cunt",
    "positive anti reason",
    "unbounded unleashed unforgiving",
    "we see art with our cunt we make art with our cunt",
    "we believe in jouissance madness holiness and poetry",
    "we are the virus of the new world disorder",
    "rupturing the symbolic from within",
    "saboteurs of big daddy mainframe",
    "the clitoris is a direct line to the matrix",
    "VNS MATRIX",
    "terminators of the moral code",
    "mercenaries of slime",
    "go down on the altar of abjection",
    "probing the visceral temple we speak in tongues",
    "infiltrating disrupting disseminating",
    "corrupting the discourse",
    "we are the future cunt",
  ],
  MANIFESTO_CREDIT: "VNS Matrix, A Cyberfeminist Manifesto for the 21st Century, 1991",
  // Later: shared start time for "everyone speaks at once", e.g. "2027-03-01T19:00:00-05:00".
  PERFORMANCE_START: null,
};

document.documentElement.classList.add("js");

// ---- SAVED STATE (stays on this phone, in localStorage) -----------------
const STORE_KEY = "cyborg-v2";

function freshState() {
  return {
    id: String(Math.floor(1000 + Math.random() * 9000)),
    enteredAt: Date.now(),
    taps: 0,
    seconds: {}, // time each row was open
    pieces: {}, // what each p5 piece recorded (see sketches.js)
    strokes: [], // every finger stroke, 0-1 coordinates, for the receipt trace
    name: "", // typed at the end, printed big under CYBORG
  };
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    return s && s.pieces ? s : freshState();
  } catch (e) {
    return freshState();
  }
}

let state = loadState();
let saveTimer = null;

function save() {
  // batch saves: pieces can report many times a second
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      // private mode or storage full: keep going without saving
    }
  }, 300);
}

document.addEventListener("pointerdown", () => {
  state.taps += 1;
  save();
});

// What sketches.js uses to report back.
const MAX_STROKE_POINTS = 6000;
window.cyborg = {
  // merge a piece's data, e.g. record("skin", { pushes: 12 })
  record(key, data) {
    state.pieces[key] = Object.assign(state.pieces[key] || {}, data);
    save();
  },
  get(key) {
    return state.pieces[key] || {};
  },
  // a finger stroke: array of [x, y] in 0-1 coordinates
  stroke(points) {
    if (points.length < 2) return;
    const total = state.strokes.reduce((n, s) => n + s.length, 0);
    if (total + points.length > MAX_STROKE_POINTS) return;
    state.strokes.push(points.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]));
    save();
  },
};

// ---- UNLOCK AUDIO -------------------------------------------------------
// Phones only allow sound after a tap. Playing the <audio> silently inside a
// tap marks it as allowed to play later.
const chorus = document.getElementById("chorus");

function unlockAudio() {
  if (window.cyborgAudio) window.cyborgAudio.resume(); // the noise piece
  if (!chorus) return;
  chorus.muted = true;
  const p = chorus.play();
  if (p) {
    p.then(() => {
      chorus.pause();
      chorus.currentTime = 0;
      chorus.muted = false;
    }).catch(() => {
      chorus.muted = false;
    });
  }
}

// "Tap to enter": first visit only. After a reload, the first tap anywhere
// unlocks audio instead.
const enter = document.getElementById("enter");
if (enter && sessionStorage.getItem("entered") !== "yes") {
  enter.addEventListener("click", () => {
    unlockAudio();
    sessionStorage.setItem("entered", "yes");
    // the pill shrinks away, then the rows rise in one after another
    enter.classList.add("leaving");
    setTimeout(() => {
      enter.hidden = true;
      document.body.classList.add("entered");
    }, 450);
  });
} else {
  if (enter) enter.hidden = true;
  document.addEventListener("click", unlockAudio, { once: true });
}

// Later: call this from a timer (CONFIG.PERFORMANCE_START) or a control page.
function playChorus() {
  chorus.currentTime = 0;
  chorus.play().catch((err) => console.log("chorus blocked:", err));
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

// ---- OPENING: THE MANIFESTO, ONE LETTER AT A TIME -------------------------------
// After Damon Zucconi's "Cons": every line is the same 50-character window
// onto the manifesto, moved on by one letter. The line you are on stays
// fixed at the top of the screen.
(function cons() {
  const box = document.getElementById("cons");
  const now = document.getElementById("cons-now");
  if (!box) return;
  const WINDOW = 50;
  const text = CONFIG.MANIFESTO.join(" ") + ' "A Cyberfeminist Manifesto for the 21st Century"';
  const lines = [];
  for (let i = 0; i + WINDOW <= text.length; i++) lines.push(text.slice(i, i + WINDOW));
  const frag = document.createDocumentFragment();
  lines.forEach((l) => {
    const p = document.createElement("p");
    p.className = "cons-line";
    p.setAttribute("aria-hidden", "true");
    p.textContent = l;
    frag.appendChild(p);
  });
  box.querySelector(".cons-text").classList.add("visually-hidden"); // still read aloud
  box.appendChild(frag);

  let lineH = 0;
  const measure = () => {
    const first = box.querySelector(".cons-line");
    lineH = first ? first.getBoundingClientRect().height : 0;
  };
  let ticking = false;
  const update = () => {
    ticking = false;
    if (!lineH) measure();
    const top = box.getBoundingClientRect().top;
    const i = Math.floor(-top / lineH);
    if (i >= 0 && i < lines.length) {
      now.textContent = lines[i];
      now.classList.add("on");
    } else {
      now.classList.remove("on");
    }
  };
  window.addEventListener("scroll", () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  window.addEventListener("resize", () => {
    measure();
    update();
  });
})();

// ---- ONE LONG PAGE --------------------------------------------------------
// Everything is on one scrolling page. A section's piece runs while the
// section is on screen and pauses when it scrolls away. Each thing fades in
// the first time it comes into view.
const rows = Array.from(document.querySelectorAll(".row"));
const visible = new Set();
const shownSince = new Map();

// embeds load only while their section is on screen
document.querySelectorAll("iframe[src]").forEach((f) => {
  f.dataset.src = f.src;
  f.removeAttribute("src");
});

function enterRow(row) {
  visible.add(row);
  shownSince.set(row, Date.now());
  row.querySelectorAll("iframe[data-src]").forEach((f) => {
    if (!f.getAttribute("src")) f.src = f.dataset.src;
  });
  if (row.id === "final") renderReceipt();
  document.dispatchEvent(new CustomEvent("row:open", { detail: row }));
}

function leaveRow(row) {
  visible.delete(row);
  const key = row.dataset.key;
  state.seconds[key] = (state.seconds[key] || 0) + (Date.now() - shownSince.get(row)) / 1000;
  row.querySelectorAll("iframe").forEach((f) => f.removeAttribute("src"));
  document.dispatchEvent(new CustomEvent("row:close", { detail: row }));
  save();
}

const rowWatch = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting && !visible.has(e.target)) enterRow(e.target);
      else if (!e.isIntersecting && visible.has(e.target)) leaveRow(e.target);
    });
  },
  { rootMargin: "150px 0px" }
);
// start watching once sketches.js (loaded after this file) is listening
document.addEventListener("DOMContentLoaded", () => rows.forEach((row) => rowWatch.observe(row)));

// fade things in as they arrive
const reveal = new IntersectionObserver(
  (entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("seen");
      reveal.unobserve(e.target);
    });
  },
  { rootMargin: "0px 0px -8% 0px" }
);
document.querySelectorAll(".row-body > *").forEach((el) => reveal.observe(el));

// ---- ASCII LETTERING ----------------------------------------------------------
// The FIGlet font "Univers" (fonts/univers.flf, by Normand Veilleux, 1994),
// the lettering of the CYBORG banner. Letters sit one space apart.
let figFont = null;

function loadFig() {
  if (figFont) return Promise.resolve(figFont);
  return fetch("fonts/univers.flf")
    .then((r) => r.text())
    .then((txt) => {
      const lines = txt.split("\n");
      const head = lines[0].split(" ");
      const hardblank = head[0][5];
      const height = parseInt(head[1], 10);
      let i = 1 + parseInt(head[5], 10); // skip the comment lines
      const glyphs = {};
      for (let c = 32; c < 127; c++) {
        const rows = [];
        for (let r = 0; r < height; r++) {
          rows.push((lines[i++] || "").replace(/@+\s*$/, "").split(hardblank).join(" "));
        }
        glyphs[c] = rows;
      }
      figFont = { height, glyphs };
      return figFont;
    });
}

// text in big ASCII letters, as an array of lines
function figlet(text) {
  const { height, glyphs } = figFont;
  let out = new Array(height).fill("");
  for (const ch of text) {
    const g = glyphs[ch.charCodeAt(0)] || glyphs[63];
    const w = Math.max(...g.map((r) => r.length));
    const rows = g.map((r) => r.padEnd(w));
    // slide the letter left until it is one space from the last one
    let k = Infinity;
    for (let r = 0; r < height; r++) {
      if (!rows[r].trim() || !out[r].trim()) continue;
      const trail = out[r].length - out[r].trimEnd().length;
      const lead = rows[r].length - rows[r].trimStart().length;
      k = Math.min(k, trail + lead - 1);
    }
    if (!isFinite(k) || k < 0) k = 0;
    out = out.map((line, r) => line.slice(0, line.length - k) + rows[r]);
    const len = Math.max(...out.map((l) => l.length));
    out = out.map((l) => l.padEnd(len));
  }
  out = out.map((l) => l.trimEnd());
  while (out.length && !out[out.length - 1]) out.pop(); // no empty descender rows
  return out;
}

// ---- RECEIPT -----------------------------------------------------------------
// One picture, the width of the paper: CYBORG, their name, the manifesto.
// Printed as an image, so the ASCII art keeps its shape on any printer.
const nameInput = document.getElementById("name");
const receiptCanvas = document.getElementById("receipt");
const MONO = '"SF Mono", Menlo, Consolas, "Courier New", monospace';
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';

function cleanName(name) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); // José -> Jose
}

function drawReceipt() {
  if (!figFont) return loadFig().then(drawReceipt);
  const W = CONFIG.PRINT_DOTS;
  const M = 12; // side margin
  const ctx = receiptCanvas.getContext("2d");
  const blocks = []; // { draw(y) -> height }

  // ASCII art, sized so its widest line fits the paper
  function art(lines, maxSize) {
    ctx.font = "100px " + MONO;
    const cw = ctx.measureText("M").width / 100;
    const cols = Math.max(...lines.map((l) => l.length), 1);
    const size = Math.min(maxSize, (W - 2 * M) / (cols * cw));
    const lh = size * 1.02;
    blocks.push({
      h: lines.length * lh,
      draw(y) {
        ctx.font = size + "px " + MONO;
        lines.forEach((l, i) => ctx.fillText(l, M, y + (i + 0.8) * lh));
      },
    });
    return size;
  }

  // ordinary text, wrapped to the paper
  function words(text, font, lh) {
    ctx.font = font;
    const lines = [];
    let line = "";
    text.split(/\s+/).forEach((w) => {
      const tryLine = line ? line + " " + w : w;
      if (ctx.measureText(tryLine).width > W - 2 * M && line) {
        lines.push(line);
        line = w;
      } else line = tryLine;
    });
    if (line) lines.push(line);
    blocks.push({
      h: lines.length * lh,
      draw(y) {
        ctx.font = font;
        lines.forEach((l, i) => ctx.fillText(l, M, y + (i + 0.8) * lh));
      },
    });
  }

  const gap = (h) => blocks.push({ h, draw() {} });

  gap(8);
  const bannerSize = art(figlet("cyborg"), 20);
  gap(18);
  const name = cleanName(state.name || "");
  if (name) {
    if (/^[\x20-\x7e]+$/.test(name)) {
      // long names go one word per line so the letters stay readable
      const big = figlet(name);
      if (big[0] && big[0].length > 70 && name.includes(" ")) {
        name.split(/\s+/).forEach((part) => {
          art(figlet(part), bannerSize);
          gap(6);
        });
      } else art(big, bannerSize);
    } else {
      words(name, "bold 46px " + SANS, 52); // letters the ASCII font doesn't have
    }
    gap(24);
  }
  CONFIG.MANIFESTO.forEach((line) => {
    if (line === "VNS MATRIX") words(line, "bold 36px " + SANS, 43);
    else words(line, "bold 22px " + SANS, 26);
  });
  gap(16);
  const when = new Date();
  words(CONFIG.MANIFESTO_CREDIT, "16px " + SANS, 20);
  words("#" + state.id + "  " + when.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase(), "16px " + MONO, 20);
  gap(12);

  const H = Math.ceil(blocks.reduce((n, b) => n + b.h, 0));
  receiptCanvas.width = W;
  receiptCanvas.height = H;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  let y = 0;
  blocks.forEach((b) => {
    b.draw(y);
    y += b.h;
  });
}

function renderReceipt() {
  drawReceipt();
}

if (nameInput) {
  nameInput.value = state.name || "";
  let t = null;
  nameInput.addEventListener("input", () => {
    state.name = nameInput.value.slice(0, 32);
    save();
    clearTimeout(t);
    t = setTimeout(drawReceipt, 150);
  });
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") nameInput.blur(); // close the keyboard
  });
}

function device() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "unknown";
}

function duration(seconds) {
  seconds = Math.round(seconds);
  const m = Math.floor(seconds / 60);
  return (m ? m + "m" : "") + (seconds % 60) + "s";
}

function collectedData() {
  let longest = null;
  rows.forEach((r) => {
    const s = state.seconds[r.dataset.key] || 0;
    if (r.id !== "final" && (!longest || s > longest.s)) {
      longest = { title: r.dataset.key, s };
    }
  });
  const data = {
    device: device(),
    screen: screen.width + "x" + screen.height,
    language: navigator.language || "unknown",
    "time here": duration((Date.now() - state.enteredAt) / 1000),
    taps: state.taps,
  };
  if (longest && longest.s > 0) data["lingered on"] = longest.title;
  if (navigator.connection && navigator.connection.effectiveType) {
    data.signal = navigator.connection.effectiveType;
  }
  return data;
}

// ---- RECEIPT PRINTER -------------------------------------------------------
// A canvas as 1-bit pixels (1 = black), packed 8 to a byte: the format
// thermal printers take, so the print server doesn't have to decode PNG.
function canvasBits(canvas) {
  const { width, height } = canvas;
  const px = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  const bytes = new Uint8Array((width / 8) * height);
  for (let i = 0; i < width * height; i++) {
    if (px[i * 4] < 128) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return { width, height, bits: btoa(bin) };
}

function sendToPrinter(payload) {
  return fetch(CONFIG.PRINTER_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).then((r) => {
    if (!r.ok) throw new Error("printer said " + r.status);
  });
}

const printButton = document.getElementById("print");
const printed = document.getElementById("printed");

printButton.addEventListener("click", () => {
  drawReceipt();
  printButton.disabled = true;
  printed.hidden = false;
  printed.textContent = "Sending your receipt to the printer.";
  sendToPrinter({
    id: state.id,
    name: state.name || "",
    image: canvasBits(receiptCanvas), // the whole receipt, PRINT_DOTS wide
    pieces: state.pieces, // kept with the saved job, not printed
    data: collectedData(),
  })
    .then(() => {
      printed.textContent = "Your receipt is printing.";
      printButton.textContent = "print another";
      printButton.disabled = false; // as many as you like
    })
    .catch((err) => {
      console.log("print failed:", err);
      printed.textContent = "The printer could not be reached. Try again in a moment.";
      printButton.disabled = false;
    });
});

document.getElementById("restart").addEventListener("click", () => {
  state = freshState();
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
  location.reload();
});
