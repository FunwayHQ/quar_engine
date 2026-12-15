# Moving the site to engine.quar.pro

Decided on 2026-12-14: the site moves from `https://funwayhq.github.io/quar_engine/` to a domain of its own, `https://engine.quar.pro/`. Switched on 2026-12-15, once the DNS record was in.

Nothing was switched until the new address answered. Until then, the site's canonical addresses and its QR codes would have pointed at a site that was not there.

## The steps

1. In quar.pro's DNS, add a CNAME record: `engine`, pointing to `funwayhq.github.io`. Done on 2026-12-15.
2. Also worth doing: verify quar.pro for the FunwayHQ organization in GitHub's organization settings, under Pages. Then no one else can attach a subdomain of it to their own Pages site.
3. The CNAME file is added and the address changed everywhere in one push, and the old address is checked to forward to the new one. Done on 2026-12-15.
4. After that push, in the repository's Pages settings, tick "Enforce HTTPS" once GitHub has issued the certificate. A page reached over plain HTTP gets neither the camera nor the motion sensors: browsers give them only to secure pages. Already ticked on 2026-12-15.
5. On GitHub, the repository's website (in "About") becomes `https://engine.quar.pro/`.

For verification afterwards, use a Domain property in Google Search Console. It is verified with a DNS TXT record on quar.pro, so the page needs no tag. Bing Webmaster Tools can then import the site from Search Console. Hand both the sitemap, `https://engine.quar.pro/sitemap.xml`; `robots.txt` names it too. The sitemap was resubmitted in Search Console on 2026-12-15; Bing is still to do.

## What the push in step 3 changed

- `docs/CNAME`, holding `engine.quar.pro`. The build writes it from `SITE_URL`, as it writes the sitemap.
- `docs/robots.txt`, also written by the build: every page open to crawlers, and where the sitemap is. Crawlers read it only at the root of a host, so the site could not have one at `funwayhq.github.io/quar_engine/`.
- `SITE_URL` in `scripts/site_found.py`, and in `scripts/site_tutorials.py`, which gives the addresses in the tutorials' QR codes.
- The QR pictures of the address, `docs/assets/demo-qr.svg` and `docs/assets/qr-landing.svg`, drawn again by the site's own encoder (`scripts/qr_svg.py`). The shorter address makes a version 2 code, 25 modules across, where the old one needed version 3, 29. The site tests take the module count from one constant (`LANDING_QR_MODULES`) and size the drawn code by it; the built package's tests read every tutorial's code as its new address.
- The address written by hand in `README.md`, `sdk/README.md`, `CONTRIBUTING.md`, `documentation/RECORDING.md`, the plugin's manifest (`plugins/quar/.claude-plugin/plugin.json`), `site/llms.md` and the starter (`site/tutorials/starter/`), and wasm-pack's copy of the README in `docs/pkg/`.
- Then the site was rebuilt (`python3 scripts/build-site.py`), which wrote the new address into every page, the sitemap and `llms.txt`.
