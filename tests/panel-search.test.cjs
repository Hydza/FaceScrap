// Run the shipped settings search against a small DOM model. The fixtures
// represent both searchable cards and searchable rows inside ordinary cards.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

class Element {
  constructor(text = '', { search = false, classes = [], page } = {}) {
    this.text = text;
    this.search = search;
    this.hidden = false;
    this.children = [];
    this.dataset = page == null ? {} : { page };
    this.classList = { contains: name => classes.includes(name) };
    this.previousElementSibling = null;
  }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(' '); }
  append(child) { child.previousElementSibling = this.children.at(-1) ?? null; this.children.push(child); return child; }
  matches(selector) {
    if (selector === '[data-search]') return this.search;
    return selector.startsWith('.') && this.classList.contains(selector.slice(1));
  }
  hasAttribute(name) { return name === 'data-search' && this.search; }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [child, ...child.descendants()]).filter(child => child.matches(selector));
  }
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
}
function harness() {
  const general = new Element('', { classes: ['set-page'], page: 'general' });
  const keys = new Element('', { classes: ['set-page'], page: 'keys' });
  const pages = [general, keys];
  const fields = {
    'set-search': { value: '' },
    'set-search-empty': { hidden: true },
    'settings-footer': { hidden: false }
  };
  const document = { querySelectorAll: selector => pages.flatMap(page => [page, ...page.descendants()]).filter(element => element.matches(selector)) };
  const source = fs.readFileSync(path.join(__dirname, '..', 'sidepanel', 'sidepanel.js'), 'utf8');
  const start = source.indexOf('  function fold(text)');
  const end = source.indexOf('  var SEGMENTS =', start);
  assert.ok(start >= 0 && end > start, 'settings search module boundaries exist');
  const context = vm.createContext({ document, HTMLElement: Element, byId: id => fields[id], page: 'general' });
  vm.runInContext(source.slice(start, end), context);
  const card = (parent, text = '', searchable = false) => {
    const heading = parent.append(new Element('Settings category', { classes: ['set-label'] }));
    const element = parent.append(new Element(text, { classes: ['set-card'], search: searchable }));
    return { element, heading };
  };
  return { general, keys, fields, card,
    row: (parent, text) => parent.append(new Element(text, { search: true })),
    search(query) { fields['set-search'].value = query; context.applySearch(); }
  };
}
test('settings search: the matching global shortcut guide is visible across settings pages', () => {
  const h = harness();
  const guide = h.card(h.keys, 'While browsing: Alt+Shift+D. chrome://extensions/shortcuts', true);
  h.search('chrome://extensions/shortcuts');
  assert.equal(h.keys.hidden, false);
  assert.equal(guide.element.hidden, false);
  assert.equal(guide.heading.hidden, false);
  assert.equal(h.fields['set-search-empty'].hidden, true);
});
test('settings search: a nonmatching guide is hidden while a matching row remains visible', () => {
  const h = harness();
  const guide = h.card(h.keys, 'Global shortcut', true);
  const group = h.card(h.general);
  const row = h.row(group.element, 'Minimum resolution');
  h.search('resolution');
  assert.equal(guide.element.hidden, true);
  assert.equal(guide.heading.hidden, true);
  assert.equal(group.element.hidden, false);
  assert.equal(row.hidden, false);
  assert.equal(h.fields['set-search-empty'].hidden, true);
});
test('settings search: mixed rows show only matches without hiding their card', () => {
  const h = harness();
  const group = h.card(h.general);
  const match = h.row(group.element, 'Direct download');
  const other = h.row(group.element, 'Preferred language');
  h.search('download');
  assert.equal(group.element.hidden, false);
  assert.equal(group.heading.hidden, false);
  assert.equal(match.hidden, false);
  assert.equal(other.hidden, true);
});
test('settings search: clearing a query restores rows and the selected settings page', () => {
  const h = harness();
  const group = h.card(h.general);
  const first = h.row(group.element, 'Download quality');
  const second = h.row(group.element, 'Theme');
  const guide = h.card(h.keys, 'Global shortcut', true);
  h.search('no-such-setting');
  h.search('   ');
  assert.equal(h.general.hidden, false);
  assert.equal(h.keys.hidden, true);
  assert.equal(group.element.hidden, false);
  assert.equal(guide.element.hidden, false);
  assert.equal(first.hidden, false);
  assert.equal(second.hidden, false);
  assert.equal(h.fields['settings-footer'].hidden, false);
  assert.equal(h.fields['set-search-empty'].hidden, true);
});
test('settings search: no matches hide cards and expose the empty result message', () => {
  const h = harness();
  const group = h.card(h.general);
  const row = h.row(group.element, 'Theme');
  const guide = h.card(h.keys, 'Global shortcut', true);
  h.search('no-such-setting');
  assert.equal(group.element.hidden, true);
  assert.equal(guide.element.hidden, true);
  assert.equal(row.hidden, true);
  assert.equal(h.fields['set-search-empty'].hidden, false);
  assert.equal(h.fields['settings-footer'].hidden, true);
});
test('settings search: localized accented labels match a plain case-insensitive query', () => {
  const h = harness();
  const group = h.card(h.general);
  const row = h.row(group.element, 'Resolución mínima');
  h.search('RESOLUCION');
  assert.equal(row.hidden, false);
  assert.equal(group.element.hidden, false);
  assert.equal(h.fields['set-search-empty'].hidden, true);
});
