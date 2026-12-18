export const marketReturnBuckets: Array<{ id: string; label: string; tone: 'up' | 'down' | 'flat'; test: (p: number) => boolean }> = [
    { id: 'drop_gt7', label: '≤-7%', tone: 'down', test: (p) => p <= -7 },
    { id: 'drop_5_7', label: '-7~-5%', tone: 'down', test: (p) => p > -7 && p <= -5 },
    { id: 'drop_3_5', label: '-5~-3%', tone: 'down', test: (p) => p > -5 && p <= -3 },
    { id: 'drop_1_3', label: '-3~-1%', tone: 'down', test: (p) => p > -3 && p <= -1 },
    { id: 'drop_0_1', label: '-1~0%', tone: 'down', test: (p) => p > -1 && p < 0 },
    { id: 'flat', label: '平盘', tone: 'flat', test: (p) => p === 0 },
    { id: 'rise_0_1', label: '0~+1%', tone: 'up', test: (p) => p > 0 && p < 1 },
    { id: 'rise_1_3', label: '+1~+3%', tone: 'up', test: (p) => p >= 1 && p < 3 },
    { id: 'rise_3_5', label: '+3~+5%', tone: 'up', test: (p) => p >= 3 && p < 5 },
    { id: 'rise_5_7', label: '+5~+7%', tone: 'up', test: (p) => p >= 5 && p < 7 },
    { id: 'rise_gt7', label: '≥+7%', tone: 'up', test: (p) => p >= 7 },
  ];
