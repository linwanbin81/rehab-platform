import assert from 'node:assert/strict'
import test from 'node:test'
import { nextAssignedSet, unfinishedSets, type CameraAssignment } from '../src/workspace.ts'

test('a fully recorded action has no default unfinished group', () => {
  assert.deepEqual(unfinishedSets(3, [1, 2, 3]), [])
  assert.deepEqual(unfinishedSets(3, [2]), [1, 3])
})

test('next group skips saved groups and can return to an earlier unfinished group', () => {
  const assignment: CameraAssignment = {
    token: 'test', planTitle: 'test', setNumber: 1, pendingSetNumbers: [3],
    item: { id: 1, exercise: 'assisted_abduction', side: 'RIGHT', mode: 'observe', sets: 3, reps: 5, target: null },
  }
  assert.equal(nextAssignedSet(assignment), 3)
  assert.equal(nextAssignedSet({ ...assignment, setNumber: 3, pendingSetNumbers: [1] }), 1)
  assert.equal(nextAssignedSet({ ...assignment, pendingSetNumbers: [] }), undefined)
})
