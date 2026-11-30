const fail = message => {
	console.error(`check.sh: ${message}`)
	process.exit(1)
}

const requirement = require('../../package.json').engines?.node
const minimum = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(requirement)
if (!minimum) fail(`unsupported engines.node requirement ${JSON.stringify(requirement)}`)

const found = process.versions.node
const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(found)
if (!parts) fail(`cannot read Node.js version ${JSON.stringify(found)}`)

for (let part = 1; part <= 3; part++) {
	const difference = Number(parts[part]) - Number(minimum[part])
	if (difference > 0) break
	if (difference < 0) fail(`Node.js ${requirement.slice(2)} or later is required, found ${found} on PATH`)
}
