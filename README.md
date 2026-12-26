# Gmail Clutter Audit

A Google Apps Script that shows who is filling your Gmail inbox. It runs in your own Google account, counts messages by domain and sender, and saves the result as a private Google Sheet. It does not change your mail.

## Privacy

The whole tool is one file, [`gmail_clutter_audit.gs`](./gmail_clutter_audit.gs). Read it before you run it.

- **It reads:** the sender, unread and trash status, date and `List-Unsubscribe` header of each message, plus your own addresses so it can skip mail you sent.
- **It does not read:** message bodies, subjects or attachments.
- **It does not change anything:** no labelling, archiving, moving or deleting.
- **It sends nothing outside Google:** the only output is a Sheet in your own Drive.

**Google will ask for more access than the script uses.** Apps Script's Gmail service has one permission, full access to your mail, so the consent screen says the script can read, send and delete email. The limits above come from the code, not from the permission. Check the code, and [remove the access](#remove-access-when-you-are-done) when you finish.

## Setup

1. Open [script.google.com](https://script.google.com) while signed in to the Gmail account you want to audit.
2. Click **New project** and delete the placeholder code in `Code.gs`.
3. Paste in the full contents of [`gmail_clutter_audit.gs`](./gmail_clutter_audit.gs).
4. Rename the project to `Gmail Clutter Audit` and save it.
5. Select **`auditGmailClutter`** in the function list and click **Run**.
6. The first time, click **Review permissions** and choose your account. Google warns that the app is not verified, because it is your own private script. Click **Advanced**, then **Go to Gmail Clutter Audit (unsafe)**, then **Allow**.
7. Wait for the run to finish. This can take up to about five minutes for a large inbox. The link to your report is in the **Execution log**, and the Sheet is in your Google Drive.

## The report

| Tab | Shows |
| --- | --- |
| **Summary** | Threads scanned, messages counted, unread and newsletter totals, runtime, and whether the scan finished or stopped early |
| **By Domain** | Messages per domain, most first: unread share, newsletter flag, number of senders, date range and a Gmail search to paste |
| **By Sender** | The same for each sender address |

To clean up, copy a search such as `from:@example.com` into Gmail, then unsubscribe, archive or delete there yourself.

## Options

Edit the `CONFIG` block at the top of the script.

| Option | Default | Description |
| --- | --- | --- |
| `SEARCH_QUERY` | `'in:inbox'` | Any Gmail search. Try `'in:inbox is:unread'` or `'-in:sent -in:drafts -in:trash'`. |
| `MAX_THREADS` | `2000` | Most threads to scan in one run. |
| `BATCH_SIZE` | `100` | Threads fetched at a time. |
| `MAX_RUNTIME_MS` | `270000` | Stops at 4.5 minutes, before Google's 6-minute limit. |
| `MIN_MESSAGES_TO_SHOW` | `2` | Hides senders with fewer messages. Use `1` to show everyone. |

## Limits

- Google allows [20,000 Gmail reads a day](https://developers.google.com/apps-script/guides/services/quotas) on a personal account. If you reach the limit during a scan, you still get a report of what was counted, and the Summary tab says it is partial.
- The newsletter flag depends on the `List-Unsubscribe` header, so bulk mail without that header is not flagged.
- Counts cover every message in a matching thread, not only the message that matched the search.

## Remove access when you are done

Delete the project at [script.google.com](https://script.google.com), then remove its access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Development

The tests run the script against a fake Gmail and need only Node.js 22 or newer:

```bash
node --test
```
