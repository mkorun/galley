import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

// ADR-014: Block-tags on their own line get their "own" newline stripped.
// The backward strip removes only trailing spaces/tabs (keeps the \n of the preceding line).
// The forward strip removes leading [ \t]*\n (the tag's own line-ending).
//
// Result: block-tag lines disappear; surrounding content newlines are preserved.

describe('ADR-014 — bidirectional whitespace stripping', () => {

	// ── {#if} ─────────────────────────────────────────────────────────────────

	test('{#if} on own line — tag lines removed, content newlines kept', async () => {
		assert.strictEqual(await render(
			'<div>\n{#if show}\n  content\n{/if}\n</div>',
			{ show: true },
		), '<div>\n  content\n</div>')
	})

	test('{#if} false — no blank line where the block was', async () => {
		assert.strictEqual(await render(
			'before\n{#if show}\n  hidden\n{/if}\nafter',
			{ show: false },
		), 'before\nafter')
	})

	test('{:else} branch — tag lines removed', async () => {
		assert.strictEqual(await render(
			'<p>\n{#if a}\nyes\n{:else}\nno\n{/if}\n</p>',
			{ a: false },
		), '<p>\nno\n</p>')
	})

	test('{:else} true branch — same', async () => {
		assert.strictEqual(await render(
			'<p>\n{#if a}\nyes\n{:else}\nno\n{/if}\n</p>',
			{ a: true },
		), '<p>\nyes\n</p>')
	})

	test('{:else if} — correct branch, tag lines removed', async () => {
		assert.strictEqual(await render(
			'[\n{#if x}\nA\n{:else if y}\nB\n{:else}\nC\n{/if}\n]',
			{ x: false, y: true },
		), '[\nB\n]')
	})

	// ── {#each} ───────────────────────────────────────────────────────────────

	test('{#each} on own line — tag lines removed', async () => {
		assert.strictEqual(await render(
			'<ul>\n{#each items as item}\n<li>{ item }</li>\n{/each}\n</ul>',
			{ items: ['a', 'b'] },
		), '<ul>\n<li>a</li>\n<li>b</li>\n</ul>')
	})

	test('{#each} empty array — no blank line', async () => {
		assert.strictEqual(await render(
			'before\n{#each items as item}\n{ item }\n{/each}\nafter',
			{ items: [] },
		), 'before\nafter')
	})

	// ── inline (no stripping) ─────────────────────────────────────────────────

	test('inline block tag — not on own line, no stripping', async () => {
		assert.strictEqual(await render(
			'x{#if show}y{/if}z',
			{ show: true },
		), 'xyz')
	})

	test('tag with non-whitespace before it on same line — no backward strip', async () => {
		// "text " is not pure-whitespace last-line → backward condition fails
		// Forward strip still happens (next text starts with \n)
		assert.strictEqual(await render(
			'text {#if show}\ncontent\n{/if}',
			{ show: true },
		), 'text \ncontent\n')
	})

	// ── indented block tags ───────────────────────────────────────────────────

	test('indented block tag — trailing indent stripped, preceding line kept', async () => {
		// "  " trailing indent stripped from "<div>\n  " → "<div>\n"
		assert.strictEqual(await render(
			'<div>\n  {#if show}\n  content\n  {/if}\n</div>',
			{ show: true },
		), '<div>\n  content\n</div>')
	})

	// ── nested blocks ─────────────────────────────────────────────────────────

	test('nested {#if} — inner block strips via wsPrevWasEmpty path', async () => {
		// After outer {#if} strips "\n", the inner {#if} has no prev text.
		// wsPrevWasEmpty allows the inner block to still do a forward strip.
		assert.strictEqual(await render(
			'[\n{#if a}\n{#if b}\nAB\n{/if}\n{/if}\n]',
			{ a: true, b: true },
		), '[\nAB\n]')
	})

	test('indented nested {#if} — both blocks strip correctly', async () => {
		assert.strictEqual(await render(
			'{#if a}\n  {#if b}\n    content\n  {/if}\n{/if}',
			{ a: true, b: true },
		), '    content\n')
	})

	// ── strip: true option ────────────────────────────────────────────────────

	test('strip option compresses whitespace in final output', async () => {
		const galley = (await import('./compiler.ts')).default
		const util  = (await import('../util.ts')).default
		const tpl = await galley(
			'<p>\n  { title }\n</p>',
			{ includes: { import: () => Promise.resolve(''), basedir: '.' }, strip: true },
		)
		const result = tpl.render({ title: 'hi' })
		assert.ok(!result.includes('\n'))
	})

})

 test('G-22 ADR-014: inline expressions and blocks retain their following newline', async () => {
	assert.strictEqual(await render('{ x }{#if p}\nhello{/if}', { x: 'A', p: true }), 'A\nhello')
	assert.strictEqual(await render('<a{#if p}{/if}\nhref="/ok">'), '<a\nhref="/ok">')
 })
 test('G-20 strip runs before reading and preserves dynamic whitespace', async () => {
	const galley = (await import('../index.ts')).default
	const util = (await import('../util.ts')).default
	const blocked = await galley('<a hr\nef="{ u }">', { strip: true })
	assert.throws(() => blocked.render({ u: 'javascript:x' }), { message: /G5001/ })
	const template = await galley('{@const n = 1}{#snippet s()}<i> x </i>{/snippet}{#if p}<b>{ v }</b>{/if}{#each xs as x}<i>{ x }</i>{/each}{@partial p.sort}<p>  ', { strip: true, includes: { import: async () => '<em>\nx</em>' } })
	assert.strictEqual(await template.render({ p: true, v: '\n  < x', xs: ['\n '] }), '<b>\n  &lt; x</b><i>\n </i><em>x</em><p>')
 })
