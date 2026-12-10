// 最小的 iLink（微信 OpenClaw 官方渠道）客户端：扫码登录、长轮询收消息、发文字和图片。
// 协议来自 wechat-ilink-client（MIT）公开源码的阅读，代码是我们自己写的，零第三方依赖。
import crypto from 'node:crypto'
import http from 'node:http'
import https from 'node:https'

const BASE = 'https://ilinkai.weixin.qq.com'
const CHANNEL_VERSION = 'weixin-gateway-0.1.0'

const uin = () => Buffer.from(String(crypto.randomBytes(4).readUInt32BE(0)), 'utf8').toString('base64')
const clientId = () => 'wxgw-' + crypto.randomBytes(8).toString('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function assertBusinessOk(endpoint, value) {
  if ((value?.ret != null && value.ret !== 0) || (value?.errcode != null && value.errcode !== 0)) {
    throw new Error(`${endpoint} ret=${value.ret ?? ''} errcode=${value.errcode ?? ''} ${value.errmsg || ''}`.trim())
  }
  return value
}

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
  const result = await post(baseUrl, token, 'ilink/bot/sendmessage', {
    msg: {
      from_user_id: '', to_user_id: to, client_id: id,
      message_type: 2, message_state: 2,
      item_list: [{ type: 1, text_item: { text } }],
      context_token: contextToken,
    },
  }, 15000)
  assertBusinessOk('sendmessage', result)
  return id
}

function encryptedSize(rawSize) {
  return (Math.floor(rawSize / 16) + 1) * 16
}

function encryptMedia(bytes, key) {
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null)
  return Buffer.concat([cipher.update(bytes), cipher.final()])
}

function uploadOnce(url, bytes, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const transport = parsed.protocol === 'http:' ? http : https
    const req = transport.request(parsed, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(bytes.length),
      },
    }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
      res.on('end', () => resolve({
        status: res.statusCode || 0,
        encryptedParam: String(res.headers['x-encrypted-param'] || ''),
        body: Buffer.concat(chunks).toString('utf8').slice(0, 200),
      }))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('CDN upload timeout')))
    req.on('error', reject)
    req.end(bytes)
  })
}

async function uploadMedia(url, bytes) {
  let last = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await uploadOnce(url, bytes)
    if (result.status === 200 && result.encryptedParam) return result.encryptedParam
    last = `CDN upload ${result.status}: ${result.body || 'missing x-encrypted-param'}`
    if (result.status >= 400 && result.status < 500) break
    if (attempt < 3) await sleep(300 * attempt)
  }
  throw new Error(last || 'CDN upload failed')
}

export async function sendImage({ baseUrl, token }, to, source, contextToken) {
  const raw = Buffer.from(source)
  if (!raw.length) throw new Error('image is empty')
  const aesKey = crypto.randomBytes(16)
  const aesKeyHex = aesKey.toString('hex')
  const filekey = crypto.randomBytes(16).toString('hex')
  const upload = assertBusinessOk('getuploadurl', await post(baseUrl, token, 'ilink/bot/getuploadurl', {
    filekey,
    media_type: 1,
    to_user_id: to,
    rawsize: raw.length,
    rawfilemd5: crypto.createHash('md5').update(raw).digest('hex'),
    filesize: encryptedSize(raw.length),
    no_need_thumb: true,
    aeskey: aesKeyHex,
  }, 15000))
  let uploadUrl = upload.upload_full_url
  if (!uploadUrl && upload.upload_param) {
    uploadUrl = `https://novac2c.cdn.weixin.qq.com/c2c/upload?encrypted_query_param=${encodeURIComponent(upload.upload_param)}&filekey=${encodeURIComponent(filekey)}`
  }
  if (!uploadUrl) throw new Error('getuploadurl returned no upload URL')

  const encrypted = encryptMedia(raw, aesKey)
  const encryptedParam = await uploadMedia(uploadUrl, encrypted)
  const id = clientId()
  const result = await post(baseUrl, token, 'ilink/bot/sendmessage', {
    msg: {
      from_user_id: '', to_user_id: to, client_id: id,
      message_type: 2, message_state: 2,
      item_list: [{
        type: 2,
        image_item: {
          media: {
            encrypt_query_param: encryptedParam,
            // 官方客户端发送端使用 base64(hex 文本)，不是 base64(16 字节原始 key)。
            aes_key: Buffer.from(aesKeyHex, 'utf8').toString('base64'),
            encrypt_type: 1,
          },
          mid_size: encrypted.length,
        },
      }],
      context_token: contextToken,
    },
  }, 15000)
  assertBusinessOk('sendmessage', result)
  return id
}

export async function sendFile({ baseUrl, token }, to, source, filename = 'voice.mp3', contextToken) {
  const raw = Buffer.from(source)
  if (!raw.length) throw new Error('file is empty')
  const safeName = String(filename || 'voice.mp3').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 120) || 'voice.mp3'
  const aesKey = crypto.randomBytes(16)
  const aesKeyHex = aesKey.toString('hex')
  const filekey = crypto.randomBytes(16).toString('hex')
  const upload = assertBusinessOk('getuploadurl', await post(baseUrl, token, 'ilink/bot/getuploadurl', {
    filekey,
    media_type: 3,
    to_user_id: to,
    rawsize: raw.length,
    rawfilemd5: crypto.createHash('md5').update(raw).digest('hex'),
    filesize: encryptedSize(raw.length),
    no_need_thumb: true,
    aeskey: aesKeyHex,
  }, 15000))
  let uploadUrl = upload.upload_full_url
  if (!uploadUrl && upload.upload_param) {
    uploadUrl = `https://novac2c.cdn.weixin.qq.com/c2c/upload?encrypted_query_param=${encodeURIComponent(upload.upload_param)}&filekey=${encodeURIComponent(filekey)}`
  }
  if (!uploadUrl) throw new Error('getuploadurl returned no upload URL')

  const encrypted = encryptMedia(raw, aesKey)
  const encryptedParam = await uploadMedia(uploadUrl, encrypted)
  const id = clientId()
  const result = await post(baseUrl, token, 'ilink/bot/sendmessage', {
    msg: {
      from_user_id: '', to_user_id: to, client_id: id,
      message_type: 2, message_state: 2,
      item_list: [{
        type: 4,
        file_item: {
          media: {
            encrypt_query_param: encryptedParam,
            aes_key: Buffer.from(aesKeyHex, 'utf8').toString('base64'),
            encrypt_type: 1,
          },
          file_name: safeName,
          len: String(raw.length),
        },
      }],
      context_token: contextToken,
    },
  }, 15000)
  assertBusinessOk('sendmessage', result)
  return id
}

export async function sendVoice({ baseUrl, token }, to, source, { playtime, sampleRate = 24000, encodeType = 6, includeSize = true } = {}, contextToken) {
  const raw = Buffer.from(source)
  if (!raw.length) throw new Error('voice is empty')
  const requestedDuration = Number(playtime)
  if (!Number.isFinite(requestedDuration) || requestedDuration <= 0) throw new Error('voice playtime is required')
  const duration = Math.round(requestedDuration)
  const aesKey = crypto.randomBytes(16)
  const aesKeyHex = aesKey.toString('hex')
  const filekey = crypto.randomBytes(16).toString('hex')
  const upload = assertBusinessOk('getuploadurl', await post(baseUrl, token, 'ilink/bot/getuploadurl', {
    filekey,
    media_type: 4,
    to_user_id: to,
    rawsize: raw.length,
    rawfilemd5: crypto.createHash('md5').update(raw).digest('hex'),
    filesize: encryptedSize(raw.length),
    no_need_thumb: true,
    aeskey: aesKeyHex,
  }, 15000))
  let uploadUrl = upload.upload_full_url
  if (!uploadUrl && upload.upload_param) {
    uploadUrl = `https://novac2c.cdn.weixin.qq.com/c2c/upload?encrypted_query_param=${encodeURIComponent(upload.upload_param)}&filekey=${encodeURIComponent(filekey)}`
  }
  if (!uploadUrl) throw new Error('getuploadurl returned no upload URL')

  const encrypted = encryptMedia(raw, aesKey)
  const encryptedParam = await uploadMedia(uploadUrl, encrypted)
  const id = clientId()
  const result = await post(baseUrl, token, 'ilink/bot/sendmessage', {
    msg: {
      from_user_id: '', to_user_id: to, client_id: id,
      message_type: 2, message_state: 2,
      item_list: [{
        type: 3,
        voice_item: {
          media: {
            encrypt_query_param: encryptedParam,
            aes_key: Buffer.from(aesKeyHex, 'utf8').toString('base64'),
            encrypt_type: 1,
          },
          encode_type: encodeType,
          bits_per_sample: 16,
          sample_rate: sampleRate,
          playtime: duration,
          ...(includeSize ? { size: raw.length } : {}),
        },
      }],
      context_token: contextToken,
    },
  }, 15000)
  assertBusinessOk('sendmessage', result)
  return id
}
export const extractText = (msg) => {
  const parts = []
  for (const it of msg.item_list || []) {
    if (it.type === 1 && it.text_item?.text != null) parts.push(String(it.text_item.text))
    else if (it.type === 3 && it.voice_item?.text != null) parts.push(String(it.voice_item.text))
  }
  return parts.join('\n')
}

export const voiceInfo = (msg) => (msg.item_list || [])
  .filter((it) => it.type === 3 && it.voice_item)
  .map((it) => ({
    hasText: !!String(it.voice_item.text || '').trim(),
    encodeType: Number(it.voice_item.encode_type || 0),
    playtime: Number(it.voice_item.playtime || 0),
    sampleRate: Number(it.voice_item.sample_rate || 0),
    hasMedia: !!it.voice_item.media,
  }))
