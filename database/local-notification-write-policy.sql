-- Let the local app mark synthetic client notifications as read.
-- Run as postgres in pgAdmin on phorzen_portal_local.
DO $notification_policy$
BEGIN
  IF current_database() <> 'phorzen_portal_local' THEN
    RAISE EXCEPTION 'Notification policy is restricted to phorzen_portal_local.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'root') THEN
    RAISE EXCEPTION 'Expected local app role root was not found.';
  END IF;

  DROP POLICY IF EXISTS local_synthetic_notification_read_update
    ON public.notifications;
  CREATE POLICY local_synthetic_notification_read_update
    ON public.notifications FOR UPDATE TO root
    USING (EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = notifications.user_id
        AND profile.role::text = 'client'
        AND lower(profile.email) LIKE '%@synthetic.invalid'
    ))
    WITH CHECK (EXISTS (
      SELECT 1 FROM public.profiles AS profile
      WHERE profile.id = notifications.user_id
        AND profile.role::text = 'client'
        AND lower(profile.email) LIKE '%@synthetic.invalid'
    ));
END
$notification_policy$;

GRANT UPDATE (read) ON public.notifications TO root;
