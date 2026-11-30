import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'

const render = async (source: string, data: object = {}) => (await galley(source)).render(data)

test('B9: position counts array and object items from one while indices keep their meaning', async () => {
	const source = '{#each xs as x, i}{ position }:{ i }:{ x };{/each}'
	assert.strictEqual(await render(source, { xs: ['A', 'B'] }), '1:0:A;2:1:B;')
	assert.strictEqual(await render(source, { xs: { b: 'B', a: 'A' } }), '1:b:B;2:a:A;')
	assert.strictEqual(await render(source, { xs: [] }), '')
})

test('B9: position shadows every outer binding, nested loops own it and empty fallbacks inherit it', async () => {
	const data = { position: 'ROOT', xs: ['A', 'B'], ys: [1, 2] }
	assert.strictEqual(await render('{ position }{#each xs as x}{ position }/{ $.position };{/each}{ position }', data), 'ROOT1/ROOT;2/ROOT;ROOT')
	assert.strictEqual(await render('{#each xs as x}{ position }[{#each ys as y}{ position }{/each}]{ position };{/each}', data), '1[12]1;2[12]2;')
	assert.strictEqual(await render('{#each xs as x}{#each empty as y}{ position }{:else}{ position }{/each}{/each}', data), '12')
	assert.strictEqual(await render('{#each empty as x}{ position }{:else}{ position }{/each}', data), 'ROOT')
	assert.strictEqual(await render('{@const position = "constant"}{#each xs as x}{ position }/{ $.position };{/each}{ position }', data), '1/ROOT;2/ROOT;constant')
	assert.strictEqual(await render('{#snippet s(position)}{#each xs as x}{ position }/{ $.position };{/each}{ position }{/snippet}{@render s("parameter")}', data), '1/ROOT;2/ROOT;parameter')
})

test('B9: position is discovered in operands, constants, snippet arguments, bodies and partials', async () => {
	const source = '{#each xs as x}{@const n = position}{#snippet s(a, b)}{ a }{ b }{ position }{/snippet}{@render s(n, position)}{#if (position | oneOf(2)) && isLast}Y{/if}{/each}'
	assert.strictEqual(await render(source, { xs: [1, 2] }), '111222Y')
	const partial = await galley('{#each xs as x}{@partial p.sort}{/each}', { includes: { import: async () => '{ position }' } })
	assert.strictEqual(partial.render({ xs: [1, 2] }), '12')
})

test('B9: all loop metadata names share reservation and duplicate-binding rules', async () => {
	for (const name of ['position', 'length', 'isFirst', 'isLast']) {
		for (const names of [name, `x, ${name}`]) await assert.rejects(galley(`{#each xs as ${names}}x{/each}`), { message: /G2213/ })
		assert.strictEqual((await lint(`{#each xs as x}{@const ${name} = 1}{/each}`))[0]?.code, 'G3021')
	}
	assert.strictEqual(await render('{#each xs as x}{#if true}{@const position = 7}{ position }{/if}{ position }{/each}', { xs: [1] }), '71')
})

test('B9: position is generated only when used and needs a counter but no collection size', async () => {
	for (const source of ['{#each xs as x}{ x }{/each}', '{#each xs as x}{ $.position }{/each}', '{#each xs as x}{:else}{ position }{/each}']) {
		const template = await galley(source, { debug: true })
		assert.ok(!template.source.includes('const position='))
		assert.ok(!template.source.includes('let $$n'))
	}
	const template = await galley('{#each xs as x}{ position }{/each}', { debug: true })
	assert.ok(template.source.includes('const position='))
	assert.ok(!template.source.includes('Object.keys'))
	assert.ok(!template.source.includes('const length='))
	assert.strictEqual(template.render({ xs: ['A', 'B'] }), '12')
})
