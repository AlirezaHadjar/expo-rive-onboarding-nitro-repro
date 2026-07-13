#!/usr/bin/env bash
set -euo pipefail

BUNDLE_ID="com.alirezahadjar.rivenitrorepro"
APP_NAME="RiveNitroRepro"
TIMEOUT_SECONDS="${1:-180}"

if ! [[ "$TIMEOUT_SECONDS" =~ ^[0-9]+$ ]]; then
  echo "Usage: bun run repro:crash [timeout_seconds]" >&2
  exit 2
fi

before="$(ls -t "$HOME"/Library/Logs/DiagnosticReports/"$APP_NAME"-*.ips 2>/dev/null | head -1 || true)"

xcrun simctl terminate booted "$BUNDLE_ID" >/dev/null 2>&1 || true
xcrun simctl launch booted "$BUNDLE_ID" >/dev/null

echo "Watching for $APP_NAME crash for ${TIMEOUT_SECONDS}s..."
echo "Previous latest crash: ${before:-none}"

elapsed=0
while [ "$elapsed" -lt "$TIMEOUT_SECONDS" ]; do
  sleep 5
  elapsed=$((elapsed + 5))
  after="$(ls -t "$HOME"/Library/Logs/DiagnosticReports/"$APP_NAME"-*.ips 2>/dev/null | head -1 || true)"

  if [ -n "$after" ] && [ "$after" != "$before" ]; then
    echo "CRASH elapsed=${elapsed}s file=$after"
    perl -0777 -ne '
      my ($capture)=/"captureTime" : "([^"]+)"/;
      my ($launch)=/"procLaunch" : "([^"]+)"/;
      my ($exception)=/"exception" : \{([^\n]+?)\}/;
      my @symbols=/"symbol":"([^"]+)"/g;
      print "launch=$launch\n";
      print "capture=$capture\n";
      print "exception={$exception}\n";
      print "frames=" . join(" | ", @symbols[0..18]) . "\n";
    ' "$after"
    exit 0
  fi
done

echo "NO_CRASH elapsed=${TIMEOUT_SECONDS}s latest=${after:-none}"
exit 1
