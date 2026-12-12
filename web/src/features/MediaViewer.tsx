import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { previewVideo } from "../api/client";

export function Viewer({ title, children, onClose, navigate }: {
  title: string; children: ReactNode; onClose: () => void; navigate?: (step: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="media-viewer" aria-label={title} onClose={onClose}
    onKeyDown={event => {
      if (!navigate || (event.target as HTMLElement).matches("input,video,select,textarea")) return;
      if (event.key === "ArrowLeft") navigate(-1);
      if (event.key === "ArrowRight") navigate(1);
    }}>
    <header><strong>{title}</strong>{navigate && <>
      <button className="icon-button" aria-label="上一幅" onClick={() => navigate(-1)}><ChevronLeft /></button>
      <button className="icon-button" aria-label="下一幅" onClick={() => navigate(1)}><ChevronRight /></button>
    </>}<button className="icon-button" aria-label="关闭预览" onClick={() => ref.current?.close()}><X /></button></header>
    {children}
  </dialog>;
}

export function VideoPlayer({ id, scope, job = false }: { id: string; scope: string; job?: boolean }) {
  const [url, setUrl] = useState("");
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    let source = "";
    setError(""); setUrl(""); setPercent(0);
    previewVideo(id, scope, job, abort.signal, setPercent).then(blob => {
      if (abort.signal.aborted) return;
      source = URL.createObjectURL(blob);
      setUrl(source);
    }).catch(reason => { if (!abort.signal.aborted) setError(String(reason)); });
    return () => { abort.abort(); if (source) URL.revokeObjectURL(source); };
  }, [id, scope, job]);
  function seek(delta: number) {
    const node = player.current;
    if (!node) return;
    node.pause();
    node.currentTime = Math.max(0, node.currentTime + delta);
  }
  if (error) return <p role="alert">{error}</p>;
  return url ? <><video ref={player} controls playsInline src={url} onError={() => setError("浏览器无法解码，请下载原文件查看")} />
    <div className="timeline"><button onClick={() => seek(-0.1)}>−0.1 秒</button><button onClick={() => seek(0.1)}>+0.1 秒</button></div></>
    : <p role="status">读取视频 {percent}%</p>;
}

export function JobVideo({ id, scope }: { id: string; scope: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="icon-button" aria-label="预览视频" onClick={() => setOpen(true)}><Play size={16} /></button>
    {open && <Viewer title="视频预览" onClose={() => setOpen(false)}><VideoPlayer id={id} scope={scope} job /></Viewer>}</>;
}

declare const ImageDecoder: new (options: { data: Uint8Array; type: string }) => {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode(options: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
};

// Keep the browser GIF and original download as fallback. Only decode on demand.
export function GifTimeline({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [enabled, enable] = useState(false);
  const [frame, setFrame] = useState(0);
  const [total, setTotal] = useState(0);
  const [playing, play] = useState(false);
  const [error, fail] = useState(false);
  const durations = useRef<number[]>([]);
  const images = useRef<ImageBitmap[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const frames: ImageBitmap[] = [];
    async function read() {
      const data = Uint8Array.from(atob(src.split(",")[1]), s => s.charCodeAt(0));
      const decoder = new ImageDecoder({ data, type: "image/gif" });
      try {
        await decoder.tracks.ready;
        const count = decoder.tracks.selectedTrack?.frameCount || 0;
        if (count < 2 || count > 16) throw new Error();
        for (let frameIndex = 0; frameIndex < count && !stopped; frameIndex++) {
          const { image } = await decoder.decode({ frameIndex });
          try {
            if (image.displayWidth * image.displayHeight * count > 12_000_000) throw new Error();
            durations.current[frameIndex] = Math.max(20, (image.duration || 100000) / 1000);
            const bitmap = await createImageBitmap(image);
            if (stopped) bitmap.close(); else frames.push(bitmap);
          } finally { image.close(); }
        }
        if (!stopped) { images.current = frames; setTotal(count); }
      } finally { decoder.close(); }
    }
    read().catch(() => { if (!stopped) { enable(false); fail(true); } });
    return () => { stopped = true; frames.forEach(image => image.close()); };
  }, [enabled, src]);
  useEffect(() => {
    const target = canvas.current, image = images.current[frame];
    if (!target || !image || !total) return;
    target.width = image.width; target.height = image.height;
    target.getContext("2d")?.drawImage(image, 0, 0);
    if (!playing) return;
    const timer = window.setTimeout(() => setFrame((frame + 1) % total), durations.current[frame]);
    return () => window.clearTimeout(timer);
  }, [frame, total, playing]);
  function jump(index: number) { play(false); setFrame((index + total) % total); }
  if (error || typeof ImageDecoder === "undefined") return <small>当前浏览器仅支持原图播放</small>;
  return !total ? <button type="button" className="secondary-action" disabled={enabled} onClick={() => enable(true)}>{enabled ? "读取中…" : "逐帧查看"}</button> : <>
    <canvas ref={canvas} aria-label="GIF 当前帧" />
    <div className="timeline"><button aria-label="上一帧" onClick={() => jump(frame - 1)}><ChevronLeft /></button>
      <button aria-label={playing ? "暂停动画" : "播放动画"} onClick={() => play(!playing)}>{playing ? <Pause /> : <Play />}</button>
      <button aria-label="下一帧" onClick={() => jump(frame + 1)}><ChevronRight /></button>
      <input type="range" aria-label="帧位置" value={frame} min={0} max={total - 1} onChange={e => jump(+e.target.value)} />
      <span>{frame + 1}/{total} · {durations.current[frame]} ms</span>
    </div></>;
}
