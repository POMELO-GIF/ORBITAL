import { useMemo, useState } from 'react';
import { dateKey, dayLabel, formatFullUTC, formatUTC, inDay, satelliteColor } from '../data.js';
import { EmptyState, SectionHeading, Segmented } from './UI.jsx';
import Icon from './Icon.jsx';

function minutesFromStart(arc, day) {
  return (new Date(arc.start_utc) - day.start) / 60000;
}

export default function PassTimeline({ arcsData, days, satellites, stations, replay, onReplay }) {
  const [dayIndex, setDayIndex] = useState(1);
  const [satelliteFilter, setSatelliteFilter] = useState('all');
  const [stationFilter, setStationFilter] = useState('all');
  const [hovered, setHovered] = useState(null);
  const [highOnly, setHighOnly] = useState(false);
  const day = days[dayIndex] || days[0];

  const dayArcs = useMemo(() => arcsData.arcs.filter((arc) =>
    inDay(arc, day)
    && (satelliteFilter === 'all' || arc.norad === satelliteFilter)
    && (stationFilter === 'all' || arc.station === stationFilter)
    && (!highOnly || arc.peak_elev_deg >= arcsData.high_elev_deg),
  ), [arcsData, day, satelliteFilter, stationFilter, highOnly]);

  const totalMinutes = dayArcs.reduce((sum, arc) => sum + arc.duration_min, 0);
  const visibleStations = stationFilter === 'all' ? stations : stations.filter((station) => station.name === stationFilter);
  const totalDayMinutes = day.end - day.start;

  return (
    <section id="passes" className="mission-section pass-section" data-section="passes">
      <div className="pass-story">
        <div className="pass-sticky page-container">
          <SectionHeading number="03" eyebrow="PASS PREDICTION / 7-DAY FORECAST" title="每一次过境，都有精确的坐标。" description="未来 7 天可见弧段，按地面站分泳道呈现。点击任意窗口，在三维场景中重放卫星经过该站的过程。">
            <div className="data-chip"><span className="status-dot" />{arcsData.arcs.length} 段真实弧段</div>
          </SectionHeading>

          <div className="timeline-toolbar">
            <Segmented
              label="预测日期"
              value={String(dayIndex)}
              onChange={(value) => setDayIndex(Number(value))}
              options={days.map((item, index) => ({ value: String(index), label: item.label }))}
            />
            <div className="toolbar-right">
              <button className={`filter-toggle ${highOnly ? 'active' : ''}`} onClick={() => setHighOnly((value) => !value)} aria-pressed={highOnly}>
                <Icon name="target" size={15} />≥ {arcsData.high_elev_deg}° 高仰角
              </button>
              <select className="plain-select" value={satelliteFilter} onChange={(event) => setSatelliteFilter(event.target.value)} aria-label="筛选卫星">
                <option value="all">全部卫星</option>
                {satellites.map((satellite) => <option value={satellite.norad} key={satellite.norad}>{satellite.name_cn}</option>)}
              </select>
              <select className="plain-select" value={stationFilter} onChange={(event) => setStationFilter(event.target.value)} aria-label="筛选地面站">
                <option value="all">全部地面站</option>
                {stations.map((station) => <option value={station.name} key={station.name}>{station.name}</option>)}
              </select>
            </div>
          </div>

          <div className="timeline-summary">
            <div><span>当日窗口</span><strong>{dayArcs.length}</strong></div>
            <div><span>累计可见</span><strong>{Math.round(totalMinutes)} <small>min</small></strong></div>
            <div><span>高仰角窗口</span><strong>{dayArcs.filter((arc) => arc.peak_elev_deg >= arcsData.high_elev_deg).length}</strong></div>
            <div className="timeline-legend">
              {satellites.map((satellite) => <span key={satellite.norad}><i style={{ background: satelliteColor(satellite.norad) }} />{satellite.name_cn.replace('澳门科学一号 ', '')}</span>)}
            </div>
          </div>

          <div className="pass-timeline-card glass-panel" style={{ '--story-progress': 0 }}>
            <div className="timeline-scroll">
              <div className="timeline-inner">
                <div className="timeline-axis">
                  <div className="axis-station-label">STATION / UTC+8</div>
                  <div className="axis-track">
                    {Array.from({ length: 9 }, (_, index) => <span key={index} style={{ left: `${index * 12.5}%` }}>{String((1 + index * 3) % 24).padStart(2, '0')}:00</span>)}
                  </div>
                </div>
                {visibleStations.map((station) => (
                  <div className="timeline-row" key={station.name}>
                    <div className="station-label">
                      <span className={`station-symbol ${station.virtual ? 'virtual' : ''}`} />
                      <div><strong>{station.name}</strong><small>{station.virtual ? '虚拟设站' : `${station.lat.toFixed(2)}°N`}</small></div>
                    </div>
                    <div className="timeline-track">
                      {Array.from({ length: 9 }, (_, index) => <i className="timeline-gridline" key={index} style={{ left: `${index * 12.5}%` }} />)}
                      {dayArcs.filter((arc) => arc.station === station.name).map((arc) => {
                        const left = minutesFromStart(arc, day) / totalDayMinutes * 100;
                        const width = Math.max(arc.duration_min / totalDayMinutes * 100, 0.8);
                        const color = satelliteColor(arc.norad);
                        const isReplay = replay?.arcId === arc.id;
                        return (
                          <button
                            key={arc.id}
                            className={`arc-block ${isReplay ? 'replaying' : ''}`}
                            style={{ left: `${left}%`, width: `${width}%`, '--arc-color': color }}
                            onMouseEnter={(event) => setHovered({ arc, x: event.clientX, y: event.clientY })}
                            onMouseMove={(event) => setHovered({ arc, x: event.clientX, y: event.clientY })}
                            onMouseLeave={() => setHovered(null)}
                            onFocus={(event) => {
                              const rect = event.currentTarget.getBoundingClientRect();
                              setHovered({ arc, x: rect.left, y: rect.bottom });
                            }}
                            onBlur={() => setHovered(null)}
                            onClick={() => onReplay(arc)}
                            aria-label={`${arc.satellite} 经过 ${arc.station}，${formatFullUTC(arc.start_utc)}，峰值仰角 ${arc.peak_elev_deg} 度`}
                          >
                            <span>{arc.peak_elev_deg.toFixed(0)}°</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {dayArcs.length === 0 && <EmptyState title="当前筛选下没有窗口" description="尝试切换日期、卫星或关闭高仰角筛选。" />}
            <div className="timeline-foot">
              <span><Icon name="clock" size={14} />时间均为北京时间（UTC+8）</span>
              <span>点击窗口 → 轨道回放</span>
            </div>
          </div>
        </div>
      </div>
      {hovered && (
        <div className="floating-tooltip glass-panel" style={{ left: Math.min(hovered.x + 16, window.innerWidth - 300), top: Math.min(hovered.y + 16, window.innerHeight - 260) }}>
          <div className="eyebrow">PASS WINDOW #{hovered.arc.id}</div>
          <strong>{hovered.arc.satellite}</strong>
          <span>{hovered.arc.station}{hovered.arc.station === '北航杭州' ? ' · 虚拟设站' : ''}</span>
          <dl>
            <div><dt>开始</dt><dd>{formatFullUTC(hovered.arc.start_utc)}</dd></div>
            <div><dt>结束</dt><dd>{formatFullUTC(hovered.arc.end_utc)}</dd></div>
            <div><dt>测控时长</dt><dd>{hovered.arc.duration_min} min</dd></div>
            <div><dt>峰值仰角</dt><dd>{hovered.arc.peak_elev_deg}°</dd></div>
          </dl>
          <small><Icon name="play" size={12} />点击重放本次过境</small>
        </div>
      )}
    </section>
  );
}
