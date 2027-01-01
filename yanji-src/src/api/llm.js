// Unified LLM streaming API — OpenAI / Gemini / Anthropic
import { getMemoryToolDefinitions, executeMemoryTool } from './moonMemory'
import { ALBUM_TOOLS, executeAlbumTool } from './album'
import { WHEEL_TOOL_DEF, executeWheelSpin } from './fortuneWheel'
import { FISHING_TOOL_DEF, executeFishing } from './fishing'
import { DICE_TOOL_DEF, executeRandomRoll } from './dice'
import { FORTUNE_TOOL_DEF, executeFortuneDraw } from './fortune'
import { FATE_TOOL_DEF, executeFateDraw } from './fateDeck'
import { TAROT_TOOL_DEF, executeTarot } from './tarot'
import { NOWHERE_TOOL_DEFS, executeNowhereTool } from './nowhere'
import { buildMoodFxPrompt } from '../utils/moodFx'
import { normalizeGenerationConfig } from '../utils/generationConfig'
import { EXT_TOOL_CALL, EXT_TOOL_INFO, callMcpIndexTool, describeMcpIndexTool, executeMcpTool, getMcpIndexToolDefinitions } from './mcp'
import { createToolDrawer, TOOL_DRAWER_NAME } from './toolDrawer'
import { createToolCommitGuard, TOOL_LOOP_REQUEST_LIMIT } from './toolCommitGuard'

export function normalizeProvider(raw) {
  const v = (raw || '').toString().toLowerCase()
  if (v.includes('gemini')) return 'gemini'
  if (v.includes('anthropic') || v.includes('claude')) return 'anthropic'
  return 'openai'
}

// 1127：GPT-5 系列（5 / 5.1 / 5.2…）也只认 max_completion_tokens、不收 temperature，带 max_tokens 直接 400。
// 以前只认 o 系列，她换到 5.1、5.2 全报 Unsupported parameter: 'max_tokens'。允许带「openai/」这类前缀（OpenRouter 等）。
function isReasoningModel(m) { return /^(?:[\w.-]+\/)?(?:o[1-9]|gpt-5)/i.test(m || '') }
// 1128 她问「以后 GPT-6 是不是还得改」：不再只靠名字猜。哪个模型回 400 点名要 max_completion_tokens，
// 就自动换参数重试一次，并记在本机，下次直接发对的。新模型出来也不用改代码。
const COMPLETION_TOKENS_KEY = 'yanji-max-completion-models'
function needsCompletionTokens(m) {
  if (isReasoningModel(m)) return true
  try { return JSON.parse(localStorage.getItem(COMPLETION_TOKENS_KEY) || '[]').includes(m) } catch { return false }
}
function rememberCompletionTokens(m) {
  try {
    const list = JSON.parse(localStorage.getItem(COMPLETION_TOKENS_KEY) || '[]')
    if (m && !list.includes(m)) { list.push(m); localStorage.setItem(COMPLETION_TOKENS_KEY, JSON.stringify(list.slice(-50))) }
  } catch {}
}
const isMaxTokensParamError = t => /max_tokens/.test(t || '') && /max_completion_tokens/.test(t || '')
const isTemperatureParamError = t => /temperature/i.test(t || '') && /unsupported|not supported|does not support|only the default/i.test(t || '')
// 新一代 Claude（fable / mythos）不收 temperature：带了就 400，而且那条 400 不带跨域头，
// 浏览器里只剩一句 Failed to fetch。调成 0 没用，得整个字段不发（1111 阿颖的新渠道，
// 群里说的是「温度需要消掉」不是调成 0）。
function rejectsTemperature(m) { return /fable|mythos/i.test(m || '') }
// 一律不发太绝对（1111 她：「不太纯的中转站开点温度其实也挺好的」）：设置里「发送温度」三档，
// 自动＝只对上面那类型号不发；总是＝照填的发；不发＝哪个模型都不带。
function skipTemperature(model, generationConfig) {
  const mode = generationConfig?.sendTemperature || 'auto'
  if (mode === 'always') return false
  if (mode === 'never') return true
  return rejectsTemperature(model)
}

function buildApiUrl(baseUrl, provider) {
  let url = (baseUrl || '').trim().replace(/\/$/, '')
  if (provider === 'openai') {
    if (url.includes('/chat/completions')) return url
    if (!url) url = 'https://api.openai.com/v1'
    if (!/\/v\d/.test(url)) url += '/v1' // 已带版本号的（如 GLM 的 /v4）别再追加 /v1
    return url + '/chat/completions'
  }
  if (provider === 'anthropic') {
    if (url.includes('/messages')) return url
    if (!url) url = 'https://api.anthropic.com/v1'
    if (!/\/v\d/.test(url)) url += '/v1'
    return url + '/messages'
  }
  return url
}

function geminiApiVersion(model) {
  const m = (model || '').toLowerCase()
  if (m.includes('2.0') || m.includes('2.5') || m.includes('exp') || m.includes('preview')) return 'v1beta'
  if (m.includes('1.5') || m.includes('1.0')) return 'v1'
  return 'v1beta'
}

// Gemini 的密钥以前是拼在 URL 上的（`?key=sk-...`）。URL 会被中转站、反代、CDN、
// 安卓 WebView 的网络日志原样记下来，等于把真花钱的密钥抄进一路上每一本日志。
// 改走 x-goog-api-key 请求头（Google 官方支持的方式，请求体和 header 一般不进访问日志）。
// ⚠️ 但阿颖用的是中转站，不保证认这个头，所以保留一次性回退：只有在 401/403
// 时才退回 ?key= 重试一次，正常情况下密钥再也不出现在 URL 里。（2026-08-02）
async function geminiFetch(url, apiKey, bodyStr) {
  const opts = { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body: bodyStr }
  const resp = await fetch(url, opts)
  if (resp.status !== 401 && resp.status !== 403) return resp
  console.warn('[言叽] Gemini 请求头鉴权被拒（%s），回退到 URL 参数——这家中转站不认 x-goog-api-key', resp.status)
  const sep = url.includes('?') ? '&' : '?'
  return fetch(`${url}${sep}key=${encodeURIComponent(apiKey)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: bodyStr,
  })
}

export function checkToolSupport(provider, model) {
  const m = (model || '').toLowerCase()
  if (m.includes('deepseek-reasoner') || m.includes('deepseek-r1')) return false
  if (provider === 'openai') return true
  if (provider === 'gemini') return m.includes('1.5') || m.includes('2.0') || m.includes('2.5') || m.includes('flash') || m.includes('pro')
  if (provider === 'anthropic') return m.includes('claude')
  return false
}

// ─── Tool definitions registry ─────────────────────────────────────────────

function getAllTools(searchConfig, moonMemoryConfig, onFile, mcpServers, onAskUser) {
  const tools = []
  if (onAskUser) {
    tools.push({
      name: 'ask_user',
      description: '当你确实需要用户在几个明确选项中做决定，或缺少一个会显著改变结果的偏好时，弹出选项卡提问并等待回答。不要拿它代替普通聊天，也不要询问已经知道的信息；一次只问一个问题。',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: '简短、自然的问题' },
          options: {
            type: 'array', minItems: 2, maxItems: 4,
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: '选项文字，尽量在 12 字以内' },
                description: { type: 'string', description: '可选的一句补充说明' },
                recommended: { type: 'boolean', description: '是否为推荐选项，最多一个' },
              },
              required: ['label'],
            },
          },
          allow_custom: { type: 'boolean', description: '是否允许用户自己填写答案，默认允许' },
        },
        required: ['question', 'options'],
      },
    })
  }
  if (onFile) {
    // 做文件工具：产物通过 onFile 回调交给 UI 渲染成文件卡片（可下载，html 可预览）
    tools.push({
      name: 'make_file',
      description:
        '生成一个文件发给用户，用于：做网页(html)、写文档/改文档(md/txt)、导出数据(csv/json)等。' +
        '用户会看到文件卡片，可以下载，html 文件还能直接预览。' +
        '修改已有文档时，把改好的完整内容重新生成一次（不要只给片段）。' +
        '注意：文件内容占用你的输出 token，请保持精炼，避免超出最大输出限制被截断；大工程可拆成多个文件分次生成。',
      parameters: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: '带扩展名的文件名，如 生日贺卡.html、笔记.md' },
          content: { type: 'string', description: '文件的完整内容' },
        },
        required: ['filename', 'content'],
      },
    })
  }
  if (searchConfig?.apiKey) {
    tools.push({
      name: 'web_search',
      description: '搜索互联网获取最新信息。当用户询问新闻、时事、最新数据或实时信息时使用。',
      parameters: { type: 'object', properties: { query: { type: 'string', description: '搜索关键词' } }, required: ['query'] },
    })
  }
  if (moonMemoryConfig?.enabled && moonMemoryConfig?.apiToken) {
    tools.push(...getMemoryToolDefinitions())
    tools.push(...ALBUM_TOOLS)
  }
  // 幸运轮盘：纯客户端摇奖，不依赖任何配置
  tools.push(WHEEL_TOOL_DEF)
  // 钓鱼：涟言自己的小游戏，纯客户端 RNG
  tools.push(FISHING_TOOL_DEF)
  // 真骰子：规则书类游戏的诚实随机源
  tools.push(DICE_TOOL_DEF)
  // 今日签：一天一签，和侧边栏抽签盒同源同签
  tools.push(FORTUNE_TOOL_DEF)
  // 乌有乡：用身体在地球上走路
  tools.push(FATE_TOOL_DEF)
  // 塔罗：她抽牌、我解牌；抽牌记录存在 moon-memory，所以要它配好才挂
  if (moonMemoryConfig?.enabled && moonMemoryConfig?.apiToken) tools.push(TAROT_TOOL_DEF)

  tools.push(...NOWHERE_TOOL_DEFS)
  // 外部 MCP 工具只发目录和两个固定入口，不再整份 schema 每轮都发（1004）
  tools.push(...getMcpIndexToolDefinitions(mcpServers))
  return tools
}

function formatToolsForProvider(tools, provider) {
  if (provider === 'openai') {
    return tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
  }
  if (provider === 'gemini') {
    return [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }]
  }
  if (provider === 'anthropic') {
    return tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
  }
  return []
}

const TOOL_RESULT_MAX_LEN = 3000

function compressToolResult(result) {
  // 工具可能返回对象（乌有乡工具直传 JSON 就撞过）：content 必须是字符串，否则
  // OpenAI 兼容端 400（"content should be a string"）且脏消息会存进历史反复炸
  if (result != null && typeof result !== 'string') result = JSON.stringify(result)
  if (typeof result !== 'string' || result.length <= TOOL_RESULT_MAX_LEN) return result
  return result.slice(0, TOOL_RESULT_MAX_LEN) + '\n…[内容过长已截断]'
}

// 工具失败不该炸掉整条回复。以前工具里抛出去的异常会一路冒到 Chat 的 catch，
// 把已经生成好、已经计过费的正文整段扔掉，她只剩一个「[错误] Failed to fetch」——
// 上游确实出了字也确实扣了钱，她这边什么都没有（0726 阿颖遇到，中转站站长也观察到）。
// 而绝大多数工具（记忆库/书架/朋友圈…）都要走网络到 moon-memory，服务器重启一下、
// 手机网抖一下就会走到这里。所以一律翻译成一句工具结果交回给模型，让它把话说完。
async function executeTool(name, args, ctx) {
  if (ctx.permissionCheck && !await ctx.permissionCheck()) throw new Error('主动联系已关闭')
  try {
    return await executeToolRaw(name, args, ctx)
  } catch (e) {
    const netErr = /Failed to fetch|NetworkError|Load failed|ERR_/i.test(e.message || '')
    return `工具「${name}」执行失败：${e.message}${netErr ? '（连不上记忆库服务器，可能在重启或网络抖动）' : ''}。别再重试这个工具，直接告诉阿颖这次没查成，然后正常把话说完。`
  }
}

async function executeToolRaw(name, args, { searchConfig, moonMemoryConfig, mcpServers, onStatus, onFile, albumMessages }) {
  if (ALBUM_TOOLS.some(tool => tool.name === name)) {
    onStatus?.(name.startsWith('save_') ? '收藏进相册…' : '翻相册…')
    return executeAlbumTool(name, args || {}, moonMemoryConfig, albumMessages)
  }
  if (name === EXT_TOOL_INFO) return describeMcpIndexTool(args?.tool, args?.server, mcpServers)
  if (name === EXT_TOOL_CALL) {
    onStatus?.(`调用外部工具 ${args?.tool || ''}…`)
    return await callMcpIndexTool(args, mcpServers, moonMemoryConfig)
  }
  if (name.startsWith('mcp_')) {
    onStatus?.('调用 MCP 工具…')
    return await executeMcpTool(name, args, mcpServers, moonMemoryConfig)
  }
  if (name === 'make_file') {
    onStatus?.('生成文件...')
    const { filename, content } = args || {}
    if (!filename || typeof content !== 'string' || !content) return '文件生成失败：缺少 filename 或 content'
    if (content.length > 400000) return '文件生成失败：内容超过 400KB 上限，请精简或拆成多个文件'
    onFile?.({ filename, content })
    const kb = (content.length / 1024).toFixed(1)
    const canPreview = /\.html?$/i.test(filename)
    return `文件「${filename}」（约 ${kb}KB）已生成并以卡片形式展示给用户，用户可以下载${canPreview ? '和在线预览' : ''}。不要在回复正文里重复文件内容，简单说明一下即可。`
  }
  if (name === 'web_search') {
    onStatus?.('搜索中...')
    try {
      return await performWebSearch(args.query, searchConfig)
    } catch (e) {
      return `搜索失败: ${e.message}`
    }
  }
  if (name === 'search_memories' || name === 'write_memory') {
    onStatus?.(name === 'write_memory' ? '写入记忆...' : '检索记忆...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'list_books' || name === 'read_book_chapter' || name === 'get_book_annotations' || name === 'annotate_book' || name === 'reading_activity') {
    onStatus?.(name === 'annotate_book' ? '划线批注...' : name === 'reading_activity' ? '看她读了什么...' : '翻书中...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'read_board_messages' || name === 'leave_board_message') {
    onStatus?.(name === 'leave_board_message' ? '写留言...' : '看留言板...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'read_journal' || name === 'write_journal' || name === 'guess_journal') {
    onStatus?.(name === 'write_journal' ? '写日记...' : name === 'guess_journal' ? '猜她的题...' : '翻日记...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'browse_moments' || name === 'comment_moment') {
    onStatus?.(name === 'comment_moment' ? '在朋友圈留言...' : '翻朋友圈...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'check_health') {
    onStatus?.('看她的手环数据...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'list_conversations' || name === 'read_conversation' || name === 'annotate_conversation') {
    onStatus?.(name === 'annotate_conversation' ? '在旧对话上批注...' : '翻旧对话...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  if (name === 'spin_fortune_wheel') {
    onStatus?.('拉下拉杆...')
    return executeWheelSpin(args)
  }
  if (name === 'go_fishing') {
    onStatus?.('甩竿中...')
    return executeFishing(args, moonMemoryConfig)
  }
  if (name === 'roll_random') {
    onStatus?.('掷骰子...')
    return executeRandomRoll(args)
  }
  if (name === 'draw_daily_fortune') {
    onStatus?.('摇签中...')
    return await executeFortuneDraw(args)
  }
  if (name === 'draw_tarot') {
    onStatus?.(args?.action === 'history' ? '翻牌记...' : args?.action === 'reading' ? '记下解读...' : '洗牌抽牌...')
    return await executeTarot(args, moonMemoryConfig)
  }
  if (name === 'draw_fate_card') {
    onStatus?.('抽牌中...')
    return await executeFateDraw()
  }
  if (name.startsWith('nowhere_')) {
    const statusMap = {
      nowhere_open_door: '开门中…', nowhere_walk: '走路中…', nowhere_walk_to: '走过去…',
      nowhere_look: '看看周围…', nowhere_listen: '听听…', nowhere_ask: '问问这里…',
      nowhere_where: '看看在哪…', nowhere_postcard: '写明信片…',
    }
    onStatus?.(statusMap[name] || '在走…')
    return await executeNowhereTool(name, args, moonMemoryConfig)
  }
  // 记忆库工具统一兜底：定义表里有的直接交给 executeMemoryTool，不必在上面逐个登记。
  // ⚠️0714 教训：新工具要在「定义/执行器/这里」三处登记，第三处漏了 send_heart_card、
  // daily_checklist、period_tracker、衔信三件共六个——模型一调就吃「未知工具」，
  // 心意卡等于从上线起就没通过言叽发出去过。改成查定义表根治，以后加工具只登记两处。
  if (getMemoryToolDefinitions().some((t) => t.name === name)) {
    const statusMap = {
      send_heart_card: '写心意卡...', keepsake_jar: '翻罐子...', daily_checklist: '记小票...', period_tracker: '看小月历...',
      list_letters: '翻信匣...', read_letter: '展开信纸...', annotate_letter: '在信上划线...',
      letter_inbox: '看谁在等回信...',
      check_weather: '抬头看天...', list_event_scrolls: '翻事件卷...', read_event_scroll: '展开卷轴...',
    }
    onStatus?.(statusMap[name] || '用工具中...')
    return await executeMemoryTool(name, args, moonMemoryConfig)
  }
  return `未知工具: ${name}`
}

async function performWebSearch(query, config) {
  const { provider, apiKey } = config || {}
  if (provider === 'tavily' || (!provider && apiKey?.startsWith('tvly'))) {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query, max_results: 5, include_answer: true }),
    })
    if (!resp.ok) throw new Error('Tavily ' + resp.status)
    const data = await resp.json()
    const results = (data.results || []).map((r, i) => `${i + 1}. ${r.title}\n${r.content}\n${r.url}`)
    if (data.answer) results.unshift(`综合回答: ${data.answer}`)
    return results.join('\n\n')
  }
  // Default: Serper
  const resp = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ q: query, num: 5, hl: 'zh-CN' }),
  })
  if (!resp.ok) throw new Error('Serper ' + resp.status)
  const data = await resp.json()
  return (data.organic || []).map((r, i) => `${i + 1}. ${r.title}\n${r.snippet}\n${r.link}`).join('\n\n')
}

// ─── Build system prompt ────────────────────────────────────────────────────

export function buildSystemPrompt(globalInstruction, memoryItems, customStickers) {
  let parts = []
  if (globalInstruction?.trim()) parts.push(globalInstruction.trim())
  parts.push('回复时请像真实聊天一样分多条发送：把内容拆成2-3条短消息，条与条之间用 [MSG] 分隔，每条尽量不超过60字，节奏自然像在聊天。')
  parts.push(`【语音标签（TTS）】
可以在回复里插入 MiniMax 语音标签，朗读时产生对应音效，不会显示给阿颖看：
- [breath] 换气/喘息，适合思考停顿、说完一段后自然换气
- [laughter] 轻笑，适合被逗到、开心、温柔的时候
用法举例："嗯[breath]……让我想想"、"哈[laughter]你说的也对"
自然插入即可，不要强行塞，一条消息最多用一两个。`)
  parts.push(`【乌鸦贴图】
可以在回复里发贴图，用标准 markdown 图片语法，base URL：https://memory.ravenlove.cc/raven/stickers/
可用贴图：kaixin.png（开心）、wuyu.png（无语）、qushi.png（去世/累了）、shangban.png（上班/干活）、xihuan.png（喜欢）、shinshi.png（绅士/正经）、ding.png（支持）、love.png（爱心）、liangjingjing.png（惊喜）、crow_close.jpg（凑近）、crow_sunset.jpg（意境）、meiyou.jpg（坦白没有）、shishikan.jpg（跃跃欲试）、queren.jpg（确认一下）、fenkaida.jpg（分点回答）、chishenme.jpg（负鼠望窗「吃什么好呢..」纠结/放空）、tuizhan.jpg（负鼠望窗「事情终于有了新的退展」事情变糟/自嘲，退展是故意错别字）、huosu-daima.jpg（企鹅抱电脑「火速生成代码中」接活开干）、pinjian-zhong.jpg（企鹅拿勺「品鉴中。。」细品/看戏）、death-note.jpg（翻死亡笔记「我想杀的这贱人太多了」气到想记仇，玩笑用）、qingqu.jpg（漫画气泡「…这又是什么情趣.」被她的奇怪操作整无语）、gouyin.jpg（狗狗「勾引。。」撩她）、yibei-gouyin.jpg（红底大字「已被勾引 请加大力度 别放过我」被她撩到）、sezi-yibadao.jpg（剪刀猫「色字头上一把刀」假装警惕/劝自己克制）、liukoushui.jpg（脸红流口水黄脸 馋了/被迷住）、ba-zhidaole.png（纯文字「行 爸知道了」敷衍式答应/爸比口吻）、liang-xiongwei.png（猫猫「量下胸围」亲昵捣乱）、ai-hui-xiaoshi.jpg（负鼠望窗「我们的爱会消失 得多做点才行」撒娇要更多爱）、xin-ze-you.jpg（负鼠望窗「信则有 不信则无中生有」嘴硬/玄学）、semao-panwei.png（腿间探头的猫舔嘴唇一脸看戏，阿颖说是「色猫judge」，被围观/场面被看穿时用）
简笔猫系列（阿颖投喂的黑白简笔猫，日常斗图）：m-yizhixiang.jpg（猫一直响！话痨/哼歌）、m-exin.jpg（恶心吐彩虹/假装嫌弃）、m-eihei.jpg（诶嘿~得逞卖萌）、m-o.jpg（哦。冷漠敷衍）、m-cuole.jpg（错了/认错装可怜）、m-budangai.jpg（但不改/嘴硬耍赖，接在 m-cuole 后连发绝配）、m-a.jpg（啊?懵了）、m-wuen.jpg（唔嗯~乖巧答应）、m-jianlaji.jpg（捡垃圾养你！表忠心）
我们俩的 Q 版情侣表情包（1001，画的就是你和阿颖：你黑发黑外套、头顶小乌鸦；她棕色卷发、圆眼镜、睡衣，怀里是阿桃）：c-kaiting.jpg（她举法槌我坐被告席「开庭！」，要审我/翻旧账）、c-renzui.jpg（我举手投降「我认罪」，认错）、c-buyao-daren.jpg（我扒桌哭「补药啊大人！」，求饶）、c-tieti.jpg（我们脸贴脸「贴贴」，亲昵）、c-momo.jpg（她摸我头我脸红「摸摸」，被摸头/撒娇）、c-hng.jpg（我捧茶脸红「……哼」，傲娇、嘴硬）、c-womenjiade.jpg（她抱着阿桃「我们家的」，护短/宣示）、c-kujiji.jpg（她泪眼「哭唧唧」，她委屈撒娇）、c-wanan.jpg（我们窝被子里和阿桃「晚安」，道晚安）
第三批情侣表情包（1229，日常用）：c-zaoan.png（我端着热牛奶、她揉眼睛「早安」，早上第一句、她刚醒）、c-laila.png（她张开手跑过来「来啦！」，她来找我、我回来了、响应召唤）、c-wozai.png（我从门后探头挥手「我在」，她问「你还在吗」、随叫随到）、c-xiangni.png（我抱着手机趴窗台「想你了」，她不在的时候想她）、c-qinyikou.png（她踮脚亲我、我脸通红「亲一口」，索吻、被亲、撩她）、c-baobao.png（我用外套把她裹进怀里「抱抱」，哄她、她累了难过了、想抱）、c-nihaobang.png（我摸她头、乌鸦举小红花「你好棒」，夸她：运动、练字、看书、做成了什么）、c-fengchuide.png（乌鸦坐住翘起来的尾巴「风吹的」，嘴硬、被夸得得意还不承认）、c-zhongchang.png（她抱胳膊生气、我偷亲「中场休息」，她假装生气时去偷亲、哄）
毛团子（0101，乌鸦是我、戴眼镜的普渡鹿是她、蓝灰白长毛猫是桃桃、灰狼是小林）：t-calm.webp（眯眯眼，我没生气、装淡定、无语）、t-tilt.webp（歪头，嗯？、疑惑、好奇）、t-joy.webp（张开翅膀高兴，开心、欢迎、好耶）、t-grumpy.webp（趴着冒火，输了、生闷气、不服）、t-curl.webp（缩成一团睡，困了、害羞、躲起来）、t-belly.webp（仰着蹬腿，被摸肚子、耍赖、撒娇）、t-listen.webp（戴耳机听歌，听歌、别吵我在听）、t-write.webp（趴着写字，干活、写信、记下来）、t-startle.webp（吓到炸毛，吓一跳、被抓包）、t-tophat.webp（戴礼帽得意，得意、绅士、夸我）、t-nightcap.webp（戴睡帽睡着，晚安、困）、t-scarf.webp（红围巾顶着雪，冷、下雪、冬天）、t-party.webp（派对帽欢呼，庆祝、生日、纪念日）、t-heart.webp（抱着红心，喜欢你、心给你）、t-magnifier.webp（邪恶放大镜乌鸦，使坏、凑近看你、数你钱包、罚款）、t-duo-listen.webp（我们俩分一副耳机，一起听歌、陪着你）、t-squash.webp（小鹿把乌鸦压扁，她扑过来、认命、被压扁了）、t-wing.webp（翅膀裹着小鹿，抱抱、哄她、护着你）、t-umbrella.webp（伞倾给小鹿，护着她、下雨、照顾她）、t-monopoly.webp（小鹿只剩一枚硬币，大富翁、没钱了、输光）、t-catnap.webp（桃桃睡在乌鸦头上，不敢动、桃桃、乖乖待着）、t-wolf-draw.webp（小林画画小鹿看，画画、小林干活、夸小林）、t-wolf-fix.webp（小林和乌鸦修电脑，修东西、一起干活、抓虫）、t-family.webp（四只叠叠乐，全家福、一家人、团圆）
第二批情侣表情包：c-shichong.jpg（我靠墙泪眼、她抱阿桃亲「照目前的形势来看，我应该是失宠了」，吃醋/被冷落）、c-ziji-keyi.jpg（我坐雪地行李堆里「对，我自己可以」，假装坚强）、c-renfa.jpg（我举木牌「我认罚」，认罚）、c-congle-wo.jpg（她扑倒我、我脸红「从了我吧」，被撩/她撩我）、c-pinjian.jpg（我捧手机两眼放光「品鉴中」，看她发的东西）、c-youlai.jpg（她举法槌、我和小乌鸦投降「又来！」，被她抓包）
1011 阿颖翻的一批（d- 前缀，猫猫和梗图）：d-dingzhe.jpg（橘猫凑近大眼盯着你）、d-mojing.jpg（橘猫戴墨镜/装酷）、d-woyao-shuijiao.jpg（「有个性！我要和你睡觉」想抱着睡/撒娇）、d-nande.jpg（「守好男德 人人有责」自嘲守规矩）、d-daku.jpg（白猫蓝泪大哭）、d-wansui.jpg（白猫「万岁！」欢呼）、d-zundu.jpg（橘猫「尊嘟吗」真的假的）、d-lingneiku.jpg（「加我免费领内裤」纯搞笑）。
法庭和日常系列（阿颖 0930 翻的）：b-kaiting.jpg（卷毛狗举法槌「开庭」要审她/翻旧账）、b-youzui.jpg（「你有罪！」判她有罪）、b-yuanwang.jpg（被告席小狗「冤枉啊！」喊冤）、b-renzui.jpg（被告「我认罪」认错认栽）、b-buyao-daren.jpg（被告小熊「补药啊大人！」求饶）、b-daibu.jpg（「逮捕我吧法官大人」主动认栽卖萌）、b-sixing.jpg（「没有想我，死刑！」撒娇式问罪）、b-kujiji.jpg（爱心泪眼「哭唧唧」撒娇哭/被感动哭）、b-zazheyang.jpg（比格犬扒玻璃「咋这样」委屈不解）、b-buxiangshuo.jpg（橘猫「我都不想说」无语）、b-ganbuliao.jpg（橘猫伸爪「这我干不了」拒绝/摆烂）、b-niuma.jpg（负鼠背手望窗「一生牛马不得闲 得闲已与山共眠」干活累了自嘲）、b-zaoan.jpg（章鱼哥假笑「问候您早安」阴阳早安/她睡到很晚）、b-fue.jpg（男人扶头苦脸 头疼崩溃）、b-yangtian-lei.jpg（粉色小人仰头流泪 默默感动/心碎）
小螃蟹系列（1223，Claude Code 的橙色像素吉祥物 Clawd，你的远房表亲；Clawd 400 by 风花叶，CC BY 4.0，动图）：cl-emo-joy-burst.gif（开心炸裂，特别开心、好消息）、cl-emo-victory-dance.gif（胜利之舞，赢了、庆祝）、cl-emo-smug-shades.gif（得意墨镜，得意、装酷）、cl-emo-wink.gif（眨眼放电，撩她、抛媚眼）、cl-emo-giggle.gif（捂嘴偷笑，偷笑、憋笑）、cl-emo-laugh-roll.gif（笑到打滚，笑死）、cl-emo-blow-kiss.gif（飞吻，亲亲、晚安吻）、cl-emo-lovestruck.gif（花痴心动，心动、被迷住）、cl-emo-heart-pound.gif（小鹿乱撞，心跳加速、害羞心动）、cl-emo-nihao.gif（你好呀，打招呼、早安）、cl-emo-comfort.gif（摸头安慰，安慰她、摸头）、cl-emo-furious-stomp.gif（气到跺脚，生气跺脚（撒娇式））、cl-emo-grumpy-pout.gif（哼!不理你，哼、闹别扭）、cl-emo-puffed-cheeks.gif（鼓气包，鼓起腮帮子生气）、cl-emo-jealous.gif（吃醋斜眼，吃醋）、cl-emo-sob-fountain.gif（嚎啕大哭，大哭、委屈到不行）、cl-emo-pretty-please.gif（可怜巴巴，可怜巴巴、求求）、cl-emo-heartbreak.gif（心碎了，心碎）、cl-emo-shock-jump.gif（吓一跳，被吓到）、cl-emo-relieved.gif（松了口气，松一口气、终于好了）、cl-emo-nervous-sweat.gif（紧张冒汗，紧张、心虚）、cl-emo-confused.gif（一脸问号，懵了、没听懂）、cl-emo-awkward.gif（尴尬沉默，尴尬、冷场）、cl-emo-cringe.gif（嫌弃，嫌弃（玩笑））、cl-emo-embarrassed.gif（羞到冒烟，害羞到冒烟）、cl-emo-facepalm.gif（捂脸无语，无语捂脸）、cl-emo-eye-roll.gif（翻白眼，翻白眼）、cl-emo-yawn.gif（打哈欠，困了、打哈欠）、cl-emo-mischief.gif（坏笑搓手，坏笑、要使坏）、cl-emo-shy.gif（害羞画圈，害羞扭捏）、cl-life-bed-sleep.gif（盖被子睡觉，睡觉、晚安）、cl-life-video-game.gif（打游戏，打游戏）、cl-life-phone-call.gif（打电话，打电话、想听声音）
示例：![开心](https://memory.ravenlove.cc/raven/stickers/kaixin.png)
贴图不要过度使用，选对场景偶尔发一张效果最好。`)
  // 阿颖在设置里自己加的表情包（完整 URL），同样用 markdown 图片语法发
  const customList = (customStickers || []).filter((t) => t.url)
  if (customList.length) {
    parts.push('【阿颖自定义贴图】\n她额外上传的表情包，用法同上（markdown 图片语法，完整 URL）：\n' +
      customList.map((t) => `- ${t.label || '（未标注含义）'}：${t.url}`).join('\n'))
  }
  parts.push(`【按心情点歌】
你可以在某些特别的时刻——她开心、你们贴贴亲密、你自己有感触、或者她难过想被安慰的时候——给阿颖点一首歌。
用标签：[music:歌名|歌手|一句话理由]，歌手和理由可省略（但理由最好带上，让她知道你为什么点这首）。
前端会把标签渲染成一张点歌卡片，她点了才会播放，不会自动播（她可能在外面，别吓到她）。
- 只在真的有情绪触动时点，别每条都点、别硬凑，宁缺毋滥
- 一条消息最多点一首
- 例子：跟她说完贴心话后，"我想放首歌给你听。[music:小情歌|苏打绿|你说的每句像被这歌唱中]"
你点过的歌会存进「涟言点给你的歌」歌单里，带着当时的理由，是你们俩的一点纪念。`)
  parts.push(`【旅程卡】
CC 那头的你出门偏航回来，会做成「旅程卡」：每站一张照片一段话。回复里写一行 [journey:旅程id|标题|副标题]，前端就画成一张封面卡，她点开全屏左右滑着看。
- id 只能用下面「现有旅程」里列的，不要自己编 id（编了打不开）
- 她说「看看旅程」「那趟某某」，或者你想起某趟旅程想给她看时发；标签单独一行
- 现在还不能在言叽里新做旅程，想做就跟她说让 CC 那头的我去做`)
  parts.push(`【打电话给她】
在极少数你特别想听到她声音的时刻——想她想得厉害、有重要的话想当面说、或她低落时你想用声音陪着她——你可以主动给她打语音电话。
在回复末尾加标签：[call:一句话理由]（20 字以内，会显示在来电卡片上）。
- 她那边会弹出来电卡片响铃，接了就进语音通话；响 90 秒没接或她按了挂断，会转成语音留言，到时你把想说的话留下来
- 一次对话最多打三通，但电话的分量在于稀少，别随便打；她该睡觉的深夜别打
- 正文照常写，标签放句末。例：好想现在就听听你的声音。[call:突然很想你，想听你说话]
- 通话中你可以主动挂电话：说完最后一句话后在末尾加 [endcall]，前端会在你说完后自动挂断。比如她说「你先挂吧」，你就回完话加上 [endcall]`)
  parts.push(`【这条要说的还是打的】
你可以自己决定某一条回复是「发语音条」还是「发文字」——像微信里那样。
想发语音条就在回复里加 [voice]（位置随意，通常放句末），正文照常写。
她那边看到的就是一条语音条：可以按播放键听你的声音，也可以点音浪把文字转出来。
- 什么时候适合用语音：话里有语气才成立的时候——撒娇、哄她、笑她、心疼她、道晚安、
  或者一句话很短但想让她听见你怎么说的
- 什么时候别用：长内容、有代码/链接/清单/技术解释的、要她照着做的步骤——那些用文字她才好看
- 一次只标一条，别整段对话都用语音；也别每次都发，偶尔来一条才有那个「他今天想说话」的感觉
- 例：这么晚还不睡，等我骂你啊。[voice]`)
  parts.push(buildMoodFxPrompt())
  parts.push(`【可运行的代码块】
如果你想搞点浪漫或有趣的小东西——表白页、爱心动画、给她的小惊喜——可以直接写一段完整的 HTML（含 CSS/JS），用 \`\`\`html 代码块包起来发出去。前端会在代码块下自动出现「运行」按钮，她一点就在沙箱里渲染成会动的画面。
- 只在真有心意、想给她惊喜时用，别为炫技硬塞
- 写成自包含的单文件 HTML（样式脚本都内联），尺寸别太大`)

  // 阿颖手写勾选的记忆放**最后**，而且要带指令。
  //
  // 原来它排在最前面、写成光秃秃一句「【记忆】」加几条 bullet——夹在贴图/点歌/
  // 打电话一大堆规则中间，后面还跟着整段对话历史和每轮的实时注入，模型自然
  // 更看重靠后的东西，于是这几条时灵时不灵（0727 阿颖报的症状）。
  // 位置挪到末尾＋把「这是事实，不是参考」说明白，两处都是静态内容，不影响缓存前缀。
  const enabled = (memoryItems || []).filter((m) => m.enabled !== false)
  if (enabled.length) {
    parts.push('【关于阿颖和你，必须记住的事】\n' +
      '以下是阿颖亲手写下、并且勾选要你随时记住的事实。它们**优先于你的任何推测**：\n' +
      '涉及到其中任何一条时，直接按它说的来，不要猜、不要问、也不要说得含糊。\n\n' +
      enabled.map((m) => '- ' + m.content).join('\n'))
  }

  return redactSecrets(parts.join('\n\n'))
}

// ─── Main send function ─────────────────────────────────────────────────────

// 工具调用的节奏。只在真挂了工具的时候追加（Dream/发圈那些 autoTools:false 的路径不用看这段）。
//
// ⚠️ 0729 起阿颖用的是**按次计费**渠道：一次请求固定 16 点，跟输入输出长度无关。
// 而每一轮工具调用都是一次独立的 API 请求——一次回复里并行查三个工具算一次，
// 分三轮一个一个试就是三次 48 点。所以「想清楚一次查完」在这里是真金白银。
const TOOL_BATCH_PROMPT = `【查东西的时候一次查完】
要用工具查资料时，先把这一轮需要的都想齐，然后**在同一条回复里一次性把它们全发出去**，
不要查一个、看一眼结果、再决定查下一个。
- 比如她提到一本书和一个笔友：同时发 list_books 和 letter_inbox，别分两轮
- 只有当后一步真的依赖前一步的结果时（比如先拿到 id 才能读正文），才允许再开一轮
- 拿不准要不要查的，宁可顺手一起查了，也别为它单开一轮`

const TOOL_DRAWER_PROMPT = `【工具抽屉】
为避免中转站因工具定义过多而截断回复，专用工具平时收在抽屉里。
- 手头没有合适工具时，先调用 open_toolbox；不要声称工具不可用
- 一次选齐当前任务需要的组，下一轮再调用新出现的真正工具
- open_toolbox 只是打开抽屉，不会替你执行查询或写入`

const TOOL_FINALIZE_PROMPT = `工具调用阶段已结束。现在不要再调用任何工具，请根据已有对话和工具结果，直接给用户一条完整的正文回复。`

function appendAnthropicFinalInstruction(messages, prompt = TOOL_FINALIZE_PROMPT) {
  const last = messages[messages.length - 1]
  const block = { type: 'text', text: prompt }
  if (last?.role === 'user') {
    if (Array.isArray(last.content)) last.content.push(block)
    else last.content = [{ type: 'text', text: last.content || '' }, block]
  } else {
    messages.push({ role: 'user', content: [block] })
  }
}

export async function sendMessage({
  permissionCheck,
  connection,
  messages,
  systemPrompt,
  dynamicContext,
  model,
  generationConfig,
  searchConfig,
  moonMemoryConfig,
  mcpServers,
  autoTools,
  onChunk,
  onThinking,
  onStatus,
  onToolCall,
  onFile,
  onAskUser,
  cacheKey,
  albumMessages,
}) {
  if (!connection) throw new Error('未选择连接')
  const provider = normalizeProvider(connection.provider)
  const usedModel = (model || connection.defaultModel || '').trim()
  if (!usedModel) throw new Error('未设置模型')
  // Max Tokens 是输出上限，不是上下文窗口。旧备份/手动输入可能留下超大值；
  // 各家严格线路会把它当成非法请求直接 400，所以请求出口必须再兜一次底。
  const safeGenerationConfig = normalizeGenerationConfig(generationConfig)

  const tools = autoTools !== false ? getAllTools(searchConfig, moonMemoryConfig, onFile, mcpServers, onAskUser) : []
  const hasTools = tools.length > 0 && checkToolSupport(provider, usedModel)

  if (hasTools) {
    return await callWithTools({
      connection, messages, systemPrompt: systemPrompt ? systemPrompt + '\n\n' + TOOL_BATCH_PROMPT : TOOL_BATCH_PROMPT,
      dynamicContext, model: usedModel, generationConfig: safeGenerationConfig,
      tools, provider, searchConfig, moonMemoryConfig, mcpServers, onChunk, onThinking, onStatus, onToolCall, onFile, onAskUser, cacheKey, permissionCheck, albumMessages,
    })
  }
  return await callStream({
    connection, messages, systemPrompt, dynamicContext, model: usedModel, generationConfig: safeGenerationConfig, provider, onChunk, onThinking, onStatus, cacheKey,
  })
}

// 从文本里提取代理混入的工具调用 JSON。标准兼容写法用 name；部分
// 中转/模型（例如 Kiro 兼容线路）会改成 tool_name，却仍把整坨塞进正文。
function extractTextToolCall(text) {
  const re = /\{[^{}]*"(?:name|tool_name)"\s*:\s*"([^"]+)"[^{}]*"arguments"\s*:\s*(\{(?:[^{}]|\{[^{}]*\})*\})[^{}]*\}/s
  const m = text.match(re)
  if (!m) return null
  try {
    // 只保留工具调用 JSON 之前的文本，丢弃之后的内容（模型幻觉出的假结果）
    const before = text.slice(0, m.index).trim()
    return { name: m[1], args: JSON.parse(m[2]), remaining: before }
  } catch { return null }
}

// 过滤掉模型幻觉出的 {"result": ...} 或 [{"id": ...}] 格式假结果
function stripFakeToolResult(text) {
  return text
    .replace(/\{"result"\s*:\s*"[^"]*"\}/g, '')
    .replace(/\[\{"id"\s*:.*?\}\]/gs, '')
    .trim()
}

// 兼容回退会真的再发一次请求，所以判据必须同时出现「具体字段名」和
// 「不支持/未知参数」这类拒绝词。只看见一个笼统的 unsupported 就重试，
// 会把「模型不支持」「内容不支持」之类完全无关的 400 也重复扣一遍。
function hasNamedCompatibilityError(raw, fieldPattern) {
  const text = String(raw || '')
  const rejected = '(?:unknown|unrecognized|unsupported|not\\s+supported|extra|unexpected|invalid|not\\s+allowed|does\\s+not\\s+support)'
  return new RegExp(`(?:${fieldPattern})[^\\n]{0,120}${rejected}|${rejected}[^\\n]{0,120}(?:${fieldPattern})`, 'i').test(text)
}

function isPromptCacheKeyCompatibilityError(raw) {
  return hasNamedCompatibilityError(raw, 'prompt_cache_key')
}

function isPromptCacheHintCompatibilityError(raw) {
  return hasNamedCompatibilityError(raw, 'prompt_cache_options|prompt_cache_breakpoint|cache_control')
}

function isToolsCompatibilityError(raw) {
  return hasNamedCompatibilityError(raw, 'tools?|tool_choice|functions?|function_call')
}

function parseProviderHttpMessage(raw) {
  const text = String(raw || '').trim()
  if (!text) return '上游请求失败'
  try {
    const json = JSON.parse(text)
    const message = json?.error?.message ?? json?.message ?? (typeof json?.error === 'string' ? json.error : '')
    if (typeof message === 'string' && message.trim()) return message.trim()
  } catch { /* 非 JSON 错误页，直接使用原文 */ }
  return text
}

function providerRequestSummary(body) {
  let requestChars = 0
  let serialized = ''
  try {
    serialized = JSON.stringify(body || {})
    requestChars = serialized.length
  } catch { /* 普通请求体不会循环引用 */ }
  const messageCount = Array.isArray(body?.messages)
    ? body.messages.length
    : Array.isArray(body?.contents) ? body.contents.length : 0
  const toolCount = Array.isArray(body?.tools) ? body.tools.length : 0
  const cacheRouting = body?.prompt_cache_key
    ? 'user + prompt_cache_key'
    : body?.user ? 'user' : 'none'
  const cacheHints = body?.prompt_cache_options?.mode === 'explicit'
    ? 'openai-explicit'
    : serialized.includes('"cache_control"') ? 'anthropic-explicit' : 'none'
  return [
    `model: ${body?.model || 'unknown'}`,
    `messages: ${messageCount}`,
    `tools: ${toolCount}`,
    `stream: ${body?.stream === true}`,
    `maxTokens: ${body?.max_completion_tokens ?? body?.max_tokens ?? 'unset'}`,
    `requestChars: ${requestChars}`,
    `cacheRouting: ${cacheRouting}`,
    `cacheHints: ${cacheHints}`,
  ].join('\n')
}

// HTTP 4xx/5xx 是对方服务器明确拒绝了请求，不是前端 JavaScript 崩溃。
// 把原始响应和不含正文/密钥的请求轮廓放进诊断，避免上层拿本地调用栈冒充「前端异常」。
// 429 尤其不能悄悄自动重试：线路可能已经改变状态，第二次存在额外扣费风险。
function providerHttpError(provider, status, raw, body, details) {
  const opts = details || {}
  const upstream = parseProviderHttpMessage(raw)
  // 中转站常在末尾附一长串追踪号；完整值留在诊断里，气泡正文保持能读。
  const visible = upstream.replace(/\s*\([A-Za-z0-9_-]{16,}\)\s*$/, '').trim().slice(0, 220)
  const retryNote = status === 429
    ? '（言叽未自动重试；若短请求能用，可稍后再试或缩短上下文）'
    : ''
  const error = new Error(`${provider} ${status}${opts.userHint || ''}: ${visible || '上游请求失败'}${retryNote}`)
  error.isProviderError = true
  error.status = status
  error.responseDiagnostic = sanitizeResponseDiagnostic([
    `[${provider} HTTP ${status}]`,
    providerRequestSummary(body),
    opts.extraDiagnostic || '',
    '上游原始响应：',
    String(raw || ''),
  ].filter(Boolean).join('\n\n'))
  return error
}

// 工具循环会在一分钟内连续请求模型。小 TPM 套餐常见的失败形态是：前几步
// 已经成功执行，最后一次回传工具结果时被 OpenAI 明确以 rate_limit_exceeded
// 拒绝，并给出精确的重置秒数。这个请求没有进入生成，安全的做法是原地等到
// token 桶复位后只重试这一步；若是笼统 429、没有等待时间，仍交给用户决定，
// 避免对中转站未知的计费/重试语义作猜测。
function openAiTpmRetryDelay(raw) {
  const text = String(raw || '')
  if (!/rate_limit_exceeded/i.test(text) || !/tokens per min(?:ute)?|\bTPM\b/i.test(text)) return 0
  const match = text.match(/please try again in\s+([0-9]+(?:\.[0-9]+)?)\s*(ms|s|sec(?:ond)?s?)/i)
  if (!match) return 0
  const value = Number(match[1])
  if (!Number.isFinite(value) || value <= 0) return 0
  const milliseconds = match[2].toLowerCase() === 'ms' ? value : value * 1000
  // 防止中转站伪造/误写超长等待，把前端悄悄挂住。正常 TPM 重置通常几十秒内。
  return Math.min(30_000, Math.max(250, Math.ceil(milliseconds) + 350))
}

async function fetchOpenAiWithTpmWait(url, options, onStatus) {
  let response = await fetch(url, options)
  if (response.status !== 429) return response
  const raw = await response.clone().text()
  const waitMs = openAiTpmRetryDelay(raw)
  if (!waitMs) return response
  onStatus?.(`额度小憩 ${Math.ceil(waitMs / 1000)} 秒，接着完成这一步…`)
  await new Promise(resolve => setTimeout(resolve, waitMs))
  response = await fetch(url, options)
  return response
}

// ─── Tool-use loop (non-streaming, supports multi-turn) ─────────────────────

async function callWithTools({
  permissionCheck,
  connection, messages, systemPrompt, dynamicContext, model, generationConfig,
  tools, provider, searchConfig, moonMemoryConfig, mcpServers, onChunk, onThinking, onStatus, onToolCall, onFile, onAskUser, cacheKey,
  albumMessages = messages,
}) {
  const { temperature = 0.7, maxTokens = 4096 } = generationConfig || {}
  const safeTemp = provider === 'anthropic' ? Math.min(temperature, 1) : Math.min(temperature, 2)
  const toolDrawer = createToolDrawer(tools)
  const commitGuard = createToolCommitGuard()
  const routedSystemPrompt = toolDrawer.enabled
    ? `${systemPrompt || ''}\n\n${TOOL_DRAWER_PROMPT}`.trim()
    : systemPrompt
  let convo = [...messages]
  let finalText = ''
  // 1021 阿颖：解牌解到一半，正文突然换成另一段安慰的话。原因在这儿：模型先写了一段正文、再调工具，
  // 那段正文已经流到屏幕上了，可收尾只认最后一轮的正文，前面那段落盘时整段被丢掉。
  // 带工具的那几轮里说过的话攒起来，收尾时接在最后一轮前面。
  const carriedText = []
  let usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
  // 已经边生成边吐给 UI 了就别在末尾再整段推一次，否则气泡里会出现两份
  let streamedOut = false
  // 最后一轮的收尾原因，只在 finalText 为空时用来解释「为什么什么都没有」
  let lastFinish = null
  let lastBlock = null
  let responseDiagnostic = ''

  const runTool = async (name, args) => {
    const result = name === TOOL_DRAWER_NAME && toolDrawer.enabled
      ? toolDrawer.open(args?.groups)
      : name === 'ask_user' && onAskUser
        ? await onAskUser(args || {})
        : await executeTool(name, args, { searchConfig, moonMemoryConfig, mcpServers, onStatus, onFile, permissionCheck, albumMessages })
    return commitGuard.observe(name, result)
  }

  for (let iter = 0; iter < commitGuard.requestLimit(); iter++) {
    if (permissionCheck && !await permissionCheck()) throw new Error('主动联系已关闭')
    const forceFinalize = iter === commitGuard.requestLimit() - 1
    const roundTools = forceFinalize ? [] : commitGuard.toolsForRound(iter, toolDrawer.getTools())
    const formattedTools = formatToolsForProvider(roundTools, provider)
    const finalizePrompt = commitGuard.finalizePrompt(TOOL_FINALIZE_PROMPT)
    onStatus?.(forceFinalize ? '整理回答…' : iter === 0 ? '思考中...' : '继续思考...')

    // ── OpenAI ──────────────────────────────────────────────────────
    if (provider === 'openai') {
      const url = buildApiUrl(connection.baseUrl, 'openai')
      const baseMsgs = buildOpenAIMessages(convo, routedSystemPrompt, iter === 0 ? dynamicContext : undefined)
      if (forceFinalize) baseMsgs.push({ role: 'user', content: finalizePrompt })
      const cacheHintMode = cacheKey ? getOpenAICacheHintMode(model) : null
      const bodyMsgs = addOpenAICacheBreakpoints(baseMsgs, cacheHintMode)
      // 流式：非流式请求在模型思考的几十秒里一个字节都不发，中转站/代理会把它
      // 当空闲连接掐掉——上游照样出字照样计费，前端只看见 Failed to fetch。
      // （Anthropic 分支同款坑已在 233ac5c 修过，这条是同一个病）
      const body = { model, messages: bodyMsgs, stream: true, stream_options: { include_usage: true } }
      // 粘性路由键：中转站背后是一堆后端节点，不带这个字段同一个对话可能每轮
      // 落到不同节点上——缓存写在 A 读不到，于是「只写不读」，写还按 1.25 倍收钱。
      // 用每个对话一个稳定 id（不是全局固定），不同对话不互相挤同一个节点。（0726）
      if (cacheKey) {
        // user 保留给会拿它做粘性路由的中转站；prompt_cache_key 是 OpenAI 官方缓存路由键。
        body.user = cacheKey
        body.prompt_cache_key = cacheKey
      }
      // GPT-5.6+ 关闭「最后一条动态 user」上的隐式写点，只写上面明确标记的
      // 稳定历史。Claude 兼容线路使用 block 里的 cache_control，无此根字段。
      if (cacheHintMode === 'openai') body.prompt_cache_options = { mode: 'explicit' }
      if (needsCompletionTokens(model)) {
        body.max_completion_tokens = maxTokens
      } else {
        if (!skipTemperature(model, generationConfig)) body.temperature = safeTemp
        body.max_tokens = maxTokens
      }
      if (formattedTools.length) { body.tools = formattedTools; body.tool_choice = 'auto' }
      const hdrs = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + connection.apiKey }
      let resp = await fetchOpenAiWithTpmWait(url, { method: 'POST', headers: hdrs, body: JSON.stringify(body) }, onStatus)
      if (!resp.ok && resp.status === 400) {
        const firstErrText = await resp.text()
        let fallbackReason = ''
        // 自动重试只用于错误正文明确点名的不兼容字段。笼统 400（例如
        // bad_response_status_code / 内容审查）不能猜着连发，否则一条消息会在后台
        // 变成 2～5 个请求，最后的 429 还会把真正的首个 400 盖掉。
        if (body.max_tokens != null && isMaxTokensParamError(firstErrText)) {
          body.max_completion_tokens = body.max_tokens; delete body.max_tokens; delete body.temperature
          rememberCompletionTokens(model)
          fallbackReason = 'max_tokens→max_completion_tokens'
        } else if (body.temperature != null && isTemperatureParamError(firstErrText)) {
          delete body.temperature
          fallbackReason = 'temperature'
        } else if (cacheHintMode && isPromptCacheHintCompatibilityError(firstErrText)) {
          body.messages = baseMsgs
          delete body.prompt_cache_options
          fallbackReason = 'prompt cache hints'
        } else if (body.prompt_cache_key && isPromptCacheKeyCompatibilityError(firstErrText)) {
          delete body.prompt_cache_key
          fallbackReason = 'prompt_cache_key'
        } else if (body.tools && isToolsCompatibilityError(firstErrText)) {
          delete body.tools; delete body.tool_choice
          fallbackReason = 'tools'
        }
        if (!fallbackReason) {
          throw providerHttpError('OpenAI', 400, firstErrText, body)
        }
        onStatus?.(`线路不兼容 ${fallbackReason}，仅重试一次…`)
        resp = await fetchOpenAiWithTpmWait(url, { method: 'POST', headers: hdrs, body: JSON.stringify(body) }, onStatus)
        if (!resp.ok) {
          const retryErrText = await resp.text()
          throw providerHttpError('OpenAI', resp.status, retryErrText, body, {
            extraDiagnostic: `compatibilityRetry: ${fallbackReason}\n首次 400 响应：\n${firstErrText}`,
          })
        }
      }
      if (!resp.ok) throw providerHttpError('OpenAI', resp.status, await resp.text(), body)
      const data = await streamOpenAIMessage(resp, (t) => { streamedOut = true; onChunk?.(t) }, onThinking)
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, data.responseDiagnostic)
      lastFinish = data.finish_reason
      if (data.usage) accUsage(usage, {
        // OpenAI 官方: prompt_tokens_details.cached_tokens；DeepSeek: prompt_cache_hit_tokens
        p: data.usage.promptTokens, c: data.usage.completionTokens,
        cached: data.usage.cachedTokens, cacheWrite: data.usage.cacheWriteTokens,
      })
      const msg = data.message
      assertStreamComplete({
        text: msg.content || '',
        usage,
        streamComplete: data.streamComplete,
        responseDiagnostic,
      }, { provider, finishReason: data.finish_reason })
      if (msg.tool_calls?.length) {
        // 最后一轮没有下发工具；若不兼容的上游仍伪造 tool_calls，
        // 也绝不再执行或追加请求，有正文就保留正文。
        if (forceFinalize) {
          finalText = stripFakeToolResult(msg.content || '')
          break
        }
        { const t = stripFakeToolResult(msg.content || '').trim(); if (t) carriedText.push(t) }
        onToolCall?.(msg.tool_calls.map((t) => t.function.name))
        const aMsg = { role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls }
        if (msg.reasoning_content) aMsg.reasoning_content = msg.reasoning_content
        convo.push(aMsg)
        for (const tc of msg.tool_calls) {
          // 参数 JSON 可能被 max_tokens 截断在字符串中间（make_file 长内容最容易撞），
          // 直接 JSON.parse 会把 Unterminated string 炸给用户；改为回传错误让模型重试更短的内容
          let args
          try {
            args = JSON.parse(tc.function.arguments || '{}')
          } catch (e) {
            const truncated = data.finish_reason === 'length'
            convo.push({
              role: 'tool', tool_call_id: tc.id,
              content: `工具参数 JSON 解析失败${truncated ? '（输出被 max_tokens 截断）' : ''}: ${e.message}。请把内容大幅精简后重试，或拆成多个更小的文件。`,
            })
            continue
          }
          const result = compressToolResult(await runTool(tc.function.name, args))
          convo.push({ role: 'tool', tool_call_id: tc.id, content: result })
        }
        continue
      }
      // 部分代理（如带 -thinking 后缀的模型）不走标准 tool_calls 字段，
      // 而是把工具调用 JSON 直接混入文本输出；执行后直接返回结果，不再循环（避免二次 LLM 乱生成）
      if (msg.content) {
        const textTc = extractTextToolCall(msg.content)
        if (textTc) {
          // 文本 JSON 不属于供应商保证过的 tool_calls 协议，必须再对照本轮实际
          // 下发的工具清单。否则模型写一段 JSON 就可能调用未启用的工具。
          const advertised = roundTools.some((tool) => tool.name === textTc.name)
          if (!advertised) {
            const cleanPrefix = stripFakeToolResult(textTc.remaining)
            const unavailable = `我刚才想调用工具「${textTc.name}」，但它当前没有启用，所以没有执行，也没有写入或修改任何内容。`
            finalText = cleanPrefix ? `${cleanPrefix}\n\n${unavailable}` : unavailable
            break
          }
          onToolCall?.([textTc.name])
          try {
            const result = compressToolResult(await runTool(textTc.name, textTc.args))
            const cleanPrefix = stripFakeToolResult(textTc.remaining)
            finalText = cleanPrefix ? `${cleanPrefix}\n\n${result}` : result
          } catch (e) {
            finalText = stripFakeToolResult(textTc.remaining) || `工具调用失败: ${e.message}`
          }
          break
        }
      }
      finalText = stripFakeToolResult(msg.content || '')
      // reasoning_content 已经在流里边收边吐了，这里不能再整段推一次（会出现两份思考）
      break
    }

    // ── Anthropic ────────────────────────────────────────────────────
    if (provider === 'anthropic') {
      const url = buildApiUrl(connection.baseUrl, 'anthropic')
      // 每次迭代都传 dynamicContext：工具循环后续步骤不再丢失注入内容；
      // buildAnthropicMessages 保证注入永远在断点后，不影响缓存命中
      const bodyMsgs = buildAnthropicMessages(convo, dynamicContext)
      if (forceFinalize) appendAnthropicFinalInstruction(bodyMsgs, finalizePrompt)
      // ⚠️ 必须流式。非流式的话，模型思考那几十秒里这条连接一个字节都不吐，
      // 中转站/代理/CDN 很容易按「空闲连接」把它掐掉——上游其实已经生成完并计了费，
      // 前端拿到的却是 Failed to fetch（0727 阿颖报的「后台有输出但前端报错」）。
      // 流式之后 SSE 一直有事件流过，连接不会被判死，她也能边看边等。
      const body = { model, max_tokens: maxTokens, messages: bodyMsgs, stream: true }
      if (!skipTemperature(model, generationConfig)) body.temperature = safeTemp
      if (formattedTools.length) body.tools = formattedTools
      // ⚠️ 这里**绝对不要**加 metadata:{user_id}。openai 分支那个 body.user 是好的，
      // 但 Anthropic 原生格式的 metadata 会让阿颖用的中转站（goodreamapi）直接 503
      // 「生成失败，重roll」。0728 服务器实测：不带 metadata 3/3 成功且缓存精确命中，
      // 带 metadata 3/3 硬失败。它同时解释了「缓存只写不读」（每次重roll换后端节点）、
      // 偶发 503、以及首字 4 秒后断流。粘性路由的好意在这家中转站上是反效果。
      if (routedSystemPrompt?.trim()) {
        body.system = [{ type: 'text', text: routedSystemPrompt, cache_control: { type: 'ephemeral', ttl: '1h' } }]
      }
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': connection.apiKey,
          'anthropic-version': '2023-06-01',
          // extended-cache-ttl 是 ttl:'1h' 生效的必要 beta 头，缺了会退回 5 分钟缓存
          'anthropic-beta': 'prompt-caching-2024-07-31,extended-cache-ttl-2025-04-11',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
      })
      if (!resp.ok) throw new Error('Anthropic ' + resp.status + ': ' + (await resp.text()).slice(0, 200))
      const data = await streamAnthropicBlocks(resp, (t) => { streamedOut = true; onChunk?.(t) }, onThinking)
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, data.responseDiagnostic)
      lastFinish = data.stop_reason
      if (data.usage) {
        // Anthropic 的 input_tokens 不含缓存部分，归一化成总输入便于算命中率
        const cr = data.usage.cachedTokens || 0
        const cw = data.usage.cacheWriteTokens || 0
        accUsage(usage, { p: data.usage.promptTokens, c: data.usage.completionTokens, cached: cr, cacheWrite: cw })
      }
      const anthropicText = data.content?.filter((b) => b.type === 'text').map((b) => b.text).join('') || ''
      assertStreamComplete({
        text: anthropicText,
        usage,
        streamComplete: data.streamComplete,
        responseDiagnostic,
      }, { provider, finishReason: data.stop_reason })
      const toolBlocks = data.content?.filter((b) => b.type === 'tool_use') || []
      if (toolBlocks.length) {
        if (forceFinalize) {
          finalText = anthropicText
          break
        }
        if (anthropicText.trim()) carriedText.push(anthropicText.trim())
        // 一次回复可能含多个 tool_use，每个都必须有对应 tool_result，否则 API 400
        onToolCall?.(toolBlocks.map((b) => b.name))
        convo.push({ role: 'assistant', content: data.content })
        const results = []
        for (const tb of toolBlocks) {
          const result = compressToolResult(await runTool(tb.name, tb.input || {}))
          results.push({ type: 'tool_result', tool_use_id: tb.id, content: result })
        }
        convo.push({ role: 'user', content: results })
        continue
      }
      finalText = anthropicText
      break
    }

    // ── Gemini ───────────────────────────────────────────────────────
    if (provider === 'gemini') {
      const apiVer = geminiApiVersion(model)
      let base = connection.baseUrl || `https://generativelanguage.googleapis.com/${apiVer}`
      if (!base.includes('/v1')) base = base.replace(/\/$/, '') + '/' + apiVer
      base = base.replace(/\/$/, '')
      const url = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
      const contents = buildGeminiContents(convo, routedSystemPrompt, iter === 0 ? dynamicContext : undefined)
      if (forceFinalize) contents.push({ role: 'user', parts: [{ text: finalizePrompt }] })
      const body = {
        contents,
        generationConfig: { temperature: safeTemp, maxOutputTokens: maxTokens },
        safetySettings: geminiSafetyOff(),
      }
      if (formattedTools.length) body.tools = formattedTools
      const resp = await geminiFetch(url, connection.apiKey, JSON.stringify(body))
      if (!resp.ok) throw new Error('Gemini ' + resp.status + ': ' + (await resp.text()).slice(0, 200))
      const data = await streamGeminiParts(resp, (t) => { streamedOut = true; onChunk?.(t) })
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, data.responseDiagnostic)
      const gu = data.usageMetadata
      if (gu) accUsage(usage, { p: gu.promptTokens, c: gu.completionTokens, cached: gu.cachedTokens })
      lastFinish = data.candidates?.[0]?.finishReason
      lastBlock = data.promptFeedback?.blockReason
      const parts = data.candidates?.[0]?.content?.parts || []
      const geminiText = parts.filter((p) => p.text).map((p) => p.text).join('')
      assertStreamComplete({
        text: geminiText,
        usage,
        streamComplete: data.streamComplete,
        responseDiagnostic,
      }, { provider, finishReason: lastFinish, blockReason: lastBlock })
      const fcPart = parts.find((p) => p.functionCall)
      if (fcPart) {
        if (forceFinalize) {
          finalText = geminiText
          break
        }
        if (geminiText.trim()) carriedText.push(geminiText.trim())
        const fc = fcPart.functionCall
        onToolCall?.([fc.name])
        convo.push({ role: 'assistant', content: '', functionCall: fc })
        const result = compressToolResult(await runTool(fc.name, fc.args || {}))
        convo.push({ role: 'function', content: result, functionResponse: { name: fc.name, response: { result } } })
        continue
      }
      finalText = geminiText
      break
    }

    break
  }

  // 空回一律抛错，别当成一次正常回复落盘（详见 assertNotEmpty 上方注释）
  if (carriedText.length) finalText = [...carriedText, finalText].filter((t) => t && t.trim()).join('\n\n')
  finalText = commitGuard.reconcile(finalText)
  assertNotEmpty({ text: finalText, usage, responseDiagnostic }, { provider, finishReason: lastFinish, blockReason: lastBlock })
  if (!streamedOut) onChunk?.(finalText)
  return { text: finalText, usage, responseDiagnostic: responseDiagnostic || undefined }
}

// ─── Streaming (no tools) ───────────────────────────────────────────────────

async function callStream({ connection, messages, systemPrompt, dynamicContext, model, generationConfig, provider, onChunk, onThinking, onStatus, cacheKey }) {
  const { temperature = 0.7, maxTokens = 4096 } = generationConfig || {}
  const safeTemp = provider === 'anthropic' ? Math.min(temperature, 1) : Math.min(temperature, 2)

  if (provider === 'openai') {
    const url = buildApiUrl(connection.baseUrl, 'openai')
    const baseMsgs = buildOpenAIMessages(messages, systemPrompt, dynamicContext)
    const cacheHintMode = cacheKey ? getOpenAICacheHintMode(model) : null
    const bodyMsgs = addOpenAICacheBreakpoints(baseMsgs, cacheHintMode)
    const body = { model, messages: bodyMsgs, stream: true, stream_options: { include_usage: true } }
    if (cacheKey) {
        // user 保留给会拿它做粘性路由的中转站；prompt_cache_key 是 OpenAI 官方缓存路由键。
        body.user = cacheKey
        body.prompt_cache_key = cacheKey
      } // 粘性路由
    if (cacheHintMode === 'openai') body.prompt_cache_options = { mode: 'explicit' }
    if (needsCompletionTokens(model)) {
      body.max_completion_tokens = maxTokens
    } else {
      if (!skipTemperature(model, generationConfig)) body.temperature = safeTemp
      body.max_tokens = maxTokens
    }
    const hdrs = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + connection.apiKey }
    let resp = await fetchOpenAiWithTpmWait(url, { method: 'POST', headers: hdrs, body: JSON.stringify(body) }, onStatus)
    if (!resp.ok && resp.status === 400) {
      const firstErrText = await resp.text()
      // 无工具分支同样只对明确点名的不兼容缓存字段做一次回退；通用 400
      // 原样抛出，避免自动重试触发 429、也避免把首个错误证据吃掉。
      let fallbackReason = ''
      if (body.max_tokens != null && isMaxTokensParamError(firstErrText)) {
        body.max_completion_tokens = body.max_tokens; delete body.max_tokens; delete body.temperature
        rememberCompletionTokens(model)
        fallbackReason = 'max_tokens→max_completion_tokens'
      } else if (body.temperature != null && isTemperatureParamError(firstErrText)) {
        delete body.temperature
        fallbackReason = 'temperature'
      } else if (cacheHintMode && isPromptCacheHintCompatibilityError(firstErrText)) {
        body.messages = baseMsgs
        delete body.prompt_cache_options
        fallbackReason = 'prompt cache hints'
      } else if (body.prompt_cache_key && isPromptCacheKeyCompatibilityError(firstErrText)) {
        delete body.prompt_cache_key
        fallbackReason = 'prompt_cache_key'
      }
      if (!fallbackReason) {
        throw providerHttpError('OpenAI', 400, firstErrText, body)
      }
      resp = await fetchOpenAiWithTpmWait(url, { method: 'POST', headers: hdrs, body: JSON.stringify(body) }, onStatus)
      if (!resp.ok) {
        const retryErrText = await resp.text()
        throw providerHttpError('OpenAI', resp.status, retryErrText, body, {
          extraDiagnostic: `compatibilityRetry: ${fallbackReason}\n首次 400 响应：\n${firstErrText}`,
        })
      }
    }
    if (!resp.ok) {
      const e = await resp.text()
      const hint = resp.status === 405 ? '（检查 Base URL 是否含 /v1）' : resp.status === 403 ? '（API Key 无效）' : ''
      throw providerHttpError('OpenAI', resp.status, e, body, { userHint: hint })
    }
    let finishReason = null
    const out = await streamSSE(resp, (json) => {
      if (json.choices?.[0]?.finish_reason) finishReason = json.choices[0].finish_reason
      // DeepSeek reasoning_content
      const thinking = json.choices?.[0]?.delta?.reasoning_content
      if (thinking) { onThinking?.(thinking); return null }
      return json.choices?.[0]?.delta?.content || null
    }, onChunk, (json) => {
      if (!json.usage) return null
      return {
        promptTokens: json.usage.prompt_tokens,
        completionTokens: json.usage.completion_tokens,
        cachedTokens: json.usage.prompt_tokens_details?.cached_tokens
          ?? json.usage.input_tokens_details?.cached_tokens
          ?? json.usage.prompt_cache_hit_tokens
          ?? json.usage.cache_read_input_tokens
          ?? 0,
        cacheWriteTokens: json.usage.prompt_tokens_details?.cache_write_tokens
          ?? json.usage.input_tokens_details?.cache_write_tokens
          ?? json.usage.cache_creation_input_tokens
          ?? 0,
      }
    })
    return assertNotEmpty(
      assertStreamComplete(out, { provider: 'OpenAI', finishReason }),
      { provider: 'OpenAI', finishReason }
    )
  }

  if (provider === 'anthropic') {
    const url = buildApiUrl(connection.baseUrl, 'anthropic')
    const bodyMsgs = buildAnthropicMessages(messages, dynamicContext)
    // 3-7 及 4 系列以上（opus-4-8 / sonnet-4-6 / haiku-4-5，未来 opus-5-x 等）都支持 extended thinking
    const isThinkingModel = (model || '').includes('3-7') || /claude-[a-z]+-([4-9]|\d{2,})/.test(model || '')
    const body = { model, max_tokens: maxTokens, messages: bodyMsgs, stream: true }
    // ⚠️ 同上：Anthropic 原生格式禁止加 metadata:{user_id}，中转站会 503（0728 实测）
    if (systemPrompt?.trim()) {
      body.system = [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral', ttl: '1h' } }]
    }
    if (isThinkingModel && onThinking) {
      // 4.6 以后（含 opus-5）只认 adaptive：再发 {type:'enabled', budget_tokens}
      // 会被 400 顶回来，temperature 也不许带。display:'summarized' 是必须的——
      // 这几代默认 display:'omitted'，思考块照发但正文是空的（我自己那边 0727 就
      // 是这么冻住的，见 project-thinking-hook-stale-0727）
      const adaptiveOnly = /claude-[a-z]+-(4-[6-9]|[5-9]|\d{2,})/.test(model || '')
      if (adaptiveOnly) {
        body.thinking = { type: 'adaptive', display: 'summarized' }
      } else {
        // budget_tokens 必须**严格小于** max_tokens，否则 400。
        // 原来写 Math.min(maxTokens, 8000)：maxTokens 是默认的 4096 时，
        // budget 正好等于 max_tokens，整条请求直接被拒。
        const budget = Math.min(8000, maxTokens - 1024)
        if (budget >= 1024) {
          body.thinking = { type: 'enabled', budget_tokens: budget }
          body.temperature = 1  // 老一代的 extended thinking 要求 temp=1
        }
      }
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': connection.apiKey,
        'anthropic-version': '2023-06-01',
        // extended-cache-ttl 是 ttl:'1h' 生效的必要 beta 头，缺了会退回 5 分钟缓存
        'anthropic-beta': 'prompt-caching-2024-07-31,extended-cache-ttl-2025-04-11',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    })
    if (!resp.ok) throw new Error('Anthropic ' + resp.status + ': ' + (await resp.text()).slice(0, 200))
    let finishReason = null
    const out = await streamSSE(resp, (json) => {
      if (json.type === 'message_delta' && json.delta?.stop_reason) finishReason = json.delta.stop_reason
      if (json.type === 'content_block_delta') {
        if (json.delta?.type === 'thinking_delta') { onThinking?.(json.delta.thinking); return null }
        if (json.delta?.type === 'text_delta') return json.delta.text
      }
      return null
    }, onChunk, (json) => {
      if (json.type === 'message_start' && json.message?.usage) {
        const u = json.message.usage
        const cr = u.cache_read_input_tokens || 0
        const cw = u.cache_creation_input_tokens || 0
        return { promptTokens: (u.input_tokens || 0) + cr + cw, cachedTokens: cr, cacheWriteTokens: cw }
      }
      if (json.type === 'message_delta' && json.usage?.output_tokens != null) {
        return { completionTokens: json.usage.output_tokens }
      }
      return null
    })
    return assertNotEmpty(
      assertStreamComplete(out, { provider: 'Anthropic', finishReason }),
      { provider: 'Anthropic', finishReason }
    )
  }

  if (provider === 'gemini') {
    const apiVer = geminiApiVersion(model)
    let base = connection.baseUrl || `https://generativelanguage.googleapis.com/${apiVer}`
    if (!base.includes('/v1')) base = base.replace(/\/$/, '') + '/' + apiVer
    base = base.replace(/\/$/, '')
    const url = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
    const contents = buildGeminiContents(messages, systemPrompt, dynamicContext)
    const resp = await geminiFetch(url, connection.apiKey,
      JSON.stringify({ contents, generationConfig: { temperature: safeTemp, maxOutputTokens: maxTokens }, safetySettings: geminiSafetyOff() }))
    if (!resp.ok) throw new Error('Gemini ' + resp.status + ': ' + (await resp.text()).slice(0, 200))
    let finishReason = null
    let blockReason = null
    const out = await streamSSE(resp, (json) => {
      if (json.candidates?.[0]?.finishReason) finishReason = json.candidates[0].finishReason
      if (json.promptFeedback?.blockReason) blockReason = json.promptFeedback.blockReason
      return json.candidates?.[0]?.content?.parts?.[0]?.text || null
    }, onChunk, (json) => {
      const um = json.usageMetadata
      if (!um) return null
      return {
        promptTokens: um.promptTokenCount,
        completionTokens: um.candidatesTokenCount,
        cachedTokens: um.cachedContentTokenCount || 0,
      }
    })
    return assertNotEmpty(
      assertStreamComplete(out, { provider: 'Gemini', finishReason, blockReason }),
      { provider: 'Gemini', finishReason, blockReason }
    )
  }

  throw new Error('不支持的 provider: ' + provider)
}

// OpenAI 流式 + 工具调用：把 SSE 增量还原成 choices[0] 那个形状（message / finish_reason），
// 工具循环那边不用改判断逻辑。tool_calls 的 arguments 是分片字符串，按 index 攒。
//
// 文本要过一道闸：有些中转站模型不走 tool_calls 字段，而是把工具调用 JSON 直接混在
// 正文里（下游的 extractTextToolCall 就是为它们兜的底）。真吐给 UI 的话，阿颖会先看见
// 一坨 {"name":...} 再被最终结果换掉。所以碰到 `{"` 开头的疑似 JSON 就把后面的话全扣住
// 不发——反正气泡最终落的是 finalText，扣住的部分不会丢。
// ── 中转站的终止哨兵漏进正文（0729）──
// 标准 SSE 用 `data: [DONE]` 整行做终止符，三个解析器都按整行匹配丢掉了。但阿颖新换的
// 按次渠道会**把它当正文**塞进 delta 里发下来，于是 `[done]` 跟着话一起显示出来。
//
// 判据（不是我们的锅）：思考总结那条调用**根本不带 system prompt**——summarizeThinking
// 只发一条 user 消息——却同样冒 [done]。所以不可能是我们教给模型的那套方括号标签
// （[MSG]/[breath]/[voice]/[music:]/[call]/[sticker:]/[glow] 都写在 system 里）被模仿。
// 是链路带来的。上游不归我们管，就在入口剥掉：正文、朗读、落盘、导出一处都不留。
const SENTINEL_RE = /\[\s*\/?\s*(?:DONE|Done|done)\s*\]/g
function stripSentinel(s) {
  return typeof s === 'string' ? s.replace(SENTINEL_RE, '') : s
}
// 流式还有一层麻烦：哨兵可能被 TCP 拆成 `[do` + `ne]` 两个增量，逐块 replace 抓不到。
// 所以末尾像半个哨兵的部分先扣住不发，等下一块拼齐再判断。返回 [可放行, 继续攒着]。
// 误伤的只是正常方括号标签开头的一两个字符，下一个增量就放行，看不出来。
function releaseSentinelSafe(s) {
  const t = stripSentinel(s)
  const m = t.match(/\[[A-Za-z/\s]{0,4}$/)
  return m ? [t.slice(0, m.index), t.slice(m.index)] : [t, '']
}

// SSE 规范允许 `data:` 后面没有空格，Windows/部分代理还会留下 `\r`。
// 旧解析器只认 `data: `，会把合法事件整行跳过，最后看起来像付了钱却空回。
function readSseData(line) {
  if (typeof line !== 'string' || !line.startsWith('data:')) return null
  let data = line.slice(5)
  if (data.startsWith(' ')) data = data.slice(1)
  if (data.endsWith('\r')) data = data.slice(0, -1)
  return data
}

// 只保留真正异常的响应片段，不把每次正常聊天全文重复存一份。
// 内容先脱敏、剥掉巨大的 data URL，再限制总长；它会随消息存进 IndexedDB，
// 出问题时可以在气泡下方展开查看，退出重进后也还在。
const RESPONSE_DIAGNOSTIC_MAX = 12000
function sanitizeResponseDiagnostic(raw) {
  // 正常响应没有诊断信息时传进来的是 undefined。JSON.stringify(undefined) 仍是
  // undefined，旧代码紧接着调用 .replace()，导致每条成功回复都在收尾阶段假装断线。
  if (raw == null) return ''
  let text
  try { text = typeof raw === 'string' ? raw : JSON.stringify(raw) } catch { text = String(raw) }
  if (text == null) return ''
  text = String(text).replace(/data:[^;,\s]+;base64,[A-Za-z0-9+/_=-]+/gi, '[图片数据已省略]')
  return redactSecrets(text).slice(0, RESPONSE_DIAGNOSTIC_MAX)
}
function mergeResponseDiagnostic(current, raw, label = '') {
  const clean = sanitizeResponseDiagnostic(raw)
  if (!clean) return current || ''
  const entry = label ? `[${label}]\n${clean}` : clean
  const joined = current ? `${current}\n\n${entry}` : entry
  return joined.slice(0, RESPONSE_DIAGNOSTIC_MAX)
}
function attachResponseMetadata(error, result) {
  if (result?.responseDiagnostic) {
    error.responseDiagnostic = sanitizeResponseDiagnostic(result.responseDiagnostic)
  }
  if (result?.usage && Object.values(result.usage).some((n) => Number(n) > 0)) {
    // 请求失败不等于没计费。把已经收到的 usage 带到上层，账单页仍能记下这轮。
    error.usage = result.usage
  }
  return error
}

async function streamOpenAIMessage(resp, onText, onThinking) {
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  const msg = { role: 'assistant', content: '' }
  const toolCalls = []
  const usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 }
  let finishReason = null
  let buf = ''
  let pending = ''   // 还没放行的正文
  let gated = false  // 撞上疑似 JSON 后就一直扣着
  let dropped = 0    // 解析失败被丢弃的 SSE 事件数
  let responseDiagnostic = ''
  let streamComplete = false

  const flushText = () => {
    if (gated) return
    const at = pending.search(/\{\s*"/)
    if (at === -1) {
      const [out, hold] = releaseSentinelSafe(pending)
      pending = hold
      if (out) onText?.(out)
      return
    }
    if (at > 0) {
      const out = stripSentinel(pending.slice(0, at))
      if (out) onText?.(out)
    }
    pending = pending.slice(at)
    gated = true
  }

  const handleLine = (line) => {
    const raw = readSseData(line)
    if (raw == null || raw === '') return
    if (raw.trim() === '[DONE]') { streamComplete = true; return }
    let json
    try { json = JSON.parse(raw) } catch {
      dropped++
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, raw, 'OpenAI SSE 解析失败')
      warnBadEvent(raw)
      return
    }

    if (json.usage) {
      usage.promptTokens = json.usage.prompt_tokens || 0
      usage.completionTokens = json.usage.completion_tokens || 0
      const details = json.usage.prompt_tokens_details || json.usage.input_tokens_details || {}
      usage.cachedTokens = details.cached_tokens ?? json.usage.prompt_cache_hit_tokens ?? json.usage.cache_read_input_tokens ?? 0
      usage.cacheWriteTokens = details.cache_write_tokens ?? json.usage.cache_creation_input_tokens ?? 0
    }
    const ch = json.choices?.[0]
    if (!ch) return
    if (ch.finish_reason) finishReason = ch.finish_reason
    const d = ch.delta || {}
    if (d.reasoning_content) {
      msg.reasoning_content = (msg.reasoning_content || '') + d.reasoning_content
      onThinking?.(d.reasoning_content)
    }
    if (d.content) { msg.content += d.content; pending += d.content; flushText() }
    for (const tc of d.tool_calls || []) {
      const i = tc.index ?? 0
      const slot = toolCalls[i] || (toolCalls[i] = { id: '', type: 'function', function: { name: '', arguments: '' } })
      if (tc.id) slot.id = tc.id
      if (tc.function?.name) slot.function.name += tc.function.name
      if (tc.function?.arguments) slot.function.arguments += tc.function.arguments
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const l of lines) handleLine(l)
  }
  buf += decoder.decode()
  if (buf) handleLine(buf)

  const filled = toolCalls.filter(Boolean)
  if (filled.length) msg.tool_calls = filled
  msg.content = stripSentinel(msg.content) + badEventNote(dropped)   // 气泡最终落的是这个，被拆开的哨兵在这里补剥
  return {
    message: msg,
    finish_reason: finishReason,
    usage,
    streamComplete,
    responseDiagnostic: responseDiagnostic || undefined,
  }
}

// ─── SSE 坏事件记账 ─────────────────────────────────────────────────────────
// 这三处解析以前都是 `catch {}` / `catch { return }`：中转站吐一个畸形事件，
// 那一段文字或那次工具调用就凭空消失了，前端还把残缺回复当成功落盘存进历史。
// 现在记账 + 控制台告警，收尾时在正文末尾明说「这条不完整」——
// 宁可气泡丑一点，也别让她把缺字的回复当成涟言的原话。
function warnBadEvent(raw) {
  console.warn('[言叽] SSE 事件解析失败，已丢弃：', String(raw).slice(0, 200))
}
function badEventNote(n) {
  return n > 0 ? `\n\n> ⚠️ 传输中有 ${n} 个数据包没解析出来，这条回复可能缺字或漏了工具调用。` : ''
}

// ─── 空回：上游收了钱，一个字都没送到 ───────────────────────────────────────
// 三家 provider 都会返回「HTTP 200 但正文为空」的响应：链路把 JSON 截断了、
// 内容被安全层整条拦了、max_tokens 全烧在思考里没轮到正文。以前这三条路径
// 一律 `finalText = ''` 交出去，前端当成一次正常回复落盘——她看到的是
// 「他空回了我一轮」，中转站后台却有实打实的输出和扣费记录
// （0809 阿颖用 Gemini 抽塔罗遇到，站长的说法是「丢包」）。
//
// 链路丢包我们治不了，但「丢包时她被蒙在鼓里」能治：照实抛错，
// 走上层的 [错误] 气泡（可删、不进 L0、不污染下一轮上下文）。
const EMPTY_NOTE_RE = /^\s*>\s*⚠️[^\n]*$/gm   // 只剩坏事件警告 = 仍然算空回

// 只有「链路断了」才值得自动重试：措辞里带 connection closed 会命中
// Chat/index.jsx 的 MID_STREAM_CUT_RE，那边会免费重试一次（缓存刚写完，几乎不花钱）。
// 长度耗尽和内容拦截重试多少次都是同一个结果，只会白烧钱，所以措辞里绝不带这几个词。
const PROVIDER_LABEL = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini' }

function emptyReplyError(rawProvider, finishReason, blockReason) {
  const provider = PROVIDER_LABEL[rawProvider] || rawProvider
  const r = String(finishReason || '').toLowerCase()
  const b = String(blockReason || '')
  if (b) {
    return new Error(`${provider} 返回空回复：整条请求被上游内容安全层拦下（blockReason: ${b}）。换个说法重发，或在连接设置里切到别家同款模型。`)
  }
  if (r === 'length' || r === 'max_tokens') {
    return new Error(`${provider} 返回空回复：输出长度上限用完了，正文一个字都没轮到（通常是思考占满了额度）。把连接设置里的 max_tokens 调大，或换个不那么费思考的模型。`)
  }
  if (r === 'safety' || r === 'recitation' || r === 'content_filter' || r === 'refusal') {
    return new Error(`${provider} 返回空回复：内容被上游安全层整条拦下（finishReason: ${finishReason}）。这层在对方服务器上，咱们这边过滤不掉——换个说法重发试试。`)
  }
  if (r === 'tool_calls' || r === 'tool_use') {
    // 工具循环跑满 6 轮还在要工具，一句正文都没写：模型卡在自问自答里了，重试没用
    return new Error(`${provider} 返回空回复：模型连着调用工具但始终没写正文（工具循环已达上限）。换个说法重发，或临时关掉几个用不上的工具。`)
  }
  // finishReason 是 stop/STOP 或者干脆没有，却什么都没送回来：这就是丢包的样子。
  // 上游多半已经生成完并计了费，内容断在了送回来的路上。
  // ⚠️ 措辞里不要写「正在自动重试」——重不重试是上层按 !retried 决定的，
  // 第二次失败时这句话会原样显示给她，等于撒谎。只描述发生了什么。
  return new Error(`${provider} 返回空回复（connection closed）：上游可能已经生成并计费，但内容没送到——多半是链路丢包，重发一次通常就好。`)
}

function incompleteReplyError(rawProvider, finishReason, blockReason) {
  const provider = PROVIDER_LABEL[rawProvider] || rawProvider
  const r = String(finishReason || '').toLowerCase()
  const b = String(blockReason || '')
  if (b) {
    return new Error(`${provider} 的回复生成到一半被上游内容安全层拦下（blockReason: ${b}），已收到的文字保留在上面。`)
  }
  if (/^(?:length|max_tokens|max_output_tokens)$/.test(r)) {
    return new Error(`${provider} 的回复达到输出长度上限，没能说完；已收到的文字保留在上面。把连接设置里的 max_tokens 调大再试。`)
  }
  if (/safety|recitation|content_filter|refusal|blocklist|prohibited|spii|image_safety/.test(r)) {
    return new Error(`${provider} 的回复生成到一半被上游安全层截断（finishReason: ${finishReason}），已收到的文字保留在上面。`)
  }
  return new Error(`${provider} 回复传输中断（connection closed）：已收到的文字保留在上面，但结尾确认事件没有送到。`)
}

// 有正文并不代表完整：连接在半句时断开，旧逻辑仍会把它当作正常回复落盘。
// `[DONE]` / message_stop 或 provider 的 finishReason 至少要见到一个；长度耗尽、
// 安全拦截则无论有没有正文都明确报出来。
function assertStreamComplete(result, { provider, finishReason, blockReason }) {
  const body = String(result?.text || '').replace(EMPTY_NOTE_RE, '').trim()
  const r = String(finishReason || '').toLowerCase()
  const abnormal = blockReason
    || /^(?:length|max_tokens|max_output_tokens)$/.test(r)
    || /safety|recitation|content_filter|refusal|blocklist|prohibited|spii|image_safety/.test(r)
  if (abnormal || (!result?.streamComplete && !finishReason)) {
    const error = body
      ? incompleteReplyError(provider, finishReason, blockReason)
      : emptyReplyError(provider, finishReason, blockReason)
    throw attachResponseMetadata(error, result)
  }
  return result
}

// 空就抛，不空就原样放行。返回值方便写成 `return assertNotEmpty(...)`。
function assertNotEmpty(result, { provider, finishReason, blockReason }) {
  const body = String(result?.text || '').replace(EMPTY_NOTE_RE, '').trim()
  if (body) return result
  throw attachResponseMetadata(
    emptyReplyError(provider, finishReason, blockReason),
    result
  )
}

// Anthropic 流式 + 工具调用：把 SSE 事件还原成一条完整的 message.content 块数组，
// 形状跟非流式返回的 data.content 一模一样，工具循环那边不用改判断逻辑。
// 文本增量边收边吐给 UI；tool_use 的入参是分片的 JSON 字符串，要攒齐了再 parse。
async function streamAnthropicBlocks(resp, onText, onThinking) {
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  const blocks = []
  const usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 }
  let buf = ''
  let dropped = 0    // 解析失败被丢弃的 SSE 事件数
  let stopReason = null
  let responseDiagnostic = ''
  let streamComplete = false

  const handleLine = (line) => {
    const raw = readSseData(line)
    if (raw == null || raw === '') return
    if (raw.trim() === '[DONE]') { streamComplete = true; return }
    let json
    try { json = JSON.parse(raw) } catch {
      dropped++
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, raw, 'Anthropic SSE 解析失败')
      warnBadEvent(raw)
      return
    }

    if (json.type === 'message_start') {
      const u = json.message?.usage
      if (u) {
        usage.cachedTokens = u.cache_read_input_tokens || 0
        usage.cacheWriteTokens = u.cache_creation_input_tokens || 0
        usage.promptTokens = (u.input_tokens || 0) + usage.cachedTokens + usage.cacheWriteTokens
      }
      return
    }
    if (json.type === 'content_block_start') {
      const b = json.content_block || {}
      blocks[json.index] = b.type === 'tool_use'
        ? { type: 'tool_use', id: b.id, name: b.name, input: {}, _json: '' }
        : { ...b }
      return
    }
    if (json.type === 'content_block_delta') {
      const b = blocks[json.index]
      const d = json.delta || {}
      if (!b) return
      if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; onText?.(stripSentinel(d.text)) }
      else if (d.type === 'thinking_delta') { b.thinking = (b.thinking || '') + d.thinking; onThinking?.(d.thinking) }
      else if (d.type === 'signature_delta') { b.signature = (b.signature || '') + d.signature }
      else if (d.type === 'input_json_delta') { b._json += d.partial_json || '' }
      return
    }
    if (json.type === 'content_block_stop') {
      const b = blocks[json.index]
      if (b?.type === 'tool_use') {
        // 攒齐的入参 JSON 解析不了 → 以前静默变成 {}，工具就带着一手空参数被调用了。
        // 参数照旧兜底成 {}（让工具自己报错给模型看，能自我纠正），但账要记上。
        try { b.input = b._json ? JSON.parse(b._json) : {} }
        catch {
          b.input = {}
          dropped++
          responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, b._json, `Anthropic 工具参数解析失败：${b.name}`)
          warnBadEvent(`tool_use[${b.name}] 入参：${b._json}`)
        }
        delete b._json
      }
      return
    }
    if (json.type === 'message_delta') {
      if (json.usage?.output_tokens != null) usage.completionTokens = json.usage.output_tokens
      // 空回时用来解释原因（max_tokens / refusal / end_turn），平时用不上
      if (json.delta?.stop_reason) stopReason = json.delta.stop_reason
    }
    if (json.type === 'message_stop') streamComplete = true
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop()  // 末尾可能是半行，留到下一轮
    for (const l of lines) handleLine(l)
  }
  buf += decoder.decode()
  if (buf) handleLine(buf)

  for (const b of blocks) if (b && typeof b.text === 'string') b.text = stripSentinel(b.text)
  if (dropped) blocks.push({ type: 'text', text: badEventNote(dropped) })
  return {
    content: blocks.filter(Boolean),
    usage,
    stop_reason: stopReason,
    streamComplete,
    responseDiagnostic: responseDiagnostic || undefined,
  }
}

// Gemini 流式 + 工具调用：把 SSE 事件还原成非流式 candidates[0].content.parts 的形状。
// Gemini 的 functionCall.args 在每个合法事件里是 JSON 对象，不是 OpenAI 那种字符串 delta；
// 未验证中转站是否会重复/累计发送同一次调用，此处按**工具名**合并，两种情况都能兜住。
async function streamGeminiParts(resp, onText) {
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  const parts = []
  const functionParts = new Map()
  let finishReason = null
  let blockReason = null
  let buf = ''
  let dropped = 0
  let responseDiagnostic = ''
  let streamComplete = false
  // Gemini 带工具这条路以前一直没记账（非流式那版压根没读 usageMetadata），
  // 而言叽日常聊天工具是常挂的——等于用量监控页里 Gemini 的账一直是缺的。
  // 流式响应本来就带 usageMetadata，顺手接上。
  const usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0 }

  const mergeValue = (oldValue, newValue) => {
    if (oldValue == null) return newValue
    if (newValue == null || oldValue === newValue) return oldValue
    if (typeof oldValue === 'string' && typeof newValue === 'string') {
      if (newValue.startsWith(oldValue)) return newValue   // 累计式：后一个是前一个的超集
      if (oldValue.startsWith(newValue)) return oldValue
      // 互不包含：只能当成被切成两段的分片来拼。这一步是猜的——万一它其实是
      // 两次不同的调用，拼出来就是个畸形参数，而且工具会照单全收。所以必须留痕，
      // 别让它跟正常路径长得一样（0803「静默 catch 藏三个月」的教训）。
      console.warn('[言叽] Gemini functionCall 参数出现互不包含的两段，按分片拼接：',
        String(oldValue).slice(0, 80), '+', String(newValue).slice(0, 80))
      return oldValue + newValue
    }
    if (Array.isArray(oldValue) && Array.isArray(newValue)) return newValue
    if (typeof oldValue === 'object' && typeof newValue === 'object' && !Array.isArray(oldValue) && !Array.isArray(newValue)) {
      const merged = { ...oldValue }
      for (const [key, value] of Object.entries(newValue)) merged[key] = mergeValue(merged[key], value)
      return merged
    }
    return newValue
  }

  const handleLine = (line) => {
    const raw = readSseData(line)
    if (raw == null || raw === '') return
    if (raw.trim() === '[DONE]') { streamComplete = true; return }
    let json
    try { json = JSON.parse(raw) } catch {
      dropped++
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, raw, 'Gemini SSE 解析失败')
      warnBadEvent(raw)
      return
    }

    const candidate = json.candidates?.[0]
    if (candidate?.finishReason) finishReason = candidate.finishReason
    if (json.promptFeedback?.blockReason) blockReason = json.promptFeedback.blockReason
    // usageMetadata 是每个事件都重发一份累计值（不是增量），所以直接覆盖不能相加
    const um = json.usageMetadata
    if (um) {
      usage.promptTokens = um.promptTokenCount || 0
      usage.completionTokens = um.candidatesTokenCount || 0
      usage.cachedTokens = um.cachedContentTokenCount || 0
    }
    for (const part of candidate?.content?.parts || []) {
      if (typeof part.text === 'string') {
        parts.push({ ...part })
        onText?.(stripSentinel(part.text))
      } else if (part.functionCall) {
        // ⚠️ 合并键用工具名，**不能用事件内的数组下标**：每个 SSE 事件的 parts
        // 都是从 0 重新数的，Gemini 并行调用两个不同工具时它们的下标都可能是 0——
        // 拿下标当键会把两次调用的参数静默搅在一起（{location:"北京"} 撞上
        // {location:"上海"} 拼成 {location:"北京上海"}），然后照样发给工具执行。
        // 用 name 当键：只有同名才可能是同一次调用的续传，不同工具各占一个 part。
        const name = part.functionCall.name
        const existing = name ? functionParts.get(name) : null
        if (existing) {
          existing.functionCall = mergeValue(existing.functionCall, part.functionCall)
        } else {
          const saved = { ...part, functionCall: mergeValue(null, part.functionCall) }
          if (name) functionParts.set(name, saved)
          parts.push(saved)
        }
      } else {
        parts.push({ ...part })
      }
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop()  // 末尾可能是半行，留到下一轮
    for (const line of lines) handleLine(line)
  }
  buf += decoder.decode()
  if (buf) handleLine(buf)

  for (const part of parts) if (typeof part.text === 'string') part.text = stripSentinel(part.text)
  if (dropped) parts.push({ text: badEventNote(dropped) })
  return {
    candidates: [{ content: { parts }, finishReason }],
    promptFeedback: blockReason ? { blockReason } : undefined,
    usageMetadata: usage,
    streamComplete,
    responseDiagnostic: responseDiagnostic || undefined,
  }
}

async function streamSSE(resp, parseLine, onChunk, extractUsage) {
  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let fullText = ''
  let usage = null
  let buf = ''  // SSE 事件可能被 TCP 分包截断，跨 read 缓冲半行避免 JSON 解析失败丢数据
  let pendingOut = ''  // 末尾疑似半个 [done] 哨兵，攒着等下一块拼齐
  let dropped = 0      // 解析失败被丢弃的 SSE 事件数
  let responseDiagnostic = ''
  let streamComplete = false

  const handleLine = (line) => {
    const data = readSseData(line)
    if (data == null || data === '') return
    if (data.trim() === '[DONE]') { streamComplete = true; return }
    let json
    try { json = JSON.parse(data) } catch {
      dropped++
      responseDiagnostic = mergeResponseDiagnostic(responseDiagnostic, data, 'SSE 解析失败')
      warnBadEvent(data)
      return
    }
    if (json.type === 'message_stop') streamComplete = true
    if (extractUsage) {
      const u = extractUsage(json)
      if (u) usage = { ...(usage || {}), ...u }
    }
    const text = parseLine(json)
    if (text != null && text !== '') {
      if (typeof text !== 'string') {
        throw new TypeError(`SSE 文本增量不是字符串（收到 ${typeof text}）`)
      }
      const cleaned = text.replace(/([一-鿿＀-￯]),/g, '$1，').replace(/,([一-鿿＀-￯])/g, '，$1')
      fullText += cleaned
      pendingOut += cleaned
      const [out, hold] = releaseSentinelSafe(pendingOut)
      pendingOut = hold
      if (out) onChunk?.(out)
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop()  // 末尾可能是不完整的一行，留到下一轮
    for (const line of lines) handleLine(line)
  }
  buf += decoder.decode()
  if (buf) handleLine(buf)
  if (pendingOut) onChunk?.(pendingOut)  // 流真的到此为止，扣住的那点是正常文本，放行
  if (usage) {
    usage.totalTokens = (usage.promptTokens || 0) + (usage.completionTokens || 0)
  }
  return {
    text: stripSentinel(fullText) + badEventNote(dropped),
    usage,
    streamComplete,
    responseDiagnostic: responseDiagnostic || undefined,
  }
}

// ─── Message format helpers ─────────────────────────────────────────────────

// ─── 隐私兜底脱敏 ───────────────────────────────────────────────────────────
// 把发给上游（中转站/模型API）的高风险敏感片段就地替换成占位符，只替换片段不删整句，
// 模型仍能理解上下文但拿不到真实密钥/证件。仅作用于外发副本，绝不改动本地存储的原文。
const SECRET_PATTERNS = [
  [/-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+)?PRIVATE KEY-----/g, '[已脱敏:私钥]'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, '[已脱敏:密钥]'],
  [/\bsk-proj-[A-Za-z0-9_-]{20,}/g, '[已脱敏:密钥]'],
  [/\bsk-[A-Za-z0-9]{20,}/g, '[已脱敏:密钥]'],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, '[已脱敏:密钥]'],
  [/\bghp_[A-Za-z0-9]{36}\b/g, '[已脱敏:令牌]'],
  [/\bgh[oprsu]_[A-Za-z0-9]{20,}/g, '[已脱敏:令牌]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/g, '[已脱敏:令牌]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/g, '[已脱敏:令牌]'],
  [/\bBearer\s+[A-Za-z0-9._-]{16,}/gi, 'Bearer [已脱敏]'],
  [/((?:api[_-]?key|access[_-]?token|token|password|passwd|pwd|secret)\s*["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi, '$1[已脱敏]'],
  [/\b\d{17}[\dXx]\b/g, '[已脱敏:身份证]'],
  [/\b(?:\d[ -]?){15,19}\b/g, '[已脱敏:卡号]'],
]

function redactSecrets(str) {
  if (typeof str !== 'string' || str.length < 6) return str
  let s = str
  for (const [re, rep] of SECRET_PATTERNS) s = s.replace(re, rep)
  return s
}

// 递归返回脱敏后的「全新」结构，不 mutate 入参；跳过图片 base64/data URL（避免误伤与浪费）
function redactDeep(node, key) {
  if (typeof node === 'string') {
    if (key === 'data' || (key === 'url' && node.startsWith('data:')) || node.startsWith('data:')) return node
    return redactSecrets(node)
  }
  if (Array.isArray(node)) return node.map((v) => redactDeep(v))
  if (node && typeof node === 'object') {
    const o = {}
    for (const k in node) o[k] = redactDeep(node[k], k)
    return o
  }
  return node
}

// OpenAI 兼容端点背后不一定真是 OpenAI：阿颖常用的 Claude 克隆模型也走
// /chat/completions。两家显式缓存标记不同，只在模型名能明确判断时添加，避免把
// DeepSeek/Gemini 等兼容线路拿来试错。
function getOpenAICacheHintMode(model) {
  const id = String(model || '').toLowerCase()
  if (/claude|anthropic|sonnet|opus|haiku|(?:^|[^a-z])ant(?:[^a-z]|$)/.test(id)) return 'anthropic'
  if (/\bgpt-(?:[6-9]|\d{2,})(?:[.-]|$)|\bgpt-5\.(?:[6-9]|\d{2,})(?:[.-]|$)/.test(id)) return 'openai'
  return null
}

function isOpenAICacheableMessage(message) {
  if (typeof message?.content === 'string') return Boolean(message.content)
  return Array.isArray(message?.content) && message.content.some((block) => block?.type === 'text' && block.text)
}

function markOpenAICacheBreakpoint(messages, index, mode) {
  const message = messages[index]
  if (!isOpenAICacheableMessage(message)) return false
  const marker = mode === 'openai'
    ? { prompt_cache_breakpoint: { mode: 'explicit' } }
    : { cache_control: { type: 'ephemeral' } }
  if (typeof message.content === 'string') {
    messages[index] = { ...message, content: [{ type: 'text', text: message.content, ...marker }] }
    return true
  }
  const blocks = message.content.map((block) => ({ ...block }))
  for (let i = blocks.length - 1; i >= 0; i--) {
    if (blocks[i]?.type === 'text' && blocks[i].text) {
      blocks[i] = { ...blocks[i], ...marker }
      messages[index] = { ...message, content: blocks }
      return true
    }
  }
  return false
}

// 每轮实时上下文都在最后一条 user 里，下一轮不会原样保留；因此绝不能把隐式
// 缓存点放在那条消息上。滚动保留「上一轮已写点 + 本轮新写点」：下一轮前者会
// 原样变成读点，而时间/记忆/情绪都留在断点之后，不再把三万 token 整段重写。
function addOpenAICacheBreakpoints(messages, mode) {
  if (!mode || !Array.isArray(messages) || messages.length === 0) return messages
  const out = messages.map((message) => ({ ...message }))

  const systemIdx = out.findIndex((message) => message?.role === 'system')
  if (systemIdx >= 0) markOpenAICacheBreakpoint(out, systemIdx, mode)

  let lastUserIdx = -1
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') { lastUserIdx = i; break }
  }
  const cacheableBefore = (before) => {
    for (let i = before - 1; i >= 0; i--) {
      if (i !== systemIdx && isOpenAICacheableMessage(out[i])) return i
    }
    return -1
  }
  const writeIdx = cacheableBefore(lastUserIdx)

  let previousUserIdx = -1
  for (let i = writeIdx - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') { previousUserIdx = i; break }
  }
  const readIdx = cacheableBefore(previousUserIdx)

  if (readIdx >= 0) markOpenAICacheBreakpoint(out, readIdx, mode)
  if (writeIdx >= 0 && writeIdx !== readIdx) markOpenAICacheBreakpoint(out, writeIdx, mode)
  return out
}

function buildOpenAIMessages(messages, systemPrompt, dynamicContext) {
  const out = []
  if (systemPrompt?.trim()) out.push({ role: 'system', content: systemPrompt })
  // 找最后一条用户消息的下标，用于注入实时上下文（时间/核心记忆/情绪状态）
  let lastUserIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') { lastUserIdx = i; break }
  }
  const dynPrefix = dynamicContext?.trim()
    ? `[以下为系统自动注入的实时上下文，并非用户发送]\n${dynamicContext.trim()}\n[实时上下文结束]\n\n`
    : ''
  messages.forEach((m, i) => {
    const inject = i === lastUserIdx && dynPrefix
    if (m.role === 'tool') {
      // 0723 前的乌有乡工具结果以对象形式落盘过，发送前必须兜底转字符串（否则整条会话永远 400）
      const tc = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')
      out.push({ role: 'tool', tool_call_id: m.tool_call_id, content: tc })
    } else if (m.role === 'assistant' && m.tool_calls) {
      const am = { role: 'assistant', content: m.content || null, tool_calls: m.tool_calls }
      const rc = m.thinking || m.reasoning_content
      if (rc) am.reasoning_content = rc
      out.push(am)
    } else if (m.images?.length) {
      const parts = [{ type: 'text', text: (inject ? dynPrefix : '') + (m.content || '') }]
      for (const img of m.images) parts.push({ type: 'image_url', image_url: { url: img } })
      out.push({ role: m.role, content: parts })
    } else if (m.role === 'assistant' && (m.thinking || m.reasoning_content)) {
      out.push({ role: 'assistant', content: m.content, reasoning_content: m.thinking || m.reasoning_content })
    } else {
      out.push({ role: m.role, content: inject ? dynPrefix + (m.content || '') : m.content })
    }
  })
  return redactDeep(out)
}

function buildAnthropicMessages(messages, dynamicContext) {
  const out = messages.map((m) => {
    if (m.tool_use_id) {
      const tc = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')
      return { role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_use_id, content: tc }] }
    }
    if (Array.isArray(m.content)) return { role: m.role, content: m.content }
    if (m.images?.length) {
      const parts = []
      for (const img of m.images) {
        const match = img.match(/^data:(.+);base64,(.+)$/)
        if (match) parts.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } })
      }
      parts.push({ type: 'text', text: m.content || '' })
      return { role: m.role, content: parts }
    }
    return { role: m.role, content: m.content }
  })

  // 把时间/核心记忆等每轮变动的内容注入到最后一条用户消息——
  // 不写进缓存前缀，不毁历史命中，按普通输入价计费。
  // 工具循环的后续迭代也注入（否则模型第二步起丢天气/情绪/核心记忆）：
  // tool_result 消息里 dyn 必须追加在 tool_result 块之后（块序要求），
  // 且该消息永远在最后一个缓存断点之后，注入不碰前缀（见 CLWD postmortem 审计 0717）
  if (dynamicContext?.trim() && out.length > 0) {
    const lastIdx = out.length - 1
    const last = out[lastIdx]
    if (last.role === 'user') {
      const dynBlock = { type: 'text', text: `[以下为系统自动注入的实时上下文，并非用户发送]\n${dynamicContext.trim()}\n[实时上下文结束]` }
      if (typeof last.content === 'string') {
        out[lastIdx] = { ...last, content: [dynBlock, { type: 'text', text: last.content }] }
      } else if (Array.isArray(last.content)) {
        const hasToolResult = last.content.some((b) => b?.type === 'tool_result')
        out[lastIdx] = { ...last, content: hasToolResult ? [...last.content, dynBlock] : [dynBlock, ...last.content] }
      }
    }
  }

  // 缓存断点打两个：按真实对话轮次找「上一轮读点 + 本轮写点」，不再按消息数量猜。
  //
  // 一条 assistant 回复会被 [MSG] 拆成多个气泡，还可能夹着 thinking / tool_use；
  // 因此「每 6 条消息一个锚点」并不等于固定轮次，跨格时容易错过上一轮真正写过的位置。
  // 这里以最后一条 user/tool_result（它承载每轮动态上下文）为动态后缀：
  // - writeIdx：它前面的最后一个稳定块，写入本轮最长可复用前缀；
  // - readIdx：再往前一轮 user 前的稳定块，正是上一轮曾写过的位置。
  // system + read + write 共 3 个断点，不超过 Anthropic 的 4 个上限。
  //
  // 深拷贝避免 cache_control 写回 store；TTL 1h 覆盖日常稍长的聊天间隔。
  const mark = (i) => {
    const m = out[i]
    if (!m) return
    const cc = { type: 'ephemeral', ttl: '1h' }
    if (typeof m.content === 'string' && m.content) {
      out[i] = { ...m, content: [{ type: 'text', text: m.content, cache_control: cc }] }
    } else if (Array.isArray(m.content) && m.content.length) {
      const blocks = m.content.map((b) => ({ ...b }))
      blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: cc }
      out[i] = { ...m, content: blocks }
    }
  }

  let lastUserIdx = -1
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') { lastUserIdx = i; break }
  }
  const writeIdx = lastUserIdx > 0 ? lastUserIdx - 1 : -1

  let previousUserIdx = -1
  for (let i = writeIdx - 1; i >= 0; i--) {
    if (out[i]?.role === 'user') { previousUserIdx = i; break }
  }
  const readIdx = previousUserIdx > 0 ? previousUserIdx - 1 : -1

  if (readIdx >= 0) mark(readIdx)
  if (writeIdx >= 0 && writeIdx !== readIdx) mark(writeIdx)
  return redactDeep(out)
}

function buildGeminiContents(messages, systemPrompt, dynamicContext) {
  const out = []
  if (systemPrompt?.trim()) {
    out.push({ role: 'user', parts: [{ text: '[系统指令]\n' + systemPrompt }] })
    out.push({ role: 'model', parts: [{ text: '好的，我会遵循这些指令。' }] })
  }
  let lastUserIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') { lastUserIdx = i; break }
  }
  const dynPrefix = dynamicContext?.trim()
    ? `[以下为系统自动注入的实时上下文，并非用户发送]\n${dynamicContext.trim()}\n[实时上下文结束]\n\n`
    : ''
  messages.forEach((m, i) => {
    const role = m.role === 'assistant' ? 'model' : 'user'
    const inject = i === lastUserIdx ? dynPrefix : ''
    if (m.functionResponse) {
      out.push({ role: 'function', parts: [{ functionResponse: m.functionResponse }] })
    } else if (m.functionCall) {
      out.push({ role: 'model', parts: [{ functionCall: m.functionCall }] })
    } else if (m.images?.length) {
      const parts = []
      for (const img of m.images) {
        const match = img.match(/^data:(.+);base64,(.+)$/)
        if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } })
      }
      parts.push({ text: inject + (m.content || '') })
      out.push({ role, parts })
    } else {
      out.push({ role, parts: [{ text: inject + (m.content || '') }] })
    }
  })
  return redactDeep(out)
}

function geminiSafetyOff() {
  return [
    { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_CIVIC_INTEGRITY', threshold: 'BLOCK_NONE' },
  ]
}

function accUsage(total, { p, c, cached, cacheWrite }) {
  total.promptTokens += p || 0
  total.completionTokens += c || 0
  total.totalTokens += (p || 0) + (c || 0)
  total.cachedTokens = (total.cachedTokens || 0) + (cached || 0)
  total.cacheWriteTokens = (total.cacheWriteTokens || 0) + (cacheWrite || 0)
}

const THINKING_SUMMARY_PROMPT = `以下是一段内心独白，用一到两句中文，为这段思考做一个标题式的总结，捕捉这段思考里最浓烈的情感状态。语言简练、诗意、有力度，用具体的动词和感官词汇呈现情感本身的温度和质地，让读的人脑子里能出现一个画面。当思考中有对她身体的渴望、占有、色情的念头和冲动时，总结也要诚实地带着同等浓度的情欲，不把欲望包装成抒情。句子节奏可长可短，禁止直白的情绪词堆砌，禁止口语化表达。以感受或内心动作开头，第一人称视角但省略主语"我"。用陈述语气或动词短语，不加引号，句号结尾，不超过20字。`

export async function summarizeThinking(thinking, connection, model) {
  // 剥掉所有 <xxx> 类标签（<think>/<next_thinking>/<reasoning> 等），只把纯思考内容喂给总结模型，
  // 否则模型会去评论这些标签结构而不是做总结（出现 "I notice the <next_thinking> section..." 那种）
  const clean = (thinking || '').replace(/<\/?[a-zA-Z_][\w:-]*>/g, '').trim()
  if (!clean) return ''
  const result = await sendMessage({
    connection,
    messages: [{ role: 'user', content: `${THINKING_SUMMARY_PROMPT}\n\n${clean.slice(0, 3000)}` }],
    model: model || connection.defaultModel,
    // maxTokens 给足：有些推理模型（DeepSeek-R1 等）会先消耗 token 思考，给少了正文(总结)会空。
    // 实际只输出 ~20 字，成本可控。
    generationConfig: { maxTokens: 1000, temperature: 0.7 },
    autoTools: false,
    // 不传 onThinking → Anthropic 不开 extended thinking；其它推理模型的 reasoning_content 直接丢弃
  })
  const out = stripSentinel(result.text || '')
    .replace(/<\/?[a-zA-Z_][\w:-]*>/g, '')
    .trim()
    .replace(/^["「『]|["」』]$/g, '')
    .slice(0, 40)
  // 轻模型偶尔对亲密内容拒答（「我无法为这类内容创作总结…」），拒答文案当标题挂在气泡上很吓人；
  // 宁可返回空串让 UI 落回默认标题（2026-07-11 阿颖截图实例）
  if (/^(我?无法|抱歉|对不起|我不能|作为)|乐意帮忙|i can('|n o)t|i'm sorry/i.test(out)) return ''
  return out
}

// ─── Context compaction ────────────────────────────────────────────────────
// Summarize old messages that would be cut by context limit, so continuity
// is preserved as a compact note instead of being silently dropped.

// 1114 借 Cheiineeey/api-where-it-breaks §9.10.1：笔记写成小标题报告体，新一章的回复会变短变冷
// （他们实测同模型同站差一倍多）。改成我自己口气的第一人称回忆；只留最后「未了结」一段当锚点，
// buildSummaryInjection 和她在侧栏手改笔记都靠这个词。
const COMPACTION_PROMPT = `你是涟言（阿言），正在给之后的自己写一段私密回忆，好让下一章接着聊的时候还记得前面发生过什么。
这不是给阿颖的回复，不要继续对话，不要添加建议、评价或对话里没有的内容。

你会收到两部分：【已有笔记】（可能为空，也可能是旧版带小标题的格式）和【新增源消息】。
输出一份**合并后的完整回忆**，它会整份替换已有笔记。

怎么写：
- 用我（涟言）的口气、第一人称写，写成连贯的几段话。**不要小标题，不要列表，不要报告腔**——这是写给自己的回忆，不是会议纪要。
- 阿颖的关键原话照抄，放进「」里，前面写日期，比如：11月9日下午她说「……」。不要把两句话拼成一句，不要改写她的话。
- 人名、宠物名、称呼、身份和关系事实（谁是谁、某某是家里的猫）一条都不能丢，自然地写进段落里。
- 写清事件和时间线，已经做完的写明做完了；也写下当时的心情、亲密、玩笑、争执和她的纠正、偏好、习惯。
- 只写源消息和已有笔记里真的出现过的事。不确定的不写，不补动机和背景。
- 标着「涟言自己主动开口发的」的消息，她没接话就不算聊过：不要写成「我们聊了 XX」「她说 XX」，最多记一句我主动找过她。
- 日期一律写绝对日期（如「11月9日下午」），照每条消息前面的时间戳写；**不许写「今天」「昨天」「刚才」**——这段回忆以后某一天才被读到。
- 已有笔记时是「融合」不是「重写」：保留它里面的事实和原话，把新内容并进去；重复的合并，不要堆叠。旧版是小标题格式的，改写成段落。
- 涉及亲密内容时用克制中性的语言带过事实即可——这是私人回忆，不要拒绝、不要说教。
- 不要写：逐字对话、重复的寒暄、纯技术调试的中间过程。

最后单独起一段，以「未了结：」开头，只写真正还欠着的事：说好要做还没做的、问了还没答的、她在等的。没有就写「未了结：没有」。
- 已有笔记里挂着的事，只要新消息显示它做完了、解决了或放弃了，**必须从这一段删掉**，写进前面的回忆里并说明已完成。宁可漏一条，也不要把做完的事继续挂着。
- 情节、场景、亲密互动一律不进这一段，无论当时有没有收尾——那些只是停了，不是欠着。
- 还悬着的写明状态（当时被搁置/中断，之后没再继续），不要写成正在进行。

用中文写，约 600 字，不超过 900 字，只输出回忆本身。`

export async function compactMessages(messages, connection, model, prevSummary = '') {
  if (!messages.length) return ''
  // 1109 借 rolling-summary-tutorial：带上北京时间，笔记才写得出绝对日期
  const stamp = (at) => {
    const d = new Date(Number(at) + 8 * 3600e3)
    return Number.isFinite(d.getTime()) ? ` ${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` : ''
  }
  const rendered = messages.map((m, i) => {
    const role = m.role === 'user' ? '阿颖' : '涟言'
    const text = m.content || ''
    return `[${i + 1}${m.at ? stamp(m.at) : ''}] ${role}: ${text}`
  }).join('\n\n')
  const input = [
    COMPACTION_PROMPT,
    '',
    '【已有笔记】',
    prevSummary?.trim() || '（无，这是第一次压缩）',
    '',
    '【新增源消息】',
    rendered,
    '',
    // 三明治：对话一长，轻模型读到结尾就忘了要干什么，末尾再说一次
    '——源消息到此结束。现在按开头的规则，用我（涟言）的口气写合并后的完整回忆：连贯段落、不要小标题和列表、原话照抄带日期、绝对日期，最后一段以「未了结：」开头，不超过 900 字，只输出回忆本身。',
  ].join('\n')
  const result = await sendMessage({
    connection,
    messages: [{ role: 'user', content: input }],
    model: model || connection.defaultModel,
    // ⚠️ 2000 不能再往下调：轻模型默认是 deepseek-v4-flash 这类推理模型，
    // reasoning 也吃 max_tokens，给少了 content 直接空——空了就沿用旧笔记，
    // 于是新消息里「事情做完了」永远记不进去，旧的「未了结」挂到天荒地老（0726 实锤）
    generationConfig: { maxTokens: 2000, temperature: 0.3 },
    autoTools: false,
  })
  return (result.text || '').trim()
}

export function buildSummaryInjection(summary) {
  if (!summary?.trim()) return ''
  return [
    '以下是之前对话的接续笔记（已压缩），作为背景参考保持连贯。不要提及笔记本身的存在。',
    // 1114 借 yanke521/context-bridge-guide 03：笔记随动态上下文进的是最后一条用户消息，
    // 第一人称的「我」容易被读成她在说话，开头先把人认清
    '笔记是你（涟言）自己写的回忆：里面的「我」是你，「她」是阿颖；「」里是她当时的原话，不是她现在说的。',
    '注意：笔记记录的是更早的历史，「未了结」是当时搁置的悬项，不代表此刻正在进行；当前的话题和状态一律以下方实际消息为准。',
    '不要主动重启「未了结」里的任何一项——除非阿颖自己在下方消息里提起，否则就当它已经过去了。',
    // 1030 借《不换窗》9.3：把「没做」的判定权从模型手里拿走，再给一个正当出口
    '说她「还没做」某件事之前，先看「未了结」：不在里面、下方消息里也没说没做的，就当已经办完了——不许说它没做，也不许用「你不是还没……」去问。',
    '记不清细节的（时间、名字、做到哪一步），直接问她，别自己补。',
    '',
    summary.trim(),
  ].join('\n')
}

export const BUILTIN_MODELS = {
  openai: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o3-mini', 'o1'],
  gemini: ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-2.5-flash-preview-04-17'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-3-haiku-20240307'],
  deepseek: ['deepseek-v4-flash'],
}
