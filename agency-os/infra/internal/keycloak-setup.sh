#!/bin/sh
# Configures the `agency-os` realm on the stage 0 Keycloak. Idempotent: creates what is missing,
# re-applies the security settings, never prints a secret.
#
# Run on the server from deploy/:   ./keycloak-setup.sh
# It writes the founder's one-time password to deploy/founder-initial-password (mode 600).
set -eu
cd "$(dirname "$0")"
umask 077

kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@"; }

# Log in as the bootstrap admin; the password stays inside the container's environment. Keycloak
# may still be starting (a deploy can just have recreated it), so wait up to three minutes.
kc_login() {
  tries=0
  until docker compose exec -T keycloak sh -c \
    '/opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080 --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"' >/dev/null 2>&1; do
    tries=$((tries + 1))
    [ "$tries" -lt 60 ] || { echo "Keycloak did not answer" >&2; exit 1; }
    sleep 3
  done
}
kc_login

# The sign-in look (ADR 0059). Keycloak reads a theme once at start, so a release that brings
# changed theme files restarts it (half a minute without sign-in); the stamp says what it read.
THEME=keycloak/themes/agency-os
if [ -f "$THEME/login/theme.properties" ]; then
  if command -v sha256sum >/dev/null 2>&1; then sum256() { sha256sum; }; else sum256() { shasum -a 256; }; fi
  # The file names and their contents, in a fixed order (theme file names have no spaces).
  THEME_SUM=$({ find "$THEME" -type f | LC_ALL=C sort; find "$THEME" -type f | LC_ALL=C sort | xargs cat; } |
    sum256 | cut -c1-64)
  case $THEME_SUM in
    *[!0-9a-f]* | '') echo "could not fingerprint $THEME" >&2; exit 1 ;;
  esac
  [ "${#THEME_SUM}" -eq 64 ] || { echo "could not fingerprint $THEME" >&2; exit 1; }
  if [ "$THEME_SUM" != "$(cat .keycloak-theme.sum 2>/dev/null || true)" ]; then
    docker compose restart keycloak >/dev/null
    kc_login
    printf '%s\n' "$THEME_SUM" > .keycloak-theme.sum
    echo "restarted Keycloak for the sign-in look"
  fi
  LOGIN_THEME=agency-os
else
  # Without the files Keycloak would fail every sign-in page: keep its own look instead.
  echo "WARNING: $THEME missing; the realm keeps Keycloak's own sign-in look" >&2
  LOGIN_THEME=keycloak.v2
fi

if ! kc get realms/agency-os >/dev/null 2>&1; then
  kc create realms -s realm=agency-os -s enabled=true >/dev/null
  echo "created realm agency-os"
fi

# Security baseline (ASVS-aligned): no self sign-up, brute-force lockout, strong passwords,
# short tokens and sessions. A password alone signs in (ADR 0061). The minimum is 8 characters,
# the founder's choice (ADR 0070: ADR 0061 had raised it to 15); NIST SP 800-63B asks for 15 when a
# password is the only factor, so a leaked or guessed password is enough to sign in, and
# brute-force lockout and breach-checking are what stand in the way. A password set before keeps
# working until it is next changed.
kc update realms/agency-os \
  -s registrationAllowed=false \
  -s resetPasswordAllowed=false \
  -s rememberMe=false \
  -s loginWithEmailAllowed=true \
  -s duplicateEmailsAllowed=false \
  -s bruteForceProtected=true \
  -s permanentLockout=false \
  -s failureFactor=5 \
  -s maxFailureWaitSeconds=900 \
  -s waitIncrementSeconds=60 \
  -s 'passwordPolicy=length(8) and maxLength(128) and notUsername and notEmail and passwordHistory(3)' \
  -s accessTokenLifespan=300 \
  -s ssoSessionIdleTimeout=1800 \
  -s ssoSessionMaxLifespan=36000 \
  -s revokeRefreshToken=true \
  -s refreshTokenMaxReuse=0 \
  -s sslRequired=external >/dev/null

# Thai first, English on request, in our own look (ADR 0059).
kc update realms/agency-os \
  -s loginTheme="$LOGIN_THEME" \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["th","en"]' \
  -s defaultLocale=th >/dev/null

# The family name is not required (ADR 0071, amendment). Keycloak's stock user profile asks everyone for one,
# and an invitee who typed a one-word name was sent to an "Update Account Information" page at first
# sign-in, one more step in a flow that times out. The first name stays required: an account is
# always made with one. Only the `required` block of the lastName attribute is removed (awk, as the
# JSON is pretty-printed one key per line); nothing else of the profile is touched, and a profile
# that already lacks it is written back unchanged.
kc get users/profile -r agency-os |
  awk '
    /"name" *: *"lastName"/ { in_last = 1 }
    in_last && /"required" *: *\{/ { skipping = 1 }
    skipping { if ($0 ~ /\}/) { skipping = 0; in_last = 0 } ; next }
    in_last && /"multivalued"/ { in_last = 0 }
    { print }
  ' |
  kc update users/profile -r agency-os -f - >/dev/null

# A password alone signs in (ADR 0061): no account is asked to set up a one-time code, also one
# made before that still waits for it, and the browser flow no longer asks for a code, also from
# accounts that set one up before. The step keeps its place and priority in the flow.
kc update authentication/required-actions/CONFIGURE_TOTP -r agency-os \
  -s enabled=false -s defaultAction=false >/dev/null
kc get authentication/flows/browser/executions -r agency-os --fields id,displayName,priority \
  --format csv --noquotes |
  awk -F, '$2 ~ /^Browser - Conditional (OTP|2FA)$/ { print $1 "," $3 }' |
  while IFS=, read -r STEP_ID STEP_PRIORITY; do
    printf '{"id":"%s","requirement":"DISABLED","priority":%s}' "$STEP_ID" "$STEP_PRIORITY" |
      kc update authentication/flows/browser/executions -r agency-os -f - >/dev/null
  done

# The public `agency-os-web` client was replaced by the console's confidential client (ADR 0027).
OLD_ID=$(kc get clients -r agency-os -q clientId=agency-os-web --fields id --format csv --noquotes)
if [ -n "$OLD_ID" ]; then
  kc delete "clients/$OLD_ID" -r agency-os
  echo "deleted client agency-os-web"
fi

# The Ops Console: confidential client (secret from .env), authorization code + PKCE S256 only,
# exact redirect URIs. The JSON goes in on stdin so the secret never appears in a process list.
CONSOLE_CLIENT_SECRET=$(grep '^CONSOLE_CLIENT_SECRET=' .env | cut -d= -f2-)
[ -n "$CONSOLE_CLIENT_SECRET" ] || { echo "CONSOLE_CLIENT_SECRET missing from .env (run ./generate-env.sh)" >&2; exit 1; }
console_client() {
  cat <<JSON
{
  "clientId": "agency-os-console",
  "name": "Agency OS Ops Console",
  "enabled": true,
  "publicClient": false,
  "clientAuthenticatorType": "client-secret",
  "secret": "$CONSOLE_CLIENT_SECRET",
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "implicitFlowEnabled": false,
  "serviceAccountsEnabled": false,
  "frontchannelLogout": true,
  "redirectUris": ["https://app.agency.how.co.th/auth/callback"],
  "webOrigins": ["https://app.agency.how.co.th"],
  "attributes": {
    "pkce.code.challenge.method": "S256",
    "post.logout.redirect.uris": "https://app.agency.how.co.th/auth/signed-out"
  }
}
JSON
}
CONSOLE_ID=$(kc get clients -r agency-os -q clientId=agency-os-console --fields id --format csv --noquotes)
if [ -z "$CONSOLE_ID" ]; then
  console_client | kc create clients -r agency-os -f - >/dev/null
  CONSOLE_ID=$(kc get clients -r agency-os -q clientId=agency-os-console --fields id --format csv --noquotes)
  echo "created client agency-os-console"
else
  # Re-apply the settings (and the secret from .env) on every run.
  console_client | kc update "clients/$CONSOLE_ID" -r agency-os -f - >/dev/null
fi
unset CONSOLE_CLIENT_SECRET

# Access tokens for the console carry the API as audience (the API checks `aud`).
if ! kc get "clients/$CONSOLE_ID/protocol-mappers/models" -r agency-os --fields name --format csv --noquotes | grep -qx 'agency-os-api audience'; then
  kc create "clients/$CONSOLE_ID/protocol-mappers/models" -r agency-os \
    -s 'name=agency-os-api audience' \
    -s protocol=openid-connect \
    -s protocolMapper=oidc-audience-mapper \
    -s 'config."included.custom.audience"=agency-os-api' \
    -s 'config."access.token.claim"=true' \
    -s 'config."id.token.claim"=false' >/dev/null
  echo "added audience mapper"
fi

# AI clients through MCP (ADR 0029): a public client, authorization code + PKCE S256 only,
# redirects to loopback addresses (native apps, RFC 8252) and the claude.ai connector callback.
# Tokens carry the API as audience: the MCP server passes them on to the API unchanged.
mcp_client() {
  cat <<'JSON'
{
  "clientId": "agency-os-mcp",
  "name": "Agency OS for AI clients (MCP)",
  "enabled": true,
  "publicClient": true,
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "implicitFlowEnabled": false,
  "serviceAccountsEnabled": false,
  "redirectUris": ["http://localhost/*", "http://127.0.0.1/*", "https://claude.ai/api/mcp/auth_callback"],
  "webOrigins": [],
  "attributes": { "pkce.code.challenge.method": "S256" }
}
JSON
}
MCP_ID=$(kc get clients -r agency-os -q clientId=agency-os-mcp --fields id --format csv --noquotes)
if [ -z "$MCP_ID" ]; then
  mcp_client | kc create clients -r agency-os -f - >/dev/null
  MCP_ID=$(kc get clients -r agency-os -q clientId=agency-os-mcp --fields id --format csv --noquotes)
  echo "created client agency-os-mcp"
else
  mcp_client | kc update "clients/$MCP_ID" -r agency-os -f - >/dev/null
fi
if ! kc get "clients/$MCP_ID/protocol-mappers/models" -r agency-os --fields name --format csv --noquotes | grep -qx 'agency-os-api audience'; then
  kc create "clients/$MCP_ID/protocol-mappers/models" -r agency-os \
    -s 'name=agency-os-api audience' \
    -s protocol=openid-connect \
    -s protocolMapper=oidc-audience-mapper \
    -s 'config."included.custom.audience"=agency-os-api' \
    -s 'config."access.token.claim"=true' \
    -s 'config."id.token.claim"=false' >/dev/null
  echo "added audience mapper to agency-os-mcp"
fi

# Provisioning (ADR 0048): the API's service account. Confidential, client credentials only (no
# browser flow), and its token carries one role, realm-management `manage-users`, scoped to this
# client (fullScopeAllowed=false). The `kc-admin-api` client scope adds the audience Keycloak's
# admin API requires. The secret comes from .env (generate-env.sh) on stdin, never argv.
PROVISIONER_CLIENT_SECRET=$(grep '^PROVISIONER_CLIENT_SECRET=' .env | cut -d= -f2-)
[ -n "$PROVISIONER_CLIENT_SECRET" ] || { echo "PROVISIONER_CLIENT_SECRET missing from .env (run ./generate-env.sh)" >&2; exit 1; }
provisioner_client() {
  cat <<JSON
{
  "clientId": "agency-os-provisioner",
  "name": "Agency OS provisioning (API service account)",
  "enabled": true,
  "publicClient": false,
  "clientAuthenticatorType": "client-secret",
  "secret": "$PROVISIONER_CLIENT_SECRET",
  "standardFlowEnabled": false,
  "directAccessGrantsEnabled": false,
  "implicitFlowEnabled": false,
  "serviceAccountsEnabled": true,
  "frontchannelLogout": false,
  "fullScopeAllowed": false
}
JSON
}
PROV_ID=$(kc get clients -r agency-os -q clientId=agency-os-provisioner --fields id --format csv --noquotes)
if [ -z "$PROV_ID" ]; then
  provisioner_client | kc create clients -r agency-os -f - >/dev/null
  PROV_ID=$(kc get clients -r agency-os -q clientId=agency-os-provisioner --fields id --format csv --noquotes)
  echo "created client agency-os-provisioner"
else
  provisioner_client | kc update "clients/$PROV_ID" -r agency-os -f - >/dev/null
fi
unset PROVISIONER_CLIENT_SECRET

# The service account may manage users, nothing else (no realm, client or role administration).
kc add-roles -r agency-os --uusername service-account-agency-os-provisioner \
  --cclientid realm-management --rolename manage-users >/dev/null
RM_ID=$(kc get clients -r agency-os -q clientId=realm-management --fields id --format csv --noquotes)
MANAGE_USERS_ID=$(kc get "clients/$RM_ID/roles/manage-users" -r agency-os --fields id --format csv --noquotes)
if ! kc get "clients/$PROV_ID/scope-mappings/clients/$RM_ID" -r agency-os --fields name --format csv --noquotes | grep -qx manage-users; then
  printf '[{"id":"%s","name":"manage-users"}]' "$MANAGE_USERS_ID" |
    kc create "clients/$PROV_ID/scope-mappings/clients/$RM_ID" -r agency-os -f - >/dev/null
  echo "scoped manage-users to agency-os-provisioner"
fi

# Keycloak's admin API only accepts tokens with its audience, which the `kc-admin-api` scope
# adds. Realms created before that scope existed may lack it: create it the same way.
ADMIN_SCOPE_ID=$(kc get client-scopes -r agency-os --fields id,name --format csv --noquotes | awk -F, '$2 == "kc-admin-api" { print $1 }')
if [ -z "$ADMIN_SCOPE_ID" ]; then
  kc create client-scopes -r agency-os -f - >/dev/null <<'JSON'
{
  "name": "kc-admin-api",
  "description": "Grants access to the Keycloak Admin REST API by adding its required audience to the token",
  "protocol": "openid-connect",
  "attributes": { "include.in.token.scope": "true", "display.on.consent.screen": "false" },
  "protocolMappers": [
    {
      "name": "admin-api-audience",
      "protocol": "openid-connect",
      "protocolMapper": "oidc-admin-api-audience-mapper",
      "config": { "access.token.claim": "true", "introspection.token.claim": "true" }
    }
  ]
}
JSON
  ADMIN_SCOPE_ID=$(kc get client-scopes -r agency-os --fields id,name --format csv --noquotes | awk -F, '$2 == "kc-admin-api" { print $1 }')
  echo "created client scope kc-admin-api"
fi
kc update "clients/$PROV_ID/default-client-scopes/$ADMIN_SCOPE_ID" -r agency-os >/dev/null

# The founder's account, with a one-time password that must be replaced at first sign-in.
if [ -z "$(kc get users -r agency-os -q username=founder --fields id --format csv --noquotes)" ]; then
  kc create users -r agency-os -s username=founder -s enabled=true \
    -s 'requiredActions=["UPDATE_PASSWORD"]' >/dev/null
  PASSWORD=$(openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-20)
  printf '%s\n' "$PASSWORD" > founder-initial-password
  chmod 600 founder-initial-password
  docker compose exec -T -e NEW_PASSWORD="$PASSWORD" keycloak sh -c \
    '/opt/keycloak/bin/kcadm.sh set-password -r agency-os --username founder --new-password "$NEW_PASSWORD" --temporary' >/dev/null
  unset PASSWORD
  echo "created user founder (one-time password in $(pwd)/founder-initial-password)"
fi
kc get users -r agency-os -q username=founder --fields id --format csv --noquotes
