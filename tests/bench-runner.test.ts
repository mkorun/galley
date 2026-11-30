import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('benchmark runner requires an output directory and keeps results there', { timeout: 31000 }, () => {
	const child = spawnSync('python3', ['tests/support/check-bench-runner.py'], { encoding: 'utf8', timeout: 30000 })
	assert.strictEqual(child.status, 0, child.stderr)
})
