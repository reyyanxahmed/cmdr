/**
 * Which persisted keys are machine-level UI preferences (#145213).
 *
 * Only these leave localStorage for the machine's shared store, so native
 * Desktop and every browser that opens this machine's Webapp show the same
 * choices. Scoped families keep their scope inside the key name (a
 * `….profile.<name>` or per-connection suffix): only the location changes.
 *
 * Deliberately NOT here (they stay in this browser/window):
 * - credentials, grants and connection config: gateway registry, custom model
 *   endpoints, plugin decisions and preview-script grants, embed permissions;
 * - per-window or per-device runtime state: layout tree, open tiles and tabs,
 *   last route/session, scroll, zoom, pet and popout geometry, keep-awake;
 * - drafts, queues, journals and caches: composer queue, in-flight turns,
 *   pending/prepared submissions, previews, pricing, backend skin cache, the
 *   "provider configured" onboarding cache (each backend answers that itself);
 * - one-off notices: butterbar, update and real-profile prompts.
 */

const SHARED_KEYS: ReadonlySet<string> = new Set([
  // Appearance.
  'cmdr-desktop-theme-v2',
  'cmdr-desktop-mode-v1',
  'cmdr-desktop-profile-themes-v1',
  'cmdr-desktop-profile-modes-v1',
  'cmdr-desktop-user-themes-v1',
  'cmdr.desktop.backdrop.v1',
  'cmdr.desktop.chat-text-scale.v1',
  'cmdr.desktop.interfaceMode.v1',
  'cmdr.desktop.portalAccent.v1',
  'cmdr.desktop.portalArtwork.v1',
  'cmdr.desktop.portalDensity.v1',
  'cmdr.desktop.portalReadingWidth.v1',
  'cmdr.desktop.portalSidebarStyle.v1',
  'cmdr.desktop.textDirection',
  'cmdr.desktop.translucency.v2',
  'cmdr.desktop.user-bubble-transparency.v1',
  // Sessions sidebar and profile rail.
  'cmdr.desktop.agentShell.v1',
  'cmdr.desktop.agentsGroupedByWorkspace',
  'cmdr.desktop.profileColors',
  'cmdr.desktop.profileOrder',
  'cmdr.desktop.profileRailVisible',
  'cmdr.desktop.sessionListDensity',
  'cmdr.desktop.sessionOrder',
  'cmdr.desktop.sessionOrder.manual',
  'cmdr.desktop.showAllProfiles',
  'cmdr.desktop.sidebarAgentsGrouped.allProfiles',
  'cmdr.desktop.sidebarCardRows',
  'cmdr.desktop.sidebarGrouping',
  'cmdr.desktop.sidebarGrouping.allProfiles',
  'cmdr.desktop.sidebarHideMessaging',
  'cmdr.desktop.sidebarRowMeta',
  'cmdr.desktop.sidebarShowAllSessions',
  'cmdr.desktop.sidebarShowArchived',
  'cmdr.desktop.sidebarSortKey',
  // Status bar.
  'cmdr.desktop.statusbarHidden.v2',
  'cmdr.desktop.statusbarOrder.v1',
  'cmdr.desktop.statusbarVisible.v2',
  // Transcript and tools.
  'cmdr.desktop.hideThreadTimeline',
  'cmdr.desktop.reasoning.collapsedByDefault',
  'cmdr.desktop.toolView.hideCodeDiffs',
  'cmdr.desktop.toolView.technical',
  // Shell, panes and behaviour.
  'cmdr.desktop.alwaysExternalLinks.v1',
  'cmdr.desktop.capabilities.catalogCardView',
  'cmdr.desktop.composerPopout.enabled',
  'cmdr.desktop.composerPopout.gesturesEnabled',
  'cmdr.desktop.files.showIgnored',
  'cmdr.desktop.keybinds',
  'cmdr.desktop.layoutPresets.v2',
  'cmdr.desktop.panesFlipped',
  'cmdr.desktop.tabStripDefault',
  'cmdr.desktop.titlebarAppActions',
  // Guidance: what the user already skipped, saw or dismissed does not come
  // back in every new browser or origin (#145600).
  'cmdr-onboarding-skipped-v1',
  'cmdr.desktop.guidance.v1',
  'cmdr.desktop.tips.last.v1',
  'cmdr.desktop.tips.next.v1',
  'cmdr.desktop.tips.retired.v1',
  'cmdr.desktop.tips.rotation.v1',
  'cmdr.desktop.tips.shownAt.v1',
  'cmdr.desktop.tours.v1',
  // Sound and media.
  'cmdr.desktop.autoSpeakReplies',
  'cmdr.desktop.completionSoundVariantId',
  'cmdr.desktop.hapticsMuted',
  'cmdr.desktop.videoPlaybackSpeed',
  // Model picker.
  'cmdr.desktop.collapsed-providers',
  'cmdr.desktop.favorite-models',
  // visible-models is a diff against known-models: they only make sense together.
  'cmdr.desktop.known-models',
  'cmdr.desktop.model-presets',
  'cmdr.desktop.visible-models'
])

/** Families whose scope rides in the key suffix (gateway aliases/order/collapsed). */
const SHARED_PREFIXES: readonly string[] = ['cmdr.desktop.sidebar.gatewayGroups.v1.']

export function isSharedPreferenceKey(key: string): boolean {
  return SHARED_KEYS.has(key) || SHARED_PREFIXES.some(prefix => key.startsWith(prefix))
}
