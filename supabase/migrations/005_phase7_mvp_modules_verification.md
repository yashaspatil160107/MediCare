# Migration 005 verification

Run these read-only checks after manually applying `005_phase7_mvp_modules.sql` to a development project. These queries inspect catalog state; they do not create test rows or invoke RPCs.

## Table security

```sql
select c.relname, c.relrowsecurity as rls_enabled
from pg_catalog.pg_class as c
join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'caregiver_connections';

select
  has_table_privilege('authenticated', 'public.caregiver_connections', 'SELECT') as authenticated_select,
  has_table_privilege('authenticated', 'public.caregiver_connections', 'INSERT') as authenticated_insert,
  has_table_privilege('authenticated', 'public.caregiver_connections', 'UPDATE') as authenticated_update,
  has_table_privilege('authenticated', 'public.caregiver_connections', 'DELETE') as authenticated_delete,
  has_table_privilege('anon', 'public.caregiver_connections', 'SELECT') as anon_select,
  has_table_privilege('service_role', 'public.caregiver_connections', 'SELECT') as service_role_select;
```

Expected: RLS is enabled and all six privilege results are `false`. Participant visibility is available through the authenticated RPCs only.

```sql
select policyname, cmd, roles, qual, with_check
from pg_catalog.pg_policies
where schemaname = 'public' and tablename = 'caregiver_connections';
```

Expected: one SELECT policy for a patient or bound caregiver; no pending invite-email visibility and no write policies. Pending invitations are listed only by the authenticated RPC after it verifies the account email.

## Consent timestamps and verified email

```sql
select column_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'caregiver_connections'
  and column_name = 'consented_at';

select conname, pg_catalog.pg_get_constraintdef(oid) as definition
from pg_catalog.pg_constraint
where conrelid = 'public.caregiver_connections'::regclass
  and conname = 'caregiver_connections_consent_state';

select tgname, pg_catalog.pg_get_triggerdef(oid) as definition
from pg_catalog.pg_trigger
where tgrelid = 'public.caregiver_connections'::regclass
  and NOT tgisinternal;
```

Expected: `consented_at` is nullable with no default. The CHECK constraint requires NULL while pending or declined and a value while accepted; revoked rows may preserve either NULL (revoked while pending) or their prior accepted timestamp. The trigger rejects changing a recorded timestamp and allows setting it only on a pending-to-accepted transition using the transaction timestamp.

## RPC execution and hardening

```sql
select
  p.proname,
  p.prosecdef as security_definer,
  p.proconfig as function_settings,
  p.proacl as function_acl,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute
from pg_catalog.pg_proc as p
join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'create_caregiver_invitation',
    'respond_to_caregiver_invitation',
    'revoke_caregiver_connection',
    'list_caregiver_connections',
    'get_caregiver_shared_data'
  )
order by p.proname;
```

Expected: all five functions have `security_definer = true`, `function_settings` includes `search_path=""`, authenticated execution is true, and anon execution is false. The ACL should grant execute to `authenticated` and should not contain an empty-grantee `=X` entry (PUBLIC execution).

Inspect definitions and verify the security checks/scopes are present:

```sql
select p.proname, pg_catalog.pg_get_functiondef(p.oid) as definition
from pg_catalog.pg_proc as p
join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'create_caregiver_invitation',
    'respond_to_caregiver_invitation',
    'revoke_caregiver_connection',
    'list_caregiver_connections',
    'get_caregiver_shared_data'
  )
order by p.proname;
```

## Manual two-account behavior check

After catalog checks pass, use non-production accounts. Use a patient account and a separate caregiver account whose email exactly matches the invitation. If the Supabase project permits unconfirmed test accounts, also prepare an account with `email_confirmed_at IS NULL` for the negative test.

1. As the patient, create an invitation and select only the intended sharing scopes. Verify the patient page shows `Pending` and explains that no email was sent.
2. Sign in as an unconfirmed account with the invited address, if available. Verify its invitation is not listed and `respond_to_caregiver_invitation(..., 'accept')` fails with SQLSTATE `28000`; the invitation must remain pending and `consented_at` must remain NULL.
3. Confirm the email in Supabase Auth and sign in again. Verify the matching pending invitation appears. An unrelated verified account must not see it.
4. Accept. Verify the row becomes `accepted`, `caregiver_id` is the accepting account, and `consented_at` is populated. The accepted view must show only selected scopes.
5. Create another invitation and decline it. Verify status is `declined` and `consented_at` remains NULL.
6. Verify the caregiver UI has no medication edit, schedule change, archive, or dose-marking action.
7. As the patient, revoke the accepted connection. Verify status becomes `revoked`, the original `consented_at` is unchanged, and the caregiver's next refresh/RPC request returns an access error.
8. Try accepting either the declined invitation or the revoked invitation again. Both must fail because neither remains `pending`.

These browser checks exercise runtime behavior. The automated migration contract tests inspect SQL text and service tests mock RPC responses; neither proves PostgreSQL trigger/constraint behavior, account verification behavior, live RLS, or concurrency. Those still require testing against a development Supabase project after reviewing and manually applying the migration.
