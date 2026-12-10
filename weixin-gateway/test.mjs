import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { sendFile, sendImage, sendVoice, extractText, voiceInfo } from './ilink.mjs'
import { splitReply, stickerFilename } from './message-format.mjs'
import { cleanVoiceText, countSuccessfulVoice, planVoiceReply } from './voice-policy.mjs'

test('只接受贴图库里的固定 URL 和文件名', () => {
  assert.equal(stickerFilename('https://memory.ravenlove.cc/raven/stickers/a.jpg'), 'a.jpg')
  assert.equal(stickerFilename('https://evil.example/raven/stickers/a.jpg'), '')
  assert.equal(stickerFilename('https://memory.ravenlove.cc/raven/stickers/../secret'), '')
})

test('文字和允许的贴图按原顺序拆开', () => {
  const got = splitReply('前面 ![抱抱](https://memory.ravenlove.cc/raven/stickers/a.jpg) [MSG] 后面', new Set(['a.jpg']))
  assert.deepEqual(got, [
    { type: 'text', text: '前面' },
    { type: 'sticker', file: 'a.jpg', alt: '抱抱' },
    { type: 'text', text: '后面' },
  ])
})

test('语音转写会作为输入文字，诊断不含媒体内容', () => {
  const msg = { item_list: [{ type: 3, voice_item: { text: '你好', encode_type: 4, playtime: 1200, sample_rate: 16000, media: { aes_key: 'secret' } } }] }
  assert.equal(extractText(msg), '你好')
  assert.deepEqual(voiceInfo(msg), [{ hasText: true, encodeType: 4, playtime: 1200, sampleRate: 16000, hasMedia: true }])
})

test('语音回复清理标签并执行自动与绝对额度', () => {
  assert.equal(cleanVoiceText('第一句[MSG][breath] 第二句 ![抱抱](https://memory.ravenlove.cc/raven/stickers/a.jpg)'), '第一句，第二句')
  const automatic = planVoiceReply({
    inboundVoice: true,
    userText: '今天吃什么',
    replyText: '吃面吧',
    counter: { date: '2000-01-01', auto: 99, total: 99 },
    at: Date.UTC(2026, 11, 10, 4),
  })
  assert.equal(automatic.voice, true)
  assert.deepEqual(countSuccessfulVoice(automatic), { date: '2026-12-10', auto: 1, total: 1 })
  assert.equal(planVoiceReply({
    inboundVoice: true, userText: '普通话题', replyText: '好', counter: { date: '2026-12-10', auto: 8, total: 8 }, at: Date.UTC(2026, 11, 10, 4),
  }).reason, 'auto-limit')
  const explicit = planVoiceReply({
    inboundVoice: false, userText: '用语音回我', replyText: '可以', counter: { date: '2026-12-10', auto: 8, total: 19 }, at: Date.UTC(2026, 11, 10, 4),
  })
  assert.equal(explicit.voice, true)
  assert.deepEqual(countSuccessfulVoice(explicit), { date: '2026-12-10', auto: 8, total: 20 })
  assert.equal(planVoiceReply({
    inboundVoice: false, userText: '用语音回我', replyText: '可以', counter: { date: '2026-12-10', auto: 8, total: 20 }, at: Date.UTC(2026, 11, 10, 4),
  }).reason, 'absolute-limit')
  assert.equal(planVoiceReply({
    inboundVoice: true, userText: '说点露骨的', replyText: '我们上床', counter: null, at: Date.UTC(2026, 11, 10, 4),
  }).reason, 'private-topic')
  assert.equal(planVoiceReply({
    inboundVoice: true, userText: '念一下', replyText: '长'.repeat(121), counter: null, at: Date.UTC(2026, 11, 10, 4),
  }).reason, 'too-long')
})

test('sendImage 完成取地址、AES 上传和图片消息发送', async (t) => {
  let uploadBody = Buffer.alloc(0)
  let sent
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      if (req.url === '/upload') {
        uploadBody = body
        res.writeHead(200, { 'x-encrypted-param': 'download-token' }); res.end(); return
      }
      const json = JSON.parse(body.toString('utf8'))
      if (req.url === '/ilink/bot/getuploadurl') {
        assert.equal(json.media_type, 1)
        assert.equal(json.filesize % 16, 0)
        assert.match(json.aeskey, /^[0-9a-f]{32}$/)
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ret: 0, upload_full_url: `http://127.0.0.1:${server.address().port}/upload` }))
        return
      }
      if (req.url === '/ilink/bot/sendmessage') {
        sent = json.msg
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ret: 0 })); return
      }
      res.writeHead(404); res.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await sendImage({ baseUrl: `http://127.0.0.1:${server.address().port}`, token: 'test' }, 'user', Buffer.from('fake image bytes'), 'ctx')
  assert.ok(uploadBody.length > Buffer.byteLength('fake image bytes'))
  assert.equal(uploadBody.length % 16, 0)
  assert.equal(sent.item_list[0].type, 2)
  assert.equal(sent.item_list[0].image_item.media.encrypt_query_param, 'download-token')
  assert.equal(sent.item_list[0].image_item.mid_size, uploadBody.length)
  assert.equal(Buffer.from(sent.item_list[0].image_item.media.aes_key, 'base64').toString('utf8').length, 32)
})

test('sendFile 完成取地址、AES 上传和文件消息发送', async (t) => {
  let uploadBody = Buffer.alloc(0)
  let sent
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      if (req.url === '/upload') {
        uploadBody = body
        res.writeHead(200, { 'x-encrypted-param': 'file-download-token' }); res.end(); return
      }
      const json = JSON.parse(body.toString('utf8'))
      if (req.url === '/ilink/bot/getuploadurl') {
        assert.equal(json.media_type, 3)
        assert.equal(json.rawsize, Buffer.byteLength('fake mp3 bytes'))
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ret: 0, upload_full_url: `http://127.0.0.1:${server.address().port}/upload` }))
        return
      }
      if (req.url === '/ilink/bot/sendmessage') {
        sent = json.msg
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ret: 0 })); return
      }
      res.writeHead(404); res.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await sendFile({ baseUrl: `http://127.0.0.1:${server.address().port}`, token: 'test' }, 'user', Buffer.from('fake mp3 bytes'), 'voice.mp3', 'ctx')
  assert.ok(uploadBody.length > Buffer.byteLength('fake mp3 bytes'))
  assert.equal(sent.item_list[0].type, 4)
  assert.equal(sent.item_list[0].file_item.file_name, 'voice.mp3')
  assert.equal(sent.item_list[0].file_item.len, String(Buffer.byteLength('fake mp3 bytes')))
  assert.equal(sent.item_list[0].file_item.media.encrypt_query_param, 'file-download-token')
  assert.equal(Buffer.from(sent.item_list[0].file_item.media.aes_key, 'base64').toString('utf8').length, 32)
})

test('sendVoice 用 VOICE 上传并带齐 SILK 气泡字段', async (t) => {
  let sent
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const body = Buffer.concat(chunks)
      if (req.url === '/upload') {
        res.writeHead(200, { 'x-encrypted-param': 'voice-download-token' }); res.end(); return
      }
      const json = JSON.parse(body.toString('utf8'))
      if (req.url === '/ilink/bot/getuploadurl') {
        assert.equal(json.media_type, 4)
        assert.equal(json.rawsize, Buffer.byteLength('fake silk bytes'))
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ ret: 0, upload_full_url: `http://127.0.0.1:${server.address().port}/upload` }))
        return
      }
      if (req.url === '/ilink/bot/sendmessage') {
        sent = json.msg
        res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ret: 0 })); return
      }
      res.writeHead(404); res.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await sendVoice(
    { baseUrl: `http://127.0.0.1:${server.address().port}`, token: 'test' },
    'user',
    Buffer.from('fake silk bytes'),
    { playtime: 2171, sampleRate: 24000, encodeType: 6 },
    'ctx',
  )
  const item = sent.item_list[0]
  assert.equal(item.type, 3)
  assert.equal(item.voice_item.encode_type, 6)
  assert.equal(item.voice_item.bits_per_sample, 16)
  assert.equal(item.voice_item.sample_rate, 24000)
  assert.equal(item.voice_item.playtime, 2171)
  assert.equal(item.voice_item.size, Buffer.byteLength('fake silk bytes'))
  assert.equal(item.voice_item.media.encrypt_query_param, 'voice-download-token')
})
