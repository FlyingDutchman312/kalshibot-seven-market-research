# Conservative gateway capacity accounting — V2.5.4 review
Status: design only; no production changes.

The verified disposable gateway uses exact application byte validation but Storage RLS admits a reserved path before final size metadata exists. A gateway token alone can therefore write up to the effective bucket object limit per reserved path. The existing reservation ledger charges expected compressed bytes, which is insufficient for that threat model.

## Proposed budget boundary
- Use a separately verified effective maximum object size B, not a caller-provided estimate. Existing shared bucket has previously reported 10 MiB; verify again before any activation. Never increase the bucket limit.
- Charge at least 2 * B for each unconfirmed reservation (payload and manifest). Retain that charge across lease expiry and interrupted writes.
- Initially retain the same worst-case charge even for confirmed reservations; do not release capacity until an independently verified immutable-object reconciliation protocol is implemented. This intentionally favors safety over utilization.
- Sum the baseline (all other storage usage, excluding ledger objects) and every charged reservation under the capacity row lock. A new reservation is denied if the total would exceed the configured internal budget.
- A retry may reuse its existing charge only for exact job, path, bytes and digests; stale capacity, disabled budget, changed object-limit evidence or over-budget ledger blocks upload.
- Both gateway database authority and Storage RLS must check the same conservative budget evidence. Keep update/delete denial unchanged.
- Verify bucket size limit independently and fail closed if it is absent, increased, stale or inconsistent with the recorded bound. A bounded storage limit is not a guarantee against unrelated writers elsewhere in the project.
- Separate actual verified bytes, expected bytes and worst-case charged bytes in reporting. Never describe reservations or compression estimates as reclaimed database disk.

## Hosting compatibility
The earlier non-superuser installer failed due to retained role membership. The successful disposable test used supabase_admin, which is not a valid assumption for hosted projects. Investigate supported managed role membership options and read-only catalog evidence before drafting any production grant. Do not weaken owner isolation or modify production roles to make tests pass.

## Required tests
Exact budget boundary, two-object charge, interrupted upload, identical retry, over-budget retry, stale/missing limit evidence, changed bucket limit, concurrent reservations, disabled capacity, no privilege expansion, existing archive path isolation, and actual local API acceptance under the new accounting. Reconcile baseline with shared bucket and project-wide usage before activation.

## Efficiency caveat
At a 10 MiB object limit, each pair consumes 20 MiB of worst-case reservation allowance even when actual data is much smaller. This may be impractical for the current plan. Evaluate a smaller dedicated private bucket with a verified lower object limit and bounded archive page size, or independently verified charge reconciliation, before choosing a production configuration. Neither a new bucket nor a subscription upgrade is authorized by this document.
