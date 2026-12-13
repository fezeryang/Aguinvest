import React, { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, ChevronUp, Minus } from 'lucide-react';
import type {
  BroadIndexRegimeTag,
  BroadIndexSnapshot,
  MarketSectorStructureSnapshot,
} from '../../domain/types';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyBillion(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e12) return `${(val / 1e12).toFixed(2)}万亿`;
  if (val >= 1e8) return `${(val / 1e8).toFixed(0)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

function pctToneClass(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return 'text-slate-500 dark:text-slate-400';
  }
  if (val > 0) return 'text-rose-600 dark:text-rose-400';
  if (val < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-300';
}

function regimeTextClass(tag: BroadIndexRegimeTag): string {
  switch (tag) {
    case '放量主升':
      return 'text-rose-700 dark:text-rose-400';
    case '缩量反弹':
      return 'text-rose-600 dark:text-rose-300';
    case '放量破位杀跌':
      return 'text-emerald-700 dark:text-emerald-400';
    case '缩量阴跌磨底':
      return 'text-emerald-600 dark:text-emerald-300';
    case '高位震荡分歧':
    case '放量滞涨':
      return 'text-amber-700 dark:text-amber-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

const IndexSparkline: React.FC<{ closes: number[]; changePct: number | null }> = ({
  closes,
  changePct,
}) => {
  if (!closes || closes.length < 2) {
    return (
      <div className="flex h-9 w-full items-center justify-center text-[10px] text-slate-400 dark:text-slate-600">
        暂无20日走势
      </div>
    );
  }
  const width = 156;
  const height = 34;
  const padY = 3;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const points = closes.map((val, idx) => {
    const x = (idx / (closes.length - 1)) * width;
    const y = height - padY - ((val - min) / span) * (height - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const first = closes[0];
  const last = closes[closes.length - 1];
  const isUp = changePct !== null ? changePct >= 0 : last >= first;
  const strokeColor = isUp ? '#e11d48' : '#059669';
  const fillPath = `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-full overflow-visible"
      role="img"
      aria-label="近20日指数走势折线"
    >
      <path d={fillPath} fill={strokeColor} fillOpacity="0.08" />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points.join(' ')}
      />
      <circle
        cx={width}
        cy={height - padY - ((last - min) / span) * (height - padY * 2)}
        r="2.2"
        fill={strokeColor}
      />
    </svg>
  );
};

export interface BroadMarketIndexStripProps {
  snapshot: MarketSectorStructureSnapshot;
  onSelectIndexSymbol?: (symbol: string) => void;
}

export const BroadMarketIndexStrip: React.FC<BroadMarketIndexStripProps> = ({
  snapshot,
  onSelectIndexSymbol,
}) => {
  const [indicesExpanded, setIndicesExpanded] = useState(true);
  const { indices, styleDivergence, marketBreadth, returnDistribution } = snapshot;
  const maxBucketCount = Math.max(1, ...returnDistribution.map((b) => b.count));

  return (
    <section className="space-y-4">
      {/* 1. 8 Broad Indices Grid (Collapsible to 1-row ticker bar) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              大盘核心宽基指数与量价状态
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              覆盖主板、双创、大中小盘与北证 8 大指数，结合 20 日趋势、MA5/MA20 站位与量能比判定运行状态
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              全市场成交{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {formatCnyBillion(marketBreadth.totalTurnoverCny)}
              </span>
              {marketBreadth.turnoverDeltaPct !== null && (
                <span className={`ml-1.5 ${pctToneClass(marketBreadth.turnoverDeltaPct)}`}>
                  (较前日 {formatSignedPct(marketBreadth.turnoverDeltaPct, 1)})
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIndicesExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <span>{indicesExpanded ? '收起走势卡' : '展开8指数详情'}</span>
              {indicesExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {!indicesExpanded ? (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {indices.map((idx) => (
              <button
                key={idx.symbol}
                type="button"
                onClick={() => onSelectIndexSymbol?.(idx.symbol)}
                className="rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-left transition-colors hover:border-sky-400 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                  {idx.name}
                </div>
                <div className={`font-mono text-xs font-semibold tabular-nums ${pctToneClass(idx.changePct)}`}>
                  {formatSignedPct(idx.changePct)}
                </div>
                <div className={`truncate text-[10px] ${regimeTextClass(idx.regimeTag)}`}>
                  {idx.regimeTag}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {indices.map((idx: BroadIndexSnapshot) => {
            const isUp = (idx.changePct ?? 0) > 0;
            const isDown = (idx.changePct ?? 0) < 0;
            return (
              <div
                key={idx.symbol}
                className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50/40 p-3 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {onSelectIndexSymbol ? (
                          <button
                            type="button"
                            onClick={() => onSelectIndexSymbol(idx.symbol)}
                            className="truncate text-xs font-semibold text-slate-900 hover:text-sky-600 dark:text-slate-100 dark:hover:text-sky-400"
                          >
                            {idx.name}
                          </button>
                        ) : (
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {idx.name}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {idx.symbol}
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 text-[11px] font-medium ${regimeTextClass(idx.regimeTag)}`}
                      >
                        {idx.regimeTag}
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {idx.lastPrice !== null ? idx.lastPrice.toFixed(2) : '—'}
                      </div>
                      <div
                        className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${pctToneClass(idx.changePct)}`}
                      >
                        {isUp ? (
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        ) : isDown ? (
                          <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Minus className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{formatSignedPct(idx.changePct)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2">
                    <IndexSparkline closes={idx.sparklineCloses} changePct={idx.changePct} />
                  </div>
                </div>

                <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-2 dark:border-slate-800/80">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      5日{' '}
                      <span className={pctToneClass(idx.fiveDayPctChg)}>
                        {formatSignedPct(idx.fiveDayPctChg, 1)}
                      </span>
                    </span>
                    <span>
                      量比{' '}
                      <span className="text-slate-700 dark:text-slate-300">
                        {idx.volExpansionRatio !== null ? `${idx.volExpansionRatio.toFixed(2)}x` : '—'}
                      </span>
                    </span>
                    <span>
                      MA20{' '}
                      <span
                        className={
                          idx.aboveMa20 === true
                            ? 'text-rose-600 dark:text-rose-400'
                            : idx.aboveMa20 === false
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                        }
                      >
                        {idx.aboveMa20 === true ? '上' : idx.aboveMa20 === false ? '下' : '—'}
                      </span>
                    </span>
                  </div>
                  <p className="line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                    {idx.regimeNote}
                  </p>
                </div>
              </div>
            );
          })}
          </div>
        )}
      </div>

      {/* 2. Style Divergence & Whole-Market Return Distribution */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Style Scissor & Breadth Card */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                大小盘剪刀差与全市场赚钱效应
              </h3>
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {styleDivergence.indexVsBreadthStatus}
              </span>
            </div>

            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              {styleDivergence.headlineVerdict}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {styleDivergence.detailNote}
            </p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                沪深300 − 中证1000
              </div>
              <div
                className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${pctToneClass(
                  styleDivergence.largeVsSmallSpreadPct,
                )}`}
              >
                {formatSignedPct(styleDivergence.largeVsSmallSpreadPct)}
              </div>
              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                正值偏大盘权重 · 负值偏中小盘
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                创业板指 − 上证指数
              </div>
              <div
                className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${pctToneClass(
                  styleDivergence.growthVsMainSpreadPct,
                )}`}
              >
                {formatSignedPct(styleDivergence.growthVsMainSpreadPct)}
              </div>
              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                正值偏高弹成长 · 负值偏主板防御
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-200 pt-3 text-center font-mono tabular-nums dark:border-slate-800">
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">上涨家数</div>
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {marketBreadth.advancingCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">下跌家数</div>
              <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {marketBreadth.decliningCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">涨停 / 炸板</div>
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                {marketBreadth.limitUpCount}
                <span className="text-slate-400"> / </span>
                <span className="text-amber-600 dark:text-amber-400">
                  {marketBreadth.brokenLimitUpCount}
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">跌停 / 大跌</div>
              <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {marketBreadth.limitDownCount}
                <span className="text-slate-400"> / </span>
                {marketBreadth.bigDropCount}
              </div>
            </div>
          </div>
        </div>

        {/* 11-Bucket Whole-Market Return Distribution Histogram */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                全市场个股涨跌幅分布直方图
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                真实覆盖{' '}
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {marketBreadth.universeCount}
                </span>{' '}
                只标的 · 中位数{' '}
                <span
                  className={`font-mono font-semibold tabular-nums ${pctToneClass(
                    marketBreadth.medianPctChg,
                  )}`}
                >
                  {formatSignedPct(marketBreadth.medianPctChg)}
                </span>{' '}
                · 上涨占比{' '}
                <span className="font-mono font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                  {marketBreadth.advanceRatioPct !== null
                    ? `${marketBreadth.advanceRatioPct.toFixed(1)}%`
                    : '—'}
                </span>
              </p>
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              涨超5% <span className="text-rose-600 dark:text-rose-400">{marketBreadth.bigRiseCount}</span>
              {' · '}
              跌超5% <span className="text-emerald-600 dark:text-emerald-400">{marketBreadth.bigDropCount}</span>
            </div>
          </div>

          {returnDistribution.length > 0 ? (
            <div className="mt-4 flex h-40 items-end gap-1.5 pt-5">
              {returnDistribution.map((bucket) => {
                const heightPct = Math.max(4, Math.round((bucket.count / maxBucketCount) * 100));
                const barClass =
                  bucket.tone === 'up'
                    ? 'bg-rose-500/85 dark:bg-rose-500/80'
                    : bucket.tone === 'down'
                      ? 'bg-emerald-500/85 dark:bg-emerald-500/80'
                      : 'bg-slate-400/80 dark:bg-slate-600';
                const countClass =
                  bucket.tone === 'up'
                    ? 'text-rose-700 dark:text-rose-400'
                    : bucket.tone === 'down'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400';

                return (
                  <div
                    key={bucket.id}
                    className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                    title={`${bucket.label}: ${bucket.count}只 (${bucket.pctOfUniverse.toFixed(1)}%)`}
                  >
                    <span className={`mb-1 font-mono text-[10px] font-semibold tabular-nums ${countClass}`}>
                      {bucket.count}
                    </span>
                    <div className="flex w-full flex-1 items-end">
                      <div
                        className={`w-full rounded-t transition-all ${barClass}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="mt-1.5 w-full truncate text-center font-mono text-[9px] text-slate-500 dark:text-slate-400">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="mt-4 flex h-36 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
              点击上方「同步大盘与全板块」拉取最新全市场个股涨跌分布
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
