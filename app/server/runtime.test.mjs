import test from 'node:test';
import assert from 'node:assert/strict';
import { autoAllowed } from './runtime.mjs';

test('autoAllowed: theo chế độ, nghiêm ngặt luôn thắng, sửa file chỉ trong project', () => {
  const s = (auto, strict = false) => ({ auto, strict, projectPath: '/p/game' });
  assert.equal(autoAllowed(s('off'), 'Bash', { command: 'ls' }), false);
  assert.equal(autoAllowed(s('all'), 'Bash', { command: 'ls' }), true);
  assert.equal(autoAllowed(s('all', true), 'Bash', { command: 'ls' }), false);
  assert.equal(autoAllowed(s('all'), 'AskUserQuestion', {}), false);
  assert.equal(autoAllowed(s('edits'), 'Write', { file_path: '/p/game/design/gdd.md' }), true);
  assert.equal(autoAllowed(s('edits'), 'Edit', { file_path: 'src/a.js' }), true);
  assert.equal(autoAllowed(s('edits'), 'Write', { file_path: '/p/game2/x.md' }), false);
  assert.equal(autoAllowed(s('edits'), 'Write', { file_path: '/p/game/../../etc/x' }), false);
  assert.equal(autoAllowed(s('edits'), 'Bash', { command: 'rm -rf /' }), false);
});
