'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const root = path.join(__dirname, '..');
const deploymentFiles = [
  'deploy/prepare-release.sh',
  'deploy/domain-deploy.sh',
  'deploy/install-atlas.sh',
  'deploy/remove-atlas.sh',
];

test('deployment shell scripts parse and preserve the validation and locking gates', () => {
  for (const relativePath of deploymentFiles) {
    const result = spawnSync('bash', ['-n', path.join(root, relativePath)], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${relativePath}: ${result.stderr}`);
  }

  const prepare = fs.readFileSync(path.join(root, deploymentFiles[0]), 'utf8');
  const deploy = fs.readFileSync(path.join(root, deploymentFiles[1]), 'utf8');
  const timer = fs.readFileSync(path.join(root, 'deploy/domain-deploy.timer'), 'utf8');
  const service = fs.readFileSync(path.join(root, 'deploy/domain-deploy.service'), 'utf8');

  assert.match(prepare, /git -C "\$REPO" archive/);
  assert.match(prepare, /npm ci/);
  assert.match(prepare, /npm test/);
  assert.match(prepare, /npm run check/);
  assert.match(prepare, /run_validation/);
  assert.match(deploy, /flock -n/);
  assert.match(deploy, /runuser -u aren/);
  assert.match(deploy, /systemctl restart domain\.service/);
  assert.match(deploy, /restoring the previous service target/);
  assert.match(deploy, /if \[\[ -L "\$ROOT\/current" \]\]/);
  assert.match(deploy, /_SYSTEMD_INVOCATION_ID=/);
  assert.match(timer, /OnUnitActiveSec=60s/);
  assert.match(service, /TimeoutStartSec=30min/);
  assert.doesNotMatch(deploy, /DISCORD_TOKEN|TOKEN=/);
});
