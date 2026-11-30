import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import galley, { lint } from '../index.ts'

test('templates without dynamic metadata generate the same code with metadata removal enabled or disabled', async () => {
	for (const source of ['<a href="{ url }">link</a>', '<meta content="static"><p>{ title }</p>']) {
		const enabled = await galley(source, { debug: true })
		const disabled = await galley(source, { debug: true, stripEmptyMeta: false })
		assert.strictEqual(enabled.source, disabled.source)
	}
})

test('scripted snippet analysis is shared with the reader and spans survive strip', async () => {
	const source = '{#snippet s()}\n x\n{/snippet}{#each xs as x}{@js}return s(){@js}{/each}'
	const add = Set.prototype.add
	let marks = 0
	const marking = mock.method(Set.prototype, 'add', function (this: Set<unknown>, value: unknown) {
		// Each marking pass adds the declaration span of the snippet callable from JS.
		if (typeof value === 'object' && value !== null && 'source' in value && 'start' in value && value.start === 0) marks++
		return add.call(this, value)
	})
	try {
		for (const strip of [false, true]) {
			const options = { strip, allowCode: true }
			marks = 0
			const template = await galley(source, options)
			assert.strictEqual(marks, 1)
			assert.strictEqual(await template.render({ xs: [1] }), strip ? ' x' : ' x\n')
			marks = 0
			assert.deepStrictEqual((await lint(source, options)).filter(d => d.severity === 'error'), [])
			assert.strictEqual(marks, 1)
		}
	} finally { marking.mock.restore() }
})

test('a template without JS does not walk snippet scopes to mark bindings', async () => {
	let marked = 0
	const add = Set.prototype.add
	const spy = mock.method(Set.prototype, 'add', function (this: Set<unknown>, value: unknown) {
		if (typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'snippet') marked++
		return add.call(this, value)
	})
	try {
		assert.strictEqual((await galley('{#snippet s()}x{/snippet}{@render s()}')).render({}), 'x')
		// Lint records the declaration and its use; marking would add it again to the visible set.
		assert.strictEqual(marked, 2)
	} finally { spy.mock.restore() }
})

test('loop metadata collisions retain the loop declaration source through partials', async () => {
	const source = '{@partial outer.sort}'
	const options = { includes: { basedir: 'parts', import: async (path: string) => path.endsWith('outer.sort') ? '{#each xs as x}{@partial inner.sort}{/each}' : '{@const position = 1}' } }
	const diagnostics = await lint(source, options)
	assert.strictEqual(diagnostics.length, 1)
	assert.strictEqual(diagnostics[0]!.code, 'G3021')
	assert.strictEqual(diagnostics[0]!.message, 'The name position is declared twice in the same generated scope: {@partial outer.sort} at <template>:1:1 -> parts/outer.sort:1:1 and {@partial outer.sort} at <template>:1:1 -> {@partial inner.sort} at parts/outer.sort:1:16 -> parts/inner.sort:1:1')
	await assert.rejects(galley(source, options), { message: /G3021/ })
	assert.strictEqual((await galley('{#each xs as x}{#if x}{@const position = 3}{ position }{/if}{:else}{@const position = 4}{ position }{/each}')).render({ xs: [] }), '4')
})

test('a loop without declarations builds no metadata-name map', async () => {
	let entries = 0
	const set = Map.prototype.set
	const spy = mock.method(Map.prototype, 'set', function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
		if (['length', 'isFirst', 'isLast', 'position'].includes(key as string) && Array.isArray(value)) entries++
		return set.call(this, key, value)
	})
	try {
		assert.strictEqual((await galley('{#each xs as x}{ x }{/each}')).render({ xs: [1] }), '1')
		assert.strictEqual(entries, 0)
	} finally { spy.mock.restore() }
})
