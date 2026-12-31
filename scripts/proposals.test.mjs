// node --experimental-strip-types --test scripts/proposals.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  nearestTurn,
  activeSegment,
  displayTurns,
  isSpeakerLabel,
  segmentSeparator,
  timestampLookup,
  speakerGroups,
} from "../src/desktop/transcriptTimeline.ts"
import {
  commitTab,
  newTab,
  unsaved,
  withoutTab,
} from "../src/desktop/chatTabs.ts"
import {
  appendConfirmed,
  correctionBatch,
  correctionChecked,
  discardCorrection,
  freezeChoices,
  occurrence,
  pendingContext,
  projectCorrections,
  remainingCorrections,
  updateVerdicts,
  validatedCorrections,
  correctionBodies,
  focusFor,
  proposals,
  sameNote,
  validTargets,
} from "../src/desktop/proposals.ts"

import {
  timeEntry,
  waveformBars,
  windowStart,
} from "../src/desktop/waveformMath.ts"

test("merged turns retain source rows, break on hidden or unknown speakers and regroup after assignments", () => {
  const rows = ["Alex", "Alex", "Jay", "Alex", null, null].map(
    (speaker, i) => ({
      speaker,
      start: i * 10,
      end: i * 10 + 3,
      text: String(i),
    }),
  )
  const before = structuredClone(rows)
  assert.deepEqual(displayTurns(rows), [
    { first: 0, last: 1, end: 13 },
    { first: 2, last: 2, end: 23 },
    { first: 3, last: 3, end: 33 },
    { first: 4, last: 4, end: 43 },
    { first: 5, last: 5, end: 53 },
  ])
  assert.equal(displayTurns(rows, (i) => rows[i].speaker === "Alex").length, 2)
  assert.deepEqual(rows, before)
  rows[2].speaker = "Alex"
  assert.deepEqual(displayTurns(rows)[0], { first: 0, last: 3, end: 33 })
  rows[1].speaker = "Jay"
  assert.equal(displayTurns(rows).length, 5)
})

test("a shared name combines all turns while numbered labels remain separate", () => {
  const rows = ["Speaker 1", "Speaker 2", "Speaker 1", "Speaker 3", null].map(
    (speaker, i) => ({ speaker, start: i, end: i + 1, speaker_id: String(i) }),
  )
  const first = speakerGroups(rows).get("Speaker 1")
  assert.deepEqual(first, {
    color: 0,
    seconds: 2,
    named: false,
    count: 2,
    start: 0,
    end: 3,
  })
  for (const row of rows) {
    if (row.speaker === "Speaker 1" || row.speaker === "Speaker 3")
      row.speaker = "林"
  }
  const groups = speakerGroups(rows)
  assert.deepEqual([...groups.keys()], ["林", "Speaker 2"])
  assert.equal(groups.get("林").count, 3)
  assert.equal(groups.get("林").end, 4)
  for (const label of [
    "Speaker 1",
    " speaker 2 ",
    "Speaker A",
    "spk_3",
    "说话人 2",
  ]) {
    assert.equal(isSpeakerLabel(label), true)
  }
  for (const person of ["林", "Alex", "J"])
    assert.equal(isSpeakerLabel(person), false)
})

test("paragraph breaks and bilingual spacing preserve text anchors", () => {
  const gap = (a, b, delay = 0) =>
    segmentSeparator({ text: a, end: 5 }, { text: b, start: 5 + delay })
  assert.equal(gap("Quick", "check"), " ")
  assert.equal(gap("Quick ", "check"), "")
  assert.equal(gap("Hello", ", Jay"), "")
  assert.equal(gap("明天", "见。"), "")
  assert.equal(gap("讨论", "MAAP"), " ")
  assert.equal(gap("MAAP", "产品"), " ")
  assert.equal(gap("End.", "Next", 5), "\n\n")
})

test("playback resolves the first overlapping segment and preserves silence", () => {
  const rows = [
    { start: 1, end: 8 },
    { start: 2, end: 3 },
    { start: 4, end: 10 },
    { start: 12, end: 14 },
  ]
  assert.deepEqual(
    [0, 2, 4, 8, 10, 12, 14].map((at) => activeSegment(rows, at)),
    [-1, 0, 0, 2, -1, 3, -1],
  )
  assert.deepEqual(
    [0, 11, 11.5, 15].map((at) => nearestTurn(rows, at)),
    [0, 2, 3, 3],
  )
  assert.equal(activeSegment([...rows].reverse(), 2), 2)
})

test("time entry rejects malformed or out-of-range jumps and waveform windows stay bounded", () => {
  assert.equal(timeEntry("01:03:20", 6000), 3800)
  assert.equal(timeEntry("2：12.5", 180), 132.5)
  for (const value of ["", "-1:00", "12:60", "1:1", "1:60:03", "03:01"])
    assert.equal(timeEntry(value, 180), undefined)
  assert.equal(windowStart(-9, 5, 10), 0)
  assert.equal(windowStart(10, 5, 10), 5)
  assert.deepEqual(waveformBars([1, 3, 4, 2], 0, 1, 2), [3, 4])
  assert.deepEqual(waveformBars([1, 3, 4, 2], 0.5, 1, 4), [4, 4, 2, 2])
})

const note = { id: "n", body: "Hello", title: "Demo" }
test("speaker filters prioritize names, total duration, then first appearance", () => {
  const groups = speakerGroups([
    { speaker: "Speaker 1", start: 0, end: 10 },
    { speaker: "June", start: 10, end: 11 },
    { speaker: "Speaker 2", start: 11, end: 23 },
    { speaker: "Me", start: 23, end: 25 },
    { speaker: "Speaker 3", start: 25, end: 35 },
    { speaker: "June", start: 35, end: 37 },
  ])
  assert.deepEqual(
    [...groups.keys()],
    ["June", "Me", "Speaker 2", "Speaker 1", "Speaker 3"],
  )
  assert.equal(groups.get("June").color, 1)
})

test("seeking handles adjacent turns, silence and the ends of a recording", () => {
  const turns = [
    { start: 2, end: 3 },
    { start: 3, end: 5 },
    { start: 9, end: 10 },
  ]
  assert.deepEqual(
    [0, 3, 6, 8, 10].map((at) => nearestTurn(turns, at)),
    [0, 1, 1, 2, 2],
  )
  assert.equal(nearestTurn([], 2), -1)
})

const record = {
  transcript: {
    segments: [{ text: "Launch Thursday" }, { text: "Confirm QA" }],
  },
  notes: [note],
  side_notes: [{ row: 0, body: "Verify" }],
}

test("progressive review keeps the initial order and freezes automatic choices at the first click", () => {
  const edits = validatedCorrections(
    ["recieve", "map", "飞叔", "map"].map((before, i) => ({
      id: i + 1,
      start: 0,
      before,
      after: ["receive", "MAAP", "飞书", "MAAP"][i],
      certain: i === 0,
    })),
  )
  const initial = { edits, verdicts: {} }
  const selection = (review, decisions = {}) =>
    edits
      .filter((e) => correctionChecked(e, decisions, review))
      .map((e) => e.id)
  assert.deepEqual(selection(initial), [1])
  const first = updateVerdicts(initial, [{ id: 3, decision: "correct" }])
  assert.deepEqual(selection(first), [1, 3])
  const manual = { "1:0": "rejected", "4:0": "accepted" }
  const later = updateVerdicts(freezeChoices(first), [
    { id: 2, decision: "correct" },
    { id: 4, decision: "keep" },
  ])
  assert.equal(later.edits, edits)
  assert.deepEqual(selection(later, manual), [3, 4])
  assert.equal(later.verdicts["2:0"], "correct")
  assert.equal(later.verdicts["4:0"], "keep")
  assert.deepEqual(
    selection(updateVerdicts(first, [{ id: 2, decision: "uncertain" }])),
    [1, 3],
  )
})

test("Quick check appends only confirmed fixes and preserves manual choices across batches", () => {
  const local = {
    id: 2,
    start: 0,
    before: "recieve",
    after: "receive",
    certain: true,
    source: "dictionary",
  }
  const ai = {
    id: 1,
    start: 0,
    before: "Finhc",
    after: "Finch",
    certain: true,
    source: "ai",
  }
  const initial = { edits: [local], verdicts: {} }
  const next = appendConfirmed(initial, [ai])
  const record = {
    transcript: { segments: [{ text: "Finhc" }, { text: "recieve" }] },
  }
  assert.equal(validatedCorrections([local], record)?.length, 1)
  assert.equal(
    validatedCorrections([{ ...local, start: 1 }], record),
    undefined,
  )
  assert.deepEqual(correctionBodies(record, next.edits), [
    { row: 0, body: "Finch" },
    { row: 1, body: "receive" },
  ])
  assert.deepEqual(next.edits, [local, ai])
  assert.equal(correctionChecked(ai, {}, next), true)
  assert.equal(appendConfirmed(next, [ai]), next)
  assert.equal(appendConfirmed(initial, [{ ...ai, certain: false }]), initial)
  const frozen = appendConfirmed(freezeChoices(initial), [ai])
  assert.equal(correctionChecked(ai, {}, frozen), false)
  assert.equal(correctionChecked(local, { "2:0": "rejected" }, frozen), false)
  const stopped = { ...initial, stopped: true }
  assert.equal(appendConfirmed(stopped, [ai]), stopped)
})

test("discarding the only correction keeps Quick check open for later occurrences", () => {
  const first = { id: 1, start: 0, before: "map", after: "MAAP", certain: true }
  const second = { ...first, start: 4, source: "ai" }
  const review = discardCorrection(
    { edits: [first], verdicts: {} },
    occurrence(first),
  )
  assert.deepEqual(remainingCorrections(review.edits, review.discarded), [])
  const next = appendConfirmed(review, [second])
  assert.deepEqual(remainingCorrections(next.edits, next.discarded), [second])
  assert.equal(correctionChecked(first, { "1:0": "accepted" }, next), false)
  assert.equal(correctionChecked(second, {}, next), true)
  const source = { transcript: { segments: [{ text: "map map" }] } }
  const selected = next.edits.filter((e) => correctionChecked(e, {}, next))
  assert.deepEqual(correctionBodies(source, selected), [
    { row: 0, body: "map MAAP" },
  ])
})

test("discard leaves model decision IDs and existing selections intact", () => {
  const first = {
    id: 1,
    start: 0,
    before: "map",
    after: "MAAP",
    certain: false,
  }
  const second = { ...first, id: 2 }
  const initial = { edits: [first, second], verdicts: {} }
  const review = discardCorrection(freezeChoices(initial), occurrence(first))
  const next = updateVerdicts(review, [
    { id: 1, decision: "correct" },
    { id: 2, decision: "keep" },
  ])
  assert.deepEqual(next.verdicts, { "1:0": "correct", "2:0": "keep" })
  assert.deepEqual(remainingCorrections(next.edits, next.discarded), [second])
  assert.equal(correctionChecked(second, { "2:0": "accepted" }, next), true)
})

test("stopping seals the selected edits and rejects invalid or late AI decisions", () => {
  const edits = [
    { id: 1, start: 0, before: "teh", after: "the", certain: true },
    { id: 1, start: 4, before: "map", after: "MAAP", certain: false },
    {
      id: 2,
      start: 0,
      before: "test test",
      after: "test",
      source: "repeat",
      certain: false,
    },
  ]
  const quick = { edits, verdicts: {} }
  const late = { id: 2, decision: "correct" }
  for (const batch of [
    [late, late],
    [late, { id: 4, decision: "correct" }],
    [{ id: 2, decision: "invalid" }],
    [{ id: 3, decision: "correct" }],
    [{ id: 1, decision: "keep" }],
  ]) {
    assert.equal(updateVerdicts(quick, batch), quick)
  }
  const stopped = { ...quick, stopped: true }
  assert.equal(updateVerdicts(stopped, [late]), stopped)
  const selected = edits.filter((e) => correctionChecked(e, {}, stopped))
  const record = {
    transcript: { segments: [{ text: "teh map" }, { text: "test test" }] },
  }
  assert.deepEqual(correctionBodies(record, selected), [
    { row: 0, body: "the map" },
  ])
  assert.equal(
    correctionBodies(
      { transcript: { segments: [{ text: "new words" }] } },
      selected,
    ),
    undefined,
  )
})

test("correction batches preserve context and apply only selected original spans", () => {
  const record = {
    transcript: {
      segments: [
        { text: "map team uses map. Open the map." },
        { text: "🙂飞书" },
      ],
    },
  }
  const first = {
    id: 1,
    start: 0,
    before: "map",
    after: "MAAP",
    certain: true,
  }
  const edits = [
    first,
    { ...first, start: 14 },
    { id: 2, start: 2, before: "飞书", after: "Feishu", certain: false },
  ]
  const answer = JSON.stringify({ corrections: edits })
  assert.deepEqual(correctionBatch(answer), edits)
  const local = [{ ...first, source: "sound" }]
  assert.deepEqual(
    correctionBatch(JSON.stringify({ corrections: local })),
    local,
  )
  assert.equal(
    correctionBatch(
      JSON.stringify({ corrections: [{ ...first, source: "unknown" }] }),
    ),
    undefined,
  )
  assert.equal(proposals(answer), undefined)
  assert.deepEqual(correctionBodies(record, edits), [
    { row: 0, body: "MAAP team uses MAAP. Open the map." },
    { row: 1, body: "🙂Feishu" },
  ])
  assert.deepEqual(correctionBodies(record, [edits[1]]), [
    { row: 0, body: "map team uses MAAP. Open the map." },
  ])
  assert.equal(
    correctionBodies(record, [{ ...first, before: "old" }]),
    undefined,
  )
  assert.equal(correctionBodies(record, [{ ...first, id: 0 }]), undefined)
  assert.equal(correctionBatch(answer.slice(0, -1)), undefined)
  for (const edit of [
    { ...first, start: 2 },
    { ...first, start: -1 },
    { ...first, after: "" },
    first,
  ])
    assert.equal(
      correctionBatch(JSON.stringify({ corrections: [first, edit] })),
      undefined,
    )
})

test("untimed corrections use T0 and keep the rest of the transcript", () => {
  const recording = { transcript: { segments: [], text: "遇到 Finch 团对" } }
  const edit = {
    id: 0,
    start: 9,
    before: "团对",
    after: "团队",
    certain: true,
  }
  assert.deepEqual(correctionBodies(recording, [edit]), [
    { row: undefined, body: "遇到 Finch 团队" },
  ])
})

test("only explicit draft targets include unsaved writing", () => {
  const draft = { ...note, body: "Unpublished text" }
  assert.equal(focusFor({ record }), undefined)
  assert.deepEqual(focusFor({ record, note }), { note: "N1" })
  assert.deepEqual(focusFor({ record, note: draft }), { draft: draft.body })
  assert.deepEqual(focusFor({ record, row: 1 }), { row: "T2" })
  assert.ok(!sameNote(note, draft))
})

test("reject partial, ambiguous and out-of-scope writes", () => {
  const side = { target: "T1", body: "Verify with QA [[T2]]" }
  const raw = JSON.stringify({ changes: [side] })
  assert.deepEqual(proposals(raw), [side])
  assert.equal(proposals(raw.slice(0, -1)), undefined)
  assert.equal(proposals("Example " + raw), undefined)
  for (const change of [
    side,
    { ...side, target: "delete" },
    { ...side, target: "T2", body: " " },
    { ...side, target: "T2", path: "elsewhere" },
  ]) {
    assert.equal(
      proposals(JSON.stringify({ changes: [side, change] })),
      undefined,
    )
  }
  assert.ok(validTargets([side], { record, row: 0 }))
  assert.ok(!validTargets([side], { record, scope: "notes" }))
  assert.ok(!validTargets([side], { record, row: 0, scope: "focus" }))
  assert.ok(
    !validTargets([{ target: "new", body: "[[S1]]" }], {
      record,
      scope: "transcript",
    }),
  )
  assert.ok(!validTargets([side], { record, row: 1 }))
  assert.ok(!validTargets([{ ...side, target: "note" }], { record }))
  assert.ok(!validTargets([{ ...side, body: "[[T3]]" }], { record }))
  assert.ok(
    !validTargets([{ target: "new", body: "Missing evidence" }], {
      record,
      recap: true,
    }),
  )
  assert.ok(
    validTargets([{ target: "new", body: "Review [[S1]]" }], {
      record,
      recap: true,
    }),
  )
})

test("a first send promotes only its own draft while another tab is active", () => {
  const a = newTab()
  const b = newTab()
  assert.notEqual(a, b)
  const tabs = { ids: ["saved", a, b], active: b }
  const committed = commitTab(tabs, a, "first")
  assert.deepEqual(committed, { ids: ["saved", "first", b], active: b })
  assert.equal(commitTab(committed, b, "second").active, "second")
  assert.equal(withoutTab(committed, b).active, "first")
  const last = withoutTab({ ids: [a], active: a }, a)
  assert.ok(unsaved(last.active))
  assert.notEqual(last.active, a)
  assert.deepEqual(last.ids, [last.active])
})

test("timestamp mentions pin one spoken turn or ask for an explicit choice", () => {
  const rows = [
    { start: 0, end: 14, text: "First map" },
    { start: 14, end: 20, text: "The map service" },
    { start: 23.1, end: 25, text: "A" },
    { start: 23.6, end: 28, text: "B" },
    { start: 3600, end: 3616, text: "Last" },
  ]
  const find = (text) => timestampLookup(text, rows, 3700, 15)
  assert.equal(find("email@example.org"), undefined)
  assert.equal(find("@Project notes"), undefined)
  assert.equal(find("@2026 meeting notes"), undefined)
  assert.equal(find("test@10:15"), undefined)
  assert.equal(find("The term is MAAP at @00:14").resolved, 1)
  assert.equal(find("@00:14: map → MAAP").resolved, 1)
  assert.equal(find("@00:1").error, "format")
  assert.equal(find("@").rows[0], 1)
  assert.equal(
    find("go to @00:14, the term map is actually called MAAP").resolved,
    1,
  )
  assert.equal(find("检查@01：00：14。").resolved, 4)
  for (const time of ["00:21", "00:23", "00:24"]) {
    assert.equal(find("@" + time).resolved, undefined)
    assert.ok(find("@" + time).rows.length >= 2)
  }
  assert.equal(find("@00:60").error, "format")
  assert.equal(find("@00:01:").error, "format")
  assert.equal(find("@01:01:40").error, "range")
  assert.equal(find("@00:14 @00:15").error, "multiple")
  assert.equal(timestampLookup("@00:14", [], 100, 0).error, "missing")
})

test("displayed timestamps match fractional starts without guessing across speakers", () => {
  const rows = [
    { start: 10, end: 14.6, text: "Previous" },
    { start: 14.6, end: 18, text: "Use map", approximate: true },
  ]
  const lookup = () => timestampLookup("go to @00:14, use MAAP", rows, 20, 0)
  assert.equal(lookup().resolved, 1)
  assert.equal(lookup().rows[0], 1)
  assert.equal(lookup().value, "00:14")
  assert.deepEqual([lookup().start, lookup().end], [6, 12])
  rows[0].end = 15
  assert.equal(lookup().resolved, undefined)
  rows[0].end = 12
  assert.equal(lookup().resolved, 1)
})

test("a timestamp authorizes only a single plain transcript correction", () => {
  const context = { record, row: 0, timestamp: { row: 0 }, scope: "focus" }
  const correction = { target: "transcript", body: "Launch Friday" }
  const valid = proposals(JSON.stringify({ changes: [correction] }))
  assert.ok(validTargets(valid, context))
  assert.ok(!validTargets(valid, { record, row: 0, scope: "focus" }))
  assert.ok(!validTargets(valid, { ...context, row: 1 }))
  assert.ok(!validTargets(valid, { ...context, scope: "notes" }))
  assert.ok(
    !validTargets([{ ...correction, body: "Launch Friday [[T1]]" }], context),
  )
  assert.ok(
    !validTargets([{ ...correction, body: "Launch Thursday" }], context),
  )
  assert.ok(!validTargets([{ target: "T1", body: "side note" }], context))
  assert.ok(
    !validTargets([...valid, { target: "new", body: "extra note" }], context),
  )
})

test("late spelling suggestions keep original IDs across Apply and Undo", () => {
  const first = { id: 1, start: 0, before: "map", after: "🗺️!", certain: true }
  const second = { ...first, start: 4 }
  const third = { ...first, start: 8, source: "ai" }
  const early = {
    edits: [second, first],
    verdicts: {},
    applied: { "1:0": true },
  }
  const next = appendConfirmed(early, [third])
  const projected = projectCorrections(next)
  assert.equal(projected.get("1:4").start, 5)
  assert.equal(projected.get("1:8").start, 9)
  const record = { transcript: { segments: [{ text: "🗺️! map map" }] } }
  assert.deepEqual(correctionBodies(record, [projected.get("1:8")]), [
    { row: 0, body: "🗺️! map 🗺️!" },
  ])
  const applied = { ...next, applied: { ...early.applied, "1:8": true } }
  assert.deepEqual([...projectCorrections(applied).keys()], ["1:4"])
  assert.equal(projectCorrections({ ...next, applied: {} }).get("1:8").start, 8)
  assert.equal(
    projectCorrections(appendConfirmed(early, [{ ...third, start: 1 }])),
    undefined,
  )
  assert.equal(next.edits[2].start, 8)
})

test("context review retains possible matches and skips resolved or discarded IDs", () => {
  const edits = [
    "dictionary",
    "vocabulary",
    "spelling",
    "sound",
    "repeat",
    "exact",
  ].map((source, i) => ({
    id: i + 1,
    start: 0,
    before: "Akme",
    after: "Acme",
    source,
    certain: i === 0,
  }))
  const review = discardCorrection({ edits, verdicts: {} }, "6:0")
  assert.deepEqual(pendingContext(review), [2, 3, 4])
  const decisions = [
    { id: 2, decision: "keep" },
    { id: 4, decision: "uncertain" },
    { id: 3, decision: "correct" },
  ]
  const result = updateVerdicts(review, decisions)
  assert.deepEqual(pendingContext(result), [])
  assert.equal(result.edits.length, 6)
  assert.deepEqual(
    result.edits.filter((e) => correctionChecked(e, {}, result)),
    [edits[0], edits[2]],
  )
  assert.equal(
    correctionChecked(
      edits[2],
      {},
      updateVerdicts(freezeChoices(review), decisions),
    ),
    false,
  )
})
