# NEON NAV v61 テストレポート

## 実行した検査
- `node --check pbf-worker.js`: PASS
- `node --check sw.js`: PASS
- HTML内JavaScript 3ブロック: 3/3 PASS
- HTML ID重複: 0件
- Bloom filter: 25,000件登録テストでfalse negative 0件
- Worker内の固定1,200,000点パーサー上限: なし
- Workerノード退避: IndexedDB stage open / batched put / batched get / cleanup関数を確認
- Worker URL: `pbf-worker.js?v=61`
- Service Worker登録URL: `sw.js?v=61`
- Service Worker cache name: `neon-nav-shell-v61`
- ZIP CRC / integrity: PASS

## 構成変更
- 検索帯内ノード座標をメモリMapへ全件保持せず、一時IndexedDBへ6,000件単位で退避。
- Bloom filterはfalse positiveを許容しfalse negativeを作らない設計。25,000 IDの簡易検査でfalse negative 0件を確認。
- 道路way候補は128 wayまたは参照ID 30,000件を目安にまとめて座標取得。
- 解析完了・解析失敗時に一時DBを削除。
- PBF解析キャッシュはversion 3へ更新。
- Blob Workerが使えない場合のfallback探索予算を、固定1.2Mから端末メモリに応じた安全予算へ変更。

## 未実施の実機検証
- `japan-261222.osm.pbf` を使った完全解析。
- Chrome / FirefoxでのWorker IndexedDB実動作。
- 実際のIndexedDB quota超過時の挙動。
- 日本全国PBFの経過時間・一時ストレージ使用量・道路グラフサイズ。
- 大規模グラフ上での複数ルート検索と描画負荷。

## 制約
v61は固定1.2Mノードのパーサー拒否条件を撤去しますが、IndexedDB容量・ブラウザ/OSメモリ・最終道路グラフのRAM使用量は有限です。エッジ数や経路列挙にも端末を保護する安全予算が残ります。「無限」や大容量PBFの必ずの成功を証明するテストではありません。
