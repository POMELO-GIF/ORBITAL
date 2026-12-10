import { useMemo, useState } from 'react';
import { buildDays, buildRuleResult, formatFullUTC, formatUTC, getFreshness, inDay, pct, RULES, RULE_META, satelliteColor } from '../data.js';
import { CountUp, EmptyState, Metric, SectionHeading, Segmented, SelectControl } from './UI.jsx';
import Icon from './Icon.jsx';

function distributeLanes(items) {
  const laneEnds = [];
  return [...items].sort((a, b) => new Date(a.start_utc) - new Date(b.start_utc)).map((item) => {
    const start = new Date(item.start_utc).getTime();
    const end = new Date(item.end_utc).getTime();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = end;
    return { ...item, lane };
  });
}

function GanttChart({ result, day, stations, conflictIds, selectedArc, onSelect }) {
  const [hovered, setHovered] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [satelliteFilter, setSatelliteFilter] = useState('all');
  const allDayItems = useMemo(() => distributeLanes([
    ...result.assignments.map((arc) => ({ ...arc, status: 'assigned' })),
    ...result.unassigned.map((arc) => ({ ...arc, status: 'unassigned' })),
  ].filter((arc) => inDay(arc, day))), [result, day]);
  const satelliteOptions = [...new Map(allDayItems.map((arc) => [arc.norad, arc.satellite])).entries()];
  const items = allDayItems.filter((arc) =>
    (statusFilter === 'all' || arc.status === statusFilter || (statusFilter === 'conflict' && conflictIds.has(arc.id)))
    && (satelliteFilter === 'all' || arc.norad === satelliteFilter),
  );
  const totalDayMinutes = (day.end - day.start) / 60000;
  const position = (arc) => ({
    left: `${(new Date(arc.start_utc) - day.start) / 60000 / totalDayMinutes * 100}%`,
    width: `${Math.max(arc.duration_min / totalDayMinutes * 100, 0.7)}%`,
    top: `${15 + arc.lane * 24}px`,
    height: '14px',
  });

  return (
    <div className="gantt-card glass-panel">
      <div className="gantt-toolbar">
        <div><span className="eyebrow">SCHEDULING GANTT</span><h3>{day.label} · 地面站泳道</h3></div>
        <div className="gantt-filters">
          <SelectControl label="任务状态" value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: '全部任务' }, { value: 'assigned', label: '已分配' }, { value: 'unassigned', label: '未分配' }, { value: 'conflict', label: '涉及冲突' }]} />
          <SelectControl label="卫星筛选" value={satelliteFilter} onChange={setSatelliteFilter} options={[{ value: 'all', label: '全部卫星' }, ...satelliteOptions.map(([norad, name]) => ({ value: norad, label: name }))]} />
        </div>
      </div>
      <div className="gantt-legend"><span><i className="assigned" />已分配</span><span><i className="unassigned" />未分配</span><span><i className="conflict" />冲突关联</span><span>时间：北京 UTC+8</span></div>
      <div className="gantt-scroll">
        <div className="gantt-inner">
          <div className="gantt-axis"><span>STATION</span><div>{Array.from({ length: 9 }, (_, index) => <i key={index} style={{ left: `${index === 0 ? 1.5 : index === 8 ? 98.5 : index * 12.5}%` }}>{String((1 + index * 3) % 24).padStart(2, '0')}:00</i>)}</div></div>
          {stations.map((station) => {
            const visibleKeys = new Set(items.map((arc) => `${arc.status}-${arc.id}`));
            const stationItems = distributeLanes(allDayItems.filter((arc) => arc.station === station.name && visibleKeys.has(`${arc.status}-${arc.id}`)));
            const laneCount = Math.max(1, ...stationItems.map((item) => item.lane + 1));
            const rowHeight = Math.max(78, laneCount * 24 + 30);
            return (
              <div className="gantt-row" key={station.name} style={{ height: `${rowHeight}px` }}>
                <div className="gantt-station"><Icon name="antenna" size={15} /><div><strong>{station.name}</strong><small>{station.virtual ? '虚拟设站' : '地面站'} · {stationItems.length} 段</small></div></div>
                <div className="gantt-track">
                  {Array.from({ length: 9 }, (_, index) => <i className="gantt-gridline" key={index} style={{ left: `${index * 12.5}%` }} />)}
                  {stationItems.map((arc) => {
                    const conflict = conflictIds.has(arc.id);
                    return (
                      <button
                        key={`${arc.status}-${arc.id}`}
                        className={`gantt-block ${arc.status} ${conflict ? 'conflict' : ''} ${selectedArc?.id === arc.id ? 'selected' : ''}`}
                        style={{ ...position(arc), '--sat-color': satelliteColor(arc.norad) }}
                        onMouseEnter={(event) => setHovered({ arc, x: event.clientX, y: event.clientY })}
                        onMouseMove={(event) => setHovered({ arc, x: event.clientX, y: event.clientY })}
                        onMouseLeave={() => setHovered(null)}
                        onFocus={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setHovered({ arc, x: rect.left, y: rect.bottom }); }}
                        onBlur={() => setHovered(null)}
                        onClick={() => onSelect(arc)}
                        aria-label={`${arc.satellite} ${arc.status === 'assigned' ? '已分配' : '未分配'} ${formatFullUTC(arc.start_utc)}`}
                      ><span>{arc.status === 'assigned' ? '' : '–'}</span></button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {items.length === 0 && <EmptyState title="当前筛选下没有排班任务" description="切换日期或清除状态、卫星筛选。" />}
      <div className="gantt-foot"><span>显示 {items.length} / {allDayItems.length} 段</span><span>点击任务查看完整计算依据</span></div>
      {hovered && (
        <div className="floating-tooltip glass-panel" style={{ left: Math.min(hovered.x + 16, window.innerWidth - 330), top: Math.min(hovered.y + 16, window.innerHeight - 300) }}>
          <div className="eyebrow">ARC #{hovered.arc.id} · {hovered.arc.status === 'assigned' ? 'ASSIGNED' : 'UNASSIGNED'}</div>
          <strong>{hovered.arc.satellite}</strong><span>{hovered.arc.station}</span>
          <dl><div><dt>开始</dt><dd>{formatFullUTC(hovered.arc.start_utc)}</dd></div><div><dt>结束</dt><dd>{formatFullUTC(hovered.arc.end_utc)}</dd></div><div><dt>时长 / 仰角</dt><dd>{hovered.arc.duration_min} min / {hovered.arc.peak_elev_deg}°</dd></div></dl>
          {hovered.arc.reason && <p className="tooltip-reason">{hovered.arc.reason}</p>}
        </div>
      )}
    </div>
  );
}

function AlgorithmCards({ schedule, rule, onRuleChange, scenario }) {
  const metrics = schedule.comparison.metrics_by_rule;
  const peak = metrics.peak_elev;
  const rare = metrics.demand_rare;
  return (
    <div className="algorithm-block">
      <div className="algorithm-heading"><div><span className="eyebrow">RULE COMPARISON</span><h3>{scenario === 'baseline' ? '同一批弧段，三种规则的结果' : '15 星压力测试，差异真正出现'}</h3></div><span>数据源：schedule.json</span></div>
      <div className="algorithm-cards">
        {RULES.map((item) => {
          const meta = RULE_META[item];
          const data = metrics[item];
          const featured = item === 'demand_rare';
          return (
            <button key={item} className={`algorithm-card glass-panel ${featured ? 'featured' : ''} ${rule === item ? 'selected' : ''}`} onClick={() => onRuleChange(item)}>
              <div className="algorithm-card-top"><span className="rule-code">{meta.label}</span>{featured && <span className="recommended">推荐主规则</span>}</div>
              <h4>{meta.title}</h4><p>{meta.description}</p>
              <div className="algorithm-rate"><strong>{data.demand_satisfied}<span> / {data.demand_total}</span></strong><small>需求满足率 {pct(data.demand_rate)}</small></div>
              <div className="algorithm-bar"><i style={{ width: `${data.demand_rate * 100}%` }} /></div>
              <div className="algorithm-stats"><span>排班 <strong>{data.assigned_count}</strong></span><span>时长 <strong>{data.total_min} min</strong></span><span>利用率 <strong>{pct(data.antenna_util)}</strong></span></div>
              <div className="algorithm-action">{rule === item ? <><Icon name="check" size={15} />当前甘特图</> : <>切换此规则 <Icon name="arrow" size={15} /></>}</div>
            </button>
          );
        })}
      </div>
      {scenario === 'expansion' ? (
        <div className="algorithm-conclusion"><div className="conclusion-icon"><Icon name="spark" size={22} /></div><div><span className="eyebrow">KEY TRADE-OFF</span><h3>多满足 <strong>{rare.demand_satisfied - peak.demand_satisfied}</strong> 个任务，只让出 <strong>{peak.total_min - rare.total_min}</strong> 分钟。</h3><p>demand_rare 优先保护候选弧稀缺的任务；可证需求上界为 {rare.demand_upper_bound}/{rare.demand_total}，当前满足率距该上界还有 {rare.demand_upper_bound - rare.demand_satisfied} 个任务。上界可能偏松，不保证一定可补足。</p></div></div>
      ) : (
        <div className="algorithm-conclusion neutral"><div className="conclusion-icon"><Icon name="info" size={22} /></div><div><span className="eyebrow">BASELINE RESULT</span><h3>三颗星时，三种规则均满足 23 / 23。</h3><p>主场景用于验证完整链路；算法取舍需要切换到 15 星扩容场景才能被观察到。</p></div></div>
      )}
    </div>
  );
}

export default function SchedulingPanel({ baseline, expansion, stations }) {
  const [scenario, setScenario] = useState('baseline');
  const [rule, setRule] = useState(baseline.schedule.score_rule);
  const [dayIndex, setDayIndex] = useState(1);
  const [selectedArc, setSelectedArc] = useState(null);
  const current = scenario === 'baseline' ? baseline : expansion;
  const days = useMemo(() => buildDays(current.arcsData), [current.arcsData]);
  const day = days[dayIndex] || days[0];
  const result = useMemo(() => buildRuleResult(current.schedule, current.arcsData.arcs, rule), [current, rule]);
  const conflictIds = useMemo(() => new Set(current.conflictsData.conflicts.flatMap((conflict) => [conflict.arc_a, conflict.arc_b])), [current.conflictsData]);
  const metrics = result.metrics;
  const totalStationMinutes = Object.values(metrics.by_station).reduce((total, station) => total + station.min, 0);

  const changeScenario = (value) => {
    setScenario(value);
    setRule(value === 'baseline' ? baseline.schedule.score_rule : expansion.schedule.score_rule);
    setDayIndex(1);
    setSelectedArc(null);
  };
  const changeRule = (value) => { setRule(value); setSelectedArc(null); };
  const exportSchedule = () => {
    const payload = { scenario: current.arcsData.scenario, generated_utc: current.schedule.generated_utc, score_rule: rule, metrics, assignments: result.assignments, unassigned: result.unassigned };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `orbital-${scenario}-${rule}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section id="scheduling" className="mission-section scheduling-section" data-section="scheduling">
      <div className="page-container">
        <SectionHeading number="05" eyebrow="SCHEDULING OPTIMIZATION / DETERMINISTIC RESULTS" title="把有限的天线，排成更优的解。" description="主场景与扩容场景完全隔离。切换规则后，甘特图、分配状态与统计指标同步更新。">
          <button className="secondary-button" onClick={exportSchedule}><Icon name="external" size={15} />导出当前排班</button>
        </SectionHeading>

        <div className="scenario-switch glass-panel">
          <Segmented label="数据场景" value={scenario} onChange={changeScenario} options={[{ value: 'baseline', label: '主场景 · 两校 3 星' }, { value: 'expansion', label: '扩容测试 · 15 星' }]} />
          <div className="scenario-description"><span className={`status-dot ${scenario === 'expansion' ? 'warning' : ''}`} /><div><strong>{current.arcsData.scenario}</strong><span>{scenario === 'expansion' ? '两校 3 颗 + 12 颗公开在轨外部业务演示卫星，不属于两校。' : '两校三颗卫星 × 三个地面站，使用当前主规则实际结果。'}</span></div></div>
          <div className="snapshot-time"><span>数据更新于 {getFreshness(current.arcsData.generated_utc)}</span><small>{formatFullUTC(current.arcsData.generated_utc)}</small></div>
        </div>

        <div className="metric-grid schedule-metrics">
          <Metric label="需求满足" value={<CountUp value={metrics.demand_satisfied} />} suffix={` / ${metrics.demand_total}`} note={`可证上界 ${metrics.demand_upper_bound}`} accent icon="check" />
          <Metric label="需求满足率" value={<CountUp value={metrics.demand_rate * 100} decimals={1} />} suffix="%" note="测控需求按时完成" icon="target" />
          <Metric label="天线利用率" value={<CountUp value={metrics.antenna_util * 100} decimals={1} />} suffix="%" note="可见窗口占用比例" icon="antenna" />
          <Metric label="总测控时长" value={<CountUp value={metrics.total_min} />} suffix=" min" note={`${metrics.assigned_count} 段已分配`} icon="clock" />
        </div>

        <div className="schedule-rule-row">
          <div><span className="eyebrow">ACTIVE RULE</span><strong>{RULE_META[rule].label}</strong><span>{RULE_META[rule].title}</span></div>
          <div className="rule-tabs">{RULES.map((item) => <button key={item} className={rule === item ? 'active' : ''} onClick={() => changeRule(item)}>{RULE_META[item].label}</button>)}</div>
        </div>

        <div className="gantt-day-tabs"><span>选择日期</span><div>{days.map((item, index) => <button key={item.key} className={index === dayIndex ? 'active' : ''} onClick={() => { setDayIndex(index); setSelectedArc(null); }}>{item.label}</button>)}</div></div>
        <GanttChart result={result} day={day} stations={stations} conflictIds={conflictIds} selectedArc={selectedArc} onSelect={setSelectedArc} />

        {selectedArc && (
          <div className="task-drawer glass-panel">
            <button className="drawer-close" onClick={() => setSelectedArc(null)} aria-label="关闭任务详情"><Icon name="close" size={17} /></button>
            <div className="task-status-icon"><Icon name={selectedArc.status === 'assigned' ? 'check' : 'conflict'} size={22} /></div>
            <div className="task-main"><span className="eyebrow">ARC #{selectedArc.id} · {selectedArc.status === 'assigned' ? '已分配' : '未分配'}</span><h3>{selectedArc.satellite}</h3><p>{selectedArc.station} · {formatFullUTC(selectedArc.start_utc)} — {formatUTC(selectedArc.end_utc)}</p></div>
            <div className="task-stat"><span>时长</span><strong>{selectedArc.duration_min} min</strong></div><div className="task-stat"><span>峰值仰角</span><strong>{selectedArc.peak_elev_deg}°</strong></div>
            <div className="task-reason">{selectedArc.reason || '已通过当前排班规则分配，且与同站已分配弧段保持零冲突。'}</div>
          </div>
        )}

        {scenario === 'expansion' && result.demand_gaps.length > 0 && (
          <div className="demand-gaps glass-panel"><div><span className="eyebrow">DEMAND GAPS</span><h3>未被满足的测控需求</h3></div><div className="gap-list">{result.demand_gaps.map((gap) => <span key={`${gap.norad}-${gap.date_utc}`}><strong>{gap.satellite}</strong><small>{gap.date_utc} · {gap.candidate_count} 条候选</small></span>)}</div></div>
        )}

        <AlgorithmCards schedule={current.schedule} rule={rule} onRuleChange={changeRule} scenario={scenario} />
        <div className="station-utilization glass-panel">
          <div className="panel-heading"><div><span className="eyebrow">STATION BREAKDOWN</span><h3>分站排班结果</h3></div><span>{RULE_META[rule].label} · {metrics.total_min} min</span></div>
          <div className="station-table-wrap">
            <table className="station-table">
              <thead><tr><th>地面站</th><th>站型</th><th>已分配弧段</th><th>测控时长</th><th>时长占比</th></tr></thead>
              <tbody>{stations.map((station, index) => {
                const data = metrics.by_station[station.name];
                const share = data.min / totalStationMinutes;
                return <tr key={station.name}>
                  <td><div className="station-name-cell"><span>{String(index + 1).padStart(2, '0')}</span><Icon name="antenna" size={15} /><strong>{station.name}</strong></div></td>
                  <td><span className={`station-kind ${station.virtual ? 'virtual' : ''}`}><i />{station.virtual ? '虚拟设站' : '实体站'}</span></td>
                  <td className="numeric-cell">{data.assigned}<small> 段</small></td>
                  <td className="numeric-cell">{data.min}<small> min</small></td>
                  <td><div className="share-cell"><span>{pct(share)}</span><div className="mini-bar"><i style={{ width: `${share * 100}%` }} /></div></div></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <div className="station-table-foot"><span><Icon name="info" size={12} />占比按当前规则下的总测控时长计算</span><span>{stations.length} STATIONS · UTC+8</span></div>
        </div>
      </div>
    </section>
  );
}
