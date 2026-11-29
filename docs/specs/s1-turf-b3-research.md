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

### 坡地實景消融與否決

GL 640×360 共 8 張全部通過嚴格捕捉；B2 A/A exact 100%，與舊 B2 exact 100%。WebGPU 同條件 B2/全開/load 共3張通過，額外同build A/A 另起瀏覽器成功；GL runtime d2e04fc（後續只修非本次模式的 telemetry 與工具），GPU served runtime 8a21a99，與遠端 405b8cec 生產碼一致。以下相對 B2 的百分比變化（screen ROI 不是物理距離）：

| GL 指標 | AO 1 | Ribbon 2 | RGB 4 | 全開 7 |
|---|---:|---:|---:|---:|
| 最大相鄰 logY/亮度階躍 | +0.030% | +0.032% | 0% | −0.110% |
| 近屏 Y | −0.004% | −0.372% | 0% | −0.372% |
| 近屏高通 RMS | −0.010% | +0.045% | 0% | +0.035% |
| 中屏方向自相關尖峰 | +0.132% | +1.656% | +0.180% | +1.338% |
| 遠屏16–64px低頻RMS | +0.713% | +0.077% | −0.095% | +0.730% |
| 遠屏6–16px方向最大／均值 | +0.157% | −0.015% | −0.108% | +0.006% |
| 地距去趨勢16–64px低頻RMS | +0.107% | +0.957% | −0.002% | +1.165% |

GL A/A、各mask與 direct-load 都有 full48089冠/9,521,622tris、folded26176冠/2,355,840tris、ribbon30837cells/123,348tris，native aggregate74265冠/11,877,462tris 完全一致。有效中心射線1.8–2.6m Y/HP 各100%，其他箱Y變≤1.56%、HP≤.79%；10–13m僅58px，>13m無有效中心樣本，不能以此全面否定遠距RGB。

GPU B3 mask7 vs B2：階躍+0.880%、近Y=100%、HP+0.035%、中屏方向+1.028%；遠屏16–64px RMS+0.714%、6–16px方向−0.825%、地距去趨勢低頻RMS+1.191%。兩後端目視暗環／斜紋仍在，沒有達到畫質GO條件。保留 B2 為實際對照與候選，不將 stage2 升正式預設，各mask留研究；本場bit4遠低頻改善微小，不能用離線−48%當成實景效果。GPU counts 未開 readback，不聲稱完整族群測得。

### 整數地址 directLoad 獨立結果

B2+load 的 GL slope 640×360 RGBA 全230400像素與B2完全同。GPU 同場 A/A 15差像素 (max delta18，RGBA MAE .000185546875)，A/B 16差像素 (max18，MAE .000199652778)，第二 B2/B 僅7差 (max14，MAE .000105251736)，與既有非確定性同一量級，**不是 GPU bit-exact 保證**。遠頻譜完全一致。前一輪舊 B2 與本輪新 B2 的 GPU 也有13像素差。

同build 480×270 靜態提交原碼審核，GL --load-only --sources exit0/pass（18/18 unique shaders，人口與 draw/triangles 相同；草總 submitted 12,033,908tris）；GPU --load-only --sources --static-only exit0/static-only-pass（22/22 shaders，不做 GPU population verdict）。實際兩後端：

| shader | 紋理 callsites before→after | 地址矩陣 expressions before→after |
|---|---:|---:|
| native vertex (full/folded 各) | 9→9 | 8→0 |
| native fragment (full/folded 各) | 15→15 | 0→0 |
| ribbon vertex | 3→3 | 3→0 |
| ribbon fragment | 16→16 | 0→0 |
| terrain vertex | 2→2 | 2→2 |
| terrain fragment | 40→40 | 2→2 |

配對無 unmatched、異常或新增取樣；terrain raw source hash 不變，native/ribbon fragment canonical executable bodies 相同；只驗靜態 callsites 而非 GPU 實際執行次數、頻寬、編譯器 CSE 或 fps。母模 bytes 及資料格式不動。建議下一步真機以 B2＋獨立 load 試驗對照，仍 opt-in、不宣稱 60 FPS 或熱機通過。

### 真遠距補拍與原 seam 失敗證據

GL lowland standing 640×360、B2/bit4 兩張 capture exit0。地距射線合法 2.224–29.996m、206121px，中央15–20/20–25/25–30m箱 3036/1557/1094 像素。RGB單因子相對 B2 遠屏16–64px RMS −10.98%、6–16px RMS −15.20%／方向峰−19.13%／峰值功率−23.82%、2–6px RMS −8.72%／方向−14.51%；16–64px方向反增3.345%／峰值功率+10.98%。中屏方向−5.026%、最大階躍與近Y/HP一致；2.2–6m 幾乎像素不變。6–13m HP −.5至−2.49%，13–15m HP −13.93%，15–30m HP −24.08至−38.86%、Y最多+1.13%。因遠高頻亦下降，不能把 blur 當自然度通過。這是真遠距值得繼續單獨試驗的 bit4，尚未升預設。

GL seam raised 640×360 B2/7 皆拒收、continue-on-reject 保留兩組 rejected PNG/JSON，manifest.captures=0、rejected=2、第2組完成後仍 exit1。原門檻 stdDev≥4 且 quantized colors≥12 不變；實際 B2 stdDev6.45568/colors10、B3 stdDev6.49194/colors10，problems[] 無shader報錯。目視 B2 拒收 PNG 不是黑屏或空白：呈現草色且有明顯條紋，故現有拒收原因是畫面低色彩多樣性而非已知 renderer crash。依然不可計通過，未確認此場看似條紋究竟由哪層造成；不得為了通過降低門檻。

正式 CI：runtime 405b8cec [run 46282036168](https://github.com/waydefu/world-unbound/actions/runs/46282036168) 的 app-checks（lint、typecheck、unit、build、static audit）已由可信 Actions 標為 success，policy/base/m0/dependency Jobs 亦 success；視覺稽核及 final gate 需以該 run 最終狀態確認。此文件後續提交只補研究證據，不改 runtime。AI文字不構成 CI 或人審證明；草稿未合併，未執行完整各pose/weather/time/walk、真機 MSAA或POCO暖機/10min profiling。回退改回 `turfContinuity=1` 且移除 `turfLoad`。
