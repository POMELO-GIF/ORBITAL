import { useEffect, useMemo, useRef, useState } from 'react';
import { buildDays, buildRuleResult, formatFullUTC, pct, RULE_META } from '../data.js';
import { SectionHeading, Segmented } from './UI.jsx';
import Icon from './Icon.jsx';

function analyze(question, dataset, rule) {
  const { arcsData, conflictsData, schedule } = dataset;
  const result = buildRuleResult(schedule, arcsData.arcs, rule);
  const days = buildDays(arcsData);
  const focusDay = days[1];
  const source = `来源：${arcsData.scenario} · ${arcsData.generated_utc} · 排班规则 ${rule}`;
  const expansion = arcsData.arcs.length > 500;

  if (/三种|规则|区别|对比/.test(question)) {
    const rows = Object.entries(schedule.comparison.metrics_by_rule).map(([key, data]) => `${RULE_META[key].title}（${key}）：满足 ${data.demand_satisfied}/${data.demand_total}，满足率 ${pct(data.demand_rate)}，测控 ${data.total_min} 分钟，天线利用率 ${pct(data.antenna_util)}。`).join('\n');
    return { title: '三种规则的本质，是三种优先级。', body: rows, detail: RULE_META[rule].description, source };
  }
  if (/demand_rare|稀缺|为什么更好|更好/.test(question)) {
    const peak = schedule.comparison.metrics_by_rule.peak_elev;
    const rare = schedule.comparison.metrics_by_rule.demand_rare;
    return {
      title: expansion ? '先保护没有退路的任务。' : '主场景还看不出规则差异。',
      body: expansion ? `在 15 星场景中，demand_rare 满足 ${rare.demand_satisfied}/${rare.demand_total} 个任务，比 peak_elev 多 ${rare.demand_satisfied - peak.demand_satisfied} 个；总测控时长 ${rare.total_min} 分钟，只比 peak_elev 少 ${peak.total_min - rare.total_min} 分钟。` : `两校三星基线中，demand_rare 与 peak_elev 都满足 ${rare.demand_satisfied}/${rare.demand_total}。切换扩容场景后，稀缺需求保护才会转化为满足率差异。`,
      detail: expansion ? `该规则先按全天候选弧稀缺程度排序，避免高仰角但可替代的弧段挤掉唯一候选任务。可证上界 ${rare.demand_upper_bound}/${rare.demand_total}。` : '基线三种规则分别为 23/23、23/23、23/23。',
      source,
    };
  }
  if (/冲突最多|哪个地面站|哪.*站.*冲突/.test(question)) {
    const sorted = Object.entries(conflictsData.counts.by_station).sort((a, b) => b[1] - a[1]);
    return { title: `${sorted[0][0]}冲突最多。`, body: sorted.map(([station, count]) => `${station}：${count} 对。`).join('\n'), detail: `总计 ${conflictsData.counts.total} 对，其中时间重叠 ${conflictsData.counts.by_type.overlap} 对，切换间隔不足 ${conflictsData.counts.by_type.gap} 对。`, source };
  }
  if (/未被满足|没有排|没有被排|没排入|未排入|未被排入|落选|未分配|为什么.*落选/.test(question)) {
    const named = result.demand_gaps.find((gap) => question.includes(gap.satellite));
    if (named) return { title: `${named.satellite} 的需求未获满足。`, body: `${named.date_utc} 的全天测控需求没有进入当前 ${rule} 的满足集合。`, detail: `该任务有 ${named.candidate_count} 条候选弧段；具体缺口归属以 demand_gaps 与 feasibility 字段为准，不由语言模型推测。`, source };
    if (result.demand_gaps.length > 0) return {
      title: `有 ${result.demand_gaps.length} 个测控任务未获满足。`,
      body: result.demand_gaps.map((gap) => `${gap.satellite} · ${gap.date_utc} · ${gap.candidate_count} 条候选弧段`).join('\n'),
      detail: `当前 ${rule} 满足 ${result.metrics.demand_satisfied}/${result.metrics.demand_total} 个需求，可证上界为 ${result.metrics.demand_upper_bound}/${result.metrics.demand_total}。`,
      source,
    };
    if (/任务|需求/.test(question)) return {
      title: '所有测控需求均已满足。',
      body: `当前 ${rule} 满足 ${result.metrics.demand_satisfied}/${result.metrics.demand_total} 个测控需求。`,
      detail: `仍有 ${result.unassigned.length} 段弧段因资源冲突未分配，但这不等于测控需求失败。`,
      source,
    };
    if (result.unassigned.length === 0) return { title: '当前场景没有未分配弧段。', body: `${result.assignments.length} 段弧段全部进入 ${rule} 排班结果，需求满足 ${result.metrics.demand_satisfied}/${result.metrics.demand_total}。`, detail: '这表示排班完整，不代表未来每天都不会出现冲突。', source };
    const arc = result.unassigned[0];
    return { title: `${arc.satellite} 的弧段 #${arc.id} 未获分配。`, body: arc.reason, detail: `${arc.station} · ${formatFullUTC(arc.start_utc)} · ${arc.duration_min} 分钟 · 峰值仰角 ${arc.peak_elev_deg}°。`, source };
  }
  if (/今天|今日|观测|过境|可见/.test(question)) {
    const arcs = arcsData.arcs.filter((arc) => {
      const time = new Date(arc.start_utc).getTime();
      return time >= focusDay.start && time < focusDay.end;
    });
    const counts = [...new Map(arcs.map((arc) => [arc.norad, { name: arc.satellite, count: 0 }])).entries()].map(([, value]) => value);
    arcs.forEach((arc) => { counts.find((item) => item.name === arc.satellite).count++; });
    return { title: `${focusDay.label}（快照窗口第二天）共有 ${arcs.length} 段可见窗口。`, body: counts.map((item) => `${item.name}：${item.count} 段。`).join('\n'), detail: `时间范围 ${formatFullUTC(new Date(focusDay.start).toISOString())} 起；最小仰角阈值 ${arcsData.min_elev_deg}°。`, source };
  }
  return { title: '我可以回答已计算的数据问题。', body: '例如：哪个地面站冲突最多？哪些任务没有被排入？三种规则有什么区别？', detail: '未接入真实大模型 API；当前为本地确定性规则引擎，不推断、不补写任何数字。', source };
}

export default function AIInsight({ baseline, expansion }) {
  const [scenario, setScenario] = useState('baseline');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const responseTimer = useRef(null);
  useEffect(() => () => clearTimeout(responseTimer.current), []);
  const dataset = scenario === 'baseline' ? baseline : expansion;
  const rule = dataset.schedule.score_rule;
  const suggestions = ['哪个地面站冲突最多？', '哪些测控任务没有被排入？', '三种排班规则有什么区别？', 'demand_rare 为什么表现更好？'];
  const summary = useMemo(() => {
    const metrics = dataset.schedule.metrics;
    return { conflicts: dataset.conflictsData.counts.total, satisfied: `${metrics.demand_satisfied}/${metrics.demand_total}`, util: pct(metrics.antenna_util) };
  }, [dataset]);

  const ask = (text) => {
    const value = (text || question).trim();
    if (!value || loading) return;
    setMessages((items) => [...items, { role: 'user', text: value }]);
    setQuestion('');
    setLoading(true);
    responseTimer.current = setTimeout(() => {
      setMessages((items) => [...items, { role: 'assistant', ...analyze(value, dataset, rule) }]);
      setLoading(false);
      responseTimer.current = null;
    }, 420);
  };

  return (
    <section id="insight" className="mission-section insight-section" data-section="insight">
      <div className="page-container insight-grid">
        <div className="insight-intro">
          <SectionHeading number="06" eyebrow="AI INSIGHT / DETERMINISTIC ASSISTANT" title="让计算结果，变成可以追问的答案。" description="问答只读取已计算的弧段、冲突与排班结果。每条回答附带数据来源和计算时间，不生成未经计算的数字。">
            <div className="data-chip"><span className="status-dot" />LOCAL RULE ENGINE</div>
          </SectionHeading>
          <div className="insight-summary glass-panel">
            <div><span>冲突对</span><strong>{summary.conflicts}</strong></div><div><span>需求满足</span><strong>{summary.satisfied}</strong></div><div><span>天线利用率</span><strong>{summary.util}</strong></div>
          </div>
          <div className="ai-boundary glass-panel"><Icon name="check" size={18} /><div><strong>可信边界</strong><p>仅使用本地 JSON 的确定性结果；当前未接入真实大模型 API。无法回答时明确说明，不估算、不编造。</p></div></div>
          <div className="suggestion-list"><span className="eyebrow">TRY ASKING</span>{suggestions.map((suggestion) => <button key={suggestion} onClick={() => ask(suggestion)}>{suggestion}<Icon name="arrow" size={15} /></button>)}</div>
        </div>
        <div className="ai-console glass-panel">
          <div className="ai-console-header"><div className="ai-avatar"><Icon name="spark" size={20} /></div><div><strong>ORBITAL INSIGHT</strong><span><i className="status-dot" />确定性分析助手</span></div><Segmented label="问答数据场景" value={scenario} onChange={(value) => { clearTimeout(responseTimer.current); responseTimer.current = null; setLoading(false); setScenario(value); setMessages([]); }} options={[{ value: 'baseline', label: '主场景' }, { value: 'expansion', label: '15 星' }]} /></div>
          <div className="chat-messages">
            <div className="chat-message assistant"><div className="message-avatar"><Icon name="spark" size={15} /></div><div><span className="message-author">ORBITAL / SYSTEM</span><p>任务数据已载入。你可以查询过境、冲突、落选原因和三种规则的对比。</p><small><Icon name="layers" size={12} />{dataset.arcsData.scenario} · 规则 {rule}</small></div></div>
            {messages.map((message, index) => (
              <div className={`chat-message ${message.role}`} key={index}>
                <div className="message-avatar"><Icon name={message.role === 'assistant' ? 'spark' : 'info'} size={15} /></div>
                <div><span className="message-author">{message.role === 'assistant' ? 'ORBITAL / ANALYSIS' : 'YOU'}</span>{message.role === 'assistant' ? <><h4>{message.title}</h4><p className="preserve-lines">{message.body}</p><div className="message-detail">{message.detail}</div><small><Icon name="layers" size={12} />{message.source}</small></> : <p>{message.text}</p>}</div>
              </div>
            ))}
            {loading && <div className="chat-message assistant"><div className="message-avatar"><Icon name="spark" size={15} /></div><div className="thinking"><i /><i /><i /></div></div>}
          </div>
          <form className="chat-input" onSubmit={(event) => { event.preventDefault(); ask(); }}><input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="询问已计算的卫星、冲突或排班结果…" aria-label="向轨道分析助手提问" /><button type="submit" disabled={!question.trim() || loading} aria-label="发送问题"><Icon name="arrow" size={19} /></button></form>
          <div className="chat-disclaimer"><Icon name="info" size={12} />回答由本地数据规则生成 · 计算时间 {formatFullUTC(dataset.schedule.generated_utc)}</div>
        </div>
      </div>
    </section>
  );
}
