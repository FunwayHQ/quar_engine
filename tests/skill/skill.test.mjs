// The QUAR skill for AI assistants, as a plugin of this repository:
//
// - the marketplace (.claude-plugin/marketplace.json) and the plugin's
//   manifest (plugins/quar/.claude-plugin/plugin.json) agree, and name no
//   person;
// - Codex's manifest (plugins/quar/.codex-plugin/plugin.json) and
//   marketplace (.agents/plugins/marketplace.json) agree with them;
// - SKILL.md is what Claude Code takes, and what the Agent Skills standard
//   (the Claude app, Codex, ChatGPT) takes, and every file it names is there;
// - every piece of page code in SKILL.md and its references is cut from a
//   starter page in assets/ (which the site's tests run on both back ends)
//   or from sdk/src/contract/skill.ts (which the SDK's type check
//   compiles against the session and the engine), so the skill cannot
//   teach a call that does not exist;
// - the starter pages load nothing from another server;
// - every tutorial page the skill offers (`--page <name>`) is one of the
//   tutorials' finished pages, with its tutorial, and needs only what
//   get-quar.mjs fetches;
// - the eval cases are laid out as `claude plugin eval` reads them.
//
//   node --test tests/skill/skill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const plugin = path.join(repo, 'plugins', 'quar');
const skill = path.join(plugin, 'skills', 'ar-pages');
const read = (file) => fs.readFileSync(file, 'utf8');

/** The frontmatter of a Markdown file (one `key: value` a line) and its body. */
function frontmatter(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, 'starts with a frontmatter block');
  const fields = {};
  for (const line of match[1].split('\n')) {
    const field = /^([a-z_-]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = field[2].replace(/^"(.*)"$/, '$1');
  }
  return { fields, body: match[2] };
}

/** The skill's Markdown files: SKILL.md and its references. */
function documents() {
  const references = fs.readdirSync(path.join(skill, 'references')).filter((name) => name.endsWith('.md'));
  return [path.join(skill, 'SKILL.md'), ...references.map((name) => path.join(skill, 'references', name))];
}

test('the marketplace and the plugin agree, and name no person', () => {
  const marketplace = JSON.parse(read(path.join(repo, '.claude-plugin', 'marketplace.json')));
  const manifest = JSON.parse(read(path.join(plugin, '.claude-plugin', 'plugin.json')));
  assert.equal(marketplace.owner.name, 'FunwayHQ');
  assert.equal(marketplace.plugins.length, 1);
  const [entry] = marketplace.plugins;
  assert.equal(entry.source, './plugins/quar');
  assert.equal(entry.name, manifest.name);
  assert.equal(manifest.name, 'quar');
  assert.equal(manifest.license, 'MIT');
  assert.equal(manifest.repository, 'https://github.com/FunwayHQ/quar_engine');
  assert.equal(manifest.author.name, 'FunwayHQ');
  // Without a version the plugin follows the repository commit by commit,
  // as get-quar.mjs does; one set in both places would fight.
  assert.equal(manifest.version, undefined);
  assert.equal(entry.version, undefined);
  // At the plugin's root: Claude Code refuses eval cases inside a skill's
  // folder, which ships to everyone who installs the plugin and which the
  // skill under test could read, graders and all.
  assert.equal(manifest.experimental.evals, 'evals');
  assert.ok(fs.statSync(path.join(plugin, manifest.experimental.evals)).isDirectory());
  // The hosts the manifest says the plugin reaches are the ones get-quar.mjs
  // does (claude plugin validate lists them to whoever installs it).
  const script = read(path.join(skill, 'scripts', 'get-quar.mjs'));
  const reached = [...new Set([...script.matchAll(/['`]https:\/\/([\w.-]+)[/'`]/g)].map((match) => match[1]))].sort();
  assert.deepEqual(reached, ['api.github.com', 'github.com', 'raw.githubusercontent.com']);
  assert.deepEqual([...manifest.network.hosts].sort(), reached);
  for (const text of [JSON.stringify(marketplace), JSON.stringify(manifest)]) {
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[\w.]+/, 'no email address');
  }
});

test('Codex: its manifest agrees with Claude Code\'s and names the skills, the icon and the crate\'s version; its marketplace names the plugin', () => {
  const claude = JSON.parse(read(path.join(plugin, '.claude-plugin', 'plugin.json')));
  const codex = JSON.parse(read(path.join(plugin, '.codex-plugin', 'plugin.json')));
  // The manifest is the only file Codex allows in .codex-plugin/.
  assert.deepEqual(fs.readdirSync(path.join(plugin, '.codex-plugin')), ['plugin.json']);
  for (const field of ['name', 'description', 'homepage', 'repository', 'license', 'keywords']) {
    assert.deepEqual(codex[field], claude[field], field);
  }
  assert.deepEqual(codex.author, claude.author);
  // Codex wants a version; it follows the crate's, as the SDK's does.
  const crate = /^version = "([^"]+)"$/m.exec(read(path.join(repo, 'Cargo.toml')))[1];
  assert.equal(codex.version, crate);
  assert.equal(codex.skills, './skills/');
  assert.ok(fs.existsSync(path.join(plugin, codex.skills, 'ar-pages', 'SKILL.md')));
  const look = codex.interface;
  for (const field of ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'composerIcon', 'logo']) {
    assert.equal(typeof look[field], 'string', `interface.${field}`);
  }
  assert.ok(look.displayName.length <= 30 && look.shortDescription.length <= 30);
  assert.ok(look.longDescription.length <= 4000 && look.developerName.length <= 80);
  assert.ok(Array.isArray(look.capabilities));
  assert.ok(look.defaultPrompt.length <= 3 && look.defaultPrompt.every((prompt) => typeof prompt === 'string'));
  assert.match(look.brandColor, /^#[0-9A-F]{6}$/);
  // Its pictures in ./assets/, the icon Claude Code shows.
  for (const icon of [look.composerIcon, look.logo]) {
    assert.match(icon, /^\.\/assets\//);
    assert.ok(fs.readFileSync(path.join(plugin, icon)).equals(fs.readFileSync(path.join(plugin, '.claude-plugin', 'icon.png'))), icon);
  }
  const marketplace = JSON.parse(read(path.join(repo, '.agents', 'plugins', 'marketplace.json')));
  const ours = JSON.parse(read(path.join(repo, '.claude-plugin', 'marketplace.json')));
  assert.equal(marketplace.name, ours.name);
  assert.equal(marketplace.plugins.length, 1);
  const [entry] = marketplace.plugins;
  assert.equal(entry.name, codex.name);
  // A local source is relative to the repository's root, as Codex reads it.
  assert.deepEqual(entry.source, { source: 'local', path: ours.plugins[0].source });
  assert.ok(fs.existsSync(path.join(repo, entry.source.path, '.codex-plugin', 'plugin.json')));
  assert.equal(entry.policy.installation, 'AVAILABLE');
  assert.equal(entry.policy.authentication, 'ON_INSTALL');
  assert.equal(entry.category, look.category);
  for (const text of [JSON.stringify(marketplace), JSON.stringify(codex)]) {
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[\w.]+/, 'no email address');
  }
});

test('SKILL.md as the Agent Skills standard has it, for the Claude app, Codex and ChatGPT: a name of lower-case words, its folder\'s, and none of the reserved words', () => {
  const { fields } = frontmatter(read(path.join(skill, 'SKILL.md')));
  assert.match(fields.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(fields.name.length <= 64);
  assert.doesNotMatch(fields.name, /anthropic|claude/);
  assert.equal(path.basename(skill), fields.name);
  assert.ok(fields.description.length <= 1024);
});

test('SKILL.md: its name, a description Claude Code takes whole, a body under 500 lines, and every file it names', () => {
  const { fields, body } = frontmatter(read(path.join(skill, 'SKILL.md')));
  assert.equal(fields.name, path.basename(skill));
  assert.ok(fields.description.length > 200 && fields.description.length <= 1024, `description of ${fields.description.length} characters`);
  assert.doesNotMatch(fields.description, /[<>]/);
  assert.ok(body.split('\n').length < 500, `${body.split('\n').length} lines`);
  assert.match(fields['allowed-tools'], /^Bash\(node "\$\{CLAUDE_SKILL_DIR\}\/scripts\/get-quar\.mjs" \*\)$/);
  for (const document of documents()) {
    const text = read(document);
    for (const [, file] of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+[\w])/g)) {
      assert.ok(fs.existsSync(path.join(skill, file)), `${path.basename(document)} names ${file}`);
    }
    for (const [, file] of text.matchAll(/\]\(((?:references|assets|scripts)\/[\w./-]+|\.\.\/[\w./-]+)\)/g)) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(document), file)), `${path.basename(document)} links ${file}`);
    }
  }
  // Every reference is reached from SKILL.md.
  for (const name of fs.readdirSync(path.join(skill, 'references'))) {
    assert.ok(body.includes(`references/${name}`), `SKILL.md links references/${name}`);
  }
});

/** Where `block` (lines) stands in `lines` with one indentation added throughout, or -1. */
function placeOf(block, lines) {
  const indent = (line) => line.length - line.trimStart().length;
  for (let i = 0; i + block.length <= lines.length; i += 1) {
    const pad = indent(lines[i]) - indent(block[0]);
    if (pad < 0) continue;
    const padding = ' '.repeat(pad);
    if (block.every((line, j) => (line.trim() === '' ? lines[i + j].trim() === '' : lines[i + j] === padding + line))) return i;
  }
  return -1;
}

test('every piece of page code in the skill is cut from a starter page or from the compiled contract', () => {
  const sources = {
    from: (name) => path.join(skill, name),
    'compiled in': (name) => path.join(repo, name),
  };
  let pieces = 0;
  for (const document of documents()) {
    const lines = read(document).split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const fence = /^(\s*)```(\w*)\s*$/.exec(lines[i]);
      if (!fence) continue;
      let end = i + 1;
      while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end += 1;
      const language = fence[2];
      const where = `${path.basename(document)}:${i + 1}`;
      if (['js', 'javascript', 'html', 'ts', 'typescript', 'tsx', 'jsx'].includes(language)) {
        let before = i - 1;
        while (before >= 0 && lines[before].trim() === '') before -= 1;
        const marker = /^\s*<!-- (from|compiled in) ([\w./-]+) -->\s*$/.exec(lines[before] ?? '');
        assert.ok(marker, `${where}: a ${language} block says where it is cut from`);
        const source = sources[marker[1]](marker[2]);
        assert.ok(fs.existsSync(source), `${where}: ${marker[2]} is there`);
        const block = lines.slice(i + 1, end).map((line) => line.slice(fence[1].length));
        assert.ok(block.some((line) => line.trim() !== ''), `${where}: not empty`);
        assert.notEqual(placeOf(block, read(source).split('\n')), -1, `${where}: is in ${marker[2]} as it stands there`);
        pieces += 1;
      }
      i = end;
    }
  }
  assert.ok(pieces >= 10, `${pieces} pieces of page code`);
});

test('the starter pages load nothing from another server, only quar/ and vendor/ beside them', () => {
  for (const name of fs.readdirSync(path.join(skill, 'assets'))) {
    const page = read(path.join(skill, 'assets', name));
    assert.doesNotMatch(page, /(src|href)="(https?:)?\/\//, `${name}: a script or style from elsewhere`);
    assert.doesNotMatch(page, /(from|import\()\s*'(https?:)?\/\//, `${name}: a module from elsewhere`);
    for (const [, file] of page.matchAll(/(?:from |import\(|src="|"three": ")'?"?\.\/([\w./-]+)/g)) {
      assert.match(file, /^(quar|vendor)\//, `${name} loads ./${file}`);
    }
  }
});

test('every tutorial page the skill offers is a finished page with its tutorial, and needs only what get-quar.mjs fetches', () => {
  const body = read(path.join(skill, 'SKILL.md'));
  const offered = [...body.matchAll(/^\| `([a-z0-9]+(?:-[a-z0-9]+)*)` \|/gm)].map((row) => row[1]);
  assert.ok(offered.length >= 5, `SKILL.md offers tutorial pages in a table (found ${offered.join(', ')})`);
  // As the script itself lists them: the files it copies, the worker it
  // writes, and what a page may name besides.
  const script = read(path.join(skill, 'scripts', 'get-quar.mjs'));
  const fetched = new Set(['quar/quar-engine-worker.js', ...[...script.matchAll(/^  \['[^']+', '([^']+)', (?:true|false)\],$/gm)].map((row) => row[1])]);
  for (const [, file] of /^const PAGE_FILES = \{\n([\s\S]*?)^\};/m.exec(script)[1].matchAll(/^  '([^']+)':/gm)) fetched.add(file);
  assert.ok(fetched.has('quar/quar-sdk.js') && fetched.has('vendor/aframe.min.js') && fetched.has('model.glb'), [...fetched].join(', '));
  for (const name of offered) {
    const page = path.join(repo, 'site', 'tutorials', 'pages', `${name}.html`);
    assert.ok(fs.existsSync(page), `${name} is a tutorial's finished page`);
    assert.ok(fs.existsSync(path.join(repo, 'site', 'tutorials', `${name}.md`)), `${name} has a tutorial of its own`);
    for (const [, file] of read(page).matchAll(/["']\.\/([^"'?#\s]+)["']/g)) {
      assert.ok(fetched.has(file), `${name}.html needs ${file}, which get-quar.mjs does not fetch`);
    }
  }
});

test('the eval cases are laid out as claude plugin eval reads them', () => {
  const evals = path.join(plugin, 'evals');
  assert.ok(!fs.existsSync(path.join(skill, 'evals')), 'no eval cases inside the skill');
  const cases = fs.readdirSync(evals).filter((name) => fs.statSync(path.join(evals, name)).isDirectory() && name !== 'results');
  assert.ok(cases.length >= 2, `${cases.length} cases`);
  for (const name of cases) {
    assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    const folder = path.join(evals, name);
    const prompt = frontmatter(read(path.join(folder, 'prompt.md')));
    assert.ok(prompt.body.trim().length > 50, `${name}: a prompt`);
    const yaml = read(path.join(folder, 'case.yaml'));
    assert.match(yaml, /^schema_version: "1\.1"$/m);
    assert.match(yaml, new RegExp(`^name: ${name}$`, 'm'));
    assert.match(yaml, /^expected_outcome: \|$/m);
    const graders = fs.readdirSync(path.join(folder, 'graders')).filter((file) => file.endsWith('.md'));
    let judged = 0;
    for (const grader of graders) {
      const { fields, body } = frontmatter(read(path.join(folder, 'graders', grader)));
      assert.ok(['llm', 'tool_used', 'tool_order', 'regex', 'file_exists'].includes(fields.type), `${name}/${grader}: type ${fields.type}`);
      if (fields.type === 'tool_used') assert.ok(fields.tool, `${name}/${grader}: which tool`);
      if (fields.type !== 'llm') continue;
      assert.ok(body.trim().length > 20, `${name}/${grader}: says what to judge`);
      judged += 1;
    }
    assert.ok(judged >= 1, `${name}: a grader that judges the result`);
  }
});
