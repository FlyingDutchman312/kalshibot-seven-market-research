# Independent verifier authorization — review gate

No production grants, credentials, policy changes or activation are authorized by this document.

The uploader and independent verifier must use distinct authenticated identities. Neither may inherit an administrative role or the other identity's permissions. The existing private tables and invoker functions remain inaccessible to anonymous and authenticated API roles.

## Required boundaries
- Uploader: bounded source reads, fenced reservation requests, immutable reserved-object upload, own archive readback. No evidence-table writes or confirmation authority.
- Verifier: independent bounded source reads and private object downloads. No upload, overwrite, deletion, reservation, or progress mutation authority.
- Progress transaction: consume only a receipt submitted through the verified identity boundary and tied to the current lease, revision, exact source partition, job identifier and confirmed archive digest.
- Reject identity mismatch, stale lease, reused receipt, missing source evidence, and unknown capacity. Keep incomplete reservations charged.

## Blocking design issues
The current uploader-side storage adapter calls authority.confirm after readback; this must become an independent verifier request, not a privileged uploader RPC.
The current page_evidence digest is supplied by the caller; a future trusted verifier interface must recompute and bind the digest before inserting evidence.
The existing SQL confirmation and advance functions are private drafts and must not be exposed directly to API roles.
A receipt hash alone is not authentication.

## Required negative tests
Verify uploader cannot confirm, insert evidence, impersonate verifier, change roles, overwrite objects or advance without independent evidence. Verify verifier cannot upload, reserve, mutate progress or delete. Verify anonymous and unrelated authenticated identities cannot access either interface. Test replay, expiration, mismatched source/job identity, and competing transactions.

Production activation remains blocked until independent authorization, actual storage policy enforcement and end-to-end verification pass. No changes to historical retention or trading settings.
