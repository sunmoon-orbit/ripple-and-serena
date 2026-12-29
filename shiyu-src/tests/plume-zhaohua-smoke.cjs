'use strict';
// Build 昭华 into a temporary directory, then pass its path as argv[2].
// Every request is intercepted: local fixture session only, no real credentials.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
async function main() {
  if (!process.argv[2]) throw new Error('Pass the temporary 昭华 build directory');
  const root = path.resolve(process.argv[2]), origin = 'http://127.0.0.1:43999', prefix = '/ripple-and-serena/zhaohua/';
  const browser = await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  try {
    const context=await browser.newContext({viewport:{width:412,height:915},serviceWorkers:'block',reducedMotion:'reduce'});
    const errors=[], unexpected=[];
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin) return route.abort();
      if(url.pathname.startsWith('/zhaohua/')) {
        const key=url.pathname.slice('/zhaohua'.length);
        const fixtures={
          '/session':{token:'local-fixture-token'},
          '/memories/filter':[{id:1,content:'昭华旧界面测试',created_at:'2026-12-29 01:00:00',type:'memory',scope:'shared',layer:'core',agent:'昭华'}],
          '/memories/heatmap':{},'/memories/emotion-heatmap':{},
          '/memories/cover':{raw:{n:9},mem:{n:1,s:[1,0,2]},core:{n:1}},
        };
        if(!(key in fixtures)) {unexpected.push(key);return route.fulfill({status:404,body:'unhandled fixture'});}
        return route.fulfill({json:fixtures[key]});
      }
      if(!url.pathname.startsWith(prefix)) {unexpected.push(url.pathname);return route.abort();}
      const file=path.resolve(root,url.pathname.slice(prefix.length)||'index.html');
      assert.ok(file.startsWith(root+path.sep));
      try {return route.fulfill({body:await fs.readFile(file),contentType:({'.js':'text/javascript','.css':'text/css','.html':'text/html','.webp':'image/webp','.png':'image/png'})[path.extname(file)]||'application/octet-stream'});}
      catch {return route.fulfill({status:404,body:'missing fixture asset'});}
    });
    await context.addInitScript(({origin})=>localStorage.setItem('zhaohua-store',JSON.stringify({version:1,state:{baseUrl:origin,theme:'dawn'}})),{origin});
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+prefix);await page.getByPlaceholder('昭华访问密码').fill('fixture-only');await page.getByRole('button',{name:'进入',exact:true}).click();
    await page.getByRole('button',{name:'Rings',exact:true}).waitFor();
    assert.equal(await page.locator('.plume-app,.plume-page,.plume-masthead').count(),0);
    await page.getByRole('button',{name:'翻全部记忆'}).click();await page.getByText('昭华旧界面测试',{exact:true}).waitFor();
    assert.equal(await page.locator('.card').count(),1);assert.equal(await page.locator('.card-agent').textContent(),'曜');
    await page.getByRole('button',{name:'Marks',exact:true}).click();await page.getByRole('heading',{name:'纪念 · 统计'}).waitFor();
    assert.equal(await page.locator('.stats-grid .stat-card').count(),2);assert.equal(await page.locator('.plume-anniversaries').count(),0);
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dawn');
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
    console.log('PASS: 昭华 still uses the original gate, cover, memory cards, statistics and theme');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
