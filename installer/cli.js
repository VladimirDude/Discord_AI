#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const platform = require('./platform');

const VERSION = require('../package.json').version;
const HOME = os.homedir();
const PATHS = platform.defaultPaths(HOME);
const CONFIG_DIR = process.env.DOMAIN_CONFIG_DIR || PATHS.configDir;
const DATA_DIR = process.env.DOMAIN_DATA_DIR || PATHS.dataDir;
const STATE_DIR = process.env.DOMAIN_STATE_DIR || PATHS.stateDir;
const BIN_DIR = process.env.DOMAIN_BIN_DIR || PATHS.binDir;
const RELEASES = path.join(DATA_DIR, 'releases');
const CURRENT = path.join(DATA_DIR, 'current');
const META = path.join(STATE_DIR, 'install.json');
let priorMeta = null;
try { priorMeta = JSON.parse(fs.readFileSync(META, 'utf8')); } catch {}
const ENV_FILE = process.env.DOMAIN_ENV_FILE || priorMeta?.configFile || path.join(CONFIG_DIR, 'domain.env');
const SOURCE = path.resolve(process.env.DOMAIN_SOURCE_DIR || path.join(__dirname, '..'));
const NONINTERACTIVE = process.env.DOMAIN_NONINTERACTIVE === '1' || !process.stdin.isTTY;
const colors = Boolean(process.stdout.isTTY && !process.env.NO_COLOR);
const interruptCleanups = new Set();
const activeChildren = new Set();
function cleanupOnInterrupt(fn) { interruptCleanups.add(fn); return () => interruptCleanups.delete(fn); }
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, async () => {
  const children = [...activeChildren];
  for (const child of children) {
    try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal); else child.kill(signal); } catch {}
  }
  await Promise.all(children.map((child) => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(resolve, 1500);
    child.once('close', () => { clearTimeout(timer); resolve(); });
  })));
  for (const cleanup of [...interruptCleanups].reverse()) { try { cleanup(); } catch {} }
  process.exit(signal === 'SIGINT' ? 130 : 143);
});
const c = (code, value) => colors ? `\u001b[${code}m${value}\u001b[0m` : value;
const ok = (m) => console.log(`${c('32', '✓')} ${m}`);
const warn = (m) => console.error(`${c('33', '!')} ${m}`);
const fail = (m, code = 1) => { console.error(`${c('31', 'Error:')} ${m}`); process.exitCode = code; };
function boundedInteger(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isInteger(number) ? Math.max(minimum, Math.min(maximum, number)) : fallback;
}
function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', stdio: options.capture ? 'pipe' : 'inherit', cwd: options.cwd, env: options.env || process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0] || ''} failed with exit code ${result.status}`);
  return result.stdout || '';
}
function runAsync(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env || process.env, stdio: 'inherit', detached: process.platform !== 'win32' });
    activeChildren.add(child);
    child.once('error', (error) => { activeChildren.delete(child); reject(error); });
    child.once('close', (code) => {
      activeChildren.delete(child);
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args[0] || ''} failed with exit code ${code}`));
    });
  });
}
function mkdirPrivate(dir) {
  const existed = fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existed) try { fs.chmodSync(dir, 0o700); } catch {}
}
function confirm(question, fallback = false) {
  if (NONINTERACTIVE) return fallback;
  return new Promise((resolve) => {
    process.stdout.write(`${question} [${fallback ? 'Y/n' : 'y/N'}] `);
    process.stdin.resume();
    process.stdin.once('data', (data) => { process.stdin.pause(); const value = String(data).trim().toLowerCase(); resolve(value ? ['y', 'yes'].includes(value) : fallback); });
  });
}
function prompt(question, { secret = false, fallback = '' } = {}) {
  if (NONINTERACTIVE) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    process.stdout.write(question);
    const tty = process.stdin.isTTY;
    if (secret && tty) process.stdin.setRawMode(true);
    let value = '';
    const finish = () => {
      if (secret && tty) process.stdin.setRawMode(false);
      process.stdin.pause(); process.stdout.write('\n'); resolve(value || fallback);
    };
    process.stdin.resume();
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') { process.stdin.removeListener('data', onData); finish(); return; }
        if (ch === '\u0003') {
          process.stdin.removeListener('data', onData);
          if (secret && tty) process.stdin.setRawMode(false);
          process.stdin.pause(); process.stdout.write('\n'); process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1); else value += ch;
      }
    };
    process.stdin.on('data', onData);
  });
}
function parseEnv(content) {
  const values = {};
  for (const line of String(content).split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}
function atomicWrite(file, contents, mode = 0o600) {
  mkdirPrivate(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, contents, { mode, flag: 'wx' }); fs.chmodSync(tmp, mode); fs.renameSync(tmp, file);
}
function copySource(destination) {
  fs.cpSync(SOURCE, destination, { recursive: true, dereference: false, filter: (source) => {
    const rel = path.relative(SOURCE, source).split(path.sep);
    return !['.git', 'node_modules', 'data'].some((part) => rel.includes(part)) && !['.env', '.npmrc'].includes(path.basename(source));
  } });
}
function sanitizeRelease(directory) {
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const item = path.join(current, entry.name);
      if (['.env', '.npmrc'].includes(entry.name)) fs.rmSync(item, { recursive: true, force: true });
      else if (entry.isDirectory()) walk(item);
    }
  };
  walk(directory);
  fs.rmSync(path.join(directory, 'data'), { recursive: true, force: true });
}
function currentCommit() {
  try { return run('git', ['-C', SOURCE, 'rev-parse', 'HEAD'], { capture: true }).trim(); } catch { return `local-${Date.now()}`; }
}
function symlinkActivate(release) {
  const temp = `${CURRENT}.new-${process.pid}`;
  try { fs.unlinkSync(temp); } catch {}
  fs.symlinkSync(release, temp, 'dir');
  if (process.platform === 'win32' && fs.existsSync(CURRENT)) fs.rmSync(CURRENT, { recursive: true, force: true });
  fs.renameSync(temp, CURRENT);
}
function waitForHealth(timeoutMs = 45000) {
  const marker = path.join(STATE_DIR, 'health');
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const pid = Number(fs.readFileSync(marker, 'utf8').trim());
      if (Number.isInteger(pid) && pid > 0) { process.kill(pid, 0); return true; }
    } catch {}
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return false;
}
function metadata() { try { return JSON.parse(fs.readFileSync(META, 'utf8')); } catch { return null; } }
function setMetadata(data) { atomicWrite(META, `${JSON.stringify(data, null, 2)}\n`); }
async function validateCommands(directory) {
  const npmConfigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domain-npm-config-'));
  const userNpmConfig = path.join(npmConfigDir, 'user.npmrc');
  const globalNpmConfig = path.join(npmConfigDir, 'global.npmrc');
  fs.writeFileSync(userNpmConfig, '', { mode: 0o600 });
  fs.writeFileSync(globalNpmConfig, '', { mode: 0o600 });
  const clearNpmConfig = cleanupOnInterrupt(() => fs.rmSync(npmConfigDir, { recursive: true, force: true }));
  const cleanEnv = {
    PATH: process.env.PATH || '/usr/bin:/bin',
    HOME: process.env.HOME || os.homedir(),
    TMPDIR: process.env.TMPDIR || os.tmpdir(),
    CI: '1',
    NO_COLOR: '1',
    NPM_CONFIG_USERCONFIG: userNpmConfig,
    NPM_CONFIG_GLOBALCONFIG: globalNpmConfig,
  };
  if (process.env.DOMAIN_TESTING === '1') Object.assign(cleanEnv, {
    DOMAIN_TESTING: '1', MOCK_NPM_LOG: process.env.MOCK_NPM_LOG || '', MOCK_NPM_FAIL: process.env.MOCK_NPM_FAIL || '', MOCK_NPM_SLEEP: process.env.MOCK_NPM_SLEEP || '',
  });
  try {
    await runAsync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: directory, env: cleanEnv });
    await runAsync('npm', ['test'], { cwd: directory, env: cleanEnv });
    await runAsync('npm', ['run', 'check'], { cwd: directory, env: cleanEnv });
  } finally {
    clearNpmConfig();
    fs.rmSync(npmConfigDir, { recursive: true, force: true });
  }
}
function ensureConfig() {
  let values = {};
  if (fs.existsSync(ENV_FILE)) values = parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
  else if (fs.existsSync(path.join(SOURCE, '.env'))) {
    // Preserve the repository's established credentials in place.
    const legacy = path.join(SOURCE, '.env');
    values = parseEnv(fs.readFileSync(legacy, 'utf8'));
    return { file: legacy, fileValues: values, values, legacy: true };
  }
  let token = values.DISCORD_TOKEN || process.env.DISCORD_TOKEN || '';
  let clientId = values.CLIENT_ID || process.env.CLIENT_ID || '';
  return { file: ENV_FILE, fileValues: values, values: { ...values, DISCORD_TOKEN: token, CLIENT_ID: clientId }, legacy: false };
}
async function configure() {
  const config = ensureConfig();
  let token = config.values.DISCORD_TOKEN || '';
  let clientId = config.values.CLIENT_ID || '';
  if (!token) token = await prompt('Discord bot token (input hidden): ', { secret: true, fallback: process.env.DISCORD_TOKEN || '' });
  if (!clientId) clientId = await prompt('Discord application/client ID: ', { fallback: process.env.CLIENT_ID || '' });
  if (!/^[A-Za-z0-9._-]{20,256}$/.test(token)) throw new Error('DISCORD_TOKEN must be 20–256 token-safe characters; credentials were not written.');
  if (!/^\d{5,30}$/.test(clientId)) throw new Error('CLIENT_ID must contain 5 to 30 digits; credentials were not written.');
  let original = fs.existsSync(config.file) ? fs.readFileSync(config.file, 'utf8') : '';
  const additions = [];
  if (!config.fileValues.DISCORD_TOKEN) additions.push(`DISCORD_TOKEN=${JSON.stringify(token)}`);
  if (!config.fileValues.CLIENT_ID) additions.push(`CLIENT_ID=${JSON.stringify(clientId)}`);
  if (additions.length) original += `${original && !original.endsWith('\n') ? '\n' : ''}${additions.join('\n')}\n`;
  if (!fs.existsSync(config.file) || additions.length) atomicWrite(config.file, original);
  try { fs.chmodSync(config.file, 0o600); } catch {}
  return config.file;
}
function envWithConfig(configFile, dbPath, extra = {}) {
  return { ...process.env, DOMAIN_ENV_FILE: configFile, BRAIN_DB_PATH: dbPath, ...extra };
}
function serviceType() {
  const detected = platform.detectPlatform();
  if (process.env.DOMAIN_SERVICE_MANAGER) return process.env.DOMAIN_SERVICE_MANAGER;
  return detected.serviceManager;
}
function removeManagedServiceFiles(manager) {
  if (manager === 'systemd') {
    const unitDir = userUnitDirectory();
    const managed = (name) => { try { return fs.readFileSync(path.join(unitDir, name), 'utf8').includes('# Domain installer managed'); } catch { return false; } };
    if (managed('domain.service')) try { run('systemctl', ['--user', 'disable', '--now', 'domain.service']); } catch {}
    if (managed('domain-update.timer')) try { run('systemctl', ['--user', 'disable', '--now', 'domain-update.timer']); } catch {}
    let removed = false;
    for (const name of ['domain.service', 'domain-update.service', 'domain-update.timer']) {
      if (!managed(name)) continue;
      try { fs.unlinkSync(path.join(unitDir, name)); removed = true; } catch {}
    }
    if (removed) try { run('systemctl', ['--user', 'daemon-reload']); } catch {}
  } else if (manager === 'launchd') {
    for (const label of ['com.domain.discord-bot', 'com.domain.discord-update']) {
      const file = path.join(HOME, 'Library/LaunchAgents', `${label}.plist`);
      let managed = false;
      try { managed = fs.readFileSync(file, 'utf8').includes('Domain installer managed'); } catch {}
      if (!managed) continue;
      try { run('launchctl', ['bootout', `gui/${process.getuid()}`, file]); } catch {}
      try { fs.unlinkSync(file); } catch {}
    }
  } else if (manager === 'openrc') {
    let managed = false;
    try { managed = fs.readFileSync('/etc/init.d/domain', 'utf8').includes('# Domain installer managed'); } catch {}
    if (managed) {
      try { run('sudo', ['rc-service', 'domain', 'stop']); } catch {}
      try { run('sudo', ['rc-update', 'del', 'domain', 'default']); } catch {}
      try { run('sudo', ['rm', '/etc/init.d/domain']); } catch {}
    }
  }
}
function userUnitDirectory() { return path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'systemd', 'user'); }
function writeSystemd(configFile, dbPath, autoUpdate, branch = 'main') {
  const dir = userUnitDirectory(); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const node = process.execPath;
  const app = CURRENT;
  const config = configFile;
  const db = dbPath;
  const health = path.join(STATE_DIR, 'health');
  const env = (key, value) => `Environment="${key}=${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`;
  const unit = `# Domain installer managed\n[Unit]\nDescription=Domain Discord bot\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nType=simple\nWorkingDirectory=${platform.systemdQuote(app)}\n${env('DOMAIN_ENV_FILE', config)}\n${env('BRAIN_DB_PATH', db)}\n${env('DOMAIN_HEALTH_FILE', health)}\nExecStart=${platform.systemdQuote(node)} ${platform.systemdQuote(path.join(app, 'src/index.js'))}\nRestart=on-failure\nRestartSec=5\nUMask=0077\n\n[Install]\nWantedBy=default.target\n`;
  for (const name of ['domain.service', ...(autoUpdate ? ['domain-update.service', 'domain-update.timer'] : [])]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes('# Domain installer managed')) throw new Error(`Refusing to overwrite existing user unit ${file}.`);
  }
  atomicWrite(path.join(dir, 'domain.service'), unit, 0o600);
  if (autoUpdate) {
    const interval = boundedInteger(process.env.DOMAIN_UPDATE_INTERVAL_MINUTES, 60, 5, 10080);
    const update = `# Domain installer managed\n[Unit]\nDescription=Validate and install Domain updates\nAfter=network-online.target\n\n[Service]\nType=oneshot\n${env('PATH', process.env.PATH || '/usr/bin:/bin')}\n${env('DOMAIN_CONFIG_DIR', CONFIG_DIR)}\n${env('DOMAIN_DATA_DIR', DATA_DIR)}\n${env('DOMAIN_STATE_DIR', STATE_DIR)}\n${env('DOMAIN_BIN_DIR', BIN_DIR)}\n${env('DOMAIN_SOURCE_DIR', SOURCE)}\n${env('DOMAIN_BRANCH', process.env.DOMAIN_BRANCH || branch)}\nExecStart="${process.execPath}" "${path.join(CURRENT, 'installer/cli.js')}" update\nUMask=0077\n`;
    const timer = `# Domain installer managed\n[Unit]\nDescription=Check for Domain updates\n\n[Timer]\nOnBootSec=5m\nOnUnitActiveSec=${interval}m\nPersistent=true\nUnit=domain-update.service\n\n[Install]\nWantedBy=timers.target\n`;
    atomicWrite(path.join(dir, 'domain-update.timer'), timer, 0o600);
    atomicWrite(path.join(dir, 'domain-update.service'), update, 0o600);
    run('systemctl', ['--user', 'daemon-reload']);
    run('systemctl', ['--user', 'enable', '--now', 'domain-update.timer']);
  }
  run('systemctl', ['--user', 'daemon-reload']);
  run('systemctl', ['--user', 'enable', '--now', 'domain.service']);
}
function writeLaunchd(configFile, dbPath, autoUpdate, branch = 'main') {
  const dir = path.join(HOME, 'Library', 'LaunchAgents'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const label = 'com.domain.discord-bot';
  const plist = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Domain installer managed -->\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>${xmlEscape(label)}</string><key>ProgramArguments</key><array><string>${xmlEscape(process.execPath)}</string><string>${xmlEscape(path.join(CURRENT, 'src/index.js'))}</string></array><key>WorkingDirectory</key><string>${xmlEscape(CURRENT)}</string><key>EnvironmentVariables</key><dict><key>DOMAIN_ENV_FILE</key><string>${xmlEscape(configFile)}</string><key>BRAIN_DB_PATH</key><string>${xmlEscape(dbPath)}</string><key>DOMAIN_HEALTH_FILE</key><string>${xmlEscape(path.join(STATE_DIR, 'health'))}</string></dict><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key><string>${xmlEscape(path.join(STATE_DIR, 'domain.log'))}</string><key>StandardErrorPath</key><string>${xmlEscape(path.join(STATE_DIR, 'domain.log'))}</string></dict></plist>\n`;
  const plistPath = path.join(dir, `${label}.plist`);
  if (fs.existsSync(plistPath) && !fs.readFileSync(plistPath, 'utf8').includes('Domain installer managed')) throw new Error(`Refusing to overwrite existing launch agent ${plistPath}.`);
  atomicWrite(plistPath, plist, 0o600);
  run('launchctl', ['bootstrap', `gui/${process.getuid()}`, path.join(dir, `${label}.plist`)]);
  if (autoUpdate) {
    const updateLabel = 'com.domain.discord-update';
    const seconds = boundedInteger(process.env.DOMAIN_UPDATE_INTERVAL_MINUTES, 60, 5, 10080) * 60;
    const updatePlist = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>${xmlEscape(updateLabel)}</string><key>ProgramArguments</key><array><string>${xmlEscape(process.execPath)}</string><string>${xmlEscape(path.join(CURRENT, 'installer/cli.js'))}</string><string>update</string></array><key>EnvironmentVariables</key><dict><key>DOMAIN_CONFIG_DIR</key><string>${xmlEscape(CONFIG_DIR)}</string><key>DOMAIN_DATA_DIR</key><string>${xmlEscape(DATA_DIR)}</string><key>DOMAIN_STATE_DIR</key><string>${xmlEscape(STATE_DIR)}</string><key>DOMAIN_BIN_DIR</key><string>${xmlEscape(BIN_DIR)}</string><key>DOMAIN_SOURCE_DIR</key><string>${xmlEscape(SOURCE)}</string><key>DOMAIN_BRANCH</key><string>${xmlEscape(process.env.DOMAIN_BRANCH || branch)}</string></dict><key>StartInterval</key><integer>${seconds}</integer><key>RunAtLoad</key><true/><key>StandardOutPath</key><string>${xmlEscape(path.join(STATE_DIR, 'update.log'))}</string><key>StandardErrorPath</key><string>${xmlEscape(path.join(STATE_DIR, 'update.log'))}</string></dict></plist>\n`;
    const updateFile = path.join(dir, `${updateLabel}.plist`);
    if (fs.existsSync(updateFile) && !fs.readFileSync(updateFile, 'utf8').includes('Domain installer managed')) throw new Error(`Refusing to overwrite existing launch agent ${updateFile}.`);
    atomicWrite(updateFile, updatePlist.replace('<!DOCTYPE', '<!-- Domain installer managed -->\n<!DOCTYPE'), 0o600);
    run('launchctl', ['bootstrap', `gui/${process.getuid()}`, updateFile]);
  }
}
async function writeOpenRc(configFile, dbPath, autoUpdate = false) {
  const serviceDir = path.join(STATE_DIR, 'openrc'); mkdirPrivate(serviceDir);
  const entry = path.join(CURRENT, 'src/index.js');
  const startScript = path.join(serviceDir, 'domain-start');
  const start = `#!/bin/sh\n# Domain installer managed\nDOMAIN_ENV_FILE=${platform.shellQuote(configFile)}\nBRAIN_DB_PATH=${platform.shellQuote(dbPath)}\nDOMAIN_HEALTH_FILE=${platform.shellQuote(path.join(STATE_DIR, 'health'))}\nexport DOMAIN_ENV_FILE BRAIN_DB_PATH DOMAIN_HEALTH_FILE\nexec ${platform.shellQuote(process.execPath)} ${platform.shellQuote(entry)}\n`;
  const init = `#!/sbin/openrc-run\n# Domain installer managed\nname="Domain Discord bot"\nsupervisor=supervise-daemon\ncommand="/bin/sh"\ncommand_args=${platform.shellQuote(startScript)}\ncommand_user=${platform.shellQuote(os.userInfo().username)}\npidfile="/run/domain.pid"\nrespawn_delay=5\nrespawn_max=5\nrespawn_period=60\noutput_log=${platform.shellQuote(path.join(STATE_DIR, 'domain.log'))}\nerror_log=${platform.shellQuote(path.join(STATE_DIR, 'domain.log'))}\n`;
  atomicWrite(startScript, start, 0o700);
  atomicWrite(path.join(serviceDir, 'domain.init'), init, 0o700);
  const initTarget = '/etc/init.d/domain';
  if (fs.existsSync(initTarget)) throw new Error('An OpenRC domain service file already exists; it was left untouched. Choose foreground mode or back up and remove it before retrying.');
  const accepted = await confirm('Install the OpenRC service definition with sudo and enable it at boot?', false);
  if (accepted) {
    try {
      run('sudo', ['install', '-m', '755', path.join(serviceDir, 'domain.init'), initTarget]);
      run('sudo', ['rc-update', 'add', 'domain', 'default']);
      run('sudo', ['rc-service', 'domain', 'start']);
    } catch (error) {
      try { run('sudo', ['rc-service', 'domain', 'stop']); } catch {}
      try { run('sudo', ['rc-update', 'del', 'domain', 'default']); } catch {}
      try { run('sudo', ['rm', initTarget]); } catch {}
      throw error;
    }
  } else console.log(`OpenRC definition is staged at ${path.join(serviceDir, 'domain.init')}; install after review if desired.`);
  if (autoUpdate) warn('Automatic update scheduling is not configured for OpenRC; use `domainctl update` or your system scheduler.');
  return accepted;
}
function installDomainctl() {
  fs.mkdirSync(BIN_DIR, { recursive: true, mode: 0o755 });
  const target = path.join(BIN_DIR, 'domainctl');
  const exports = {
    PATH: process.env.PATH || '/usr/bin:/bin',
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME || '',
    DOMAIN_CONFIG_DIR: CONFIG_DIR, DOMAIN_DATA_DIR: DATA_DIR, DOMAIN_STATE_DIR: STATE_DIR,
    DOMAIN_BIN_DIR: BIN_DIR, DOMAIN_SOURCE_DIR: SOURCE,
  };
  const assignments = Object.entries(exports).map(([key, value]) => `${key}=${platform.shellQuote(value)}`).join('\n');
  const script = `#!/bin/sh\n# Domain installer managed\n${assignments}\nexport PATH XDG_CONFIG_HOME DOMAIN_CONFIG_DIR DOMAIN_DATA_DIR DOMAIN_STATE_DIR DOMAIN_BIN_DIR DOMAIN_SOURCE_DIR\nexec ${platform.shellQuote(process.execPath)} ${platform.shellQuote(path.join(CURRENT, 'installer/cli.js'))} "$@"\n`;
  if (fs.existsSync(target) && !fs.readFileSync(target, 'utf8').includes('# Domain installer managed')) throw new Error(`Refusing to overwrite existing command ${target}.`);
  atomicWrite(target, script, 0o700);
}
async function install() {
  const detected = platform.detectPlatform();
  console.log(c('35;1', '╭─ DOMAIN ─────────────────────────────────╮'));
  console.log(c('35;1', '│ self-hosted discord bot installer         │'));
  console.log(c('35;1', '╰───────────────────────────────────────────╯'));
  console.log(`Platform: ${detected.distro} · ${detected.platform} · ${detected.architecture} · service manager: ${serviceType()}`);
  if (!platform.nodeVersionSupported(process.versions.node)) throw new Error('Node.js 22 or newer is required. Existing Node installations are never replaced automatically.');
  if (!fs.existsSync(path.join(SOURCE, 'package-lock.json'))) throw new Error('package-lock.json is missing; run the installer from a complete repository clone.');
  const existing = metadata();
  let mode = process.env.DOMAIN_MODE || '';
  if (!mode && existing) {
    console.log('Existing Domain installation detected. Configuration and database will be preserved.');
    const action = await prompt('Choose action (update / repair / quit) [update]: ', { fallback: 'update' });
    if (action === 'quit') return;
    if (action === 'update') return update();
    if (action !== 'repair') throw new Error('Choose update, repair or quit.');
    return repair();
  }
  if (!mode) {
    console.log('Modes: foreground, service, auto (service with automatic updates)');
    mode = await prompt('Installation mode [foreground]: ', { fallback: 'foreground' });
  }
  if (!['foreground', 'service', 'auto'].includes(mode)) throw new Error('Mode must be foreground, service or auto.');
  const configInitiallyExists = Boolean(existing?.configManaged === false) || fs.existsSync(ENV_FILE) || fs.existsSync(path.join(SOURCE, '.env'));
  const configDirInitiallyExists = fs.existsSync(CONFIG_DIR);
  const configFile = await configure();
  const legacyDb = path.join(SOURCE, 'data', 'brain.db');
  const configValues = parseEnv(fs.readFileSync(configFile, 'utf8'));
  const selectedDbPath = process.env.BRAIN_DB_PATH || configValues.BRAIN_DB_PATH || (fs.existsSync(legacyDb) ? legacyDb : path.join(DATA_DIR, 'data', 'brain.db'));
  const dbPath = path.isAbsolute(selectedDbPath) ? selectedDbPath : path.resolve(SOURCE, selectedDbPath);
  for (const [label, value] of Object.entries({ config: configFile, data: DATA_DIR, state: STATE_DIR, binaries: BIN_DIR, database: dbPath, source: SOURCE })) {
    if (/[\0\r\n]/.test(value)) throw new Error(`The ${label} path contains a control character and cannot be used safely.`);
  }
  const databaseInitiallyExists = Boolean(existing?.dbManaged === false) || fs.existsSync(dbPath);
  const dbParentInitiallyExists = fs.existsSync(path.dirname(dbPath));
  const dataDirInitiallyExists = fs.existsSync(DATA_DIR);
  const releasesInitiallyExists = fs.existsSync(RELEASES);
  const stateDirInitiallyExists = fs.existsSync(STATE_DIR);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  if (fs.existsSync(RELEASES) && fs.lstatSync(RELEASES).isSymbolicLink()) throw new Error('Refusing to install through a symlinked releases directory. Choose a real installer data path.');
  mkdirPrivate(RELEASES); mkdirPrivate(STATE_DIR); mkdirPrivate(CONFIG_DIR);
  const installLock = path.join(STATE_DIR, 'install.lock');
  try { fs.mkdirSync(installLock); } catch { throw new Error('Another installation or repair is running; inspect install.lock if this persists.'); }
  fs.writeFileSync(path.join(installLock, 'pid'), `${process.pid}\n`, { mode: 0o600 });
  let installLockHeld = true;
  const removeInstallLock = () => { if (!installLockHeld) return; installLockHeld = false; fs.rmSync(installLock, { recursive: true, force: true }); };
  const clearInstallLockCleanup = cleanupOnInterrupt(removeInstallLock);
  process.once('exit', removeInstallLock);
  const commit = currentCommit();
  const candidateRelease = path.join(RELEASES, commit);
  let activeRelease = null;
  try { activeRelease = fs.realpathSync(CURRENT); } catch {}
  let activeMarker = '';
  try { activeMarker = fs.readFileSync(path.join(activeRelease, '.validated'), 'utf8').trim(); } catch {}
  const alreadyInstalled = Boolean(existing && existing.commit === commit && activeMarker === commit);
  const release = alreadyInstalled ? activeRelease : candidateRelease;
  const staging = path.join(RELEASES, `.stage-${process.pid}`);
  if (fs.existsSync(candidateRelease) && !alreadyInstalled) throw new Error(`Release already exists at ${candidateRelease} but is not the active validated release; inspect it before removing it.`);
  if (!alreadyInstalled) {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { mode: 0o700 });
  }
  const clearStageCleanup = !alreadyInstalled ? cleanupOnInterrupt(() => fs.rmSync(staging, { recursive: true, force: true })) : () => {};
  let activated = false;
  let priorTarget = null;
  let clearActivationCleanup = () => {};
  try {
    if (!alreadyInstalled) {
      copySource(staging);
      console.log('Installing dependencies and validating the staged application…');
      await validateCommands(staging);
      atomicWrite(path.join(staging, '.validated'), `${commit}\n`);
      fs.renameSync(staging, release);
    } else ok('Existing release is already validated; reusing it.');
    priorTarget = fs.existsSync(CURRENT) || fs.lstatSync(CURRENT, { throwIfNoEntry: false })?.isSymbolicLink() ? fs.realpathSync(CURRENT) : null;
    symlinkActivate(release); activated = true;
    clearActivationCleanup = cleanupOnInterrupt(() => {
      if (priorTarget && fs.existsSync(priorTarget)) {
        symlinkActivate(priorTarget);
        try { serviceAction('restart'); } catch {}
      } else {
        removeManagedServiceFiles(serviceType());
        try { fs.unlinkSync(CURRENT); } catch {}
        try { fs.unlinkSync(META); } catch {}
        try { if (fs.readFileSync(path.join(release, '.validated'), 'utf8').trim() === commit) fs.rmSync(release, { recursive: true, force: true }); } catch {}
        try {
          const command = path.join(BIN_DIR, 'domainctl');
          if (fs.readFileSync(command, 'utf8').includes('# Domain installer managed')) fs.unlinkSync(command);
        } catch {}
      }
    });
    installDomainctl();
    const sourceBranch = process.env.DOMAIN_BRANCH || (() => { try { return run('git', ['-C', SOURCE, 'branch', '--show-current'], { capture: true }).trim() || 'main'; } catch { return 'main'; } })();
    const configStat = fs.statSync(configFile);
    setMetadata({ ...existing, version: VERSION, commit, releaseId: path.basename(release), source: SOURCE, runtimePath: process.env.PATH || '/usr/bin:/bin', branch: sourceBranch, configFile, configIdentity: { dev: configStat.dev, ino: configStat.ino }, dbPath, dbParentReal: fs.realpathSync(path.dirname(dbPath)), dbParentManaged: existing?.dbParentManaged ?? !dbParentInitiallyExists, dataDir: DATA_DIR, dataRootReal: fs.realpathSync(DATA_DIR), dataDirManaged: existing?.dataDirManaged ?? !dataDirInitiallyExists, releasesManaged: existing?.releasesManaged ?? !releasesInitiallyExists, stateDirManaged: existing?.stateDirManaged ?? !stateDirInitiallyExists, configDirManaged: existing?.configDirManaged ?? !configDirInitiallyExists, configManaged: existing?.configManaged ?? !configInitiallyExists, dbManaged: existing?.dbManaged ?? !databaseInitiallyExists, backups: existing?.backups || [], releaseRetention: boundedInteger(process.env.DOMAIN_RELEASES_TO_KEEP, existing?.releaseRetention || 3, 2, 20), installedAt: existing?.installedAt || new Date().toISOString(), mode, serviceManager: serviceType() });
    if (mode !== 'foreground') {
      const manager = serviceType();
      try { fs.unlinkSync(path.join(STATE_DIR, 'health')); } catch {}
      let serviceInstalled = true;
      if (manager === 'systemd') writeSystemd(configFile, dbPath, mode === 'auto', sourceBranch);
      else if (manager === 'launchd') writeLaunchd(configFile, dbPath, mode === 'auto', sourceBranch);
      else if (manager === 'openrc') serviceInstalled = await writeOpenRc(configFile, dbPath, mode === 'auto');
      else { serviceInstalled = false; warn('No supported background service manager was detected; use `domainctl start` in the foreground.'); }
      if (serviceInstalled && !waitForHealth()) throw new Error('Service did not pass the startup health check. The previous release is being restored.');
      if (!serviceInstalled) {
        const installedMeta = metadata(); installedMeta.mode = 'foreground'; installedMeta.serviceManager = 'foreground'; setMetadata(installedMeta);
      }
    }
    ok(`Domain ${commit.slice(0, 12)} installed at ${CURRENT}`);
    console.log(`Config: ${configFile}\nDatabase: ${dbPath}\nManagement: ${path.join(BIN_DIR, 'domainctl')}`);
    if (mode === 'foreground') console.log('Start it with: domainctl start');
    if (priorTarget) console.log(`Previous release retained at ${priorTarget}`);
    clearActivationCleanup();
  } catch (error) {
    clearActivationCleanup();
    fs.rmSync(staging, { recursive: true, force: true });
    if (activated && priorTarget && fs.existsSync(priorTarget)) {
      symlinkActivate(priorTarget);
      if (existing) setMetadata(existing);
      try { serviceAction('restart'); } catch {}
    } else if (activated) {
      removeManagedServiceFiles(serviceType());
      try { fs.unlinkSync(CURRENT); } catch {}
      try { fs.unlinkSync(META); } catch {}
    }
    if (activated && release !== priorTarget) {
      try {
        if (fs.readFileSync(path.join(release, '.validated'), 'utf8').trim() === commit) fs.rmSync(release, { recursive: true, force: true });
      } catch {}
    }
    if (activated && !priorTarget) {
      try {
        const command = path.join(BIN_DIR, 'domainctl');
        if (fs.readFileSync(command, 'utf8').includes('# Domain installer managed')) fs.unlinkSync(command);
      } catch {}
    }
    throw error;
  } finally {
    clearActivationCleanup();
    clearStageCleanup();
    clearInstallLockCleanup();
    removeInstallLock();
    process.removeListener('exit', removeInstallLock);
  }
}

function readMetaRequired() { const meta = metadata(); if (!meta) throw new Error('No installer-managed Domain installation was found.'); return meta; }
function serviceAction(action) {
  const meta = readMetaRequired(); const manager = meta.serviceManager;
  if (manager === 'systemd') run('systemctl', ['--user', action, 'domain.service']);
  else if (manager === 'mock' && process.env.DOMAIN_TESTING === '1') {
    if (['start', 'restart'].includes(action)) {
      if (process.env.DOMAIN_MOCK_START_FAILURE === '1') throw new Error('Mock service startup failure.');
      atomicWrite(path.join(STATE_DIR, 'health'), '4242\n');
    }
    if (action === 'status') console.log('Mock service is active.');
  }
  else if (manager === 'launchd') {
    const target = `gui/${process.getuid()}/com.domain.discord-bot`;
    if (action === 'status') run('launchctl', ['print', target]);
    else if (action === 'stop') run('launchctl', ['kill', 'SIGTERM', target]);
    else run('launchctl', ['kickstart', '-k', target]);
  } else if (manager === 'openrc') {
    if (action === 'status') run('rc-service', ['domain', 'status']);
    else run('sudo', ['rc-service', 'domain', action]);
  } else if (manager === 'foreground' && action === 'status') {
    console.log(fs.existsSync(path.join(STATE_DIR, 'health')) ? 'A startup health marker exists.' : 'No startup health marker exists.');
  } else if (manager === 'foreground' && action === 'start') {
    const { spawn } = require('node:child_process');
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(CURRENT, 'src/index.js')], { stdio: 'inherit', cwd: CURRENT, env: envWithConfig(meta.configFile, meta.dbPath, { DOMAIN_HEALTH_FILE: path.join(STATE_DIR, 'health') }) });
      child.once('error', reject);
      child.once('exit', (code) => { process.exitCode = code || 0; resolve(); });
    });
  } else if (manager === 'foreground') {
    throw new Error('No background service manager is installed; foreground mode supports only `domainctl start`, which runs in this terminal.');
  } else if (action === 'status') {
    console.log(fs.existsSync(path.join(STATE_DIR, 'health')) ? 'A startup health marker exists.' : 'No startup health marker exists.');
  } else throw new Error(`${manager} does not support ${action} through domainctl.`);
}
async function update() {
  const meta = readMetaRequired();
  if (meta.runtimePath) process.env.PATH = meta.runtimePath;
  if (meta.serviceManager === 'foreground') throw new Error('Validated automatic activation needs a service manager for restart and health checks. Install systemd, OpenRC or launchd support, or reinstall in foreground mode and manage releases manually.');
  if (!meta.source || !fs.existsSync(path.join(meta.source, '.git'))) throw new Error('The original Git checkout is unavailable; automatic updates need the source clone.');
  const branch = process.env.DOMAIN_BRANCH || meta.branch || run('git', ['-C', meta.source, 'branch', '--show-current'], { capture: true }).trim() || 'main';
  try { run('git', ['-C', meta.source, 'check-ref-format', '--branch', branch], { capture: true }); }
  catch { throw new Error('The configured update branch is not a valid Git branch name.'); }
  // Capture Git diagnostics so a remote URL containing embedded credentials is never echoed to the terminal or service journal.
  try { run('git', ['-C', meta.source, 'fetch', '--quiet', 'origin', branch], { capture: true }); }
  catch { throw new Error('Could not fetch the configured upstream branch. Check network access and Git authentication.'); }
  const commit = run('git', ['-C', meta.source, 'rev-parse', `origin/${branch}`], { capture: true }).trim();
  if (!/^[a-f0-9]{40,64}$/.test(commit)) throw new Error('The upstream returned an invalid commit identifier.');
  const active = fs.realpathSync(CURRENT);
  if (meta.commit === commit || path.basename(active) === commit) { console.log(`Already running ${commit.slice(0, 12)}.`); return; }
  const release = path.join(RELEASES, commit); const stage = path.join(RELEASES, `.stage-${process.pid}`);
  // Portable atomic directory lock. A stale lock is deliberately not auto-removed.
  const lock = path.join(STATE_DIR, 'update.lock');
  try { fs.mkdirSync(lock); } catch { throw new Error('Another update is running or update.lock is stale; inspect it before retrying.'); }
  fs.writeFileSync(path.join(lock, 'pid'), `${process.pid}\n`, { mode: 0o600 });
  let activated = false;
  const clearUpdateCleanup = cleanupOnInterrupt(() => {
    fs.rmSync(stage, { recursive: true, force: true });
    if (activated) try { symlinkActivate(active); serviceAction('restart'); } catch {}
    fs.rmSync(lock, { recursive: true, force: true });
  });
  try {
    if (!fs.existsSync(release)) {
      fs.mkdirSync(stage, { mode: 0o700 });
      const tar = spawnSync('git', ['-C', meta.source, 'archive', '--format=tar', commit], { encoding: 'buffer' });
      if (tar.status !== 0) throw new Error('Could not archive the upstream commit.');
      const extract = spawnSync('tar', ['-xf', '-', '-C', stage], { input: tar.stdout, encoding: 'buffer' });
      if (extract.status !== 0) throw new Error('Could not unpack the staged release.');
      sanitizeRelease(stage);
      await validateCommands(stage);
      atomicWrite(path.join(stage, '.validated'), `${commit}\n`);
      fs.renameSync(stage, release);
    } else {
      let validated = '';
      try { validated = fs.readFileSync(path.join(release, '.validated'), 'utf8').trim(); } catch {}
      if (validated !== commit) throw new Error('A directory already exists for this commit but has no matching validation marker. Refusing activation.');
    }
    const backupPath = await backupDatabase(meta, `pre-update-${commit.slice(0, 12)}`);
    if (backupPath) { meta.lastPreUpdateBackup = backupPath; meta.backups = [...new Set([...(meta.backups || []), backupPath])]; setMetadata(meta); }
    const previous = path.join(DATA_DIR, 'previous'); const tmpPrev = `${previous}.new-${process.pid}`;
    try { fs.unlinkSync(tmpPrev); } catch {}
    fs.symlinkSync(active, tmpPrev, 'dir'); try { fs.renameSync(tmpPrev, previous); } catch {}
    symlinkActivate(release);
    activated = true;
    const clearActivationCleanup = cleanupOnInterrupt(() => { symlinkActivate(active); try { serviceAction('restart'); } catch {} });
    const health = path.join(STATE_DIR, 'health'); try { fs.unlinkSync(health); } catch {}
    try { serviceAction('restart'); } catch (error) { symlinkActivate(active); try { serviceAction('restart'); } catch {} throw new Error(`Service restart failed; restored previous code. Database remains at ${meta.dbPath}. ${error.message}`); }
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) { try { const pid = Number(fs.readFileSync(health, 'utf8').trim()); if (pid > 0) { meta.commit = commit; meta.releaseId = path.basename(release); meta.updatedAt = new Date().toISOString(); setMetadata(meta); pruneReleases(active, release, meta.releaseRetention); console.log(`Updated to ${commit.slice(0, 12)} and startup health check passed.`); if (backupPath) console.log(`Pre-update database backup: ${backupPath}`); clearActivationCleanup(); return; } } catch {} Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
    symlinkActivate(active); try { serviceAction('restart'); } catch {}
    throw new Error(`New service did not become healthy; restored previous code. Database was preserved at ${meta.dbPath}; schema changes are not automatically reversed.`);
  } finally { clearUpdateCleanup(); fs.rmSync(stage, { recursive: true, force: true }); fs.rmSync(lock, { recursive: true, force: true }); }
}
function pruneReleases(current, previous, retention) {
  const keepCount = boundedInteger(retention ?? process.env.DOMAIN_RELEASES_TO_KEEP, 3, 2, 20);
  const entries = fs.readdirSync(RELEASES, { withFileTypes: true }).filter((item) => item.isDirectory() && !item.name.startsWith('.stage-'))
    .map((item) => ({ name: item.name, full: path.join(RELEASES, item.name), mtime: fs.statSync(path.join(RELEASES, item.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  const protectedPaths = new Set([current, previous, ...entries.slice(0, keepCount).map((entry) => entry.full)]);
  for (const entry of entries) if (!protectedPaths.has(entry.full)) fs.rmSync(entry.full, { recursive: true, force: true });
}
async function repair() {
  const meta = readMetaRequired();
  if (meta.serviceManager === 'foreground') throw new Error('Dependency repair needs a service manager so a validated repair can be health-checked.');
  if (meta.runtimePath) process.env.PATH = meta.runtimePath;
  meta.configFile = await configure();
  const active = fs.realpathSync(CURRENT);
  const commit = meta.commit || fs.readFileSync(path.join(active, '.validated'), 'utf8').trim();
  const suffix = `${Date.now()}-${process.pid}`;
  const stage = path.join(RELEASES, `.stage-${suffix}`);
  const release = path.join(RELEASES, `${commit}-repair-${suffix}`);
  const lock = path.join(STATE_DIR, 'update.lock');
  try { fs.mkdirSync(lock); } catch { throw new Error('Another update or repair is running; inspect update.lock if this persists.'); }
  fs.writeFileSync(path.join(lock, 'pid'), `${process.pid}\n`, { mode: 0o600 });
  let activated = false;
  const clearRepairCleanup = cleanupOnInterrupt(() => {
    fs.rmSync(stage, { recursive: true, force: true });
    if (activated) try { symlinkActivate(active); serviceAction('restart'); } catch {}
    fs.rmSync(lock, { recursive: true, force: true });
  });
  try {
    fs.cpSync(active, stage, { recursive: true, dereference: false, filter: (source) => {
      const rel = path.relative(active, source).split(path.sep);
      return !['node_modules', 'data', '.git'].some((part) => rel.includes(part)) && !['.validated', '.env', '.npmrc'].includes(path.basename(source));
    } });
    await validateCommands(stage);
    atomicWrite(path.join(stage, '.validated'), `${commit}\n`);
    fs.renameSync(stage, release);
    if (meta.serviceManager === 'systemd') writeSystemd(meta.configFile, meta.dbPath, meta.mode === 'auto', meta.branch);
    else if (meta.serviceManager === 'launchd') {
      const serviceFile = path.join(HOME, 'Library/LaunchAgents/com.domain.discord-bot.plist');
      let loaded = false;
      try { run('launchctl', ['print', `gui/${process.getuid()}/com.domain.discord-bot`], { capture: true }); loaded = true; } catch {}
      if (!loaded || !fs.existsSync(serviceFile)) writeLaunchd(meta.configFile, meta.dbPath, meta.mode === 'auto', meta.branch);
    } else if (meta.serviceManager === 'openrc') {
      let installed = false;
      try { installed = fs.readFileSync('/etc/init.d/domain', 'utf8').includes('# Domain installer managed'); } catch {}
      if (!installed && !(await writeOpenRc(meta.configFile, meta.dbPath, meta.mode === 'auto'))) throw new Error('OpenRC service repair was declined; the active release was left unchanged.');
    }
    const previous = path.join(DATA_DIR, 'previous'); const tempPrevious = `${previous}.new-${process.pid}`;
    try { fs.unlinkSync(tempPrevious); } catch {}
    fs.symlinkSync(active, tempPrevious, 'dir'); fs.renameSync(tempPrevious, previous);
    symlinkActivate(release);
    activated = true;
    const clearActivationCleanup = cleanupOnInterrupt(() => { symlinkActivate(active); try { serviceAction('restart'); } catch {} });
    try { fs.unlinkSync(path.join(STATE_DIR, 'health')); } catch {}
    try { serviceAction('restart'); } catch (error) { symlinkActivate(active); try { serviceAction('restart'); } catch {} throw new Error(`Repaired release failed to start; restored the previous release. ${error.message}`); }
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      try {
        if (Number(fs.readFileSync(path.join(STATE_DIR, 'health'), 'utf8').trim()) > 0) {
          meta.releaseId = path.basename(release); meta.repairedAt = new Date().toISOString(); setMetadata(meta);
          pruneReleases(active, release, meta.releaseRetention);
          console.log(`Dependencies repaired and startup health check passed for ${commit.slice(0, 12)}.`);
          clearActivationCleanup(); return;
        }
      } catch {}
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
    symlinkActivate(active); try { serviceAction('restart'); } catch {}
    throw new Error('Repaired release did not become healthy; restored the previous release.');
  } finally {
    clearRepairCleanup();
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(lock, { recursive: true, force: true });
  }
}
async function backupDatabase(meta, label = 'manual') {
  if (!fs.existsSync(meta.dbPath)) return null;
  const directory = path.join(meta.dataDir, 'backups');
  if (meta.backupsDirManaged === undefined) meta.backupsDirManaged = !fs.existsSync(directory);
  mkdirPrivate(directory);
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '_');
  const target = path.join(directory, `brain-${safeLabel}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  if (process.env.DOMAIN_TESTING === '1') fs.copyFileSync(meta.dbPath, target, fs.constants.COPYFILE_EXCL);
  else {
    const Database = require(path.join(CURRENT, 'node_modules', 'better-sqlite3'));
    const db = new Database(meta.dbPath, { readonly: true, fileMustExist: true });
    try { await db.backup(target); } finally { db.close(); }
  }
  fs.chmodSync(target, 0o600);
  return target;
}
function rollback() {
  const meta = readMetaRequired(); const previous = path.join(DATA_DIR, 'previous');
  if (!fs.existsSync(previous)) throw new Error('No previous release is available.');
  const current = fs.realpathSync(CURRENT); const target = fs.realpathSync(previous);
  symlinkActivate(target);
  try { serviceAction('restart'); } catch (error) { symlinkActivate(current); throw new Error(`Rollback startup failed; restored current code. ${error.message}`); }
  meta.commit = fs.readFileSync(path.join(target, '.validated'), 'utf8').trim(); meta.releaseId = path.basename(target); meta.rolledBackAt = new Date().toISOString(); setMetadata(meta);
  console.log(`Rolled application code back to ${meta.commit.slice(0, 12)}. Database remains at ${meta.dbPath}; schema changes are not automatically reversed.`);
}
function status() {
  const meta = readMetaRequired(); const commit = meta.commit || path.basename(fs.realpathSync(CURRENT));
  console.log(`Domain ${meta.version}\nCommit: ${commit}\nConfig: ${meta.configFile}\nDatabase: ${meta.dbPath}\nService: ${meta.serviceManager}\nMode: ${meta.mode}`);
  try { serviceAction('status'); } catch (error) { warn(error.message); }
}
function version() {
  const meta = readMetaRequired();
  const active = meta.commit || path.basename(fs.realpathSync(CURRENT));
  console.log(`Domain ${meta.version}\nInstalled commit: ${active}`);
  try {
    const upstream = run('git', ['-C', meta.source, 'rev-parse', `refs/remotes/origin/${meta.branch || 'main'}`], { capture: true }).trim();
    if (upstream) console.log(`Last-fetched origin/${meta.branch || 'main'}: ${upstream}\nUpdate status: ${upstream === active ? 'up to date' : 'update available (run domainctl update)'}`);
    else console.log('Update status: upstream tracking ref is not available yet.');
  } catch { console.log('Update status: unavailable; run domainctl update to fetch the upstream branch.'); }
}
function logs() {
  const meta = readMetaRequired();
  if (meta.serviceManager === 'systemd') run('journalctl', ['--user', '-u', 'domain.service', '-n', '100', '-f']);
  else if (meta.serviceManager === 'launchd') run('tail', ['-n', '100', '-f', path.join(STATE_DIR, 'domain.log')]);
  else console.log(`Foreground logs are written to this terminal. State directory: ${STATE_DIR}`);
}
function doctor() {
  const meta = readMetaRequired(); let problems = 0;
  const check = (name, fn) => { try { fn(); ok(name); } catch (error) { problems++; warn(`${name}: ${error.message}`); } };
  check(`Node.js ${process.versions.node} (requires 22+)`, () => { if (!platform.nodeVersionSupported(process.versions.node)) throw new Error('upgrade Node.js without replacing it automatically'); });
  check('Git available', () => run('git', ['--version'], { capture: true }));
  check('Configuration exists with token', () => { const env = parseEnv(fs.readFileSync(meta.configFile, 'utf8')); if (!/^[A-Za-z0-9._-]{20,256}$/.test(env.DISCORD_TOKEN || '')) throw new Error('DISCORD_TOKEN missing or malformed'); });
  check('Credential file permissions', () => { if ((fs.statSync(meta.configFile).mode & 0o077) !== 0) throw new Error('file permissions should be 600'); });
  check('Database accessible', () => {
    if (fs.existsSync(meta.dbPath)) fs.accessSync(meta.dbPath, fs.constants.R_OK | fs.constants.W_OK);
    else fs.accessSync(path.dirname(meta.dbPath), fs.constants.W_OK);
  });
  check('Active release validated', () => { const release = fs.realpathSync(CURRENT); if (!fs.existsSync(path.join(release, '.validated'))) throw new Error('validation marker missing'); });
  check('Service state', () => {
    if (meta.serviceManager === 'systemd') run('systemctl', ['--user', 'is-active', '--quiet', 'domain.service'], { capture: true });
    else if (meta.serviceManager === 'openrc') run('rc-service', ['domain', 'status'], { capture: true });
    else if (meta.serviceManager === 'launchd') run('launchctl', ['print', `gui/${process.getuid()}/com.domain.discord-bot`], { capture: true });
    else {
      const marker = path.join(STATE_DIR, 'health');
      if (!fs.existsSync(marker)) throw new Error('no recent startup marker is available');
      process.kill(Number(fs.readFileSync(marker, 'utf8').trim()), 0);
    }
  });
  if (problems) process.exitCode = 1;
}
async function backup() {
  const meta = readMetaRequired(); if (!fs.existsSync(meta.dbPath)) { console.log('No database exists yet.'); return; }
  const target = await backupDatabase(meta);
  meta.backups = [...new Set([...(meta.backups || []), target])];
  setMetadata(meta);
  console.log(`Consistent SQLite backup created: ${target}`);
}
async function uninstall() {
  const meta = readMetaRequired();
  for (const lockName of ['install.lock', 'update.lock']) {
    const lock = path.join(STATE_DIR, lockName);
    if (!fs.existsSync(lock)) continue;
    let pid = 0;
    try { pid = Number(fs.readFileSync(path.join(lock, 'pid'), 'utf8').trim()); } catch {}
    if (pid > 0) {
      try { process.kill(pid, 0); throw new Error(`Domain operation ${lockName} is active (pid ${pid}); wait for it before uninstalling.`); }
      catch (error) { if (error.message.includes('active')) throw error; }
    }
    fs.rmSync(lock, { recursive: true, force: true });
  }
  const removeData = process.argv.includes('--remove-data');
  const phrase = `DELETE ${path.basename(DATA_DIR)}`;
  if (removeData) {
    if (NONINTERACTIVE && process.env.DOMAIN_CONFIRM_DELETE !== phrase) throw new Error(`Persistent data was preserved. To confirm deletion, rerun with DOMAIN_CONFIRM_DELETE='${phrase}' ./uninstall.sh --remove-data.`);
    if (!NONINTERACTIVE) {
      const confirmation = await prompt(`Type ${phrase} to permanently remove configuration and database: `);
      if (confirmation !== phrase) throw new Error('Confirmation did not match. Persistent data was preserved.');
    }
  }
  if (fs.existsSync(DATA_DIR) && meta.dataRootReal && fs.realpathSync(DATA_DIR) !== meta.dataRootReal) throw new Error('The configured data directory now resolves somewhere different from install time; refusing cleanup until you inspect it.');
  removeManagedServiceFiles(meta.serviceManager);
  try {
    const command = path.join(BIN_DIR, 'domainctl');
    if (fs.readFileSync(command, 'utf8').includes('# Domain installer managed')) fs.unlinkSync(command);
  } catch {}
  if (fs.existsSync(RELEASES)) {
    const releaseRootReal = fs.realpathSync(RELEASES);
    const dataRootReal = meta.dataRootReal || fs.realpathSync(DATA_DIR);
    if (!releaseRootReal.startsWith(`${dataRootReal}${path.sep}`)) throw new Error('Refusing to remove releases outside the installer-managed data directory.');
    for (const entry of fs.readdirSync(releaseRootReal, { withFileTypes: true })) {
      const item = path.join(releaseRootReal, entry.name);
      if (!entry.isDirectory()) continue;
      let validated = false;
      try {
        const marker = fs.readFileSync(path.join(item, '.validated'), 'utf8').trim();
        validated = /^[a-f0-9]{40,64}$/.test(marker) && (entry.name === marker || entry.name.startsWith(`${marker}-repair-`));
      } catch {}
      if (validated || /^\.stage-[0-9]+(?:-[0-9]+)?$/.test(entry.name)) fs.rmSync(item, { recursive: true, force: true });
    }
    if (meta.releasesManaged) try { fs.rmdirSync(releaseRootReal); } catch {}
  }
  const unlinkManagedLink = (file) => {
    try {
      if (!fs.lstatSync(file).isSymbolicLink()) return;
      const target = path.resolve(path.dirname(file), fs.readlinkSync(file));
      const releasesPath = path.resolve(RELEASES);
      if (target.startsWith(`${releasesPath}${path.sep}`)) fs.unlinkSync(file);
    } catch {}
  };
  unlinkManagedLink(CURRENT);
  unlinkManagedLink(path.join(DATA_DIR, 'previous'));
  if (removeData && meta.dbManaged && meta.dbPath && fs.existsSync(path.dirname(meta.dbPath)) && fs.realpathSync(path.dirname(meta.dbPath)) === meta.dbParentReal) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const file = `${meta.dbPath}${suffix}`;
      try { if (fs.lstatSync(file).isFile()) fs.unlinkSync(file); } catch {}
    }
  }
  if (removeData) {
    const backupRoot = path.join(meta.dataDir, 'backups');
    for (const file of meta.backups || []) {
      try {
        if (path.dirname(file) === backupRoot && fs.realpathSync(backupRoot) === path.join(meta.dataRootReal, 'backups') && fs.lstatSync(file).isFile()) fs.unlinkSync(file);
      } catch {}
    }
  }
  for (const name of ['install.json', 'health', 'domain.log', 'update.log']) try { fs.unlinkSync(path.join(STATE_DIR, name)); } catch {}
  for (const name of ['domain-start', 'domain.init']) try { fs.unlinkSync(path.join(STATE_DIR, 'openrc', name)); } catch {}
  try { fs.rmdirSync(path.join(STATE_DIR, 'openrc')); } catch {}
  if (meta.stateDirManaged) try { fs.rmdirSync(STATE_DIR); } catch {}
  if (removeData) {
    let configIdentityMatches = false;
    try { const stat = fs.statSync(meta.configFile); configIdentityMatches = stat.dev === meta.configIdentity?.dev && stat.ino === meta.configIdentity?.ino; } catch {}
    if (meta.configManaged && configIdentityMatches) try { fs.unlinkSync(meta.configFile); } catch {}
    if (meta.configDirManaged) try { fs.rmdirSync(CONFIG_DIR); } catch {}
    if (meta.dbParentManaged && fs.existsSync(path.dirname(meta.dbPath)) && fs.realpathSync(path.dirname(meta.dbPath)) === meta.dbParentReal) try { fs.rmdirSync(path.dirname(meta.dbPath)); } catch {}
    const backupRoot = path.join(meta.dataDir, 'backups');
    if (meta.backupsDirManaged) try { fs.rmdirSync(backupRoot); } catch {}
    if (meta.dataDirManaged) try { fs.rmdirSync(meta.dataDir); } catch {}
    console.log('Installer-managed persistent files removed where their recorded paths and file identities still match. Existing config and databases were preserved.');
  } else {
    console.log(`Application and service files removed. Configuration and database are preserved at ${meta.configFile} and ${meta.dbPath}. Use --remove-data only when you intend permanent deletion.`);
  }
}
async function main() {
  const command = process.argv[2] || 'help';
  if (['install', 'uninstall', 'update', 'repair', 'rollback', 'backup', 'start', 'stop', 'restart'].includes(command) && process.getuid?.() === 0) throw new Error(`Do not run ${command} as root; run it as the account that owns Domain.`);
  if (command === 'install') return install();
  if (command === 'uninstall') return uninstall();
  if (command === 'update') return update();
  if (command === 'rollback') return rollback();
  if (command === 'repair') return repair();
  if (command === 'status') return status();
  if (command === 'version') return version();
  if (command === 'doctor') return doctor();
  if (command === 'backup') return backup();
  if (['start', 'stop', 'restart'].includes(command)) return serviceAction(command);
  if (command === 'logs') return logs();
  console.log('domainctl: start | stop | restart | status | logs | update | rollback | repair | version | doctor | backup | uninstall');
}
main().catch((error) => fail(error.message));
