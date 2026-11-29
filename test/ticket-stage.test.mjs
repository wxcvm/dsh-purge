import test from 'node:test';
import assert from 'node:assert/strict';
import {
  taskStage, parseNeeds, hasUnfinishedDependency, boardBySession,
  stageLabel, stageTone, STAGE_RANK, PERSON_STAGES,
} from '../lib/redteam/ticket-stage.js';

test('finished work items end the stage regardless of reports', () => {
  for (const status of ['done', 'dropped', 'completed', 'deleted']) {
    assert.equal(taskStage({ task: { status }, report: { status: 'waiting' } }).stage, 'ended', status);
  }
});

test('an unacknowledged report decides the person stage', () => {
  const cases = [
    ['waiting', 'person/answer'],
    ['blocked', 'person/blocked'],
    ['failed', 'person/failed'],
    ['ready', 'person/review'],
  ];
  for (const [status, stage] of cases) {
    const out = taskStage({ task: { status: 'running' }, report: { status } });
    assert.equal(out.stage, stage, status);
  }
});

test('needs and blocked_reason travel with the person stage', () => {
  const out = taskStage({
    task: { status: 'running' },
    report: { status: 'waiting', needs: '["FOFA key","VPS"]', blocked_reason: '缺 key' },
  });
  assert.equal(out.stage, 'person/answer');
  assert.deepEqual(out.needs, ['FOFA key', 'VPS']);
  assert.equal(out.reason, '缺 key');
});

test('an acknowledged report no longer holds the stage', () => {
  const out = taskStage({
    task: { status: 'running' },
    report: { status: 'waiting', acknowledged_at: '2026-11-29T00:00:00Z' },
  });
  assert.equal(out.stage, 'working', 'acknowledged waiting falls back to running');
});

test('a dropped report parks the task as idle', () => {
  assert.equal(taskStage({ task: { status: 'running' }, report: { status: 'dropped' } }).stage, 'idle');
});

test('stale in-progress work becomes person/blocked with a minute count', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const out = taskStage({
    task: { status: 'running' },
    report: { status: 'progress', created_at: '2026-11-29T11:30:00Z' },
    staleMs: 20 * 60 * 1000,
    now,
  });
  assert.equal(out.stage, 'person/blocked');
  assert.match(out.reason, /30 分钟没有新回报/);
});

test('fresh in-progress work is working, and without a report it is queued', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  assert.equal(taskStage({ task: { status: 'running' }, report: { status: 'progress' }, now, staleMs: 60000 }).stage, 'working');
  assert.equal(taskStage({ task: { status: 'running' }, now, staleMs: 60000 }).stage, 'queued');
});

test('pending work waits for unfinished dependencies', () => {
  const tasks = [
    { id: 1, status: 'running' },
    { id: 2, status: 'queued', blockedBy: [1] },
    { id: 3, status: 'queued', blockedBy: [9] },
    { id: 4, status: 'queued', blockedBy: [] },
  ];
  assert.equal(taskStage({ task: tasks[1], tasks }).stage, 'queued');
  assert.equal(taskStage({ task: tasks[1], tasks }).reason, '等待前置任务');
  assert.equal(taskStage({ task: tasks[2], tasks }).stage, 'queued', 'unknown dependency counts as unfinished');
  assert.equal(taskStage({ task: tasks[3], tasks }).stage, 'idle');
  assert.equal(hasUnfinishedDependency({ blockedBy: [] }, tasks), false);
});

test('our work-item vocabulary maps onto host task vocabulary', () => {
  assert.equal(taskStage({ task: { status: 'queued' } }).stage, 'idle');
  assert.equal(taskStage({ task: { status: 'running' }, report: { status: 'progress' } }).stage, 'working');
  assert.equal(taskStage({ task: { status: 'done' } }).stage, 'ended');
  assert.equal(taskStage({ task: { status: 'dropped' } }).stage, 'ended');
});

test('parseNeeds accepts arrays, JSON strings, junk and empty', () => {
  assert.deepEqual(parseNeeds(['a']), ['a']);
  assert.deepEqual(parseNeeds('["a","b"]'), ['a', 'b']);
  assert.deepEqual(parseNeeds('{"a":1}'), [], 'object is not a needs list');
  assert.deepEqual(parseNeeds('not json'), []);
  assert.deepEqual(parseNeeds(''), []);
  assert.deepEqual(parseNeeds(null), []);
});

test('boardBySession keeps the most urgent stage per owner', () => {
  const tasks = [
    { id: 1, ownerId: 's1', status: 'running' },
    { id: 2, ownerId: 's1', status: 'running' },
    { id: 3, ownerId: 's2', status: 'running' },
  ];
  const reports = new Map([
    ['s1', { status: 'blocked', blocked_reason: '缺 VPS' }],
    ['s2', { status: 'progress' }],
    ['s3', { status: 'waiting' }],
  ]);
  const board = boardBySession(tasks, reports);
  assert.equal(board.get('s1').stage, 'person/blocked', 'blocked outranks working');
  assert.equal(board.get('s2').stage, 'working');
  assert.equal(board.get('s3').stage, 'person/answer', 'report-only sessions still appear');
  assert.equal(board.get('s3').task, null);
});

test('stage labels and tones cover every stage', () => {
  for (const stage of Object.keys(STAGE_RANK)) {
    assert.equal(typeof stageLabel(stage), 'string');
    assert.ok(stageLabel(stage).length > 0, stage);
    assert.ok(['done', 'live', 'wait', 'quiet'].includes(stageTone(stage)), stage);
  }
  assert.deepEqual([...PERSON_STAGES], ['person/answer', 'person/review', 'person/blocked', 'person/failed']);
  assert.equal(stageLabel('nonsense'), '未接入');
});
