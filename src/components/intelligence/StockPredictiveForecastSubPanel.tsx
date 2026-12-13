import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  StockDeepSeekForecastRecord,
  StockForecastHorizon,
  StockFullDiagnosisSnapshot,
} from '../../domain/types';
import { SafeMarkdownProse } from './SafeMarkdownProse';

const HORIZON_OPTIONS: Array<{
  id: StockForecastHorizon;
  label: string;
  hint: string;
}> = [
  { id: 'SHORT_1_5D', label: '1–5 日超短博弈', hint: '筹码承接、量价变盘与双环情绪共振' },
  { id: 'SWING_5_20D', label: '5–20 日波段主升', hint: 'MA20/VWAP成本支撑、板块轮动与事件催化' },
  { id: 'MEDIUM_20_60D', label: '20–60 日中线预期差', hint: 'Reverse DCF 隐含增速预期差与财报重估' },
];

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: '三情景走势与价位推演',
    prompt:
      '请结合技术量价、VWAP 筹码成本、所属板块与 2026 双环大盘天气、Reverse DCF 估值及近期公告，推演未来三情景走势、概率分布、明确触发价位、失效止损位与仓位节奏。',
  },
  {
    label: '筹码承接与变盘点预判',
    prompt:
      '聚焦上方套牢压力与下方 20/60 日均筹成本支撑，判断当前是蓄势洗盘、主升加速还是高位派发？给出次日放量确认或缩量破位的具体量价阈值。',
  },
  {
    label: '业绩预期差与估值重估',
    prompt:
      '拆解现价 Reverse DCF 隐含增速与真实 PIT 财报现金流/盈利增速的预期差：当前是否被市场错杀低估，还是存在价值陷阱或估值透支？',
  },
  {
    label: '反方做空逻辑与排雷',
    prompt:
      '请以严格空头与独立风控视角，列出该股未来最可能导致大跌或 A 股 T+1 隔夜闷杀的 3 个致命风险点、板块补跌传导路径与无条件离场红线。',
  },
];

function fmtSignedPct(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function biasBadgeClass(bias: StockDeepSeekForecastRecord['predictionBias']): string {
  switch (bias) {
    case '看多蓄势':
      return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300';
    case '排雷规避':
      return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
    case '谨慎防守':
      return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
    default:
      return 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300';
  }
}

interface StockPredictiveForecastSubPanelProps {
  symbol: string;
  deepseekConfigured: boolean;
  deepseekModel: string;
  availableModels: string[];
  onNavigateToTerminal?: (symbol: string) => void;
}

export const StockPredictiveForecastSubPanel: React.FC<StockPredictiveForecastSubPanelProps> = ({
  symbol,
  deepseekConfigured,
  deepseekModel,
  availableModels,
  onNavigateToTerminal,
}) => {
  const [diagnosis, setDiagnosis] = useState<StockFullDiagnosisSnapshot | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);

  const [forecasts, setForecasts] = useState<StockDeepSeekForecastRecord[]>([]);
  const [activeForecastId, setActiveForecastId] = useState<string | null>(null);

  const [horizon, setHorizon] = useState<StockForecastHorizon>('SHORT_1_5D');
  const [selectedModel, setSelectedModel] = useState<string>(deepseekModel || 'deepseek-chat');
  const [question, setQuestion] = useState<string>(QUICK_PROMPTS[0].prompt);

  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<ForecastPipelineStep[]>([]);
  const [liveDetail, setLiveDetail] = useState<string>('');
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  const [promoting, setPromoting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    if (deepseekModel) setSelectedModel(deepseekModel);
  }, [deepseekModel]);

  const loadGroundTruthAndHistory = useCallback(async (sym: string, autoSync = false) => {
    setDiagLoading(true);
    setErrorMsg(null);
    try {
      const [diagRes, histRes] = await Promise.all([
        fetch(`/api/terminal/stock-diagnosis?symbol=${encodeURIComponent(sym)}${autoSync ? '&sync=1' : ''}`),
        fetch(`/api/intelligence/stock-forecasts?symbol=${encodeURIComponent(sym)}&limit=10`),
      ]);
      if (diagRes.ok) {
        const dJson = (await diagRes.json()) as { diagnosis?: StockFullDiagnosisSnapshot };
        if (dJson.diagnosis) setDiagnosis(dJson.diagnosis);
      }
      if (histRes.ok) {
        const hJson = (await histRes.json()) as { forecasts?: StockDeepSeekForecastRecord[] };
        const list = hJson.forecasts ?? [];
        setForecasts(list);
        setActiveForecastId(list[0]?.forecastId ?? null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加载个股前瞻底盘失败');
    } finally {
      setDiagLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGroundTruthAndHistory(symbol, false);
  }, [symbol, loadGroundTruthAndHistory]);

  const activeForecast =
    forecasts.find((f) => f.forecastId === activeForecastId) ?? forecasts[0] ?? null;

  const handleRunStreamForecast = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!deepseekConfigured) {
      setErrorMsg('服务端尚未配置 DEEPSEEK_API_KEY，无法调用 DeepSeek 个股前瞻引擎。');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setLiveSteps([]);
    setLiveDetail('正在建立流式推演通道...');
    setLiveElapsedMs(0);

    try {
      const resp = await fetch('/api/intelligence/stock-forecast-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          horizon,
          question,
          requestedModel: selectedModel,
        }),
      });

      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${resp.status}`);
      }

      const reader = resp.body?.getReader();
      if (!reader) throw new Error('浏览器不支持流式读取响应体');

      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr) as Record<string, unknown>;
          if (eventName === 'progress') {
            if (Array.isArray(payload.steps)) {
              setLiveSteps(payload.steps as ForecastPipelineStep[]);
            }
            if (typeof payload.detail === 'string') setLiveDetail(payload.detail);
            if (typeof payload.elapsedMs === 'number') setLiveElapsedMs(payload.elapsedMs);
          } else if (eventName === 'complete') {
            const fc = payload.forecast as StockDeepSeekForecastRecord | undefined;
            if (fc) {
              setForecasts((prev) => [fc, ...prev.filter((x) => x.forecastId !== fc.forecastId)]);
              setActiveForecastId(fc.forecastId);
              setNoticeMsg(`已完成 ${fc.secName} (${fc.symbol}) 的 ${fc.horizonLabel} 360° 前瞻推演并落盘。`);
            }
          } else if (eventName === 'error') {
            throw new Error(
              typeof payload.error === 'string' ? payload.error : 'DeepSeek 个股前瞻推演失败',
            );
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'DeepSeek 个股前瞻推演失败');
    } finally {
      setRunning(false);
    }
  };

  const handlePromoteThesis = async (forecastId: string) => {
    setPromoting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/intelligence/stock-forecasts/${encodeURIComponent(forecastId)}/promote-thesis`,
        { method: 'POST' },
      );
      const json = (await res.json()) as {
        forecast?: StockDeepSeekForecastRecord;
        thesis?: { thesisId: string };
        error?: string;
      };
      if (!res.ok || !json.forecast) throw new Error(json.error || '沉淀投资假设失败');
      setForecasts((prev) =>
        prev.map((f) => (f.forecastId === json.forecast!.forecastId ? json.forecast! : f)),
      );
      setNoticeMsg(
        `已将本次 360° 前瞻沉淀至「量化与估值 → 投资假设生命周期」(${json.thesis?.thesisId ?? ''})，严格只读。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '沉淀投资假设失败');
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Compact 360° Ground-Truth Chassis Fed Into DeepSeek */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-3 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Compass className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>DeepSeek 前置 360° 实盘事实底盘（所见即所喂，杜绝脱离盘面的事后公告复述）</span>
            </div>
            <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {diagnosis ? `${diagnosis.secName} (${diagnosis.symbol})` : symbol}{' '}
              {diagnosis?.currentPrice !== null && diagnosis?.currentPrice !== undefined && (
                <span className="ml-2 font-mono text-sm font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  ¥{diagnosis.currentPrice.toFixed(2)}
                </span>
              )}
              {diagnosis?.compositeScore !== null && diagnosis?.compositeScore !== undefined && (
                <span className="ml-2 font-mono text-xs font-medium text-sky-700 dark:text-sky-400">
                  五维底盘分 {diagnosis.compositeScore}/100 · {diagnosis.overallRegimeLabel}
                </span>
              )}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToTerminal && (
              <button
                type="button"
                onClick={() => onNavigateToTerminal(symbol)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>打开 K 线与全维前瞻舱</span>
              </button>
            )}
            <button
              type="button"
              disabled={diagLoading}
              onClick={() => void loadGroundTruthAndHistory(symbol, true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>补齐最新日K与底盘</span>
            </button>
          </div>
        </div>

        {diagnosis && (
          <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">技术与均筹成本</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {diagnosis.technicals?.trendRegime ?? 'K线样本不足'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                MACD {diagnosis.technicals?.macdSignal ?? '--'} · 较VWAP20{' '}
                {fmtSignedPct(diagnosis.technicals?.priceVsVwap20Pct, 1)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">大盘双环与板块层级</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {diagnosis.sectorStanding.industry} · {diagnosis.sectorStanding.sectorTier}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                {diagnosis.sectorStanding.marketStage}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">估值与隐含预期</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                PE {diagnosis.valuationAnchor.peTtm !== null ? `${diagnosis.valuationAnchor.peTtm.toFixed(1)}x` : '--'} · PB{' '}
                {diagnosis.valuationAnchor.pb !== null ? `${diagnosis.valuationAnchor.pb.toFixed(2)}x` : '--'}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                隐含FCF增速 {fmtSignedPct(diagnosis.valuationAnchor.impliedFcfGrowthPct, 1)}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">确定性 1–5D 走廊</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {diagnosis.predictiveScenarios.length > 0
                  ? `¥${diagnosis.predictiveScenarios[2]?.targetPriceLow.toFixed(2) ?? '--'} ~ ¥${diagnosis.predictiveScenarios[0]?.targetPriceHigh.toFixed(2) ?? '--'}`
                  : '待补齐日K'}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                支撑 {diagnosis.technicals?.supportLevels[0]?.price.toFixed(2) ?? '--'} / 压力{' '}
                {diagnosis.technicals?.resistanceLevels[0]?.price.toFixed(2) ?? '--'}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. DeepSeek 360° Forecast Command Console */}
      <form
        onSubmit={handleRunStreamForecast}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              DeepSeek 个股 360° 多情景前瞻推演工作台
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              同时融合技术量价、VWAP 筹码、2026 大盘双环天气、Reverse DCF 预期差与隔离公告，输出三情景概率矩阵与反方排雷
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="选择 DeepSeek 推演模型"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {(availableModels.length > 0
                ? availableModels
                : ['deepseek-chat', 'deepseek-reasoner']
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={running || !deepseekConfigured}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{running ? 'DeepSeek 推演中...' : '启动 360° 前瞻推演'}</span>
            </button>
          </div>
        </div>

        {/* Horizon Selector */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {HORIZON_OPTIONS.map((h) => {
            const active = horizon === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizon(h.id)}
                className={`rounded-md border p-2.5 text-left transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white dark:border-sky-500 dark:bg-sky-600/20 dark:text-slate-100'
                    : 'border-slate-200 bg-slate-50/50 text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="text-xs font-semibold">{h.label}</div>
                <div
                  className={`mt-0.5 text-[11px] ${
                    active ? 'text-slate-200 dark:text-sky-200/90' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {h.hint}
                </div>
              </button>
            );
          })}
        </div>

        {/* Quick Prompts + Custom Input */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp.label}
              type="button"
              onClick={() => setQuestion(qp.prompt)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {qp.label}
            </button>
          ))}
        </div>

        <textarea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="输入针对该标的的前瞻推演问题（严禁越权自动下单，仅作只读投研推演）..."
          className="mt-2.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />

        {/* Live 4-Stage SSE Pipeline Progress */}
        {(running || liveSteps.length > 0) && (
          <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span className="font-medium text-slate-800 dark:text-slate-200">{liveDetail}</span>
              <span className="font-mono tabular-nums">{(liveElapsedMs / 1000).toFixed(1)}s</span>
            </div>
            {liveSteps.length > 0 && (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {liveSteps.map((st) => (
                  <div
                    key={st.stepId}
                    className="rounded border border-slate-200 bg-white p-2 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <span className="truncate">{st.title}</span>
                      <span
                        className={`font-mono text-[10px] ${
                          st.status === 'DONE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : st.status === 'RUNNING'
                              ? 'text-sky-600 dark:text-sky-400'
                              : st.status === 'BLOCKED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400'
                        }`}
                      >
                        {st.status}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[10px] text-slate-500 dark:text-slate-400">
                      {st.summary}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{noticeMsg}</span>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="text-[11px] underline opacity-75 hover:opacity-100"
          >
            关闭
          </button>
        </div>
      )}

      {/* 3. Active Persisted 360° Forecast Result */}
      {activeForecast ? (
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded border px-2 py-0.5 text-xs font-semibold ${biasBadgeClass(
                    activeForecast.predictionBias,
                  )}`}
                >
                  {activeForecast.predictionBias}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {activeForecast.secName} ({activeForecast.symbol})
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  · {activeForecast.horizonLabel} · 基准日 {activeForecast.tradeDate}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>{activeForecast.createdAt.slice(0, 19).replace('T', ' ')}</span>
                <span>· 模型 {activeForecast.modelUsed ?? 'deepseek'}</span>
                {activeForecast.tokenUsage && (
                  <span>· Tokens {activeForecast.tokenUsage.totalTokens.toLocaleString()}</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {forecasts.length > 1 && (
                <select
                  aria-label="切换历史个股前瞻记录"
                  value={activeForecast.forecastId}
                  onChange={(e) => setActiveForecastId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {forecasts.map((fc) => (
                    <option key={fc.forecastId} value={fc.forecastId}>
                      {fc.createdAt.slice(5, 16).replace('T', ' ')} · {fc.horizonLabel} · {fc.predictionBias}
                    </option>
                  ))}
                </select>
              )}

              {activeForecast.promotedThesisId ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>已沉淀假设 {activeForecast.promotedThesisId}</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={promoting}
                  onClick={() => void handlePromoteThesis(activeForecast.forecastId)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{promoting ? '沉淀中...' : '沉淀至量化机会假设'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Core Verdict */}
          <div className="rounded-md border border-slate-200 bg-slate-50/70 p-3.5 text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
            <span className="font-semibold text-slate-900 dark:text-slate-100">前瞻总判定：</span>
            {activeForecast.overallVerdict}
          </div>

          {/* 3-Scenario Probability & Tactical Matrix */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Target className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>三情景概率分布与价位战术矩阵</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {activeForecast.scenarioMatrix.map((sc, idx) => {
                const borderTone =
                  sc.scenarioType === 'BULL'
                    ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900/50 dark:bg-rose-950/20'
                    : sc.scenarioType === 'BEAR'
                      ? 'border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
                      : 'border-sky-200 bg-sky-50/40 dark:border-sky-900/50 dark:bg-sky-950/20';
                const barTone =
                  sc.scenarioType === 'BULL'
                    ? 'bg-rose-600 dark:bg-rose-500'
                    : sc.scenarioType === 'BEAR'
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-sky-600 dark:bg-sky-500';
                return (
                  <div key={`${sc.scenarioType}-${idx}`} className={`rounded-md border p-3.5 text-xs ${borderTone}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {sc.title}
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {sc.probabilityPct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div className={`h-full rounded-full ${barTone}`} style={{ width: `${sc.probabilityPct}%` }} />
                    </div>
                    <div className="mt-2 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      目标区间：{sc.targetPriceRange}
                    </div>
                    <div className="mt-2 space-y-1 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
                      <div>
                        <span className="font-semibold">触发信号：</span>
                        {sc.triggerCondition}
                      </div>
                      <div>
                        <span className="font-semibold">失效边界：</span>
                        {sc.invalidationCondition}
                      </div>
                      <div>
                        <span className="font-semibold">战术预案：</span>
                        {sc.tacticalPlan}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4 Pillar Synthesis Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">领先一步核心论点</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.leadEdgeThesis}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">资金与 VWAP 筹码拆解</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.capitalAndChipRead}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">板块与 2026 双环天气匹配</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.sectorAndDualFeedbackFit}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-slate-100">估值与 Reverse DCF 预期差</div>
              <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                {activeForecast.valuationAndExpectationGap}
              </p>
            </div>
          </div>

          {/* Devil's Advocate Traps */}
          <div className="rounded-md border border-amber-300/80 bg-amber-50/50 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>独立反方泼冷水与防接盘排雷</span>
            </div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-amber-950/90 dark:text-amber-200/90">
              {activeForecast.contrarianTraps.map((trap, i) => (
                <li key={i}>{trap}</li>
              ))}
            </ul>
          </div>

          {/* Collapsible Full DeepSeek Markdown Report */}
          <details className="group rounded-md border border-slate-200 dark:border-slate-800">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <span>展开完整 DeepSeek 推演研报正文</span>
              <ChevronDown
                className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-slate-100 p-4 dark:border-slate-800">
              <SafeMarkdownProse content={activeForecast.answerMarkdown} />
            </div>
          </details>

          {/* Collapsible Epistemic 6-Layer Audit */}
          {activeForecast.epistemicBreakdown && (
            <details className="group rounded-md border border-slate-200 dark:border-slate-800">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>展开 6 层认识论证据边界（事实 / 计算 / 假设 / 推断 / 未知 / 证伪）</span>
                <ChevronDown
                  className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-4 text-[11px] dark:border-slate-800 md:grid-cols-2 lg:grid-cols-3">
                {[
                  { label: '已验证事实 (Facts)', items: activeForecast.epistemicBreakdown.facts },
                  { label: '确定性计算 (Calculations)', items: activeForecast.epistemicBreakdown.calculations },
                  { label: '推演前提假设 (Assumptions)', items: activeForecast.epistemicBreakdown.assumptions },
                  { label: '前瞻推断 (Inferences)', items: activeForecast.epistemicBreakdown.inferences },
                  { label: '数据缺口与未知 (Unknowns)', items: activeForecast.epistemicBreakdown.unknowns },
                  {
                    label: '明确证伪条件 (Invalidation)',
                    items: activeForecast.epistemicBreakdown.invalidationConditions,
                  },
                ].map((sec) => (
                  <div key={sec.label} className="rounded border border-slate-200/80 p-2.5 dark:border-slate-800">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">{sec.label}</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600 dark:text-slate-400">
                      {sec.items.length > 0 ? (
                        sec.items.map((it, idx) => <li key={idx}>{it}</li>)
                      ) : (
                        <li>—</li>
                      )}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      ) : (
        <section className="rounded-lg border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          尚未针对 <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{symbol}</span> 生成 360° 前瞻推演记录。选择上方周期与推演视角后，点击「启动 360° 前瞻推演」即可实时流式生成并自动落盘。
        </section>
      )}
    </div>
  );
};
