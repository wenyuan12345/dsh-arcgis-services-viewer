import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readJsonFile, writeJsonFile } from '../server/json-file.js';

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-json-file-'));
  return {
    dir,
    file: path.join(dir, 'config.json'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function readRaw(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

test('json-file: 从有效备份恢复会修复主文件并保留好备份', () => {
  const { file, cleanup } = tempFile();
  const warn = console.warn;
  console.warn = () => {};
  try {
    writeJsonFile(file, { v: 1 }, { backup: false });
    writeJsonFile(file, { v: 2 });
    assert.deepEqual(readRaw(file), { v: 2 });
    assert.deepEqual(readRaw(`${file}.bak`), { v: 1 });

    fs.writeFileSync(file, '{broken', 'utf8');
    assert.deepEqual(readJsonFile(file, { fallback: { v: 0 } }), { v: 1 });
    // Main file is self-healed from the backup; the backup stays intact.
    assert.deepEqual(readRaw(file), { v: 1 });
    assert.deepEqual(readRaw(`${file}.bak`), { v: 1 });

    // Writing after recovery must not copy corrupt content into .bak.
    writeJsonFile(file, { v: 3 });
    assert.deepEqual(readRaw(file), { v: 3 });
    assert.deepEqual(readRaw(`${file}.bak`), { v: 1 });
  } finally {
    console.warn = warn;
    cleanup();
  }
});

test('json-file: 直接覆盖损坏主文件不会用坏内容覆盖有效备份', () => {
  const { file, cleanup } = tempFile();
  try {
    writeJsonFile(file, { v: 1 }, { backup: false });
    writeJsonFile(file, { v: 2 });
    assert.deepEqual(readRaw(`${file}.bak`), { v: 1 });

    fs.writeFileSync(file, '{broken', 'utf8');
    writeJsonFile(file, { v: 9 });
    assert.deepEqual(readRaw(file), { v: 9 });
    assert.deepEqual(readRaw(`${file}.bak`), { v: 1 });
  } finally {
    cleanup();
  }
});

test('json-file: 主备都损坏时回退默认值或按需抛错', () => {
  const { file, cleanup } = tempFile();
  const warn = console.warn;
  console.warn = () => {};
  try {
    fs.writeFileSync(file, '{broken', 'utf8');
    fs.writeFileSync(`${file}.bak`, 'not-json', 'utf8');
    assert.deepEqual(readJsonFile(file, { fallback: { ok: false } }), { ok: false });
    assert.throws(() => readJsonFile(file, { throwOnError: true }), SyntaxError);
    assert.deepEqual(readJsonFile(path.join(path.dirname(file), 'missing.json'), { fallback: 7 }), 7);
  } finally {
    console.warn = warn;
    cleanup();
  }
});
