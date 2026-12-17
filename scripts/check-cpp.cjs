'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPOSITORY_ROOT = path.resolve(__dirname, '..');
const CPP_ROOT = path.join(REPOSITORY_ROOT, 'cpp');
const CPP_SOURCES = new Set(['.cpp', '.cc', '.cxx']);
const CPP_HEADERS = new Set(['.h', '.hh', '.hpp', '.hxx']);
const SUPPORTED_STANDARDS = new Set(['c++17', 'c++20', 'c++23']);
const CPP_STANDARD = SUPPORTED_STANDARDS.has(process.env.ELAWAMY_CPP_STANDARD)
  ? process.env.ELAWAMY_CPP_STANDARD
  : 'c++20';
const COMPILER = process.env.CXX || 'g++';
const EXCLUDED_DIRECTORIES = new Set(['.git', 'build', 'dist', 'vendor', 'node_modules', 'coverage']);

function collectCppFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  const visit = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRECTORIES.has(entry.name.toLowerCase())) visit(absolute);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (CPP_SOURCES.has(extension) || CPP_HEADERS.has(extension)) files.push(absolute);
    }
  };
  visit(directory);
  return files.sort();
}

function compilerArguments(sourceFile, includeDirectories = []) {
  return [
    '-std=' + CPP_STANDARD,
    '-Wall',
    '-Wextra',
    '-Wpedantic',
    '-fsyntax-only',
    ...[...new Set(includeDirectories)].flatMap(directory => ['-I', directory]),
    sourceFile
  ];
}

function runCompiler(sourceFile, includeDirectories, description) {
  const result = spawnSync(COMPILER, compilerArguments(sourceFile, includeDirectories), {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 1024 * 1024,
    shell: false
  });
  if (result.error) {
    throw new Error('تعذر تشغيل مترجم C++ (' + COMPILER + '): ' + result.error.message);
  }
  if (result.status !== 0) {
    const details = String(result.stderr || result.stdout || '').trim().slice(0, 6000);
    throw new Error('فشل فحص C++ للملف ' + description + (details ? ':\n' + details : ''));
  }
}

function runSelfTest(tempRoot) {
  const fixture = path.join(tempRoot, 'elawamy-cpp-toolchain-self-test.cpp');
  fs.writeFileSync(fixture, [
    '#include <memory>',
    '#include <string>',
    '#include <vector>',
    'int main() {',
    '  auto values = std::make_unique<std::vector<std::string>>(2, "elawamy");',
    '  return values->at(0) == "elawamy" ? 0 : 1;',
    '}',
    ''
  ].join('\n'), 'utf8');
  runCompiler(fixture, [], 'compiler self-test');
  console.log('C++ compiler self-test passed (' + COMPILER + ', ' + CPP_STANDARD + ', syntax-only).');
}

function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'elawamy-cpp-check-'));
  try {
    if (process.argv.includes('--self-test')) runSelfTest(tempRoot);

    const files = collectCppFiles(CPP_ROOT);
    if (!files.length) {
      console.log('No C++ source/header files found in cpp/; future C++ additions will be checked automatically.');
      return;
    }

    const includeDirectories = [CPP_ROOT, ...files.map(file => path.dirname(file))];
    const sourceFiles = files.filter(file => CPP_SOURCES.has(path.extname(file).toLowerCase()));
    const headerFiles = files.filter(file => CPP_HEADERS.has(path.extname(file).toLowerCase()));

    for (const file of sourceFiles) {
      runCompiler(file, includeDirectories, path.relative(REPOSITORY_ROOT, file));
    }

    for (const header of headerFiles) {
      const includeUnit = path.join(tempRoot, 'header-check.cpp');
      fs.writeFileSync(includeUnit, '#include ' + JSON.stringify(header) + '\n', 'utf8');
      runCompiler(includeUnit, includeDirectories, path.relative(REPOSITORY_ROOT, header));
    }

    console.log(
      'C++ syntax checks passed: ' + sourceFiles.length + ' source file(s), ' +
      headerFiles.length + ' header file(s), standard ' + CPP_STANDARD + '.'
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
