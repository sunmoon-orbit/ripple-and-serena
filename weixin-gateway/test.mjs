import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { sendImage, extractText, voiceInfo } from './ilink.mjs'
import { splitReply, stickerFilename } from './message-format.mjs'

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
