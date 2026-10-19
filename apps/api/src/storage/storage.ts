export interface IncomingFile {
	path: string
	originalName: string
	mimeType: string
}

export interface StoragePort {
	store(file: IncomingFile): Promise<string>
	remove(url: string): Promise<void>
	copyToFile(url: string, destination: string): Promise<void>
	temporaryReadUrl?(storedPath: string, ttlSeconds: number): Promise<string>
}
