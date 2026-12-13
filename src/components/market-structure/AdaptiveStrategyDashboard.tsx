import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Gauge,
  Layers,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import type {
  MarketSectorStructureSnapshot,
  SectorStructureItem,
  SectorTierLevel,
} from '../../domain/types';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function feedbackTone(state: string): string {
  if (state === '赚钱效应扩散' || state === '超跌止跌企稳') {
    return 'text-rose-700 dark:text-rose-400';
  }
  if (state === '温和正溢价' || state === '弱势震荡消化') {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (state === '追涨亏钱效应' || state === '抄底亏钱·警惕补跌' || state === '无抵抗崩溃') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  return 'text-slate-500 dark:text-slate-400';
}

function stageTone(stage: string): string {
  if (stage === '主升共振进攻期') return 'text-rose-700 dark:text-rose-400';
  if (stage === '弱势末段·收敛转强') return 'text-sky-700 dark:text-sky-400';
  if (stage === '弱势初段·防补跌' || stage === '弱势中段·恐慌崩溃') {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  return 'text-amber-700 dark:text-amber-400';
}

export interface AdaptiveStrategyDashboardProps {
  snapshot: MarketSectorStructureSnapshot;
  onSelectSector: (industry: string) => void;
}

export const AdaptiveStrategyDashboard: React.FC<AdaptiveStrategyDashboardProps> = ({
  snapshot,
  onSelectSector,
}) => {
  const [showAdaptations, setShowAdaptations] = useState(false);

  const df = snapshot.dualFeedback;
  const strategy = snapshot.adaptiveStrategy;

  const tierGroups = useMemo(() => {
    const groups: Record<SectorTierLevel, SectorStructureItem[]> = {
      主流: [],
      次主流: [],
      支流: [],
      非主流: [],
      退潮观察: [],
    };
    for (const sec of snapshot.allSectors) {
      const t = sec.tierLevel ?? '非主流';
      groups[t].push(sec);
    }
    return groups;
  }, [snapshot.allSectors]);

  if (!df || !strategy) {
    return null;
  }

  const edgePct = strategy.objectiveEdgePct ?? 0;
  const [posMin, posMax] = strategy.suggestedPositionBandPct;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      {/* Header Row: Adaptive Stage + Mode + Objective Edge + Risk-Capped Position Band */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="min-w-[260px] flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Gauge className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>双环情绪博弈与 2026 动态策略中枢</span>
            </div>
            <span className={`text-xs font-bold ${stageTone(strategy.stage)}`}>
              {strategy.stage}
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
              当前路由：{strategy.recommendedMode}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {strategy.stageSummary}
          </p>
        </div>

        {/* Compact Risk-Capped Position & Edge Telemetry */}
        <div className="grid shrink-0 grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-right dark:border-slate-800 dark:bg-slate-950/50">
          <div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">客观赢面指数</div>
            <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {strategy.objectiveEdgePct !== null ? `${edgePct}/100` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">参考总仓带</div>
            <div className="font-mono text-sm font-bold text-sky-700 tabular-nums dark:text-sky-400">
              {posMin}–{posMax}%
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">单票风控上限</div>
            <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
              ≤{strategy.singleStockCapPct}%
            </div>
          </div>
        </div>
      </div>

      {/* Strong-Stock Catch-Down Risk Alert (R-O4) */}
      {df.strongStockCatchDownRisk && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <div>
            <span className="font-semibold">R-O4 强势股补跌传导预警：</span>
            昨日领跌品种未能止跌企稳（抄底环「{df.dipBuyingLoopState}」），历史统计显示弱势品种继续新低时，高位强势股补跌概率显著上升，需优先执行「看天气先减仓」。
          </div>
        </div>
      )}

      {/* Dual-Feedback Loop Comparison Grid (Chasing Loop vs Dip-Buying Loop + Modern Converged Stats) */}
      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* 1. Chasing Loop (追涨环 O-1) */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              追涨环 · 赚钱效应 (O-1)
            </span>
            <span className={`text-[11px] font-semibold ${feedbackTone(df.chasingLoopState)}`}>
              {df.chasingLoopState}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨涨停今均 ({df.prevLimitUpCount}只)
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevLimitUpNextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevLimitUpNextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                晋级率 {df.prevLimitUpPromotionRatePct !== null ? `${df.prevLimitUpPromotionRatePct.toFixed(1)}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨涨幅Top20今均
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevTop20NextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevTop20NextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                正溢价胜率 {df.prevTop20PositiveRatePct !== null ? `${df.prevTop20PositiveRatePct.toFixed(0)}%` : '—'}
              </div>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (df.prevTop20PositiveRatePct ?? 0) >= 50 ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(6, Math.min(100, df.prevTop20PositiveRatePct ?? 0))}%` }}
            />
          </div>
        </div>

        {/* 2. Dip-Buying Loop (抄底环 O-2) */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              抄底环 · 恐慌出清度 (O-2)
            </span>
            <span className={`text-[11px] font-semibold ${feedbackTone(df.dipBuyingLoopState)}`}>
              {df.dipBuyingLoopState}
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨领跌Top20今均
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevBottom20NextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevBottom20NextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                止跌率(≥-1.5%){' '}
                {df.prevBottom20StabilizeRatePct !== null
                  ? `${df.prevBottom20StabilizeRatePct.toFixed(0)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                昨领跌5板块今日
              </div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.prevLaggingSectorsNextDayAvgPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.prevLaggingSectorsNextDayAvgPct)}
              </div>
              <div className="text-[10px] text-slate-400">
                超跌共振 {df.oversoldFourConditionsMetCount}/4 项
              </div>
            </div>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full ${
                (df.prevBottom20StabilizeRatePct ?? 0) >= 60
                  ? 'bg-sky-500'
                  : (df.prevBottom20StabilizeRatePct ?? 0) >= 45
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
              }`}
              style={{
                width: `${Math.max(6, Math.min(100, df.prevBottom20StabilizeRatePct ?? 0))}%`,
              }}
            />
          </div>
        </div>

        {/* 3. Modern 2026 Calibrated Convergence & Volume Telemetry */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/35 p-3 dark:border-slate-800 dark:bg-slate-950/35">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              现代多板宽收敛与量能比
            </span>
            <span className="font-mono text-[10px] text-slate-400">2026 实情校准</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">P05 尾端跌幅</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.tailDropP05Pct ?? -5) >= -3.6
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.tailDropP05Pct)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">相对5日量比</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                {df.marketVolumeRatioVs5d !== null ? `${df.marketVolumeRatioVs5d.toFixed(2)}x` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">上证5日偏离</div>
              <div
                className={`mt-0.5 font-semibold ${
                  (df.indexMa5BiasPct ?? 0) >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(df.indexMa5BiasPct)}
              </div>
            </div>
          </div>
          <p className="mt-2 truncate text-[11px] text-slate-500 dark:text-slate-400" title={strategy.modeExclusionRule}>
            {strategy.modeExclusionRule}
          </p>
        </div>
      </div>

      {/* 4-Tier Dynamic Hotspot Hierarchy (主流 / 次主流 / 支流 / 退潮观察) */}
      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/30 p-3 dark:border-slate-800 dark:bg-slate-950/30">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <Layers className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>热点四层动态分级矩阵（点击板块直达深拆与气泡图）</span>
          </div>
          <span className="text-[10px] text-slate-400">
            按 5日持续性 × 成交占比 × 涨停集群 × 宽度实时归类
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
          {(
            [
              {
                key: '主流' as const,
                title: '主流方向',
                hint: '大资金反复波段',
                tone: 'text-rose-700 dark:text-rose-400',
              },
              {
                key: '次主流' as const,
                title: '次主流',
                hint: '连板龙头带队',
                tone: 'text-amber-700 dark:text-amber-400',
              },
              {
                key: '支流' as const,
                title: '轮动支流',
                hint: '主线外溢/防一日游',
                tone: 'text-sky-700 dark:text-sky-400',
              },
              {
                key: '退潮观察' as const,
                title: '退潮领跌',
                hint: '防守/超跌排雷',
                tone: 'text-emerald-700 dark:text-emerald-400',
              },
            ] as const
          ).map((col) => {
            const list = tierGroups[col.key];
            return (
              <div
                key={col.key}
                className="rounded-md border border-slate-200/80 bg-white px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-baseline justify-between gap-1 border-b border-slate-100 pb-1 dark:border-slate-800">
                  <span className={`text-[11px] font-semibold ${col.tone}`}>
                    {col.title} ({list.length})
                  </span>
                  <span className="text-[10px] text-slate-400">{col.hint}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {list.slice(0, 6).map((sec) => (
                    <button
                      key={sec.industry}
                      type="button"
                      onClick={() => onSelectSector(sec.industry)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50/70 px-1.5 py-0.5 text-[11px] text-slate-700 transition-colors hover:border-sky-400 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-sky-500"
                    >
                      <span className="font-medium">{sec.industry}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          sec.avgPctChg >= 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatSignedPct(sec.avgPctChg, 1)}
                      </span>
                    </button>
                  ))}
                  {list.length === 0 && (
                    <span className="text-[11px] text-slate-400">今日暂无达标板块</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible Anti-Dogmatic 2026 Strategy Calibration Table */}
      <div className="mt-3 rounded-lg border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowAdaptations((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/40"
        >
          <span className="inline-flex items-center gap-1.5">
            <Scale className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>反教条校准：经典游资策略（养家 / asking）→ 2026 实情动态修正与退出纪律</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-500">
            <span>{showAdaptations ? '收起' : `展开 ${strategy.modernAdaptations.length} 项修正`}</span>
            {showAdaptations ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {showAdaptations && (
          <div className="space-y-2.5 border-t border-slate-200 p-3 dark:border-slate-800">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">校准维度</th>
                    <th className="px-3 py-1.5 font-medium">2009–2013 传统原口径</th>
                    <th className="px-3 py-1.5 font-medium">2026 当下 A 股实情修正</th>
                    <th className="py-1.5 pl-3 font-medium">今日实盘读数</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {strategy.modernAdaptations.map((item) => (
                    <tr key={item.topic} className="align-top">
                      <td className="whitespace-nowrap py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                        {item.topic}
                      </td>
                      <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                        {item.classicPrinciple}
                      </td>
                      <td className="px-3 py-2 text-slate-800 dark:text-slate-200">
                        {item.modernAdjustment}
                      </td>
                      <td className="py-2 pl-3 font-mono text-[11px] text-sky-700 tabular-nums dark:text-sky-400">
                        {item.currentReading}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>{strategy.exitDisciplineReminder}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
