// Accepted end-tag neighbors are checked with real compiled output and fresh Chromium iframes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley from '../index.ts'
import { observeStrict } from '../differential/strict-browser.ts'

test('G-23 template end-tag neighbors keep markers in title text', { timeout: 56000 }, async () => {
	const starts = ['<template><table></template></table>', '<template><table><tbody><tr><td></template></td></tr></tbody></table>', '<template><div></template></div>', '<template/><table></template></table>']
	const cases = []
	for (const [index, start] of starts.entries()) {
		const source = start + '<col><title></template><a href="{ u }">x</a></title>'
		const template = await galley(source)
		cases.push({ id: `template-end-${index}`, html: await template.render({ u: 'javascript:M1=1 N1=2' }), kind: 'places' as const })
	}
	const readings = await observeStrict(cases)
	assert.strictEqual(readings.length, starts.length)
	for (const reading of readings) {
		assert.deepStrictEqual(reading.places, ['1|text:title'])
		assert.deepStrictEqual(reading.urls, [])
	}
})
