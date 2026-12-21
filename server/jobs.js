// Short-lived jobs that are executed in the browser workbench (runtime screenshot/print etc.).
function makeId(prefix = 'job') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export class JobQueue {
  constructor() {
    this.jobs = new Map();
    this.waiters = new Map();
  }

  cleanup() {
    const cutoff = Date.now() - 15 * 60_000;
    for (const [id, job] of this.jobs) {
      if (job.updatedAt < cutoff) this.jobs.delete(id);
    }
  }

  create(type, args = {}, sessionId = '') {
    this.cleanup();
    const now = Date.now();
    const job = {
      id: makeId(),
      type: String(type || 'print'),
      args: args && typeof args === 'object' ? args : {},
      sessionId: String(sessionId || '').trim(),
      status: 'pending',
      result: null,
      error: '',
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    return job;
  }

  get(id) {
    return this.jobs.get(String(id || '')) || null;
  }

  requireScoped(id, sessionId = '') {
    const job = this.get(id);
    if (!job) throw new Error('任务不存在或已过期');
    if (String(job.sessionId || '') !== String(sessionId || '').trim()) {
      throw new Error('任务不属于当前会话');
    }
    return job;
  }

  listPending(sessionId = '') {
    this.cleanup();
    const scope = String(sessionId || '').trim();
    return [...this.jobs.values()]
      .filter(
        (job) =>
          String(job.sessionId || '') === scope &&
          (job.status === 'pending' || job.status === 'running')
      )
      .map((job) => ({
        id: job.id,
        type: job.type,
        args: job.args,
        status: job.status,
        createdAt: job.createdAt,
      }));
  }

  complete(id, { ok = true, result = null, error = '' } = {}) {
    const job = this.get(id);
    if (!job) throw new Error('任务不存在或已过期');
    job.status = ok ? 'done' : 'error';
    job.result = ok ? result : null;
    job.error = ok ? '' : String(error || '任务执行失败');
    job.updatedAt = Date.now();
    const waiter = this.waiters.get(job.id);
    if (waiter) {
      this.waiters.delete(job.id);
      clearTimeout(waiter.timer);
      if (ok) waiter.resolve({ ok: true, result: job.result, job });
      else waiter.reject(new Error(job.error));
    }
    return job;
  }

  wait(id, timeoutMs = 90_000) {
    const job = this.get(id);
    if (!job) return Promise.reject(new Error('任务不存在或已过期'));
    if (job.status === 'done') return Promise.resolve({ ok: true, result: job.result, job });
    if (job.status === 'error') return Promise.reject(new Error(job.error || '任务执行失败'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(job.id);
        if (job.status === 'pending' || job.status === 'running') job.status = 'error';
        reject(new Error('等待工作台响应超时，请确认 ArcGIS 工作台已打开'));
      }, timeoutMs);
      this.waiters.set(job.id, { resolve, reject, timer });
    });
  }
}
