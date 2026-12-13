import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CandlestickChart,
  CircleDot,
  FileSearch,
  Sparkles,
} from 'lucide-react';
import { buildSectorConstituentChartPoints } from '../../core/marketSectorEngine';
import type { SectorConstituentMove, SectorStructureItem } from '../../domain/types';

function formatSignedPct(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)}%`;
}

function formatCnyShort(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e8) return `${(val / 1e8).toFixed(2)}亿`;
  return `${(val / 1e4).toFixed(0)}万`;
}

function roleTagTone(role?: SectorConstituentMove['strategyRoleTag']): string {
  if (role === '龙头溢价锚') return 'text-rose-700 dark:text-rose-400';
  if (role === '低位套利潜伏') return 'text-sky-700 dark:text-sky-400';
  if (role === '一字通道慎追') return 'text-amber-700 dark:text-amber-400';
  if (role === '人气超跌观察') return 'text-indigo-700 dark:text-indigo-400';
  if (role === '巨量压顶规避') return 'text-emerald-800 dark:text-emerald-300';
  return 'text-slate-500 dark:text-slate-400';
}

export interface SectorConstituentVisualProps {
  sector: Pick<SectorStructureItem, 'industry' | 'topGainers' | 'topLosers'>;
  title?: string;
  defaultMode?: 'BUBBLE' | 'BAR';
  onNavigateToTerminal: (symbol: string) => void;
  onNavigateToIntelligence: (symbol: string, subTab?: 'factor-qa' | 'harness') => void;
}

export const SectorConstituentVisual: React.FC<SectorConstituentVisualProps> = ({
  sector,
  title,
  defaultMode = 'BUBBLE',
  onNavigateToTerminal,
  onNavigateToIntelligence,
}) => {
  const [chartMode, setChartMode] = useState<'BUBBLE' | 'BAR'>(defaultMode);
  const [axisPreset, setAxisPreset] = useState<'VOL_1D' | 'TURNOVER_3D'>('VOL_1D');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'GAINER' | 'LOSER'>('ALL');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  const filteredSector = useMemo(() => {
    if (sideFilter === 'GAINER') {
      return { topGainers: sector.topGainers, topLosers: [] as SectorConstituentMove[] };
    }
    if (sideFilter === 'LOSER') {
      return { topGainers: [] as SectorConstituentMove[], topLosers: sector.topLosers };
    }
    return { topGainers: sector.topGainers, topLosers: sector.topLosers };
  }, [sector.topGainers, sector.topLosers, sideFilter]);

  const chartModel = useMemo(
    () =>
      buildSectorConstituentChartPoints(filteredSector, {
        preferredXMode: axisPreset === 'VOL_1D' ? 'VOL_RATIO' : 'TURNOVER_RATE',
        preferredYMode: axisPreset === 'VOL_1D' ? 'PCT_1D' : 'PCT_3D',
      }),
    [filteredSector, axisPreset],
  );

  useEffect(() => {
    const defaultSym = sector.topGainers[0]?.symbol ?? sector.topLosers[0]?.symbol ?? null;
    setSelectedSymbol(defaultSym);
  }, [sector.industry, sector.topGainers, sector.topLosers]);

  const activeStock: SectorConstituentMove | null = useMemo(() => {
    if (chartModel.points.length === 0) return null;
    if (selectedSymbol) {
      const hit = chartModel.points.find((p) => p.stock.symbol === selectedSymbol);
      if (hit) return hit.stock;
    }
    return chartModel.points[0].stock;
  }, [chartModel.points, selectedSymbol]);

  const maxBarAbsPct = useMemo(() => {
    const vals = [...sector.topGainers, ...sector.topLosers].map((s) => Math.abs(s.pctChg));
    return Math.max(2.5, ...vals);
  }, [sector.topGainers, sector.topLosers]);

  // SVG Bubble Geometry
  const svgW = 580;
  const svgH = 290;
  const padL = 48;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const innerPadY = 20;
  const innerPlotH = plotH - innerPadY * 2;

  const mapX = (xVal: number) => {
    const span = Math.max(0.5, chartModel.maxX - chartModel.minX);
    const ratio = (xVal - chartModel.minX) / span;
    return padL + Math.max(0, Math.min(1, ratio)) * plotW;
  };
  const mapY = (yVal: number) => {
    const ratio = (chartModel.maxAbsY - yVal) / (chartModel.maxAbsY * 2);
    return padT + innerPadY + Math.max(0, Math.min(1, ratio)) * innerPlotH;
  };

  const zeroY = mapY(0);
  const midX = mapX(chartModel.xMidline);

  const labeledSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const g of filteredSector.topGainers.slice(0, 3)) set.add(g.symbol);
    for (const l of filteredSector.topLosers.slice(0, 3)) set.add(l.symbol);
    if (activeStock) set.add(activeStock.symbol);
    return set;
  }, [filteredSector.topGainers, filteredSector.topLosers, activeStock]);

  if (sector.topGainers.length === 0 && sector.topLosers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400 dark:border-slate-800">
        当前暂无可绘制的领涨 / 领跌成分股数据
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-950/40">
      {/* Chart Header + Mode & Dimension Controls */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-[200px]">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {title ??
              `板块内领涨 / 领跌股量价可视化图谱（${sector.topGainers.length} 领涨 · ${sector.topLosers.length} 领跌）`}
          </h4>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {chartMode === 'BUBBLE'
              ? `横轴=${chartModel.xAxisLabel}，纵轴=${chartModel.yAxisLabel}，气泡面积=成交额；点击气泡查看策略角色与快捷跳转`
              : '左右并列对比前排领涨股与后排领跌股的涨跌幅、量比、成交额与策略角色状态'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {chartMode === 'BUBBLE' && (
            <>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setAxisPreset('VOL_1D')}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                    axisPreset === 'VOL_1D'
                      ? 'bg-slate-800 text-white dark:bg-slate-700'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  量比×当日
                </button>
                <button
                  type="button"
                  onClick={() => setAxisPreset('TURNOVER_3D')}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                    axisPreset === 'TURNOVER_3D'
                      ? 'bg-slate-800 text-white dark:bg-slate-700'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  换手×3日
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                {(
                  [
                    ['ALL', '全部'],
                    ['GAINER', '领涨'],
                    ['LOSER', '领跌'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setSideFilter(val)}
                    className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                      sideFilter === val
                        ? 'bg-slate-800 text-white dark:bg-slate-700'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div
            role="tablist"
            aria-label="个股图表视图切换"
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-900"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'BUBBLE'}
              onClick={() => setChartMode('BUBBLE')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                chartMode === 'BUBBLE'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <CircleDot className="h-3 w-3" aria-hidden="true" />
              <span>气泡图</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'BAR'}
              onClick={() => setChartMode('BAR')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition-colors ${
                chartMode === 'BAR'
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              <span>双向柱图</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mode 1: Interactive Multi-Axis Bubble Scatter Plot */}
      {chartMode === 'BUBBLE' ? (
        <div className="space-y-2">
          <div className="w-full overflow-hidden rounded-md border border-slate-200/80 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="h-auto w-full select-none"
              role="img"
              aria-label={`${sector.industry} 领涨与领跌股量价气泡图`}
            >
              {/* Quadrant background washes */}
              <rect
                x={midX}
                y={padT}
                width={Math.max(0, padL + plotW - midX)}
                height={Math.max(0, zeroY - padT)}
                className="fill-rose-50/45 dark:fill-rose-950/15"
              />
              <rect
                x={midX}
                y={zeroY}
                width={Math.max(0, padL + plotW - midX)}
                height={Math.max(0, padT + plotH - zeroY)}
                className="fill-emerald-50/45 dark:fill-emerald-950/15"
              />

              {/* Plot Frame */}
              <rect
                x={padL}
                y={padT}
                width={plotW}
                height={plotH}
                fill="none"
                className="stroke-slate-200 dark:stroke-slate-800"
                strokeWidth="1"
              />

              {/* Zero Y axis & Mid X volume/turnover axis */}
              <line
                x1={padL}
                y1={zeroY}
                x2={padL + plotW}
                y2={zeroY}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <line
                x1={midX}
                y1={padT}
                x2={midX}
                y2={padT + plotH}
                className="stroke-slate-300 dark:stroke-slate-700"
                strokeDasharray="3 3"
                strokeWidth="1"
              />

              {/* Y tick labels */}
              {[chartModel.maxAbsY, 0, -chartModel.maxAbsY].map((val, idx) => (
                <text
                  key={idx}
                  x={padL - 5}
                  y={mapY(val) + 3}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[9px] dark:fill-slate-500"
                >
                  {val > 0 ? `+${val.toFixed(0)}%` : `${val.toFixed(0)}%`}
                </text>
              ))}

              {/* Quadrant corner tags with live counts */}
              <text
                x={padL + plotW - 6}
                y={padT + 13}
                textAnchor="end"
                className="fill-rose-600/85 text-[9.5px] font-medium dark:fill-rose-400/85"
              >
                放量领涨 · 真龙/套利 ({chartModel.quadrantCounts.volSurgeUp})
              </text>
              <text
                x={padL + 6}
                y={padT + 13}
                textAnchor="start"
                className="fill-amber-600/85 text-[9.5px] font-medium dark:fill-amber-400/85"
              >
                缩量领涨 · 一字/跟涨 ({chartModel.quadrantCounts.lowVolUp})
              </text>
              <text
                x={padL + plotW - 6}
                y={padT + plotH - 6}
                textAnchor="end"
                className="fill-emerald-600/85 text-[9.5px] font-medium dark:fill-emerald-400/85"
              >
                放量领跌 · 派发/压顶 ({chartModel.quadrantCounts.volSurgeDown})
              </text>
              <text
                x={padL + 6}
                y={padT + plotH - 6}
                textAnchor="start"
                className="fill-slate-500 text-[9.5px] font-medium dark:fill-slate-400"
              >
                缩量领跌 · 阴跌寻底 ({chartModel.quadrantCounts.lowVolDown})
              </text>

              {/* Bubbles */}
              {chartModel.points.map((pt) => {
                const cx = mapX(pt.xValue);
                const cy = mapY(pt.yValue);
                const isSelected = activeStock?.symbol === pt.stock.symbol;
                const isGainer = pt.stock.direction === 'GAINER';
                const role = pt.stock.strategyRoleTag;
                const fill =
                  role === '一字通道慎追'
                    ? '#d97706'
                    : role === '低位套利潜伏'
                      ? '#0284c7'
                      : isGainer
                        ? '#e11d48'
                        : '#059669';
                const showLabel = labeledSymbols.has(pt.stock.symbol);
                const labelY =
                  cy - pt.radius - 4 < padT + 26 ? cy + pt.radius + 12 : cy - pt.radius - 4;

                return (
                  <g
                    key={pt.stock.symbol}
                    onClick={() => setSelectedSymbol(pt.stock.symbol)}
                    className="cursor-pointer"
                  >
                    <title>
                      {`${pt.stock.name} (${pt.stock.symbol})｜${pt.stock.stateTag}${
                        role && role !== '普通成分' ? ` [${role}]` : ''
                      }｜当日 ${formatSignedPct(pt.stock.pctChg)}｜成交 ${formatCnyShort(
                        pt.stock.turnoverCny,
                      )}`}
                    </title>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSelected ? pt.radius + 2 : pt.radius}
                      fill={fill}
                      fillOpacity={isSelected ? 0.92 : 0.52}
                      stroke={isSelected ? '#0f172a' : fill}
                      strokeWidth={isSelected ? 2.2 : 1.1}
                    />
                    {showLabel && (
                      <text
                        x={cx}
                        y={labelY}
                        textAnchor="middle"
                        className={`text-[9.5px] ${
                          isSelected
                            ? 'fill-sky-700 font-semibold dark:fill-sky-300'
                            : 'fill-slate-700 font-medium dark:fill-slate-300'
                        }`}
                      >
                        {pt.stock.name}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Axis Titles */}
              <text
                x={padL + plotW / 2}
                y={svgH - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[9.5px] dark:fill-slate-400"
              >
                {chartModel.xAxisLabel}（虚线 {chartModel.xMidline}
                {chartModel.xAxisMode === 'VOL_RATIO' ? 'x' : '%'}）
              </text>
              <text
                x={12}
                y={padT + plotH / 2}
                textAnchor="middle"
                transform={`rotate(-90 12 ${padT + plotH / 2})`}
                className="fill-slate-500 text-[9.5px] dark:fill-slate-400"
              >
                {chartModel.yAxisLabel}
              </text>
            </svg>
          </div>

          {/* Crisp Legend Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-rose-600" /> 领涨 / 龙头溢价
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-sky-600" /> 低位套利潜伏 (R-C5/C6)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-600" /> 一字通道慎追 (R-X9)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-600" /> 领跌 / 派发 / 超跌观察
            </span>
          </div>
        </div>
      ) : (
        /* Mode 2: Diverging Bidirectional Bar Chart */
        <div className="grid grid-cols-1 gap-3 rounded-md border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
          {/* Gainers Bars */}
          <div>
            <div className="mb-2 flex items-center justify-between border-b border-rose-200/70 pb-1 text-[11px] font-semibold text-rose-700 dark:border-rose-900/50 dark:text-rose-400">
              <span>领涨股强度柱状对比</span>
              <span>涨幅 / 状态 / 角色</span>
            </div>
            <div className="space-y-1.5">
              {sector.topGainers.map((st) => {
                const isSel = activeStock?.symbol === st.symbol;
                const widthPct = Math.min(100, Math.max(8, (Math.abs(st.pctChg) / maxBarAbsPct) * 100));
                return (
                  <button
                    key={st.symbol}
                    type="button"
                    onClick={() => setSelectedSymbol(st.symbol)}
                    className={`block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                      isSel
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                        : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {st.name}
                        <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                          {st.symbol.slice(0, 6)}
                        </span>
                        {st.strategyRoleTag && st.strategyRoleTag !== '普通成分' && (
                          <span className={`ml-1.5 text-[10px] font-medium ${roleTagTone(st.strategyRoleTag)}`}>
                            · {st.strategyRoleTag}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                        {formatSignedPct(st.pctChg)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-rose-500/85"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatCnyShort(st.turnoverCny)}
                        {st.volExpansionRatio !== null ? ` · ${st.volExpansionRatio.toFixed(1)}x` : ''}
                      </span>
                      <span className="shrink-0 text-[10px] text-rose-700 dark:text-rose-400">
                        {st.stateTag}
                      </span>
                    </div>
                  </button>
                );
              })}
              {sector.topGainers.length === 0 && (
                <div className="py-5 text-center text-xs text-slate-400">无显著领涨标的</div>
              )}
            </div>
          </div>

          {/* Losers Bars */}
          <div>
            <div className="mb-2 flex items-center justify-between border-b border-emerald-200/70 pb-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-900/50 dark:text-emerald-400">
              <span>领跌股承压柱状对比</span>
              <span>跌幅 / 状态 / 角色</span>
            </div>
            <div className="space-y-1.5">
              {sector.topLosers.map((st) => {
                const isSel = activeStock?.symbol === st.symbol;
                const widthPct = Math.min(100, Math.max(8, (Math.abs(st.pctChg) / maxBarAbsPct) * 100));
                return (
                  <button
                    key={st.symbol}
                    type="button"
                    onClick={() => setSelectedSymbol(st.symbol)}
                    className={`block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                      isSel
                        ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                        : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {st.name}
                        <span className="ml-1 font-mono text-[10px] font-normal text-slate-400">
                          {st.symbol.slice(0, 6)}
                        </span>
                        {st.strategyRoleTag && st.strategyRoleTag !== '普通成分' && (
                          <span className={`ml-1.5 text-[10px] font-medium ${roleTagTone(st.strategyRoleTag)}`}>
                            · {st.strategyRoleTag}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                        {formatSignedPct(st.pctChg)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-500/85"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatCnyShort(st.turnoverCny)}
                        {st.volExpansionRatio !== null ? ` · ${st.volExpansionRatio.toFixed(1)}x` : ''}
                      </span>
                      <span className="shrink-0 text-[10px] text-emerald-700 dark:text-emerald-400">
                        {st.stateTag}
                      </span>
                    </div>
                  </button>
                );
              })}
              {sector.topLosers.length === 0 && (
                <div className="py-5 text-center text-xs text-slate-400">无显著领跌标的</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Compact Selected Stock Inspector Strip */}
      {activeStock && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeStock.name}
              </span>
              <span className="font-mono text-[11px] text-slate-400">{activeStock.symbol}</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  activeStock.pctChg >= 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {formatSignedPct(activeStock.pctChg)}
              </span>
              <span
                className={`text-[11px] font-medium ${
                  activeStock.direction === 'GAINER'
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {activeStock.stateTag}
              </span>
              {activeStock.strategyRoleTag && activeStock.strategyRoleTag !== '普通成分' && (
                <span className={`text-[11px] font-semibold ${roleTagTone(activeStock.strategyRoleTag)}`}>
                  [{activeStock.strategyRoleTag}]
                </span>
              )}
              <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                成交 {formatCnyShort(activeStock.turnoverCny)}
                {activeStock.volExpansionRatio !== null
                  ? ` · 量比 ${activeStock.volExpansionRatio.toFixed(2)}x`
                  : ''}
                {activeStock.turnoverRatePct !== null
                  ? ` · 换手 ${activeStock.turnoverRatePct.toFixed(1)}%`
                  : ''}
                {activeStock.drawdownFrom5dHighPct !== null && activeStock.drawdownFrom5dHighPct !== undefined
                  ? ` · 距5日高 ${activeStock.drawdownFrom5dHighPct.toFixed(1)}%`
                  : ''}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
              {activeStock.stateReason}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigateToTerminal(activeStock.symbol)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <CandlestickChart className="h-3 w-3" aria-hidden="true" />
              <span>看K线</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateToIntelligence(activeStock.symbol, 'factor-qa')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <FileSearch className="h-3 w-3" aria-hidden="true" />
              <span>因子深研</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateToIntelligence(activeStock.symbol, 'harness')}
              className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50/70 px-2.5 py-1 text-[11px] font-medium text-sky-800 hover:bg-sky-100/70 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>AI研判</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
