import test from 'node:test';
import assert from 'node:assert/strict';
import { hostContinuationAvailable, HOST_CONTINUABLE_FAILURE_CODES } from '../lib/continue-retry.js';

function failedTurn({ source = { kind: 'user' }, content = [{ type: 'text', text: '继续' }], code = 'SERVER', kind = 'error', lastMessage = 'attempt' } = {}) {
  return [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'step/start', seq: 2, data: { turn: 1, step: 1 } },
    { type: 'user/message', seq: 3, surfaceOp: 'append', data: { content, source } },
    { type: 'assistant/attempt', seq: 4, data: {} },
    { type: 'step/end', seq: 5, data: {} },
    ...(lastMessage === 'assistant' ? [{ type: 'assistant/message', seq: 6, surfaceOp: 'append', data: { content: [] } }] : []),
    { type: 'turn/end', seq: 7, data: { turn: 1, reason: { kind, ...(kind === 'error' ? { error: { code } } : {}) } } },
  ];
}

test('host continuation: admitted human turn ending with a continuable error is native-continuable', () => {
  for (const code of HOST_CONTINUABLE_FAILURE_CODES) {
    assert.equal(hostContinuationAvailable(failedTurn({ code })), true, code);
  }
});

test('host continuation: a plugin (dsh-purge) sourced continue does not satisfy admitted', () => {
  // This is the regression: purge manual continue sends source.kind=dsh-purge + text, so the host's
  // conversationContinuation projection never counts the turn; after another failure the host-native
  // 「继续生成」 button is gone. The client must defer to the host when nativeContinue is true.
  const events = failedTurn({ source: { kind: 'dsh-purge', form: 'notice', summary: 'continue' } });
  assert.equal(hostContinuationAvailable(events), false);
});

test('host continuation: empty retry message counts as admitted', () => {
  const events = failedTurn({ source: { kind: 'retry' }, content: [] });
  assert.equal(hostContinuationAvailable(events), true);
});

test('host continuation: non-continuable code, completed turn, and cleared failed attempt are not native-continuable', () => {
  assert.equal(hostContinuationAvailable(failedTurn({ code: 'ABORTED' })), false);
  assert.equal(hostContinuationAvailable(failedTurn({ kind: 'completed' })), false);
  assert.equal(hostContinuationAvailable(failedTurn({ lastMessage: 'assistant' })), false);
});

test('host continuation: later successful attempt before turn end clears the failed-attempt flag', () => {
  const events = [
    { type: 'turn/start', seq: 1, data: {} },
    { type: 'user/message', seq: 2, surfaceOp: 'append', data: { content: [{ type: 'text', text: 'hi' }], source: { kind: 'user' } } },
    { type: 'assistant/attempt', seq: 3, data: {} },
    { type: 'step/start', seq: 4, data: {} },
    { type: 'assistant/message', seq: 5, surfaceOp: 'append', data: { content: [] } },
    { type: 'turn/end', seq: 6, data: { reason: { kind: 'error', error: { code: 'SERVER' } } } },
  ];
  assert.equal(hostContinuationAvailable(events), false);
});

test('host continuation: no events or malformed events are tolerated', () => {
  assert.equal(hostContinuationAvailable(null), false);
  assert.equal(hostContinuationAvailable([null, {}]), false);
});