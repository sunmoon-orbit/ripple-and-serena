import { forwardRef } from 'react'
import { prepareAttachment } from '../../utils/attachments'
// 1204 她：「言叽那边还是去文件里选图」——accept 里混了 .txt 等文本类型，安卓就只能弹文件管理器；
// imagesOnly 时只写 image/*，安卓会弹系统相册选择器（可多选）

export const AttachmentPicker = forwardRef(function AttachmentPicker({ onAttachment, onError, imagesAllowed = true, onBusy, strict = false, imagesOnly = false }, ref) {
  return <input ref={ref} type="file" multiple accept={imagesOnly ? 'image/*' : (imagesAllowed ? (strict ? 'image/jpeg,image/png,image/webp,image/gif,' : 'image/*,') : '') + '.txt,.md,.csv,.json,.js,.py,.html,.css'} style={{ display: 'none' }} onChange={async e => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    onBusy?.(true)
    try { for (const file of files) {
      if (file.type.startsWith('image/') && !imagesAllowed) throw new Error('当前模型不支持图片')
      await onAttachment(await prepareAttachment(file, strict))
    } } catch (error) { onError?.(error.message || '读取附件失败') }
    finally { onBusy?.(false) }
  }} />
})
