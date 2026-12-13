#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 2 ]]; then
    printf 'Usage: %s <glyph-checkout> <studio-sample-zip>\n' "$0" >&2
    exit 2
fi
glyph=$(realpath "$1")
bundle=$(realpath "$2")
shopt -s nullglob
jars=("$glyph"/build/libs/Glyph-paper-*.jar)
if [[ ${#jars[@]} -ne 1 ]]; then
    printf 'Build the Glyph Paper distribution and writeCompatibilityClasspath first.\n' >&2
    exit 1
fi
classpath_file="$glyph/glyph-paper-api/build/reports/compatibility-classpath.txt"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
unzip -q "$bundle" -d "$work/bundle"
classpath="${jars[0]}:$(cat "$classpath_file")"
"${JAVA_HOME:?Set JAVA_HOME to Java 25}/bin/java" -cp "$classpath" \
    "$(dirname "$0")/VerifyGlyphExport.java" "$work/bundle" "${jars[0]}" "$work/data"
