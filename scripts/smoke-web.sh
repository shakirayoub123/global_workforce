#!/usr/bin/env bash
# End-to-end smoke test through the web app (as a browser would use it):
# sign up -> company setup -> dashboard -> team page -> switch company -> invite a manager
# who signs up and joins -> add a worker who signs in with a PIN -> sign out -> old session refused.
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
FIRST_ID=$(grep -o '"company":{"id":"[^"]*"' "$BODY" | cut -d'"' -f6)
FIRST_COMPANY_JSON=$(cat "$BODY")

echo "4. The dashboard renders for the signed-in admin"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" "$WEB/dashboard")
[ "$code" = 200 ] || fail "dashboard returned $code"
grep -q 'Welcome' "$BODY" || fail "dashboard has no welcome heading"
grep -q "$EMAIL" "$BODY" || fail "dashboard doesn't show the signed-in user's email"
grep -q "$COMPANY" "$BODY" || fail "dashboard doesn't show the new company"
grep -q 'Getting started' "$BODY" || fail "dashboard is missing the setup checklist"

echo "5. The Team page lists the admin"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" "$WEB/team")
[ "$code" = 200 ] || fail "team page returned $code"
grep -q "$EMAIL" "$BODY" || fail "team page doesn't list the admin"

echo "6. With a second company, the remembered company picks what the Team page shows"
SECOND="Smoke Two $RANDOM"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -d "{\"name\":\"$SECOND\"}" "$WEB/api/v1/companies")
[ "$code" = 201 ] || { cat "$BODY"; fail "second company returned $code"; }
SECOND_ID=$(grep -o '"company":{"id":"[^"]*"' "$BODY" | cut -d'"' -f6)
SESSION=$(awk '$6 ~ /session_token$/ { print $6 "=" $7 }' "$JAR")
[ -n "$FIRST_ID" ] && [ -n "$SECOND_ID" ] && [ -n "$SESSION" ] || fail "could not read the company id or session cookie"
for pick in "$FIRST_ID:$COMPANY" "$SECOND_ID:$SECOND"; do
  curl -s -o "$BODY" -H "Cookie: $SESSION; wf_company=${pick%%:*}" "$WEB/team"
  grep -Eq "Everyone in (<!-- -->)?${pick#*:}" "$BODY" || fail "team page isn't showing ${pick#*:}"
done

echo "7. The admin invites a manager, who signs up from the link and joins"
INVITEE="invitee-$(date +%s)-$RANDOM@example.test"
INVITEE_JAR="$(mktemp)"
trap 'rm -f "$JAR" "$OLD_JAR" "$BODY" "$INVITEE_JAR"' EXIT
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" -H "X-Company-Id: $FIRST_ID" \
  -d "{\"email\":\"$INVITEE\",\"role\":\"manager\"}" "$WEB/api/v1/invitations")
[ "$code" = 201 ] || { cat "$BODY"; fail "create invitation returned $code"; }
TOKEN=$(grep -o '"token":"[^"]*"' "$BODY" | cut -d'"' -f4)
[ -n "$TOKEN" ] || fail "no invitation token in the response"
code=$(curl -s -o "$BODY" -w '%{http_code}' "$WEB/invite/$TOKEN")
[ "$code" = 200 ] || fail "invite page returned $code when signed out"
grep -Eq "Join (<!-- -->)?$COMPANY" "$BODY" || fail "invite page doesn't name the company"
code=$(curl -s -o "$BODY" -w '%{http_code}' -c "$INVITEE_JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -d "{\"name\":\"Invited Manager\",\"email\":\"$INVITEE\",\"password\":\"smoke-test-password\"}" \
  "$WEB/api/v1/auth/sign-up/email")
[ "$code" = 200 ] || { cat "$BODY"; fail "invitee sign-up returned $code"; }
curl -s -o "$BODY" -b "$INVITEE_JAR" "$WEB/invite/$TOKEN"
grep -q 'Accept invitation' "$BODY" || fail "invite page doesn't offer to accept"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$INVITEE_JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" \
  -d "{\"token\":\"$TOKEN\"}" "$WEB/api/v1/invitations/accept")
[ "$code" = 200 ] || { cat "$BODY"; fail "accept returned $code"; }
curl -s -o "$BODY" -b "$INVITEE_JAR" "$WEB/team"
grep -q "$EMAIL" "$BODY" && grep -q "$INVITEE" "$BODY" || fail "the new manager's team page is missing people"

echo "8. The admin adds a worker, who signs in with company code + employee code + PIN"
WORKER_JAR="$(mktemp)"
trap 'rm -f "$JAR" "$OLD_JAR" "$BODY" "$INVITEE_JAR" "$WORKER_JAR"' EXIT
SLUG=$(grep -o '"slug":"[^"]*"' <<<"$FIRST_COMPANY_JSON" | cut -d'"' -f4)
WCODE="W-$RANDOM"
code=$(curl -s -o "$BODY" -w '%{http_code}' -b "$JAR" \
  -H 'Content-Type: application/json' -H "Origin: $WEB" -H "X-Company-Id: $FIRST_ID" \
  -d "{\"name\":\"Smoke Worker\",\"employeeCode\":\"$WCODE\",\"pin\":\"4821\"}" \
  "$WEB/api/v1/members/workers")
[ "$code" = 201 ] || { cat "$BODY"; fail "add worker returned $code"; }
pin_login() {
  curl -s -o "$BODY" -w '%{http_code}' -c "$WORKER_JAR" \
    -H 'Content-Type: application/json' -H "Origin: $WEB" \
    -d "{\"companyCode\":\"$SLUG\",\"employeeCode\":\"$WCODE\",\"pin\":\"$1\"}" \
    "$WEB/api/v1/auth/pin-login"
}
code=$(pin_login 9999)
[ "$code" = 401 ] || fail "a wrong PIN returned $code"
code=$(pin_login 4821)
[ "$code" = 200 ] || { cat "$BODY"; fail "PIN login returned $code"; }
curl -s -o "$BODY" -b "$WORKER_JAR" "$WEB/dashboard"
grep -Eq "Welcome, (<!-- -->)?Smoke" "$BODY" || fail "the worker's dashboard didn't load"
grep -q "Check in and out" "$BODY" || fail "the worker sees the admin dashboard"
curl -s -o "$BODY" -b "$WORKER_JAR" "$WEB/team"
grep -q "No access" "$BODY" || fail "a worker can open the Team page"

echo "9. Sign out; the old session cookie no longer opens the dashboard"
cp "$JAR" "$OLD_JAR"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -c "$JAR" -X POST \
  -H 'Content-Type: application/json' -H "Origin: $WEB" -d '{}' "$WEB/api/v1/auth/sign-out")
[ "$code" = 200 ] || fail "sign-out returned $code"
location=$(curl -s -o /dev/null -w '%{redirect_url}' -b "$OLD_JAR" "$WEB/dashboard")
[[ "$location" == */login ]] || fail "old session still opens the dashboard (redirect: '$location')"

echo "OK: sign up -> company setup -> dashboard -> team -> switch company -> invite -> worker PIN login -> sign out"
