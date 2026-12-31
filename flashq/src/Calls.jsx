import { useEffect, useRef, useState } from 'react'
import { supabase, run } from './lib.jsx'

// Free STUN only. Some mobile networks also need a TURN server.
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
export const startCall = (peer, video) => dispatchEvent(new CustomEvent('flashq-call', { detail: { peer, video } }))

const send = (recipient, type, payload) => run(supabase.from('call_signals').insert({ recipient, type, payload }))

// Wait for network addresses so one message carries the whole offer or answer.
const gathered = pc => new Promise(done => {
  if (pc.iceGatheringState === 'complete') return done()
  pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && done())
  setTimeout(done, 3000)
})

export default function Calls({ uid }) {
  const [call, setCall] = useState(null)
  const current = useRef(null)
  const local = useRef(null)
  const remote = useRef(null)

  const update = patch => { Object.assign(current.current, patch); setCall({ ...current.current }) }

  const close = (tell, message) => {
    const c = current.current
    if (!c) return
    current.current = null
    clearTimeout(c.timer)
    c.pc?.close()
    c.stream?.getTracks().forEach(t => t.stop())
    setCall(null)
    if (tell) send(c.peer, 'end', { call: c.id }).catch(() => {})
    if (message) alert(message)
  }

  // Opens the camera or microphone and prepares the connection.
  const connect = async c => {
    if (!navigator.mediaDevices || !window.RTCPeerConnection) throw new Error('This browser does not support calls.')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: c.video })
    if (current.current !== c) { stream.getTracks().forEach(t => t.stop()); return null }
    const pc = new RTCPeerConnection(ICE)
    c.stream = stream; c.pc = pc
    stream.getTracks().forEach(t => pc.addTrack(t, stream))
    pc.ontrack = e => { c.remote = e.streams[0]; if (current.current === c) update({}) }
    pc.onconnectionstatechange = () => {
      if (current.current !== c) return
      if (pc.connectionState === 'connected') { clearTimeout(c.timer); update({ status: 'Connected' }) }
      if (pc.connectionState === 'failed') close(true, "The call couldn't connect. Try Wi-Fi.")
    }
    update({})
    return pc
  }

  const fail = (c, e) => {
    if (current.current !== c) return
    close(!!c.offer, e.name === 'NotAllowedError' ? 'Allow the microphone and camera to make calls.' : e.message)
  }

  const open = data => {
    const c = { ...data }
    current.current = c
    c.timer = setTimeout(() => current.current === c && close(true, 'No answer.'), 45000)
    setCall({ ...c })
    return c
  }

  const dial = async ({ peer, video }) => {
    if (current.current) return
    const c = open({ peer, video, id: crypto.randomUUID(), status: 'Calling…' })
    try {
      await run(supabase.from('call_signals').delete().eq('sender', uid))
      const pc = await connect(c)
      if (!pc) return
      await pc.setLocalDescription(await pc.createOffer())
      await gathered(pc)
      if (current.current !== c) return
      await send(peer, 'offer', { call: c.id, video, sdp: pc.localDescription.sdp })
      c.sent = true
    } catch (e) { fail(c, e) }
  }

  const accept = async () => {
    const c = current.current
    update({ accepting: true, status: 'Connecting…' })
    try {
      const pc = await connect(c)
      if (!pc) return
      await pc.setRemoteDescription({ type: 'offer', sdp: c.offer })
      await pc.setLocalDescription(await pc.createAnswer())
      await gathered(pc)
      if (current.current !== c) return
      await send(c.peer, 'answer', { call: c.id, sdp: pc.localDescription.sdp })
    } catch (e) { fail(c, e) }
  }

  useEffect(() => {
    const onDial = e => dial(e.detail)
    addEventListener('flashq-call', onDial)
    const channel = supabase.channel('calls-' + uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: 'recipient=eq.' + uid }, ({ new: s }) => {
        const c = current.current
        const p = s.payload
        if (s.type === 'offer') {
          if (c) send(s.sender, 'end', { call: p.call }).catch(() => {})
          else open({ peer: s.sender, video: p.video, id: p.call, offer: p.sdp, status: 'Incoming call' })
        } else if (c && c.id === p.call && c.peer === s.sender) {
          if (s.type === 'end') close(false, 'Call ended.')
          else c.pc?.setRemoteDescription({ type: 'answer', sdp: p.sdp }).catch(e => fail(c, e))
        }
      })
      .subscribe()
    return () => { removeEventListener('flashq-call', onDial); supabase.removeChannel(channel); close(true) }
  }, [uid])

  useEffect(() => {
    if (!call) return
    supabase.from('profiles').select('name').eq('id', call.peer).single()
      .then(({ data }) => current.current?.id === call.id && update({ name: data?.name }))
  }, [call?.id])

  useEffect(() => {
    if (local.current && local.current.srcObject !== (call?.stream || null)) local.current.srcObject = call?.stream || null
    if (remote.current && remote.current.srcObject !== (call?.remote || null)) remote.current.srcObject = call?.remote || null
  })

  if (!call) return null
  return <div className="call" role="dialog" aria-label="Call">
    <h2>{call.name || 'Friend'}</h2>
    <p>{call.video ? 'Video call' : 'Audio call'} · {call.status}</p>
    <video ref={remote} autoPlay playsInline className={call.video ? 'far' : 'hidden'} />
    {call.video && <video ref={local} autoPlay playsInline muted className="near" />}
    <div className="row center">
      {call.offer && !call.accepting && <button className="answer" onClick={accept}>Answer</button>}
      <button className="hangup" onClick={() => close(true)}>{call.offer && !call.accepting ? 'Decline' : 'End call'}</button>
    </div>
  </div>
}
