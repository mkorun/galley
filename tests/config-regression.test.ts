import assert from 'node:assert/strict'
import { test } from 'node:test'
import { render } from './helpers.ts'

test('G-43: a comment after a multiline config removes the indentation before the config', async () => {
	for (const newline of ['\n', '\r\n']) {
		for (const suffix of [newline + 'rest', '']) {
			const source = ['a', '  <galley:config>', 'k: v', '</galley:config><!-- c -->'].join(newline) + suffix
			assert.strictEqual(await render(source), suffix ? 'a' + newline + 'rest' : 'a')
		}
	}
})
