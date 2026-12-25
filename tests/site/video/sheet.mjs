/**
 * A contact sheet for each cut: one still from the middle of every shot of
 * the rendered video, with its time, what it shows, its words and its tag.
 *
 *   node tests/site/video/sheet.mjs [wide] [vertical] [glasswell] [skidway] [icewell] [feltway] [kite] [bees] [brookboard] [hoverlea] [mogsworth] [quaylight] [moara] [gyrolane] [highglass] [testorace] [bangerdome] [lacelight] [roundkeep]
 *
 * Reads quar-engine-<cut>.mp4 and quar-engine-<cut>-edit.json from the
 * outputs (or the cut's own `file` name: glasswell.mp4), writes
 * <the same>-contact-sheet.png beside them.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, REPO, OUT } from './lib.mjs';
import { CUTS } from './edit.mjs';

/** What each demo's own video is called, on its sheet. */
const TITLES = {
  glasswell: 'Glasswell', skidway: 'Skidway', icewell: 'Icewell', feltway: 'Feltway', kite: 'The kite in the real sky', bees: 'Bees in your wall',
  brookboard: 'Brookboard', hoverlea: 'Hoverlea', mogsworth: 'Mogsworth', quaylight: 'Quaylight', moara: 'Moara Roșie, the Red Mill',
  gyrolane: 'Gyrolane', highglass: 'Highglass', testorace: 'TestoRace', bangerdome: 'Bangerdome', lacelight: 'Lacelight', roundkeep: 'Roundkeep',
};

function still(video, t) {
  return execFileSync('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=iw/2:-2', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', '-'], { maxBuffer: 64 << 20 });
}

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const names = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const browser = await chromium.launch();
try {
  for (const name of names.length ? names : ['wide', 'vertical']) {
    const base = path.join(OUT, CUTS[name]?.file ?? `quar-engine-${name}`);
    const edit = JSON.parse(fs.readFileSync(`${base}-edit.json`, 'utf8'));
    const upright = edit.size[1] > edit.size[0];
    const cards = edit.shots.map((shot) => {
      // The middle of the shot; the end card once its words are in.
      const t = shot.layout === 'card' ? shot.end - 0.6 : (shot.start + shot.end) / 2;
      const picture = still(edit.files.mp4, t).toString('base64');
      const words = shot.words.map((w) => `“${escape(w.text)}”`).join(' ');
      const source = shot.clips.map((c) => `${escape(c.clip)} ${c.in.toFixed(2)}–${c.out.toFixed(2)} s`).join(', ');
      return `<figure>
        <img src="data:image/jpeg;base64,${picture}" alt="">
        <figcaption>
          <b>${shot.start.toFixed(1)}–${shot.end.toFixed(1)} s</b> · bars ${shot.bars[0]}–${shot.bars[1]}${shot.tag ? ` · <i>${escape(shot.tag)}</i>` : ''}<br>
          ${escape(shot.what)}<br>
          <span class="words">${words}</span>
          ${source ? `<span class="source">${source}</span>` : ''}
        </figcaption>
      </figure>`;
    }).join('\n');
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @font-face { font-family: "Atkinson Hyperlegible Next"; src: url("data:font/woff2;base64,${fs.readFileSync(path.join(REPO, 'docs', 'assets', 'fonts', 'AtkinsonHyperlegibleNext-latin.woff2')).toString('base64')}") format("woff2"); font-weight: 200 800; }
      body { margin: 0; padding: 32px; background: #130c22; color: #d9d3e8; font: 500 15px/1.35 "Atkinson Hyperlegible Next", sans-serif; width: ${upright ? 1500 : 1800}px; }
      h1 { margin: 0 0 20px; color: #eef0ff; font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
      .grid { display: grid; grid-template-columns: repeat(${upright ? 5 : 4}, 1fr); gap: 22px; }
      figure { margin: 0; }
      img { display: block; width: 100%; border: 1px solid #35285a; }
      figcaption { margin-top: 8px; }
      b { color: #eef0ff; }
      i { color: #cdb2f5; font-style: normal; }
      .words { display: block; margin-top: 4px; color: #eef0ff; }
      .source { display: block; margin-top: 4px; color: #a99fbe; font-size: 13px; }
    </style></head><body>
      <h1>${TITLES[name] ?? `QUAR Engine, the ${escape(name)} cut`}: ${edit.size.join(' × ')}, ${edit.seconds} s, one still from the middle of each shot</h1>
      <div class="grid">${cards}</div>
    </body></html>`;
    const page = await browser.newPage({ viewport: { width: upright ? 1564 : 1864, height: 800 }, deviceScaleFactor: 1 });
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    const file = `${base}-contact-sheet.png`;
    await page.screenshot({ path: file, fullPage: true });
    await page.close();
    console.log(file);
  }
} finally {
  await browser.close();
}
