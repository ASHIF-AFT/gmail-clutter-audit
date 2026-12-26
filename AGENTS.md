# Gmail Clutter Audit Agent Guide

One Google Apps Script file, `gmail_clutter_audit.gs`, that users paste into script.google.com. This repository is public.

## Rules

- Keep it one file with no dependencies, so a user can read all of it before running it.
- Never read bodies, subjects or attachments, never change mail, and never send data outside Google. A test checks for these calls.
- If the script reads anything new, update the comment at the top of the file and the Privacy section of `README.md` in the same change.
- Write text to Sheets through `writeTable_`, which stops a sender address from running as a formula.
- Never commit a report, a filter file, a real email address or other personal data.

## Done means

`node --test` passes. For changes to Gmail or Sheets calls, also run the script once in a real account, because the tests use fakes.
