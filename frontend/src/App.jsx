import { useCallback, useEffect, useMemo, useState } from 'react';
import { eciToGeodetic, gstime, propagate, twoline2satrec } from 'satellite.js';
import EarthScene from './components/EarthScene.jsx';
import Icon from './components/Icon.jsx';
import LiveDashboard from './components/LiveDashboard.jsx';
import PassTimeline from './components/PassTimeline.jsx';
import ConflictPanel from './components/ConflictPanel.jsx';
import SchedulingPanel from './components/SchedulingPanel.jsx';
import AIInsight from './components/AIInsight.jsx';
import { buildDays, formatFullUTC, getFreshness, satelliteColor } from './data.js';

const NAV = [
  { id: 'home', label: 'ORBITAL', number: '01' },
  { id: 'tracking', label: 'LIVE', number: '02' },
  { id: 'passes', label: 'PASSES', number: '03' },
  { id: 'conflicts', label: 'CONFLICTS', number: '04' },
  { id: 'scheduling', label: 'SCHEDULING', number: '05' },
  { id: 'insight', label: 'AI INSIGHT', number: '06' },
];

async function fetchJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`数据读取失败：${path}`);
  return response.json();
}

async function enrichSatellite(satellite) {
  try {
    const tle = await fetchJSON(`/data/tle_cache/${satellite.norad}.json`);
    const satrec = twoline2satrec(tle.line1, tle.line2);
    const now = new Date();
    const state = propagate(satrec, now);
    if (!state.position || !state.velocity) return satellite;
    const geodetic = eciToGeodetic(state.position, gstime(now));
    const velocity = Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z);
    return { ...satellite, live_alt_km: geodetic.height, live_speed_km_s: velocity };
  } catch {
    return satellite;
  }
}

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [activeSection, setActiveSection] = useState('home');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedSatellite, setSelectedSatellite] = useState('56731');
  const [visibleSatellites, setVisibleSatellites] = useState(['56731', '56732', '49316']);
  const [visibleStations, setVisibleStations] = useState(['澳科大', '北航杭州', '北航学院路']);
  const [replay, setReplay] = useState(null);

  useEffect(() => {
    Promise.all([
      fetchJSON('/data/satellites.json'),
      fetchJSON('/data/arcs.json'),
      fetchJSON('/data/conflicts.json'),
      fetchJSON('/data/schedule.json'),
      fetchJSON('/data/scenario/satellites.json'),
      fetchJSON('/data/scenario/arcs.json'),
      fetchJSON('/data/scenario/conflicts.json'),
      fetchJSON('/data/scenario/schedule.json'),
    ]).then(async ([satelliteConfig, arcs, conflicts, schedule, scenarioSatellites, scenarioArcs, scenarioConflicts, scenarioSchedule]) => {
      const baselineSatellites = await Promise.all(satelliteConfig.satellites.filter((satellite) => !satellite.scenario).map(enrichSatellite));
      const expansionSatellites = await Promise.all(scenarioSatellites.satellites.map(enrichSatellite));
      setData({
        stations: satelliteConfig.stations,
        satellites: baselineSatellites,
        arcsData: arcs,
        conflictsData: conflicts,
        schedule,
        expansion: {
          satellites: expansionSatellites,
          arcsData: scenarioArcs,
          conflictsData: scenarioConflicts,
          schedule: scenarioSchedule,
        },
      });
    }).catch(setError);
  }, []);

  useEffect(() => {
    if (!data) return;
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) entry.target.classList.add('is-visible'); });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach((element) => revealObserver.observe(element));
    return () => { revealObserver.disconnect(); };
  }, [data]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      document.documentElement.style.setProperty('--scroll-progress', max > 0 ? window.scrollY / max : 0);
      const pass = document.getElementById('passes');
      if (pass) {
        const rect = pass.getBoundingClientRect();
        const progress = Math.max(0, Math.min(1, (window.innerHeight - rect.top) / (rect.height + window.innerHeight)));
        pass.style.setProperty('--pass-progress', progress);
      }
      const readingLine = window.innerHeight * 0.42;
      const current = [...document.querySelectorAll('[data-section]')].find((section) => {
        const rect = section.getBoundingClientRect();
        return rect.top <= readingLine && rect.bottom > readingLine;
      });
      if (current) setActiveSection(current.dataset.section);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, [data]);

  const selectSatellite = useCallback((norad) => {
    setSelectedSatellite(norad);
    setVisibleSatellites((items) => items.includes(norad) ? items : [...items, norad]);
  }, []);

  const replayArc = useCallback((arc) => {
    selectSatellite(arc.norad);
    setReplay({ ...arc, nonce: Date.now() });
  }, [selectSatellite]);

  const baseline = useMemo(() => data ? {
    satellites: data.satellites,
    arcsData: data.arcsData,
    conflictsData: data.conflictsData,
    schedule: data.schedule,
  } : null, [data]);

  if (error) {
    return <div className="fatal-state"><Icon name="conflict" size={32} /><h1>任务数据未能载入</h1><p>{error.message}</p><button className="primary-button" onClick={() => window.location.reload()}>重新载入</button></div>;
  }
  if (!data || !baseline) {
    return <div className="loading-screen"><div className="loading-orbit-large"><i /><i /><i /></div><div className="eyebrow">ORBITAL MISSION CONTROL</div><h1>正在建立地面站链路</h1><p>读取本地轨道、冲突与排班快照…</p><div className="loading-line"><i /></div></div>;
  }

  const days = buildDays(data.arcsData);
  const earthMode = activeSection === 'home' ? 'hero' : activeSection === 'tracking' ? 'tracking' : activeSection === 'passes' ? 'pass' : 'hidden';

  return (
    <div className="app" data-active={activeSection}>
      <div className="scroll-progress"><i /></div>
      <header className="topbar">
        <button className="brand" onClick={() => document.getElementById('home').scrollIntoView({ behavior: 'smooth' })} aria-label="返回首页"><span className="brand-mark"><i /><i /></span><span>ORBITAL<small>MISSION CONTROL</small></span></button>
        <nav aria-label="章节导航">{NAV.map((item) => <button key={item.id} className={activeSection === item.id ? 'active' : ''} onClick={() => document.getElementById(item.id).scrollIntoView({ behavior: 'smooth' })}><span>{item.number}</span>{item.label}</button>)}</nav>
        <div className="topbar-status"><span className="status-dot" /><div><strong>DATA SYNCED</strong><small>{getFreshness(data.arcsData.generated_utc)}</small></div></div>
      </header>

      <EarthScene
        satellites={data.satellites}
        stations={data.stations}
        mode={earthMode}
        paused={paused}
        speed={speed}
        visibleSatellites={visibleSatellites}
        visibleStations={visibleStations}
        selectedSatellite={selectedSatellite}
        replay={replay}
        onSelect={selectSatellite}
      />

      <main>
        <section id="home" className="hero-section" data-section="home">
          <div className="hero-grid page-container">
            <div className="hero-copy">
              <div className="hero-mission-tag"><span>BEIHANG × MUST</span><i />2026 HACKATHON</div>
              <h1>ORBITAL<span>.</span></h1>
              <div className="hero-english">EARTH SATELLITE &amp; GROUND STATION SYSTEM</div>
              <p className="hero-chinese">探索地球轨道与卫星测控调度。</p>
              <button className="primary-button hero-cta" onClick={() => document.getElementById('tracking').scrollIntoView({ behavior: 'smooth' })}><span>ENTER MISSION CONTROL</span><Icon name="arrow" size={18} /></button>
            </div>
            <div className="hero-side-data">
              <div><span>ACTIVE SATELLITES</span><strong>03</strong><small>两校在轨卫星</small></div>
              <div><span>GROUND STATIONS</span><strong>03</strong><small>含 1 座虚拟设站</small></div>
              <div><span>FORECAST WINDOW</span><strong>07</strong><small>天真实弧段快照</small></div>
            </div>
          </div>
          <div className="hero-bottom page-container">
            <div className="hero-satellite-key">{data.satellites.map((satellite) => <button key={satellite.norad} onClick={() => selectSatellite(satellite.norad)} style={{ '--sat-color': satelliteColor(satellite.norad) }}><i />{satellite.name_cn}</button>)}</div>
            <button className="scroll-cue" onClick={() => document.getElementById('tracking').scrollIntoView({ behavior: 'smooth' })}><span>SCROLL TO EXPLORE</span><Icon name="arrow" size={16} /></button>
          </div>
        </section>

        <LiveDashboard
          satellites={data.satellites}
          stations={data.stations}
          selectedSatellite={selectedSatellite}
          onSelect={selectSatellite}
          paused={paused}
          onPausedChange={setPaused}
          speed={speed}
          onSpeedChange={setSpeed}
          visibleSatellites={visibleSatellites}
          onVisibleSatellitesChange={setVisibleSatellites}
          visibleStations={visibleStations}
          onVisibleStationsChange={setVisibleStations}
        />

        <PassTimeline arcsData={data.arcsData} days={days} satellites={data.satellites} stations={data.stations} replay={replay} onReplay={replayArc} />
        <ConflictPanel conflictsData={data.conflictsData} arcsData={data.arcsData} schedule={data.schedule} />
        <SchedulingPanel baseline={baseline} expansion={data.expansion} stations={data.stations} />
        <AIInsight baseline={baseline} expansion={data.expansion} />
      </main>

      <footer className="footer page-container">
        <div className="footer-brand"><span className="brand-mark"><i /><i /></span><div><strong>ORBITAL</strong><span>Science data. Visual narrative. Better scheduling.</span></div></div>
        <div className="footer-meta"><span>TLE / SGP4 · 本地 JSON 快照 · UTC+8</span><span>北航 × 澳科启航黑客松 2026</span><span>数据计算 {formatFullUTC(data.schedule.generated_utc)}</span></div>
      </footer>
    </div>
  );
}
