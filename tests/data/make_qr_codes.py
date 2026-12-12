"""Write QR codes made by segno (an encoder that shares no code with the engine) as plain text.

Usage: python make_qr_fixtures.py out.txt
"""
import sys
import segno

LEVELS = "LMQH"
# Characters that fit in byte mode for versions 1 to 6 at levels L, M, Q, H.
BYTES = {1: (17, 14, 11, 7), 2: (32, 26, 20, 14), 3: (53, 42, 32, 24), 4: (78, 62, 46, 34), 5: (106, 84, 60, 44), 6: (134, 106, 74, 58)}
NUMERIC = {1: (41, 34, 27, 17), 2: (77, 63, 48, 34), 3: (127, 101, 77, 58), 4: (187, 149, 111, 82), 5: (255, 202, 144, 106), 6: (322, 255, 178, 139)}
ALPHA = {1: (25, 20, 16, 10), 2: (47, 38, 29, 20), 3: (77, 61, 47, 35), 4: (114, 90, 67, 50), 5: (154, 122, 87, 64), 6: (195, 154, 108, 84)}

ASCII = "https://example.org/a/path?with=query&and=more#fragment-" + "abcdefghijklmnopqrstuvwxyz0123456789" * 4
DIGITS = "31415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679" * 4
UPPER = "HELLO WORLD 123 $%*+-./: QUAR ENGINE " * 6
UTF8 = "Привет, мир! Grüße aus Zürich. Ça va? ✓ 日本語 " * 4


def fit_utf8(text, limit):
    while len(text.encode("utf-8")) > limit:
        text = text[:-1]
    return text


def cases():
    kind = 0
    for version in range(1, 7):
        for level in range(4):
            mask = (version * 3 + level * 5) % 8
            which = kind % 4
            kind += 1
            # Fill most of the code on even counts, a third of it on odd ones (so that padding is covered too).
            share = 1.0 if (version + level) % 2 == 0 else 0.35
            if which == 0:
                content, mode = ASCII[: max(1, int(BYTES[version][level] * share))], "byte"
            elif which == 1:
                content, mode = DIGITS[: max(1, int(NUMERIC[version][level] * share))], "numeric"
            elif which == 2:
                content, mode = UPPER[: max(1, int(ALPHA[version][level] * share))].rstrip() or "A", "alphanumeric"
            else:
                content, mode = fit_utf8(UTF8, max(4, int(BYTES[version][level] * share))), "byte"
            yield version, LEVELS[level], mask, mode, content
    # Every mask on one small code, and one more on a large one.
    for mask in range(8):
        yield 2, "M", mask, "byte", "mask %d of eight" % mask
    for mask in range(8):
        yield 6, "Q", mask, "byte", "A larger symbol, mask pattern %d, read through its alignment pattern." % mask


def main(out):
    lines = [
        "# QR codes made by segno %s, an encoder that shares no code with this engine." % segno.__version__,
        "# Regenerate with a script like the one described in tests/qr_ground_truth.rs.",
        "# Each code: a header, the text it holds (UTF-8, on one line), then its rows (1 is a dark module).",
    ]
    count = 0
    for version, level, mask, mode, content in cases():
        # Text that is not plain digits or capitals goes in as bytes of UTF-8. (Left to itself segno
        # packs Cyrillic as Shift JIS "kanji", which this engine does not read.)
        forced = {"mode": "byte", "encoding": "utf-8"} if mode == "byte" else {}
        qr = segno.make(content, version=version, error=level, mask=mask, micro=False, boost_error=False, **forced)
        assert qr.version == version and qr.error == level and qr.mask == mask, (qr.version, qr.error, qr.mask)
        assert qr.mode == mode, (qr.mode, mode, content)
        assert "\n" not in content
        lines.append("code version=%d level=%s mask=%d mode=%s" % (version, level, mask, mode))
        lines.append("text " + content)
        for row in qr.matrix:
            lines.append("".join("1" if module else "0" for module in row))
        lines.append("end")
        count += 1
    # Two segments in one symbol: digits, then letters.
    from segno import consts
    qr = segno.make([("0123456789012", consts.MODE_NUMERIC), ("ABC-XYZ", consts.MODE_ALPHANUMERIC)], version=2, error="M", mask=3, micro=False, boost_error=False)
    lines.append("code version=%d level=%s mask=%d mode=mixed" % (qr.version, qr.error, qr.mask))
    lines.append("text 0123456789012ABC-XYZ")
    for row in qr.matrix:
        lines.append("".join("1" if module else "0" for module in row))
    lines.append("end")
    count += 1
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("wrote", count, "codes")


main(sys.argv[1])
