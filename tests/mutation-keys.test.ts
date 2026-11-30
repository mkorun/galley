import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('G-40: mutation keys survive earlier source edits and cover statement/data-flow loss and lint', { timeout: 31000 }, () => {
	const child = spawnSync('python3', ['tests/support/check-mutation-keys.py'], { encoding: 'utf8', timeout: 30000 })
	assert.strictEqual(child.status, 0, child.stderr)
	assert.ok(child.stdout.includes('stable keys'))
})
