#!/bin/bash
set -euo pipefail
udid=$1
mode=$2
bundle=com.tokeiyo929.contacts
folder="$(xcrun simctl get_app_container "$udid" "$bundle" data)/tmp/checks"
mkdir -p "$folder" smoke
# Only clear markers from this app's previous debug run.
rm -f "$folder"/{ack-*,now-*,result.txt,done.txt}
xcrun simctl launch --terminate-running-process "$udid" "$bundle" "-$mode" -AppleLanguages '(zh-Hans)' -AppleLocale zh_CN
trap 'xcrun simctl terminate "$udid" "$bundle" || true' EXIT
wait_for() {
  for ((i=0; i<300; i++)); do
    if [[ -f "$folder/$1" ]]; then return; fi
    if [[ -f "$folder/done.txt" ]]; then break; fi
    sleep 0.2
  done
  echo "Missing $1"
  cat "$folder/result.txt" || true
  exit 1
}
if [[ "$mode" == autoSmoke ]]; then
  for name in login directory search profile family phones edit relative; do
    wait_for "now-$name"
    xcrun simctl io "$udid" screenshot "smoke/$name.png"
    touch "$folder/ack-$name"
  done
fi
wait_for done.txt
cat "$folder/result.txt"
grep -qx PASS "$folder/result.txt"
