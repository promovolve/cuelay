// Files dropped from the computer (owner request, 2026-11-16), after Promovolve's image-drop.ts. Only a drag
// that carries files counts, so a layer row or dragged text passes over untouched. Elsewhere on the page a
// file drop is stopped, or the browser would open the file in the tab and lose the unsaved project.

const carriesFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');

/** Takes file drops on `target`; elsewhere on `doc` a file drop is only stopped from opening in the tab. Returns the cleanup. */
export function mountDrop(
  target: HTMLElement,
  onFiles: (files: File[], at: { clientX: number; clientY: number }) => void,
  doc: Document = document,
): () => void {
  let depth = 0; // enter and leave fire for every child the pointer crosses
  const set = (n: number): void => {
    depth = Math.max(0, n);
    target.toggleAttribute('data-dropping', depth > 0);
  };
  const on: Record<string, (e: DragEvent) => void> = {
    dragenter: e => { if (carriesFiles(e)) set(depth + 1); },
    dragleave: e => { if (carriesFiles(e)) set(depth - 1); },
    dragover: e => {
      if (!carriesFiles(e)) return;
      e.preventDefault(); // without it the browser fires no drop
      e.dataTransfer!.dropEffect = 'copy';
    },
    drop: e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      set(0);
      onFiles([...e.dataTransfer!.files], { clientX: e.clientX, clientY: e.clientY });
    },
  };
  const elsewhere = (e: DragEvent): void => {
    if (!carriesFiles(e) || target.contains(e.target as Node)) return;
    e.preventDefault();
    if (e.type === 'dragover') e.dataTransfer!.dropEffect = 'none';
  };
  for (const [type, f] of Object.entries(on)) target.addEventListener(type, f as EventListener);
  doc.addEventListener('dragover', elsewhere);
  doc.addEventListener('drop', elsewhere);
  return () => {
    for (const [type, f] of Object.entries(on)) target.removeEventListener(type, f as EventListener);
    doc.removeEventListener('dragover', elsewhere);
    doc.removeEventListener('drop', elsewhere);
    set(0);
  };
}
