import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STALL_MINUTES, taskIdentity, clockConfig, sweepStalled, stalledTasks,
  claimedAt, startClock, resetStalled,
} from '../lib/redteam/orchestrator-clock.js';

const MIN = 60 * 1000;

test('task identity is root-scoped', () => {
  assert.equal(taskIdentity('root-a', 7), 'root-a\u00007');
  assert.equal(taskIdentity({ root: 'root-a', id: 7 }), 'root-a\u00007');
  assert.equal(taskIdentity({ rootId: 'root-b', id: 7 }), 'root-b\u00007');
  assert.equal(taskIdentity(null, 7), '7');
  assert.notEqual(taskIdentity('root-a', 7), taskIdentity('root-b', 7), 'same id in two roots is two tasks');
});

test('clock config defaults, clamps and disables', () => {
  assert.deepEqual(clockConfig({}), { minutes: DEFAULT_STALL_MINUTES, enabled: true });
  assert.deepEqual(clockConfig({ stallMinutes: 5 }), { minutes: 5, enabled: true });
  assert.deepEqual(clockConfig({ stallMinutes: 0 }), { minutes: 0, enabled: false });
  assert.deepEqual(clockConfig({ stallMinutes: -3 }), { minutes: 0, enabled: false });
  assert.deepEqual(clockConfig({ stallMinutes: 'abc' }), { minutes: 0, enabled: false });
  assert.deepEqual(clockConfig({ stallMinutes: 9999 }), { minutes: 240, enabled: true });
  assert.deepEqual(clockConfig({ stallMinutes: 0.4 }), { minutes: 1, enabled: true });
});

test('sweep records the first observation and forgets tasks that left the snapshot', () => {
  resetStalled();
  const config = clockConfig({ stallMinutes: 20 });
  const tasks = [{ id: 1, root: 'r', status: 'running' }];

  sweepStalled(tasks, config, 1000);
  assert.equal(claimedAt('r', 1), 1000);

  sweepStalled(tasks, config, 5000);
  assert.equal(claimedAt('r', 1), 1000, 'first observation is kept, not refreshed');

  sweepStalled([], config, 9000);
  assert.ok(Number.isNaN(claimedAt('r', 1)), 'task missing from a complete snapshot is dropped');
});

test('a report clears the stall clock', () => {
  resetStalled();
  const config = clockConfig({ stallMinutes: 20 });
  sweepStalled([{ id: 1, root: 'r', status: 'running' }], config, 1000);
  assert.equal(claimedAt('r', 1), 1000);

  sweepStalled([{ id: 1, root: 'r', status: 'running', reportAt: 2000 }], config, 3000);
  assert.ok(Number.isNaN(claimedAt('r', 1)), 'a task with a report is not stalled');
});

test('our work-item vocabulary counts as in progress', () => {
  resetStalled();
  const config = clockConfig({ stallMinutes: 20 });
  const tasks = [
    { id: 1, root: 'r', status: 'running' },
    { id: 2, root: 'r', status: 'waiting' },
    { id: 3, root: 'r', status: 'done' },
    { id: 4, root: 'r', status: 'queued' },
  ];
  sweepStalled(tasks, config, 1000);
  assert.equal(claimedAt('r', 1), 1000);
  assert.equal(claimedAt('r', 2), 1000);
  assert.ok(Number.isNaN(claimedAt('r', 3)), 'done is not in progress');
  assert.ok(Number.isNaN(claimedAt('r', 4)), 'queued is not in progress');
});

test('stalledTasks reports only past the threshold, with minutes', () => {
  resetStalled();
  const config = clockConfig({ stallMinutes: 20 });
  const tasks = [{ id: 1, root: 'r', status: 'running' }];
  sweepStalled(tasks, config, 0);

  assert.deepEqual(stalledTasks(tasks, config, 10 * MIN), [], 'under threshold');
  const hit = stalledTasks(tasks, config, 25 * MIN);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].id, '1');
  assert.equal(hit[0].minutes, 25);

  assert.deepEqual(stalledTasks(tasks, clockConfig({ stallMinutes: 0 }), 99 * MIN), [], 'disabled clock reports nothing');
});

test('a disabled clock clears its ledger', () => {
  resetStalled();
  sweepStalled([{ id: 1, root: 'r', status: 'running' }], clockConfig({ stallMinutes: 20 }), 1000);
  assert.equal(claimedAt('r', 1), 1000);
  sweepStalled([{ id: 1, root: 'r', status: 'running' }], clockConfig({ stallMinutes: 0 }), 2000);
  assert.ok(Number.isNaN(claimedAt('r', 1)));
});

test('startClock is a singleton and dispose clears state', () => {
  resetStalled();
  const collect = () => [{ id: 1, root: 'r', status: 'running' }];
  const first = startClock(null, collect, () => clockConfig({ stallMinutes: 20 }));
  const second = startClock(null, collect, () => clockConfig({ stallMinutes: 20 }));
  assert.equal(first, second, 'only one timer per process');
  first();
  assert.ok(Number.isNaN(claimedAt('r', 1)), 'dispose clears the ledger');
  const third = startClock(null, collect, () => clockConfig({ stallMinutes: 20 }));
  assert.notEqual(third, first, 'a new timer can be started after dispose');
  third();
});
