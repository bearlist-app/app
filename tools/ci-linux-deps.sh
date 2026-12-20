#!/usr/bin/env bash
# GitHub's Ubuntu 24.04 runners may have different routes to each mirror.
set -euo pipefail
mirrors=(
  https://archive.ubuntu.com/ubuntu
  https://mirrors.edge.kernel.org/ubuntu
  https://mirrors.aliyun.com/ubuntu
  https://repo.huaweicloud.com/ubuntu
  https://mirrors.cloud.tencent.com/ubuntu
  https://mirrors.tuna.tsinghua.edu.cn/ubuntu
)
dir=$(mktemp -d)
chmod 755 "$dir"
list="$dir/ubuntu.list"
probe() {
  local url=$1 speed
  speed=$(curl -q -fsS --connect-timeout 5 --max-time 15 --range 0-524287 \
    -o /dev/null -w '%{speed_download}' "$url/dists/noble/main/binary-amd64/Packages.xz") || speed=0
  printf '%s %s\n' "$speed" "$url"
}
for index in "${!mirrors[@]}"; do
  probe "${mirrors[index]}" > "$dir/$index.speed" &
done
wait
# Only use the fixed URLs above. APT verifies signed metadata and package hashes.
opts=(-o "Dir::Etc::sourcelist=$list" -o Dir::Etc::sourceparts=-
      -o Acquire::Languages=none -o Acquire::Retries=1 -o Acquire::https::Timeout=25
      -o Acquire::IndexTargets::deb::DEP-11::DefaultEnabled=false)
packages=(libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev)
mapfile -t ranked < <(LC_ALL=C sort -s -nr -k1,1 "$dir"/*.speed)
for row in "${ranked[@]}"; do
  mirror=${row#* }
  echo "Ubuntu mirror: $mirror (${row%% *} bytes/s)"
  for suite in noble noble-updates noble-security; do
    echo "deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] $mirror/ $suite main universe"
  done > "$list"
  # Limit only downloads. Never interrupt dpkg while installing.
  if sudo timeout 240 apt-get "${opts[@]}" update --error-on=any &&
     sudo timeout 480 apt-get "${opts[@]}" install --no-install-recommends --download-only -y "${packages[@]}"; then
    sudo apt-get "${opts[@]}" install --no-install-recommends --no-download -y "${packages[@]}"
    exit 0
  fi
  echo "::warning::Download failed or timed out on $mirror, trying the next mirror"
done
echo '::error::No Ubuntu mirror completed the dependency download'
exit 1
