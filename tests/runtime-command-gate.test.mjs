import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandGate } from '../runtime-template/runtime/command-gate.js';

const selfWindow = { name: 'self' };
const parentWindow = { name: 'parent' };
const otherWindow = { name: 'other' };

test('command-gate: 嵌入模式只接受父窗口 + 指定 origin + 正确 token', () => {
  const gate = createCommandGate({
    embedded: true,
    token: 'tok-123',
    parentOrigin: 'http://localhost:3000',
    selfWindow,
    parentWindow,
  });
  assert.equal(gate.embedded, true);
  assert.equal(gate.canPost(), true);
  assert.equal(gate.targetOrigin(), 'http://localhost:3000');
  const msg = { source: 'dsh-arcgis-shell', type: 'cmd', token: 'tok-123' };
  assert.equal(
    gate.isAllowed({ source: parentWindow, origin: 'http://localhost:3000' }, msg),
    true
  );
  assert.equal(
    gate.isAllowed({ source: otherWindow, origin: 'http://localhost:3000' }, msg),
    false
  );
  assert.equal(
    gate.isAllowed({ source: parentWindow, origin: 'http://localhost:3001' }, msg),
    false
  );
  assert.equal(
    gate.isAllowed({ source: parentWindow, origin: 'http://localhost:3000' }, { ...msg, token: 'wrong' }),
    false
  );
  assert.equal(
    gate.isAllowed({ source: parentWindow, origin: 'http://localhost:3000' }, { ...msg, token: '' }),
    false
  );
  assert.equal(
    gate.isAllowed({ source: parentWindow, origin: 'http://localhost:3000' }, { ...msg, token: undefined }),
    false
  );
});

test('command-gate: 非法/缺失 parentOrigin 或 token 时既不放行命令也不外发消息', () => {
  for (const parentOrigin of [
    '',
    'null',
    'javascript:alert(1)',
    'http://localhost:3000/',
    'http://localhost:3000/path',
    'file:///C:/index.html',
  ]) {
    const gate = createCommandGate({
      embedded: true,
      token: 'tok-123',
      parentOrigin,
      selfWindow,
      parentWindow,
    });
    assert.equal(gate.parentOrigin, '');
    assert.equal(gate.canPost(), false);
    assert.equal(gate.targetOrigin(), '');
    assert.equal(
      gate.isAllowed(
        { source: parentWindow, origin: 'http://localhost:3000' },
        { token: 'tok-123' }
      ),
      false
    );
  }

  const noToken = createCommandGate({
    embedded: true,
    token: '',
    parentOrigin: 'http://localhost:3000',
    selfWindow,
    parentWindow,
  });
  assert.equal(noToken.canPost(), false);
  assert.equal(noToken.targetOrigin(), 'http://localhost:3000');
  assert.equal(
    noToken.isAllowed(
      { source: parentWindow, origin: 'http://localhost:3000' },
      { token: '' }
    ),
    false
  );
});

test('command-gate: 顶层调试模式只接受自身窗口消息且不需要 token', () => {
  const gate = createCommandGate({
    embedded: false,
    token: 'ignored',
    parentOrigin: '',
    selfWindow,
    parentWindow: selfWindow,
  });
  assert.equal(gate.embedded, false);
  assert.equal(gate.canPost(), true);
  assert.equal(gate.targetOrigin(), '');
  assert.equal(gate.isAllowed({ source: selfWindow, origin: 'file://' }, { token: '' }), true);
  assert.equal(gate.isAllowed({ source: selfWindow, origin: 'null' }, {}), true);
  assert.equal(gate.isAllowed({ source: otherWindow, origin: 'null' }, {}), false);
  assert.equal(gate.isAllowed({}, {}), false);
});
