"""Independent verification against each gzipped Tushare daily archive. No model calls."""
from collections import defaultdict
from math import prod, floor
import sqlite3, requests, gzip, hashlib, json, re
base='http://127.0.0.1:3014/api/market-structure/'
def get(path):
    r=requests.get(base+path,timeout=45)
    r.raise_for_status()
    return r.json()
view=get('snapshot')
s=view['snapshot']
data=get('opportunity?snapshotId='+s['snapshotId'])
assert data['snapshotId']==s['snapshotId']
db=sqlite3.connect('file:data/strategy-lab.sqlite?mode=ro',uri=True)
catalog=sqlite3.connect('file:data/investment_os.db?mode=ro',uri=True)
directory={symbol:(name,industry) for symbol,name,industry in catalog.execute('SELECT symbol,name,industry FROM instruments JOIN current_listings USING(symbol) WHERE list_date<=?',(s['tradeDate'],))}
rows={}
for day in data['dates']:
    record=db.execute('select hash,body from sessions where day=?',(day,)).fetchone()
    assert record,day+' 未进入本机日线档案，需先同步该日历史'
    digest,blob=record
    assert hashlib.sha256(blob).hexdigest()==digest
    packet=json.loads(gzip.decompress(blob))
    assert packet['date']==day
    rows[day]={x['symbol']:x for x in packet['rows']}
    assert len(rows[day])==len(packet['rows'])
def rounded(v):
    return floor(v*100+.5)/100
def same(a,b,tolerance=.00001):
    assert a==b or abs(a-b)<=tolerance,(a,b)
def pct(d):
    return (d['close']/d['preClose']-1)*100
current=rows[s['tradeDate']]
allrows={x['symbol']:x for x in data['rows']}
assert set(allrows)==set(current)
assert set(directory)-set(current)==set(data['suspended']+data['missing'])
sectors=defaultdict(list)
changed=0
for symbol,r in allrows.items():
    assert directory[symbol]==(r['name'],r['industry'])
    sectors[r['industry']].append(r)
    seq=[day.get(symbol) for day in rows.values()]
    for a,b in zip(seq,r['days']):
        if a is None or b is None:
            assert a==b
            continue
        same(pct(a),b['pct'],.000051)
        for key in ('open','high','low','close'):
            same(a[key],b[key])
        same(a['volumeLots'],b['volume'])
        same(a['amountCny'],b['amount'],.01)
    for count,key in ((3,'three'),(5,'five')):
        sample=seq[-count:]
        if None in sample:
            assert r[key] is None
        else:
            target=100*(prod(x['close']/x['preClose'] for x in sample)-1)
            same(target,r[key],.005001)
            if count==5 and abs(100*(sample[-1]['close']/sample[0]['preClose']-1)-target)>.01:
                changed+=1
    prior=[d['volumeLots'] for d in seq[:-1] if d]
    if sum(prior):
        same(current[symbol]['volumeLots']*len(prior)/sum(prior),r['ratio'],.005001)
    else:
        assert r['ratio'] is None
breadth=s['marketBreadth']
def check_bands(symbols,stats):
    valid=[current[k] for k in symbols if current[k]['upper'] and current[k]['lower'] and not allrows[k]['ipo']]
    assert stats['limitUpCount']==sum(x['close']==x['upper'] for x in valid)
    assert stats['limitDownCount']==sum(x['close']==x['lower'] for x in valid)
    assert stats['brokenLimitUpCount']==sum(x['high']==x['upper']!=x['close'] for x in valid)
check_bands(current,breadth)
print('limit prices',breadth['limitUpCount'],breadth['limitDownCount'],breadth['brokenLimitUpCount'])
for symbol,r in allrows.items():
    assert r['days'][-1]['limits']==({'upper':current[symbol]['upper'],'lower':current[symbol]['lower']} if current[symbol]['upper'] else None)
same(sum(x['amountCny'] for x in current.values()),breadth['totalTurnoverCny'],.01)
for side,key in [(1,'marketTopGainers'),(-1,'marketTopLosers')]:
    top=sorted(current,key=lambda k:(-side*round(pct(current[k]),4),-current[k]['amountCny'],k))[:12]
    assert top==[x['symbol'] for x in s[key]]
    print(key,[(v,directory[v][0],round(pct(current[v]),4),current[v]['amountCny']) for v in top[:6]])
for g in s['allSectors']:
    group=sectors[g['industry']]
    assert len(group)==g['stockCount']
    check_bands([x['symbol'] for x in group],g)
    same(sum(x['amount'] for x in group),g['totalTurnoverCny'],.01)
    for name,field in [('avgPctChg','pct'),('threeDayAvgPctChg','three'),('fiveDayAvgPctChg','five')]:
        values=[x[field] for x in group if x[field]!=None]
        if values:
            same(sum(values)/len(values),g[name],.005001)
    assert sum(x['pct']>0 for x in group)==g['advancingCount']
    same(max(x['pct'] for x in group)-min(x['pct'] for x in group),g['dispersionPct'],.005001)
d=s['dualFeedback']
for i,(prefix,ratio) in enumerate([('prevLimitUp','PromotionRatePct'),('prevTop20','PositiveRatePct'),('prevBottom20','StabilizeRatePct')]):
    group=[x for x in data['groups'][i] if x['next']!=None]
    assert len(group)==d[prefix+('Count' if not i else 'SampleCount')]
    if group:
        same(sum(x['next'] for x in group)/len(group),d[prefix+'NextDayAvgPct'],.005001)
        if not i:
            group=[x for x in group if current[x['symbol']]['upper'] is not None]
            assert all(x['repeat']==(current[x['symbol']]['upper']==current[x['symbol']]['close']) for x in group)
        hits=sum([x['repeat'],x['next']>0,x['next']>=-1.5][i] for x in group)
        same(100*hits/len(group),d[prefix+ratio],.005001)
        print(prefix,hits,len(group),d[prefix+'NextDayAvgPct'])
for x in s['oversoldBounceCandidates']:
    seq=[day[x['symbol']] for day in rows.values()]
    same((seq[-1]['close']/max(x['high'] for x in seq)-1)*100,x['drawdownFrom5dHighPct'],.005001)
print(s['snapshotId'],len(allrows),'stocks',len(sectors),'sectors',len(s['allSectors']),'ranked',len(s['oversoldBounceCandidates']),'pullbacks',changed,'reference-price breaks')
for a in view['analyses']:
    r=a.get('research') or {}
    if not r.get('candidates'):continue
    if r.get('snapshotId')!=s['snapshotId'] and (a['tradeDate']!=s['tradeDate'] or r['paths']['dates']!=data['dates']):continue
    assert r['publication']['mode'] in ('model','recomputed')
    for item in r['limits']['rows']:
        symbol=item['symbol']
        assert current[symbol]['upper']==item['upper'] and current[symbol]['close']==item['close']
        n=0
        for day in reversed(rows.values()):
            if symbol not in day:break
            if not day[symbol]['upper']:
                n=None
                break
            if day[symbol]['close']!=day[symbol]['upper']:break
            n+=1
        assert n==item['streak']
    for c in r['candidates']:
        stock=allrows[c['symbol']]
        assert c['name']==stock['name'] and a['focusSector']==stock['industry']
        same(c['day'],stock['pct'],.005001)
        same(c['amount'],stock['amount']/1e8,.000501)
        assert c['three']==stock['three'] and c['five']==stock['five']
        check=next(x for x in r['candidateReviews'] if x['symbol']==c['symbol'])
        assert c['day']==check['day'] and c['amount']==check['amount']
    paths=r['paths']
    assert paths['dates']==data['dates'] and paths['industry']==a['focusSector']
    peers=sorted(sectors[paths['industry']],key=lambda x:(-x['amount'],x['symbol']))
    assert [x['symbol'] for x in peers[:3]]==[x['symbol'] for x in paths['stocks'][:3]]
    for x in paths['stocks']:
        assert peers[x['cashRank']-1]['symbol']==x['symbol']
        for day,ret,amt in zip(paths['dates'],x['pct'],x['amount'],strict=True):
            row=rows[day].get(x['symbol'])
            if row is None:
                assert ret==amt==None
            else:
                same(pct(row),ret,.000051)
                same(row['amountCny']/1e8,amt,.000501)
    for src in r['sources']:
        if not re.fullmatch('S[0-9]+|G|L',src['id']):continue
        for line in src['details'].splitlines():
            parts=line.split(' / ')
            if len(parts)<7 or parts[1] not in current:continue
            name,symbol,industry,day,three,five,amount=parts[:7]
            assert directory[symbol]==(name,industry)
            same(pct(current[symbol]),float(day),.0051)
            same(current[symbol]['amountCny']/1e8,float(amount),.000501)
            for text,key in [(three,'three'),(five,'five')]:
                assert (None if text=='—' else float(text))==allrows[symbol][key]
    print(a['analysisId'],len(r['firstPass']),len(r['findings']),len(r['candidateReviews']))

archive=get('repair-history?snapshotId='+s['snapshotId'])
assert archive['snapshotId']==s['snapshotId']
dates=archive['dates']
assert dates==sorted(set(dates)) and dates[-5:]==data['dates']
codes={x['symbol'] for x in s['oversoldBounceCandidates']}
complete=set(codes)
for day in dates:
    rec=db.execute('select hash,body from sessions where day=?',(day,)).fetchone()
    if rec is None:
        assert not archive['daily'][day]
        complete.clear()
        continue
    digest,blob=rec
    assert hashlib.sha256(blob).hexdigest()==digest
    session=json.loads(gzip.decompress(blob))
    assert session['date']==day
    subset=[x for x in session['rows'] if x['symbol'] in codes]
    assert subset==archive['daily'][day]
    complete.intersection_update(x['symbol'] for x in subset)
print('repair history',len(dates),dates[0],dates[-1],len(complete),'complete stocks')
for route in ['opportunity','repair-history']:
    assert requests.get(base+route+'?snapshotId=invalid',timeout=10).status_code==409

cross=get('cross-themes')['scan']
if cross and cross['snapshot']==s['snapshotId']:
    hot={x['symbol']:x for x in cross['hot']}
    assert len(hot)==len(cross['hot'])
    for symbol,x in hot.items():
        assert (x['name'],x['industry'])==directory[symbol]
        same(x['pct'],pct(current[symbol]),.0051)
        same(x['amount'],current[symbol]['amountCny']/1e8,.005001)
    for topic in cross['topics']:
        codes=topic['members']
        assert len(set(codes))==len(codes)>=3
        assert len(set(directory[k][1] for k in codes))==topic['industries']>=2
        assert [d['date'] for d in topic['days']]==data['dates']
        if topic['origin']=='同花顺热股标签':
            assert all(topic['name'] in hot[k]['terms'] for k in codes)
        for d in topic['days']:
            bars=[rows[d['date']][k] for k in codes if k in rows[d['date']]]
            bars=[x for x in bars if x['amountCny']>0 and x['volumeLots']>0]
            assert len(bars)==d['count'] and sum(pct(x)>0 for x in bars)==d['up']
            same(sum(pct(x) for x in bars)/len(bars),d['avg'],.0051)
            same(sum(x['amountCny'] for x in bars)/1e8,d['amount'],.005001)
            assert max(bars,key=lambda x:round(pct(x),4))['symbol']==d['price']
            assert max(bars,key=lambda x:x['amountCny'])['symbol']==d['cash']
    print(cross['at'],len(hot),'stocks',len(cross['topics']),'topics',set(x['origin'] for x in cross['topics']))
else:
    print('No matching cross-industry scan for this close. Skipped historical scan.')
