import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const start = client.indexOf('function ownServerDraftEntry(');
const end = client.indexOf('function PurgifySection(', start);
assert.ok(start >= 0 && end > start);
const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat() });
const Btn = Symbol('button');
const instantiate = useState => new Function('h', 'useState', 'Btn',
  client.slice(start, end) + 'return { ownServerDraftEntry, OwnServersView };')(h, useState, Btn);
const { ownServerDraftEntry } = instantiate(() => { throw new Error('unexpected hook'); });

function editor(initial, options = {}) {
  let content = initial, cursor = 0, saves = 0;
  const state = [];
  const { OwnServersView } = instantiate(value => {
    const i = cursor++;
    if (!(i in state)) state[i] = value;
    return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
  });
  const flatten = node => node && typeof node === 'object'
    ? [node, ...node.children.flatMap(flatten)] : [];
  const render = () => {
    cursor = 0;
    const rows = content.split(/\r\n|\n|\r/).map((line, i) => ({ text: line.trim(), line: i + 1 }))
      .filter(row => row.text && !row.text.startsWith('#'));
    return flatten(OwnServersView({ t: k => k, content, saved: initial, loaded: true,
      busy: false, rows, onLoad() {}, onChange(v) { content = v; }, onSave() { saves++; }, ...options }));
  };
  const button = key => render().find(n => n.tag === Btn && n.children[0] === key);
  const change = (index, value) => render().filter(n => n.tag === 'input')[index].props.onChange({ target: { value } });
  return { render, button, change, content: () => content, saves: () => saves };
}

test('simple SSH destination paste is local text parsing, not command execution', () => {
  assert.equal(ownServerDraftEntry(' ssh root@2001:db8::1 '), 'root@2001:db8::1');
  assert.equal(ownServerDraftEntry('host.example.com'), 'host.example.com');
  for (const input of ['ssh -p 2222 root@example.com', 'ssh root@example.com; whoami', '# note', '']) {
    assert.equal(ownServerDraftEntry(input), '');
  }
});

test('inventory add, edit and remove change drafts while retaining comments', () => {
  const e = editor('# note\r\nhost.example.com\r\n');
  assert.equal(e.button('own.save').props.disabled, true);
  e.change(0, 'ssh root@2001:db8::1');
  e.button('own.add').props.onClick();
  assert.match(e.content(), /root@2001:db8::1\n$/);
  e.button('own.edit').props.onClick();
  assert.equal(e.button('own.save').props.disabled, true);
  e.change(2, 'new.example.com');
  e.button('own.applyDraft').props.onClick();
  assert.equal(e.content(), '# note\nnew.example.com\nroot@2001:db8::1\n');
  e.button('own.remove').props.onClick();
  assert.equal(e.content(), '# note\nroot@2001:db8::1\n');
  assert.equal(e.saves(), 0);
  e.button('own.save').props.onClick();
  assert.equal(e.saves(), 1);
});

test('search is case insensitive and busy or unread lists cannot be saved', () => {
  const e = editor('alpha.example.com\nbeta.example.com\n');
  e.change(1, ' BETA ');
  const rows = e.render().filter(n => n.props.className === 'dshp-own-item');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].children[0].children[0].children[0], 'beta.example.com');
  assert.equal(editor('', { loaded: false }).button('own.save').props.disabled, true);
  assert.equal(editor('', { busy: true }).button('own.add').props.disabled, true);
});

test('server view is independent and patch children stay mounted behind it', () => {
  assert.match(client, /const patchView = h\("section", \{ className: "dshp-panel", "aria-label": t\("purge.title"\), hidden: section === "servers"/);
  assert.match(client, /className: "dshp-clean-subpane", hidden: section !== "servers" \}, ownServerView\(\)/);
  assert.match(client, /\.dshp-own-servers\{display:grid;/);
});
