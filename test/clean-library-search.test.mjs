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
