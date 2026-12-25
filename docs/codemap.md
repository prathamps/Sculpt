# Codemap

Where things live, for people and AI assistants. Generated from the source and each folder's README by `node scripts/codemap.mjs`; CI fails when it is out of date, so regenerate it instead of editing it.

## apps/api — Express API (all business logic and data)

### `apps/api/src/modules/admin`

Admin panel API: separate admin sessions, user and project management, platform stats, audit log viewing, export and chain verification.

- `admin.controller.ts` — adminLogin, adminProfile, adminLogout, getUsers, changeUserRole, getProjects, getProject, getStats, +3 more
- `admin.routes.ts` — router
- `admin.service.ts` — getAllUsers, updateUserRole, getAllProjects, getProjectById, getDashboardStats
- 1 test file

### `apps/api/src/modules/agents`

AI agents as project members. People mention `@handle` in a comment and the agent looks, replies and proposes edits; it can never accept, upload or delete.

- `agent-mentions.ts` — MentioningComment, dispatchAgentMentions, listenForAgentMentions
- `agent-run-tokens.ts` — AGENT_RUN_TOKEN_PREFIX, AGENT_RUN_SCOPES, DEFAULT_RUN_TOKEN_TTL_MS, MAX_RUN_TOKEN_LIFETIME_MS, VerifiedAgentRunToken, clearAgentRunTokenCache, isAgentRunToken, newAgentRunToken, +3 more
- `agent-run.job.ts` — describeAgentFailure, publicGiveUpReason, agentRunJob
- `agent-run.maintenance.ts` — UNCLAIMED_LOCAL_RUN_MS, expireUnclaimedLocalRuns, failSilentLocalRuns, startAgentRunMaintenance
- `agent-runs.service.ts` — AGENT_RUN_JOB, RUN_INCLUDE, RUN_OMIT, AgentRunRecord, AgentRunView, RunRequest, runsStartedToday, requestRun, +11 more
- `agent-tools.ts` — AgentToolName, AGENT_TOOLS, annotationFor, ToolOutcome, executeAgentTool
- `agents.controller.ts` — listAgents, createAgent, updateAgent, requestRun, listRuns, getRun, cancelRun, claimLocalRun, +2 more
- `agents.routes.ts` — projectAgentRouter, agentRunRouter
- `agents.schema.ts` — createAgentSchema, updateAgentSchema, requestRunSchema, listRunsQuerySchema, claimRunSchema, completeRunSchema
- `agents.service.ts` — AGENT_EMAIL_DOMAIN, AGENT_PROJECT_ROLE, HANDLE_PATTERN, MAX_AGENTS_PER_PROJECT, AgentView, AgentInput, AgentPatch, toAgentView, +7 more
- `hosted-runner.ts` — DEFAULT_AGENT_MODEL, AGENT_MODELS, MAX_AGENT_TURNS, MAX_OUTPUT_TOKENS_PER_RUN, fallbackOptionsFor, AgentStoppedError, StepLog, HostedRunInput, +4 more
- `sculpt-client.ts` — SculptRequestError, internalApiUrl, SculptClient, readCapped, createSculptClient
- 5 test files

### `apps/api/src/modules/audit`

Tamper-evident audit log: every security-relevant action is chained by hash (`audit.service.ts`).

- `audit-targets.ts` — AuditTarget
- `audit.export.ts` — AUDIT_CSV_HEADER, writeAuditCsv
- `audit.maintenance.ts` — auditRetentionDays, pruneOldAuditLogs, startAuditRetention
- `audit.schema.ts` — auditFilterSchema, auditQuerySchema, AuditFilters, AuditQuery
- `audit.service.ts` — AuditAction, AuditEntry, ChainedAuditFields, requestIp, canonicalJson, auditEntryHash, withDelegation, recordAudit, +9 more
- 3 test files

### `apps/api/src/modules/auth`

Sign-in and accounts: password and OAuth login, sessions, two-factor, password reset, re-authentication, account export and deletion.

- `account.service.ts` — AccountExport, exportAccountData, deleteAccount
- `auth.controller.ts` — register, login, logout, requestPasswordReset, completePasswordReset, getOAuthProviders, oauthCallback
- `auth.routes.ts` — router
- `auth.schema.ts` — MINIMUM_PASSWORD_LENGTH, passwordSchema, emailSchema, registerSchema, loginSchema, adminLoginSchema, secondFactorSchema, enableMfaSchema, +5 more
- `auth.service.ts` — SafeUser, registerUser, findOrCreateOAuthUser, getUsersByRole, updateUserProfile, changeUserPassword
- `credentials.service.ts` — PASSWORD_HASH_ROUNDS, maxFailedAttempts, lockoutMinutes, CredentialCheck, isLocked, recordFailedAttempt, clearFailedAttempts, checkPassword, +1 more
- `mfa.controller.ts` — issueSessionCookie, completeSignIn, beginSignIn, verifyMfaChallengeHandler, getMfaStatus, startMfaSetup, enableMfa, regenerateMfaRecoveryCodes, +1 more
- `mfa.service.ts` — SecondFactor, MfaStatus, adminMfaRequired, everyoneMfaRequired, mfaRequiredFor, hasMfa, mfaStatus, beginEnrollment, +5 more
- `oauth-state.ts` — OAUTH_STATE_COOKIE, matchesIssuedState, CookieOAuthStateStore
- `passport.ts` — oauthProviders, passport
- `password-reset.service.ts` — requestPasswordReset, completePasswordReset, pruneExpiredPasswordResets
- `reauthentication.service.ts` — RECENT_SIGN_IN_MS, IdentityProof, ReauthenticationRequiredError, signedInRecently, confirmIdentity
- `session.maintenance.ts` — startSessionMaintenance
- `session.service.ts` — userSessionLifetimeMs, ADMIN_SESSION_LIFETIME_MS, absoluteSessionLifetimeMs, sessionLifetimeMs, issueSession, shouldSlideSession, isSessionRevoked, SessionUser, +9 more
- `users.controller.ts` — updateProfile, updateNotificationPreferences, changePassword, exportMyData, deleteMyAccount
- `users.routes.ts` — router
- 8 test files

### `apps/api/src/modules/comments`

Location-anchored threaded comments on a version: regions, video time ranges, PDF pages, 3D pins, mentions, likes, attachments, internal notes and edit history.

- `comment-events.ts` — CommentCreatedEvent, onCommentCreated, announceCommentCreated
- `comments.controller.ts` — listComments, createComment, attachToComment, listCommentRevisions, updateComment, deleteComment, toggleLike, toggleResolved
- `comments.routes.ts` — router
- `comments.schema.ts` — MAX_COMMENT_LENGTH, createCommentSchema, updateCommentSchema
- `comments.service.ts` — DEFAULT_COMMENT_PAGE_SIZE, INTERNAL_COMMENT_MIN_ROLE, INTERNAL_COMMENT_ROLES, canSeeInternalComments, CommentAuthor, createComment, attachToComment, versionIdOfComment, +9 more
- 1 test file

### `apps/api/src/modules/edits`

The quick-edit engine. Edits are recipes of typed operations that render on the server into proposals; an editor accepts a proposal to make it the next version, with its parent and recipe recorded.

- `edit-render.job.ts` — sourceUrlFor, editRenderJob
- `edits.controller.ts` — listOperations, createProposal, listVersionProposals, listProjectProposals, getProposal, acceptProposal, declineProposal, listRecipes, +3 more
- `edits.routes.ts` — operationsRouter, versionProposalRouter, proposalRouter, projectProposalRouter, projectRecipeRouter
- `edits.schema.ts` — createProposalSchema, operationCatalogQuerySchema, projectProposalsQuerySchema, CreateProposalBody, saveRecipeSchema, applyRecipeSchema, listRecipesQuerySchema
- `proposals.service.ts` — EDIT_RENDER_JOB, MAX_RENDERING_PER_PROJECT, PROPOSAL_INCLUDE, ProposalView, ProposalRequest, announceProposal, recipeStepsOf, assertRenderCapacity, +8 more
- `recipe.ts` — MAX_RECIPE_STEPS, recipeStepSchema, recipeStepsSchema, RecipeStepInput, RecipeStep, editableMediaTypeOf, normalizeRecipe, describeRecipe
- `recipes.service.ts` — MAX_ASSETS_PER_APPLY, RecipeInput, ApplyResult, listRecipes, recipeInProject, saveRecipe, deleteRecipe, applyRecipe
- 2 test files

#### `apps/api/src/modules/edits/operations`

- `image-operations.ts` — MAX_IMAGE_SIDE, tonalLinear, crop, resize, rotate, flip, adjust, blurRegion, +1 more
- `index.ts` — EDIT_OPERATIONS, operationById, OperationDescription, operationCatalog
- `model-operations.ts` — quaternionFromEuler, linearFromHex, transform, recenter, reducePolygons, materialColour, textureSize, MODEL_OPERATIONS
- `operation.ts` — EditableMediaType, EDITABLE_MEDIA_TYPES, isEditableMediaType, RasterFrame, ImageOperation, VideoTimeline, VideoFilters, VideoOperation, +12 more
- `provider-operations.ts` — ProviderDefinition, PROVIDER_PREFIX, providersFrom, providerOperation, PROVIDER_OPERATIONS
- `video-operations.ts` — SPEED_OPERATION_ID, MAX_COMBINED_SLOWDOWN, combinedSlowdownOf, slowsDownTooMuch, atempoChain, trim, cut, speed, +7 more

#### `apps/api/src/modules/edits/render`

- `image-renderer.ts` — outputFormatFor, assertWithinImageLimits, assertEditableImageFormat, renderImage, renderImageThumbnail
- `index.ts` — renderRecipe, renderThumbnail, UnrenderableSourceError
- `model-renderer.ts` — MAX_MODEL_VERTICES, glbJsonOf, externalReferencesOf, declaredVertexCountOf, vertexCountOf, renderModel
- `remote-renderer.ts` — MAX_REMOTE_BYTES, signatureFor, renderRemote
- `rendered-file.ts` — RenderedFile, UnrenderableSourceError
- `video-renderer.ts` — VideoPlan, planVideoEdit, longestOutputSecondsFor, assertRenderableLength, ffmpegArgsFor, renderVideo, renderVideoThumbnail
- 2 test files

### `apps/api/src/modules/export`

Exports: per-asset review reports (JSON and CSV) and video marker exports for editing software (Resolve EDL, FCP7 XML).

- `export.controller.ts` — getAssetReportJson, getAssetReportCsv, getVersionMarkersEdl, getVersionMarkersXml
- `export.routes.ts` — router
- `markers.service.ts` — ReviewMarker, VersionMarkers, buildVersionMarkers, timelineStartFrames, renderResolveEdl, renderFcp7Xml
- `report.service.ts` — ReportComment, ReportVersion, AssetReport, buildAssetReport, buildAssetReportCsv, getAssetProjectId
- 2 test files

### `apps/api/src/modules/folders`

Nested folders inside a project and moving assets between them.

- `folders.controller.ts` — listFolders, getFolderPath, createFolder, renameFolder, moveFolder, deleteFolder, moveAssets, moveAsset
- `folders.routes.ts` — projectFoldersRouter, projectAssetFolderRouter
- `folders.schema.ts` — createFolderSchema, renameFolderSchema, moveFolderSchema, moveAssetSchema, moveAssetsSchema
- `folders.service.ts` — FolderNode, assertFolderInProject, listFolders, folderPath, createFolder, renameFolder, isDescendantOf, moveFolder, +3 more
- 1 test file

### `apps/api/src/modules/health`

Dependency-aware health probe and the Prometheus metrics endpoint.

- `health.controller.ts` — healthCheck
- `metrics.controller.ts` — metricsToken, presentsToken, serveMetrics
- 1 test file

### `apps/api/src/modules/media`

Assets and their versions: uploads (multipart and resumable), renditions (video proxies, browser-safe images), downloads and the authorized `/uploads` file route.

- `assets.controller.ts` — uploadAsset, uploadAssetVersion, getProjectAssets, getAsset, getAssetVersion, downloadOriginal, deleteAssets, deleteAsset, +3 more
- `assets.routes.ts` — assetRouter, projectAssetsRouter
- `assets.service.ts` — MAX_VERSION_NUMBER_ATTEMPTS, addAssetsToProject, getAssetsForProject, MediaCounts, MediaListQuery, AssetWithLatestVersion, listProjectMedia, getAssetById, +11 more
- `download-name.ts` — downloadFileName
- `ffmpeg.ts` — probeDuration, parseFrameRate, VideoDetails, parseTimecode, parseVideoDetails, probeVideoDetails, WebRendition, FULL_RENDITION, +8 more
- `image-pipeline.ts` — ImageRenditionJob, enqueueImageRendition, imageQueueDepth
- `media-access.service.ts` — StoredAsset, AssetToRecord, clearAssetOwnerCache, storedPathOf, versionAssets, recordProjectAssets, forgetProjectAssets, adoptStoredFiles, +1 more
- `media-files.controller.ts` — serveMediaFile
- `media.schema.ts` — deleteAssetsSchema, renameAssetSchema, renameVersionSchema, MEDIA_SORTS, MediaSort, DEFAULT_MEDIA_PAGE_SIZE, listMediaQuerySchema, ListMediaQuery, +2 more
- `rendition-queue.ts` — INSTANCE_ID, processingRoot, processingDir, durableSourcePath, versionIdOfSource, RenditionJob, emitVersionUpdated, markVersionFailed, +2 more
- `rendition-recovery.ts` — STALE_RENDITION_MS, resumeOwnRenditionJobs, failStaleRenditionJobs, heartbeatOwnRenditionJobs, removeAbandonedInstanceDirs, startRenditionMaintenance
- `resumable-upload.controller.ts` — start, status, append, cancel
- `resumable-upload.middleware.ts` — uploadIdsOf, attachResumableUploads
- `resumable-upload.routes.ts` — limitChunksInFlight, router
- `resumable-upload.service.ts` — RESUMABLE_CHUNK_BYTES, MAX_OPEN_UPLOADS_PER_USER, MAX_CHUNKS_IN_FLIGHT_PER_USER, openUploadQuotaBytes, resumableDir, ResumableUpload, StartUpload, TooManyUploadsError, +13 more
- `upload-meta.ts` — UploadFileMeta, CompanionFileCounts, parseFilesMeta
- `video-pipeline.ts` — VideoProxyJob, stageVideoForProcessing, discardStagedVideo, enqueueVideoProxy, videoQueueDepth
- 9 test files

### `apps/api/src/modules/notifications`

In-app notifications, project fan-out and email for people who are offline. Agent users never receive notifications.

- `email.service.ts` — isEmailConfigured, escapeHtml, sendEmail, sendNotificationEmail, sendPasswordResetEmail, sendAccessTokenCreatedEmail, sendProjectInvitationEmail
- `notification-preferences.ts` — EmailPreferences, NOTIFICATION_PREFERENCE_KEYS, wantsEmailFor
- `notification-queue.ts` — DeliveryQueue, createDeliveryQueue
- `notification.maintenance.ts` — DEFAULT_NOTIFICATION_RETENTION_DAYS, notificationRetentionDays, pruneOldNotifications, startNotificationRetention
- `notification.service.ts` — NOTIFICATION_PAGE_SIZE, notificationQueueDepth, notificationQueueDrained, createNotification, createProjectNotification, getUserNotifications, markAsRead, markAllAsRead
- `notifications.controller.ts` — NotificationsController
- `notifications.routes.ts` — router
- 4 test files

### `apps/api/src/modules/oauth`

OAuth 2.1 authorization server for AI clients, token exchange for the MCP service, personal access tokens and bearer authentication (`bearer.ts`), which also accepts agent run tokens.

- `access-tokens.ts` — ACCESS_TOKEN_TYPE, AccessTokenActor, AccessTokenClaims, AccessTokenSubject, IssuedAccessToken, signAccessToken, looksLikeJwt, verifyAccessToken, +1 more
- `admin-clients.controller.ts` — listOAuthClients, updateOAuthClient
- `authorization.service.ts` — AuthorizationRequest, AuthorizationOutcome, redirectWithParameters, requestedScopes, readAuthorizationRequest, beginAuthorization, describeResource, rememberedScopesFor, +4 more
- `bearer.ts` — BearerIdentity, forgetDelegatedUser, clearDelegatedUsers, hasAuthorizationHeader, bearerTokenOf, authenticateBearerToken, protectedResourceMetadataUrl, bearerChallenge
- `client-identity.ts` — ClientIdentity, redirectRunsLocally, identityHostOf, nameMatchesHost, describeClientIdentity
- `client-metadata.ts` — AUTHORIZATION_CODE_GRANT, REFRESH_TOKEN_GRANT, TOKEN_EXCHANGE_GRANT, REGISTRABLE_GRANT_TYPES, REGISTRABLE_AUTH_METHODS, PUBLIC_CLIENT_AUTH_METHOD, isPrivateUseScheme, isLoopbackHttpUrl, +6 more
- `clients.service.ts` — ResolvedClient, mcpServiceClient, isMetadataDocumentClientId, parseMetadataDocument, forgetFailedMetadataFetches, findClient, isConfidential, registerDynamicClient, +8 more
- `connections.controller.ts` — listConnections, revokeConnection, listTokens, createToken, revokeToken
- `consent.controller.ts` — getConsentDetails, submitConsent, getIntegrationInfo
- `credential-changes.ts` — CredentialChange, endsPersonalAccessTokens, endDelegatedAccess
- `grants.service.ts` — LiveGrant, forgetLiveGrant, forgetLiveGrantsWhere, clearGrantCaches, liveGrant, noteGrantUsed, GrantRequest, findActiveGrant, +9 more
- `metadata.ts` — OAUTH_PATHS, authorizationServerMetadata, apiProtectedResourceMetadata
- `oauth-errors.ts` — OAuthErrorCode, OAuthError, invalidClient, preventCaching, respondWithOAuthError
- `oauth.config.ts` — MCP_SERVICE_CLIENT_ID, oauthIssuer, frontendOrigin, apiResource, mcpResource, mcpServiceClientSecret, mcpServiceSecretProblem, dynamicRegistrationEnabled, +10 more
- `oauth.controller.ts` — serveAuthorizationServerMetadata, serveApiResourceMetadata, serveJwks, authorize, registerClient, issueToken, revoke, introspect
- `oauth.maintenance.ts` — pruneSpentOAuthCredentials, maintainOAuthState, runOAuthMaintenance, startOAuthMaintenance
- `oauth.routes.ts` — oauthPublicRouter, consentRouter
- `oauth.schema.ts` — DEFAULT_TOKEN_LIFETIME_DAYS, consentDetailsSchema, consentDecisionSchema, createPersonalTokenSchema, updateClientSchema
- `personal-tokens.service.ts` — PERSONAL_ACCESS_TOKEN_PREFIX, MAX_PERSONAL_ACCESS_TOKENS_PER_USER, VerifiedPersonalAccessToken, clearPersonalTokenCaches, isPersonalAccessToken, verifyPersonalAccessToken, notePersonalTokenUsed, NewPersonalAccessToken, +4 more
- `pkce.ts` — PKCE_METHOD, isWellFormedPkceValue, challengeForVerifier, verifierMatchesChallenge
- `scopes.ts` — SCOPES, Scope, EVERYDAY_SCOPES, ScopeDescription, SCOPE_DESCRIPTIONS, scopeForMinimumRole, isScope, SCOPE_SEPARATOR, +5 more
- `secrets.ts` — generateSecret, hashSecret, secretMatchesHash, secretsEqual
- `signing-keys.service.ts` — SIGNING_ALGORITHM, SigningKey, PublishedJwk, jwkThumbprint, forgetSigningKeys, isDueForRotation, rotateSigningKey, activeSigningKey, +4 more
- `tokens.service.ts` — ACCESS_TOKEN_TYPE_URN, TokenResponse, handleTokenRequest, revokeToken, introspectToken
- 11 test files

### `apps/api/src/modules/projects`

Projects, membership and roles, invitations, share links, content policy and the access helpers every route uses (`access.ts`).

- `access.ts` — ROLE_RANK, forgetMembership, forgetMembershipsOfUser, clearAccessCaches, getMemberRole, roleMeets, getAssetProjectId, getVersionProjectId, +8 more
- `content-policy.ts` — ContentPolicy, DOWNLOAD_EXEMPT_ROLE, forgetContentPolicy, clearContentPolicyCache, contentPolicyFor, mayDownloadOriginals
- `invitation.maintenance.ts` — pruneStaleInvitations, startInvitationMaintenance
- `invitations.routes.ts` — router
- `projects.controller.ts` — createProject, getProjects, getMyRole, getProject, getMembers, updateProject, deleteProject, removeMemberFromProject, +10 more
- `projects.routes.ts` — router
- `projects.schema.ts` — createProjectSchema, updateProjectSchema, inviteMemberSchema, changeMemberRoleSchema, createShareLinkSchema
- `projects.service.ts` — ProjectSummary, createProject, getProjectsForUser, getProjectById, listProjectMembers, ProjectChanges, updateProject, deleteProject, +15 more
- `share-link-policy.ts` — defaultShareLinkExpiryDays, maximumShareLinkDays, shareLinkExpiryDays
- `share.routes.ts` — router
- 5 test files

### `apps/api/src/modules/reviews`

Approval workflow (one decision per reviewer per version) and the revision check that carries earlier open feedback to each new version.

- `reviews.controller.ts` — recordDecision, withdrawDecision, listDecisions, setDueDate, projectSummary
- `reviews.routes.ts` — versionReviewRouter, projectReviewRouter
- `reviews.schema.ts` — recordDecisionSchema, setDueDateSchema, revisionCheckSchema
- `reviews.service.ts` — deriveReviewStatus, recordDecision, withdrawDecision, listDecisions, setDueDate, projectReviewSummary
- `revision-check.controller.ts` — listRevisionChecklist, checkRevisionItem, uncheckRevisionItem
- `revision-check.service.ts` — RevisionCheckSummary, toChecklistItem, RevisionChecklistItem, summarise, getRevisionChecklist, recordRevisionCheck, clearRevisionCheck
- 2 test files

### `apps/api/src/modules/search`

Search across the projects the caller belongs to: projects, assets, versions and comments.

- `search.controller.ts` — search
- `search.routes.ts` — router
- `search.service.ts` — SEARCH_RESULT_LIMIT, SearchFilters, SearchHit, MediaSearchHit, CommentSearchHit, SearchResults, searchForUser
- 1 test file

### `apps/api/src/jobs`

Durable background jobs in Postgres. `job-queue.ts` claims work with `FOR UPDATE SKIP LOCKED` and leases; `worker.ts` runs handlers with heartbeats, retries and give-up hooks; `registry.ts` lists the handlers.

- `job-handler.ts` — LEASE_LOST, RAN_TOO_LONG, PermanentJobError, JobInterruptedError, JobContext, JobHandler, throwIfInterrupted
- `job-queue.ts` — DEFAULT_MAX_ATTEMPTS, EnqueueOptions, onJobEnqueued, announceEnqueuedJob, enqueueJob, retryDelayMs, truncatedError, claimNextJob, +8 more
- `registry.ts` — jobHandlers
- `worker-mode.ts` — WorkerMode, workerMode
- `worker.ts` — DEFAULT_LEASE_MS, DEFAULT_MAX_RUNTIME_MS, WorkerOptions, Worker, workerOptionsFromEnv, kindsWithRoom, createWorker, LEASE_LOST, +1 more
- 3 test files

### `apps/api/src/middleware`

Express middleware: authentication, role authorization declared per route, scopes for token callers, CSRF, rate limits, uploads and legacy path aliases (`/api/images` → `/api/assets`).

- `auth.middleware.ts` — GRANTED_SCOPES_HEADER, authenticateJWT, authenticateAdmin, adminOnly
- `authorize.middleware.ts` — ProjectIdResolver, projectIdFromParam, projectIdFromAssetParam, projectIdFromVersionParam, projectIdFromCommentParam, projectIdFromProposalParam, projectIdFromAgentRunParam, humansOnly, +3 more
- `csrf.middleware.ts` — rejectCrossSiteMutations
- `file-signature.ts` — hasDeclaredMimeSignature, matchesDeclaredMime, fileMatchesDeclaredMime
- `legacy-paths.middleware.ts` — LEGACY_PATH_ALIASES, currentPathFor, rewriteLegacyPaths
- `mfa-enrollment.ts` — MFA_ENROLLMENT_REQUIRED, mustEnrollBeforeContinuing
- `proxy-trust.middleware.ts` — warnWhenForwardedHeadersAreIgnored
- `rate-limit.middleware.ts` — RedisWithMemoryFallbackStore, isReadOnlyRequest, callerKey, signInAttemptKey, loginRateLimit, registerRateLimit, passwordResetRateLimit, shareLinkRateLimit, +6 more
- `scope.middleware.ts` — SCOPE_REQUIREMENT, SESSION_ONLY, INSUFFICIENT_SCOPE, declareScope, declaredScopeOf, isSessionOnly, rejectForMissingScope, requireScope, +1 more
- `upload.middleware.ts` — isAllowedMime, uploadMimeTypes, needsBrowserSafeImageRendition, stagedUploadPath, maxUploadMb, oversizedUploadMessage, upload, MAX_ATTACHMENTS_PER_COMMENT, +8 more
- `validate.middleware.ts` — validateBody, validateQuery
- 8 test files

### `apps/api/src/storage`

The storage port (`store`, `remove`, `copyToFile`) with local-disk and S3 adapters. Services never touch the filesystem or the S3 SDK directly.

- `index.ts` — uploadsDir, storage
- `local-storage.ts` — LocalStorage
- `s3-storage.ts` — ServerSideEncryption, S3Config, S3Storage
- `storage.ts` — IncomingFile, StoragePort
- 2 test files

### `apps/api/src/realtime`

Socket.IO server: version and project rooms, presence, and session revalidation. External workers broadcast through the Redis adapter.

- `socket.ts` — io, SESSION_REVALIDATION_INTERVAL_MS, versionRoom, internalVersionRoom, guardedHandler, revalidateSocketAccess, revalidateConnections, revalidateConnectionsOf, +5 more
- `socketAuth.ts` — SocketUser, resolveSocketUser, socketAuth
- `viewerPresence.ts` — ViewerUser, ViewerEntry, addViewer, updateViewer, removeViewer, getViewers, refreshViewerTtls
- 3 test files

### `apps/api/src/lib`

Cross-cutting helpers: Prisma and Redis clients, configuration checks, errors, request context, logging, caches, safe fetch and small utilities.

- `address-policy.ts` — withoutBrackets, isPrivateAddress
- `concurrency.ts` — forEachConcurrently
- `config.ts` — isProduction, ConfigurationError, servesOverHttps, usesSecureCookies, insecureHttpAllowed, allowsDevelopmentDefaults, jwtSecret, startupWarnings, +1 more
- `cookies.ts` — SESSION_COOKIE, ADMIN_SESSION_COOKIE, MFA_CHALLENGE_COOKIE, setSessionCookie, clearSessionCookie
- `cors.ts` — seeksBearerAccess, isAllowedOrigin
- `csv.ts` — csvEscape, csvRow
- `errors.ts` — AppError, NotFoundError, ForbiddenError, ValidationError, TooManyAttemptsError, ConflictError
- `http.ts` — respondWithError
- `logger.ts` — LogContext, logger
- `metrics.ts` — metricsRegistry, routeTemplateOf, statusClassOf, recordRequestMetrics
- `pagination.ts` — DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, paginationSchema, PageRequest, Paginated, requestedPage, skipTake, paginated
- `presence.ts` — markOnline, markOffline, isUserOnline, startPresenceHeartbeat
- `prisma.ts` — prisma
- `redis.ts` — redisUrl, redisClient, isRedisReady, safeRedis
- `request-auth.ts` — AuthMethod, RequestAuth, SESSION_AUTH, isDelegated, authAllowsScope, Delegation, delegationOf
- `request-context.ts` — RequestContext, currentRequestContext, requestIdFrom, userAgentFrom, runWithRequestContext, runOutsideRequestContext, attachAuthToRequestContext, bindRequestContext
- `safe-fetch.ts` — UnsafeFetchError, SafeFetchOptions, SafeJsonResponse, fetchPublicJson
- `schedule.ts` — runPeriodically, retentionDaysFromEnv, cutoffForRetention
- `secret-box.ts` — hasDedicatedEncryptionKey, sealSecret, openSecret
- `timecode.ts` — TimecodeBase, timecodeBase, frameAt, framesToTimecode, isTimecode, timecodeToFrames, secondsToTimecode
- `tokens.ts` — SessionKind, SessionClaims, IssuedToken, signSessionToken, verifySessionToken, MfaChallengeClaims, signMfaChallenge, verifyMfaChallenge
- `totp.ts` — TOTP_STEP_SECONDS, TOTP_DIGITS, base32Encode, base32Decode, generateTotpSecret, totpStepAt, hotp, matchingTotpStep, +1 more
- `ttl-cache.ts` — TtlCache, cachePositive
- 11 test files

### `apps/api/src`

- `app.ts` — createApp
- `index.ts`
- `route-mounts.ts` — RouterMount, ROUTER_MOUNTS, APP_LEVEL_ROUTES
- `routes.ts` — RegisteredRoute, routesOf, routersReachableFrom, topLevelRoutePaths, mountedRoutes
- `worker.ts`
- 2 test files

## apps/web — Next.js app (a client of the API)

### `apps/web/src/features/account`

Account → AI & integrations and security settings: personal access tokens, connected AI apps, two-factor, data export.

- `AccessTokensSection.tsx` — AccessTokensSection
- `AccountDataSection.tsx` — AccountDataSection
- `AiConnectionGuide.tsx` — AiConnectionGuide
- `ConnectedAppsSection.tsx` — ScopeBadges, ConnectedAppsSection
- `TwoFactorSettings.tsx` — TwoFactorSettings
- `integrations.ts` — Scope, ScopeDescription, IntegrationInfo, Connection, PersonalAccessToken, CreatedPersonalAccessToken, ClientIdentity, ConsentDetails, +9 more
- 1 test file

### `apps/web/src/features/admin`

The admin panel: dashboard, users, projects, OAuth clients and the audit log.

- `AdminAuditLog.tsx` — auditQueryString, AdminAuditLog
- `AdminAuthContext.tsx` — AdminSignInResult, AdminAuthProvider, useAdminAuth
- `AdminDashboard.tsx` — AdminDashboard
- `AdminLayout.tsx` — AdminLayout
- `AdminOAuthClients.tsx` — AdminOAuthClients
- `AdminProjectManagement.tsx` — AdminProjectManagement
- `AdminUserManagement.tsx` — AdminUserManagement
- 1 test file

### `apps/web/src/features/agents`

The Agents dialog: add hosted or local agents, turn them on and off, copy the bridge command, and follow recent runs.

- `AgentsModal.tsx` — AgentsModal
- `agent-labels.ts` — AGENT_MODELS, RUNTIME_LABELS, RUN_STATUS_LABELS, HANDLE_PATTERN, isActiveRun, bridgeCommand, bridgeCommandForPowerShell
- `useProjectAgents.ts` — useProjectAgents

### `apps/web/src/features/auth`

Sign-in pieces: OAuth buttons, the two-factor challenge and post-sign-in routing.

- `OAuthButtons.tsx` — OAuthButtons
- `TwoFactorChallengeForm.tsx` — SignedInKind, TwoFactorChallengeForm
- `auth-toasts.ts` — LoginErrorType, SignupErrorType, authToasts, errorUtils
- `sign-in-destination.ts` — safeDestination, requestedDestination, withDestination, rememberDestination, takeRememberedDestination

### `apps/web/src/features/comments`

The comment sidebar and cards, mentions, attachments, history and the hooks that load a version's comments.

- `CommentAttachments.tsx` — CommentAttachments
- `CommentCard.tsx` — CommentCard
- `CommentHistoryDialog.tsx` — CommentHistoryDialog
- `CommentSidebar.tsx` — CommentSidebar
- `MentionTextarea.tsx` — MentionPick, mentionLabelOf, MentionTextarea
- `comment-thread.ts` — threadContains, insertIntoThread, updateInThread, removeFromThread, mergePages
- `useComposeRange.ts` — markIn, markOut, useComposeRange
- `useMentionDraft.ts` — useMentionDraft
- `useVersionComments.ts` — useVersionComments
- 3 test files

### `apps/web/src/features/compare`

Version comparison: side-by-side panes, image swipe/onion/difference with changed regions, and the 3D deviation heatmap. `camera-link.ts` keeps side-by-side panes in step (3D cameras, video play, pause and seek).

- `ComparePane.tsx` — ComparePane
- `CompareView.tsx` — compareModesFor, CompareView
- `ImageDiffView.tsx` — ImageDiffMode, ImageDiffView
- `ModelDiffView.tsx` — ModelDiffView
- `camera-link.ts` — CameraState, PlaybackEvent, SyncChannel, CameraLink, PlaybackLink, createSyncChannel, createCameraLink, createPlaybackLink
- `image-diff.ts` — DiffRegion, ImageDiff, diffMask, changedRegions, analysisSize, diffImages
- `model-diff.ts` — DeviationField, DeviationSummary, DEFAULT_TOLERANCE_SHARE, worldSpaceGeometry, measureDeviation, deviationColor, deviationColors, summariseDeviation, +5 more
- 3 test files

### `apps/web/src/features/edits`

Quick edit is a mode of the asset page, not a dialog: `useEditDraft` holds the steps, `EditPanel` takes the comment sidebar's place with the tools and step settings, and `EditPreview` replaces the image viewer with a live canvas preview that mirrors the server maths (`edit-preview.ts`). Videos and 3D models keep their player, so the playhead stays usable for trims. `ProposalsPanel` lists rendered proposals to preview, accept or decline.

- `EditPanel.tsx` — EditPanel
- `EditPreview.tsx` — previewSourceOf, EditPreview
- `ParamInput.tsx` — ParamInput
- `ProposalPreviewDialog.tsx` — proposalAsVersion, sameShape, reframes, ProposalPreviewDialog
- `ProposalsPanel.tsx` — ProposalsPanel
- `edit-preview.ts` — Region, Size, PreviewSurface, regionOf, clampRegion, regionFromDrag, toneFilter, sizeAfter, +6 more
- `param-fields.ts` — ParamField, REGION_KEYS, fieldsOf, hasRegion, neutralNumber, initialParams, missingRequired
- `useEditDraft.ts` — DraftStep, MAX_STEPS, REMOTE_PREFIX, Playback, timeRangeFor, useEditDraft, EditDraft
- `useEditOperations.ts` — EDITABLE_MEDIA_TYPES, isEditable, useEditOperations
- `useRecipes.ts` — useRecipes
- `useVersionProposals.ts` — useVersionProposals
- 1 test file

### `apps/web/src/features/media`

The asset library: file cards, folders, uploads (resumable), the version menu with lineage badges, renaming, exports (`ExportMenu`: annotated PNG, reports, video markers) and batch actions including applying recipes.

- `AssetUploadModal.tsx` — AssetUploadModal
- `ExportMenu.tsx` — ExportMenu
- `FileCard.tsx` — FileCard
- `FolderBrowser.tsx` — FolderBrowser
- `RenameFileModal.tsx` — RenameFileModal
- `SelectionToolbar.tsx` — SelectionToolbar
- `ThumbnailPlaceholder.tsx` — ThumbnailPlaceholder
- `UploadVersionDialog.tsx` — UploadVersionDialog
- `VersionMenu.tsx` — VersionMenu
- `media-list.ts` — MEDIA_PAGE_SIZE, MediaFileType, MediaSort, MediaFilters, MediaCounts, MediaPage, EMPTY_MEDIA_COUNTS, mediaListPath, +1 more
- `resumable-upload.ts` — RESUMABLE_THRESHOLD_BYTES, UploadTarget, ChunkResponse, ResumableTransport, shouldUploadResumably, resumeKeyFor, retryDelayMs, uploadResumably, +4 more
- `upload-formats.ts` — UPLOAD_MIME_BY_EXTENSION, isNativelyPlayableVideo, ACCEPTED_MIME_TYPES, FILE_INPUT_ACCEPT, ACCEPTED_FORMAT_GROUPS, ACCEPTED_FORMAT_COUNT, isAcceptedUpload, MAX_UPLOAD_MB, +6 more
- `useProjectFolders.ts` — FolderNode, useProjectFolders, folderTrail, descendantIds
- `useProjectMedia.ts` — useProjectMedia
- 3 test files

### `apps/web/src/features/model`

The 3D viewer: GLB/glTF loading with Draco/Meshopt/KTX2 decoders, pins, toolbar (views, shading, section, measure) and captures.

- `ModelAnnotationCanvas.tsx` — ModelPin, ModelFlyToRequest, ModelAnnotationCanvas
- `ModelViewerToolbar.tsx` — RenderMode, Lighting, ModelTool, RENDER_MODES, LIGHTINGS, SectionState, ModelViewerToolbar
- `gltf-decoders.ts` — CompressionModules, loadCompressionModules, configureGltfCompression, disposeCompressionModules
- `model-capture.ts` — canRenderModelFormat, PreparedModelUpload, prepareModelUpload
- `model-formats.ts` — GLB_MIME, MODEL_SOURCE_MIME_BY_EXTENSION, MODEL_EXTENSIONS, MODEL_FILE_ACCEPT, extensionOf, isModelFile, needsGlbConversion
- `model-inspection.ts` — ModelStats, inspectModel, formatCount, formatLength, ViewPreset, VIEW_PRESETS, fitDistance, presetCamera, +3 more
- 1 test file

### `apps/web/src/features/pdf`

The PDF viewer with page-anchored annotation.

- `PdfAnnotationCanvas.tsx` — PdfAnnotationCanvas
- `pdf.ts` — loadPdfjsInBrowser

### `apps/web/src/features/projects`

Project pages and dialogs: project cards and sidebar, members, invitations, share links, settings and content policy (asset exports live in `media`).

- `CreateProjectModal.tsx` — CreateProjectModal
- `InviteMemberForm.tsx` — InviteMemberForm
- `MemberList.tsx` — MemberList
- `MembersModal.tsx` — MembersModal
- `ProjectCard.tsx` — ProjectCard
- `ProjectContentView.tsx` — ProjectContentView
- `ProjectMembersContext.tsx` — MentionableMember, ProjectMembersProvider, useProjectMembers
- `ProjectRoleIcon.tsx` — ProjectRoleIcon
- `ProjectSettingsModal.tsx` — ProjectSettingsModal
- `ProjectSidebar.tsx` — ProjectSidebar
- `ShareLinksSection.tsx` — ShareLinksSection
- `content-policy.ts` — ContentPolicy, OPEN_CONTENT_POLICY, mayDownloadOriginals
- 2 test files

### `apps/web/src/features/review`

Review decisions and the revision checklist for a version.

- `ReviewPanel.tsx` — REVIEW_STATUS_LABELS, ReviewStatusBadge, ReviewPanel
- `RevisionCheckPanel.tsx` — mayConfirmFix, mayUndoCheck, RevisionCheckPanel
- `useRevisionChecklist.ts` — useRevisionChecklist
- 1 test file

### `apps/web/src/features/shell`

App chrome: headers, global search and the notification dropdown.

- `GlobalSearch.tsx` — GlobalSearch
- `Header.tsx` — Header
- `NotificationDropdown.tsx` — NotificationDropdown
- `TopHeader.tsx` — TopHeader

### `apps/web/src/features/video`

The video player: frame-accurate scrubbing, SMPTE timecode, quality selection and range comments.

- `Scrubber.tsx` — ScrubberMarker, ScrubberPeer, Scrubber
- `VideoAnnotationCanvas.tsx` — VideoAnnotationCanvas
- `VideoTimingContext.tsx` — VideoTimingProvider, defaultTimeDisplayFor, useTimeDisplayMode, useVideoTimeFormatter
- `scrubber-geometry.ts` — timeToPercent, timeFromPointer, clampRange, LaneInterval, LaneAssignment, assignLanes
- `timecode.ts` — TimecodeBase, TimeDisplayMode, TIME_DISPLAY_MODES, timecodeBase, frameAt, frameMidpoint, lastFrameOf, framesToTimecode, +7 more
- `video-quality.ts` — VideoQuality, VIDEO_QUALITIES, VIDEO_QUALITY_LABELS, VIDEO_QUALITY_BADGES, PlaybackConditions, prefersLightRendition, chooseVideoSource, currentPlaybackConditions, +1 more
- 3 test files

### `apps/web/src/features/viewer`

The file viewer surface shared by every media type: drawing annotations, overlays, presence, watermarking and the `useFileViewer` hook behind the asset page.

- `AnnotationCanvas.tsx` — AnnotationCanvas
- `AnnotationFooter.tsx` — ComposeRange, AnnotationFooter
- `AnnotationToolbar.tsx` — AnnotationToolbar
- `ViewerPresenceStrip.tsx` — ViewerPresenceStrip
- `ViewerSurface.tsx` — ViewerSurface
- `ViewerWatermark.tsx` — watermarkLabel, ViewerWatermark
- `annotation-drawing.ts` — drawAnnotations
- `annotation-visibility.ts` — INSTANT_ANNOTATION_VISIBILITY_SECONDS, PLAYHEAD_SAMPLING_EPSILON_SECONDS, TimedAnnotation, TimeWindow, annotationTimeWindow, isAnnotationVisibleAt
- `canvas.ts` — devicePixelRatio, scaleContextToPixelRatio, cssCanvasSize, observeElementSize
- `media-capture.ts` — getVideoDuration, captureVideoThumbnail, capturePdfThumbnail, captureThumbnail, thumbnailFileName, withMimeTypeTheApiCanMap
- `useAnnotationHistory.ts` — useAnnotationHistory
- `useDrawingSurface.ts` — DrawnStroke, DrawingSurfaceHandlers, useDrawingSurface
- `useFileViewer.ts` — useFileViewer, useCompareMode
- `usePresence.ts` — PresencePeer, usePresence
- `useVersionProcessing.ts` — VersionProcessingUpdate, useVersionProcessingUpdates
- `useViewerPreference.ts` — useViewerPreference
- `viewer-overlays.ts` — annotationsOf, timelineMarkersFor, CanvasAnnotationInput, canvasAnnotationsFor, scrubberPeersFor, ViewingPerson, viewingPeopleFor, modelPinsFor, +2 more
- 3 test files

### `apps/web/src/components`

- `ConfirmationModal.tsx` — ConfirmationModal
- `CopyableLink.tsx` — CopyableLink
- `LoadMoreTrigger.tsx` — LoadMoreTrigger
- `UserAvatar.tsx` — initialsOf, UserAvatar
- 1 test file

### `apps/web/src/context`

- `AuthContext.tsx` — AuthProvider, useAuth, safeDestination
- `SocketContext.tsx` — useSocket, SocketProvider

### `apps/web/src/hooks`

- `useDebouncedValue.ts` — useDebouncedValue
- `useMediaQuery.ts` — useMediaQuery
- `useRovingGrid.ts` — useRovingGrid

### `apps/web/src/lib`

- `api.ts` — API_URL, MFA_ENROLLMENT_REQUIRED, ApiError, RequestOptions, SESSION_EXPIRED_EVENT, signalsLostSession, MFA_ENROLLMENT_REQUIRED_EVENT, apiRequest, +4 more
- `errors.ts` — describeError, ignoreFailure
- `utils.ts` — cn, roleAtLeast, mediaUrl, formatBytes, formatDate, isEditableTarget, formatVideoTime
- 2 test files

### `apps/web/src/types`

- `index.ts` — UserKind, User, ProjectRole, ProjectMember, Point, AnnotationTool, Annotation, MediaType, +29 more

### `apps/web/src`

- `middleware.ts` — middleware, config
- 1 test file

### Pages (`apps/web/src/app`)

- `/` — apps/web/src/app/page.tsx
- `/account/integrations` — apps/web/src/app/account/integrations/page.tsx
- `/account` — apps/web/src/app/account/page.tsx
- `/admin-login` — apps/web/src/app/admin-login/page.tsx
- `/admin/audit` — apps/web/src/app/admin/audit/page.tsx
- `/admin/oauth-clients` — apps/web/src/app/admin/oauth-clients/page.tsx
- `/admin/projects` — apps/web/src/app/admin/projects/page.tsx
- `/admin/settings` — apps/web/src/app/admin/settings/page.tsx
- `/admin/users` — apps/web/src/app/admin/users/page.tsx
- `/admin` — apps/web/src/app/admin/page.tsx
- `/consent` — apps/web/src/app/consent/page.tsx
- `/dashboard` — apps/web/src/app/dashboard/page.tsx
- `/forgot-password` — apps/web/src/app/forgot-password/page.tsx
- `/invitations/[token]` — apps/web/src/app/invitations/[token]/page.tsx
- `/join/[token]` — apps/web/src/app/join/[token]/page.tsx
- `/llms.txt` — apps/web/src/app/llms.txt/route.ts
- `/login/two-factor` — apps/web/src/app/login/two-factor/page.tsx
- `/login` — apps/web/src/app/login/page.tsx
- `/oauth/callback` — apps/web/src/app/oauth/callback/page.tsx
- `/project/[projectId]/asset/[assetId]` — apps/web/src/app/project/[projectId]/asset/[assetId]/page.tsx
- `/project/[projectId]` — apps/web/src/app/project/[projectId]/page.tsx
- `/register` — apps/web/src/app/register/page.tsx
- `/reset-password` — apps/web/src/app/reset-password/page.tsx

## apps/mcp — MCP server for AI assistants (a client of the API)

### `apps/mcp/src`

- `app.ts` — AppDependencies, createMcpApp
- `config.ts` — ConfigurationError, McpConfig, originIsAllowed, isProductionEnvironment, loadConfig
- `index.ts`
- `logger.ts` — logger
- `rate-limit.ts` — RateLimitDecision, FixedWindowLimiter, FixedWindowOptions, createFixedWindowLimiter
- `scopes.ts` — SCOPES, Scope, isScope, scopesFrom
- `stdio.ts`
- 2 test files

### `apps/mcp/src/server`

- `create-server.ts` — SERVER_VERSION, SERVER_INSTRUCTIONS, ServerSession, createSculptServer
- `files.ts` — UPLOADABLE_MODEL_TYPES, mimeTypeFor, FileInput, ResolvedFile, resolveFile, asBlob
- `inputs.ts` — idOf, page, pageSize, assignableRole, anyRole, mediaType, reviewStatus, fileInput, +1 more
- `prompts.ts` — registerPrompts
- `resources.ts` — registerResources
- `tool-kit.ts` — ToolContext, ContentBlock, ToolResult, ToolEffect, ToolDefinition, AnyToolDefinition, defineTool, ToolInputError, +8 more
- 2 test files

#### `apps/mcp/src/server/tools`

MCP tools grouped by domain. Each tool is one REST call with the caller's delegated token, so the API's authorization, audit and realtime apply unchanged. Add a tool here whenever the API gains a capability.

- `account.ts` — accountTools
- `agents.ts` — agentTools
- `comments.ts` — AI_ANNOTATION_COLOR, AnnotationPlacement, annotationsFor, commentTools
- `edits.ts` — Proposal, editTools
- `folders.ts` — folderTools
- `inbox.ts` — inboxTools
- `index.ts` — ALL_TOOLS
- `media.ts` — Version, previewCandidates, fetchPreview, mediaTools
- `projects.ts` — projectTools
- `reviews.ts` — reviewTools
- 2 test files

### `apps/mcp/src/auth`

- `caller.ts` — PERSONAL_ACCESS_TOKEN_PREFIX, AGENT_RUN_TOKEN_PREFIX, looksLikeIssuedToken, Caller, CallerResolver, createCallerResolver, bearerTokenFrom
- `delegation.ts` — TokenRejectedError, AuthorizationServerError, PersonalTokenIntrospection, Delegation, createDelegation
- `protected-resource.ts` — protectedResourceMetadataPath, protectedResourceMetadataUrl, protectedResourceMetadata, ChallengeParameters, bearerChallenge
- `token-verifier.ts` — VerifiedAccessToken, AccessTokenVerifier, createAccessTokenVerifier
- 1 test file

### `apps/mcp/src/net`

- `address-policy.ts` — withoutBrackets, isPrivateAddress
- `safe-download.ts` — UnsafeDownloadError, DownloadedFile, DownloadOptions, fileNameFrom, downloadPublicFile, isPrivateAddress
- 2 test files

### `apps/mcp/src/sculpt`

- `api-client.ts` — SculptApiError, TokenProvider, QueryValue, MediaBytes, storedFileName, readAtMost, SculptApi
- 1 test file

## apps/agent-bridge — runs local agents through Claude Code

### `apps/agent-bridge/src`

`sculpt-agent`: polls Sculpt with a personal access token, claims LOCAL agent runs, and runs Claude Code (`claude -p`) against the Sculpt MCP server with the run's own token. People's text goes to Claude Code over stdin, never on the command line.

- `bridge.ts` — HEARTBEAT_INTERVAL_MS, BridgeConfig, Runner, BridgeError, TransientBridgeError, isEncryptedOrLocal, configFromEnv, claimedRunFrom, +5 more
- `claude-run.ts` — MCP_SERVER_NAME, MAX_CLAUDE_TURNS, MAX_RUN_MS, ClaimedRun, ClaudeOutcome, RunControl, mcpConfigFor, promptFor, +6 more
- `index.ts`
- 1 test file
