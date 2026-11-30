import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { runChromium } from '../differential/chromium.ts'

test('Chromium wrapper uses GALLEY_CHROMIUM, defaults only when unset and names startup failures', () => {
	const previous = process.env.GALLEY_CHROMIUM
	const success = { status: 0, stdout: new Uint8Array(), stderr: new Uint8Array() }
	const spawn = mock.fn(() => success)
	try {
		for (const executable of [undefined, '/custom/browser with spaces', '']) {
			if (executable === undefined) delete process.env.GALLEY_CHROMIUM
			else process.env.GALLEY_CHROMIUM = executable
			runChromium(['--version'], 1234, spawn)
			assert.deepStrictEqual(spawn.mock.calls.at(-1)?.arguments, [executable ?? 'chromium', ['--version'], { timeout: 1234, maxBuffer: 64 * 1024 * 1024 }])
		}
		process.env.GALLEY_CHROMIUM = '/missing/browser'
		spawn.mock.mockImplementation(() => { throw new Error('not found') })
		assert.throws(() => runChromium(['--version'], 1234, spawn), { message: /GALLEY_CHROMIUM="\/missing\/browser"/ })
		spawn.mock.mockImplementation(() => ({ ...success, status: 1, stderr: new TextEncoder().encode('cannot start') }))
		assert.throws(() => runChromium(['--version'], 1234, spawn), { message: /cannot start/ })
		assert.strictEqual(spawn.mock.callCount(), 5)
	} finally {
		if (previous === undefined) delete process.env.GALLEY_CHROMIUM
		else process.env.GALLEY_CHROMIUM = previous
	}
})


test('Chromium timeouts name the timeout and selected executable', () => {
	const previous = process.env.GALLEY_CHROMIUM
	process.env.GALLEY_CHROMIUM = process.execPath
	try {
		assert.throws(() => runChromium(['-e', 'while (true) {}'], 30), { message: /timeout after 30 ms/ })
	} finally {
		if (previous === undefined) delete process.env.GALLEY_CHROMIUM
		else process.env.GALLEY_CHROMIUM = previous
	}
})
