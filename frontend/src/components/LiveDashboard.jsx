import { useEffect, useState } from 'react';
import { formatUTC, satelliteColor } from '../data.js';
import { Metric, SectionHeading, Segmented, SelectControl } from './UI.jsx';
import Icon from './Icon.jsx';

export default function LiveDashboard({ satellites, stations, selectedSatellite, onSelect, paused, onPausedChange, speed, onSpeedChange, visibleSatellites, onVisibleSatellitesChange, visibleStations, onVisibleStationsChange }) {
  const [simTime, setSimTime] = useState(new Date());
  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setSimTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, [paused]);
  const selected = satellites.find((satellite) => satellite.norad === selectedSatellite) || satellites[0];

  const toggleSatellite = (norad) => {
    onVisibleSatellitesChange(visibleSatellites.includes(norad) ? visibleSatellites.filter((id) => id !== norad) : [...visibleSatellites, norad]);
  };
  const toggleStation = (name) => {
    onVisibleStationsChange(visibleStations.includes(name) ? visibleStations.filter((item) => item !== name) : [...visibleStations, name]);
  };

  return (
    <section id="tracking" className="mission-section tracking-section" data-section="tracking">
      <div className="page-container tracking-grid">
        <div className="tracking-earth-space">
          <div className="scene-corner-label"><span className="status-dot" />LIVE ORBIT VIEW <small>VISUAL SIMULATION</small></div>
          <div className="scene-coordinates">39.98°N / 116.34°E<br />EARTH-CENTERED · INERTIAL</div>
          <div className="scene-legend glass-panel">
            <span><i className="legend-orbit" />轨道</span><span><i className="legend-station" />地面站</span><span><i className="legend-virtual" />虚拟设站</span>
          </div>
        </div>

        <div className="tracking-dashboard">
          <SectionHeading number="02" eyebrow="LIVE TRACKING / MISSION DASHBOARD" title="从轨道，到每一次联络。" description="三颗两校卫星、三座地面站。悬停卫星可锁定细节，点击卫星卡片可同步高亮。">
            <div className="live-indicator"><span className={`status-dot ${paused ? 'paused' : ''}`} />{paused ? 'PAUSED' : 'LIVE'}</div>
          </SectionHeading>

          <div className="dashboard-toolbar">
            <SelectControl label="选择卫星" value={selectedSatellite || 'all'} onChange={(value) => value !== 'all' && onSelect(value)} options={[{ value: 'all', label: `卫星 ${visibleSatellites.length}/${satellites.length}` }, ...satellites.map((satellite) => ({ value: satellite.norad, label: satellite.name_cn }))]} />
            <button className={`control-button ${paused ? 'active' : ''}`} onClick={() => onPausedChange(!paused)}><Icon name={paused ? 'play' : 'pause'} size={15} />{paused ? '继续' : '暂停'}</button>
            <Segmented label="播放速度" value={String(speed)} onChange={(value) => onSpeedChange(Number(value))} options={[{ value: '1', label: '1×' }, { value: '4', label: '4×' }, { value: '12', label: '12×' }]} />
          </div>

          <div className="metric-grid dashboard-metrics">
            <Metric label="在轨卫星" value={visibleSatellites.length} suffix={` / ${satellites.length}`} icon="satellite" />
            <Metric label="地面站" value={visibleStations.length} suffix={` / ${stations.length}`} icon="antenna" />
            <Metric label="模拟时间" value={formatUTC(simTime.toISOString())} suffix=" CST" icon="clock" />
          </div>

          <div className="satellite-list glass-panel">
            <div className="panel-heading"><div><span className="eyebrow">SATELLITE SYSTEMS</span><h3>卫星状态</h3></div><span>NORAD ID</span></div>
            {satellites.map((satellite) => (
              <button key={satellite.norad} className={`satellite-row ${selectedSatellite === satellite.norad ? 'active' : ''} ${!visibleSatellites.includes(satellite.norad) ? 'muted' : ''}`} onClick={() => onSelect(satellite.norad)} style={{ '--sat-color': satelliteColor(satellite.norad) }}>
                <span className="satellite-icon"><Icon name="satellite" size={19} /></span>
                <div className="satellite-name"><strong>{satellite.name_cn}</strong><span>{satellite.school} · {satellite.launch}</span></div>
                <div className="satellite-stat"><span>高度</span><strong>{satellite.live_alt_km?.toFixed(0) || satellite.alt_km.toFixed(0)} km</strong></div>
                <div className="satellite-stat"><span>速度</span><strong>{satellite.live_speed_km_s ? `${satellite.live_speed_km_s.toFixed(2)} km/s` : '无本地 TLE'}</strong></div>
                <span className={`visibility-toggle ${visibleSatellites.includes(satellite.norad) ? 'on' : ''}`} role="switch" aria-checked={visibleSatellites.includes(satellite.norad)} onClick={(event) => { event.stopPropagation(); toggleSatellite(satellite.norad); }}><i /></span>
              </button>
            ))}
          </div>

          <div className="selected-satellite-detail glass-panel" style={{ '--sat-color': satelliteColor(selected.norad) }}>
            <div className="selected-orbit-icon"><Icon name="satellite" size={30} /><i /></div>
            <div className="selected-copy"><span className="eyebrow">SELECTED OBJECT</span><h3>{selected.name_cn}</h3><p>NORAD {selected.norad} · {selected.school}</p></div>
            <div className="selected-detail-stat"><span>轨道倾角</span><strong>{selected.incl_deg.toFixed(2)}°</strong></div>
            <div className="selected-detail-stat"><span>当前状态</span><strong className="text-green">NOMINAL</strong></div>
          </div>
          <p className="mapping-note">名称依据发射批次映射；高度与速度由本地 TLE 传播计算，三维轨道位置为可视化模拟，不代表实时测控。</p>

          <div className="ground-stations">
            <div className="panel-heading"><div><span className="eyebrow">GROUND NETWORK</span><h3>地面站网络</h3></div><span>点击切换显示</span></div>
            <div className="station-card-grid">
              {stations.map((station) => (
                <button key={station.name} className={`station-card glass-panel ${visibleStations.includes(station.name) ? 'active' : ''}`} onClick={() => toggleStation(station.name)}>
                  <div><Icon name="antenna" size={18} /><span className={`station-state ${station.virtual ? 'virtual' : ''}`}>{station.virtual ? 'VIRTUAL' : 'ONLINE'}</span></div>
                  <strong>{station.name}</strong>
                  <span>{station.lat.toFixed(4)}°N · {station.lon.toFixed(4)}°E</span>
                  <small>{station.virtual ? '虚拟设站 · 无真实测控设备' : '校区级坐标 · 天线精确坐标未公开'}</small>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
