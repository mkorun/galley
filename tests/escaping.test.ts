import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('Backslash escaping of Chase tags', () => {

	test('\\{ escapes expression tag', async () => {
		assert.strictEqual(await render('\\{ meta.title }'), '{ meta.title }')
	})

	test('\\{# escapes block tag', async () => {
		assert.strictEqual(await render('\\{#if show}yes\\{/if}', { show: true }), '{#if show}yes{/if}')
	})

	test('\\{@ escapes directive', async () => {
		assert.strictEqual(await render('\\{@raw markup}'), '{@raw markup}')
	})

	test('backslash only escapes immediately preceding tag', async () => {
		assert.strictEqual(await render('A\\{ expr }B{ title }', { title: 'T' }), 'A{ expr }BT')
	})

})
