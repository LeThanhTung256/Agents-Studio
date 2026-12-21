import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TZ = 'Asia/Ho_Chi_Minh'; // trước khi tạo Date đầu tiên
const { timeLeft, resetShort, resetFull } = await import('../renderer/src/usageTime.js');

const now = new Date('2026-12-21T10:00:00+07:00').getTime(); // thứ 2
const at = (s) => new Date(s + '+07:00').toISOString();

test('timeLeft', () => {
  assert.equal(timeLeft(at('2026-12-21T12:15:00'), now), 'còn 2 giờ 15 phút');
  assert.equal(timeLeft(at('2026-12-21T12:00:00'), now), 'còn 2 giờ');
  assert.equal(timeLeft(at('2026-12-21T10:45:00'), now), 'còn 45 phút');
  assert.equal(timeLeft(at('2026-12-24T14:00:00'), now), 'còn 3 ngày 4 giờ');
  assert.equal(timeLeft(null, now), null);
  assert.equal(timeLeft(at('2026-12-21T09:00:00'), now), null);
  assert.equal(timeLeft('rác', now), null);
});

test('resetShort', () => {
  assert.equal(resetShort(at('2026-12-21T23:40:00'), now), '23:40');
  assert.equal(resetShort(at('2026-12-22T01:05:00'), now), 'T3 01:05');
  assert.equal(resetShort(at('2026-12-24T09:00:00'), now), 'T5 09:00');
  assert.equal(resetShort(at('2026-12-28T09:00:00'), now), 'T2 09:00 28/12');
  assert.equal(resetShort(null, now), null);
  assert.equal(resetShort(at('2026-12-21T09:00:00'), now), null);
});

test('resetFull', () => {
  assert.equal(resetFull(at('2026-12-24T09:00:00')), 'T5, 24/12 09:00');
  assert.equal(resetFull(null), null);
});
