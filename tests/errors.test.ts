import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

// Error detection — ported from v1 test suite

describe('unclosed blocks', () => {

	test('unclosed {#if} throws with tag name and line', async () => {
		await assert.rejects(render('{#if flag}text', { flag: true }), { message: /line 1.*unclosed.*flag/i })
	})

	test('unclosed {#each} throws', async () => {
		await assert.rejects(render('{#each items as item}<li>{ item }</li>', { items: ['a'] }), { message: /unclosed.*items/i })
	})

	test('reports the correct line number of the opening tag', async () => {
		const tpl = 'line1\nline2\n{#if flag}\ntext'
		await assert.rejects(render(tpl, { flag: true }), { message: /line 3/ })
	})

})

describe('unmatched closing tags', () => {

	test('{/if} without matching {#if} throws', async () => {
		await assert.rejects(render('text{/if}', {}), { message: /without matching/i })
	})

	test('{/each} without matching {#each} throws', async () => {
		await assert.rejects(render('text{/each}', {}), { message: /without matching/i })
	})

})

describe('type mismatch', () => {

	test('closing {/each} inside {#if} throws', async () => {
		await assert.rejects(render('{#if flag}{/each}{/if}', { flag: true }), { message: /without matching/i })
	})

	test('closing {/if} inside {#each} throws', async () => {
		await assert.rejects(render('{#each items as item}{/if}{/each}', { items: ['a'] }), { message: /without matching/i })
	})

})

describe('valid nesting still works', () => {

	test('nested {#if} blocks compile and render correctly', async () => {
		const tpl = '{#if a}{#if b}both{/if}only-a{/if}'
		assert.strictEqual(await render(tpl, { a: true,  b: true  }), 'bothonly-a')
		assert.strictEqual(await render(tpl, { a: true,  b: false }), 'only-a')
		assert.strictEqual(await render(tpl, { a: false, b: false }), '')
	})

	test('{#if} with {:else} inside outer block', async () => {
		const tpl = '{#if a}{#if b}both{:else}only-a{/if}{/if}'
		assert.strictEqual(await render(tpl, { a: true,  b: true  }), 'both')
		assert.strictEqual(await render(tpl, { a: true,  b: false }), 'only-a')
		assert.strictEqual(await render(tpl, { a: false             }), '')
	})

	test('{#each} inside {#if}', async () => {
		const tpl = '{#if items}<ul>{#each items as item}<li>{ item }</li>{/each}</ul>{/if}'
		assert.strictEqual(await render(tpl, { items: ['a', 'b'] }), '<ul><li>a</li><li>b</li></ul>')
		assert.strictEqual(await render(tpl, {}), '')
	})

})
