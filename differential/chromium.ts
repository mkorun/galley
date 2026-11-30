import { spawnSync } from 'node:child_process'

/** One browser selection for every differential transport and version probe. */
export const runChromium = (args: string[], timeout: number, spawn = spawnSync) => {
	const executable = process.env.GALLEY_CHROMIUM ?? 'chromium'
	try {
		const child = spawn(executable, args, { timeout, maxBuffer: 64 * 1024 * 1024 })
		if (child.error?.code === 'ETIMEDOUT') throw new Error(`timeout after ${timeout} ms`)
		if (child.error) throw child.error
		if (child.status !== 0) throw new Error(`exit ${child.status}: ${new TextDecoder().decode(child.stderr)}`)
		return child
	} catch (error) {
		throw new Error(`Chromium selected by GALLEY_CHROMIUM=${JSON.stringify(executable)} failed: ${String(error)}`)
	}
}
