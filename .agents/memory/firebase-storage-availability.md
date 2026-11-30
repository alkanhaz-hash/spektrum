---
name: Firebase Storage availability
description: Distinguish bucket quota errors from billing-plan restrictions before claiming an upload fix.
---
`storage/quota-exceeded` does not prove that stored files filled the bucket. Firebase also documents it for projects without the required Blaze billing plan. Check plan, billing status, and quota before diagnosing usage.

**Why:** Profile photo uploads on the live website showed this error, and mobile used the same storage provider. Image compression reduces usage but cannot restore provider access when billing or quota blocks uploads.

**How to apply:** Consult current official Firebase error and Storage billing documentation. Never report uploads fixed based on typechecks or mocked upload tests alone. Do not delete files or switch storage providers as an unapproved workaround.

## No-Blaze profile images

For the explicitly requested alternative to a Firebase billing upgrade, keep only small, strictly bounded avatar and profile-cover JPEGs in separate server-only Firestore documents. Keep bytes out of public profile documents and serve authenticated uploads/public images through the API. Do not extend this approach to books, audio, chat attachments, or other large media.

**Why:** The user explicitly declined the Firebase billing upgrade and requested another way to restore profile/cover uploads immediately. Separate small media documents avoid inflating every profile/list read and require neither a new storage subscription nor migrating existing images.

**How to apply:** Respect existing Spark Firestore quotas, enforce ownership, active-account checks, byte/dimension limits and replacement limits, and clean up these documents during account deletion. Preserve old photo URLs until users choose replacements. Existing Android binaries need a new build for upload-code changes; web profile updates can be seen by those binaries after refreshing the profile.
