type CloseInfo = {tradeDate:string; dataStatus?:string; dataIssues?:string[]};

export function closeWarning(board?:CloseInfo) {
  if(!board?.dataStatus||board.dataStatus==='EOD')return '';
  const issue=board.dataIssues?.slice(0,2).map(reason=>reason
    .replace(/^index_daily 收盘 (\d+\/\d+)$/, '指数收盘 $1（index_daily）')
    .replace(/^daily_basic 覆盖不足 (\d+\/\d+)$/, '每日指标 $1（daily_basic）')
  ).join('，');
  if(board.dataStatus==='UNAVAILABLE')return issue||'尚无有效收盘数据';
  if(board.dataStatus==='INCOMPLETE')return `${board.tradeDate} 数据未齐${issue?'，'+issue:''}。补齐后自动刷新。`;
  if(issue?.includes('保留'))return issue;
  const pending=issue?.includes('daily 0 条')?'补齐后自动刷新。':'仅供复盘。';
  return `${issue||'本次同步未完成'}。保留 ${board.tradeDate} 收盘快照，${pending}`;
}
