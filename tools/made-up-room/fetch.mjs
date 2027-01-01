/**
 * Fetches what the room is furnished with, once, into work/assets: Poly
 * Haven's textures, models and one panorama
 * for the view from its window, all CC0. (Two of its chairs and the sideboard
 * are the site's own copies, in docs/assets/models.) None of it goes into the
 * repository. Needs ffmpeg, to make the panorama smaller.
 *
 *   node tools/made-up-room/fetch.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOM } from './serve.mjs';

const TEXTURES = ['herringbone_parquet', 'plastered_wall_04', 'natural_walnut_veneer', 'oak_veneer_01', 'curly_teddy_natural', 'rough_linen'];
const MODELS = ['pachira_aquatica_01', 'ceramic_vase_01', 'ceramic_vase_02', 'ceramic_vase_04', 'modern_ceiling_lamp_01', 'potted_plant_04'];
const PANORAMA = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/alps_field.jpg';
const headers = { 'User-Agent': 'quar-room/1' };
const assets = path.join(ROOM, 'assets');

async function get(url, name) {
  const file = path.resolve(assets, name);
  if (!file.startsWith(assets + path.sep)) throw new Error(`not a place for a file: ${name}`);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  const answer = await fetch(url, { headers });
  if (!answer.ok) throw new Error(`${answer.status} for ${url}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await answer.arrayBuffer()));
  console.log(`${name} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
}
const files = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`, { headers })).json();

for (const id of TEXTURES) {
  const one = await files(id);
  for (const [kind, name] of [['Diffuse', 'diff'], ['nor_gl', 'nor'], ['Rough', 'rough']]) await get(one[kind]['2k'].jpg.url, `tex/${id}_${name}.jpg`);
}
for (const id of MODELS) {
  const { gltf } = (await files(id)).gltf['1k'];
  await get(gltf.url, `mod/${id}/${id}.gltf`);
  for (const [name, part] of Object.entries(gltf.include)) await get(part.url, `mod/${id}/${name}`);
}
await get(PANORAMA, 'alps_field.jpg');
const view = path.join(assets, 'view.jpg');
if (!fs.existsSync(view)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(assets, 'alps_field.jpg'), '-vf', 'scale=8192:4096:flags=lanczos', '-q:v', '3', '-frames:v', '1', view], { stdio: 'inherit' });
console.log('the room has all it needs');
