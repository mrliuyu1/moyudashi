import { useEffect, useState, type FormEvent } from 'react';

type ExperienceEvent = { id: string; name: string; bonusPercent: number; startsAt: string; endsAt: string; status: string };
type EventState = { items: ExperienceEvent[]; activeBasisPoints: number; multiplier: number; serverTime: string };
async function experienceRequest(path: string, method = 'GET', body?: unknown): Promise<EventState> {
  const response = await fetch(path, {
    method, credentials: 'include', headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.error?.message ?? '操作失败，请稍后重试。');
  return result;
}
const eventTime = (value: string) => new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hourCycle: 'h23' });

export default function AdminExperienceEventsTab() {
  const [data, setData] = useState<EventState | null>(null);
  const [name, setName] = useState('活动经验加成');
  const [percent, setPercent] = useState('50');
  const [hours, setHours] = useState('4');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let disposed = false;
    const refresh = () => {
      experienceRequest('/api/admin/experience-events').then(value => { if (!disposed) { setData(value); setError(''); } })
        .catch(reason => { if (!disposed) setError(reason instanceof Error ? reason.message : '读取失败，请重试。'); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { disposed = true; window.removeEventListener('focus', refresh); };
  }, [revision]);
  useEffect(() => {
    if (!data) return;
    const serverNow = Date.parse(data.serverTime);
    const boundaries = data.items.flatMap(item => [Date.parse(item.startsAt), Date.parse(item.endsAt)]).filter(value => value > serverNow);
    if (!boundaries.length) return;
    const timer = window.setTimeout(() => setRevision(value => value + 1), Math.min(2147483647, Math.max(250, Math.min(...boundaries) - serverNow + 250)));
    return () => window.clearTimeout(timer);
  }, [data]);
  async function create(event: FormEvent) {
    event.preventDefault();
    setPending(true); setError(''); setNotice('');
    try {
      setData(await experienceRequest('/api/admin/experience-events', 'POST', { name, bonusPercent: Number(percent), durationHours: Number(hours) }));
      setNotice('活动经验加成已开启。');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '开启失败，请重试。'); }
    finally { setPending(false); }
  }
  async function revoke(id: string) {
    setPending(true); setError(''); setNotice('');
    try { setData(await experienceRequest(`/api/admin/experience-events/${encodeURIComponent(id)}`, 'DELETE')); setNotice('活动经验加成已撤销。'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '撤销失败，请重试。'); }
    finally { setPending(false); }
  }
  return <div className="admin-panels admin-experience-events">
    <section className="admin-panel">
      <h3>活动经验加成</h3>
      <p>多项活动加成先相加，活动倍率再与商店、天气等经验分区相乘。</p>
      <div className="admin-grid" style={{ margin: '14px 0' }}>
        <div className="admin-stat"><span>当前活动加成</span><b className="mono">+{((data?.activeBasisPoints ?? 0) / 100).toLocaleString('zh-CN')}%</b></div>
        <div className="admin-stat"><span>活动倍率</span><b className="mono">×{(data?.multiplier ?? 1).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</b></div>
      </div>
      <form className="admin-toolbar" onSubmit={create}>
        <label>活动名称 <input aria-label="活动名称" style={{ width: 180 }} required maxLength={60} value={name} disabled={pending} onChange={event => setName(event.target.value)} /></label>
        <label>经验加成（%） <input aria-label="活动经验加成百分比" type="number" required min={0.01} max={10000} step={0.01} value={percent} disabled={pending} onChange={event => setPercent(event.target.value)} /></label>
        <label>持续时间（小时） <input aria-label="活动持续小时数" type="number" required min={1 / 60} max={720} step="any" value={hours} disabled={pending} onChange={event => setHours(event.target.value)} /></label>
        <button className="primary-button" type="submit" disabled={pending}>{pending ? '处理中…' : '开启活动'}</button>
      </form>
      <p>填写 50 表示经验 +50%；0.5 小时表示 30 分钟。开启后立即生效，到期自动结束。</p>
      {error && <p className="operation-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
    <section className="admin-panel">
      <div className="admin-toolbar"><h3 style={{ marginRight: 'auto' }}>当前活动</h3><button className="secondary-button" type="button" disabled={pending} onClick={() => setRevision(value => value + 1)}>刷新列表</button></div>
      {!data ? <p>正在读取活动经验设置…</p> : data.items.length === 0 ? <p>当前没有活动经验加成。</p> : <div className="admin-table-wrap">
        <table className="admin-table"><thead><tr><th>活动</th><th>经验加成</th><th>开始时间（北京时间）</th><th>结束时间（北京时间）</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>{data.items.map(item => <tr key={item.id}><td>{item.name}</td><td className="mono">+{item.bonusPercent.toLocaleString('zh-CN')}%</td><td>{eventTime(item.startsAt)}</td><td>{eventTime(item.endsAt)}</td><td>{item.status === 'active' ? '生效中' : '等待生效'}</td><td><button className="danger-button" type="button" disabled={pending} onClick={() => revoke(item.id)}>撤销</button></td></tr>)}</tbody>
        </table>
      </div>}
    </section>
  </div>;
}
