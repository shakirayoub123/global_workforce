#!/usr/bin/env bash
# End-to-end smoke test through the web app (as a browser would use it):
# sign up -> company setup -> dashboard shows user and company -> sign out -> old session refused.
# Needs the API, the web app and a migrated database running. Used by CI's database job.
set -euo pipefail

WEB="${WEB_URL:-http://localhost:3000}"
EMAIL="smoke-$(date +%s)-$RANDOM@example.test"
JAR="$(mktemp)"
OLD_JAR="$(mktemp)"
BODY="$(mktemp)"
trap 'rm -f "$JAR" "$OLD_JAR" "$BODY"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

echo "1. Sign up through the web app's /api proxy"
code=$(curl -s -o "$BODY" -w '%{http_code}' -c "$JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -d "{\"name\":\"Smoke Test\",\"email\":\"$EMAIL\",\"password\":\"smoke-test-password\"}" \
  "$WEB/api/v1/auth/sign-up/email")
[ "$code" = 200 ] || { cat "$BODY"; fail "sign-up returned $code"; }
grep -q 'session_token' "$JAR" || fail "no session cookie was set on the web origin"

echo "2. Without a company, the dashboard sends the user to company setup"
location=$(curl -s -o /dev/null -w '%{redirect_url}' -b "$JAR" "$WEB/dashboard")
[[ "$location" == */onboarding ]] || fail "dashboard should redirect to /onboarding (redirect: '$location')"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" "$WEB/onboarding")
[ "$code" = 200 ] || fail "onboarding returned $code"
grep -q 'Set up your company' "$BODY" || fail "onboarding page is missing its form"

echo "3. Create the company through the web app's /api proxy"
COMPANY="Smoke Builders $RANDOM"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -d "{\"name\":\"$COMPANY\",\"timezone\":\"Asia/Kolkata\"}" "$WEB/api/v1/companies")
[ "$code" = 201 ] || { cat "$BODY"; fail "create company returned $code"; }

echo "4. The dashboard renders for the signed-in admin"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" "$WEB/dashboard")
[ "$code" = 200 ] || fail "dashboard returned $code"
grep -q 'Welcome' "$BODY" || fail "dashboard has no welcome heading"
grep -q "$EMAIL" "$BODY" || fail "dashboard doesn't show the signed-in user's email"
grep -q "$COMPANY" "$BODY" || fail "dashboard doesn't show the new company"
grep -q 'Getting started' "$BODY" || fail "dashboard is missing the setup checklist"

echo "5. Sign out; the old session cookie no longer opens the dashboard"
cp "$JAR" "$OLD_JAR"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -c "$JAR" -X POST \
  -H 'Content-Type: application/json' -H "Origin: $WEB" -d '{}' "$WEB/api/v1/auth/sign-out")
[ "$code" = 200 ] || fail "sign-out returned $code"
location=$(curl -s -o /dev/null -w '%{redirect_url}' -b "$OLD_JAR" "$WEB/dashboard")
[[ "$location" == */login ]] || fail "old session still opens the dashboard (redirect: '$location')"

echo "OK: sign up -> company setup -> dashboard -> sign out"
