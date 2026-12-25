# NEON NAV v68 テスト報告

## 実施済み

- HTML内JavaScript 3ブロックのNode.js構文検査：PASS
- `route-worker.js` 構文検査：PASS
- `pbf-worker.js` 構文検査：PASS
- `sw.js` 構文検査：PASS
- HTML ID重複検査：重複なし
- route-worker v68ハンドシェイク：PASS
- route-worker最短路計算・ブロック辺適用テスト：PASS（コスト2／4）
- HTMLから抽出した実際のK-shortest処理：4候補の距離順（2／4／6／8）、全件列挙完了、Worker解放、逐次候補通知：PASS
- 10,000ノード／60,000辺のグラフ圧縮中にライブグラフを追加変更するテスト：PASS（固定スナップショットから60,001辺の配列長整合性を確認）
- Worker用配列の`offsets`／`to`／`weights`／`edgeRefs`／cursor整合性チェックを追加

## 未実施

- 実際のOpenStreetMap／Overpass／地図タイルサーバーへの外部通信テスト
- GitHub Pages等へ公開した後のService Worker更新テスト
- 実機のAndroid／iOS／Windowsブラウザにおける操作・長時間探索・ストレージ復元テスト
- Chromium headless画面テストは外部CDN待ちでタイムアウトし、画面操作を完了できなかった

## 解釈

v68では、ルート候補を捨てるグラフバージョン判定、無限計算中の道路探索停止、可変グラフからの非整合スナップショット生成を修正した。構文・Worker・合成グラフ上の検査には合格したが、実際のルート生成は使用地点の道路データの有無、OSM／Overpassの応答、ブラウザのメモリに依存するため、実地の成功を保証するものではない。
