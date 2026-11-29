# S1｜B3 草地改善：六位獨立研究、五輪交叉評議

2026-11-29，Issue [#50](https://github.com/waydefu/world-unbound/issues/50)，延續 [draft PR #55](https://github.com/waydefu/world-unbound/pull/55) B2。基準遠端 SHA `f80c06ce531844c0211e5fdd92f5fcd32b83b6cc`；Actions run [46280009706](https://github.com/waydefu/world-unbound/actions/runs/46280009706) completed/success。本輪只做 opt-in B3 實驗與獨立無損 GPU 讀取試驗，保留原 B2 與公開預設，母模 79,524 葉/m²、原資產、幾何、根、LOD 密度與 scale 不降級。

## 先獨立研究

- 光影：SOD1 4×4 三角 quadrature，contact .568933/.764725/.956856；以 pigment×area×contact 加權的三層 leaf AO=.460416/.776502/.982622，整體 .744609。B2 的3.2–3.6m地距 terrain AO 約 .913、入射 .509；可見 AO 估計 .854–.880，僅間接光相對降低約4–6%，6–8m則接近原 AO。不做全地面乘常數或假日照倍率。
- 輪廓：sideWeight 用世界 Y，不是局部坡面法線；原 trim cutoff .035 在權重 .02/.04/.08 的測試中約丟44%/23.6%/11.5% atlas mass，但降 threshold 可能增 overdraw，故不改。
- 紋理：用已有雙後端 B2 standing 影像 x80:560,y18:112，逐列 median 正規化、Hann FFT；16–64px 低頻 RMS legacy→B2 GL .04969→.07986、GPU .05003→.08057；6–16px 角向最大/平均能量 GL 1.951→3.134、GPU 1.645→3.041。tip RGB 實際平均 [470002,523554,468531]/(65536×255)；mip3/4/5 broad tone 50% RGB 均值混合前後 mean .06205/.06223/.06221→.06223/.06220/.06219，RMS .07309/.06200/.04262→.03804/.03191/.02203。僅離線探針，不是畫面改善證明。
- GPU：原 shader 的 .load 仍經 identity texture matrix；整數 textureLoad 可避免多餘 mat3/轉換，位元與格式不動。RG32UI packing 9→7 靜態 fetch 理論可行，但載入峰值增加約17.3 MiB，需要重組/整數 sampler/雙後端驗證，另案。
- 驗證：seam raised 舊基準兩後端 frame looks blank；沒有舊失敗 PNG 不能宣稱其根因。現 gate 原樣、保留拒收圖與完整 telemetry；按地距與方向頻譜測量，A/A 作噪聲下限。
- 整合：分開 stage 與 perf flag，靜態 TS 路徑，不改公開預設或 normal/bench/reference；可獨立關各因子。

## 五輪紀錄（30則實際回傳意見，摘要非逐字稿）

| 輪次 | 光影 | 輪廓 | 紋理 | GPU | 驗證 | 整合 |
|---|---|---|---|---|---|---|
| 1 設計選擇 | 可見透射×contact×pigment 加權 AO，不武斷乘 .74；直射延後 | 先局部角度，同插值；trim .015–.02 可能回收裁切，需量測 | 去局部亮度後 FFT；分層消融，遠 RGB 收斂、A不動 | 先 textureLoad，9 fetch 不變、去 identity mat3、零 ABI/memory 變更；packing延後 | GL/WG同 pose/time，原gate；A/A，近RMS≥95%、亮度±5%、方向改善>3倍漂移 | B2 URL原樣；stage2只CDLOD canopy med/high；load獨立 |
| 2 交叉反證 | AO用同一組當前可見葉層權重，零分母回原AO，合成避免疊暗 | 使用既有ground.normal及視線 dot；重用 ribbonTip slot，先不改trim | mix .5×u×closer，保alpha/phase/三層pass；近RMS≥99%、方向及低頻改進、交界+5%內 | DataTexture Nearest/無mip/預設identity；整數地址；water普通sample維持 | 先GL OFAT 5張，勝者合成再WG；HP/RMS/Y與去距離趨勢頻譜 | mask=0..7（AO1/ribbon2/RGB4），mask0=B2；建構期分支，無runtime flag branch |
| 3 實作合約 | canopy/terrain AO 分支保留B2原nativeLight；共享權重與helper | ribbon localIncidence 尾參；surface局部、upright原相 | 獨立 helper `refineTurfBroadRgb(rgb,u,closer)`，RGB均值精確、0端點 | native directLoad、terrainHeightNode；比較B2雙後端source/hash，fetch delta0 | capture alias B2/AA、stage2各mask，嚴格URL/telemetry對照；rejected manifest與PNG | params/App/CDLOD/vegetation/grassCanopy/metrics/tests；有效tier gate與API |
| 4 否決條件 | baseAO+(ΣwAO−baseAOΣw)/max(Σw,ε)×u×草毯遮罩；無葉無影響 | UV.y與positionGeometry.y等值，若坡向斜紋/環帶退化則撤bit2 | 資產 byte sums 可追溯、CPU reference、邊界測，方向/低頻無益不推薦bit4 | 去旗標回舊source；人口、byte、像素不變才接受；非真機FPS | 舊 captures僅回推0/1；新telemetry硬核對；拒收不算matched且exit1 | localIncidence額外報告，upright不生效；tier低禁用；回B2且去load |
| 5 最終表決 | 贊成mask7實驗、bit1可撤；不動native/地土 | bit2局部坡面，僅ALU近似插值；雙後端成本/近色/方向退化撤 | bit4保均值、降離線RMS約48%，不改主pass、UV、alpha，畫面不過不推薦 | 僅directLoad opt-in，若任後端編譯/像素/族群差則不接受 | 三因子消融、load獨立；所有實質退化均否決，不放寬原gate | stage2=7試驗不改公開默認，stage1及其他tier維持；報告實際效果 |

六位各五輪回覆後定案；分別在六個隔離 worktree 實作。三因子 B3 與 GPU directLoad 保持正交。所有數字區分理論、離線量測、軟體 GPU 與真機，絕不把靜態 shader callsite 或本地 AI 概要當正式 CI 證據。

## 實作及驗證結果

### 工程檢查

Node 24.22.3／Three r187。首輪 `npm run check:quiet -- --no-visual` 的 lint/typecheck 通過，並行 Vitest 發生 worker SIGKILL、測試逾時/子行程失敗，exit1；不調整 timeout 或 assertion，改 `npm test -- --maxWorkers=2` 30 files/241 tests exit0。`npm run build` exit0（既有 spike dynamic-import 警告），`node scripts/audit.mjs` exit0（166檔≤350行，dist 62605 KiB）。母模資產與 decode 不變。捕捉 runtime flags 全部 opt-in；關閉 `turfContinuity=2` 改回 `1` 並移除 `turfLoad=1` 即回 B2，去 continuity 回原模式；無資產/存檔/網路格式遷移。

WebGL2/Chromium 149.0.7827.0（SwiftShader）slope standing 640×360 med/scale1、surface/實際trim：新 build 的 current-depth、continuity-depth 各與前一輪同條件 PNG 230400/230400 像素相同，B2 A/A PNG SHA256 相同。不能推論其他場景或真機必相等。

### 重現方法與範圍

URL（同前 B2 的 slope standing、WebGL2/ WebGPU、med/scale1）：
`sward=world&turfLod=20&turfTrial=canopy&turfFrame=surface&turfRibbon=depth&turfContinuity=2&turfContinuityMask=7`。mask0 精確回 B2 graph；1/2/4 單因素；mask7 是實驗全部開，不是正式預設。 `turfLoad=1` 是且僅是獨立 direct-load 實驗。實際 low tier 不開兩實驗；solid/upright/ribbon-off 不報 localIncidence 已生效。

```sh
WU_CHROMIUM=/tmp/chromium WU_TURF_COMPARE=stage1 \
WU_TURF_VARIANTS=current-depth,continuity-depth,continuity-aa-depth,stage2-1-depth,stage2-2-depth,stage2-4-depth,stage2-7-depth,continuity-depth-load \
WU_TURF_VIEWS=standing WU_TURF_MOTION_MS=off \
WU_CAPTURE_REVISION=<served-runtime-revision> node tools/turf-capture.mjs out/b3-gl webgl2 slope
WU_CHROMIUM=/tmp/chromium node tools/turf-score.mjs out/b3-gl continuity-depth stage2-7-depth
python tools/turf-distance-diagnostics.py --pixel-step 1 --spectrum --extended-range out/b3-gl/continuity-depth-slope-standing-0-webgl2.png out/b3-gl/stage2-7-depth-slope-standing-0-webgl2.png
WU_CHROMIUM=/tmp/chromium node tools/turf-shader-cost.mjs out/direct-load-gl webgl2 slope standing --sources --load-only
node --test tools/turf-experiment.test.mjs
PYTHONDONTWRITEBYTECODE=1 python tools/turf-spectrum.test.py
```

新增 JS 診斷測試 6/6、Python 3/3 pass；歷史 GL score 數值逐項相同，新增 exact pixel diff。舊 capture gate 不變，拒絕樣本現在保存獨立 PNG、JSON、reason、不計 matched，仍 exit1。需 numpy/Pillow 為獨立研究工具，不變更 CI dependency。未經真機觀察不可聲稱實際 FPS/熱機/正式畫質通過；目前候選仍 draft，並進行消融與雙後端運行驗證。
