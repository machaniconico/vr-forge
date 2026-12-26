#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/build-win.sh [--nsis] [--stage DIR] [--deploy-dir DIR]

Build and verify the frontend in WSL2, then build the portable EXE using
Windows Cargo and cargo-tauri. Accepts absolute Windows drive or WSL paths.

  --stage DIR       Overrides WIN_STAGE (default: C:\Users\macha\AppData\Local\VRForge-build)
  --deploy-dir DIR  Overrides WIN_DEPLOY_DIR (default: C:\Users\macha\AppData\Local\VRForge)
  --nsis            Also build and publish the NSIS installer (*-setup.exe)

The EXE is copied to dist-win/VR Forge.exe and the deployment directory.
EOF
}

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

stage=${WIN_STAGE:-'C:\Users\macha\AppData\Local\VRForge-build'}
deploy_dir=${WIN_DEPLOY_DIR:-'C:\Users\macha\AppData\Local\VRForge'}
nsis=false
while (( $# > 0 )); do
  case $1 in
    --nsis) nsis=true; shift ;;
    --stage|--deploy-dir)
      [[ $# -ge 2 && -n $2 && $2 != --* ]] || die "Missing directory for $1"
      if [[ $1 == --stage ]]; then stage=$2; else deploy_dir=$2; fi
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown argument: $1 (see --help)" ;;
  esac
done

for command in pnpm rsync wslpath powershell.exe iconv base64; do
  command -v "$command" >/dev/null || die "Required command unavailable: $command"
done

windows_dir() {
  local path=$1 windows_path
  if [[ $path =~ ^[[:alpha:]]:[/\\] ]]; then
    path=$(wslpath -u "$path") || die "Cannot convert Windows path: $1"
  fi
  [[ $path == /* ]] || die "Expected an absolute directory: $1"
  path=$(realpath -m -- "$path")
  windows_path=$(wslpath -w "$path") || die "Cannot convert WSL path: $path"
  [[ $windows_path =~ ^[[:alpha:]]:[/\\] ]] || die "Expected a Windows drive directory: $path"
  printf '%s\n' "$path"
}

repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
cd -- "$repo_dir"
stage=$(windows_dir "$stage")
deploy_dir=$(windows_dir "$deploy_dir")
case $stage/ in
  "$repo_dir/dist/"*|"$repo_dir/src-tauri/"*) die 'The stage must be outside dist/ and src-tauri/' ;;
esac

pnpm build
pnpm verify:bundle

mkdir -p -- "$stage"
build_dir=$(mktemp -d -- "$stage/build.XXXXXXXX")
temp_exe=
cleanup() {
  if [[ -n $temp_exe ]]; then rm -f -- "$temp_exe"; fi
  rm -rf -- "$build_dir"
}
trap cleanup EXIT

mkdir -- "$build_dir/dist" "$build_dir/src-tauri"
rsync -r -- dist/ "$build_dir/dist/"
rsync -r --exclude='/target/' --exclude='/gen/schemas/' -- src-tauri/ "$build_dir/src-tauri/"

# Use the prebuilt frontend and give the Windows executable a predictable name.
if [[ $nsis == true ]]; then
  bundle_args='--bundles nsis'
  cat > "$build_dir/vr-forge-build.json" <<'EOF'
{"build":{"beforeBuildCommand":null},"mainBinaryName":"vr-forge","bundle":{"active":true,"targets":["nsis"]}}
EOF
else
  bundle_args=--no-bundle
  cat > "$build_dir/vr-forge-build.json" <<'EOF'
{"build":{"beforeBuildCommand":null},"mainBinaryName":"vr-forge"}
EOF
fi

win_build_dir=$(wslpath -w "$build_dir")
for q in "'" '‘' '’' '‚' '‛'; do
  win_build_dir=${win_build_dir//"$q"/"$q$q"}
done
# Encode the command to preserve paths with spaces, quotes and non-ASCII characters.
build_command=$(iconv -f UTF-8 -t UTF-16LE <<EOF | base64 -w0
\$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath '$win_build_dir'
\$rustInfo = & rustc.exe -vV
if (\$LASTEXITCODE -ne 0) { exit \$LASTEXITCODE }
\$hostLine = \$rustInfo | Select-String '^host: (\S+-windows-\S+)$'
if (-not \$hostLine) { throw 'Windows Rust host target could not be detected' }
\$target = \$hostLine.Matches[0].Groups[1].Value
\$env:CARGO_TARGET_DIR = Join-Path (Get-Location).Path 'src-tauri/target'
\$config = Join-Path (Get-Location).Path 'vr-forge-build.json'
& cargo.exe tauri build $bundle_args --ci --target \$target --config \$config -- --locked
if (\$LASTEXITCODE -ne 0) { exit \$LASTEXITCODE }
\$exe = Join-Path \$env:CARGO_TARGET_DIR "\$target/release/vr-forge.exe"
Copy-Item -LiteralPath \$exe -Destination 'VR Forge.exe'
if (\$$nsis) {
  \$nsisDir = Join-Path \$env:CARGO_TARGET_DIR "\$target/release/bundle/nsis"
  \$installers = @(Get-ChildItem -LiteralPath \$nsisDir -Filter '*-setup.exe' -File)
  if (\$installers.Count -ne 1) { throw "Expected exactly one NSIS installer in \$nsisDir" }
  Copy-Item -LiteralPath \$installers[0].FullName -Destination '.'
}
EOF
)
powershell.exe -NoProfile -NonInteractive -EncodedCommand "$build_command"

exes=("$build_dir/VR Forge.exe")
if [[ $nsis == true ]]; then
  exes+=("$build_dir/"*-setup.exe)
fi
for exe in "${exes[@]}"; do
  [[ -s $exe ]] || die "Windows build did not produce an executable: $exe"
done

for output_dir in "$repo_dir/dist-win" "$deploy_dir"; do
  mkdir -p -- "$output_dir"
  for exe in "${exes[@]}"; do
    output="$output_dir/${exe##*/}"
    temp_exe=$(mktemp -- "$output_dir/.vr-forge.XXXXXXXX")
    install -m 755 -- "$exe" "$temp_exe"
    mv -fT -- "$temp_exe" "$output"
    temp_exe=
    printf 'Published %s\n' "$output"
  done
done
