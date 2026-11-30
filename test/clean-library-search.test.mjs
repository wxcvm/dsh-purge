import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
function filterSource(component, start) {
  const from = client.indexOf(start, client.indexOf(component));
  const end = client.indexOf('let list;', from);
  assert.ok(from >= 0 && end > from);
  return client.slice(from, end);
}
const ruleFilter = new Function('st', 'libraryQuery', filterSource('function RulesSection()', 'const allRules =') + 'return visibleRules;');
const skillFilter = new Function('st', 'libraryQuery', 'libraryValidity', filterSource('function SkillsSection()', 'const allSkills =') + 'return visibleSkills;');
test('rule search is case insensitive, matches target, and handles loading', () => {
  const rules = [{id:'alpha',name:'Alpha',target:'AGENTS.md'}, {id:'beta',name:'Beta',target:'CLAUDE.md'}];
  assert.deepEqual(ruleFilter({rules}, ' ALPHA '), [rules[0]]);
  assert.deepEqual(ruleFilter({rules}, 'claude'), [rules[1]]);
  assert.deepEqual(ruleFilter({rules}, 'missing'), []);
  assert.deepEqual(ruleFilter(null, ''), []);
  assert.equal(rules.length, 2);
});
test('skill filters intersect search and local format status without changing data', () => {
  const skills = [{id:'alpha',description:'First',valid:true}, {id:'beta',description:'Second',valid:false}];
  assert.deepEqual(skillFilter({skills}, 'second', 'all'), [skills[1]]);
  assert.deepEqual(skillFilter({skills}, '', 'valid'), [skills[0]]);
  assert.deepEqual(skillFilter({skills}, '', 'invalid'), [skills[1]]);
  assert.deepEqual(skillFilter({skills}, 'alpha', 'invalid'), []);
  assert.deepEqual(skillFilter(null, '', 'all'), []);
  assert.equal(skills.length, 2);
});

function mockPage(name, endMarker, initial) {
  const start = client.indexOf('function ' + name + '()');
  const end = client.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start);
  const state = [];
  let index = 0;
  const deps = {
    h: (tag, props, ...children) => ({tag, props: props || {}, children: children.flat(Infinity)}),
    useT: () => key => key,
    useRef: current => ({current}),
    useState: value => {
      const i = index++;
      if (!(i in state)) state[i] = i in initial ? initial[i] : value;
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useCallback: fn => fn, useEffect: () => {}, Btn: 'Btn', noticeNode: () => null,
    formatSize: String, TARGETS: ['AGENTS.md', 'CLAUDE.md'],
    hostText: (t, key) => t(key), hostSurfaceOf: () => 'desktop',
    ruleLabel: rule => rule.name || rule.id,
    window: {confirm: () => false}
  };
  const render = new Function(...Object.keys(deps), client.slice(start,end) + '\nreturn ' + name + ';')(...Object.values(deps));
  const flatten = node => node && typeof node === 'object' && node.tag ? [node, ...node.children.flatMap(flatten)] : [];
  return () => { index = 0; return flatten(render()); };
}
const nav = (nodes, label) => nodes.find(node => node.tag === 'Btn' && node.children.includes(label));
const visible = (nodes, cls) => nodes.find(node => node.props.className === cls && node.props.hidden === false);
test('rule library and local views switch without clearing editor draft', () => {
  const render = mockPage('RulesSection', 'function skillUiAllowed(', {
    0: {rules: [], cwd: '/example', cwd_candidates: []}, 1: 'sample', 4: 'original draft'
  });
  let nodes = render();
  assert.equal(nav(nodes, 'library.ruleLibrary').props['aria-pressed'], true);
  const editor = nodes.find(node => node.tag === 'textarea' && node.props.key === 'body');
  editor.props.onChange({target: {value: 'edited draft'}});
  nav(nodes, 'library.localRules').props.onClick();
  nodes = render();
  assert.equal(nav(nodes, 'library.localRules').props['aria-pressed'], true);
  assert.ok(nodes.some(node => node.tag === 'details' && node.props.hidden === false));
  nav(nodes, 'library.ruleLibrary').props.onClick();
  nodes = render();
  assert.equal(nodes.find(node => node.tag === 'textarea' && node.props.key === 'body').props.value, 'edited draft');
});
test('skill browse, detail and import switch while retaining draft', () => {
  const render = mockPage('SkillsSection', 'function reopenAfterRestart()', {
    0: true, 4: {skills: []}, 5: 'sample', 7: 'original draft'
  });
  let nodes = render();
  assert.ok(visible(nodes, 'dshp-rulelist'));
  nav(nodes, 'library.skillDetail').props.onClick();
  nodes = render();
  assert.ok(visible(nodes, 'dshp-editor'));
  nodes.find(node => node.tag === 'textarea' && node.props.key === 'body').props.onChange({target: {value: 'edited draft'}});
  nav(nodes, 'library.skillImport').props.onClick();
  nodes = render();
  assert.ok(visible(nodes, 'dshp-create'));
  assert.equal(visible(nodes, 'dshp-rulelist'), undefined);
  nav(nodes, 'library.skillDetail').props.onClick();
  nodes = render();
  assert.equal(nodes.find(node => node.tag === 'textarea' && node.props.key === 'body').props.value, 'edited draft');
  nav(nodes, 'library.skillBrowse').props.onClick();
  assert.ok(visible(render(), 'dshp-rulelist'));
});

test('skill host loading, incompatible host and error have visible recovery UI', () => {
  for (const [initial, label] of [
    [{0:null}, 'library.loading'],
    [{0:false}, 'library.unsupported'],
    [{0:null,4:{ok:false,skills:[]}}, 'library.unavailable']
  ]) {
    const render = mockPage('SkillsSection', 'function reopenAfterRestart()', initial);
    const nodes = render();
    assert.ok(nodes.some(node => node.props.role === 'status' && node.children.includes(label)));
    assert.equal(typeof nav(nodes, 'library.refresh').props.onClick, 'function');
  }
});
test('rule and skill list use independent native detail and delete controls', () => {
  const fixtures = [
    ['RulesSection','function skillUiAllowed(',{0:{rules:[{id:'sample',name:'Sample',target:'AGENTS.md',size:12}],cwd_candidates:[]}}],
    ['SkillsSection','function reopenAfterRestart()',{0:true,4:{skills:[{id:'sample',description:'Sample',valid:true,size:12}]}}]
  ];
  for (const [name,end,initial] of fixtures) {
    const nodes = mockPage(name,end,initial)();
    const card = nodes.find(node => node.props.className === 'dshp-ruleitem');
    assert.ok(card);
    assert.equal(card.props.role, undefined);
    assert.equal(card.props.onKeyDown, undefined);
    assert.ok(card.children.some(node => node.tag === 'button' && node.props.type === 'button'));
    assert.ok(nav(nodes, 'delete'));
  }
});

test('dirty rule and skill editor refuses to replace draft when confirmation is cancelled', () => {
  const fixtures = [
    ['RulesSection','function skillUiAllowed(',{0:{rules:[{id:'other',name:'Other',target:'AGENTS.md',size:12}],cwd_candidates:[]},1:'sample',4:'original draft'}],
    ['SkillsSection','function reopenAfterRestart()',{0:true,4:{skills:[{id:'other',description:'Other',valid:true,size:12}]},5:'sample',7:'original draft'}]
  ];
  for (const [name,end,initial] of fixtures) {
    const render = mockPage(name,end,initial);
    let nodes = render();
    if (name === 'SkillsSection') {
      nav(nodes,'library.skillDetail').props.onClick();
      nodes = render();
    }
    nodes.find(node => node.tag === 'textarea' && node.props.key === 'body').props.onChange({target:{value:'unsaved draft'}});
    nodes = render();
    assert.ok(nodes.some(node => node.props.role === 'status' && node.children.includes('library.unsaved')));
    if (name === 'SkillsSection') {
      nav(nodes,'library.skillBrowse').props.onClick();
      nodes = render();
    }
    nodes.find(node => node.tag === 'button' && node.props.className.includes('dshp-rule-main')).props.onClick();
    nodes = render();
    assert.equal(nodes.find(node => node.tag === 'textarea' && node.props.key === 'body').props.value,'unsaved draft');
  }
});
test('failed list read is distinct from an empty successful list', () => {
  const fixtures = [
    ['RulesSection','function skillUiAllowed(',{0:{ok:false,rules:[],cwd_candidates:[]}}],
    ['SkillsSection','function reopenAfterRestart()',{0:true,4:{ok:false,skills:[]}}]
  ];
  for (const [name,end,initial] of fixtures) {
    const nodes = mockPage(name,end,initial)();
    assert.ok(nodes.some(node => node.props.role === 'status' && node.children.includes('library.readFailed')));
  }
});

test('delayed server list reads cannot replace the initialized editor', async () => {
  const start = client.indexOf('const loadOwnServers = useCallback(');
  const end = client.indexOf('const loadAll = useCallback(', start);
  assert.ok(start >= 0 && end > start);
  const seeded = {current:false}, ticket = {current:0}, pending = [];
  let value = '', saved = null, loaded = false, failed = false;
  const load = new Function('useCallback','ownSeeded','ownReadTicket','setOwnReadError','apiJson','setOwnServers','setOwnSavedContent','setOwnLoaded',
    client.slice(start,end) + 'return loadOwnServers;')(
      fn => fn, seeded, ticket, next => {failed=next;},
      () => new Promise(resolve => pending.push(resolve)), next => {value=next;}, next => {saved=next;}, next => {loaded=next;});
  const settle = async () => {await Promise.resolve(); await Promise.resolve();};
  load(); load();
  pending[1]({ok:true,content:'server.example.com'});
  await settle();
  assert.equal(loaded,true);
  value = 'edited draft';
  pending[0]({ok:true,content:'stale list'});
  await settle();
  load();
  assert.equal(pending.length,2);
  assert.equal(value,'edited draft');
  assert.equal(saved,'server.example.com');
  assert.equal(failed,false);
});

test('server preview preserves line references and excludes comments and empty lines', () => {
  const start = client.indexOf('const ownPreviewRows =');
  const end = client.indexOf(';',start);
  assert.ok(start >= 0 && end > start);
  const preview = new Function('ownServers',client.slice(start,end+1)+'return ownPreviewRows;');
  assert.deepEqual(preview('# comment\r\n\r\n  server.example.com  \r\nlocalhost\r\n'),[
    {text:'server.example.com',line:3},{text:'localhost',line:4}
  ]);
  assert.deepEqual(preview('  # comment\n  '),[]);
});
