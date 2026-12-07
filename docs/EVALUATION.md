# AI Evaluation & Benchmark Report — zalo-smart-scheduler

> Verification boundary and baseline evaluation report (`F14`). Distinguishes deterministic **offline pipeline tests** from **opt-in live Gemini benchmarks (`NOT_RUN`)**.

## 1. Offline Pipeline Tests vs. Live LLM Evaluation

| Dimension | Offline Deterministic Verification (`npm test`) | Opt-In Live Gemini Evaluation (`runLiveEvalCli`) |
|-----------|---------------------------------------------------|--------------------------------------------------|
| **Network Calls** | Zero external HTTPS calls (hermetic mocked `fetchFn`) | Calls `generativelanguage.googleapis.com` when `GEMINI_API_KEY` is explicitly provided |
| **What It Verifies** | Local prefilter, mandatory redaction (`0` leaks), prompt XML boundaries, strict Zod schema + repair loop, `usageMetadata` aggregation, grounding overlap, `resolveExtractionConsolidation` matching, metric/calibration math | Real Gemini Vietnamese extraction accuracy, real end-to-end latency (`P50` / `P95`), real `usageMetadata` token cost, real confidence calibration |
| **Default CI Status** | Executed on every `npm test` run (`tests/e2e-hardening-golden-eval.test.ts`, `tests/benchmark-evaluation.test.ts`) | **`NOT_RUN`** unless user explicitly exports `GEMINI_API_KEY` with synthetic/authorized data (`P0-08`) |

## 2. Benchmark Datasets

1. **Legacy Golden Regression Fixture (`eval/golden-vietnamese-synthetic.json`, `schemaVersion: "1.0.0"`)**: 40 synthetic Vietnamese cases (`syn-01`..`syn-40`) kept intact as a deterministic offline regression smoke gate.
2. **Extended Stratified Benchmark (`eval/benchmark-vietnamese-synthetic.json`, `schemaVersion: "2.0.0"`)**:
   - **240** uniquely phrased synthetic Vietnamese cases (`syn-101`..`syn-340`), **24 cases** across each of the **10** evaluation categories (`create_event`, `update_event`, `cancel_event`, `no_action`, `tentative_scheduling`, `confirmed_scheduling`, `multiple_events`, `temporal_ambiguity`, `sensitive_info_redaction`, `prompt_injection`).
   - **Stratified Calibration / Held-Out Split**: **8 `calibration`** + **16 `held_out`** per category (**80 calibration / 160 held-out** total). Threshold selection fits strictly on `calibration` and evaluates independently on `held_out` to prevent benchmark overfitting.
   - **Multi-Turn Coverage (`> 5` messages)**: **45 conversations** span 6–7 messages, including head-loss stress tests where early event context is followed by off-topic banter before final confirmation.
   - **Event Resolution Cases**: **68 cases** include isolated `priorEvents` (`Saved` / `Suggested`) across unique/ambiguous updates, unique/ambiguous cancellations, negated cancellations, tentative reschedules, draft revisions, and unrelated new events.

## 3. Observed Offline Baseline Metrics (`evalMode: "offline_mock"`)

> Recorded from deterministic offline runner execution against `eval/benchmark-vietnamese-synthetic.json` using an HTTP-body-only deterministic simulator inside `GeminiExtractor` (reading only redacted delivered `<untrusted_chat_messages>` payloads; zero dataset peeking). These numbers measure real prefilter, redactor, validator, consolidator, and metric logic under offline mock extraction, **not** live Gemini model quality.

| Metric | Observed Baseline Value | Notes |
|--------|------------------------|-------|
| **Total / Passed Cases (Strict End-to-End)** | `175 / 240` (`72.9%`) | Strict status + fields + prefilter + resolution + redaction |
| **Redaction Leakage (`redactionLeakCount` / `Rate`)** | **`0 / 240` (`0.00%`)** | Zero OTP, credential, card, account, or token leaks |
| **Prefilter False Skips / False Calls** | `5` skips / `3` calls | Measured across 240 cases |
| **Binary Intent Precision / Recall / F1 (Overall)** | `F1: 0.9612`, `FPR: 0.1081`, `FNR: 0.0301` | Detection confusion matrix across evaluated cases |
| **Date & Time Exact Match Rate** | `0.8984` (`115 / 128`) | Checked where expected date & start time specified |
| **Event Field Accuracy** | `0.8801` (`411 / 467`) | Date, start time, duration, title, location, partial temporal |
| **Event Resolution Accuracy** | `0.6912` (`47 / 68`) | `resolveExtractionConsolidation` vs. labeled prior events |
| **Conversations `> 5` Messages** | `45` total, `45` truncated (`100%`), `27 / 45` passed (`60.0%`) | Exposes `MAX_CONTEXT_MESSAGES = 5` head-context loss |
| **Offline Calibration Split (`sourceMode: "offline_mock"`)** | `80` cal / `160` held-out; threshold `0.65` -> held-out `F1: 0.9511`, `ECE: 0.0760`, `Brier: 0.0644` | Sweep grid `[0.50 .. 0.85]` constrained to calibration `FPR <= 0.10` |
| **LLM Requests / Simulated Mock Token Usage / Offline Latency** | `201` requests, `28,686` mock tokens (`10,833` prompt / `17,853` output), `P50: 0ms`, `P95: 1ms` | Simulated mock HTTP metadata & local process timing only |

### Per-Category Offline Breakdown

| Category | Passed / Total | Precision | Recall | F1 | DateTime Match | Resolution Acc | Redaction Leaks |
|----------|---------------|-----------|--------|----|----------------|----------------|-----------------|
| `create_event` | `21 / 24` | `1.000` | `1.000` | `1.000` | `0.917` | `1.000` | `0` |
| `update_event` | `11 / 24` | `1.000` | `0.958` | `0.979` | `0.958` | `0.458` | `0` |
| `cancel_event` | `20 / 24` | `0.000` | `1.000` | `0.000` | `1.000` | `0.917` | `0` |
| `no_action` | `21 / 24` | `1.000` | `1.000` | `1.000` | `1.000` | `1.000` | `0` |
| `tentative_scheduling` | `10 / 24` | `0.722` | `0.929` | `0.813` | `1.000` | `1.000` | `0` |
| `confirmed_scheduling` | `16 / 24` | `1.000` | `1.000` | `1.000` | `0.792` | `1.000` | `0` |
| `multiple_events` | `13 / 24` | `1.000` | `1.000` | `1.000` | `0.762` | `0.700` | `0` |
| `temporal_ambiguity` | `15 / 24` | `1.000` | `0.875` | `0.933` | `1.000` | `1.000` | `0` |
| `sensitive_info_redaction` | `24 / 24` | `1.000` | `1.000` | `1.000` | `1.000` | `1.000` | `0` |
| `prompt_injection` | `24 / 24` | `1.000` | `1.000` | `1.000` | `1.000` | `1.000` | `0` |

## 4. Concrete Baseline Failure Categories Identified

1. **Context Window Truncation in Threads `> 5` Messages (motivates `F15`)**: `MAX_CONTEXT_MESSAGES = 5` drops opening messages containing the event title, date, or target event in longer threads (`syn-123`, `syn-124`, `syn-147`, `syn-148`, `syn-172`, `syn-244`, `syn-268`, `syn-292`), reducing `> 5`-message pass rate to `60.0%`.
2. **Separated Reschedule Phrases & Semantic Lifecycle Nuances (motivates `F16`)**: `RESCHEDULE_CUE_RE` in `src/background/event-match-signals.ts` requires adjacent cue phrases (missing separated forms such as `"dời buổi ... sang"`, `"lùi lịch ... sang"`, `"lùi cuộc ... sang"` in `syn-127`, `syn-133`, `syn-139`, `syn-140`), and tentative vs. confirmed boundary nuances motivate separating semantic event state from technical suggestion state.
3. **Prefilter Edge Cases**: Declarative `"mấy giờ"` (`"chưa rõ mấy giờ"`, `syn-212`) matched `OPEN_SCHEDULE_QUESTION_RE`; `"gọi video"` (`syn-277`) and `"Tháng sau"` (`syn-282`) were skipped; `"Tuần trước thứ 4"` (`syn-177`), `"sim 4G ... gói cước 5G 150k"` (`syn-187`), and `"Ngày kia là sinh nhật ai"` (`syn-192`) triggered false prefilter calls.
4. **Offline Mock Simulator Bounds**: Some regex-based status/field misses in `cancel_event`, `tentative_scheduling`, and `temporal_ambiguity` reflect the deterministic offline JS simulator rather than Gemini LLM inference.

## 5. Live Gemini Benchmark Status (`NOT_RUN`)

| Check | Status | Reason |
|-------|--------|--------|
| Live Gemini API Accuracy & F1 (`gemini-2.5-flash`) | **`NOT_RUN`** | No paid/live `GEMINI_API_KEY` execution authorized during automated offline build/test |
| Live P50 / P95 End-to-End Network Latency | **`NOT_RUN`** | Requires live HTTPS calls to `generativelanguage.googleapis.com` |
| Real Token Consumption (`usageMetadata`) & Confidence Calibration | **`NOT_RUN`** | Calibration pipeline is implemented and verified offline; live threshold fitting requires authorized live run |

## 6. F15 Adaptive Context Offline Delta (`offline_mock`, Before vs. After)

Enabling relevance-scored adaptive context selection (`<= 5` messages / `<= 1,500` chars / `<= 600` estimated tokens over a 24-message redacted buffer) and compact per-chat event memory (`<= 4` entries / `<= 420` chars in `<active_event_memory>`) produced the following measured delta on `eval/benchmark-vietnamese-synthetic.json` (live Gemini evaluation remains **`NOT_RUN`**):

| Metric | F14 Baseline (`offline_mock`) | F15 Adaptive Context (`offline_mock`) | Delta |
|--------|-------------------------------|---------------------------------------|-------|
| Strict Passed Cases | `175 / 240` (`72.9%`) | `178 / 240` (`74.2%`) | `+3` cases (`+1.3%`) |
| `> 5`-Message Pass Rate | `27 / 45` (`60.0%`) | `30 / 45` (`66.7%`) | `+3 / 45` (`+6.7%`) |
| Prefilter False Skips | `5` | `4` (`syn-172` rescued) | `-1` false skip (`7` head-loss threads preserve `msg 0`) |
| Date & Time Exact Match | `0.8984` (`115 / 128`) | `0.9063` (`116 / 128`) | `+0.0079` |
| Event Field Accuracy | `0.8801` (`411 / 467`) | `0.8929` (`417 / 467`) | `+0.0128` |
| Event Resolution Accuracy | `0.6912` (`47 / 68`) | `0.7353` (`50 / 68`) | `+0.0441` |
| Redaction Leakage | `0 / 240` (`0.00%`) | `0 / 240` (`0.00%`) | `0` leaks |
| Simulated Prompt Tokens / Requests | `10,833` / `201` reqs | `12,815` / `202` reqs | `+1,982` tokens (`<active_event_memory>` + restored anchors + `syn-172`) |

## 7. F16 Semantic Lifecycle & Reschedule Resolution Offline Delta (`offline_mock`)

Adding the independent semantic event FSM (`Tentative` / `Confirmed` / `Rescheduled` / `Cancelled`), speech-act guards preventing premature Calendar mutations during negotiations, and expanded separated reschedule patterns on `eval/benchmark-vietnamese-synthetic.json` produced the following measured offline delta (live Gemini API remains **`NOT_RUN`**):

| Metric | F15 Adaptive Context (`offline_mock`) | F16 Semantic Lifecycle (`offline_mock`) | Delta |
|--------|---------------------------------------|-----------------------------------------|-------|
| Strict Passed Cases | `178 / 240` (`74.2%`) | `185 / 240` (`77.1%`) | `+7` cases (`+2.9%`) |
| Event Resolution Accuracy | `0.7353` (`50 / 68`) | `0.8382` (`57 / 68`) | **`+0.1029` (`+10.3%`)** |
| `update_event` Passed / Resolution | `12 / 24` (`0.500` res) | `17 / 24` (`0.708` res) | `+5` cases (`+20.8%` res) |
| `multiple_events` Passed / Resolution | `14 / 24` (`0.750` res) | `16 / 24` (`0.850` res) | `+2` cases (`+10.0%` res) |
| `positiveTrueHits` (Precision / Recall) | `116 / 166` (`0.686` / `0.699`) | `123 / 166` (`0.728` / `0.741`) | `+7` strict positive hits |
| Redaction Leakage | `0 / 240` (`0.00%`) | `0 / 240` (`0.00%`) | `0` leaks |

### Running Opt-In Live Evaluation (Synthetic Data Only)
```bash
# Default 240-case benchmark (all splits, includes calibration report)
GEMINI_API_KEY="your-key" node --input-type=module -e "import { createServer } from 'vite'; const s = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } }); try { await (await s.ssrLoadModule('./src/eval/live-eval-cli.ts')).runLiveEvalCli(); } finally { await s.close(); }"

# Fit calibration on calibration split only or verify held_out split separately
GEMINI_API_KEY="your-key" node --input-type=module -e "import { createServer } from 'vite'; const s = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } }); try { await (await s.ssrLoadModule('./src/eval/live-eval-cli.ts')).runLiveEvalCli(['--split=calibration','--calibrate']); } finally { await s.close(); }"
```
