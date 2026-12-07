// p5.js pieces, one per row. Each starts the first time its row opens and
// pauses while the row is closed. What people do is reported to main.js with
// cyborg.record(key, data) and cyborg.stroke(points) and ends up on the receipt.
//
//   chimera    a body drawn in letters; a finger rewrites it as machine code
//   seam       drag the line between machine and body; let go and it wanders
//   edge       grow tendrils from a cell; strange beings they touch are taken in
//   scan       hold a finger on the body; a machine reads it and leaves a mark
//   lineage    slide through the index by year; tap to choose; a thread joins them
//   hand       hold; a hand (GIF) moves only while you touch it
//   noise      hold; static on screen and in the speaker, and it stays
//
// On the laptop, each piece also prints a receipt a moment after you let go.
// If p5 didn't load, the pieces stay hidden and the quotes still show.

(function () {
  if (typeof p5 === "undefined") return;
  document.documentElement.classList.add("p5");

  const FONT = "Helvetica Neue, Helvetica, Arial, sans-serif";
  const PINK = "#ff1755"; // same as --pink in style.css
  const GREEN = PINK; // older name for the accent colour
  const started = new WeakMap();

  // ---- helpers -------------------------------------------------------------
  function localPoint(canvas, e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // pointer down/move/up on a canvas, with our own "finger down" tracking.
  // When a finger lifts and nothing happens for a moment, the piece prints.
  function onPointer(canvas, { down, move, up }) {
    let isDown = false;
    canvas.addEventListener("pointerdown", (e) => {
      isDown = true;
      cancelPrint(canvas);
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      down && down(localPoint(canvas, e), e);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (isDown && move) move(localPoint(canvas, e), e);
    });
    const end = (e) => {
      if (!isDown) return;
      isDown = false;
      up && up(localPoint(canvas, e), e);
      schedulePrint(canvas);
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  // ---- receipts from the pieces --------------------------------------------
  // Only on the laptop (the page opened at localhost), where the printer is.
  // Each receipt is the quote the piece sits under, the piece as it was left,
  // and a line about what was done to it.
  const CAN_PRINT = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const PRINT_W = 576; // dots across the paper
  const IDLE_MS = 2500;
  const timers = new WeakMap();

  // the strip under each piece that says it prints, and shows it happening
  function addCue(piece) {
    if (!CAN_PRINT || (piece.nextElementSibling && piece.nextElementSibling.classList.contains("print-cue"))) return;
    const cue = document.createElement("div");
    cue.className = "print-cue";
    cue.innerHTML = '<span class="print-cue-fill"></span><span class="print-cue-label"></span><span class="print-cue-paper"></span>';
    cue.style.setProperty("--wait", IDLE_MS + 150 + "ms");
    piece.after(cue);
    setCue(piece, "idle");
  }

  const CUE_TEXT = {
    idle: "touch to print a receipt",
    touching: "let go to print",
    waiting: "printing in a moment",
    printing: "printing",
    done: "printed",
    failed: "the printer could not be reached",
  };

  function setCue(piece, state) {
    const cue = piece && piece.nextElementSibling;
    if (!cue || !cue.classList.contains("print-cue")) return;
    cue.dataset.state = state;
    cue.querySelector(".print-cue-label").textContent = CUE_TEXT[state];
    clearTimeout(cue._back);
    if (state === "done" || state === "failed") cue._back = setTimeout(() => setCue(piece, "idle"), 3500);
  }

  function cancelPrint(canvas) {
    clearTimeout(timers.get(canvas));
    setCue(canvas.closest(".piece"), "touching");
  }

  function schedulePrint(canvas) {
    if (!CAN_PRINT) return;
    // keep the picture as it was a few frames after the finger lifted, so the
    // last stroke is drawn; some pieces keep moving after that
    clearTimeout(timers.get(canvas));
    setCue(canvas.closest(".piece"), "waiting");
    timers.set(canvas, setTimeout(() => {
      const snap = document.createElement("canvas");
      snap.width = canvas.width;
      snap.height = canvas.height;
      snap.getContext("2d").drawImage(canvas, 0, 0);
      timers.set(canvas, setTimeout(() => printPiece(canvas, snap), IDLE_MS));
    }, 150));
  }

  function whatWasDone(key, d) {
    switch (key) {
      case "skin": return d.taken && d.taken.length ? ["taken in: " + d.taken.join(", ")] : [];
      case "touch": return d.systems && d.systems.length ? ["read by " + d.systems.join(", ")] : [];
      case "index": return (d.chosen || []).map((c) => c.y + "  " + c.t + (c.a ? ", " + c.a : ""));
      case "writing":
      case "noise": return d.seconds ? ["held for " + d.seconds + " seconds"] : [];
      default: return [];
    }
  }

  function wrap(ctx, text, maxW) {
    const out = [];
    let line = "";
    for (const word of text.split(/\s+/)) {
      const t = line ? line + " " + word : word;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; }
      else line = t;
    }
    if (line) out.push(line);
    return out;
  }

  // grayscale and Atkinson dither, the same look as the flipbook strips
  function dither(ctx, x0, y0, w, h) {
    const img = ctx.getImageData(x0, y0, w, h), d = img.data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x, v = g[i], n = v > 128 ? 255 : 0, e = (v - n) / 8;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = n;
        for (const [dx, dy] of [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]]) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < w && yy < h) g[yy * w + xx] += e;
        }
      }
    ctx.putImageData(img, x0, y0);
  }

  function printPiece(canvas, snap) {
    const piece = canvas.closest(".piece");
    const row = canvas.closest(".row");
    const key = row ? row.dataset.key : "";
    // the quote the piece sits under
    let quote = "", haraway = false;
    for (let n = piece.previousElementSibling; n; n = n.previousElementSibling) {
      const q = n.querySelector && n.querySelector("blockquote");
      if (q) { quote = q.textContent.trim(); haraway = n.classList.contains("haraway"); break; }
    }
    const done = whatWasDone(key, cyborg.get(key) || {});
    setCue(piece, "printing");

    const PAD = 18, inner = PRINT_W - PAD * 2;
    const out = document.createElement("canvas");
    out.width = PRINT_W;
    const ctx = out.getContext("2d");
    const QF = "bold 24px " + FONT, SF = "20px " + FONT, CF = "17px " + FONT;
    ctx.font = QF;
    const qLines = quote ? wrap(ctx, quote, inner) : [];
    ctx.font = SF;
    const dLines = done.flatMap((t) => wrap(ctx, t, inner));
    const ih = Math.round((snap.height * PRINT_W) / snap.width);
    let H = PAD + qLines.length * 30 + (haraway ? 30 : 0) + 20 + ih + 20 + dLines.length * 26 + 50;
    out.height = H;

    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, PRINT_W, H);
    ctx.fillStyle = "#000";
    ctx.textBaseline = "top";
    let y = PAD;
    ctx.font = QF;
    for (const l of qLines) { ctx.fillText(l, PAD, y); y += 30; }
    if (haraway) { ctx.font = CF; ctx.fillText("Donna Haraway, A Cyborg Manifesto, 1985", PAD, y + 6); y += 30; }
    y += 20;
    ctx.drawImage(snap, 0, y, PRINT_W, ih);
    dither(ctx, 0, y, PRINT_W, ih);
    y += ih + 20;
    ctx.fillStyle = "#000";
    ctx.font = SF;
    for (const l of dLines) { ctx.fillText(l, PAD, y); y += 26; }

    // 1-bit rows, the format the print server takes
    const px = ctx.getImageData(0, 0, PRINT_W, H).data;
    const bytes = new Uint8Array((PRINT_W / 8) * H);
    for (let i = 0; i < PRINT_W * H; i++) if (px[i * 4] < 128) bytes[i >> 3] |= 0x80 >> (i & 7);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    fetch("/print", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "piece-" + key, kind: "piece", image: { width: PRINT_W, height: H, bits: btoa(bin) } }),
    })
      .then((r) => setCue(piece, r.ok ? "done" : "failed"))
      .catch((err) => { console.log("piece print failed:", err); setCue(piece, "failed"); });
  }

  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function throttle(fn, ms) {
    let last = 0;
    return (...a) => {
      const now = Date.now();
      if (now - last > ms) { last = now; fn(...a); }
    };
  }

  // ---- chimera ---------------------------------------------------------------
  // The figure is drawn in letters, the words of a body. Where a finger passes,
  // the letters are rewritten as machine code that keeps flickering. The body
  // slowly grows back in at the edges, so the figure is never all one thing.
  function chimera(el, key) {
    const FLESH = "flesh blood bone skin hair breath milk sweat spit nerve womb tongue cell ";
    const CODE = "01010110<>/\\|=+#";
    return new p5((p) => {
      let w, h, cols, rows, cw, ch;
      let dark = [];   // 0-1, how dark the picture is in each cell
      let mach = [];   // 1 = machine, 0 = organism
      let glyph = [];  // the machine glyph shown now
      let total = 0;
      let photo = null;
      let last = null;
      let pct = cyborg.get(key).machine || 0;
      const report = throttle(() => cyborg.record(key, { machine: pct }), 300);

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 1.48);
        p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
        p.frameRate(30);
        const c = p.createCanvas(w, h);
        cols = w < 420 ? 52 : 70;
        cw = w / cols;
        ch = cw * 1.55;
        rows = Math.floor(h / ch);
        loadImg(el.dataset.src).then((im) => {
          photo = im;
          // sample the picture into the grid, cover-cropped
          const g = document.createElement("canvas");
          g.width = cols; g.height = rows;
          const gx = g.getContext("2d");
          const iw = im.naturalWidth, ih = im.naturalHeight;
          const s = Math.max(cols / iw, (rows * 1.55) / ih);
          const dw = iw * s, dh = (ih * s) / 1.55;
          gx.drawImage(im, (cols - dw) / 2, (rows - dh) / 2, dw, dh);
          const d = gx.getImageData(0, 0, cols, rows).data;
          let lo = 1, hi = 0;
          for (let i = 0; i < cols * rows; i++) {
            const v = 1 - Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255; // coloured backdrop drops out, black stays
            dark[i] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
          }
          for (let i = 0; i < dark.length; i++) {
            const v = (dark[i] - lo) / Math.max(0.01, hi - lo);
            dark[i] = v < 0.25 ? 0 : Math.pow((v - 0.25) / 0.75, 1.3);
            if (dark[i]) total++;
            mach[i] = 0;
            glyph[i] = CODE[(Math.random() * CODE.length) | 0];
          }
        });
        const rewrite = (pt) => {
          if (!dark.length) return;
          // fill in between pointer events so fast strokes leave no gaps
          const from = last || pt;
          const steps = Math.max(1, Math.ceil(Math.hypot(pt.x - from.x, pt.y - from.y) / (cw * 0.8)));
          for (let k = 0; k <= steps; k++) {
            const x = from.x + ((pt.x - from.x) * k) / steps, y = from.y + ((pt.y - from.y) * k) / steps;
            const cx = Math.floor(x / cw), cy = Math.floor(y / ch), R = 3;
            for (let yy = cy - R; yy <= cy + R; yy++)
              for (let xx = cx - R; xx <= cx + R; xx++) {
                if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue;
                if ((xx - cx) ** 2 + ((yy - cy) * 1.5) ** 2 <= R * R) mach[yy * cols + xx] = 1;
              }
          }
          last = pt;
        };
        onPointer(c.elt, {
          down: (pt) => { last = null; rewrite(pt); },
          move: rewrite,
          up: () => { last = null; },
        });
      };

      p.draw = () => {
        p.background(255);
        if (!dark.length) return;
        const ctx = p.drawingContext;
        // the photo, faint, so the figure reads behind its letters
        const iw = photo.naturalWidth, ih = photo.naturalHeight, sc = Math.max(w / iw, h / ih);
        ctx.save();
        ctx.globalAlpha = 0.16;
        ctx.filter = "grayscale(1)";
        ctx.drawImage(photo, (w - iw * sc) / 2, (h - ih * sc) / 2, iw * sc, ih * sc);
        ctx.restore();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        // letters come in four sizes, bigger where the picture is darker
        let m = 0;
        for (let size = 1; size <= 4; size++) {
          ctx.font = Math.round(ch * (0.3 + 0.17 * size)) + "px Menlo, Consolas, monospace";
          for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
              const i = y * cols + x, v = dark[i];
              if (!v || Math.min(4, Math.ceil(v * 4)) !== size) continue;
              let c;
              if (mach[i]) {
                m++;
                if (Math.random() < 0.08) glyph[i] = CODE[(Math.random() * CODE.length) | 0];
                c = glyph[i];
                ctx.fillStyle = PINK;
                // organism creeps back in from the edges of the rewritten patch
                if (Math.random() < 0.004) {
                  const n = [i - 1, i + 1, i - cols, i + cols];
                  if (n.some((j) => dark[j] && !mach[j])) mach[i] = 0;
                }
              } else {
                c = FLESH[(i + y * 7) % FLESH.length];
                if (c === " ") continue;
                ctx.fillStyle = "#111";
              }
              ctx.fillText(c, x * cw + cw / 2, y * ch + ch / 2);
            }
          }
        }
        const now = Math.round((100 * m) / Math.max(1, total));
        if (now !== pct) { pct = now; report(); }
      };
    }, el);
  }

  // ---- seam ------------------------------------------------------------------
  // The poster is split down the middle: machine on the left, body on the
  // right. Drag the line between them and the halves slide with it. Let go
  // and the line keeps wandering by itself; it never settles where it was.
  // The poster reacts: the arm's veins pulse like a heartbeat that races as
  // the machine pushes in, the machine's lights flicker, and a fast drag
  // tears the seam into glitch slices and throws sparks.
  function seam(el, key) {
    const SPLIT = 0.477; // where the poster's own seam is, as a share of its width
    return new p5((p) => {
      let w, h, img, veins, lights;
      let s = 0; // where the seam is now, in canvas pixels
      let prevS = 0;
      let energy = 0; // how torn the seam is, from how fast it moved
      let beat = 0; // heartbeat phase
      let dragging = false;
      let path = [];
      const sparks = [];
      const report = throttle(() => cyborg.record(key, { machine: s / w }), 400);

      // two masks from the poster: red veins (body side), bright parts (machine side)
      function masks(im) {
        const iw = im.naturalWidth, ih = im.naturalHeight, sx = iw * SPLIT;
        const src = document.createElement("canvas");
        src.width = iw;
        src.height = ih;
        const sc = src.getContext("2d");
        sc.drawImage(im, 0, 0);
        const d = sc.getImageData(0, 0, iw, ih).data;
        const make = (test, rgb) => {
          const c = document.createElement("canvas");
          c.width = iw;
          c.height = ih;
          const cc = c.getContext("2d");
          const out = cc.createImageData(iw, ih);
          for (let y = 0; y < ih; y++) {
            for (let x = 0; x < iw; x++) {
              const i = (y * iw + x) * 4;
              if (test(d[i], d[i + 1], d[i + 2], x)) {
                out.data[i] = rgb[0];
                out.data[i + 1] = rgb[1];
                out.data[i + 2] = rgb[2];
                out.data[i + 3] = 255;
              }
            }
          }
          cc.putImageData(out, 0, 0);
          return c;
        };
        veins = make((r, g, b, x) => x > sx && r > 150 && r - g > 70 && r - b > 70, [255, 23, 85]);
        lights = make((r, g, b, x) => x < sx - 2 && r + g + b > 600, [255, 255, 255]);
      }

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 1.5);
        const c = p.createCanvas(w, h);
        s = prevS = w * SPLIT;
        loadImg(el.dataset.src).then((im) => {
          h = Math.round((w * im.naturalHeight) / im.naturalWidth);
          p.resizeCanvas(w, h);
          try {
            masks(im);
          } catch (err) {} // no masks: the poster still slides
          img = im;
        });
        onPointer(c.elt, {
          down: (pt) => {
            dragging = true;
            path = [pt];
            s = p.constrain(pt.x, 0, w);
          },
          move: (pt) => {
            path.push(pt);
            s = p.constrain(pt.x, 0, w);
            report();
          },
          up: () => {
            dragging = false;
            cyborg.stroke(path.map((q) => [q.x / w, q.y / h]));
            cyborg.record(key, { machine: s / w });
          },
        });
      };

      p.draw = () => {
        p.background(0);
        if (!img) return;
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const sx = iw * SPLIT; // the seam in the picture
        const k = w / iw;
        if (!dragging) {
          // let go: the line drifts on its own
          const target = w * (SPLIT + (p.noise(p.millis() / 3000) - 0.5) * 0.5);
          s += (target - s) * 0.015;
        }
        const v = Math.abs(s - prevS);
        prevS = s;
        energy = Math.min(1, energy * 0.9 + v * 0.03);

        const ctx = p.drawingContext;
        const drawHalves = (src) => {
          ctx.drawImage(src, 0, 0, sx, ih, s - sx * k, 0, sx * k, h); // machine half rides the seam
          ctx.drawImage(src, sx, 0, iw - sx, ih, s, 0, (iw - sx) * k, h); // body half rides the seam
        };
        drawHalves(img);

        // the machine's lights flicker, more the more room the machine has
        const machine = s / w;
        if (lights) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = p.noise(p.millis() / 90) > 0.62 - machine * 0.25 ? 0.25 + energy * 0.5 : 0;
          ctx.shadowColor = "#ffffff";
          ctx.shadowBlur = 8;
          ctx.drawImage(lights, 0, 0, sx, ih, s - sx * k, 0, sx * k, h);
          ctx.restore();
        }

        // the veins beat; the heart races as the machine pushes into the body
        const bpm = p.lerp(55, 150, p.constrain((machine - 0.2) / 0.7, 0, 1));
        beat = (beat + (bpm / 60) * (p.deltaTime / 1000)) % 1;
        const pulse = Math.exp(-Math.pow((beat - 0.1) / 0.05, 2)) + 0.6 * Math.exp(-Math.pow((beat - 0.3) / 0.06, 2));
        if (veins) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, pulse);
          ctx.shadowColor = PINK;
          ctx.shadowBlur = 6 + pulse * 14;
          ctx.drawImage(veins, sx, 0, iw - sx, ih, s, 0, (iw - sx) * k, h);
          ctx.restore();
        }

        // a fast drag tears the seam: slices of the picture slip sideways
        if (energy > 0.05) {
          const n = Math.floor(3 + energy * 14);
          for (let i = 0; i < n; i++) {
            const y = p.random(h);
            const sh = p.random(3, 14);
            const band = 20 + energy * 90;
            const x0 = Math.max(0, s - band);
            const bw = Math.min(w - x0, band * 2);
            const dx = p.random(-1, 1) * energy * 40;
            ctx.drawImage(ctx.canvas, x0 * p.pixelDensity(), y * p.pixelDensity(), bw * p.pixelDensity(), sh * p.pixelDensity(), x0 + dx, y, bw, sh);
          }
          if (dragging && v > 2) {
            for (let i = 0; i < Math.min(6, v / 2); i++) {
              sparks.push({ x: s, y: p.random(h), vx: p.random(-3, 3), vy: p.random(-2, 1), life: 1 });
            }
          }
        }

        // sparks
        p.noStroke();
        for (let i = sparks.length - 1; i >= 0; i--) {
          const q = sparks[i];
          q.x += q.vx;
          q.y += q.vy;
          q.vy += 0.15;
          q.life -= 0.04;
          if (q.life <= 0) {
            sparks.splice(i, 1);
            continue;
          }
          p.fill(i % 2 ? 255 : PINK);
          p.circle(q.x, q.y, 3 * q.life + 1);
        }

        // the seam, like the leader lines on the page; it jitters when torn
        const jx = (p.random() - 0.5) * energy * 6;
        p.stroke(PINK);
        p.strokeWeight(2);
        p.line(s + jx, 0, s + jx, h);
        p.fill(255);
        p.circle(s + jx, h / 2, 12 + pulse * 4);
      };
    }, el);
  }

  // ---- edge ------------------------------------------------------------------
  // The body as a breathing cell. Drag outward and it grows a tendril that
  // follows your finger and stays, twitching, with pulses running along it.
  // Strange beings drift around it. Any a tendril touches is taken in and
  // carried; the body grows, and a line underneath lists what it now includes.
  function edge(el, key) {
    const BEINGS = [
      "a bacterial colony", "a satellite", "whale song", "an octopus arm",
      "a server in Oregon", "a stranger's DNA", "the moon's pull", "lichen",
      "lab-grown skin", "a swarm of drones", "your mother's cells",
      "the algorithm that knows your cycle",
    ];
    return new p5((p) => {
      let w, h, cx, cy, R;
      const tendrils = []; // { pts: [{x,y}], seed }
      let beings = []; // { word, x, y, seed, tw, held: {t, i} | null }
      let growing = null;
      let path = [];
      const taken = (cyborg.get(key).taken || []).slice();

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 1.3);
        const c = p.createCanvas(w, h);
        cx = w / 2;
        cy = h * 0.45;
        R = w * 0.13;
        p.textFont(FONT);
        p.textSize(11);
        BEINGS.forEach((word, i) => {
          const tw = p.textWidth(word) + 14;
          let x, y;
          for (let tries = 0; tries < 300; tries++) {
            x = p.random(tw / 2 + 4, w - tw / 2 - 4);
            y = p.random(16, h - 70);
            if (p.dist(x, y, cx, cy) < R + 50) continue;
            if (beings.some((o) => Math.abs(o.x - x) < (o.tw + tw) / 2 + 6 && Math.abs(o.y - y) < 26)) continue;
            break;
          }
          beings.push({ word, x, y, seed: i * 13.7, tw, held: null });
        });

        onPointer(c.elt, {
          down: (pt) => {
            // the tendril starts at the edge of the body nearest the finger
            const a = Math.atan2(pt.y - cy, pt.x - cx);
            const r = bodyR();
            growing = { pts: [{ x: cx + Math.cos(a) * r * 0.8, y: cy + Math.sin(a) * r * 0.8 }], seed: p.random(1000) };
            tendrils.push(growing);
            if (tendrils.length > 9) {
              const old = tendrils.shift();
              beings.forEach((b) => { if (b.held && b.held.t === old) b.held = null; });
            }
            path = [pt];
            extend(pt);
          },
          move: (pt) => {
            path.push(pt);
            if (growing) extend(pt);
          },
          up: () => {
            growing = null;
            cyborg.stroke(path.map((q) => [q.x / w, q.y / h]));
          },
        });
      };

      const bodyR = () => R + taken.length * 3;

      // add points to the growing tendril, every 7 pixels along the finger's path
      function extend(pt) {
        const pts = growing.pts;
        let last = pts[pts.length - 1];
        let d = p.dist(last.x, last.y, pt.x, pt.y);
        while (d > 7 && pts.length < 160) {
          const nx = last.x + ((pt.x - last.x) / d) * 7;
          const ny = last.y + ((pt.y - last.y) / d) * 7;
          last = { x: nx, y: ny };
          pts.push(last);
          d = p.dist(last.x, last.y, pt.x, pt.y);
        }
      }

      // where point i of a tendril is right now, with its twitch
      function at(t, i, time) {
        const q = t.pts[i];
        const k = i / Math.max(1, t.pts.length - 1);
        const amp = 2 + k * 9;
        return {
          x: q.x + (p.noise(t.seed, i * 0.08, time) - 0.5) * amp * 2,
          y: q.y + (p.noise(t.seed + 50, i * 0.08, time) - 0.5) * amp * 2,
        };
      }

      p.draw = () => {
        p.background(255);
        const time = p.millis() / 1600;

        // tendrils: tapered, hairy, with pulses running outward
        tendrils.forEach((t) => {
          const n = t.pts.length;
          if (n < 2) return;
          const P = t.pts.map((_, i) => at(t, i, time));
          p.stroke(PINK);
          for (let i = 1; i < n; i++) {
            p.strokeWeight(p.map(i, 0, n, 5, 1.2));
            p.line(P[i - 1].x, P[i - 1].y, P[i].x, P[i].y);
            if (i % 5 === 0) {
              // little hairs off the side
              const dx = P[i].x - P[i - 1].x, dy = P[i].y - P[i - 1].y;
              const L = Math.hypot(dx, dy) || 1;
              const side = i % 10 === 0 ? 1 : -1;
              const len = 5 + p.noise(t.seed, i, time * 2) * 9;
              p.strokeWeight(0.8);
              p.line(P[i].x, P[i].y, P[i].x + (-dy / L) * len * side, P[i].y + (dx / L) * len * side);
            }
          }
          p.noStroke();
          p.fill(PINK);
          for (let k = 0; k < 2; k++) {
            const ph = (p.millis() / 1400 + k * 0.5 + t.seed) % 1;
            const q = P[Math.floor(ph * (n - 1))];
            p.circle(q.x, q.y, 5);
          }
        });

        // the body: a breathing cell
        const r = bodyR();
        p.fill(255, 23, 85, 40);
        p.stroke(PINK);
        p.strokeWeight(2);
        p.beginShape();
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * p.TWO_PI;
          const rr = r * (1 + (p.noise(Math.cos(a) + 1, Math.sin(a) + 1, time) - 0.5) * 0.35);
          p.vertex(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        p.endShape(p.CLOSE);

        // beings: drift until a tendril touches them, then ride along it
        p.textAlign(p.CENTER, p.CENTER);
        beings.forEach((b) => {
          let x, y;
          if (b.held) {
            const q = at(b.held.t, b.held.i, time);
            x = p.constrain(q.x, b.tw / 2 + 2, w - b.tw / 2 - 2); // stay on screen
            y = p.constrain(q.y, 12, h - 70);
          } else {
            b.x += (p.noise(b.seed, time * 0.6) - 0.5) * 0.9;
            b.y += (p.noise(b.seed + 9, time * 0.6) - 0.5) * 0.9;
            // keep clear of the other free ones and of the body
            beings.forEach((o) => {
              if (o === b || o.held) return;
              const ox = (o.tw + b.tw) / 2 + 6 - Math.abs(o.x - b.x);
              const oy = 26 - Math.abs(o.y - b.y);
              if (ox > 0 && oy > 0) {
                if (oy < ox) b.y += (b.y < o.y ? -1 : 1) * Math.min(oy, 1.5);
                else b.x += (b.x < o.x ? -1 : 1) * Math.min(ox, 1.5);
              }
            });
            const dc = p.dist(b.x, b.y, cx, cy);
            if (dc < bodyR() + 30) {
              b.x += ((b.x - cx) / (dc || 1)) * 1.5;
              b.y += ((b.y - cy) / (dc || 1)) * 1.5;
            }
            b.x = p.constrain(b.x, b.tw / 2 + 2, w - b.tw / 2 - 2);
            b.y = p.constrain(b.y, 14, h - 70);
            x = b.x;
            y = b.y;
            // touched by any tendril?
            for (const t of tendrils) {
              for (let i = 2; i < t.pts.length; i += 2) {
                const q = at(t, i, time);
                if (Math.abs(q.x - x) < b.tw / 2 && Math.abs(q.y - y) < 12) {
                  b.held = { t, i };
                  if (!taken.includes(b.word)) {
                    taken.push(b.word);
                    cyborg.record(key, { taken });
                  }
                  break;
                }
              }
              if (b.held) break;
            }
          }
          const on = !!b.held;
          p.strokeWeight(1.2);
          if (on) {
            p.noStroke();
            p.fill(PINK);
          } else {
            p.stroke(0, 60);
            p.fill(255);
          }
          p.rect(x - b.tw / 2, y - 10, b.tw, 20, 10);
          p.noStroke();
          p.fill(on ? 255 : 70);
          p.text(b.word, x, y + 1);
        });

        // what the body includes now
        if (taken.length) {
          p.fill(PINK);
          p.textAlign(p.LEFT, p.TOP);
          p.textSize(12);
          p.text("The body now includes " + taken.join(", ") + ".", 12, h - 58, w - 24, 56);
          p.textSize(11);
        }
      };
    }, el);
  }

  // ---- scan ------------------------------------------------------------------
  // Hold a finger on the body and a machine reads it. Each finished reading
  // leaves a fingerprint and a label on the picture.
  function scan(el, key) {
    const SYSTEMS = [
      "FINGERPRINT RECOGNITION",
      "SKIN READING",
      "EAR IDENTIFICATION",
      "EYES SCANNER",
      "HEAT SIGNATURE",
      "AGE ESTIMATE",
      "GENDER ESTIMATE",
      "IDENTITY MATCH",
    ];
    return new p5((p) => {
      let w, h, img;
      let finger = null; // { x, y, start, system, path }
      const marks = []; // finished readings
      const saved = cyborg.get(key);
      let readBy = (saved.systems || []).slice();
      let scans = saved.scans || 0;

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 0.66);
        const c = p.createCanvas(w, h);
        p.textFont(FONT);
        loadImg(el.dataset.src).then((im) => {
          h = Math.round((w * im.naturalHeight) / im.naturalWidth);
          p.resizeCanvas(w, h);
          img = im;
        });
        onPointer(c.elt, {
          down: (pt) => {
            finger = { x: pt.x, y: pt.y, start: p.millis(), system: SYSTEMS[scans % SYSTEMS.length], path: [pt] };
          },
          move: (pt) => {
            if (!finger) return;
            finger.path.push(pt);
            // the reading follows the finger, slowly
            finger.x += (pt.x - finger.x) * 0.3;
            finger.y += (pt.y - finger.y) * 0.3;
          },
          up: () => {
            if (finger) cyborg.stroke(finger.path.map((q) => [q.x / w, q.y / h]));
            finger = null;
          },
        });
      };

      // concentric wobbly rings, like a fingerprint
      function print(x, y, r, seed, amount) {
        p.noFill();
        p.stroke(PINK);
        p.strokeWeight(1);
        p.randomSeed(seed);
        const rings = Math.floor(9 * amount);
        for (let i = 1; i <= rings; i++) {
          const rr = (r * i) / 9;
          const gap = p.random(0, p.TWO_PI);
          p.beginShape();
          for (let a = gap + 0.4; a < gap + p.TWO_PI - 0.2; a += 0.25) {
            const wob = 1 + (p.noise(seed + i, a) - 0.5) * 0.25;
            p.vertex(x + Math.cos(a) * rr * wob, y + Math.sin(a) * rr * 1.3 * wob);
          }
          p.endShape();
        }
      }

      // a green pill with black text
      function label(x, y, text) {
        p.textSize(10);
        const tw = p.textWidth(text);
        const lx = p.constrain(x - tw / 2 - 8, 2, w - tw - 18);
        p.fill(GREEN);
        p.stroke(PINK);
        p.strokeWeight(1);
        p.rect(lx, y - 12, tw + 16, 17, 9);
        p.noStroke();
        p.fill(255);
        p.textAlign(p.LEFT, p.BASELINE);
        p.text(text, lx + 8, y);
      }

      p.draw = () => {
        p.background(255);
        if (img) p.drawingContext.drawImage(img, 0, 0, w, h);
        // readings in the same place stack their labels upward
        const near = (x, y, upto) => marks.slice(0, upto).filter((o) => Math.hypot(o.x - x, o.y - y) < 40).length;
        marks.forEach((m, i) => {
          print(m.x, m.y, 26, m.seed, 1);
          label(m.x, m.y - 40 - near(m.x, m.y, i) * 20, m.system + " 100%");
        });
        if (!finger) return;
        const t = Math.min(1, (p.millis() - finger.start) / 2200);
        const { x, y } = finger;
        // a box closing in, a line sweeping through it
        const box = 70 - t * 30;
        p.noFill();
        p.stroke(PINK);
        p.strokeWeight(1.5);
        const c = 10;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
          p.line(x + sx * box, y + sy * box, x + sx * (box - c), y + sy * box);
          p.line(x + sx * box, y + sy * box, x + sx * box, y + sy * (box - c));
        });
        const sweep = y - box + ((p.millis() / 4) % (box * 2));
        p.stroke(GREEN);
        p.strokeWeight(3);
        p.line(x - box, sweep, x + box, sweep);
        print(x, y, 26, scans * 7 + 1, t);
        label(x, y - 40 - near(x, y, marks.length) * 20, finger.system + " " + Math.round(t * 100) + "%");
        if (t >= 1) {
          marks.push({ x, y, system: finger.system, seed: scans * 7 + 1 });
          scans += 1;
          if (!readBy.includes(finger.system)) readBy.push(finger.system);
          cyborg.record(key, { scans, systems: readBy });
          // keep holding and the next system starts reading
          finger.start = p.millis();
          finger.system = SYSTEMS[scans % SYSTEMS.length];
        }
      };
    }, el);
  }

  // ---- hand ------------------------------------------------------------------
  // A moving hand (a GIF), frozen until someone touches it. While a finger is
  // on it, it moves, leaving a faint pink afterimage; let go and it stops
  // wherever it was.
  function hand(el, key) {
    return new p5((p) => {
      let w, h, gif, held = false, drawn = false;
      let seconds = cyborg.get(key).seconds || 0;
      p.setup = () => {
        w = el.clientWidth;
        const ratio = parseFloat(el.dataset.ratio || "0.5633");
        h = Math.round(w * ratio);
        const c = p.createCanvas(w, h);
        // the GIF has to be on the page for the browser to animate it
        gif = document.createElement("img");
        gif.src = el.dataset.src;
        gif.alt = "";
        gif.setAttribute("aria-hidden", "true");
        gif.style.cssText = "position:absolute;width:1px;height:1px;opacity:0.01;pointer-events:none;left:0;top:0";
        el.style.position = "relative";
        el.appendChild(gif);
        onPointer(c.elt, {
          down: () => { held = true; },
          up: () => {
            held = false;
            cyborg.record(key, { seconds: Math.round(seconds) });
          },
        });
      };
      p.draw = () => {
        if (!gif.complete || !gif.naturalWidth) return;
        const ctx = p.drawingContext;
        if (!drawn) {
          ctx.drawImage(gif, 0, 0, w, h);
          drawn = true;
        }
        if (!held) return; // frozen
        seconds += p.deltaTime / 1000;
        // the new frame over the old one, so movement leaves a trace
        ctx.globalAlpha = 0.45;
        ctx.drawImage(gif, 0, 0, w, h);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = "rgba(255, 23, 85, 0.06)";
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "source-over";
      };
    }, el);
  }

  // ---- lineage ---------------------------------------------------------------
  // The Cyberfeminism Index as a timeline, 1985 to 2023, down the left edge.
  // Slide a finger up and down to move through the years; that year's
  // projects come up beside it. Tap the ones you choose, and a thread joins
  // everything you have chosen across the years: affinity, not identity.
  function lineage(el, key) {
    return new p5((p) => {
      let w, h, top, bottom;
      const AX = 58; // x of the timeline
      const Y0 = 1985, Y1 = 2023;
      let byYear = {};
      let year = 1991;
      let shown = []; // pills on screen: { e, x, y, w, h }
      let chosen = (cyborg.get(key).chosen || []).slice(); // [{ t, a, y }]
      let start = null, moved = false;
      const MAXSHOW = 7;

      const yOf = (yr) => p.map(yr, Y0, Y1, top, bottom);
      const yearAt = (py) => Math.round(p.constrain(p.map(py, top, bottom, Y0, Y1), Y0, Y1));
      const isChosen = (e) => chosen.some((c) => c.t === e.t);

      function layout() {
        const list = byYear[year] || [];
        // the same few each time you come back to a year
        const pick = list.length <= MAXSHOW ? list : list.filter((_, i) => i % Math.ceil(list.length / MAXSHOW) === 0).slice(0, MAXSHOW);
        const ph = 36, gap = 6;
        const total = pick.length * (ph + gap) - gap;
        let y0 = p.constrain(yOf(year) - total / 2, 8, h - 8 - total);
        const x = AX + 28;
        const pw = w - x - 10;
        shown = pick.map((e, i) => ({ e, x, y: y0 + i * (ph + gap), w: pw, h: ph }));
      }

      function fit(text, size, maxW) {
        p.textSize(size);
        if (p.textWidth(text) <= maxW) return text;
        while (text.length > 1 && p.textWidth(text + "…") > maxW) text = text.slice(0, -1);
        return text.trimEnd() + "…";
      }

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 1.35);
        top = 26;
        bottom = h - 26;
        const c = p.createCanvas(w, h);
        p.textFont(FONT);
        fetch("cfi.json?v=2")
          .then((r) => r.json())
          .then((all) => {
            all.forEach((e) => {
              if (e.y >= Y0 && e.y <= Y1) (byYear[e.y] = byYear[e.y] || []).push(e);
            });
            layout();
          })
          .catch(() => {});
        onPointer(c.elt, {
          down: (pt) => {
            start = pt;
            moved = false;
          },
          move: (pt) => {
            if (!moved && Math.abs(pt.y - start.y) + Math.abs(pt.x - start.x) < 8) return;
            moved = true;
            const yr = yearAt(pt.y);
            if (yr !== year) {
              year = yr;
              layout();
            }
          },
          up: (pt) => {
            if (moved) return;
            const hit = shown.find((s) => pt.x > s.x && pt.x < s.x + s.w && pt.y > s.y && pt.y < s.y + s.h);
            if (hit) {
              if (isChosen(hit.e)) chosen = chosen.filter((c) => c.t !== hit.e.t);
              else chosen.push({ t: hit.e.t, a: hit.e.a || "", y: hit.e.y });
              cyborg.record(key, { chosen });
            } else if (pt.x < AX + 20) {
              year = yearAt(pt.y); // a tap on the timeline jumps there
              layout();
            }
          },
        });
      };

      p.draw = () => {
        p.background(255);

        // the timeline, with a tick for how much happened each year
        p.stroke(0, 60);
        p.strokeWeight(1);
        p.line(AX, top, AX, bottom);
        for (let yr = Y0; yr <= Y1; yr++) {
          const n = (byYear[yr] || []).length;
          p.stroke(0, 40);
          p.line(AX + 3, yOf(yr), AX + 3 + Math.min(18, n / 6), yOf(yr));
        }
        p.noStroke();
        p.fill(0, 110);
        p.textSize(10);
        p.textAlign(p.RIGHT, p.CENTER);
        [1985, 1995, 2005, 2015].forEach((yr) => p.text(yr, AX - 8, yOf(yr)));

        // the thread through everything chosen, in the order it was chosen
        const pts = chosen.map((c, i) => ({ x: AX, y: yOf(c.y) + ((i * 7) % 5) - 2 }));
        p.noFill();
        p.stroke(PINK);
        p.strokeWeight(1.5);
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          const bulge = Math.min(AX - 8, 12 + Math.abs(b.y - a.y) * 0.3);
          p.bezier(a.x, a.y, a.x - bulge, a.y, b.x - bulge, b.y, b.x, b.y);
        }
        p.noStroke();
        p.fill(PINK);
        pts.forEach((q) => p.circle(q.x, q.y, 7));

        // this year
        const cy = yOf(year);
        p.fill(PINK);
        p.circle(AX, cy, 11);
        p.stroke(PINK);
        p.strokeWeight(1);
        shown.forEach((s) => p.line(AX + 6, cy, s.x, s.y + s.h / 2));
        p.noStroke();

        // that year's projects
        shown.forEach((s) => {
          const on = isChosen(s.e);
          p.strokeWeight(1.5);
          p.stroke(PINK);
          p.fill(on ? PINK : 255);
          p.rect(s.x, s.y, s.w, s.h, 10);
          p.noStroke();
          p.fill(on ? 255 : 0);
          p.textAlign(p.LEFT, p.TOP);
          p.text(fit(s.e.t, 12, s.w - 16), s.x + 8, s.y + 5);
          p.fill(on ? 255 : 110);
          p.text(fit((s.e.a ? s.e.a + ", " : "") + s.e.y, 10, s.w - 16), s.x + 8, s.y + 21);
        });

        // the year, large, and how many you have chosen
        p.fill(PINK);
        p.textAlign(p.RIGHT, p.TOP);
        p.textSize(13);
        p.text(year, w - 10, 6);
        if (!(byYear[year] || []).length) {
          p.fill(0, 110);
          p.textAlign(p.LEFT, p.CENTER);
          p.textSize(12);
          p.text("Nothing in the index from this year.", AX + 30, cy);
        }
        if (chosen.length) {
          p.fill(0, 110);
          p.textAlign(p.LEFT, p.TOP);
          p.textSize(11);
          p.text(chosen.length + " chosen", 10, 6);
        }
      };
    }, el);
  }

  // ---- noise -----------------------------------------------------------------
  function noisePiece(el, key) {
    return new p5((p) => {
      let w, h, base, img;
      let holding = false;
      let level = 0; // 0-1, how loud the static is now
      let held = cyborg.get(key).seconds || 0;
      let audio = null;
      let lastT = 0;

      p.setup = () => {
        w = el.clientWidth;
        h = Math.round(w * 0.75);
        p.pixelDensity(1);
        const c = p.createCanvas(w, h);
        p.background(0);
        loadImg(el.dataset.src).then((im) => {
          h = Math.round((w * im.naturalHeight) / im.naturalWidth);
          p.resizeCanvas(w, h);
          img = im;
          // the picture we corrupt, kept between frames
          base = document.createElement("canvas");
          base.width = w;
          base.height = h;
          const ctx = base.getContext("2d");
          ctx.filter = "grayscale(1) contrast(1.2)";
          ctx.drawImage(im, 0, 0, w, h);
        });
        onPointer(c.elt, {
          down: () => { holding = true; startAudio(); },
          up: () => {
            holding = false;
            cyborg.record(key, { seconds: held });
          },
        });
      };

      function startAudio() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!window.cyborgAudio) window.cyborgAudio = new AC();
        const ac = window.cyborgAudio;
        if (ac.state === "suspended") ac.resume();
        if (audio) return;
        const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = ac.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 1800;
        filter.Q.value = 0.6;
        const gain = ac.createGain();
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(ac.destination);
        src.start();
        audio = { gain, filter, ac };
      }

      p.draw = () => {
        const now = p.millis();
        const dt = lastT ? (now - lastT) / 1000 : 0;
        lastT = now;
        if (holding) {
          level = Math.min(1, level + dt * 0.5);
          held += dt;
        } else {
          level = Math.max(0, level - dt * 1.5);
        }
        if (audio) {
          audio.gain.gain.setTargetAtTime(level * 0.35, audio.ac.currentTime, 0.05);
          audio.filter.frequency.setTargetAtTime(800 + level * 3000, audio.ac.currentTime, 0.1);
        }
        if (!base) return;
        const ctx = base.getContext("2d");
        // holding tears the picture: slices slide sideways, for good
        if (holding && Math.random() < 0.15 + level * 0.5) {
          const sy = Math.random() * h;
          const sh = 2 + Math.random() * 18 * level;
          const shift = (Math.random() - 0.5) * 60 * level;
          ctx.drawImage(base, 0, sy, w, sh, shift, sy, w, sh);
        }
        p.drawingContext.drawImage(base, 0, 0);
        // static on top, as loud as the sound
        if (level > 0.01) {
          const d = p.drawingContext.getImageData(0, 0, w, h);
          const px = d.data;
          const amount = level * 0.6;
          for (let i = 0; i < px.length; i += 4) {
            if (Math.random() < amount) {
              const v = Math.random() < 0.5 ? 0 : 255;
              px[i] = px[i + 1] = px[i + 2] = v;
            }
          }
          p.drawingContext.putImageData(d, 0, 0);
        }
      };

      // stop the sound when the row closes
      el._pause = () => {
        holding = false;
        level = 0;
        if (audio) audio.gain.gain.value = 0;
      };
    }, el);
  }

  // ---- start and pause with the rows ----------------------------------------
  const PIECES = { chimera, seam, edge, scan, lineage, hand, noise: noisePiece };

  document.addEventListener("row:open", (e) => {
    e.detail.querySelectorAll(".piece").forEach((el) => {
      const make = PIECES[el.dataset.piece];
      if (!make) return;
      if (started.has(el)) return started.get(el).loop();
      started.set(el, make(el, e.detail.dataset.key));
      addCue(el);
    });
  });

  document.addEventListener("row:close", (e) => {
    e.detail.querySelectorAll(".piece").forEach((el) => {
      if (el._pause) el._pause();
      if (started.has(el)) started.get(el).noLoop();
    });
  });
})();
