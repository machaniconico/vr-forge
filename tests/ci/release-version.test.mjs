// R3 S7 独立受け入れテスト（ロック対象）: scripts/check-release-version.mjs の挙動検査
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = join(REPO_ROOT, 'scripts', 'check-release-version.mjs');

// ---------- ヘルパー ----------

function run(args) {
  assert.ok(existsSync(SCRIPT), 'scripts/check-release-version.mjs が存在しない');
  // cwd をリポジトリ外にして、--root の既定値が cwd に依存しないことも確かめる
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: tmpdir(),
    encoding: 'utf8',
    timeout: 30_000,
  });
}

const linesOf = (output) => output.split(/\r?\n/).filter((line) => line !== '');

const pkgJson = (version) => `${JSON.stringify({ name: 'fixture-app', version }, null, 2)}\n`;

const tauriConf = (version) => `${JSON.stringify({ productName: 'Fixture', version }, null, 2)}\n`;

const cargoToml = ({ versionLine = 'version = "1.2.3"', depVersion = '9.9.9' } = {}) => `[workspace.package]
version = "${depVersion}"

[dependencies.early]
version = "${depVersion}"

[package]
name = "fixture-app"
${versionLine}
edition = "2021"

[dependencies]
serde = { version = "${depVersion}" }

[dependencies.late]
version = "${depVersion}"
`;

const cargoLock = (version) => `version = 4

[[package]]
name = "aaa-dependency"
version = "1.2.3"

[[package]]
name = "fixture-app"
version = "${version}"
dependencies = [
 "aaa-dependency",
]

[[package]]
name = "vr-forge"
version = "7.7.7"

[[package]]
name = "zzz-dependency"
version = "1.2.3"
`;

function emptyDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'release-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// 既定はすべて 1.2.3。overrides の値が null のファイルは作らない
function fixture(t, overrides = {}) {
  const dir = emptyDir(t);
  mkdirSync(join(dir, 'src-tauri'));
  const files = {
    'package.json': pkgJson('1.2.3'),
    'src-tauri/tauri.conf.json': tauriConf('1.2.3'),
    'src-tauri/Cargo.toml': cargoToml(),
    'src-tauri/Cargo.lock': cargoLock('1.2.3'),
    ...overrides,
  };
  for (const [path, content] of Object.entries(files)) {
    if (content !== null) writeFileSync(join(dir, path), content);
  }
  return dir;
}

const check = (dir, tag = 'v1.2.3') => run([tag, '--root', dir]);

function assertOk(result, version) {
  assert.equal(result.status, 0, result.stderr);
  assert.ok(linesOf(result.stdout).includes(`release version OK: ${version}`), result.stdout);
}

function assertFailedWith(result, ...expectedLines) {
  assert.equal(result.status, 1, `stdout: ${result.stdout}\nstderr: ${result.stderr}`);
  const lines = linesOf(result.stderr);
  for (const expected of expectedLines) {
    assert.ok(lines.includes(expected), `stderr に "${expected}" がない:\n${result.stderr}`);
  }
}

// ---------- テスト ----------

test('VER-01 実リポジトリは v<package.json の version> で照合に成功する', () => {
  const { version } = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
  assertOk(run([`v${version}`]), version);
});

test('VER-02 4 ファイルがすべて一致すれば終了コード 0 で release version OK: <version> を出力する', (t) => {
  assertOk(check(fixture(t)), '1.2.3');
});

test('VER-03 package.json が不一致なら終了コード 1 で package.json: expected 1.2.3, found 1.2.4 を出力する', (t) => {
  const result = check(fixture(t, { 'package.json': pkgJson('1.2.4') }));
  assertFailedWith(result, 'package.json: expected 1.2.3, found 1.2.4');
  assert.equal(linesOf(result.stderr).length, 1, result.stderr);
});

test('VER-04 tauri.conf.json が不一致・欠落・パス指定なら終了コード 1 になる', (t) => {
  const cases = [
    { version: '1.2.4', line: /^src-tauri\/tauri\.conf\.json: expected 1\.2\.3, found 1\.2\.4$/m },
    { version: undefined, line: /^src-tauri\/tauri\.conf\.json: expected 1\.2\.3, found missing\r?$/m },
    // パス先の package.json は 1.2.3 で一致するが、追跡してはならない
    { version: '../package.json', line: /^src-tauri\/tauri\.conf\.json: expected 1\.2\.3, found /m },
  ];
  for (const { version, line } of cases) {
    const result = check(fixture(t, { 'src-tauri/tauri.conf.json': tauriConf(version) }));
    assert.equal(result.status, 1, `version=${version}: ${result.stdout}`);
    assert.match(result.stderr.replace(/\r/g, ''), line, `version=${version}`);
  }
});

test('VER-05 Cargo.toml は [package] の version だけを見て依存の version を無視する', (t) => {
  const depOnly = fixture(t, {
    'src-tauri/Cargo.toml': cargoToml({ versionLine: 'version = "0.0.1"', depVersion: '1.2.3' }),
  });
  assertFailedWith(check(depOnly), 'src-tauri/Cargo.toml: expected 1.2.3, found 0.0.1');

  const packageOnly = fixture(t, { 'src-tauri/Cargo.toml': cargoToml({ depVersion: '9.9.9' }) });
  assertOk(check(packageOnly), '1.2.3');

  const inherited = fixture(t, {
    'src-tauri/Cargo.toml': cargoToml({ versionLine: 'version.workspace = true', depVersion: '1.2.3' }),
  });
  const result = check(inherited);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /^src-tauri\/Cargo\.toml: expected 1\.2\.3, found /m);
});

test('VER-06 Cargo.lock の自パッケージ version が不一致なら終了コード 1 になる', (t) => {
  const result = check(fixture(t, { 'src-tauri/Cargo.lock': cargoLock('1.2.4') }));
  assertFailedWith(result, 'src-tauri/Cargo.lock: expected 1.2.3, found 1.2.4');
});

test('VER-07 複数ファイルが不一致なら全ファイルを報告する', (t) => {
  const result = check(
    fixture(t, { 'package.json': pkgJson('1.2.4'), 'src-tauri/Cargo.lock': cargoLock('1.2.5') }),
  );
  assertFailedWith(
    result,
    'package.json: expected 1.2.3, found 1.2.4',
    'src-tauri/Cargo.lock: expected 1.2.3, found 1.2.5',
  );
  assert.equal(linesOf(result.stderr).length, 2, result.stderr);
});

test('VER-08 不正なタグ形式を終了コード 1 と invalid tag: で拒否する', (t) => {
  const tags = [
    '0.5.0',
    'v0.5',
    'v0.5.0-rc.1',
    'v01.2.3',
    'v1.2.3\n',
    ' v1.2.3',
    'refs/tags/v1.2.3',
    'v1.2.3;echo x',
    'v1.2.3$(id)',
    '',
  ];
  // 空のルートを渡す。ファイルを読むと missing の報告が出るので区別できる
  const dir = emptyDir(t);
  for (const tag of tags) {
    const result = check(dir, tag);
    assert.equal(result.status, 1, `tag=${JSON.stringify(tag)}: ${result.stderr}`);
    assert.deepEqual(linesOf(result.stderr), [`invalid tag: ${JSON.stringify(tag)}`]);
    assert.equal(result.stdout, '');
  }
});

test('VER-09 タグ引数がない・未知のオプションなら終了コード 2 と usage: を出力する', () => {
  for (const args of [[], ['v1.2.3', '--unknown']]) {
    const result = run(args);
    assert.equal(result.status, 2, `args=${JSON.stringify(args)}: ${result.stderr}`);
    assert.match(result.stderr, /^usage:/m);
  }
});

test('VER-10 スクリプトの import は node: 組み込みだけである', () => {
  assert.ok(existsSync(SCRIPT), 'scripts/check-release-version.mjs が存在しない');
  const source = readFileSync(SCRIPT, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const statics = [...source.matchAll(/^\s*(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)];
  const dynamics = [...source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)];
  assert.equal(
    [...source.matchAll(/\bimport\s*\(/g)].length,
    dynamics.length,
    '動的 import の指定子は文字列リテラルにする',
  );
  assert.doesNotMatch(source, /\brequire\s*\(|\bcreateRequire\b/);
  const specifiers = [...statics, ...dynamics].map((match) => match[1]);
  assert.ok(specifiers.length > 0, 'import が検出できない');
  for (const specifier of specifiers) {
    assert.ok(specifier.startsWith('node:'), `node: 組み込み以外の import: ${specifier}`);
  }
});

test('VER-11 対象ファイルが存在しなければ終了コード 1 で found missing を報告する', (t) => {
  const result = check(fixture(t, { 'src-tauri/Cargo.lock': null }));
  assertFailedWith(result, 'src-tauri/Cargo.lock: expected 1.2.3, found missing');
});
