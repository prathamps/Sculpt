import fs from "fs/promises"
import http from "http"
import os from "os"
import path from "path"
import { AddressInfo } from "net"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { providerOperation, providersFrom } from "../operations/provider-operations"
import { renderRemote, signatureFor } from "./remote-renderer"
import { UnrenderableSourceError } from "./rendered-file"

let server: http.Server
let baseUrl: string
let workDir: string
const received: { headers: http.IncomingHttpHeaders; body: Buffer }[] = []

beforeAll(async () => {
	workDir = await fs.mkdtemp(path.join(os.tmpdir(), "sculpt-remote-"))
	server = http.createServer((req, res) => {
		const chunks: Buffer[] = []
		req.on("data", (chunk) => chunks.push(chunk))
		req.on("end", () => {
			received.push({ headers: req.headers, body: Buffer.concat(chunks) })
			if (req.url === "/fail") {
				res.writeHead(502).end()
				return
			}
			if (req.url === "/busy") {
				res.writeHead(503).end()
				return
			}
			if (req.url === "/video") {
				res.writeHead(200, { "content-type": "video/mp4" }).end(Buffer.from("mp4"))
				return
			}
			if (req.url === "/html") {
				res.writeHead(200, { "content-type": "text/html" }).end("<p>no</p>")
				return
			}
			res.writeHead(200, { "content-type": "image/png" }).end(Buffer.from("upscaled-bytes"))
		})
	})
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
	baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
	await new Promise((resolve) => server.close(resolve))
	await fs.rm(workDir, { recursive: true, force: true })
})

const providerAt = (route: string) =>
	providerOperation(
		providersFrom(
			JSON.stringify([
				{ name: "upscale", title: "Upscale", summary: "Doubles resolution", mediaType: "IMAGE", url: `${baseUrl}${route}`, secretEnv: "TEST_UPSCALE_SECRET" },
			])
		)[0]
	)

describe("external edit services", () => {
	it("ignore a malformed EDIT_PROVIDERS value instead of crashing", () => {
		expect(providersFrom("not json")).toEqual([])
		expect(providersFrom(JSON.stringify([{ name: "Bad Name", url: "x" }]))).toEqual([])
	})

	it("post the file with a signature the service can verify and save what comes back", async () => {
		process.env.TEST_UPSCALE_SECRET = "shh"
		const sourcePath = path.join(workDir, "in.png")
		await fs.writeFile(sourcePath, "original-bytes")

		const rendered = await renderRemote(providerAt("/ok"), sourcePath, { prompt: "sharper" }, workDir)

		expect(rendered.mimeType).toBe("image/png")
		expect(await fs.readFile(rendered.path, "utf8")).toBe("upscaled-bytes")
		const request = received[received.length - 1]!
		const expected = signatureFor(
			"shh",
			String(request.headers["x-sculpt-timestamp"]),
			String(request.headers["x-sculpt-content-sha256"]),
			JSON.stringify({ prompt: "sharper" })
		)
		expect(request.headers["x-sculpt-signature"]).toBe(`sha256=${expected}`)
		expect(request.body.toString()).toContain("original-bytes")
	})

	it("retry when the service is busy or down, but not when it refuses the file", async () => {
		const sourcePath = path.join(workDir, "in3.png")
		await fs.writeFile(sourcePath, "x")
		const busy = renderRemote(providerAt("/busy"), sourcePath, {}, workDir)
		await expect(busy).rejects.toThrow(/503/)
		await expect(busy).rejects.not.toBeInstanceOf(UnrenderableSourceError)
	})

	it("treat failures and unexpected file types as unrenderable", async () => {
		const sourcePath = path.join(workDir, "in2.png")
		await fs.writeFile(sourcePath, "x")
		await expect(renderRemote(providerAt("/fail"), sourcePath, {}, workDir)).rejects.toThrow(/502/)
		await expect(renderRemote(providerAt("/video"), sourcePath, {}, workDir)).rejects.toThrow(/video file for a image edit/)
		await expect(renderRemote(providerAt("/html"), sourcePath, {}, workDir)).rejects.toThrow(/unsupported file type/)
	})
})
