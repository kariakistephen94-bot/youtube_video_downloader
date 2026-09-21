"use client";

import { useRef, useState } from "react";

const TARGETS = [
  { id: "audio-mp3", label: "Audio only · MP3" },
  { id: "video-1080", label: "1080p · MP4" },
  { id: "video-720", label: "720p · MP4" },
  { id: "video-480", label: "480p · MP4" },
  { id: "video-360", label: "360p · MP4" },
];

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; pct: number }
  | { kind: "converting" }
  | { kind: "done"; filename: string };

export default function ConvertCard() {
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState(TARGETS[0].id);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const busy = phase.kind === "uploading" || phase.kind === "converting";

  function convert() {
    if (!file || busy) return;
    setError("");
    setPhase({ kind: "uploading", pct: 0 });

    const params = new URLSearchParams({ target, name: file.name });
    // XHR (not fetch) so we can show upload progress for big files.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/convert?${params.toString()}`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        setPhase({ kind: "uploading", pct: Math.round((e.loaded / e.total) * 100) });
      }
    };
    xhr.upload.onload = () => setPhase({ kind: "converting" });
    xhr.onerror = () => {
      setPhase({ kind: "idle" });
      setError("Upload failed. Is the server still running?");
    };
    xhr.onload = () => {
      const data = xhr.response as { id?: string; filename?: string; error?: string } | null;
      if (xhr.status !== 200 || !data?.id || !data.filename) {
        setPhase({ kind: "idle" });
        setError(data?.error || `Conversion failed (HTTP ${xhr.status}).`);
        return;
      }
      setPhase({ kind: "done", filename: data.filename });
      // The file is ready on the server, so the download starts right away.
      const a = document.createElement("a");
      a.href = `/api/convert?${new URLSearchParams({ id: data.id, name: data.filename })}`;
      a.download = data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    xhr.send(file);
  }

  let status = "";
  if (phase.kind === "uploading") status = `Uploading… ${phase.pct}%`;
  else if (phase.kind === "converting") status = "Converting… long videos can take a while.";
  else if (phase.kind === "done") status = `Done — saving “${phase.filename}”.`;

  return (
    <section className="card convert">
      <div className="convert-head">
        <h2>Convert a file</h2>
        <p>Upload a video from your computer to extract the audio or make it smaller.</p>
      </div>

      <div className="convert-body">
        <label className={`drop${file ? " has-file" : ""}`}>
          <input
            ref={inputRef}
            type="file"
            accept="video/*,audio/*,.mkv,.mov,.webm"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setPhase({ kind: "idle" });
              setError("");
            }}
          />
          <span>{file ? file.name : "Choose a video file…"}</span>
          {file && <span className="opt-size">{formatSize(file.size)}</span>}
        </label>

        <div className="field">
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            disabled={busy}
            aria-label="Output format"
          >
            {TARGETS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <button className="btn-primary" onClick={convert} disabled={!file || busy}>
            {busy ? "Working…" : "Convert"}
          </button>
        </div>

        {phase.kind === "uploading" && (
          <div className="progress">
            <div style={{ width: `${phase.pct}%` }} />
          </div>
        )}
        {status && (
          <p className="status">
            {phase.kind === "converting" && <span className="spinner" />}
            {status}
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </section>
  );
}

function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}
