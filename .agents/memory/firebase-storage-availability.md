---
name: Firebase Storage availability
description: Distinguish bucket quota errors from billing-plan restrictions before claiming an upload fix.
---
`storage/quota-exceeded` does not prove that stored files filled the bucket. Firebase also documents it for projects without the required Blaze billing plan. Check plan, billing status, and quota before diagnosing usage.

**Why:** Profile photo uploads on the live website showed this error, and mobile used the same storage provider. Image compression reduces usage but cannot restore provider access when billing or quota blocks uploads.

**How to apply:** Consult current official Firebase error and Storage billing documentation. Never report uploads fixed based on typechecks or mocked upload tests alone. Do not delete files, switch storage providers, or embed user uploads in Firestore as an unapproved workaround.
