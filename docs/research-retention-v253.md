# V2.5.3 research retention policy — proposed, review only

No automated deletion, overwriting, order execution, prospective activation or promotion is authorized. No retention job is activated by this document.

## Proposed tiers
- Hot: retain at least 30 days of expanded prediction evidence in queryable storage. Do not remove older records merely because they exceed this age.
- Archive: compress immutable research partitions by asset, UTC day, schema version and source lineage. Preserve exact source records, manifests, model code identity, timestamps, official outcomes, feature inputs, ranking reports and candidate ledgers.
- Permanent: protect official settlement evidence, unresolved markets, conflicting records, independent holdout records, frozen model registrations, candidate registry archives and all manifests. Keep historical datasets already pinned.
- Review: identify byte-identical duplicates, superseded derived caches and archived raw records that could become eligible for manual removal. Different timestamps or model versions are not duplicates.

## Mandatory gates
1. Inventory actual database and object-storage bytes, including indexes and overhead. Serialized JSON bytes are not physical storage usage.
2. Create an immutable archive without overwriting existing objects. Verify SHA-256, record count, identity uniqueness, partition scope, schema and lineage.
3. Download and restore the archive independently; compare every record against the source snapshot. Record the verification receipt.
4. Exclude any market with unresolved settlement, disputes, missing provenance, active research or holdout dependencies. Missing evidence blocks eligibility.
5. Produce a read-only dry-run report with exact IDs, projected savings, archive reference, verification status and explicit reasons for every protected category.
6. Require separate user approval of an exact deletion manifest and fresh revalidation of every record before any future removal. This release contains no deletion implementation or scheduler.

## Monitoring
Measure actual database usage and object storage separately. Review daily growth, coverage, archive verification, restoration failures and budget thresholds. Initial proposed review thresholds are 70%, 85% and 95% of the verified plan capacity; these are alerts only, not deletion triggers. If capacity is uncertain, report UNKNOWN rather than estimating remaining space.

Expanded observation capture may be paused separately if storage health or collection reliability degrades. Original collection and settlement recovery retain priority. Never silently discard unarchived evidence or fabricate checkpoint coverage.

## Release gate
Review-only policy pending user acceptance, archive transport implementation, authenticated round-trip verification and retention planner tests. Existing production and archived datasets remain untouched.
