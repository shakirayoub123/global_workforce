-- Hand-written: auth tables are system tables (sessions, password hashes, tokens).
-- Migration 0000's default privileges gave workforce_tenant SELECT/INSERT/UPDATE on
-- new tables; take them back so tenant-scoped code can never touch these, even by mistake.
-- RLS (enabled in 0003, no policies) is a second lock on the same door.
REVOKE ALL ON sessions, accounts, verifications FROM workforce_tenant;
