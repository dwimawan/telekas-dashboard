"use client";

import { useEffect, useRef, useState } from "react";

const MAX_SECONDS = 60;
const RATE = 16000;

// DeepSeek accepts PCM WAV or Ogg Opus only, and browsers record WebM or MP4,
// so the recording is re-encoded as 16 kHz mono WAV.
async function toWav(blob) {
  const context = new AudioContext();
  const audio = await context.decodeAudioData(await blob.arrayBuffer()).finally(() => context.close());
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * RATE)), RATE);
  const source = offline.createBufferSource();
  source.buffer = audio;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample frame
  view.setUint16(34, 16, true); // bits per sample
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view], { type: "audio/wav" });
}

const release = (media) => media.stream.getTracks().forEach((track) => track.stop());

// Microphone recording; `onAudio` receives a WAV blob after stop().
export function useRecorder({ onAudio, onError }) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef(null);
  const starting = useRef(false);
  const mounted = useRef(true);
  const supported =
    typeof window !== "undefined" && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;

  // Closing the sheet releases the microphone and drops the recording.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const media = recorder.current;
      if (media?.state === "recording") {
        media.onstop = () => release(media);
        media.stop();
      }
    };
  }, []);

  async function start() {
    if (starting.current || recorder.current?.state === "recording") return;
    starting.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The permission prompt can outlive the sheet.
      if (!mounted.current) return stream.getTracks().forEach((track) => track.stop());
      const media = new MediaRecorder(stream);
      const chunks = [];
      const timer = setTimeout(() => media.state === "recording" && media.stop(), MAX_SECONDS * 1000);
      media.ondataavailable = (e) => chunks.push(e.data);
      media.onstop = async () => {
        clearTimeout(timer);
        release(media);
        setRecording(false);
        try {
          onAudio(await toWav(new Blob(chunks, { type: media.mimeType })));
        } catch {
          onError("Rekaman suara gagal diproses. Coba lagi.");
        }
      };
      media.start();
      recorder.current = media;
      setRecording(true);
    } catch (err) {
      onError(err.name === "NotAllowedError" ? "Izin mikrofon ditolak. Aktifkan di pengaturan browser." : "Mikrofon tidak bisa dipakai.");
    } finally {
      starting.current = false;
    }
  }

  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();

  return { supported, recording, maxSeconds: MAX_SECONDS, start, stop };
}
