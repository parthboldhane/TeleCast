# Hollywood Posters

Place locally approved Hollywood movie poster files in this folder and register each file in `src/data/moviePosters.ts` with `industry: 'hollywood'`.

Recommended specs for the 3D tunnel (`src/components/MovieBackdrop.tsx`):
- Aspect ratio: `2:3` portrait (prevents cropping/stretching on tunnel walls and caps)
- Resolution: `780–900px` wide (e.g., `860×1290`), optimized JPEG or WebP
- Path format in manifest: `/posters/hollywood/<file-name>.jpg`
- Record exact `source`, `license`, and `attribution` (when required) for every asset you add here and update `public/posters/NOTICE.md`.
