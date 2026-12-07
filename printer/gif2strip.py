"""Turn an animated GIF into receipt pages: frames stacked down the paper,
dithered to black and white, as 1-bit PNGs that fit the driver's 72x210mm page."""
import sys, struct, zlib

def read_gif(path):
    d = open(path, "rb").read()
    W, H, flags = struct.unpack("<HHB", d[6:11])
    i = 13
    gct = None
    if flags & 0x80:
        n = 3 * (2 << (flags & 7)); gct = d[i:i + n]; i += n
    canvas = [0] * (W * H * 3)
    frames, trans, disposal = [], None, 0
    while i < len(d):
        b = d[i]; i += 1
        if b == 0x21:
            label = d[i]; i += 1
            if label == 0xF9:
                packed = d[i + 1]; disposal = (packed >> 2) & 7
                trans = d[i + 4] if packed & 1 else None
            while d[i]: i += d[i] + 1
            i += 1
        elif b == 0x2C:
            x, y, w, h, f = struct.unpack("<HHHHB", d[i:i + 9]); i += 9
            ct = gct
            if f & 0x80:
                n = 3 * (2 << (f & 7)); ct = d[i:i + n]; i += n
            mcs = d[i]; i += 1
            data = bytearray()
            while d[i]: data += d[i + 1:i + 1 + d[i]]; i += d[i] + 1
            i += 1
            idx = lzw(data, mcs, w * h)
            rows = list(range(h))
            if f & 0x40:  # interlaced
                rows = list(range(0, h, 8)) + list(range(4, h, 8)) + list(range(2, h, 4)) + list(range(1, h, 2))
            before = canvas[:]
            for r, yy in enumerate(rows):
                for xx in range(w):
                    k = idx[r * w + xx] if r * w + xx < len(idx) else 0
                    if k == trans: continue
                    p = ((y + yy) * W + x + xx) * 3
                    if p + 2 < len(canvas): canvas[p:p + 3] = ct[k * 3:k * 3 + 3]
            frames.append(canvas[:])
            if disposal == 2:
                for yy in range(h):
                    for xx in range(w):
                        p = ((y + yy) * W + x + xx) * 3
                        if p + 2 < len(canvas): canvas[p:p + 3] = [0, 0, 0]
            elif disposal == 3:
                canvas = before
            trans, disposal = None, 0
        elif b == 0x3B:
            break
    return W, H, frames

def lzw(data, mcs, npix):
    clear, end = 1 << mcs, (1 << mcs) + 1
    size = mcs + 1
    table = [[k] for k in range(clear)] + [[], []]
    out, prev, bitpos, nbits = [], None, 0, len(data) * 8
    while bitpos + size <= nbits and len(out) < npix:
        code = 0
        for k in range(size):
            if data[(bitpos + k) >> 3] >> ((bitpos + k) & 7) & 1: code |= 1 << k
        bitpos += size
        if code == clear:
            table = table[:clear + 2]; size = mcs + 1; prev = None; continue
        if code == end: break
        if code < len(table): entry = table[code]
        elif prev is not None: entry = prev + [prev[0]]
        else: break
        out += entry
        if prev is not None:
            table.append(prev + [entry[0]])
            if len(table) == 1 << size and size < 12: size += 1
        prev = entry
    return out

def frame_bits(W, H, rgb, fw, fh, page_w):
    # grayscale, scaled (area-ish sampling), lightened a little, Atkinson dither
    g = [0.0] * (fw * fh)
    for y in range(fh):
        sy = y * H / fh
        for x in range(fw):
            sx = x * W / fw
            p = (int(sy) * W + int(sx)) * 3
            g[y * fw + x] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]
    lo, hi = min(g), max(g)
    g = [min(255, (v - lo) * 255 / max(1, hi - lo) * 1.1) for v in g]  # stretch contrast
    bits = [0] * (page_w * fh)
    ox = (page_w - fw) // 2
    for y in range(fh):
        for x in range(fw):
            v = g[y * fw + x]; n = 255 if v > 128 else 0; e = (v - n) / 8
            if n == 0: bits[y * page_w + ox + x] = 1
            for dx, dy in ((1, 0), (2, 0), (-1, 1), (0, 1), (1, 1), (0, 2)):
                xx, yy = x + dx, y + dy
                if 0 <= xx < fw and yy < fh: g[yy * fw + xx] += e
    return bits

def png(bits, w, h, path):
    rows = b""
    for y in range(h):
        row = bytearray(w // 8)
        for x in range(w):
            if not bits[y * w + x]: row[x >> 3] |= 0x80 >> (x & 7)  # PNG 1-bit: 1 = white
        rows += b"\x00" + bytes(row)
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 1, 0, 0, 0, 0))
        + c(b"pHYs", struct.pack(">IIB", 7992, 7992, 1)) + c(b"IDAT", zlib.compress(rows, 9)) + c(b"IEND", b""))

def make_pages(src, out, per_page=8, pages=1):
    """Write receipt pages for a GIF as out-1.png, out-2.png ... and return their paths."""
    W, H, frames = read_gif(src)
    PAGE_W, PAGE_H = 576, 1678  # 72mm x 210mm at 203 dpi
    gap = 6
    fh = PAGE_H // per_page - gap
    fw = min(PAGE_W, round(fh * W / H))
    total = per_page * pages
    pick = [frames[round(k * (len(frames) - 1) / max(1, total - 1))] for k in range(total)]
    paths = []
    for pg in range(pages):
        bits = [0] * (PAGE_W * PAGE_H)
        for k in range(per_page):
            fb = frame_bits(W, H, pick[pg * per_page + k], fw, fh, PAGE_W)
            top = k * (fh + gap)
            bits[top * PAGE_W:(top + fh) * PAGE_W] = fb
            y = top + fh + gap // 2  # a tick between frames, for cutting or lining up
            if y < PAGE_H:
                for x in range(24):
                    bits[y * PAGE_W + x] = 1
        path = "%s-%d.png" % (out, pg + 1)
        png(bits, PAGE_W, PAGE_H, path)
        paths.append(path)
    return paths


if __name__ == "__main__":
    # python3 printer/gif2strip.py media/hands.gif /tmp/hands 8 2  ->  /tmp/hands-1.png, /tmp/hands-2.png
    src, out, per_page, pages = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    for p in make_pages(src, out, per_page, pages):
        print(p)
