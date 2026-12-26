import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { ImageIcon, Paperclip } from 'lucide-react'
import { guard } from '../store'

const isDocument = (name: string) => /\.(pdf|txt|md)$/i.test(name)

type Item = { path: string; url: string; name: string }

/**
 * Images pasted, dropped or picked into a composer. They are saved in the project so agents can open them.
 * With `onText`, documents work too: their text goes to the message box.
 */
export function useAttachments(projectId: string | undefined, onText?: (text: string) => void) {
  const [items, setItems] = useState<Item[]>([])
  const picker = useRef<HTMLInputElement>(null)
  // Reading a file takes a moment; the latest callback sees what was typed meanwhile.
  const latest = useRef(onText)
  latest.current = onText
  const add = async (files: File[]) => {
    for (const file of onText ? files.filter((f) => isDocument(f.name)) : []) {
      const text = await guard(async () => window.ventriee.documentText(file.name, new Uint8Array(await file.arrayBuffer())))
      if (text) latest.current?.(text)
    }
    for (const file of files.filter((f) => f.type.startsWith('image/')).slice(0, 4 - items.length)) {
      if (!projectId) return
      const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
      const path = await guard(async () => window.ventriee.attachmentSave(projectId, file.name.includes('.') ? file.name : `image.${ext}`, new Uint8Array(await file.arrayBuffer())))
      if (path) setItems((list) => [...list, { path, url: URL.createObjectURL(file), name: file.name || 'image' }].slice(0, 4))
    }
  }
  const remove = (path: string) => setItems((list) => { list.filter((i) => i.path === path).forEach((i) => URL.revokeObjectURL(i.url)); return list.filter((i) => i.path !== path) })
  const images = (e: { files: FileList }) => [...e.files].filter((f) => f.type.startsWith('image/') || (onText && isDocument(f.name)))
  return {
    paths: items.map((i) => i.path),
    clear: () => { items.forEach((i) => URL.revokeObjectURL(i.url)); setItems([]) },
    /** Spread onto the textarea. */
    handlers: {
      onPaste: (e: ClipboardEvent) => { const files = images(e.clipboardData); if (files.length) { e.preventDefault(); void add(files) } },
      onDrop: (e: DragEvent) => { const files = images(e.dataTransfer); if (files.length) { e.preventDefault(); void add(files) } },
      onDragOver: (e: DragEvent) => { if ([...e.dataTransfer.items].some((i) => i.type.startsWith('image/') || (onText && i.kind === 'file'))) e.preventDefault() }
    },
    button: <>
      <input ref={picker} type="file" accept={`image/png,image/jpeg,image/webp,image/gif${onText ? ',.pdf,.txt,.md' : ''}`} multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
      <button type="button" className="icon-btn" disabled={!projectId || (!onText && items.length >= 4)} onClick={() => picker.current?.click()} aria-label={onText ? 'Attach an image or document' : 'Attach an image'} title={onText ? 'Attach an image, PDF or text file (or paste / drop one)' : 'Attach an image (or paste / drop one)'}>{onText ? <Paperclip /> : <ImageIcon />}</button>
    </>,
    strip: items.length ? <div className="attach-strip" aria-label="Attached images">{items.map((i) => <figure key={i.path}>
      <img src={i.url} alt={i.name} />
      <button type="button" className="attach-remove" aria-label={`Remove ${i.name}`} onClick={() => remove(i.path)}>×</button>
    </figure>)}</div> : null
  }
}
