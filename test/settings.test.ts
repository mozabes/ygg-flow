import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS } from '../nodes/catalog.ts';
import { GROUPED } from '../src/ui/inspector/groups.ts';
import { dragStep } from '../src/ui/inspector/panel/drag.ts';

test('the groups of settings have every setting of their node, once', () => {
  for (const [kind, keys] of GROUPED)
    assert.deepEqual(
      [...keys].sort(),
      KINDS.get(kind)!
        .settings.map((it) => it.key)
        .sort(),
      kind,
    );
});

test('a drag goes as fast as its range asks for', () => {
  assert.equal(dragStep({ first: 0.25, min: 0, max: 1, step: 0.01 }), 0.02);
  assert.equal(dragStep({ first: 1, min: 0, max: 999, step: 1 }), 1);
  assert.equal(dragStep({ first: 1000, min: 1, max: 200_000, step: 1 }), 50);
  assert.equal(dragStep({ first: 4, min: 0.1, max: 50, step: 0.01 }), 0.2);
  assert.equal(dragStep({ first: 0, min: 0, max: 0.1, step: 0.0005 }), 0.0005);
});
