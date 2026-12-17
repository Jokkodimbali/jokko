export type JokkoReservationStatus =
  | 'CONFIRMEE'
  | 'PAYEE_SEQUESTRE'
  | 'EN_COURS'
  | 'TERMINEE'
  | 'ANNULEE'
  | 'NO_SHOW'
  | 'LITIGE';

export type JokkoNegotiationStatus =
  | 'EN_ATTENTE_PRESTATAIRE'
  | 'EN_ATTENTE_CLIENT'
  | 'ACCEPTEE'
  | 'REFUSEE'
  | 'ANNULEE'
  | 'CONVERTIE_EN_RESERVATION';

export type JokkoStatusTone = 'blue' | 'green' | 'red' | 'neutral';
export type JokkoStatusIcon = 'circle-check' | 'handshake' | 'more-horizontal' | 'scale' | null;

export function reservationStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'CONFIRMEE':
      return 'Confirmé';
    case 'PAYEE_SEQUESTRE':
    case 'EN_COURS':
      return 'En cours';
    case 'TERMINEE':
      return 'Terminé';
    case 'ANNULEE':
      return 'Annulée';
    case 'NO_SHOW':
      return 'Absent';
    case 'LITIGE':
      return 'Litige';
    default:
      return 'Réservation';
  }
}

export function reservationStatusTone(status: string | null | undefined): JokkoStatusTone {
  switch (status) {
    case 'PAYEE_SEQUESTRE':
    case 'EN_COURS':
      return 'blue';
    case 'CONFIRMEE':
      return 'green';
    case 'TERMINEE':
      return 'neutral';
    case 'ANNULEE':
    case 'NO_SHOW':
    case 'LITIGE':
      return 'red';
    default:
      return 'neutral';
  }
}

export function reservationStatusIcon(status: string | null | undefined): JokkoStatusIcon {
  switch (status) {
    case 'CONFIRMEE':
      return 'circle-check';
    case 'PAYEE_SEQUESTRE':
    case 'EN_COURS':
      return 'more-horizontal';
    case 'LITIGE':
      return 'scale';
    default:
      return null;
  }
}

export function negotiationStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'ACCEPTEE':
      return 'Acceptée';
    case 'CONVERTIE_EN_RESERVATION':
      return 'Confirmé';
    case 'REFUSEE':
      return 'Refusée';
    case 'ANNULEE':
      return 'Annulée';
    case 'EN_ATTENTE_PRESTATAIRE':
      return 'En attente du prestataire';
    case 'EN_ATTENTE_CLIENT':
      return 'En attente du client';
    default:
      return 'En négociation';
  }
}

export function negotiationStatusIcon(status: string | null | undefined): JokkoStatusIcon {
  i_debug_node-chunk.mjs:11046 Angular is running in development mode.
installHook.js:1 ERROR Error: The "credit-card" icon has not been provided by any available icon providers.
    at LucideAngularComponent.ngOnChanges (lucide-angular.mjs:47501:17)
    at LucideAngularComponent.rememberChangeHistoryAndInvokeOnChangesHook (_debug_node-chunk.mjs:375:10)
    at callHookInternal (_debug_node-chunk.mjs:555:10)
    at callHook (_debug_node-chunk.mjs:573:5)
    at callHooks (_debug_node-chunk.mjs:544:9)
    at executeInitAndCheckHooks (_debug_node-chunk.mjs:513:5)
    at selectIndexInternal (_debug_node-chunk.mjs:4015:9)
    at Module.ɵɵadvance (_debug_node-chunk.mjs:4001:3)
    at SettingsPageComponent_ng_container_1_section_29_Template (settings-page.component.ts:776:11)
    at executeTemplate (_debug_node-chunk.mjs:5104:5)
overrideMethod @ installHook.js:1
handleError @ _effect-chunk2.mjs:2643
(anonymous) @ _effect-chunk2.mjs:2659
runOutsideAngular @ _effect-chunk2.mjs:2618
(anonymous) @ _effect-chunk2.mjs:2652
tick @ _debug_node-chunk.mjs:18355
(anonymous) @ _debug_node-chunk.mjs:18322
(anonymous) @ _effect-chunk2.mjs:2379
requestAnimationFrame
scheduleCallbackWithRafRace @ _effect-chunk2.mjs:2378
(anonymous) @ _debug_node-chunk.mjs:18322
runOutsideAngular @ _effect-chunk2.mjs:2618
notify @ _debug_node-chunk.mjs:18322
markViewDirty @ _debug_node-chunk.mjs:5969
wrapListenerIn_markDirtyAndPreventDefault @ _debug_node-chunk.mjs:8232
(anonymous) @ _dom_renderer-chunk.mjs:566
f (status === 'EN_ATTENTE_PRESTATAIRE' || status === 'EN_ATTENTE_CLIENT') return 'handshake';
  if (status === 'ACCEPTEE' || status === 'CONVERTIE_EN_RESERVATION') return 'circle-check';
  r_debug_node-chunk.mjs:11046 Angular is running in development mode.
installHook.js:1 ERROR Error: The "credit-card" icon has not been provided by any available icon providers.
    at LucideAngularComponent.ngOnChanges (lucide-angular.mjs:47501:17)
    at LucideAngularComponent.rememberChangeHistoryAndInvokeOnChangesHook (_debug_node-chunk.mjs:375:10)
    at callHookInternal (_debug_node-chunk.mjs:555:10)
    at callHook (_debug_node-chunk.mjs:573:5)
    at callHooks (_debug_node-chunk.mjs:544:9)
    at executeInitAndCheckHooks (_debug_node-chunk.mjs:513:5)
    at selectIndexInternal (_debug_node-chunk.mjs:4015:9)
    at Module.ɵɵadvance (_debug_node-chunk.mjs:4001:3)
    at SettingsPageComponent_ng_container_1_section_29_Template (settings-page.component.ts:776:11)
    at executeTemplate (_debug_node-chunk.mjs:5104:5)
overrideMethod @ installHook.js:1
handleError @ _effect-chunk2.mjs:2643
(anonymous) @ _effect-chunk2.mjs:2659
runOutsideAngular @ _effect-chunk2.mjs:2618
(anonymous) @ _effect-chunk2.mjs:2652
tick @ _debug_node-chunk.mjs:18355
(anonymous) @ _debug_node-chunk.mjs:18322
(anonymous) @ _effect-chunk2.mjs:2379
requestAnimationFrame
scheduleCallbackWithRafRace @ _effect-chunk2.mjs:2378
(anonymous) @ _debug_node-chunk.mjs:18322
runOutsideAngular @ _effect-chunk2.mjs:2618
notify @ _debug_node-chunk.mjs:18322
markViewDirty @ _debug_node-chunk.mjs:5969
wrapListenerIn_markDirtyAndPreventDefault @ _debug_node-chunk.mjs:8232
(anonymous) @ _dom_renderer-chunk.mjs:566
eturn null;
}

export function isNegotiationInProgressStatus(status: string | null | undefined): boolean {
  return (
    status !== 'ACCEPTEE' &&
    status !== 'CONVERTIE_EN_RESERVATION' &&
    status !== 'REFUSEE' &&
    status !== 'ANNULEE'
  );
}
