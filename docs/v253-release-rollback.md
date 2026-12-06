# V2.5.3 staged release and rollback runbook

Status: preparation only. No production deployment authorized by this runbook.
Production baseline: Render service srv-dc12b32fngtc73ec3rs0, deployment dep-dcao5ps0916s73ct2s3g, commit d1d27195dcb79f1e65b75d5f799317a9df58a0ad (V2.5.2). Auto deploy remains off.

## Before deployment
- Complete the scheduled V2.5.2 audit on December 7, 2026 at 10:45 AM Eastern; stop if collection, persistence or settlement reliability is impaired.
- Verify all regression jobs, Docker runtime smoke, exact release commit and review of PR #13. Verify current Render configuration, active deployment and rollback availability in the dashboard.
- Configure restricted registry reader credentials server-side only: MC_RESEARCH_SUPABASE_KEY (publishable), MC_RESEARCH_EMAIL, MC_RESEARCH_PASSWORD; SUPABASE_URL already configured. Never substitute the service-role key for the restricted reader. Verify authentication and all seven pinned archives after deployment without logging credentials.
- Record CPU/memory baseline, public request rate, 429s, settlement freshness, storage failure counters and physical disk usage.
- Initial feature flags: MC_EXPANDED_OBSERVATIONS_ENABLED=false, MC_EXPANDED_PREDICTIONS_ENABLED=false, MC_EXPANDED_ADAPTIVE_POLL_ENABLED=false. Preserve existing legacy reconciliation and paged recovery settings. No trading, orders, prospective activation, promotion or deletion.

## Deployment
Merge only the reviewed and tested revision; ensure auto-deploy remains off, then explicitly deploy the approved main revision. Verify actual commit, health version, persistence, all seven market tabs, existing forward collection and authenticated ranking/coverage endpoints. No feature activation until baseline verified. Enable only passive observation and prediction collection in a separate controlled change after explicit approval, maintaining baseline polling. Review durable records, timestamps and resource metrics before considering adaptive polling. Any later adaptive change requires separate verification and a new 24-hour collection audit.

## Stop and rollback
Stop progression for unexpected order/promotion flags, persistence failure, settlement lag regression, sustained rate-limit increase, repeated worker errors, resource saturation or incorrect ranking evidence. Disable all three expanded flags; if service remains degraded, use Render dashboard rollback to deployment dep-dcao5ps0916s73ct2s3g after verifying it is still available. If unavailable, restore the exact verified baseline source commit through an explicitly reviewed deployment. Keep auto-deploy off. Reverify production commit and health, persistence, seven-market observations and settlements. Do not delete newly collected rows or archive objects. Document incident and retry only after regression checks. No automatic rollback job or feature activation is implemented here.
