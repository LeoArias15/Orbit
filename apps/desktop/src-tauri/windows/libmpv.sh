#!/usr/bin/env bash
# Deja en target/libmpv lo que Orbit lleva dentro en Windows: libmpv, que reproduce el
# video, y el cargador de Vulkan, que libmpv exige y no todas las computadoras tienen.
set -euo pipefail

mpv="mpv-dev-x86_64-20261108-git-55d3feb45c.7z"
mpv_sum="7c147cb7ceaba717414e782ef4398de728f679db6e86daaa8aeb175670cb7994"
vulkan="1.4.341.0"
vulkan_sum="20571dcc8292b80a47d68bbbfa4094d87044041f50f4e2e1f326a01e3732b226"

folder="$(cd "$(dirname "$0")/../../../.." && pwd)/target/libmpv"
mkdir -p "$folder"
cd "$folder"

get() { # dirección, archivo, sha256
  curl --fail --silent --show-error --location --retry 5 --retry-all-errors --output "$2" "$1"
  echo "$3  $2" | sha256sum --check --quiet
}

get "https://downloads.sourceforge.net/project/mpv-player-windows/libmpv/$mpv" mpv.7z "$mpv_sum"
get "https://sdk.lunarg.com/sdk/download/$vulkan/windows/VulkanRT-X64-$vulkan-Components.zip" vulkan.zip "$vulkan_sum"
7z e -y mpv.7z libmpv-2.dll libmpv.dll.a >/dev/null
7z e -y vulkan.zip "VulkanRT-X64-$vulkan-Components/x64/vulkan-1.dll" \
  "VulkanRT-X64-$vulkan-Components/VulkanRT-License.txt" >/dev/null
# El nombre que busca el enlazador de Microsoft.
cp libmpv.dll.a mpv.lib
rm mpv.7z vulkan.zip
ls -l
