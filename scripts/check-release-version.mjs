import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const [tag, option, root = fileURLToPath(new URL('../', import.meta.url))] = args;
if (tag?.startsWith('-') || !(args.length === 1 || (args.length === 3 && option === '--root' && root))) {
  console.error('usage: node scripts/check-release-version.mjs <tag> [--root <dir>]');
  process.exit(2);
}
if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) {
  console.error(`invalid tag: ${JSON.stringify(tag)}`);
  process.exit(1);
}

const expected = tag.slice(1);

function check(path, getVersion) {
  let version;
  try {
    version = getVersion(readFileSync(join(root, path), 'utf8'));
  } catch {
    // Report unreadable or malformed files alongside all other mismatches.
  }
  if (version !== expected) {
    const found = typeof version === 'string' ? version.replaceAll(/\r|\n/g, ' ') : 'missing';
    console.error(`${path}: expected ${expected}, found ${found}`);
    process.exitCode = 1;
  }
}

// Only read literal fields in [package] (manifest) or [[package]] (lockfile).
function packages(text, header) {
  const entries = [];
  let current;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      current = trimmed.split('#', 1)[0].trimEnd() === header ? {} : undefined;
      if (current) entries.push(current);
    } else if (current) {
      const field = /^(name|version)\s*=\s*"([^"]+)"\s*(?:#.*)?$/.exec(trimmed);
      if (field) current[field[1]] = field[2];
    }
  }
  return entries;
}

check('package.json', (text) => JSON.parse(text).version);
check('src-tauri/tauri.conf.json', (text) => JSON.parse(text).version);
let packageName;
check('src-tauri/Cargo.toml', (text) => {
  const entries = packages(text, '[package]');
  if (entries.length !== 1) return;
  packageName = entries[0].name;
  return entries[0].version;
});
check('src-tauri/Cargo.lock', (text) => {
  if (!packageName) return;
  const matches = packages(text, '[[package]]').filter((entry) => entry.name === packageName);
  if (matches.length === 1) return matches[0].version;
});

if (!process.exitCode) console.log(`release version OK: ${expected}`);
