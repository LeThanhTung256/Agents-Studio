// Tính model/effort có hiệu lực cho một agent trong một lượt, kèm nguồn của từng giá trị.
// Thứ tự (cấp sau thắng):
//   Thảo luận: file agent < project(discuss, nếu applyToAllAgents) < override agent trong app < cuộc trò chuyện (tất cả) < cuộc trò chuyện (riêng agent) < lượt
//   Làm việc : project(work) < file agent < override agent trong app < cuộc trò chuyện (tất cả) < cuộc trò chuyện (riêng agent) < lượt
export function resolveModelEffort({ settings, agentFile, agentOverride, conv, agentId, turn, mode }) {
  const layers = [];
  const m = settings.modes[mode] ?? {};
  const fileModel = agentFile?.model && agentFile.model !== 'inherit' ? agentFile.model : null;
  if (mode === 'discuss') {
    layers.push({ source: 'agent-file', model: fileModel });
    if (m.applyToAllAgents !== false) layers.push({ source: 'project', model: m.model, effort: m.effort });
    else layers.push({ source: 'project', model: fileModel ? null : m.model, effort: m.effort });
  } else {
    layers.push({ source: 'project', model: m.model, effort: m.effort });
    layers.push({ source: 'agent-file', model: fileModel });
  }
  layers.push({ source: 'agent', model: agentOverride?.model, effort: agentOverride?.effort });
  layers.push({ source: 'conversation', model: conv?.overrides?.all?.model, effort: conv?.overrides?.all?.effort });
  layers.push({ source: 'conversation-agent', model: conv?.overrides?.[agentId]?.model, effort: conv?.overrides?.[agentId]?.effort });
  layers.push({ source: 'turn', model: turn?.model, effort: turn?.effort });
  const out = { model: null, effort: null, modelSource: 'default', effortSource: 'default' };
  for (const l of layers) {
    if (l.model) { out.model = l.model; out.modelSource = l.source; }
    if (l.effort) { out.effort = l.effort; out.effortSource = l.source; }
  }
  return out;
}
