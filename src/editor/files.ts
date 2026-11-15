// The browser's side of open, save and the reference video. The app takes these as AppDeps so tests can stand in.

/** Save = download (§5.2); the export is a download too. */
export function download(name: string, data: string | Uint8Array, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // after the browser has started reading it
}

/** The file dialog; null when the user cancels. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** A video's frame size and length, from its metadata only. */
export function probeVideo(src: string): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.addEventListener('loadedmetadata', () => {
      if (v.videoWidth > 0 && v.videoHeight > 0 && Number.isFinite(v.duration) && v.duration > 0) {
        resolve({ width: v.videoWidth, height: v.videoHeight, duration: Math.round(v.duration * 100) / 100 });
      } else reject(new Error('it is not a video with a known size and length'));
    });
    v.addEventListener('error', () => reject(new Error('the video could not be loaded')));
    v.src = src;
  });
}

/** An image's natural size. It rejects a file the browser cannot show as an image, whatever its type says. */
export function imageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.addEventListener('load', () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); });
    img.addEventListener('error', () => { URL.revokeObjectURL(url); reject(new Error('it could not be read as an image')); });
    img.src = url;
  });
}
