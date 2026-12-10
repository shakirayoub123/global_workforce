-- Hand-written: attendance_refusals is append-only, like attendance_events (migration 0002).
-- Tenants may insert and read refused attempts but never change them.
REVOKE UPDATE ON attendance_refusals FROM workforce_tenant;
