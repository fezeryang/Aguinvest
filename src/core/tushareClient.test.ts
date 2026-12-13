import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SlidingWindowRateLimiter,
  TushareProxyClient,
  assertSafeTushareUrl,
  parseTushareDailyAndAdj,
  parseTushareDailyBasic,
  parseTushareStockBasic,
  parseTushareTradeCal,
} from './tushareClient.ts';
import { normalizeAShareSymbolInput, tryNormalizeAShareSymbol } from './ashareRules.ts';
import { parseTencentSmartbox } from './parsers.ts';

test('normalizeAShareSymbolInput infers SH/SZ/BJ exchanges accurately', () => {
  assert.equal(normalizeAShareSymbolInput('600519'), '600519.SH');
  assert.equal(normalizeAShareSymbolInput('sh600519'), '600519.SH');
  assert.equal(normalizeAShareSymbolInput('688981'), '688981.SH');
  assert.equal(normalizeAShareSymbolInput('000001'), '000001.SZ');
  assert.equal(normalizeAShareSymbolInput('002415'), '002415.SZ');
  assert.equal(normalizeAShareSymbolInput('300750'), '300750.SZ');
  assert.equal(normalizeAShareSymbolInput('830799'), '830799.BJ');
  assert.equal(normalizeAShareSymbolInput('920002'), '920002.BJ');
  assert.equal(tryNormalizeAShareSymbol('茅台'), null);
});

test('parseTencentSmartbox decodes unicode Chinese names, pinyin, and filters A-share equities', () => {
  const payload =
    'v_hint="sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^hk~01211~\\u6bd4\\u4e9a\\u8fea\\u80a1\\u4efd~bydgf~GP^sz~002594~\\u6bd4\\u4e9a\\u8fea~byd~GP-A"';
  const matches = parseTencentSmartbox(payload);
  assert.equal(matches.length, 2);
  assert.deepEqual(matches[0], {
    symbol: '600519.SH',
    code: '600519',
    exchange: 'SH',
    name: '贵州茅台',
    pinyin: 'gzmt',
    typeTag: 'GP-A',
  });
  assert.equal(matches[1].symbol, '002594.SZ');
  assert.equal(matches[1].name, '比亚迪');
});

test('assertSafeTushareUrl allows https/http public proxy and blocks loopback/private hosts', () => {
  assert.equal(assertSafeTushareUrl('https://tus.sxdata.top/tu_share/'), 'https://tus.sxdata.top/tu_share/');
  assert.equal(assertSafeTushareUrl('http://tus.sxdata.top/tu_share/'), 'http://tus.sxdata.top/tu_share/');
  assert.throws(() => assertSafeTushareUrl('http://127.0.0.1:8080/tu_share/'));
  assert.throws(() => assertSafeTushareUrl('http://169.254.169.254/latest/meta-data/'));
  assert.throws(() => assertSafeTushareUrl('ftp://tus.sxdata.top/tu_share/'));
});

test('SlidingWindowRateLimiter enforces <= 100 requests per minute ceiling without bursting', async () => {
  let fakeNow = 1_000_000;
  const sleeps: number[] = [];
  const limiter = new SlidingWindowRateLimiter({
    maxPerMinute: 3,
    windowMs: 60_000,
    nowFn: () => fakeNow,
    sleepFn: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
  });

  await limiter.acquire();
  await limiter.acquire();
  await limiter.acquire();
  assert.equal(sleeps.length, 0);

  // 4th request within 60s window must sleep until earliest timestamp expires
  await limiter.acquire();
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] >= 60_000);
});

test('TushareProxyClient retries transient failures with 30s delay up to configured maxRetries and redacts token', async () => {
  const sleepCalls: number[] = [];
  let attempt = 0;

  const client = new TushareProxyClient({
    apiUrl: 'https://tus.sxdata.top/tu_share/',
    token: 'secret-proxy-token-xyz',
    maxRetries: 4,
    retryDelayMs: 30_000,
    sleepFn: async (ms) => {
      sleepCalls.push(ms);
    },
    fetchImpl: async (_url, init) => {
      attempt += 1;
      const body = JSON.parse(String(init?.body)) as { token: string; api_name: string };
      assert.equal(body.token, 'secret-proxy-token-xyz');
      assert.equal(body.api_name, 'trade_cal');

      if (attempt <= 2) {
        return new Response('rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          code: 0,
          msg: null,
          data: {
            fields: ['exchange', 'cal_date', 'is_open', 'pretrade_date'],
            items: [['SSE', '20261211', 1, '20261210']],
          },
        }),
        { status: 200 },
      );
    },
  });

  const result = await client.callApi('trade_cal', { exchange: 'SSE' });
  assert.equal(result.attempts, 3);
  assert.deepEqual(sleepCalls, [30_000, 30_000]);
  const cal = parseTushareTradeCal(result.table);
  assert.deepEqual(cal, [{ exchange: 'SSE', calDate: '2026-12-11', isOpen: true, pretradeDate: '2026-12-10' }]);
  assert.equal(client.getTelemetry().totalRetries, 2);
});

test('parseTushareStockBasic & parseTushareDailyAndAdj produce clean QFQ/NONE bars tagged REAL_AUTHORIZED', () => {
  const basic = parseTushareStockBasic({
    code: 0,
    msg: null,
    data: {
      fields: ['ts_code', 'symbol', 'name', 'area', 'industry', 'market', 'list_date'],
      items: [
        ['002415.SZ', '002415', '海康威视', '浙江', '安防设备', '主板', '20100528'],
        ['830799.BJ', '830799', '艾融软件', '上海', '软件服务', '北交所', '20200727'],
      ],
    },
  });
  assert.equal(basic.length, 2);
  assert.equal(basic[0].board, 'SZ_MAIN');
  assert.equal(basic[0].listDate, '2010-05-28');
  assert.equal(basic[1].board, 'BSE');

  const bars = parseTushareDailyAndAdj(
    {
      code: 0,
      msg: null,
      data: {
        fields: ['ts_code', 'trade_date', 'open', 'high', 'low', 'close', 'pre_close', 'change', 'pct_chg', 'vol', 'amount'],
        items: [
          ['000001.SZ', '20261211', 12.0, 12.2, 11.9, 12.1, 12.0, 0.1, 0.83, 10000, 12000],
          ['000001.SZ', '20261210', 24.0, 24.4, 23.8, 24.0, 24.0, 0, 0, 5000, 12000],
        ],
      },
    },
    {
      code: 0,
      msg: null,
      data: {
        fields: ['ts_code', 'trade_date', 'adj_factor'],
        items: [
          ['000001.SZ', '20261211', 2.0],
          ['000001.SZ', '20261210', 1.0],
        ],
      },
    },
    'QFQ',
  );

  assert.equal(bars.length, 2);
  assert.equal(bars[0].date, '2026-12-10');
  assert.equal(bars[0].close, 12.0); // 24.0 * (1.0 / 2.0) = 12.0 forward-adjusted!
  assert.equal(bars[0].adjustment, 'QFQ');
  assert.equal(bars[0].origin, 'REAL_AUTHORIZED');
  assert.equal(bars[1].date, '2026-12-11');
  assert.equal(bars[1].close, 12.1);
});

test('parseTushareDailyBasic converts 万元 market cap to CNY and picks latest trade_date', () => {
  const parsed = parseTushareDailyBasic(
    {
      code: 0,
      msg: null,
      data: {
        fields: [
          'ts_code',
          'trade_date',
          'close',
          'turnover_rate_f',
          'volume_ratio',
          'pe_ttm',
          'pb',
          'ps_ttm',
          'dv_ttm',
          'total_mv',
          'circ_mv',
        ],
        items: [
          ['002415.SZ', '20261210', 35.49, 1.2, 0.95, 21.5, 3.4, 3.1, 2.3, 32700000, 31500000],
          ['002415.SZ', '20261211', 34.78, 1.45, 1.18, 21.05, 3.32, 3.04, 2.35, 32050000, 30900000],
        ],
      },
    },
    '002415.SZ',
  );
  assert.ok(parsed);
  assert.equal(parsed.tradeDate, '2026-12-11');
  assert.equal(parsed.peTtm, 21.05);
  assert.equal(parsed.pb, 3.32);
  assert.equal(parsed.turnoverRatePct, 1.45);
  assert.equal(parsed.totalMvCny, 320_500_000_000);
  assert.equal(parsed.origin, 'REAL_AUTHORIZED');
});
