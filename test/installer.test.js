'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const platform = require('../installer/platform');

test('platform detection covers supported Linux families, macOS, architectures and service fallbacks', () => {
  const commandAvailable = (name) => ['systemctl', 'pacman'].includes(name);
  const arch = platform.detectPlatform({ platform: 'linux', arch: 'x64', osRelease: 'ID=endeavouros\nID_LIKE=arch', commandAvailable, files: (file) => file === '/run/systemd/system' });
  assert.equal(arch.distro, 'endeavouros');
  assert.equal(arch.packageManager, 'pacman');
  assert.equal(arch.serviceManager, 'systemd');
  assert.equal(arch.architecture, 'x86_64');
  const debian = platform.detectPlatform({ platform: 'linux', arch: 'arm64', osRelease: 'ID=ubuntu\nID_LIKE=debian', commandAvailable: (name) => name === 'apt-get', files: () => false });
  assert.equal(debian.packageManager, 'apt-get');
  assert.equal(debian.architecture, 'aarch64');
  const mac = platform.detectPlatform({ platform: 'darwin', arch: 'arm64', commandAvailable: (name) => ['launchctl', 'brew'].includes(name) });
  assert.equal(mac.serviceManager, 'launchd');
  assert.equal(mac.packageManager, 'brew');
  const fallback = platform.detectPlatform({ platform: 'linux', osRelease: 'ID=alpine', commandAvailable: () => false, files: () => false });
  assert.equal(fallback.serviceManager, 'foreground');
  for (const [id, manager] of [['fedora', 'dnf'], ['gentoo', 'emerge'], ['alpine', 'apk'], ['opensuse-tumbleweed', 'zypper']]) {
    const detected = platform.detectPlatform({ platform: 'linux', osRelease: `ID=${id}`, commandAvailable: () => true, files: () => false });
    assert.equal(detected.packageManager, manager, `${id} package manager`);
  }
});

test('dependency helpers reject old Node and never select a package install command without a known manager', () => {
  assert.equal(platform.nodeVersionSupported('v22.0.0'), true);
  assert.equal(platform.nodeVersionSupported('v21.9.9'), false);
  assert.equal(platform.packageInstallCommand('unknown'), null);
  assert.match(platform.packageInstallCommand('pacman').join(' '), /nodejs npm git/);
  assert.match(platform.shellQuote("a'b"), /a/);
});

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'domain installer path with spaces '));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const source = path.join(base, 'source clone');
  fs.mkdirSync(path.join(source, 'installer'), { recursive: true });
  fs.mkdirSync(path.join(source, 'src'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'installer', 'cli.js'), path.join(source, 'installer', 'cli.js'));
  fs.copyFileSync(path.join(__dirname, '..', 'installer', 'platform.js'), path.join(source, 'installer', 'platform.js'));
  fs.writeFileSync(path.join(source, 'package.json'), JSON.stringify({ name: 'domain-fixture', version: '1.0.0', scripts: { test: 'node --test', check: 'node --check src/index.js' }, engines: { node: '>=22' } }));
  fs.writeFileSync(path.join(source, 'package-lock.json'), '{"name":"domain-fixture","version":"1.0.0","lockfileVersion":3,"packages":{"":{"name":"domain-fixture","version":"1.0.0","engines":{"node":">=22"}}}}\n');
  fs.writeFileSync(path.join(source, 'src/index.js'), "console.log('fixture');\n");
  fs.writeFileSync(path.join(source, 'keep.txt'), 'first revision\n');
  const mockBin = path.join(base, 'mock commands'); fs.mkdirSync(mockBin);
  const npmMock = path.join(mockBin, 'npm');
  fs.writeFileSync(npmMock, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$MOCK_NPM_LOG"\nif [ "${MOCK_NPM_SLEEP:-}" = 1 ]; then sleep 3; fi\nif [ "${MOCK_NPM_FAIL:-}" = "$(printf %s "$*")" ]; then exit 9; fi\nexit 0\n', { mode: 0o700 });
  const systemctlMock = path.join(mockBin, 'systemctl');
  fs.writeFileSync(systemctlMock, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$MOCK_SERVICE_LOG"\ncase "$*" in *"enable --now domain.service"*) printf "%s\\n" "$PPID" > "$DOMAIN_STATE_DIR/health" ;; esac\nexit 0\n', { mode: 0o700 });
  const launchctlMock = path.join(mockBin, 'launchctl');
  fs.writeFileSync(launchctlMock, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$MOCK_SERVICE_LOG"\ncase "$*" in *"com.domain.discord-bot.plist"*) printf "%s\\n" "$PPID" > "$DOMAIN_STATE_DIR/health" ;; esac\nexit 0\n', { mode: 0o700 });
  const bare = path.join(base, 'upstream.git');
  const git = (args, cwd = source) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git(['init', '-b', 'main']); git(['config', 'user.email', 'installer-test@example.invalid']); git(['config', 'user.name', 'Installer Test']);
  git(['add', '.']); git(['commit', '-m', 'initial']);
  spawnSync('git', ['init', '--bare', bare], { encoding: 'utf8' });
  git(['remote', 'add', 'origin', bare]); git(['push', '-u', 'origin', 'main']);
  const env = {
    ...process.env,
    PATH: `${mockBin}${path.delimiter}${process.env.PATH}`,
    HOME: path.join(base, 'home with spaces'),
    XDG_CONFIG_HOME: path.join(base, 'xdg config with spaces'),
    DOMAIN_SOURCE_DIR: source,
    DOMAIN_CONFIG_DIR: path.join(base, 'config with spaces'),
    DOMAIN_DATA_DIR: path.join(base, 'persistent data'),
    DOMAIN_STATE_DIR: path.join(base, 'state dir'),
    DOMAIN_BIN_DIR: path.join(base, 'bin dir'),
    DOMAIN_NONINTERACTIVE: '1',
    DOMAIN_MODE: 'foreground',
    DOMAIN_SERVICE_MANAGER: 'mock',
    DOMAIN_TESTING: '1',
    DISCORD_TOKEN: 'test-token-that-must-not-be-printed',
    CLIENT_ID: '123456789012345678',
    MOCK_NPM_LOG: path.join(base, 'npm calls.log'),
    MOCK_SERVICE_LOG: path.join(base, 'service calls.log'),
  };
  fs.mkdirSync(env.HOME, { recursive: true });
  const cli = path.join(source, 'installer', 'cli.js');
  const call = (args, extra = {}) => spawnSync(process.execPath, [cli, ...args], { cwd: source, env: { ...env, ...extra }, encoding: 'utf8' });
  return { base, source, env, cli, call, git, bare };
}

test('systemd and launchd service files are staged safely in per-user locations with spaces', (t) => {
  const f = fixture(t);
  let result = f.call(['install'], { DOMAIN_SERVICE_MANAGER: 'systemd', DOMAIN_MODE: 'auto', DOMAIN_UPDATE_INTERVAL_MINUTES: '17' });
  assert.equal(result.status, 0, result.stderr);
  const userUnits = path.join(f.env.XDG_CONFIG_HOME, 'systemd', 'user');
  const service = fs.readFileSync(path.join(userUnits, 'domain.service'), 'utf8');
  const timer = fs.readFileSync(path.join(userUnits, 'domain-update.timer'), 'utf8');
  assert.match(service, /# Domain installer managed/);
  assert.match(service, /WorkingDirectory=".*current"/);
  assert.match(timer, /OnUnitActiveSec=17m/);
  assert.match(fs.readFileSync(path.join(userUnits, 'domain-update.service'), 'utf8'), /DOMAIN_SOURCE_DIR/);
  assert.match(fs.readFileSync(path.join(f.env.DOMAIN_BIN_DIR, 'domainctl'), 'utf8'), /XDG_CONFIG_HOME/);
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /test-token-that-must-not-be-printed/);

  const mac = fixture(t);
  result = mac.call(['install'], { DOMAIN_SERVICE_MANAGER: 'launchd', DOMAIN_MODE: 'auto' });
  assert.equal(result.status, 0, result.stderr);
  const agents = path.join(mac.env.HOME, 'Library', 'LaunchAgents');
  assert.match(fs.readFileSync(path.join(agents, 'com.domain.discord-bot.plist'), 'utf8'), /DOMAIN_ENV_FILE/);
  assert.match(fs.readFileSync(path.join(agents, 'com.domain.discord-update.plist'), 'utf8'), /StartInterval/);
});

test('OpenRC service definitions use an unprivileged foreground supervisor and do not elevate non-interactively', (t) => {
  const f = fixture(t);
  const result = f.call(['install'], { DOMAIN_SERVICE_MANAGER: 'openrc', DOMAIN_MODE: 'service' });
  assert.equal(result.status, 0, result.stderr);
  const init = fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'openrc', 'domain.init'), 'utf8');
  assert.match(init, /supervisor=supervise-daemon/);
  assert.match(init, /command_user=/);
  assert.doesNotMatch(init, /command_background=true/);
  if (fs.existsSync(f.env.MOCK_SERVICE_LOG)) assert.doesNotMatch(fs.readFileSync(f.env.MOCK_SERVICE_LOG, 'utf8'), /sudo|rc-service|rc-update/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'install.json'), 'utf8')).serviceManager, 'foreground');
});

test('fresh install, same-commit rerun, credentials, paths with spaces and uninstall preserve persistent data', (t) => {
  const f = fixture(t);
  let result = f.call(['install']);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.lstatSync(path.join(f.env.DOMAIN_DATA_DIR, 'current')).isSymbolicLink());
  assert.equal((fs.statSync(path.join(f.env.DOMAIN_CONFIG_DIR, 'domain.env')).mode & 0o077), 0);
  const installedConfig = fs.readFileSync(path.join(f.env.DOMAIN_CONFIG_DIR, 'domain.env'), 'utf8');
  assert.match(installedConfig, new RegExp(f.env.DISCORD_TOKEN));
  assert.match(installedConfig, new RegExp(f.env.CLIENT_ID));
  assert.equal(`${result.stdout}${result.stderr}`.includes(f.env.DISCORD_TOKEN), false);
  const npmLog = fs.readFileSync(f.env.MOCK_NPM_LOG, 'utf8');
  assert.match(npmLog, /ci/); assert.match(npmLog, /test/); assert.match(npmLog, /run check/);
  const before = npmLog;
  result = f.call(['install']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(f.env.MOCK_NPM_LOG, 'utf8'), before, 'idempotent rerun should reuse the validated release');
  const meta = JSON.parse(fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'install.json'), 'utf8'));
  fs.mkdirSync(path.dirname(meta.dbPath), { recursive: true }); fs.writeFileSync(meta.dbPath, 'keep database');
  result = f.call(['uninstall']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(meta.dbPath, 'utf8'), 'keep database');
  assert.ok(fs.existsSync(meta.configFile));
  assert.equal(fs.existsSync(path.join(f.env.DOMAIN_DATA_DIR, 'releases')), false);
});

test('existing repository credentials and SQLite data are reused without rewriting either', (t) => {
  const f = fixture(t);
  const token = 'preexisting-token-value';
  const envFile = path.join(f.source, '.env');
  fs.writeFileSync(envFile, `DISCORD_TOKEN=${token}\nCLIENT_ID=123456789012345678\nBRAIN_DB_PATH=./data/brain.db\n# preserve this comment\n`);
  fs.mkdirSync(path.join(f.source, 'data'), { recursive: true });
  const dbFile = path.join(f.source, 'data', 'brain.db'); fs.writeFileSync(dbFile, 'preexisting sqlite bytes');
  f.git(['add', '.']); f.git(['commit', '-m', 'legacy config and database']); f.git(['push', 'origin', 'main']);
  const originalConfig = fs.readFileSync(envFile, 'utf8');
  const result = f.call(['install']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(envFile, 'utf8'), originalConfig);
  assert.equal(fs.readFileSync(dbFile, 'utf8'), 'preexisting sqlite bytes');
  const meta = JSON.parse(fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'install.json'), 'utf8'));
  assert.equal(meta.configFile, envFile);
  assert.equal(meta.dbPath, dbFile);
  assert.equal(meta.configManaged, false);
  assert.equal(meta.dbManaged, false);
});

test('removing persistent data requires the exact non-interactive confirmation and deletes only managed files', (t) => {
  const f = fixture(t);
  let result = f.call(['install']); assert.equal(result.status, 0, result.stderr);
  const metaFile = path.join(f.env.DOMAIN_STATE_DIR, 'install.json');
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  fs.mkdirSync(path.dirname(meta.dbPath), { recursive: true }); fs.writeFileSync(meta.dbPath, 'owned db');
  result = f.call(['uninstall', '--remove-data']);
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(meta.dbPath), true);
  result = f.call(['uninstall', '--remove-data'], { DOMAIN_CONFIRM_DELETE: `DELETE ${path.basename(f.env.DOMAIN_DATA_DIR)}` });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(meta.dbPath), false);
  assert.equal(fs.existsSync(meta.configFile), false);
  assert.equal(fs.existsSync(path.join(f.env.DOMAIN_DATA_DIR, 'releases')), false);
});

test('invalid credentials and failed dependency installation leave no active release', (t) => {
  const invalid = fixture(t);
  let result = invalid.call(['install'], { DISCORD_TOKEN: 'token with spaces' });
  assert.notEqual(result.status, 0);
  assert.equal(`${result.stdout}${result.stderr}`.includes('token with spaces'), false);
  assert.equal(fs.existsSync(path.join(invalid.env.DOMAIN_DATA_DIR, 'current')), false);

  const failed = fixture(t);
  result = failed.call(['install'], { MOCK_NPM_FAIL: 'ci --no-audit --no-fund' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(path.join(failed.env.DOMAIN_DATA_DIR, 'current')), false);
  assert.equal(fs.existsSync(path.join(failed.env.DOMAIN_CONFIG_DIR, 'domain.env')), true);
});

test('interrupted installation removes its staging directory and does not activate it', async (t) => {
  const f = fixture(t);
  const child = require('node:child_process').spawn(process.execPath, [f.cli, 'install'], {
    cwd: f.source,
    env: { ...f.env, MOCK_NPM_SLEEP: '1' },
    stdio: 'ignore',
  });
  const finished = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  await new Promise((resolve) => setTimeout(resolve, 300));
  child.kill('SIGTERM');
  const result = await finished;
  assert.equal(result.code, 143);
  assert.equal(fs.existsSync(path.join(f.env.DOMAIN_DATA_DIR, 'current')), false);
  assert.deepEqual(fs.readdirSync(path.join(f.env.DOMAIN_DATA_DIR, 'releases')), []);
});

test('failed update validation and failed service startup preserve the active release and database', (t) => {
  const f = fixture(t);
  let result = f.call(['install']); assert.equal(result.status, 0, result.stderr);
  const current = fs.realpathSync(path.join(f.env.DOMAIN_DATA_DIR, 'current'));
  const meta = JSON.parse(fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'install.json'), 'utf8'));
  fs.mkdirSync(path.dirname(meta.dbPath), { recursive: true }); fs.writeFileSync(meta.dbPath, 'database stays');
  fs.writeFileSync(path.join(f.source, 'keep.txt'), 'second revision\n');
  f.git(['add', '.']); f.git(['commit', '-m', 'second']); f.git(['push', 'origin', 'main']);
  result = f.call(['update'], { MOCK_NPM_FAIL: 'test' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.realpathSync(path.join(f.env.DOMAIN_DATA_DIR, 'current')), current);
  assert.equal(fs.readFileSync(meta.dbPath, 'utf8'), 'database stays');

  result = f.call(['update'], { DOMAIN_MOCK_START_FAILURE: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.realpathSync(path.join(f.env.DOMAIN_DATA_DIR, 'current')), current);
  assert.equal(fs.readFileSync(meta.dbPath, 'utf8'), 'database stays');
});

test('dependency repair stages a replacement and changes releases only after validation', (t) => {
  const f = fixture(t);
  let result = f.call(['install']); assert.equal(result.status, 0, result.stderr);
  const currentLink = path.join(f.env.DOMAIN_DATA_DIR, 'current');
  const original = fs.realpathSync(currentLink);
  const meta = JSON.parse(fs.readFileSync(path.join(f.env.DOMAIN_STATE_DIR, 'install.json'), 'utf8'));
  fs.mkdirSync(path.dirname(meta.dbPath), { recursive: true }); fs.writeFileSync(meta.dbPath, 'database remains');
  result = f.call(['repair'], { MOCK_NPM_FAIL: 'test' });
  assert.notEqual(result.status, 0);
  assert.equal(fs.realpathSync(currentLink), original);
  assert.equal(fs.readFileSync(meta.dbPath, 'utf8'), 'database remains');
  result = f.call(['repair']);
  assert.equal(result.status, 0, result.stderr);
  const repaired = fs.realpathSync(currentLink);
  assert.notEqual(repaired, original);
  assert.match(path.basename(repaired), /-repair-/);
  assert.equal(fs.readFileSync(path.join(repaired, '.validated'), 'utf8').trim(), meta.commit);
  assert.equal(fs.readFileSync(meta.dbPath, 'utf8'), 'database remains');
});
