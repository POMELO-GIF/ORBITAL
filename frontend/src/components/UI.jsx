import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

export function SectionHeading({ number, eyebrow, title, description, children }) {
  return (
    <div className="section-heading reveal">
      <div className="section-number">{number}</div>
      <div className="section-heading-copy">
        <div className="eyebrow">{eyebrow}</div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="section-heading-actions">{children}</div>}
    </div>
  );
}

export function Metric({ label, value, suffix, note, accent = false, icon }) {
  return (
    <div className={`metric glass-panel ${accent ? 'metric-accent' : ''}`}>
      <div className="metric-label">{icon && <Icon name={icon} size={15} />}{label}</div>
      <div className="metric-value">{value}<span>{suffix}</span></div>
      {note && <div className="metric-note">{note}</div>}
    </div>
  );
}

export function CountUp({ value, decimals = 0, suffix = '' }) {
  const [display, setDisplay] = useState(0);
  const previous = useRef(0);
  useEffect(() => {
    const from = previous.current;
    const started = performance.now();
    let timer;
    const animate = (now) => {
      const progress = Math.min(1, (now - started) / 850);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (value - from) * eased);
      if (progress < 1) timer = setTimeout(() => animate(performance.now()), 32);
      else previous.current = value;
    };
    timer = setTimeout(() => animate(performance.now()), 32);
    return () => clearTimeout(timer);
  }, [value]);
  return <>{display.toFixed(decimals)}{suffix}</>;
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} className={value === option.value ? 'active' : ''} onClick={() => onChange(option.value)} aria-pressed={value === option.value}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function SelectControl({ value, onChange, options, label }) {
  return (
    <label className="select-control">
      <Icon name="filter" size={15} />
      <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

export function EmptyState({ title, description }) {
  return (
    <div className="empty-state">
      <Icon name="layers" size={28} />
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}
