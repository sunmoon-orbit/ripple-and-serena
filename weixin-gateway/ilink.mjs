// 最小的 iLink（微信 OpenClaw 官方渠道）客户端：只做扫码登录、长轮询收消息、发文字。
// 协议来自 wechat-ilink-client（MIT）公开源码的阅读，代码是我们自己写的，零第三方依赖。
import crypto from 'node:crypto'

const BASE = 'https://ilinkai.weixin.qq.com'
const CHANNEL_VERSION = 'weixin-gateway-0.1.0'

const uin = () => Buffer.from(String(crypto.randomBytes(4).readUInt32BE(0)), 'utf8').toString('base64')
const clientId = () => 'wxgw-' + crypto.randomBytes(8).toString('hex')

async function post(baseUrl, token, endpoint, body, timeoutMs) {
  const bodyStr = JSON.stringify({ ...body, base_info: { channel_version: CHANNEL_VERSION } })
  const headers = {
    'Content-Type': 'application/json',
    AuthorizationType: 'ilink_bot_token',
    'Content-Length': String(Buffer.byteLength(bodyStr, 'utf8')),
    'X-WECHAT-UIN': uin(),
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const url = new URL(endpoint, (baseUrl || BASE).replace(/\/?$/, '/'))
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { method: 'POST', headers, body: bodyStr, signal: ctl.signal })
    const text = await res.text()
    if (!res.ok) throw new Error(`${endpoint} ${res.status}: ${text.slice(0, 200)}`)
    return JSON.parse(text)
  } finally { clearTimeout(t) }
}

export async function getQRCode(botType = '3') {
  const res = await fetch(`${BASE}/ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`)
  if (!res.ok) throw new Error('get_bot_qrcode ' + res.status)
  return res.json() // { qrcode, qrcode_img_content(一个网址，要把它画成二维码), ret }
}

export async function pollQRStatus(qrcode) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 35000)
  try {
    const res = await fetch(`${BASE}/ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`, { headers: { 'iLink-App-ClientVersion': '1' }, signal: ctl.signal })
    const text = await res.text()
    if (!res.ok) throw new Error('get_qrcode_status ' + res.status + ': ' + text.slice(0, 200))
    return JSON.parse(text) // { status: wait|scaned|expired|confirmed, bot_token, ilink_bot_id, baseurl, ilink_user_id }
  } catch (e) {
    if (e.name === 'AbortError') return { status: 'wait' }
    throw e
  } finally { clearTimeout(t) }
}

export async function getUpdates({ baseUrl, token }, buf, timeoutMs = 40000) {
  try {
    return await post(baseUrl, token, 'ilink/bot/getupdates', { get_updates_buf: buf || '' }, timeoutMs)
  } catch (e) {
    if (e.name === 'AbortError') return { ret: 0, msgs: [], get_updates_buf: buf || '' }
    throw e
  }
}

export async function sendText({ baseUrl, token }, to, text, contextToken) {
  const id = clientId()
  await post(baseUrl, token, 'ilink/bot/sendmessage', {
    msg: {
      from_user_id: '', to_user_id: to, client_id: id,
      message_type: 2, message_state: 2,
      item_list: [{ type: 1, text_item: { text } }],
      context_token: contextToken,
    },
  }, 15000)
  return id
}

export const extractText = (msg) => {
  for (const it of msg.item_list || []) if (it.type === 1 && it.text_item?.text != null) return String(it.text_item.text)
  return ''
}
