import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'
import { render } from './helpers.ts'

// Regression tests for three code-injection vectors found in review (2026-08-17):
// bracket-notation paths, pipe arguments, and comparison-RHS string literals
// could all smuggle arbitrary JS into the generated render function — even
// with allowCode:false and no {@js} block involved. Fixed by validating the
// content spliced into generated code at each of these points.

describe('bracket-notation paths reject non-path content', () => {
	test('quoted special dot segment cannot escape generated property access', async () => {
		;(globalThis as any).__PWNED = false
		await assert.rejects(render('{ meta.bad-"].constructor }', { meta: {} }), { message: /G3019/ })
		assert.strictEqual((globalThis as any).__PWNED, false)
	})

	test('function-call payload in bracket path fails compilation without executing', async () => {
		;(globalThis as any).__PWNED = false
		await assert.rejects(render(
			`{ meta[$.constructor.constructor('globalThis.__PWNED=true')()] }`,
			{ meta: { title: 'x' } },
		), { message: /G3019/ })
		assert.strictEqual((globalThis as any).__PWNED, false)
	})

	test('nested brackets fail compilation instead of producing broken JS', async () => {
		await assert.rejects(render(`{ meta[tags[0]] }`, { meta: { a: 1 }, tags: ['a'] }), { message: /G3019/ })
	})

	test('plain numeric index still resolves', async () => {
		assert.strictEqual(await render('{ items[0] }', { items: ['first', 'second'] }), 'first')
	})

	test('scope-variable index in a loop still resolves', async () => {
		assert.strictEqual(await render('{#each items as item, i}{ items[i] }{/each}', { items: ['a', 'b'] }), 'ab')
	})

	test('string-key bracket access still resolves', async () => {
		assert.strictEqual(await render(`{ meta['og:title'] }`, { meta: { 'og:title': 'Hi' } }), 'Hi')
	})

})

describe('{#each} collection expression rejects code injection', () => {

	test('function-call payload as collection throws a compile error', async () => {
		await assert.rejects(render(
			`{#each meta[$.constructor.constructor('return [1]')()] as x}{ x }{/each}`,
			{ meta: {} },
		), { message: /Invalid collection expression/i })
	})

})

describe('pipe arguments reject non-literal, non-path content', () => {

	test('call-expression pipe argument fails compilation without executing', async () => {
		;(globalThis as any).__PWNED = false
		await assert.rejects(render(
			`{ meta.title | dateFormat(($.constructor.constructor('globalThis.__PWNED=true')(),0)) }`,
			{ meta: { title: 'x' } },
		), { message: /G3019/ })
		assert.strictEqual((globalThis as any).__PWNED, false)
	})

	test('single literal arg still works', async () => {
		assert.strictEqual(await render('{ title | truncate(5) }', { title: 'hello world' }), 'hello…')
	})

	test('multiple comma-separated literal args still work', async () => {
		assert.strictEqual(await render("{ title | truncate(5, '...') }", { title: 'hello world' }), 'hello...')
	})

	test('scope-path arg still works', async () => {
		const result = await render("{ d | dateFormat(meta.lang) }", { d: '2024-01-15', meta: { lang: 'en' } })
		assert.ok(result.includes('2024'))
	})

})

describe('comparison RHS rejects code injection disguised as a string literal', () => {

	test('string-concatenation payload is rejected at compile time', async () => {
		await assert.rejects(render(
			`{#if status === 'x'+($.constructor.constructor('return 1')())+'y'}HIT{/if}`,
			{ status: 'x' },
		))
	})

	test('plain string-literal comparison still works', async () => {
		assert.strictEqual(await render(`{#if status === 'published'}live{/if}`, { status: 'published' }), 'live')
		assert.strictEqual(await render(`{#if status === 'published'}live{/if}`, { status: 'draft' }), '')
	})

	test('number-literal comparison still works', async () => {
		assert.strictEqual(await render('{#if count > 0}yes{/if}', { count: 3 }), 'yes')
	})

	test('path-vs-path comparison still works', async () => {
		assert.strictEqual(await render('{#if a === b}equal{/if}', { a: 'x', b: 'x' }), 'equal')
	})

})

describe('string literals require two quotes and generate code from their values', () => {
	test('lone quotes are diagnostics in directives and outputs', async () => {
		for (const quote of ["'", '"']) {
			for (const [source, code] of [[`{#if ${quote}}x{/if}`, 'G1001'], [`{@const x = ${quote}}a`, 'G2108'], [`{@raw value | oneOf(${quote})}`, 'G1001']]) {
				const error = await galley(source!).catch(error => error)
				assert.ok(error instanceof GalleyDiagnosticError)
				assert.strictEqual(error.diagnostic.code, code)
				assert.deepStrictEqual((await lint(source!))[0], error.diagnostic)
			}
			for (const source of [`{ ${quote} }`, `{ value | oneOf(${quote}) }`]) {
				await assert.rejects(galley(source), { message: /G3019/ })
				assert.strictEqual((await lint(source))[0]!.code, 'G3019')
			}
		}
	})

	test('lone quotes cannot turn intervening tag-like text into JavaScript', async () => {
		const target = globalThis as typeof globalThis & { canary?: string }
		delete target.canary
		try {
			for (const quote of ["'", '"']) {
				const value = '}+(globalThis.canary=`ran without allowCode`)+{/if}{#if b === '
				const source = `{#if a === ${quote}${value}${quote}}x{/if}`
				const result = await galley(source, { allowCode: false }).catch(error => error)
				if (!(result instanceof Error)) result.render({})
				assert.strictEqual(target.canary, undefined)
				assert.ok(result instanceof GalleyDiagnosticError)
				assert.strictEqual(result.diagnostic.code, 'G1001')
				assert.deepStrictEqual(await lint(source), [result.diagnostic])
			}
		} finally {
			delete target.canary
		}
	})

	test('generated string literals serialize the parsed value', async () => {
		const template = await galley(`{@const text = 'a"b'}{ text }`, { debug: true })
		assert.strictEqual(template.render({}), 'a&quot;b')
		assert.ok(template.source.includes(JSON.stringify('a"b')))
		for (const literal of ["''", '""']) assert.strictEqual((await galley(`{@raw ${literal}}`)).render({}), '')
	})
})

describe('special data keys require a root path and never become generated JavaScript', () => {
	test('plus payload cannot reach a JavaScript global from ordinary output', async () => {
		process.env.GALLEY_INJECTION_SECRET = 'TOP-SECRET'
		try {
			await assert.rejects(render('{ a+process.env.GALLEY_INJECTION_SECRET }', {}), { message: /G3019/ })
			assert.strictEqual(await render('{ $.a+process.env.GALLEY_INJECTION_SECRET }', {}), '')
			assert.strictEqual(await render('{ $.a+process.env.GALLEY_INJECTION_SECRET }', {
				'a+process': { env: { GALLEY_INJECTION_SECRET: 'data-only' } },
			}), 'data-only')
		} finally {
			delete process.env.GALLEY_INJECTION_SECRET
		}
	})

	test('special roots are safe in const, if, each and pipe arguments', async () => {
		process.env.GALLEY_INJECTION_SECRET = 'TOP-SECRET'
		try {
			assert.strictEqual(await render('{@const x = $.a+process.env.GALLEY_INJECTION_SECRET}{x}', {}), '')
			assert.strictEqual(await render('{#if $.a+process.env.GALLEY_INJECTION_SECRET}yes{/if}', {}), '')
			assert.strictEqual(await render('{#each $.a+process.env as value}{value}{/each}', {}), '')
			assert.strictEqual(await render('{ value | truncate($.a+process.env.LIMIT) }', { value: 'abcdef' }), 'abcdef')
		} finally {
			delete process.env.GALLEY_INJECTION_SECRET
		}
	})

	test('colon root uses safe key access and lint remains side-effect free', async () => {
		assert.strictEqual(await render('{$.og:title}', { 'og:title': 'Open Graph' }), 'Open Graph')
		assert.deepStrictEqual((await lint('{a+process.env.SECRET}')).map(item => item.code), ['G3019'])
		assert.deepStrictEqual(await lint('{$.a+process.env.SECRET}'), [])
	})

	test('bare "$" root addresses the context object, not a JavaScript binding, and does not reopen injection', async () => {
		process.env.GALLEY_INJECTION_SECRET = 'TOP-SECRET'
		try {
			// "$" resolves to the data object itself — never to the outer render-function scope.
			assert.strictEqual(await render('{@const whole = $}{ whole.title }', { title: 'ok' }), 'ok')
			// Only an exact "$" root gets this treatment; "$"-prefixed roots stay ordinary data keys.
			assert.strictEqual(await render('{ $process }', { '$process': 'data-only' }), 'data-only')
			assert.strictEqual(await render('{ $process.env.GALLEY_INJECTION_SECRET }', {}), '')
		} finally {
			delete process.env.GALLEY_INJECTION_SECRET
		}
	})
})
