// node --experimental-strip-types --test scripts/proposals.test.mjs
import test from "node:test"
import assert from "node:assert/strict"
import {
  nearestTurn,
  speakerGroups,
} from "../src/desktop/transcriptTimeline.ts"
import {
  commitTab,
  newTab,
  unsaved,
  withoutTab,
} from "../src/desktop/chatTabs.ts"
import {
  focusFor,
  proposals,
  replaceSelection,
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

test("only explicit draft or selection targets include unsaved writing", () => {
  const draft = { ...note, body: "Unpublished text" }
  assert.equal(focusFor({ record }), undefined)
  assert.deepEqual(focusFor({ record, note }), { note: "N1" })
  assert.deepEqual(focusFor({ record, note: draft }), { draft: draft.body })
  assert.deepEqual(focusFor({ record, note: draft, selection: "text" }), {
    selection: "text",
  })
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

test("only replace an unambiguous selection", () => {
  assert.equal(replaceSelection("a b c", "b", "X"), "a X c")
  assert.equal(replaceSelection("a b b", "b", "X"), undefined)
  assert.equal(replaceSelection("a b c", "d", "X"), undefined)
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
