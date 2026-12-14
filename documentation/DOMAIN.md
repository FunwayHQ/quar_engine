# Moving the site to engine.quar.pro

Decided on 2026-12-14: the site moves from `https://funwayhq.github.io/quar_engine/` to a domain of its own, `https://engine.quar.pro/`, in the days to come.

Nothing is switched until the new address answers. Until then, the site's canonical addresses and its QR codes would point at a site that isn't there.

## The steps

1. In quar.pro's DNS, add a CNAME record: `engine`, pointing to `funwayhq.github.io`.
2. Also worth doing: verify quar.pro for the FunwayHQ organization in GitHub's organization settings, under Pages. Then no one else can attach a subdomain of it to their own Pages site.
3. Say when the record is in. Then the CNAME file is added and the address changed everywhere in one push, and the old address is checked to forward to the new one. About 50 files name it, most of them written by the site's build, plus the QR codes.
4. After that push, in the repository's Pages settings, tick "Enforce HTTPS" once GitHub has issued the certificate.

For verification afterwards, use a Domain property in Google Search Console. It is verified with a DNS TXT record on quar.pro, so the page needs no tag. Bing Webmaster Tools can then import the site from Search Console.

## What the push in step 3 changes

- `docs/CNAME`, holding `engine.quar.pro`.
- `SITE_URL` in `scripts/site_found.py`, and in `scripts/site_tutorials.py`, which gives the addresses in the tutorials' QR codes.
- The QR pictures of the address, `docs/assets/demo-qr.svg` and `docs/assets/qr-landing.svg`, with the tests that read them (`tests/wasm/engine.test.mjs`, `tests/site/site.spec.mjs`).
- The address written by hand in `README.md`, `sdk/README.md`, `CONTRIBUTING.md`, `documentation/RECORDING.md`, the plugin's manifest (`plugins/quar/.claude-plugin/plugin.json`), `site/llms.md` and the starter (`site/tutorials/starter/`).
- Then the site is rebuilt (`python3 scripts/build-site.py`), which writes the new address into every page, the sitemap and `llms.txt`.
