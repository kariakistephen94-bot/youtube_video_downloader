"use client";

import { useState } from "react";
import ConvertCard from "./ConvertCard";

type Option = {
  id: string;
  label: string;
  height: number;
  approxSize: number | null;
  kind: "video" | "audio";
};

type Info = {
  title: string;
  uploader: string;
  duration: number | null;
  thumbnail: string | null;
  webpageUrl: string;
  options: Option[];
};

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

function formatDuration(s: number | null): string {
  if (!s) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

export default function Home() {
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  async function fetchInfo(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo(null);
    if (!url.trim()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setInfo(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch video.");
    } finally {
      setLoading(false);
    }
  }

  function download(opt: Option) {
    if (!info) return;
    setError("");
    setBusyId(opt.id);

    const token = Math.random().toString(36).slice(2);
    const cookieName = `dl_${token}`;
    const params = new URLSearchParams({
      url: info.webpageUrl,
      format: opt.id,
      token,
    });
    const href = `/api/download?${params.toString()}`;

    // Stream straight to the browser's native download manager via a hidden
    // iframe. Nothing is buffered in page memory, so videos of any size or
    // length download fine. The server first fetches + merges the file, so
    // there's a "Preparing…" pause before the browser's download begins.
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";

    const finish = (message?: string) => {
      clearInterval(poll);
      document.cookie = `${cookieName}=; Path=/; Max-Age=0`;
      setBusyId((cur) => (cur === opt.id ? null : cur));
      if (message) setError(message);
      // Removing the frame does not cancel a download that has started saving.
      setTimeout(() => iframe.remove(), 60 * 1000);
    };

    // The server sets this cookie on the file response, i.e. when the
    // browser's download actually begins.
    const poll = setInterval(() => {
      if (document.cookie.split("; ").some((c) => c.startsWith(`${cookieName}=`))) {
        finish();
      }
    }, 500);

    // Attachment responses don't render in the frame; an error response does,
    // so a load with body text means the download failed.
    iframe.onload = () => {
      let text = "";
      try {
        text = iframe.contentDocument?.body?.innerText.trim() ?? "";
      } catch {}
      if (text) finish(`Download failed: ${text}`);
    };

    iframe.src = href;
    document.body.appendChild(iframe);
  }

  return (
    <main className="wrap">
      <div className="brand">
        <span className="logo" />
        <h1>YouTube Downloader</h1>
      </div>
      <p className="sub">
        Paste a YouTube link, then pick a quality to save it to your computer.
      </p>

      <form onSubmit={fetchInfo}>
        <div className="field">
          <input
            type="text"
            placeholder="https://www.youtube.com/watch?v=..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoFocus
          />
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? "Loading…" : "Fetch"}
          </button>
        </div>
      </form>

      {error && <p className="error">{error}</p>}

      {info && (
        <section className="card">
          <div className="card-head">
            {info.thumbnail && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img className="thumb" src={info.thumbnail} alt="" />
            )}
            <div className="meta">
              <h2>{info.title}</h2>
              <p>
                {info.uploader}
                {info.uploader && info.duration ? " · " : ""}
                {formatDuration(info.duration)}
              </p>
            </div>
          </div>

          <div className="options">
            {info.options.map((opt) => {
              const busy = busyId === opt.id;
              return (
                <div className="opt" key={opt.id}>
                  <div>
                    <span className="opt-label">{opt.label}</span>
                    {opt.approxSize && (
                      <span className="opt-size">
                        ~{formatBytes(opt.approxSize)}
                      </span>
                    )}
                  </div>
                  <button
                    className="btn-dl"
                    data-busy={busy}
                    onClick={() => download(opt)}
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <span className="spinner" />
                        Preparing…
                      </>
                    ) : (
                      <>↓ Download</>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ConvertCard />

      <p className="note">
        Runs locally with yt-dlp + ffmpeg. Any length is supported — large
        videos are prepared on the server first, then saved through your
        browser&rsquo;s download manager, so give it a moment to start.
        <br />
        Download only content you own or have the right to use.
      </p>
    </main>
  );
}
