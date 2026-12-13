import React, { useMemo } from 'react';
import type {
  MarketSectorStructureSnapshot,
  SectorRegimeState,
  SectorStructureItem,
} from '../../domain/types';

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

export interface SectorVisualChartsProps {
  snapshot: MarketSectorStructureSnapshot;
  selectedIndustry: string | null;
  activeRegimeFilter: SectorRegimeState | 'ALL';
  onSelectSector: (industry: string) => void;
  onSelectRegimeFilter: (state: SectorRegimeState | 'ALL') => void;
}

export const SectorVisualCharts: React.FC<SectorVisualChartsProps> = ({
  snapshot,
  selectedIndustry,
  activeRegimeFilter,
  onSelectSector,
  onSelectRegimeFilter,
}) => {
  const topRising = useMemo(() => snapshot.leadingSectors.slice(0, 10), [snapshot.leadingSectors]);
  const topFalling = useMemo(() => snapshot.laggingSectors.slice(0, 10), [snapshot.laggingSectors]);

  const maxAbsBarPct = useMemo(() => {
    const vals = [...topRising, ...topFalling].map((s) => Math.abs(s.avgPctChg));
    return Math.max(1.5, ...vals);
  }, [topRising, topFalling]);

  // Scatter plot points: top 40 most active + extreme sectors so labels stay readable
  const scatterData = useMemo(() => {
    const seen = new Set<string>();
    const chosen: SectorStructureItem[] = [];
    const pools = [
      ...snapshot.leadingSectors.slice(0, 12),
      ...snapshot.laggingSectors.slice(0, 12),
      ...[...snapshot.allSectors]
        .sort((a, b) => b.totalTurnoverCny - a.totalTurnoverCny)
        .slice(0, 18),
    ];
    for (const s of pools) {
      if (seen.has(s.industry)) continue;
      seen.add(s.industry);
      chosen.push(s);
    }
    if (selectedIndustry && !seen.has(selectedIndustry)) {
      const sel = snapshot.allSectors.find((s) => s.industry === selectedIndustry);
      if (sel) chosen.push(sel);
    }

    const xs = chosen.map((s) => s.threeDayAvgPctChg ?? s.avgPctChg);
    const ys = chosen.map((s) => s.avgPctChg);
    const maxAbsX = Math.max(2.5, ...xs.map((v) => Math.abs(v))) * 1.12;
    const maxAbsY = Math.max(1.8, ...ys.map((v) => Math.abs(v))) * 1.15;
    const maxTurn = Math.max(1, ...chosen.map((s) => s.totalTurnoverCny));

    return { chosen, maxAbsX, maxAbsY, maxTurn };
  }, [snapshot.allSectors, snapshot.leadingSectors, snapshot.laggingSectors, selectedIndustry]);

  const labelSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of snapshot.leadingSectors.slice(0, 4)) set.add(s.industry);
    for (const s of snapshot.laggingSectors.slice(0, 4)) set.add(s.industry);
    if (selectedIndustry) set.add(selectedIndustry);
    return set;
  }, [snapshot.leadingSectors, snapshot.laggingSectors, selectedIndustry]);

  const svgW = 540;
  const svgH = 290;
  const padL = 44;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const mapX = (xVal: number) =>
    padL + ((xVal + scatterData.maxAbsX) / (scatterData.maxAbsX * 2)) * plotW;
  const mapY = (yVal: number) =>
    padT + ((scatterData.maxAbsY - yVal) / (scatterData.maxAbsY * 2)) * plotH;

  const zeroX = mapX(0);
  const zeroY = mapY(0);

  return (
    <section className="space-y-4">
      {/* Row 1: Bidirectional Top 10 Leading Rise vs Leading Fall + Sector Rotation Quadrant Scatter */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Bidirectional Top 10 Rise vs Fall */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                领涨 Top 10 vs 领跌 Top 10 板块强弱对比
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                点击任意板块立即下钻查看该板块领涨股 / 领跌股及具体涨跌状态
              </p>
            </div>
            <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              全行业 {snapshot.sectorCount} 个 · 涨{' '}
              <span className="text-rose-600 dark:text-rose-400">{snapshot.risingSectorCount}</span>
              {' / '}跌{' '}
              <span className="text-emerald-600 dark:text-emerald-400">
                {snapshot.fallingSectorCount}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Top 10 Rising */}
            <div>
              <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-rose-700 dark:border-slate-800 dark:text-rose-400">
                <span>领涨板块 Top 10</span>
                <span>均涨 / 状态</span>
              </div>
              <div className="space-y-1.5">
                {topRising.map((sec) => {
                  const isSel = sec.industry === selectedIndustry;
                  const barW = Math.min(100, Math.max(8, (Math.abs(sec.avgPctChg) / maxAbsBarPct) * 100));
                  return (
                    <button
                      key={sec.industry}
                      type="button"
                      onClick={() => onSelectSector(sec.industry)}
                      className={`group block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                        isSel
                          ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {sec.industry}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {formatSignedPct(sec.avgPctChg)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-rose-500/85"
                            style={{ width: `${barW}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                          {sec.regimeState}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {topRising.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">暂无领涨板块数据</div>
                )}
              </div>
            </div>

            {/* Top 10 Falling */}
            <div>
              <div className="mb-2 flex items-center justify-between border-b border-slate-200 pb-1.5 text-[11px] font-semibold text-emerald-700 dark:border-slate-800 dark:text-emerald-400">
                <span>领跌板块 Top 10</span>
                <span>均跌 / 状态</span>
              </div>
              <div className="space-y-1.5">
                {topFalling.map((sec) => {
                  const isSel = sec.industry === selectedIndustry;
                  const barW = Math.min(100, Math.max(8, (Math.abs(sec.avgPctChg) / maxAbsBarPct) * 100));
                  return (
                    <button
                      key={sec.industry}
                      type="button"
                      onClick={() => onSelectSector(sec.industry)}
                      className={`group block w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                        isSel
                          ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/40'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                          {sec.industry}
                        </span>
                        <span className="shrink-0 font-mono font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                          {formatSignedPct(sec.avgPctChg)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-500/85"
                            style={{ width: `${barW}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                          {sec.regimeState}
                        </span>
                      </div>
                    </button>
                  );
                })}
                {topFalling.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-400">暂无领跌板块数据</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Sector Rotation Quadrant Scatter Plot */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 xl:col-span-6">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                板块轮动四象限热力图（3日趋势 × 当日强弱）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                气泡面积代表成交额，红=领涨、绿=领跌、灰=震荡轮动；点击气泡直接切换右侧板块深拆
              </p>
            </div>
          </div>

          {scatterData.chosen.length > 0 ? (
            <div className="w-full overflow-hidden">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label="A股板块3日动量与当日涨跌四象限散点图"
              >
                {/* Quadrant background tints */}
                <rect
                  x={zeroX}
                  y={padT}
                  width={padL + plotW - zeroX}
                  height={zeroY - padT}
                  className="fill-rose-50/40 dark:fill-rose-950/15"
                />
                <rect
                  x={padL}
                  y={zeroY}
                  width={zeroX - padL}
                  height={padT + plotH - zeroY}
                  className="fill-emerald-50/40 dark:fill-emerald-950/15"
                />

                {/* Border frame */}
                <rect
                  x={padL}
                  y={padT}
                  width={plotW}
                  height={plotH}
                  fill="none"
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />

                {/* Zero axes */}
                <line
                  x1={zeroX}
                  y1={padT}
                  x2={zeroX}
                  y2={padT + plotH}
                  className="stroke-slate-300 dark:stroke-slate-700"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <line
                  x1={padL}
                  y1={zeroY}
                  x2={padL + plotW}
                  y2={zeroY}
                  className="stroke-slate-300 dark:stroke-slate-700"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />

                {/* Quadrant labels */}
                <text
                  x={padL + plotW - 6}
                  y={padT + 14}
                  textAnchor="end"
                  className="fill-rose-600/80 text-[10px] font-medium dark:fill-rose-400/80"
                >
                  右上：主升加速区
                </text>
                <text
                  x={padL + 6}
                  y={padT + 14}
                  textAnchor="start"
                  className="fill-amber-600/80 text-[10px] font-medium dark:fill-amber-400/80"
                >
                  左上：超跌反弹启动区
                </text>
                <text
                  x={padL + plotW - 6}
                  y={padT + plotH - 6}
                  textAnchor="end"
                  className="fill-amber-600/80 text-[10px] font-medium dark:fill-amber-400/80"
                >
                  右下：高位分歧退潮区
                </text>
                <text
                  x={padL + 6}
                  y={padT + plotH - 6}
                  textAnchor="start"
                  className="fill-emerald-600/80 text-[10px] font-medium dark:fill-emerald-400/80"
                >
                  左下：持续杀跌寻底区
                </text>

                {/* Bubbles */}
                {scatterData.chosen.map((sec) => {
                  const cx = mapX(sec.threeDayAvgPctChg ?? sec.avgPctChg);
                  const cy = mapY(sec.avgPctChg);
                  const r = 4.5 + Math.sqrt(sec.totalTurnoverCny / scatterData.maxTurn) * 11;
                  const isSel = sec.industry === selectedIndustry;
                  const fill =
                    sec.regimeCategory === 'LEADING_RISE'
                      ? '#e11d48'
                      : sec.regimeCategory === 'LEADING_FALL'
                        ? '#059669'
                        : '#64748b';
                  const showLabel = labelSet.has(sec.industry);

                  return (
                    <g
                      key={sec.industry}
                      onClick={() => onSelectSector(sec.industry)}
                      className="cursor-pointer"
                    >
                      <title>
                        {`${sec.industry}｜${sec.regimeState}｜当日 ${formatSignedPct(
                          sec.avgPctChg,
                        )}｜3日 ${formatSignedPct(sec.threeDayAvgPctChg)}｜成交 ${formatCnyShort(
                          sec.totalTurnoverCny,
                        )}`}
                      </title>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel ? r + 2 : r}
                        fill={fill}
                        fillOpacity={isSel ? 0.92 : 0.45}
                        stroke={isSel ? '#0284c7' : fill}
                        strokeWidth={isSel ? 2.4 : 1}
                      />
                      {showLabel && (
                        <text
                          x={cx}
                          y={cy - r - 4}
                          textAnchor="middle"
                          className={`text-[10px] font-medium ${
                            isSel
                              ? 'fill-sky-700 font-semibold dark:fill-sky-300'
                              : 'fill-slate-700 dark:fill-slate-300'
                          }`}
                        >
                          {sec.industry}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Axis labels */}
                <text
                  x={padL + plotW / 2}
                  y={svgH - 8}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] dark:fill-slate-400"
                >
                  近 3 日板块平均涨跌幅 (%)
                </text>
                <text
                  x={12}
                  y={padT + plotH / 2}
                  textAnchor="middle"
                  transform={`rotate(-90 12 ${padT + plotH / 2})`}
                  className="fill-slate-500 text-[10px] dark:fill-slate-400"
                >
                  当日均涨 (%)
                </text>
              </svg>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
              同步全市场后展示板块轮动四象限
            </div>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-600/80" /> 领涨状态
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-500/70" /> 震荡轮动
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600/80" /> 领跌状态
              </span>
            </div>
            <span>展示前排/后排及高成交核心板块（共 {scatterData.chosen.length} 个）</span>
          </div>
        </div>
      </div>

      {/* Row 2: 12-State Regime Distribution Interactive Filter Strip + Capital Allocation Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              全板块领涨 / 震荡 / 领跌状态与资金占比分布（点击任意状态直达板块深拆筛选）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              区分「主升普涨加速 / 龙头领涨分化 / 权重拉抬护盘」等领涨结构，与「恐慌放量杀跌 / 高位退潮核按钮 / 阴跌缩量失血」等领跌结构
            </p>
          </div>
          {activeRegimeFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onSelectRegimeFilter('ALL')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              清除状态筛选（当前：{activeRegimeFilter}）
            </button>
          )}
        </div>

        {/* Stacked Turnover Distribution Bar across Leading Rise / Neutral / Leading Fall */}
        {(() => {
          let riseTurn = 0;
          let neutralTurn = 0;
          let fallTurn = 0;
          let riseCnt = 0;
          let neutralCnt = 0;
          let fallCnt = 0;
          for (const item of snapshot.regimeStateSummary) {
            if (item.category === 'LEADING_RISE') {
              riseTurn += item.totalTurnoverCny;
              riseCnt += item.sectorCount;
            } else if (item.category === 'LEADING_FALL') {
              fallTurn += item.totalTurnoverCny;
              fallCnt += item.sectorCount;
            } else {
              neutralTurn += item.totalTurnoverCny;
              neutralCnt += item.sectorCount;
            }
          }
          const totalTurn = Math.max(1, riseTurn + neutralTurn + fallTurn);
          const risePct = (riseTurn / totalTurn) * 100;
          const neutralPct = (neutralTurn / totalTurn) * 100;
          const fallPct = (fallTurn / totalTurn) * 100;

          return (
            <div className="mb-3 rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                <span className="text-rose-700 dark:text-rose-400">
                  领涨类 {riseCnt} 行业 · 成交 {formatCnyShort(riseTurn)} ({risePct.toFixed(1)}%)
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  震荡轮动 {neutralCnt} 行业 · 成交 {formatCnyShort(neutralTurn)} ({neutralPct.toFixed(1)}%)
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  领跌类 {fallCnt} 行业 · 成交 {formatCnyShort(fallTurn)} ({fallPct.toFixed(1)}%)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div className="bg-rose-500/85" style={{ width: `${risePct}%` }} />
                <div className="bg-slate-400/75 dark:bg-slate-600" style={{ width: `${neutralPct}%` }} />
                <div className="bg-emerald-500/85" style={{ width: `${fallPct}%` }} />
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {snapshot.regimeStateSummary.map((item) => {
            const isActive = activeRegimeFilter === item.state;
            const toneBorder =
              item.category === 'LEADING_RISE'
                ? isActive
                  ? 'border-rose-500 bg-rose-50/70 dark:border-rose-500 dark:bg-rose-950/35'
                  : 'border-slate-200 hover:border-rose-300 dark:border-slate-800 dark:hover:border-rose-800'
                : item.category === 'LEADING_FALL'
                  ? isActive
                    ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/35'
                    : 'border-slate-200 hover:border-emerald-300 dark:border-slate-800 dark:hover:border-emerald-800'
                  : isActive
                    ? 'border-sky-500 bg-sky-50/70 dark:border-sky-500 dark:bg-sky-950/35'
                    : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700';

            const titleTone =
              item.category === 'LEADING_RISE'
                ? 'text-rose-700 dark:text-rose-400'
                : item.category === 'LEADING_FALL'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300';

            return (
              <button
                key={item.state}
                type="button"
                onClick={() =>
                  onSelectRegimeFilter(activeRegimeFilter === item.state ? 'ALL' : item.state)
                }
                className={`rounded-lg border p-2.5 text-left transition-colors ${toneBorder}`}
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className={`truncate text-xs font-semibold ${titleTone}`}>
                    {item.state}
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                    {item.sectorCount}
                  </span>
                </div>
                <div className="mt-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {item.sampleSectors.length > 0 ? item.sampleSectors.join('、') : '—'}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
                  成交 {formatCnyShort(item.totalTurnoverCny)}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
