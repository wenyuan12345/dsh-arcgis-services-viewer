import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../index.js';

test('tool timing: 每个工具调用记录总耗时和运行时等待耗时', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-arcgis-timing-'));
  const oldWorkspace = process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
  const oldContext = process.env.NODE_TEST_CONTEXT;
  const oldTiming = process.env.DSH_ARCGIS_TIMING;
  const originalLog = console.log;
  const logs = [];
  process.env.DSH_ARCGIS_VIEWER_WORKSPACE = dir;
  delete process.env.NODE_TEST_CONTEXT;
  delete process.env.DSH_ARCGIS_TIMING;
  console.log = (...args) => logs.push(args.join(' '));
  try {
    const tools = [];
    const ctx = {
      effect(fn) {
        fn();
      },
      tools: {
        register(definition) {
          tools.push(definition);
        },
      },
      inject(_deps, fn) {
        fn({
          webServer: { register: () => () => {} },
          systemPrompt: { section: () => () => {} },
          effect(callback) {
            callback();
          },
        });
      },
    };
    apply(ctx);
    const ping = tools.find((tool) => tool.name === 'arcgis_ping');
    assert.ok(ping);
    const result = await ping.execute({}, { agent: { id: 'timing-session' } });
    assert.equal(result.ok, true);
    const line = logs.find((entry) => entry.startsWith('[dsh-arcgis] tool=arcgis_ping'));
    assert.ok(line, '应输出工具耗时日志');
    assert.match(line, /totalMs=\d+/);
    assert.match(line, /waitRuntimeMs=0/);
  } finally {
    console.log = originalLog;
    if (oldWorkspace === undefined) delete process.env.DSH_ARCGIS_VIEWER_WORKSPACE;
    else process.env.DSH_ARCGIS_VIEWER_WORKSPACE = oldWorkspace;
    if (oldContext === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = oldContext;
    if (oldTiming === undefined) delete process.env.DSH_ARCGIS_TIMING;
    else process.env.DSH_ARCGIS_TIMING = oldTiming;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
