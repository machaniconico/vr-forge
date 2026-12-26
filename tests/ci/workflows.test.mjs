// R3 S7 独立受け入れテスト（ロック対象）: GitHub Actions ワークフローの静的検査と run スクリプトの実行検査
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const ROOT = new URL('../../', import.meta.url);
const FILES = ['ci.yml', 'release-windows.yml'];
const RUNNERS = ['ubuntu-24.04', 'windows-2025'];
const READ_ONLY = { contents: 'read' };
const ARTIFACT_NAME = 'vr-forge-windows-x64';
const COMMON_ACTIONS = ['actions/checkout', 'actions/setup-node', 'pnpm/action-setup'];
const ALLOWED_ACTIONS = {
  'ci.yml': [...COMMON_ACTIONS, 'actions/cache'],
  'release-windows.yml': [...COMMON_ACTIONS, 'actions/upload-artifact', 'actions/download-artifact'],
};
const ALLOWED_TRIGGERS = {
  'ci.yml': ['push', 'pull_request'],
  'release-windows.yml': ['push'],
};

// ---------- ヘルパー ----------

function readText(relativePath) {
  const path = fileURLToPath(new URL(relativePath, ROOT));
  assert.ok(existsSync(path), `${relativePath} が存在しない`);
  return readFileSync(path, 'utf8');
}

function load(file) {
  const text = readText(`.github/workflows/${file}`);
  const doc = parse(text);
  assert.ok(doc && typeof doc === 'object', `${file} が YAML マッピングではない`);
  return { text, doc };
}

function jobsOf(doc) {
  const entries = Object.entries(doc.jobs ?? {});
  assert.ok(entries.length > 0, 'jobs が空');
  return entries;
}

function jobOf(doc, id) {
  const job = doc.jobs?.[id];
  assert.ok(job, `ジョブ ${id} がない`);
  return job;
}

const stepsOf = (job) => job.steps ?? [];
const allSteps = (doc) => jobsOf(doc).flatMap(([, job]) => stepsOf(job));
const actionName = (step) => String(step.uses ?? '').split('@')[0];
const usesAction = (name) => (step) => actionName(step) === name;

// 行継続を結合し、コメント行を除いた run スクリプト
function scriptOf(step) {
  return String(step.run ?? '')
    .replace(/\r/g, '')
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
}

// run を個々のコマンドに分割する（先頭の sudo は除く）
function commandsOf(step) {
  return scriptOf(step)
    .split(/\n|;|&&|\|\||\|/)
    .map((command) => command.trim().replace(/\s+/g, ' ').replace(/^sudo /, ''))
    .filter(Boolean);
}

const jobCommands = (job) => stepsOf(job).flatMap(commandsOf);
const runsCommand = (pattern) => (step) => commandsOf(step).some((command) => pattern.test(command));

const CMD = {
  install: /^pnpm (install|i)( |$)/,
  nodeTest: /^node --test (?=.*tests\/ci\/workflows\.test\.mjs)(?=.*tests\/ci\/release-version\.test\.mjs)/,
  typecheck: /^pnpm (run )?typecheck( |$)/,
  test: /^pnpm (run )?test( |$)/,
  build: /^pnpm (run )?build( |$)/,
  verifyUi: /^pnpm (run )?verify:ui( |$)/,
  verifyBundle: /^pnpm (run )?verify:bundle( |$)/,
  cargoTest: /^cargo test( |$)/,
  tauriBuild: /^pnpm exec tauri build( |$)/,
  versionCheck: /^node scripts\/check-release-version\.mjs "\$(GITHUB_REF_NAME|\{GITHUB_REF_NAME\})"$/,
  ripgrepInstall: /^apt(-get)? (.* )?install (.* )?ripgrep( |$)/,
  rgVersion: /^rg --version( |$)/,
  autocrlf: /^git config --global core\.autocrlf false$/,
};

const VERIFY_ORDER = [
  'install',
  'nodeTest',
  'typecheck',
  'test',
  'build',
  'verifyUi',
  'verifyBundle',
];

// 各パターンに最初に一致する添字が狭義単調増加であることを確認する
function assertOrder(items, patterns) {
  let previous = -1;
  let previousLabel = '(先頭)';
  for (const [label, matches] of patterns) {
    const index = items.findIndex(matches);
    assert.notEqual(index, -1, `${label} が見つからない`);
    assert.ok(index > previous, `${label} は ${previousLabel} より後でなければならない`);
    previous = index;
    previousLabel = label;
  }
}

const stepOrder = (job, keys) =>
  assertOrder(stepsOf(job), keys.map((key) => [key, runsCommand(CMD[key])]));

const commandOrder = (job, keys) =>
  assertOrder(jobCommands(job), keys.map((key) => [key, (command) => CMD[key].test(command)]));

function matrixRunners(job) {
  const matrix = job.strategy?.matrix ?? {};
  return [...(matrix.os ?? []), ...(matrix.include ?? []).map((entry) => entry.os).filter(Boolean)];
}

function runnersOf(job) {
  const runsOn = job['runs-on'];
  if (typeof runsOn === 'string' && /^\$\{\{\s*matrix\.os\s*\}\}$/.test(runsOn)) {
    return matrixRunners(job);
  }
  return [runsOn];
}

function assertTimeout(job, id, max) {
  const minutes = job['timeout-minutes'];
  assert.ok(
    Number.isInteger(minutes) && minutes >= 1 && minutes <= max,
    `${id}: timeout-minutes は 1〜${max} の整数が必要（実際: ${minutes}）`,
  );
}

const GH_COMMAND = /(^|[;&|(`]|\bthen\b|\bdo\b)\s*gh\s/m;

function assertCargoTest(job) {
  const command = jobCommands(job).find((entry) => CMD.cargoTest.test(entry));
  assert.ok(command, 'cargo test がない');
  assert.match(command, / --lib( |$)/);
  assert.match(command, / --locked( |$)/);
  assert.match(command, / --manifest-path[ =]src-tauri\/Cargo\.toml( |$)/);
}

// test() の登録より前に初期化しておく（REL-10 などが参照する）
const SUMS = 'SHA256SUMS.txt';
const runSteps = (job) => stepsOf(job).filter((step) => step.run !== undefined);

// ---------- 共通 ----------

for (const file of FILES) {
  test(`WF-01 ${file}: トップレベル permissions は { contents: read } と完全一致する`, () => {
    const { doc } = load(file);
    assert.deepEqual(doc.permissions, READ_ONLY);
  });

  test(`WF-02 ${file}: uses は許可リストのアクションだけで、40桁SHAと # vX.Y.Z コメントで固定されている`, () => {
    const { text, doc } = load(file);
    const parsed = jobsOf(doc).flatMap(([, job]) =>
      [job.uses, ...stepsOf(job).map((step) => step.uses)].filter((value) => value !== undefined),
    );
    assert.ok(parsed.length > 0, 'uses が 1 件もない');
    for (const value of parsed) {
      const [name, ref] = String(value).split('@');
      assert.ok(ALLOWED_ACTIONS[file].includes(name), `許可されていないアクション: ${value}`);
      assert.match(ref ?? '', /^[0-9a-f]{40}$/, `SHA で固定されていない: ${value}`);
    }
    const lines = text.split(/\r?\n/).filter((line) => /^\s*(-\s+)?["']?uses["']?\s*:/.test(line));
    assert.equal(lines.length, parsed.length, 'uses は 1 行 1 件のブロック形式で書く');
    for (const line of lines) {
      assert.match(
        line,
        /^\s*(-\s+)?uses:\s+(["']?)[\w.-]+\/[\w.-]+@[0-9a-f]{40}\2\s+# v\d+\.\d+\.\d+\s*$/,
        `同じ行に # vX.Y.Z コメントがない: ${line.trim()}`,
      );
    }
  });

  test(`WF-03 ${file}: すべての actions/checkout が persist-credentials: false を指定している`, () => {
    const { doc } = load(file);
    const checkouts = allSteps(doc).filter(usesAction('actions/checkout'));
    assert.ok(checkouts.length > 0, 'actions/checkout がない');
    for (const step of checkouts) {
      assert.equal(step.with?.['persist-credentials'], false);
    }
  });

  test(`WF-04 ${file}: run 内に \${{ 式展開が存在しない`, () => {
    const { doc } = load(file);
    const runs = allSteps(doc).filter((step) => step.run !== undefined);
    assert.ok(runs.length > 0, 'run がない');
    for (const step of runs) {
      assert.ok(!String(step.run).includes('${{'), `run に式展開がある: ${step.run}`);
    }
  });

  test(`WF-05 ${file}: github.event. / github.head_ref / secrets. がファイル全文に現れない`, () => {
    const { text } = load(file);
    for (const forbidden of ['github.event.', 'github.head_ref', 'secrets.']) {
      assert.ok(!text.includes(forbidden), `禁止文字列: ${forbidden}`);
    }
  });

  test(`WF-06 ${file}: 禁止トリガー（pull_request_target ほか）を使っていない`, () => {
    const { doc } = load(file);
    const on = doc.on;
    assert.ok(on, 'on がない');
    const triggers = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on);
    assert.ok(triggers.length > 0, 'トリガーがない');
    for (const trigger of triggers) {
      assert.ok(ALLOWED_TRIGGERS[file].includes(trigger), `許可されていないトリガー: ${trigger}`);
    }
  });

  test(`WF-07 ${file}: defaults.run.shell が bash で、全ジョブに timeout-minutes と固定ランナーラベルがある`, () => {
    const { doc } = load(file);
    assert.equal(doc.defaults?.run?.shell, 'bash');
    for (const [id, job] of jobsOf(doc)) {
      assertTimeout(job, id, 60);
      const runners = runnersOf(job);
      assert.ok(runners.length > 0, `${id}: ランナーが解決できない`);
      for (const runner of runners) {
        assert.ok(RUNNERS.includes(runner), `${id}: 許可されていないランナー: ${runner}`);
      }
      for (const runner of matrixRunners(job)) {
        assert.ok(RUNNERS.includes(runner), `${id}: matrix.os が不正: ${runner}`);
      }
      assert.ok([undefined, 'bash'].includes(job.defaults?.run?.shell), `${id}: shell の上書き`);
      for (const step of stepsOf(job)) {
        assert.ok([undefined, 'bash'].includes(step.shell), `${id}: shell の上書き: ${step.shell}`);
      }
    }
  });

  test(`WF-08 ${file}: pnpm install は常に --frozen-lockfile で、禁止コマンドを含まない`, () => {
    const { doc } = load(file);
    let installs = 0;
    for (const [id, job] of jobsOf(doc)) {
      assert.equal(job['continue-on-error'], undefined, `${id}: continue-on-error`);
      for (const step of stepsOf(job)) {
        assert.equal(step['continue-on-error'], undefined, `${id}: continue-on-error`);
        const script = scriptOf(step);
        for (const command of commandsOf(step)) {
          if (/\bpnpm (install|i)( |$)/.test(command)) {
            installs += 1;
            assert.match(command, / --frozen-lockfile( |$)/, `${id}: ${command}`);
          }
        }
        const forbidden = [
          /(?<![\w-])npm\s+(install|i|ci|add)\b/,
          /(?<![\w-])npx\b/,
          /\bpnpm\s+dlx\b/,
          /\bcargo\s+install\b/,
          /\b(curl|wget)\b[^\n;&|]*\|(?!\|)/,
          /(<\(|\$\()\s*(curl|wget)\b/,
          /\|\|\s*true\b/,
          /\bgit\s+push\b/,
          /\bgit\s+tag\b/,
          /\bgh\s+api\b/,
          /\bgh\s+release\s+(upload|edit|delete)\b/,
          /--clobber\b/,
        ];
        for (const pattern of forbidden) {
          assert.doesNotMatch(script, pattern, `${id}: 禁止コマンド`);
        }
        if (!(file === 'release-windows.yml' && id === 'publish')) {
          assert.doesNotMatch(script, GH_COMMAND, `${id}: gh は publish ジョブだけで使える`);
        }
      }
    }
    assert.ok(installs > 0, 'pnpm install がない');
  });

  test(`WF-09 ${file}: pnpm/action-setup に version 入力がなく、node-version が @types/node のメジャーと一致する`, () => {
    const { doc } = load(file);
    const pkg = JSON.parse(readText('package.json'));
    const major = /\d+/.exec(pkg.devDependencies?.['@types/node'] ?? '')?.[0];
    assert.ok(major, '@types/node のメジャーが取得できない');
    for (const step of allSteps(doc).filter(usesAction('pnpm/action-setup'))) {
      assert.equal(step.with?.version, undefined, 'pnpm/action-setup に version がある');
    }
    let setupNodeCount = 0;
    for (const [id, job] of jobsOf(doc)) {
      const setups = stepsOf(job).filter(usesAction('actions/setup-node'));
      setupNodeCount += setups.length;
      if (jobCommands(job).some((command) => /^(node|pnpm)( |$)/.test(command))) {
        assert.ok(setups.length > 0, `${id}: actions/setup-node がない`);
      }
      for (const step of setups) {
        const version = String(step.with?.['node-version'] ?? '');
        assert.equal(version.split('.')[0], major, `${id}: node-version が ${major} ではない`);
      }
    }
    assert.ok(setupNodeCount > 0, 'actions/setup-node がない');
  });

  test(`WF-11 ${file}: Windows で動くジョブは checkout より前に core.autocrlf false を設定する`, () => {
    const { doc } = load(file);
    const windowsJobs = jobsOf(doc).filter(([, job]) =>
      runnersOf(job).some((runner) => String(runner).startsWith('windows')),
    );
    assert.ok(windowsJobs.length > 0, 'Windows で動くジョブがない');
    for (const [id, job] of windowsJobs) {
      const steps = stepsOf(job);
      const crlf = steps.findIndex(runsCommand(CMD.autocrlf));
      const checkout = steps.findIndex(usesAction('actions/checkout'));
      assert.notEqual(crlf, -1, `${id}: core.autocrlf false がない`);
      assert.notEqual(checkout, -1, `${id}: checkout がない`);
      assert.ok(crlf < checkout, `${id}: core.autocrlf false は checkout より前に置く`);
      const condition = steps[crlf].if;
      if (condition !== undefined) {
        assert.match(String(condition), /windows/i, `${id}: Windows で実行されない条件`);
        assert.doesNotMatch(String(condition), /!=|!\s*\(/, `${id}: Windows で実行されない条件`);
      }
    }
  });
}

test('WF-10 package.json: packageManager が pnpm@X.Y.Z 形式である', () => {
  const pkg = JSON.parse(readText('package.json'));
  assert.match(pkg.packageManager ?? '', /^pnpm@\d+\.\d+\.\d+(\+sha\d+\.[0-9a-f]+)?$/);
});

// ---------- ci.yml 固有 ----------

test('CI-01 ci.yml: トリガーは main への push と pull_request だけである', () => {
  const { doc } = load('ci.yml');
  assert.deepEqual(Object.keys(doc.on ?? {}).sort(), ['pull_request', 'push']);
  assert.deepEqual(doc.on.push?.branches, ['main']);
  assert.ok(!('tags' in doc.on.push), 'push.tags がある');
  assert.ok(!('tags-ignore' in doc.on.push), 'push.tags-ignore がある');
});

test('CI-02 ci.yml: どのジョブも書き込み権限を持たず、github.token と gh を使わない', () => {
  const { text, doc } = load('ci.yml');
  for (const [id, job] of jobsOf(doc)) {
    if (job.permissions !== undefined) {
      assert.deepEqual(job.permissions, READ_ONLY, `${id}: permissions`);
    }
    for (const step of stepsOf(job)) {
      assert.doesNotMatch(scriptOf(step), GH_COMMAND, `${id}: gh を使っている`);
    }
  }
  assert.ok(!text.includes('github.token'), 'github.token がある');
});

test('CI-03 ci.yml: frontend ジョブが install → node --test → typecheck → test → build → verify:ui → verify:bundle の順で実行する', () => {
  const { doc } = load('ci.yml');
  assert.deepEqual(Object.keys(doc.jobs ?? {}).sort(), ['frontend', 'rust']);
  const job = jobOf(doc, 'frontend');
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assertTimeout(job, 'frontend', 20);
  assertOrder(stepsOf(job), [
    ['actions/checkout', usesAction('actions/checkout')],
    ['pnpm/action-setup', usesAction('pnpm/action-setup')],
    ['actions/setup-node', usesAction('actions/setup-node')],
    ...VERIFY_ORDER.map((key) => [key, runsCommand(CMD[key])]),
  ]);
});

test('CI-04 ci.yml: frontend ジョブは verify:ui より前に ripgrep を導入し rg --version で確認する', () => {
  const { doc } = load('ci.yml');
  commandOrder(jobOf(doc, 'frontend'), ['ripgrepInstall', 'rgVersion', 'verifyUi']);
});

test('CI-05 ci.yml: rust ジョブは ubuntu-24.04 と windows-2025 のマトリクスで fail-fast: false である', () => {
  const { doc } = load('ci.yml');
  const job = jobOf(doc, 'rust');
  assert.match(String(job['runs-on']), /^\$\{\{\s*matrix\.os\s*\}\}$/);
  assert.deepEqual(job.strategy?.matrix?.os, ['ubuntu-24.04', 'windows-2025']);
  assert.equal(job.strategy?.['fail-fast'], false);
  assertTimeout(job, 'rust', 30);
});

test('CI-06 ci.yml: rust ジョブは pnpm build の後に cargo test --lib --locked --manifest-path src-tauri/Cargo.toml を実行する', () => {
  const { doc } = load('ci.yml');
  const job = jobOf(doc, 'rust');
  stepOrder(job, ['install', 'build', 'cargoTest']);
  assertCargoTest(job);
});

test('CI-07 ci.yml: concurrency は github.ref 単位で cancel-in-progress: true である', () => {
  const { doc } = load('ci.yml');
  assert.match(String(doc.concurrency?.group ?? ''), /github\.ref\b/);
  assert.equal(doc.concurrency?.['cancel-in-progress'], true);
});

// ---------- release-windows.yml 固有 ----------

const release = () => load('release-windows.yml');

test("REL-01 release-windows.yml: on は push.tags ['v*'] と完全一致する", () => {
  const { doc } = release();
  assert.deepEqual(doc.on, { push: { tags: ['v*'] } });
});

test('REL-02 release-windows.yml: ジョブは validate / build / publish のみで needs が直列に繋がる', () => {
  const { doc } = release();
  assert.deepEqual(Object.keys(doc.jobs ?? {}).sort(), ['build', 'publish', 'validate']);
  const needs = (id) => [doc.jobs[id].needs ?? []].flat();
  assert.deepEqual(needs('validate'), []);
  assert.ok(needs('build').includes('validate'), 'build.needs に validate がない');
  assert.ok(needs('publish').includes('build'), 'publish.needs に build がない');
  for (const [id, job] of jobsOf(doc)) {
    assert.doesNotMatch(String(job.if ?? ''), /always\(|failure\(|cancelled\(/, `${id}: 直列を迂回する if`);
  }
});

test('REL-03 release-windows.yml: contents: write を持つのは publish ジョブだけである', () => {
  const { doc } = release();
  assert.deepEqual(doc.permissions, READ_ONLY);
  assert.deepEqual(jobOf(doc, 'publish').permissions, { contents: 'write' });
  for (const [id, job] of jobsOf(doc)) {
    if (id !== 'publish' && job.permissions !== undefined) {
      assert.deepEqual(job.permissions, READ_ONLY, `${id}: permissions`);
    }
  }
});

test('REL-04 release-windows.yml: validate は pnpm install より前に "$GITHUB_REF_NAME" でバージョン照合を実行する', () => {
  const { doc } = release();
  stepOrder(jobOf(doc, 'validate'), ['versionCheck', 'install']);
});

test('REL-05 release-windows.yml: validate は fetch-depth: 0 で checkout し、タグのコミットが origin/main の祖先であることを検証する', () => {
  const { doc } = release();
  const job = jobOf(doc, 'validate');
  const checkout = stepsOf(job).find(usesAction('actions/checkout'));
  assert.ok(checkout, 'checkout がない');
  assert.equal(checkout.with?.['fetch-depth'], 0);
  const ancestor = jobCommands(job).find((command) => command.startsWith('git merge-base '));
  assert.ok(ancestor, 'git merge-base がない');
  assert.match(
    ancestor,
    /^git merge-base --is-ancestor "\$(GITHUB_SHA|\{GITHUB_SHA\})" "?origin\/main"?$/,
  );
});

test('REL-06 release-windows.yml: validate は typecheck / test / build / verify:ui / verify:bundle と node --test をすべて実行する', () => {
  const { doc } = release();
  const job = jobOf(doc, 'validate');
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assertTimeout(job, 'validate', 20);
  stepOrder(job, VERIFY_ORDER);
  commandOrder(job, ['ripgrepInstall', 'rgVersion', 'verifyUi']);
});

test('REL-07 release-windows.yml: build は windows-2025 上で、照合 → install → build → verify:bundle → cargo test → tauri build の順に実行する', () => {
  const { doc } = release();
  const job = jobOf(doc, 'build');
  assert.equal(job['runs-on'], 'windows-2025');
  assertTimeout(job, 'build', 60);
  stepOrder(job, ['versionCheck', 'install', 'build', 'verifyBundle', 'cargoTest', 'tauriBuild']);
  assertCargoTest(job);
  assert.ok(!jobCommands(job).some((command) => CMD.verifyUi.test(command)), 'verify:ui は validate 専用');
});

test('REL-08 release-windows.yml: tauri build は --bundles nsis --ci --target x86_64-pc-windows-msvc --config .github/tauri-release.conf.json と -- --locked を指定し、--no-bundle を使わない', () => {
  const { doc } = release();
  const command = jobCommands(jobOf(doc, 'build')).find((entry) => CMD.tauriBuild.test(entry));
  assert.ok(command, 'pnpm exec tauri build がない');
  assert.match(command, / (--bundles|-b)[ =]nsis( -|$)/);
  assert.doesNotMatch(command, /--no-bundle/);
  assert.match(command, / --ci( |$)/);
  assert.match(command, / --target[ =]x86_64-pc-windows-msvc( |$)/);
  assert.match(command, / --config[ =]["']?\.github\/tauri-release\.conf\.json["']?( |$)/);
  assert.match(command, / -- --locked( |$)/);
});

test('REL-09 release-windows.yml: build は tauri build の後に lockfile の無変更を git diff --exit-code で検証する', () => {
  const { doc } = release();
  const commands = jobCommands(jobOf(doc, 'build'));
  assertOrder(commands, [
    ['tauri build', (command) => CMD.tauriBuild.test(command)],
    [
      'git diff --exit-code',
      (command) =>
        /^git diff --exit-code( |$)/.test(command) &&
        command.includes('pnpm-lock.yaml') &&
        command.includes('src-tauri/Cargo.lock'),
    ],
  ]);
});

test('REL-10 release-windows.yml: 成果物名は VR-Forge-${GITHUB_REF_NAME}-windows-x64.exe / -windows-x64-setup.exe / SHA256SUMS.txt である', () => {
  const { doc } = release();
  const script = scriptOf(packageStep(doc));
  for (const needle of ['VR-Forge-', '-windows-x64', '-setup.exe', 'SHA256SUMS.txt', 'sha256sum', 'GITHUB_REF_NAME']) {
    assert.ok(script.includes(needle), `run に ${needle} がない`);
  }
});

test('REL-11 release-windows.yml: upload-artifact は if-no-files-found: error と 7 日以下の retention-days を指定する', () => {
  const { doc } = release();
  const uploads = stepsOf(jobOf(doc, 'build')).filter(usesAction('actions/upload-artifact'));
  assert.equal(uploads.length, 1);
  const input = uploads[0].with ?? {};
  assert.equal(input.name, ARTIFACT_NAME);
  assert.equal(input.path, 'release-artifacts/');
  assert.equal(input['if-no-files-found'], 'error');
  const days = input['retention-days'];
  assert.ok(Number.isInteger(days) && days >= 1 && days <= 7, `retention-days: ${days}`);
});

test('REL-12 release-windows.yml: publish は checkout / pnpm / node / cargo を実行せず、download-artifact の入力は name と path だけである', () => {
  const { doc } = release();
  const job = jobOf(doc, 'publish');
  assert.equal(job['runs-on'], 'ubuntu-24.04');
  assertTimeout(job, 'publish', 10);
  const steps = stepsOf(job);
  assert.equal(steps.length, 3, 'publish の手順は 3 つ');
  const actions = steps.filter((step) => step.uses !== undefined);
  assert.deepEqual(actions.map(actionName), ['actions/download-artifact']);
  assert.deepEqual(Object.keys(actions[0].with ?? {}).sort(), ['name', 'path']);
  assert.equal(actions[0].with.name, ARTIFACT_NAME);
  for (const step of steps) {
    assert.doesNotMatch(scriptOf(step), /(^|[;&|(`]|\bthen\b|\bdo\b)\s*(pnpm|node|cargo)\b/m);
  }
});

test('REL-13 release-windows.yml: publish は sha256sum --check --strict の後に gh release create --verify-tag を実行する', () => {
  const { doc } = release();
  const commands = jobCommands(jobOf(doc, 'publish'));
  const isCreate = (command) => /^gh release create( |$)/.test(command);
  assertOrder(commands, [
    ['sha256sum --check --strict', (command) => /^sha256sum --check --strict SHA256SUMS\.txt( |$)/.test(command)],
    ['gh release create', isCreate],
  ]);
  const create = commands.find(isCreate);
  assert.match(create, / --verify-tag( |$)/);
  assert.match(create, /^gh release create "\$(GITHUB_REF_NAME|\{GITHUB_REF_NAME\})" /);
  assert.match(create, / --repo "\$(GITHUB_REPOSITORY|\{GITHUB_REPOSITORY\})"( |$)/);
  assert.match(create, / --title "VR Forge \$(GITHUB_REF_NAME|\{GITHUB_REF_NAME\})"( |$)/);
  assert.match(create, / --generate-notes( |$)/);
  assert.ok(create.includes('SHA256SUMS.txt'), 'SHA256SUMS.txt がアセットにない');
  assert.doesNotMatch(create, / (--draft|--prerelease|--target|-d|-p)(=| |$)/);
});

test('REL-14 release-windows.yml: github.token は publish ジョブの gh release create ステップの env にだけ現れる', () => {
  const { text, doc } = release();
  assert.equal(text.split('github.token').length - 1, 1, 'github.token は全文で 1 回だけ');
  const step = stepsOf(jobOf(doc, 'publish')).find(runsCommand(/^gh release create( |$)/));
  assert.ok(step, 'gh release create のステップがない');
  assert.match(String(step.env?.GH_TOKEN ?? ''), /^\$\{\{\s*github\.token\s*\}\}$/);
});

test('REL-15 release-windows.yml: actions/cache と setup-node の cache 入力を使わない', () => {
  const { doc } = release();
  for (const step of allSteps(doc)) {
    assert.doesNotMatch(String(step.uses ?? ''), /^actions\/cache(\/|@|$)/);
    if (usesAction('actions/setup-node')(step)) {
      assert.equal(step.with?.cache, undefined, 'setup-node の cache 入力がある');
    }
  }
});

test('REL-16 release-windows.yml: concurrency は cancel-in-progress: false である', () => {
  const { doc } = release();
  assert.equal(doc.concurrency?.['cancel-in-progress'], false);
  for (const [id, job] of jobsOf(doc)) {
    assert.notEqual(job.concurrency?.['cancel-in-progress'], true, `${id}: 打ち切りが有効`);
  }
});

test('REL-17 .github/tauri-release.conf.json: beforeBuildCommand: null・mainBinaryName: vr-forge・bundle { active: true, targets: nsis } だけを持つ', () => {
  const config = JSON.parse(readText('.github/tauri-release.conf.json'));
  assert.deepEqual(Object.keys(config).sort(), ['build', 'bundle', 'mainBinaryName']);
  assert.deepEqual(config.build, { beforeBuildCommand: null });
  assert.equal(config.mainBinaryName, 'vr-forge');
  assert.deepEqual(Object.keys(config.bundle ?? {}).sort(), ['active', 'targets']);
  assert.equal(config.bundle.active, true);
  assert.deepEqual([config.bundle.targets].flat(), ['nsis']);
});

// ---------- Phase 42: ステップ特定・安全検査・実行基盤 ----------

const REF = 'v1.2.3';
const PORTABLE = `VR-Forge-${REF}-windows-x64.exe`;
const SETUP = `VR-Forge-${REF}-windows-x64-setup.exe`;
const RELEASE_DIR = 'src-tauri/target/x86_64-pc-windows-msvc/release';
const NSIS_DIR = `${RELEASE_DIR}/bundle/nsis`;
const INSTALLER = `${NSIS_DIR}/VR Forge_1.2.3_x64-setup.exe`;
const ARTIFACTS = 'release-artifacts';
const PORTABLE_BYTES = Buffer.from('MZportable-fixture');
const SETUP_BYTES = Buffer.from('MZsetup-fixture');

const isCreateStep = runsCommand(/^gh release create( |$)/);

function onlyOne(items, label) {
  assert.equal(items.length, 1, `${label} はちょうど 1 個（実際: ${items.length}）`);
  return items[0];
}

function packageStep(doc) {
  const steps = runSteps(jobOf(doc, 'build')).filter((step) => scriptOf(step).includes(SUMS));
  return onlyOne(steps, 'パッケージ化ステップ');
}

function verifyStep(doc) {
  const steps = runSteps(jobOf(doc, 'publish')).filter((step) => !/\bgh\b/.test(scriptOf(step)));
  return onlyOne(steps, '検証ステップ');
}

function createStep(doc) {
  return onlyOne(runSteps(jobOf(doc, 'publish')).filter(isCreateStep), 'gh release create ステップ');
}

const commandWord = (names) =>
  new RegExp(`(?<![\\w.$/{-])(${names.join('|')})(?![\\w./=\\[-])`);

// C1 / C2 / C3 / C5（REL-22 と runStep の実行前ガード）
function assertScriptSafe(step) {
  const script = scriptOf(step);
  assert.doesNotMatch(
    script,
    commandWord([
      'curl', 'wget', 'gh', 'git', 'pnpm', 'npm', 'npx', 'node', 'cargo', 'rustc', 'powershell',
      'pwsh', 'cmd', 'sudo', 'eval', 'source', 'exec', 'trap', 'python', 'python3', 'perl',
    ]),
    'C1: ネットワーク・ツールチェーンのコマンド',
  );
  assert.doesNotMatch(script, commandWord(['rm', 'mv', 'ln', 'chmod', 'chown']), 'C2: 破壊的コマンド');
  assert.doesNotMatch(script, /(^|[\s=(<>:;|&])["']?\/(?!dev\/null(?![\w./-]))/m, 'C3: 絶対パス');
  assert.doesNotMatch(script, /(^|[\s"'=(/])\.\.($|[\s"'/);])/m, 'C3: ..');
  assert.doesNotMatch(script.replace(/=~(?=\s)/g, ''), /(^|[\s"'=:(])~/m, 'C3: ~');
  assert.doesNotMatch(script, /\$\{?[#!]?(HOME|TEMP|TMPDIR)(?![A-Za-z0-9_])/, 'C3: ホーム・一時ディレクトリ');
  for (const [name] of script.matchAll(/\b(GITHUB|RUNNER)_\w+/g)) {
    assert.equal(name, 'GITHUB_REF_NAME', `C5: ${name} を参照している`);
  }
}

// REL-51 と runStep の実行前ガード
function assertCreateSafe(step) {
  assert.doesNotMatch(scriptOf(step), /\$\(|`|<\(|>\(/, 'コマンド置換・プロセス置換がある');
  const commands = commandsOf(step);
  // `VAR=x cmd` 形式の別コマンド実行は代入とみなさない
  const assignment = /^[A-Za-z_]\w*=(\([^()]*\)|("[^"]*"|'[^']*'|[^\s"'()])*)$/;
  const create = /^gh release create( |$)/;
  for (const command of commands) {
    assert.ok(assignment.test(command) || create.test(command), `許可されていないコマンド: ${command}`);
  }
  assert.equal(commands.filter((command) => create.test(command)).length, 1, 'gh release create は 1 回');
}

function runStep(step, { root, env = {} }) {
  if (isCreateStep(step)) assertCreateSafe(step);
  else assertScriptSafe(step);
  const cwd = step['working-directory'] ? `${root}/${step['working-directory']}` : root;
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', String(step.run)], {
    cwd,
    timeout: 30_000,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, LC_ALL: 'C', GITHUB_REF_NAME: REF, ...env },
  });
  assert.equal(result.error, undefined, `bash を実行できない: ${result.error}`);
  assert.equal(typeof result.status, 'number', `bash が異常終了した: ${result.signal}`);
  return result;
}

function assertSucceeds(result, label) {
  assert.equal(result.status, 0, `${label}: 成功するはず\n${result.stdout}\n${result.stderr}`);
}

function assertFails(result, label) {
  assert.notEqual(result.status, 0, `${label}: 失敗するはず\n${result.stdout}\n${result.stderr}`);
}

function tempDir(t) {
  const dir = mkdtempSync(`${tmpdir()}/vr-forge-rel-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sumLine = (name, bytes) => `${sha256(bytes)}  ${name}\n`;

function packageFixture(t) {
  const root = tempDir(t);
  mkdirSync(`${root}/${NSIS_DIR}`, { recursive: true });
  writeFileSync(`${root}/${RELEASE_DIR}/vr-forge.exe`, PORTABLE_BYTES);
  writeFileSync(`${root}/${INSTALLER}`, SETUP_BYTES);
  return root;
}

function writeArtifacts(root, { ref = REF, portable = PORTABLE_BYTES, setup = SETUP_BYTES } = {}) {
  const dir = `${root}/${ARTIFACTS}`;
  const portableName = `VR-Forge-${ref}-windows-x64.exe`;
  const setupName = `VR-Forge-${ref}-windows-x64-setup.exe`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${portableName}`, portable);
  writeFileSync(`${dir}/${setupName}`, setup);
  writeFileSync(`${dir}/${SUMS}`, sumLine(portableName, portable) + sumLine(setupName, setup));
}

function verifyFixture(t, options) {
  const root = tempDir(t);
  writeArtifacts(root, options);
  return root;
}

// 基準 fixture の成功（対照）を確認したうえで、各ケースを 1 点だけ変異させて失敗を確認する
function assertMutationsFail(t, step, fixture, cases) {
  assertSucceeds(runStep(step, { root: fixture(t) }), '対照（基準 fixture）');
  for (const [label, mutate, env] of cases) {
    const root = fixture(t);
    mutate(root);
    assertFails(runStep(step, { root, env }), label);
  }
}

// ---------- Phase 42: 静的検査 ----------

test('REL-18 src-tauri/tauri.conf.json: bundle.active は false のままである', () => {
  const config = JSON.parse(readText('src-tauri/tauri.conf.json'));
  assert.equal(config.bundle?.active, false);
});

test('REL-19 release-windows.yml: tauri build の実行は build ジョブの 1 回だけで、cargo build / tauri bundle / makensis を直接実行しない', () => {
  const { doc } = release();
  const builds = jobsOf(doc).flatMap(([id, job]) =>
    jobCommands(job).filter((command) => CMD.tauriBuild.test(command)).map(() => id),
  );
  assert.deepEqual(builds, ['build']);
  for (const step of allSteps(doc)) {
    assert.doesNotMatch(scriptOf(step), /\bcargo\s+build\b|\btauri\s+bundle\b|\bmakensis\b/);
  }
});

test('REL-20 release-windows.yml: build は tauri build → lockfile 無変更確認 → パッケージ化 → upload-artifact の順で、upload-artifact が最終ステップである', () => {
  const { doc } = release();
  const steps = stepsOf(jobOf(doc, 'build'));
  const pack = packageStep(doc);
  assertOrder(steps, [
    ['tauri build', runsCommand(CMD.tauriBuild)],
    [
      'lockfile 無変更確認',
      (step) =>
        commandsOf(step).some(
          (command) =>
            /^git diff --exit-code( |$)/.test(command) &&
            command.includes('pnpm-lock.yaml') &&
            command.includes('src-tauri/Cargo.lock'),
        ),
    ],
    ['パッケージ化', (step) => step === pack],
    ['upload-artifact', usesAction('actions/upload-artifact')],
  ]);
  assert.equal(actionName(steps.at(-1)), 'actions/upload-artifact');
});

test('REL-21 release-windows.yml: どのジョブ・ステップにも if がなく、set +e・set +o pipefail・|| true・|| :・|| exit 0 で失敗を握りつぶさない', () => {
  const { doc } = release();
  for (const [id, job] of jobsOf(doc)) {
    assert.equal(job.if, undefined, `${id}: if がある`);
    for (const step of stepsOf(job)) {
      assert.equal(step.if, undefined, `${id}: ステップに if がある`);
      const script = scriptOf(step);
      for (const pattern of [
        /\bset\s+\+[A-Za-z]*e/,
        /\bset\s+\+o\s+pipefail\b/,
        /\|\|\s*true\b/,
        /\|\|\s*:(\s|;|\)|$)/m,
        /\|\|\s*exit\s+0\b/,
      ]) {
        assert.doesNotMatch(script, pattern, `${id}: 失敗の握りつぶし`);
      }
    }
  }
});

test('REL-22 release-windows.yml: パッケージ化と検証のスクリプトは相対パスと GITHUB_REF_NAME だけを使い、ネットワーク・ツールチェーン・破壊的コマンドを含まない', () => {
  const { doc } = release();
  assertScriptSafe(packageStep(doc));
  assertScriptSafe(verifyStep(doc));
});

test('REL-23 release-windows.yml: アーティファクトの upload / download は全体で各 1 回で、同じ名前 vr-forge-windows-x64 と同じディレクトリ release-artifacts を使う', () => {
  const { doc } = release();
  for (const action of ['actions/upload-artifact', 'actions/download-artifact']) {
    const step = onlyOne(allSteps(doc).filter(usesAction(action)), action);
    assert.equal(step.with?.name, ARTIFACT_NAME, `${action}: name`);
    assert.equal(String(step.with?.path ?? '').replace(/\/+$/, ''), ARTIFACTS, `${action}: path`);
  }
  assert.equal(verifyStep(doc)['working-directory'], ARTIFACTS);
  assert.equal(createStep(doc)['working-directory'], ARTIFACTS);
});

test('REL-24 release-windows.yml: publish は download-artifact → 検証 → gh release create の順で実行する', () => {
  const { doc } = release();
  const verify = verifyStep(doc);
  const create = createStep(doc);
  assertOrder(stepsOf(jobOf(doc, 'publish')), [
    ['download-artifact', usesAction('actions/download-artifact')],
    ['検証', (step) => step === verify],
    ['gh release create', (step) => step === create],
  ]);
});

test('REL-51 release-windows.yml: gh release create ステップは変数代入と 1 回の gh release create 以外を実行しない', () => {
  const { doc } = release();
  assertCreateSafe(createStep(doc));
});

// ---------- Phase 42: パッケージ化の振る舞い ----------

test('REL-30 release-windows.yml: パッケージ化は release-artifacts にポータブル exe・setup exe・SHA256SUMS.txt の 3 ファイルだけを生成し、内容が入力とバイト一致する', (t) => {
  const { doc } = release();
  const root = packageFixture(t);
  assertSucceeds(runStep(packageStep(doc), { root }), '基準 fixture');
  const dir = `${root}/${ARTIFACTS}`;
  assert.deepEqual(readdirSync(dir).sort(), [PORTABLE, SETUP, SUMS].sort());
  assert.deepEqual(readFileSync(`${dir}/${PORTABLE}`), PORTABLE_BYTES);
  assert.deepEqual(readFileSync(`${dir}/${SETUP}`), SETUP_BYTES);
});

test('REL-31 release-windows.yml: パッケージ化が生成する SHA256SUMS.txt はポータブル → setup の順の 2 行で、各行が <64桁小文字hex>␠␠<ファイル名>\\n である', (t) => {
  const { doc } = release();
  const root = packageFixture(t);
  assertSucceeds(runStep(packageStep(doc), { root }), '基準 fixture');
  assert.deepEqual(
    readFileSync(`${root}/${ARTIFACTS}/${SUMS}`),
    Buffer.from(sumLine(PORTABLE, PORTABLE_BYTES) + sumLine(SETUP, SETUP_BYTES)),
  );
});

test('REL-32 release-windows.yml: パッケージ化は NSIS インストーラーが 0 件のとき失敗し SHA256SUMS.txt を生成しない', (t) => {
  const { doc } = release();
  const step = packageStep(doc);
  assertSucceeds(runStep(step, { root: packageFixture(t) }), '対照（基準 fixture）');
  for (const [label, mutate] of [
    ['bundle/nsis が空', (root) => unlinkSync(`${root}/${INSTALLER}`)],
    ['bundle/nsis がない', (root) => rmSync(`${root}/${NSIS_DIR}`, { recursive: true })],
    [
      'installer.exe だけがある',
      (root) => {
        unlinkSync(`${root}/${INSTALLER}`);
        writeFileSync(`${root}/${NSIS_DIR}/installer.exe`, SETUP_BYTES);
      },
    ],
  ]) {
    const root = packageFixture(t);
    mutate(root);
    assertFails(runStep(step, { root }), label);
    assert.ok(!existsSync(`${root}/${ARTIFACTS}/${SUMS}`), `${label}: SHA256SUMS.txt が生成された`);
  }
});

test('REL-33 release-windows.yml: パッケージ化は *-setup.exe が複数一致するとき失敗し SHA256SUMS.txt を生成しない', (t) => {
  const { doc } = release();
  const step = packageStep(doc);
  assertSucceeds(runStep(step, { root: packageFixture(t) }), '対照（基準 fixture）');
  const root = packageFixture(t);
  writeFileSync(`${root}/${NSIS_DIR}/VR Forge_1.2.2_x64-setup.exe`, 'MZold-setup-fixture');
  assertFails(runStep(step, { root }), '2 件一致');
  assert.ok(!existsSync(`${root}/${ARTIFACTS}/${SUMS}`), 'SHA256SUMS.txt が生成された');
});

test('REL-34 release-windows.yml: パッケージ化は *-setup.exe に一致しない同居ファイルを無視し、空白を含むインストーラー名を扱える', (t) => {
  const { doc } = release();
  const root = packageFixture(t);
  writeFileSync(`${root}/${NSIS_DIR}/VR Forge_1.2.3_x64-setup.exe.sig`, 'signature');
  writeFileSync(`${root}/${NSIS_DIR}/notes.txt`, 'notes');
  assertSucceeds(runStep(packageStep(doc), { root }), '同居ファイルあり');
  assert.deepEqual(readFileSync(`${root}/${ARTIFACTS}/${SETUP}`), SETUP_BYTES);
});

test('REL-35 release-windows.yml: パッケージ化は検出したインストーラーがシンボリックリンクまたはディレクトリのとき失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(t, packageStep(doc), packageFixture, [
    [
      'シンボリックリンク',
      (root) => {
        writeFileSync(`${root}/elsewhere.bin`, SETUP_BYTES);
        unlinkSync(`${root}/${INSTALLER}`);
        symlinkSync(`${root}/elsewhere.bin`, `${root}/${INSTALLER}`);
      },
    ],
    [
      'ディレクトリ',
      (root) => {
        unlinkSync(`${root}/${INSTALLER}`);
        mkdirSync(`${root}/${INSTALLER}`);
      },
    ],
  ]);
});

test('REL-36 release-windows.yml: パッケージ化はポータブル exe が欠落・空・MZ 以外のとき失敗する', (t) => {
  const { doc } = release();
  const exe = (root) => `${root}/${RELEASE_DIR}/vr-forge.exe`;
  assertMutationsFail(t, packageStep(doc), packageFixture, [
    ['欠落', (root) => unlinkSync(exe(root))],
    ['0 バイト', (root) => writeFileSync(exe(root), '')],
    ['先頭 PK', (root) => writeFileSync(exe(root), 'PKportable-fixture')],
  ]);
});

test('REL-37 release-windows.yml: パッケージ化はインストーラーが空・MZ 以外のとき失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(t, packageStep(doc), packageFixture, [
    ['0 バイト', (root) => writeFileSync(`${root}/${INSTALLER}`, '')],
    ['先頭 PK', (root) => writeFileSync(`${root}/${INSTALLER}`, 'PKsetup-fixture')],
  ]);
});

test('REL-38 release-windows.yml: パッケージ化は GITHUB_REF_NAME が vX.Y.Z 形式でないとき失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(
    t,
    packageStep(doc),
    packageFixture,
    ['v1.2.3-rc.1', '1.2.3', 'v1.2', 'main'].map((ref) => [ref, () => {}, { GITHUB_REF_NAME: ref }]),
  );
});

// ---------- Phase 42: 検証の振る舞い ----------

test('REL-40 release-windows.yml: 検証は正しい 3 ファイルで成功し、パッケージ化の出力をそのまま受理する', (t) => {
  const { doc } = release();
  const verify = verifyStep(doc);
  assertSucceeds(runStep(verify, { root: verifyFixture(t) }), '基準 fixture');
  const root = packageFixture(t);
  assertSucceeds(runStep(packageStep(doc), { root }), 'パッケージ化');
  assertSucceeds(runStep(verify, { root }), 'パッケージ化の出力の検証');
});

test('REL-41 release-windows.yml: 検証は 3 ファイルのいずれかが欠落すると失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(
    t,
    verifyStep(doc),
    verifyFixture,
    [PORTABLE, SETUP, SUMS].map((name) => [name, (root) => unlinkSync(`${root}/${ARTIFACTS}/${name}`)]),
  );
});

test('REL-42 release-windows.yml: 検証は余分なファイル・ドットファイル・サブディレクトリがあると失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(t, verifyStep(doc), verifyFixture, [
    ['extra.exe', (root) => writeFileSync(`${root}/${ARTIFACTS}/extra.exe`, 'MZextra')],
    ['.hidden', (root) => writeFileSync(`${root}/${ARTIFACTS}/.hidden`, 'hidden')],
    ['sub/', (root) => mkdirSync(`${root}/${ARTIFACTS}/sub`)],
  ]);
});

test('REL-43 release-windows.yml: 検証は 3 ファイルのいずれかがシンボリックリンクだと失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(
    t,
    verifyStep(doc),
    verifyFixture,
    [PORTABLE, SETUP, SUMS].map((name) => [
      name,
      (root) => {
        const path = `${root}/${ARTIFACTS}/${name}`;
        const outside = `${root}/outside-${name}`;
        writeFileSync(outside, readFileSync(path));
        unlinkSync(path);
        symlinkSync(outside, path);
      },
    ]),
  );
});

test('REL-44 release-windows.yml: 検証はポータブル exe または setup exe の内容が SHA256SUMS.txt と一致しないと失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(
    t,
    verifyStep(doc),
    verifyFixture,
    [PORTABLE, SETUP].map((name) => [name, (root) => appendFileSync(`${root}/${ARTIFACTS}/${name}`, 'x')]),
  );
});

test('REL-45 release-windows.yml: 検証は SHA256SUMS.txt が setup exe の行を欠く旧 1 行形式だと失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(t, verifyStep(doc), verifyFixture, [
    ['旧 1 行形式', (root) => writeFileSync(`${root}/${ARTIFACTS}/${SUMS}`, sumLine(PORTABLE, PORTABLE_BYTES))],
  ]);
});

test('REL-46 release-windows.yml: 検証は SHA256SUMS.txt の行順・行数・書式が規定と異なると失敗する', (t) => {
  const { doc } = release();
  const p = sumLine(PORTABLE, PORTABLE_BYTES);
  const s = sumLine(SETUP, SETUP_BYTES);
  const good = p + s;
  const upper = good.replace(/^[0-9a-f]{64}/gm, (hex) => hex.toUpperCase());
  assertMutationsFail(
    t,
    verifyStep(doc),
    verifyFixture,
    [
      ['行順が逆', s + p],
      ['PORTABLE 行の重複で 3 行', p + p + s],
      ['CRLF', good.replace(/\n/g, '\r\n')],
      ['区切りが " *"', good.replace(/ {2}/g, ' *')],
      ['hex が大文字', upper],
      ['末尾改行なし', good.slice(0, -1)],
      ['末尾に空行', `${good}\n`],
      ['ファイル名に ./ 接頭辞', good.replace(/ {2}/g, '  ./')],
    ].map(([label, content]) => [label, (root) => writeFileSync(`${root}/${ARTIFACTS}/${SUMS}`, content)]),
  );
});

test('REL-47 release-windows.yml: 検証はチェックサムが整合していても exe が MZ で始まらないと失敗する', (t) => {
  const { doc } = release();
  assertMutationsFail(t, verifyStep(doc), verifyFixture, [
    ['ポータブル exe', (root) => writeArtifacts(root, { portable: Buffer.from('PKportable-fixture') })],
    ['setup exe', (root) => writeArtifacts(root, { setup: Buffer.from('PKsetup-fixture') })],
  ]);
});

test('REL-48 release-windows.yml: 検証は GITHUB_REF_NAME と異なるバージョン名のファイル一式を受理しない', (t) => {
  const { doc } = release();
  const step = verifyStep(doc);
  assertSucceeds(runStep(step, { root: verifyFixture(t) }), '対照（基準 fixture）');
  const root = verifyFixture(t, { ref: 'v9.9.9' });
  assertFails(runStep(step, { root }), 'v9.9.9 の名前');
});

// ---------- Phase 42: gh release create の振る舞い ----------

test('REL-50 release-windows.yml: gh release create はポータブル exe・setup exe・SHA256SUMS.txt の 3 アセットだけを渡して 1 回だけ実行される', (t) => {
  const { doc } = release();
  const step = createStep(doc);
  assertCreateSafe(step);
  const shimDir = tempDir(t);
  writeFileSync(
    `${shimDir}/gh`,
    '#!/usr/bin/env bash\ndir="${0%/*}"\nprintf \'x\' >> "$dir/calls"\nprintf \'%s\\0\' "$@" >> "$dir/argv"\n',
  );
  chmodSync(`${shimDir}/gh`, 0o755);

  const result = runStep(step, {
    root: verifyFixture(t),
    env: {
      PATH: `${shimDir}:${process.env.PATH}`,
      GH_TOKEN: 'dummy',
      GITHUB_REPOSITORY: 'octo/vr-forge',
    },
  });
  assertSucceeds(result, 'CREATE');
  assert.equal(readFileSync(`${shimDir}/calls`, 'utf8'), 'x', 'gh の呼び出しは 1 回');

  const argv = readFileSync(`${shimDir}/argv`, 'utf8').split('\0').slice(0, -1);
  assert.deepEqual(argv.slice(0, 3), ['release', 'create', REF]);
  const flags = new Map();
  const assets = [];
  const rest = argv.slice(3);
  for (let i = 0; i < rest.length; i += 1) {
    if (!rest[i].startsWith('-')) {
      assets.push(rest[i]);
    } else if (['--repo', '--title'].includes(rest[i])) {
      flags.set(rest[i], rest[i + 1]);
      i += 1;
    } else {
      const [flag, ...value] = rest[i].split('=');
      flags.set(flag, value.length > 0 ? value.join('=') : true);
    }
  }
  assert.equal(flags.get('--verify-tag'), true);
  assert.equal(flags.get('--generate-notes'), true);
  assert.equal(flags.get('--repo'), 'octo/vr-forge');
  assert.equal(flags.get('--title'), 'VR Forge v1.2.3');
  assert.deepEqual(assets.sort(), [PORTABLE, SETUP, SUMS].sort());
});
