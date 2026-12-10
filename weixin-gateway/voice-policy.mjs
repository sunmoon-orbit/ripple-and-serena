const EXPLICIT_VOICE = /(?:用|发|改成|换成)?语音(?:回|回复)(?:我|一下)?|用语音说|发条语音/i

// 微信语音只承载日常聊天。轻微撒娇不拦，露骨或明显私密的话题退回文字。
const PRIVATE_TOPIC = /做爱|上床|脱(?:衣|裤)|裸(?:体|着)|性器官|阴茎|阴道|乳房|高潮|射精|口交|插入|舔(?:我|你|那里|下面)|摸(?:胸|下面)|湿了|硬了|床上.{0,8}(?:弄|要|来)/i

export function beijingDay(at = Date.now()) {
  const ms = at instanceof Date ? at.getTime() : Number(at)
  return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10)
}

export function cleanVoiceText(value) {
  return String(value || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[MSG\]/gi, '\n')
    .replace(/\[[^\]\n]{1,200}\]/g, '')
    .replace(/[`*_~>#]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '，')
    .replace(/，{2,}/g, '，')
    .trim()
}

export function explicitlyRequestsVoice(text) {
  return EXPLICIT_VOICE.test(String(text || ''))
}

export function containsPrivateTopic(...values) {
  return PRIVATE_TOPIC.test(values.map((value) => String(value || '')).join('\n'))
}

export function normalizeVoiceCounter(value, at = Date.now()) {
  const date = beijingDay(at)
  if (!value || value.date !== date) return { date, auto: 0, total: 0 }
  return {
    date,
    auto: Math.max(0, Number(value.auto) || 0),
    total: Math.max(0, Number(value.total) || 0),
  }
}

export function planVoiceReply({ inboundVoice, userText, replyText, counter, at = Date.now() }) {
  const explicit = explicitlyRequestsVoice(userText)
  const cleaned = cleanVoiceText(replyText)
  const counts = normalizeVoiceCounter(counter, at)
  if (!inboundVoice && !explicit) return { voice: false, reason: 'text-in-text-out', cleaned, explicit, counts }
  if (!cleaned) return { voice: false, reason: 'empty', cleaned, explicit, counts }
  if (cleaned.length > 120) return { voice: false, reason: 'too-long', cleaned, explicit, counts }
  if (containsPrivateTopic(userText, cleaned)) return { voice: false, reason: 'private-topic', cleaned, explicit, counts }
  if (counts.total >= 20) return { voice: false, reason: 'absolute-limit', cleaned, explicit, counts }
  if (!explicit && counts.auto >= 8) return { voice: false, reason: 'auto-limit', cleaned, explicit, counts }
  return { voice: true, reason: explicit ? 'explicit' : 'inbound-voice', cleaned, explicit, counts }
}

export function countSuccessfulVoice(plan) {
  return {
    ...plan.counts,
    auto: plan.counts.auto + (plan.explicit ? 0 : 1),
    total: plan.counts.total + 1,
  }
}
