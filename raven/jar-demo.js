/* 梦泡泡：一期是阿曜写的演示壳；1225 二期接上记忆库（/raven/keepsakes），泡泡、打开、留言都是真的。
 * Interaction inspiration: https://github.com/Cheiineeey/keepsake (Elle & Matt, MIT).
 * This implementation is original; no source code/assets copied from that project.
 */
'use strict';
(() => {
  const DAY = 86400000;
  const ART = { width: 941, height: 1672, cx: .484, cy: .628, rx: .25, ry: .12 };
  const MAX_FLOATING = 15;
  const MOODS = {
    love: { label: '爱爱', color: '#F4CCD4', tint: 'rgba(244,204,212,.68)' },
    moved: { label: '感动', color: '#F5E2B8', tint: 'rgba(245,226,184,.68)' },
    peace: { label: '和好', color: '#CFE2F1', tint: 'rgba(207,226,241,.68)' },
  };
  const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
  function sceneFor(now = new Date()) {
    const beijing = new Date(now.getTime() + 8 * 3600000);
    const month = beijing.getUTCMonth() + 1;
    const hour = beijing.getUTCHours();
    const season = month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer'
      : month >= 9 && month <= 11 ? 'autumn' : 'winter';
    return `${season}-${hour >= 6 && hour < 18 ? 'day' : 'night'}`;
  }
  function sceneGeometry(width, height, imageSize = ART) {
    const scale = Math.max(width / imageSize.width, height / imageSize.height);
    const imageWidth = imageSize.width * scale, imageHeight = imageSize.height * scale;
    // Must match object-position:48.4% 62.8% on the artwork, including crop offsets.
    const left = (width - imageWidth) * ART.cx, top = (height - imageHeight) * ART.cy;
    return { scale, left, top, cx: left + imageWidth * ART.cx, cy: top + imageHeight * ART.cy,
      rx: imageWidth * ART.rx, ry: imageHeight * ART.ry };
  }
  // Stable visual variation, not security randomness. Opening a card never re-rolls the jar.
  function variation(id, channel) {
    let seed = 0;
    for (const char of String(id)) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) | 0;
    const value = Math.sin(seed * 12.9898 + channel * 78.233) * 43758.5453;
    return value - Math.floor(value);
  }
  function fogFor(lastOpenedAt, now) {
    return Math.min(1, Math.max(0, (now - lastOpenedAt) / DAY - 2) / 45);
  }
  function pickFloating(items, batch = 0, previous = []) {
    const unique = [...new Map(items.map(item => [item.id, item])).values()];
    if (unique.length <= MAX_FLOATING) return unique;
    const chosen = [], seen = new Set(), old = new Set(previous);
    function take(pool, count) {
      for (const item of pool) {
        if (seen.has(item.id)) continue;
        chosen.push(item); seen.add(item.id);
        if (--count === 0) break;
      }
    }
    take([...unique].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)),5);
    take([...unique].sort((a,b) => a.lastOpenedAt-b.lastOpenedAt),5);
    // Prefer previously submerged memories in the random share, so a flip really changes the batch.
    take([...unique].sort((a,b) => Number(old.has(a.id))-Number(old.has(b.id))
      || variation(a.id,50+batch)-variation(b.id,50+batch)),MAX_FLOATING-chosen.length);
    return chosen;
  }
  function sandProfile(count, geo) {
    const bottom = geo.cy + geo.ry - 4;
    const height = count ? geo.ry * Math.min(.32,.055 + Math.log1p(count)*.05) : 0;
    return { count, height, top: bottom-height, bottom };
  }
  function bubbleLayout(items, width, height, now, imageSize = ART, buriedCount = 0) {
    const geo = sceneGeometry(width, height, imageSize);
    const sand = sandProfile(buriedCount,geo);
    const density = Math.min(1, Math.sqrt(9 / Math.max(1, items.length)));
    const nodes = items.map(item => {
      const fog = fogFor(item.lastOpenedAt, now);
      const angle = variation(item.id, 1) * Math.PI * 2;
      const radius = Math.sqrt(variation(item.id, 2)) * .88;
      // Irregular horizontal spread; fog has a stronger vertical pull than the small position jitter.
      const ax = Math.cos(angle) * radius;
      const ay = Math.sin(angle) * radius * .42 - .28 + fog * .68;
      const size = Math.max(items.length <= 12 ? 44 : 12,
        (items.length <= 12 ? Math.max(44,112 * geo.scale) : 112 * geo.scale) * density * (.7 + variation(item.id, 3) * .6));
      const x = geo.cx + ax * geo.rx, y = geo.cy + ay * geo.ry;
      return { id: item.id, fog, size, x, y, anchorX: x, anchorY: y };
    });
    const clamp = node => {
      // Conservative inset: whole circle + 6px animation margin stays in ellipse.
      const margin = node.size / 2 + 6;
      const inset = Math.max(0, 1 - margin / Math.min(geo.rx, geo.ry));
      const nx = (node.x - geo.cx) / geo.rx, ny = (node.y - geo.cy) / geo.ry;
      const radius = Math.hypot(nx, ny);
      if (radius > inset && radius > 0) {
        node.x = geo.cx + nx / radius * inset * geo.rx;
        node.y = geo.cy + ny / radius * inset * geo.ry;
      }
      if (buriedCount) node.y = Math.min(node.y,sand.top-node.size/2-6);
    };
    // Bounded layout-only relaxation, not a continuous physics/render loop on phones.
    // A weak pull to each unique anchor preserves irregularity and the fog's downward drift.
    for (let pass = 0; pass < 36; pass++) {
      for (const node of nodes) {
        node.x += (node.anchorX - node.x) * .018;
        node.y += (node.anchorY - node.y) * .018;
      }
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j], dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        const gap = (a.size + b.size) / 2 - Math.min(2, a.size * .04) - distance;
        if (gap > 0) {
          const ox = (dx || .01) / distance * gap * .5, oy = dy / distance * gap * .5;
          a.x -= ox; a.y -= oy; b.x += ox; b.y += oy;
        }
      }
      nodes.forEach(clamp);
    }
    return { geo, nodes, sand };
  }
  function createDemo(now = Date.now()) {
    // Entirely authored fixtures, not quotations from the roundtable or a favorites database.
    const entries = [
      ['粉条要趁热','love',1, '午饭时聊到一碗普通的粉条，最后记住的是那句“趁热吃”。',
        ['今天煮了粉条。','放了什么？','白菜、豆腐，还有一小把葱。','那先趁热吃，等吃完再给它打分。','九分，留一分给下次。','下次试试加个煎蛋。']],
      ['伞怎么念','peace',30,'一个字的读音说岔了，查明白以后，两个人都笑了。',
        ['“伞”是不是读 shǎn？','我刚才也跟着念错了，应该是 sǎn，第三声。','原来我们一起念错了。','那就一起改过来：雨伞，sǎn。']],
      ['窗边的光','moved',5,'下午写字时，桌面上落了一小块阳光。',
        ['今天桌角有一块光。','像什么形状？','像没切齐的小方糖。','那就让它在桌上待一会儿。']],
      ['买错了青菜','peace',42,'本来想买菠菜，拎回来才发现是小白菜，晚饭计划临时变了。',
        ['我好像买错菜了。','原来打算买什么？','菠菜，结果买了小白菜。','那就换一道小白菜豆腐汤。','好，菜单改名就解决了。']],
      ['一小段散步','love',0,'只是在楼下绕了一圈，也遇到了值得留下的小事。',
        ['下楼走了十分钟。','看见什么了？','路边有只小狗，坚持叼一根很长的树枝。','树枝能过门吗？','不能，它自己换了一个角度。','今天学到：有时候要换个角度。']],
      ['那枚书签','moved',65,'翻书时掉出一张旧车票，顺手把它留作了书签。',
        ['书里掉出来一张旧车票。','还记得是哪次的吗？','不记得了，只记得那天应该很晴。','那就让它替你守着这一页。']],
      ['面包留一半','love',14,'买到一个比预想更大的面包，于是早餐有了着落。',
        ['这个面包比脸还大。','今天吃得完吗？','吃不完。','留一半明早烤一下。','那明早不用想吃什么了。']],
      ['慢慢拼好','peace',22,'两个人在演示对话里约好，先分边框，再慢慢拼中间。',
        ['拼图又卡住了。','先挑出直边吧。','我想先拼那只猫。','也可以，猫那一块单独放旁边。','你刚才不是说先拼边框？','是建议，不是规定。按你想试的来。']],
      ['给周末留白','moved',9,'一份没有排满的周末清单：洗杯子、买菜、散步，也允许什么都不做。',
        ['周末想写个清单。','先放几件小事？','第一件，洗杯子。','记上了。','第二件，买一把青菜。','不需要买很多。','第三件，去楼下走走。','想走多久？','不定，累了就回来。','那就不写分钟数。','第四件，整理书桌。','可以只整理一个角。','笔先放回笔筒。','这一项很明确。','第五件，晒晒被子。','有太阳时再做。','如果下雨呢？','那就把它划到下次。','第六件，坐着发呆。','这一项不用计时。','好像也不必全部做完。','对，清单是帮忙，不是催促。','最后留一行空白吧。','留给临时想做的事。']],
      ['台灯亮了','love',2,'换了灯泡后，写字的那个角落又亮了。',['灯终于修好了。','还是那盏小台灯吗？','对，舍不得换。','那就让它再陪你写几页。']],
      ['留着一口热水','love',7,'赶着出门前，有人提醒把杯子里的水喝完。',['我准备出门了。','杯子里是不是还有热水？','还有一口。','喝完吧，路上慢一点。']],
      ['雨停的声音','moved',35,'雨停以后，才听见屋檐还在一滴一滴落水。',['好像突然安静了。','雨停了吗？','停了，屋檐还在滴答。','那是雨留下的小尾巴。']],
      ['先把窗关上','peace',18,'讨论了一半的事情暂停了，先去关被风吹响的窗。',['我刚才语气急了。','先等等，窗户在响。','关好了，我们重新说吧。','好，从第一句开始。']],
      ['第一颗草莓','love',1,'一盒草莓里，最先挑中的是那颗歪歪的小果子。',['这颗草莓长得像小手套。','你要先吃它吗？','舍不得，又怕不甜。','尝尝，让它有个结局。']],
      ['晚霞晚到五分钟','moved',43,'本想拉上窗帘，又多等了一会，云忽然变红了。',['刚才差点没看到。','看到什么？','云红了，像慢慢亮起来。','还好你多等了一会。']],
      ['走错路也到了','peace',20,'散步多绕了一条街，意外找到一家小花店。',['又走错路了。','这条街能绕回去吗？','能，而且遇到一家花店。','那这次多了一点收获。']],
      ['热汤的白气','love',12,'冬天端起碗，眼镜蒙上了一小层白雾。',['看不见汤里的菜了。','眼镜起雾啦？','嗯，只能闻见香。','先让香味带你认路。']],
      ['一枚圆纽扣','moved',52,'外套的扣子找回来了，缝好以后像完成一件大事。',['纽扣缝好了。','牢不牢？','拽了一下，很牢。','那件外套又能好好过冬了。']],
      ['听完这一句','peace',6,'把急着解释的话收住，先听完对方的一整句。',['等一下，我想说完。','好，我先听。','其实我只是有点累。','知道了，刚才是我着急解释。']],
      ['小苗多一片叶','moved',15,'窗台的小苗终于长出了很小的新叶。',['今天多了一片！','很小吗？','像指甲尖那么大。','这么小的一片，你也看见了。']],
      ['最软的围巾','love',4,'收拾衣柜时翻出旧围巾，洗过很多次还是很软。',['这条围巾还在。','摸着还舒服吗？','特别软。','那天气冷时就继续戴它。']],
      ['多留一个空位','love',8,'写清单时，特意留了一格给临时想起的愿望。',['纸写满了。','还有想加的吗？','可能晚点才想到。','翻到背面，给它留个位置。']],
      ['把话说慢一点','peace',58,'一次误会里，两个人试着把每句话说慢一些。',['我们好像都没听清。','那一句一句来？','好，我先说我担心什么。','我听完再回答。']],
      ['最后一片树叶','moved',28,'同一条路走了许多次，今天抬头发现枝头只剩一片叶。',['还有一片叶子没落。','在哪根枝上？','最高那根。','明天路过时，再抬头看看。']],
      ['蛋糕分成两块','love',3,'不太整齐的切口没有影响那顿小小的下午茶。',['切歪了。','哪边大一点？','这边。','留给更饿的那个人。']],
      ['没有催的下午','peace',47,'事情没做完，但这次没有继续催自己。',['今天只做了一半。','剩下的明天还能接着做吗？','可以。','那今天就到这里。']],
      ['公交窗上的月亮','moved',71,'回家路上，窗户里映出一颗小小的月亮。',['月亮跟着车走。','你坐在靠窗的位置？','嗯，窗里也有一个。','那一路有两个月亮陪你。']],
      ['洗好的一双袜子','love',13,'阳光里晒干的袜子，摸起来有一点暖。',['衣服收好了。','有没有晒到太阳？','袜子还是热的。','把这点热留到晚上穿。']],
      ['旧照片的角落','moved',83,'在一张旧照片角落发现了当时没有留意的小花。',['以前怎么没看到这朵花。','在照片哪里？','左下角，很小。','它等到今天才被你发现。']],
      ['重新命名那一天','peace',39,'把日记标题从“糟糕的一天”改成了“有点累的一天”。',['标题改了。','改成什么？','有点累的一天。','听起来更像它真正的样子。']],
      ['掌心里的橘子','love',10,'一个很小的橘子，剥开以后却很甜。',['这个橘子只有掌心大。','酸不酸？','居然很甜。','小小的，也很认真地甜着。']],
      ['楼道留着灯','moved',92,'晚归时楼道的灯还亮着，门口也有一小块光。',['到门口了。','楼道亮吗？','亮，有人在灯下放了盆花。','先进去，把手暖一暖。']],
      ['等水烧开','peace',54,'讨论暂停了两分钟，等一壶水烧开再接着说。',['我脑子有点乱。','先等水开吧。','咕噜咕噜了。','现在有没有好一点？']],
      ['分辨一只鸟','moved',22,'窗外来了一只不认识的小鸟，先记下了它的颜色。',['不知道它叫什么。','先看看它的样子？','肚子浅浅的，尾巴很长。','先记住今天见过它。']],
      ['不用补满的句号','peace',68,'一段话没有得到完美的结尾，也决定先放下。',['这段还是没写好。','先收在这里可以吗？','可以，下次再看。','那就留给下次的你。']],
      ['橡皮擦的小碎屑','love',31,'练字后桌上都是碎屑，但纸上的字比昨天稳了一点。',['桌子被我弄得乱七八糟。','纸上的字呢？','有两个比昨天好。','那先看看那两个，再收桌子。']],
      ['枕边的一本书','moved',108,'书只读了两页，里面的一句话却留了很久。',['今晚只读了两页。','哪一句留下来了？','一句关于等待的话。','两页也可以装下很久。']],
      ['再说一次早安','love',45,'迟到的早安也被认真接住了。',['现在才想起来说早安。','那我现在接住。','都快中午了。','不影响它是今天的早安。']],
      ['把误会折小','peace',117,'说清一件小事以后，心里那团结慢慢松开。',['原来你不是那个意思。','是我刚才没讲明白。','现在明白了。','那就不用把这件事带到明天。']],
      ['那天的风很轻','moved',126,'多年以后也许会忘记细节，但想先记住那阵轻轻的风。',['今天的风很轻。','要记下来吗？','记下来，怕以后忘。','那这一阵风就有地方住了。']],
    ];
    return entries.map(([title, mood, days, context, lines], i) => ({
      id: `demo-${i + 1}`, title, mood, createdAt: new Date(now - (1 + i * 4) * DAY).toISOString(),
      lastOpenedAt: now - Math.min(days,1 + i * 4) * DAY, context,
      messages: lines.map((text, j) => ({ role: j % 2 === 0 ? 'user' : 'assistant', text })),
      comments: i % 3 === 0 ? [{ author: '我（示例）', text: '普通的一小天，也想留个记号。' }] : [],
    }));
  }
  // Pure helpers are exported only for offline unit tests; no network/storage adapter exists yet.
  if (typeof module !== 'undefined' && module.exports) module.exports = { ART, MOODS, MAX_FLOATING, sceneFor, sceneGeometry, fogFor, bubbleLayout, createDemo, pickFloating, sandProfile };
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  // 1225 二期：泡泡从记忆库来（/raven/keepsakes，经桥带归巢钥匙）。拿不到就空着，不再放假数据
  const items = [], slots = new Map();
  let floating = [], batch = 0, stirTimer = 0;
  const tok = () => { try { return localStorage.getItem('raven-token') || '' } catch { return '' } };
  const api = (path, opt = {}) => fetch('/raven/keepsakes' + path, { cache: 'no-store', ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok(), ...(opt.headers || {}) } });
  const sqlTime = t => Date.parse(String(t || '').replace(' ', 'T') + (String(t).includes('Z') ? '' : 'Z')) || Date.now();
  function fromRow(r) {
    return { id: `k${r.id}`, dbId: r.id, title: r.title, mood: MOODS[r.mood] ? r.mood : 'moved', savedBy: r.saved_by,
      createdAt: new Date(sqlTime(r.created_at)).toISOString(), lastOpenedAt: sqlTime(r.last_opened_at), context: '',
      messages: (r.messages || []).map(m => ({ role: m.role, text: m.text })),
      comments: (r.comments || []).map(c => ({ id: c.id, author: c.author, text: c.text })) };
  }
  async function loadItems() {
    try {
      const r = await api('');
      if (!r.ok) throw new Error(r.status);
      const rows = await r.json();
      items.splice(0, items.length, ...rows.map(fromRow));
    } catch { announce('罐子暂时打不开，过一会儿再试。'); }
    floating = pickFloating(items); mountBubbles();
  }
  let selected = null, overrideScene = null, currentScene = '', pendingScene = '', sceneRequest = 0, resizeTicket = 0;
  let returnFocus = null;
  const stage = $('jar-app');
  let backdrop = $('backdrop');
  const dialogs = [$('memory-sheet'), $('scene-sheet'), $('list-sheet')];
  function announce(text) { $('status').textContent = text; }
  function el(tag, className, text) {
    const node = document.createElement(tag); if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function paintBubbles() {
    const imageSize = backdrop.naturalWidth ? { width: backdrop.naturalWidth, height: backdrop.naturalHeight } : ART;
    const hidden = items.filter(item => !slots.has(item.id));
    const { nodes,geo,sand } = bubbleLayout(floating, stage.clientWidth, stage.clientHeight, Date.now(), imageSize,hidden.length);
    paintSand(hidden,geo,sand);
    for (const node of nodes) {
      const slot = slots.get(node.id);
      Object.assign(slot.style, { left: `${node.x - node.size / 2}px`, top: `${node.y - node.size / 2}px`, width: `${node.size}px`, height: `${node.size}px` });
      slot.style.setProperty('--fog', (node.fog * .78).toFixed(3));
      slot.style.setProperty('--label-opacity', (.85 - node.fog * .35).toFixed(3));
      slot.classList.toggle('compact', node.size < 40);
      const item = items.find(item => item.id === node.id);
      slot.querySelector('button').setAttribute('aria-label', `${item.title}，${MOODS[item.mood].label}，${node.fog > .4 ? '已有些起雾' : '清亮'}，打开这段对话`);
    }
  }
  function paintSand(hidden,geo,sand) {
    const canvas = $('sand'), dpr = Math.min(2,window.devicePixelRatio || 1);
    canvas.width = Math.round(stage.clientWidth*dpr); canvas.height = Math.round(stage.clientHeight*dpr);
    canvas.dataset.count = String(hidden.length); canvas.dataset.depth = sand.height.toFixed(2);
    const ctx = canvas.getContext('2d');
    if (!ctx || !hidden.length) return;
    ctx.scale(dpr,dpr);
    ctx.beginPath(); ctx.ellipse(geo.cx,geo.cy,geo.rx-4,geo.ry-4,0,0,Math.PI*2); ctx.clip();
    const shade = ctx.createLinearGradient(0,sand.top,0,sand.bottom);
    shade.addColorStop(0,'#efdde2'); shade.addColorStop(.5,'#e8d8bb'); shade.addColorStop(1,'#b6cad8');
    ctx.fillStyle = shade; ctx.beginPath();
    ctx.moveTo(geo.cx-geo.rx,sand.top+3);
    ctx.quadraticCurveTo(geo.cx-geo.rx*.3,sand.top-3,geo.cx,sand.top);
    ctx.quadraticCurveTo(geo.cx+geo.rx*.4,sand.top+3,geo.cx+geo.rx,sand.top+1);
    ctx.lineTo(geo.cx+geo.rx,sand.bottom+1); ctx.lineTo(geo.cx-geo.rx,sand.bottom+1); ctx.fill();
    // Static, bounded grain texture; extra memories increase depth, not the number of DOM animations.
    const grains = Math.min(600,hidden.length*16);
    for(let i=0;i<grains;i++) {
      const y = sand.top+variation(i,21)*sand.height;
      const spread = (geo.rx-4)*Math.sqrt(Math.max(0,1-((y-geo.cy)/(geo.ry-4))**2));
      const x = geo.cx+(variation(i,22)*2-1)*spread;
      ctx.fillStyle = i%9===0 ? '#fff7ee' : MOODS[hidden[i%hidden.length].mood].color;
      ctx.beginPath(); ctx.ellipse(x,y,.55+variation(i,23)*1.2,.4+variation(i,24)*.8,0,0,Math.PI*2); ctx.fill();
    }
  }
  async function loadScene(scene) {
    const request = ++sceneRequest;
    pendingScene = scene;
    // Decode the replacement off-screen: keep the previous scene visible until it is ready.
    // Only the chosen scene is loaded, never all eight at startup.
    const next = new Image();
    next.className = 'backdrop'; next.id = 'backdrop'; next.alt = backdrop.alt;
    next.width = ART.width; next.height = ART.height; next.decoding = 'async';
    next.src = `jar/${scene}.webp`;
    try { await next.decode(); }
    catch {
      if (request === sceneRequest) { pendingScene = ''; $('image-error').hidden = false; }
      return;
    }
    if (request !== sceneRequest) return;
    backdrop.replaceWith(next); backdrop = next;
    currentScene = scene; pendingScene = ''; $('image-error').hidden = true;
    paintBubbles(); updateScene();
  }
  function updateScene() {
    const scene = overrideScene || sceneFor();
    if (scene !== currentScene && scene !== pendingScene) loadScene(scene);
    // A quick return to the displayed scene cancels an older in-flight choice.
    if (scene === currentScene && pendingScene) { ++sceneRequest; pendingScene = ''; }
    const displayed = currentScene || scene;
    document.body.dataset.night = String(displayed.endsWith('night'));
    const [season, period] = displayed.split('-');
    $('season-label').textContent = `${SEASONS[season]}日 · ${period === 'day' ? '晴光' : '晚灯'} / ${overrideScene ? '风景预览' : '北京时间'}`;
    $('scene-auto').setAttribute('aria-pressed', String(!overrideScene));
    for (const button of $('scene-grid').children) button.setAttribute('aria-pressed', String(button.dataset.scene === overrideScene));
  }
  function pause() { stage.classList.toggle('paused', document.hidden || dialogs.some(d => d.open)); }
  function show(dialog, opener = document.activeElement) {
    returnFocus = opener;
    for (const other of dialogs) if (other.open) other.close();
    dialog.showModal(); pause();
    dialog.querySelector('[data-close]').focus({ preventScroll: true });
  }
  function paintComments() {
    $('comments').replaceChildren();
    if (!selected.comments.length) $('comments').append(el('li', 'empty-comment', '这里还没有留言。'));
    for (const comment of selected.comments) {
      const row = el('li', 'comment'); row.append(el('strong', '', comment.author), document.createTextNode(comment.text));
      $('comments').append(row);
    }
  }
  function openMemory(item, opener) {
    selected = item;
    item.lastOpenedAt = Date.now();
    if (item.dbId) api(`/${item.dbId}/open`, { method: 'POST' }).catch(() => {});
    if (!slots.has(item.id)) {
      floating = [...floating.slice(0,MAX_FLOATING-1),item];
      mountBubbles();
    }
    $('memory-title').textContent = item.title;
    $('memory-date').textContent = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(item.createdAt)) + (item.savedBy ? ` · ${item.savedBy}放进来的` : '');
    $('memory-mood').textContent = `${MOODS[item.mood].label} · 刚刚打开，这颗泡又清亮了`;
    $('memory-mood').style.setProperty('--mood', MOODS[item.mood].color);
    $('memory-context').textContent = item.context; $('memory-context').hidden = !item.context;
    $('conversation').replaceChildren();
    for (const message of item.messages) {
      const row = el('li', 'message'); row.dataset.role = message.role;
      row.append(el('span', 'speaker', message.role === 'user' ? '阿颖' : '涟言'), el('p', '', message.text));
      $('conversation').append(row);
    }
    $('comment-input').value = ''; $('comment-send').disabled = true;
    paintComments(); paintBubbles(); show($('memory-sheet'), opener);
    $('memory-scroll').scrollTop = 0;
    announce(`已打开「${item.title}」。`);
  }
  function mountBubbles() {
    $('bubbles').replaceChildren(); slots.clear();
    for (const item of floating) {
      const slot = el('div', 'bubble-slot'), button = el('button', 'bubble'); button.type = 'button';
      slot.dataset.id = item.id;
      slot.style.setProperty('--tint', MOODS[item.mood].tint);
      slot.style.setProperty('--duration', `${6 + variation(item.id, 4) * 4}s`);
      slot.style.setProperty('--delay', `${-variation(item.id, 5) * 7}s`);
      button.append(el('span', 'bubble-label', item.title));
      button.addEventListener('click', () => openMemory(item, button));
      slot.append(button); slots.set(item.id, slot); $('bubbles').append(slot);
    }
    $('show-list').textContent = `找一找 · ${items.length}`;
    $('bubbles').setAttribute('aria-label', `浮起的 ${floating.length} 颗泡泡，共 ${items.length} 颗；其余可从找一找打开`);
    $('hint').textContent = items.length ? `${items.length} 段珍藏 · ${floating.length} 颗浮起 · ${items.length-floating.length} 颗细沙` : '罐子还空着：在聊天里长按一条消息，选「放进罐子」';
    paintBubbles();
  }
  $('shuffle').addEventListener('click', () => {
    floating = pickFloating(items,++batch,floating.map(item=>item.id));
    mountBubbles();
    const contents = $('jar-contents');
    contents.classList.remove('stirring'); clearTimeout(stirTimer);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void contents.offsetWidth;
      contents.classList.add('stirring');
      stirTimer = setTimeout(() => contents.classList.remove('stirring'),600);
    }
    announce(items.length > MAX_FLOATING ? '轻轻翻了一次，又一批回忆浮上来了。所有回忆仍能在找一找里打开。' : '这些回忆都已浮起，没有藏在罐底的了。');
  });
  for (const dialog of dialogs) {
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      pause();
      if (!dialogs.some(d => d.open)) {
        const focus = returnFocus?.isConnected && !returnFocus.closest('dialog') ? returnFocus : $('show-list');
        focus.focus({ preventScroll: true });
      }
    });
  }
  function paintList() {
    $('memory-list').replaceChildren();
    const mood = $('filter-mood').value, ascending = $('sort-date').value === 'oldest';
    const shown = items.filter(item => !mood || item.mood === mood).sort((a,b) =>
      (Date.parse(a.createdAt)-Date.parse(b.createdAt))*(ascending ? 1 : -1));
    const dateFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
    $('list-count').textContent = `共 ${items.length} 段，当前显示 ${shown.length} 段。细沙里的也在这里。`;
    for (const item of shown) {
      const row = el('li'), button = el('button', 'memory-option'); button.type = 'button';
      button.dataset.id = item.id;
      const title = el('span', '', item.title), old = fogFor(item.lastOpenedAt, Date.now()) > .4;
      const date = dateFormat.format(new Date(item.createdAt));
      title.append(el('small', '', `${date} · ${MOODS[item.mood].label} · ${old ? '起了点雾' : '清亮'}`));
      const color = el('span', 'memory-mood'); color.style.backgroundColor = MOODS[item.mood].color; color.setAttribute('aria-hidden', 'true');
      button.append(title, color); button.addEventListener('click', () => openMemory(item, $('show-list')));
      row.append(button); $('memory-list').append(row);
    }
  }
  if (window.parent !== window) {
    const homePill = document.querySelector('.topbar a[href="./home.html"]');
    homePill.addEventListener('click', event => {
      event.preventDefault();
      window.parent.closeFrame();
    });
    homePill.style.visibility = 'hidden';   // 弹层已有返回入口；保留占位，避免演示标记跳到左边
  }
  $('filter-mood').addEventListener('change',paintList);
  $('sort-date').addEventListener('change',paintList);
  $('show-list').addEventListener('click', () => {
    paintList();
    show($('list-sheet'));
  });
  $('show-scenes').addEventListener('click', () => show($('scene-sheet')));
  for (const [season, label] of Object.entries(SEASONS)) for (const period of ['day', 'night']) {
    const button = el('button', 'scene-option', `${label} · ${period === 'day' ? '白天' : '夜晚'}`);
    button.type = 'button'; button.dataset.scene = `${season}-${period}`;
    button.addEventListener('click', () => { overrideScene = button.dataset.scene; updateScene(); $('scene-sheet').close(); announce(`已换成${button.textContent}，刷新后恢复自动。`); });
    $('scene-grid').append(button);
  }
  $('scene-auto').addEventListener('click', () => { overrideScene = null; updateScene(); $('scene-sheet').close(); announce('已恢复按北京时间换景。'); });
  $('comment-input').addEventListener('input', () => { $('comment-send').disabled = !$('comment-input').value.trim(); });
  $('comment-form').addEventListener('submit', async event => {
    event.preventDefault(); const text = $('comment-input').value.trim().slice(0, 200);
    if (!selected || !text || !selected.dbId) return;
    const item = selected; $('comment-send').disabled = true;
    try {
      const r = await api(`/${item.dbId}/comments`, { method: 'POST', body: JSON.stringify({ author: '阿颖', text }) });
      if (!r.ok) throw new Error(r.status);
      const c = await r.json();
      item.comments.push({ id: c.id, author: c.author, text: c.text });
      item.lastOpenedAt = Date.now(); if (selected === item) paintComments(); paintBubbles();
      $('comment-input').value = ''; announce('留言放好了。');
    } catch { $('comment-send').disabled = false; announce('没留上，再点一次试试。'); }
  });
  $('retry-image').addEventListener('click', () => { loadScene(overrideScene || sceneFor()); });
  function fitSheetToViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const style = document.documentElement.style;
    // Android Chrome resizes the visual viewport for the keyboard, not always the layout viewport.
    style.setProperty('--sheet-height', `${Math.round(viewport.height * .9)}px`);
    style.setProperty('--keyboard-inset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
  }
  window.visualViewport?.addEventListener('resize', fitSheetToViewport);
  window.visualViewport?.addEventListener('scroll', fitSheetToViewport);
  window.addEventListener('resize', () => { cancelAnimationFrame(resizeTicket); resizeTicket = requestAnimationFrame(paintBubbles); });
  document.addEventListener('visibilitychange', () => { pause(); if (!document.hidden) { updateScene(); paintBubbles(); } });
  setInterval(() => { if (!document.hidden) { updateScene(); paintBubbles(); } }, 60000);
  mountBubbles(); fitSheetToViewport(); updateScene(); loadItems();
})();
