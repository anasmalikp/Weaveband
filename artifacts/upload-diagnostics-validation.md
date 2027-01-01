# Upload rejection diagnosis

The user reported a generic Upload needs attention label and 8866 pending. They subsequently confirmed a wellness HTTP 422 rejection. The specific rejected field/validation rule is not yet known.

## Confirmed findings

- The aggregate counter previously added individual wellness records to raw history batches, mixing units. A raw queue is capped at 64 batches; a number this large therefore primarily represents individual wellness records.
- The band panel replaced detailed uploader errors with a generic summary. Error handling also omitted reasons from plain-object exceptions and structured server validation responses.
- The supplied phone address connected through an elevated ADB server on port 5039. Existing app logs did not contain the rejection reason. No screenshots, health-reading dumps, account tokens or queued payloads were extracted.
- Android reports the installed app as 1.1.1001001. The application-code APK was copied for comparison: its JavaScript bundle SHA-256 matches the local 1.1.1000410 artifact, and their signing certificate SHA-256 digests match. Higher build metadata is needed for a normal update without uninstalling.

## Changes

- Keep wellness-record and history-batch counts as separate fields and labels; never present their sum as a single pending count.
- Show the original wellness/history rejection text in the band panel, including HTTP status and supplied reason.
- Preserve message properties on plain-object exceptions and extract only message text from structured API errors, without copying record input objects into the UI.
- Add HTTP-status/error-category-only logs for future retry diagnosis. The logs include no health values, record bodies, credentials, account IDs or band addresses.
- Both existing queues and acknowledgement rules remain intact. No records were deleted, resynced, quarantined or marked acknowledged as part of diagnosis.

## Checks

- Release build succeeded: 1.1.1001002 (1001002), using WEAVEBAND_CI_VERSION to exceed the phone's existing version without uninstalling. The tracked local counter remains unchanged. APK metadata and matching signing certificate were verified; ECG library packaging passed for both ABIs. The user approved installation; adb install -r succeeded, the app was opened, and installed version 1001002 was verified on 10.201.1.11:39689.

- Full suite: 319 passed, 5 failed, 324 total. The five unchanged failures are the previously documented fixed-date HeartHistoryCard (2), sleep (2), SleepPresentation (1) tests.
- Regression tests cover separate record/batch counters, displayed HTTP reasons, plain-object errors, structured server validation errors without input records, metadata classification, and unchanged retry/ACK behavior.
- TypeScript and targeted ESLint pass with zero errors; the existing Home header inline-style warning remains.

The diagnostic update exposed the actual rejection: deviceModel must be vitro, vigor or vanta. Follow-up identified a server protocol-discrimination bug: normalized wellness sleepSessions were incorrectly routed to the raw-history validator. The correction was tested, approved and deployed as commit 46cd098d011a14a35bbc816887e2ed05140398ee. The user confirmed the pending count is decreasing after retry. See upload-protocol-release.md for the isolated server patch and deployment validation. No health records were deleted to unblock the upload.

Logs: upload-diagnostics-full-tests.log, upload-diagnostics-tests.log, upload-diagnostics-typecheck.log, upload-diagnostics-lint.log, upload-diagnostics-release.log.
