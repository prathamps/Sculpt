import path from "path"

export const downloadFileName = (
	assetName: string,
	versionNumber: number,
	storedPath: string
): string => {
	const extension = path.extname(storedPath)
	const withoutExtension =
		extension && assetName.toLowerCase().endsWith(extension.toLowerCase())
			? assetName.slice(0, -extension.length)
			: assetName
	const safeName = withoutExtension
		.replace(/[^\w.\- ]+/g, "_")
		.replace(/^[_\s]+|[_\s]+$/g, "")
	return `${safeName || "asset"}-v${versionNumber}${extension}`
}
