import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = await readFile(new URL('../../supabase/migrations/005_phase7_mvp_modules.sql', import.meta.url), 'utf8')

test('caregiver migration is transactional, RLS-enabled, and denies direct table access', () => {
  assert.match(migration, /^BEGIN;/)
  assert.match(migration.trim(), /COMMIT;$/)
  assert.match(migration, /ALTER TABLE public\.caregiver_connections ENABLE ROW LEVEL SECURITY/i)
  assert.match(migration, /REVOKE ALL ON TABLE public\.caregiver_connections FROM PUBLIC, anon, authenticated, service_role/i)
})

test('caregiver RPCs enforce invitation email, consent, acceptance, revocation, and read-only scopes', () => {
  for (const functionName of ['create_caregiver_invitation', 'respond_to_caregiver_invitation', 'revoke_caregiver_connection', 'list_caregiver_connections', 'get_caregiver_shared_data']) {
    assert.match(migration, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${functionName}\\(`, 'i'))
    assert.match(migration, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${functionName}`, 'i'))
    assert.match(migration, new RegExp(`REVOKE ALL ON FUNCTION public\\.${functionName}.*FROM PUBLIC, anon, authenticated, service_role`, 'i'))
    const start = migration.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${functionName}\\(`, 'i'))
    const end = migration.indexOf('$$;', start)
    const functionSql = start >= 0 && end >= 0 ? migration.slice(start, end + 3) : ''
    assert.ok(functionSql, `${functionName} function definition exists`)
    assert.match(functionSql, /SECURITY DEFINER/i)
    assert.match(functionSql, /SET search_path = ''/i)
  }
  assert.match(migration, /connection\.invited_email = v_email/)
  assert.match(migration, /v_email = v_own_email/)
  assert.match(migration, /connection\.invited_email = v_email\s+AND connection\.patient_id <> v_user_id/)
  assert.match(migration, /connection\.patient_id = v_user_id/)
  assert.match(migration, /connection\.caregiver_id = v_user_id/)
  assert.match(migration, /connection\.status = 'accepted'/)
  assert.match(migration, /share_medications/)
  assert.match(migration, /share_schedules/)
  assert.match(migration, /share_dose_status/)
})

test('unverified or mismatched emails cannot accept invitations; inbox uses auth.users confirmation state', () => {
  const response = migration.match(/CREATE OR REPLACE FUNCTION public\.respond_to_caregiver_invitation\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/i)?.[1]
  const list = migration.match(/CREATE OR REPLACE FUNCTION public\.list_caregiver_connections\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/i)?.[1]
  assert.ok(response)
  assert.ok(list)
  assert.match(response, /lower\(btrim\(COALESCE\(account\.email, ''\)\)\), account\.email_confirmed_at\s+INTO v_email, v_email_confirmed_at/i)
  assert.match(response, /COALESCE\(v_email, ''\) = '' OR v_email_confirmed_at IS NULL/i)
  assert.match(response, /connection\.invited_email = v_email/)
  assert.match(list, /lower\(btrim\(COALESCE\(account\.email, ''\)\)\), account\.email_confirmed_at\s+INTO v_email, v_email_confirmed_at/i)
  assert.match(list, /v_email_confirmed_at IS NOT NULL\s+AND v_email <> ''\s+AND connection\.invited_email = v_email/i)
  assert.doesNotMatch(list, /auth\.jwt\(\)/i)
  assert.match(migration, /lower\(btrim\(COALESCE\(account\.email, ''\)\)\) INTO v_own_email/i)
})

test('pending and declined connections have no consent timestamp; acceptance records it once and revocation preserves it', () => {
  assert.match(migration, /consented_at timestamptz,\s*created_at timestamptz NOT NULL DEFAULT now\(\)/i)
  assert.match(migration, /status IN \('pending', 'declined'\) AND consented_at IS NULL/i)
  assert.match(migration, /status = 'accepted' AND consented_at IS NOT NULL/i)
  const response = migration.match(/CREATE OR REPLACE FUNCTION public\.respond_to_caregiver_invitation\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/i)?.[1]
  const revoke = migration.match(/CREATE OR REPLACE FUNCTION public\.revoke_caregiver_connection\([\s\S]*?AS \$\$([\s\S]*?)\$\$;/i)?.[1]
  const trigger = migration.match(/CREATE OR REPLACE FUNCTION private\.enforce_caregiver_consent_state\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/i)?.[1]
  assert.match(response, /consented_at = CASE WHEN p_decision = 'accept' THEN pg_catalog\.now\(\) ELSE connection\.consented_at END/i)
  assert.match(response, /ELSE connection\.consented_at END/i)
  assert.doesNotMatch(revoke, /consented_at\s*=/i)
  assert.match(trigger, /OLD\.consented_at IS NOT NULL AND NEW\.consented_at IS DISTINCT FROM OLD\.consented_at/i)
  assert.match(trigger, /OLD\.status <> 'pending' OR NEW\.status <> 'accepted'/i)
  assert.match(trigger, /OLD\.status IN \('declined', 'revoked'\) AND NEW\.status IS DISTINCT FROM OLD\.status/i)
})
