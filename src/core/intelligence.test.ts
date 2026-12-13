import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkPagesWithProvenance,
  classifyAnnouncementEvent,
  extractDeterministicIntelligenceEvent,
  verifyCitationsAgainstChunks,
} from './intelligence.ts';

test('chunkPagesWithProvenance preserves exact page and paragraph offsets', () => {
  const pages = [
    '第一段：本公司董事会审议通过2026年半年度利润分配方案。\n\n第二段：拟向全体股东每10股派发现金红利12.50元（含税），合计派发人民币315.25亿元。',
    '第三段：本次利润分配方案尚需提交公司股东大会审议批准。',
  ];
  const chunks = chunkPagesWithProvenance(
    'ann-001',
    '600036.SH',
    '2026-12-05T16:00:00.000Z',
    pages,
    460,
  );
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].pageNumber, 1);
  assert.equal(chunks[0].paragraphIndex, 1);
  assert.equal(chunks[1].pageNumber, 1);
  assert.equal(chunks[1].paragraphIndex, 2);
  assert.equal(chunks[2].pageNumber, 2);
  assert.equal(chunks[2].paragraphIndex, 1);
  assert.equal(chunks[1].chunkId, 'ann-001:p1:para2:c1');
});

test('classifyAnnouncementEvent distinguishes DIVIDEND, BUYBACK, and REGULATORY risks', () => {
  const div = classifyAnnouncementEvent('2026年半年度利润分配方案公告', '每10股派10元');
  assert.equal(div.eventType, 'DIVIDEND');
  assert.equal(div.sentiment, 'POSITIVE');

  const reg = classifyAnnouncementEvent('关于收到上海证券交易所监管工作函的公告', '问询事项');
  assert.equal(reg.eventType, 'REGULATORY');
  assert.equal(reg.sentiment, 'RISK_ALERT');
  assert.equal(reg.impactScore, 5);

  const buyback = classifyAnnouncementEvent('关于以集中竞价交易方式回购股份的进展公告', '回购金额3亿元');
  assert.equal(buyback.eventType, 'BUYBACK');
});

test('extractDeterministicIntelligenceEvent produces PIT-safe event with verified citations', () => {
  const chunks = chunkPagesWithProvenance(
    '1225709900',
    '600036.SH',
    '2026-12-04T16:00:00.000Z',
    [
      '招商银行股份有限公司2026年半年度利润分配方案公告\n\n每股派发现金红利1.013元（含税），共计派发现金红利255.48亿元。',
    ],
  );
  const evt = extractDeterministicIntelligenceEvent({
    announcementId: '1225709900',
    symbol: '600036.SH',
    secName: '招商银行',
    title: '招商银行股份有限公司2026年半年度利润分配方案公告',
    disclosedTime: '2026-12-04T16:00:00.000Z',
    chunks,
  });

  assert.equal(evt.eventType, 'DIVIDEND');
  assert.equal(evt.disclosedTime, '2026-12-04T16:00:00.000Z');
  assert.ok(evt.availableTime);
  assert.equal(evt.confidenceStatus, 'CONFIRMED');
  assert.equal(evt.eventFeatures?.materiality, 'HIGH');
  assert.equal(evt.eventFeatures?.consensusGapStatus, 'UNAVAILABLE');
  assert.ok(evt.keyMetrics.length > 0);
  assert.ok(evt.citations.length > 0);
  assert.ok(evt.citations.every((c) => c.verified));
});

test('extractDeterministicIntelligenceEvent marks UNKNOWN when chunks are empty without fabricating consensus', () => {
  const evt = extractDeterministicIntelligenceEvent({
    announcementId: 'ann-empty',
    symbol: '600519.SH',
    secName: '贵州茅台',
    title: '提示性公告',
    disclosedTime: '2026-12-04T16:00:00.000Z',
    chunks: [],
  });
  assert.equal(evt.confidenceStatus, 'UNKNOWN');
  assert.equal(evt.eventFeatures?.consensusGapStatus, 'UNAVAILABLE');
});

test('verifyCitationsAgainstChunks flags forged or mismatched page citations as unverified', () => {
  const chunks = chunkPagesWithProvenance('ann-x', '600519.SH', '2026-12-01T00:00:00Z', ['真实原文内容段落。']);
  const checked = verifyCitationsAgainstChunks(
    [
      {
        chunkId: chunks[0].chunkId,
        announcementId: 'ann-x',
        pageNumber: 9, // wrong page!
        paragraphIndex: 1,
        quoteExcerpt: '真实原文内容',
        verified: true,
      },
      {
        chunkId: chunks[0].chunkId,
        announcementId: 'ann-x',
        pageNumber: 1,
        paragraphIndex: 1,
        quoteExcerpt: '幻觉捏造的句子',
        verified: true,
      },
    ],
    chunks,
  );
  assert.equal(checked[0].verified, false);
  assert.equal(checked[1].verified, false);
});
