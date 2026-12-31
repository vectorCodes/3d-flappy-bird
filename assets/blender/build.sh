#!/bin/zsh
# Rebuilds game assets in public/assets. Usage: build.sh [script.py [args]]; no arguments builds everything.
# pine.py comes last: its pine replaces the thinner one from textures.py and plants.py.
cd "${0:h}" || exit 1
BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { "$BLENDER" -b --factory-startup --python-exit-code 1 --python "$1" -- "${@:2}"; }
if (( $# )); then run "$@"; else run sky.py && run nightsky.py && run textures.py && run plants.py && run props.py && run stone.py && run desert.py && run pine.py && run birds.py && run pip.py && run tunnel.py; fi
