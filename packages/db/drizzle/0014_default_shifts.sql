-- Hand-written: every existing company gets a default "General" shift (09:00–18:00,
-- 10 minutes grace, half day under 4 hours, Sunday off), as new companies do on creation.
-- gen_random_uuid() gives v4 ids here; the app's own ids are v7, and both are valid uuids.
INSERT INTO shifts (id, company_id, name, start_time, end_time, is_default)
SELECT gen_random_uuid(), c.id, 'General', '09:00', '18:00', true
FROM companies c
WHERE NOT EXISTS (
  SELECT 1 FROM shifts s WHERE s.company_id = c.id AND s.is_default AND s.deleted_at IS NULL
);
