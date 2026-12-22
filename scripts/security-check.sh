#!/usr/bin/env bash
# Basic security checks. Run from the repo root.
fail=0

echo "== 1. Dependency vulnerabilities =="
npm audit --omit=dev || fail=1

echo; echo "== 2. .env files must be ignored by git =="
if git ls-files | grep -E '(^|/)\.env($|\.)' | grep -v '\.example$'; then
  echo "FAIL: .env file is tracked by git"; fail=1
else
  echo "OK"
fi

echo; echo "== 3. Backups, keys and database files must not be tracked =="
if git ls-files | grep -Ei '\.(pem|key|dump|enc|db)$|backups/'; then
  echo "FAIL: sensitive files are tracked"; fail=1
else
  echo "OK"
fi

echo; echo "== 4. Hard-coded secrets in source =="
if grep -RInE "(password|secret|api[_-]?key|token|pepper)[\"' ]*[:=][\"' ]*[A-Za-z0-9/+=_-]{8,}" \
  --include=*.ts --include=*.tsx --include=*.js --include=*.json \
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=dist \
  --exclude=package-lock.json --exclude=*.test.ts . ; then
  echo "REVIEW the lines above"; fail=1
else
  echo "OK"
fi

echo; echo "== 5. Secrets in git history =="
if git log -p --all -S"PRIVATE KEY" --oneline | head -n 1 | grep -q .; then
  echo "REVIEW: possible private key in history"; fail=1
else
  echo "OK"
fi

echo; [ $fail -eq 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS NEED ATTENTION"
exit $fail