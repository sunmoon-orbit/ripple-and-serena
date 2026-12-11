// Run with NODE_PATH pointing to an existing Playwright install; no production network.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
;(async () => {
 const browser = await chromium.launch({headless:true, ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}), args:['--no-sandbox']})
 try {
  for (const width of [360, 390]) {
   const page = await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true})
   const html = fs.readFileSync(path.join(__dirname,'../../raven/roundtable.html'),'utf8').replace(/<script src=[^>]*><\/script>/g,'')
   await page.route('**/*',r=>r.fulfill({contentType:r.request().url()==='http://roundtable.test/'?'text/html':'application/json',body:r.request().url()==='http://roundtable.test/'?html:'{}'}))
   await page.addInitScript(()=>{
    window.WebSocket=class {static OPEN=1;readyState=1;send(){}close(){}}
    window.marked={parse:s=>s,use(){}}
    window.DOMPurify={sanitize:s=>s}
   })
   const errors=[];page.on('pageerror',e=>errors.push(e.message))
   await page.goto('http://roundtable.test/')
   await page.evaluate(()=>addMessage({id:'original',from:'yao',text:'引用测试正文'}))
   await page.getByRole('button',{name:'引用回复',exact:true}).tap()
   assert.match(await page.locator('#replying').innerText(),/引用测试正文/)
   await page.locator('#input').fill('引用回答')
   await page.locator('#send').tap()
   assert.equal(await page.evaluate(()=>outbox[0].replyTo),'original')
   await page.evaluate(()=>openReactPop(seen.get('original')))
   await page.locator('#react-pop').getByRole('button',{name:'引用',exact:true}).tap()
   assert.equal(await page.evaluate(()=>replyTo),'original')
   await page.locator('#cancel-reply').tap()
   assert.equal(await page.evaluate(()=>replyTo),null)
   assert.deepEqual(errors,[])
   console.log('PASS mobile quote/send/long-press-menu/cancel width='+width)
   await page.close()
  }
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
