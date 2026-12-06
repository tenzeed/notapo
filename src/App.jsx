import { useEffect, useState } from 'react'
import { supabase, configured } from './supabase'

const ISSUE = { MISSING_INVOICE: 'Invoice', MISSING_TRANSFER_PROOF: 'Bukti transfer', MISSING_SJ: 'Surat jalan', MISSING_PO: 'PO', OTHER: 'Lainnya' }
const ACCENTS = ['#0fa3a3', '#6d5bd0', '#e8a317', '#e4527a', '#2f6fed', '#3ba55d']
const kg = n => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(n)
const tgl = d => new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const accent = s => ACCENTS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % ACCENTS.length]
const age = d => (d > 14 ? ['late', 'Terlambat'] : d > 7 ? ['warn', 'Perlu perhatian'] : ['ok', 'Baru'])

function group(rows) {
  const m = new Map()
  rows.forEach(r => {
    const g = m.get(r.supplier) || { name: r.supplier, docs: [], tot: {} }
    g.docs.push(r)
    r.items.forEach(i => (g.tot[i.type] = (g.tot[i.type] || 0) + Number(i.kg)))
    m.set(r.supplier, g)
  })
  return [...m.values()]
    .map(g => ({ ...g, docs: g.docs.sort((a, b) => b.aging_days - a.aging_days), oldest: Math.max(...g.docs.map(d => d.aging_days)) }))
    .sort((a, b) => b.oldest - a.oldest || a.name.localeCompare(b.name))
}

const summary = g =>
  `Follow-up ${g.name}\n` +
  g.docs.map(d => `- ${d.doc_type} ${d.doc_number} (${tgl(d.arrival_date)}): kurang ${d.issues.filter(i => !i.done).map(i => ISSUE[i.type]).join(', ') || '-'}`).join('\n')

function Doc({ d, onToggle, onDelete }) {
  const [cls, label] = age(d.aging_days)
  return (
    <article className="doc">
      <div>
        <b className="num">{d.doc_type} {d.doc_number}</b>
        <div className="mut">{tgl(d.arrival_date)}</div>
        {d.status !== 'COMPLETE' && <span className={`badge ${cls}`}>{d.aging_days} hari · {label}</span>}
      </div>
      <div className="chips">
        {d.items.map((i, k) => <span className="chip" key={k}>{i.type} <b>{kg(i.kg)} Kg</b></span>)}
      </div>
      <div className="chips">
        {d.issues.map((i, k) =>
          onToggle ? (
            <button key={k} className={`iss ${i.done ? 'done' : ''}`} onClick={() => onToggle(i)} title="Klik untuk ubah status">
              {i.done ? '✓ ' : ''}{ISSUE[i.type]}
            </button>
          ) : (
            <span key={k} className={`iss ${i.done ? 'done' : ''}`}>{i.done ? '✓ ' : ''}{ISSUE[i.type]}</span>
          ))}
        {d.public_note && <span className="mut note">{d.public_note}</span>}
      </div>
      {onDelete && <button className="ghost" onClick={() => onDelete(d)} aria-label="Hapus dokumen">Hapus</button>}
    </article>
  )
}

function Board({ rows, onToggle, onDelete }) {
  const [q, setQ] = useState(''), [mat, setMat] = useState(''), [iss, setIss] = useState(''), [tab, setTab] = useState('open')
  const open = rows.filter(r => r.status === 'OPEN' || r.status === 'PARTIAL')
  const done = rows.filter(r => r.status === 'COMPLETE')
  const list = (tab === 'open' ? open : done).filter(r =>
    (!q || `${r.doc_number} ${r.supplier}`.toLowerCase().includes(q.toLowerCase())) &&
    (!mat || r.items.some(i => i.type === mat)) &&
    (!iss || r.issues.some(i => i.type === iss && !i.done)))
  const mats = [...new Set(rows.flatMap(r => r.items.map(i => i.type)))]
  const groups = group(list)
  const maxAge = open.length ? Math.max(...open.map(r => r.aging_days)) : 0
  return (
    <>
      <section className="stats">
        <div><b>{open.length}</b><span>dokumen belum lengkap</span></div>
        <div><b>{new Set(open.map(r => r.supplier)).size}</b><span>supplier</span></div>
        <div className={maxAge > 14 ? 'hot' : ''}><b>{maxAge}</b><span>hari, dokumen tertua</span></div>
      </section>
      <div className="bar">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'open'} onClick={() => setTab('open')}>Belum lengkap</button>
          <button role="tab" aria-selected={tab === 'done'} onClick={() => setTab('done')}>Baru selesai ({done.length})</button>
        </div>
        <input type="search" placeholder="Cari SJ/PO atau supplier" value={q} onChange={e => setQ(e.target.value)} />
        <select value={mat} onChange={e => setMat(e.target.value)} aria-label="Jenis bahan">
          <option value="">Semua bahan</option>{mats.map(m => <option key={m}>{m}</option>)}
        </select>
        <select value={iss} onChange={e => setIss(e.target.value)} aria-label="Jenis kekurangan">
          <option value="">Semua kekurangan</option>{Object.entries(ISSUE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {!groups.length && <p className="empty">{tab === 'open' && !q && !mat && !iss ? 'Semua dokumen sudah lengkap.' : 'Tidak ada dokumen yang cocok. Ubah atau reset filter.'}</p>}
      {groups.map(g => (
        <section className="grp" key={g.name} style={{ '--a': accent(g.name) }}>
          <header>
            <h2>{g.name}</h2>
            <span className="count">{g.docs.length} dok</span>
            <div className="chips tot">{Object.entries(g.tot).map(([t, v]) => <span className="chip" key={t}>{t} <b>{kg(v)}</b></span>)}</div>
            <button className="ghost" onClick={() => navigator.clipboard?.writeText(summary(g)).then(() => alert('Ringkasan tersalin'))}>Salin ringkasan</button>
          </header>
          {g.docs.map(d => <Doc key={d.id} d={d} onToggle={onToggle} onDelete={onDelete} />)}
        </section>
      ))}
    </>
  )
}

function Login() {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState('')
  const go = async e => {
    e.preventDefault()
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    if (error) setErr('Email atau kata sandi salah.')
  }
  return (
    <form className="panel narrow" onSubmit={go}>
      <h2>Masuk admin</h2>
      <label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>Kata sandi<input type="password" required value={pw} onChange={e => setPw(e.target.value)} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="primary">Masuk</button>
    </form>
  )
}

function Form({ mats, suppliers, onDone, onCancel }) {
  const [f, setF] = useState({ doc_type: 'SJ', doc_number: '', supplier: '', arrival_date: new Date().toISOString().slice(0, 10), public_note: '', internal_note: '' })
  const [items, setItems] = useState([{ m: '', kg: '' }])
  const [iss, setIss] = useState({ MISSING_INVOICE: true, MISSING_TRANSFER_PROOF: true })
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const upd = (i, k, v) => setItems(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
  async function save(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    let id
    try {
      const name = f.supplier.trim(), types = Object.keys(iss).filter(k => iss[k]), its = items.filter(i => i.m && i.kg)
      if (!name || !f.doc_number.trim() || !its.length || !types.length) throw new Error('Lengkapi supplier, nomor dokumen, minimal satu item, dan satu kekurangan.')
      let { data: s } = await supabase.from('supplier').select('id').eq('name_key', name.toLowerCase()).maybeSingle()
      if (!s) { const r = await supabase.from('supplier').insert({ name }).select('id').single(); if (r.error) throw r.error; s = r.data }
      const h = await supabase.from('po_followup').insert({ doc_type: f.doc_type, doc_number: f.doc_number.trim().toUpperCase(), supplier_id: s.id, arrival_date: f.arrival_date, public_note: f.public_note || null, internal_note: f.internal_note || null }).select('id').single()
      if (h.error) throw new Error(h.error.code === '23505' ? 'Dokumen ini sudah tercatat untuk supplier tersebut.' : h.error.message)
      id = h.data.id
      const a = await supabase.from('po_followup_item').insert(its.map(i => ({ followup_id: id, material_type_id: Number(i.m), weight_kg: Number(String(i.kg).replace(/\./g, '').replace(',', '.')) })))
      if (a.error) throw a.error
      const b = await supabase.from('po_followup_issue').insert(types.map(t => ({ followup_id: id, issue_type: t })))
      if (b.error) throw b.error
      onDone()
    } catch (x) {
      if (id) await supabase.from('po_followup').delete().eq('id', id)
      setErr(x.message)
    } finally { setBusy(false) }
  }
  return (
    <form className="panel" onSubmit={save}>
      <h2>Tambah dokumen</h2>
      <div className="grid">
        <label>Jenis<select value={f.doc_type} onChange={set('doc_type')}><option>SJ</option><option>PO</option></select></label>
        <label>Nomor<input required value={f.doc_number} onChange={set('doc_number')} /></label>
        <label>Supplier<input required list="sup" value={f.supplier} onChange={set('supplier')} /><datalist id="sup">{suppliers.map(s => <option key={s} value={s} />)}</datalist></label>
        <label>Tanggal datang<input type="date" required max={new Date().toISOString().slice(0, 10)} value={f.arrival_date} onChange={set('arrival_date')} /></label>
      </div>
      <fieldset><legend>Jenis bahan & berat (Kg)</legend>
        {items.map((it, i) => (
          <div className="row" key={i}>
            <select value={it.m} onChange={e => upd(i, 'm', e.target.value)}><option value="">Pilih bahan</option>{mats.map(m => <option key={m.id} value={m.id}>{m.code}</option>)}</select>
            <input inputMode="decimal" placeholder="mis. 1.200" value={it.kg} onChange={e => upd(i, 'kg', e.target.value)} />
            {items.length > 1 && <button type="button" className="ghost" onClick={() => setItems(items.filter((_, n) => n !== i))}>Hapus</button>}
          </div>))}
        <button type="button" className="ghost" onClick={() => setItems([...items, { m: '', kg: '' }])}>+ Tambah jenis</button>
      </fieldset>
      <fieldset><legend>Yang masih kurang</legend>
        <div className="chips">{Object.entries(ISSUE).filter(([k]) => k !== 'OTHER').map(([k, v]) => (
          <label className="check" key={k}><input type="checkbox" checked={!!iss[k]} onChange={e => setIss({ ...iss, [k]: e.target.checked })} />{v}</label>))}</div>
      </fieldset>
      <label>Catatan untuk publik<input maxLength={300} value={f.public_note} onChange={set('public_note')} /></label>
      <label>Catatan internal (tidak tampil di publik)<textarea rows="2" value={f.internal_note} onChange={set('internal_note')} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row"><button className="primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan dokumen'}</button><button type="button" className="ghost" onClick={onCancel}>Batal</button></div>
    </form>
  )
}

export default function App() {
  const [hash, setHash] = useState(location.hash), [sess, setSess] = useState(null), [rows, setRows] = useState(null)
  const [mats, setMats] = useState([]), [adding, setAdding] = useState(false), [err, setErr] = useState(''), [at, setAt] = useState(null)
  const admin = hash.startsWith('#/admin')

  useEffect(() => {
    const h = () => setHash(location.hash)
    addEventListener('hashchange', h)
    supabase.auth.getSession().then(({ data }) => setSess(data.session))
    const { data: l } = supabase.auth.onAuthStateChange((_, s) => setSess(s))
    return () => { removeEventListener('hashchange', h); l.subscription.unsubscribe() }
  }, [])

  async function load() {
    if (!configured) return
    setErr('')
    if (admin) {
      if (!sess) return
      const { data, error } = await supabase.from('po_followup')
        .select('id,doc_type,doc_number,arrival_date,status,public_note,supplier(name),po_followup_item(weight_kg,material_type(code)),po_followup_issue(id,issue_type,is_resolved)')
        .is('deleted_at', null).order('arrival_date')
      if (error) return setErr(error.message)
      setRows(data.map(r => ({ ...r, supplier: r.supplier.name, aging_days: Math.floor((Date.now() - new Date(r.arrival_date)) / 864e5),
        items: r.po_followup_item.map(i => ({ type: i.material_type.code, kg: i.weight_kg })),
        issues: r.po_followup_issue.map(i => ({ id: i.id, type: i.issue_type, done: i.is_resolved })) })))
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

  const toggle = async i => {
    await supabase.from('po_followup_issue').update({ is_resolved: !i.done, resolved_at: i.done ? null : new Date().toISOString() }).eq('id', i.id)
    load()
  }
  const remove = async d => {
    const reason = prompt(`Hapus ${d.doc_type} ${d.doc_number}? Tulis alasan (misal: salah input):`)
    if (!reason) return
    await supabase.from('po_followup').update({ deleted_at: new Date().toISOString(), delete_reason: reason.slice(0, 200) }).eq('id', d.id)
    load()
  }
  const exportCsv = () => {
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [['Dokumen', 'Supplier', 'Tanggal datang', 'Status', 'Item', 'Kekurangan'].join(',')].concat(rows.map(r => [
      `${r.doc_type} ${r.doc_number}`, r.supplier, r.arrival_date, r.status,
      r.items.map(i => `${i.type} ${kg(i.kg)} Kg`).join('; '), r.issues.map(i => `${ISSUE[i.type]}${i.done ? ' (selesai)' : ''}`).join('; ')].map(esc).join(',')))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }))
    a.download = `backup-po-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
  }

  return (
    <>
      <header className="top">
        <a className="brand" href="#/"><span className="mark"><i /><i /><i /><i /></span>Follow-up PO</a>
        <nav>
          <a href="#/" aria-current={!admin}>Publik</a>
          <a href="#/admin" aria-current={admin}>Admin</a>
          {admin && sess && <button className="ghost" onClick={() => supabase.auth.signOut()}>Keluar</button>}
        </nav>
      </header>
      <main>
        {!configured && <p className="panel err">Isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY (lihat .env.example).</p>}
        <div className="head">
          <h1>{admin ? 'Dashboard Finance' : 'Dokumen yang masih perlu dilengkapi'}</h1>
          {at && <span className="mut">Diperbarui {at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>}
        </div>
        {admin && !sess && <Login />}
        {admin && sess && <div className="row act"><button className="primary" onClick={() => setAdding(!adding)}>{adding ? 'Tutup form' : '+ Tambah dokumen'}</button>{rows && <button className="ghost" onClick={exportCsv}>Ekspor backup CSV</button>}</div>}
        {admin && sess && adding && <Form mats={mats} suppliers={[...new Set((rows || []).map(r => r.supplier))]} onCancel={() => setAdding(false)} onDone={() => { setAdding(false); load() }} />}
        {err && <p className="err" role="alert">{err}</p>}
        {(!admin || sess) && (rows ? <Board rows={rows} onToggle={admin ? toggle : null} onDelete={admin ? remove : null} /> : !err && <p className="mut">Memuat data…</p>)}
      </main>
    </>
  )
}
