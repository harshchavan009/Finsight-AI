# FinSight AI Media Assets & Documented Slots

All visual media served from `/public/media` must follow FinSight AI asset and performance policy:

- **Accepted Video Formats:** `WebM` (`VP9` or `AV1`) and `MP4` (`H.264` fallback), muted, no autoplay audio, **strictly <= 3.0 MB** per asset.
- **Accepted Poster / Diagram Formats:** Lightweight authored `SVG` (`<= 50 KB`) or `PNG`/`WebP` (`<= 250 KB`).
- **Prohibited Assets:** Zero AI-generated imagery, zero unverified stock photography, zero watermarked media. All external photography or video must be verified under permissive licenses (e.g., Unsplash License or Pexels License) and documented on `/credits`.
- **Runtime Behavior:** Video loops and 3D canvases pause automatically when offscreen, when `document.visibilityState === "hidden"`, and degrade immediately to the corresponding static poster under `prefers-reduced-motion: reduce` or mobile/low-power constraints. If any optional video asset is absent, the procedural Three.js terrain and authored architectural posters render completely without broken media elements.

## Registered Slots

| Slot ID | File / Path | Dimensions / Aspect | Max Size | Fallback / Notes |
| --- | --- | --- | --- | --- |
| `hero-terrain` | `/media/hero-terrain-poster.svg` (optional loop: `/media/hero-terrain.webm`, `/media/hero-terrain.mp4`) | `1600x900` (`16:9`) | Video `<= 3 MB`, Poster `<= 50 KB` | Procedural Three.js `MarketTerrainCanvas` renders live data geometry when interactive; falls back cleanly to poster or data-driven SVG plot. |
| `workspace-preview` | `/media/workspace-preview.svg` | `960x560` (`16:9` approx) | `<= 50 KB` | Authored architectural plate illustrating the 9-tab Company Workspace layout. |
| `agent-theatre-preview` | `/media/agent-theatre-preview.svg` | `960x560` | `<= 50 KB` | Authored architectural plate illustrating the LangGraph parallel verification graph. |
| `filing-reader-preview` | `/media/filing-reader-preview.svg` | `960x560` | `<= 50 KB` | Authored architectural plate illustrating split-pane SEC EDGAR filing inspection with RAG citations. |
| `metrics-ledger-preview` | `/media/metrics-ledger-preview.svg` | `960x560` | `<= 50 KB` | Authored architectural plate illustrating pure Python ratio computation and formula provenance. |
