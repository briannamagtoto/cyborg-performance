#!/usr/bin/env python3
"""Print the site's text on the receipt printer, as plain printer text.

    python3 printer/text_receipts.py quotes  QUEUE   # every quote on the page, in order, with credits
    python3 printer/text_receipts.py crawl   QUEUE   # the opening manifesto crawl, one window per line
    python3 printer/text_receipts.py crawl   QUEUE 3 # move 3 letters per line instead of 4

QUEUE is the printer's macOS name, e.g. Printer_POS_80.
"""
import html, os, re, subprocess, sys, textwrap

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
ESC, GS = b"\x1b", b"\x1d"
FONT_A, FONT_B = ESC + b"M\x00", ESC + b"M\x01"  # 48 and 64 characters across 80mm paper
BOLD, PLAIN = ESC + b"E\x01", ESC + b"E\x00"
LEFT, CENTER = ESC + b"a\x00", ESC + b"a\x01"
SWAPS = {"“": '"', "”": '"', "‘": "'", "’": "'", "—": "-", "–": "-",
         "…": "...", " ": " ", "é": "e", "ê": "e", "î": "i", "·": "-"}


def ascii(s):
    for a, b in SWAPS.items():
        s = s.replace(a, b)
    return s.encode("ascii", "replace")


def plain(fragment):
    text = re.sub(r"<br\s*/?>", "\n", fragment)
    text = re.sub(r"</p>\s*<p>", "\n\n", text)
    return html.unescape(re.sub(r"<[^>]+>", "", text)).strip()


def wrap(text, width):
    out = []
    for para in text.split("\n"):
        out += textwrap.wrap(para, width) or [""]
    return out


def quotes():
    page = open(os.path.join(SITE, "index.html"), encoding="utf-8").read()
    body = page[page.index('<ol class="rows">'):page.index("</ol>")]
    data = ESC + b"@" + CENTER + BOLD + b"CYBORG\n" + PLAIN + FONT_B + b"every quote on the page, in order\n\n" + LEFT
    for m in re.finditer(r"<figure[^>]*>(.*?)</figure>", body, re.S):
        fig = m.group(1)
        q = re.search(r"<blockquote[^>]*>(.*?)</blockquote>", fig, re.S)
        if not q:
            continue
        cap = re.search(r"<figcaption>(.*?)</figcaption>", fig, re.S)
        data += FONT_A + BOLD
        for line in wrap(plain(q.group(1)), 48):
            data += ascii(line) + b"\n"
        data += PLAIN
        if cap:
            data += FONT_B
            for line in wrap(plain(cap.group(1)), 64):
                data += ascii(line) + b"\n"
        data += FONT_A + b"\n"
    return data + b"\n" * 5 + GS + b"V\x42\x00"


def crawl(step=4):
    js = open(os.path.join(SITE, "main.js"), encoding="utf-8").read()
    lines = re.findall(r'"([^"]+)"', js[js.index("MANIFESTO: ["):js.index("],", js.index("MANIFESTO: ["))])
    text = " ".join(lines) + ' "A Cyberfeminist Manifesto for the 21st Century"'
    data = ESC + b"@" + CENTER + FONT_B
    for i in range(0, len(text) - 50 + 1, step):
        data += ascii(text[i:i + 50]) + b"\n"
    return data + FONT_A + LEFT + b"\n" * 5 + GS + b"V\x42\x00"


if __name__ == "__main__":
    kind, queue = sys.argv[1], sys.argv[2]
    data = quotes() if kind == "quotes" else crawl(int(sys.argv[3]) if len(sys.argv) > 3 else 4)
    subprocess.run(["lp", "-d", queue, "-o", "raw"], input=data, check=True)
    print(kind, "sent:", len(data), "bytes")
