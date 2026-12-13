// The command line: the workspace a grounded agent reads, and arguments taken only as documented.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { parse } from '../src/cli.js';

test('cli: the root is --root, else JIRAFFE_ROOT, else Claudestrator\'s workspace', () => {
  const a = parse(['serve', '--embed'], { CLAUDESTRATOR_WORKSPACE: '/ws' });
  assert.ok(typeof a !== 'string');
  assert.deepEqual([a.root, a.embed], [path.resolve('/ws'), true]);
  const b = parse(['--root', '/r', '--port', '4100', '--no-open'], { JIRAFFE_ROOT: '/j', CLAUDESTRATOR_WORKSPACE: '/ws' });
  assert.ok(typeof b !== 'string');
  assert.deepEqual([b.root, b.port, b.open], [path.resolve('/r'), 4100, false]);
  assert.match(String(parse(['--port', 'x'], {})), /port/);
  assert.match(String(parse(['--bogus'], {})), /unknown argument/);
});
