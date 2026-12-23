# NEON NAV v61 変更履歴

## PBF大規模ファイル対応
- PBF Workerの固定1,200,000ノード上限を撤去。
- 検索帯内ノード座標を巨大なJavaScript MapではなくIndexedDBへ6,000件ずつ書き込み。
- 道路way抽出時はBloom filterで候補参照を先行判定し、IndexedDBから必要座標を小バッチで取得。
- PBFファイル全体をArrayBufferへ複製しないストリーミング方式を維持。
- 一時ノードDBは解析終了・エラー時に削除。
- 保存領域不足時はQuotaExceeded相当の明示エラーを表示。固定ノード数エラーでは停止しない。
- PBF解析キャッシュバージョンを3へ更新。旧キャッシュの誤再利用を防止。

## 古いWorkerの配信・キャッシュ対策
- Worker URLを `pbf-worker.js?v=61` に変更。
- Service Worker shell cacheを `neon-nav-shell-v61` に更新。
- Service Workerのプリキャッシュ対象もv61 Workerへ更新。

## 安全上の制約
- 1,200,000点の固定パーサー上限はなくしたが、IndexedDBの実際の保存容量、ブラウザのメモリ、最終道路グラフの処理能力は有限。
- 最終道路グラフには端末メモリに応じた枝数予算が残る。ブラウザで「完全に無制限」を保証することはできない。
- 実PBFの大容量ベンチマークは未実施。
