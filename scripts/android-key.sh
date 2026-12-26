#!/bin/sh
# Creates the key that signs the app of Android, only once. Phones only take a new version if it has the same one:
# if it is lost, everybody has to uninstall the app. Keep a copy of both files out of this computer, and never in git
set -eu

KEY="${ANDROID_KEY:-$HOME/.config/vitral/android.jks}"
PASS="${KEY%.jks}.pass"

if [ -e "$KEY" ]; then
    echo "It is already there: $KEY"
    exit 0
fi

umask 077
mkdir -p "$(dirname "$KEY")"
head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > "$PASS"
keytool -genkeypair -keystore "$KEY" -storepass:file "$PASS" -alias vitral -keyalg EC -groupname secp256r1 \
    -validity 36500 -dname CN=Vitral
echo "Made. Keep a copy of these two:"
echo "  $KEY"
echo "  $PASS"
