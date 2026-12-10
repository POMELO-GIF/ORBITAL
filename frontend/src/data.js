export const RULES = ['peak_elev', 'dur_per_conflict', 'demand_rare'];

export const RULE_META = {
  peak_elev: {
    label: 'peak_elev',
    title: '峰值仰角优先',
    short: '高仰角先排',
    description: '优先选择峰值仰角更高的弧段，再比较测控时长。',
  },
  dur_per_conflict: {
    label: 'dur_per_conflict',
    title: '低冲突时长优先',
    short: '先排少惹麻烦的',
    description: '以时长 ÷（1 + 冲突邻居数）打分，保护可共存的窗口。',
  },
  demand_rare: {
    label: 'demand_rare',
    title: '稀缺需求优先',
    short: '先保护没有退路的任务',
    description: '先保护全天候选弧最少的测控任务，再比较仰角与时长。',
  },
};

export const SAT_COLORS = {
  '56731': '#6ee7ff',
  '56732': '#9d8cff',
  '49316': '#65e6b4',
};

export function satelliteColor(norad) {
  if (SAT_COLORS[norad]) return SAT_COLORS[norad];
  const palette = ['#6ee7ff', '#9d8cff', '#65e6b4', '#ffcf70', '#ff8f70', '#72a7ff'];
  const sum = String(norad).split('').reduce((total, digit) => total + Number(digit), 0);
  return palette[sum % palette.length];
}

export function formatUTC(value, withDate = false) {
  if (!value) return '—';
  const date = new Date(value);
  const options = withDate
    ? { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }
    : { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' };
  return new Intl.DateTimeFormat('zh-CN', options).format(date);
}

export function formatFullUTC(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hour12: false, timeZone: 'Asia/Shanghai',
  }).format(new Date(value)) + ' 北京';
}

export function dateKey(value) {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

export function dayLabel(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

export function buildDays(arcsData) {
  const start = new Date(arcsData.window_start_utc).getTime();
  return Array.from({ length: Math.round(arcsData.window_days) }, (_, index) => {
    const value = new Date(start + index * 86400000);
    return {
      key: dateKey(value),
      value: value.toISOString(),
      label: dayLabel(value),
      start,
      end: start + (index + 1) * 86400000,
    };
  });
}

export function inDay(arc, day) {
  const start = new Date(arc.start_utc).getTime();
  return start >= day.start && start < day.end;
}

export function buildRuleResult(schedule, arcs, rule) {
  const assignedIds = new Set(schedule.rules[rule].assigned_arc_ids);
  const primaryUnassigned = new Map(schedule.unassigned.map((item) => [item.arc_id, item]));
  const assignments = arcs.filter((arc) => assignedIds.has(arc.id));
  const unassigned = arcs.filter((arc) => !assignedIds.has(arc.id)).map((arc) => ({
    ...arc,
    reason: rule === schedule.score_rule
      ? primaryUnassigned.get(arc.id)?.reason || '未进入当前排班分配集。'
      : `该弧段未进入 ${rule} 的分配集合；逐条阻挡链仅在主规则结果中提供。`,
  }));
  return {
    ...schedule.rules[rule],
    assignments,
    unassigned,
    demand_gaps: schedule.rules[rule].demand_gaps || [],
  };
}

export function getFreshness(generatedUTC) {
  const elapsedHours = Math.max(0, (Date.now() - new Date(generatedUTC).getTime()) / 3600000);
  if (elapsedHours < 1) return `${Math.max(1, Math.round(elapsedHours * 60))} 分钟前`;
  if (elapsedHours < 48) return `${Math.round(elapsedHours)} 小时前`;
  return `${Math.round(elapsedHours / 24)} 天前`;
}

export function pct(value, digits = 1) {
  return `${(value * 100).toFixed(digits)}%`;
}
