import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parkAgent, unparkAgent, isParked, parkedChildren, parkedCount, clearParked,
  resetParked, statusParksSlot, PARKING_STATUSES,
} from '../lib/redteam/slot-state.js';
import { withReservationUsage } from '../lib/redteam/agent-reservations.js';

test('park / unpark are idempotent and scoped per root session', () => {
  resetParked();
  assert.equal(parkAgent('root-a', 'child-1'), true);
  assert.equal(parkAgent('root-a', 'child-1'), false, 'second park is a no-op');
  assert.equal(parkAgent('root-b', 'child-2'), true);

  assert.equal(isParked('root-a', 'child-1'), true);
  assert.equal(isParked('root-b', 'child-1'), false, 'roots do not leak into each other');
  assert.deepEqual(parkedChildren('root-a'), ['child-1']);
  assert.equal(parkedCount('root-a'), 1);

  assert.equal(unparkAgent('root-a', 'child-1'), true);
  assert.equal(unparkAgent('root-a', 'child-1'), false);
  assert.equal(parkedCount('root-a'), 0);
  assert.equal(parkedCount('root-b'), 1, 'other root untouched');
  resetParked();
});

test('missing ids never throw and never park', () => {
  resetParked();
  assert.equal(parkAgent(undefined, 'x'), false);
  assert.equal(parkAgent('root', null), false);
  assert.equal(isParked(undefined, undefined), false);
  assert.deepEqual(parkedChildren(undefined), []);
  assert.equal(clearParked(undefined), 0);
});

test('clearParked drops the whole root and reports how many were parked', () => {
  resetParked();
  parkAgent('root', 'a');
  parkAgent('root', 'b');
  assert.equal(clearParked('root'), 2);
  assert.equal(parkedCount('root'), 0);
});

test('only waiting and blocked release a slot', () => {
  assert.deepEqual([...PARKING_STATUSES], ['waiting', 'blocked']);
  for (const status of ['waiting', 'blocked', ' WAITING ', 'Blocked']) {
    assert.equal(statusParksSlot(status), true, status);
  }
  for (const status of ['ready', 'failed', 'interrupted', 'done', '', undefined, null]) {
    assert.equal(statusParksSlot(status), false, String(status));
  }
});

test('a parked child frees a slot in the usage view', () => {
  resetParked();
  const book = {
    list: () => [
      { key: 'k1', childId: 'child-1', runId: 'run-1' },
      { key: 'k2', childId: 'child-2', runId: 'run-2' },
      { key: 'k3', childId: 'child-3', runId: 'run-3' },
    ],
    handoffs: () => [],
    handoffStorage: () => 'memory',
  };
  const status = {
    max: 3,
    available: true,
    per_root: [{ owner: 'root', used: 3, running_ids: ['child-1', 'child-2', 'child-3'], available: true }],
  };

  const before = withReservationUsage(status, book);
  assert.equal(before.per_root[0].occupied, 3);
  assert.equal(before.per_root[0].free, 0, 'full before parking');
  assert.equal(before.per_root[0].parked, 0);

  parkAgent('root', 'child-2');
  const after = withReservationUsage(status, book);
  assert.equal(after.per_root[0].occupied, 2, 'parked child no longer occupies');
  assert.equal(after.per_root[0].free, 1, 'one slot is dispatchable again');
  assert.equal(after.per_root[0].parked, 1);

  unparkAgent('root', 'child-2');
  assert.equal(withReservationUsage(status, book).per_root[0].free, 0, 'unpark restores the slot');
  resetParked();
});

test('occupied never goes negative when more children are parked than observed', () => {
  resetParked();
  const book = { list: () => [], handoffs: () => [], handoffStorage: () => 'memory' };
  const status = { max: 3, available: true, per_root: [{ owner: 'root', used: 0, running_ids: [], available: true }] };
  parkAgent('root', 'ghost-1');
  parkAgent('root', 'ghost-2');
  const view = withReservationUsage(status, book);
  assert.equal(view.per_root[0].occupied, 0);
  assert.equal(view.per_root[0].free, 3);
  resetParked();
});
