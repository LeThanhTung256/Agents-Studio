// Theo dõi % gói (5 giờ / 7 ngày) từ rate_limit_event (nguồn chính) và hàm usage thử nghiệm (làm mới).
import { EventEmitter } from 'node:events';

export class UsageMonitor extends EventEmitter {
  constructor() { super(); this.plan = { fiveHour: null, sevenDay: null, subscription: null, source: null, updatedAt: null }; }
  _set(patch, source) {
    this.plan = { ...this.plan, ...patch, source, updatedAt: Date.now() };
    this.emit('update', this.plan);
  }
  fromRateLimitEvent(info) {
    const w = info?.unifiedWindows ?? {};
    const conv = (x) => (x ? { pct: Math.round((x.utilization ?? 0) * 1000) / 10, resetsAt: x.resetsAt ? new Date(x.resetsAt * 1000).toISOString() : null, status: x.status } : null);
    const patch = {};
    if (w.five_hour) patch.fiveHour = conv(w.five_hour);
    if (w.seven_day) patch.sevenDay = conv(w.seven_day);
    if (!w.five_hour && info?.rateLimitType === 'five_hour') patch.fiveHour = conv({ utilization: info.utilization, resetsAt: info.resetsAt, status: info.status });
    if (Object.keys(patch).length) this._set(patch, 'rate_limit_event');
  }
  fromUsageApi(u) {
    if (!u) return;
    const rl = u.rate_limits;
    const conv = (x) => (x ? { pct: x.utilization ?? null, resetsAt: x.resets_at ?? null } : null);
    this._set({
      subscription: u.subscription_type ?? this.plan.subscription,
      available: u.rate_limits_available,
      fiveHour: rl ? conv(rl.five_hour) : this.plan.fiveHour,
      sevenDay: rl ? conv(rl.seven_day) : this.plan.sevenDay,
    }, 'usage_api');
  }
}
