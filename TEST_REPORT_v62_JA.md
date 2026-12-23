# NEON NAV v62 テストレポート

## 静的検査
- PBF Worker構文: PASS (`node --check`)
- Service Worker構文: PASS (`node --check`)
- HTML内JavaScript: 3/3 PASS (`node --check`)
- HTML ID: 120件、重複なし
- Worker内に旧「1,200,000点の安全上限」エラー文字列: なし
- Worker version handshake: v62
- Worker URL: `pbf-worker.js?v=62`
- Service Worker registration/cache: v62 / `updateViaCache: none`
- PBF解析キャッシュ: v4
- 道路グラフキャッシュ: v3読込・保存
- 標準node-first PBF: 1回の全体ストリーム走査
- 非標準node-after-way PBF: ways-only互換再走査
- Worker chunk ACK window: 2
- way重複・部分形状改善: geometry quality mapで再処理
- segment重複排除: Node smoke test PASS（部分way→改善wayを2回mergeしても重複辺なし）
- オンラインタイル: 0.15度、隣接8セル先読み、外部API同時リクエスト1
- ZIP CRC: PASS

## 未実施
- `japan-261222.osm.pbf` 実ファイルの解析時間・容量測定
- 初期チャンク到達が60秒以内かの実機測定
- Chrome / FirefoxでのWorker＋IndexedDB実動作
- 全国規模PBFの最終グラフ構築・経路品質・実メモリ測定
- 実ブラウザでの描画E2E

## 解釈と制約
v62は標準node-first PBFで全体走査回数を2回から1回に減らし、wayをチャンク単位でメインスレッドへ逐次反映します。ただしPBFのnodeブロックを走査し終える前に道路wayを確定できないため、ファイルサイズやCPU/IndexedDB性能によって初期チャンク到達に時間がかかる可能性があります。全国PBFの初回インポートを必ず60秒以内と保証できません。

ブラウザのRAM・IndexedDB容量・CPU時間は有限です。Worker側の固定1,200,000点拒否は撤去済みですが、最終道路グラフとルート探索には端末別安全予算があります。「完全に無制限」を保証するものではありません。
