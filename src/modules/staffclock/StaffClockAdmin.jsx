import { toEdm, nowEdm } from '../../lib/edmontonTime.js'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Users, Calendar, BarChart3, StickyNote, Plus, X, Trash2, ChevronLeft, ChevronRight, Pencil, Download, Settings, AlertTriangle, Bell, Repeat, History, Check as CheckIcon, Zap, Copy, Mail, Star, Eye, EyeOff, Banknote, Eraser, Ban, Paintbrush } from 'lucide-react'
import PayHoursTab from './PayHoursTab'
import * as XLSX from 'xlsx'
import html2canvas from 'html2canvas'
import { supabase, loadPins, savePin, emailScheduleImage } from './clockDb.js'
import { styles } from '../../lib/uiStyles'
import { refreshBadges } from '../../lib/badges'
import { askConfirm } from '../../lib/dialogs'
import logoMark from '../../assets/logo-mark.png'
import { COLORS, inputStyle, navBtnStyle, globalFontImport } from './clockTheme.js'
import { pad, todayStr, DAYS, minutesBetween, fmtHM, colorForIndex, getLateMinutes, getOvertimeMinutes, isoToLocalInput, localInputToIso, getMonthDates, formatTime12h, formatClockTime, parseLocalDate } from './clockUtils.js'

export default function StaffClockAdmin() {
  const [tab, setTab] = useState('employees')
  const [employees, setEmployees] = useState([])
  const [loadingEmployees, setLoadingEmployees] = useState(true)
  const [pendingCount, setPendingCount] = useState(0)
  const [unreadNotes, setUnreadNotes] = useState([])
  const [showNotesPopup, setShowNotesPopup] = useState(false)

  const refreshEmployees = async () => {
    setLoadingEmployees(true)
    const [{ data }, pins] = await Promise.all([supabase.from('employees').select('id, name, email').order('name'), loadPins()])
    setEmployees((data || []).map((e) => ({ ...e, password: pins[e.id] || '' })))
    setLoadingEmployees(false)
  }
  useEffect(() => { refreshEmployees() }, [])

  const refreshPendingCount = async () => {
    const { count } = await supabase.from('swap_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    setPendingCount(count || 0)
  }
  useEffect(() => { refreshPendingCount() }, [tab])

  const refreshUnreadNotes = async () => {
    const { data } = await supabase
      .from('notes')
      .select('*')
      .eq('author', 'employee')
      .eq('read', false)
      .order('created_at', { ascending: false })
    setUnreadNotes(data || [])
    return data || []
  }

  useEffect(() => {
    (async () => {
      const data = await refreshUnreadNotes()
      if (data.length > 0) setShowNotesPopup(true)
    })()
  }, [])

  const markNotesRead = async (ids) => {
    if (!ids || ids.length === 0) return
    await supabase.from('notes').update({ read: true }).in('id', ids)
    refreshBadges()
    refreshUnreadNotes()
  }

  const colorMap = useMemo(() => {
    const m = {}
    employees.forEach((e, i) => { m[e.id] = colorForIndex(i) })
    return m
  }, [employees])

  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  return (
    <div className="sc-root" style={{ display: 'flex', flexDirection: 'column' }}>
      <style>{globalFontImport}</style>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Staff Clock</h1>
          <p style={styles.subtitle}>Clock in/out, schedules, notes and shift swaps. Staff use the Time Clock tab on the front-desk iPad.</p>
        </div>
      </div>

      <div style={{ maxWidth: 1000, width: '100%', padding: '0 0 0' }}>
        <TabBar tab={tab} setTab={setTab} pendingCount={pendingCount} unreadNotesCount={unreadNotes.length} />
      </div>

      <main style={{ flex: 1, maxWidth: 1000, width: '100%', padding: '20px 0 60px' }}>
        {tab === 'employees' && (
          <EmployeesTab employees={employees} loading={loadingEmployees} refresh={refreshEmployees} />
        )}
        {tab === 'schedule' && <ScheduleTab employees={employees} colorMap={colorMap} />}
        {tab === 'hours' && <HoursTab employees={employees} />}
        {tab === 'payhours' && <PayHoursTab employees={employees} />}
        {tab === 'notes' && <NotesTab employees={employees} colorMap={colorMap} unreadNotes={unreadNotes} markNotesRead={markNotesRead} />}
        {tab === 'alerts' && <AlertsTab employees={employees} />}
        {tab === 'requests' && <RequestsTab employees={employees} />}
        {tab === 'log' && <LogTab employees={employees} />}
        {tab === 'settings' && <SettingsTab />}
      </main>

      {showNotesPopup && (
        <NewNotesPopup
          notes={unreadNotes}
          nameById={nameById}
          onDismiss={async () => { await markNotesRead(unreadNotes.map((n) => n.id)); setShowNotesPopup(false) }}
          onView={() => { setShowNotesPopup(false); setTab('notes') }}
        />
      )}
    </div>
  )
}

function NewNotesPopup({ notes, nameById, onDismiss, onView }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(28,35,51,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 90, padding: 20 }}>
      <div style={{ background: '#FFF', borderRadius: 16, padding: 24, width: '100%', maxWidth: 380, maxHeight: '80vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <StickyNote size={18} color={COLORS.amber} />
          <div style={{ fontWeight: 800, fontSize: 17 }}>
            {notes.length === 1 ? 'New note from an employee' : `${notes.length} new notes from employees`}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, margin: '16px 0 20px' }}>
          {notes.slice(0, 5).map((n) => (
            <div key={n.id} style={{ background: COLORS.bg, borderRadius: 10, padding: 12 }}>
              <div style={{ fontSize: 12, color: COLORS.textFaint, fontWeight: 700, marginBottom: 4 }}>{nameById[n.employee_id] || 'Unknown'} · {n.date}</div>
              <div style={{ fontSize: 14, color: COLORS.slate, lineHeight: 1.5 }}>{n.text}</div>
            </div>
          ))}
          {notes.length > 5 && <div style={{ fontSize: 12, color: COLORS.textFaint }}>+{notes.length - 5} more in Notes</div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onDismiss} style={{ flex: 1, background: COLORS.bg, color: COLORS.textMuted, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Dismiss</button>
          <button onClick={onView} style={{ flex: 1, background: COLORS.amber, color: COLORS.navy, border: 'none', borderRadius: 10, padding: 12, fontWeight: 700 }}>View & Reply</button>
        </div>
      </div>
    </div>
  )
}

function TabBar({ tab, setTab, pendingCount, unreadNotesCount }) {
  const items = [
    { key: 'employees', label: 'Employees', icon: Users },
    { key: 'schedule', label: 'Schedule', icon: Calendar },
    { key: 'hours', label: 'Clock Hours', icon: BarChart3 },
    { key: 'payhours', label: 'Pay Hours', icon: Banknote },
    { key: 'alerts', label: 'Alerts', icon: Bell },
    { key: 'requests', label: 'Requests', icon: Repeat, badge: pendingCount },
    { key: 'notes', label: 'Notes', icon: StickyNote, badge: unreadNotesCount },
    { key: 'log', label: 'Audit Log', icon: History },
    { key: 'settings', label: 'Settings', icon: Settings },
  ]
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, borderBottom: `1px solid ${COLORS.cardLine}` }}>
      {items.map(({ key, label, icon: Icon, badge }) => {
        const active = tab === key
        return (
          <button key={key} onClick={() => setTab(key)} style={{
            background: 'transparent', border: 'none', padding: '10px 10px', display: 'flex',
            alignItems: 'center', gap: 7, fontSize: 14, fontWeight: active ? 700 : 500,
            color: active ? COLORS.navy : COLORS.textFaint, borderBottom: active ? `2px solid ${COLORS.amber}` : '2px solid transparent',
            whiteSpace: 'nowrap', position: 'relative',
          }}>
            <Icon size={16} /> {label}
            {!!badge && (
              <span style={{
                background: COLORS.rust, color: '#FFF', borderRadius: 999, fontSize: 10, fontWeight: 800,
                minWidth: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px',
              }}>{badge}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

async function logAction(action, employeeId, details) {
  try {
    await supabase.from('audit_log').insert({ action, employee_id: employeeId, details })
  } catch (e) {
    console.error('Failed to write audit log', e)
  }
}

// A 12-hour time picker built from plain <select> elements so it always shows
// English AM/PM, regardless of the browser or OS language (native <input type="time">
// follows the browser's locale and can't be forced to English in every browser).
function TimeSelect12h({ value, onChange }) {
  const [h24raw, mRaw] = (value || '09:00').split(':')
  const h24 = Number(h24raw); const m = Number(mRaw)
  const period = h24 >= 12 ? 'PM' : 'AM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12

  const setPart = (newH12, newM, newPeriod) => {
    let hh = newH12 % 12
    if (newPeriod === 'PM') hh += 12
    onChange(`${pad(hh)}:${pad(newM)}`)
  }

  const selectStyle = { ...inputStyle, padding: '10px 6px', textAlign: 'center', fontFamily: "'JetBrains Mono', monospace" }

  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <select value={h12} onChange={(e) => setPart(Number(e.target.value), m, period)} style={selectStyle}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <span style={{ color: COLORS.textFaint, fontWeight: 700 }}>:</span>
      <select value={m} onChange={(e) => setPart(h12, Number(e.target.value), period)} style={selectStyle}>
        {Array.from({ length: 60 }, (_, i) => i).map((mm) => <option key={mm} value={mm}>{pad(mm)}</option>)}
      </select>
      <select value={period} onChange={(e) => setPart(h12, m, e.target.value)} style={{ ...selectStyle, fontWeight: 700 }}>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  )
}

// ---------- Employees ----------
function EmployeesTab({ employees, loading, refresh }) {
  const [showAdd, setShowAdd] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [revealed, setRevealed] = useState(() => new Set())

  const toggleReveal = (id) => {
    setRevealed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const addEmployee = async () => {
    const n = name.trim()
    if (!n || !password) return
    setError('')
    const { data: row, error: err } = await supabase.from('employees').insert({ name: n, email: email.trim() || null }).select('id').single()
    if (!err) await savePin(row.id, password)
    if (err) {
      setError(err.message.includes('duplicate') ? 'That name is already taken.' : 'Something went wrong adding this employee.')
      return
    }
    setName(''); setPassword(''); setEmail(''); setShowAdd(false)
    refresh()
  }

  const removeEmployee = async (id) => {
    if (!confirm('Delete this employee? Their clock records, schedule, and notes will be deleted too.')) return
    await supabase.from('employees').delete().eq('id', id)
    refresh()
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.textMuted }}>All Employees ({employees.length})</div>
        <button onClick={() => setShowAdd(true)} style={{
          background: COLORS.navy, color: COLORS.bg, border: 'none', borderRadius: 10,
          padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 14,
        }}>
          <Plus size={16} /> Add Employee
        </button>
      </div>

      {loading ? (
        <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div>
      ) : employees.length === 0 ? (
        <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>No employees yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {employees.map((emp) => (
            <div key={emp.id} style={{
              background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '14px 16px',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{emp.name}</div>
                <div style={{ fontSize: 12, color: emp.email ? COLORS.textFaint : COLORS.amber, marginBottom: 3 }}>
                  {emp.email || 'No email — swap alerts won\'t reach them'}
                </div>
                <button onClick={() => toggleReveal(emp.id)} style={{
                  background: 'transparent', border: 'none', padding: 0, display: 'flex', alignItems: 'center', gap: 5,
                  color: COLORS.textMuted, fontSize: 12,
                }}>
                  {revealed.has(emp.id) ? <EyeOff size={12} /> : <Eye size={12} />}
                  <span className="mono">PIN: {revealed.has(emp.id) ? (emp.password || '—') : '••••'}</span>
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => setEditing(emp)} style={{
                  background: COLORS.bg, border: `1px solid ${COLORS.inputLine}`, borderRadius: 8, padding: 8, display: 'flex',
                }}><Pencil size={15} color={COLORS.textMuted} /></button>
                <button onClick={() => removeEmployee(emp.id)} style={{
                  background: COLORS.bg, border: `1px solid ${COLORS.inputLine}`, borderRadius: 8, padding: 8, display: 'flex',
                }}><Trash2 size={15} color={COLORS.rust} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <Modal onClose={() => { setShowAdd(false); setName(''); setPassword(''); setEmail(''); setError('') }} title="Add Employee">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" style={{ ...inputStyle, marginBottom: 10 }} />
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value.replace(/\D/g, ''))}
            placeholder="PIN (numbers only)"
            inputMode="numeric"
            pattern="[0-9]*"
            style={{ ...inputStyle, marginBottom: 10 }}
          />
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional, for swap alerts)" style={{ ...inputStyle, marginBottom: 10 }} />
          {error && <div style={{ color: COLORS.rust, fontSize: 13, marginBottom: 10, fontWeight: 600 }}>{error}</div>}
          <button onClick={addEmployee} style={{
            width: '100%', background: COLORS.navy, color: COLORS.bg, border: 'none',
            borderRadius: 10, padding: 13, fontWeight: 700, fontSize: 15,
          }}>Add</button>
        </Modal>
      )}

      {editing && (
        <EmployeeEditModal employee={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); refresh() }} />
      )}
    </div>
  )
}

function EmployeeEditModal({ employee, onClose, onDone }) {
  const [email, setEmail] = useState(employee.email || '')
  const [password, setPassword] = useState(employee.password || '')
  const [revealPin, setRevealPin] = useState(false)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true)
    await supabase.from('employees').update({ email: email.trim() || null }).eq('id', employee.id)
    if (password) await savePin(employee.id, password)
    setSaving(false)
    onDone()
  }
  return (
    <Modal onClose={onClose} title={employee.name}>
      <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Email</div>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@example.com" style={{ ...inputStyle, marginBottom: 14 }} />
      <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>PIN</div>
      <div style={{ position: 'relative', marginBottom: 18 }}>
        <input
          type={revealPin ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value.replace(/\D/g, ''))}
          placeholder="PIN (numbers only)"
          inputMode="numeric"
          pattern="[0-9]*"
          style={{ ...inputStyle, paddingRight: 40 }}
        />
        <button onClick={() => setRevealPin((v) => !v)} style={{
          position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
          background: 'transparent', border: 'none', color: COLORS.textMuted, display: 'flex', padding: 4,
        }}>{revealPin ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      </div>
      <button onClick={save} disabled={saving} style={{
        width: '100%', background: COLORS.navy, color: COLORS.bg, border: 'none',
        borderRadius: 10, padding: 13, fontWeight: 700, fontSize: 15,
      }}>{saving ? 'Saving…' : 'Save'}</button>
    </Modal>
  )
}

function Modal({ title, onClose, children, maxWidth = 380 }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(28,35,51,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 80, padding: 20 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: '#FFF', borderRadius: 16, padding: 24, width: '100%', maxWidth, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{title}</div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: COLORS.textMuted }}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

function Badge({ color, children }) {
  return (
    <span style={{
      fontSize: 10, fontWeight: 800, color, background: `${color}1A`,
      borderRadius: 999, padding: '3px 8px', display: 'inline-flex', alignItems: 'center', gap: 3,
    }}>
      <AlertTriangle size={10} /> {children}
    </span>
  )
}

function EditedTag() {
  return (
    <span style={{
      fontSize: 10, fontWeight: 800, color: COLORS.textMuted, background: `${COLORS.textMuted}1A`,
      borderRadius: 999, padding: '3px 8px', display: 'inline-flex', alignItems: 'center', gap: 3,
    }}>
      <Pencil size={9} /> Edited
    </span>
  )
}

// "16:30" -> "4:30", "10:00" -> "10a" style short label for tight cells
function shortTime(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number)
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}${m ? ':' + pad(m) : ''}${h < 12 ? 'a' : ''}`
}
const shiftLabel = (st, en) => `${shortTime(st)}–${shortTime(en)}`
const DEFAULT_PRESETS = [['16:30', '19:30'], ['16:30', '18:30'], ['17:00', '19:30'], ['10:00', '13:30']]

// ---------- "Can't work" periods ----------
const DAY_NAMES_PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const fmtShortDate = (dateStr) => parseLocalDate(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const fmtDayDate = (dateStr) => parseLocalDate(dateStr).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
function ruleCovers(rule, dateStr) {
  if (dateStr < rule.start_date || dateStr > rule.end_date) return false
  const days = rule.days || []
  return days.length === 0 || days.includes(parseLocalDate(dateStr).getDay())
}
function describeRule(rule) {
  const days = [...(rule.days || [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  const when = days.length === 0 ? 'Every day' : days.map((d) => DAY_NAMES_PLURAL[d]).join(', ')
  const range = rule.start_date === rule.end_date ? fmtShortDate(rule.start_date) : `${fmtShortDate(rule.start_date)} – ${fmtShortDate(rule.end_date)}`
  return `${when}, ${range}${rule.note ? ` (${rule.note})` : ''}`
}
async function loadUnavailability(from, to) {
  const { data } = await supabase.from('unavailability').select('*').lte('start_date', to).gte('end_date', from)
  return data || []
}
// Lines like "Kai — Mon, Dec 7" for a confirm message (first 8, then "+N more").
function conflictLines(list, nameById) {
  const lines = list.slice(0, 8).map((c) => `• ${nameById[c.employee_id] || 'Employee'} — ${fmtDayDate(c.date)}`)
  if (list.length > 8) lines.push(`• +${list.length - 8} more`)
  return lines.join('\n')
}

// ---------- Schedule (week / month) ----------
function ScheduleTab({ employees, colorMap }) {
  const [view, setView] = useState('week')
  const [weekOffset, setWeekOffset] = useState(0)
  const [monthOffset, setMonthOffset] = useState(0)
  const [shifts, setShifts] = useState([])
  const [timeOff, setTimeOff] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null)
  const [start, setStart] = useState('09:00')
  const [end, setEnd] = useState('18:00')
  const [isLead, setIsLead] = useState(false)
  const [qfOpen, setQfOpen] = useState(false)
  const [qfEmployeeIds, setQfEmployeeIds] = useState([])
  const [qfFrom, setQfFrom] = useState('')
  const [qfTo, setQfTo] = useState('')
  const [qfDays, setQfDays] = useState({ mon: false, tue: false, wed: false, thu: false, fri: false, sat: false, sun: false })
  const [qfStart, setQfStart] = useState('16:30')
  const [qfEnd, setQfEnd] = useState('18:00')
  const [qfApplying, setQfApplying] = useState(false)
  const [qfResult, setQfResult] = useState(null)
  const [events, setEvents] = useState([])
  const [eventModal, setEventModal] = useState(null) // { id?, date, type, title, note }
  const gridRef = useRef(null)
  // Tap-to-fill: pick a brush (a shift time, Off or Erase), then tap cells.
  const [brush, setBrush] = useState(null) // { kind: 'shift', start, end } | { kind: 'off' } | { kind: 'erase' }
  const [presets, setPresets] = useState(DEFAULT_PRESETS)
  const [customOpen, setCustomOpen] = useState(false)
  const [customStart, setCustomStart] = useState('16:30')
  const [customEnd, setCustomEnd] = useState('19:30')
  const [flash, setFlash] = useState('')
  const [unavail, setUnavail] = useState([])
  const [unavailOpen, setUnavailOpen] = useState(false)
  const [copyOpen, setCopyOpen] = useState(false)
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  // Presets = the shift times used most in the last 3 months (plus the usual ones).
  useEffect(() => {
    (async () => {
      const since = nowEdm(); since.setDate(since.getDate() - 90)
      const { data } = await supabase.from('schedule').select('start_time, end_time').gte('date', todayStr(since))
      const counts = {}
      ;(data || []).forEach((r) => { if (r.end_time > r.start_time) { const k = `${r.start_time}|${r.end_time}`; counts[k] = (counts[k] || 0) + 1 } })
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k.split('|'))
      const seen = new Set()
      setPresets([...top, ...DEFAULT_PRESETS].filter(([a, b]) => { const k = a + b; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 7))
    })()
  }, [])

  const weekDates = useMemo(() => {
    const today = nowEdm()
    const dow = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - ((dow + 6) % 7) + weekOffset * 7)
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(monday.getDate() + i); return d })
  }, [weekOffset])

  const monthBase = nowEdm(); monthBase.setDate(1); monthBase.setMonth(monthBase.getMonth() + monthOffset)
  const monthDates = useMemo(() => getMonthDates(monthBase.getFullYear(), monthBase.getMonth()), [monthOffset])

  const columns = view === 'week' ? weekDates : monthDates

  const refresh = async () => {
    setLoading(true)
    const from = todayStr(columns[0]); const to = todayStr(columns[columns.length - 1])
    const [shiftsRes, timeOffRes, eventsRes] = await Promise.all([
      supabase.from('schedule').select('*').gte('date', from).lte('date', to),
      supabase.from('time_off').select('*').gte('date', from).lte('date', to),
      supabase.from('schedule_events').select('*').gte('date', from).lte('date', to),
    ])
    setShifts(shiftsRes.data || [])
    setTimeOff(timeOffRes.data || [])
    setEvents(eventsRes.data || [])
    setUnavail(await loadUnavailability(from, to))
    setLoading(false)
  }
  useEffect(() => { refresh() }, [weekOffset, monthOffset, view, employees.length])
  // Reload without the Loading… flash (after tap-to-fill, to pick up real ids).
  const refreshQuiet = async () => {
    const from = todayStr(columns[0]); const to = todayStr(columns[columns.length - 1])
    const [a, b] = await Promise.all([
      supabase.from('schedule').select('*').gte('date', from).lte('date', to),
      supabase.from('time_off').select('*').gte('date', from).lte('date', to),
    ])
    if (a.data) setShifts(a.data)
    if (b.data) setTimeOff(b.data)
  }

  const shiftFor = (empId, dateStr) => shifts.find((s) => s.employee_id === empId && s.date === dateStr)
  const blockedFor = (empId, dateStr) => timeOff.find((t) => t.employee_id === empId && t.date === dateStr)
  const eventsFor = (dateStr) => events.filter((e) => e.date === dateStr)
  const isHoliday = (dateStr) => events.some((e) => e.date === dateStr && e.type === 'holiday')
  const unavailFor = (empId, dateStr) => unavail.find((r) => r.employee_id === empId && ruleCovers(r, dateStr))
  // Ask again before putting someone on a day they said they can't work.
  const okToSchedule = async (emp, dateStr) => {
    const rule = unavailFor(emp.id, dateStr)
    if (!rule) return true
    return askConfirm(`${emp.name} said they can't work ${describeRule(rule)}.\n\nPut them on ${fmtDayDate(dateStr)} anyway?`, { title: "Can't work this day", confirmLabel: 'Schedule anyway', cancelLabel: 'Cancel' })
  }

  const openEventModal = (dateStr) => setEventModal({ date: dateStr, type: 'event', title: '', note: '' })
  const editEventModal = (ev) => setEventModal({ id: ev.id, date: ev.date, type: ev.type, title: ev.title, note: ev.note || '' })

  const saveEvent = async () => {
    if (!eventModal || !eventModal.title.trim()) return
    if (eventModal.id) {
      await supabase.from('schedule_events').update({ type: eventModal.type, title: eventModal.title.trim(), note: eventModal.note.trim() || null }).eq('id', eventModal.id)
    } else {
      await supabase.from('schedule_events').insert({ date: eventModal.date, type: eventModal.type, title: eventModal.title.trim(), note: eventModal.note.trim() || null })
    }
    setEventModal(null)
    refresh()
  }

  const deleteEvent = async () => {
    if (!eventModal?.id) return
    await supabase.from('schedule_events').delete().eq('id', eventModal.id)
    setEventModal(null)
    refresh()
  }

  const openEditor = (emp, dateStr) => {
    if (isHoliday(dateStr)) return // no shifts on a company holiday — remove the holiday first if you really need to
    const existing = shiftFor(emp.id, dateStr)
    setStart(existing?.start_time || '16:30')
    setEnd(existing?.end_time || '19:30')
    setIsLead(existing?.is_lead || false)
    setEditing({ employee: emp, date: dateStr })
  }

  const saveShift = async () => {
    if (!editing) return
    const existing = shiftFor(editing.employee.id, editing.date)
    if (!existing && !(await okToSchedule(editing.employee, editing.date))) return
    if (existing) {
      await supabase.from('schedule').update({ start_time: start, end_time: end, is_lead: isLead }).eq('id', existing.id)
    } else {
      await supabase.from('schedule').insert({ employee_id: editing.employee.id, date: editing.date, start_time: start, end_time: end, is_lead: isLead })
    }
    setEditing(null)
    refresh()
  }

  const removeShift = async () => {
    if (!editing) return
    const existing = shiftFor(editing.employee.id, editing.date)
    if (existing) await supabase.from('schedule').delete().eq('id', existing.id)
    setEditing(null)
    refresh()
  }

  const markUnavailable = async () => {
    if (!editing) return
    const existingShift = shiftFor(editing.employee.id, editing.date)
    if (existingShift) await supabase.from('schedule').delete().eq('id', existingShift.id)
    await supabase.from('time_off').upsert(
      { employee_id: editing.employee.id, date: editing.date, created_by: 'admin' },
      { onConflict: 'employee_id,date' }
    )
    await logAction('mark_unavailable', editing.employee.id, `${editing.employee.name} marked unavailable on ${editing.date} by admin`)
    setEditing(null)
    refresh()
  }

  const removeBlock = async () => {
    if (!editing) return
    const existing = blockedFor(editing.employee.id, editing.date)
    if (existing) await supabase.from('time_off').delete().eq('id', existing.id)
    setEditing(null)
    refresh()
  }

  const say = (t) => { setFlash(t); setTimeout(() => setFlash(''), 2500) }

  const applyBrush = async (emp, dateStr) => {
    if (isHoliday(dateStr)) return
    const existing = shiftFor(emp.id, dateStr)
    const blocked = blockedFor(emp.id, dateStr)
    if (brush.kind === 'shift') {
      if (blocked) { say(`${emp.name.split(' ')[0]} is off that day — use Erase first.`); return }
      // Tapping a cell that already has this exact shift clears it.
      if (existing && existing.start_time === brush.start && existing.end_time === brush.end) {
        setShifts((list) => list.filter((x) => x.id !== existing.id))
        await supabase.from('schedule').delete().eq('employee_id', emp.id).eq('date', dateStr)
        return
      }
      if (!existing && !(await okToSchedule(emp, dateStr))) return
      const row = { employee_id: emp.id, date: dateStr, start_time: brush.start, end_time: brush.end, is_lead: existing?.is_lead || false }
      setShifts((list) => [...list.filter((x) => !(x.employee_id === emp.id && x.date === dateStr)), { id: existing?.id || `tmp-${emp.id}-${dateStr}`, ...row }])
      const { error } = await supabase.from('schedule').upsert(row, { onConflict: 'employee_id,date' })
      if (error) { say('Could not save — please try again.'); refresh() }
      else if (!existing) refreshQuiet()
    } else if (brush.kind === 'off') {
      if (blocked) return
      setShifts((list) => list.filter((x) => !(x.employee_id === emp.id && x.date === dateStr)))
      setTimeOff((list) => [...list, { id: `tmp-off-${emp.id}-${dateStr}`, employee_id: emp.id, date: dateStr, created_by: 'admin' }])
      if (existing) await supabase.from('schedule').delete().eq('employee_id', emp.id).eq('date', dateStr)
      await supabase.from('time_off').upsert({ employee_id: emp.id, date: dateStr, created_by: 'admin' }, { onConflict: 'employee_id,date' })
      await logAction('mark_unavailable', emp.id, `${emp.name} marked unavailable on ${dateStr} by admin`)
      refreshQuiet()
    } else if (brush.kind === 'erase') {
      setShifts((list) => list.filter((x) => !(x.employee_id === emp.id && x.date === dateStr)))
      setTimeOff((list) => list.filter((x) => !(x.employee_id === emp.id && x.date === dateStr)))
      if (existing) await supabase.from('schedule').delete().eq('employee_id', emp.id).eq('date', dateStr)
      if (blocked) await supabase.from('time_off').delete().eq('employee_id', emp.id).eq('date', dateStr)
    }
  }
  const tapCell = (emp, dateStr) => (brush ? applyBrush(emp, dateStr) : openEditor(emp, dateStr))

  const openQuickFill = () => {
    setQfEmployeeIds(employees.map((e) => e.id))
    setQfFrom(todayStr())
    setQfTo(todayStr())
    setQfDays({ mon: false, tue: false, wed: false, thu: false, fri: false, sat: false, sun: false })
    setQfStart('16:30')
    setQfEnd('18:00')
    setQfResult(null)
    setQfOpen(true)
  }

  const toggleQfEmployee = (id) => {
    setQfEmployeeIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  }

  const applyQuickFill = async () => {
    if (qfEmployeeIds.length === 0 || !qfFrom || !qfTo) return
    setQfApplying(true)
    const [{ data: blockedRows }, { data: holidayRows }, rules] = await Promise.all([
      supabase.from('time_off').select('employee_id, date').gte('date', qfFrom).lte('date', qfTo),
      supabase.from('schedule_events').select('date').eq('type', 'holiday').gte('date', qfFrom).lte('date', qfTo),
      loadUnavailability(qfFrom, qfTo),
    ])
    const blockedSet = new Set((blockedRows || []).map((b) => `${b.employee_id}_${b.date}`))
    const holidaySet = new Set((holidayRows || []).map((h) => h.date))
    const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
    const rows = []
    let skipped = 0
    let skippedCant = 0
    const cur = parseLocalDate(qfFrom)
    const last = parseLocalDate(qfTo)
    while (cur <= last) {
      if (qfDays[dayKeys[cur.getDay()]]) {
        const dateStr = todayStr(cur)
        if (holidaySet.has(dateStr)) { skipped += qfEmployeeIds.length; cur.setDate(cur.getDate() + 1); continue }
        qfEmployeeIds.forEach((empId) => {
          if (blockedSet.has(`${empId}_${dateStr}`)) { skipped++; return }
          rows.push({ employee_id: empId, date: dateStr, start_time: qfStart, end_time: qfEnd })
        })
      }
      cur.setDate(cur.getDate() + 1)
    }
    const cant = rows.filter((r) => rules.some((u) => u.employee_id === r.employee_id && ruleCovers(u, r.date)))
    if (cant.length > 0) {
      const msg = `${cant.length} of these shifts ${cant.length === 1 ? 'falls' : 'fall'} on days the person said they can't work:\n\n${conflictLines(cant, nameById)}`
      if (await askConfirm(msg, { title: "Can't work days", confirmLabel: 'Skip those days', cancelLabel: 'Schedule anyway' })) {
        const drop = new Set(cant)
        for (let i = rows.length - 1; i >= 0; i--) if (drop.has(rows[i])) rows.splice(i, 1)
        skippedCant = cant.length
      } else if (!(await askConfirm(`Schedule all ${cant.length} anyway, even though they said they can't work?`, { title: 'Are you sure?', confirmLabel: 'Yes, schedule them', cancelLabel: 'Cancel' }))) {
        setQfApplying(false); return
      }
    }
    if (rows.length === 0) { setQfApplying(false); setQfResult(skipped + skippedCant > 0 ? `Skipped ${skipped + skippedCant} — holidays, booked-off or can't-work days.` : 'No matching days in that range.'); return }
    const { error } = await supabase.from('schedule').upsert(rows, { onConflict: 'employee_id,date' })
    setQfApplying(false)
    if (error) {
      setQfResult('Something went wrong — please try again.')
    } else {
      setQfResult(`Applied to ${rows.length} shift${rows.length === 1 ? '' : 's'}.${skipped > 0 ? ` Skipped ${skipped} (marked unavailable).` : ''}${skippedCant > 0 ? ` Skipped ${skippedCant} (can't-work days).` : ''}`)
      refresh()
    }
  }

  const copyWeekForward = async () => {
    if (shifts.length === 0) return
    if (!(await askConfirm('Copy this week\'s schedule to next week? Existing shifts next week for the same employee/day will be overwritten.', { title: 'Copy week', confirmLabel: 'Copy' }))) return
    let rows = shifts.map((s) => {
      const d = parseLocalDate(s.date); d.setDate(d.getDate() + 7)
      return { employee_id: s.employee_id, date: todayStr(d), start_time: s.start_time, end_time: s.end_time }
    })
    const dates = rows.map((r) => r.date).sort()
    const rules = await loadUnavailability(dates[0], dates[dates.length - 1])
    const cant = rows.filter((r) => rules.some((u) => u.employee_id === r.employee_id && ruleCovers(u, r.date)))
    if (cant.length > 0) {
      const skip = await askConfirm(`Next week, ${cant.length === 1 ? 'this shift falls' : `${cant.length} shifts fall`} on days the person said they can't work:\n\n${conflictLines(cant, nameById)}`, { title: "Can't work days", confirmLabel: 'Skip those days', cancelLabel: 'Copy them anyway' })
      if (skip) rows = rows.filter((r) => !cant.includes(r))
      if (rows.length === 0) return
    }
    await supabase.from('schedule').upsert(rows, { onConflict: 'employee_id,date' })
    refresh()
  }


  if (employees.length === 0) {
    return <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Add an employee first.</div>
  }

  const editingBlock = editing ? blockedFor(editing.employee.id, editing.date) : null

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {view === 'week' ? (
            <>
              <button onClick={() => setWeekOffset((w) => w - 1)} style={navBtnStyle}><ChevronLeft size={18} /></button>
              <div style={{ fontSize: 16, fontWeight: 800, minWidth: 170, textAlign: 'center' }}>
                {weekDates[0].getMonth() + 1}/{weekDates[0].getDate()} – {weekDates[6].getMonth() + 1}/{weekDates[6].getDate()}
              </div>
              <button onClick={() => setWeekOffset((w) => w + 1)} style={navBtnStyle}><ChevronRight size={18} /></button>
            </>
          ) : (
            <>
              <button onClick={() => setMonthOffset((m) => m - 1)} style={navBtnStyle}><ChevronLeft size={18} /></button>
              <div style={{ fontSize: 16, fontWeight: 800, minWidth: 150, textAlign: 'center' }}>
                {monthBase.toLocaleString('en-US', { month: 'long' })} {monthBase.getFullYear()}
              </div>
              <button onClick={() => setMonthOffset((m) => m + 1)} style={navBtnStyle}><ChevronRight size={18} /></button>
            </>
          )}
          <div style={{ display: 'flex', background: '#FFF', border: `1px solid ${COLORS.inputLine}`, borderRadius: 10, padding: 3, marginLeft: 8 }}>
            {['week', 'month'].map((v) => (
              <button key={v} onClick={() => setView(v)} style={{
                background: view === v ? COLORS.navy : 'transparent', color: view === v ? COLORS.bg : COLORS.textMuted,
                border: 'none', borderRadius: 7, padding: '6px 14px', fontSize: 13, fontWeight: 700, textTransform: 'capitalize',
              }}>{v}</button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => setUnavailOpen(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6, background: '#FFF', color: COLORS.textMuted,
            border: `1px solid ${COLORS.inputLine}`, borderRadius: 10, padding: '9px 14px', fontWeight: 700, fontSize: 13,
          }}>
            <Ban size={15} /> Can't work
          </button>
          <button onClick={() => setCopyOpen(true)} style={{
            display: 'flex', alignItems: 'center', gap: 6, background: '#FFF', color: COLORS.textMuted,
            border: `1px solid ${COLORS.inputLine}`, borderRadius: 10, padding: '9px 14px', fontWeight: 700, fontSize: 13,
          }}>
            <Mail size={15} /> Copy month for email
          </button>
          {view === 'week' && (
            <button onClick={copyWeekForward} disabled={shifts.length === 0} style={{
              display: 'flex', alignItems: 'center', gap: 6, background: '#FFF', color: COLORS.textMuted,
              border: `1px solid ${COLORS.inputLine}`, borderRadius: 10, padding: '9px 14px', fontWeight: 700, fontSize: 13,
              opacity: shifts.length === 0 ? 0.5 : 1,
            }}>
              <Copy size={15} /> Copy week → next
            </button>
          )}
          <button onClick={openQuickFill} style={{
            display: 'flex', alignItems: 'center', gap: 6, background: COLORS.amber, color: COLORS.navy,
            border: 'none', borderRadius: 10, padding: '9px 14px', fontWeight: 700, fontSize: 13,
          }}>
            <Zap size={15} /> Quick Fill
          </button>
        </div>
      </div>

      <div style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '10px 12px', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: COLORS.textMuted, marginRight: 4 }}><Paintbrush size={14} /> Tap to fill</span>
          {presets.map(([a, b]) => {
            const on = brush?.kind === 'shift' && brush.start === a && brush.end === b
            return (
              <button key={a + b} onClick={() => setBrush(on ? null : { kind: 'shift', start: a, end: b })} className="mono" style={{
                border: `1px solid ${on ? COLORS.navy : COLORS.cardLine}`, background: on ? COLORS.navy : COLORS.bg, color: on ? '#FFF' : COLORS.navy,
                borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 700,
              }}>{shiftLabel(a, b)}</button>
            )
          })}
          <button onClick={() => setCustomOpen(true)} style={{ border: `1px dashed ${COLORS.cardLine}`, background: 'transparent', color: COLORS.textMuted, borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 700 }}>+ Other time</button>
          <span style={{ width: 1, height: 22, background: COLORS.cardLine, margin: '0 4px' }} />
          {[['off', 'Off', Ban], ['erase', 'Erase', Eraser]].map(([k, l, Icon]) => {
            const on = brush?.kind === k
            return (
              <button key={k} onClick={() => setBrush(on ? null : { kind: k })} style={{
                display: 'flex', alignItems: 'center', gap: 5, border: `1px solid ${on ? COLORS.rust : COLORS.cardLine}`,
                background: on ? COLORS.rust : COLORS.bg, color: on ? '#FFF' : COLORS.textMuted, borderRadius: 999, padding: '6px 12px', fontSize: 13, fontWeight: 700,
              }}><Icon size={14} /> {l}</button>
            )
          })}
          {brush && <button onClick={() => setBrush(null)} style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: COLORS.teal, fontSize: 13, fontWeight: 700 }}>Done</button>}
        </div>
        <div style={{ fontSize: 12, color: brush ? COLORS.navy : COLORS.textFaint, marginTop: 6 }}>
          {brush
            ? (brush.kind === 'shift' ? `Tap boxes to put ${shiftLabel(brush.start, brush.end)} there. Tap again to clear it.` : brush.kind === 'off' ? 'Tap boxes to mark the person off that day.' : 'Tap boxes to clear them.')
            : 'Pick a time, then tap boxes to fill them — no pop-ups. Tap a date to add a holiday or event.'}
          {flash && <span style={{ color: COLORS.rust, fontWeight: 700, marginLeft: 8 }}>{flash}</span>}
        </div>
      </div>

      {loading ? <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div> : view === 'month' ? (
        <MonthCalendar
          gridRef={gridRef} dates={monthDates} employees={employees} colorMap={colorMap}
          shiftFor={shiftFor} blockedFor={blockedFor} eventsFor={eventsFor} unavailFor={unavailFor}
          onCell={tapCell} onDate={(dateStr) => { const ev = eventsFor(dateStr); ev.length ? editEventModal(ev[0]) : openEventModal(dateStr) }}
        />
      ) : (
        <div className="scrollbar-none" style={{ overflowX: 'auto' }}>
          <div ref={gridRef} style={{ minWidth: Math.max(700, columns.length * 64 + 110), background: COLORS.bg, padding: 4 }}>
            <div style={{ display: 'grid', gridTemplateColumns: `110px repeat(${columns.length}, 1fr)`, gap: 4, marginBottom: 4 }}>
              <div />
              {columns.map((d) => {
                const isToday = todayStr(d) === todayStr()
                const dateStr = todayStr(d)
                const dayEvents = eventsFor(dateStr)
                const holiday = dayEvents.find((e) => e.type === 'holiday')
                return (
                  <button
                    key={d.toISOString()}
                    onClick={() => dayEvents.length > 0 ? editEventModal(dayEvents[0]) : openEventModal(dateStr)}
                    style={{
                      textAlign: 'center', padding: '8px 2px', borderRadius: 8, border: 'none', cursor: 'pointer',
                      background: isToday ? COLORS.navy : holiday ? `${COLORS.rust}1A` : 'transparent',
                      color: isToday ? COLORS.bg : COLORS.navy, width: '100%', fontFamily: 'inherit',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700 }}>{DAYS[d.getDay()]}</div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>{d.getDate()}</div>
                    {dayEvents.length > 0 && (
                      <div style={{
                        fontSize: 8, fontWeight: 800, marginTop: 2, color: holiday ? COLORS.rust : COLORS.amber,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{holiday ? '🔴' : '🟡'} {dayEvents[0].title}</div>
                    )}
                  </button>
                )
              })}
            </div>
            {employees.map((emp) => (
              <div key={emp.id} style={{ display: 'grid', gridTemplateColumns: `110px repeat(${columns.length}, 1fr)`, gap: 4, marginBottom: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, padding: '4px 6px' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: colorMap[emp.id], flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{emp.name}</span>
                </div>
                {columns.map((d) => {
                  const dateStr = todayStr(d)
                  const s = shiftFor(emp.id, dateStr)
                  const blocked = blockedFor(emp.id, dateStr)
                  const holiday = isHoliday(dateStr)
                  const cant = !s && !blocked && !holiday && unavailFor(emp.id, dateStr)
                  return (
                    <button
                      key={dateStr}
                      onClick={() => tapCell(emp, dateStr)}
                      disabled={holiday}
                      title={cant ? `Can't work: ${describeRule(cant)}` : undefined}
                      style={{
                        minHeight: 48, borderRadius: 8,
                        border: holiday ? `1px solid ${COLORS.cardLine}` : blocked ? `1px solid ${COLORS.rust}55` : s ? (unavailFor(emp.id, dateStr) ? `2px solid ${COLORS.rust}` : 'none') : cant ? `1px dashed ${COLORS.rust}66` : `1px dashed ${COLORS.inputLine}`,
                        background: holiday ? COLORS.bg : blocked ? `${COLORS.rust}14` : s ? `${colorMap[emp.id]}1A` : cant ? `${COLORS.rust}08` : '#FFF',
                        color: holiday ? COLORS.textFaint : blocked ? COLORS.rust : s ? colorMap[emp.id] : cant ? `${COLORS.rust}AA` : '#D1D5DB',
                        fontSize: 11, fontWeight: 700, padding: 3, lineHeight: 1.35,
                        cursor: holiday ? 'default' : 'pointer',
                      }}
                    >
                      {holiday ? '—' : blocked ? 'Off' : cant ? "Can't" : s ? <span className="mono">{s.is_lead && '⭐ '}{formatTime12h(s.start_time)}<br />{formatTime12h(s.end_time)}</span> : '+'}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {editing && (
        <Modal title={`${editing.employee.name} · ${editing.date}`} onClose={() => setEditing(null)}>
          {editingBlock ? (
            <>
              <div style={{ fontSize: 14, color: COLORS.slate, marginBottom: 4 }}>Marked unavailable{editingBlock.created_by === 'employee' ? ' by the employee' : ''}.</div>
              {editingBlock.note && <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 16 }}>"{editingBlock.note}"</div>}
              <div style={{ display: 'flex', gap: 8, marginTop: editingBlock.note ? 0 : 16 }}>
                <button onClick={() => setEditing(null)} style={{ flex: 1, background: COLORS.bg, color: COLORS.textMuted, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Close</button>
                <button onClick={removeBlock} style={{ flex: 1, background: COLORS.navy, color: COLORS.bg, border: 'none', borderRadius: 10, padding: 12, fontWeight: 700 }}>Remove Block</button>
              </div>
            </>
          ) : (
            <>
              {unavailFor(editing.employee.id, editing.date) && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: `${COLORS.rust}10`, border: `1px solid ${COLORS.rust}40`, color: COLORS.rust, borderRadius: 10, padding: '10px 12px', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>Said they can't work: {describeRule(unavailFor(editing.employee.id, editing.date))}</span>
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 16 }}>
                {presets.map(([a, b]) => {
                  const on = start === a && end === b
                  return (
                    <button key={a + b} onClick={() => { setStart(a); setEnd(b) }} className="mono" style={{
                      border: `1px solid ${on ? COLORS.navy : COLORS.cardLine}`, background: on ? COLORS.navy : COLORS.bg, color: on ? '#FFF' : COLORS.navy,
                      borderRadius: 999, padding: '7px 12px', fontSize: 13, fontWeight: 700,
                    }}>{shiftLabel(a, b)}</button>
                  )
                })}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16 }}>
                <label>
                  <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Start</div>
                  <TimeSelect12h value={start} onChange={setStart} />
                </label>
                <label>
                  <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>End</div>
                  <TimeSelect12h value={end} onChange={setEnd} />
                </label>
              </div>
              <button
                onClick={() => setIsLead((prev) => !prev)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  background: isLead ? `${COLORS.amber}1A` : COLORS.bg, border: `1px solid ${isLead ? COLORS.amber : COLORS.cardLine}`,
                  borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 14, color: isLead ? COLORS.amber : COLORS.textMuted, marginBottom: 20,
                }}
              >
                <Star size={16} fill={isLead ? COLORS.amber : 'none'} /> {isLead ? 'Leading this class' : 'Mark as class lead'}
              </button>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <button onClick={() => setEditing(null)} style={{ flex: 1, background: COLORS.bg, color: COLORS.textMuted, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Close</button>
                <button onClick={removeShift} style={{ flex: 1, background: COLORS.bg, color: COLORS.rust, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Remove</button>
                <button onClick={saveShift} style={{ flex: 1, background: COLORS.navy, color: COLORS.bg, border: 'none', borderRadius: 10, padding: 12, fontWeight: 700 }}>Save</button>
              </div>
              <button onClick={markUnavailable} style={{ width: '100%', background: 'transparent', border: 'none', color: COLORS.textFaint, fontSize: 12, fontWeight: 700, padding: 4 }}>
                Mark this day unavailable instead
              </button>
            </>
          )}
        </Modal>
      )}

      {eventModal && (
        <Modal title={eventModal.id ? 'Edit' : 'Add Holiday / Event'} onClose={() => setEventModal(null)}>
          <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 16 }}>{eventModal.date}</div>
          <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
            {['holiday', 'event'].map((t) => (
              <button key={t} onClick={() => setEventModal((prev) => ({ ...prev, type: t }))} style={{
                flex: 1, padding: '10px 0', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: 700, textTransform: 'capitalize',
                background: eventModal.type === t ? (t === 'holiday' ? COLORS.rust : COLORS.amber) : COLORS.bg,
                color: eventModal.type === t ? '#FFF' : COLORS.textMuted,
              }}>{t === 'holiday' ? '🔴 Holiday' : '🟡 Event'}</button>
            ))}
          </div>
          <input
            autoFocus
            value={eventModal.title}
            onChange={(e) => setEventModal((prev) => ({ ...prev, title: e.target.value }))}
            placeholder={eventModal.type === 'holiday' ? 'e.g. Closed for New Year' : 'e.g. Team meeting 3pm'}
            style={{ ...inputStyle, marginBottom: 10 }}
          />
          <input
            value={eventModal.note}
            onChange={(e) => setEventModal((prev) => ({ ...prev, note: e.target.value }))}
            placeholder="Note (optional)"
            style={{ ...inputStyle, marginBottom: 18 }}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            {eventModal.id && (
              <button onClick={deleteEvent} style={{ flex: 1, background: COLORS.bg, color: COLORS.rust, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Delete</button>
            )}
            <button onClick={saveEvent} disabled={!eventModal.title.trim()} style={{
              flex: eventModal.id ? 1 : 1, background: eventModal.title.trim() ? COLORS.navy : '#D1D5DB', color: COLORS.bg,
              border: 'none', borderRadius: 10, padding: 12, fontWeight: 700,
            }}>Save</button>
          </div>
        </Modal>
      )}

      {unavailOpen && (
        <UnavailabilityModal employees={employees} nameById={nameById} onClose={() => setUnavailOpen(false)} onChanged={refresh} />
      )}

      {copyOpen && (
        <ScheduleCopyModal
          employees={employees}
          startMonth={view === 'month' ? monthBase : weekDates[3]}
          colorMap={colorMap}
          onClose={() => setCopyOpen(false)}
        />
      )}

      {customOpen && (
        <Modal title="Other time" onClose={() => setCustomOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 18 }}>
            <label><div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Start</div><TimeSelect12h value={customStart} onChange={setCustomStart} /></label>
            <label><div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>End</div><TimeSelect12h value={customEnd} onChange={setCustomEnd} /></label>
          </div>
          <button
            disabled={customEnd <= customStart}
            onClick={() => {
              setPresets((p) => (p.some(([a, b]) => a === customStart && b === customEnd) ? p : [...p, [customStart, customEnd]]))
              setBrush({ kind: 'shift', start: customStart, end: customEnd })
              setCustomOpen(false)
            }}
            style={{ width: '100%', background: customEnd > customStart ? COLORS.navy : '#D1D5DB', color: '#FFF', border: 'none', borderRadius: 10, padding: 12, fontWeight: 700 }}
          >Use this time</button>
        </Modal>
      )}

      {qfOpen && (
        <Modal title="Quick Fill Schedule" onClose={() => setQfOpen(false)}>
          <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 4, fontWeight: 700 }}>Employees</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <button onClick={() => setQfEmployeeIds(employees.map((e) => e.id))} style={{ background: 'transparent', border: 'none', color: COLORS.teal, fontSize: 12, fontWeight: 700, padding: 0 }}>Select all</button>
            <button onClick={() => setQfEmployeeIds([])} style={{ background: 'transparent', border: 'none', color: COLORS.textFaint, fontSize: 12, fontWeight: 700, padding: 0 }}>Clear</button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16, maxHeight: 140, overflowY: 'auto' }}>
            {employees.map((emp) => (
              <label key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
                <input type="checkbox" checked={qfEmployeeIds.includes(emp.id)} onChange={() => toggleQfEmployee(emp.id)} />
                {emp.name}
              </label>
            ))}
          </div>

          <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 8, fontWeight: 700 }}>Date range</div>
          <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
            <label style={{ flex: 1 }}>
              <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>From</div>
              <input type="date" lang="en-US" value={qfFrom} onChange={(e) => setQfFrom(e.target.value)} style={inputStyle} />
            </label>
            <label style={{ flex: 1 }}>
              <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>To</div>
              <input type="date" lang="en-US" value={qfTo} onChange={(e) => setQfTo(e.target.value)} style={inputStyle} />
            </label>
          </div>

          <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 8, fontWeight: 700 }}>Which days (tap to select)</div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
            {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((key, i) => (
              <button key={key} onClick={() => setQfDays((prev) => ({ ...prev, [key]: !prev[key] }))} style={{
                flex: 1, padding: '8px 0', borderRadius: 8, border: 'none', fontSize: 12, fontWeight: 700,
                background: qfDays[key] ? COLORS.navy : COLORS.bg, color: qfDays[key] ? COLORS.bg : COLORS.textFaint,
              }}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'][i]}</button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 20 }}>
            <label>
              <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Start</div>
              <TimeSelect12h value={qfStart} onChange={setQfStart} />
            </label>
            <label>
              <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>End</div>
              <TimeSelect12h value={qfEnd} onChange={setQfEnd} />
            </label>
          </div>

          {qfResult && <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.teal, marginBottom: 12 }}>{qfResult}</div>}

          <button onClick={applyQuickFill} disabled={qfApplying || qfEmployeeIds.length === 0} style={{
            width: '100%', background: qfEmployeeIds.length > 0 ? COLORS.amber : '#D1D5DB', color: COLORS.navy, border: 'none',
            borderRadius: 10, padding: 13, fontWeight: 800, fontSize: 15,
          }}>{qfApplying ? 'Applying…' : `Apply to ${qfEmployeeIds.length} employee${qfEmployeeIds.length === 1 ? '' : 's'}`}</button>
        </Modal>
      )}
    </div>
  )
}

// Month as a calendar (Mon–Sun rows) so the whole month fits on one screen.
// Each day lists every employee: tap a name line to fill / edit, tap the date for events.
function MonthCalendar({ gridRef, dates, employees, colorMap, shiftFor, blockedFor, eventsFor, unavailFor, onCell, onDate }) {
  const lead = (dates[0].getDay() + 6) % 7
  const cells = [...Array(lead).fill(null), ...dates]
  while (cells.length % 7) cells.push(null)
  const today = todayStr()
  return (
    <div ref={gridRef} style={{ background: COLORS.bg, padding: 4 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 700, color: COLORS.textMuted, padding: '2px 0' }}>{d}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />
          const dateStr = todayStr(d)
          const evs = eventsFor(dateStr)
          const holiday = evs.find((e) => e.type === 'holiday')
          const isToday = dateStr === today
          return (
            <div key={dateStr} style={{
              background: holiday ? `${COLORS.rust}10` : '#FFF', border: `1px solid ${isToday ? COLORS.navy : COLORS.cardLine}`,
              borderRadius: 8, padding: 3, minWidth: 0,
            }}>
              <button onClick={() => onDate(dateStr)} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%', background: 'transparent', border: 'none', padding: '1px 2px', minWidth: 0 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: isToday ? '#FFF' : COLORS.navy, background: isToday ? COLORS.navy : 'transparent', borderRadius: 999, minWidth: 18, textAlign: 'center' }}>{d.getDate()}</span>
                {evs[0] && <span style={{ fontSize: 10, fontWeight: 700, color: holiday ? COLORS.rust : COLORS.amber, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{evs[0].title}</span>}
              </button>
              {!holiday && employees.map((emp) => {
                const s = shiftFor(emp.id, dateStr)
                const off = blockedFor(emp.id, dateStr)
                const cant = unavailFor(emp.id, dateStr)
                return (
                  <button key={emp.id} onClick={() => onCell(emp, dateStr)} title={cant ? `${emp.name} — can't work: ${describeRule(cant)}` : emp.name} style={{
                    outline: s && cant ? `1.5px solid ${COLORS.rust}` : 'none',
                    display: 'flex', alignItems: 'center', gap: 4, width: '100%', border: 'none', borderRadius: 5, marginTop: 1,
                    padding: '2px 3px', minHeight: 18, background: s ? `${colorMap[emp.id]}1A` : 'transparent', minWidth: 0,
                  }}>
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: colorMap[emp.id], flexShrink: 0 }} />
                    <span className="mono" style={{
                      fontSize: 10.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      color: off ? COLORS.rust : s ? colorMap[emp.id] : cant ? `${COLORS.rust}99` : '#D1D5DB',
                      textDecoration: !off && !s && cant ? 'line-through' : 'none',
                    }}>
                      {off ? 'Off' : s ? `${s.is_lead ? '★' : ''}${shiftLabel(s.start_time, s.end_time)}` : emp.name.split(' ')[0]}
                    </span>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
        {employees.map((emp) => (
          <span key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: colorMap[emp.id] }} />{emp.name}
          </span>
        ))}
      </div>
    </div>
  )
}

// ---------- Hours (all employees) ----------
// ---------- "Can't work" list ----------
// An employee says they can't come on certain days for a stretch of time
// (e.g. Mondays and Wednesdays from Jan 5 to Feb 27, or every day of a trip).
// Saved here; the schedule then asks again before anyone is put on those days.
function UnavailabilityModal({ employees, nameById, onClose, onChanged }) {
  const [rules, setRules] = useState([])
  const [loading, setLoading] = useState(true)
  const [empId, setEmpId] = useState(employees[0]?.id || '')
  const [from, setFrom] = useState(todayStr())
  const [to, setTo] = useState(todayStr())
  const [days, setDays] = useState([])
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  const load = async () => {
    const { data } = await supabase.from('unavailability').select('*').gte('end_date', todayStr()).order('start_date')
    setRules(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  const toggleDay = (d) => setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]))
  const valid = empId && from && to && to >= from

  const save = async () => {
    if (!valid) return
    setSaving(true); setMsg('')
    const rule = { employee_id: empId, start_date: from, end_date: to, days, note: note.trim() || null }
    const { error } = await supabase.from('unavailability').insert(rule)
    if (error) { setSaving(false); setMsg('Could not save — please try again.'); return }
    await logAction('add_unavailability', empId, `${nameById[empId]} can't work ${describeRule(rule)}`)
    // Shifts already on the schedule for those days?
    const { data: existing } = await supabase.from('schedule').select('id, employee_id, date').eq('employee_id', empId).gte('date', from).lte('date', to)
    const clash = (existing || []).filter((x) => ruleCovers(rule, x.date)).sort((a, b) => a.date.localeCompare(b.date))
    let removed = 0
    if (clash.length > 0) {
      const ok = await askConfirm(`${nameById[empId]} is already on the schedule for ${clash.length === 1 ? 'this day' : `these ${clash.length} days`}:\n\n${conflictLines(clash, nameById)}\n\nTake ${clash.length === 1 ? 'it' : 'them'} off the schedule?`, { title: 'Already scheduled', confirmLabel: 'Remove shifts', cancelLabel: 'Keep them' })
      if (ok) {
        await supabase.from('schedule').delete().in('id', clash.map((x) => x.id))
        removed = clash.length
      }
    }
    setSaving(false)
    setDays([]); setNote('')
    setMsg(`Saved.${removed ? ` Removed ${removed} shift${removed === 1 ? '' : 's'}.` : clash.length ? ` ${clash.length} existing shift${clash.length === 1 ? ' is' : 's are'} still on — marked in red.` : ''}`)
    load(); onChanged()
  }

  const remove = async (rule) => {
    if (!(await askConfirm(`Delete "${nameById[rule.employee_id]} — ${describeRule(rule)}"?`, { title: "Delete can't-work days", confirmLabel: 'Delete' }))) return
    await supabase.from('unavailability').delete().eq('id', rule.id)
    await logAction('remove_unavailability', rule.employee_id, `Removed: ${nameById[rule.employee_id]} can't work ${describeRule(rule)}`)
    load(); onChanged()
  }

  const label = { fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }
  return (
    <Modal title="Can't work days" onClose={onClose} maxWidth={460}>
      <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 14 }}>
        When someone says they can't come on certain days, save it here. The schedule will ask again if you put them on one of those days.
      </div>

      <div style={{ background: COLORS.bg, borderRadius: 12, padding: 14, marginBottom: 18 }}>
        <label style={{ display: 'block', marginBottom: 10 }}>
          <div style={label}>Employee</div>
          <select value={empId} onChange={(e) => setEmpId(e.target.value)} style={{ ...inputStyle, background: '#FFF' }}>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
          <label style={{ flex: 1 }}><div style={label}>From</div><input type="date" lang="en-US" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} style={{ ...inputStyle, background: '#FFF' }} /></label>
          <label style={{ flex: 1 }}><div style={label}>To</div><input type="date" lang="en-US" value={to} min={from} onChange={(e) => setTo(e.target.value)} style={{ ...inputStyle, background: '#FFF' }} /></label>
        </div>
        <div style={label}>Which days? (none picked = every day)</div>
        <div style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const on = days.includes(d)
            return (
              <button key={d} onClick={() => toggleDay(d)} style={{
                flex: 1, padding: '8px 0', borderRadius: 8, border: `1px solid ${on ? COLORS.rust : COLORS.cardLine}`, fontSize: 12, fontWeight: 700,
                background: on ? COLORS.rust : '#FFF', color: on ? '#FFF' : COLORS.textMuted,
              }}>{DAYS[d]}</button>
            )
          })}
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (optional), e.g. exams" style={{ ...inputStyle, background: '#FFF', marginBottom: 12 }} />
        <button onClick={save} disabled={!valid || saving} style={{
          width: '100%', background: valid ? COLORS.navy : '#D1D5DB', color: COLORS.bg, border: 'none', borderRadius: 10, padding: 12, fontWeight: 700,
        }}>{saving ? 'Saving…' : 'Save'}</button>
        {msg && <div style={{ fontSize: 13, fontWeight: 700, color: msg.startsWith('Saved') ? COLORS.teal : COLORS.rust, marginTop: 10 }}>{msg}</div>}
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.textMuted, marginBottom: 8 }}>Saved (current and upcoming)</div>
      {loading ? <div style={{ color: COLORS.textFaint, fontSize: 13 }}>Loading…</div> : rules.length === 0 ? (
        <div style={{ color: COLORS.textFaint, fontSize: 13 }}>Nothing saved yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rules.map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: '8px 10px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{nameById[r.employee_id] || 'Employee'}</div>
                <div style={{ fontSize: 12.5, color: COLORS.textMuted }}>{describeRule(r)}</div>
              </div>
              <button onClick={() => remove(r)} title="Delete" style={{ background: 'transparent', border: 'none', color: COLORS.rust, padding: 4 }}><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}

// ---------- Copy schedule for an email ----------
// Always a whole month (the month on screen; in week view, that week's month).
function ScheduleCopyModal({ employees, startMonth, colorMap, onClose }) {
  const [mode, setMode] = useState('day')
  const [copied, setCopied] = useState('')
  const [ym, setYm] = useState({ y: startMonth.getFullYear(), m: startMonth.getMonth() })
  const [data, setData] = useState(null) // { shifts, events }
  const imgRef = useRef(null)
  const [imgBusy, setImgBusy] = useState(false)
  const [preview, setPreview] = useState(null) // { blob, url, base64 }
  const withEmail = employees.filter((e) => (e.email || '').trim())
  const [sendTo, setSendTo] = useState(() => withEmail.map((e) => e.id))
  const [sendCopy, setSendCopy] = useState(true)
  const [sending, setSending] = useState('') // '' | 'all' | employee id
  const [sendMsg, setSendMsg] = useState('')
  const dates = useMemo(() => getMonthDates(ym.y, ym.m).map((d) => todayStr(d)), [ym])
  const periodLabel = new Date(ym.y, ym.m, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const shiftFor = (empId, d) => data?.shifts.find((x) => x.employee_id === empId && x.date === d)
  const eventsFor = (d) => (data?.events || []).filter((e) => e.date === d)
  const moveMonth = (n) => setYm(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() } })
  const timeText = (s) => `${formatTime12h(s.start_time)} – ${formatTime12h(s.end_time)}${s.is_lead ? ' (lead)' : ''}`

  // [{ heading, lines: [text] }] — empty days/people are left out.
  const buildSections = (mode) => {
    if (mode === 'day') {
      return dates.map((d) => {
        const evs = eventsFor(d)
        const holiday = evs.find((e) => e.type === 'holiday')
        const lines = holiday ? [] : employees.map((emp) => { const s = shiftFor(emp.id, d); return s ? `${emp.name}: ${timeText(s)}` : null }).filter(Boolean)
        const notes = evs.map((e) => `${e.type === 'holiday' ? 'Closed' : 'Note'}: ${e.title}${e.note ? ` (${e.note})` : ''}`)
        return { heading: fmtDayDate(d), lines: [...notes, ...lines] }
      }).filter((x) => x.lines.length > 0)
    }
    return employees.map((emp) => ({
      heading: emp.name,
      lines: dates.map((d) => { const s = shiftFor(emp.id, d); return s ? `${fmtDayDate(d)}: ${timeText(s)}` : null }).filter(Boolean),
    })).filter((x) => x.lines.length > 0)
  }
  const sections = buildSections(mode)

  const intro = `Hi team,\n\nHere is the schedule for ${periodLabel}.`
  const outro = `Please let me know as soon as possible if you can't make a shift.\n\nThank you,\nMaster Daisy`
  const buildText = (secs) => `${intro}\n\n${secs.map((x) => `${x.heading}\n${x.lines.map((l) => `  • ${l}`).join('\n')}`).join('\n\n')}\n\n${outro}`
  const builtText = buildText(sections)
  const [text, setText] = useState('')
  const switchMode = (k) => { setMode(k); setText(buildText(buildSections(k))) }
  useEffect(() => {
    let live = true
    setData(null)
    ;(async () => {
      const from = dates[0]; const to = dates[dates.length - 1]
      const [a, b] = await Promise.all([
        supabase.from('schedule').select('*').gte('date', from).lte('date', to),
        supabase.from('schedule_events').select('*').gte('date', from).lte('date', to),
      ])
      if (live) setData({ shifts: a.data || [], events: b.data || [] })
    })()
    return () => { live = false }
  }, [dates])
  useEffect(() => { if (data) setText(builtText) }, [data])

  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const tableHtml = () => {
    const cell = 'border:1px solid #ddd;padding:6px 10px;font-family:Arial,sans-serif;font-size:14px;vertical-align:top;text-align:left'
    const rows = sections.map((x) => `<tr><th style="${cell};background:#f5f3ee;white-space:nowrap">${esc(x.heading)}</th><td style="${cell}">${x.lines.map(esc).join('<br>')}</td></tr>`).join('')
    const para = (t) => `<p style="font-family:Arial,sans-serif;font-size:14px">${esc(t).replace(/\n/g, '<br>')}</p>`
    return `${para(intro)}<table style="border-collapse:collapse">${rows}</table>${para(outro)}`
  }

  const writeClipboard = async (plain, html) => {
    try {
      if (html && window.ClipboardItem) {
        await navigator.clipboard.write([new window.ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
      } else {
        await navigator.clipboard.writeText(plain)
      }
    } catch {
      const ta = document.createElement('textarea'); ta.value = plain; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
    }
  }
  const copy = async (kind) => {
    if (kind === 'table') await writeClipboard(builtText, tableHtml())
    else await writeClipboard(text)
    setCopied(kind); setTimeout(() => setCopied(''), 1800)
  }

  const makePng = async () => {
    if (preview) return preview.blob
    const canvas = await html2canvas(imgRef.current, { backgroundColor: '#FFFFFF', scale: 2 })
    return new Promise((res) => canvas.toBlob(res, 'image/png'))
  }
  // Draw the picture once the month has loaded, so it can be shown here.
  useEffect(() => {
    if (!data) return undefined
    let live = true; let url = null
    setPreview(null)
    const t = setTimeout(async () => {
      const canvas = await html2canvas(imgRef.current, { backgroundColor: '#FFFFFF', scale: 2 })
      const base64 = canvas.toDataURL('image/png').split(',')[1]
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
      if (!live || !blob) return
      url = URL.createObjectURL(blob)
      setPreview({ blob, url, base64 })
    }, 80)
    return () => { live = false; clearTimeout(t); if (url) URL.revokeObjectURL(url) }
  }, [data])

  // Email the picture: one email per person (addresses aren't shared).
  const sendEmail = async (ids, key) => {
    if (!preview || ids.length === 0) return
    const people = withEmail.filter((e) => ids.includes(e.id))
    setSending(key); setSendMsg('')
    try {
      let to = people.map((e) => e.email.trim().toLowerCase())
      if (sendCopy) {
        const { data: settings } = await supabase.from('admin_settings').select('notify_email').eq('id', 1).single()
        if (settings?.notify_email) to.push(settings.notify_email.trim().toLowerCase())
      }
      to = [...new Set(to)]
      const { error } = await emailScheduleImage(
        to,
        `Staff schedule for ${periodLabel}`,
        `Hi ${people.length === 1 ? people[0].name.split(' ')[0] : 'team'},\n\nAttached is the staff schedule for ${periodLabel}.\n\nPlease let me know as soon as possible if you can't make a shift.\n\nThank you,\nMaster Daisy`,
        `schedule-${periodLabel.replace(' ', '-')}.png`,
        preview.base64,
      )
      if (error) throw error
      await logAction('email_schedule', people.length === 1 ? people[0].id : null, `Emailed the ${periodLabel} schedule picture to ${people.map((e) => e.name).join(', ')}`)
      setSendMsg(`Sent to ${people.length === 1 ? people[0].name : `${people.length} employees`}${sendCopy ? ' (copy to you)' : ''}.`)
    } catch {
      setSendMsg('Could not send. Please try again.')
    }
    setSending('')
  }

  const copyImage = async () => {
    setImgBusy(true)
    try {
      // Safari wants the ClipboardItem made right away, with the picture still being drawn.
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': makePng() })])
      setCopied('image'); setTimeout(() => setCopied(''), 1800)
    } catch {
      await downloadImage()
    }
    setImgBusy(false)
  }
  const downloadImage = async () => {
    setImgBusy(true)
    const blob = await makePng()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `schedule-${periodLabel.replace(' ', '-')}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    setImgBusy(false)
  }

  const emails = employees.map((e) => (e.email || '').trim()).filter(Boolean)
  const mailHref = `mailto:?${emails.length ? `bcc=${encodeURIComponent(emails.join(','))}&` : ''}subject=${encodeURIComponent(`Schedule for ${periodLabel}`)}&body=${encodeURIComponent(text)}`
  const btn = { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10, padding: 11, fontWeight: 700, fontSize: 13.5 }

  return (
    <Modal title="Copy month schedule for email" onClose={onClose} maxWidth={560}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 12 }}>
        <button onClick={() => moveMonth(-1)} style={navBtnStyle}><ChevronLeft size={18} /></button>
        <div style={{ fontSize: 16, fontWeight: 800, minWidth: 150, textAlign: 'center' }}>{periodLabel}</div>
        <button onClick={() => moveMonth(1)} style={navBtnStyle}><ChevronRight size={18} /></button>
      </div>
      <div style={{ border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, background: COLORS.bg, padding: 6, marginBottom: 10, minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {preview
          ? <img src={preview.url} alt={`Staff schedule for ${periodLabel}`} style={{ maxWidth: '100%', maxHeight: 420, borderRadius: 6, display: 'block' }} />
          : <span style={{ color: COLORS.textFaint, fontSize: 13 }}>Making the picture…</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
        <button onClick={copyImage} disabled={!data || imgBusy} style={{ ...btn, background: COLORS.navy, color: COLORS.bg, border: 'none' }}>
          {copied === 'image' ? <CheckIcon size={15} /> : <Copy size={15} />} {copied === 'image' ? 'Copied — paste in email' : imgBusy ? 'Making…' : 'Copy image'}
        </button>
        <button onClick={downloadImage} disabled={!data || imgBusy} style={{ ...btn, background: '#FFF', color: COLORS.navy, border: `1px solid ${COLORS.cardLine}` }}>
          <Download size={15} /> Save image
        </button>
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.textMuted, marginBottom: 6 }}>Email the picture</div>
      {withEmail.length === 0 ? (
        <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 18 }}>No employee emails on file yet — add them in Employees.</div>
      ) : (
        <div style={{ border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 10, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <button onClick={() => setSendTo(withEmail.map((e) => e.id))} style={{ background: 'transparent', border: 'none', color: COLORS.teal, fontSize: 12, fontWeight: 700, padding: 0 }}>Select all</button>
            <button onClick={() => setSendTo([])} style={{ background: 'transparent', border: 'none', color: COLORS.textFaint, fontSize: 12, fontWeight: 700, padding: 0 }}>Clear</button>
          </div>
          {withEmail.map((emp) => (
            <div key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderTop: `1px solid ${COLORS.cardLine}` }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, cursor: 'pointer' }}>
                <input type="checkbox" checked={sendTo.includes(emp.id)} onChange={() => setSendTo((p) => (p.includes(emp.id) ? p.filter((x) => x !== emp.id) : [...p, emp.id]))} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>{emp.name}</span>
                <span style={{ fontSize: 12, color: COLORS.textFaint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{emp.email}</span>
              </label>
              <button onClick={() => sendEmail([emp.id], emp.id)} disabled={!preview || !!sending} style={{
                background: '#FFF', color: COLORS.navy, border: `1px solid ${COLORS.cardLine}`, borderRadius: 8, padding: '5px 10px', fontSize: 12.5, fontWeight: 700,
                opacity: !preview || sending ? 0.5 : 1,
              }}>{sending === emp.id ? 'Sending…' : 'Send'}</button>
            </div>
          ))}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: COLORS.textMuted, margin: '8px 0 10px' }}>
            <input type="checkbox" checked={sendCopy} onChange={(e) => setSendCopy(e.target.checked)} /> Send me a copy too
          </label>
          <button onClick={() => sendEmail(sendTo, 'all')} disabled={!preview || !!sending || sendTo.length === 0} style={{
            ...btn, width: '100%', background: sendTo.length && preview ? COLORS.amber : '#D1D5DB', color: COLORS.navy, border: 'none',
          }}>
            <Mail size={15} /> {sending === 'all' ? 'Sending…' : `Send to ${sendTo.length} selected`}
          </button>
          {sendMsg && <div style={{ fontSize: 13, fontWeight: 700, color: sendMsg.startsWith('Sent') ? COLORS.teal : COLORS.rust, marginTop: 8 }}>{sendMsg}</div>}
          <div style={{ fontSize: 11.5, color: COLORS.textFaint, marginTop: 6 }}>Each person gets their own email, so no one sees the other addresses.</div>
        </div>
      )}
      {/* The picture itself (drawn off-screen). */}
      <div style={{ position: 'fixed', left: -10000, top: 0 }}>
        <ScheduleImage innerRef={imgRef} ym={ym} periodLabel={periodLabel} employees={employees} colorMap={colorMap} shiftFor={shiftFor} eventsFor={eventsFor} />
      </div>

      <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.textMuted, marginBottom: 6 }}>Or copy as text</div>
      <div style={{ display: 'flex', background: COLORS.bg, borderRadius: 10, padding: 3, marginBottom: 12 }}>
        {[['day', 'By day'], ['person', 'By person']].map(([k, l]) => (
          <button key={k} onClick={() => switchMode(k)} style={{
            flex: 1, background: mode === k ? COLORS.navy : 'transparent', color: mode === k ? COLORS.bg : COLORS.textMuted,
            border: 'none', borderRadius: 7, padding: '7px 0', fontSize: 13, fontWeight: 700,
          }}>{l}</button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>You can edit the text before copying.</div>
      <textarea value={data ? text : 'Loading…'} readOnly={!data} onChange={(e) => setText(e.target.value)} rows={14} style={{ ...inputStyle, fontSize: 13.5, lineHeight: 1.5, resize: 'vertical', fontFamily: 'inherit', marginBottom: 12 }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => copy('text')} style={{ ...btn, background: COLORS.navy, color: COLORS.bg, border: 'none' }}>
          {copied === 'text' ? <CheckIcon size={15} /> : <Copy size={15} />} {copied === 'text' ? 'Copied' : 'Copy text'}
        </button>
        <button onClick={() => copy('table')} title="Pastes as a neat table in Gmail / Outlook (your edits above are not included)" style={{ ...btn, background: '#FFF', color: COLORS.navy, border: `1px solid ${COLORS.cardLine}` }}>
          {copied === 'table' ? <CheckIcon size={15} /> : <Copy size={15} />} {copied === 'table' ? 'Copied' : 'Copy as table'}
        </button>
        <a href={mailHref} style={{ ...btn, background: '#FFF', color: COLORS.navy, border: `1px solid ${COLORS.cardLine}`, textDecoration: 'none' }}>
          <Mail size={15} /> Open email
        </a>
      </div>
      <div style={{ fontSize: 12, color: COLORS.textFaint, marginTop: 8 }}>
        "Open email" starts a new email with the text, {emails.length ? `addressed (BCC) to ${emails.length} employee${emails.length === 1 ? '' : 's'}` : 'no employee emails on file yet'}.
      </div>
    </Modal>
  )
}

// The month as a calendar picture for staff (email / print): Mon–Sat weeks
// (Sunday only if someone works then), one line per person per day.
// Black and white with orange only as a small accent; no "Can't" marks.
const imgTime = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)}${h < 12 ? 'am' : ''}`
}
function ScheduleImage({ innerRef, ym, periodLabel, employees, colorMap, shiftFor, eventsFor }) {
  const ORANGE = '#E8871E'
  const INK = '#111111'
  const LINE = '#E4E4E4'
  const days = getMonthDates(ym.y, ym.m)
  const people = employees.filter((emp) => days.some((d) => shiftFor(emp.id, todayStr(d))))
  const useSunday = days.some((d) => d.getDay() === 0 && people.some((emp) => shiftFor(emp.id, todayStr(d))))
  const cols = useSunday ? [1, 2, 3, 4, 5, 6, 0] : [1, 2, 3, 4, 5, 6]
  const colName = { 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' }
  // Build week rows (Mon-first).
  const weeks = []
  let week = null
  days.forEach((d) => {
    const dow = d.getDay()
    if (!week || dow === 1) { week = {}; weeks.push(week) }
    week[dow] = d
  })
  const visibleWeeks = weeks.filter((w) => cols.some((c) => w[c]))
  const firstName = (emp) => {
    const f = emp.name.split(' ')[0]
    return people.filter((p) => p.name.split(' ')[0] === f).length > 1 ? emp.name : f
  }
  const anyLead = people.some((emp) => days.some((d) => shiftFor(emp.id, todayStr(d))?.is_lead))
  const font = "'Helvetica Neue', Helvetica, Arial, sans-serif"
  return (
    <div ref={innerRef} style={{ background: '#FFF', width: cols.length === 7 ? 1060 : 920, padding: '30px 32px 26px', fontFamily: font, color: INK }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
        <img src={logoMark} alt="" style={{ width: 46, height: 46, objectFit: 'contain' }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2.2, color: ORANGE, textTransform: 'uppercase' }}>Staff Schedule</div>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: -0.5, lineHeight: 1.1 }}>{periodLabel}</div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 12, color: '#666', lineHeight: 1.5 }}>
          Champion Hankook Taekwondo<br />Millbourne Market Mall
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols.length}, 1fr)`, borderTop: `2px solid ${INK}` }}>
        {cols.map((c) => (
          <div key={c} style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: '#555', padding: '8px 10px', borderBottom: `1px solid ${LINE}` }}>{colName[c]}</div>
        ))}
        {visibleWeeks.map((w, wi) => cols.map((c) => {
          const d = w[c]
          const cellStyle = { minHeight: 92, padding: '8px 10px 10px', borderBottom: `1px solid ${LINE}`, borderRight: c === cols[cols.length - 1] ? 'none' : `1px solid ${LINE}` }
          if (!d) return <div key={`${wi}-${c}`} style={{ ...cellStyle, background: '#FAFAFA' }} />
          const ds = todayStr(d)
          const evs = eventsFor(ds)
          const holiday = evs.find((e) => e.type === 'holiday')
          const ev = evs.find((e) => e.type !== 'holiday')
          const lines = holiday ? [] : people.map((emp) => ({ emp, s: shiftFor(emp.id, ds) })).filter((x) => x.s)
          return (
            <div key={ds} style={{ ...cellStyle, background: holiday ? '#F3F3F3' : '#FFF' }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6, color: holiday ? '#999' : INK }}>{d.getDate()}</div>
              {holiday && (
                <>
                  <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.5, color: '#777' }}>CLOSED</div>
                  <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{holiday.title}</div>
                </>
              )}
              {ev && <div style={{ fontSize: 11.5, fontWeight: 700, color: ORANGE, marginBottom: 5 }}>{ev.title}</div>}
              {lines.map(({ emp, s }) => (
                <div key={emp.id} style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 12.5, lineHeight: 1.25, marginBottom: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 999, background: colorMap?.[emp.id] || '#999', flexShrink: 0, transform: 'translateY(-1px)' }} />
                  <span style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{firstName(emp)}{s.is_lead && <span style={{ color: ORANGE }}> ★</span>}</span>
                  <span style={{ color: '#555', whiteSpace: 'nowrap', marginLeft: 'auto' }}>{imgTime(s.start_time)}–{imgTime(s.end_time)}</span>
                </div>
              ))}
            </div>
          )
        }))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', marginTop: 14, fontSize: 12, color: '#444' }}>
        {people.map((emp) => (
          <span key={emp.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: colorMap?.[emp.id] || '#999' }} />{emp.name}
          </span>
        ))}
        {anyLead && <span><span style={{ color: ORANGE }}>★</span> Class lead</span>}
        <span style={{ marginLeft: 'auto', color: '#888' }}>Times are PM unless marked am</span>
      </div>
    </div>
  )
}

function HoursTab({ employees }) {
  const [monthOffset, setMonthOffset] = useState(0)
  const [who, setWho] = useState('all')
  const [entries, setEntries] = useState([])
  const [payDays, setPayDays] = useState([]) // hours set or added by hand in Pay Hours
  const [scheduleMap, setScheduleMap] = useState({})
  const [loading, setLoading] = useState(true)
  const [editingEntry, setEditingEntry] = useState(null)

  const base = nowEdm(); base.setDate(1); base.setMonth(base.getMonth() + monthOffset)
  const year = base.getFullYear(); const month = base.getMonth()
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])
  const colorById = useMemo(() => Object.fromEntries(employees.map((e, i) => [e.id, colorForIndex(i)])), [employees])

  const dateRange = () => {
    const from = `${year}-${pad(month + 1)}-01`
    const lastDay = new Date(year, month + 1, 0).getDate()
    const to = `${year}-${pad(month + 1)}-${pad(lastDay)}`
    return { from, to }
  }

  const refresh = async () => {
    setLoading(true)
    const { from, to } = dateRange()
    let query = supabase.from('entries').select('*').gte('date', from).lte('date', to).order('date').order('clock_in')
    if (who !== 'all') query = query.eq('employee_id', who)
    let scheduleQuery = supabase.from('schedule').select('*').gte('date', from).lte('date', to)
    if (who !== 'all') scheduleQuery = scheduleQuery.eq('employee_id', who)
    let payQuery = supabase.from('staff_clock_pay_days').select('*').gte('date', from).lte('date', to)
    if (who !== 'all') payQuery = payQuery.eq('employee_id', who)
    const [entriesRes, scheduleRes, payRes] = await Promise.all([query, scheduleQuery, payQuery])
    setEntries(entriesRes.data || [])
    setPayDays(payRes.data || [])
    const map = {}
    ;(scheduleRes.data || []).forEach((s) => { map[`${s.employee_id}_${s.date}`] = s })
    setScheduleMap(map)
    setLoading(false)
  }
  useEffect(() => { refresh() }, [year, month, who])

  // Days with hand-entered time and no clock record (events, meetings…) show as their own rows;
  // on days with clock records, the hand-set pay hours show under that day's entry.
  const clockedKeys = new Set(entries.map((e) => `${e.employee_id}_${e.date}`))
  const payByKey = Object.fromEntries(payDays.map((p) => [`${p.employee_id}_${p.date}`, p]))
  const addedRows = payDays.filter((p) => !clockedKeys.has(`${p.employee_id}_${p.date}`) && Number(p.minutes) > 0)
  const shownPayNote = new Set()
  const items = [
    ...entries.map((e) => ({ kind: 'entry', e, date: e.date, sort: e.clock_in })),
    ...addedRows.map((p) => ({ kind: 'added', p, date: p.date, sort: `${p.date}T23:59` })),
  ].sort((a, b) => (a.date === b.date ? String(a.sort).localeCompare(String(b.sort)) : a.date.localeCompare(b.date)))
  const addedMins = addedRows.reduce((sum, p) => sum + Number(p.minutes), 0)
  const totalMins = entries.reduce((sum, e) => e.clock_out ? sum + minutesBetween(e.clock_in, e.clock_out) : sum, 0) + addedMins

  const exportToExcel = () => {
    const rows = entries.map((e) => {
      const mins = e.clock_out ? minutesBetween(e.clock_in, e.clock_out) : null
      const lateMins = getLateMinutes(e.clock_in, scheduleMap[`${e.employee_id}_${e.date}`]?.start_time, e.date)
      const overtimeMins = mins !== null ? getOvertimeMinutes(mins) : 0
      const ci = toEdm(e.clock_in)
      const co = e.clock_out ? toEdm(e.clock_out) : null
      return {
        Employee: nameById[e.employee_id] || 'Unknown',
        Date: e.date,
        'Clock In': `${pad(ci.getHours())}:${pad(ci.getMinutes())}`,
        'Clock Out': co ? `${pad(co.getHours())}:${pad(co.getMinutes())}` : 'In progress',
        'Hours Worked': mins !== null ? (mins / 60).toFixed(2) : '',
        'Late (min)': lateMins || '',
        'Overtime (min)': overtimeMins || '',
        Note: payByKey[`${e.employee_id}_${e.date}`] ? `Pay hours set by hand: ${(Number(payByKey[`${e.employee_id}_${e.date}`].minutes) / 60).toFixed(2)}${payByKey[`${e.employee_id}_${e.date}`].note ? ` (${payByKey[`${e.employee_id}_${e.date}`].note})` : ''}` : '',
      }
    })
    addedRows.forEach((p) => rows.push({
      Employee: nameById[p.employee_id] || 'Unknown', Date: p.date, 'Clock In': '', 'Clock Out': '',
      'Hours Worked': (Number(p.minutes) / 60).toFixed(2), 'Late (min)': '', 'Overtime (min)': '', Note: `Added by hand${p.note ? `: ${p.note}` : ''}`,
    }))
    rows.sort((a, b) => a.Date.localeCompare(b.Date))
    const ws = XLSX.utils.json_to_sheet(rows)
    ws['!cols'] = [{ wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 13 }, { wch: 11 }, { wch: 14 }, { wch: 40 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Hours')
    const monthLabel = base.toLocaleString('en-US', { month: 'short' })
    const who_label = who === 'all' ? 'all-employees' : (nameById[who] || 'employee').replace(/\s+/g, '-')
    XLSX.writeFile(wb, `attendance-${who_label}-${monthLabel}-${year}.xlsx`)
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button onClick={() => setMonthOffset((m) => m - 1)} style={navBtnStyle}><ChevronLeft size={18} /></button>
          <div style={{ fontSize: 18, fontWeight: 800, minWidth: 140, textAlign: 'center' }}>{base.toLocaleString('en-US', { month: 'long' })} {year}</div>
          <button onClick={() => setMonthOffset((m) => m + 1)} style={navBtnStyle}><ChevronRight size={18} /></button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select value={who} onChange={(e) => setWho(e.target.value)} style={{ padding: '10px 14px', borderRadius: 10, border: `1px solid ${COLORS.inputLine}`, fontWeight: 600, background: '#FFF' }}>
            <option value="all">All Employees</option>
            {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
          </select>
          <button onClick={exportToExcel} disabled={items.length === 0} style={{
            display: 'flex', alignItems: 'center', gap: 7, background: COLORS.teal, color: '#FFF', border: 'none',
            borderRadius: 10, padding: '10px 16px', fontWeight: 700, fontSize: 14, opacity: items.length === 0 ? 0.5 : 1,
          }}>
            <Download size={16} /> Export Excel
          </button>
        </div>
      </div>

      <div style={{ background: COLORS.navy, color: COLORS.bg, borderRadius: 16, padding: '20px 24px', marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 12, color: COLORS.textFaint, fontWeight: 600, marginBottom: 4 }}>Total hours</div>
          <div className="mono" style={{ fontSize: 30, fontWeight: 700, color: COLORS.amber }}>{fmtHM(totalMins)}</div>
          {addedMins > 0 && <div style={{ fontSize: 12, color: COLORS.textFaint, marginTop: 2 }}>incl. {fmtHM(addedMins)} added by hand</div>}
        </div>
        <BarChart3 size={32} color={COLORS.teal} />
      </div>

      {loading ? <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div> : items.length === 0 ? (
        <div style={{ color: COLORS.textFaint, fontSize: 14, textAlign: 'center', padding: 40 }}>No records this month.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((it) => {
            if (it.kind === 'added') {
              const p = it.p
              const d = parseLocalDate(p.date)
              return (
                <div key={`add-${p.employee_id}-${p.date}`} style={{ background: '#FFF', border: `1px dashed ${COLORS.teal}88`, borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: colorById[p.employee_id] }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {DAYS[d.getDay()]}, {d.getMonth() + 1}/{d.getDate()} {who === 'all' ? `· ${nameById[p.employee_id] || 'Unknown'}` : ''}
                        <Badge color={COLORS.teal}>Added by you</Badge>
                      </div>
                      <div style={{ fontSize: 12, color: COLORS.textFaint }}>{p.note || 'Added time'} · no clock-in · change it in Pay Hours</div>
                    </div>
                  </div>
                  <div className="mono" style={{ fontWeight: 700, fontSize: 15, color: COLORS.navy }}>{fmtHM(Number(p.minutes))}</div>
                </div>
              )
            }
            const e = it.e
            const pk = `${e.employee_id}_${e.date}`
            const payNote = payByKey[pk] && !shownPayNote.has(pk) ? payByKey[pk] : null
            if (payNote) shownPayNote.add(pk)
            const d = parseLocalDate(e.date)
            const mins = e.clock_out ? minutesBetween(e.clock_in, e.clock_out) : null
            const lateMins = getLateMinutes(e.clock_in, scheduleMap[`${e.employee_id}_${e.date}`]?.start_time, e.date)
            const overtimeMins = mins !== null ? getOvertimeMinutes(mins) : 0
            return (
              <div key={e.id} style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: colorById[e.employee_id] }} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {DAYS[d.getDay()]}, {d.getMonth() + 1}/{d.getDate()} {who === 'all' ? `· ${nameById[e.employee_id] || 'Unknown'}` : ''}
                      {!e.clock_out && <Badge color={COLORS.rust}>Missing clock-out</Badge>}
                      {lateMins > 0 && <Badge color={COLORS.rust}>Late {fmtHM(lateMins)}</Badge>}
                      {overtimeMins > 0 && <Badge color={COLORS.amber}>Overtime {fmtHM(overtimeMins)}</Badge>}
                      {e.edited_by_admin && <EditedTag />}
                    </div>
                    <div className="mono" style={{ fontSize: 12, color: COLORS.textFaint }}>
                      {formatClockTime(toEdm(e.clock_in))} – {e.clock_out ? formatClockTime(toEdm(e.clock_out)) : 'in progress'}
                    </div>
                    {payNote && (
                      <div style={{ fontSize: 12, color: COLORS.teal, fontWeight: 600, marginTop: 2 }}>
                        Pay hours set by you: {fmtHM(Number(payNote.minutes))}{payNote.note ? ` · ${payNote.note}` : ''}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="mono" style={{ fontWeight: 700, fontSize: 15, color: mins === null ? COLORS.teal : COLORS.navy }}>
                    {mins === null ? 'In progress' : fmtHM(mins)}
                  </div>
                  <button onClick={() => setEditingEntry(e)} style={{
                    background: COLORS.bg, border: `1px solid ${COLORS.inputLine}`, borderRadius: 8, padding: 8, display: 'flex',
                  }}><Pencil size={14} color={COLORS.textMuted} /></button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {editingEntry && (
        <FixEntryModal
          entry={editingEntry}
          employeeName={nameById[editingEntry.employee_id] || 'Unknown'}
          onClose={() => setEditingEntry(null)}
          onDone={() => { setEditingEntry(null); refresh() }}
        />
      )}
    </div>
  )
}

// Lets the admin correct a clock in/out time, most often when someone forgot to clock out.
// Every save/delete writes an audit log entry so there's a record of who changed what.
function FixEntryModal({ entry, employeeName, onClose, onDone }) {
  const [clockIn, setClockIn] = useState(isoToLocalInput(entry.clock_in))
  const [clockOut, setClockOut] = useState(isoToLocalInput(entry.clock_out))
  const [saving, setSaving] = useState(false)

  const fmtOld = (iso) => iso ? isoToLocalInput(iso).replace('T', ' ') : 'blank'
  const [saveError, setSaveError] = useState('')

  const save = async () => {
    setSaving(true)
    setSaveError('')
    const oldIn = fmtOld(entry.clock_in)
    const oldOut = fmtOld(entry.clock_out)
    const newInIso = localInputToIso(clockIn)
    const newOutIso = clockOut ? localInputToIso(clockOut) : null
    const newDate = clockIn.split('T')[0] // keep "date" in sync with the (possibly edited) clock-in day — this was the bug
    const { error } = await supabase.from('entries').update({ clock_in: newInIso, clock_out: newOutIso, date: newDate, edited_by_admin: true }).eq('id', entry.id)
    if (error) {
      setSaving(false)
      setSaveError(`Could not save: ${error.message}`)
      return
    }
    await logAction(
      'edit_entry',
      entry.employee_id,
      `${employeeName} — ${entry.date}${newDate !== entry.date ? ` → ${newDate}` : ''}: clock-in ${oldIn} → ${clockIn.replace('T', ' ')}, clock-out ${oldOut} → ${clockOut ? clockOut.replace('T', ' ') : 'blank'}`
    )
    setSaving(false)
    onDone()
  }

  const remove = async () => {
    if (!confirm('Delete this entry entirely?')) return
    setSaveError('')
    const { error } = await supabase.from('entries').delete().eq('id', entry.id)
    if (error) { setSaveError(`Could not delete: ${error.message}`); return }
    await logAction('delete_entry', entry.employee_id, `${employeeName} — ${entry.date}: entry deleted (was ${fmtOld(entry.clock_in)} – ${fmtOld(entry.clock_out)})`)
    onDone()
  }

  return (
    <Modal title={`Fix entry · ${employeeName}`} onClose={onClose}>
      <label>
        <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Clock in (Edmonton time)</div>
        <input type="datetime-local" lang="en-US" value={clockIn} onChange={(e) => setClockIn(e.target.value)} style={{ ...inputStyle, marginBottom: 14 }} />
      </label>
      <label>
        <div style={{ fontSize: 12, color: COLORS.textMuted, marginBottom: 4 }}>Clock out (Edmonton time — leave blank if still working)</div>
        <input type="datetime-local" lang="en-US" value={clockOut} onChange={(e) => setClockOut(e.target.value)} style={{ ...inputStyle, marginBottom: 18 }} />
      </label>
      {saveError && <div style={{ background: `${COLORS.rust}14`, color: COLORS.rust, borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 700, marginBottom: 14 }}>{saveError}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={onClose} style={{ flex: 1, background: COLORS.bg, color: COLORS.textMuted, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Close</button>
        <button onClick={remove} style={{ flex: 1, background: COLORS.bg, color: COLORS.rust, border: `1px solid ${COLORS.cardLine}`, borderRadius: 10, padding: 12, fontWeight: 700 }}>Delete</button>
        <button onClick={save} disabled={saving} style={{ flex: 1, background: COLORS.navy, color: COLORS.bg, border: 'none', borderRadius: 10, padding: 12, fontWeight: 700 }}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </Modal>
  )
}

// ---------- Alerts (late / missing clock-out / overtime, last 14 days) ----------
function AlertsTab({ employees }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingEntry, setEditingEntry] = useState(null)
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  const refresh = async () => {
    setLoading(true)
    const to = nowEdm()
    const from = nowEdm(); from.setDate(from.getDate() - 14)
    const fromStr = todayStr(from); const toStr = todayStr(to)
    const [entriesRes, scheduleRes] = await Promise.all([
      supabase.from('entries').select('*').gte('date', fromStr).lte('date', toStr).order('date', { ascending: false }),
      supabase.from('schedule').select('*').gte('date', fromStr).lte('date', toStr),
    ])
    const scheduleMap = {}
    ;(scheduleRes.data || []).forEach((s) => { scheduleMap[`${s.employee_id}_${s.date}`] = s })

    const flagged = []
    ;(entriesRes.data || []).forEach((e) => {
      const mins = e.clock_out ? minutesBetween(e.clock_in, e.clock_out) : null
      const hoursOpen = !e.clock_out ? minutesBetween(e.clock_in, new Date().toISOString()) / 60 : 0
      const lateMins = getLateMinutes(e.clock_in, scheduleMap[`${e.employee_id}_${e.date}`]?.start_time, e.date)
      const overtimeMins = mins !== null ? getOvertimeMinutes(mins) : 0

      if (!e.clock_out && (e.date !== todayStr() || hoursOpen > 12)) {
        flagged.push({ entry: e, type: 'missing', label: 'Missing clock-out', color: COLORS.rust })
      }
      if (lateMins > 0) {
        flagged.push({ entry: e, type: 'late', label: `Late ${fmtHM(lateMins)}`, color: COLORS.rust })
      }
      if (overtimeMins > 0) {
        flagged.push({ entry: e, type: 'overtime', label: `Overtime ${fmtHM(overtimeMins)}`, color: COLORS.amber })
      }
    })
    setItems(flagged)
    setLoading(false)
  }
  useEffect(() => { refresh() }, [employees.length])

  if (loading) return <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div>

  return (
    <div>
      <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 16 }}>Last 14 days · late arrivals, missing clock-outs, and overtime shifts</div>
      {items.length === 0 ? (
        <div style={{ textAlign: 'center', color: COLORS.textFaint, padding: 40 }}>
          <Bell size={28} style={{ marginBottom: 8, opacity: 0.4 }} />
          <div>Nothing to flag right now.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((item, i) => {
            const d = parseLocalDate(item.entry.date)
            return (
              <div key={`${item.entry.id}-${item.type}`} style={{
                background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '12px 16px',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
              }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{nameById[item.entry.employee_id] || 'Unknown'} · {DAYS[d.getDay()]} {d.getMonth() + 1}/{d.getDate()}</div>
                  <Badge color={item.color}>{item.label}</Badge>
                </div>
                <button onClick={() => setEditingEntry(item.entry)} style={{
                  background: COLORS.navy, color: COLORS.bg, border: 'none', borderRadius: 8, padding: '8px 14px', fontWeight: 700, fontSize: 13,
                }}>Fix</button>
              </div>
            )
          })}
        </div>
      )}

      {editingEntry && (
        <FixEntryModal
          entry={editingEntry}
          employeeName={nameById[editingEntry.employee_id] || 'Unknown'}
          onClose={() => setEditingEntry(null)}
          onDone={() => { setEditingEntry(null); refresh() }}
        />
      )}
    </div>
  )
}

// ---------- Swap requests ----------
function RequestsTab({ employees }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  const refresh = async () => {
    setLoading(true)
    const { data } = await supabase.from('swap_requests').select('*').order('created_at', { ascending: false }).limit(50)
    setRequests(data || [])
    setLoading(false)
  }
  useEffect(() => { refresh() }, [employees.length])

  const pending = requests.filter((r) => r.status === 'pending')
  const resolved = requests.filter((r) => r.status !== 'pending')

  if (loading) return <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div>

  return (
    <div>
      <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 20 }}>
        Coworkers approve or reject swap requests themselves — this is a read-only view so you can keep track.
      </div>
      <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.textMuted, marginBottom: 12 }}>Pending ({pending.length})</div>
      {pending.length === 0 ? (
        <div style={{ color: COLORS.textFaint, fontSize: 14, padding: '10px 0 24px' }}>No pending swap requests.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 28 }}>
          {pending.map((r) => (
            <div key={r.id} style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                  {nameById[r.requester_id] || 'Unknown'} → {nameById[r.target_id] || 'Unknown'} · {r.date}
                </div>
                {r.note && <div style={{ fontSize: 13, color: COLORS.textMuted }}>"{r.note}"</div>}
              </div>
              <span style={{ fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '4px 10px', color: COLORS.amber, background: `${COLORS.amber}1A`, whiteSpace: 'nowrap' }}>
                Awaiting {nameById[r.target_id] || 'response'}
              </span>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 15, fontWeight: 700, color: COLORS.textMuted, marginBottom: 12 }}>History</div>
      {resolved.length === 0 ? (
        <div style={{ color: COLORS.textFaint, fontSize: 14 }}>No resolved requests yet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {resolved.slice(0, 20).map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 4px', borderBottom: `1px solid ${COLORS.cardLine}` }}>
              <div style={{ fontSize: 13 }}>{nameById[r.requester_id] || 'Unknown'} → {nameById[r.target_id] || 'Unknown'} · {r.date}</div>
              <span style={{
                fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px',
                color: r.status === 'approved' ? COLORS.teal : COLORS.rust,
                background: r.status === 'approved' ? `${COLORS.teal}1A` : `${COLORS.rust}1A`,
              }}>{r.status === 'approved' ? 'Approved' : 'Rejected'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------- Audit log ----------
function LogTab({ employees }) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  useEffect(() => {
    (async () => {
      setLoading(true)
      const { data } = await supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(100)
      setLogs(data || [])
      setLoading(false)
    })()
  }, [])

  const actionLabel = { edit_entry: 'Edited entry', delete_entry: 'Deleted entry', approve_swap: 'Approved swap', reject_swap: 'Rejected swap', edit_own_schedule: 'Employee edited own schedule', mark_unavailable: 'Marked unavailable', email_schedule: 'Emailed schedule' }

  if (loading) return <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div>

  return (
    <div>
      <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 16 }}>Recent admin corrections and approvals, most recent first</div>
      {logs.length === 0 ? (
        <div style={{ textAlign: 'center', color: COLORS.textFaint, padding: 40 }}>
          <History size={28} style={{ marginBottom: 8, opacity: 0.4 }} />
          <div>No changes logged yet.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {logs.map((log) => {
            const t = toEdm(log.created_at)
            return (
              <div key={log.id} style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: '12px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: COLORS.navy, background: COLORS.bg, borderRadius: 999, padding: '3px 9px' }}>
                    {actionLabel[log.action] || log.action}
                  </span>
                  <span className="mono" style={{ fontSize: 12, color: COLORS.textFaint }}>
                    {t.getMonth() + 1}/{t.getDate()} {formatClockTime(t)}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: COLORS.slate, lineHeight: 1.5 }}>{log.details}</div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- Notes (all employees) ----------
function NotesTab({ employees, colorMap, unreadNotes, markNotesRead }) {
  const [dateOffset, setDateOffset] = useState(0)
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [sendTo, setSendTo] = useState('')
  const [sendText, setSendText] = useState('')
  const [sending, setSending] = useState(false)
  const [replyingTo, setReplyingTo] = useState(null)
  const [replyText, setReplyText] = useState('')
  const [noteError, setNoteError] = useState('')
  const [unreadReplyingTo, setUnreadReplyingTo] = useState(null)
  const [unreadReplyText, setUnreadReplyText] = useState('')
  const nameById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e.name])), [employees])

  const date = nowEdm(); date.setDate(date.getDate() + dateOffset)
  const dateStr = todayStr(date)

  const refresh = async () => {
    setLoading(true)
    const { data, error } = await supabase.from('notes').select('*').eq('date', dateStr).order('created_at')
    if (error) {
      setNoteError('Could not load notes — the database may need the latest schema update. See supabase-schema.sql.')
      setNotes([])
    } else {
      setNotes(data || [])
    }
    setLoading(false)
  }
  useEffect(() => { refresh() }, [dateStr])
  useEffect(() => { if (employees.length > 0 && !sendTo) setSendTo(employees[0].id) }, [employees])

  const threads = useMemo(() => {
    const top = notes.filter((n) => !n.parent_id)
    return top.map((n) => ({ ...n, replies: notes.filter((r) => r.parent_id === n.id) }))
  }, [notes])

  const sendNote = async () => {
    const t = sendText.trim()
    if (!t || !sendTo) return
    setSending(true)
    setNoteError('')
    const { error } = await supabase.from('notes').insert({ employee_id: sendTo, date: dateStr, text: t, author: 'admin' })
    setSending(false)
    if (error) {
      setNoteError(`Could not send the note: ${error.message}`)
      return
    }
    setSendText('')
    refresh()
  }

  const sendReply = async (thread) => {
    const t = replyText.trim()
    if (!t) return
    setNoteError('')
    const { error } = await supabase.from('notes').insert({ employee_id: thread.employee_id, date: dateStr, text: t, author: 'admin', parent_id: thread.id })
    if (error) {
      setNoteError(`Could not send the reply: ${error.message}`)
      return
    }
    setReplyText(''); setReplyingTo(null)
    if (thread.author === 'employee' && !thread.read) markNotesRead([thread.id])
    refresh()
  }

  const sendUnreadReply = async (note) => {
    const t = unreadReplyText.trim()
    if (!t) return
    setNoteError('')
    const { error } = await supabase.from('notes').insert({ employee_id: note.employee_id, date: note.date, text: t, author: 'admin', parent_id: note.id })
    if (error) { setNoteError(`Could not send the reply: ${error.message}`); return }
    setUnreadReplyText(''); setUnreadReplyingTo(null)
    markNotesRead([note.id])
    if (note.date === dateStr) refresh()
  }

  const deleteNote = async (note) => {
    if (!confirm(note.replies_count > 0 || !note.parent_id ? 'Delete this note? Any replies to it will be deleted too.' : 'Delete this reply?')) return
    setNoteError('')
    const { error } = await supabase.from('notes').delete().eq('id', note.id)
    if (error) { setNoteError(`Could not delete: ${error.message}`); return }
    refresh()
  }

  return (
    <div>
      {unreadNotes && unreadNotes.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.amber, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1, display: 'flex', alignItems: 'center', gap: 6 }}>
            <StickyNote size={14} /> New from employees
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {unreadNotes.map((n) => (
              <div key={n.id} style={{ background: '#FFF', border: `1px solid ${COLORS.amber}`, borderRadius: 12, padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: colorMap[n.employee_id] }} />
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{nameById[n.employee_id] || 'Unknown'}</span>
                  <span style={{ fontSize: 12, color: COLORS.textFaint }}>{n.date}</span>
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.5, color: COLORS.slate, marginBottom: 10 }}>{n.text}</div>
                {unreadReplyingTo === n.id ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      autoFocus
                      value={unreadReplyText}
                      onChange={(e) => setUnreadReplyText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && sendUnreadReply(n)}
                      placeholder="Write a reply…"
                      style={{ ...inputStyle, flex: 1, padding: '8px 12px', fontSize: 13 }}
                    />
                    <button onClick={() => sendUnreadReply(n)} disabled={!unreadReplyText.trim()} style={{
                      background: unreadReplyText.trim() ? COLORS.amber : '#D1D5DB', color: COLORS.navy, border: 'none',
                      borderRadius: 8, padding: '0 14px', fontWeight: 700, fontSize: 13,
                    }}>Send</button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 14 }}>
                    <button onClick={() => { setUnreadReplyingTo(n.id); setUnreadReplyText('') }} style={{ background: 'transparent', border: 'none', color: COLORS.teal, fontSize: 12, fontWeight: 700, padding: 0 }}>Reply</button>
                    <button onClick={() => markNotesRead([n.id])} style={{ background: 'transparent', border: 'none', color: COLORS.textFaint, fontSize: 12, fontWeight: 700, padding: 0 }}>Mark as read</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 16 }}>
        <button onClick={() => setDateOffset((d) => d - 1)} style={navBtnStyle}><ChevronLeft size={18} /></button>
        <div style={{ fontSize: 16, fontWeight: 800, minWidth: 190, textAlign: 'center' }}>
          {DAYS[date.getDay()]}, {date.getMonth() + 1}/{date.getDate()} {dateOffset === 0 && '· Today'}
        </div>
        <button onClick={() => setDateOffset((d) => d + 1)} style={navBtnStyle}><ChevronRight size={18} /></button>
      </div>

      {employees.length > 0 && (
        <div style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: 14, marginBottom: 20 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: COLORS.textMuted, marginBottom: 10 }}>Send a note to an employee</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select value={sendTo} onChange={(e) => setSendTo(e.target.value)} style={{ ...inputStyle, width: 'auto', flex: '0 0 160px' }}>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
            </select>
            <input
              value={sendText}
              onChange={(e) => setSendText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendNote()}
              placeholder={`Note for ${nameById[sendTo] || 'employee'} on ${dateStr}`}
              style={{ ...inputStyle, flex: 1, minWidth: 160 }}
            />
            <button onClick={sendNote} disabled={sending || !sendText.trim()} style={{
              background: sendText.trim() ? COLORS.amber : '#D1D5DB', color: COLORS.navy, border: 'none',
              borderRadius: 8, padding: '0 18px', fontWeight: 700,
            }}>{sending ? 'Sending…' : 'Send'}</button>
          </div>
          {noteError && <div style={{ color: COLORS.rust, fontSize: 12, fontWeight: 600, marginTop: 8 }}>{noteError}</div>}
        </div>
      )}

      {loading ? <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div> : threads.length === 0 ? (
        <div style={{ textAlign: 'center', color: COLORS.textFaint, padding: 40 }}>
          <StickyNote size={28} style={{ marginBottom: 8, opacity: 0.4 }} />
          <div>No notes for this day.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {threads.map((n) => {
            const t = toEdm(n.created_at)
            return (
              <div key={n.id} style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 12, padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, background: colorMap[n.employee_id] }} />
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{nameById[n.employee_id] || 'Unknown'}</span>
                  <NoteAuthorBadge author={n.author} />
                  <span className="mono" style={{ fontSize: 12, color: COLORS.textFaint }}>{formatClockTime(t)}</span>
                  <button onClick={() => deleteNote(n)} style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: COLORS.textFaint, display: 'flex', padding: 2 }}><Trash2 size={13} /></button>
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.5, color: COLORS.slate, marginBottom: n.replies.length || replyingTo === n.id ? 10 : 0 }}>{n.text}</div>

                {n.replies.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginLeft: 14, paddingLeft: 12, borderLeft: `2px solid ${COLORS.cardLine}`, marginBottom: 10 }}>
                    {n.replies.map((r) => {
                      const rt = toEdm(r.created_at)
                      return (
                        <div key={r.id}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
                            <NoteAuthorBadge author={r.author} />
                            <span className="mono" style={{ fontSize: 11, color: COLORS.textFaint }}>{formatClockTime(rt)}</span>
                            <button onClick={() => deleteNote(r)} style={{ marginLeft: 'auto', background: 'transparent', border: 'none', color: COLORS.textFaint, display: 'flex', padding: 2 }}><Trash2 size={12} /></button>
                          </div>
                          <div style={{ fontSize: 13, lineHeight: 1.5, color: COLORS.slate }}>{r.text}</div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {replyingTo === n.id ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      autoFocus
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && sendReply(n)}
                      placeholder="Write a reply…"
                      style={{ ...inputStyle, flex: 1, padding: '8px 12px', fontSize: 13 }}
                    />
                    <button onClick={() => sendReply(n)} disabled={!replyText.trim()} style={{
                      background: replyText.trim() ? COLORS.amber : '#D1D5DB', color: COLORS.navy, border: 'none',
                      borderRadius: 8, padding: '0 14px', fontWeight: 700, fontSize: 13,
                    }}>Send</button>
                  </div>
                ) : (
                  <button onClick={() => { setReplyingTo(n.id); setReplyText('') }} style={{
                    background: 'transparent', border: 'none', color: COLORS.textFaint, fontSize: 12, fontWeight: 700, padding: 0,
                  }}>Reply</button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function NoteAuthorBadge({ author }) {
  const isAdmin = author === 'admin'
  return (
    <span style={{
      fontSize: 10, fontWeight: 800, borderRadius: 999, padding: '2px 8px',
      color: isAdmin ? COLORS.amber : COLORS.teal, background: isAdmin ? `${COLORS.amber}1A` : `${COLORS.teal}1A`,
    }}>{isAdmin ? 'Admin' : 'Employee'}</span>
  )
}

// ---------- Settings ----------
function SettingsTab() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingEmail, setSavingEmail] = useState(false)
  const [toast, setToast] = useState('')
  const [deviceLockToken, setDeviceLockToken] = useState(null)
  const [savingDevice, setSavingDevice] = useState(false)

  const DEVICE_TOKEN_KEY = 'attendance_device_token'

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('admin_settings').select('notify_email, device_lock_token').eq('id', 1).single()
      setEmail(data?.notify_email || '')
      setDeviceLockToken(data?.device_lock_token || null)
      setLoading(false)
    })()
  }, [])

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2200) }

  const saveEmail = async () => {
    setSavingEmail(true)
    await supabase.from('admin_settings').update({ notify_email: email.trim() || null }).eq('id', 1)
    setSavingEmail(false)
    showToast('Notification email saved')
  }

  const thisDeviceToken = typeof window !== 'undefined' ? localStorage.getItem(DEVICE_TOKEN_KEY) : null
  const isThisDeviceRegistered = deviceLockToken && deviceLockToken === thisDeviceToken

  const registerThisDevice = async () => {
    setSavingDevice(true)
    const token = crypto.randomUUID()
    const { error } = await supabase.from('admin_settings').update({ device_lock_token: token }).eq('id', 1)
    setSavingDevice(false)
    if (error) { showToast('Could not register this device — please try again'); return }
    localStorage.setItem(DEVICE_TOKEN_KEY, token)
    setDeviceLockToken(token)
    showToast('This device is now the only one that can clock in/out')
  }

  const disableDeviceLock = async () => {
    setSavingDevice(true)
    await supabase.from('admin_settings').update({ device_lock_token: null }).eq('id', 1)
    setSavingDevice(false)
    setDeviceLockToken(null)
    showToast('Device lock turned off — any device can clock in/out now')
  }

  if (loading) return <div style={{ color: COLORS.textFaint, textAlign: 'center', padding: 40 }}>Loading…</div>

  return (
    <div style={{ maxWidth: 420 }}>
      <div style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 14, padding: 20, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Notification email</div>
        <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 14 }}>
          Sent an alert whenever an employee changes their own schedule or requests a shift swap.
        </div>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@company.com" style={{ ...inputStyle, marginBottom: 12 }} />
        <button onClick={saveEmail} disabled={savingEmail} style={{
          width: '100%', background: COLORS.navy, color: COLORS.bg, border: 'none',
          borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 14,
        }}>{savingEmail ? 'Saving…' : 'Save Email'}</button>
      </div>

      <div style={{ background: '#FFF', border: `1px solid ${COLORS.cardLine}`, borderRadius: 14, padding: 20, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Device lock for clock in/out</div>
        <div style={{ fontSize: 13, color: COLORS.textMuted, marginBottom: 14 }}>
          Restrict clock in/out to one device — for example, the front-desk tablet. Do this from
          that device itself; it registers whichever browser you're using right now.
        </div>

        {!deviceLockToken ? (
          <>
            <div style={{ fontSize: 13, color: COLORS.textFaint, marginBottom: 12 }}>Currently off — any device can clock in/out.</div>
            <button onClick={registerThisDevice} disabled={savingDevice} style={{
              width: '100%', background: COLORS.amber, color: COLORS.navy, border: 'none',
              borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 14,
            }}>{savingDevice ? 'Registering…' : 'Register this device'}</button>
          </>
        ) : isThisDeviceRegistered ? (
          <>
            <div style={{ fontSize: 13, color: COLORS.teal, fontWeight: 700, marginBottom: 12 }}>✓ This device is the registered clock-in device.</div>
            <button onClick={disableDeviceLock} disabled={savingDevice} style={{
              width: '100%', background: COLORS.bg, color: COLORS.rust, border: `1px solid ${COLORS.cardLine}`,
              borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 14,
            }}>{savingDevice ? 'Saving…' : 'Turn off device lock'}</button>
          </>
        ) : (
          <>
            <div style={{ fontSize: 13, color: COLORS.rust, marginBottom: 12 }}>A different device is registered. Re-register from this device to switch, or turn it off.</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={disableDeviceLock} disabled={savingDevice} style={{
                flex: 1, background: COLORS.bg, color: COLORS.rust, border: `1px solid ${COLORS.cardLine}`,
                borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 13,
              }}>Turn off</button>
              <button onClick={registerThisDevice} disabled={savingDevice} style={{
                flex: 1, background: COLORS.amber, color: COLORS.navy, border: 'none',
                borderRadius: 10, padding: 12, fontWeight: 700, fontSize: 13,
              }}>Register this one</button>
            </div>
          </>
        )}
      </div>

      {toast && (
        <div style={{ marginTop: 14, fontSize: 13, fontWeight: 700, color: COLORS.teal }}>{toast}</div>
      )}
    </div>
  )
}
