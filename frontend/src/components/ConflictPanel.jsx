import { useEffect, useMemo, useRef, useState } from 'react';
import { formatFullUTC, formatUTC, satelliteColor } from '../data.js';
import { CountUp, SectionHeading, Segmented } from './UI.jsx';
import Icon from './Icon.jsx';

function OrbitComparison({ progress, mode, conflict, arcA, arcB, schedule }) {
  const angle = progress * Math.PI * 2;
  const point = (radius, rotation, phase = 0) => {
    const a = angle + phase;
    return { x: 150 + Math.cos(a) * radius, y: 82 + Math.sin(a) * radius * rotation };
  };
  const first = point(105, 0.38);
  const second = point(123, 0.54, 1.4);
  const assigned = new Set(schedule.assignments.map((arc) => arc.arc_id));
  const firstAssigned = assigned.has(arcA.id);
  const secondAssigned = assigned.has(arcB.id);

  return (
    <div className={`orbit-compare ${mode}`}>
      <svg viewBox="0 0 300 164" role="img" aria-label={mode === 'before' ? '优化前双星竞争天线示意' : '优化后单天线排班示意'}>
        <defs>
          <radialGradient id={`earth-${mode}`}>
            <stop offset="0" stopColor="#214d68" />
            <stop offset=".72" stopColor="#102838" />
            <stop offset="1" stopColor="#07121b" />
          </radialGradient>
          <filter id={`glow-${mode}`}><feGaussianBlur stdDeviation="2.5" /></filter>
        </defs>
        <ellipse cx="150" cy="82" rx="105" ry="40" fill="none" stroke={satelliteColor(arcA.norad)} strokeOpacity=".32" />
        <ellipse cx="150" cy="82" rx="123" ry="66" fill="none" stroke={satelliteColor(arcB.norad)} strokeOpacity=".28" transform="rotate(-12 150 82)" />
        <circle cx="150" cy="82" r="41" fill={`url(#earth-${mode})`} stroke="#3a6b83" strokeWidth=".6" />
        <path d="M124 52c17-10 29 1 30 11s-14 14-11 27 24 21 37 5M117 91c11-5 18 3 17 13s-13 17-4 23" fill="none" stroke="#548092" strokeOpacity=".3" strokeWidth="1" />
        <circle cx="150" cy="41" r="3" fill={mode === 'before' ? '#ff816d' : '#65e6b4'} filter={`url(#glow-${mode})`} />
        <path d="M150 35v-12M145 28h10" stroke="#ffb09c" strokeOpacity=".7" />
        <text x="150" y="13" textAnchor="middle" fill="#9fb3c2" fontSize="7" letterSpacing="1">{conflict.station}</text>
        <g transform={`translate(${first.x} ${first.y})`}>
          <circle r="9" fill={satelliteColor(arcA.norad)} opacity=".12" />
          <rect x="-4" y="-3" width="8" height="6" rx="1" fill={satelliteColor(arcA.norad)} />
          <path d="M-11-2h7M4-2h7" stroke={satelliteColor(arcA.norad)} strokeWidth="3" />
        </g>
        <g transform={`translate(${second.x} ${second.y})`}>
          <circle r="9" fill={satelliteColor(arcB.norad)} opacity={mode === 'before' ? '.16' : '.06'} />
          <rect x="-4" y="-3" width="8" height="6" rx="1" fill={mode === 'before' ? satelliteColor(arcB.norad) : '#75818d'} opacity={mode === 'before' ? 1 : .45} />
          <path d="M-11-2h7M4-2h7" stroke={mode === 'before' ? satelliteColor(arcB.norad) : '#75818d'} strokeWidth="3" opacity={mode === 'before' ? 1 : .45} />
        </g>
        {mode === 'before' && <path d="M150 41 150 82" stroke="#ff765f" strokeDasharray="3 4" strokeOpacity=".55" />}
      </svg>
      <div className="orbit-resource">
        <span>ANTENNA 01</span>
        <strong className={mode === 'before' ? 'text-orange' : 'text-green'}>
          {mode === 'before' ? '2 REQUESTS / 1 ANTENNA' : firstAssigned || secondAssigned ? '1 ASSIGNED / CONFLICT CLEARED' : 'UNASSIGNED / NO OVERLAP'}
        </strong>
      </div>
    </div>
  );
}

function LocalWindow({ arc, status, style }) {
  return (
    <div className={`local-window ${status}`} style={style} title={`${arc.satellite} · ${formatFullUTC(arc.start_utc)}`}>
      <span>{arc.satellite.replace('澳门科学一号 ', '')}</span>
    </div>
  );
}

export default function ConflictPanel({ conflictsData, arcsData, schedule }) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [stationFilter, setStationFilter] = useState('all');
  const progressRef = useRef(0);
  const filtered = conflictsData.conflicts.filter((item) => stationFilter === 'all' || item.station === stationFilter);
  const conflict = filtered[selectedIndex] || filtered[0] || conflictsData.conflicts[0];
  const arcA = arcsData.arcs[conflict.arc_a];
  const arcB = arcsData.arcs[conflict.arc_b];

  useEffect(() => {
    if (!playing) return;
    let frame;
    let previous = performance.now();
    const animate = (now) => {
      const delta = (now - previous) / 1000;
      previous = now;
      progressRef.current = (progressRef.current + delta / 9) % 1;
      setProgress(progressRef.current);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [stationFilter]);

  const localRange = useMemo(() => {
    const start = Math.min(new Date(arcA.start_utc), new Date(arcB.start_utc)) - 5 * 60000;
    const end = Math.max(new Date(arcA.end_utc), new Date(arcB.end_utc)) + 5 * 60000;
    return { start, duration: Math.max(1, (end - start) / 60000) };
  }, [arcA, arcB]);
  const position = (arc) => ({
    left: `${(new Date(arc.start_utc) - localRange.start) / 60000 / localRange.duration * 100}%`,
    width: `${arc.duration_min / localRange.duration * 100}%`,
  });
  const assigned = new Set(schedule.assignments.map((arc) => arc.arc_id));

  return (
    <section id="conflicts" className="mission-section conflict-section" data-section="conflicts">
      <div className="page-container">
        <SectionHeading number="04" eyebrow="CONFLICT DETECTION / RESOURCE CONTENTION" title="不是卫星相撞，而是天线不够用。" description="当两个测控窗口在同一地面站重叠，或切换间隔不足 2 分钟，就构成资源冲突。左右视图共享同一模拟时钟。">
          <div className="data-chip warning"><span className="status-dot" />{conflictsData.counts.total} 对真实冲突</div>
        </SectionHeading>

        <div className="metric-grid conflict-metrics">
          <div className="metric glass-panel metric-accent"><div className="metric-label"><Icon name="conflict" />冲突总数</div><div className="metric-value"><CountUp value={conflictsData.counts.total} /></div><div className="metric-note">来自 conflicts.json</div></div>
          <div className="metric glass-panel"><div className="metric-label"><Icon name="layers" />时间重叠</div><div className="metric-value"><CountUp value={conflictsData.counts.by_type.overlap} /></div><div className="metric-note">同一时刻争抢天线</div></div>
          <div className="metric glass-panel"><div className="metric-label"><Icon name="clock" />切换间隔不足</div><div className="metric-value"><CountUp value={conflictsData.counts.by_type.gap} /></div><div className="metric-note">所需切换时间 2 min</div></div>
          <div className="metric glass-panel"><div className="metric-label"><Icon name="antenna" />涉及地面站</div><div className="metric-value"><CountUp value={Object.keys(conflictsData.counts.by_station).length} /></div><div className="metric-note">北航两站冲突更密集</div></div>
        </div>

        <div className="conflict-overview glass-panel">
          <div className="station-bars">
            {Object.entries(conflictsData.counts.by_station).sort((a, b) => b[1] - a[1]).map(([station, count]) => (
              <button key={station} className={stationFilter === station ? 'active' : ''} onClick={() => setStationFilter(stationFilter === station ? 'all' : station)}>
                <div><span>{station}{station === '北航杭州' && <small>虚拟</small>}</span><strong>{count}</strong></div>
                <div className="bar-track"><i style={{ width: `${count / Math.max(...Object.values(conflictsData.counts.by_station)) * 100}%` }} /></div>
              </button>
            ))}
          </div>
          <div className="conflict-explainer">
            <div className="eyebrow">WHY IT MATTERS</div>
            <h3>一根天线，在同一时刻只能服务一颗星。</h3>
            <p>学院路站的 10 对冲突全部来自不同卫星；杭州虚拟站的 9 对冲突则展示了站网共享时的资源竞争。</p>
            {stationFilter !== 'all' && <button className="text-button" onClick={() => setStationFilter('all')}>清除站点筛选 <Icon name="close" size={13} /></button>}
          </div>
        </div>

        <div className="comparison-toolbar">
          <Segmented label="冲突类型筛选" value={stationFilter} onChange={setStationFilter} options={[{ value: 'all', label: `全部 ${conflictsData.counts.total}` }, ...Object.keys(conflictsData.counts.by_station).map((station) => ({ value: station, label: `${station} ${conflictsData.counts.by_station[station]}` }))]} />
          <div className="playback-controls">
            <button className="icon-button" onClick={() => setPlaying((value) => !value)} aria-label={playing ? '暂停对比动画' : '播放对比动画'}><Icon name={playing ? 'pause' : 'play'} size={16} /></button>
            <button className="icon-button" onClick={() => { progressRef.current = 0; setProgress(0); setPlaying(true); }} aria-label="重新播放"><Icon name="reset" size={16} /></button>
            <span className="sim-clock">T + {Math.floor(progress * 90).toString().padStart(2, '0')} s</span>
          </div>
        </div>

        <div className="dual-screen">
          <div className="compare-panel glass-panel">
            <div className="compare-title"><div><span className="compare-index">A</span><div><div className="eyebrow">UNSCHEDULED</div><h3>BEFORE OPTIMIZATION</h3></div></div><span className="state-pill danger">CONFLICT</span></div>
            <OrbitComparison mode="before" progress={progress} conflict={conflict} arcA={arcA} arcB={arcB} schedule={schedule} />
            <div className="local-timeline">
              <div className="local-axis"><span>{formatUTC(new Date(localRange.start).toISOString())}</span><span>{formatUTC(new Date(localRange.start + localRange.duration * 60000).toISOString())}</span></div>
              <LocalWindow arc={arcA} status="conflict" style={position(arcA)} />
              <LocalWindow arc={arcB} status="conflict" style={position(arcB)} />
              <i className="playhead" style={{ left: `${progress * 100}%` }} />
            </div>
            <div className="compare-foot danger"><Icon name="conflict" size={16} /><span>{conflict.type === 'overlap' ? `重叠 ${Math.abs(conflict.detail_min)} 分钟` : `仅间隔 ${conflict.detail_min} 分钟，不足 2 分钟`}</span></div>
          </div>

          <div className="sync-bridge"><span>SYNC</span><Icon name="arrow" size={18} /></div>

          <div className="compare-panel glass-panel">
            <div className="compare-title"><div><span className="compare-index after">B</span><div><div className="eyebrow">SCHEDULED</div><h3>AFTER OPTIMIZATION</h3></div></div><span className="state-pill success">NO OVERLAP</span></div>
            <OrbitComparison mode="after" progress={progress} conflict={conflict} arcA={arcA} arcB={arcB} schedule={schedule} />
            <div className="local-timeline">
              <div className="local-axis"><span>{formatUTC(new Date(localRange.start).toISOString())}</span><span>{formatUTC(new Date(localRange.start + localRange.duration * 60000).toISOString())}</span></div>
              <LocalWindow arc={arcA} status={assigned.has(arcA.id) ? 'assigned' : 'unassigned'} style={position(arcA)} />
              <LocalWindow arc={arcB} status={assigned.has(arcB.id) ? 'assigned' : 'unassigned'} style={position(arcB)} />
              <i className="playhead" style={{ left: `${progress * 100}%` }} />
            </div>
            <div className="compare-foot success"><Icon name="check" size={16} /><span>{[arcA.id, arcB.id].filter((id) => assigned.has(id)).length} 段获分配，冲突已消解</span></div>
          </div>
        </div>

        <label className="scrubber">
          <span>定位关键时刻</span>
          <input type="range" min="0" max="1" step="0.001" value={progress} onChange={(event) => { setPlaying(false); progressRef.current = Number(event.target.value); setProgress(Number(event.target.value)); }} />
          <span>{Math.round(progress * 100)}%</span>
        </label>

        <div className="conflict-detail-grid">
          <div className="conflict-list glass-panel">
            <div className="panel-heading"><div><span className="eyebrow">CONFLICT REGISTER</span><h3>冲突明细</h3></div><span>{filtered.length} 对</span></div>
            <div className="conflict-list-scroll">
              {filtered.map((item, index) => {
                const a = arcsData.arcs[item.arc_a];
                const b = arcsData.arcs[item.arc_b];
                return (
                  <button className={index === selectedIndex ? 'active' : ''} key={`${item.arc_a}-${item.arc_b}`} onClick={() => setSelectedIndex(index)}>
                    <span className={`conflict-type-dot ${item.type}`} />
                    <div><strong>{item.station}</strong><span>{formatFullUTC(a.start_utc)}</span><small>{a.satellite} ↔ {b.satellite}</small></div>
                    <b>{item.type === 'overlap' ? `${Math.abs(item.detail_min)}m` : `${item.detail_min}m`}</b>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="selected-conflict glass-panel">
            <div className="panel-heading"><div><span className="eyebrow">SELECTED CONFLICT #{selectedIndex + 1}</span><h3>{conflict.station}</h3></div><span className={`type-tag ${conflict.type}`}>{conflict.type === 'overlap' ? '时间重叠' : '切换不足'}</span></div>
            <div className="conflict-arc-detail" style={{ '--arc-color': satelliteColor(arcA.norad) }}><span>ARC #{arcA.id}</span><strong>{arcA.satellite}</strong><p>{formatFullUTC(arcA.start_utc)} — {formatUTC(arcA.end_utc)}</p><small>{arcA.duration_min} min · 峰值 {arcA.peak_elev_deg}°</small></div>
            <div className="conflict-vs">VS</div>
            <div className="conflict-arc-detail" style={{ '--arc-color': satelliteColor(arcB.norad) }}><span>ARC #{arcB.id}</span><strong>{arcB.satellite}</strong><p>{formatFullUTC(arcB.start_utc)} — {formatUTC(arcB.end_utc)}</p><small>{arcB.duration_min} min · 峰值 {arcB.peak_elev_deg}°</small></div>
            <div className="selected-reason"><Icon name="info" size={17} /><p>{conflict.type === 'overlap' ? `两段窗口在同一根天线上重叠 ${Math.abs(conflict.detail_min)} 分钟，必须至少放弃一段。` : `两段窗口只间隔 ${conflict.detail_min} 分钟，无法完成 ${conflictsData.switch_gap_min} 分钟设备切换。`}</p></div>
          </div>
        </div>
      </div>
    </section>
  );
}
