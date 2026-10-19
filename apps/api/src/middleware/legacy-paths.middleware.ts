import { RequestHandler } from "express"

interface PathAlias {
	legacy: RegExp
	current: string
}

export const LEGACY_PATH_ALIASES: PathAlias[] = [
	{ legacy: /^\/api\/images(?=[/?]|$)/, current: "/api/assets" },
	{
		legacy: /^\/api\/projects\/([^/?]+)\/images(?=[/?]|$)/,
		current: "/api/projects/$1/assets",
	},
	{ legacy: /^\/api\/export\/image\//, current: "/api/export/asset/" },
]

export const currentPathFor = (url: string): string => {
	for (const alias of LEGACY_PATH_ALIASES) {
		if (alias.legacy.test(url)) return url.replace(alias.legacy, alias.current)
	}
	return url
}

export const rewriteLegacyPaths: RequestHandler = (req, res, next) => {
	const current = currentPathFor(req.url)
	if (current !== req.url) {
		res.setHeader("Deprecation", "true")
		res.setHeader("Link", `<${current.split("?")[0]}>; rel="successor-version"`)
		req.url = current
	}
	next()
}
