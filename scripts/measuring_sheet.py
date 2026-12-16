"""The sheet to print for checking the distances the engine measures: a QR
code of known size and a line 10 cm long, drawn as SVG in millimetres.

    svg = sheet_svg("https://engine.quar.pro/")

scripts/build-site.py writes it to docs/assets/quar-measuring-sheet.svg,
which the record page links. A recording made with the sheet in view is
checked by `node tools/replay.mjs <recording.zip> --code-size 14`: the
engine's own QR reader measures the camera's distance to the code in every
frame from the code's printed size, and the replay sets that against the
distances in the engine's world. The built package's tests draw this very
code in a simulated room (tests/wasm/engine.test.mjs).

The code is drawn as `qr_svg` draws one, in runs of dark modules, inside a
group that puts its top left corner at CODE_AT and makes a module
MODULE_MM wide; the tests read it back from there.
"""
from qr_svg import qr_matrix

# The code's width at actual size, from the outer edge of one black corner
# square to the outer edge of the other: what `--code-size` is given.
CODE_MM = 140
# The page: it fits A4 and US Letter with a browser's margins about it.
WIDTH_MM = 190
HEIGHT_MM = 250
# The code's top left corner. The white about it (four modules, as the
# standard asks) stays clear of the writing above and below.
CODE_AT = (25, 35)
# The line to check the print's scale by.
LINE_MM = 100
LINE_AT = (45, 207)

FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"

ABOUT = [
    f"Printed at actual size (100%), the line is {LINE_MM // 10} cm long and the code {CODE_MM // 10} cm wide, from",
    "the outer edge of one black corner square to the outer edge of the other. If the line",
    f"is not {LINE_MM // 10} cm long, measure the code with a ruler, and send that width with the recording.",
    "Lay the sheet flat or fix it to a wall, in good light, and record it with the record",
    "page of engine.quar.pro, moving the phone side to side 40 to 70 centimetres from it.",
]


def _runs(dark):
    """The code's dark modules as path runs, one module to a unit."""
    runs = []
    for r, row in enumerate(dark):
        c = 0
        while c < len(row):
            if row[c]:
                start = c
                while c < len(row) and row[c]:
                    c += 1
                runs.append(f"M{start} {r}h{c - start}v1h-{c - start}z")
            else:
                c += 1
    return "".join(runs)


def sheet_svg(address):
    """The sheet, with a code of `address` CODE_MM wide."""
    dark = qr_matrix(address)
    n = len(dark)
    module = CODE_MM / n
    quiet = 4 * module
    x, y = CODE_AT
    if y - quiet < 12 or y + CODE_MM + quiet > LINE_AT[1] - 8 or x - quiet < 0 or x + CODE_MM + quiet > WIDTH_MM:
        raise ValueError("the white about the code reaches the writing or the page's edge")
    lx, ly = LINE_AT
    ticks = "".join(
        f'<path d="M{lx + 10 * k} {ly}v{-5 if k in (0, LINE_MM // 10) else -2.5}"/>' for k in range(LINE_MM // 10 + 1)
    )
    about = "".join(
        f'<text x="{WIDTH_MM / 2}" y="{224 + 5 * i}" text-anchor="middle">{line}</text>' for i, line in enumerate(ABOUT)
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH_MM}mm" height="{HEIGHT_MM}mm" '
        f'viewBox="0 0 {WIDTH_MM} {HEIGHT_MM}" role="img" aria-labelledby="sheet-title">\n'
        f'<title id="sheet-title">A QR code {CODE_MM // 10} cm wide and a line {LINE_MM // 10} cm long, '
        f"to print for checking the distances QUAR Engine measures</title>\n"
        f'<rect width="{WIDTH_MM}" height="{HEIGHT_MM}" fill="#fff"/>\n'
        f'<text x="{WIDTH_MM / 2}" y="8" text-anchor="middle" font-family="{FONT}" font-size="5.5" '
        f'font-weight="700" fill="#000">A code of known size, for checking distances</text>\n'
        f'<g transform="translate({x} {y}) scale({module:g})" shape-rendering="crispEdges">'
        f'<path fill="#000" d="{_runs(dark)}"/></g>\n'
        f'<g stroke="#000" stroke-width="0.4" fill="none"><path d="M{lx} {ly}h{LINE_MM}"/>{ticks}</g>\n'
        f'<g font-family="{FONT}" font-size="3.5" fill="#000">'
        f'<text x="{lx}" y="{ly + 6}" text-anchor="middle">0</text>'
        f'<text x="{lx + LINE_MM}" y="{ly + 6}" text-anchor="middle">{LINE_MM // 10} cm</text></g>\n'
        f'<g font-family="{FONT}" font-size="3.3" fill="#000">{about}</g>\n'
        "</svg>\n"
    )
