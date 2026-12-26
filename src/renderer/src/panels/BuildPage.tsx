import { Modal } from '../shell'
import { BuildPanel } from '../components/BuildPanel'

/**
 * The planning column as a page. With autopilot on the Chat page is chat plus one
 * progress line, so the environment, the development prompt and Assign are here.
 */
export function BuildPage({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Build plan" subtitle="Where this session works, the development prompt, and assigning it to the team." onClose={onClose} narrow>
      <div className="build-page">
        <BuildPanel />
      </div>
    </Modal>
  )
}
