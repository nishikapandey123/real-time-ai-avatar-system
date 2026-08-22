/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, CheckCircle2, Globe, Loader2, Mic, MicOff, Play, Settings, Sparkles, Upload, User, Waves } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import './index.css';

const API_BASE_URL = 'http://localhost:8000';

type ExpressionState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'happy';

function AvatarFace({
  expression,
  speakingLevel,
  avatarImage,
  containerSize,
  config,
  showMouth = true,
}: {
  expression: ExpressionState;
  speakingLevel: number;
  avatarImage: string | null;
  containerSize: { width: number; height: number };
  config: { x: number; y: number; scale: number; width: number };
  showMouth?: boolean;
}) {
  const auraClass = expression === 'listening'
    ? 'from-cyan-400/18 via-transparent to-transparent'
    : expression === 'thinking'
      ? 'from-yellow-400/14 via-transparent to-transparent'
      : expression === 'happy'
        ? 'from-emerald-400/18 via-transparent to-transparent'
        : 'from-orange-500/12 via-transparent to-transparent';
  const headY = expression === 'listening' ? -5 : expression === 'thinking' ? -2 : expression === 'happy' ? -3 : 0;
  const headRotate = expression === 'listening' ? -1.2 : expression === 'thinking' ? 0.8 : expression === 'happy' ? -0.8 : 0;
  const energy = expression === 'speaking' || expression === 'happy' ? 1 : expression === 'listening' ? 0.7 : 0.45;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.div
        className={`absolute inset-0 bg-gradient-to-t ${auraClass}`}
        animate={{ opacity: expression === 'idle' ? 0.22 : 0.55, scale: expression === 'happy' ? 1.03 : 1 }}
        transition={{ duration: 0.5 }}
      />

      <motion.div
        className="absolute inset-0"
        animate={{
          y: [headY, headY - 3, headY],
          rotate: [headRotate, headRotate * -0.45, headRotate],
          scale: expression === 'happy' ? [1, 1.01, 1] : [1, 1.004, 1],
        }}
        transition={{
          duration: expression === 'speaking' || expression === 'happy' ? 1.8 : 2.5,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        <motion.div
          className="absolute inset-x-[18%] top-[18%] h-[22%] rounded-full bg-white/6 blur-3xl"
          animate={{ opacity: expression === 'thinking' ? [0.05, 0.12, 0.05] : [0.03, 0.08, 0.03] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute inset-x-[24%] bottom-[24%] h-[12%] rounded-full bg-black/10 blur-2xl"
          animate={{ opacity: showMouth && speakingLevel > 0.08 ? [0.06, 0.16, 0.06] : 0 }}
          transition={{ duration: 0.45, repeat: Infinity, ease: 'easeInOut' }}
        />
      </motion.div>

      <motion.div
        className="absolute inset-0 rounded-[inherit]"
        animate={{ boxShadow: [
          `inset 0 0 0 1px rgba(255,255,255,0.04), 0 0 0 rgba(249,115,22,0)`,
          `inset 0 0 0 1px rgba(255,255,255,0.06), 0 0 30px rgba(249,115,22,${0.08 * energy})`,
          `inset 0 0 0 1px rgba(255,255,255,0.04), 0 0 0 rgba(249,115,22,0)`,
        ] }}
        transition={{ duration: expression === 'speaking' ? 0.9 : 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState<'preview' | 'production' | 'liveportrait'>('preview');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('Offline');
  const [avatarImage, setAvatarImage] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [drivingFile, setDrivingFile] = useState<File | null>(null);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [generatedAudioUrl, setGeneratedAudioUrl] = useState<string | null>(null);
  const [speakingLevel, setSpeakingLevel] = useState(0);
  const [expression, setExpression] = useState<ExpressionState>('idle');
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'bot'; text: string }>>([]);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [mouthConfig, setMouthConfig] = useState({ x: 0, y: 38, scale: 1, width: 1 });
  const [stageText, setStageText] = useState('Waiting for input');
  const [currentTranscript, setCurrentTranscript] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (!containerRef.current) return;
      setContainerSize({ width: containerRef.current.clientWidth, height: containerRef.current.clientHeight });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [avatarImage, generatedVideoUrl]);

  useEffect(() => {
    let cancelled = false;
    const loadHistory = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/open-source/history`);
        if (!response.ok) return;
        const data = await response.json() as {
          jobs?: Array<{ job_id: string; user_text: string; reply: string }>;
        };
        if (cancelled) return;
        setMessages((data.jobs || []).flatMap((job) => [
          { role: 'user' as const, text: job.user_text },
          { role: 'bot' as const, text: job.reply },
        ]));
      } catch {
        return;
      }
    };
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => () => {
    if (recordingTimeoutRef.current) {
      window.clearTimeout(recordingTimeoutRef.current);
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (expression === 'idle') {
      setSpeakingLevel(0);
      return;
    }

    if (isRecording && expression === 'listening') {
      const pulse = window.setInterval(() => {
        setSpeakingLevel((current) => current > 0.16 ? 0.06 : 0.18);
      }, 260);
      return () => window.clearInterval(pulse);
    }

    if (expression === 'thinking') {
      const pulse = window.setInterval(() => {
        setSpeakingLevel((current) => current > 0.1 ? 0.03 : 0.12);
      }, 420);
      return () => window.clearInterval(pulse);
    }

    if (expression === 'speaking' || expression === 'happy') {
      const pulse = window.setInterval(() => {
        setSpeakingLevel((current) => current > 0.72 ? 0.26 : expression === 'happy' ? 0.92 : 0.82);
      }, 220);
      return () => window.clearInterval(pulse);
    }
  }, [expression, isRecording]);

  const ensurePipelineReady = async () => {
    setIsConnecting(true);
    setError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/api/open-source/health`);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.detail?.message || 'Failed to reach backend.');
      if (!data.ollama?.ready) throw new Error('Ollama model is not ready. Start Ollama and pull the configured model.');
      if (!data.stt_ready) throw new Error((data.stt_issues || []).join(' | ') || 'Local STT is not configured.');
      if (!data.tts_ready) throw new Error((data.tts_issues || []).join(' | ') || 'Local TTS is not configured.');
      if (!data.wav2lip_ready) throw new Error((data.wav2lip_issues || []).join(' | ') || 'Wav2Lip is not configured.');
      setIsConnected(true);
      setStatusText(`Avatar pipeline ready: ${data.ollama.selected_model}`);
      setExpression('idle');
      setStageText('Tap the mic and start speaking');
      return true;
    } catch (err) {
      setIsConnected(false);
      setStatusText('Offline');
      setError(err instanceof Error ? err.message : 'Failed to connect to local avatar pipeline.');
      return false;
    } finally {
      setIsConnecting(false);
    }
  };

  const applyAvatarResponse = (payload: { reply: string; model: string; audio_url: string; video_url: string; expression?: string; transcript?: string }) => {
    setMessages((current) => {
      const updated = [...current];
      if (payload.transcript) {
        updated.push({ role: 'user', text: payload.transcript });
      }
      updated.push({ role: 'bot', text: payload.reply });
      return updated;
    });
    setGeneratedAudioUrl(`${API_BASE_URL}${payload.audio_url}`);
    setGeneratedVideoUrl(`${API_BASE_URL}${payload.video_url}`);
    const nextExpression = (payload.expression || 'speaking') as ExpressionState;
    setExpression(nextExpression);
    setStatusText(`Avatar video ready: ${payload.model}`);
    setStageText('Reply video ready');
    setIsConnected(true);
    setSpeakingLevel(nextExpression === 'happy' ? 0.95 : 0.82);
  };

  const stopActiveRecording = () => {
    if (recordingTimeoutRef.current) {
      window.clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    setExpression('thinking');
    setStageText('Transcribing and generating response...');
  };

  const toggleVoiceRecording = async () => {
    if (!avatarImage) {
      setError('Upload an avatar image first.');
      return;
    }

    if (isRecording) {
      stopActiveRecording();
      return;
    }

    if (!isConnected) {
      const ready = await ensurePipelineReady();
      if (!ready) return;
    }

    try {
      setError(null);
      setCurrentTranscript('');
      setGeneratedVideoUrl(null);
      setGeneratedAudioUrl(null);
      setExpression('listening');
      setStageText('Listening... speak now');

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        const protocol = typeof window !== 'undefined' ? window.location.protocol : '';
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        const isLocalhost = host === 'localhost' || host === '127.0.0.1';
        const hint = protocol !== 'https:' && !isLocalhost
          ? 'Open the app on http://localhost:3000 or over HTTPS to allow microphone access.'
          : 'Your browser does not expose microphone capture on this page.';
        throw new Error(`Microphone API is unavailable. ${hint}`);
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        if (recordingTimeoutRef.current) {
          window.clearTimeout(recordingTimeoutRef.current);
          recordingTimeoutRef.current = null;
        }
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setIsSending(true);
        try {
          const avatarBlob = await fetch(avatarImage).then((res) => res.blob());
          const formData = new FormData();
          formData.append('avatar', avatarBlob, 'avatar.png');
          formData.append('audio', blob, mimeType === 'audio/webm' ? 'prompt.webm' : 'prompt.mp4');
          const response = await fetch(`${API_BASE_URL}/api/open-source/avatar-voice-response`, { method: 'POST', body: formData });
          const data = await response.json();
          if (!response.ok) throw new Error(data?.detail?.message || data?.detail || 'Avatar voice response generation failed.');
          setCurrentTranscript(data.transcript || '');
          applyAvatarResponse(data);
        } catch (err) {
          setSpeakingLevel(0);
          setExpression('idle');
          setError(err instanceof Error ? err.message : 'Failed to generate avatar voice response.');
          setStageText('Voice request failed');
        } finally {
          setIsSending(false);
        }
      };

      recorder.start();
      setIsRecording(true);
      setStatusText('Recording voice prompt...');
      setStageText('Recording now. Click stop when done, or wait 6 seconds for auto-submit.');
      recordingTimeoutRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          stopActiveRecording();
        }
      }, 6000);
    } catch (err) {
      setExpression('idle');
      setError(err instanceof Error ? err.message : 'Microphone access failed.');
      setStageText('Mic unavailable');
    }
  };

  const generateLivePortrait = async () => {
    if (!drivingFile || !avatarImage) {
      setError('Upload both an avatar image and a driving video first.');
      return;
    }

    try {
      setIsSending(true);
      setError(null);
      setGeneratedVideoUrl(null);
      setExpression('thinking');
      setStageText('Generating LivePortrait video...');
      const formData = new FormData();
      const avatarBlob = await fetch(avatarImage).then((res) => res.blob());
      formData.append('source', avatarBlob, 'avatar.png');
      formData.append('driving', drivingFile);
      const response = await fetch(`${API_BASE_URL}/api/liveportrait/generate`, { method: 'POST', body: formData });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.detail?.message || 'LivePortrait generation failed.');
      }
      const blob = await response.blob();
      if (generatedVideoUrl?.startsWith('blob:')) URL.revokeObjectURL(generatedVideoUrl);
      setGeneratedVideoUrl(URL.createObjectURL(blob));
      setExpression('happy');
      setSpeakingLevel(0.7);
      setStatusText('LivePortrait video ready');
      setStageText('LivePortrait result ready');
    } catch (err) {
      setExpression('idle');
      setError(err instanceof Error ? err.message : 'Failed to generate LivePortrait video.');
      setStageText('Generation failed');
    } finally {
      setIsSending(false);
    }
  };

  const generateVideo = async () => {
    if (!audioFile || !avatarImage) {
      setError('Upload both an avatar image and an audio file first.');
      return;
    }

    try {
      setIsSending(true);
      setError(null);
      setGeneratedVideoUrl(null);
      setExpression('thinking');
      setStageText('Generating Wav2Lip video...');
      const formData = new FormData();
      const avatarBlob = await fetch(avatarImage).then((res) => res.blob());
      formData.append('avatar', avatarBlob, 'avatar.png');
      formData.append('audio', audioFile);
      const response = await fetch(`${API_BASE_URL}/api/lipsync/generate`, { method: 'POST', body: formData });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.detail?.message || 'Wav2Lip generation failed.');
      }
      const blob = await response.blob();
      if (generatedVideoUrl?.startsWith('blob:')) URL.revokeObjectURL(generatedVideoUrl);
      setGeneratedVideoUrl(URL.createObjectURL(blob));
      setExpression('speaking');
      setSpeakingLevel(0.8);
      setStatusText('Wav2Lip video ready');
      setStageText('Manual video ready');
    } catch (err) {
      setExpression('idle');
      setError(err instanceof Error ? err.message : 'Failed to generate video.');
      setStageText('Generation failed');
    } finally {
      setIsSending(false);
    }
  };

  const handleImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (loadEvent) => setAvatarImage(loadEvent.target?.result as string);
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen overflow-hidden bg-[#050505] px-6 pb-16 pt-28 text-white selection:bg-orange-500/30">
      <header className="fixed left-0 right-0 top-0 z-50 flex items-center justify-between bg-gradient-to-b from-black/90 to-transparent p-6 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 rotate-3 items-center justify-center rounded-xl bg-orange-500 shadow-lg shadow-orange-500/20">
            <Bot className="h-6 w-6 text-black" />
          </div>
          <div>
            <h1 className="text-xl font-black italic tracking-tighter">AVATAR <span className="text-orange-500">MOTION</span></h1>
            <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-white/30">Avatar Chatbot, Voice Replies, Real Face Sync</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <button onClick={() => setIsCalibrating((current) => !current)} className={`rounded-xl border p-2 transition-all ${isCalibrating ? 'border-orange-500 bg-orange-500 text-white shadow-lg shadow-orange-500/20' : 'border-white/10 bg-white/5 text-white/40 hover:text-white'}`}>
            <Settings className="h-5 w-5" />
          </button>
          <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
            <button onClick={() => setMode('preview')} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-[10px] font-bold transition-all ${mode === 'preview' ? 'bg-orange-500 text-white' : 'text-white/40 hover:text-white'}`}>
              <Play className="h-3 w-3" /> VOICE AVATAR
            </button>
            <button onClick={() => setMode('production')} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-[10px] font-bold transition-all ${mode === 'production' ? 'bg-blue-500 text-white' : 'text-white/40 hover:text-white'}`}>
              <Globe className="h-3 w-3" /> WAV2LIP ONLY
            </button>
            <button onClick={() => setMode('liveportrait')} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-[10px] font-bold transition-all ${mode === 'liveportrait' ? 'bg-emerald-500 text-white' : 'text-white/40 hover:text-white'}`}>
              <Sparkles className="h-3 w-3" /> LIVEPORTRAIT
            </button>
          </div>
          <div className={`flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 font-mono text-[10px] uppercase tracking-wider ${isConnected ? 'text-green-400' : 'text-white/40'}`}>
            <div className={`h-1.5 w-1.5 rounded-full ${isConnected ? 'animate-pulse bg-green-400' : 'bg-white/20'}`} />
            {statusText}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-8 lg:grid-cols-12">
        <div ref={containerRef} className="relative overflow-hidden rounded-[3rem] border border-white/10 bg-gradient-to-br from-white/10 to-transparent shadow-2xl lg:col-span-7">
          <AnimatePresence mode="wait">
            {!avatarImage ? (
              <motion.div key="upload" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex min-h-[620px] flex-col items-center justify-center gap-6 p-12 text-center">
                <div className="mb-4 flex h-32 w-32 items-center justify-center rounded-[2rem] border-2 border-dashed border-white/20 bg-white/5">
                  <Upload className="h-10 w-10 text-white/20" />
                </div>
                <h2 className="text-3xl font-bold tracking-tight">Set your Avatar</h2>
                <p className="max-w-xs text-sm leading-relaxed text-white/40">Upload a front-facing portrait. Voice mode will transcribe your speech, generate a response, and lip-sync this exact face.</p>
                <label className="cursor-pointer rounded-2xl bg-white px-10 py-4 font-bold text-black shadow-xl transition-all duration-300 hover:bg-orange-500 hover:text-white">
                  Upload Image
                  <input type="file" className="hidden" accept="image/*" onChange={handleImageUpload} />
                </label>
              </motion.div>
            ) : (
              <motion.div key="avatar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="relative min-h-[620px] bg-black/20">
                {generatedVideoUrl ? (
                  <video
                    ref={previewVideoRef}
                    src={generatedVideoUrl}
                    controls
                    autoPlay
                    className="h-full w-full object-cover"
                    onPlay={() => setExpression((current) => current === 'happy' ? 'happy' : 'speaking')}
                    onPause={() => setSpeakingLevel(0)}
                    onEnded={() => { setSpeakingLevel(0); setExpression('idle'); }}
                  />
                ) : (
                  <>
                    <img src={avatarImage} alt="Avatar" className="h-full w-full object-cover" />
                    <motion.div
                      className="absolute inset-0 will-change-transform overflow-hidden"
                      animate={{
                        y: expression === 'listening'
                          ? [0, -8, 0]
                          : expression === 'thinking'
                            ? [0, -3, 0]
                            : expression === 'speaking' || expression === 'happy'
                              ? [0, -5, 0]
                              : 0,
                        rotate: expression === 'listening'
                          ? [0, -1.3, 0.6, 0]
                          : expression === 'thinking'
                            ? [0, 0.8, 0]
                            : expression === 'speaking' || expression === 'happy'
                              ? [0, -0.5, 0.5, 0]
                              : 0,
                        scale: expression === 'speaking'
                          ? [1, 1.012 + speakingLevel * 0.016, 1]
                          : expression === 'happy'
                            ? [1, 1.016, 1]
                            : expression === 'listening'
                              ? [1, 1.006, 1]
                              : [1, 1.002, 1],
                      }}
                      transition={{
                        duration: expression === 'speaking' || expression === 'happy' ? 1.2 : 1.9,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                      style={{
                        clipPath: 'ellipse(21% 31% at 50% 37%)',
                        transformOrigin: '50% 38%',
                      }}
                    >
                      <img src={avatarImage} alt="Animated face region" className="h-full w-full object-cover" />
                    </motion.div>
                  </>
                )}
                <AvatarFace expression={expression} speakingLevel={speakingLevel} avatarImage={avatarImage} containerSize={containerSize} config={mouthConfig} showMouth={!generatedVideoUrl} />
                <div className="absolute bottom-6 left-6 flex items-center gap-2 rounded-lg border border-white/5 bg-black/40 px-3 py-1.5 backdrop-blur-md">
                  <div className={`h-1.5 w-1.5 rounded-full ${expression !== 'idle' ? 'animate-pulse bg-orange-500' : 'bg-white/20'}`} />
                  <span className="text-[8px] font-bold uppercase tracking-widest text-white/40">{stageText}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex flex-col gap-6 lg:col-span-5">
          {isCalibrating ? (
            <div className="flex-1 rounded-[3rem] border border-orange-500/30 bg-white/5 p-8 shadow-xl">
              <div className="mb-8 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Settings className="h-5 w-5 text-orange-500" />
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-white/40">Calibration</h3>
                </div>
                <button onClick={() => setIsCalibrating(false)} className="text-[10px] font-bold text-orange-500 hover:underline">Done</button>
              </div>
              <div className="space-y-8">
                <label className="block space-y-3 text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <span className="flex justify-between"><span>Vertical Position</span><span className="text-orange-500">{mouthConfig.y}%</span></span>
                  <input type="range" min="0" max="100" step="1" value={mouthConfig.y} onChange={(e) => setMouthConfig((current) => ({ ...current, y: Number.parseInt(e.target.value, 10) }))} className="w-full accent-orange-500" />
                </label>
                <label className="block space-y-3 text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <span className="flex justify-between"><span>Horizontal Offset</span><span className="text-orange-500">{mouthConfig.x}px</span></span>
                  <input type="range" min="-200" max="200" step="1" value={mouthConfig.x} onChange={(e) => setMouthConfig((current) => ({ ...current, x: Number.parseInt(e.target.value, 10) }))} className="w-full accent-orange-500" />
                </label>
                <label className="block space-y-3 text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <span className="flex justify-between"><span>Mouth Scale</span><span className="text-orange-500">{mouthConfig.scale.toFixed(2)}x</span></span>
                  <input type="range" min="0.5" max="3" step="0.05" value={mouthConfig.scale} onChange={(e) => setMouthConfig((current) => ({ ...current, scale: Number.parseFloat(e.target.value) }))} className="w-full accent-orange-500" />
                </label>
                <label className="block space-y-3 text-[10px] font-mono uppercase tracking-widest text-white/40">
                  <span className="flex justify-between"><span>Mouth Width</span><span className="text-orange-500">{mouthConfig.width.toFixed(2)}x</span></span>
                  <input type="range" min="0.5" max="2" step="0.05" value={mouthConfig.width} onChange={(e) => setMouthConfig((current) => ({ ...current, width: Number.parseFloat(e.target.value) }))} className="w-full accent-orange-500" />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex-1 rounded-[3rem] border border-white/10 bg-white/5 p-8 shadow-xl">
              <div className="mb-8 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Bot className="h-5 w-5 text-orange-500" />
                  <h3 className="text-xs font-black uppercase tracking-[0.2em] text-white/40">{mode === 'preview' ? 'Voice Avatar Chat' : mode === 'production' ? 'Wav2Lip Generation' : 'LivePortrait Animation'}</h3>
                </div>
                {mode === 'preview' ? <Sparkles className="h-5 w-5 text-white/20" /> : mode === 'production' ? <Globe className="h-5 w-5 text-white/20" /> : <Sparkles className="h-5 w-5 text-white/20" />}
              </div>

              {mode === 'preview' ? (
                <>
                  <div className="mb-4 rounded-[2rem] border border-white/10 bg-black/30 p-5">
                    <div className="mb-3 flex items-start justify-between gap-4">
                      <div>
                        <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-orange-400"><Sparkles className="h-3.5 w-3.5" /> Live Avatar Assistant</div>
                        <p className="text-sm leading-relaxed text-white/55">Speak naturally and the avatar will listen, think, and answer back with expressions using your uploaded face.</p>
                      </div>
                      <div className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em] ${isRecording ? 'border-red-500/30 bg-red-500/15 text-red-300' : isSending ? 'border-orange-500/30 bg-orange-500/15 text-orange-300' : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'}`}>
                        {isRecording ? 'Listening' : isSending ? 'Responding' : 'Ready'}
                      </div>
                    </div>
                    {currentTranscript && (
                      <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 p-4 text-sm text-cyan-100">
                        <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300"><Waves className="h-3 w-3" /> You said</div>
                        {currentTranscript}
                      </div>
                    )}
                  </div>
                  <div className="mb-4 flex h-[320px] flex-col rounded-[2rem] border border-white/10 bg-black/30 p-4">
                    <div className="mb-3 flex items-center justify-between px-2">
                      <div className="text-[10px] font-black uppercase tracking-[0.2em] text-white/35">Conversation</div>
                      <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-white/25">{messages.length} messages</div>
                    </div>
                    <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-2">
                      {messages.length === 0 ? (
                        <div className="flex h-full items-center justify-center text-center text-white/15">
                          <div className="max-w-xs">
                            <div className="mb-3 text-sm font-semibold text-white/40">Start a voice conversation</div>
                            <p className="text-sm italic text-white/20">Tap the mic once, speak your question, and the avatar will answer here like a chatbot while also generating the talking video reply.</p>
                          </div>
                        </div>
                      ) : (
                        messages.map((message, index) => (
                          <div key={`${message.role}-${index}`} className={`flex items-end gap-3 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                            {message.role === 'bot' && (
                              <div className="flex h-9 w-9 items-center justify-center rounded-2xl border border-orange-500/20 bg-orange-500/15 text-orange-400">
                                <Bot className="h-4 w-4" />
                              </div>
                            )}
                            <div className={`max-w-[82%] rounded-[1.75rem] px-4 py-3 text-sm leading-relaxed shadow-lg ${message.role === 'user' ? 'rounded-br-md bg-cyan-500 text-black' : 'rounded-bl-md border border-white/10 bg-white/6 text-white/85'}`}>
                              {message.text}
                            </div>
                            {message.role === 'user' && (
                              <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-white/10 text-white/70">
                                <User className="h-4 w-4" />
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="rounded-[2rem] border border-cyan-500/20 bg-gradient-to-r from-cyan-500/10 to-orange-500/10 p-4">
                    <button onClick={toggleVoiceRecording} disabled={isSending || isConnecting} className={`flex w-full items-center justify-center gap-3 rounded-[1.5rem] border px-4 py-5 font-bold transition-all ${isRecording ? 'border-red-500/30 bg-red-500 text-white' : 'border-cyan-500/20 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500 hover:text-white'} disabled:opacity-50`}>
                      {isSending || isConnecting ? <Loader2 className="h-5 w-5 animate-spin" /> : isRecording ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                      {isConnecting ? 'Checking Pipeline...' : isSending ? 'Generating Avatar Reply...' : isRecording ? 'Stop Recording' : 'Tap to Talk'}
                    </button>
                    <p className="mt-3 text-center text-xs text-white/35">One tap to speak. The avatar listens and answers with expressions automatically.</p>
                  </div>
                  {generatedAudioUrl && (
                    <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-4">
                      <audio controls src={generatedAudioUrl} className="w-full" />
                    </div>
                  )}
                </>
              ) : mode === 'production' ? (
                <>
                  <div className="mb-4 rounded-2xl border border-white/10 bg-black/20 p-4 text-xs leading-relaxed text-white/50">
                    This mode is manual Wav2Lip generation. Upload any audio file and the backend will lip-sync your uploaded avatar to it.
                  </div>
                  <label className="mb-4 flex cursor-pointer items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/5 px-4 py-5 text-sm text-white/60 transition-colors hover:border-orange-500/50 hover:text-white">
                    <Upload className="h-5 w-5" />
                    {audioFile ? audioFile.name : 'Upload audio file (.wav, .mp3, .m4a, .webm)'}
                    <input type="file" className="hidden" accept="audio/*" onChange={(e) => setAudioFile(e.target.files?.[0] || null)} />
                  </label>
                  <button onClick={generateVideo} disabled={isSending} className="mb-6 flex w-full items-center justify-center gap-3 rounded-2xl border border-blue-500/20 bg-blue-500/10 px-4 py-4 font-bold text-blue-400 transition-all hover:bg-blue-500 hover:text-white disabled:opacity-50">
                    {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Globe className="h-5 w-5" />}
                    {isSending ? 'Generating Video...' : 'Generate Wav2Lip Video'}
                  </button>
                </>
              ) : (
                <>
                  <div className="mb-4 rounded-2xl border border-white/10 bg-black/20 p-4 text-xs leading-relaxed text-white/50">
                    This mode is manual LivePortrait animation. Upload a driving video and the backend will animate your uploaded avatar using the LivePortrait repo.
                  </div>
                  <label className="mb-4 flex cursor-pointer items-center justify-center gap-3 rounded-2xl border border-dashed border-white/15 bg-white/5 px-4 py-5 text-sm text-white/60 transition-colors hover:border-emerald-500/50 hover:text-white">
                    <Upload className="h-5 w-5" />
                    {drivingFile ? drivingFile.name : 'Upload driving video (.mp4, .mov, .webm)'}
                    <input type="file" className="hidden" accept="video/*" onChange={(e) => setDrivingFile(e.target.files?.[0] || null)} />
                  </label>
                  <button onClick={generateLivePortrait} disabled={isSending} className="mb-6 flex w-full items-center justify-center gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-4 font-bold text-emerald-400 transition-all hover:bg-emerald-500 hover:text-white disabled:opacity-50">
                    {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                    {isSending ? 'Generating Animation...' : 'Generate LivePortrait Video'}
                  </button>
                </>
              )}
            </div>
          )}

          {error && <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-center font-mono text-[10px] uppercase tracking-widest text-red-400">{error}</motion.div>}
        </div>
      </main>
    </div>
  );
}
