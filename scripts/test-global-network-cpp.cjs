'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'elawamy-network-cpp-'));
const compiler = process.env.CXX || 'g++';
const output = path.join(temp, process.platform === 'win32' ? 'network-test.exe' : 'network-test');
const args = [
  '-std=c++20', '-Wall', '-Wextra', '-Wpedantic',
  path.join(root, 'cpp/global-network/core.cpp'),
  path.join(root, 'cpp/global-network/test.cpp'),
  '-o', output
];

try {
  const build = spawnSync(compiler, args, { encoding: 'utf8', timeout: 30000, shell: false });
  if (build.error) throw build.error;
  if (build.status !== 0) throw new Error(build.stderr || build.stdout || 'C++ compilation failed.');

  const run = spawnSync(output, [], { encoding: 'utf8', timeout: 10000, shell: false });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stderr || run.stdout || 'C++ tests failed.');
  process.stdout.write(run.stdout);
} catch (error) {
  console.error('Global network C++ test failed:', error.message || error);
  process.exitCode = 1;
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
