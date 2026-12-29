import { useState } from 'react'
import { Settings, Trash2, BookOpen, ChevronRight, PenTool } from 'lucide-react'
import PlumePage, { PlumeArt } from './PlumePage'

export default function PlumeMine({ onNavigate }) {
  const [revision, setRevision] = useState(0)
  return <PlumePage title="我的" onRefresh={() => setRevision(n => n + 1)} className="plume-personal">
    <div className="plume-bookplate" key={revision} role="img" aria-label="Serena 与 Ripple 的藏书票，乌鸦栖在书上，月亮与枝叶相伴">
      {[0, 1, 2, 3].map(i => <PlumeArt key={i} name="corner" className={`bookplate-corner corner-${i}`} />)}
      <div className="bookplate-ex"><span aria-hidden="true">◇</span>EX LIBRIS<span aria-hidden="true">◇</span></div>
      <div className="bookplate-picture"><PlumeArt name="bookplate-raven" /><svg className="bookplate-moon" viewBox="0 0 64 64" aria-hidden="true"><path d="M34 3C47 9 52 24 47 37C42 53 23 61 8 51C24 54 39 42 41 27C43 17 40 9 34 3Z" fill="#D9A94E" /></svg></div>
      <p className="bookplate-name"><span>Serena &amp; Ripple</span></p><PlumeArt name="sprig" className="bookplate-sprig" />
    </div>
    <div className="plume-personal-links">{[
      ['settings', '设置', '主题、连接与访问密码', Settings], ['events', '事件卷', '查看与整理事件', BookOpen], ['trash', '回收站', '找回暂时收起的记忆', Trash2],
    ].map(([id, label, detail, Icon]) => <button className="plume-personal-row" key={id} onClick={() => onNavigate(id)}><Icon size={27} strokeWidth={1.5} /><span>{label}<small>{detail}</small></span><ChevronRight size={18} strokeWidth={1.5} /></button>)}</div>
    <div className="plume-colophon" aria-hidden="true"><span /><PenTool size={22} strokeWidth={1} /><span /></div>
  </PlumePage>
}
