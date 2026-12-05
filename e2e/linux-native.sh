#!/usr/bin/env bash
set -euo pipefail
export XDG_DATA_HOME="$RUNNER_TEMP/dopame-smoke-data"
export XDG_CONFIG_HOME="$RUNNER_TEMP/dopame-smoke-config"
export XDG_CACHE_HOME="$RUNNER_TEMP/dopame-smoke-cache"
mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
stop() {
  acdev stop >/dev/null 2>&1 || true
}
trap stop EXIT
start() {
  acdev dev --headless > "$RUNNER_TEMP/dopame-runtime.log" 2>&1 &
  for i in $(seq 1 50); do
    if acdev inspect --find '素材下载器' >/dev/null 2>&1; then return; fi
    sleep 1
  done
  cat "$RUNNER_TEMP/dopame-runtime.log"
  return 1
}
click() {
  local label
  label=$(jq -cn --arg name "$1" '$name')
  acdev inspect --offscreen --find "$1"
  test "$(acdev eval ytdlp-looplulu "(() => { const b = Array.from(document.querySelectorAll('button')).find(el => el.getClientRects().length && !el.disabled && (el.getAttribute('aria-label') || el.textContent.trim()) === $label); if (!b) return false; b.click(); return true; })()")" = true
}
see() {
  for i in $(seq 1 25); do
    if acdev inspect --offscreen --find "$1"; then return; fi
    sleep 1
  done
  acdev inspect --offscreen
  cat "$RUNNER_TEMP/dopame-runtime.log"
  return 1
}
start
if [[ "${1:-}" == actions ]]; then
  url=http://acde.local/sample.mp4
  acdev action ytdlp-looplulu inspect_video "{\"url\":\"$url\"}" | jq -e '.ok and (.output.formats | length > 0)'
  acdev action ytdlp-looplulu download_video "{\"url\":\"$url\",\"format\":\"mp4\",\"title\":\"直调视频验收\"}" | jq -e '.ok and (.output.id | length > 0)'
  acdev action ytdlp-looplulu extract_mp3 "{\"url\":\"$url\",\"title\":\"直调音频验收\"}" | jq -e '.ok and (.output.id | length > 0)'
  see '打开文件 直调视频验收'
  see '打开文件 直调音频验收'
  exit
fi
click '填入示例链接'
click '解析链接'
see '可选格式'
format_ref=$(acdev inspect --offscreen --find '可选格式' | sed -nE 's/.*- combobox .*\[([[:alnum:].]+)\].*/\1/p' | head -1)
test -n "$format_ref"
acdev act "$format_ref" select mp4
click '下载所选格式'
see '下载完成，已保存到下载历史。'
click '提取 MP3'
see 'MP3 已保存到下载历史。'
stop
start
for format in MP4 MP3; do
  see "打开文件 内置示例视频 · $format"
  click "打开文件 内置示例视频 · $format"
  click '播放'
  see '暂停'
  if [[ "$format" == MP4 ]]; then element=video; else element=audio; fi
  sleep 1
  test "$(acdev eval ytdlp-looplulu "document.querySelector('$element').currentTime > 0")" = true
  click '暂停'
done