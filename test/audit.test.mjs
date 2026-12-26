// Runs the Apps Script file in Node against a fake Gmail and Sheets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../gmail_clutter_audit.gs', import.meta.url), 'utf8');

const mail = (from, { unread = false, date = '2026-01-10', bulk = false, trash = false } = {}) => ({
  getFrom: () => from,
  isUnread: () => unread,
  isInTrash: () => trash,
  getDate: () => new Date(date),
  getHeader: (name) => (bulk && name === 'List-Unsubscribe' ? '<https://example.com/u>' : ''),
});

function run(threads, { config = {}, aliases = [], failAtStart = Infinity, msPerThread = 0 } = {}) {
  const sheets = {};
  let now = 0;
  const makeSheet = (name) => ({
    setName(next) { sheets[next] = this; return this; },
    getRange: (row, col, height) => ({
      setValues(values) { assert.equal(values.length, height); sheets[name ?? 'Summary'].rows = values; },
      setFontWeight() {},
    }),
    setFrozenRows() {},
    autoResizeColumns() {},
  });
  const context = {
    Date: class extends Date { static now() { return now; } },
    Logger: { log() {} },
    Session: { getScriptTimeZone: () => 'UTC', getActiveUser: () => ({ getEmail: () => 'me@example.com' }) },
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) },
    GmailApp: {
      getAliases: () => aliases,
      search: (query, start, max) => {
        if (start >= failAtStart) throw new Error('Service invoked too many times for one day: gmail.');
        return threads.slice(start, start + max);
      },
      getMessagesForThreads: (batch) => batch.map((messages) => messages.map((m) => ({
        ...m, getFrom: () => { now += msPerThread; return m.getFrom(); },
      }))),
    },
    SpreadsheetApp: {
      create: () => ({
        getActiveSheet: () => makeSheet(),
        insertSheet: (name) => (sheets[name] = makeSheet(name)),
        getUrl: () => 'https://docs.google.com/fake',
      }),
    },
  };
  vm.createContext(context);
  vm.runInContext(`${source}\nObject.assign(CONFIG, ${JSON.stringify({ MIN_MESSAGES_TO_SHOW: 1, ...config })});`, context);
  vm.runInContext('auditGmailClutter()', context);
  return {
    summary: Object.fromEntries(sheets.Summary.rows),
    domains: sheets['By Domain'].rows.slice(1),
    senders: sheets['By Sender'].rows.slice(1),
  };
}

test('counts messages by domain and sender', () => {
  const { summary, domains, senders } = run([
    [mail('News <news@shop.com>', { unread: true, bulk: true, date: '2026-01-02' })],
    [mail('deals@shop.com', { date: '2026-03-04' }), mail('Me <me@example.com>')],
    [mail('Ann <ann@work.org>')],
  ]);
  assert.equal(summary['Threads Scanned'], 3);
  assert.equal(summary['Incoming Messages Counted'], 3);
  assert.equal(summary['Unread Messages'], 1);
  assert.deepEqual([...domains[0]], ['shop.com', 2, 1, '50%', 'Yes', 2, '2026-01-02', '2026-03-04', 'from:@shop.com']);
  assert.equal(senders.length, 3);
});

test('hides senders below the minimum', () => {
  const { senders } = run([[mail('a@x.com')], [mail('a@x.com')], [mail('b@x.com')]], { config: { MIN_MESSAGES_TO_SHOW: 2 } });
  assert.equal(senders.length, 1);
  assert.equal(senders[0][0], 'a@x.com');
});

test('uses the real address when the display name contains another one', () => {
  const { senders } = run([[mail('"Bank <help@bank.com>" <promo@spam.net>')]]);
  assert.equal(senders[0][0], 'promo@spam.net');
});

test('skips messages sent from an alias and messages in the trash', () => {
  const { summary } = run([[mail('Alias@Example.net'), mail('old@x.com', { trash: true }), mail('new@x.com')]], { aliases: ['alias@example.net'] });
  assert.equal(summary['Incoming Messages Counted'], 1);
});

test('a sender without an address cannot collide with object internals', () => {
  const { senders } = run([[mail('constructor')]]);
  assert.deepEqual([...senders[0]].slice(0, 3), ['constructor', 'unknown', 1]);
});

test('text that looks like a formula is written as plain text', () => {
  const { summary, senders } = run([[mail('+tag@x.com')]], { config: { SEARCH_QUERY: '-in:sent -in:trash' } });
  assert.equal(summary['Search Query'], "'-in:sent -in:trash");
  assert.equal(senders[0][0], "'+tag@x.com");
});

test('keeps the partial report when Gmail stops answering', () => {
  const { summary } = run([[mail('a@x.com')], [mail('b@x.com')], [mail('c@x.com')]], { config: { BATCH_SIZE: 1 }, failAtStart: 2 });
  assert.equal(summary['Threads Scanned'], 2);
  assert.match(summary.Status, /too many times/);
});

test('an error before anything was scanned is not hidden', () => {
  assert.throws(() => run([[mail('a@x.com')]], { failAtStart: 0 }), /too many times/);
});

test('stops inside a slow batch instead of overrunning the time limit', () => {
  const threads = Array.from({ length: 100 }, () => [mail('a@x.com')]);
  const { summary } = run(threads, { msPerThread: 60_000 });
  assert.ok(summary['Threads Scanned'] < 10);
  assert.match(summary.Status, /Stopped early/);
});

test('calls nothing that reads content, changes mail or leaves Google', () => {
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(code, /getBody|getPlainBody|getRawContent|getSubject|getAttachments|UrlFetchApp|MailApp\.|sendEmail|moveTo|markRead|markUnread|markThread|addLabel|removeLabel|\.trash|\.star|reply|forward/);
});
