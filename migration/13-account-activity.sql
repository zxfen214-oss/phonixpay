BEGIN;
CREATE INDEX v2_account_journal_owner_time ON phonix_private.v2_account_journal(owner_id,created_at DESC,event_id DESC);
CREATE FUNCTION public.phonix_my_activity() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('credits_crs',coalesce((SELECT sum(j.delta_crs) FROM phonix_private.v2_account_journal j WHERE j.owner_id=a.auth_user_id AND j.delta_crs>0 AND j.created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text,
 'debits_crs',coalesce((SELECT sum(-j.delta_crs) FROM phonix_private.v2_account_journal j WHERE j.owner_id=a.auth_user_id AND j.delta_crs<0 AND j.created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text,
 'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'kind',j.kind,'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at) ORDER BY j.created_at DESC,j.event_id DESC)
 FROM (SELECT * FROM phonix_private.v2_account_journal WHERE owner_id=a.auth_user_id ORDER BY created_at DESC,event_id DESC LIMIT 50) j),'[]'::jsonb))
 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE a.auth_user_id=auth.uid() AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
$$;
REVOKE ALL ON FUNCTION public.phonix_my_activity() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_my_activity() TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
