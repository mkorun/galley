export const skipBunOracle = process.versions.bun ? false : 'requires the Bun browser oracle'

/** Run in process so Bun coverage includes the entry point. */
export const runDifferential = async <Report>(script: string, args: string[]): Promise<Report> => {
	const argv = process.argv
	process.argv = [argv[0]!, script, ...args]
	try { return (await import(new URL(`../../${script}`, import.meta.url).href)).report as Report }
	finally { process.argv = argv }
}
