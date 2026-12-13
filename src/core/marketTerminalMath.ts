import type {
  AdjustmentType,
  DailyBar,
  IndustryBreadthItem,
  NormalizedCompareSeries,
  TerminalResearchContext,
} from '../domain/types.ts';

export interface BollingerPoint {
  time: string;
  upper: number;
  middle: number;
  lower: number;
}

/**
 * Deterministic Bollinger Bands (SMA +/- k * population std-dev over period bars).
 */
export function computeBollingerBands(
  bars: readonly DailyBar[],
  period = 20,
  multiplier = 2,
): BollingerPoint[] {
  if (period < 2 || bars.length < period) return [];
  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const out: BollingerPoint[] = [];

  for (let i = period - 1; i < sorted.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += sorted[j].close;
    }
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = sorted[j].close - mean;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / period);
    out.push({
      time: sorted[i].date,
      middle: Number(mean.toFixed(2)),
      upper: Number((mean + multiplier * std).toFixed(2)),
      lower: Number((mean - multiplier * std).toFixed(2)),
    });
  }
  return out;
}

/**
 * Compute aligned normalized % return curves across multiple A-share symbols.
 * Uses the intersection of trading dates across all series that have valid bars,
 * starting at 0.00% on the first overlapping date.
 */
export function computeNormalizedComparison(
  entries: ReadonlyArray<{
    symbol: string;
    name: string;
    adjustment: AdjustmentType;
    bars: readonly DailyBar[];
  }>,
): NormalizedCompareSeries[] {
  const valid = entries
    .map((e) => ({
      ...e,
      sorted: [...e.bars]
        .filter((b) => Number.isFinite(b.close) && b.close > 0)
        .sort((a, b) => a.date.localeCompare(b.date)),
    }))
    .filter((e) => e.sorted.length >= 2);

  if (valid.length === 0) return [];

  // Intersect dates across all valid symbols
  let commonDates = new Set(valid[0].sorted.map((b) => b.date));
  for (let i = 1; i < valid.length; i++) {
    const cur = new Set(valid[i].sorted.map((b) => b.date));
    commonDates = new Set([...commonDates].filter((d) => cur.has(d)));
  }

  const orderedDates = [...commonDates].sort((a, b) => a.localeCompare(b));
  if (orderedDates.length < 2) {
    // Fallback: normalize each symbol independently from its own earliest available bar
    return valid.map((e) => {
      const baseDate = e.sorted[0].date;
      const baseClose = e.sorted[0].close;
      const points = e.sorted.map((b) => ({
        time: b.date,
        close: Number(b.close.toFixed(2)),
        value: Number((((b.close - baseClose) / baseClose) * 100).toFixed(2)),
      }));
      return {
        symbol: e.symbol,
        name: e.name,
        adjustment: e.adjustment,
        baseDate,
        baseClose: Number(baseClose.toFixed(2)),
        latestPctChange: points[points.length - 1]?.value ?? 0,
        source: e.sorted[e.sorted.length - 1]?.source ?? 'LOCAL_CACHE',
        origin: e.sorted[e.sorted.length - 1]?.origin ?? 'UNAVAILABLE',
        points,
      };
    });
  }

  const baseDate = orderedDates[0];
  return valid.map((e) => {
    const byDate = new Map(e.sorted.map((b) => [b.date, b]));
    const baseBar = byDate.get(baseDate)!;
    const baseClose = baseBar.close;
    const points = orderedDates.map((d) => {
      const bar = byDate.get(d)!;
      return {
        time: d,
        close: Number(bar.close.toFixed(2)),
        value: Number((((bar.close - baseClose) / baseClose) * 100).toFixed(2)),
      };
    });
    const lastBar = byDate.get(orderedDates[orderedDates.length - 1])!;
    return {
      symbol: e.symbol,
      name: e.name,
      adjustment: e.adjustment,
      baseDate,
      baseClose: Number(baseClose.toFixed(2)),
      latestPctChange: points[points.length - 1]?.value ?? 0,
      source: lastBar.source,
      origin: lastBar.origin,
      points,
    };
  });
}

/**
 * Aggregate industry distribution and cached quote breadth by synced industry tag.
 * Preserves explicit industry classification source and avoids estimating uncached quotes.
 */
export function summarizeIndustryBreadth(
  rows: ReadonlyArray<{
    industry: string;
    latestPrice: number | null;
    changePct: number | null;
  }>,
  limit = 10,
): IndustryBreadthItem[] {
  const acc = new Map<
    string,
    {
      total: number;
      cached: number;
      advancing: number;
      declining: number;
      changes: number[];
    }
  >();

  for (const row of rows) {
    const rawInd = (row.industry || '').trim();
    if (!rawInd || rawInd === '待分类' || rawInd === '未分类' || rawInd === '市场基准指数') {
      continue;
    }
    const bucket = acc.get(rawInd) ?? {
      total: 0,
      cached: 0,
      advancing: 0,
      declining: 0,
      changes: [],
    };
    bucket.total += 1;
    if (row.latestPrice !== null && row.changePct !== null && Number.isFinite(row.changePct)) {
      bucket.cached += 1;
      bucket.changes.push(row.changePct);
      if (row.changePct > 0.005) bucket.advancing += 1;
      else if (row.changePct < -0.005) bucket.declining += 1;
    }
    acc.set(rawInd, bucket);
  }

  return Array.from(acc.entries())
    .map(([industry, st]) => ({
      industry,
      industrySource: 'Tushare 行业分类',
      totalInstruments: st.total,
      cachedWithQuote: st.cached,
      advancingCount: st.advancing,
      decliningCount: st.declining,
      avgChangePct:
        st.changes.length > 0
          ? Number((st.changes.reduce((a, b) => a + b, 0) / st.changes.length).toFixed(2))
          : null,
    }))
    .sort((a, b) => {
      if (b.cachedWithQuote !== a.cachedWithQuote) return b.cachedWithQuote - a.cachedWithQuote;
      return b.totalInstruments - a.totalInstruments;
    })
    .slice(0, Math.max(1, limit));
}

/**
 * Format active Market Terminal state into a factual AI research focus context (FR-01).
 */
export function buildTerminalResearchPrompt(ctx: TerminalResearchContext): string {
  const tfLabel = ctx.timeframe === 'day' ? '日线' : ctx.timeframe === 'week' ? '周线' : '月线';
  const adjLabel = ctx.adjustment === 'QFQ' ? '前复权' : ctx.adjustment === 'NONE' ? '不复权' : '后复权';
  const parts: string[] = [
    `标的 ${ctx.symbol}${ctx.name ? `（${ctx.name}）` : ''}`,
    `终端周期 ${tfLabel} / ${adjLabel}`,
  ];
  if (ctx.dataTimestamp) {
    parts.push(`行情时点 ${ctx.dataTimestamp}`);
  }
  if (ctx.lastPrice !== null && ctx.lastPrice !== undefined) {
    const chg =
      ctx.changePct !== null && ctx.changePct !== undefined
        ? `（${ctx.changePct >= 0 ? '+' : ''}${ctx.changePct.toFixed(2)}%）`
        : '';
    parts.push(`现价 ¥${ctx.lastPrice.toFixed(2)}${chg}`);
  }
  if (ctx.peTtm !== null && ctx.peTtm !== undefined) {
    parts.push(`PE(TTM) ${ctx.peTtm.toFixed(2)}`);
  }
  if (ctx.pb !== null && ctx.pb !== undefined) {
    parts.push(`PB ${ctx.pb.toFixed(2)}`);
  }
  if (ctx.turnoverRatePct !== null && ctx.turnoverRatePct !== undefined) {
    parts.push(`换手率 ${ctx.turnoverRatePct.toFixed(2)}%`);
  }
  return `基于当前终端上下文（${parts.join('；')}），请调用真实工具核查最新公告、三表财务与估值合理性、持仓关联及潜在流动性/规则风险`;
}
