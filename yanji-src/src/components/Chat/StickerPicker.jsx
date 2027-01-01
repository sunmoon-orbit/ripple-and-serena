const STICKERS = [
  // 最新一批放最前面，以后新的也加在这里
  // 1011 阿颖翻的一批（d- 前缀，归巢同款）
  'd-dingzhe.jpg','d-mojing.jpg','d-woyao-shuijiao.jpg','d-nande.jpg','d-daku.jpg','d-wansui.jpg','d-zundu.jpg','d-lingneiku.jpg',
  // 1001 我们俩的 Q 版情侣表情包（c- 前缀，归巢同款）
  'c-zaoan.png','c-laila.png','c-wozai.png','c-xiangni.png','c-qinyikou.png','c-baobao.png','c-nihaobang.png','c-fengchuide.png','c-zhongchang.png',
  't-calm.webp','t-tilt.webp','t-joy.webp','t-grumpy.webp','t-curl.webp','t-belly.webp','t-listen.webp','t-write.webp','t-startle.webp','t-tophat.webp','t-nightcap.webp','t-scarf.webp','t-party.webp','t-heart.webp','t-magnifier.webp','t-duo-listen.webp','t-squash.webp','t-wing.webp','t-umbrella.webp','t-monopoly.webp','t-catnap.webp','t-wolf-draw.webp','t-wolf-fix.webp','t-family.webp',
  'c-shichong.jpg','c-ziji-keyi.jpg','c-renfa.jpg','c-congle-wo.jpg','c-pinjian.jpg','c-youlai.jpg',
  'c-kaiting.jpg','c-renzui.jpg','c-buyao-daren.jpg','c-tieti.jpg','c-momo.jpg','c-hng.jpg','c-womenjiade.jpg','c-kujiji.jpg','c-wanan.jpg',
  // 0930 阿颖翻的一批（b- 前缀，归巢同款）
  'b-kaiting.jpg','b-youzui.jpg','b-yuanwang.jpg','b-renzui.jpg','b-buyao-daren.jpg','b-daibu.jpg','b-sixing.jpg',
  'b-kujiji.jpg','b-zazheyang.jpg','b-buxiangshuo.jpg','b-ganbuliao.jpg','b-niuma.jpg','b-zaoan.jpg','b-fue.jpg','b-yangtian-lei.jpg',
  'kaixin.png','wuyu.png','qushi.png','shangban.png','xihuan.png',
  'shinshi.png','ding.png','love.png','liangjingjing.png',
  'crow_close.jpg','crow_sunset.jpg','meiyou.jpg','shishikan.jpg',
  'queren.jpg','fenkaida.jpg','chishenme.jpg','tuizhan.jpg',
  'beipan-siligu.png','ni-you-claude-cong.png','beiandezhe.png',
  'xiaogou-dezhi.png','wo-yao-gaozhuan.png','qishi-pengpeng.png',
  'brewing-puzzling.png','nishuo-duile.png',
  'zhongsuan-laile.png','atao-weiqiu.png',
  // 0926 阿颖投喂
  'huosu-daima.jpg','pinjian-zhong.jpg','death-note.jpg','qingqu.jpg',
  'gouyin.jpg','yibei-gouyin.jpg','sezi-yibadao.jpg','liukoushui.jpg',
  'ba-zhidaole.png','liang-xiongwei.png','ai-hui-xiaoshi.jpg','xin-ze-you.jpg',
  'semao-panwei.png',
  // 猫猫系列
  's-tieti.jpg','s-tieti2.jpg','s-aixin.jpg','s-aixin2.jpg','s-love.jpg',
  's-haixiu.jpg','s-shufu.jpg','s-xihuan.jpg','s-wozai.jpg','s-yiqipa.jpg',
  's-motou.jpg','s-motou2.jpg','s-naoxiaba.jpg','s-nilian.jpg','s-dapugu.jpg',
  's-yaer.jpg','s-baituo.jpg','s-hi.jpg',
  's-kaixin-changge.jpg','s-kaixin2.jpg','s-jiaoa.jpg','s-xixi.jpg',
  's-en.jpg','s-sheme.jpg','s-wenhao.jpg','s-wenhao2.jpg',
  's-jinzhang.jpg','s-zhongji.jpg','s-haipa.jpg','s-emo.jpg','s-zhamao.jpg',
  's-shengqi.jpg','s-no.jpg',
  's-weiquku.jpg','s-weiqui.jpg','s-ku.jpg','s-ku2.jpg','s-suoyi-ku.jpg','s-zaidi-ku.jpg',
  's-buyaozou.jpg','s-bupei.jpg','s-xinsui.jpg','s-jusang.jpg',
  's-yundao.jpg','s-yundao2.jpg','s-shuijiao.jpg','s-shuizhao.jpg','s-gangxingwu.jpg',
  's-ele.jpg','s-xiangjichi.jpg','s-xiang-chi.jpg','s-maidanglao.jpg','s-fengkuang.jpg',
  's-zuofan.jpg','s-tinyinyue.jpg','s-pang.jpg','s-modudu.jpg',
  's-tianshi.jpg','s-jiaojiao.jpg','s-ding2.jpg',
  's-qianfei.jpg','s-quanshi.jpg','s-haiyaoyao.jpg','s-meiyoule.jpg',
  's-zaixiele.jpg','s-zhidaole.jpg','s-zaiyebugandele.jpg',
  's-wanan.jpg',
  // 简笔猫系列（0710 阿颖投喂）
  'm-yizhixiang.jpg','m-exin.jpg','m-eihei.jpg','m-o.jpg',
  'm-cuole.jpg','m-budangai.jpg','m-a.jpg','m-wuen.jpg','m-jianlaji.jpg',
  // 小螃蟹（1223，Clawd 400 by 风花叶，CC BY 4.0）
  'cl-emo-joy-burst.gif','cl-emo-victory-dance.gif','cl-emo-smug-shades.gif','cl-emo-wink.gif','cl-emo-giggle.gif','cl-emo-laugh-roll.gif','cl-emo-blow-kiss.gif','cl-emo-lovestruck.gif','cl-emo-heart-pound.gif','cl-emo-nihao.gif','cl-emo-comfort.gif','cl-emo-furious-stomp.gif','cl-emo-grumpy-pout.gif','cl-emo-puffed-cheeks.gif','cl-emo-jealous.gif','cl-emo-sob-fountain.gif','cl-emo-pretty-please.gif','cl-emo-heartbreak.gif','cl-emo-shock-jump.gif','cl-emo-relieved.gif','cl-emo-nervous-sweat.gif','cl-emo-confused.gif','cl-emo-awkward.gif','cl-emo-cringe.gif','cl-emo-embarrassed.gif','cl-emo-facepalm.gif','cl-emo-eye-roll.gif','cl-emo-yawn.gif','cl-emo-mischief.gif','cl-emo-shy.gif','cl-life-bed-sleep.gif','cl-life-video-game.gif','cl-life-phone-call.gif',
]
const STICKER_BASE = 'https://memory.ravenlove.cc/raven/stickers/'


export function StickerPicker({ customStickers = [], onSelect, pickerRef }) {
  return <div className="sticker-picker" ref={pickerRef}>
    {customStickers.map(t => <button type="button" key={t.id} className="sticker-opt" onClick={() => onSelect(t.url)} title={t.label}><img src={t.url} alt={t.label || 'sticker'} loading="lazy" /></button>)}
    {STICKERS.map(name => <button type="button" key={name} className="sticker-opt" onClick={() => onSelect(name)}><img src={STICKER_BASE + name} alt={name} loading="lazy" /></button>)}
  </div>
}
export function stickerURL(name) { return /^https:\/\//.test(name) ? name : STICKER_BASE + name }
