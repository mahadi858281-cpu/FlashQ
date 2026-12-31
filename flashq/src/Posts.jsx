import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, run, upload, publicUrl, act, ago, Avatar, Status } from './lib.jsx'

const EMOJI = { like: '👍', love: '❤️', haha: '😂', wow: '😮', sad: '😢', angry: '😠' }
const AUTHOR = 'author:profiles!posts_author_fkey(id,name,avatar_url)'
const FIELDS = `id,body,media_url,media_type,visibility,created_at,shared_from,${AUTHOR},
  shared:shared_from(id,body,media_url,media_type,${AUTHOR}),
  reactions(user_id,type),
  comments(id,parent_id,body,created_at,author:profiles!comments_author_fkey(id,name,avatar_url))`
const PAGE = 10

const Media = ({ post }) => !post.media_url ? null : post.media_type === 'video'
  ? <video className="media" src={post.media_url} controls />
  : <img className="media" src={post.media_url} alt="" loading="lazy" />

function Composer({ me, onDone }) {
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    const form = e.target
    const body = form.body.value.trim()
    const file = form.file.files[0]
    if (!body && !file) return
    setBusy(true)
    await act(async () => {
      const post = { body, visibility: form.visibility.value }
      if (file) {
        post.media_type = file.type.startsWith('video/') ? 'video' : 'image'
        post.media_url = publicUrl(await upload('media', me.id, file))
      }
      await run(supabase.from('posts').insert(post))
      form.reset(); onDone()
    })
    setBusy(false)
  }
  return (
    <form id="composer" className="card stack" onSubmit={submit}>
      <div className="row"><Avatar user={me} />
        <textarea name="body" placeholder={`What's on your mind, ${me.name.split(' ')[0]}?`} maxLength={5000} /></div>
      <div className="row wrap">
        <input name="file" type="file" accept="image/*,video/*" aria-label="Add photo or video" />
        <select name="visibility" aria-label="Who can see this">
          <option value="public">Everyone</option><option value="friends">Friends</option>
        </select>
        <button className="primary end" disabled={busy}>{busy ? 'Posting…' : 'Post'}</button>
      </div>
    </form>
  )
}

function Comments({ post, me, reload }) {
  const [replyTo, setReplyTo] = useState(null)
  const send = e => {
    e.preventDefault()
    const input = e.target.body
    const body = input.value.trim()
    if (body) act(async () => {
      await run(supabase.from('comments').insert({ post_id: post.id, parent_id: replyTo, body }))
      input.value = ''; setReplyTo(null); reload()
    })
  }
  const list = [...post.comments].sort((a, b) => a.id - b.id)
  const thread = parent => list.filter(c => c.parent_id === parent).map(c => (
    <div key={c.id} className="comment">
      <div className="row"><Avatar user={c.author} />
        <div className="bubble"><a href={'#/u/' + c.author.id}><b>{c.author.name}</b></a><div>{c.body}</div></div></div>
      <div className="row small">
        <span className="muted">{ago(c.created_at)}</span>
        <button className="link" onClick={() => setReplyTo(c.id)}>Reply</button>
        {(c.author.id === me.id || post.author.id === me.id) &&
          <button className="link" onClick={() => confirm('Delete this comment?') && act(async () => {
            await run(supabase.from('comments').delete().eq('id', c.id)); reload()
          })}>Delete</button>}
      </div>
      {thread(c.id)}
    </div>
  ))
  return (
    <div className="stack">
      {thread(null)}
      <form className="row" onSubmit={send}>
        <input name="body" maxLength={2000} placeholder={replyTo ? 'Write a reply…' : 'Write a comment…'} />
        {replyTo && <button type="button" onClick={() => setReplyTo(null)}>Cancel</button>}
        <button>Send</button>
      </form>
    </div>
  )
}

function Post({ post, me, reload, onDeleted, onShared }) {
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const mine = post.reactions.find(r => r.user_id === me.id)?.type
  const own = post.author.id === me.id
  const original = post.shared || post

  const react = type => act(async () => {
    setPicking(false)
    await run(mine === type
      ? supabase.from('reactions').delete().match({ post_id: post.id, user_id: me.id })
      : supabase.from('reactions').upsert({ post_id: post.id, user_id: me.id, type }))
    reload()
  })
  const report = () => {
    const reason = prompt('Why are you reporting this post?')?.trim()
    if (reason) act(async () => {
      const { error } = await supabase.from('reports').insert({ post_id: post.id, reason: reason.slice(0, 500) })
      if (error && error.code !== '23505') throw error
      alert(error ? 'You already reported this post.' : 'Thanks. An admin will review it.')
    })
  }
  const share = () => confirm('Share this post to your profile?') && act(async () => {
    await run(supabase.from('posts').insert({ shared_from: original.id }))
    onShared()
  })
  const save = e => {
    e.preventDefault()
    act(async () => {
      await run(supabase.from('posts').update({ body: e.target.body.value.trim() }).eq('id', post.id))
      setEditing(false); reload()
    })
  }
  const remove = () => confirm('Delete this post?') && act(async () => {
    await run(supabase.from('posts').delete().eq('id', post.id))
    onDeleted(post.id)
  })

  return (
    <article className="card stack">
      <div className="row">
        <Avatar user={post.author} />
        <div><a href={'#/u/' + post.author.id}><b>{post.author.name}</b></a>
          <div className="muted small">{ago(post.created_at)} · {post.visibility === 'public' ? 'Everyone' : 'Friends'}</div></div>
        {!own && <button className="link end" onClick={report}>Report</button>}
        {own && <span className="row end">
          <button className="link" onClick={() => setEditing(!editing)}>{editing ? 'Cancel' : 'Edit'}</button>
          <button className="link" onClick={remove}>Delete</button>
        </span>}
      </div>
      {editing
        ? <form className="stack" onSubmit={save}><textarea name="body" defaultValue={post.body} maxLength={5000} /><button className="primary">Save</button></form>
        : post.body && <div className="body">{post.body}</div>}
      <Media post={post} />
      {post.shared && <div className="shared stack">
        <a href={'#/u/' + post.shared.author.id}><b>{post.shared.author.name}</b></a>
        <div className="body">{post.shared.body}</div><Media post={post.shared} />
      </div>}
      {post.shared_from && !post.shared && <p className="shared muted">The shared post isn't available.</p>}
      <div className="row muted small">
        <span>{post.reactions.length > 0 && `${[...new Set(post.reactions.map(r => EMOJI[r.type]))].join('')} ${post.reactions.length}`}</span>
        <span className="end">{post.comments.length} {post.comments.length === 1 ? 'comment' : 'comments'}</span>
      </div>
      {picking && <div className="row wrap">{Object.entries(EMOJI).map(([type, icon]) =>
        <button key={type} aria-label={type} title={type} onClick={() => react(type)}>{icon}</button>)}</div>}
      <div className="actions">
        <button className={mine ? 'on' : ''} onClick={() => setPicking(!picking)}>{mine ? `${EMOJI[mine]} ${mine}` : '👍 React'}</button>
        <button onClick={() => setOpen(!open)}>💬 Comment</button>
        {original.id && (post.shared || post.visibility === 'public') && !(post.shared_from && !post.shared) &&
          <button onClick={share}>↗ Share</button>}
      </div>
      {open && <Comments post={post} me={me} reload={reload} />}
    </article>
  )
}

// The home feed, or one person's posts when userId is given.
export default function Feed({ me, userId, postId }) {
  const [posts, setPosts] = useState([])
  const [state, setState] = useState({ loading: true, more: true })
  const busy = useRef(false)
  const last = useRef(null)
  const sentinel = useRef(null)

  const query = () => {
    let q = supabase.from('posts').select(FIELDS).order('id', { ascending: false })
    if (userId) q = q.eq('author', userId)
    if (postId) q = q.eq('id', postId)
    return q
  }
  const loadMore = useCallback(async (reset) => {
    if (busy.current) return
    busy.current = true
    if (reset) last.current = null
    try {
      let q = query().limit(PAGE)
      if (last.current) q = q.lt('id', last.current)
      const rows = await run(q)
      if (rows.length) last.current = rows.at(-1).id
      setPosts(old => reset ? rows : [...old, ...rows])
      setState({ more: rows.length === PAGE })
    } catch (e) { setState({ error: e.message }) }
    busy.current = false
  }, [userId, postId])

  useEffect(() => { loadMore(true) }, [loadMore])
  useEffect(() => {
    if (state.loading || !state.more) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && loadMore())
    io.observe(sentinel.current)
    return () => io.disconnect()
  }, [state, loadMore])

  const reloadOne = async id => {
    const row = await run(supabase.from('posts').select(FIELDS).eq('id', id).maybeSingle())
    setPosts(old => old.flatMap(p => p.id !== id ? [p] : row ? [row] : []))
  }

  return (
    <div className="stack">
      {!postId && (!userId || userId === me.id) && <Composer me={me} onDone={() => loadMore(true)} />}
      {posts.map(p => <Post key={p.id} post={p} me={me} reload={() => act(() => reloadOne(p.id))}
        onDeleted={id => setPosts(old => old.filter(x => x.id !== id && x.shared_from !== id))}
        onShared={() => loadMore(true)} />)}
      {(state.loading || state.error || !posts.length) &&
        <Status {...state} empty="No posts yet." />}
      {state.error && <button onClick={() => loadMore(true)}>Try again</button>}
      <div ref={sentinel} />
    </div>
  )
}
