import {createContext, useContext, useEffect, useState} from 'react'
import id from './locale-id.json'

export type Language = 'en' | 'ja' | 'id'
export const InterfaceLanguage = createContext<Language>('en')
const indonesian:Record<string,string>=id

function availableLanguage(value:string|null):value is Language{
 return value==='en'||value==='ja'||value==='id'
}

export function translateInterface(language:Language,key:string){
 if(language==='ja')return translations[key]??key
 if(language!=='id')return key
 const normalized=key.replace(/\s+/g,' ').trim()
 return indonesian[normalized]??key.split(' · ').map(part=>indonesian[part.trim()]??part).join(' · ')
}

export function bilingualText(language:Language,english:string,japanese:string){
 return language==='ja'?japanese:translateInterface(language,english)
}

export function useInterfaceText(){
 const language=useContext(InterfaceLanguage)
 return (key:string)=>translateInterface(language,key)
}

// A fixed presentation assumption keeps offline and hosted results identical.
const idrPerYen = 110

export function useLanguage() {
 const [language, setLanguage] = useState<Language>(() => {
  const query = new URLSearchParams(location.search).get('lang')
  if (availableLanguage(query)) return query
  try { const saved=localStorage.getItem('greenos-language');return availableLanguage(saved)?saved:'en' }
  catch { return 'en' }
 })
 useEffect(() => {
  document.documentElement.lang = language
  try { localStorage.setItem('greenos-language', language) } catch {}
 }, [language])
 function changeLanguage(next: Language) {
  setLanguage(next)
  const url = new URL(location.href)
  url.searchParams.set('lang', next)
  try { history.replaceState(null, '', url) } catch {}
 }
 return {language, changeLanguage}
}

export function presentation(language: Language) {
 const japanese = language === 'ja'
 const currency = japanese ? 'JPY' : 'IDR'
 const multiplier = japanese ? 1 / idrPerYen : 1
 const t = (key: string) => translateInterface(language,key)
 const amount = (idr: number) => idr * multiplier
 const moneyFormat = new Intl.NumberFormat(japanese ? 'ja-JP' : language==='id'?'id-ID':'en-ID', {
  style: 'currency', currency, maximumFractionDigits: 0,
 })
 return {
  t, currency, amount, multiplier, exchangeRateIdrPerJpy: japanese ? idrPerYen : null,
  money: (idr: number) => moneyFormat.format(amount(idr)),
  costInput: (idr: number) => Number(amount(idr).toFixed(2)),
  toIdr: (displayed: number) => displayed / multiplier,
  currencyNote: japanese
   ? `デモ用の固定換算レートは 1 円 = ${idrPerYen} IDR です。市場の為替レートではありません。`
   : t('Amounts use Indonesian rupiah (IDR).'),
 }
}

const translations: Record<string, string> = {
 'Open CNC connection lab':'CNC 接続ラボを開く',
 'Read job data from a CNC controller simulator through the local Edge adapter.':'ローカルのエッジアダプターを通じて、CNC シミュレーターのジョブデータを読み取ります。',
 'Review candidate in Edge':'候補をエッジで確認',
 'Could not prepare the Edge reference for this replay.':'この再生のエッジ参照を準備できませんでした。',
 'The Edge reference expired after a design or setup change.':'設計または段取りの変更により、エッジ参照が無効になりました。',
 'Return to Manufacturing Review':'製造レビューに戻る',
 'Use Path Studio replay':'ツールパスの再生に切り替える',
 'Prepare setup from CAPP':'CAPPから段取りを作成',
 'Open Setup Studio':'段取りスタジオを開く',
 'Review and send the current setup from Setup Studio to run this job.':'このジョブを実行するには、段取りスタジオで最新の段取りを確認して送信してください。',
 'Setup Studio revision':'段取りスタジオの改訂番号',
 'Stock origin in planning frame · mm':'計画座標系の素材原点 · mm',
 'Assumed setup time and energy':'仮定した段取り時間と電力量',
 'Linked setup events and constraints':'連携した段取りの工程と制約',
 'Setup + cycle time':'段取りと加工の合計時間',
 'Setup + cycle electricity':'段取りと加工の合計電力量',
 'Setup + cycle electricity cost':'段取りと加工の電力費',
 'Totals allocate one assumed setup to one simulated part attempt. Measured quality is unavailable.':'合計は段取り一回と加工シミュレーション一回の想定値です。品質の実測値はありません。',
 'SETUP HANDOFF':'段取り連携',
 'WORKHOLDING':'ワーク固定',
 'SETUP_CONSTRAINT_FAILED':'段取りが形状制約を満たしていません',
 'SETUP_HANDOFF_MISMATCH':'段取りが設計とCAPPに一致しません',
 'Image-only page. The local reader covers a subset of boxed GD&T frames.':'画像のみのページです。一部の枠付き幾何公差に対応しています。',
 'Path studio':'ツールパススタジオ',
 'Schedule Planner':'生産スケジュール',
 'Schedule parts, assign machines, and link each operation to a saved setup revision.':'部品と機械の作業予定を組み、工程を保存済みの段取り版に紐付けます。',
 'Universal Compiler':'ユニバーサルコンパイラー',
 'Edge telemetry':'エッジテレメトリ',
 "Nesting benchmark": "ネスティングベンチマーク",
 "Recorded results for synthetic layouts on a fixed placement grid.": "固定配置グリッドでの合成レイアウトの記録結果。",
 "Export nesting evidence": "ネスティング検証結果を出力",
 "Nesting fixture": "ネスティング試験ケース",
 "Clearance and edge margin": "間隔と端部余白",
 "Rotation required": "回転が必要",
 "Concave notch": "凹形状",
 "Hole clearance": "穴内の間隔",
 "Diagonal contact": "対角線上の接触",
 "Oversize part": "寸法超過の部品",
 "Sheet": "板材",
 "Placement grid": "配置グリッド",
 "Edge margin": "端部余白",
 "Minimum part gap": "部品間の最小間隔",
 "First-fit baseline": "First-fit 基準",
 "CP-SAT candidate": "CP-SAT 候補",
 "Sheet layout": "板材レイアウト",
 "Placed area": "配置済み面積",
 "Parts placed": "配置済み部品",
 "Unplaced": "未配置",
 "None": "なし",
 "Highlight part": "部品を強調表示",
 "Utilization change": "利用率の差",
 "CP-SAT grid status": "CP-SAT グリッド状態",
 'Circular materials':'材料再利用',
 'Data lab':'データラボ',
 'Verification':'検証',
 'Workspace':'ワークスペース',
 'WORKSPACE':'ワークスペース',
 'Pilot workspace':'実証用ワークスペース',
 'Simulation only':'シミュレーション専用',
 'Language':'表示言語',
 'Export report':'レポートを出力',
 'Explore toolpaths and compare the impact of optimized motion.':'工具経路を確認し、最適化の効果を比較します。',
 'Inspect source motion and its intermediate representation.':'入力した動作命令と中間表現を確認します。',
 'Replay a synthetic power signal from the optimized job.':'最適化後のジョブの模擬電力を再生します。',
 'Find a usable offcut in the simulated stock inventory.':'模擬在庫から利用可能な端材を検索します。',
 'Explore the technical references and inspect their evidence limits.':'技術資料を参照し、データの適用範囲を確認します。',
 'Check the active job and download its reproducible analysis bundle.':'選択中のジョブを検証し、再現可能な分析一式をダウンロードします。',
 'Sustainable Industry Hack 2026 · Synthetic job data · Controller unconfirmed. Process-tip visualization only. Machine safety checks and operator approval required.':'Sustainable Industry Hack 2026 · 模擬ジョブデータ · 制御装置は未確認。工具先端の動きを可視化しています。実機の安全確認と作業者の承認が必要です。',
 'CNC milling':'CNC フライス加工',
 'CNC lathe':'CNC 旋盤',
 'Laser cutting':'レーザー切断',
 'Robotic welding':'ロボット溶接',
 'Geometry':'形状',
 'operations':'工程',
 'Easy':'初級',
 'Intermediate':'中級',
 'Complex':'上級',
 '2-axis turning · X radial (radius) · Z axial · Finished part with illustrative finishing passes':'2 軸旋削 · X は半径方向、Z は軸方向 · 完成形状と仕上げ経路の例',
 'Toolpath viewer':'工具経路ビューア',
 'Compare':'比較',
 'OPTIMIZED PATH':'最適化後の経路',
 'ORIGINAL PATH':'元の経路',
 'Reset camera':'視点をリセット',
 'Weld':'溶接',
 'Cutting':'加工',
 'Toggle travel paths':'空走経路の表示切り替え',
 'Travel':'空走',
 'Travel hidden':'空走を非表示',
 'View original':'元の経路を表示',
 'View optimized':'最適化後を表示',
 'Play':'再生',
 'Pause':'一時停止',
 'Playback timeline':'再生位置',
 'Playback speed':'再生速度',
 'Job impact':'最適化の効果',
 'MODEL · SYNTHETIC':'モデル · 模擬データ',
 'Travel reduction':'空走距離の削減率',
 'Cycle time saved':'サイクル時間の短縮',
 'Energy per accepted part':'良品 1 個あたりの消費電力量',
 'mm saved':'mm 削減',
 'Original':'元の経路',
 'Optimized':'最適化後',
 'Candidate':'最適化候補',
 'Operation':'工程',
 'Inspect current segment':'現在の区間を確認',
 'From → to (X radius, Z axial · mm)':'始点 → 終点（X 半径、Z 軸方向 · mm）',
 'From → to (X, Y, Z · mm)':'始点 → 終点（X、Y、Z · mm）',
 'KPI indices':'KPI 指数',
 'Original path = 100. Lower values indicate less travel, time or electricity for the same job.':'元の経路を 100 とします。値が小さいほど、同じジョブで空走距離、時間、消費電力が減ります。',
 'Simulated index = 100 × optimized value / original value.':'シミュレーション指数 = 100 × 最適化後の値 ÷ 元の値。',
 'Travel distance':'空走距離',
 'Cycle time':'サイクル時間',
 'Energy / accepted part':'良品 1 個あたりの消費電力量',
 'index':'指数',
 'Motion breakdown':'動作時間の内訳',
 'SECONDS / JOB':'秒 / ジョブ',
 'Process':'加工',
 'Light silver · process　 Slate · travel':'明るい銀色は加工、灰色は空走',
 'Monthly outlook':'月間効果の見込み',
 'Adjust assumptions':'前提条件を変更',
 'Estimated electricity + consumable savings / month':'電気代と消耗品費の月間削減見込み',
 'Estimated electricity savings / month':'電気代の月間削減見込み',
 'Electricity savings / month':'月間電気代削減額',
 'CO₂e per accepted part':'良品 1 個あたりの CO₂e',
 'Simple payback':'単純投資回収期間',
 'months':'か月',
 '12-month net ROI':'12 か月の純投資収益率',
 'Scenario assumptions':'シナリオの前提条件',
 'Jobs / month':'月間ジョブ数',
 'kg CO₂e / kWh':'kg CO₂e / kWh',
 'Accepted yield %':'良品率 %',
 'Investment':'投資額',
 'Electricity rate':'電力単価',
 'Path AI · operation order':'Path AI · 工程順序',
 'Deterministic nearest-neighbor + 2-opt. Each independent operation retains its internal geometry, direction and clearance moves.':'最近傍法と 2-opt で工程順序を計算します。各独立工程の形状、進行方向、退避動作は維持されます。',
 'Exact search over the independent operation order. The route keeps each operation’s geometry, direction and clearance moves.':'独立工程の順序を厳密探索します。各工程の形状、進行方向、退避動作は維持されます。',
 'Welding consumables':'溶接消耗品',
 'TIG / GTAW · DEMO ASSUMPTIONS':'TIG / GTAW · デモ用の前提',
 'Compare argon, filler and tungsten for the same welds. Prices and process inputs are editable estimates.':'同じ溶接条件でアルゴン、溶加材、タングステンの使用量を比較します。概算単価と条件は変更できます。',
 'Consumable':'消耗品',
 'Original / job':'元の使用量 / ジョブ',
 'Candidate / job':'候補の使用量 / ジョブ',
 'Saved / month':'月間削減量',
 'Savings / month':'月間削減額',
 'Estimated consumable savings / month':'消耗品費の月間削減見込み',
 'Argon includes time with the arc on, pre-flow, post-flow and assumed extra purge during travel. Filler follows weld length. Tungsten reflects wear allocated by arc time. Resequencing preserves weld length and arc time.':'アルゴンの使用量にはアーク中、前後のガス流、および空走中の追加パージを含めます。溶加材は溶接長、タングステンはアーク時間から見積もります。工程順序を変更しても溶接長とアーク時間は維持されます。',
 'Adjust consumable assumptions':'消耗品の前提条件を変更',
 'Argon flow · L/min':'アルゴン流量 · L/min',
 'Pre-flow · s / start':'プリフロー · 秒 / 開始',
 'Post-flow · s / stop':'ポストフロー · 秒 / 停止',
 'Extra purge · % of unshielded travel':'追加パージ · ガス保護なしの空走時間に対する割合 %',
 'Filler · g/m of weld':'溶加材 · 溶接長 1 m あたりの g',
 'Tungsten life · arc min/electrode':'タングステン寿命 · アーク分 / 電極',
 'Argon':'アルゴン',
 'Filler':'溶加材',
 'Tungsten':'タングステン',
 'electrode':'電極',
 'electrode eq.':'電極換算',
 'NC → RMIR inspector':'NC → RMIR ビューア',
 'Declare G21 (mm) and G90 (absolute), then G0 or G1 with space-separated X Y Z words. Positive F on G1 sets modal feed in mm/min. Semicolon starts a comment. Other instructions reject the entire input.':'G21（mm）と G90（絶対座標）を宣言し、G0 または G1 に X Y Z を空白で区切って指定します。G1 の正の F 値は、以降の送り速度を mm/min で設定します。セミコロン以降はコメントです。未対応の命令がある場合は入力全体を拒否します。',
 'NC input':'NC 入力',
 'Parser result':'解析結果',
 'Export RMIR preview':'RMIRプレビューを出力',
 'RMIR export is unavailable in this browser context.':'このブラウザーではRMIRを出力できません。',
 'Declare G20/G21 before the first F block. On unit changes, F uses the previous units.':'最初に F を指定するブロックより前に G20/G21 を宣言してください。単位を切り替えるブロックの F には切り替え前の単位が適用されます。',
 'Inspection only · imported motion is never reordered.':'確認専用です。読み込んだ動作の順序は維持されます。',
 'Declare G21 and G90 first':'先に G21 と G90 を宣言してください',
 'Value outside demo range':'値がデモの範囲外です',
 'Use positive feed on G1':'G1 には正の送り速度を指定してください',
 'Motion needs an axis and G1 needs a feed':'動作には軸指定が必要です。G1 には送り速度も必要です',
 'Unsupported instruction':'未対応の命令',
 'Invalid or repeated word':'無効または重複したワード',
 'No motion records':'動作レコードがありません',
 'Remnant matching':'端材マッチング',
 'Smallest rectangular demo offcut that fits the blank, allowing a quarter turn. Dimensions include your process allowance. All stock assumes 4 mm thickness.':'素材寸法が収まる最小の長方形端材を探します。90 度の回転も比較します。加工代を含む寸法を入力してください。在庫の板厚はすべて 4 mm と仮定します。',
 'Blank length · mm':'素材の長さ · mm',
 'Blank width · mm':'素材の幅 · mm',
 'Material':'材質',
 'Aluminium':'アルミニウム',
 'Steel':'鋼',
 'Best fit':'最適な端材',
 'area utilization':'面積利用率',
 'No matching stock':'条件に合う在庫がありません',
 'JOB VERIFICATION':'ジョブ検証',
 'Recomputed from segment endpoints using the active simulation profile.':'選択中のシミュレーション条件と各区間の端点から再計算します。',
 'timestamps':'時刻の整合性',
 'travel_mm':'空走距離（mm）',
 'energy_kwh':'消費電力量（kWh）',
 'Pass':'合格',
 'Failed':'不合格',
 'Uncertainty unavailable. Controller configuration, collisions, robot kinematics and operator approval remain unverified.':'不確かさは未評価です。制御装置の設定、干渉、ロボットの運動学、作業者の承認は未確認です。',
 'Download audit ZIP':'監査 ZIP をダウンロード',
 'VIRTUAL EDGE':'仮想エッジ',
 'power trace':'電力推移',
 'Modelled draw follows travel and process segments on the optimized path. Playback uses the job clock.':'最適化後の空走区間と加工区間から消費電力を推定します。再生はジョブ時刻に同期します。',
 'Job complete':'ジョブ完了',
 'Processing':'加工中',
 'elapsed':'経過',
 'Technical package v1.0':'技術資料パック v1.0',
 'OFFLINE REGISTRY':'オフライン資料',
 'Geometry recipes':'形状レシピ',
 'Machine & tool profiles':'機械・工具プロファイル',
 'Formula registry':'計算式一覧',
 'Dataset registry':'データセット一覧',
 'Synthetic samples':'模擬サンプル',
 'Parametric recipe':'パラメトリックレシピ',
 'Datasheet reference':'仕様書の参照情報',
 'Equation contract':'計算式の定義',
 'Source metadata':'出典メタデータ',
 'Synthetic example':'模擬データの例',
 'Search registry':'資料を検索',
 'ID, name or process':'ID、名前、工程',
 'Matching records':'該当レコード',
 'Open in Path studio':'ツールパススタジオで開く',
 'Reference recipe only':'参照用レシピ',
 'View cited source':'出典を表示',
 'No records match your search.':'検索条件に一致するレコードがありません。',
 'Source: supplied technical package, SHA-256 checked at import. Machine profiles are reference envelopes. Sample readings and quality labels are synthetic.':'提供された技術資料を参照しています。取り込み時に SHA-256 を照合済みです。機械仕様は参考値で、測定値と品質ラベルは模擬データです。',
 'Data Lab reference records use their source language.':'技術資料のレコードは原文で表示します。',
 'REFORGE GreenOS · simulation report':'REFORGE GreenOS · シミュレーションレポート',
 'Kiyometa KK · controller unverified · no measured data':'Kiyometa KK · 制御装置は未確認 · 実測値なし',
 'Independent fixed-direction operations, nearest neighbor + 2-opt':'方向を固定した独立工程を最近傍法と 2-opt で並べ替え',
 'Exact search for independent fixed-direction operations':'方向を固定した独立工程を厳密探索で並べ替え',
 'Operator approval and independent machine safety validation required.':'作業者の承認と独立した実機の安全検証が必要です。',
 'TIG / GTAW scenario':'TIG / GTAW シナリオ',
 'synthetic assumptions':'模擬の前提条件',
 'Twin-bearing gearbox cover':'2 軸受ギアボックスカバー',
 'Straight pin':'ストレートピン',
 'Panel cutouts':'パネル開口部',
 'Vehicle ladder chassis':'車両用ラダーフレーム',
 'Chamfered collar':'面取りカラー',
 'Stepped shaft':'段付きシャフト',
 'Tapered spindle':'テーパースピンドル',
 'Grooved hydraulic spool':'溝付き油圧スプール',
 'Radiused shoulder mandrel':'丸み付き段部マンドレル',
 'Circular flange':'円形フランジ',
 'Four-hole mounting block':'4 穴取付ブロック',
 'Bolt-circle gasket':'ボルト円ガスケット',
 'Ventilation grille':'通気グリル',
 'Square frame':'角形フレーム',
 'Stitch-welded channel':'断続溶接チャンネル',
 'Swept six-vane impeller':'湾曲 6 枚羽根インペラ',
 'Twelve-fin heat sink':'12 フィンヒートシンク',
 '28-tooth gear blank':'28 歯の歯車素材',
 'Eccentric cam plate':'偏心カムプレート',
 'Triangular lattice pocket panel':'三角格子ポケットパネル',
 'Eight-port manifold':'8 ポートマニホールド',
 'Stepped shaft boss':'段付き軸ボス',
 '24-tooth sprocket disk':'24 歯スプロケット',
 'Living-hinge strip':'一体ヒンジ付きストリップ',
 'Instrument enclosure face':'計器筐体の前面パネル',
 'Twelve-bolt pipe flange':'12 穴配管フランジ',
 'Triangular gusset':'三角ガセット',
 'Slotted linkage':'長穴リンク',
 'Scalloped manifold cover':'波形マニホールドカバー',
 'Pipe girth joint':'管の円周継手',
 'Pipe-to-plate joint':'管と板の溶接継手',
 'Corner-welded box':'コーナー溶接ボックス',
 'Helical tank seam':'タンクのらせん溶接線',
 'Radial spoke assembly':'放射状スポーク組立体',
 'Curved stiffener bracket':'湾曲補強ブラケット',
 'Zigzag weave coupon':'ジグザグウィービング試験片',
}
