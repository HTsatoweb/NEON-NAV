# NEON NAV v65 テスト報告

## この環境で実行した検査
- `index.html` 内のJavaScript 3ブロック：Node.js構文検査 PASS
- `pbf-worker.js`：Node.js構文検査 PASS
- `route-worker.js`：Node.js構文検査 PASS
- `sw.js`：Node.js構文検査 PASS
- PBF Workerの起動時 `worker-ready`（parserVersion 65 / 固有buildId）：VMスモークテスト PASS
- ルートWorkerの初期化・version 65応答：VMスモークテスト PASS
- 合成有向グラフの最短路：期待ノード列・コストと一致 PASS
- 同一合成グラフで第2・第3候補へ切り替えるblocked-edge探索：PASS
- v65のWorker URL、Service Worker登録URL、キャッシュ名前空間の一貫性：静的検査 PASS
- PBF道路出力チャンク240件、IndexedDBノード一時保存バッチ9,000件、wayバッチ192件：静的検査 PASS
- PBF固定1,200,000点エラー文字列・固定ノード上限の存在：検出なし PASS
- ZIP CRC整合性：ビルド後に検査

## 未実施の試験
- 実際の日本全国PBF（`japan-261222.osm.pbf`）を読み込んで完走させる試験。
- Firefox/Chromeの実機でのWorker配信・Service Worker更新・巨大IndexedDB容量のE2E試験。
- 長時間・大規模ネットワーク経路での描画負荷/メモリ試験。
- Leaflet/外部地図タイルサーバーを使った実地図描画の目視検査。

## 既知の仕様制約
標準OSM PBFは一般的なファイル構造のままでは任意の地理範囲へ直接ランダムアクセスできません。未解析の地域は初回にストリーム走査し、解析結果をIndexedDBへ保存して対象範囲を再利用します。ブラウザのRAM・IndexedDB容量・CPU時間に物理上限があるため、無限距離・無限件数や全国PBFの1分以内完了は保証できません。
