import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('the gate schedules one fresh release campaign and refuses incomplete or dirty releases', { timeout: 61000 }, () => {
	const child = spawnSync('python3', ['tests/support/check-release-command.py'], { timeout: 60000, encoding: 'utf8' })
	assert.strictEqual(child.status, 0, child.stderr)
	assert.ok(child.stdout.includes('release argument handling passed'))
})
