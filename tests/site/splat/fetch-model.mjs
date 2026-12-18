/**
 * The model the splat is made from: Poly Haven's "Potted Plant 02" by Rico
 * Cilliers (CC0), as Poly Haven publishes it in glTF with its pictures at
 * 2K, each file checked against the SHA-256 written here (read on
 * 2026-12-18; each also matched the MD5 Poly Haven's API lists for it).
 *
 *   node tests/site/splat/fetch-model.mjs              fetches them into $QUAR_SPLAT_OUT/model
 *   node tests/site/splat/fetch-model.mjs <folder>     reads them from a folder they were
 *                                                      downloaded into, under Poly Haven's names
 *
 * Nothing of the model is committed: only the splat made of it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { OUT, sha256 } from './lib.mjs';

const POLY_HAVEN = 'https://dl.polyhaven.org/file/ph-assets/Models';
/** Each file by the name the glTF gives it (the glTF's own first). */
export const FILES = {
  'potted_plant_02_2k.gltf': {
    url: `${POLY_HAVEN}/gltf/2k/potted_plant_02/potted_plant_02_2k.gltf`,
    bytes: 6653,
    sha256: '80ab49cb61737244f50b805ddde3dd64e461b2a244817f8882e95a97c916d158',
  },
  'potted_plant_02.bin': {
    url: `${POLY_HAVEN}/gltf/8k/potted_plant_02/potted_plant_02.bin`,
    bytes: 1852244,
    sha256: '9c9812482c78a59789ed32fa842b4cbd9365e09c900c31ebb998e5efe627fe97',
  },
  'textures/potted_plant_02_pot_diff_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_pot_diff_2k.jpg`,
    bytes: 596006,
    sha256: '21672040b5de49e7dae07452431b4fe5cf401494f5ab5157b5f54a146cc68383',
  },
  'textures/potted_plant_02_pot_nor_gl_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_pot_nor_gl_2k.jpg`,
    bytes: 494387,
    sha256: '8e8c2e96de90e793712a9db8a6cea7a38f7fd5ec489b8134b586a42ebbbfcb11',
  },
  'textures/potted_plant_02_pot_rough_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_pot_rough_2k.jpg`,
    bytes: 426559,
    sha256: 'c1f341bfa5e610dab2fd31aad4068fa20cf957b098912da5949bca996d7649bf',
  },
  'textures/potted_plant_02_leaves_diff_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_leaves_diff_2k.jpg`,
    bytes: 584084,
    sha256: 'f70de9a4b735b740e79d4e7720a47eae5e2bb4a289880cdae5905d156223bd7d',
  },
  'textures/potted_plant_02_leaves_nor_gl_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_leaves_nor_gl_2k.jpg`,
    bytes: 481780,
    sha256: '2ae648b12ea457fb720f9adc6f8dc9feb8d5409e43f3b9f2ce7f089b3eef12f6',
  },
  'textures/potted_plant_02_leaves_rough_2k.jpg': {
    url: `${POLY_HAVEN}/jpg/2k/potted_plant_02/potted_plant_02_leaves_rough_2k.jpg`,
    bytes: 435284,
    sha256: '399e61a82069b3e344cece76c128f84a664dd44719331450877b671906e01e27',
  },
  // Not named by the glTF: the leaves' cut-out. Their material is alphaMode
  // MASK, but its colour picture is a JPEG, with no alpha; without this the
  // leaves are drawn with the dark margin of their picture round them.
  'textures/potted_plant_02_leaves_alpha_2k.png': {
    url: `${POLY_HAVEN}/png/2k/potted_plant_02/potted_plant_02_leaves_alpha_2k.png`,
    bytes: 229028,
    sha256: '487f86c1fc838dcd24bf67f9bd99706e3415271cecd34ce2ddaca9021707c781',
  },
};
export const GLTF = 'potted_plant_02_2k.gltf';
export const MODEL = path.join(OUT, 'model');

/** The model's files in `MODEL`, fetched (or copied from `from`) and checked. */
export async function fetchModel(from = null) {
  for (const [name, { url, sha256: hash }] of Object.entries(FILES)) {
    const file = path.join(MODEL, name);
    if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === hash) continue;
    let bytes;
    if (from) {
      bytes = fs.readFileSync(path.join(from, name));
    } else {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
    }
    const got = sha256(bytes);
    if (got !== hash) throw new Error(`${name}: SHA-256 ${got}, not ${hash} as named here`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    console.log(`  ${name}: ${bytes.length} bytes`);
  }
  // The glTF names no file that is not checked here.
  const json = JSON.parse(fs.readFileSync(path.join(MODEL, GLTF), 'utf8'));
  for (const uri of [...json.buffers.map((b) => b.uri), ...json.images.map((i) => i.uri)]) {
    if (!FILES[uri]) throw new Error(`${GLTF} names ${uri}, which is not named here`);
  }
  return MODEL;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const from = process.argv[2] ? path.resolve(process.argv[2]) : null;
  console.log(`The model, into ${MODEL}`);
  await fetchModel(from);
}
