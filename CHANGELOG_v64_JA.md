# NEON NAV v64 変更履歴

- PBF WorkerとK-shortest route Workerをv64へ更新し、index.htmlから両方のバージョンを確認。
- PBF Worker/route WorkerをService Workerキャッシュから除外し、ネットワークから取得するよう変更。古いWorkerが残る問題の再発を防止。
- K-shortest経路計算をBlob Workerから同一オリジンのroute-worker.jsへ移行し、Blob Workerを禁止するCSPによる複数ルート計算失敗を回避。
- PBF解析済み範囲の再利用条件を拡張。以前の解析帯が新しい検索帯を完全に包含する場合は保存済みwayチャンクを再利用。
- v63のキャッシュ済み解析データはそのまま維持。既存IndexedDBの削除やDBスキーマの破壊的変更は行わない。
- にょきにょき描画Canvasの表示判定を保持レコードに基づくよう補強。

## 注記
- `.osm.pbf` 初回走査の必要性とブラウザの物理的なメモリ/保存容量制約は残る。
- 全てのルートが必ず見つかる、完全無制限、全国PBFの1分以内完了は保証しない。
