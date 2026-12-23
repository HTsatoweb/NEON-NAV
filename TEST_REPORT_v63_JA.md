# NEON NAV v63 テストレポート

## 実施した検査
- HTML内JavaScript：3ブロックの `node --check` 合格。
- PBF Worker：`node --check` 合格。
- Service Worker：`node --check` 合格。
- HTML ID：120個、重複0件。
- Worker / Service Worker / parsed cache / road graph cache のv63識別子を確認。
- v63 Workerに旧「1,200,000点の安全上限」エラー文字列・固定値が残っていないことを確認。
- タイル読み込みキューのNodeモック試験：中心タイルを先頭、その隣接タイルを次に要求することを確認。
- ZIP CRC / 展開整合性：合格。

## 未実施・制約
- 実ブラウザでのE2E、実際の全国PBFでの完走時間測定、大容量IndexedDBの容量試験は未実施。
- 公開OSMタイルサーバーの利用条件に配慮し、画面外タイルの大量先読み・一括保存は行わない。隣接タイルはユーザーが地図を移動して表示範囲に入ったときにロードする。
- `.osm.pbf` は通常、地域別ランダムアクセス索引を持たない連続ストリーム。初回の全国PBF解析を必ず1分以内に終えることは保証できない。初回全体走査後は保存済みキャッシュを再利用する。
- 完全無制限はブラウザ・OSのRAM、IndexedDB容量、CPUの物理上限により不可能。

## 公開バージョンについて
2026-12-23の公開ページ確認時点で `https://htsatoweb.github.io/NEON-NAV/` は v61 を表示していた。v63 ZIPをGitHub Pagesの公開ルートへ反映するまで、公開ページの古いPBF Workerエラーは解消しない。`index.html`、`pbf-worker.js`、`sw.js` の3ファイルを同時に更新すること。
