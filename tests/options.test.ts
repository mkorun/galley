import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import galley from './compiler.ts'
import util from '../util.ts'

const noPartials = { import: () => Promise.resolve(''), basedir: '.' }

describe('GalleyOptions', () => {

	// ── debug mode ────────────────────────────────────────────────────────────

	test('debug: true — source property is present', async () => {
		const tpl = await galley('{ title }', { includes: noPartials, debug: true })
		assert.notStrictEqual(tpl.source, undefined)
		assert.strictEqual(typeof tpl.source, 'string')
	})

	test('debug: false (default) — source property absent', async () => {
		const tpl = await galley('{ title }', { includes: noPartials })
		assert.strictEqual(tpl.source, undefined)
	})

	test('debug source contains line comment annotations', async () => {
		const tpl = await galley('{ title }', { includes: noPartials, debug: true })
		assert.ok(tpl.source.includes('// [galley]'))
	})

	// ── strip option ──────────────────────────────────────────────────────────

	test('strip: true — newlines removed and whitespace around tags collapsed', async () => {
		const tpl = await galley(
			'<p>\n  <span>{ title }</span>\n</p>',
			{ includes: noPartials, strip: true },
		)
		// strip removes \n and collapses whitespace around HTML tags
		assert.strictEqual(tpl.render({ title: 'hi' }), '<p><span>hi</span></p>')
	})

	test('strip: false (default) — whitespace preserved', async () => {
		const tpl = await galley(
			'<p>\n  <span>{ title }</span>\n</p>',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({ title: 'hi' }), '<p>\n  <span>hi</span>\n</p>')
	})

	// ── allowCode ────────────────────────────────────────────────────────────

	test('allowCode: false (default) — {@js} throws', async () => {
		await assert.rejects(galley('{@js}return "x"{@js}', { includes: noPartials }), { message: /allowCode/ })
	})

	test('allowCode: true — {@js} renders', async () => {
		const tpl = await galley('{@js}return "ok"{@js}', { includes: noPartials, allowCode: true })
		assert.strictEqual(await tpl.render({}), 'ok')
	})

	// ── empty template ────────────────────────────────────────────────────────

	test('empty template renders empty string', async () => {
		const tpl = await galley('', { includes: noPartials })
		assert.strictEqual(tpl.render({}), '')
	})

	// ── galley:config stripped ───────────────────────────────────────────────

	test('<galley:config> blocks are stripped before rendering', async () => {
		const tpl = await galley(
			'<galley:config>\nkey: value\n</galley:config>hello',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), 'hello')
	})

	// ── stripEmptyMeta ────────────────────────────────────────────────────────

	test('stripEmptyMeta: true (default) — removes <meta content=""> when expression is empty', async () => {
		const tpl = await galley(
			'before\n<meta name="x" content="{ val }">\nafter',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), 'before\nafter')
	})

	test('stripEmptyMeta: true (default) — removes self-closing <meta content=""/> when empty', async () => {
		const tpl = await galley(
			'before\n<meta name="x" content="{ val }"/>\nafter',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), 'before\nafter')
	})

	test('stripEmptyMeta: true (default) — keeps <meta> with non-empty content', async () => {
		const tpl = await galley(
			'<meta name="x" content="{ val }">',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({ val: 'hello' }), '<meta name="x" content="hello">')
	})

	test('stripEmptyMeta: false — preserves <meta content=""> unchanged', async () => {
		const tpl = await galley(
			'before\n<meta name="x" content="{ val }">\nafter',
			{ includes: noPartials, stripEmptyMeta: false },
		)
		assert.strictEqual(tpl.render({}), 'before\n<meta name="x" content="">\nafter')
	})

	test('stripEmptyMeta: true (default) — no content expression → regex not injected, literal content="" preserved', async () => {
		// No expression inside content="..." → hasContentExpr stays false → no regex
		const tpl = await galley(
			'before\n<meta name="x" content="">\nafter',
			{ includes: noPartials },
		)
		// Literal content="" (not from a template expression) is NOT stripped
		assert.strictEqual(tpl.render({}), 'before\n<meta name="x" content="">\nafter')
	})

	test('stripEmptyMeta only removes the tag whose dynamic content is empty', async () => {
		const tpl = await galley(
			'<meta name="literal" content="">\n<meta name="dynamic" content="{ val }">',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), '<meta name="literal" content="">\n')
	})

	test('stripEmptyMeta tracks expressions after a literal attribute prefix', async () => {
		const tpl = await galley('<meta content="{ a }{ b }">', { includes: noPartials })
		assert.strictEqual(tpl.render({}), '')
		assert.strictEqual(tpl.render({ b: 'x' }), '<meta content="x">')
	})

	test('stripEmptyMeta: true — dynamic empty meta from variable is stripped', async () => {
		const tpl = await galley(
			'<meta name="desc" content="{ desc }">',
			{ includes: noPartials, stripEmptyMeta: true },
		)
		assert.strictEqual(tpl.render({ desc: '' }), '')
	})

	test('stripEmptyMeta: true — dynamic non-empty meta is kept', async () => {
		const tpl = await galley(
			'<meta name="desc" content="{ desc }">',
			{ includes: noPartials, stripEmptyMeta: true },
		)
		assert.strictEqual(tpl.render({ desc: 'My description' }), '<meta name="desc" content="My description">')
	})

	// ── stripEmptyMeta: link href stripping ───────────────────────────────────

	test('stripEmptyMeta: true (default) — removes <link href=""> when expression is empty', async () => {
		const tpl = await galley(
			'before\n<link rel="me" href="{ url }">\nafter',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), 'before\nafter')
	})

	test('stripEmptyMeta: true (default) — keeps <link> with non-empty href', async () => {
		const tpl = await galley(
			'<link rel="me" href="{ url }">',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({ url: 'https://github.com/mkorun' }), '<link rel="me" href="https://github.com/mkorun">')
	})

	test('stripEmptyMeta: false — preserves <link href=""> unchanged', async () => {
		const tpl = await galley(
			'before\n<link rel="me" href="{ url }">\nafter',
			{ includes: noPartials, stripEmptyMeta: false },
		)
		assert.strictEqual(tpl.render({}), 'before\n<link rel="me" href="">\nafter')
	})

	test('stripEmptyMeta: true — literal <link href=""> (no expression) is NOT stripped', async () => {
		const tpl = await galley(
			'before\n<link rel="me" href="">\nafter',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({}), 'before\n<link rel="me" href="">\nafter')
	})

	test('stripEmptyMeta: true — multiple links, only empty ones removed', async () => {
		const tpl = await galley(
			'<link rel="me" href="{ a }">\n<link rel="me" href="{ b }">\n<link rel="me" href="{ c }">',
			{ includes: noPartials },
		)
		assert.strictEqual(tpl.render({ a: 'https://github.com', c: 'https://npm.com' }), '<link rel="me" href="https://github.com">\n<link rel="me" href="https://npm.com">')
	})

})

// ── util.stripWhitespace — direct unit tests ──────────────────────────────────

describe('util.stripWhitespace', () => {

	test('removes all newlines', () => {
		assert.strictEqual(util.stripWhitespace('a\nb\nc'), 'abc')
	})

	test('collapses whitespace before <', () => {
		assert.strictEqual(util.stripWhitespace('  <p>'), '<p>')
		assert.strictEqual(util.stripWhitespace('\t  <p>'), '<p>')
	})

	test('collapses whitespace between ><', () => {
		assert.strictEqual(util.stripWhitespace('></p>  <p>'), '></p><p>')
	})

	test('collapses trailing whitespace after >', () => {
		assert.strictEqual(util.stripWhitespace('<p>  '), '<p>')
	})

	test('returns non-string values unchanged', () => {
		assert.strictEqual(util.stripWhitespace(null as any), null)
		assert.strictEqual(util.stripWhitespace('' as any), '')
		assert.strictEqual(util.stripWhitespace(42 as any), 42 as any)
	})

})
