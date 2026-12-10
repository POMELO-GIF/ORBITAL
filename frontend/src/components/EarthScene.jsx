import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import Icon from './Icon.jsx';
import { satelliteColor } from '../data.js';

const EARTH_RADIUS = 2.35;

function latLonToVector(lat, lon, radius) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lon + 180) * Math.PI / 180;
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.12, 'rgba(255,255,255,.9)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,.28)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function makeSatellite(color) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.09, 0.12),
    new THREE.MeshStandardMaterial({ color: '#dce8ee', metalness: 0.75, roughness: 0.28 }),
  );
  const panelMaterial = new THREE.MeshStandardMaterial({
    color: '#1b5f91', emissive: color, emissiveIntensity: 0.18, metalness: 0.55, roughness: 0.35,
  });
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.006, 0.09), panelMaterial);
  const right = left.clone();
  left.position.x = -0.15;
  right.position.x = 0.15;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  glow.scale.setScalar(0.38);
  const selection = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.006, 8, 48),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }),
  );
  selection.visible = false;
  const hit = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 12),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  );
  group.add(body, left, right, glow, selection, hit);
  group.userData = { selection, glow };
  return group;
}

function makeStation(station) {
  const group = new THREE.Group();
  const position = latLonToVector(station.lat, station.lon, EARTH_RADIUS + 0.018);
  group.position.copy(position);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), position.clone().normalize());
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.025, 12, 12),
    new THREE.MeshBasicMaterial({ color: station.virtual ? '#ffcf70' : '#6ee7ff' }),
  );
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.065, 0.075, 40),
    new THREE.MeshBasicMaterial({ color: station.virtual ? '#ffcf70' : '#6ee7ff', side: THREE.DoubleSide, transparent: true, opacity: 0.8 }),
  );
  const coverage = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.165, 48),
    new THREE.MeshBasicMaterial({ color: station.virtual ? '#ffcf70' : '#6ee7ff', side: THREE.DoubleSide, transparent: true, opacity: 0.28 }),
  );
  group.add(dot, ring, coverage);
  group.userData.coverage = coverage;
  return group;
}

export default function EarthScene({
  satellites, stations, mode = 'hero', paused = false, speed = 1,
  visibleSatellites = [], visibleStations = [], selectedSatellite = null, replay = null, onSelect,
}) {
  const mountRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const liveRef = useRef({});
  liveRef.current = {
    paused, speed, visibleSatellites: new Set(visibleSatellites), visibleStations: new Set(visibleStations),
    selectedSatellite, replay,
  };

  useEffect(() => {
    const mount = mountRef.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 100);
    camera.position.set(0, 0.1, 8.3);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    mount.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight('#6688aa', 0.65);
    const sun = new THREE.DirectionalLight('#fff3df', 3.2);
    sun.position.set(-5, 3, 5);
    scene.add(ambient, sun);

    const world = new THREE.Group();
    scene.add(world);
    const earthGroup = new THREE.Group();
    world.add(earthGroup);

    const textureLoader = new THREE.TextureLoader();
    const dayTexture = textureLoader.load('/assets/earth-day.jpg');
    dayTexture.colorSpace = THREE.SRGBColorSpace;
    dayTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const nightTexture = textureLoader.load('/assets/earth-night.png');
    nightTexture.colorSpace = THREE.SRGBColorSpace;
    const specTexture = textureLoader.load('/assets/earth-specular.jpg');
    const cloudTexture = textureLoader.load('/assets/earth-clouds.png');

    const earthMaterial = new THREE.ShaderMaterial({
      uniforms: {
        dayMap: { value: dayTexture },
        nightMap: { value: nightTexture },
        specMap: { value: specTexture },
        sunDirection: { value: new THREE.Vector3(-0.55, 0.32, 0.78).normalize() },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPosition;
        void main() {
          vUv = uv;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D dayMap;
        uniform sampler2D nightMap;
        uniform sampler2D specMap;
        uniform vec3 sunDirection;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPosition;
        void main() {
          vec3 normal = normalize(vWorldNormal);
          float light = dot(normal, normalize(sunDirection));
          float daylight = smoothstep(-0.18, 0.28, light);
          vec3 day = texture2D(dayMap, vUv).rgb;
          vec3 night = texture2D(nightMap, vUv).rgb;
          float ocean = texture2D(specMap, vUv).r;
          vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
          vec3 halfDirection = normalize(normalize(sunDirection) + viewDirection);
          float specular = pow(max(dot(normal, halfDirection), 0.0), 42.0) * ocean * daylight;
          vec3 color = mix(night * vec3(1.25, 1.05, 0.72), day * (0.38 + daylight * 0.82), daylight);
          color += vec3(0.42, 0.67, 0.92) * specular * 0.7;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    const earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, 96, 64), earthMaterial);
    earth.rotation.y = -1.4;
    earthGroup.add(earth);

    const clouds = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS + 0.018, 72, 48),
      new THREE.MeshPhongMaterial({ map: cloudTexture, transparent: true, opacity: 0.23, depthWrite: false, color: '#ffffff' }),
    );
    clouds.rotation.y = -1.4;
    earthGroup.add(clouds);

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS * 1.045, 72, 48),
      new THREE.ShaderMaterial({
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vPosition;
          void main() {
            vNormal = normalize(normalMatrix * normal);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vPosition = mvPosition.xyz;
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: `
          varying vec3 vNormal;
          varying vec3 vPosition;
          void main() {
            float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(-vPosition)), 0.0), 3.2);
            gl_FragColor = vec4(0.18, 0.56, 0.95, rim * 0.48);
          }
        `,
        side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    earthGroup.add(atmosphere);

    const gridMaterial = new THREE.LineBasicMaterial({ color: '#6fb8d8', transparent: true, opacity: 0.075 });
    for (let lat = -60; lat <= 60; lat += 30) {
      const points = Array.from({ length: 129 }, (_, index) => latLonToVector(lat, index * 360 / 128, EARTH_RADIUS + 0.025));
      earthGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
    }
    for (let lon = 0; lon < 360; lon += 30) {
      const points = Array.from({ length: 65 }, (_, index) => latLonToVector(index * 180 / 64 - 90, lon, EARTH_RADIUS + 0.025));
      earthGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
    }

    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(1800 * 3);
    for (let index = 0; index < 1800; index++) {
      const radius = 18 + Math.random() * 30;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      starPositions[index * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      starPositions[index * 3 + 2] = radius * Math.cos(phi);
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: '#a8c9e5', size: 0.035, transparent: true, opacity: 0.65 }));
    scene.add(stars);

    const stationGroups = new Map();
    stations.forEach((station) => {
      const group = makeStation(station);
      stationGroups.set(station.name, group);
      earthGroup.add(group);
    });

    const satelliteObjects = new Map();
    satellites.forEach((satellite, index) => {
      const color = satelliteColor(satellite.norad);
      const radius = 3.0 + index * 0.28;
      const inclination = THREE.MathUtils.degToRad(satellite.incl_deg);
      const orbitGroup = new THREE.Group();
      const points = Array.from({ length: 257 }, (_, pointIndex) => {
        const angle = pointIndex / 256 * Math.PI * 2;
        return new THREE.Vector3(
          radius * Math.cos(angle),
          radius * Math.sin(angle) * Math.cos(inclination),
          radius * Math.sin(angle) * Math.sin(inclination),
        );
      });
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35 }),
      );
      orbitGroup.add(line);
      const model = makeSatellite(color);
      model.traverse((child) => { child.userData.norad = satellite.norad; });
      orbitGroup.add(model);
      world.add(orbitGroup);
      satelliteObjects.set(satellite.norad, { model, orbitGroup, line, radius, inclination, offset: index * 2.15, angle: index * 1.9 });
    });

    const replayLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({ color: '#65e6b4', dashSize: 0.08, gapSize: 0.05, transparent: true, opacity: 0.9 }),
    );
    replayLine.visible = false;
    scene.add(replayLine);

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let hoveredId = null;
    let dragging = false;
    let dragStart = null;
    let rotationTarget = { x: 0, y: 0 };
    let elapsed = 0;
    let replayStart = null;
    let lastReplayKey = null;
    let frame = 0;
    let previousTime = performance.now();
    let disposed = false;

    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();

    const updatePointer = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      setPointer({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    };

    const onPointerMove = (event) => {
      updatePointer(event);
      if (dragging && dragStart) {
        rotationTarget.y += (event.clientX - dragStart.x) * 0.004;
        rotationTarget.x = THREE.MathUtils.clamp(rotationTarget.x + (event.clientY - dragStart.y) * 0.002, -0.28, 0.28);
        dragStart = { x: event.clientX, y: event.clientY };
        return;
      }
      raycaster.setFromCamera(mouse, camera);
      const targets = [...satelliteObjects.values()].filter(({ model }) => model.visible).map(({ model }) => model);
      const intersections = raycaster.intersectObjects(targets, true);
      const nextId = intersections[0]?.object.userData.norad || null;
      if (nextId !== hoveredId) {
        hoveredId = nextId;
        setHovered(nextId);
        renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';
      }
    };
    const onPointerDown = (event) => {
      if (event.button !== 0) return;
      dragging = true;
      dragStart = { x: event.clientX, y: event.clientY };
      renderer.domElement.setPointerCapture(event.pointerId);
      renderer.domElement.style.cursor = 'grabbing';
    };
    const onPointerUp = (event) => {
      if (hoveredId) onSelect?.(hoveredId);
      dragging = false;
      dragStart = null;
      renderer.domElement.style.cursor = hoveredId ? 'pointer' : 'grab';
      if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
    };
    const onPointerLeave = () => {
      if (!dragging) {
        hoveredId = null;
        setHovered(null);
      }
    };
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const animate = (now) => {
      if (disposed) return;
      frame = requestAnimationFrame(animate);
      const delta = Math.min((now - previousTime) / 1000, 0.05);
      previousTime = now;
      const live = liveRef.current;
      if (!live.paused && !hoveredId) elapsed += delta * live.speed;
      earth.rotation.y += live.paused ? 0 : delta * 0.018 * live.speed;
      clouds.rotation.y += live.paused ? 0 : delta * 0.024 * live.speed;
      stars.rotation.y += delta * 0.0015;
      world.rotation.x += (rotationTarget.x - world.rotation.x) * 0.08;
      world.rotation.y += (rotationTarget.y - world.rotation.y) * 0.08;

      const targetScale = live.mode === 'tracking' ? 0.92 : 1;
      const targetY = live.mode === 'hero' ? -0.58 : live.mode === 'tracking' ? 0.02 : 0;
      world.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.055);
      world.position.y += (targetY - world.position.y) * 0.055;

      stationGroups.forEach((group, name) => {
        group.visible = live.visibleStations.has(name);
        if (group.visible) {
          const pulse = 1 + Math.sin(elapsed * 2.4) * 0.14;
          group.userData.coverage.scale.setScalar(pulse);
        }
      });

      const replayKey = live.replay ? `${live.replay.arcId}-${live.replay.nonce}` : null;
      if (replayKey !== lastReplayKey) {
        lastReplayKey = replayKey;
        replayStart = replayKey ? now : null;
        replayLine.visible = Boolean(replayKey);
      }

      satelliteObjects.forEach((object, norad) => {
        const visible = live.visibleSatellites.has(norad);
        object.model.visible = visible;
        object.line.visible = visible;
        const isSelected = live.selectedSatellite === norad || hoveredId === norad;
        object.model.userData.selection.visible = isSelected;
        object.model.userData.selection.lookAt(camera.position);
        object.model.scale.setScalar(isSelected ? 1.35 : 1);
        object.line.material.opacity = isSelected ? 0.85 : 0.28;

        if (replayKey && live.replay?.norad === norad) {
          const station = stationGroups.get(live.replay.station);
          if (station) {
            earthGroup.updateMatrixWorld(true);
            const stationPosition = station.getWorldPosition(new THREE.Vector3());
            const direction = stationPosition.clone().normalize();
            const lift = 0.85 + Math.sin((now - replayStart) * 0.0015) * 0.12;
            const satellitePosition = direction.multiplyScalar(EARTH_RADIUS + lift);
            object.model.position.copy(satellitePosition);
            replayLine.geometry.setFromPoints([stationPosition, satellitePosition]);
            replayLine.computeLineDistances();
          }
        } else {
          object.angle += live.paused || hoveredId === norad ? 0 : delta * live.speed * (0.22 - object.radius * 0.012);
          object.model.position.set(
            object.radius * Math.cos(object.angle),
            object.radius * Math.sin(object.angle) * Math.cos(object.inclination),
            object.radius * Math.sin(object.angle) * Math.sin(object.inclination),
          );
        }
      });

      if (replayStart && now - replayStart > 7000) {
        replayStart = null;
        replayLine.visible = false;
      }
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(animate);
    setReady(true);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      scene.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      });
      [dayTexture, nightTexture, specTexture, cloudTexture].forEach((texture) => texture.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [satellites, stations, onSelect]);

  const hoveredSatellite = satellites.find((satellite) => satellite.norad === hovered);

  return (
    <div className={`earth-shell earth-${mode} ${ready ? 'is-ready' : ''}`} ref={mountRef} aria-label="交互式三维地球与卫星轨道模拟">
      <div className="earth-vignette" />
      {!ready && <div className="earth-loading"><span className="loader-orbit" />INITIALIZING ORBIT</div>}
      {hoveredSatellite && (
        <div className="satellite-tooltip glass-panel" style={{ left: pointer.x + 18, top: pointer.y + 18 }}>
          <div className="eyebrow"><span className="status-dot" />SATELLITE LOCK</div>
          <strong>{hoveredSatellite.name_cn}</strong>
          <span className="tooltip-sub">NORAD {hoveredSatellite.norad} · {hoveredSatellite.school}</span>
          <div className="tooltip-grid">
            <span>高度<strong>{hoveredSatellite.live_alt_km?.toFixed(1) || hoveredSatellite.alt_km.toFixed(1)} km</strong></span>
            <span>倾角<strong>{hoveredSatellite.incl_deg.toFixed(2)}°</strong></span>
            <span>速度<strong>{hoveredSatellite.live_speed_km_s?.toFixed(2) || '—'} km/s</strong></span>
            <span>状态<strong className="text-cyan">运行中</strong></span>
          </div>
          <small>名称依据发射批次映射 · 位置为可视化模拟</small>
        </div>
      )}
      {replay && (
        <div className="replay-badge glass-panel">
          <Icon name="target" size={16} />
          <span>PASS REPLAY</span>
          <strong>{replay.satellite} → {replay.station}</strong>
        </div>
      )}
      <div className="earth-disclaimer"><Icon name="info" size={13} />轨道场景为可视化模拟，统计指标来自项目计算数据</div>
    </div>
  );
}
