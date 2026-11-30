import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render, renderCode } from './helpers.ts'

describe('{@js} blocks', () => {

	// ── allowCode guard ───────────────────────────────────────────────────────

	test('throws when allowCode is false (default)', async () => {
		assert.rejects(render('{@js}return "x"{@js}'), { message: /allowCode/ })
	})

	// ── basic output ──────────────────────────────────────────────────────────

	test('return value is inserted unescaped', async () => {
		assert.strictEqual(await renderCode('{@js}return "<b>bold</b>"{@js}'), '<b>bold</b>')
	})

	test('return string concatenation', async () => {
		assert.strictEqual(await renderCode('{@js}return "hel" + "lo"{@js}'), 'hello')
	})

	test('multiline block', async () => {
		assert.strictEqual(await renderCode(`{@js}
  const a = 1
  const b = 2
  return String(a + b)
{@js}`), '3')
	})

	test('null return outputs empty string', async () => {
		assert.strictEqual(await renderCode('{@js}return null{@js}'), '')
	})

	test('no return outputs empty string', async () => {
		assert.strictEqual(await renderCode('{@js}const x = 1{@js}'), '')
	})

	// ── context access ────────────────────────────────────────────────────────

	test('accesses $ context', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return $.meta.title{@js}',
			{ meta: { title: 'From context' } }
		), 'From context')
	})

	test('accesses nested $ path', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return $.site.lang.toUpperCase(){@js}',
			{ site: { lang: 'de' } }
		), 'DE')
	})

	// ── output is NOT HTML-escaped ────────────────────────────────────────────

	test('output is unescaped — HTML passthrough', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return `<time datetime="${$.iso}">${$.display}</time>`{@js}',
			{ iso: '2026-05-27', display: '27. Mai 2026' }
		), '<time datetime="2026-05-27">27. Mai 2026</time>')
	})

	test('output is unescaped — angle brackets not escaped', async () => {
		assert.strictEqual(await renderCode('{@js}return "<script>alert(1)</script>"{@js}'), '<script>alert(1)</script>')
	})

	// ── surrounding template ──────────────────────────────────────────────────

	test('inline with surrounding content', async () => {
		assert.strictEqual(await renderCode(
			'<p>{@js}return $.title{@js}</p>',
			{ title: 'Hello' }
		), '<p>Hello</p>')
	})

	test('multiple js blocks in one template', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return $.a{@js} and {@js}return $.b{@js}',
			{ a: 'foo', b: 'bar' }
		), 'foo and bar')
	})

	// ── async / await ─────────────────────────────────────────────────────────

	test('await resolves a Promise', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return await Promise.resolve("async result"){@js}'
		), 'async result')
	})

	test('render() returns Promise<string> when allowCode: true', async () => {
		const galley = (await import('./compiler.ts')).default
		const tpl = await galley('{@js}return "x"{@js}', {
			includes: { import: () => Promise.resolve(''), basedir: '.' },
			allowCode: true,
		})
		const result = tpl.render({})
		assert.ok(result instanceof Promise)
		assert.strictEqual(await result, 'x')
	})

	// ── in loop context ───────────────────────────────────────────────────────

	test('accesses loop variable via $', async () => {
		// Loop vars are local JS variables — accessible in {@js} via closure
		assert.strictEqual(await renderCode(
			'{#each items as item}{@js}return item.name.toUpperCase(){@js} {/each}',
			{ items: [{ name: 'alpha' }, { name: 'beta' }] }
		), 'ALPHA BETA ')
	})

	// ── ported from v1 code-blocks suite ─────────────────────────────────────

	test('ternary expression', async () => {
		assert.strictEqual(await renderCode('{@js}return $.x > 0 ? "pos" : "neg"{@js}', { x: 5 }), 'pos')
		assert.strictEqual(await renderCode('{@js}return $.x > 0 ? "pos" : "neg"{@js}', { x: -1 }), 'neg')
	})

	test('arithmetic expression', async () => {
		assert.strictEqual(await renderCode('{@js}return String(2 + 2){@js}'), '4')
	})

	test('accesses loop variable by name (closure)', async () => {
		assert.strictEqual(await renderCode(
			'{#each items as item}{@js}return item.label{@js}{/each}',
			{ items: [{ label: 'A' }, { label: 'B' }] }
		), 'AB')
	})

	test('separator pattern in loop via index', async () => {
		assert.strictEqual(await renderCode(
			'{#each items as item, i}{@js}return item{@js}{@js}return i < 2 ? "·" : ""{@js}{/each}',
			{ items: ['a', 'b', 'c'] }
		), 'a·b·c')
	})

	test('conditional return pattern', async () => {
		const tpl = `{@js}if ($.show) { return '<span>visible</span>' } return ''{@js}`
		assert.strictEqual(await renderCode(tpl, { show: true }), '<span>visible</span>')
		assert.strictEqual(await renderCode(tpl, { show: false }), '')
	})

	test('multi-line block with context', async () => {
		const tpl = `{@js}
			const lang = $.meta.lang
			return 'lang=' + lang
		{@js}`
		assert.strictEqual(await renderCode(tpl, { meta: { lang: 'de' } }), 'lang=de')
	})

	test('computed HTML from template literal', async () => {
		assert.strictEqual(await renderCode(
			'{@js}return `<b>${$.title}</b>`{@js}',
			{ title: 'Test' }
		), '<b>Test</b>')
	})

	test('accesses outer context while in loop', async () => {
		assert.strictEqual(await renderCode(
			'{#each items as item}{@js}return item + "-" + $.title{@js} {/each}',
			{ items: ['a', 'b'], title: 'X' }
		), 'a-X b-X ')
	})

	test('multi-line with array join', async () => {
		const tpl = `{@js}
			const parts = $.items.join(', ')
			return '[' + parts + ']'
		{@js}`
		assert.strictEqual(await renderCode(tpl, { items: ['a', 'b', 'c'] }), '[a, b, c]')
	})

})
