export type CallKind = 'VOICE' | 'VIDEO';
/** DIALING: shown at once, the server has not answered yet. OUTGOING: it is ringing. */
export type CallPhase = 'DIALING' | 'OUTGOING' | 'INCOMING' | 'CONNECTING' | 'ACTIVE';
export type CallNetworkState =
  | 'CONNECTED'
  | 'SIGNAL_RECONNECTING'
  | 'RECONNECTING'
  | 'COUNTERPART_JOINING'
  | 'COUNTERPART_DISCONNECTED';

export interface CallSignal {
  callId: string;
  conversationId: string;
  kind: CallKind;
  callerId: string;
  recipientId: string;
  callerName: string;
  callerAvatarUrl: string | null;
  occurredAt: string;
  embeddedTeleconsultation?: boolean;
  /** False when nobody is connected at the other end: nothing rings there. */
  recipientOnline?: boolean;
}

export interface ActiveCall extends CallSignal {
  phase: CallPhase;
  counterpartName: string;
  counterpartAvatarUrl: string | null;
}

export interface ActiveCallSnapshot extends CallSignal {
  status: 'RINGING' | 'ACCEPTED';
  direction: 'INCOMING' | 'OUTGOING';
  counterpartName: string;
  counterpartAvatarUrl: string | null;
}

export interface CallHistoryItem {
  id: string;
  conversationId: string;
  kind: CallKind;
  status: 'RINGING' | 'ACCEPTED' | 'REJECTED' | 'ENDED' | 'MISSED' | 'FAILED';
  callerId: string;
  recipientId: string;
  direction: 'INCOMING' | 'OUTGOING';
  counterpartName: string;
  counterpartAvatarUrl: string | null;
  startedAt: string;
  acceptedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
}
