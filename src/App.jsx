import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { supabase, configured } from './supabase'
import { buildXlsx } from './exportXlsx'

const ISSUE = { MISSING_NOTA: 'Nota', MISSING_PO: 'PO', MISSING_TRANSFER_PROOF: 'Bukti transfer' }
const ACCENTS = ['#0fa3a3', '#6d5bd0', '#2f6fed', '#b04fb8', '#1f8a70']
const LIMIT = 10
const kg = n => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(n)
const tgl = d => new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const age = d => (d > 14 ? ['late', 'Terlambat'] : d > 7 ? ['warn', 'Perlu perhatian'] : ['ok', 'Baru'])
const lbl = t => ISSUE[t] || t
const today = () => new Date().toISOString().slice(0, 10)
const parseKg = v => Number(String(v).replace(/\./g, '').replace(',', '.'))

function group(rows, sort) {
  const m = new Map()
  rows.forEach(r => {
    const g = m.get(r.supplier) || { name: r.supplier, docs: [] }
    g.docs.push(r)
    m.set(r.supplier, g)
  })
  const by = {
    az: (a, b) => a.name.localeCompare(b.name),
    count: (a, b) => b.docs.length - a.docs.length || a.name.localeCompare(b.name),
    old: (a, b) => b.oldest - a.oldest || a.name.localeCompare(b.name),
  }[sort]
  return [...m.values()]
    .map(g => ({ ...g, docs: g.docs.sort((a, b) => b.aging_days - a.aging_days), oldest: Math.max(...g.docs.map(d => d.aging_days)) }))
    .sort(by)
}

const summary = g =>
  `Follow-up ${g.name}\n` +
  g.docs.map(d => `- ${d.doc_type} No. ${d.doc_number} (${tgl(d.arrival_date)}): belum ada ${d.issues.filter(i => !i.done).map(i => lbl(i.type)).join(', ') || '-'}`).join('\n')

function useCount(n) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(n)
    let raf, t0
    const f = t => {
      if (t0 === undefined) t0 = t
      const p = Math.min((t - t0) / 800, 1)
      setV(Math.round(n * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(f)
    }
    raf = requestAnimationFrame(f)
    return () => cancelAnimationFrame(raf)
  }, [n])
  return v
}

function Hero({ rows, at, admin }) {
  const open = rows ? rows.filter(r => r.status === 'OPEN' || r.status === 'PARTIAL') : []
  const n = useCount(open.length), s = new Set(open.map(r => r.supplier)).size
  if (!rows) return <section className="hero sk" aria-busy="true" />
  return (
    <section className="hero">
      <div className="orb o1" /><div className="orb o2" />
      <h1 className="eyebrow">{admin ? 'Dashboard' : 'Menunggu kelengkapan'}</h1>
      <div className="big"><b>{n}</b><span>{open.length ? <>dokumen belum lengkap<br />dari {s} supplier</> : <>semua dokumen<br />sudah lengkap</>}</span></div>
      {at && <p className="live"><i />Diperbarui {at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</p>}
    </section>
  )
}

function Lamp({ on }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`lamp ${on ? 'on' : ''}`} aria-hidden="true">
      <path className="rays" d="M12 1v1.6M3.8 4.4l1.1 1.1M20.2 4.4l-1.1 1.1M1 11.5h1.6M21.4 11.5H23" />
      <path className="bulb" d="M9.5 18.5h5M10.3 21.5h3.4M12 4a5.7 5.7 0 0 0-3.5 10.2c.6.5 1 1.2 1 1.9v.4h5v-.4c0-.7.4-1.4 1-1.9A5.7 5.7 0 0 0 12 4Z" />
    </svg>
  )
}

function Comments({ d, h, ctx }) {
  const [name, setName] = useState(() => { try { return localStorage.getItem('po_name') || '' } catch { return '' } })
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const send = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    const { error } = await supabase.rpc('add_comment', { p_followup: d.id, p_author: name, p_body: msg })
    setBusy(false)
    if (error) return setErr('Komentar belum terkirim. Coba lagi sebentar lagi.')
    try { localStorage.setItem('po_name', name.trim()) } catch { /* abaikan */ }
    setMsg(''); ctx.notify('Komentar terkirim'); ctx.reload()
  }
  return (
    <div className="cm">
      {(d.comments || []).map(c => (
        <div className="cmt" key={c.id}>
          <div><b>{c.author}</b><span className="mut"> · {new Date(c.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            {h.onDelComment && <button className="ghost mini" onClick={() => h.onDelComment(c)}>Hapus</button>}</div>
          <p>{c.body}</p>
        </div>))}
      <form className="cmf" onSubmit={send}>
        <input required maxLength={60} placeholder="Nama Anda" value={name} onChange={e => setName(e.target.value)} />
        <textarea required rows="2" maxLength={500} placeholder="Tulis pesan untuk dokumen ini…" value={msg} onChange={e => setMsg(e.target.value)} />
        <button className="primary" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim'}</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  )
}

const ago = n => (n <= 0 ? 'hari ini' : n === 1 ? 'kemarin' : `${n} hari lalu`)
function Doc({ d, h, ctx }) {
  const [cmOpen, setCmOpen] = useState(false), nCm = (d.comments || []).length
  const cls = d.aging_days > 14 ? 'late' : d.aging_days > 7 ? 'warn' : 'ok'
  return (
    <article className="doc">
      <div>
        <div className="kind">{d.doc_type === 'SJ' ? 'Surat Jalan (SJ)' : 'PO'}</div>
        <b className="num">{d.doc_number}</b>
        <div className="mut meta">Datang {tgl(d.arrival_date)}{d.status !== 'COMPLETE' && <span className={`badge ${cls}`}>{ago(d.aging_days)}</span>}</div>
      </div>
      <div className="chips">{d.items.map((i, k) => <span className="chip" key={k}>{i.type} <b>{kg(i.kg)} Kg</b></span>)}</div>
      <div className="chips">
        {d.issues.map((i, k) => {
          const t = i.done ? `✓ ${lbl(i.type)} sudah ada` : `${lbl(i.type)} belum ada`
          return h.onToggle
            ? <button key={k} className={`iss ${i.done ? 'done' : ''}`} onClick={() => h.onToggle(i)} title="Klik untuk ubah status">{t}</button>
            : <span key={k} className={`iss ${i.done ? 'done' : ''}`}>{t}</span>
        })}
        <button className={`ghost cmbtn ${nCm ? 'has' : ''}`} onClick={() => setCmOpen(!cmOpen)} aria-expanded={cmOpen}>{nCm ? `Komentar (${nCm})` : 'Tulis komentar'}</button>
        {d.public_note && <span className="mut note">{d.public_note}</span>}
      </div>
      {h.onDelete && (
        <div className="acts">
          {d.status !== 'COMPLETE' && <button className="ghost" onClick={() => h.onComplete(d)}>Tandai lengkap</button>}
          <button className="ghost" onClick={() => h.onEdit(d)}>Edit</button>
          <button className="ghost" onClick={() => h.onDelete(d)}>Hapus</button>
        </div>
      )}
      {cmOpen && <Comments d={d} h={h} ctx={ctx} />}
    </article>
  )
}

function Board({ rows, h, notify, onExport, onReload }) {
  const sp = new URLSearchParams(location.search)
  const [q, setQ] = useState(sp.get('q') || ''), [iss, setIss] = useState(sp.get('k') || ''), [sort, setSort] = useState(sp.get('s') || 'az'), [tab, setTab] = useState('open')
  const [openG, setOpenG] = useState({}), [more, setMore] = useState({})
  useEffect(() => {
    const p = new URLSearchParams()
    if (q) p.set('q', q); if (iss) p.set('k', iss); if (sort !== 'az') p.set('s', sort)
    history.replaceState(null, '', `${location.pathname}${p.toString() ? '?' + p : ''}${location.hash}`)
  }, [q, iss, sort])
  const names = [...new Set(rows.map(r => r.supplier))].sort((a, b) => a.localeCompare(b))
  const accent = n => ACCENTS[names.indexOf(n) % ACCENTS.length]
  const open = rows.filter(r => r.status === 'OPEN' || r.status === 'PARTIAL')
  const done = rows.filter(r => r.status === 'COMPLETE')
  const filtering = !!(q || iss)
  const list = (tab === 'open' ? open : done).filter(r =>
    (!q || `${r.doc_number} ${r.supplier}`.toLowerCase().includes(q.toLowerCase())) &&
    (tab === 'done' || !iss || r.issues.some(i => i.type === iss && !i.done)))
  const groups = group(list, sort)
  const isOpen = g => filtering || !!openG[g.name]
  const allOpen = groups.length > 0 && groups.every(isOpen)
  const miss = g => {
    const c = {}
    g.docs.forEach(d => d.issues.filter(i => !i.done).forEach(i => (c[i.type] = (c[i.type] || 0) + 1)))
    return Object.entries(c)
  }
  return (
    <>
      <div className="bar">
        {h.onToggle && (
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')}>Belum lengkap</button>
            <button role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')}>Selesai ({done.length}) · hapus otomatis 30 hari</button>
          </div>
        )}
        <input type="search" placeholder="Cari SJ/PO atau supplier" value={q} onChange={e => setQ(e.target.value)} />
        {tab === 'open' && (
          <select value={iss} onChange={e => setIss(e.target.value)} aria-label="Jenis kekurangan">
            <option value="">Filter: semua</option>{Object.entries(ISSUE).map(([k, v]) => <option key={k} value={k}>Belum ada {v}</option>)}
          </select>
        )}
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Urutan supplier">
          <option value="az">Urut: A–Z</option><option value="count">Urut: Dokumen terbanyak</option><option value="old">Urut: Paling lama menunggu</option>
        </select>
        <button className="ghost dl" onClick={onExport}>↓ Unduh Excel</button>
        {groups.length > 1 && !filtering && <button className="ghost" onClick={() => setOpenG(Object.fromEntries(groups.map(g => [g.name, !allOpen])))}>{allOpen ? 'Tutup semua' : 'Buka semua'}</button>}
      </div>
      {!groups.length && <p className="empty">{tab === 'open' && !filtering ? 'Semua dokumen sudah lengkap.' : 'Tidak ada dokumen yang cocok. Ubah atau reset pencarian.'}</p>}
      {groups.map((g, ix) => {
        const o = isOpen(g), shown = more[g.name] ? g.docs : g.docs.slice(0, LIMIT), cm = g.docs.reduce((t, d) => t + (d.comments || []).length, 0)
        return (
          <section className="grp" key={g.name} style={{ '--a': accent(g.name), '--i': ix }}>
            <header>
              <h2>
                <button className="tog" aria-expanded={o} onClick={() => setOpenG({ ...openG, [g.name]: !openG[g.name] })}>
                  <span className="av" aria-hidden="true">{g.name.trim().charAt(0).toUpperCase()}</span>
                  <span className="gt">
                    <span className="gn">{g.name}</span>
                    {tab === 'open' && <span className="mut missl">Belum ada: {miss(g).map(([t, n], k) => <span key={t}>{k ? ' · ' : ''}<b>{lbl(t)}</b> ({n})</span>)}</span>}
                  </span>
                  {cm > 0 && <span className="cmb">{cm} komentar</span>}<span className="count">{g.docs.length} dokumen</span>
                  <span className="chev" aria-hidden="true">›</span>
                </button>
              </h2>
            </header>
            {o && (
              <div className="reveal">
                <div className="tools"><button className="ghost" onClick={() => navigator.clipboard?.writeText(summary(g)).then(() => notify('Ringkasan tersalin'))}>Salin untuk WhatsApp</button></div>
                <div className="dh" aria-hidden="true"><span>Nomor dokumen</span><span>Jenis barang & berat</span><span>Status kelengkapan</span><span /></div>
                {shown.map(d => <Doc key={d.id} d={d} h={h} ctx={{ notify, reload: onReload }} />)}
                {g.docs.length > LIMIT && !more[g.name] && <button className="ghost moreb" onClick={() => setMore({ ...more, [g.name]: true })}>Tampilkan {g.docs.length - LIMIT} dokumen lainnya</button>}
              </div>
            )}
          </section>
        )
      })}
    </>
  )
}

function LoginScreen({ origin }) {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [show, setShow] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [out, setOut] = useState(false), [shake, setShake] = useState(0)
  const o = origin || { x: innerWidth - 60, y: 56 }
  const close = e => { e?.preventDefault(); matchMedia('(prefers-reduced-motion: reduce)').matches ? (location.hash = '#/') : setOut(true) }
  const go = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    setBusy(false)
    if (error) { setErr('Email atau kata sandi salah.'); setShake(n => n + 1) }
  }
  return (
    <div className={`lg ${out ? 'out' : ''}`} style={{ '--ox': `${o.x}px`, '--oy': `${o.y}px` }}
      onAnimationEnd={e => { if (out && e.target === e.currentTarget) location.hash = '#/' }}>
      <button className="lgx" onClick={close} aria-label="Tutup">×</button>
      <div className="lgbox" role="dialog" aria-label="Masuk admin">
        <aside className="lgbrand" aria-hidden="true">
          <div className="orb o1" /><div className="orb o2" /><div className="orb o3" />
          <span className="mark big"><i /><i /><i /><i /></span>
          <div className="stack">
            {['#0fa3a3', '#6d5bd0', '#e4527a'].map((c, i) => (
              <div className="gc" key={c} style={{ '--i': i, '--c': c }}>
                <span className="gdot" />
                <span className="gline w1" /><span className="gline w2" />
                <svg className="gchk" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><path d="m7.5 12.5 3 3 6-6.5" /></svg>
              </div>
            ))}
          </div>
        </aside>
        <form key={shake} className={`lgform ${shake ? 'shake' : ''}`} onSubmit={go}>
          <h1>Masuk admin</h1>
          <p className="mut">Khusus admin untuk mengelola data.</p>
          <label>Email
            <span className="fld"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></svg>
              <input type="email" required autoComplete="username" autoFocus value={email} onChange={e => setEmail(e.target.value)} /></span></label>
          <label>Kata sandi
            <span className="fld"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="3" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
              <input className="pw" type={show ? 'text' : 'password'} required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} />
              <button type="button" className="eye" onClick={() => setShow(!show)}>{show ? 'Sembunyikan' : 'Lihat'}</button></span></label>
          {err && <p className="err" role="alert">{err}</p>}
          <button className="primary lgbtn" disabled={busy}>{busy ? <span className="spin" aria-label="Memproses" /> : 'Masuk'}</button>
          <a className="mut back" href="#/" onClick={close}>← Kembali ke halaman Cek</a>
        </form>
      </div>
    </div>
  )
}

function Dialog({ d, onClose }) {
  const [v, setV] = useState('')
  if (!d) return null
  return (
    <div className="ov" onClick={onClose}>
      <form className="panel dlg" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); d.onOk(v); onClose() }}>
        <h2>{d.title}</h2><p className="mut">{d.text}</p>
        <label>Alasan (misal: salah input)<input autoFocus required maxLength={200} value={v} onChange={e => setV(e.target.value)} /></label>
        <div className="row"><button className="primary">{d.ok}</button><button type="button" className="ghost" onClick={onClose}>Batal</button></div>
      </form>
    </div>
  )
}

function Form({ mats, suppliers, initial, onDone, onSaved, onCancel, notify }) {
  const blank = { doc_type: 'SJ', doc_number: '', supplier: '', arrival_date: today(), public_note: '', internal_note: '' }
  const [f, setF] = useState(initial ? { doc_type: initial.doc_type, doc_number: initial.doc_number, supplier: initial.supplier, arrival_date: initial.arrival_date, public_note: initial.public_note || '', internal_note: initial.internal_note || '' } : blank)
  const [items, setItems] = useState(initial ? initial.items.map(i => ({ m: i.type, kg: kg(i.kg) })) : [{ m: '', kg: '' }])
  const dflt = { MISSING_NOTA: true, MISSING_TRANSFER_PROOF: true }
  const [iss, setIss] = useState(initial ? Object.fromEntries(initial.issues.map(i => [i.type, true])) : dflt)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const upd = (i, k, v) => setItems(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
  const dup = x => new Error(x.code === '23505' ? 'Dokumen ini sudah tercatat untuk supplier tersebut.' : x.message)
  async function save(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    const again = e.nativeEvent.submitter?.value === 'again'
    let created
    try {
      const name = f.supplier.trim(), types = Object.keys(iss).filter(k => iss[k]), its = items.filter(i => i.m.trim() && i.kg)
      if (!name || !f.doc_number.trim() || !its.length || !types.length) throw new Error('Lengkapi supplier, nomor dokumen, minimal satu item, dan satu kekurangan.')
      let { data: s } = await supabase.from('supplier').select('id').eq('name_key', name.toLowerCase()).maybeSingle()
      if (!s) { const r = await supabase.from('supplier').insert({ name }).select('id').single(); if (r.error) throw r.error; s = r.data }
      const known = [...mats], mrows = []
      for (const i of its) {
        const label = i.m.trim(), code = label.toUpperCase().slice(0, 20)
        let mt = known.find(x => x.code === code)
        if (!mt) { const r = await supabase.from('material_type').insert({ code, name: label.slice(0, 80), sort_order: 99 }).select('id,code').single(); if (r.error) throw r.error; mt = r.data; known.push(mt) }
        mrows.push({ material_type_id: mt.id, weight_kg: parseKg(i.kg) })
      }
      const base = { doc_type: f.doc_type, doc_number: f.doc_number.trim().toUpperCase(), supplier_id: s.id, arrival_date: f.arrival_date, public_note: f.public_note || null, internal_note: f.internal_note || null }
      if (initial) {
        const id = initial.id
        const u = await supabase.from('po_followup').update({ ...base, updated_at: new Date().toISOString() }).eq('id', id)
        if (u.error) throw dup(u.error)
        const ins = await supabase.from('po_followup_item').insert(mrows.map(r => ({ ...r, followup_id: id })))
        if (ins.error) throw ins.error
        const del = await supabase.from('po_followup_item').delete().in('id', initial.items.map(i => i.id))
        if (del.error) throw del.error
        const have = initial.issues.map(i => i.type)
        const add = types.filter(t => !have.includes(t)), rem = initial.issues.filter(i => !types.includes(i.type)).map(i => i.id)
        if (add.length) { const r = await supabase.from('po_followup_issue').insert(add.map(t => ({ followup_id: id, issue_type: t }))); if (r.error) throw r.error }
        if (rem.length) { const r = await supabase.from('po_followup_issue').delete().in('id', rem); if (r.error) throw r.error }
        notify('Perubahan disimpan'); onDone(); return
      }
      const hd = await supabase.from('po_followup').insert(base).select('id').single()
      if (hd.error) throw dup(hd.error)
      created = hd.data.id
      const a = await supabase.from('po_followup_item').insert(mrows.map(r => ({ ...r, followup_id: created })))
      if (a.error) throw a.error
      const b = await supabase.from('po_followup_issue').insert(types.map(t => ({ followup_id: created, issue_type: t })))
      if (b.error) throw b.error
      if (again) {
        setF({ ...f, doc_number: '', public_note: '', internal_note: '' }); setItems([{ m: '', kg: '' }]); setIss(dflt)
        onSaved(); notify(`${f.doc_type} No. ${base.doc_number} tersimpan. Lanjut dokumen berikutnya.`)
      } else { notify('Dokumen tersimpan'); onDone() }
    } catch (x) {
      if (created) await supabase.from('po_followup').delete().eq('id', created)
      setErr(x.message)
    } finally { setBusy(false) }
  }
  return (
    <form className="panel" onSubmit={save}>
      <h2>{initial ? `Edit ${initial.doc_type} No. ${initial.doc_number}` : 'Tambah dokumen'}</h2>
      <div className="grid">
        <label>Jenis dokumen<select value={f.doc_type} onChange={set('doc_type')}><option value="SJ">SJ (Surat Jalan)</option><option value="PO">PO</option></select></label>
        <label>Nomor (tanpa tulisan SJ/PO)<input required placeholder="mis. 0412" value={f.doc_number} onChange={set('doc_number')} /></label>
        <label>Supplier<input required list="sup" value={f.supplier} onChange={set('supplier')} /><datalist id="sup">{suppliers.map(s => <option key={s} value={s} />)}</datalist></label>
        <label>Tanggal datang<input type="date" required max={today()} value={f.arrival_date} onChange={set('arrival_date')} /></label>
      </div>
      <div className="two">
      <fieldset><legend>Jenis bahan & berat (Kg)</legend>
        <datalist id="mat">{mats.map(m => <option key={m.id} value={m.code} />)}</datalist>
        {items.map((it, i) => (
          <div className="row" key={i}>
            <input list="mat" placeholder="Jenis bahan (ketik atau pilih)" value={it.m} onChange={e => upd(i, 'm', e.target.value)} />
            <input inputMode="decimal" placeholder="mis. 1.200" value={it.kg} onChange={e => upd(i, 'kg', e.target.value)} />
            {items.length > 1 && <button type="button" className="ghost" onClick={() => setItems(items.filter((_, n) => n !== i))}>Hapus</button>}
          </div>))}
        <button type="button" className="ghost" onClick={() => setItems([...items, { m: '', kg: '' }])}>+ Tambah jenis</button>
      </fieldset>
      <fieldset><legend>Yang masih kurang</legend>
        <div className="chips">{Object.entries(ISSUE).map(([k, v]) => (
          <label className="check" key={k}><input type="checkbox" checked={!!iss[k]} onChange={e => setIss({ ...iss, [k]: e.target.checked })} />{v}</label>))}</div>
      </fieldset>
      </div>
      <div className="two">
      <label>Catatan untuk publik<input maxLength={300} value={f.public_note} onChange={set('public_note')} /></label>
      <label>Catatan internal (tidak tampil di publik)<textarea rows="2" value={f.internal_note} onChange={set('internal_note')} /></label>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row">
        <button className="primary" value="close" disabled={busy}>{busy ? 'Menyimpan…' : initial ? 'Simpan perubahan' : 'Simpan'}</button>
        {!initial && <button className="ghost" value="again" disabled={busy}>Simpan & tambah lagi</button>}
        <button type="button" className="ghost" onClick={onCancel}>Batal</button>
      </div>
    </form>
  )
}

export default function App() {
  const [hash, setHash] = useState(location.hash), [sess, setSess] = useState(null), [rows, setRows] = useState(null)
  const [mats, setMats] = useState([]), [form, setForm] = useState(null), [err, setErr] = useState(''), [at, setAt] = useState(null)
  const [toast, setToast] = useState(null), [dlg, setDlg] = useState(null), timer = useRef()
  const [ready, setReady] = useState(false), origin = useRef(null)
  const admin = hash.startsWith('#/admin')
  const notify = (msg, undo) => { clearTimeout(timer.current); setToast({ msg, undo }); timer.current = setTimeout(() => setToast(null), 7000) }

  useEffect(() => {
    const hc = () => setHash(location.hash)
    addEventListener('hashchange', hc)
    supabase.auth.getSession().then(({ data }) => { setSess(data.session); setReady(true) })
    const { data: l } = supabase.auth.onAuthStateChange((_, s) => setSess(s))
    return () => { removeEventListener('hashchange', hc); l.subscription.unsubscribe() }
  }, [])

  async function load() {
    if (!configured) return
    setErr('')
    if (admin) {
      if (!sess) return
      const { data, error } = await supabase.from('po_followup')
        .select('id,doc_type,doc_number,arrival_date,status,public_note,internal_note,supplier(name),po_followup_item(id,weight_kg,material_type(code)),po_followup_issue(id,issue_type,is_resolved),po_followup_comment(id,author,body,created_at)')
        .is('deleted_at', null).order('arrival_date')
      if (error) return setErr(error.message)
      setRows(data.map(r => ({ ...r, supplier: r.supplier.name, aging_days: Math.floor((Date.now() - new Date(r.arrival_date)) / 864e5),
        items: r.po_followup_item.map(i => ({ id: i.id, type: i.material_type.code, kg: i.weight_kg })),
        issues: r.po_followup_issue.map(i => ({ id: i.id, type: i.issue_type, done: i.is_resolved })),
        comments: r.po_followup_comment.map(c => ({ id: c.id, author: c.author, body: c.body, at: c.created_at })).sort((a, b) => a.at.localeCompare(b.at)) })))
      const m = await supabase.from('material_type').select('id,code').eq('is_active', true).order('sort_order')
      setMats(m.data || [])
    } else {
      const { data, error } = await supabase.from('v_public_backlog').select('*')
      if (error) return setErr('Data belum dapat dimuat. Coba muat ulang halaman.')
      setRows(data)
    }
    setAt(new Date())
  }
  useEffect(() => { setRows(null); load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [admin, sess])

  const setDone = async (ids, done) => {
    await supabase.from('po_followup_issue').update({ is_resolved: done, resolved_at: done ? new Date().toISOString() : null }).in('id', ids)
    await load()
  }
  const h = admin ? {
    onToggle: async i => { await setDone([i.id], !i.done); notify(`${lbl(i.type)} ditandai ${i.done ? 'belum ada' : 'sudah ada'}`, () => setDone([i.id], i.done)) },
    onComplete: async d => { const ids = d.issues.filter(i => !i.done).map(i => i.id); await setDone(ids, true); notify(`${d.doc_type} No. ${d.doc_number} ditandai lengkap`, () => setDone(ids, false)) },
    onDelComment: async c => { await supabase.from('po_followup_comment').delete().eq('id', c.id); await load(); notify('Komentar dihapus') },
    onEdit: d => { setForm({ initial: d }); scrollTo({ top: 0, behavior: 'smooth' }) },
    onDelete: d => setDlg({ title: `Hapus ${d.doc_type} No. ${d.doc_number}?`, text: 'Dokumen disembunyikan dan terhapus permanen setelah 30 hari.', ok: 'Hapus',
      onOk: async reason => {
        await supabase.from('po_followup').update({ deleted_at: new Date().toISOString(), delete_reason: reason.slice(0, 200) }).eq('id', d.id)
        await load()
        notify('Dokumen dihapus', async () => { await supabase.from('po_followup').update({ deleted_at: null, delete_reason: null }).eq('id', d.id); load() })
      } }),
  } : {}
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'light')
  const toggleTheme = e => {
    const next = theme === 'light' ? 'dark' : 'light', root = document.documentElement
    const apply = () => { root.dataset.theme = next; try { localStorage.setItem('po_theme', next) } catch { /* abaikan */ } flushSync(() => setTheme(next)) }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return apply()
    if (!document.startViewTransition) {
      root.classList.add('tswap'); apply(); setTimeout(() => root.classList.remove('tswap'), 700); return
    }
    const b = e.currentTarget.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    document.startViewTransition(apply).ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
      { duration: 650, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }))
  }
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([buildXlsx(rows)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    a.download = `follow-up-po-${today()}.xlsx`; a.click()
  }

  return (
    <>
      <header className="top">
        <a className="brand" href="#/"><span className="mark"><i /><i /><i /><i /></span>To: Mba Rani</a>
        <nav>
          <button className="lampbtn" onClick={toggleTheme} aria-pressed={theme === 'light'} aria-label="Ganti mode terang atau gelap" title={theme === 'light' ? 'Matikan lampu (mode gelap)' : 'Nyalakan lampu (mode terang)'}><Lamp on={theme === 'light'} /></button>
          <a href="#/" aria-current={!admin}>Cek</a>
          <a href="#/admin" aria-current={admin} onClick={e => { const b = e.currentTarget.getBoundingClientRect(); origin.current = { x: b.left + b.width / 2, y: b.top + b.height / 2 } }}>Admin</a>
          {admin && sess && <button className="ghost" onClick={() => supabase.auth.signOut()}>Keluar</button>}
        </nav>
      </header>
      <main>
        {!configured && <p className="panel err">Isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (lihat .env.example).</p>}
        {(!admin || sess) && <Hero rows={rows} at={at} admin={admin} />}
        {admin && sess && <div className="row act"><button className="primary" onClick={() => setForm(form ? null : {})}>{form ? 'Tutup form' : '+ Tambah dokumen'}</button></div>}
        {admin && sess && form && <Form key={form.initial?.id || 'new'} mats={mats} suppliers={[...new Set((rows || []).map(r => r.supplier))]} initial={form.initial} notify={notify}
          onCancel={() => setForm(null)} onSaved={load} onDone={() => { setForm(null); load() }} />}
        {err && <p className="err" role="alert">{err}</p>}
        {(!admin || sess) && (rows ? <Board rows={rows} h={h} notify={notify} onExport={download} onReload={load} /> : !err && <div aria-busy="true"><div className="sk" /><div className="sk" /><div className="sk" /></div>)}
      </main>
      <footer className="foot">Created by @mukhibcan</footer>
      {admin && ready && !sess && <LoginScreen origin={origin.current} />}
      <Dialog d={dlg} onClose={() => setDlg(null)} />
      {toast && <div className="toast" role="status"><span>{toast.msg}</span>{toast.undo && <button onClick={() => { toast.undo(); setToast(null) }}>Urungkan</button>}</div>}
    </>
  )
}
