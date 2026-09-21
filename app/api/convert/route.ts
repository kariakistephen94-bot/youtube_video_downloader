import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 3600;

// Converted files wait here until the browser fetches them (GET below).
const ROOT = path.join(tmpdir(), "ytconv");
// Remove results that are never picked up.
const EXPIRE_MS = 60 * 60 * 1000;
const ID_RE = /^[0-9a-f-]{36}$/;

const FFMPEG_CANDIDATES = ["ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg"];

function runFfmpeg(args: string[]): Promise<void> {
  const tryBin = (i: number): Promise<void> =>
    new Promise((resolve, reject) => {
      const proc = spawn(FFMPEG_CANDIDATES[i], args, { windowsHide: true });
      let stderr = "";
      proc.stderr.on("data", (d) => {
        // Keep only the tail; ffmpeg is chatty on long files.
        stderr = (stderr + d.toString()).slice(-4000);
      });
      proc.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT" && i + 1 < FFMPEG_CANDIDATES.length) {
          tryBin(i + 1).then(resolve, reject);
        } else if (err.code === "ENOENT") {
          reject(new Error("ffmpeg was not found. Install it with `brew install ffmpeg`."));
        } else {
          reject(err);
        }
      });
      proc.on("close", (code) => {
        if (code === 0) resolve();
        else if (code !== null) reject(new Error(stderr || `ffmpeg exited with code ${code}`));
      });
    });
  return tryBin(0);
}

// Build ffmpeg output args for a target like "audio-mp3" or "video-720".
function targetArgs(target: string): { args: string[]; ext: string } | null {
  if (target === "audio-mp3") {
    return { args: ["-vn", "-c:a", "libmp3lame", "-q:a", "0"], ext: "mp3" };
  }
  const m = /^video-(\d{3,4})$/.exec(target);
  if (m) {
    const height = parseInt(m[1], 10);
    return {
      args: [
        // Never upscale; keep width even for H.264.
        "-vf",
        `scale=-2:'min(${height},ih)'`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
      ],
      ext: "mp4",
    };
  }
  return null;
}

function safeBaseName(name: string): string {
  const base = path.basename(name).replace(/\.[^.]*$/, "");
  const clean = base.replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_").trim().slice(0, 150);
  return clean || "converted";
}

// Upload a file (raw request body) and convert it. Returns an id to fetch the
// result with GET. Streaming the body to disk keeps large videos out of memory.
export async function POST(req: NextRequest) {
  const target = req.nextUrl.searchParams.get("target") ?? "";
  const name = req.nextUrl.searchParams.get("name") ?? "upload";
  const spec = targetArgs(target);
  if (!spec) {
    return NextResponse.json({ error: "Unknown conversion target." }, { status: 400 });
  }
  if (!req.body) {
    return NextResponse.json({ error: "No file was uploaded." }, { status: 400 });
  }

  const id = randomUUID();
  const dir = path.join(ROOT, id);
  try {
    await mkdir(dir, { recursive: true });
    const input = path.join(dir, "input");
    await pipeline(
      Readable.fromWeb(req.body as unknown as NodeWebReadableStream),
      createWriteStream(input),
    );
    if ((await stat(input)).size === 0) throw new Error("The uploaded file is empty.");

    const outName = `${safeBaseName(name)}.${spec.ext}`;
    await runFfmpeg([
      "-hide_banner",
      "-nostdin",
      "-y",
      "-i",
      input,
      ...spec.args,
      path.join(dir, `out.${spec.ext}`),
    ]);
    await rm(input, { force: true });

    setTimeout(() => {
      rm(dir, { recursive: true, force: true }).catch(() => {});
    }, EXPIRE_MS).unref();

    return NextResponse.json({ id, filename: outName });
  } catch (err) {
    rm(dir, { recursive: true, force: true }).catch(() => {});
    const message = err instanceof Error ? err.message : "Conversion failed.";
    const lines = message.split("\n").filter(Boolean);
    // ffmpeg's last line is usually a generic summary; the useful one is near it.
    const clean = /Invalid data found/i.test(message)
      ? "That file isn't a video or audio file ffmpeg can read."
      : (lines.pop() ?? message);
    return NextResponse.json({ error: clean }, { status: 500 });
  }
}

// Stream a converted file to the browser's download manager, then delete it.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const filename = safeBaseName(req.nextUrl.searchParams.get("name") ?? "converted");
  if (!ID_RE.test(id)) return new Response("Invalid id.", { status: 400 });

  const dir = path.join(ROOT, id);
  const out = (await readdir(dir).catch(() => [] as string[])).find((f) => f.startsWith("out."));
  if (!out) return new Response("File not found or already downloaded.", { status: 404 });

  const ext = path.extname(out).slice(1);
  const filePath = path.join(dir, out);
  const { size } = await stat(filePath);
  const nodeStream = createReadStream(filePath);
  nodeStream.on("close", () => {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  });

  const fullName = `${filename}.${ext}`;
  const asciiFallback = fullName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
    status: 200,
    headers: {
      "Content-Type": ext === "mp3" ? "audio/mpeg" : "video/mp4",
      "Content-Length": String(size),
      "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fullName)}`,
      "Cache-Control": "no-store",
    },
  });
}
