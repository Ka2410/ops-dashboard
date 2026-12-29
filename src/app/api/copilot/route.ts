import { NextResponse } from 'next/server'
import { requireUser } from '@/server/auth'
import { assertOrigin, HttpError, route } from '@/server/http'
import { logAudit, store } from '@/server/store'
import { askGemini, buildPrompt, buildSnapshot, demoAnswer, fallbackAnswer, hasGeminiKey, suggestAction } from '@/server/copilot'

type Body = { question?: string; mode?: 'summary' | 'explain' | 'action-executed'; requestId?: string; actionType?: string }

export const POST = route(async (req) => {
  const user = requireUser(req)
  assertOrigin(req)
  const body = (await req.json().catch(() => ({}))) as Body

  if (body.mode === 'action-executed') {
    if (user.role !== 'admin') throw new HttpError(403, 'FORBIDDEN', 'Only admins execute copilot actions')
    if (!body.requestId || !store().requests.has(body.requestId) || !['assign-nearest', 'reassign'].includes(body.actionType ?? ''))
      throw new HttpError(400, 'BAD_REQUEST', 'Unknown copilot action')
    logAudit(user.email, 'copilot.action.executed', body.requestId, `Copilot suggested action executed: ${body.actionType}`)
    return NextResponse.json({ data: { ok: true } })
  }

  const snapshot = buildSnapshot()
  let question = (body.question ?? '').trim()
  if (body.mode === 'summary')
    question = 'Write a short daily operations summary from the snapshot: what happened, the main bottleneck or risk right now, and one recommendation for the next hours. 4-6 sentences.'
  if (body.mode === 'explain') {
    const r = body.requestId ? store().requests.get(body.requestId) : undefined
    if (!r) throw new HttpError(404, 'NOT_FOUND', 'Request not found')
    question = `Explain in 2-3 sentences why courier ${r.provider?.name ?? '(none yet)'} fits request ${r.id} (status ${r.status}, zone ${r.zone ?? 'unknown'}, dispatch reason: ${r.dispatchReason ?? 'not recorded'}, ETA ${r.etaLow != null ? `${r.etaLow}–${r.etaHigh} min` : 'not recorded'}), and what to watch. Use only these facts and the snapshot.`
  }
  if (!question) throw new HttpError(400, 'BAD_REQUEST', 'Question is required')
  if (question.length > 1000) question = question.slice(0, 1000)

  logAudit(user.email, 'copilot.question', body.requestId ?? '-', `Copilot question (${body.mode ?? 'chat'}, ${question.length} chars)`) // never log question text
  const action = body.mode ? null : suggestAction(question, user.role, snapshot)
  if (action) logAudit(user.email, 'copilot.action.suggested', action.requestId, action.label)

  let answer: string
  let ai = false
  let demo = false
  if (!hasGeminiKey()) {
    demo = true
    answer = body.mode === 'explain'
      ? (() => { const r = store().requests.get(body.requestId!)!; const eta = r.etaLow != null ? `${r.etaLow}–${r.etaHigh} min` : 'being recalculated from the live route'; return `Why this courier: ${r.dispatchReason ?? 'best dispatch score by distance, ETA, status and load'}. Watch the ETA (${eta}) and provider status. (Demo mode: rule-based explanation from live data.)` })()
      : demoAnswer(question, snapshot)
  } else {
    try {
      const text = await askGemini(buildPrompt(question, snapshot))
      if (text) { answer = text; ai = true }
      else answer = fallbackAnswer(snapshot, 'error')
    } catch {
      answer = fallbackAnswer(snapshot, 'error')
    }
  }
  return NextResponse.json({
    data: { answer, ai, demo, snapshotAt: snapshot.snapshotAt, action, role: user.role },
  })
})
