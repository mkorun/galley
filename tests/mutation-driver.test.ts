import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('G-43: fresh mutation campaigns use a copy, passing baselines and conclusive outcomes', { timeout: 31000 }, () => {
	// Exercise UTF-8 fixtures and Bun output even with Python's legacy locale encoding.
	const child = spawnSync('python3', ['tests/support/check-mutation-driver.py'], {
		encoding: 'utf8', timeout: 30000,
		env: { ...process.env, LC_ALL: 'C', PYTHONCOERCECLOCALE: '0', PYTHONUTF8: '0', PYTHONIOENCODING: 'utf-8' },
	})
	assert.strictEqual(child.status, 0, child.stderr)
	const output = child.stdout
	assert.ok(output.includes('fresh campaigns, copy isolation, baselines, --bail, loop budget and kill reporting passed'))
	assert.ok(output.includes(process.platform === 'win32' ? 'Real-signal checks skipped on Windows' : 'Real-signal checks passed:'))
	console.log(output.trim())
})
