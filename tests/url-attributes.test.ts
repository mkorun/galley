import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

// What a render writes into a URL attribute may make no URL of another scheme, nor another host without one (G5001).
describe('URL attributes', () => {
	const template = '<a href="{ u }">x</a>'

	test('write a relative URL and one of http, https, mailto, tel as they are', async () => {
		for (const u of ['/a/', 'b.png', '#f', '?q=1', '', 'https://example.com/x', 'HTTP://example.com', 'mailto:a@b.c', 'tel:+491'])
			assert.strictEqual(await render(template, { u }), `<a href="${u}">x</a>`)
	})

	test('stop at another scheme, however a browser would read it, and at another host without a scheme', async () => {
		for (const u of ['javascript:alert(1)', ' javascript:x', '\tjava\nscript:x', 'JAVASCRIPT:x', 'data:text/html,x', 'vbscript:x', '//evil.example/x', '\\\\evil.example', '/\\evil.example'])
			await assert.rejects(render(template, { u }), { message: /^G5001: href=.* is no URL a template may write there/ })
	})

	test('check every URL attribute, quoted either way, and a value only as the start of a URL', async () => {
		for (const t of ['<img src="{ u }">', "<img src='{ u }'>", '<form action="{ u }">', '<video poster="{ u }">', '<blockquote cite="{ u }">', '<use xlink:href="{ u }">', '<a\n  class="x"\n  HREF="{ u }">'])
			await assert.rejects(render(t, { u: 'javascript:x' }), { message: /G5001/ })
		for (const t of ['<a href="/tags/{ u }/">', '<a title="{ u }">', '<p>{ u }</p>', '<a href="{ v }{ u }">'])
			assert.ok((await render(t, { u: 'javascript:x', v: '/a/' })).includes('javascript:x'))
	})

	test('check a raw value too, and leave an empty <link> to stripEmptyMeta', async () => {
		await assert.rejects(render('<a href="{@raw u}">x</a>', { u: 'javascript:x' }), { message: /G5001/ })
		assert.strictEqual(await render('<link rel="me" href="{ u }">', {}), '')
	})

	// review 2026-10-26 (hadley, perf): the check read the template's text, and so missed a value in {#if}, after
	// an empty value and after a space
	test('check the value as the attribute holds it, whatever came before it there', async () => {
		const data = { u: 'javascript:alert(1)', author: { url: 'javascript:alert(1)' } }
		for (const t of [
			'<a href="{#if author}{ author.url }{/if}">x</a>',
			'<a href="{ unset }{ author.url }">x</a>',
			'<a href=" { author.url }">x</a>',
			'<a title="a>b" href="{ u }">x</a>',
			'<a href="java{ v }">x</a>',
			'{#snippet link()}{ u }{/snippet}<a href="{@render link()}">x</a>',
		])
			await assert.rejects(render(t, { ...data, v: 'script:x' }), { message: /G5001/ })
		for (const t of ['<a href="/a/{#if author}{ author.url }{/if}">x</a>', '<a href="x" title="{ u }">x</a>', '<a href="x">{ u }</a>'])
			assert.ok((await render(t, data)).includes('javascript:alert(1)'))
	})

	// review 2026-10-26 (hadley, dev server): 0.3.1 handed a raw number to a helper that needs a string
	test('write a raw value that is no string, as before', async () => {
		assert.strictEqual(await render('<p>{@raw n}</p>', { n: 42 }), '<p>42</p>')
		assert.strictEqual(await render('<p>{@raw b}{@raw o}</p>', { b: true, o: { toString: () => '<b>x</b>' } }), '<p>true<b>x</b></p>')
	})
})
