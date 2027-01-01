# HTTP 422 upload correction

## Confirmed cause

The server chose the raw-history validator whenever a request contained sleepSessions. Normalized version-1 wellness batches use that same field. They were therefore rejected for lacking the raw protocol's top-level deviceModel enum even though the band's actual model was valid.

## Release

- Isolated branch: fix/normalized-sleep-upload
- Commit: 46cd098d011a14a35bbc816887e2ed05140398ee
- Base main: a7dd76c32f10826dc5fcff153eec5906fc5e59b4
- Three changed files: src/routes/wellness.js, src/services/biometrics.js, test/upload-protocol.test.js.
- Versioned wellness batches are identified by their contract discriminator, not sleepSessions. Raw histories keep their existing validation. Mixed contracts are rejected to avoid silently losing records.
- Release worktree tests: 27 passed, zero failed, including an actual POST route-handler regression with both HR and sleep records and stubbed persistence. Original working-copy tests: 33 passed, zero failed.
- Pre-existing, unrelated calculation changes in the original backend working copy are preserved and excluded from this release.
- A reviewable patch is saved as upload-protocol-backend.patch.

The user confirmed Render auto-deploys this repository's main branch and explicitly approved deployment. Commit 46cd098d011a14a35bbc816887e2ed05140398ee was pushed successfully to main; the remote tip was verified. GitHub reports that the repository has moved to anasmalikp/weaveband_backend and redirects the old pulseband_backend remote correctly. The public production version endpoint responded with a fresh uptime after the push. After Retry upload, the user confirmed that the phone's pending count is decreasing, verifying that production accepts the previously rejected queued batches. Final backlog completion is still being checked.

The installed diagnostic app is already 1.1.1001002; no further app update is required for this server fix. Existing queued wellness records can be resent using Retry upload after deployment.
