import { zipSync, strToU8 } from 'fflate'

const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const esc = v => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))
const STATUS = { OPEN: 'Belum lengkap', PARTIAL: 'Sebagian lengkap', COMPLETE: 'Lengkap' }
const serial = d => { const [y, m, n] = d.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, n) / 864e5) + 25569 }
const kg = n => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(n)
const HEAD = ['Supplier', 'Jenis dokumen', 'Nomor', 'Tanggal datang', 'Umur (hari)', 'Jenis barang & berat', 'Total (Kg)', 'Nota', 'PO', 'Bukti transfer', 'Status', 'Komentar']
const WIDTH = [28, 17, 16, 15, 11, 42, 13, 12, 12, 15, 16, 50]

export function buildXlsx(rows) {
  const chk = (r, t) => { const i = r.issues.find(x => x.type === t); return i ? (i.done ? 'Sudah ada' : 'Belum ada') : '-' }
  const body = [...rows]
    .sort((a, b) => a.supplier.localeCompare(b.supplier) || a.arrival_date.localeCompare(b.arrival_date))
    .map(r => [
      r.supplier, r.doc_type === 'SJ' ? 'Surat Jalan (SJ)' : 'PO', String(r.doc_number), serial(r.arrival_date), r.aging_days,
      r.items.map(i => `${i.type} ${kg(i.kg)} Kg`).join('; '), r.items.reduce((t, i) => t + Number(i.kg), 0),
      chk(r, 'MISSING_NOTA'), chk(r, 'MISSING_PO'), chk(r, 'MISSING_TRANSFER_PROOF'), STATUS[r.status] || r.status, (r.comments || []).map(c => `${c.author}: ${c.body}`).join(' | '),
    ])
  const style = { 0: 0, 3: 2, 6: 3 }
  const cell = (v, ci, ri, s) => {
    const ref = String.fromCharCode(65 + ci) + ri
    return typeof v === 'number' ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr" s="${s}"><is><t>${esc(v)}</t></is></c>`
  }
  const rowsXml = [HEAD, ...body].map((r, i) => `<row r="${i + 1}"${i ? '' : ' ht="24" customHeight="1"'}>${r.map((v, ci) => cell(v, ci, i + 1, i ? style[ci] || 0 : 1)).join('')}</row>`).join('')
  const last = String.fromCharCode(64 + HEAD.length) + (body.length + 1)
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${X}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${WIDTH.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rowsXml}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${X}><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\ mmm\\ yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF2A2F7D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"><alignment horizontal="left"/></xf><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${X} xmlns:r="${R}"><sheets><sheet name="Follow-up PO" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
}
