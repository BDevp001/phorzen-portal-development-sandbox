-- Add three synthetic in-portal alerts for the local Clinic 1 client.
-- Run in pgAdmin as postgres against phorzen_portal_local only.
DO $guard$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'This fixture is only for phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE email = 'clinic1@synthetic.invalid' AND role = 'client'
  ) THEN
    RAISE EXCEPTION 'Synthetic Clinic 1 client profile is missing.';
  END IF;
END;
$guard$;

-- Let the local app role read alerts only for synthetic client profiles.
DROP POLICY IF EXISTS local_clinic1_notifications_read ON public.notifications;
CREATE POLICY local_clinic1_notifications_read ON public.notifications FOR SELECT TO root
USING (
  EXISTS (
    SELECT 1 FROM public.profiles AS profile
    WHERE profile.id = notifications.user_id
      AND profile.role::text = 'client'
      AND lower(profile.email) LIKE '%@synthetic.invalid'
  )
);

INSERT INTO public.notifications (id, user_id, type, title, message, link, read)
SELECT fixture.id::uuid, profile.id, 'demo_progress', fixture.title,
       fixture.message, '#/client/providers', fixture.is_read
FROM public.profiles AS profile
CROSS JOIN (VALUES
  ('b8000000-0000-4000-8000-000000000001', 'Provider request sent', 'Synthetic demo: an enrollment request was sent.', false),
  ('b8000000-0000-4000-8000-000000000002', 'Payer confirmation received', 'Synthetic demo: a payer confirmation is recorded.', false),
  ('b8000000-0000-4000-8000-000000000003', 'In-network status', 'Synthetic demo: a provider is marked in network.', true)
) AS fixture(id, title, message, is_read)
WHERE profile.email = 'clinic1@synthetic.invalid' AND profile.role = 'client'
ON CONFLICT (id) DO UPDATE SET
  user_id = EXCLUDED.user_id,
  type = EXCLUDED.type,
  title = EXCLUDED.title,
  message = EXCLUDED.message,
  link = EXCLUDED.link,
  read = EXCLUDED.read;

SELECT title, message, read, created_at
FROM public.notifications
WHERE user_id = (
  SELECT id FROM public.profiles
  WHERE email = 'clinic1@synthetic.invalid' AND role = 'client'
)
  AND id IN (
    'b8000000-0000-4000-8000-000000000001',
    'b8000000-0000-4000-8000-000000000002',
    'b8000000-0000-4000-8000-000000000003'
  )
ORDER BY created_at DESC;
