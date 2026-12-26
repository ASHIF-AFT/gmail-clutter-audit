/**
 * Gmail Clutter Audit: counts who fills your inbox and writes a Google Sheet.
 *
 * Reads ONLY: From address, unread and trash status, date, the List-Unsubscribe
 * header, and your own addresses (to skip mail you sent).
 * NEVER reads email bodies, subjects, or attachments.
 * NEVER modifies, labels, archives, or deletes any emails.
 */

const CONFIG = {
  // What to audit:
  //   'in:inbox'                       -> Current Inbox only (default)
  //   'in:inbox is:unread'             -> Unread Inbox clutter only
  //   '-in:sent -in:drafts -in:trash'  -> Entire mailbox (excluding Sent/Drafts/Trash)
  SEARCH_QUERY: 'in:inbox',

  // Max threads to scan in one run (increase if you want deeper history)
  MAX_THREADS: 2000,

  // Threads fetched per batch (100 is fast and safe for Apps Script quotas)
  BATCH_SIZE: 100,

  // Stop gracefully before Google's 6-minute execution limit (4.5 minutes)
  MAX_RUNTIME_MS: 4.5 * 60 * 1000,

  // Only show domains/senders with at least this many messages (set to 1 to see all)
  MIN_MESSAGES_TO_SHOW: 2,
};

function auditGmailClutter() {
  const startTime = Date.now();
  const tz = Session.getScriptTimeZone();

  const myEmails = getMyEmails_();

  // No prototype, so a sender named "constructor" is an ordinary key
  const domainStats = Object.create(null);
  const senderStats = Object.create(null);

  let threadsScanned = 0;
  let messagesCounted = 0;
  let totalUnread = 0;
  let totalNewsletterMsgs = 0;
  let stoppedReason = 'Completed all matching threads';

  try {
    scan:
    for (let start = 0; start < CONFIG.MAX_THREADS; start += CONFIG.BATCH_SIZE) {
      const batchLimit = Math.min(CONFIG.BATCH_SIZE, CONFIG.MAX_THREADS - start);
      const threads = GmailApp.search(CONFIG.SEARCH_QUERY, start, batchLimit);
      if (threads.length === 0) {
        break;
      }

      for (const messages of GmailApp.getMessagesForThreads(threads)) {
        // Checked per thread, because one batch of long threads can take minutes
        if (Date.now() - startTime > CONFIG.MAX_RUNTIME_MS) {
          stoppedReason = 'Stopped early to stay within Apps Script 6-minute limit';
          break scan;
        }

        for (const msg of messages) {
          const sender = extractEmail_(msg.getFrom());

          // Skip your own replies, and deleted messages in a thread that is still in the inbox
          if (myEmails.includes(sender) || msg.isInTrash()) {
            continue;
          }

          const domain = sender.includes('@') ? sender.split('@')[1] : 'unknown';
          const isUnread = msg.isUnread();
          const date = msg.getDate();
          const hasUnsubscribe = Boolean(msg.getHeader('List-Unsubscribe'));

          messagesCounted++;
          if (isUnread) totalUnread++;
          if (hasUnsubscribe) totalNewsletterMsgs++;

          recordStat_(domainStats, domain, sender, isUnread, date, hasUnsubscribe);
          recordStat_(senderStats, sender, domain, isUnread, date, hasUnsubscribe);
        }
        threadsScanned++;
      }

      if (threads.length < batchLimit) {
        break;
      }
      if (start + batchLimit >= CONFIG.MAX_THREADS) {
        stoppedReason = `Reached MAX_THREADS cap (${CONFIG.MAX_THREADS})`;
      }
    }
  } catch (e) {
    // Usually the daily Gmail quota. Keep what was counted instead of losing the report.
    if (threadsScanned === 0) throw e;
    stoppedReason = `Stopped early, partial report: ${e.message}`;
  }

  const timestamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm');
  const ss = SpreadsheetApp.create(`Gmail Clutter Audit (${timestamp})`);

  // 1. Summary tab
  const summarySheet = ss.getActiveSheet().setName('Summary');
  const elapsedSec = Math.round((Date.now() - startTime) / 1000);
  const summaryRows = [
    ['Metric', 'Value'],
    ['Scan Timestamp', timestamp],
    ['Search Query', CONFIG.SEARCH_QUERY],
    ['Status', stoppedReason],
    ['Runtime (seconds)', elapsedSec],
    ['Threads Scanned', threadsScanned],
    ['Incoming Messages Counted', messagesCounted],
    ['Unread Messages', totalUnread],
    ['Newsletter / Bulk Messages (List-Unsubscribe)', totalNewsletterMsgs],
    ['Unique Domains Found', Object.keys(domainStats).length],
    ['Unique Senders Found', Object.keys(senderStats).length],
  ];
  writeTable_(summarySheet, summaryRows);

  // 2. By Domain tab
  const domainSheet = ss.insertSheet('By Domain');
  const domainHeader = [
    'Domain',
    'Total Messages',
    'Unread',
    'Unread %',
    'Newsletter / Bulk?',
    'Unique Senders',
    'Oldest Date',
    'Newest Date',
    'Gmail Search Query',
  ];
  const domainRows = Object.keys(domainStats)
    .map((domain) => domainStats[domain])
    .filter((s) => s.count >= CONFIG.MIN_MESSAGES_TO_SHOW)
    .sort((a, b) => b.count - a.count)
    .map((s) => [
      s.key,
      s.count,
      s.unread,
      `${Math.round((s.unread / s.count) * 100)}%`,
      s.newsletterCount > 0 ? 'Yes' : 'No',
      Object.keys(s.related).length,
      Utilities.formatDate(s.oldest, tz, 'yyyy-MM-dd'),
      Utilities.formatDate(s.newest, tz, 'yyyy-MM-dd'),
      `from:@${s.key}`,
    ]);
  writeTable_(domainSheet, [domainHeader, ...domainRows]);

  // 3. By Sender tab
  const senderSheet = ss.insertSheet('By Sender');
  const senderHeader = [
    'Sender Email',
    'Domain',
    'Total Messages',
    'Unread',
    'Unread %',
    'Newsletter / Bulk?',
    'Oldest Date',
    'Newest Date',
    'Gmail Search Query',
  ];
  const senderRows = Object.keys(senderStats)
    .map((sender) => senderStats[sender])
    .filter((s) => s.count >= CONFIG.MIN_MESSAGES_TO_SHOW)
    .sort((a, b) => b.count - a.count)
    .map((s) => [
      s.key,
      Object.keys(s.related)[0] || 'unknown',
      s.count,
      s.unread,
      `${Math.round((s.unread / s.count) * 100)}%`,
      s.newsletterCount > 0 ? 'Yes' : 'No',
      Utilities.formatDate(s.oldest, tz, 'yyyy-MM-dd'),
      Utilities.formatDate(s.newest, tz, 'yyyy-MM-dd'),
      `from:${s.key}`,
    ]);
  writeTable_(senderSheet, [senderHeader, ...senderRows]);

  Logger.log('Audit complete!');
  Logger.log('Open your private report here: ' + ss.getUrl());
}

function getMyEmails_() {
  const emails = [];
  try {
    emails.push(Session.getActiveUser().getEmail());
  } catch (e) {
    // Ignore if unavailable
  }
  try {
    emails.push(...GmailApp.getAliases());
  } catch (e) {
    // Ignore if unavailable
  }
  return emails.filter(Boolean).map((email) => email.toLowerCase());
}

function recordStat_(map, key, relatedKey, isUnread, date, hasUnsubscribe) {
  if (!map[key]) {
    map[key] = {
      key,
      count: 0,
      unread: 0,
      newsletterCount: 0,
      related: Object.create(null),
      oldest: date,
      newest: date,
    };
  }
  const entry = map[key];
  entry.count++;
  if (isUnread) entry.unread++;
  if (hasUnsubscribe) entry.newsletterCount++;
  entry.related[relatedKey] = true;
  if (date < entry.oldest) entry.oldest = date;
  if (date > entry.newest) entry.newest = date;
}

function extractEmail_(fromHeader) {
  if (!fromHeader) return 'unknown';
  // The real address is the last <...>; a display name can contain a fake one
  const angleMatch = fromHeader.match(/<([^<>]+)>[^<>]*$/);
  const candidate = (angleMatch ? angleMatch[1] : fromHeader).trim().toLowerCase();
  const emailMatch = candidate.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  if (emailMatch) return emailMatch[0].toLowerCase();
  return candidate || 'unknown';
}

function writeTable_(sheet, rows) {
  if (!rows || rows.length === 0) return;
  sheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows.map((row) => row.map(plainText_)));
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  sheet.autoResizeColumns(1, rows[0].length);
}

// A leading apostrophe stops Sheets from running text such as "=..." or "-in:sent" as a formula
function plainText_(value) {
  return typeof value === 'string' && /^[=+\-@]/.test(value) ? `'${value}` : value;
}
