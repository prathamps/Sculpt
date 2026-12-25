"use client"

import { useEffect, useState, useCallback, useMemo, Suspense } from "react"
import { useAuth } from "@/context/AuthContext"
import { ProjectMembersProvider } from "@/features/projects/ProjectMembersContext"
import { VideoTimingProvider } from "@/features/video/VideoTimingContext"
import { videoTimingFor } from "@/features/video/timecode"
import { useParams } from "next/navigation"
import type { ModelFlyToRequest } from "@/features/model/ModelAnnotationCanvas"
import { ViewerSurface } from "@/features/viewer/ViewerSurface"
import { AnnotationFooter } from "@/features/viewer/AnnotationFooter"
import { CommentSidebar } from "@/features/comments/CommentSidebar"
import { CompareView } from "@/features/compare/CompareView"
import { TopHeader } from "@/features/shell/TopHeader"
import { ExportMenu } from "@/features/media/ExportMenu"
import { VersionMenu } from "@/features/media/VersionMenu"
import { ViewerPresenceStrip } from "@/features/viewer/ViewerPresenceStrip"
import { ViewerWatermark } from "@/features/viewer/ViewerWatermark"
import { mayDownloadOriginals } from "@/features/projects/content-policy"
import { Loader2, Columns2, Eye, Wand2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
	Annotation,
	AnnotationTool,
	Asset,
	AssetVersion,
	Comment,
	ModelAnchor,
	Proposal,
	RevisionCheckItem,
} from "@/types"
import { roleAtLeast } from "@/lib/utils"
import { api } from "@/lib/api"
import { describeError } from "@/lib/errors"
import { extensionOf } from "@/features/model/model-formats"
import { isNativelyPlayableVideo } from "@/features/media/upload-formats"
import {
	canvasAnnotationsFor,
	carriedAnnotationsFor,
	carriedModelPinFor,
	modelPinsFor,
	scrubberPeersFor,
	timelineMarkersFor,
	viewingPeopleFor,
} from "@/features/viewer/viewer-overlays"
import { useVersionComments } from "@/features/comments/useVersionComments"
import { useAnnotationHistory } from "@/features/viewer/useAnnotationHistory"
import { useComposeRange } from "@/features/comments/useComposeRange"
import { usePresence } from "@/features/viewer/usePresence"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useCompareMode, useFileViewer } from "@/features/viewer/useFileViewer"
import { ReviewPanel } from "@/features/review/ReviewPanel"
import { RevisionCheckPanel } from "@/features/review/RevisionCheckPanel"
import { useRevisionChecklist } from "@/features/review/useRevisionChecklist"
import { UploadVersionDialog } from "@/features/media/UploadVersionDialog"
import { ConfirmationModal } from "@/components/ConfirmationModal"
import { EditPanel } from "@/features/edits/EditPanel"
import { EditPreview, previewSourceOf } from "@/features/edits/EditPreview"
import { useEditDraft } from "@/features/edits/useEditDraft"
import { Region, isPreviewable, regionOf } from "@/features/edits/edit-preview"
import { ProposalsPanel } from "@/features/edits/ProposalsPanel"
import { useVersionProposals } from "@/features/edits/useVersionProposals"
import { isEditable } from "@/features/edits/useEditOperations"
import { toast } from "sonner"

const SMALL_SCREEN_QUERY = "(max-width: 768px)"

function ProjectFileViewPageInner() {
	const params = useParams()
	const { isAuthenticated, loading, user } = useAuth()
	const assetId = params.assetId as string
	const projectId = params.projectId as string

	const {
		router,
		searchParams,
		buildUrl,
		role,
		contentPolicy,
		loadError,
		asset,
		setAsset,
		selectedVersion,
		setSelectedVersion,
		isImageLoading,
		fetchAsset,
	} = useFileViewer({ assetId, projectId, isAuthenticated })

	const [tool, setTool] = useState<AnnotationTool>("pencil")
	const [color, setColor] = useState("#4783E8")
	const [isUploadModalOpen, setIsUploadModalOpen] = useState(false)
	const [versionToDelete, setVersionToDelete] = useState<AssetVersion | null>(
		null
	)
	const [isDeletingVersion, setIsDeletingVersion] = useState(false)
	const [isEditing, setIsEditing] = useState(false)
	const [isSidebarOpen, setIsSidebarOpen] = useState(
		() => typeof window === "undefined" || !window.matchMedia(SMALL_SCREEN_QUERY).matches
	)

	const {
		annotations,
		currentAnnotation,
		setCurrentAnnotation,
		addAnnotation,
		undo,
		redo,
		clear,
		canUndo,
		canRedo,
	} = useAnnotationHistory()

	const [selectedCommentId, setSelectedCommentId] = useState<string | null>(
		null
	)
	const [showAllAnnotations, setShowAllAnnotations] = useState(false)

	const [currentVideoTime, setCurrentVideoTime] = useState(0)
	const [seekRequest, setSeekRequest] = useState<{
		time: number
		nonce: number
	} | null>(null)
	const {
		composeRange,
		composingRange,
		handleMarkIn,
		handleMarkOut,
		clearRange,
	} = useComposeRange(currentVideoTime)

	const [currentPdfPage, setCurrentPdfPage] = useState(1)

	const [pendingPin, setPendingPin] = useState<ModelAnchor | null>(null)
	const [modelFlyTo, setModelFlyTo] = useState<ModelFlyToRequest | null>(null)

	const isVideo = selectedVersion?.mediaType === "VIDEO"
	const isPdf = selectedVersion?.mediaType === "PDF"
	const isModel = selectedVersion?.mediaType === "MODEL"

	const viewableModelUrl =
		selectedVersion?.proxyUrl ||
		(selectedVersion && extensionOf(selectedVersion.url) === "glb"
			? selectedVersion.url
			: null)

	const playableVideoUrl =
		selectedVersion?.proxyUrl ||
		(selectedVersion && isNativelyPlayableVideo(selectedVersion.url)
			? selectedVersion.url
			: null)
	const videoTiming = useMemo(
		() =>
			isVideo && selectedVersion
				? videoTimingFor(selectedVersion.frameRate, selectedVersion.startTimecode)
				: null,
		[isVideo, selectedVersion]
	)
	const awaitingRendition =
		!!selectedVersion &&
		selectedVersion.proxyStatus === "PENDING" &&
		!selectedVersion.proxyUrl &&
		(isVideo ? !playableVideoUrl : selectedVersion.mediaType === "IMAGE")

	const {
		comments,
		isLoading: commentsLoading,
		isLoadingMore: commentsLoadingMore,
		hasMore: hasMoreComments,
		loadMore: loadMoreComments,
		syncAfterChange: syncCommentsAfterChange,
	} = useVersionComments(selectedVersion?.id ?? null)
	const {
		checklist: revisionChecklist,
		setStatus: setRevisionStatus,
		pendingId: pendingRevisionId,
	} = useRevisionChecklist(
		selectedVersion?.id ?? null,
		(selectedVersion?.versionNumber ?? 1) <= 1
	)
	const [focusedCarriedId, setFocusedCarriedId] = useState<string | null>(null)
	const focusedCarried = useMemo(
		() =>
			revisionChecklist?.items.find((item) => item.commentId === focusedCarriedId) ?? null,
		[revisionChecklist, focusedCarriedId]
	)
	const peers = usePresence(
		selectedVersion?.id ?? null,
		isVideo ? currentVideoTime : 0
	)

	const isSmallScreen = useMediaQuery(SMALL_SCREEN_QUERY)
	const [isMounted, setIsMounted] = useState(false)

	useEffect(() => {
		setIsMounted(true)
	}, [])

	useEffect(() => {
		if (!loading && !isAuthenticated) {
			router.push("/login")
		}
	}, [isAuthenticated, loading, router])

	const { compareId, compareVersion, isCompareMode, enterCompare, exitCompare } =
		useCompareMode({ asset, selectedVersion, searchParams, buildUrl, router })

	const resetPerVersionState = useCallback(() => {
		clear()
		setSelectedCommentId(null)
		setCurrentVideoTime(0)
		setSeekRequest(null)
		clearRange()
		setCurrentPdfPage(1)
		setPendingPin(null)
		setModelFlyTo(null)
		setFocusedCarriedId(null)
	}, [clear, clearRange])

	const handleVersionSelect = (version: AssetVersion) => {
		setSelectedVersion(version)
		resetPerVersionState()
		router.replace(buildUrl({ v: version.id }), { scroll: false })
	}

	const proposalState = useVersionProposals(selectedVersion?.id ?? null)
	const editableMediaType = isEditable(selectedVersion?.mediaType) ? selectedVersion?.mediaType ?? null : null
	const editing = isEditing && !!editableMediaType && !!selectedVersion
	const editDraft = useEditDraft(selectedVersion?.id ?? null, editableMediaType, editing)
	const editPreviewSource = editing && selectedVersion && editableMediaType ? previewSourceOf(selectedVersion, editableMediaType) : null
	const editRegion = editDraft.picksRegion && editDraft.selected ? regionOf(editDraft.selected.params) : null
	const pickEditRegion = editDraft.picksRegion && editDraft.selected
		? (region: Region) => editDraft.updateSelected({ ...editDraft.selected?.params, ...region })
		: null

	const openVersionById = async (versionId: string) => {
		try {
			const refreshed = await api.get<Asset>(`/api/assets/${assetId}`)
			setAsset(refreshed)
			const version = refreshed.versions.find((candidate) => candidate.id === versionId)
			if (version) handleVersionSelect(version)
		} catch (error) {
			toast.error(describeError(error, "Could not open that version."))
		}
	}

	const handleAcceptProposal = async (proposal: Proposal) => {
		const version = await proposalState.accept(proposal)
		if (version) await openVersionById(version.id)
	}

	const selectedComment = useMemo(
		() => comments.find((c) => c.id === selectedCommentId) ?? null,
		[comments, selectedCommentId]
	)

	useEffect(() => {
		if (selectedCommentId && !selectedComment) setSelectedCommentId(null)
	}, [selectedCommentId, selectedComment])

	const handleSeekToTimestamp = useCallback((t: number) => {
		setSeekRequest((prev) => ({ time: t, nonce: (prev?.nonce ?? 0) + 1 }))
	}, [])

	const handleSelectComment = useCallback(
		(comment: Comment) => {
			const deselecting = selectedCommentId === comment.id
			setSelectedCommentId(deselecting ? null : comment.id)
			setFocusedCarriedId(null)
			if (!deselecting) {
				if (isVideo && typeof comment.timestamp === "number") {
					handleSeekToTimestamp(comment.timestamp)
				}
				if (isPdf && typeof comment.page === "number") {
					setCurrentPdfPage(comment.page)
				}
				const savedCamera = comment.modelAnchor?.camera
				if (isModel && savedCamera) {
					setModelFlyTo((prev) => ({
						camera: savedCamera,
						nonce: (prev?.nonce ?? 0) + 1,
					}))
				}
			}
		},
		[selectedCommentId, isVideo, isPdf, isModel, handleSeekToTimestamp]
	)

	const handleFocusCarried = useCallback(
		(item: RevisionCheckItem) => {
			const unfocusing = focusedCarriedId === item.commentId
			setFocusedCarriedId(unfocusing ? null : item.commentId)
			setSelectedCommentId(null)
			if (unfocusing) return
			if (isVideo && typeof item.timestamp === "number") {
				handleSeekToTimestamp(item.timestamp)
			}
			if (isPdf && typeof item.page === "number") setCurrentPdfPage(item.page)
			const savedCamera = item.modelAnchor?.camera
			if (isModel && savedCamera) {
				setModelFlyTo((prev) => ({ camera: savedCamera, nonce: (prev?.nonce ?? 0) + 1 }))
			}
		},
		[focusedCarriedId, isVideo, isPdf, isModel, handleSeekToTimestamp]
	)

	const handleSelectCommentById = useCallback(
		(commentId: string) => {
			const comment = comments.find((c) => c.id === commentId)
			if (comment) handleSelectComment(comment)
		},
		[comments, handleSelectComment]
	)

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				setSelectedCommentId(null)
				setFocusedCarriedId(null)
			}
		}
		window.addEventListener("keydown", onKeyDown)
		return () => window.removeEventListener("keydown", onKeyDown)
	}, [])

	const handleAddAnnotation = (newAnnotation: Omit<Annotation, "id">) => {
		setSelectedCommentId(null)
		addAnnotation(
			isPdf ? { ...newAnnotation, page: currentPdfPage } : newAnnotation
		)
	}

	const handleClear = () => {
		clear()
		setSelectedCommentId(null)
	}

	const handlePdfPageChange = (page: number) => {
		if (page === currentPdfPage) return
		setCurrentPdfPage(page)
		clear()
	}

	const timelineMarkers = useMemo(
		() => timelineMarkersFor(comments, selectedCommentId),
		[comments, selectedCommentId]
	)

	const canvasAnnotations = useMemo(
		() => [
			...canvasAnnotationsFor({
				drafts: annotations,
				comments,
				selectedComment,
				selectedCommentId,
				isVideo,
				isPdf,
				currentPdfPage,
				showAllAnnotations,
			}),
			...carriedAnnotationsFor(focusedCarried, { isVideo, isPdf, currentPdfPage }),
		],
		[
			focusedCarried,
			annotations,
			comments,
			isVideo,
			isPdf,
			currentPdfPage,
			selectedComment,
			selectedCommentId,
			showAllAnnotations,
		]
	)

	const scrubberPeers = useMemo(() => scrubberPeersFor(peers), [peers])

	const viewingPeople = useMemo(() => viewingPeopleFor(peers), [peers])

	const modelPins = useMemo(() => {
		if (!isModel) return []
		const carriedPin = carriedModelPinFor(focusedCarried)
		const pins = modelPinsFor(comments, selectedCommentId)
		return carriedPin ? [...pins, carriedPin] : pins
	}, [comments, focusedCarried, isModel, selectedCommentId])

	const handlePlacePin = useCallback((anchor: ModelAnchor) => {
		setSelectedCommentId(null)
		setPendingPin(anchor)
	}, [])

	const showWatermark = contentPolicy.watermarkViewers && !!user?.email
	const canComment = roleAtLeast(role, "MEMBER")
	const canEditMedia = roleAtLeast(role, "EDITOR")

	const handleCommentAdded = () => {
		setCurrentAnnotation(null)
		clearRange()
		setPendingPin(null)
		syncCommentsAfterChange()
	}

	const handleVersionUploaded = (updatedAsset: NonNullable<typeof asset>) => {
		setAsset(updatedAsset)
		const newest = updatedAsset.versions?.[0]
		if (newest) {
			setSelectedVersion(newest)
			resetPerVersionState()
		}
	}

	const handleDeleteVersion = async (versionId: string) => {
		setIsDeletingVersion(true)
		try {
			await api.delete(`/api/assets/versions/${versionId}`)

			const remainingVersions =
				asset?.versions.filter((v) => v.id !== versionId) ?? []
			setAsset((prev) =>
				prev ? { ...prev, versions: remainingVersions } : null
			)

			if (selectedVersion?.id === versionId) {
				const next = remainingVersions[0] ?? null
				setSelectedVersion(next)
				resetPerVersionState()
				router.replace(buildUrl({ v: next?.id ?? null }), { scroll: false })
			}
			if (compareId === versionId) {
				router.replace(buildUrl({ compare: null }), { scroll: false })
			}
		} catch (error) {
			toast.error(describeError(error, "Could not delete the version."))
		} finally {
			setIsDeletingVersion(false)
			setVersionToDelete(null)
		}
	}

	if (loading || !isMounted) {
		return (
			<div className="flex h-screen w-full items-center justify-center bg-background">
				<Loader2 className="h-8 w-8 animate-spin text-primary/70" aria-hidden="true" />
			</div>
		)
	}

	if (loadError) {
		return (
			<div className="flex h-dvh w-full flex-col items-center justify-center gap-4 bg-background px-4 text-center">
				<p className="text-lg font-medium">This file couldn&apos;t be loaded</p>
				<p className="max-w-sm text-sm text-muted-foreground">
					It may have been deleted, or you may not have access to its project.
				</p>
				<div className="flex gap-2">
					<Button variant="outline" onClick={() => fetchAsset()}>
						Try again
					</Button>
					<Button onClick={() => router.push(`/project/${projectId}`)}>
						Back to project
					</Button>
				</div>
			</div>
		)
	}

	return (
		<VideoTimingProvider timing={videoTiming}>
			<div className="flex h-dvh w-full flex-col bg-background text-foreground">
				<TopHeader
					assetName={asset?.name || "Image"}
					projectId={projectId}
					onToggleSidebar={() => {
						if (editing) {
							setIsEditing(false)
							setIsSidebarOpen(true)
						} else {
							setIsSidebarOpen(!isSidebarOpen)
						}
					}}
					isSidebarOpen={isSidebarOpen && !editing}
				>
					<ViewerPresenceStrip viewers={viewingPeople} />
					{selectedVersion?.proxyStatus === "PENDING" && (
						<span className="flex items-center gap-1 text-xs text-muted-foreground">
							<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
							{isVideo ? "Optimizing video…" : "Preparing preview…"}
						</span>
					)}
					{!editing && asset && asset.versions && asset.versions.length >= 2 && (
						<Button
							variant={isCompareMode ? "default" : "outline"}
							size="sm"
							className="shrink-0 gap-1"
							onClick={isCompareMode ? exitCompare : enterCompare}
							aria-pressed={isCompareMode}
							aria-label={isCompareMode ? "Exit compare" : "Compare versions"}
						>
							<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
							<span className="hidden sm:inline">
								{isCompareMode ? "Exit compare" : "Compare"}
							</span>
						</Button>
					)}
					{!isCompareMode && !isVideo && !isModel && selectedVersion && (
						<Button
							variant={showAllAnnotations ? "default" : "outline"}
							size="icon"
							className="h-8 w-8"
							onClick={() => setShowAllAnnotations((v) => !v)}
							aria-pressed={showAllAnnotations}
							aria-label={
								showAllAnnotations
									? "Hide all comment drawings"
									: "Show all comment drawings"
							}
						>
							<Eye className="h-4 w-4" aria-hidden="true" />
						</Button>
					)}
					{!isCompareMode &&
						asset &&
						asset.versions &&
						asset.versions.length > 0 && (
							<VersionMenu
								versions={asset.versions}
								selectedVersion={selectedVersion}
								canEdit={canEditMedia}
								onSelect={handleVersionSelect}
								onRequestDelete={setVersionToDelete}
								onRequestUpload={() => setIsUploadModalOpen(true)}
							/>
						)}
					{!isCompareMode && canComment && editableMediaType && selectedVersion && (
						<Button
							variant={editing ? "default" : "outline"}
							size="sm"
							className="shrink-0 gap-1"
							onClick={() => setIsEditing((value) => !value)}
							aria-pressed={editing}
							aria-label={editing ? "Done editing" : "Quick edit"}
						>
							<Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
							<span className="hidden sm:inline">{editing ? "Done editing" : "Quick edit"}</span>
						</Button>
					)}
					{!isCompareMode && !isPdf && !isModel && asset && selectedVersion && (
						<ExportMenu
							asset={asset}
							selectedVersion={selectedVersion}
							annotations={annotations}
							canDownloadOriginal={mayDownloadOriginals(contentPolicy, role)}
						/>
					)}
				</TopHeader>
				{isCompareMode && asset && selectedVersion && compareVersion ? (
					<div className="relative flex flex-1 overflow-hidden">
						{showWatermark && <ViewerWatermark email={user?.email ?? ""} />}
						<CompareView
							versions={asset.versions}
							leftVersion={selectedVersion}
							rightVersion={compareVersion}
							onLeftChange={handleVersionSelect}
							onRightChange={(version) =>
								router.replace(buildUrl({ compare: version.id }), {
									scroll: false,
								})
							}
						/>
					</div>
				) : (
					<div
						className={`flex flex-1 overflow-hidden ${
							isSmallScreen ? "flex-col" : "flex-row"
						}`}
					>
						<main
							className={`relative flex flex-1 flex-col ${
								isSmallScreen && (isSidebarOpen || editing) ? "h-1/2" : "h-full"
							}`}
						>
							<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/20">
								{showWatermark && <ViewerWatermark email={user?.email ?? ""} />}
								{editing && editableMediaType === "IMAGE" && editPreviewSource ? (
									<EditPreview
										source={editPreviewSource}
										steps={editDraft.previewSteps}
										region={editRegion}
										onRegion={pickEditRegion}
									/>
								) : (
									<ViewerSurface
										isImageLoading={isImageLoading}
										selectedVersion={selectedVersion}
										playableVideoUrl={playableVideoUrl}
										viewableModelUrl={viewableModelUrl}
										awaitingRendition={awaitingRendition}
										tool={tool}
										color={color}
										canComment={canComment && !editing}
										canExportFrames={mayDownloadOriginals(contentPolicy, role)}
										canvasAnnotations={canvasAnnotations}
										onAddAnnotation={handleAddAnnotation}
										onSelectCommentById={handleSelectCommentById}
										timelineMarkers={timelineMarkers}
										scrubberPeers={scrubberPeers}
										composingRange={composingRange}
										seekRequest={seekRequest}
										onVideoTimeChange={setCurrentVideoTime}
										onVideoPlayStateChange={(playing) => {
											if (playing) setSelectedCommentId(null)
										}}
										currentPdfPage={currentPdfPage}
										onPdfPageChange={handlePdfPageChange}
										modelPins={modelPins}
										pendingPin={pendingPin}
										modelFlyTo={modelFlyTo}
										onPlacePin={handlePlacePin}
									/>
								)}
							</div>
							{editing ? null : canComment ? (
								<div className="border-t border-border">
									<AnnotationFooter
										tool={tool}
										setTool={setTool}
										color={color}
										setColor={setColor}
										onUndo={undo}
										onRedo={redo}
										onClear={handleClear}
										canUndo={canUndo}
										canRedo={canRedo}
										currentAnnotation={currentAnnotation}
										annotations={annotations}
										assetVersionId={selectedVersion?.id || ""}
										onCommentAdded={handleCommentAdded}
										timestamp={isVideo ? currentVideoTime : null}
										composeRange={isVideo ? composeRange ?? undefined : undefined}
										onMarkIn={handleMarkIn}
										onMarkOut={handleMarkOut}
										onClearRange={clearRange}
										page={isPdf ? currentPdfPage : null}
										modelAnchor={isModel ? pendingPin : undefined}
										onClearModelAnchor={() => setPendingPin(null)}
										canPostInternal={canEditMedia}
									/>
								</div>
							) : (
								role && (
									<div className="border-t border-border bg-card px-4 py-3 text-center text-xs text-muted-foreground">
										You have view-only access to this project.
									</div>
								)
							)}
						</main>
						{editing && selectedVersion && editableMediaType ? (
							<EditPanel
								draft={editDraft}
								version={selectedVersion}
								projectId={projectId}
								mediaType={editableMediaType}
								playheadSeconds={isVideo ? currentVideoTime : null}
								className={isSmallScreen ? "h-1/2 w-full border-t" : "h-full w-80 border-l lg:w-96"}
								preview={
									editableMediaType === "VIDEO" && editPreviewSource && editDraft.steps.some(isPreviewable) ? (
										<EditPreview
											className="h-44 rounded-md border border-border bg-muted/30"
											source={editPreviewSource}
											steps={editDraft.previewSteps}
											region={editRegion}
											onRegion={pickEditRegion}
										/>
									) : null
								}
								onClose={() => setIsEditing(false)}
								onProposed={() => {
									setIsEditing(false)
									setIsSidebarOpen(true)
									void proposalState.refresh()
								}}
							/>
						) : isSidebarOpen && selectedVersion && (
							<CommentSidebar
								isLoadingMore={commentsLoadingMore}
								hasMore={hasMoreComments}
								onLoadMore={loadMoreComments}
								comments={comments}
								isLoading={commentsLoading}
								onRefresh={syncCommentsAfterChange}
								selectedCommentId={selectedCommentId}
								onSelectComment={handleSelectComment}
								className={
									isSmallScreen
										? "h-1/2 w-full border-t border-l-0"
										: "h-full w-80 border-l"
								}
								onSeek={isVideo ? handleSeekToTimestamp : undefined}
								onGoToPage={isPdf ? handlePdfPageChange : undefined}
								currentPage={isPdf ? currentPdfPage : null}
								canReply={canComment}
								reviewPanel={
									selectedVersion ? (
										<>
											<ProposalsPanel
												baseVersion={selectedVersion}
												proposals={proposalState.proposals}
												pendingId={proposalState.pendingId}
												currentUserId={user?.id ?? null}
												canAccept={canEditMedia}
												onAccept={handleAcceptProposal}
												onDecline={proposalState.decline}
												onOpenVersion={openVersionById}
											/>
											<ReviewPanel
												key={selectedVersion.id}
												assetVersionId={selectedVersion.id}
												canDecide={canComment}
												currentUser={user}
												openCarriedCount={
													revisionChecklist
														? revisionChecklist.summary.unchecked +
															revisionChecklist.summary.notFixed
														: 0
												}
											/>
											{revisionChecklist && (
												<RevisionCheckPanel
													key={`revision-${selectedVersion.id}`}
													checklist={revisionChecklist}
													currentUserId={user?.id ?? null}
													canCheck={canComment}
													canModerate={canEditMedia}
													focusedId={focusedCarriedId}
													pendingId={pendingRevisionId}
													onFocus={handleFocusCarried}
													onSetStatus={setRevisionStatus}
												/>
											)}
										</>
									) : null
								}
							/>
						)}
					</div>
				)}

				<UploadVersionDialog
					assetId={assetId}
					open={isUploadModalOpen}
					onOpenChange={setIsUploadModalOpen}
					onUploaded={handleVersionUploaded}
				/>

				<ConfirmationModal
					isOpen={!!versionToDelete}
					onClose={() => setVersionToDelete(null)}
					onConfirm={() => {
						if (versionToDelete) handleDeleteVersion(versionToDelete.id)
					}}
					title="Delete this version?"
					description={`"${
						versionToDelete?.versionName ?? "This version"
					}" and its comments will be permanently deleted.`}
					confirmText="Delete version"
					isConfirming={isDeletingVersion}
				/>
			</div>
		</VideoTimingProvider>
	)
}

export default function ProjectFileViewPage() {
	const params = useParams()
	const projectId = params.projectId as string
	return (
		<Suspense
			fallback={
				<div className="flex h-screen w-full items-center justify-center bg-background">
					<Loader2 className="h-8 w-8 animate-spin text-primary/70" aria-hidden="true" />
				</div>
			}
		>
			<ProjectMembersProvider projectId={projectId}>
				<ProjectFileViewPageInner />
			</ProjectMembersProvider>
		</Suspense>
	)
}
