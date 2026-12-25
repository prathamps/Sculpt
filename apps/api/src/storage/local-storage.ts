import fs from "fs/promises"
import path from "path"
import { IncomingFile, StoragePort } from "./storage"

const moveAcrossDevices = async (from: string, to: string): Promise<void> => {
	try {
		await fs.rename(from, to)
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error
		await fs.copyFile(from, to)
		await fs.unlink(from)
	}
}

export class LocalStorage implements StoragePort {
	constructor(private readonly uploadsDir: string) {}

	async store(file: IncomingFile): Promise<string> {
		const fileName = path.basename(file.path)
		await fs.mkdir(this.uploadsDir, { recursive: true })
		await moveAcrossDevices(file.path, path.join(this.uploadsDir, fileName))
		return `uploads/${fileName}`
	}

	async remove(url: string): Promise<void> {
		const target = path.join(this.uploadsDir, path.basename(url))
		await fs.unlink(target).catch(() => undefined)
	}

	async copyToFile(url: string, destination: string): Promise<void> {
		await fs.copyFile(path.join(this.uploadsDir, path.basename(url)), destination)
	}
}
