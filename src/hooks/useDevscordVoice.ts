import { useCallback, useEffect, useRef, useState } from 'react';
import type { DevscordVoiceParticipant } from '../utils/devscordTypes';

interface PeerEntry {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
  remoteStream: MediaStream;
  audioEl: HTMLAudioElement | null;
}

interface UseDevscordVoiceOptions {
  selfSessionId: string;
  voiceParticipants: DevscordVoiceParticipant[];
  iceServers: Array<{ urls: string }>;
  sendWs: (payload: Record<string, unknown>) => void;
}

export function useDevscordVoice({
  selfSessionId,
  voiceParticipants,
  iceServers,
  sendWs,
}: UseDevscordVoiceOptions) {
  const [activeVoiceChannelId, setActiveVoiceChannelId] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [videoOn, setVideoOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Record<string, MediaStream>>({});

  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const localAudioStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const deafenedRef = useRef(deafened);
  const mutedRef = useRef(muted);
  const activeChannelRef = useRef(activeVoiceChannelId);
  const iceServersRef = useRef(iceServers);
  const sendWsRef = useRef(sendWs);

  deafenedRef.current = deafened;
  mutedRef.current = muted;
  activeChannelRef.current = activeVoiceChannelId;
  iceServersRef.current = iceServers;
  sendWsRef.current = sendWs;

  const ensureAudioUnlock = useCallback(() => {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC && !audioCtxRef.current) {
        audioCtxRef.current = new AC();
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  const syncRemoteAudioMuteState = useCallback((isDeaf: boolean) => {
    for (const entry of peersRef.current.values()) {
      if (entry.audioEl) {
        entry.audioEl.muted = isDeaf;
        entry.audioEl.volume = isDeaf ? 0 : 1;
      }
      for (const track of entry.remoteStream.getAudioTracks()) {
        track.enabled = !isDeaf;
      }
    }
  }, []);

  const closePeer = useCallback((peerSessionId: string) => {
    const entry = peersRef.current.get(peerSessionId);
    if (!entry) return;
    peersRef.current.delete(peerSessionId);
    try {
      if (entry.audioEl) {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      }
      entry.pc.close();
    } catch {
      // ignore
    }
    setRemoteVideoStreams((prev) => {
      if (!(peerSessionId in prev)) return prev;
      const next = { ...prev };
      delete next[peerSessionId];
      return next;
    });
  }, []);

  const cleanupAllMedia = useCallback(() => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    for (const sid of [...peersRef.current.keys()]) {
      closePeer(sid);
    }
    if (localAudioStreamRef.current) {
      for (const track of localAudioStreamRef.current.getTracks()) {
        track.stop();
      }
      localAudioStreamRef.current = null;
    }
    if (localVideoStreamRef.current) {
      for (const track of localVideoStreamRef.current.getTracks()) {
        track.stop();
      }
      localVideoStreamRef.current = null;
    }
    setLocalVideoStream(null);
    setVideoOn(false);
    setScreenSharing(false);
    setSpeaking(false);
  }, [closePeer]);

  const attachLocalTracksToPeer = useCallback((pc: RTCPeerConnection) => {
    const existingTracks = new Set(
      pc
        .getSenders()
        .map((s) => s.track)
        .filter((t): t is MediaStreamTrack => Boolean(t))
    );

    if (localAudioStreamRef.current) {
      for (const track of localAudioStreamRef.current.getAudioTracks()) {
        if (!existingTracks.has(track)) {
          pc.addTrack(track, localAudioStreamRef.current);
        }
      }
    }
    if (localVideoStreamRef.current) {
      for (const track of localVideoStreamRef.current.getVideoTracks()) {
        if (!existingTracks.has(track)) {
          pc.addTrack(track, localVideoStreamRef.current);
        }
      }
    }
  }, []);

  const createOrGetPeer = useCallback(
    (peerSessionId: string): PeerEntry | null => {
      const existing = peersRef.current.get(peerSessionId);
      if (existing) return existing;

      if (typeof RTCPeerConnection === 'undefined') return null;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current.length > 0 ? iceServersRef.current : [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      const remoteStream = new MediaStream();
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.muted = deafenedRef.current;
      audioEl.volume = deafenedRef.current ? 0 : 1;
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);

      const entry: PeerEntry = {
        pc,
        pendingIce: [],
        remoteStream,
        audioEl,
      };
      peersRef.current.set(peerSessionId, entry);

      attachLocalTracksToPeer(pc);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWsRef.current({
            t: 'vc:rtc',
            toSessionId: peerSessionId,
            data: { kind: 'ice', candidate: e.candidate.toJSON() },
          });
        }
      };

      pc.ontrack = (e) => {
        const incomingStream = e.streams?.[0];
        if (incomingStream) {
          for (const tr of incomingStream.getTracks()) {
            if (!remoteStream.getTracks().some((t) => t.id === tr.id)) {
              remoteStream.addTrack(tr);
            }
          }
        } else if (e.track && !remoteStream.getTracks().some((t) => t.id === e.track.id)) {
          remoteStream.addTrack(e.track);
        }

        if (e.track.kind === 'audio') {
          e.track.enabled = !deafenedRef.current;
          audioEl.srcObject = remoteStream;
          audioEl.muted = deafenedRef.current;
          audioEl.play().catch(() => {});
        }
        if (e.track.kind === 'video') {
          setRemoteVideoStreams((prev) => ({
            ...prev,
            [peerSessionId]: remoteStream,
          }));
          e.track.onended = () => {
            if (remoteStream.getVideoTracks().filter((t) => t.readyState === 'live').length === 0) {
              setRemoteVideoStreams((prev) => {
                if (!(peerSessionId in prev)) return prev;
                const next = { ...prev };
                delete next[peerSessionId];
                return next;
              });
            }
          };
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          closePeer(peerSessionId);
        }
      };

      return entry;
    },
    [attachLocalTracksToPeer, closePeer]
  );

  const renegotiateWithAllPeers = useCallback(async () => {
    for (const [peerSessionId, entry] of peersRef.current.entries()) {
      try {
        attachLocalTracksToPeer(entry.pc);
        const offer = await entry.pc.createOffer();
        await entry.pc.setLocalDescription(offer);
        sendWsRef.current({
          t: 'vc:rtc',
          toSessionId: peerSessionId,
          data: { kind: 'offer', sdp: entry.pc.localDescription },
        });
      } catch {
        // ignore negotiation race
      }
    }
  }, [attachLocalTracksToPeer]);

  const startSpeakingMonitor = useCallback((stream: MediaStream) => {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AC();
      const ctx = audioCtxRef.current;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let lastSpeaking = false;
      let lastSentAt = 0;

      const tick = () => {
        if (!activeChannelRef.current) return;
        analyser.getByteFrequencyData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          if (data[i] > peak) peak = data[i];
        }
        const isNowSpeaking = !mutedRef.current && !deafenedRef.current && peak > 24;
        const now = performance.now();
        if (isNowSpeaking !== lastSpeaking && now - lastSentAt > 140) {
          lastSpeaking = isNowSpeaking;
          lastSentAt = now;
          setSpeaking(isNowSpeaking);
          sendWsRef.current({ t: 'vc:state', speaking: isNowSpeaking });
        }
        analyserRafRef.current = requestAnimationFrame(tick);
      };
      analyserRafRef.current = requestAnimationFrame(tick);
    } catch {
      // ignore audio analyser unavailability
    }
  }, []);

  const joinVoiceChannel = useCallback(
    async (channelId: string) => {
      ensureAudioUnlock();
      if (activeChannelRef.current === channelId) return;

      cleanupAllMedia();
      setMicWarning(null);
      setActiveVoiceChannelId(channelId);
      activeChannelRef.current = channelId;

      let effectiveMuted = mutedRef.current;

      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          localAudioStreamRef.current = stream;
          for (const track of stream.getAudioTracks()) {
            track.enabled = !effectiveMuted && !deafenedRef.current;
          }
          startSpeakingMonitor(stream);
        } catch {
          effectiveMuted = true;
          setMuted(true);
          mutedRef.current = true;
          setMicWarning('Joined listen-only (microphone unavailable or permission denied).');
        }
      } else {
        effectiveMuted = true;
        setMuted(true);
        mutedRef.current = true;
        setMicWarning('Joined listen-only (no microphone device detected).');
      }

      sendWsRef.current({
        t: 'vc:join',
        channelId,
        muted: effectiveMuted || deafenedRef.current,
        deafened: deafenedRef.current,
        videoOn: false,
        screenSharing: false,
      });
    },
    [cleanupAllMedia, ensureAudioUnlock, startSpeakingMonitor]
  );

  const leaveVoiceChannel = useCallback(() => {
    if (!activeChannelRef.current) return;
    setActiveVoiceChannelId(null);
    activeChannelRef.current = null;
    cleanupAllMedia();
    setMicWarning(null);
    sendWsRef.current({ t: 'vc:leave' });
  }, [cleanupAllMedia]);

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    setMuted(nextMuted);
    mutedRef.current = nextMuted;
    if (localAudioStreamRef.current) {
      for (const track of localAudioStreamRef.current.getAudioTracks()) {
        track.enabled = !nextMuted && !deafenedRef.current;
      }
    }
    if (activeChannelRef.current) {
      sendWsRef.current({
        t: 'vc:state',
        muted: nextMuted || deafenedRef.current,
        speaking: false,
      });
    }
  }, []);

  const toggleDeafen = useCallback(() => {
    const nextDeafened = !deafenedRef.current;
    setDeafened(nextDeafened);
    deafenedRef.current = nextDeafened;
    syncRemoteAudioMuteState(nextDeafened);
    if (localAudioStreamRef.current) {
      for (const track of localAudioStreamRef.current.getAudioTracks()) {
        track.enabled = !mutedRef.current && !nextDeafened;
      }
    }
    if (activeChannelRef.current) {
      sendWsRef.current({
        t: 'vc:state',
        deafened: nextDeafened,
        muted: mutedRef.current || nextDeafened,
        speaking: false,
      });
    }
  }, [syncRemoteAudioMuteState]);

  const stopLocalVideo = useCallback(async () => {
    if (localVideoStreamRef.current) {
      for (const track of localVideoStreamRef.current.getTracks()) {
        track.stop();
        for (const entry of peersRef.current.values()) {
          const sender = entry.pc.getSenders().find((s) => s.track === track);
          if (sender) entry.pc.removeTrack(sender);
        }
      }
      localVideoStreamRef.current = null;
    }
    setLocalVideoStream(null);
    setVideoOn(false);
    setScreenSharing(false);
    if (activeChannelRef.current) {
      sendWsRef.current({ t: 'vc:state', videoOn: false, screenSharing: false });
      await renegotiateWithAllPeers();
    }
  }, [renegotiateWithAllPeers]);

  const toggleCamera = useCallback(async () => {
    if (!activeChannelRef.current) return;
    if (videoOn) {
      await stopLocalVideo();
      return;
    }
    try {
      await stopLocalVideo();
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setVideoOn(true);
      setScreenSharing(false);
      sendWsRef.current({ t: 'vc:state', videoOn: true, screenSharing: false });
      await renegotiateWithAllPeers();
    } catch {
      setMicWarning('Could not start camera (device missing or denied).');
    }
  }, [renegotiateWithAllPeers, stopLocalVideo, videoOn]);

  const toggleScreenShare = useCallback(async () => {
    if (!activeChannelRef.current) return;
    if (screenSharing) {
      await stopLocalVideo();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setMicWarning('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      await stopLocalVideo();
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setScreenSharing(true);
      setVideoOn(false);
      const track = stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopLocalVideo().catch(() => {});
        };
      }
      sendWsRef.current({ t: 'vc:state', videoOn: false, screenSharing: true });
      await renegotiateWithAllPeers();
    } catch {
      // User cancelled screen picker
    }
  }, [renegotiateWithAllPeers, screenSharing, stopLocalVideo]);

  // Sync peer WebRTC mesh with active voice participants in the same VC channel
  useEffect(() => {
    if (!activeVoiceChannelId || !selfSessionId) return;

    const channelPeers = voiceParticipants.filter(
      (vp) => vp.channelId === activeVoiceChannelId && vp.sessionId !== selfSessionId
    );
    const activeIds = new Set(channelPeers.map((p) => p.sessionId));

    for (const existingSid of [...peersRef.current.keys()]) {
      if (!activeIds.has(existingSid)) {
        closePeer(existingSid);
      }
    }

    for (const peer of channelPeers) {
      if (!peersRef.current.has(peer.sessionId)) {
        const entry = createOrGetPeer(peer.sessionId);
        // Deterministic offer initiator: lexicographically smaller sessionId sends initial offer
        if (entry && selfSessionId < peer.sessionId) {
          entry.pc
            .createOffer()
            .then((offer) => entry.pc.setLocalDescription(offer))
            .then(() => {
              sendWsRef.current({
                t: 'vc:rtc',
                toSessionId: peer.sessionId,
                data: { kind: 'offer', sdp: entry.pc.localDescription },
              });
            })
            .catch(() => {});
        }
      }
    }
  }, [activeVoiceChannelId, selfSessionId, voiceParticipants, closePeer, createOrGetPeer]);

  // If server removes self from VC (e.g. channel/server deleted), reset local media cleanly
  useEffect(() => {
    if (!activeVoiceChannelId || !selfSessionId) return;
    const stillInList = voiceParticipants.some((vp) => vp.sessionId === selfSessionId);
    if (!stillInList && peersRef.current.size > 0) {
      // Wait briefly before clearing in case vc:join ack is still arriving
    }
  }, [activeVoiceChannelId, selfSessionId, voiceParticipants]);

  const handleRtcSignal = useCallback(
    async (fromSessionId: string, data: Record<string, unknown>) => {
      if (!activeChannelRef.current) return;
      const entry = createOrGetPeer(fromSessionId);
      if (!entry) return;
      const pc = entry.pc;

      try {
        if (data.kind === 'offer' && data.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
          for (const cand of entry.pendingIce) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          entry.pendingIce = [];
          attachLocalTracksToPeer(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWsRef.current({
            t: 'vc:rtc',
            toSessionId: fromSessionId,
            data: { kind: 'answer', sdp: pc.localDescription },
          });
        } else if (data.kind === 'answer' && data.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
          for (const cand of entry.pendingIce) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
          entry.pendingIce = [];
        } else if (data.kind === 'ice' && data.candidate) {
          const cand = data.candidate as RTCIceCandidateInit;
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            entry.pendingIce.push(cand);
          }
        }
      } catch {
        // ignore transient WebRTC negotiation error
      }
    },
    [attachLocalTracksToPeer, createOrGetPeer]
  );

  useEffect(() => {
    return () => {
      cleanupAllMedia();
    };
  }, [cleanupAllMedia]);

  return {
    activeVoiceChannelId,
    muted,
    deafened,
    speaking,
    videoOn,
    screenSharing,
    micWarning,
    localVideoStream,
    remoteVideoStreams,
    joinVoiceChannel,
    leaveVoiceChannel,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    toggleScreenShare,
    handleRtcSignal,
    setMicWarning,
  };
}
