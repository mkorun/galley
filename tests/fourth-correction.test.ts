import assert from 'node:assert/strict'
import { test } from 'node:test'
import { render } from './helpers.ts'

test('G-42: a URL that is also a metadata target receives its end check', async () => {
	await assert.rejects(render('<link rel="stylesheet" href="{ u }//cdn.evil.example/x.css">', { u: '/' }), { message: /G5001/ })
})

test('G-42: JS in a URL can call a snippet with its own URL without replacing the caller prefix', async () => {
	await assert.rejects(render(`{#snippet s(v)}<link href='{ v }'>{/snippet}<a href="{ u }{@js} return s('') {@js}:alert(1)">`, { u: 'javascript' }, { allowCode: true }), { message: /G5001/ })
})
