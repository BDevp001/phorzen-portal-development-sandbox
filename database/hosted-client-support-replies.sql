-- Allow a signed-in client to append a reply without granting arbitrary ticket updates.
BEGIN;

CREATE OR REPLACE FUNCTION portal_private.client_support_owner(p_client_id uuid)
RETURNS uuid
LANGUAGE sql STABLE
SET search_path = ''
AS $owner$
  SELECT coalesce(
    (
      SELECT owner.id
      FROM public.profiles clinic
      JOIN public.profiles owner ON owner.id = clinic.assigned_staff_id
      WHERE clinic.id = p_client_id AND clinic.role::text = 'client'
        AND owner.role::text = 'employee'
    ),
    (
      SELECT CASE WHEN count(*) = 1 THEN (array_agg(employee.id))[1] END
      FROM public.client_staff_assignments a
      JOIN public.profiles employee ON employee.id = a.staff_id
      WHERE a.client_id = p_client_id AND employee.role::text = 'employee'
    )
  )
$owner$;

REVOKE ALL ON FUNCTION portal_private.client_support_owner(uuid)
  FROM PUBLIC, anon, authenticated;

-- Assign Client-created tickets to the existing owner or one unambiguous
-- staff assignment. A Client cannot choose the ticket's staff assignee.
CREATE OR REPLACE FUNCTION portal_private.assign_client_support_ticket()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $assign$
BEGIN
  IF NEW.client_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = NEW.client_id AND p.user_id = NEW.client_id
      AND p.role::text = 'client'
  ) THEN
    NEW.assigned_staff_id := portal_private.client_support_owner(NEW.client_id);
  END IF;
  RETURN NEW;
END
$assign$;

REVOKE ALL ON FUNCTION portal_private.assign_client_support_ticket()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS assign_client_support_ticket ON public.support_tickets;
CREATE TRIGGER assign_client_support_ticket
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION portal_private.assign_client_support_ticket();

CREATE OR REPLACE FUNCTION public.portal_append_client_support_reply(
  p_ticket_id uuid,
  p_message_id uuid,
  p_comment text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $reply$
DECLARE
  caller_id uuid := auth.uid();
  current_description text;
  current_status text;
  message_marker text;
  message_time timestamptz;
BEGIN
  IF caller_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = caller_id AND p.user_id = caller_id AND p.role::text = 'client'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CLIENT_DATA_ACCESS_DENIED');
  END IF;
  IF p_ticket_id IS NULL OR p_message_id IS NULL
    OR p_comment IS NULL OR char_length(btrim(p_comment)) NOT BETWEEN 1 AND 2000
    OR p_comment ~* '(^|[[:cntrl:]])\[(Client comment|Staff reply) id='
  THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LOCAL_INPUT_INVALID');
  END IF;

  SELECT coalesce(t.description, ''), lower(t.status::text)
  INTO current_description, current_status
  FROM public.support_tickets t
  WHERE t.id = p_ticket_id AND t.client_id = caller_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LOCAL_SUPPORT_TICKET_NOT_FOUND');
  END IF;

  message_marker := E'\n\n[Client comment id=' || p_message_id::text || ' at=';
  IF strpos(current_description, message_marker) > 0 THEN
    RETURN jsonb_build_object('ok', true, 'ticketId', p_ticket_id,
      'messageId', p_message_id, 'replayed', true);
  END IF;
  IF current_status IN ('closed', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SUPPORT_CONVERSATION_CLOSED');
  END IF;

  message_time := clock_timestamp();
  UPDATE public.support_tickets t
  SET description = current_description || message_marker ||
    to_char(message_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') ||
    E']\n' || btrim(p_comment),
    assigned_staff_id = coalesce(t.assigned_staff_id, portal_private.client_support_owner(caller_id)),
    status = 'open',
    updated_at = message_time
  WHERE t.id = p_ticket_id AND t.client_id = caller_id;

  RETURN jsonb_build_object('ok', true, 'ticketId', p_ticket_id,
    'messageId', p_message_id, 'replayed', false);
END
$reply$;

REVOKE ALL ON FUNCTION public.portal_append_client_support_reply(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.portal_append_client_support_reply(uuid, uuid, text)
  TO authenticated;

COMMIT;
