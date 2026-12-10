# V2.5.4 archive gateway acceptance evidence

## Verified disposable integration
- Tested commit: e4182791ed2a50902d4dda2e30eef4360eb0e6ee
- Application run 48651700526: 508 passed, zero failures, skips or cancellations.
- PostgreSQL run 48651700442: successful, including gateway-only storage policy fixture.
- Supabase run 48651700455, job 149528558573: all steps successful, including cleanup.
- Actual log at 2026-12-10T21:29:34.7385401Z: Local real gateway Storage API acceptance passed: gateway byte and reservation enforcement, distinct authenticated users, immutable objects, independent lossless restoration.
- Synthetic fixture only; this does not establish production storage savings or hosted installer compatibility.

## Production gates (not satisfied)
1. Review hosted role provisioning without assuming superuser access. The disposable bootstrap administrator is not a supported production dependency.
2. Keep gateway storage credentials separate from source workers. RLS authorizes the reserved path, not exact uploaded bytes; compromised credentials can bypass gateway size checks within bucket limits. Evaluate conservative worst-case capacity reservation and credential custody before deployment.
3. Implement bounded authenticated network ingestion and parameterized database transport, with no service-role credential exposed to workers.
4. Verify actual source inventory and independent read adapters, interruption recovery and capacity reporting.
5. Verify read-only dashboard and Command Center integration.
6. Require explicit production review before any migration or activation.

No production SQL, credentials, deletion, trading, automatic promotion or archive activation authorized by this evidence.
