import crypto from 'node:crypto';
import { extractText, getDocumentProxy } from 'unpdf';
import { getAShareSessionState } from '../core/calendar.ts';
import { detectPromptInjection, validateSafeCninfoPdfUrl } from '../core/harnessGuard.ts';
import {
  chunkPagesWithProvenance,
  extractDeterministicIntelligenceEvent,
} from '../core/intelligence.ts';
import { computePortfolioState } from '../core/ledger.ts';
import type {
  AnnouncementDocument,
  DocumentChunk,
  IntelligenceEvent,
} from '../domain/types.ts';
import { syncCninfoAnnouncements } from './marketService.ts';
import type { InvestmentStore } from './storage.ts';

const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB safety cap

export function buildHoldingsMatchMap(store: InvestmentStore): {
  watchlistSet: Set<string>;
  holdingsBySymbol: Map<string, { portfolioIds: string[]; totalSharesHeld: number }>;
} {
  const instruments = store.listInstruments();
  const watchlistSet = new Set(instruments.filter((i) => i.inWatchlist).map((i) => i.symbol));

  const asOfDate = getAShareSessionState().shanghaiDate;
  const latestPrices = store.getLatestPricesMap();
  const holdingsBySymbol = new Map<string, { portfolioIds: string[]; totalSharesHeld: number }>();

  for (const portfolio of store.listPortfolios()) {
    const entries = store.getLedgerEntries(portfolio.id);
    if (entries.length === 0) continue;
    try {
      const computed = computePortfolioState(entries, latestPrices, asOfDate);
      for (const pos of computed.positions) {
        if (pos.totalShares <= 0) continue;
        const curr = holdingsBySymbol.get(pos.symbol) ?? {
          portfolioIds: [],
          totalSharesHeld: 0,
        };
        curr.portfolioIds.push(portfolio.id);
        curr.totalSharesHeld += pos.totalShares;
        holdingsBySymbol.set(pos.symbol, curr);
      }
    } catch {
      // ignore corrupted historical check when scanning feed links
    }
  }

  return { watchlistSet, holdingsBySymbol };
}

export function attachHoldingsMatch(
  events: readonly IntelligenceEvent[],
  store: InvestmentStore,
): IntelligenceEvent[] {
  const { watchlistSet, holdingsBySymbol } = buildHoldingsMatchMap(store);
  return events.map((evt) => {
    const hold = holdingsBySymbol.get(evt.symbol);
    return {
      ...evt,
      holdingsMatch: {
        inWatchlist: watchlistSet.has(evt.symbol),
        portfolioIds: hold?.portfolioIds ?? [],
        totalSharesHeld: hold?.totalSharesHeld ?? 0,
      },
    };
  });
}

/**
 * Fetch an authentic CNINFO announcement PDF with SSRF validation,
 * extract page-numbered text chunks via unpdf, persist provenance & extract
 * structured corporate events.
 */
export async function ingestCninfoAnnouncementPdf(
  store: InvestmentStore,
  announcementId: string,
): Promise<{
  document: AnnouncementDocument;
  chunks: DocumentChunk[];
  event: IntelligenceEvent | null;
  injectionWarnings: string[];
}> {
  const meta = store.getAnnouncementById(announcementId);
  if (!meta) {
    throw new Error(`未在本地公告库中找到公告 ID: ${announcementId}，请先同步对应标的巨潮公告`);
  }

  const safeUrl = validateSafeCninfoPdfUrl(meta.adjunctUrl);
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) InvestmentOS/0.3',
        Referer: 'https://www.cninfo.com.cn/',
      },
    });
    if (!res.ok) {
      throw new Error(`巨潮 PDF 下载失败: HTTP ${res.status}`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_PDF_BYTES) {
      throw new Error(`PDF 体积 (${buf.length} bytes) 超过安全上限 ${MAX_PDF_BYTES}`);
    }
    const header = buf.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new Error(`响应非有效 PDF 文件头 (${header || 'EMPTY'})`);
    }

    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const extracted = await extractText(pdf, { mergePages: false });
    const pagesText = Array.isArray(extracted.text)
      ? extracted.text
      : [String(extracted.text ?? '')];

    const chunks = chunkPagesWithProvenance(
      meta.announcementId,
      meta.symbol,
      meta.disclosedTime,
      pagesText,
    );

    const fullText = chunks.map((c) => c.text).join('\n');
    const injCheck = detectPromptInjection(fullText);

    const doc: AnnouncementDocument = {
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      adjunctUrl: safeUrl.toString(),
      sha256,
      byteLength: buf.length,
      pageCount: extracted.totalPages || pagesText.length,
      chunkCount: chunks.length,
      status: 'INGESTED',
      errorMessage: null,
      ingestedAt: new Date().toISOString(),
    };

    store.saveAnnouncementDocument(doc, chunks);
    store.recordQualityEvent(
      'cninfo-pdf-ingest',
      meta.symbol,
      'OK',
      res.status,
      Date.now() - start,
      `解析 PDF ${doc.pageCount} 页 / ${chunks.length} 个溯源切片`,
    );

    const rawEvent = extractDeterministicIntelligenceEvent({
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      secName: meta.secName,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      chunks,
    });
    store.saveIntelligenceEvent(rawEvent);
    const [enrichedEvent] = attachHoldingsMatch([rawEvent], store);

    return {
      document: doc,
      chunks,
      event: enrichedEvent,
      injectionWarnings: injCheck.matchedSignals,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PDF 下载或解析失败';
    const failedDoc: AnnouncementDocument = {
      announcementId: meta.announcementId,
      symbol: meta.symbol,
      title: meta.title,
      disclosedTime: meta.disclosedTime,
      adjunctUrl: safeUrl.toString(),
      sha256: '',
      byteLength: 0,
      pageCount: 0,
      chunkCount: 0,
      status: 'FAILED',
      errorMessage: message,
      ingestedAt: new Date().toISOString(),
    };
    store.saveAnnouncementDocument(failedDoc, []);
    store.recordQualityEvent(
      'cninfo-pdf-ingest',
      meta.symbol,
      'ERROR',
      null,
      Date.now() - start,
      message,
    );
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ensure fresh CNINFO announcements exist for core symbol before listing or ingesting.
 */
export async function syncAndListAnnouncementsForHub(
  store: InvestmentStore,
  symbol?: string,
  forceRefresh = false,
) {
  if (symbol) {
    const existing = store.listRecentAnnouncements(symbol, 15);
    if (forceRefresh || existing.length === 0) {
      await syncCninfoAnnouncements(store, symbol);
    }
  }
  return store.listRecentAnnouncements(symbol, 30);
}
