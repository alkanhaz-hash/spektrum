# Three-chapter English seed collection

## Current brief

The user's latest request supersedes the earlier ten-chapter English-book brief:
one original English book for each of the ten previously authorized seed author
accounts, with **exactly three chapters per book**. Retain the earlier chapter
length requirement of **500–600 words**. These are new books, not translations or
extensions of the Turkish books.

Only the original seed accounts are in scope. The `Author source` field references
an existing first-collection story whose verified seed receipt identifies the
intended author. It is not permission to choose a current user by registration
order, name, profile search, or total account count. No account identifiers or
personal data belong in these public editorial files.

## Publication status

**Local editorial drafts only. No new books or chapters have been written to
Firestore by this package.** The validator/exporter intentionally has no database,
network, credential, or write-to-production capability.

Before any publication:

1. Re-read the original completed seed receipt and verify the ten distinct,
   consented author accounts and each source-story assignment.
2. Confirm current account eligibility and English language, discovery, and
   moderation support. Do not assume another queued task has finished.
3. Map the editorial English genres to the application's verified taxonomy and
   prepare the actual publication metadata and attribution.
4. Preserve all existing books, chapters, covers, author mappings, and independent
   users' content. New records must be free to read, use deterministic unique IDs,
   and be protected by an idempotent receipt.
5. Use a separately reviewed publisher with explicit apply/project/consent gates,
   then read back and verify the resulting books and all thirty chapters.

The older queued English-collection task describes ten chapters and includes
cover/publication work. Do not execute its old chapter count over this newer brief.
This package does not claim that its covers, English support, or publication have
been completed. The Turkish continuation task remains separate and unfinished.

## Checks and review copy

```sh
node artifacts/api-server/scripts/english-seed-library.mjs
node --test artifacts/api-server/scripts/english-seed-library.test.mjs
node artifacts/api-server/scripts/english-seed-library.mjs --export
```

The last command generates a self-contained HTML reading copy under
`generated-artifacts/`, with an explicit draft/unpublished notice. Author-source
references remain in the editorial source, not in the public reading copy.
