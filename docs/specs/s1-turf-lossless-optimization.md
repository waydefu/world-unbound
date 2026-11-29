# S1｜高品質全域草毯：無損優化與驗收

狀態：2026-11-29，依 owner 指示「派多位子代理研究最佳方案並優化」執行 [Issue #50](https://github.com/waydefu/world-unbound/issues/50) 的無損效能／正確性階段，主線基準 `91515d4a36f5e366de9e6f9a4ac77a7fa94e4b11`（#54）。未放行全域畫質或真機效能。

## 不變條件

- 79,524 葉／實際地表 m² 是核准母模與邏輯密度；保留 3–4 m 完整葉形交接、原有風場、光影、葉根和母模資產。不可用降低密度、解像度、可視距離或更換試驗代理模式當作無損收益。
- Three.js WebGPURenderer/TSL 為主；WebGL2 必須繼續運作。草葉／土壤／LOD／渲染／遙測的責任分離。
- **測試與品質各自判斷**。合成 Node 測試、桌面軟體 WebGL2、真機 WebGPU 的結果不可互相替代。歷史 9.1/20.1 FPS 僅 #47 的對照。

## 研究裁決（五個並行領域）

| 領域 | 優先選擇 | 不採用或延後 |
| --- | --- | --- |
| CPU 根位 | 以 3+6 層基四子三角形轉換 LUT 重用 dyadic 計算，逐位元等價 | Rust/Wasm 移植：尚無 profiling 證明且引入跨界成本 |
| GPU | 保持現行 TSL，縮減重複運算／取樣位址成本，保留相同幾何與 fallback | 原生 WebGPU 專用管線與 GPU 遮擋剔除：先量測與記憶體預算 |
| 全域品質 | 修正保守剔除與 native↔ribbon 接縫；同條件記錄實際渲染模式 | `solid` 不等於母模品質，不能直接升為預設；不能只根據三角形數裁決 |
| 非草場景 | 先確認保守深度排序和各層的成本；避免不必要背景著色 | 沒有地形、透明物件與天空的深度正確性證據時不改順序 |
| 遙測 | 窗口的實際累計取樣時間、樣本量、解析度範圍與慢幀歸因 | 不以 GPU pass 時間加總或窗口末幀 scale 偽裝為固定畫質 60 FPS |

參考： [Three.js TSL 文件](https://threejs.org/docs/pages/TSL.html)（相同跨後端節點及中間運算）；[AMD GPUOpen 程序化草地](https://gpuopen.com/learn/mesh_shaders/mesh_shaders-procedural_grass_rendering/)（分層生成／LOD）；[Mesa Freedreno LRZ](https://eric.pages.freedesktop.org/mesa/drivers/freedreno/hw/lrz.html)（提早深度拒絕，實際 Adreno 840 收益仍未知）；[Abyssal Garden 原始碼及既有研究](s1-turf-inspection.md#架構選擇與待驗項目)。這些是架構原理，不是本專案真機跑分。

## 實作範圍及風險

- `world/sodRoots.ts`：雙表保持原始浮點捨入，既有非標準 depth 路徑維持原始遍歷。新增所有 64 個 depth-3 與 262,144 個 depth-9 路徑的逐位元回歸。
- `render/worldTurf.ts`、`render/worldTurfMesh.ts`：距離比較不再取平方根；TSL 使用整數 atlas address 及共享中間節點。逐一核對 1,510,956 個有效 vertex／leaf-foot index，整數索引與舊 float32 索引相同；GPU distance 在極接近閾值的 float32 捨入仍可能有一個 ULP 差異，需兩後端視覺驗證。
- `world/turfRibbonBounds.ts`、`render/turfRibbonLod.ts`：保守涵蓋 tile 內所有 jitter roots 的格點高度，含世界邊界。追蹤上次排除球，僅在縮小 LOD 或移動讓舊排除區可能變成可見時提前重建，避免缺洞且保留 slack。新測試覆蓋陡坡、邊界和低地 0.89 m 移動。
- `render/sky.ts`：不透明物件後、transparent 物件前畫天空，利用已有深度拒絕被覆蓋的天空片元；仍不寫深度，採 LessDepth 避免深度量化 tie 時蓋掉前景。6200 m 球的實際最小面距 6173.535 m，大於保守世界包絡 6128.167 m，且小於 far 7000 m。測試包含兩後端最小支援 near=.005 的深度模型。真正 GPU early rejection 收益及視覺需驗。
- `perf/frameStats.ts`、`app/report.ts`、`app/observability.ts`：保留 schema 及舊欄位（修正 tSeconds 的實際時間值），新增逐窗樣本、慢幀、scale 範圍；修正最慢 LoAF 無 script 時的錯誤歸因。
- `tools/turf-capture.mjs`：新增可重現 #54 參數的 current-depth/current-solid 對照，記錄實際 mode 及必要 fallback；不修改原本 CI 稽核門檻。

下一階段只在實機 profiling 顯示有價值時，獨立試驗母模 16-bit position packing（降低 texel fetch）、GPU per-leaf 地形取樣快取（先作記憶體預算）、vegetation mask 同質 cell fast path、靜態 CDLOD shadow dirty-cache、地形與海洋片元成本。不可同時全部替換；先保留同畫質 A/B。

## 已驗證的 CPU 微基準

`sodBarycentric` 原版每查詢走 9 層分支。新表 64 + 4096 筆，每筆 3 個 Float64，額外 97.5 KiB CPU 靜態資料。所有可能 depth-3 / depth-9 路徑須逐位元等價；其他深度保持通用遍歷。

在 Node 24.22.3 的合成平地窗口（5.2 m、眼高 1.65 m），原版與新版 `collectTurfRoots` 皆為 675,076 冠叢，輸出位置／相位逐 byte 完全一致。四輪各十次平均舊→新：54.5→24.9、62.1→29.3、56.2→30.8、64.8→28.4 ms（約 1.8–2.3× 的該次 collector 微基準，非整體 FPS）。環境、JIT、地形不同會影響實測；不能外推手機。重建其他成本仍需量測。

## 驗收矩陣

固定母模、同姿態同天光曝光與風動，不使用快取畫面代替實際 rendering。使用 #54 參數 baseline 與其後候選，另保留 quality 對照及 solid 實驗，不互相替代，檢查 manifest 的 requestedRibbon、actualRibbon 與 backend（WebGL2 depth 回退為 trim）。

```sh
WU_TURF_COMPARE=stage1 WU_TURF_VARIANTS=master,pr49,surface,current-depth,current-solid \
  WU_TURF_MOTION_MS=off WU_TURF_VIEWS=macro,standing,raised \
  node tools/turf-capture.mjs out/turf webgl2 slope lowland highland seam
```

`pr49` / `surface` 為相容模式名稱，均使用目前服務的 build；並非歷史 #49 SHA。歷史比較必須另在其唯讀 checkout 啟動 build，記錄 SHA。以 `webgpu` 另重跑，實際 WebGPU 可能因無 MSAA 使用 trim；不得把回退當成 depth。另移除 motion=off 加入走動樣本。坡地／河谷／高地／接縫：母模近景葉根、葉尖、重疊、站姿厚度、遠坡覆蓋、LOD 連續性，需渲染盲審及 owner 驗收。

### 真機

以 POCO F8 Ultra（固定方向、亮度、相同環境溫度、相同 Chrome）選擇 #54 推薦的 20 m depth+surface 參數；先固定相機 `perf=1&scale=1`，60 秒穩態與 10 分鐘熱機，另外 `perf=trace&inspect=1` 的移動測試。每種比較保留真實後端、模式、解析度、窗內幀數／慢幀、動態 scale 與各 CPU phase；先單獨 A/B `turfOff` 層定位，再驗全開模式。目標 60 FPS、暖機後無 >50 ms 幀，畫質不退步。除非真機與畫面均通過，不結案 Issue #50。

### 回退

所有修改在分支／PR 上；不改受保護檔案、儲存格式、資產或預設畫質。關閉 PR 或 revert 合併 commit 即回退。AI 自述非可信 CI 證據。

## 本輪本地檢查（候選程式碼）

- Node 24.22.3 / npm 11.19.1；`npm ci --ignore-scripts`，`npm run check:quiet -- --no-visual` exit 0：lint 160 files、typecheck、225/225 tests、build、audit（160 files ≤ 350 lines、77 @hot、dist 62601 KiB / 85 files，低於 150 MB）。
- 鎖定 Playwright 的 Chromium 下載 CDN 403；改用環境中實際可啟動的 Chromium 149.0.7827.0（SwiftShader，非正式 CI pin），以 `WU_CHROMIUM=/tmp/chromium` 在兩個獨立 production previews 取像。
- #54 vs candidate：640×360、坡地 standing、固定時間/曝光/風、WebGL2、surface+quality+30 m，RGB MAE=0，230,400/230,400 pixels 完全相同。候選 WebGL2 current-depth（實際 trim）、current-solid、及 WebGPU current-depth（實際 trim，本軟體裝置未啟用 depth MSAA）皆成功擷取且通過 mode／backend 和非空畫面 assertions。
- 同 20 m current-depth／實際 trim 路徑的 WebGPU #54 A/B：99.9939% 像素完全一致（RGB MAE 0.000234/255，最大 channel 差 18；只有 4 pixels 差 >8），兩版 ribbon 同為 30,837 cells、123,348 triangles。少量浮點差異不作肉眼或全域品質保證。
- 獨立盲審只看 A/B 與第三張 WebGPU 畫面：未見 A/B 可見回退或災難性破洞，**仍有 P1 共通畫質缺陷**：近景地毯狀顆粒、難辨細長葉形／尖端、弧狀明暗密度帶、左側重複斜紋、偏均質的中景及不足的厚度／根部可見證據。因此不放行全域畫質；下一輪須改善 native↔中景的光學輪廓連續性，而非再降低密度。單一靜態對照無法判定動態 LOD 或全地圖。
- 完整官方鎖定瀏覽器 6-camera CI、全部地點/姿態/移動盲審、實體 POCO F8 Ultra 的 60 s 與 10 min、實際 depth/A2C 模式仍未驗收。AI 自述非 CI 證據。
