// node --experimental-strip-types --test scripts/proposals.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  nearestTurn,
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
  correctionBatch,
  correctionBodies,
  focusFor,
  proposals,
  sameNote,
  validTargets,
} from "../src/desktop/proposals.ts"

const note = { id: "n", body: "Hello", title: "Demo" }
test("speaker filters prioritize names, total duration, then first appearance", () => {
  const groups = speakerGroups([
    { speaker: "Speaker 1", start: 0, end: 10 },
    { speaker: "June", start: 10, end: 11 },
    { speaker: "说话人 2", start: 11, end: 23 },
    { speaker: "Me", start: 23, end: 25 },
    { speaker: "2 · A", start: 25, end: 35 },
    { speaker: "June", start: 35, end: 37 },
  ])
  assert.deepEqual(
    [...groups.keys()],
    ["June", "Me", "说话人 2", "Speaker 1", "2 · A"],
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
