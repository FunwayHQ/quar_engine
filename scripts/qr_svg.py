"""QR codes for the site's pages, drawn as SVG: byte mode, error correction
level M, versions 1 to 6 (up to 106 bytes), which is what the addresses of
the tutorials' finished pages need.

    svg = qr_svg("https://example.org/page.html")

Written from ISO/IEC 18004 for the build, which has no dependencies. The
engine's own QR reader reads every code the build draws back
(tests/wasm/engine.test.mjs), and that reader is itself checked against an
independent encoder (tests/qr_ground_truth.rs).
"""

# GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1.
EXP = [0] * 512
LOG = [0] * 256
_x = 1
for _i in range(255):
    EXP[_i] = _x
    LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    EXP[_i] = EXP[_i - 255]


def _mul(a, b):
    return 0 if a == 0 or b == 0 else EXP[LOG[a] + LOG[b]]


def _generator(degree):
    """The Reed-Solomon generator polynomial, highest power first."""
    poly = [1]
    for i in range(degree):
        out = [0] * (len(poly) + 1)
        for j, coefficient in enumerate(poly):
            out[j] ^= coefficient
            out[j + 1] ^= _mul(coefficient, EXP[i])
        poly = out
    return poly


def _check_codewords(data, degree):
    """The Reed-Solomon check codewords of one block."""
    generator = _generator(degree)
    rest = list(data) + [0] * degree
    for i in range(len(data)):
        factor = rest[i]
        if factor:
            for j in range(1, len(generator)):
                rest[i + j] ^= _mul(generator[j], factor)
    return rest[len(data):]


# Level M, by version: check codewords per block, then (blocks, data codewords per block).
LEVEL_M = {
    1: (10, (1, 16)),
    2: (16, (1, 28)),
    3: (26, (1, 44)),
    4: (18, (2, 32)),
    5: (24, (2, 43)),
    6: (16, (4, 27)),
}
# Where alignment patterns are centred (rows and columns alike).
ALIGNMENT = {1: (), 2: (6, 18), 3: (6, 22), 4: (6, 26), 5: (6, 30), 6: (6, 34)}
# Bits left over after the last codeword.
REMAINDER = {1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7}

MASKS = [
    lambda r, c: (r + c) % 2 == 0,
    lambda r, c: r % 2 == 0,
    lambda r, c: c % 3 == 0,
    lambda r, c: (r + c) % 3 == 0,
    lambda r, c: (r // 2 + c // 3) % 2 == 0,
    lambda r, c: (r * c) % 2 + (r * c) % 3 == 0,
    lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0,
    lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0,
]


def _codewords(data, version):
    """The message in byte mode, padded, split into blocks, checked and interleaved."""
    check, (blocks, per_block) = LEVEL_M[version]
    capacity = blocks * per_block
    bits = []

    def put(value, length):
        bits.extend((value >> (length - 1 - i)) & 1 for i in range(length))

    put(0b0100, 4)
    put(len(data), 8)
    for byte in data:
        put(byte, 8)
    put(0, min(4, capacity * 8 - len(bits)))
    while len(bits) % 8:
        bits.append(0)
    words = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = (0xEC, 0x11)
    while len(words) < capacity:
        words.append(pad[(len(words) - len(bits) // 8) % 2])
    split = [words[i * per_block:(i + 1) * per_block] for i in range(blocks)]
    checks = [_check_codewords(block, check) for block in split]
    out = [block[i] for i in range(per_block) for block in split]
    out += [block[i] for i in range(check) for block in checks]
    return out


def _format_bits(mask):
    """Level M (00) and the mask, with their BCH check, masked as the standard says."""
    data = (0b00 << 3) | mask
    rest = data
    for _ in range(10):
        rest = (rest << 1) ^ ((rest >> 9) * 0x537)
    return ((data << 10) | rest) ^ 0x5412


def _function_patterns(version):
    """The modules that are not data: their colours, and which they are."""
    n = 17 + 4 * version
    dark = [[False] * n for _ in range(n)]
    fixed = [[False] * n for _ in range(n)]

    def put(row, col, value):
        dark[row][col] = value
        fixed[row][col] = True

    for top, left in ((0, 0), (0, n - 7), (n - 7, 0)):
        for r in range(-1, 8):
            for c in range(-1, 8):
                row, col = top + r, left + c
                if 0 <= row < n and 0 <= col < n:
                    inside = 0 <= r <= 6 and 0 <= c <= 6
                    ring = r in (0, 6) or c in (0, 6)
                    core = 2 <= r <= 4 and 2 <= c <= 4
                    put(row, col, inside and (ring or core))
    for i in range(8, n - 8):
        put(6, i, i % 2 == 0)
        put(i, 6, i % 2 == 0)
    for row in ALIGNMENT[version]:
        for col in ALIGNMENT[version]:
            if fixed[row][col]:
                continue  # under a finder pattern
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    put(row + dr, col + dc, max(abs(dr), abs(dc)) != 1)
    # The format information's places (filled in with the mask chosen), and
    # the module that is always dark.
    for i in range(9):
        fixed[8][i] = fixed[i][8] = True
    for i in range(8):
        fixed[8][n - 1 - i] = fixed[n - 1 - i][8] = True
    put(n - 8, 8, True)
    return dark, fixed


def _place_format(dark, mask):
    n = len(dark)
    bits = _format_bits(mask)
    bit = lambda i: (bits >> i) & 1 == 1
    for i in range(6):
        dark[i][8] = bit(i)
    dark[7][8] = bit(6)
    dark[8][8] = bit(7)
    dark[8][7] = bit(8)
    for i in range(9, 15):
        dark[8][14 - i] = bit(i)
    for i in range(8):
        dark[8][n - 1 - i] = bit(i)
    for i in range(8, 15):
        dark[n - 15 + i][8] = bit(i)
    dark[n - 8][8] = True


def _penalty(dark):
    """How hard the code would be to read, by the standard's four rules."""
    n = len(dark)
    score = 0
    lines = [row for row in dark] + [[dark[r][c] for r in range(n)] for c in range(n)]
    finder_like = ([True, False, True, True, True, False, True, False, False, False, False],
                   [False, False, False, False, True, False, True, True, True, False, True])
    for line in lines:
        run = 1
        for i in range(1, n + 1):
            if i < n and line[i] == line[i - 1]:
                run += 1
            else:
                if run >= 5:
                    score += 3 + (run - 5)
                run = 1
        padded = [False] * 4 + list(line) + [False] * 4
        for i in range(len(padded) - 10):
            if padded[i:i + 11] in [list(p) for p in finder_like]:
                score += 40
    for r in range(n - 1):
        for c in range(n - 1):
            if dark[r][c] == dark[r][c + 1] == dark[r + 1][c] == dark[r + 1][c + 1]:
                score += 3
    total = n * n
    darks = sum(sum(row) for row in dark)
    score += 10 * ((abs(darks * 20 - total * 10) + total - 1) // total - 1)
    return score


def qr_matrix(text):
    """The code for `text` as rows of booleans (True: dark), without its quiet zone."""
    data = text.encode("utf-8")
    version = next((v for v in LEVEL_M if 12 + 8 * len(data) <= 8 * LEVEL_M[v][1][0] * LEVEL_M[v][1][1]), None)
    if version is None:
        raise ValueError(f"{len(data)} bytes are too many for a version 6 code at level M")
    words = _codewords(data, version)
    bits = [(word >> (7 - i)) & 1 for word in words for i in range(8)] + [0] * REMAINDER[version]
    base, fixed = _function_patterns(version)
    n = len(base)
    # Data in two-module columns, zigzag up and down from the bottom right,
    # stepping over the vertical timing pattern.
    order = []
    col = n - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        for k in range(n):
            row = n - 1 - k if upward else k
            for c in (col, col - 1):
                if not fixed[row][c]:
                    order.append((row, c))
        upward = not upward
        col -= 2
    if len(order) != len(bits):
        raise AssertionError(f"version {version}: {len(order)} data modules for {len(bits)} bits")
    best = None
    for mask, masked in enumerate(MASKS):
        dark = [row[:] for row in base]
        for (row, c), bit in zip(order, bits):
            dark[row][c] = bool(bit) != masked(row, c)
        _place_format(dark, mask)
        score = _penalty(dark)
        if best is None or score < best[0]:
            best = (score, dark)
    return best[1]


def qr_svg(text, label):
    """An SVG of the code for `text`, with its quiet zone of four modules; `label` is its accessible name."""
    dark = qr_matrix(text)
    n = len(dark)
    side = n + 8
    runs = []
    for r, row in enumerate(dark):
        c = 0
        while c < n:
            if row[c]:
                start = c
                while c < n and row[c]:
                    c += 1
                runs.append(f"M{start + 4} {r + 4}h{c - start}v1h-{c - start}z")
            else:
                c += 1
    label = label.replace("&", "&amp;").replace("<", "&lt;").replace('"', "&quot;")
    return (
        f'<svg class="qr" viewBox="0 0 {side} {side}" role="img" aria-label="{label}" '
        f'shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg">'
        f'<rect width="{side}" height="{side}" fill="#fff"/>'
        f'<path fill="#000" d="{"".join(runs)}"/></svg>'
    )
