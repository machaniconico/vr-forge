import { errorMessage } from '@/core/display'
import { LISTEN_PORT_ERROR, parseListenPort } from '@/core/oscPort'
import { oscStartListener, oscStopListener, type OscMessage } from '@/lib/tauriBridge'
import { app, toast } from './common'

export function receiveOscMessages(messages: OscMessage[]) {
  app().addOscLogs(messages.map((message) => ({ ...message, direction: 'receive' })))
}

/** コマンドパレットからの OSC 待受の開始と停止 */
export async function toggleOsc() {
  const { oscListening, studio, setOscListening } = app()
  try {
    if (oscListening) {
      await oscStopListener()
      setOscListening(false)
      toast('OSC の待受を停止しました')
    } else {
      const port = parseListenPort(studio.listenPort)
      if (port === null) throw Error(LISTEN_PORT_ERROR)
      await oscStartListener(port, false, receiveOscMessages)
      setOscListening(true)
      toast('OSC の待受を開始しました :' + port)
    }
  } catch (error) {
    app().pushToast({ level: 'error', message: errorMessage(error, 'OSC の待受を変更できませんでした') })
  }
}
