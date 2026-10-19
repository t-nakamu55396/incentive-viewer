'use strict';

/**
 * JST（日本時間）の日時文字列を作る共通関数。
 *
 * 表記は ISO 8601 の `+09:00` 付き（例: 2026-10-19T18:26:50.016+09:00）。
 * 人が読む時刻（JST）と、`new Date()` で読んだ時の時刻が一致する。
 * 既存データには旧表記（JST の時刻に `Z` を付けたもの）が残るため、比較の際は注意すること。
 */

/** JST の時刻を +09:00 付きの文字列にする（date 省略時は現在時刻） */
function toJstIso(date = new Date()) {
  const jst = new Date(date.getTime() + 9 * 3600000);
  // jst の UTC 成分が JST の壁時計の値になる
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return (
    `${jst.getUTCFullYear()}-${pad(jst.getUTCMonth() + 1)}-${pad(jst.getUTCDate())}` +
    `T${pad(jst.getUTCHours())}:${pad(jst.getUTCMinutes())}:${pad(jst.getUTCSeconds())}` +
    `.${pad(jst.getUTCMilliseconds(), 3)}+09:00`
  );
}

/** 現在の JST 時刻（+09:00 付き） */
function getNowJst() {
  return toJstIso(new Date());
}

module.exports = { getNowJst, toJstIso };
