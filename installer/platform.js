'use strict';

const fs = require('node:fs');
const path = require('node:path');

function parseOsRelease(contents) {
  const result = {};
  for (const line of String(contents || '').split(/\r?\n/)) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if (value.length >= 2 && ((value[0] === '"' && value.at(-1) === '"') || (value[0] === "'" && value.at(-1) === "'"))) {
      value = value.slice(1, -1);
    }
    result[match[1]] = value;
  }
  return result;
}

function normalizeArchitecture(arch) {
  return ({ x64: 'x86_64', arm64: 'aarch64', ia32: 'i686', ppc64: 'ppc64le' })[arch] || arch;
}

function detectPackageManager({ platform, commandAvailable, osRelease = {} }) {
  const id = String(osRelease.ID || '').toLowerCase();
  const like = String(osRelease.ID_LIKE || '').toLowerCase().split(/\s+/);
  const family = [id, ...like];
  const preferred = platform === 'darwin' ? ['brew']
    : family.some((name) => ['arch', 'endeavouros', 'manjaro'].includes(name)) ? ['pacman']
      : family.some((name) => ['debian', 'ubuntu', 'linuxmint', 'pop'].includes(name)) ? ['apt-get']
        : family.some((name) => ['fedora', 'rhel', 'centos'].includes(name)) ? ['dnf']
          : family.includes('gentoo') ? ['emerge']
            : family.includes('alpine') ? ['apk']
              : family.some((name) => ['opensuse', 'suse', 'sles'].includes(name) || name.startsWith('opensuse-')) ? ['zypper']
                : ['pacman', 'apt-get', 'dnf', 'emerge', 'apk', 'zypper'];
  return preferred.find(commandAvailable) || null;
}

function detectServiceManager({ platform, commandAvailable, files = fs.existsSync }) {
  if (platform === 'darwin' && commandAvailable('launchctl')) return 'launchd';
  if (platform !== 'linux') return 'foreground';
  if (files('/run/systemd/system') && commandAvailable('systemctl')) return 'systemd';
  if ((files('/run/openrc') || commandAvailable('rc-service')) && commandAvailable('rc-service')) return 'openrc';
  return 'foreground';
}

function detectPlatform(options = {}) {
  const platform = options.platform || process.platform;
  const architecture = normalizeArchitecture(options.arch || process.arch);
  const osRelease = options.osRelease === undefined
    ? (platform === 'linux' ? parseOsRelease(fs.readFileSync('/etc/os-release', 'utf8')) : {})
    : parseOsRelease(options.osRelease);
  const commandAvailable = options.commandAvailable || ((command) => {
    const pathValue = process.env.PATH || '';
    return pathValue.split(path.delimiter).some((directory) => fs.existsSync(path.join(directory, command)));
  });
  const serviceManager = options.serviceManager || detectServiceManager({ platform, commandAvailable, files: options.files });
  const packageManager = options.packageManager === undefined
    ? detectPackageManager({ platform, commandAvailable, osRelease })
    : options.packageManager;
  const distro = osRelease.ID || (platform === 'darwin' ? 'macos' : platform);
  return {
    platform,
    architecture,
    distro,
    distroLike: osRelease.ID_LIKE || '',
    serviceManager,
    packageManager,
    serviceSupport: ['systemd', 'openrc', 'launchd'].includes(serviceManager),
    automaticUpdates: ['systemd', 'launchd'].includes(serviceManager),
  };
}

function parseMajorVersion(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(version || '').trim());
  return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : null;
}

function nodeVersionSupported(version, minimum = 22) {
  const parsed = parseMajorVersion(version);
  return Boolean(parsed && parsed.major >= minimum);
}

function packageInstallCommand(packageManager, { base = true, buildTools = true } = {}) {
  const commands = {
    pacman: ['pacman', '--needed', '-S', ...(base ? ['nodejs', 'npm', 'git'] : []), ...(buildTools ? ['base-devel', 'python', 'pkgconf'] : [])],
    'apt-get': ['apt-get', 'install', '-y', ...(base ? ['nodejs', 'npm', 'git'] : []), ...(buildTools ? ['build-essential', 'python3', 'pkg-config'] : [])],
    dnf: ['dnf', 'install', '-y', ...(base ? ['nodejs', 'npm', 'git'] : []), ...(buildTools ? ['gcc-c++', 'make', 'python3', 'pkgconf-pkg-config'] : [])],
    emerge: ['emerge', '--ask', ...(base ? ['net-libs/nodejs', 'dev-vcs/git'] : []), ...(buildTools ? ['sys-devel/gcc', 'sys-devel/make', 'dev-lang/python', 'virtual/pkgconfig'] : [])],
    apk: ['apk', 'add', ...(base ? ['nodejs', 'npm', 'git'] : []), ...(buildTools ? ['build-base', 'python3', 'pkgconf'] : [])],
    zypper: ['zypper', '--non-interactive', 'install', ...(base ? ['nodejs', 'npm', 'git'] : []), ...(buildTools ? ['gcc-c++', 'make', 'python3', 'pkg-config'] : [])],
    brew: ['brew', 'install', ...(base ? ['node', 'git'] : []), ...(buildTools ? ['python', 'pkg-config'] : [])],
  };
  return commands[packageManager] || null;
}

function systemdQuote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`;
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function defaultPaths(home, env = process.env) {
  return {
    configDir: path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'domain'),
    dataDir: path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'domain'),
    stateDir: path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'domain'),
    binDir: path.join(env.XDG_BIN_HOME || path.join(home, '.local', 'bin')),
  };
}

module.exports = {
  defaultPaths,
  detectPackageManager,
  detectPlatform,
  detectServiceManager,
  nodeVersionSupported,
  normalizeArchitecture,
  packageInstallCommand,
  parseMajorVersion,
  parseOsRelease,
  shellQuote,
  systemdQuote,
};
