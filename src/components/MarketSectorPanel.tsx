import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  CandlestickChart,
  Compass,
  FileSearch,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  ForecastPipelineStep,
  MarketSectorAiAnalysisRecord,
  MarketSectorStructureSnapshot,
  SectorRegimeCategory,
  SectorRegimeState,
  SectorStructureItem,
} from '../domain/types';
import { AdaptiveStrategyDashboard } from './market-structure/AdaptiveStrategyDashboard';
import { BroadMarketIndexStrip } from './market-structure/BroadMarketIndexStrip';
import { MarketSectorAiWorkbench } from './market-structure/MarketSectorAiWorkbench';
import { SectorConstituentVisual } from './market-structure/SectorConstituentVisual';
import { SectorDetailDrawer } from './market-structure/SectorDetailDrawer';
import { SectorVisualCharts } from './market-structure/SectorVisualCharts';

export type MarketSectorSubTab =
  | 'overview'
  | 'sector-detail'
  | 'market-movers'
  | 'ai-diagnosis';

type SectorSortKey =
  | 'AVG_DESC'
  | 'AVG_ASC'
  | 'TURNOVER_DESC'
  | 'LIMIT_UP_DESC'
  | 'LIMIT_DOWN_DESC'
  | 'DISPERSION_DESC';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyShort(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e8) return `${(val / 1e8).toFixed(0)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

function parseSseChunks(
  buffer: string,
  onEvent: (eventName: string, dataJson: string) => void,
): string {
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';
  for (const chunk of parts) {
    const lines = chunk.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      onEvent(eventName, dataLines.join('\n'));
    }
  }
  return remainder;
}

export interface MarketSectorPanelProps {
  deepseekConfigured: boolean;
  deepseekModel: string;
  requestedSubTab?: MarketSectorSubTab | null;
  requestedSector?: string | null;
  requestNonce?: number;
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
}

export const MarketSectorPanel: React.FC<MarketSectorPanelProps> = ({
  deepseekConfigured,
  deepseekModel,
  requestedSubTab,
  requestedSector,
  requestNonce,
  onNavigateToTerminal,
  onNavigateToIntelligence,
}) => {
  const [subTab, setSubTab] = useState<MarketSectorSubTab>('overview');
  const [snapshot, setSnapshot] = useState<MarketSectorStructureSnapshot | null>(null);
  const [analyses, setAnalyses] = useState<MarketSectorAiAnalysisRecord[]>([]);
  const [activeAnalysis, setActiveAnalysis] = useState<MarketSectorAiAnalysisRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Sector directory filters & selection
  const [selectedIndustry, setSelectedIndustry] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SectorRegimeCategory>('ALL');
  const [regimeFilter, setRegimeFilter] = useState<SectorRegimeState | 'ALL'>('ALL');
  const [sortKey, setSortKey] = useState<SectorSortKey>('AVG_DESC');
  const [moversView, setMoversView] = useState<'BAR' | 'BUBBLE' | 'OVERSOLD'>('BAR');

  // DeepSeek AI state
  const [question, setQuestion] = useState(
    '请结合今日 8 大指数形态、大小盘剪刀差、领涨与领跌板块状态，拆解资金流向，区分真主线主升与权重护盘假强，识别领跌板块是恐慌杀跌还是高位退潮核按钮，并给出明日观察与风控边界。',
  );
  const [focusSectorName, setFocusSectorName] = useState<string | null>(null);
  const [requestedModel, setRequestedModel] = useState('');
  const [aiRunning, setAiRunning] = useState(false);
  const [aiRunningSector, setAiRunningSector] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<ForecastPipelineStep[]>([]);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number | null>(null);
  const [liveDetail, setLiveDetail] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [blockedSignals, setBlockedSignals] = useState<string[]>([]);

  const lastHandledNonceRef = useRef<number>(0);

  const switchSubTab = useCallback((next: MarketSectorSubTab) => {
    setSubTab(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/market-structure/snapshot');
      const payload = (await res.json()) as {
        snapshot?: MarketSectorStructureSnapshot;
        analyses?: MarketSectorAiAnalysisRecord[];
        error?: string;
      };
      if (!res.ok || !payload.snapshot) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      setSnapshot(payload.snapshot);
      const list = payload.analyses ?? [];
      setAnalyses(list);
      setActiveAnalysis((prev) => prev ?? list[0] ?? null);
      setSelectedIndustry((prev) => {
        if (prev && payload.snapshot?.allSectors.some((s) => s.industry === prev)) return prev;
        return (
          payload.snapshot?.leadingSectors[0]?.industry ??
          payload.snapshot?.allSectors[0]?.industry ??
          null
        );
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '加载大盘与全板块结构失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Handle incoming cross-module deep links cleanly once per nonce
  useEffect(() => {
    if (!requestNonce || requestNonce <= 0 || requestNonce === lastHandledNonceRef.current) {
      return;
    }
    lastHandledNonceRef.current = requestNonce;
    if (requestedSector && snapshot) {
      const match =
        snapshot.allSectors.find((s) => s.industry === requestedSector) ??
        snapshot.allSectors.find(
          (s) => s.industry.includes(requestedSector) || requestedSector.includes(s.industry),
        );
      if (match) {
        setSelectedIndustry(match.industry);
        setCategoryFilter('ALL');
        setRegimeFilter('ALL');
        setSearchTerm('');
      }
    } else if (requestedSector) {
      setSelectedIndustry(requestedSector);
    }
    if (requestedSubTab) {
      switchSubTab(requestedSubTab);
    } else if (requestedSector) {
      switchSubTab('sector-detail');
    }
  }, [requestNonce, requestedSector, requestedSubTab, snapshot, switchSubTab]);

  const handleSyncStructure = async () => {
    setSyncing(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/market-structure/sync', { method: 'POST' });
      const payload = (await res.json()) as {
        snapshot?: MarketSectorStructureSnapshot;
        analyses?: MarketSectorAiAnalysisRecord[];
        error?: string;
      };
      if (!res.ok || !payload.snapshot) {
        throw new Error(payload.error || `同步失败 (HTTP ${res.status})`);
      }
      setSnapshot(payload.snapshot);
      if (payload.analyses) {
        setAnalyses(payload.analyses);
      }
      setSelectedIndustry((prev) => {
        if (prev && payload.snapshot?.allSectors.some((s) => s.industry === prev)) return prev;
        return (
          payload.snapshot?.leadingSectors[0]?.industry ??
          payload.snapshot?.allSectors[0]?.industry ??
          null
        );
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '同步大盘与全板块行情失败');
    } finally {
      setSyncing(false);
    }
  };

  const filteredSectors = useMemo(() => {
    if (!snapshot) return [];
    const kw = searchTerm.trim().toLowerCase();
    const list = snapshot.allSectors.filter((sec) => {
      if (categoryFilter !== 'ALL' && sec.regimeCategory !== categoryFilter) return false;
      if (regimeFilter !== 'ALL' && sec.regimeState !== regimeFilter) return false;
      if (kw) {
        const hitName = sec.industry.toLowerCase().includes(kw);
        const hitState = sec.regimeState.toLowerCase().includes(kw);
        const hitStock =
          sec.topGainers.some(
            (g) => g.name.toLowerCase().includes(kw) || g.symbol.toLowerCase().includes(kw),
          ) ||
          sec.topLosers.some(
            (l) => l.name.toLowerCase().includes(kw) || l.symbol.toLowerCase().includes(kw),
          );
        if (!hitName && !hitState && !hitStock) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case 'AVG_ASC':
          return a.avgPctChg - b.avgPctChg;
        case 'TURNOVER_DESC':
          return b.totalTurnoverCny - a.totalTurnoverCny;
        case 'LIMIT_UP_DESC':
          return b.limitUpCount - a.limitUpCount || b.avgPctChg - a.avgPctChg;
        case 'LIMIT_DOWN_DESC':
          return b.limitDownCount - a.limitDownCount || a.avgPctChg - b.avgPctChg;
        case 'DISPERSION_DESC':
          return b.dispersionPct - a.dispersionPct;
        case 'AVG_DESC':
        default:
          return b.avgPctChg - a.avgPctChg;
      }
    });
    return sorted;
  }, [snapshot, searchTerm, categoryFilter, regimeFilter, sortKey]);

  const selectedSector: SectorStructureItem | null = useMemo(() => {
    if (!snapshot || !selectedIndustry) return null;
    return snapshot.allSectors.find((s) => s.industry === selectedIndustry) ?? null;
  }, [snapshot, selectedIndustry]);

  // Latest AI analysis specifically targeting the currently selected sector (or containing it)
  const selectedSectorAnalysis = useMemo(() => {
    if (!selectedSector || analyses.length === 0) return null;
    const direct = analyses.find((a) => a.focusSector === selectedSector.industry);
    if (direct) return direct;
    return (
      analyses.find((a) =>
        a.sectorTacticalCards.some(
          (c) =>
            c.sector === selectedSector.industry ||
            c.sector.includes(selectedSector.industry) ||
            selectedSector.industry.includes(c.sector),
        ),
      ) ?? null
    );
  }, [selectedSector, analyses]);

  const handleRunAiAnalysis = async (
    overrideQuestion?: string,
    overrideFocusSector?: string | null,
  ) => {
    const q = (overrideQuestion ?? question).trim();
    const focus = overrideFocusSector !== undefined ? overrideFocusSector : focusSectorName;
    if (!q) return;

    setAiRunning(true);
    setAiRunningSector(focus ?? null);
    setAiError(null);
    setBlockedSignals([]);
    setLiveElapsedMs(0);
    setLiveDetail('正在建立 DeepSeek 实时推演流...');
    setLiveSteps([
      {
        stepId: 'guard',
        title: '安全护栏与只读核验',
        status: 'RUNNING',
        summary: '检测提示词注入与越权交易指令',
        metrics: [],
        durationMs: null,
        completedAt: null,
      },
    ]);

    try {
      const res = await fetch('/api/market-structure/ai-analyze-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          focusSector: focus,
          requestedModel: requestedModel || null,
        }),
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
          blockedInjectionSignals?: string[];
        };
        if (errPayload.blockedInjectionSignals?.length) {
          setBlockedSignals(errPayload.blockedInjectionSignals);
        }
        throw new Error(errPayload.error || `DeepSeek 请求失败 (HTTP ${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('浏览器未提供 SSE 流式读取器');
      }
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErr: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunks(buffer, (eventName, dataJson) => {
          try {
            const parsed = JSON.parse(dataJson) as Record<string, unknown>;
            if (eventName === 'progress') {
              if (Array.isArray(parsed.steps)) {
                setLiveSteps(parsed.steps as ForecastPipelineStep[]);
              }
              if (typeof parsed.elapsedMs === 'number') {
                setLiveElapsedMs(parsed.elapsedMs);
              }
              if (typeof parsed.detail === 'string') {
                setLiveDetail(parsed.detail);
              }
            } else if (eventName === 'complete' && parsed.analysis) {
              const record = parsed.analysis as MarketSectorAiAnalysisRecord;
              setActiveAnalysis(record);
              setLiveSteps(record.pipelineSteps ?? []);
              setAnalyses((prev) => [
                record,
                ...prev.filter((item) => item.analysisId !== record.analysisId),
              ]);
            } else if (eventName === 'error') {
              streamErr = typeof parsed.error === 'string' ? parsed.error : 'DeepSeek 推演失败';
              if (Array.isArray(parsed.blockedInjectionSignals)) {
                setBlockedSignals(parsed.blockedInjectionSignals as string[]);
              }
            }
          } catch {
            // ignore malformed SSE chunk
          }
        });
      }

      if (streamErr) {
        setAiError(streamErr);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'DeepSeek 研判调用失败');
    } finally {
      setAiRunning(false);
      setAiRunningSector(null);
    }
  };

  // Inline DeepSeek Sector Diagnosis directly from SectorDetailDrawer (stays in drawer so user sees live progress right next to the charts!)
  const handleTriggerInlineSectorAi = (sector: SectorStructureItem) => {
    const prompt = `请深度诊断「${sector.industry}」（当前状态：${sector.regimeState}，当日均涨 ${formatSignedPct(
      sector.avgPctChg,
    )}，上涨率 ${sector.advancingPct.toFixed(1)}%，加权-等权差 ${formatSignedPct(
      sector.weightVsEqualSpreadPct,
    )}）：拆解板块内领涨股与领跌股量价分化成因、资金承接真伪、潜在接盘/接飞刀陷阱及次日观察触发与止损失效边界。`;
    setFocusSectorName(sector.industry);
    setQuestion(prompt);
    void handleRunAiAnalysis(prompt, sector.industry);
  };

  // Reliable jump to Sector Detail sub-tab focused on a specific sector
  const handleJumpToSectorDetail = useCallback(
    (sectorName: string) => {
      if (!snapshot) return;
      const exact = snapshot.allSectors.find((s) => s.industry === sectorName);
      const fuzzy =
        exact ??
        snapshot.allSectors.find(
          (s) => s.industry.includes(sectorName) || sectorName.includes(s.industry),
        );
      if (fuzzy) {
        setSelectedIndustry(fuzzy.industry);
        setCategoryFilter('ALL');
        setRegimeFilter('ALL');
        setSearchTerm('');
        switchSubTab('sector-detail');
      }
    },
    [snapshot, switchSubTab],
  );

  // Reliable jump from 12-state filter strip directly into Sector Detail filtered by that regime state
  const handleJumpToRegimeFilter = useCallback(
    (state: SectorRegimeState | 'ALL') => {
      setRegimeFilter(state);
      setCategoryFilter('ALL');
      setSearchTerm('');
      if (state !== 'ALL' && snapshot) {
        const firstMatch = snapshot.allSectors.find((s) => s.regimeState === state);
        if (firstMatch) setSelectedIndustry(firstMatch.industry);
        switchSubTab('sector-detail');
      }
    },
    [snapshot, switchSubTab],
  );

  const maxMarketMoverPct = useMemo(() => {
    if (!snapshot) return 10;
    const vals = [...snapshot.marketTopGainers, ...snapshot.marketTopLosers].map((s) =>
      Math.abs(s.pctChg),
    );
    return Math.max(5, ...vals);
  }, [snapshot]);

  const subTabs: Array<{
    id: MarketSectorSubTab;
    label: string;
    badge?: string;
    icon: typeof Compass;
  }> = [
    {
      id: 'overview',
      label: '大盘与轮动全景',
      badge: snapshot ? `${snapshot.indices.length}指` : undefined,
      icon: Compass,
    },
    {
      id: 'sector-detail',
      label: '板块深拆与个股图谱',
      badge: selectedSector ? selectedSector.industry : snapshot ? `${snapshot.sectorCount}行业` : undefined,
      icon: Layers,
    },
    {
      id: 'market-movers',
      label: '全市场领涨领跌榜',
      badge: snapshot
        ? `涨${snapshot.marketBreadth.limitUpCount}/跌${snapshot.marketBreadth.limitDownCount}`
        : undefined,
      icon: BarChart3,
    },
    {
      id: 'ai-diagnosis',
      label: 'DeepSeek AI 深度诊断',
      badge: analyses.length > 0 ? `${analyses.length}条` : undefined,
      icon: Sparkles,
    },
  ];

  if (loading && !snapshot) {
    return (
      <div className="flex min-h-[360px] items-center justify-center rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>正在加载大盘指数与全行业结构快照...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Header + Sub-Tab Navigation */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              大盘与全板块领涨 / 领跌状态分析
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>
                交易日：
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {snapshot?.tradeDate ?? '—'}
                </span>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <span
                  className={
                    snapshot?.dataScope === 'FULL_MARKET_TUSHARE'
                      ? 'font-medium text-emerald-700 dark:text-emerald-400'
                      : 'font-medium text-amber-700 dark:text-amber-400'
                  }
                >
                  {snapshot?.dataScope === 'FULL_MARKET_TUSHARE'
                    ? `全市场实盘 (${snapshot.marketBreadth.universeCount}只 / ${snapshot.sectorCount}行业)`
                    : `本地缓存样本 (${snapshot?.marketBreadth.universeCount ?? 0}只)`}
                </span>
              </span>
              {snapshot?.syncedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] tabular-nums">
                    同步于 {snapshot.syncedAt.replace('T', ' ').slice(0, 19)}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncStructure}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            {syncing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>同步 8 指数与全市场...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>同步大盘与全板块</span>
              </>
            )}
          </button>
        </div>

        {/* Sub-Workspace Tabs */}
        <div
          role="tablist"
          aria-label="大盘与板块子工作区"
          className="flex gap-1 overflow-x-auto border-t border-slate-200 px-3 py-2 dark:border-slate-800"
        >
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => switchSubTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`font-mono text-[10px] ${
                      isActive ? 'text-slate-300 dark:text-sky-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
        >
          {loadError}
        </div>
      )}

      {snapshot && (
        <>
          {/* SUB-TAB 1: Broad Market Indices + Dual-Feedback Adaptive Strategy + Rotation Quadrant + 12-State Distribution */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              <BroadMarketIndexStrip
                snapshot={snapshot}
                onSelectIndexSymbol={onNavigateToTerminal}
              />
              <AdaptiveStrategyDashboard
                snapshot={snapshot}
                onSelectSector={handleJumpToSectorDetail}
              />
              <SectorVisualCharts
                snapshot={snapshot}
                selectedIndustry={selectedIndustry}
                activeRegimeFilter={regimeFilter}
                onSelectSector={handleJumpToSectorDetail}
                onSelectRegimeFilter={handleJumpToRegimeFilter}
              />
            </div>
          )}

          {/* SUB-TAB 2: Full 109-Sector Directory + Compact Visual-First Sector Detail Drawer */}
          {subTab === 'sector-detail' && (
            <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Left: Searchable/Sortable Full Sector Directory */}
              <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    行业板块 ({filteredSectors.length}/{snapshot.sectorCount})
                  </h2>
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        ['ALL', '全部'],
                        ['LEADING_RISE', '领涨'],
                        ['NEUTRAL_ROTATION', '震荡'],
                        ['LEADING_FALL', '领跌'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => {
                          setCategoryFilter(val);
                          setRegimeFilter('ALL');
                        }}
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          categoryFilter === val && regimeFilter === 'ALL'
                            ? 'bg-slate-900 text-white dark:bg-sky-600'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {regimeFilter !== 'ALL' && (
                  <div className="mt-2 flex items-center justify-between rounded-md border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-[11px] text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                    <span>状态筛选：{regimeFilter}</span>
                    <button
                      type="button"
                      onClick={() => setRegimeFilter('ALL')}
                      className="underline hover:no-underline"
                    >
                      清除
                    </button>
                  </div>
                )}

                <div className="mt-2.5 flex flex-col gap-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="搜行业名 / 状态 / 成分股..."
                      className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div className="relative">
                    <ArrowDownUp
                      className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <select
                      aria-label="板块排序方式"
                      value={sortKey}
                      onChange={(e) => setSortKey(e.target.value as SectorSortKey)}
                      className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                    >
                      <option value="AVG_DESC">均涨降序 (领涨优先)</option>
                      <option value="AVG_ASC">均跌升序 (领跌优先)</option>
                      <option value="TURNOVER_DESC">成交额降序</option>
                      <option value="LIMIT_UP_DESC">涨停家数降序</option>
                      <option value="LIMIT_DOWN_DESC">跌停家数降序</option>
                      <option value="DISPERSION_DESC">内部极差分化</option>
                    </select>
                  </div>
                </div>

                <div className="mt-2.5 max-h-[620px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                      <tr>
                        <th className="px-2.5 py-2 font-medium">板块 / 状态</th>
                        <th className="px-2 py-2 text-right font-medium">均涨</th>
                        <th className="px-2.5 py-2 text-right font-medium">成交</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredSectors.map((sec) => {
                        const isSel = sec.industry === selectedIndustry;
                        const pctTone =
                          sec.avgPctChg > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : sec.avgPctChg < 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500';
                        const stateTone =
                          sec.regimeCategory === 'LEADING_RISE'
                            ? 'text-rose-700 dark:text-rose-400'
                            : sec.regimeCategory === 'LEADING_FALL'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400';

                        return (
                          <tr
                            key={sec.industry}
                            onClick={() => setSelectedIndustry(sec.industry)}
                            className={`cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-sky-50/80 dark:bg-sky-950/40'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-2.5 py-2">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {sec.industry}
                                <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                                  ({sec.stockCount})
                                </span>
                                {sec.tierLevel && sec.tierLevel !== '非主流' && (
                                  <span
                                    className={`ml-1.5 text-[10px] font-semibold ${
                                      sec.tierLevel === '主流'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : sec.tierLevel === '次主流'
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : sec.tierLevel === '退潮观察'
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : 'text-sky-600 dark:text-sky-400'
                                    }`}
                                  >
                                    {sec.tierLevel}
                                  </span>
                                )}
                              </div>
                              <div className={`mt-0.5 text-[10px] font-medium ${stateTone}`}>
                                {sec.regimeState} · 涨率 {sec.advancingPct.toFixed(0)}%
                              </div>
                            </td>
                            <td className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${pctTone}`}>
                              {formatSignedPct(sec.avgPctChg)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
                              {formatCnyShort(sec.totalTurnoverCny)}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredSectors.length === 0 && (
                        <tr>
                          <td colSpan={3} className="py-10 text-center text-xs text-slate-400">
                            当前筛选条件下暂无匹配板块
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right: Compact Visual-First Sector Detail Drawer */}
              <div className="xl:col-span-8">
                <SectorDetailDrawer
                  sector={selectedSector}
                  sectorAnalysis={selectedSectorAnalysis}
                  aiRunningForThisSector={
                    aiRunning && aiRunningSector === selectedSector?.industry
                  }
                  aiRunningAny={aiRunning}
                  liveSteps={liveSteps}
                  liveElapsedMs={liveElapsedMs}
                  liveDetail={liveDetail}
                  onNavigateToTerminal={onNavigateToTerminal}
                  onNavigateToIntelligence={onNavigateToIntelligence}
                  onTriggerInlineSectorAi={handleTriggerInlineSectorAi}
                  onOpenFullAiTab={(analysis) => {
                    if (analysis) setActiveAnalysis(analysis);
                    switchSubTab('ai-diagnosis');
                  }}
                />
              </div>
            </section>
          )}

          {/* SUB-TAB 3: Whole-Market Top 12 Gainers vs Losers (Bar / Bubble / Oversold Bounce Scorecard) */}
          {subTab === 'market-movers' && (
            <section className="space-y-3">
              {/* View Switcher Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  全市场强势 / 弱势与人气超跌体检（基于今日真实 {snapshot.marketBreadth.universeCount} 只 A 股实盘）
                </div>
                <div
                  role="tablist"
                  aria-label="全市场领涨领跌视图模式"
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  {(
                    [
                      ['BAR', '领涨/领跌柱图榜'],
                      ['BUBBLE', '全市场量价气泡图'],
                      [
                        'OVERSOLD',
                        `人气超跌体检 (${snapshot.oversoldBounceCandidates?.length ?? 0})`,
                      ],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={moversView === id}
                      onClick={() => setMoversView(id)}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        moversView === id
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {moversView === 'BUBBLE' ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <SectorConstituentVisual
                    sector={{
                      industry: '全市场前排领涨与领跌',
                      topGainers: snapshot.marketTopGainers,
                      topLosers: snapshot.marketTopLosers,
                    }}
                    title={`全市场 Top ${snapshot.marketTopGainers.length} 领涨 vs Top ${snapshot.marketTopLosers.length} 领跌量价气泡图`}
                    defaultMode="BUBBLE"
                    onNavigateToTerminal={onNavigateToTerminal}
                    onNavigateToIntelligence={onNavigateToIntelligence}
                  />
                </div>
              ) : moversView === 'OVERSOLD' ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        人气股急跌反抽体检榜（asking 战法 A · 2026 防雷校准版）
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        基于真实 5 日高点回撤 + 板块流动性排名 + 非ST硬约束评分；自动标识 A-B8 巨量跌停压顶规避项，严守 3–5 交易日短打时效窗，绝不建议单票满仓硬扛。
                      </p>
                    </div>
                  </div>

                  {(snapshot.oversoldBounceCandidates?.length ?? 0) === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      今日全市场暂无满足「前期高人气 + 5日急跌到位 + 流动充沛」门槛的超跌反抽候选（点击「同步大盘与全板块」刷新最新实盘）。
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="py-2 pr-3 font-medium">标的 / 行业 / 筹码结构</th>
                            <th className="px-2 py-2 text-right font-medium">现价 / 当日</th>
                            <th className="px-2 py-2 text-right font-medium">距5日高撤</th>
                            <th className="px-2 py-2 text-right font-medium">成交 / 换手</th>
                            <th className="px-2 py-2 text-right font-medium">超跌评分</th>
                            <th className="py-2 pl-2 text-right font-medium">核验跳转</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {(snapshot.oversoldBounceCandidates ?? []).map((cand) => (
                            <tr
                              key={cand.symbol}
                              className={
                                cand.rejectedByHeavyLimitDown
                                  ? 'bg-emerald-50/30 dark:bg-emerald-950/10'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="max-w-[340px] py-2.5 pr-3">
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {cand.name}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-400">
                                    {cand.symbol}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleJumpToSectorDetail(cand.industry)}
                                    className="text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                                  >
                                    {cand.industry}
                                  </button>
                                  {cand.rejectedByHeavyLimitDown && (
                                    <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                      [A-B8 巨量跌停压顶·规避]
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  {cand.chipStructureNote}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  ¥{cand.close.toFixed(2)}
                                </div>
                                <div
                                  className={`text-[10px] ${
                                    cand.pctChg >= 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {formatSignedPct(cand.pctChg)}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                                {cand.drawdownFrom5dHighPct.toFixed(1)}%
                              </td>
                              <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-400">
                                <div>{formatCnyShort(cand.turnoverCny)}</div>
                                <div className="text-[10px] text-slate-400">
                                  {cand.turnoverRatePct !== null
                                    ? `换手 ${cand.turnoverRatePct.toFixed(1)}%`
                                    : '—'}
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums">
                                <div
                                  className={`text-sm font-bold ${
                                    cand.rejectedByHeavyLimitDown
                                      ? 'text-slate-400 line-through'
                                      : cand.bounceScore >= 72
                                        ? 'text-sky-700 dark:text-sky-400'
                                        : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {cand.bounceScore}
                                </div>
                                <div className="text-[9px] text-slate-400">
                                  强{cand.breakdown.priorStrengthScore}/跌{cand.breakdown.drawdownDepthScore}/气
                                  {cand.breakdown.popularityLiquidityScore}
                                </div>
                              </td>
                              <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToTerminal(cand.symbol)}
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    看K线
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToIntelligence(cand.symbol, 'factor-qa')}
                                    className="rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                  >
                                    排雷深研
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Market Top Gainers */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-3 flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-rose-700 dark:text-rose-400">
                        全市场领涨股 Top {snapshot.marketTopGainers.length}（涨幅柱图与状态）
                      </h3>
                      <span className="text-[11px] text-slate-400">点击行业直达板块深拆</span>
                    </div>
                    <div className="space-y-1.5">
                      {snapshot.marketTopGainers.map((st) => {
                        const barW = Math.min(
                          100,
                          Math.max(8, (Math.abs(st.pctChg) / maxMarketMoverPct) * 100),
                        );
                        return (
                          <div
                            key={st.symbol}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {st.name}
                                </span>
                                <span className="font-mono text-[10px] text-slate-400">
                                  {st.symbol}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleJumpToSectorDetail(st.industry)}
                                  className="text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                                >
                                  {st.industry}
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                                  {st.stateTag}
                                </span>
                                <span className="font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                                  {formatSignedPct(st.pctChg)}
                                </span>
                              </div>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-rose-500/85"
                                  style={{ width: `${barW}%` }}
                                />
                              </div>
                              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                {formatCnyShort(st.turnoverCny)}
                              </span>
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`查看 ${st.name} K线`}
                                  onClick={() => onNavigateToTerminal(st.symbol)}
                                  className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <CandlestickChart className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`DeepSeek 深研 ${st.name}`}
                                  onClick={() => onNavigateToIntelligence(st.symbol, 'factor-qa')}
                                  className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <FileSearch className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Market Top Losers */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-3 flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                        全市场领跌股 Top {snapshot.marketTopLosers.length}（跌幅柱图与状态）
                      </h3>
                      <span className="text-[11px] text-slate-400">识别核按钮 / 炸板大面 / 破位下杀</span>
                    </div>
                    <div className="space-y-1.5">
                      {snapshot.marketTopLosers.map((st) => {
                        const barW = Math.min(
                          100,
                          Math.max(8, (Math.abs(st.pctChg) / maxMarketMoverPct) * 100),
                        );
                        return (
                          <div
                            key={st.symbol}
                            className="rounded-lg border border-slate-200/80 bg-slate-50/40 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/40"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {st.name}
                                </span>
                                <span className="font-mono text-[10px] text-slate-400">
                                  {st.symbol}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleJumpToSectorDetail(st.industry)}
                                  className="text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                                >
                                  {st.industry}
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                                  {st.stateTag}
                                </span>
                                <span className="font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                                  {formatSignedPct(st.pctChg)}
                                </span>
                              </div>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-emerald-500/85"
                                  style={{ width: `${barW}%` }}
                                />
                              </div>
                              <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                {formatCnyShort(st.turnoverCny)}
                              </span>
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`查看 ${st.name} K线`}
                                  onClick={() => onNavigateToTerminal(st.symbol)}
                                  className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <CandlestickChart className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`DeepSeek 深研 ${st.name}`}
                                  onClick={() => onNavigateToIntelligence(st.symbol, 'factor-qa')}
                                  className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:border-sky-400 hover:text-sky-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                >
                                  <FileSearch className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* SUB-TAB 4: DeepSeek Market & Sector Regime AI Workbench */}
          {subTab === 'ai-diagnosis' && (
            <MarketSectorAiWorkbench
              selectedSector={selectedSector}
              analyses={analyses}
              activeAnalysis={activeAnalysis}
              onSelectAnalysis={setActiveAnalysis}
              question={question}
              onQuestionChange={setQuestion}
              focusSectorName={focusSectorName}
              onClearFocusSector={() => setFocusSectorName(null)}
              requestedModel={requestedModel}
              onRequestedModelChange={setRequestedModel}
              running={aiRunning}
              liveSteps={liveSteps}
              liveElapsedMs={liveElapsedMs}
              liveDetail={liveDetail}
              error={aiError}
              blockedSignals={blockedSignals}
              deepseekConfigured={deepseekConfigured}
              deepseekDefaultModel={deepseekModel}
              onRunAnalysis={handleRunAiAnalysis}
              onNavigateToTerminal={onNavigateToTerminal}
              onSelectSectorByName={handleJumpToSectorDetail}
            />
          )}

          {snapshot.coverageNote && (
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              数据说明：{snapshot.coverageNote}
            </p>
          )}
        </>
      )}
    </div>
  );
};
