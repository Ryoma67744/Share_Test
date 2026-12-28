# Align での位置合わせ

切片の上の **Align** を開きます。右の測定一覧には元ファイル名と補正状態が表示されます。同じ位置で測定した NEG と POS にずれがある場合も、1 枚の切片は 1 Section のまま扱えます。

## 同じ切片の測定

1. 「同じ切片の測定」で共通の HE / IF を選び、調整対象（例 NEG）を選択します。
2. 「自動整合（シルエット）」で現在と候補の輪郭を比較するか、「対応点を追加」で左の HE、右の MSI の順に同じ目印を指定します。新規の位置合わせでは、広く分布する 3 組から自動再計算します。手動調整後に点から計算し直すには「対応点で再計算」を押します。
3. 左右比較・重ね合わせ・交互表示を切り替え、中心部と周辺部を確認します。ホイールで拡大し、ドラッグで画像を移動できます。表示の移動は補正として保存されません。「位置の微調整」では MSI を基準に HE / IF を動かします。左右比較の左側には、対応点を選ぶために元の HE / IF を表示します。詳細設定には反転、補正の制限、点ごとの残差と従来の HE → MSI 変換値があります。
4. 下部の対象を確認して「この測定だけ保存」を押します。編集したほかの測定は下書きに残ります。
5. POS を選び、必要なら保存済みの NEG から「補正をコピー」します。対応点はコピーしません。向きと大きさが概ね合う場合の初期値です。そのまま左右・上下・回転・倍率を調整するか、POS で点を取り直します。保存先が POS であることを確認して保存します。
6. 「測定の重なりを確認・ROI」で基準の測定と比較する測定、表示する分子を選びます。共通の HE を経由して位置を合わせます。「共通座標で表示」を有効にして設定を保存すると、通常表示でも基準の格子に重ねられます。

**同じ補正を適用** は、既に同じ位置に重なると確認できた測定にだけ使ってください。XY が一致しても組織の位置まで一致するとは限りません。選択した対象の補正と対応点は置き換えられます。先に別の下書きを保存し、未確認の格子は測定を開いて確認します。

## 画像の向きと出力

同じ測定の重ね合わせ・交互表示・プレビューは、通常画面の MSI の向きを使います。以前の位置合わせをそのまま開けます。角度や反転を合わせるために再保存する必要はありません。共有画面では通常の回転角度を優先し、保存角度がない場合のみ従来の📌の角度を使います。

- 個別の Export ZIP で位置合わせ済み HE / IF を見るには `__display.png` を使います。`__aligned.png` は従来の解析格子を保ちます。原画像も保持します。
- PPT の Optical 欄は、出力開始時の基準測定に有効な位置合わせがあれば、その向きで写真全体を表示します。独立した測定ごとに向きが違う場合、1 枚の写真に反映されるのは基準測定の向きです。位置合わせを確認できない場合は従来の写真の向きを使います。

## MSI の表示と自動整合

- 「HEモノクロ」で HE 画像の色を切り替えます。左右比較、重ね合わせ、交互表示に対応します。対応点、MSI の色、元画像、通常画面の設定は変わりません。モノクロ設定は Align を閉じると解除されます。
- 「表示分子」の名前か「一覧」を押すと、選択中の測定に含まれる分子と TIC を「画像」「リスト」で確認できます。分子名、m/z、または前駆イオンとフラグメントの値を空白で区切って検索できます。画像を選ぶと一覧が閉じます。Esc で選択を変えずに戻ります。前後の分子には左右の矢印ボタンで移動できます。
- 同じ測定内の分子を切り替えても対応点と位置合わせは保持されます。分子ごとに表示範囲が異なるため、画像の明るさだけで強度を比較できません。合成 TIC は表示用の相対強度です。64 分子以上の測定では、合成 TIC を選択した時点で合成します。
- 「背景を非表示（Otsu）」は測定単位です。測定全体の組織マスクを使います。表示がオフでも自動整合時にはマスクを準備します。
- Range はヒストグラムの両端のつまみまたは数値欄で変更します。↺ で初期範囲に戻ります。分子別の設定は作業中だけ保持し、元データや通常画面の設定には書き込みません。
- 自動整合は候補を選んでもまだ下書きです。Dice は輪郭の一致度であり、内部構造の位置精度を保証しません。円形に近い組織や IF では対応点も使ってください。

## ROI と定量

測定間で同じ領域を集計する場合は ROI の輪郭を確認してから選択・保存します。表示の選択と集計の承認は独立しています。ROI 頂点や補正を変更した場合は再確認が必要です。測定別 CSV は、各測定の元の測定行を集計します。coverage_fraction は測定画像の矩形内に収まる ROI 面積の割合です。n_points は領域内の座標を持つ行数、n_valid は数値が有効な行数です。欠測はゼロに置き換えません。比画像には既存の座標互換性条件が適用されます。

## 別の切片を比較

1. 左に固定する切片、右に動かす切片を選びます。各画像に HE / IF または MSI を指定します。HE / IF のモノクロ、MSI の分子一覧、Range、背景は左右で変更できます。
2. 自動整合または対応点を使用します。移動は 1 組、回転・倍率を含む場合は離れた 2 組から計算できます。確認には広く分布する 3 組以上を勧めます。必要な場合だけ反転します。
3. 重なりと残差（固定側 px）を確認し、必要なら微調整します。「この組み合わせを保存」で最終位置を保存します。PNG は比較画像を書き出します。逆方向で保存した情報は別設定です。

切片比較は比較専用です。各切片の HE 補正、測定値、ROI は変更しません。局所変形の推定や切片間の定量の自動転送は行いません。旧版の比較ペアは従来の対応点から復元します。新しい比較ペア（sectionLinks v2）はこの版以降で開いてください。

## 保存先

編集用のプロジェクトで保存した内容を共有するには、通常の公開手順を使用します。共有 URL 上で許可された位置合わせの保存は、既存の共有位置合わせに反映されます。共有 URL からは比較設定や ROI 投影の承認を保存できません。

---

## English quick guide

Open **Align**. In **Same section**, choose a shared HE / IF image, then a measurement. Align with the silhouette preview or click the original HE / IF image followed by the matching point on MSI. Check at least three well-separated landmarks and independent features. Save the selected run. Use a saved transform as a starting point for the next measurement, then adjust translation, rotation and scale independently. Applying the same transform to additional runs replaces the selected corrections and clears their old points.

Overlay, Blink and Preview follow the main MSI view for the selected measurement. Fine adjustments move HE / IF over MSI. The left landmark pane shows the original photograph. Existing alignments need no new save. In an individual Export ZIP, use `__display.png` for the viewer orientation and `__aligned.png` for the original registration grid. The single Optical row in a PPT uses the reference measurement at export time when its registration is available.

Use **HE mono** to toggle the HE image without changing the MSI colors or the source image. Click the selected ion or **Browse** to view images or a list for the current measurement. Search by name or m/z, select a tile to switch, or press Esc to cancel. Each ion has its own range. Composite TIC shows relative intensity and is built on selection for 64 or more ions. Monochrome settings last until you close Align. The two sides of a section comparison have independent controls.

Switch ions or composite TIC and adjust the local display range or Otsu mask. No source intensity or quantitative row changes. Review projected ROIs before using native measurements for analysis. **Compare sections** saves a separate comparison, including any final manual adjustment, without transferring ROIs. New comparisons require this version or later. On a shared URL only the existing shared alignment workflow can save changes.
