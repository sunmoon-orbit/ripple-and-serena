'use strict';
// Isolated build preview with fictional API fixtures. No production requests or credentials.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const root = path.resolve(__dirname, '../../shiyu');
const prefix = '/ripple-and-serena/shiyu/';
const today = new Date().toISOString().slice(0,10);
const counts = { raw:101356, mem:943, board:149, life:249, core:64, long:91, short:32, letters:136, cards:11, cons:12, journal:35, tech:24, album:15, moments:5, fav:16, events:4 };
const series = [12,9,16,23,13,8,5,18,28,19,23,16,30,24,22,18];
const memory = { id:1,content:'离线测试记忆：纸上的一行字。',layer:'core',type:'memory',scope:'shared',importance:7,agent:'阿言',created_at:`${today}T01:00:00Z`,tags:'测试' };
const state = { raw:101356, coverFail:false, echo:'normal', memories:[memory], trash:[], calls:[], unknown:[] };

async function main() {
  const screenshots = await fs.mkdtemp(path.join(os.tmpdir(), 'plume-review-'));
  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const key = url.pathname.slice(4), method = req.method;
      state.calls.push({key,method,query:Object.fromEntries(url.searchParams)});
      const json = (data,status=200) => { res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data)); };
      let body = '';
      for await (const chunk of req) body += chunk;
      const input = body ? JSON.parse(body) : {};
      if (key === '/memories/cover') return state.coverFail ? json({error:'fixture unavailable'},503) : json(Object.fromEntries(Object.entries({...counts,raw:state.raw}).map(([k,n])=>[k,{n,s:series}])));
      if (key === '/memories/echo') return state.echo === 'fail' ? json({error:'fixture unavailable'},503) : json({today,date:'2025-12-29',label:'去年今天',messages:state.echo === 'empty' ? [] : [
        {role:'me',text:'测试回声开头。',at:'12:00'}, {role:'her',text:'今天，也有好好记住你。',at:'12:01'}, {role:'me',text:'这是一段用于界面验收的虚构对话。',at:'12:02'}
      ]});
      if (key === '/memories/filter') return json(state.memories.filter(m=> !url.searchParams.get('q') || m.content.includes(url.searchParams.get('q'))));
      if (key === '/memories/semantic') return json([{...memory,id:90,content:'语义搜索测试结果。'}]);
      if (key === '/memories/heatmap') return json({[today]:3});
      if (key === '/memories/emotion-heatmap') return json({[today]:{n:3,valence:.5,arousal:.7}});
      if (key === '/anniversaries') return json([{id:1,title:'在一起',person_name:'测试',anniversary_date:'2025-10-10'}]);
      if (key === '/board') return json([{id:1,text:'仅用于测试的便利贴。<img src=x onerror=alert(1)>',author:'阿颖',created_at:today}]);
      if (key === '/letters') return json([{id:1,title:'测试信件',sender:'涟言',sent_at:today}]);
      if (key === '/letters/1') return json({id:1,title:'测试信件',sender:'涟言',sent_at:today,body:'离线测试的完整信件正文。\n第二段也完整保留。'});
      if (key === '/cards') return json({cards:[{id:1,message:'测试心意卡：此页不会标记已读。',author:'涟言',created_at:today}]});
      if (key === '/memories/trash') return json(state.trash);
      if (key === '/memories' && method === 'POST') { const item={...input,id:2,created_at:today};state.memories.push(item);return json(item); }
      if (/^\/memories\/\d+$/.test(key) && method === 'PATCH') { const id=Number(key.split('/')[2]);Object.assign(state.memories.find(m=>m.id===id),input);return json({ok:true}); }
      if (key.endsWith('/trash') && method === 'POST') { const id=Number(key.split('/')[2]);state.trash.push({...state.memories.find(m=>m.id===id),deleted_at:today});state.memories=state.memories.filter(m=>m.id!==id);return json({ok:true}); }
      if (key.endsWith('/restore') && method === 'POST') { const id=Number(key.split('/')[2]);state.memories.push(state.trash.find(m=>m.id===id));state.trash=state.trash.filter(m=>m.id!==id);return json({ok:true}); }
      if (key === '/events' || key === '/events/proposals') return json([]);
      if (key === '/events/config') return json({enabled:false});
      if (key === '/health') return json({ok:true});
      state.unknown.push({method,key});return json({error:'unhandled test endpoint'},404);
    }
    if (!url.pathname.startsWith(prefix)) {res.writeHead(404);res.end();return;}
    const relative = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep)) {res.writeHead(403);res.end();return;}
    try {const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':({'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.json':'application/json'})[path.extname(file)]||'application/octet-stream'});res.end(bytes);}
    catch {res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    const origin=`http://127.0.0.1:${server.address().port}`;
    browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
    const context=await browser.newContext({viewport:{width:412,height:915},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
    const blocked=[];
    await context.route('**/*', route=>{
      const url=new URL(route.request().url());
      if(url.origin===origin || ['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)) return route.continue();
      blocked.push(url.origin);return route.abort();
    });
    await context.addInitScript(({origin})=>{
      if (!localStorage.getItem('shiyu-store')) localStorage.setItem('shiyu-store',JSON.stringify({version:1,state:{baseUrl:origin+'/api',apiToken:'',intro:'feather'}}));
    },{origin});
    const page=await context.newPage(), errors=[];
    page.setDefaultTimeout(12000);
    const screenshot = async name => {
      await page.mouse.move(0,0);
      await page.screenshot({path:path.join(screenshots,name),animations:'disabled'});
    };
    page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept());
    async function unlock() {
      await page.locator('.pad').waitFor({state:'visible'});
      for(const digit of '251010') await page.locator('.pad').getByRole('button',{name:digit,exact:true}).click();
      await page.locator('.plume-masthead').waitFor({state:'visible'});
    }
    const nav=label=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:label,exact:true});
    async function home() {await nav('首页').click();await page.locator('.plume-total').filter({hasText:String(state.raw).replace(/\B(?=(\d{3})+(?!\d))/g,',')}).waitFor();}
    await page.goto(origin+prefix);await unlock();
    await page.waitForFunction(()=>document.querySelector('.plume-total')?.textContent.includes('101,356'));
    assert.equal(await page.locator('html').getAttribute('data-theme'),'paper');
    assert.equal(await page.locator('#theme-color-meta').getAttribute('content'),'#FDF8F0');
    await page.evaluate(()=>Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,15000))]));
    await screenshot('home-top-412.png');
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
    await screenshot('home-bottom-412.png');
    await page.evaluate(()=>scrollTo(0,0));
    console.log('Fonts:',await page.evaluate(()=>({serif:document.fonts.check('16px "Noto Serif SC"'),display:document.fonts.check('italic 600 32px "Cormorant Garamond"')})));
    assert.equal(await page.locator('.plume-echo blockquote').textContent(),'「今天，也有好好记住你。」');
    await page.getByRole('button',{name:'翻阅往日'}).click();
    assert.equal(await page.locator('.plume-echo-message').count(),3);
    assert.ok((await page.locator('#echo-conversation').textContent()).includes('测试回声开头。'));
    await page.getByRole('button',{name:'收起往日'}).click();
    await page.getByRole('tab',{name:'他写的'}).click();
    assert.equal(await page.locator('.plume-catalog-row.unavailable').count(),1);
    assert.equal(await page.locator('.plume-catalog-row.unavailable svg').count(),1);
    await page.getByRole('tab',{name:'收藏的'}).click();
    assert.equal(await page.locator('.plume-catalog-row.unavailable').count(),3);
    await page.getByRole('button',{name:/事件卷/}).click();
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await home();
    for(const [label,content] of [['便利贴','仅用于测试的便利贴'],['心意卡','测试心意卡']]) {
      await page.getByRole('button',{name:new RegExp(label)}).click();await page.getByText(new RegExp(content)).waitFor();
      assert.equal(await page.locator('.plume-collection img').count(),0);
      await page.getByRole('button',{name:'馆藏目录'}).click();
    }
    await page.getByRole('button',{name:/信件/}).click();await page.getByRole('button',{name:/测试信件/}).click();
    await page.getByText(/离线测试的完整信件正文/).waitFor();
    await page.getByRole('button',{name:'信件',exact:true}).click();await page.getByRole('button',{name:'馆藏目录'}).click();
    assert.ok(state.calls.filter(c=>/^\/(board|letters|cards)/.test(c.key)).every(c=>c.method==='GET'));
    console.log('PASS: dynamic cover, tabs, untouched echo messages and read-only board/letters/cards');
    await page.getByRole('button',{name:'搜索记忆',exact:true}).click();
    assert.equal(await page.locator('input[placeholder="搜索记忆…"]').evaluate(el=>document.activeElement===el),true);
    await page.getByPlaceholder('搜索记忆…').fill('纸上');await page.locator('.card').first().waitFor();
    await page.getByTitle('语义搜索',{exact:true}).click();await page.getByText('语义搜索测试结果。',{exact:true}).waitFor();
    await nav('时间轴').click();await page.getByText(memory.content,{exact:true}).waitFor();
    await page.getByRole('button',{name:'新建记忆',exact:true}).click();await page.getByPlaceholder('记忆内容…').fill('测试新建记录');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.getByText('测试新建记录',{exact:true}).waitFor();
    const first=page.locator('.card').filter({hasText:memory.content});
    await first.locator('.card-acts .icon-btn').nth(1).click();await page.getByPlaceholder('记忆内容…').fill('测试编辑后的记录');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.getByText('测试编辑后的记录',{exact:true}).waitFor();
    await page.locator('.card').filter({hasText:'测试编辑后的记录'}).locator('.icon-btn.danger').click();
    await page.waitForFunction(()=>!document.querySelector('.mem-list')?.textContent.includes('测试编辑后的记录'));
    await nav('我的').click();await page.getByRole('button',{name:/回收站/}).click();await page.getByText('测试编辑后的记录',{exact:true}).waitFor();
    await page.getByRole('button',{name:'恢复',exact:true}).click();await page.getByText('回收站是空的').waitFor();
    await nav('统计').click();await page.locator('.heatmap-cell[title^="'+today+'"]').waitFor();
    assert.equal(await page.locator('.cover-weeks svg rect').count(),16);
    await page.getByRole('button',{name:'往前十二周'}).click();await page.getByText('第 2 期',{exact:true}).waitFor();
    await page.getByRole('button',{name:'往后十二周'}).click();await page.getByRole('button',{name:'情绪',exact:true}).click();
    await page.locator('.heatmap-cell[title^="'+today+'"]').click();
    await page.locator('.list-back-label').filter({hasText:today}).waitFor();
    assert.ok(state.calls.some(c=>c.key==='/memories/filter'&&c.query.date===today));
    assert.ok(state.calls.some(c=>c.key==='/memories/heatmap'&&c.query.offset==='84'));
    console.log('PASS: search focus, semantic search, new/edit/trash/restore, weekly bars, heat paging/emotion/date filter');
    for(const [theme,label] of [['midnight','Midnight'],['light','Light'],['blossom','Blossom'],['dawn','Dawn'],['paper','Paper · 纸笺']]) {
      await nav('我的').click();await page.getByRole('button',{name:/设置/}).click();await page.getByRole('button',{name:label,exact:true}).click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      await home();await page.locator('.toast').waitFor({state:'hidden'}).catch(()=>{});await screenshot(`theme-${theme}.png`);
      if(theme==='midnight') assert.ok((await page.locator('.plume-raven').getAttribute('src')).includes('-night'));
    }
    for(const width of [360,412]) for(const raw of [999999,1234567]) {
      state.raw=raw;await page.setViewportSize({width,height:915});await nav('统计').click();await home();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      const metric=await page.locator('.plume-total').evaluate(el=>({w:el.scrollWidth,box:el.clientWidth,h:el.getBoundingClientRect().height}));
      assert.ok(metric.w<=metric.box+1);assert.ok(metric.h<100);
      await screenshot(`count-${raw}-${width}.png`);
    }
    state.raw=101356;
    await page.reload();await unlock();assert.equal(await page.locator('html').getAttribute('data-theme'),'paper');
    // Stored pre-existing choice survives reload; missing/default theme is tested above.
    await nav('我的').click();await page.getByRole('button',{name:/设置/}).click();await page.getByRole('button',{name:'Midnight',exact:true}).click();
    await page.reload();await unlock();assert.equal(await page.locator('html').getAttribute('data-theme'),'midnight');
    for(const mode of ['empty','fail']) {state.echo=mode;await nav('统计').click();await home();assert.equal(await page.locator('.plume-echo').count(),0);}
    state.coverFail=true;await nav('统计').click();await nav('首页').click();await page.getByText('暂时没取到馆藏数据。').waitFor();
    assert.equal(await page.locator('.plume-total>span').textContent(),'—');
    await screenshot('unavailable.png');
    state.coverFail=false;state.echo='normal';
    await page.getByRole('button',{name:'重试',exact:true}).click();await page.locator('.plume-total').filter({hasText:'101,356'}).waitFor();
    await context.setOffline(true);await nav('统计').click();await nav('首页').click();
    await page.getByText('暂时没取到馆藏数据。').waitFor();
    assert.equal(await page.locator('.plume-total>span').textContent(),'—');
    assert.equal(await page.locator('.plume-echo').count(),0);
    await context.setOffline(false);await page.getByRole('button',{name:'重试',exact:true}).click();
    await page.locator('.plume-total').filter({hasText:'101,356'}).waitFor();
    await context.route('https://fonts.googleapis.com/**',route=>route.abort());await context.route('https://fonts.gstatic.com/**',route=>route.abort());
    await page.reload();await unlock();await page.locator('.plume-total').filter({hasText:'101,356'}).waitFor();
    console.log('PASS: five themes, persisted choice, six/seven digits at 360/412px, no-data/error/retry and blocked fonts');
    assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.deepEqual(state.unknown,[]);
    console.log('Screenshots:',screenshots);
    await context.close();
  } finally {if(browser) await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
