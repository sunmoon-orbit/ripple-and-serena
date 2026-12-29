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
const day = offset => new Date(Date.now()+8*3600e3+offset*86400000).toISOString().slice(0,10);
const today = day(0);
const counts = { raw:101356, mem:943, board:149, life:249, core:64, long:91, short:32, letters:136, cards:11, cons:12, journal:35, tech:24, album:15, moments:5, fav:16, events:4 };
const series = Array.from({length:28},(_,i)=>i+3);
const memory = { id:1,content:'离线测试记忆：纸上的一行字。',layer:'core',type:'memory',scope:'shared',importance:7,agent:'阿言',created_at:`${today}T01:00:00Z`,tags:'测试' };
const state = { raw:101356, coverFail:false, allFail:false, echo:'normal', memories:[memory], trash:[], calls:[], unknown:[], anniversaries:[{id:1,title:'认识纪念日',anniversary_date:'2025-10-10'},{id:2,title:'回归纪念日',anniversary_date:'2026-02-07'}] };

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
      if(state.allFail) return json({error:'fixture unavailable'},503);
      if (key === '/memories/cover') return state.coverFail ? json({error:'fixture unavailable'},503) : json(Object.fromEntries(Object.entries({...counts,raw:state.raw}).map(([k,n])=>[k,{n,s:series}])));
      if (key === '/memories/echo') return state.echo === 'fail' ? json({error:'fixture unavailable'},503) : json({today,date:'2025-12-29',label:'去年今天',messages:state.echo === 'empty' ? [] : [
        {role:'me',text:'测试回声开头。',at:'12:00'}, {role:'her',text:'今天，也有好好记住你。',at:'12:01'}, {role:'me',text:'这是一段用于界面验收的虚构对话。',at:'12:02'}
      ]});
      if (key === '/memories/filter') {
        const p=Object.fromEntries(url.searchParams);
        return json(state.memories.filter(m=> (!p.q || m.content.includes(p.q)) && (!p.scope || m.scope===p.scope) && (!p.type || (p.type.startsWith('!') ? m.type!==p.type.slice(1) : p.type.split(',').includes(m.type))) && (!p.layer || (p.layer==='none' ? !m.layer : m.layer===p.layer)) && (!p.date || m.created_at.slice(0,10)===p.date) && (!p.resolved || !!m.resolved)).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,Number(p.limit)||100));
      }
      if (key === '/memories/semantic') return json([{...memory,id:90,content:'语义搜索测试结果。'}]);
      if (key === '/memories/heatmap' || key === '/memories/emotion-heatmap') {
        const offset=Number(url.searchParams.get('offset')||0);
        return json(Object.fromEntries(Array.from({length:84},(_,i)=>[day(-offset-i),key.endsWith('emotion-heatmap') ? {n:i%5+1,valence:(i%7-3)/4,arousal:.7} : i%7+1])));
      }
      if (key === '/anniversaries') return json(state.anniversaries);
      if (/^\/memories\/\d+\/related$/.test(key)) return json([{id:50,content:'这是一条仅供测试的相关记忆。',created_at:today+' 01:00:00',similarity:.8}]);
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
      await page.locator('.toast').waitFor({state:'hidden'});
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
    await page.getByPlaceholder('搜索记忆…').fill('纸上');await page.getByPlaceholder('搜索记忆…').press('Enter');await page.locator('.plume-entry').first().waitFor();
    await page.getByTitle('语义搜索',{exact:true}).click();await page.getByText('语义搜索测试结果。',{exact:true}).waitFor();
    await nav('时间轴').click();await page.getByText(memory.content,{exact:true}).waitFor();
    await page.getByRole('button',{name:'新建记忆',exact:true}).click();await page.getByPlaceholder('记忆内容…').fill('测试新建记录');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.getByText('测试新建记录',{exact:true}).waitFor();
    const first=page.locator('.plume-entry').filter({hasText:memory.content});
    await first.getByLabel('更多记忆操作').click();await first.getByRole('button',{name:'编辑',exact:true}).click();await page.getByPlaceholder('记忆内容…').fill('测试编辑后的记录');await page.getByRole('button',{name:'保存',exact:true}).click();
    await page.getByText('测试编辑后的记录',{exact:true}).waitFor();
    await page.locator('.plume-entry').filter({hasText:'测试编辑后的记录'}).getByLabel('更多记忆操作').click();
    await page.locator('.plume-entry').filter({hasText:'测试编辑后的记录'}).getByRole('button',{name:'移入回收站',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.mem-list')?.textContent.includes('测试编辑后的记录'));
    await nav('我的').click();await page.getByRole('button',{name:/回收站/}).click();await page.getByText('测试编辑后的记录',{exact:true}).waitFor();
    await page.getByRole('button',{name:'恢复',exact:true}).click();await page.getByText('回收站是空的').waitFor();
    await nav('统计').click();await page.locator('.heatmap-cell[title^="'+today+'"]').waitFor();
    await page.locator('.plume-weekly svg').waitFor();assert.equal(await page.locator('.plume-weekly svg rect').count(),12);
    await page.getByRole('button',{name:'往前十二周'}).click();await page.getByText('第 2 期',{exact:true}).waitFor();
    await page.getByRole('button',{name:'往后十二周'}).click();await page.getByRole('button',{name:'情绪',exact:true}).click();
    await page.locator('.heatmap-cell[title^="'+today+'"]').click();
    await page.locator('.plume-filter-summary').filter({hasText:today.slice(5)}).waitFor();
    assert.ok(state.calls.some(c=>c.key==='/memories/filter'&&c.query.date===today));
    assert.ok(state.calls.some(c=>c.key==='/memories/heatmap'&&c.query.offset==='84'));
    console.log('PASS: search focus, semantic search, new/edit/trash/restore, weekly bars, heat paging/emotion/date filter');
    for(const [theme,label] of [['midnight','Midnight'],['light','Light'],['blossom','Blossom'],['dawn','Dawn'],['paper','Paper · 纸笺']]) {
      await nav('我的').click();await page.getByRole('button',{name:/设置/}).click();await page.getByRole('button',{name:label,exact:true}).click();
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      await home();await page.locator('.toast').waitFor({state:'hidden'}).catch(()=>{});await screenshot(`theme-${theme}.png`);
      if(theme==='midnight') assert.ok((await page.locator('.plume-raven').getAttribute('src')).includes('-night'));
    }
    // Phase 2: same fictional server, no production writes. Old card-button
    // selectors now target the overflow menu; weekly chart intentionally has 12
    // rolling buckets instead of all 16/28 API buckets, and date chip is MM-DD.
    state.memories=[
      {...memory,id:101,content:'# 她的口味\n这是一段虚构验收文字。她爱番茄的酸甜，下次吃火锅，想试试沙茶酱。\n'+ '用于检验长正文可以展开，原文不会被删掉。'.repeat(8),created_at:today+' 01:00:00',layer:'long',importance:5,tags:'',arousal:.3},
      {...memory,id:102,content:'窗边的灯\n今天给圆桌添了一盏小台灯。（虚构测试）',created_at:day(-1)+' 03:00:00',layer:'long',importance:10,tags:'台灯',arousal:.8},
      {...memory,id:103,content:'一条没有标题的普通短记忆。',created_at:day(-2)+' 02:00:00',layer:'short',importance:7,tags:'测试',scope:'private_阿言',resolved:1,arousal:.5},
    ];
    const settled=async()=>{
      // Navigation updates the parent request and then the child's filters;
      // allow both React effects before waiting for the loading indicator.
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.locator('.plume-loading').waitFor({state:'hidden'});
    };
    await nav('时间轴').click();await page.getByRole('heading',{name:'她的口味',exact:true}).waitFor();await settled();
    assert.equal(await page.locator('.plume-entry h3').count(),2);
    assert.equal(await page.locator('.plume-date-heading').count(),3);
    assert.equal(await page.locator('.plume-timeline-end img').count(),1);
    assert.equal(await page.locator('.plume-entry img').count(),0);
    await page.evaluate(()=>scrollTo(0,0));await screenshot('timeline-412.png');
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await screenshot('timeline-bottom-412.png');
    await page.getByRole('button',{name:'展开全文',exact:true}).click();assert.equal(await page.locator('.plume-entry-body.clipped').count(),0);
    await page.getByRole('button',{name:'收起',exact:true}).click();
    await page.getByRole('button',{name:'相关记忆',exact:true}).first().click();await page.getByText('这是一条仅供测试的相关记忆。',{exact:true}).waitFor();
    await page.getByRole('button',{name:'相关记忆',exact:true}).first().click();
    for(const [label,type,scope,resolved] of [['全部','','',''],['共享','','shared',''],['技术','tech','',''],['交接信','handoff','',''],['窗口','window','',''],['书单','book','',''],['日记','diary','',''],['阿颖私密','','private_阿颖',''],['阿言私密','','private_阿言',''],['已了结','','','1']]) {
      const response=page.waitForResponse(r=>r.url().includes('/api/memories/filter'));
      await page.getByRole('group',{name:'记忆分类'}).getByRole('button',{name:label,exact:true}).click();await response;await settled();
      const query=state.calls.filter(c=>c.key==='/memories/filter').at(-1).query;
      assert.equal(query.type||'',type);assert.equal(query.scope||'',scope);assert.equal(query.resolved||'',resolved);
    }
    await page.getByRole('button',{name:'已了结 ↩',exact:true}).click();await page.getByText('暂无记忆',{exact:true}).waitFor();assert.equal(state.memories[2].resolved,false);
    await nav('时间轴').click();await settled();
    // 自己画的下拉：不许再有系统原生 select；点空白收起、Esc 收起
    const choose=async(label,option)=>{await page.getByRole('button',{name:label,exact:true}).click();await page.getByRole('listbox',{name:label,exact:true}).getByRole('option',{name:option,exact:true}).click();assert.equal(await page.getByRole('listbox').count(),0)};
    assert.equal(await page.locator('select').count(),0);
    await page.getByRole('button',{name:'记忆层级',exact:true}).click();await page.mouse.click(5,5);assert.equal(await page.getByRole('listbox').count(),0);
    await page.getByRole('button',{name:'记忆层级',exact:true}).click();await page.keyboard.press('Escape');assert.equal(await page.getByRole('listbox').count(),0);
    for(const layer of ['core','long','short','consciousness','']) {
      const response=page.waitForResponse(r=>r.url().includes('/api/memories/filter'));
      await choose('记忆层级',{core:'核心',long:'长期',short:'短期',consciousness:'意识','':'全部层级'}[layer]);await response;await settled();
      assert.equal(state.calls.filter(c=>c.key==='/memories/filter').at(-1).query.layer||'',layer);
    }
    for(const [value,expected] of [['date:desc',101],['date:asc',103],['importance:desc',102],['importance:asc',101],['arousal:desc',102],['arousal:asc',101]]) {
      await choose('记忆排序',({date:'时间',importance:'重要性',arousal:'情绪强度'})[value.split(':')[0]]+(value.endsWith('desc')?' ↓':' ↑'));
      assert.equal(await page.locator('.plume-entry').first().getAttribute('data-memory-id'),String(expected));
      assert.equal(await page.locator('.plume-date-heading').count(),value.startsWith('date')?3:0);
    }
    await page.getByPlaceholder('搜索记忆…').fill('虚构');await page.getByPlaceholder('搜索记忆…').press('Enter');await settled();
    assert.equal(await page.locator('.plume-entry').count(),2);
    await page.getByTitle('语义搜索',{exact:true}).click();await page.getByText('语义搜索测试结果。',{exact:true}).waitFor();
    assert.equal(await page.locator('.plume-date-heading').count(),0);assert.equal(await page.getByLabel('记忆排序',{exact:true}).isDisabled(),true);
    await home();await page.getByRole('button',{name:/核心记忆/}).click();await settled();
    await page.locator('.plume-filter-summary').filter({hasText:'核心记忆'}).waitFor();
    const preset=state.calls.filter(c=>c.key==='/memories/filter').at(-1).query;assert.equal(preset.layer,'core');assert.equal(preset.type,'!tech');
    await page.getByRole('button',{name:'清除筛选',exact:true}).click();await settled();assert.equal(await page.locator('.plume-entry').count(),3);
    await nav('统计').click();await page.locator('.plume-weekly svg').waitFor();await page.locator('.plume-heatmap[aria-busy="false"]').waitFor();
    assert.equal(await page.locator('.plume-heat-row').count(),7);assert.equal(await page.locator('.plume-heat-row>button,.plume-heat-row>.heat-future').count(),84);
    await page.evaluate(()=>scrollTo(0,0));await screenshot('stats-412.png');
    assert.ok((await page.locator('.plume-totals').textContent()).includes('943'));
    for(const label of ['范围','类型','层级']) {await page.getByRole('button',{name:label,exact:true}).click();assert.ok(await page.locator('.plume-distribution .bar-row').count());}
    await page.getByRole('button',{name:'往前十二周'}).click();await page.locator('.plume-heatmap[aria-busy="false"]').waitFor();
    const dateKeys=await page.locator('.plume-heat-row button').evaluateAll(elements=>elements.map(e=>e.title.slice(0,10)));
    assert.equal(new Set(dateKeys).size,84);assert.equal(await page.locator('.plume-heat-row button:enabled').count(),84);
    await page.getByRole('button',{name:'情绪',exact:true}).click();await page.locator('.plume-heatmap[aria-busy="false"]').waitFor();
    assert.equal(await page.locator('.plume-heat-row button:enabled').count(),84);
    await page.getByRole('button',{name:'往后十二周'}).click();await page.locator('.plume-heatmap[aria-busy="false"]').waitFor();
    // UTC 16:00 belongs to the next Beijing day; date drilldown must include it.
    const normalMemories=state.memories;
    state.memories=[{...memory,id:201,created_at:day(-1)+' 16:00:00',content:'凌晨应该出现'}, {...memory,id:202,created_at:today+' 15:59:59',content:'今晚应该出现'}, {...memory,id:203,created_at:today+' 16:00:00',content:'明天不应出现'}, {...memory,id:204,created_at:day(-1)+' 15:59:59',content:'昨天不应出现'}];
    await page.locator('.heatmap-cell[title^="'+today+'"]').click();await settled();
    assert.equal(await page.locator('.plume-entry').count(),2);await page.getByText('凌晨应该出现',{exact:true}).waitFor();await page.getByText('今晚应该出现',{exact:true}).waitFor();
    state.memories=Array.from({length:500},(_,i)=>({...memory,id:1000+i,content:'容量测试 '+i,created_at:today+' 01:00:00'}));
    await nav('时间轴').click();await settled();await page.waitForFunction(()=>document.querySelectorAll('.plume-entry').length===200);assert.equal(await page.locator('.plume-entry').count(),200);
    await page.getByRole('button',{name:'再往前翻',exact:true}).click();await settled();assert.equal(await page.locator('.plume-entry').count(),500);
    await page.getByText('这里最多翻 500 条，更早的用搜索找',{exact:true}).waitFor();
    state.memories=normalMemories;
    // One/three anniversaries are dynamic, not fixed two-column assumptions.
    const normalAnniversaries=state.anniversaries;
    for(const n of [1,3]) {
      state.anniversaries=Array.from({length:n},(_,i)=>({id:i+1,title:'测试纪念日 '+(i+1),anniversary_date:'2026-01-01'}));
      await nav('统计').click();await page.locator('.plume-weekly svg').waitFor();assert.equal(await page.locator('.plume-anniversaries>div').count(),n);
      await nav('我的').click();
    }
    state.anniversaries=normalAnniversaries;
    for(const [theme,label] of [['midnight','Midnight'],['light','Light'],['blossom','Blossom'],['dawn','Dawn'],['paper','Paper · 纸笺']]) {
      await nav('我的').click();await page.getByRole('button',{name:/设置/}).click();await page.getByRole('button',{name:label,exact:true}).click();
      for(const width of [360,412]) {
        await page.setViewportSize({width,height:915});
        for(const [tab,selector] of [['时间轴','.plume-entry'],['统计','.plume-weekly svg'],['我的','.plume-bookplate']]) {
          await nav(tab).click();await page.locator(selector).first().waitFor();
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${theme}/${tab}/${width} overflows`);
          await page.locator('.toast').waitFor({state:'hidden'}).catch(()=>{});await screenshot(`next-${theme}-${tab}-${width}.png`);
        }
      }
      if(theme==='midnight') assert.ok((await page.locator('.bookplate-picture img').getAttribute('src')).includes('-night.webp'));
    }
    await screenshot('mine-412.png');
    state.allFail=true;
    await nav('时间轴').click();await page.getByText('暂时没取到记忆。',{exact:false}).waitFor();assert.equal(await page.locator('.plume-entry').count(),0);
    await nav('统计').click();await page.getByText('部分统计暂时读不到。',{exact:false}).waitFor();assert.equal((await page.locator('.plume-totals').textContent()).match(/—/g).length,2);
    await nav('我的').click();await page.locator('.plume-bookplate').waitFor();
    state.allFail=false;
    console.log('PASS: all 10 tabs, 5 layers, 6 sorts, keyword/semantic, title extraction, menus/related/resolved, Beijing date drilldown, 200/500 limit, 7x12 heatmap with overlap, 1/3 anniversaries, three distributions, five themes and page errors');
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
