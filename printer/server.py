#!/usr/bin/env python3
"""Serve the performance site and print receipts on a thermal printer.

Works with Vretti and other ESC/POS receipt printers. Standard library only:
no pip installs.

    python3 printer/server.py --printer driver:Printer_POS_80  # USB, through the printer's own driver (best)
    python3 printer/server.py --printer cups:Vretti     # USB, raw printer commands
    python3 printer/server.py --printer net:192.168.1.87 # printer on the network (port 9100)
    python3 printer/server.py --printer file:/dev/usb/lp0  # USB on Linux / Raspberry Pi
    python3 printer/server.py --printer dry              # no printer: saves the bytes

    add --test to print one test receipt and quit.

Then open http://<this laptop's IP>:8000 on a phone on the same wifi.
"""

import argparse
import base64
import datetime
import json
import os
import socket
import struct
import subprocess
import sys
import threading
import zlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # gif2strip, text_receipts
SITE = os.path.dirname(HERE)
JOBS = os.path.join(HERE, "jobs")  # every job is saved here too, in case paper runs out

ESC = b"\x1b"
GS = b"\x1d"

# The printer's built-in font is plain ASCII. Swap the few fancy characters
# the receipt uses; anything else becomes "?".
SWAPS = {
    "“": '"', "”": '"', "‘": "'", "’": "'",
    "—": "-", "–": "-", "…": "...", " ": " ",
}


def ascii_text(text):
    for a, b in SWAPS.items():
        text = text.replace(a, b)
    return text.encode("ascii", "replace")


def raster(image):
    """A 1-bit image (GS v 0), sent in bands printers accept."""
    width = int(image["width"])
    height = int(image["height"])
    bits = base64.b64decode(image["bits"])
    row_bytes = width // 8
    if len(bits) != row_bytes * height:
        return b""
    out = b""
    band = 24  # small chunks: cheap printers garble bigger ones
    for top in range(0, height, band):
        rows = min(band, height - top)
        out += GS + b"v0\x00" + bytes([row_bytes & 255, row_bytes >> 8, rows & 255, rows >> 8])
        out += bits[top * row_bytes:(top + rows) * row_bytes]
    return out


def escstar(image):
    """A 1-bit image as ESC * column graphics (24 dots tall per band): older
    and more widely supported than GS v 0."""
    width = int(image["width"])
    height = int(image["height"])
    bits = base64.b64decode(image["bits"])
    row_bytes = width // 8
    px = lambda x, y: y < height and (bits[y * row_bytes + x // 8] >> (7 - x % 8)) & 1
    out = ESC + b"3\x18"  # line spacing 24 dots, so bands touch
    for top in range(0, height, 24):
        out += ESC + b"*\x21" + bytes([width & 255, width >> 8])
        for x in range(width):
            for k in range(3):
                byte = 0
                for b in range(8):
                    if px(x, top + k * 8 + b):
                        byte |= 0x80 >> b
                out += bytes([byte])
        out += b"\n"
    return out + ESC + b"2"  # default line spacing


def bar(width, height=40):
    """A test picture: a black bar with a white window in the middle."""
    row_bytes = width // 8
    rows = []
    for y in range(height):
        row = bytearray(b"\xff" * row_bytes)
        if 12 <= y < height - 12:
            for x in range(width // 4, 3 * width // 4):
                row[x // 8] &= ~(0x80 >> (x % 8)) & 255
        rows.append(bytes(row))
    return {"width": width, "height": height, "bits": base64.b64encode(b"".join(rows)).decode()}


def image_test():
    """Four labelled bars, each sent a different way, to see which this printer prints."""
    out = ESC + b"@"
    for label, data in [
        ("A  GS v 0, 576 wide", raster(bar(576))),
        ("B  GS v 0, 512 wide", raster(bar(512))),
        ("C  GS v 0, 384 wide", raster(bar(384))),
        ("D  ESC *, 384 wide", escstar(bar(384))),
    ]:
        out += ascii_text(label) + b"\n" + data + b"\n\n"
    return out + b"\n" * 4 + GS + b"V\x42\x00"


def build(job):
    out = ESC + b"@"  # reset
    if job.get("image"):
        # the page sends the whole receipt as one picture (ASCII art and all)
        out += ESC + b"a\x01" + raster(job["image"]) + ESC + b"a\x00"
        out += b"\n" * 5 + GS + b"V\x42\x00"
        return out
    out += ESC + b"a\x00"  # left
    out += ascii_text(job.get("text", "")) + b"\n"
    if job.get("trace"):
        out += b"\n" + ESC + b"a\x01" + raster(job["trace"]) + ESC + b"a\x00"
    out += b"\n" * 5
    out += GS + b"V\x42\x00"  # feed and cut (printers without a cutter ignore it)
    return out


def send(target, data):
    kind, _, where = target.partition(":")
    if kind == "net":
        with socket.create_connection((where, 9100), timeout=5) as s:
            s.sendall(data)
    elif kind in ("cups", "driver"):  # raw text works the same either way
        subprocess.run(["lp", "-d", where, "-o", "raw"], input=data, check=True, capture_output=True)
    elif kind == "file":
        with open(where, "wb") as f:
            f.write(data)
    elif kind == "dry":
        path = os.path.join(HERE, "last-job.bin")
        with open(path, "wb") as f:
            f.write(data)
        print("  (dry run: %d bytes saved to %s)" % (len(data), path))
    else:
        raise ValueError("unknown printer target: " + target)


lock = threading.Lock()  # one receipt at a time


def png(image):
    """A 1-bit image as a PNG file at 203 dpi, for printing through the driver."""
    w, h = int(image["width"]), int(image["height"])
    bits = base64.b64decode(image["bits"])
    rb = w // 8
    raw = b"".join(b"\x00" + bytes((~x) & 255 for x in bits[y * rb:(y + 1) * rb]) for y in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 1, 0, 0, 0, 0))
            + chunk(b"pHYs", struct.pack(">IIB", 7992, 7992, 1))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def print_with_driver(queue, image):
    """Hand the receipt to the printer's own macOS driver as a picture. The
    driver paces the data for the printer, so nothing comes out garbled."""
    subprocess.run(["lp", "-d", queue, "-o", "media=X72MMY210MM", "-o", "ppi=203", "-o", "position=top"],
                   input=png(image), check=True, capture_output=True)


def print_job(target, job):
    os.makedirs(JOBS, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    with open(os.path.join(JOBS, "%s-%s.json" % (stamp, job.get("id", "x"))), "w") as f:
        json.dump(job, f)
    with lock:
        kind, _, where = target.partition(":")
        if kind == "driver" and job.get("image"):
            print_with_driver(where, job["image"])
        else:
            send(target.replace("driver:", "cups:"), build(job))


class Handler(SimpleHTTPRequestHandler):
    target = "dry"

    def __init__(self, *a, **k):
        super().__init__(*a, directory=SITE, **k)

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def from_laptop(self):
        """True only for this laptop's own browser: the control page is not for the audience."""
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            return False
        # a tunnel (cloudflared) hands outside visitors over from 127.0.0.1 too;
        # they carry the tunnel's address and forwarding headers, so turn them away
        if self.headers.get("Cf-Connecting-Ip") or self.headers.get("X-Forwarded-For"):
            return False
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        if host not in ("localhost", "127.0.0.1", "::1"):
            return False
        origin = self.headers.get("Origin")
        return origin is None or origin.split("://", 1)[-1].split(":")[0] in ("localhost", "127.0.0.1")

    def do_GET(self):
        # the printer folder (saved jobs) is not part of the site
        if self.path.startswith("/printer"):
            return self.send_error(404)
        if self.path.startswith("/control") and not self.from_laptop():
            return self.send_error(404)
        return super().do_GET()

    def do_OPTIONS(self):
        if self.path.startswith("/control"):
            return self.send_error(403)  # no cross-site calls to the control page
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_POST(self):
        if self.path == "/control/print":
            return self.control()
        if self.path != "/print":
            return self.send_error(404)
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > 2_000_000:
            return self.reply(413, {"ok": False})
        try:
            job = json.loads(self.rfile.read(length))
            print("printing receipt #%s" % job.get("id"))
            print_job(self.target, job)
            self.reply(200, {"ok": True})
        except Exception as err:  # paper out, unplugged, bad JSON
            print("  print failed:", err, file=sys.stderr)
            self.reply(500, {"ok": False})


    def control(self):
        if not self.from_laptop() or self.headers.get("Content-Type") != "application/json":
            return self.send_error(403)
        length = int(self.headers.get("Content-Length") or 0)
        try:
            what = json.loads(self.rfile.read(length) or b"{}")
            print("control:", what)
            msg = control_print(self.target, what)
            data = json.dumps({"ok": True, "message": msg}).encode()
            code = 200
        except Exception as err:
            print("  control failed:", err, file=sys.stderr)
            data = json.dumps({"ok": False, "message": str(err)}).encode()
            code = 500
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


GIFS = {
    "hands": "media/hands.gif",
    "signal-noise": "media/signal-noise.gif",
    "screen-836": "media/screen-836.gif",
    "formula-for-computer-art": "media/formula-for-computer-art.gif",
}
STRIPS = os.path.join(HERE, "strips")  # made once, then reused


def control_print(target, what):
    """The prints on the control page (control.html). Returns a line for the page."""
    import gif2strip
    import text_receipts
    kind = what.get("kind")
    queue = target.split(":", 1)[1] if ":" in target else ""
    if kind == "test":
        send(target, build({"text": "\n".join(["CYBORG", "-" * 32, "TEST", "the printer works.", "-" * 32])}))
        return "Test print sent."
    if kind == "quotes":
        send(target, text_receipts.quotes())
        return "Every quote is printing."
    if kind == "crawl":
        step = max(1, min(10, int(what.get("step", 4))))
        send(target, text_receipts.crawl(step))
        return "The manifesto crawl is printing, %d letters per line." % step
    if kind == "feed":
        send(target, ESC + b"@" + b"\n" * 6 + GS + b"V\x42\x00")
        return "Fed and cut."
    if kind == "reprint":
        jobs = sorted(f for f in os.listdir(JOBS) if f.endswith(".json") and "-piece-" not in f) if os.path.isdir(JOBS) else []  # section receipts are not audience receipts
        if not jobs:
            return "No audience receipts yet."
        with open(os.path.join(JOBS, jobs[-1])) as f:
            job = json.load(f)
        with lock:
            if target.startswith("driver:") and job.get("image"):
                print_with_driver(queue, job["image"])
            else:
                send(target.replace("driver:", "cups:"), build(job))
        return "Reprinting the last receipt%s." % ((" for " + job["name"]) if job.get("name") else "")
    if kind == "strip":
        name = what.get("gif")
        if name not in GIFS:
            raise ValueError("unknown animation")
        pages = max(1, min(4, int(what.get("pages", 1))))
        os.makedirs(STRIPS, exist_ok=True)
        out = os.path.join(STRIPS, "%s-x%d" % (name, pages))
        paths = ["%s-%d.png" % (out, i + 1) for i in range(pages)]
        if not all(os.path.exists(p) for p in paths):
            paths = gif2strip.make_pages(os.path.join(SITE, GIFS[name]), out, 8, pages)
        for path in paths:
            if target == "dry":
                continue
            with open(path, "rb") as f:
                subprocess.run(["lp", "-d", queue, "-o", "media=X72MMY210MM", "-o", "ppi=203", "-o", "position=top"],
                               input=f.read(), check=True, capture_output=True)
        return "The %s flipbook is printing (%d page%s)." % (name.replace("-", " "), pages, "" if pages == 1 else "s")
    raise ValueError("unknown print")


def local_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            return s.getsockname()[0]
    except OSError:
        return "localhost"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--printer", default="dry", help="driver:QUEUE, cups:QUEUE, net:IP, file:PATH or dry")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--test", action="store_true", help="print a test receipt and quit")
    ap.add_argument("--test-image", action="store_true", help="print four picture tests (A-D) and quit")
    args = ap.parse_args()

    if args.test_image:
        send(args.printer, image_test())
        print("image test sent to", args.printer)
        return

    if args.test:
        text = "\n".join(["CYBORG #0000", "-" * 32, "TEST RECEIPT", "if you can read this,", "the printer works.", "-" * 32])
        send(args.printer, build({"text": text}))
        print("test receipt sent to", args.printer)
        return

    Handler.target = args.printer
    server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    print("serving the site at http://%s:%d  (printer: %s)" % (local_ip(), args.port, args.printer))
    print("stop with ctrl-c")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
