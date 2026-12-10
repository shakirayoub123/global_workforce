-- Hand-written: every existing company gets the default leave types that new companies
-- get on creation (D-145): Casual leave and Sick leave, 12 days a year each (24 half-day
-- units), paid; and Leave without pay, no limit, unpaid. Skipped for a company that
-- already has a type with that code.
INSERT INTO leave_types (id, company_id, name, code, yearly_quota_units, paid)
SELECT gen_random_uuid(), c.id, d.name, d.code, d.units, d.paid
FROM companies c
CROSS JOIN (
  VALUES
    ('Casual leave', 'CL', 24, true),
    ('Sick leave', 'SL', 24, true),
    ('Leave without pay', 'LWP', NULL::integer, false)
) AS d(name, code, units, paid)
WHERE NOT EXISTS (
  SELECT 1 FROM leave_types t
  WHERE t.company_id = c.id AND t.code = d.code AND t.deleted_at IS NULL
);
