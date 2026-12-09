# Stage 2U — real browser write-fence regression

Extend the isolated two-tab Chromium fixture to exercise the integrated verified fence, active editing refusal, lost fence response, reload and idempotent recovery. An ordinary store instance without development flags must reject activation, put, patch and deletion while preserving the original and pending request. No runtime changes, authority transfer, pending removal or production data operations. Older clients and direct IndexedDB writers remain outside the interlock; a version barrier and staging validation are still required.
