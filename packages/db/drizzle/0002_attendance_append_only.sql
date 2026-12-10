-- Hand-written: attendance_events is append-only (raw truth, see PROJECT_PLAN §5).
-- Tenants may insert and read events but never change them. Corrections go through
-- regularisation requests, which recompute attendance_days.
REVOKE UPDATE ON attendance_events FROM workforce_tenant;
