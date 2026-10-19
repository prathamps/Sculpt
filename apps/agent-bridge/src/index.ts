#!/usr/bin/env node
import { BridgeError, configFromEnv, runBridge } from "./bridge.js"

const log = (line: string) => process.stdout.write(`[${new Date().toISOString()}] ${line}\n`)

try {
	await runBridge(configFromEnv(process.env, process.argv.slice(2)), log)
} catch (error) {
	process.stderr.write(`${error instanceof BridgeError ? error.message : String(error)}\n`)
	process.exit(1)
}
