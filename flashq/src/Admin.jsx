import { supabase, run, useLoad, act, Status } from './lib.jsx'

export default function Admin() {
  const { data, loading, error, reload } = useLoad(() => run(supabase.rpc('admin_overview')), [])
  if (!data) return <Status loading={loading} error={error} />
  const call = (question, name, args) => confirm(question) && act(async () => { await run(supabase.rpc(name, args)); reload() })
  return <div className="stack">
    <section className="card"><h3>Admin</h3>
      <p>{data.users} users · {data.posts} posts · {data.reports.length} open reports · {data.banned.length} banned</p></section>
    {data.reports.map(r => <section key={r.id} className="card stack">
      <p><b>{r.reporter_name}</b> reported a post by <a href={'#/u/' + r.author}><b>{r.author_name}</b></a></p>
      <p className="error body">Reason: {r.reason}</p>
      {r.body && <p className="body">{r.body}</p>}
      {r.media_url && (r.media_type === 'video' ? <video className="media" src={r.media_url} controls /> : <img className="media" src={r.media_url} alt="" />)}
      <div className="row wrap">
        <button className="primary" onClick={() => call('Remove this post?', 'admin_remove_post', { p: r.post_id })}>Remove post</button>
        <button onClick={() => call(`Ban ${r.author_name}?`, 'admin_set_ban', { u: r.author, banned: true })}>Ban user</button>
        <button onClick={() => call('Dismiss this report?', 'admin_dismiss', { r: r.id })}>Dismiss</button>
      </div>
    </section>)}
    {!data.reports.length && <p className="card muted">No open reports.</p>}
    <section className="card stack"><h3>Banned users</h3>
      {data.banned.map(u => <div key={u.id} className="row"><a href={'#/u/' + u.id}>{u.name}</a>
        <button className="end" onClick={() => call(`Unban ${u.name}?`, 'admin_set_ban', { u: u.id, banned: false })}>Unban</button></div>)}
      {!data.banned.length && <p className="muted">Nobody is banned.</p>}</section>
  </div>
}
