import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'

const bindings = (name: string) => [
	`{#each xs as ${name}}{ ${name} }{/each}`,
	`{#each xs as item, ${name}}{ ${name} }{/each}`,
	`{#snippet s(${name})}{ ${name} }{/snippet}{@render s(value)}`,
	`{@const ${name} = value}{ ${name} }`,
	`{#snippet ${name}()}ok{/snippet}{@js}return ''{@js}`,
]

test('B1: every binding refuses engine-invalid names and generated globals with a place', async () => {
	for (const name of ['class', 'new', 'let', 'eval', 'arguments', 'yield', 'implements', 'interface', 'await', 'String', 'Object', 'Array', 'TypeError', 'undefined']) {
		for (const source of bindings(name)) {
			const error = await galley(source, { sourceId: 'bindings.chase', allowCode: true }).catch(error => error)
			assert.ok(error instanceof GalleyDiagnosticError, source)
			assert.strictEqual(error.diagnostic.code, 'G3007', source)
			assert.ok(error.message.includes(name))
			assert.ok(error.message.includes('bindings.chase:1:1'))
			assert.strictEqual((await lint(source, { allowCode: true })).some(item => item.code === 'G3007'), true)
		}
	}
	for (const name of ['async', 'of', 'from', 'get', 'set', 'constructor']) {
		for (const source of bindings(name)) assert.strictEqual((await lint(source, { allowCode: true })).some(item => item.severity === 'error'), false)
	}
	await assert.rejects(galley('{@const await = 1}{@js}return await Promise.resolve(1){@js}', { allowCode: true }), { message: /G3007/ })
	await assert.rejects(galley('{#snippet s(Array)}{#each xs as x}{ x }{/each}{/snippet}{@render s(value)}'), { message: /G3007/ })
	await assert.rejects(galley('{#each xs as Object}{#each xs as x}{ x }{/each}{/each}'), { message: /G3007/ })
})

test('B1: only snippet names bound for JS must pass the binding questions', async () => {
	for (const name of ['new', 'String', 'undefined']) {
		const source = `{#snippet ${name}(x)}{ x }{/snippet}{@render ${name}(1)}`
		assert.strictEqual(await (await galley(source)).render({}), '1')
		await assert.rejects(galley(source + "{@js}return ''{@js}", { allowCode: true }), { message: /G3007/ })
	}
	await assert.rejects(galley('{#snippet s(x)}[{ x }]{/snippet}{@const undefined = "LEAK"}{@render s()}'), { message: /G3007/ })
})

test('B1: duplicate declarations report the second source, including expanded partials', async () => {
	for (const [source, second] of [
		['{@const a = 1}{@const a = 2}', '{@const a = 2}'],
		['{#snippet s(x)}{@const x = 1}{ x }{/snippet}{@render s(value)}', '{@const x = 1}'],
		...['length', 'isFirst', 'isLast'].map(name => [`{#each xs as x}{@const ${name} = 5}{ ${name} }{/each}`, `{@const ${name} = 5}`]),
		['{#snippet s(x)}x{/snippet}{@const s = 1}{@js}return s(){@js}', '{@const s = 1}'],
		['{@const s = 1}{#snippet s(x)}x{/snippet}{@js}return s(){@js}', '{#snippet s(x)}'],
		['{#snippet s(x)}{#snippet x(y)}b{/snippet}{@js}return x(1){@js}{/snippet}{@render s(1)}', '{#snippet x(y)}'],
	] as const) {
		const error = await galley(source!, { allowCode: true }).catch(error => error)
		assert.ok(error instanceof GalleyDiagnosticError, source)
		assert.strictEqual(error.diagnostic.code, 'G3021')
		assert.strictEqual(error.diagnostic.span.start, source!.indexOf(second!))
		assert.strictEqual((await lint(source!, { allowCode: true })).some(item => item.code === 'G3021'), true)
	}
	const options = { includes: { import: async () => '{@const a = 1}' } }
	const error = await galley('{@partial const.sort}{@partial const.sort}', options).catch(error => error)
	assert.ok(error instanceof GalleyDiagnosticError)
	assert.strictEqual(error.diagnostic.code, 'G3021')
	assert.strictEqual(error.diagnostic.span.source.id, './const.sort')
	assert.ok(error.message.includes('const.sort:1:1'))
	assert.ok(error.diagnostic.message.includes('{@partial const.sort} at <template>:1:1'))
	assert.ok(error.diagnostic.message.includes('{@partial const.sort} at <template>:1:22'))
	assert.ok(!error.diagnostic.help.includes('Rename the second declaration'))
})

test('B1: inner constants shadow parameters and loop items; unscripted snippets have no JS binding', async () => {
	for (const [source, output] of [
		['{#snippet s(x)}{#if x}{@const x = 2}{ x }{/if}{/snippet}{@render s(value)}', '2'],
		['{#each xs as x}{@const x = 2}{ x }{/each}', '2'],
		['{#each xs as x, i}{@const i = 2}{ i }{/each}', '2'],
		['{#snippet s()}snippet{/snippet}{@const s = 1}{ s }{@render s()}', '1snippet'],
		['{@const a = 1}{#if value}{@const a = 2}{ a }{/if}{ a }', '21'],
		['{@const a = 1}{#each empty as x}{:else}{@const a = 2}{ a }{/each}{ a }', '21'],
		['{#snippet s()}outer{/snippet}{@const s = 1}{#if value}{#snippet s()}inner{/snippet}{@js}return s(){@js}{/if}{ s }', 'inner1'],
		['{ missing ?? value }', 'V'],
	]) assert.strictEqual(await (await galley(source!, { allowCode: true })).render({ xs: [1], value: 'V' }), output!)
})


test('B1: an engine failure other than invalid binding syntax is not hidden', async () => {
	const original = globalThis.Function
	try {
		globalThis.Function = function () { throw new EvalError('engine unavailable') } as unknown as FunctionConstructor
		await assert.rejects(lint('{@const uncachedEngineFailure = 1}'), { message: /engine unavailable/ })
	} finally { globalThis.Function = original }
})


test('B1: binding answers are cached per name across lint calls', async () => {
	const original = globalThis.Function
	let questions = 0
	try {
		globalThis.Function = function (...args: string[]) { questions++; return original(...args) } as FunctionConstructor
		for (let i = 0; i < 3; i++) await lint('{@const cachedBindingAnswer = 1}')
		assert.strictEqual(questions, 1)
	} finally { globalThis.Function = original }
})
