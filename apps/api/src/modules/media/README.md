# media

Assets and their versions: uploads (multipart and resumable), renditions (video proxies, browser-safe images), downloads and the authorized `/uploads` file route.

Entry: `assets.routes.ts`. `StoredFile` rows map every stored path to its project so delivery is authorized in one lookup (`media-access.service.ts`).
