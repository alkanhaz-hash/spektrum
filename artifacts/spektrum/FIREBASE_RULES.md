# Firestore security rules

`firestore.rules` is the authoritative client-access policy for SPEKTRUM. It
must be tested with the local Firestore/Auth/Storage emulators before a release.
The emulator configuration at `artifacts/firebase.emulator.json` loads these
same rules.

## Release and rollback

The operator script writes a protected backup of the currently active rules,
checks that the production release has not changed since the backup, publishes
only Firestore rules, verifies the active ruleset hash, and restores the prior
ruleset if verification fails.

From the workspace root:

```sh
pnpm --filter @workspace/api-server exec tsx scripts/firestore-rules-release.mjs plan
pnpm --filter @workspace/api-server exec tsx scripts/firestore-rules-release.mjs apply generated-artifacts/firestore-rules-release/<release>/receipt.json
pnpm --filter @workspace/api-server exec tsx scripts/firestore-rules-release.mjs rollback generated-artifacts/firestore-rules-release/<release>/receipt.json
```

The receipt and rule snapshots are kept under the ignored
`generated-artifacts/firestore-rules-release/` directory. The script requires
the existing Firebase service-account secret and never writes it to disk or
prints it. Firestore rules changes take effect immediately; application code
and Storage rules are not deployed by this procedure.
