# S1｜草毯連續性：六位代理、十輪協同研究

2026-11-29，Issue [#50](https://github.com/waydefu/world-unbound/issues/50)，承接 draft [#55](https://github.com/waydefu/world-unbound/pull/55) 的無損優化（上一個遠端 SHA `74a02f54bd35c40eb7fa70005f5f09b6ff130421`，Actions run 46273223393 已全綠）。本輪問題不是降低母模粒度來換取 FPS，而是從完整近葉、折疊葉、側向輪廓到地表光學代理的銜接品質。母模 79,524 葉／m²、資產、近葉拓撲、根分布與固定 scale 1 不可降級。

研究採逐輪回報、統合並互相質疑。下表是每位代理實際回傳的十輪優化意見摘要，而非模擬投票或完整逐字稿。每輪所有六位完成後才進入下一輪。

| 輪 | 幾何 | 光學 | GPU | 世界材質 | 驗證 | 架構 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 問題與候選 | 共用母模光學厚度、交叉卡片分配殘量，避免固定 opacity | 分層 Beer–Lambert、根土反射及遮蔽一致 | 母模兩頁 8-bit→16-bit packing，保留原頂點；估算 fetch site 非 GPU 真測 | 打散一米 atlas 重複，統一距離及風 | 近暗／中平，交界梯度降、macro 高通保留並查週期峰 | 共用 transition 定義與靜態 opt-in |
| 2 量測反證 | 三層投影積分約 X/Y/Z 1.975/1.525/1.954，側卡不足以重建全集；選線性 u | 真實母模三角投影／RMS 比率 .90–1.024，比 L1 .59–1.007 更接近；不額外取樣 | r187 RGBA16UI 映射不完整；RG32UI 可行但峰值記憶體 +17.3 MiB，另試 | 實際 filtered 路徑為 crowns.rg warp，非 sine；利用既有 macro B/grain A | slope standing 中位線性 Y 基線/母模 y=200/260/350/530 分別 .0915/.0551/.0352/.0369 對 .1041/.0973/.0471/.0360（後者包含代理底床，不能當母模分箱校準）；不得只全域補亮 | canopy+LOD 合法旗標；原模式、bench、reference 分離 |
| 3 分層整合 | full 期望 1−u，folded u/24，代理面積 f²；ribbon 補 u(1−f²/24) | 葉面比例轉 τ 時需避免三層完整覆蓋；實際遮蔽不能假定已知 | 零新 draw、fetch、triangles；共用距離，評估頂點 varying | 床與 ribbon 共用 3D u，透射不二次消光 | 每 .5 m 距離／12 角分箱，母模只取 4×4 m 內縮；ROI 與物理距離需區分 | 檔案所有權與共用 TSL helper，原 URL 不變 |
| 4 精確契約 | f² 為等比正交投影面積，重疊不等可見覆蓋；端點測 | RMS τ=10·length(A·abs(view))/max(abs(v·n),.16)，先保留受蔭底土 | 3 RMS 取代 3 dot、梯度不搬入非均勻分支；兩後端編譯 | macro/grain 已是 [−1,1]，UV 真導數；upright 與 surfaceFrame 軸不同 | slope macro/standing、seam raised × 兩 backend，同 pose/time/AA | nullable reach uniform 同步現有 detailReach，不改 native 更新狀態 |
| 5 品質／成本選擇 | 可將過早平化外觀改用 u，d≤1.2 保原母模；先考慮暗環風險 | 先 RMS，不重寫 tone，校準 K 必須有母模實拍依據 | turfOff 消融定位、p95 配對；平方重寫僅在編譯未消除且像素等價時採納 | 底床 eligibility／carpetWeight 保留，只改 opt-in 代理，底床仍 opaque | PNG 離線解碼，配對 pose/viewport/time/backend/actual mode，拒絕缺值 | grassRange 是舊草 midM 不可重用；reach 獨立；診斷關層不重配權重 |
| 6 否證 | full 既有色不動；先隔離 ribbon/terrain，若增環或 macro 退化拒收 | RMS 軸向 τ 高約 28%、斜向低約 26%，不能視為均勻變亮；隔離土隙變化 | 外部攔截 shaderSource/createShaderModule，靜態取樣和 draw/triangles 對照 | 距離插值 UV 會造成 temporal swimming；世界鎖定 warp，u 僅改光學 | A/A noise floor，A/B 大於三倍漂移、梯度相對降≥30% 僅候選；不聲稱手機 | reach 非 0/0 初始化、原 Vector2 寫值、resize/fallback 不重建 |
| 7 失敗預演 | trim .035 與 A2C 量化可能吞輪廓；模式不強制切換 | τ 內插壓暗，改 mix(Told,Tnew,u) 表面積期望；校色最後 | 先消融／重複 shader 取樣，再獨立 pack；不降 density/AA/scale | coarse atlas 固定相位偏移打散約 9m 重複；跨坡、季節、重定位 | 整體降亮／AA 與 RMS 可偽造改善，未匹配、無距離 mask 不得報畫質 gate | 靜態 flag，移除 query 回舊 shader 路徑；NaN/黑畫面/編譯錯為硬退 |
| 8 實作介面 | continuityU(d,reach) 飽和且防零跨度；折疊材質候選需單獨對照 | optional {u,grain}、T 線性期望、coarse 固定 macro/grain 相位；提出逆轉 surfaceFrame | 獨立 shader-cost 工具，記版本／hash／draw／fetch／mode | terrain 僅代理使用 3D dist；ribbon opacity 用共用線性權重；solid 不動 | 新 comparison variants 和 score 腳本、原預設矩陣保持 | effective flag 由實際 tier/cdlod 決定；控制 nullable reach 與 ribbon |
| 9 六票評決 | A 9/10、B 7/10；folded 背光不同，額外校色難歸因 | A，先 RMS＋世界相位；B 要相同角度母模證據 | A，零 fetch/draw/triangles、無 NaN；真機 p95 退化不開預設 | A，不用 u 改相位，避免手段同時變太多 | A，near RMS≥95%、交界或方向尖峰相對降≥30% 作診斷 | A，實際 telemetry optional continuity:true；舊 URL shape 不變 |
| 10 最終落地 | A：只共用 u/r，測端點／單調／23u/24~u／理想透射乘積，native 全不動 | A：3 組 RMS/exp 追加 ALU、零新 fetch，tone/soil 公式保持 | A：同 build 同畫質截取雙 backend shader，比對 cost 及 telemetry；pack 延後 | A：僅 non-lite opt-in，ribbon 非 solid proxy opacity、原角度和 far 保留 | A：嚴格配對、線性 Y/局部 gradient/RMS/方向自相關；非真機畫質 PASS | A：CDLOD reach/params/telemetry；兩 backend 及原路徑驗收 |

## 最終方案與工程整合

六位全票選 A（最小光學與交接改良）；B（折疊或全面再校色）列為驗證後的獨立試驗。GPU packing 不納入本批，因 Three.js 格式／內存與手機收益須另測。

- `turfContinuity=1` 僅合法 canopy+LOD、CDLOD、med/high 以及啟用草時生效；原 URL/實驗/母模參考均維持原分支。實際生效以 `report.world.grass.worldTurf.trial.continuity === true` 判斷。
- `u=clamp((d−a)/max(b−a,1e−4),0,1)` 以真正 3D eye distance 及同 detailReach 計算；folded 代表 1/24 根冠，等比面積 f² 的殘量近似 `r=u*(1−f²/24)`。只有 ribbon 的 alpha 指數權重改用 r；這不是完整可見葉面積或精確可見率，trim/A2C coverage 仍須實測。幾何、根位、三角形與原材質不改。
- 三層 canopy 透射從舊 `T_old=exp(−τold)` 以 u 平滑混合 `T_rms=exp(−10*length(A*abs(v_axis))/incidence)`，避免以 τ 內插造成額外穿透壓暗；維持同一套 texture fetch、色調和土隙公式。代理的 coarse UV 增世界鎖定的 macro/grain 相位，不以距離插值 UV。
- **第十輪結束後的整合修正**：現有 #54 的 current-depth 正使用 surfaceFrame；僅 upright 試驗無法和推薦路徑作同模型比較。保留原模式，opt-in surfaceFrame 時用既有最短旋轉的逆變換將 sight 轉入母模座標（局部 XZ=world XZ−n.xz*(world Y+dot(n.xz,world XZ)/(1+n.y))，局部 Y=dot(n,sight)），upright 則用原世界軸。底床插值及幾何模式不變，驗證必須同 frame。
- 原本舊 URL 及備援需零回歸；實際畫質以同 backend、actual ribbon mode（depth 不等 trim）、曝光、相機/時間、解析度的匹配樣本判斷。軟體 GPU 靜態比較不是 POCO 真測；最終人工 + 真機（暖機後 p95、60 FPS、熱機 10 min）仍必須進行。關 flag 即回原路。

研究參考（架構原理不是本專案效能證據）：[AMD GPUOpen 程序化草地](https://gpuopen.com/learn/mesh_shaders/mesh_shaders-procedural_grass_rendering/)、[Three.js TSL](https://threejs.org/docs/pages/TSL.html)、以及同庫 [無損優化研究與驗收](s1-turf-lossless-optimization.md)。

## A 實作與首輪可否證結果

整合六位分工提交，以 Node 24.22.3 / Chromium 149.0.7827.0（SwiftShader）作本地實驗。整合版 `npm run check:quiet -- --no-visual`：lint/typecheck/233 tests/build/static audit 全部通過；163 個受審檔案≤350行，dist 62603 KiB。未修改受保護檔案。

```sh
WU_CHROMIUM=/tmp/chromium WU_TURF_COMPARE=stage1 \
WU_TURF_VARIANTS=current-depth,continuity-depth WU_TURF_VIEWS=standing \
WU_TURF_MOTION_MS=off node tools/turf-capture.mjs out/turf-ab webgl2 slope
WU_CHROMIUM=/tmp/chromium node tools/turf-score.mjs out/turf-ab current-depth continuity-depth
# 同樣重跑 webgpu 到獨立目錄；各目錄不混後端。
```

640×360、Medium scale=1、surfaceFrame、相同坡地站姿、時鐘與曝光，兩後端均實際 trim（非 depth/A2C）；score 嚴格配對未拒絕任何影像。與上一版預設相比，關旗標 WebGL2 230400/230400 pixels 完全一致；WebGPU 99.99436% pixels 一致（RGB MAE 0.000229/255），非逐位元跨 GPU 保證。WebGL2 A on/off 的 full 48,089、folded 26,176、ribbon 30,837 cells 及三角形數完全相同；WebGPU 普通 capture 未啟用 GPU native counts readback，不能把 null 當作零。

| 指標（候選 A / baseline） | WebGL2 | WebGPU |
| --- | ---: | ---: |
| 相鄰螢幕亮度箱最大 log Y 跳變 | 98.71% | 96.80% |
| 近螢幕 ROI 高通 RMS | 99.86% | 99.87% |
| 中距 ROI 高通 RMS | 98.61% | 98.63% |
| 中距方向相關尖峰 | 99.85% | 98.42% |

**A 的主要品質目標未達標**：暗環肉眼仍清楚，方向性斜紋仍在；1–3% 的梯度改善遠未達研究預設的 30% 診斷目標。螢幕 ROI 並非地距或真實葉覆蓋量，不能單靠數值通過。近紋理無明顯退化，但不升預設。

實作後復查原生母模：在斜坡站姿，近屏 Y 約 .034–.036、遠 .090–.097；母模原生 contact 與雙面葉法線/間接遮蔽、地面代理 Physical 法線和額外 grazing/crest tone 引致光照階躍。依第9輪預留的 B，先獨立校準三層可見輻射，保持母模不動，再比較。

### 真實地距診斷及 B1（光照校準）

新增可選的研究工具，不改 CI 依賴：

```sh
python tools/turf-distance-diagnostics.py /tmp/wu-high/master-slope-standing-0-webgl2.png /tmp/wu-high/current-depth-slope-standing-0-webgl2.png
python tools/turf-phase-study.py
```

本地 Python numpy 2.3.5、Pillow 13.0.0（phase probe 另需 SciPy 1.17.0）。以實際 raw-deflate Int16 terrain、高度射線、pose/quaternion/FOV、地面到地面+.15m 封套、母模4×4 內縮.25m，以及中央角 ROI 分箱。合法 master 站姿射線估計距離 1.894–2.719m：1.8–2、2–2.2、2.2–2.4、2.4–2.6m 的 master / baseline median Y 分別 .03523/.03691、.03493/.03645、.03404/.03523、.03369/.03539，母模近景已相近。A 的 3.2–3.6m Y 約 .072–.074，3.6–4m 約 .091，故不把近葉盲目補亮。估計地距不是精確葉根深度；sRGB反解的是 AgX 後線性 Y，不是能直接當 shader albedo 乘數的入射輻射。

B1 以母模 SOD1 三角形 4×4 barycentric quadrature、pigment×area 積分計算 root/middle/tip contact 係數 .569/.765/.957；以母模綠色材質倍率 .34 相對基礎 palette .105 重建同層可見輻射（原透射權重不變），移除新基底的任意 grazing 補亮，u=0 保留舊基底。保留 crest/patch/lean/soil/roughness，將 tone 的下限隨 u 從 .50 過渡到 .30，以免深根光學變異被夾平。尚未精確匹配 Lambert/Physical 的 AO、葉法線和直射/間接光。

B1 同條件 A/B：兩後端 score 皆接受，梯度 −27.45%／−30.11%；近屏高通 RMS 保留 99.23%／99.27%；中屏 median Y 降到 78.15%／78.49%，絕對高通 RMS 81.67%／82.08%，以 median Y 正規化後反而為原 104.5%／104.6%（非葉形識別證明）。方向相關 +13.33%／+1.18%，故不能聲稱去掉方向紋理；環帶仍存在。繼續 B2。

### B2（主要 atlas 相位打散）

不是再只改 coarse tap；opt-in 主 UV 改以4m、.60m振幅的世界固定 PCG uint 雙12bit四角相位，C1 smooth 插值、旋轉格基底正規化，Jacobian Frobenius 上界 .90，避免主要 UV 折疊；三層與 broad patch 共用相位，按各自 at 的真實導數選 mip。不以相機距離混 UV，沒有額外紋理取樣設計；4次整数 hash 新增 ALU，需實際 shader/profile 審核。原 legacy UV 保持。

離線研究 `tools/turf-phase-study.py`：32×32m、1024²，實際 tip atlas alpha（pigment）單通道、固定 box mip、雙線性 UV repeat、Hann窗、去 DC 的峰值功率/總功率。mip3/4/5 舊 RG warp 為 .07731/.17708/.80401%，B2 為 .02319/.03928/.11120%（−70.0/−77.8/−86.2%）；RMS .002643/.001550/.000785→.002648/.001549/.000785。1m autocorr 反而 .02016/.05144/.14483→.03492/.07313/.19885；僅平面單色 probe，不是渲染畫面或真機測量。不能把單一頻譜指標當整體品質證明。

B2 本地整合最終 lint、typecheck、235/235 tests（28 files）、production build、static audit、diff-check 均通過；163檔≤350行、77 @hot、dist 62604 KiB。並行軟體 WebGPU 基準頁（尚未啟用 flag）曾 Target crashed；採單後端重跑，非候選 shader 已知錯誤。WebGL2 640×360 同坡站姿已完成：交界 logY 梯度 −33.29%，近屏高通保留 99.48%、近屏 Y +.25%，中屏絕對高通 81.93% / median Y 77.66%（相對對比 105.49%），方向相關 +7.62%，肉眼仍見殘餘環帶。正式畫質依舊不 GO。

單獨 WebGPU 重跑 exit0、同樣 actual trim。交界 logY 梯度 −31.51%、近屏高通保留 99.71%、近屏 Y 不變；中屏絕對高通 82.55% / median Y 77.75%（正規化對比 106.17%），方向相關 +12.23%。兩邊 ribbon 都 30,837 cells / 123,348 triangles；WebGL2 full 48,089 / 9,521,622 tris、folded 26,176 / 2,355,840 tris，A/B 完全相同。WebGPU 此 capture 沒有 native count readback，不能聲稱其具體 full/folded triangle counts。

**本輪最終候選為 B2（A+B1+B2）**：兩後端的站姿相鄰亮度箱最大梯度達到預先設定的約30%改善目標，未透過根數/葉數/解析度降低或近母模增亮取得。中遠景仍有殘餘方向性紋理，且站姿下方 ROI 不等於 macro 或全面真實葉形；不能放行全域品質，還需動態、不同場景/姿態、真機 MSAA/depth 和人工見證。新 shader 靜態 fetch/draw 審核工具 `tools/turf-shader-cost.mjs` 可重現同一 build 兩組對照（未以其靜態計數替代 GPU 實測）：

```sh
WU_CHROMIUM=/tmp/chromium WU_CAPTURE_REVISION=$(git rev-parse HEAD) \
  node tools/turf-shader-cost.mjs out/turf-cost both slope standing --sources
```

### 檔案與回退

相對先前 #55，改動如下（無依賴/母資產/治理/部署/儲存格式更動）：
- 旗標/有效設定/uniform/report：`src/app/{App,params,cdlodBackend,vegetationBackend}.ts`、`src/render/{grassCanopy,worldTurfMetrics}.ts`。
- 交接、光學、相位：`src/render/{turfContinuityNodes,turfRibbonLod,terrainMaterial,worldTurfCanopy}.ts`。原生 `worldTurfMesh.ts` 和 `worldTurf.ts` 在此階段無修改；runtime 限定 opt-in。新一個布林 debug param 及 optional metric；未開啟的原渲染路徑維持。
- 測試：`tests/{world-turf,turf-continuity-nodes,turf-canopy-optics}.test.ts`；研究/capture：`tools/{turf-capture,turf-score,turf-shader-cost}.mjs`、`tools/{turf-distance-diagnostics,turf-phase-study}.py`；文件 `docs/INDEX.md`、`docs/HANDOFF.md`、本文件。
- 刪除 `turfContinuity=1` 立刻回原模式；若需整批回退，revert 本階段遠端 commit（父節點保留 #55 原先驗證 SHA）。PR 保持 draft，不直接 main、不合併、不自行批准。
- AI 自述與本地測試不是 GitHub Actions 的權威 CI 證明，且正式 CI 綠亦不代表手機畫面與 FPS 通過。

### 實際生成 Shader 成本（B2）

`tools/turf-shader-cost.mjs` 捕獲真正提交給 WebGL2 / WebGPU 的 GLSL / WGSL，配對材質 family+stage、原碼雜湊和取樣呼叫點；不是 GPU 指令數、執行中 bandwidth 或 timer。軟體 WebGL2 640×360 同坡站姿全讀回：18/18 unique shader，兩組 13 world draws、4 turf draws、12,437,525 world reported tris、12,033,908 grass-submitted tris，完整/折疊/ribbon population 完全一致。該工具 exit0：native vert/frag 9/15、ribbon vert/frag 3/16、terrain vert/frag 2/40 static texture-call sites，全部不增；native 原碼雜湊相同。

WebGPU 全 readback 初次基準成功、候選瀏覽器 Target crashed；重試亦有基準與候選 resource crash。為避免把 null 當0，工具隔離每組瀏覽器，新增清楚標示的低資源 `--static-only`（關閉 turfStats readback、不做 population verdict）：

```sh
WU_CHROMIUM=/tmp/chromium WU_TURF_WIDTH=480 WU_TURF_HEIGHT=270 \
  WU_CAPTURE_REVISION=93969edc5f81331776b19a8f031515776eb5a485 \
  node tools/turf-shader-cost.mjs out/turf-cost-static webgpu slope standing --sources --static-only
```

重新執行 exit0、`static-only-pass`，22/22 unique shaders，native/terrain/ribbon vertex+fragment 的各取樣點數同上，native 原碼雜湊相同、無 unmatched；兩組均实际 trim，root counts null，故不聲稱 WebGPU GPU population 完整通過。PCG 和 RMS/exp 的額外 ALU 仍須手機 profiling，不可用靜態 fetch 點數保證等於原 GPU frame time。

### 補充畫面與獨立視覺檢查

- WebGL2 slope macro 1280×590、同 build 同 mode：exit0。完整 72,452 冠叢 / 14,345,496 tris、folded 47,745 / 4,297,050 tris，ribbon 31,548 cells，on/off 完全相同。全圖 91.9085% 像素完全相同（背景光學變化預期），下方45%近屏 99.5515% 像素完全相同；macro ROI 中位Y不變，高通 RMS 100.95%。視覺仍見完整葉面、葉尖與遮疊，非母模所有坡地或風動的驗收。
- 驗證代理實作完成後獨立目視最終雙後端拼圖：近葉高頻仍保留、遠近亮度跳階確實減弱；暗色半圓仍可辨，遠處斜向底紋與平面感未消除，粗尺度暗綠雲狀斑塊更明顯。只接受為 opt-in 可重現候選，不升級預設、不認定畫質達標。
- Seam raised 640×360 基準（尚未啟用 continuity）在 WebGPU 與 WebGL2 均觸發既有 capture 的 `frame looks blank` assertion；候選未測，未更改或放寬門檻。不能據此判定 B2 回歸或通過，亦不推測確切根因。改補 highland standing WebGL2 640×360：匹配組 exit0，最大 logY 跳變 −50.32%、近屏中位Y +.07%、高通 100.27%、中距方向相關 −2.69%；仍非全地圖/動態通過。

遠端 runtime 候選 commit `93969edc5f81331776b19a8f031515776eb5a485` 的正式 GitHub Actions [run 46279115548](https://github.com/waydefu/world-unbound/actions/runs/46279115548) 已於本輪確認 completed/success（visual-audit、app-checks、policy-syntax、base-policy、m0-files、dependency-review、final-gate 全綠）。本次後續只修改審核工具（各組 browser 隔離、明示 static-only）與本文件，runtime tree 的生產原碼不變；後續 head 必須獨立檢查 CI。仍未執行整套 opt-in 場景／動態矩陣、真機 MSAA depth、POCO F8 Ultra 60s/10min；不批准畫質或60 FPS。
