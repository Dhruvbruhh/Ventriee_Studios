import { PanelEdge } from './Resize'
import './rail.css'
import { useEffect, useRef, useState } from 'react'
import { RichText } from './RichText'
import { guard, useStore } from '../store'
import AI_Prompt, { type PromptModel } from './kokonutui/ai-prompt'

interface AdvisorMsg {
  role: 'user' | 'assistant'
  text: string
  model?: string
  time: number
}

/**
 * Side-chat advisor: talk with a model that sees the current project state.
 * Use it to improve the prompt, interpret a failure, or plan the next step.
 */
export function SideChat({ onClose }: { onClose: () => void }) {
  const snapshot = useStore((s) => s.snapshot)!
  const project = snapshot.projects.find((p) => p.id === snapshot.activeProjectId) ?? null
  const [msgs, setMsgs] = useState<AdvisorMsg[]>([])
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [msgs.length, busy])

  const send = async (text: string, images: string[] = []) => {
    const t = text.trim()
    if (!t || busy || !project) return
    const userMsg: AdvisorMsg = { role: 'user', text: t, time: Date.now() }
    setMsgs((m) => [...m, userMsg])
    setBusy(true)
    const history = msgs.slice(-12).map((m) => ({ role: m.role, text: m.text }))
    const res = await guard(() => window.ventriee.chatAdvisor({ projectId: project.id, text: t, history, images }))
    setBusy(false)
    if (res) {
      setMsgs((m) => [...m, { role: 'assistant', text: res.reply, model: res.model, time: Date.now() }])
    }
  }

  const models: PromptModel[] = snapshot.models
    .filter((m) => m.configured || m.note)
    .map((m) => ({ name: m.model.split('/').pop() ?? m.model, description: m.providerLabel }))
  const defaultModel = models.find((m) => m.name === snapshot.settings.plannerModel.split('/').pop())?.name ?? models[0]?.name

  const handleSubmit = async (value: string, _model: string, opts: { files: File[] }) => {
    if (!project) return
    const images: string[] = []
    for (const f of opts.files) {
      const ext = f.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
      const buf = await f.arrayBuffer()
      const p = await guard(() => window.ventriee.attachmentSave(project.id, f.name.includes('.') ? f.name : `image.${ext}`, new Uint8Array(buf)))
      if (p) images.push(p)
    }
    void send(value, images)
  }

  const copyLast = () => {
    const last = msgs.filter((m) => m.role === 'assistant').at(-1)
    if (last) void navigator.clipboard.writeText(last.text)
  }

  return (
    <aside className="sidechat" data-glass aria-label="Advisor chat">
      <PanelEdge id="side-chat" panel=".sidechat" cssVar="--side-chat-w" label="Resize the side chat" min={300} max={900} edge="left" />
      <div className="sidechat-head">
        <div>
          <div className="sidechat-title">Side chat</div>
          <div className="sidechat-sub">Talk about anything · knows {project?.name ?? 'no project'}'s state · nothing here starts work</div>
        </div>
        <button className="icon-btn drawer-close" onClick={onClose} aria-label="Close advisor chat">
          ✕
        </button>
      </div>

      <div className="sidechat-body">
        {!project ? (
          <p className="faint text-sm">Open a project to talk with the advisor.</p>
        ) : !msgs.length ? (
          <p className="faint text-sm lh-relaxed">
            Ask things like:
            <br />• "Is my prompt specific enough?"
            <br />• "The architect keeps failing, what should it deliver?"
            <br />• "How should I split this into smaller tasks?"
          </p>
        ) : (
          msgs.map((m, i) => (
            <div key={i} className={`sidechat-msg ${m.role}`}>
              <div className="sidechat-msg-head">
                <span>{m.role === 'user' ? 'You' : 'Advisor'}</span>
                {m.model ? <span className="faint mono text-xs">{m.model}</span> : null}
                <span className="faint text-xs">{new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div className="sidechat-msg-body">{m.role === 'assistant' ? <RichText text={m.text} /> : m.text}</div>
            </div>
          ))
        )}
        {busy ? <div className="sidechat-typing">thinking…</div> : null}
        <div ref={end} />
      </div>

      <div className="sidechat-foot">
        {msgs.some((m) => m.role === 'assistant') ? (
          <button className="ghost-link sidechat-copy" onClick={copyLast}>
            Copy last reply
          </button>
        ) : null}
        <AI_Prompt
          models={models}
          defaultModel={defaultModel}
          headerText=""
          placeholder="Ask anything: what next, ideas, how something works…"
          onSubmit={handleSubmit}
        />
      </div>
    </aside>
  )
}
