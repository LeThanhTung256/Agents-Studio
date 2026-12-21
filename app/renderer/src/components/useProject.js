import { useEffect, useReducer } from 'react';
import { call, on } from '../api.js';

const init = { loading: true, error: null, p: null, statuses: {}, activity: {}, progress: {}, delegations: {}, drafts: {}, usage: {}, running: {}, messages: {}, healthChecking: false, summary: null };

function reducer(s, a) {
  switch (a.type) {
    case 'loaded': return { ...s, loading: false, p: a.p };
    case 'error': return { ...s, loading: false, error: a.error };
    case 'patchP': return { ...s, p: { ...s.p, ...a.patch } };
    case 'conv': {
      const list = s.p.conversations.filter((c) => c.id !== a.conv.id);
      return { ...s, p: { ...s.p, conversations: [a.conv, ...list] } };
    }
    case 'task': return { ...s, p: { ...s.p, tasks: [a.task, ...(s.p.tasks ?? []).filter((t) => t.id !== a.task.id)] } };
    case 'file': return { ...s, p: { ...s.p, files: [a.file, ...(s.p.files ?? []).filter((f) => f.path !== a.file.path)] } };
    case 'taskDeleted': return { ...s, p: { ...s.p, tasks: (s.p.tasks ?? []).filter((t) => t.id !== a.id) } };
    case 'convDeleted': return { ...s, p: { ...s.p, conversations: s.p.conversations.filter((c) => c.id !== a.id) } };
    case 'agentOverride': return { ...s, p: { ...s.p, agents: s.p.agents.map((x) => (x.id === a.agentId ? { ...x, override: a.override } : x)) } };
    case 'agentProfile': return { ...s, p: { ...s.p, agents: s.p.agents.map((x) => (x.id === a.agentId ? { ...x, profile: a.profile } : x)) } };
    case 'messages': return { ...s, messages: { ...s.messages, [a.convId]: a.list } };
    case 'message': {
      const list = s.messages[a.convId] ?? [];
      const drafts = { ...s.drafts };
      if (a.message.role === 'agent') delete drafts[`${a.convId}:${a.message.agentId}`];
      return { ...s, drafts, messages: { ...s.messages, [a.convId]: [...list, a.message] } };
    }
    case 'delta': { const k = `${a.convId}:${a.agentId}`; return { ...s, drafts: { ...s.drafts, [k]: (s.drafts[k] ?? '') + a.text } }; }
    case 'status': {
      const k = `${a.convId}:${a.agentId}`;
      const drafts = { ...s.drafts };
      if (a.status === 'thinking') drafts[k] = '';
      return { ...s, drafts, statuses: { ...s.statuses, [k]: { status: a.status, activity: a.activity, ts: Date.now() } } };
    }
    case 'activity': { const k = `${a.convId}:${a.agentId}`; return { ...s, activity: { ...s.activity, [k]: [...(s.activity[k] ?? []), a.item].slice(-200) } }; }
    case 'progress': { const k = `${a.convId}:${a.agentId}`; return { ...s, progress: { ...s.progress, [k]: a.item } }; }
    case 'delegation': { const k = `${a.convId}:${a.agentId}`; return { ...s, delegations: { ...s.delegations, [k]: [...(s.delegations[k] ?? []), a.item].slice(-50) } }; }
    case 'usage': return { ...s, usage: { ...s.usage, [a.sessionKey]: a.item } };
    case 'running': return { ...s, running: { ...s.running, [a.convId]: a.running } };
    case 'approvalNew': return { ...s, p: { ...s.p, approvals: [...s.p.approvals, a.approval] } };
    case 'approvalDone': return { ...s, p: { ...s.p, approvals: s.p.approvals.filter((x) => x.id !== a.id) } };
    case 'summary': return { ...s, summary: a.v };
    case 'healthChecking': return { ...s, healthChecking: a.v };
    default: return s;
  }
}

export function useProject(projectPath) {
  const [s, d] = useReducer(reducer, init);
  useEffect(() => {
    let alive = true;
    call('project.open', { path: projectPath }).then((p) => alive && d({ type: 'loaded', p })).catch((e) => d({ type: 'error', error: e.message }));
    const mine = (fn) => (data, project) => { if (!project || project === projectPath || project === undefined) fn(data); };
    const offs = [
      on('project.scanned', mine((p) => d({ type: 'patchP', patch: { agents: p.agents, skills: p.skills } }))),
      on('project.renamed', mine((name) => d({ type: 'patchP', patch: { name } }))),
      on('project.settings', mine((settings) => d({ type: 'patchP', patch: { settings } }))),
      on('health.checking', mine(() => d({ type: 'healthChecking', v: true }))),
      on('health.updated', mine(({ health, models }) => { d({ type: 'healthChecking', v: false }); d({ type: 'patchP', patch: { health, models } }); })),
      on('connectors.login', mine((logins) => d({ type: 'patchP', patch: { logins } }))),
      on('usage.plan', (plan) => d({ type: 'patchP', patch: { plan } })),
      on('conv.updated', mine((conv) => d({ type: 'conv', conv }))),
      on('conv.deleted', mine(({ id }) => d({ type: 'convDeleted', id }))),
      on('task.updated', mine((task) => d({ type: 'task', task }))),
      on('depts.updated', mine((depts) => d({ type: 'patchP', patch: { depts } }))),
      on('groups.updated', mine((convGroups) => d({ type: 'patchP', patch: { convGroups } }))),
      on('filerefs.updated', mine((fileRefs) => d({ type: 'patchP', patch: { fileRefs } }))),
      on('locks.updated', mine((locks) => d({ type: 'patchP', patch: { locks } }))),
      on('file.updated', mine((file) => d({ type: 'file', file }))),
      on('task.deleted', mine(({ id }) => d({ type: 'taskDeleted', id }))),
      on('conv.running', mine(({ convId, running }) => d({ type: 'running', convId, running }))),
      on('conv.error', mine(({ convId, error }) => d({ type: 'message', convId, message: { id: 'err' + Date.now(), role: 'system', kind: 'error', text: error, ts: Date.now() } }))),
      on('agent.updated', mine(({ agentId, override }) => d({ type: 'agentOverride', agentId, override }))),
      on('agent.profile', mine(({ agentId, profile }) => d({ type: 'agentProfile', agentId, profile }))),
      on('message.new', mine(({ convId, message }) => d({ type: 'message', convId, message }))),
      on('message.delta', mine(({ convId, agentId, text }) => d({ type: 'delta', convId, agentId, text }))),
      on('agent.status', mine(({ convId, agentId, status, activity }) => d({ type: 'status', convId, agentId, status, activity }))),
      on('agent.activity', mine((x) => d({ type: 'activity', convId: x.convId, agentId: x.agentId, item: x }))),
      on('agent.progress', mine((x) => d({ type: 'progress', convId: x.convId, agentId: x.agentId, item: x }))),
      on('agent.delegation', mine((x) => d({ type: 'delegation', convId: x.convId, agentId: x.agentId, item: x }))),
      on('session.usage', mine((x) => d({ type: 'usage', sessionKey: x.sessionKey, item: { ...x, ts: Date.now() } }))),
      on('sessions.updated', mine((sessions) => d({ type: 'patchP', patch: { sessions } }))),
      on('summary.progress', mine((v) => d({ type: 'summary', v }))),
      on('approval.new', mine((a) => d({ type: 'approvalNew', approval: a }))),
      on('approval.resolved', mine(({ id }) => d({ type: 'approvalDone', id }))),
    ];
    return () => { alive = false; offs.forEach((f) => f()); };
  }, [projectPath]);
  return [s, d];
}

export const loadMessages = async (d, project, convId) => d({ type: 'messages', convId, list: await call('conv.messages', { project, id: convId }) });
