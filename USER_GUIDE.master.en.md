# DESI Data Share — Admin Guide (Data Sharing)

This guide is for the **local author (master)** publishing data with DESI Data Share. Shared-URL Admin permissions have a different scope. If you only need project bookkeeping, see "Project Management". Recipients of a share URL should read "Data sharing (recipient)".

---

## Table of Contents

1. [Overall flow](#1-overall-flow)
2. [Opening a project](#2-opening-a-project)
3. [Registering HE / IF layers](#3-registering-he--if-layers)
4. [Registering MSI layers](#4-registering-msi-layers)
5. [Align — overlaying HE/IF on MSI](#5-align--overlaying-heif-on-msi)
6. [Per-layer display settings (gear ⚙)](#6-per-layer-display-settings-gear-)
7. [Drawing ROIs](#7-drawing-rois)
8. [Filling in the Memo](#8-filling-in-the-memo)
9. [Renaming sections / compounds](#9-renaming-sections--compounds)
10. [Export ZIP — local backup & distribution](#10-export-zip--local-backup--distribution)
10-report. [PowerPoint report](#powerpoint-report)
10-bis. [Preview — see what the recipient sees, before publishing](#10-bis-preview--see-what-the-recipient-sees-before-publishing)
10-ter. [Overlays (multi-molecule colour composites)](#10-ter-overlays-multi-molecule-colour-composites)
10-quater. [Range defaults (about blown-out highlights)](#10-quater-range-defaults-about-blown-out-highlights)
11. [Publish to share / Auto-publish / Sync indicator](#11-publish-to-share--auto-publish--sync-indicator)
12. [Sharing the URL & passwords](#12-sharing-the-url--passwords)
13. [What happens on re-publish](#13-what-happens-on-re-publish)
14. [Cross-PC import (`?import=<slug>`)](#14-cross-pc-import-importslug)
15. [IndexedDB persistence reliability](#15-indexeddb-persistence-reliability)
16. [Upload progress / large files](#16-upload-progress--large-files)
17. [Storage capacity](#17-storage-capacity)
18. [Troubleshooting](#18-troubleshooting)
19. [MRM library manager (mrm.html)](#19-mrm-library-manager-mrmhtml)

---

## 1. Overall flow

```
[Manager /]
   │ + New project / Open
   ▼
[Viewer /viewer/]
   │ Register HE/IF/MSI → ROIs → Memo
   ▼
[Publish to share]
   │ slug + viewer pw + admin pw
   ▼
[Share URL + passwords]
   ▼
Send to collaborators (URL and viewer pw on separate channels)
```

---

## PowerPoint report

Open a project and select **PPTレポート** beside **Export ZIP** in the viewer toolbar. The export settings dialog opens with **CV・CEを含める** (include CV/CE) OFF for every export. Check it only when needed, then select **作成** (Create) to download a `.pptx`. **キャンセル** (Cancel) closes the dialog without starting generation. This works for local projects in both online and offline editions.

The report uses the registered project name, section and molecule names, precursor/product values and other image labels. It contains only black-background section-by-molecule image matrices and white-background molecule detail pages. Project information pages, Memo, detailed instrument acquisition conditions and source filenames are omitted. Each detail page has an editable Max/Mean table at the top, up to two section images below, and a vertical color bar on the right. Large collections are paginated. Choose included sections and comparison groups in the options dialog, independently of display visibility or Method filters. ROI statistical charts are not included.

Regular shared viewers also receive the display-style options dialog, but never see the CV/CE option. To choose whether to include CV/CE, first sign in using the existing **🔑 Admin** button and the project's Admin password. Shared admins then use the same **CV・CEを含める** (include CV/CE) option as local masters and press **作成** (Create). The option starts OFF for every export. No additional password is requested when creating a PowerPoint. **キャンセル** (Cancel) produces no report.

Public and viewer reports omit CV/CE. Shared admins and local masters can turn the option ON to include the registered transition's CV/CE in the molecule detail subtitle. Passwords and authentication tokens are never included in the PowerPoint file.

By default, every section is included as an **independent** output. Choose included sections with **出力** and assign sections you want to compare to the same **comparison group**. Groups can be added, renamed and deleted; checked rows can be assigned in bulk. **すべて独立** returns all assignments to independent output. Each comparison group shares an automatic Range per strictly matched molecule and measurement condition; each independent section uses its own automatic Range. Matching names alone never combine different MRM conditions. Viewer visibility and Method filters do not choose report membership.

The standard palette uses p99.8 calculated within each output group. **表示スタイルを使う** (use display style), initially OFF, captures the palette, automatic upper-limit policy, Smoothing method/level and available Otsu masks. **Neither comparison nor independent output uses the Viewer Same/Individual choice or manual Range.** PowerPoint labels each comparison group or independent section and shows raw intensity or ratio ranges. Confirmed assignments remain only for the same loaded project in the same tab; Cancel discards dialog edits. Source measurements, ROI statistics and saved display settings remain unchanged.

Both colour modes capture orientation and aspect settings at generation start. Physical aspect uses registered X/Y pitch and the source image footprint; turning it OFF preserves the legacy raster ratio. Detail images receive individual scale bars when calibrated, and omit them when dimensions are unknown. Screen zoom and pan are not exported. Later display-setting changes do not alter an export already in progress.

Max/Mean use the application's original measurement-row statistics, never values reconstructed from an image. Display p99.8 uses raster representatives, including the display's averaging of duplicate coordinates. Missing sources or images are shown as unavailable, not measured zero. Generation shows progress and supports cancellation without rewriting registered information or original files.

## 2. Opening a project

- **New**: in the manager, click `+ 新規プロジェクト` → fill in metadata → `Create` → viewer
- **Existing**: click `Open` on a project row in the manager

The viewer's `← Projects` button takes you back to the manager.

### Initial view

Every project opening starts the main view and Preview with the entire image fitted inside its frame, without restoring earlier pan or zoom. When MRM data is available, Compound mode selects the first usable MRM in Method order. A share link that explicitly names an MRM takes precedence.

Manual Range bounds are cleared and automatic Maximum and Same scaling is used. Later pan, zoom and Range adjustments survive redraws and Preview open/close operations while the project remains open. Sources, ROIs, image registration, saved rotations/flips and physical calibration are retained.

---

## 3. Registering HE / IF layers

Click `+ HE/IF` on a section panel:

1. Pick a layer name (`HE Stain` / `IF Stain` / custom)
2. Pick the **image file** (TIFF / PNG / JPEG)
   - TIFF is decoded by UTIF.js automatically
3. Optional: pick the **transform JSON**:
   ```json
   {
     "T_he_to_msi": [
       [-0.283, -0.0005,  87.87],
       [ 0.0005, -0.283, 115.64],
       [ 0.0,    0.0,    1.0  ]
     ],
     "he_um_per_px":  { "x": 0.25, "y": 0.25 },
     "msi_um_per_px": { "x": 50.0, "y": 50.0 }
   }
   ```
4. `Register` overlays the image aligned to the MSI coordinate system

> Without a transform JSON the HE/IF is shown at the bare canvas size (no alignment). You can re-align it interactively later via the **`Align`** button on each section panel — see §5.

---

## 4. Registering MSI layers

`+ MSI` on a section panel:

### 4-1. xlsx
1. Pick the source `.xlsx`
2. Confirm sheet name (default `MSI_Data`) and **header row** (default 4)
3. `Reload columns` to refresh column labels
4. Pick the **X / Y columns** (default `Image_X`, `Image_Y`)
5. Pick the **intensity columns** (Ctrl/Cmd-click for multi-select; each becomes its own MSI layer)
6. Confirm **Data start row** (default 5)
7. `Register` creates one `MSI_<col>` layer per selected column

### 4-2. txt
- Analyte (`Analyte (converted from imzML)`) or generic TSV/CSV
- Specify a layer name (e.g. `MSI_DA`) and the value column index

> **Files with no compound-name row** (Waters' own `.raw/imaging/Analyte N.txt` among them) get a name synthesised from the transition, e.g. `mz146.1_87.1`. Those rows are flagged amber, and registering while they still carry the placeholder asks for confirmation first. That label becomes the compound name in the shared MRM library, **where the compound name is unique** — so two experiments registering placeholders would merge into one compound. Name them before registering (registering the `.raw` folder instead reads the real names).

### 4-3. Waters `.raw` (DESI-TQ-MSI / Xevo TQ Absolute)

`+ .raw` registers the instrument's `.raw` **directory** as-is. Unlike xlsx / txt, **no acquisition parameters have to be typed in**.

1. **Drag and drop** the `.raw` folder (a folder-picker button and `.raw.zip` also work)
2. The wizard shows what it read
   - sample name / scan count / pixel grid / pitch
   - **Machine** — auto-selects `DESI` (changeable); the instrument's own name (`XEVO-TQAbs#WDA0428`) is shown alongside
   - **Experiment date** — taken from the date the instrument recorded in the `.raw`; falling back to a leading 6/8-digit date in the name (`260904_...` → 2026-09-04); blank if neither can be read
   - **Channel list** — compound name / Precursor > Product / CV / CE / dwell, all checked by default
3. Uncheck what you don't want and press `登録` (Register)

What gets filled in:

| Field | Source |
| --- | --- |
| Precursor / Product | `_FUNCTNS.INF` |
| **CV (cone voltage) / CE (collision energy)** | `_FUNCnnn.EE` — no more encoding them as a `_45_14` suffix on the compound name |
| Polarity | `Polarity` in `_extern.inf` (the real value, not a guess; left blank if unreadable so the existing `_POS`/`_NEG` heuristic still applies) |
| Pixel pitch (μm/px) | stage coordinates in `_FUNCnnn.STS` — replaces the manual entry in §5 |
| dwell / source conditions / DESI stage settings / method file | stored in `section.meta.raw` (display only) |

The `Method (MRM)` table then shows the measured Precursor / Fragment / CE / CV, and **`選択を管理へ登録`** pushes them straight to the MRM library.

> **Raw data retention**: the `.raw` folder is zipped in the browser at registration time and kept as the layer's source. Unzipping gives back the original `.raw` folder, which MassLynx opens directly. It travels with both Publish and Export ZIP (under `Source/`). Display, ROI statistics and CSV are all re-read from that original, so the numbers on screen can never drift from it.

> **About pitch**: `DesiXStep` in `_extern.inf` is **not** the pixel pitch — it is how far the stage travels during ONE MRM channel (X pitch = `DesiXStep` × channel count). The app measures the pitch from the stage coordinates and uses `DesiXStep` only as a cross-check, warning when they disagree.

> **About the function type**: a `.raw` records "this acquisition is MRM" as a one-byte type code. The same MRM acquisition can carry extra flag bits in that byte depending on the acquisition mode, so it reads `41` rather than `9` (both seen on real instruments). The app compares only the type-code part, so either registers. If the type is still unexpected, a function whose **Precursor and Product are both present is treated as MRM-shaped and registered with a warning** rather than silently dropped.

> **More than 32 channels**: one `.raw` function holds at most 32 channels. Acquire larger methods as several `.raw` files and **register them into the same section**. Grid mismatches and layer-name collisions are warned about but never block registration; duplicate names are distinguished by display labels such as `Foo (POS)` (§9-2). Previously registered layers are retained.

---

## 5. Align — overlaying HE/IF on MSI

> Overlay and Blink use the MSI orientation shown in the main view and Preview. Fine adjustment moves HE / IF over MSI. The left pane keeps the original photograph for landmark selection. For aligned HE / IF in an individual ZIP, use `__display.png` for the viewer orientation and `__aligned.png` for the original registration grid.

Click **`Align`** on a section panel to open a workspace that fills the browser viewport. The usual lists and analysis panels are inactive while the large HE/IF and MSI images are shown. Use this when no transform JSON was supplied at registration time, or whenever you want to re-align manually.

> **Recipients can re-align too, and your alignment is never lost.** Anyone opening the share URL can use `Align`. The result goes to the server-side `share_alignments` table (one row per section) and reaches **everyone on that share URL**. Your published alignment stays in `sections.meta`, so recipients switch between **master / 共有** with the toolbar's `位置合わせ:` selector.
>
> - `Align` takes the same **write lock** as ROI editing (one person at a time)
> - **Your re-publishes never wipe a recipient's alignment**, and a recipient's alignment never enters your publish payload
> - Simultaneous edits are guarded by an optimistic version: the later save is told "someone updated this first"
> - A recipient can delete a section's shared alignment with `×`, which returns that section to yours
> - **Recipients can bring their own HE/IF images** (`+ HE/IF`). The file lands under `<slug>/shared/` in Storage with a row in `share_images`, and **your own images (`<slug>/blobs/`) are never touched**. Switching back to `位置合わせ: master` drops recipient-added images entirely.
> - Storage writes are opened for the share token **only under `<slug>/shared/`** (`x-share-token`); your publish-token policies are unchanged.
> - **This needs a SQL migration**: re-run [`supabase/share_locks.sql`](../supabase/share_locks.sql) in the SQL Editor (idempotent). Until then, re-aligning does not reach anyone else and image registration is refused — the page says so.

> **HE resolution in a composite**: on sections that carry MSI, the display canvas is baked **to the MSI grid** (ROI coordinates and μm/px are derived from it). The upscale factor goes up to **8× the MSI grid or a 2048 px canvas long edge, whichever is larger**, and never beyond the HE's own resolution. A multi-thousand-pixel scanner HE is therefore downscaled to that range — but the downscale is **area-averaged**, so nuclear texture is filtered rather than dropped. To inspect HE at its native resolution, hide the MSI layers and view HE alone (the canvas is then built at the HE's own size).

> **Note: the main-view "rotate one side"**: the main toolbar's **Rotation** has a target selector **(Both / HE only / MSI only)**. When HE and MSI were imported at different orientations and don't line up, rotate **just one of them** to match. The angle is stored in `section.meta.viewerTransform.rotHE / rotMSI` and is **shipped to viewers on publish**. This is a display-level overlay fix and is **separate from Align's HE/IF-to-MSI registration transform** — keep using the Align modal for coordinate-accurate registration.

| Area or control | Purpose |
| --- | --- |
| Top bar | Select the HE/IF Layer, Source and MSI molecule |
| 左右比較 (Side by side) | Large HE/IF image on the left and MSI image on the right; choose a point tool before clicking |
| 重ね合わせ (Overlay) | Inspect the composite and adjust opacity inside the workspace |
| Display navigation | Drag to pan, use the wheel or ± to zoom, and **全体表示 (Fit)** to fit the images in their panes |
| 左右の表示を同期 (Sync views) | Link display position and zoom when the coordinate basis is confirmed |
| 詳細設定・対応点一覧 (Details and points) | Manual registration, read-only physical pitch, point removal and residuals |
| Bottom bar | **Save / Cancel** stay available |

Display zoom and pan do not change landmarks or original MSI coordinates. To change the HE registration scale, use **Manual → Scale** in the details panel.

### 5-1. MSI selector

- Select a molecule from the dropdown to change the MSI image. **Molecules from the same measurement coordinate frame retain the points, pairing and order, registration parameters, and display position/zoom.** Pick some points on molecule A, switch to B to add others, then use all points in `Solve`. Switching molecules does not rerun the solver.
- **TIC (synthetic)** appears at the top whenever a section has many MRM transitions but no real `MSI_TIC` layer. It sums the luminance of every MSI series — handy as a high-contrast landmark target.
- **Per-source TIC**: when the section has multiple sources, an extra `TIC_<filename>` row is inserted per source so you can pick the correct TIC for each acquisition (e.g. only the 1st-scan TIC).
- MSI uses the active colormap. A synthetic TIC can be used only when all contributing molecules have a confirmed matching coordinate basis.

### 5-1-bis. Source dropdown (per-source T_he_to_msi)

The Align workspace shows a **Source** dropdown when the section has a registered MSI source. Each source name is prefixed with an **alignment-status icon**:

- **✓** = aligned with landmarks
- **⊙** = silhouette auto-aligned (no landmarks, but not provisional)
- **△** = provisional (sliders only, no landmarks)
- **−** = not aligned yet

| Value | Behaviour |
| --- | --- |
| **同じ座標の測定に共通 (N 件)** — matching-coordinate group | Share registration within this section when the original coordinate origin, layout and extent are confirmed to match. The filename and group number identify the targets |
| Individual Source | Edit points and transforms for that measurement coordinate frame |
| **全ソース共通** — all sources | The existing broad operation: apply the same logical-pixel rotation, scale and translation even across different acquisition coordinate layouts |

New work, and work with no saved scope, defaults to a verified matching-coordinate group. Existing individual and all-source selections are retained. Later measurements added to the same section inherit its group registration after their source coordinates have been verified. Matching pixel pitch or image dimensions alone does not establish group membership.

Switching measurements or HE/IF images preserves the draft for each target. Returning restores the unsaved points and adjustments. Molecules and measurements in the same coordinate group retain the group's common points and transform. Different sheets, acquisition functions and coordinate-column definitions keep their original source identities and join a common group only when the actual coordinates match.

- Choose an individual Source or enable **測定回ごとに個別** to correct only that measurement. Ordinary group edits preserve individual corrections. **同じ座標へ再適用 (N 件)** saves the current registration to that group and clears its individual corrections; the affected count is shown for confirmation when corrections exist.
- **全ソースへ反映 (Apply to all sources)** retains its existing broader behaviour: it copies the current logical-pixel transform to every registered source, including different acquisition origins/spacing and sources loaded after saving. This operation alone does not establish ROI coordinate compatibility.
- Shared viewers use published coordinate groups. Saving group registration requires the corresponding server update; an unsupported server stops the save and shows an explanation.
- Old points with an unconfirmed coordinate frame or HE/IF association remain stored and are not automatically reused on another image. Point addition and Save are disabled, with an explanation, when the displayed coordinate frame cannot be confirmed.

### 5-2. MSI pixel size

The registered `X / Y` pitch in μm/px is **read-only inside Align**. Use the separate **MSI pixel size** settings dialog to change calibration. Display zoom and the registration Manual Scale do not modify physical pixel pitch.

### 5-3. Manual section (live sliders)

| Control | Range | Effect |
|---|---|---|
| Flip Horizontal / Vertical | checkbox | Mirror HE left-right or top-bottom |
| Scale | 5–500 % | Resize HE |
| Rotate | -180°–180° | Rotate HE |
| Offset X / Y | -2000–2000 px | Translate HE |

The slider and numeric input edit the same registration value. Inspect the HE/IF image and Overlay inside the workspace while adjusting it. The normal view keeps its saved settings until Save succeeds.

### 5-4. Landmark mode

Click corresponding points on each thumbnail, then **`Solve`** runs a complex-LSE similarity transform (rotation + isotropic scale + translation) and pushes the result into the Manual sliders.

| Button | Action |
|---|---|
| `Reset to identity` | Reset all Manual fields |
| `Clear all` | Remove every landmark on both sides |
| `Solve` | Estimate the similarity and populate Manual |
| `自動整合 (シルエット)` | Estimate it automatically from the tissue outlines (§5-4-bis) |

#### How many points do you need?

The correspondence table has a **`Δ` column** with each point's residual, and the **RMSE / maximum** above it, in µm. Accuracy depends strongly on both the count and the spread (measured on synthetic ground truth, 1 px MSI click noise, 200 trials):

| Spread | N | Median | Worst |
|---|---|---|---|
| Wide | 2 | 105 µm | **1647 µm** |
| Wide | 3 | 66 µm | 225 µm |
| Wide | 6 | 44 µm | 103 µm |
| Wide | 8 | **36 µm** | 89 µm |
| Clustered | 3 | 113 µm | **830 µm** |
| Clustered | 8 | 53 µm | 151 µm |

- **Two points are dangerous.** A similarity has 4 DOF, so two points always fit with zero residual while the true error remains — an all-zero `Δ` column is not reassurance.
- **Use 6–8 well-spread points.** Clustering them near the centre multiplies the worst-case error by roughly 4, so place some near the periphery.
- Warning badges appear in the QC line when the count or spread is insufficient.
- Points whose residual exceeds 2.5× the RMSE are highlighted in red — good candidates to re-place.

### 5-4-bis. Automatic silhouette alignment

**`自動整合 (シルエット)`** matches the HE tissue outline (saturation threshold) against the MSI tissue outline (the existing Otsu background-removal mask, computed on the fly if absent) and estimates the alignment automatically.

The pipeline is: moment initialisation (centroid, principal axis, area — with a **continuous rotation angle**) → pick among the 4 branches (principal-axis 180° ambiguity × chirality) by Dice → coarse-to-fine coordinate descent. It converges in ~50 evaluations, so it finishes in tens of milliseconds.

- **Nothing is applied immediately.** You get the Dice, the estimated parameters, the distance from the current alignment and the expected error, then choose `適用` (apply). Applying only writes the Manual sliders, so the modal's `Cancel` still rolls everything back.
- **With landmarks present, a hybrid blend is the default** — the auto solution and the landmark fit are combined by inverse-variance weighting. Measured, this beats landmarks alone at every count (2 points 92→33 µm, 8 points 36→25 µm). Applying the pure auto solution is also offered.
- If the auto solution and the landmark fit disagree by more than 3× their combined uncertainty, **no blend is produced** and both are shown instead — one of them is likely wrong.
- When both `he_um_per_px` and `msi_um_per_px` are known, **the scale is locked to the physical ratio** (one fewer free parameter). If the area-implied scale then differs from it by more than 5%, a warning appears — which catches a wrong µm/px setting.

#### Limitations (please read)

- **Dice is not an accuracy guarantee.** A Dice of 0.95 can still mean 120–190 µm of real misalignment. Always read the `Δ` column and RMSE alongside it.
- **A near-rotationally-symmetric section has no recoverable rotation.** A perfect disc silhouette carries no rotation information at all, and Dice reads 0.997 for every angle, so it cannot be detected after the fact. This one case is flagged in advance from the shape anisotropy with a red warning — place landmarks when you see it.
- **The accuracy ceiling is one MSI pixel** (50 µm at 50 µm/px); anything finer is meaningless for the measurement. Measured expected error is 5–30 µm under clean conditions and up to ~60 µm when the HE and MSI segmentations disagree by one MSI pixel.
- **It stays a 4-DOF similarity**, so shear and non-linear distortion are not corrected. That is normally fine for a same-section post-MSI H&E; use landmarks when there is strong stretching.
- **Serial sections (IF / 4HNE) genuinely differ inside.** Matching the silhouette does not guarantee that the interiors correspond, so treat it as a broad-domain comparison only.

> **For developers**: run `__alignSelfTest()` in the browser console to verify the registration math against synthetic ground truth — RMS < 1 MSI px for every rotation from 0–35° with and without mirroring, exact agreement of the decomposition identity, and the anisotropy guard firing on a perfect disc.

### 5-5. Cancel / Save

- **Cancel / Esc / Close** discard all unsaved edits made in this workspace and release the shared editing lock.
- **Save** commits all changed measurement/HE/IF drafts, including targets visited earlier in the same session. In the master project, normal synchronization starts after local persistence succeeds. Shared editing checks the version captured at editing start and refuses conflicting overwrites. A failed save keeps the workspace open with the draft intact.
- Original MSI intensities, coordinates, missingness, row order, statistics for existing MSI-coordinate ROIs, numerical exports and physical pixel pitch are unchanged. The edited records are landmarks and HE/IF→MSI registration settings.

> **Images in Align follow the main view's rotation and reflection settings.** Image and point overlays use the same display transform; clicks use its inverse. HE landmarks remain in HE-image pixels and MSI landmarks in the existing MSI raster's pixel-edge coordinates. Display zoom and rotation do not migrate stored landmarks.

> **Reflected in the main screen's bottom thumbnail list too**: changing Rotation / Flip H·V on the main screen re-renders the **MSI thumbnail list** in the layer bar (bottom-center) in the same orientation — not just the Align-modal thumbnails, but the main-screen list as well.

> After Save, the main canvas renders **HE underneath, MSI on top (additive blend)** with a **scale bar** at the bottom-left. The bar auto-picks a round value (10 / 20 / 50 / 100 / 200 / 500 μm; 1 / 2 / 5 / 10 mm) and **shrinks the unit when you zoom in**.

> Save also updates the section's top-left **canvas-label** to include the **Pixel pitch** in `X×Y μm/px` form (e.g. `Section 1 · 20×20 μm/px` for isotropic, `50×60 μm/px` for anisotropic — both axes are always written so the label is unambiguous). The same label is rendered for share recipients and inside the Preview overlay's cell titles, so collaborators can verify the acquisition resolution without opening the Align modal.

---

## 6. Per-layer display settings (gear ⚙)

Click the **gear ⚙** at the right edge of any layer chip to open a per-layer popover. **Right-clicking** the layer thumbnail opens the same settings popover.

> **Left-clicking thumbnails in Compound mode**: in Compound mode, **left-clicking an MSI thumbnail** in the layer bar switches the focus compound and applies to every section (same as clicking a Method-table row). Use **right-click (or the gear ⚙)** to open the settings popover.

<div style="border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#fff;margin:10px 0;font-size:12px;display:grid;grid-template-columns:1fr 1fr;gap:10px;">
  <div style="border:1px solid #94a3b8;border-radius:4px;padding:8px;background:#f8fafc;">
    <div style="font-weight:600;color:#0f172a;margin-bottom:4px;">MSI layer</div>
    <ul style="margin:4px 0 0 1.2em;padding:0;color:#475569;font-size:11px;line-height:1.6;">
      <li><b>Apply opacity</b> ✓ (default ON)</li>
      <li>Opacity (0–100%)</li>
      <li>Intensity range (vmin / vmax)</li>
      <li>Outlier-clip state (read-only — the switch is in the Toolbar)</li>
    </ul>
  </div>
  <div style="border:1px solid #2563eb;border-radius:4px;padding:8px;background:#eff6ff;">
    <div style="font-weight:600;color:#1d4ed8;margin-bottom:4px;">HE / IF layer</div>
    <ul style="margin:4px 0 0 1.2em;padding:0;color:#475569;font-size:11px;line-height:1.6;">
      <li><b>Apply opacity</b> ☐ (default OFF — always opaque)</li>
      <li>Opacity (greyed out while OFF)</li>
      <li><b>Grayscale</b></li>
    </ul>
  </div>
</div>

### 6-1. Apply opacity

- **Checked**: The Opacity slider value is applied to rendering.
- **Unchecked**: The slider value is ignored — the layer always renders at 100 %. The slider is still visible but disabled.
- **Defaults**: HE/IF off, MSI on. As a result HE stays as a solid backdrop while only MSI fades out when its opacity drops.
- Persisted in `sec.meta.layerDisplay[key].applyOpacity`, so the choice survives reloads.

> The toolbar Opacity input also follows this flag. With the active MSI's Apply opacity set to OFF, the toolbar input greys out and a tooltip explains why.

### 6-2. Grayscale (HE/IF only)

- Renders the histology layer in monochrome, perfect for letting MSI's Plasma overlay pop at maximum contrast.
- BT.601 luma collapses RGB into a single channel; alpha is preserved.
- Persisted in `sec.meta.layerDisplay[key].grayscale`.

### 6-3. Layer draw order (HE → others → MSI)

The main canvas always paints **HE/IF first, then anything else, then MSI on top with additive (`lighter`) blending**. The order does NOT depend on the order in which layers were toggled — HE never covers MSI.

### 6-4. Automatic TIC backdrop (sections without HE)

When a section has **no HE (`HE_STAIN`) registered** and 2+ MSI series exist, the Viewer (master included) automatically injects a synthetic TIC image (`HE_STAIN_TIC` key) as the backdrop.

| Case | Behaviour |
| --- | --- |
| HE registered | HE acts as backdrop, no TIC injection |
| No HE, IF/IHC only | **TIC at the bottom, IF/IHC in the middle, MSI on top** |
| No HE, no IF/IHC, 2+ MSI | TIC becomes the backdrop |
| No HE, only 1 MSI | No TIC (a single-series TIC would equal that series) |

- The TIC is built by averaging luminance across every MSI layer, then normalising to 0–255 grayscale. Pixels with no MSI data stay transparent so grid-edge gaps remain visible.
- The Layer panel exposes a **`TIC backdrop (auto)`** chip; clicking it toggles visibility. The on/off state persists in `sec.meta.visibleLayers`.
- For projects created before this feature shipped, the TIC chip appears in the Layer panel but isn't visible by default. As the master, toggle it on once and save — the chosen state then ships to viewers on the next publish.
- **Detection key is HE only**: IF/IHC registrations don't suppress TIC creation (IF/IHC are molecular overlays, not anatomical references).

### 6-5. MSI Range is temporary and scoped to each project

Toolbar / gear MSI Range is a temporary display setting for each project in this tab. Adjusting Range does not save or publish it as the viewer's initial setting. Reloading restores automatic Range calculated from the source data.

- A manual edge applies to all sections showing the same MSI key within that project; an unspecified edge remains automatic.
- Whole-view and ROI-only manual Ranges are stored separately. ROI-view adjustments preserve whole-view values; turning ROI-only off restores the original whole-view Range. `Reset` clears manual values for the current view mode.
- Every project opening clears manual Range and starts with Maximum and Same, including an A → B → A switch. Colour, interpolation and image registration are independent of this reset.
- Shared URLs and viewer/admin display contexts are separate. Section selection and opening/closing Preview preserve manual Range.
- Legacy display values are not guessed into current source-intensity units. Resetting or adjusting Range never changes source measurements or ROI statistics.

---

## 7. Drawing ROIs

The scope selector defaults to **同じ座標のMSIで共通** (share with matching-coordinate MSI). A new ROI applies to verified members of the same coordinate group within this section; intensities and statistics remain source-specific. Choose **この測定のみ** (this measurement only) to keep it individual. Matching pixel pitch alone does not establish matching coordinates.

Existing ROIs retain their scope. The row's **共通化** button and the header's **既存ROIを共通化** explicitly convert compatible ROIs after verifying that original source-row membership stays unchanged. Shared group editing requires the [spatial-groups server migration](supabase/README.md).

1. Click a section panel to make it active
2. Click `+ 新規` in ROI LIST (drawing mode ON)
3. Drop ≥ 3 vertices by clicking on the canvas
4. Finish with: first-vertex click / double-click / **Enter**
5. Type an ROI name

Click `+ draw` on an existing ROI row to extend it onto another section.

> **Escape** during drawing cancels (in-flight vertices are dropped). Multi-section ROIs accumulate in `polysBySection`.

> **ROI-only view**: turning on the **"ROIのみ" (ROI only)** checkbox in the ROI LIST header clips **only the MSI layers** to the union of ROIs with Show enabled and **recalculates automatic Range from values inside them** (HE / background stay full). Overlapping areas count once; sections without an applicable ROI show no MSI. **Same** shares the largest ROI ceiling across displayed sections; **Individual** uses each section's own ROI range. Maximum/percentile and Smoothing settings are retained. Editing an ROI or changing Show updates the view; **turning ROI-only off restores the full view and its original Range**. ROI quantification, whole-section statistics, source data and numerical CSVs are unchanged.

---

## 8. Filling in the Memo

The Memo panel at the bottom right of the viewer:

| Field | Notes |
| --- | --- |
| Sample | sample name |
| Experiment date | date |
| Machine | DESI / TIMS / LTQ / Other |
| Matrix | shown only for non-DESI machines |
| Google Keep | URL of a related note |
| Memo | free text |
| Derivatization | derivatization step |

Values auto-save to IndexedDB (~400 ms debounce). On Publish they're also written to the server's `projects.meta.memo`.

> The Method (MRM) table's **Precursor / Fragment** columns are visible to regular viewers. **CE / CV** remain **admin-only** and are hidden from visitors using the regular viewer password.

> **Colormap dropdown**: Choose Plasma / Viridis / Inferno / Hot / HotMetal (HDI) / Jet / Grayscale. Master choices are saved and published as recipients' defaults. Shared choices stay in the recipient's tab. Palette changes inside Preview revert when Preview closes.

**表示 → HDIに近い表示** selects HotMetal, a linear 0-to-original-maximum intensity window, Same scaling per molecule across displayed sections, interpolation None and Otsu OFF. It does not apply TIC/BPI normalization. **従来** restores Plasma, p99.9 and legacy aspect. Selecting a preset clears manual Range; subsequent manual values take priority.

**画素サイズを反映** changes the display aspect only: 100×100 pixels at 30×60 µm occupy 3×6 mm. The same frame is used for images, ROI, HE, Preview, Align, thumbnails and PPT. Rotation follows this correction; original coordinates/intensities, ROI vertices and saved HE registration remain unchanged. Missing calibration/source dimensions retain legacy geometry. Manual pitch remains authoritative; RAW automatic inference still fills missing pitch.

New projects start with HDI-like presentation and physical aspect. Loading an old project does not enable them automatically. Master choices round-trip through save, publication and ZIP. Shared overrides stay within the tab and are isolated by viewer/Admin role.

> **Click a column header to sort**: Click any of the Compound / Precursor / Fragment / CE / CV / Mean / Max headers to reorder the rows. 1st click applies the column's default direction (Compound = A→Z, numeric columns = High→Low), 2nd click reverses it, 3rd click clears the sort and falls back to the legacy source-file → name order. Empty cells (`—`) always sink to the bottom. Sort is session-only and shared with the SharePreview Method panel; ↑/↓ keys also follow the displayed order.

Choose **None / Linear / Median** in the toolbar's **Smoothing** selector and adjust **強さ** (strength) from 1 to 10.

- **None** applies neither interpolation nor median filtering. The slider is disabled, while each method retains its level.
- **Linear** adjusts the interpolation amount from near-nearest display to the original Linear appearance. **Level 10 is the original Linear display**. Levels affect enlargement and resampling, so a native-size image may look unchanged.
- **Median** filters display intensities to reduce speckled noise while retaining boundaries. Level 1 uses 3×3 pixels, level 2 uses 5×5, and level 10 uses 21×21. These are ten custom levels based on the SCiLS-style median approach, not a reproduction of SCiLS's complete numerical processing. Missing, transparent and Otsu-hidden pixels are excluded.

Linear and Median retain separate levels. Large images update when the slider is released. Original measurements, ROI membership/statistics and numerical CSV exports remain unchanged. Master settings round-trip through save, publication and ZIP; shared overrides remain isolated by tab and role. PPT uses the selected method and level only when **表示スタイルを使う** is selected. Display presets reset the mode to None, Median to 1 and Linear to 10.

Legacy settings with additional smoothing migrate to a corresponding Median level from 1 to 10. Legacy Linear with no additional smoothing becomes Linear level 10, preserving its previous appearance.

---

## 9. Renaming sections / compounds

### 9-1. Rename a section (master only)

**Double-click** the top-left **canvas-label** of any section panel (e.g. `Section 1`) to open a prompt and rename it (e.g. `260504_Killifish_Sec1`).

- Master view only — share recipients ignore double-clicks.
- Duplicate names within the same project are rejected.
- The new name is `_flushSave`-d and **read back from IDB** before showing "Section 名を ... に変更しました". If persistence fails, an error banner appears.
- Toolbar section picker, Preview cell title, stats column header and the Pixel pitch label all update immediately.

### 9-2. Rename a compound (master only)

**Double-click** the **Compound cell** in the Method (MRM) table to rename a compound's display name. Precursor / Fragment never change.

> **Distinguishing duplicate names**: When `.raw` data is added with a name already used in the same section, Method, the top compound title and Preview show labels such as `Foo (POS)`, `Foo (NEG)` and `Foo (POS, 2)`. The first `Foo` keeps its name. A number in parentheses identifies a name collision; it is not an acquisition count. Saved compound names and MRM library registration names stay the same, and you can still search by the original compound name. A compound originally named `Foo_POS` retains that name. Existing `.raw` registrations use these labels without re-importing.

CE / CV depend on where they came from:

- **Registered from a `.raw`** — these are the instrument's own values, so they **survive the rename** even if the new label looks like `_45_14`. (Only when they are blank — a `.raw` acquired without `_FUNCnnn.EE` — does the label fill them in.)
- **Registered from xlsx / txt** — unchanged behaviour: they are **re-derived** from a trailing `_<CE>_<CV>` in the new label. On that route the label *is* where CE/CV come from, so renaming is how you correct them.

- The new name is broadcast to every section that holds the same compound key.
- Persisted with verify-after-write; failures surface as a red error banner.

> If a rename appears to revert after reload, hit F5; if it persists in IDB, the new name will be restored.

### 9-3. Section Flip H / V (master only)

The toolbar's **Flip** group has `⇄` (mirror left-right) and `⇅` (mirror up-down) buttons for the active section. They're the answer to "I imported this slide upside-down / mirrored — fix it without re-importing."

- Each click flips **MSI and HE/IF together on the current screen's horizontal or vertical axis** (no need to re-run Align for HE).
- ROI positions follow automatically, and new ROIs you draw afterwards land where you visually click.
- The state lives in `sec.meta.flip = { lr, ud }` and travels via IDB + publish, so recipients see the flipped orientation.
- Click again to undo (toggle).
- Share recipients have the buttons hidden — the master's choice is the final orientation.

New and unadjusted MSI images use the native raster orientation (X right, raster Y down). The main view, thumbnails, Align and Preview use the same display transform, and ROIs follow it. Rotation and flips do not change original X/Y, intensity, saved ROIs or HE alignment. Resetting rotation returns to this MSI baseline while retaining flip settings.

Historical all-zero rotation settings without an explicit flip, reflection or share-preview angle also receive the correction that removes the extra initial 180° rotation. An intentionally saved all-zero state cannot be distinguished from these automatic saves. Saved nonzero rotations, flips, reflections and share-preview angles (including zero) retain their legacy appearance. New display adjustments made from the corrected baseline save that baseline for consistent reloading. Agreement with the source software's image requires a separate comparison.

Legacy raster-coordinate ROIs are migrated only when their source mapping can be established. Unresolved ROIs, including possible intent mismatches after MSI-only rotation in older versions, retain their saved representation and require image review. Original coordinates and quantitative values are not inferred from PNGs. See the [MSI display and numerical contract](docs/MSI_DISPLAY_CONTRACT.md) for technical conditions.

### 9-4. Choose displayed sections

Click **"表示切片" (Displayed sections)** in the Sections header to open the floating list. It works for one organ too and includes unclassified sections.

- Check individual sections across organ groups. Group checkboxes affect every section in the organ regardless of search, and show an intermediate state when only some are selected.
- Search filters the list only. "すべて表示" (Show all) restores every section; at least one stays visible. Click outside or press Esc to close.
- Grouping prefers `section.meta.organ`, otherwise infers from the name. This is display grouping, not a confirmed biological annotation.
- Main view and Preview share section IDs, so duplicate names, renaming or reordering cannot swap selection. New sections are shown; deleted IDs are removed.
- Selection stays in this tab separately for each project/share URL. Selection alone does not save or auto-publish, change another viewer's selection, or change analysis scope. Hiding a section during ROI drawing is deferred until completion or cancellation.
- Selection retains manual Range and each section's viewpoint/rotation. Automatic Same uses the displayed sections; Individual uses each section. ROI statistics and standard numerical exports keep their analysis scope.

---

## 10. Export ZIP — local backup & distribution

The **Export ZIP** button packages the entire project (images, MSI numerical data, ROIs, memo, alignment, etc.) into a single download. Unlike Publish, no server is involved; the receiver re-imports it later via **Import ZIP** in the same or another viewer instance.

### 9-1. File layout (new format)

| ZIP entry | Content |
| --- | --- |
| `<projectName>.json` | Project, every section, ROIs, memo, coordinate-system and source references |
| `HE_IF/` | HE/IF originals and aligned PNGs |
| `Data/` | Numerical CSVs aligned to original measurement rows; verified matches only, with separate files when needed |
| `Source/` | Registered original sources, deduplicated by blob |

Original files are retained without rewriting. Parquet is bundled in its original format; this export does not create a huge all-compound CSV. `.raw.zip` is retained alongside its derived CSV. Import prefers the original source when available. Keep originals and accompanying metadata: a CSV alone cannot represent every original decimal spelling or blank/null/invalid state.

Each CSV has a `.source-cells.json` sidecar recording original row IDs, coordinates, cell types/states/tokens and related metadata. Exact source restoration requires the complete ZIP with `Source/` and original source definitions. INT64/DECIMAL values whose computational precision cannot be guaranteed retain their original file/type and an explicit reason; silently rounded values are not reported as quantitative results.

### 9-2. Root JSON named after the project

The root JSON is `<projectName>.json` (non-ASCII / unsafe chars replaced with `_`). Import finds a root-level JSON by its supported `format` field (`desi_data_share_v2` or legacy `v1`), so renaming the file outside the viewer is fine.

### 9-3. Verify row correspondence before CSV joining

Compounds from one source are aligned by original measurement row. Different sources are combined only for verified identical measurement rows or a complete unique-coordinate match. **Same section or same row count is insufficient.** Ambiguous sources, including ambiguous duplicate-coordinate matches, are exported separately. Sorted row order is never used to guess a join.

CSVs retain original X/Y, intensities, row order and duplicate rows. Display Range, clipping, rotation, hidden sections and Otsu do not change their rows or values. Otsu background-removal/flag export options are no longer part of this path.

### 9-4. Keep originals and ROI information separate

Saved ROI shapes remain in root JSON `polysBySection` with coordinate-system information. ROI columns in derived CSVs do not replace original source cells or rows. Invalid coordinates and unverified legacy ROIs are distinguished from ordinary outside-ROI membership. Original XLSX files are not rewritten with added ROI columns.

### 9-5. Shared paths inside the ZIP

Section definitions live in root JSON `sections[]` (per-section `atlas.json` belongs to the old format). Compounds with verified row correspondence can share a CSV; ambiguous sources get separate paths. Import deduplicates by path/blobId and uses an original source when one is referenced.

### 9-6. Import (= restore)

Use the header's **Import ZIP**:
- The loader finds the root-level `*.json` and switches on its `format` field (`desi_data_share_v2`, or the older `v1`)
- Sections are rebuilt from the root JSON's `sections[]` (for `v1` ZIPs, from `sections/<id>/atlas.json`)
- Compounds sharing a path collapse to a single IDB blob
- When `Source/` holds the original source it wins; otherwise use the corresponding `Data/` CSV. Precision or missing-state information already lost in a legacy CSV cannot be recovered
- Fresh ids are minted so the imported project never collides with the source

> **Still older ZIPs** (per-layer `msi_<layerKey>__` files) are **not supported**. The importer raises a clear "old-format ZIP not supported" error. Re-export with the latest viewer.

### 9-7. ZIP is independent of Publish

- Export ZIP is for **local backup and offline distribution** (no share URL is generated)
- Recipients use the viewer's **Import ZIP** to load it back into IndexedDB
- Share viewers can save locally with **Export ZIP / PPTレポート**. They cannot re-publish with **Publish to share** (that button is hidden in share mode)
- ZIP is fully self-contained — nothing depends on Supabase being reachable

### 9-8. Size guidance

- Per section: HE TIFF 50–300 MB / MSI xlsx 50–500 MB
- Source-file dedup means the new format shrinks ZIPs by **roughly 1 / N** (N = compounds per source) compared to the old per-compound layout
- For projects > 1 GB, ZIP distribution is often more practical than Publish (avoids upload-bandwidth bottleneck)

---

---

## 10-bis. Preview — see what the recipient sees, before publishing

The header **`Preview`** button opens the sharing preview from the master side too. It is a grid of the displayed sections for one compound, useful for checking figures and comparing sections. Each viewer’s section selection is independent.

Opened from master it runs with admin rights, so the Method table also shows **CE / CV** (these stay hidden from share viewers).

| Area | Role |
| --- | --- |
| **Method (MRM) panel (left)** | Compound table. ↑↓ / click switches the displayed compound. Drag the splitter to resize |
| **Image grid (centre)** | Displayed sections × the selected compound, each cell with a scalebar and Section name + pixel pitch. Drag to pan, wheel to zoom |
| **Displayed sections** | Floating selection list shared with the main view. Hidden images leave the grid; restore them from this list |
| **Range (top)** | Shared with the main view. Manual values persist across selection and open/close. Automatic Same uses displayed sections; `Reset` restores automatic Range |
| **背景を非表示（Otsu）(top)** | Display mask shared with the main view, adjustable without closing Preview |
| **`＋重ね合わせ` (top)** | Register a **new** multi-molecule colour overlay (see §10-ter) |
| **Overlay list (right edge)** | Every registered set, with its colour swatches, **grouped at the right edge**. Click to display; **`✎` edits, `×` deletes**. While an overlay is shown, a 「単一表示へ戻る」 button appears below it |
| **Stats / colourbar (right)** | Statistics for the selected compound. In overlay mode this becomes a molecule-to-colour legend |

> **Otsu is display-only**. Preview and the main view use the same setting, retained on close. Total signal determines a background display mask; the mask does not filter ROI extraction, Mean/SD/Max, measurement counts or CSV rows. Adjust the threshold in the main view's Otsu histogram.

> With many sections the first switch-on spends a few seconds computing masks. The checkbox is disabled while that runs and progress appears as a toast.

---

## 10-ter. Overlays (multi-molecule colour composites)

**`＋重ね合わせ`** in the Method (MRM) panel — or the same button at the top of the preview — registers an image with **two or more molecules drawn in different colours on one picture**.

> **Share recipients can build overlays too.** They are stored in the server-side `share_overlays` table, so they appear **in every viewer's list for that share URL** (propagated by the same 12 s poll as ROIs). So:
> - sets you registered are **read-only** for recipients (click to switch; no ✎ / ×)
> - sets a recipient builds are visible to **all recipients**, and anyone on the share can edit or delete them (same policy as ROIs — a set stays manageable after its author leaves)
> - simultaneous edits are guarded by an optimistic version: the later save is told "someone updated this first" instead of silently overwriting
> - they survive your re-publishes, and they never enter the publish payload, so a recipient's view can never leak into your project
>
> **This needs a SQL migration**: re-run [`supabase/share_locks.sql`](../supabase/share_locks.sql) in the SQL Editor (idempotent). Until then, recipient overlays fall back to **that person's device** (localStorage) and the page says so.

**Register as many sets as you like.** Keep one set per question — "Lactate + Citrate", "Glucose + HVA" — and click through the list to compare them. `＋重ね合わせ` always creates a **new** set.

Registered sets are gathered in the **list at the right edge of the preview**. Click a row to display that set; **`✎` edits it and `×` deletes it** (the chips in the main Method panel carry the same `✎` / `×`). To leave overlay mode and go back to a single compound, press **`単一表示へ戻る`** under the list.

> Saving without a name auto-names the set after **the molecules you picked** (`NEG_Lactate + NEG_Citrate`), so several sets stay tellable apart in the list.

The composite is an **additive (light-sum) blend**, so:

- a pure colour = only that molecule is present
- **white = the overlaid molecules are in the same place (co-localisation)**

### Default colours

| Slot | Colour | Why |
| --- | --- | --- |
| 1 | magenta | red + blue components |
| 2 | green | green component |
| 3 | cyan | green + blue components |
| 4+ | yellow → orange → light violet | (see the caution below) |

**Slots 1 and 2 (magenta + green) share no light component**, so "only this molecule" and "both" (white) are distinguishable by colour alone. Red + green is not the default because it is the pair the most common colour-vision type cannot separate; substituting this pair for red/green is standard practice in microscopy.

**Every molecule's colour can be changed individually** — only the starting value is fixed. Use the colour picker on each row of the registration dialog.

> **Do not pick pure black (`#000000`)**: in an additive blend black adds nothing, so
> **that molecule never appears on screen at all**. Picking it raises a caution in the
> dialog (registration is never blocked). This is unrelated to brightness matching.

> **Three molecules is the practical limit**: with additive blending, four or more channels drive every colour towards white and co-localisation stops being readable at all. Selecting four or more raises a caution in the dialog, but **registration is never blocked**.

> **Note**: overlays are honoured by the main canvas and the Preview image grid. Method-table thumbnails and the Align modal always draw a single compound with the active colormap.

### Match brightness (for comparing amounts)

For the same signal, **green looks about 2.5x brighter than magenta**. That is human eye sensitivity (Rec.709 relative luminance: green 0.715, magenta 0.285), and left alone it reads as "there is more of the green molecule".

Ticking **`明るさを揃える` (match brightness)** in the registration dialog **dims every colour down to the darkest one**, so equal signal looks equally bright. For the default magenta + green that puts green at about 0.40x (measured: 2.51x before, 1.00x after).

- **The setting is stored per set**, so you can mark one set "for comparing amounts" and **share recipients see it the same way**
- **Off by default**, because matching narrows the bright end of the scale — for the usual "where is it" reading, off is easier to see
- Brightness is only ever **reduced** (raising it would blow out highlights). The darkest colour is left alone
- While it is on, the **legend swatches show the colours as actually drawn**, and the note changes to "co-localisation is a pale colour (never pure white)" — with every channel topping out below 100%, the sum cannot reach white

> **Opacity is matched too**: in a set with brightness matching on, every overlaid
> molecule is drawn at **the same opacity** (the lowest effective one among them).
> Otherwise a per-layer `Apply opacity` toggle in the gear popover would undo the
> colour matching on screen. The toolbar's **MSI Opacity** still works as before.

> **If you mix in a very dark colour**: with something like navy (`#000080`), matching to it would crush every other colour to black. The scale factor is floored at **0.25x** and the dialog raises a caution when the floor is hit. **Registration is never blocked**, but brightness is not fully matched in that case.

> Matching **never changes the Stats numbers or ROI statistics** — only the on-screen brightness. Keep reading the numbers when you need a rigorous comparison.

## 10-quater. Range defaults (about blown-out highlights)

With outlier clipping on, automatic Range uses **p99.9 (the 99.9th percentile)** as its upper reference, limiting the influence of strong outliers on image brightness. Values above the ceiling share the upper colour. The number of saturated positions depends on ties, sample size and the current Range; it is not always exactly 0.1%.

- **If it looks too dark, lower the Range ceiling by hand.** A typed value always wins over the automatic one
- `Reset` discards that typed value and returns to the automatic ceiling above
- Turning the toolbar's **outlier clip off** restores the **true maximum** as the ceiling, as before
- Automatic Same uses a common range from displayed sections; Individual uses each section. Manual Range persists through section selection and Preview open/close
- While ROI-only is on, automatic Range uses values inside visible ROIs. Whole-view and ROI-view manual values are separate; turning ROI-only off restores the whole-view Range
- Clipping, colour, Range, smoothing and Otsu affect MSI appearance only. Routine display adjustments do not get a generic "加工" warning; duplicates or invalid coordinates have specific data information
- Method/Preview whole-section statistics and ROI statistics use original measurement rows. Duplicate-coordinate rows all count. n is the valid measurement-row count, separate from unique-coordinate count. SD uses denominator n; all-missing data has n=0 and unavailable Mean/SD/Max
- Fixes to legacy duplicate averaging, missing-to-zero conversion, Otsu exclusion or precision loss can change old results. Audit those corrections separately from the requirement that display operations leave the same input/ROI's numbers unchanged

## 11. Publish to share / Auto-publish / Sync indicator

The header's `Publish to share` button:

| Field | Meaning |
| --- | --- |
| **Project slug** | URL identifier (alphanumerics, `_`, `-`). Editable on the first publish only; fixed afterwards |
| **Viewer password** | What recipients type (≥ 4 chars, required) |
| **Admin password** | For the admin view (Method CE / CV visible). **Optional** — left empty means no admin credential is stored |

> **About the slug**: the default is the project name reduced to ASCII. **A name written only in Japanese leaves nothing**, so a `p<YYMMDD>_<4 chars>` slug is generated instead (previously every such project fell back to `project`, and publishing a second one silently overwrote the first). Rename it to anything readable. On a first publish the slug is checked against the server, and a collision asks for confirmation naming the project that would be overwritten.

> **Publishing without an admin password is allowed**, but then the project's admin password cannot be used for `Open (master)` from another PC — there is no correct value. The current build imports with the master password instead, so this only matters against older builds; set one from `🔑 パスワード` on the manager page if in doubt.

Pressing `Publish`:

1. **Master password is verified** — the value from the management-page gate is reused if still cached; otherwise a prompt asks for it
2. Server issues a 1-hour **publish session token**
3. All blobs (TIFF / xlsx / txt / parquet / .raw.zip) upload to Supabase Storage in parallel (concurrency 4) — the token is sent as a header and validated by RLS
   - Objects already present at the same path are HEAD-verified and not re-uploaded. **Even when the local blob is gone, a copy on Storage is enough to write the reference, so the published document never loses a layer.**
   - If a required original cannot be verified locally or on the server, publication **stops and identifies the missing source**. It does not update the share with incomplete sources.
4. A progress modal shows live `X / N files (Y MB / Z MB)`
5. Each file retries up to 3 times with exponential backoff
6. The confirmed publication revision is checked, and the document and completion receipt are saved together
7. On success a Share URL modal opens with URL + viewer/admin passwords

> Without the master password, a third party with only the anon key cannot publish or write to Storage. Authentication is enforced server-side via bcrypt in Supabase.

> Read "13. What happens on re-publish" before re-running on a previously-published slug.

### 11-1. Auto-publish on save

After a project has been published with a known baseline revision, local saves attempt to **re-publish in the background**. Sending normally starts one second after the last completed save. Other open editors for the same published project check the revision on notification and about every 15 seconds. Automatic import waits while edits, pending saves, conflicts or unknown revisions prevent safe replacement. It checks originals, ROIs and the revision before committing and keeps a separate copy of the previous version.

Automatic publication stops if the shared revision conflicts or the baseline is unknown. Local saving alone does not resume it; explicitly compare the versions and republish.

- Master pw is cached in sessionStorage on the first publish — no re-prompt within the session.
- Different tab / new session → next publish re-prompts (sync indicator turns `needs-master-pw`).

### 11-2. Sync indicator

A small **sync badge** sits in the header. Its color and label show the current auto-publish state.

| State | Label | Meaning |
| --- | --- | --- |
| `local-only` | このPCのみ・未公開 (This PC only, unpublished) | Saved in this browser; not published to a share. |
| `synced` (green) | ✓ 公開版 vN を保存済み (Publication vN saved) | This PC's saved baseline revision. It does not guarantee agreement with the latest changes from another PC. |
| `uploading` (blue) | ⬆ アップロード中 (Uploading) | Publication is in progress. The saved revision appears after completion. |
| `local-saved` (gray) | 💾 このPCに保存・公開待ち (Saved here, awaiting publication) | Saved locally; changes have not yet reached the share. |
| `conflict` (red) | ⚠ 公開版の比較が必要 (Compare publication versions) | The baseline is unknown or the share has changed. Click to compare. |
| `needs-baseline` | 公開版が未確認 (Publication unverified) | This local copy has no confirmed publication revision. Check the shared version. |
| `needs-master-pw` (purple) | 🔑 Master pw 期限切れ (Master password expired) | A valid master password is unavailable. Click to re-enter it. |
| `needs-share-pw` (purple) | 🔑 共有パスワード未設定 (Share password unset) | Imports do not inherit viewer / admin passwords. Open `Publish to share` to set them. |
| `no-server` | ⚠ サーバに接続できません (Cannot connect to server) | This PC's changes have not been published. Check connectivity before retrying. |
| `error` (red) | ⚠ Sync 失敗 (Sync failed) | Publication failed. Review the reported reason. |

The publication badge does not continuously verify that the server has no newer changes. Use **共有の最新版を確認 (Check the latest shared version)** to retrieve content published from another PC.

### 11-3. Apply a shared version to an existing project

1. Open a local project linked to a share and choose **共有の最新版を確認**.
2. Compare this PC's **publication revision and section count** with the server. Review added sections and sections absent from the share. Matching counts do not prove that all data is identical.
3. **このプロジェクトに反映 (Apply to this project)** updates the same local project with the retrieved version. **別コピーで取得 (Get a separate copy)** imports it as another local project and preserves the current one.
4. If local changes are unpublished or a publish result remains unresolved, only the separate-copy option is available. Wait for an active publication to finish before checking.
5. A successful replacement always preserves the preceding version in Projects as **サーバー版取り込み前 ... (Before server import)**. This independent local backup is detached from the share and is created **even when automatic recovery drafts are OFF**.

Application stops without replacing the existing project if an original or ROI cannot be retrieved, this PC or another tab changes the local content, or the server publication revision changes during retrieval. **中断 (Cancel)** also preserves the existing version. You do not need to delete it before the download finishes.

---

## 12. Sharing the URL & passwords

- URL: `https://.../viewer/index.html#share=<slug>`
- Send the viewer password on a **separate channel** (Slack, e-mail)
- Only share the admin password with people you want to grant the admin view (full Method table)

> The URL is also accessible later via `Share info` (post-publish) or `Copy URL` on the manager page.

### Opening the project on another PC

Local projects are independent on each PC and browser. Signing in with the same Google account does not automatically synchronise them.

- To continue editing on a new PC, retrieve the server list and choose **Open (master)** to import published content. Use **Export ZIP / Import** to transfer unpublished work.
- To view the project, open its shared URL and enter a password if requested.
- If this PC already has a local copy, use **共有の最新版を確認** to compare and apply the shared version, or get a separate copy. Open in the local list does not itself retrieve the shared version.

---

## 13. What happens on re-publish

★ Important: **publishing the same slug a second time fully overwrites the server-side project.**

| Item | Behaviour |
| --- | --- |
| `projects` row | display_name / anatomy_palette / meta updated |
| **Viewer password** | **Always** overwritten with the new value |
| **Admin password** | Overwritten if the field is non-empty; otherwise unchanged |
| **sections** table | Wiped and re-inserted |
| **rois** table | **Wiped and re-inserted** (any ROIs added by recipients are gone) |
| **Storage `<slug>/...`** | Same path: upserted; new path: added; **old paths remain (orphans)** |

Caveats:

- ROIs added by recipients via the share URL are **lost on re-publish**
- Existing 12 h session tokens stay valid even after a password change
- Storage orphans accumulate and eat into your Supabase quota (cleanup is a future task)

---

## 14. Cross-PC import (`?import=<slug>`)

When you `Open (master)` a server-only project from another PC / browser profile, the URL switches to `viewer/index.html?import=<slug>` and the first open prompts for the master password.

| Step | Action |
| --- | --- |
| 1 | Click `Open (master)` on the manager page |
| 2 | Viewer loads at `?import=<slug>` |
| 3 | Master password modal — the same password that unlocks the manager. Skipped when it is already cached |
| 4 | Sources download from Storage into IndexedDB. **parquet is the exception: it is read straight from Storage** (hundreds of MB in IndexedDB blows the quota) |
| 5 | The master view boots normally |
| 6 | An imported project has no share passwords yet, so the first edit turns the sync indicator into **🔑 共有パスワード未設定**. Click it, set viewer / admin in `Publish to share`, and auto-publish resumes |

> Re-publishing an imported project does not recreate the sections server-side (they are matched by `client_id`), so ROIs drawn by recipients survive.
>
> If local blobs are lost (browser eviction, a quota rollback), a published project **re-fetches them from Storage on demand**. "The share view works but master is blank" can no longer happen.

> The recommended workflow for one operator across multiple PCs: publish from PC A, `?import=` on PC B and continue editing, auto-publish, `?import=` on PC C, and so on.

---

## 15. IndexedDB persistence reliability

### Choose whether to create recovery drafts

Use **回復・設定** (Recovery and settings) near Help at the top of the manager or master viewer to review and restore drafts or change automatic creation. This entry is available even with zero drafts. Select **自動作成する** (create automatically, the default) or **自動作成しない** (do not create). This browser-wide setting applies to all local projects and persists after reload; it is not shared with viewers or other browsers.

The recovery notification stays hidden during normal use. A dismissible notification appears in the bottom-right corner only for a new recovery item, a save conflict, or a failure to read recovery information. Conflicts with automatic creation off also notify you that the edit was not backed up. Dismissing a notification does not delete drafts; they remain accessible through **回復・設定**. Returning to the tab without reloading does not repeat the same notification, but an updated item or a new save conflict does. Reloading the page notifies you again if unresolved drafts remain.

Normal updates do not create a new draft every time. Recovery preserves conflicting edits and recoverable snapshots from ended tabs. A closed tab's snapshot proven to match a successful save, with no extra unsaved originals, is not listed as a duplicate. Legacy or uncertain snapshots remain available.

When automatic creation is off, future save conflicts and editing sessions do not produce recovery copies. Conflicting edits remain unsaved and cannot be recovered through this feature after the tab closes. Normal saving, publication, conflict prevention and protection of originals in active tabs continue. Existing drafts are not deleted by the preference change: use **別コピーとして復元** to restore an independent project without a share link, or **下書き・保持を破棄** to discard one after reviewing it. A recovery draft does not indicate that a share update has completed.

### Save protection

After we observed a "Section 2 silently disappeared from IDB" event, the save path (queueSave / _flushSave) now has three layers of defence.

| Layer | Detail |
| --- | --- |
| **Loud failure** | An IDB put failure (QuotaExceeded etc.) is no longer just `console.warn`-ed — a red error banner appears in the header, and the sync indicator turns `error`. |
| **Verify after write** | Each put is followed by a `getProject(id)` read-back that confirms section count + the relevant displayName persisted. Mismatches surface via `_showSaveError`. |
| **Quota monitoring** | `navigator.storage.estimate()` is polled proactively — at >80 % usage a warning toast appears. `navigator.storage.persist()` is requested so the OS doesn't silently evict the store. |
| **3-retry exp backoff** | Put operations retry up to 3 times (200 ms → 400 ms → 800 ms). Permanent failure surfaces the same red banner. |
| **beforeunload warning** | Closing the tab while there are unsaved changes / sync errors triggers a confirmation dialog. |

---

## 16. Upload progress / large files

Already implemented:

- **Parallel uploads** (concurrency = 4)
- **Auto retry** (up to 3 times per file, backoff 800 ms → 1.6 s → 3.2 s)
- **Progress modal** with percentage, files done, MB done, progress bar

Tips for large (~1.5 GB) projects:

- Per section, expect MSI xlsx around 50–500 MB and HE TIFF around 50–300 MB
- A project total over 1 GB blows past the Supabase Free tier — consider **Pro (100 GB)**
- Publish from a stable network if uploading large files

---

## 17. Storage capacity

| Plan | Storage | Bandwidth | Monthly |
| --- | --- | --- | --- |
| Free | 1 GB | 5 GB / month | $0 |
| **Pro** | **100 GB** | **250 GB / month** | **$25** |

Per-file size cap defaults to 50 MB on both plans, raisable to 5 GB from the dashboard settings.

> **This app assumes a 500 MB per-file cap** (`STORAGE_FILE_LIMIT_MB`). Waters `.raw` archives are kept whole, and the 50 MB default will not hold a larger acquisition. Set Supabase Dashboard → Storage → Settings → Upload file size limit to 500 MB. Both the over-quota message and the `.raw` wizard's pre-publish warning read this value.

> A 1.5 GB project pretty much requires Pro. The Free tier will hit both storage and bandwidth limits on the very first publish.

---

## 18. Troubleshooting

| Symptom | Action |
| --- | --- |
| Publish errors mid-upload | Progress modal closes and an alert appears. Inspect failed PUTs in DevTools' Network tab and retry |
| `new row violates row-level security policy` | Re-run the storage policies in `share_locks.sql` (see `supabase/README.md`) |
| Storage quota filling up with orphans | Manually delete `<slug>/<oldSectionId>/` from the Supabase Storage dashboard |
| Accidentally published over an existing slug | No undo — be careful with names |
| Forgot the password | In the Supabase SQL Editor, run `select set_project_password('<slug>', 'admin', '<new>');` |
| `サーバから一覧取得` returns 0 rows | The admin pw matches no projects yet (none published, or a different admin pw was used) |

---

## 19. MRM library manager (mrm.html)

An **admin-only page** for managing compounds, transitions and usage history in one place. Open it from the **"MRM管理"** button on the dashboard (`/`) — **an admin password is required**.

### 19-1. What you can do
- Add / edit / delete compounds (`+ 化合物`) and transitions (`+ トランジション`). Manage tags (categories), polarity, serial number, intensity notes, role (quantify/confirm) and the recommended ★ flag.
- Select rows in the viewer's Method (MRM) table and click **"選択を管理へ登録"** to register them into this library straight from measurement results (with tags / role / sample types).
- Export selected transitions to a **`.exp`** file (substituted into a Waters template).

#### Find measured projects by MRM conditions

**`📁 Measured projects`** compares the registered **Precursor / Fragment (Product) / CE / CV** against numerical metadata saved with measured project layers. Compound names and Memo are not matching criteria, so name variants do not prevent a match. All four values must match exactly; no rounding or tolerance is applied.

- **Compound header button:** search all registered MRM conditions and show which conditions matched each project.
- **Individual MRM row button:** search only that row. Conditions with the same mass pair but different CE/CV remain distinct.
- **Matching projects:** the four values and recorded polarity agree. Missing or unrecognised polarity appears separately under **Polarity unconfirmed**; known opposite polarity is excluded.
- Registered conditions missing any of the four values are skipped with a count. Measured layers with missing or invalid numerical metadata are also excluded.

The result establishes a **measurement-condition match**, not compound identity: different compounds can share MRM conditions. This search is independent of manually recorded usage history. Offline mode searches projects saved on this computer.

### 19-2. The two shelves — validated library / used-before archive

The list is split into **two independent shelves**, selected by the tabs at the top of the screen. Only one is on screen at a time, so they never get mixed together.

| Shelf | Meaning | How to use it |
|---|---|---|
| **検証済みライブラリ** (validated library) | Confirmed with a standard, or measured cleanly on a section. **Usable as-is.** | This is the normal view. `.exp` export comes from here. |
| **使用実績アーカイブ** (used-before archive) | **Used at least once, but never optimised.** CE/CV are provisional. | A record for answering "has anyone tried this before?". Always re-validate before use. |

**The archive is not a dumping ground — it is a waiting room for validation.** Once a compound has been validated, move it across with the **`↑ 本登録へ昇格`** (promote) button; tags, transitions and usage history all travel with it. To demote something out of the validated library, use **`→ アーカイブ`**.

> **The shelf and the check level (標準品✓ / 文献 / 未確認) are different things.** The shelf says *which list* a compound belongs in; the check level says *how well supported* it is.
> Past bulk imports registered compounds without ever setting a check level, so **the check levels on existing entries do not reflect reality**. The shelf split deliberately does NOT use that value, which is why the existing list is preserved exactly as it was. Tidy up check levels by hand as needed.

### 19-3. Registering previously-used MRMs into the archive (実測棚卸し / stock-take)

The **`実測棚卸し`** toolbar button finds **every compound actually measured across all projects that is not yet in the MRM library**.

1. Open `実測棚卸し` to list the unprocessed compounds (Precursor / CE / CV are pre-filled where they can be determined).
2. Use **`🔬 表示`** on any row to **preview the measured image right there** (signal overlaid on the tissue background), so you can judge before deciding.
   - In the preview's Method (MRM) table the **row being evaluated is amber** (`評価対象`), and the list scrolls to it automatically.
   - Any other unprocessed compounds in the same project are marked **`要評価`** in lighter amber, so opening one preview shows everything worth looking at in that section.
   - The 測定PJ picker shows how many others can be evaluated in each project (e.g. `… — 他に未評価 3 件`).
   - If the requested layer is not in that project, a notice says so — switch to another 測定PJ.
3. Tick the ones worth keeping, and optionally set tags and a check level.
4. **`登録先`** (destination) defaults to **使用実績アーカイブ**. Click **`選択を登録`**.
5. Use **`選択を無視`** for ones you never want to see again — that decision is remembered and they stop appearing.

> **A compound that is already registered never moves shelf when re-registered from the stock-take.** Entries in the validated library cannot be accidentally demoted into the archive.

### 19-4. Register MRMs in bulk — type into the grid, paste, or import an Excel file

The toolbar's **`一括登録`** (bulk register) button opens a dialog with two tabs: **表に入力 / 貼り付け** (grid / paste) and **Excel ファイル** (Excel file).

#### Grid / paste

The grid is **editable like a spreadsheet**. Columns, left to right: **compound name / Precursor / Product / CV / CE / Memo / tag / polarity / check level / destination shelf**.

To bring rows over from Excel, **select the range, copy, and paste onto the first cell you want it in**. A multi-cell paste spills right and down, and **rows are added automatically** when there are not enough.

```
CompoundName	Precursor	Product	CV	CE	Memo	Tags
NAD-POS	664.1	428	20	26	Standard run	Cofactor
NADH	666.1	649	20	17	Remeasurement planned	Cofactor
```

- The **4th column is CV (cone voltage) and the 5th is CE (collision energy)**. **Check which column each number landed in** — both are small integers, so a swap still looks plausible.
- If you **paste a header row along with the data, the columns are mapped by name**, so `CE` before `CV` still lands correctly. Aliases such as `Compound` / `Q1` / `Q3` / `タグ` are understood too.
- Memo headers can be `Memo`, `Note`, or `メモ`. **Include the header row when pasting an existing table without a Memo column**, so tags are mapped to their own column.
- Pasting onto a cell partway across (e.g. the `CV` column) spills rightward from there. Without headers, the current column order applies: the **6th column is Memo and the 7th is tag**.
- Besides tabs, commas and runs of two or more spaces work as separators. Blank lines do not become rows.
- **Polarity, tag, check level and destination shelf are set per row.** NEG and POS, Amino acid and Lipid, validated and archived entries can all be registered together in one go.
- Polarity **`— 自動`** infers from `NEG` / `POS` in the compound name (`NAD-POS` → `+`).
- Tags are **comma-separated** (`Amino acid, Lipid`). They are not split on spaces, so a two-word tag like `Amino acid` stays intact.
- **Memo is optional** and is saved for each MRM condition. It appears in the registered table's **Memo column immediately after CV**. Different conditions for the same compound retain separate memos. When the same condition is registered again, a nonblank Memo updates that condition's memo and a blank cell preserves it. You can also change it through that row's Edit button.
- Fill in the **一括設定** (bulk settings) row and press **`全行に適用`** to overwrite every row at once. Fields left on "そのまま" (leave as-is) are not touched.
- Rows missing a compound name or any m/z are **shown in red and skipped**. Empty rows are ignored, so there is no need to delete them.
- Press **`登録する`** to register.

> For a compound that is already registered the **tags are merged** (not replaced), and its **★ recommended flag, role (quantifier/qualifier), and intensity note are left alone**. An existing polarity also wins over the inferred one. A nonblank Memo updates the matching MRM condition's memo. The shared compound note is labelled **Compound note** above the table and can be changed through the compound's Edit button. Entering the same rows again never creates duplicates.
>
> **The check level defaults to "leave unchanged"**, so an existing 標準品✓ is never quietly written back to 未確認. It is only overwritten when you pick a level explicitly.
>
> **The destination shelf applies only to newly created compounds.**

#### Excel file

You can import an existing MRM list (xlsx) sheet by sheet. Use **`ファイルを選択…`** on the `Excel ファイル` tab:

1. Pick a `.xlsx` / `.xls` file.
2. The whole sheet is parsed automatically, detecting **blocks that have a category title plus a `CompoundName / Precursor / Product / CV / CE` header row**.
   - **Multiple blocks laid out vertically and horizontally** (e.g. several lanes side by side) are all detected.
   - Columns are matched **by header name**, so a **swapped CV/CE order is read correctly**.
   - Each title (e.g. `Amino acid`, `13C6-Glucose`) becomes a **tag (category)**.
   - **Polarity** is taken from a `+ / −` marker next to the title, or inferred from `NEG` / `POS` in the compound name.
3. In the **preview**, review/adjust which blocks to import, the tag names, and polarity (— = infer from name / + / −).
4. Below the preview, choose the **`登録先`** (destination shelf) and **`確認レベル`** (check level).
5. Click **`取り込み実行`** to bulk-register.

> **Idempotent (safe to re-run)**: existing compounds are updated and identical transitions (same precursor / product / CE / CV) are skipped, so repeating an import never creates duplicates.
>
> **The destination applies only to newly created compounds.** Already-registered compounds keep their current shelf, so re-importing with the wrong destination selected can never sweep the validated library into the archive.
>
> The import writes to the production Supabase. For the first run, verify the result with a **small test file** before importing the full list.
>
> **Unlike the paste route, an Excel import *replaces* an existing compound's tags**, and re-importing a transition that is already there **also clears its ★ recommended flag, role, intensity note and note**. To top up a library that is already in use with a few rows, prefer **paste**.

### 19-5. `.exp` export and what the AI (Custom GPT) can see

**Edit an existing `.exp`**: use **`.exp を開いて編集`** to edit compound names, Precursor, Product, CV and CE. **`選択したMRMを .exp 保存`** downloads only checked rows in their original order. Partial export requires a supported layout with known fields and fixed dwell values; unsupported layouts show a reason and block the download. The minimal generated layout recalculates the selected rows' scan-time sum only when the original sum matches exactly. The supported MassLynx section layout preserves the original timing settings. Local import and partial export were verified with a supplied real file; loading the output in MassLynx or on the instrument remains unverified. Check the timing settings in MassLynx after export. Selecting all rows retains the source-preserving export. Working files and database methods save all rows and checkbox selections. Adding, deleting or reordering rows in the working table and multiple functions remain unsupported. Online registration and method storage require `supabase/mrm_exp_import.sql`; see [the detailed guide (Japanese)](docs/EXP_EDITOR.md).

**`.exp` export**: you can select and export from either shelf (that is how you go and test an archived MRM). If any archived entries are included, a **confirmation listing the count and compound names** appears first. A selection of validated entries only exports without any prompt, exactly as before.

**AI connector (Custom GPT)**: by default it **only sees the validated library**.

- MRM search does not return archived entries unless explicitly asked; when it does, they always carry their unvalidated status.
- `.exp` generation draws **only from the validated library**. If asked for a compound that exists only in the archive, it reports **"registered but unvalidated, so excluded"** rather than "not found" — telling a model "not found" invites it to substitute another compound or invent CE/CV.

So no matter how much goes into the archive, **the AI will never write unoptimised CE/CV into an instrument file**.

<!-- GUIDED_HELP_START -->

## Step-by-step guide with actual screenshots

[Open guided Help](help.html?role=master&lang=en&mode=online)

The MSI examples use one measured mouse-brain dataset, shown as rendered figures and actual application screenshots. Other interface screenshots use synthetic demonstration data. See the source and display settings beside each figure.

### Getting started

Open a project and identify its sections, molecules and ROIs. This guide distinguishes comparisons and actual application screenshots using measured brain data from operation screenshots using synthetic data.

1. **Open your workspace** — Authors open a local project from Projects. For a shared URL, enter the viewing password when requested.
2. **Choose a section and molecule** — Select a section on the left and use Method / Compound to choose the acquisition method and molecule. Main view shows the selected section. In this measured-data screenshot, Method at the lower left lists Malate-1 and Glutamate.
3. **Inspect the image** — Zoom and pan to inspect the distribution. Toggle HE / IF / MSI layers and adjust opacity to compare them.
4. **Continue with a task** — Choose a chapter or search for a feature. The results and saving tabs explain numerical effects and persistence.

![Actual Viewer with measured brain data: Method at the lower left lists Malate-1 and Glutamate; Range and Smoothing are above the main image.](docs/help/images/brain-viewer.png)

Actual application screenshot: source data loaded in an isolated local workspace with two molecules. Shared data was not changed.

**Effect on results**

Colour appearance is separate from measured values. Range, colour map, Median and Linear adjust the display. ROI results use source data.

**Save and share**

Local edits are stored in this browser. Use Export ZIP or Publish to transfer work to another computer.

Shared viewer and administrator permissions differ. Help cannot enable editing operations that your account cannot use.

### Manage projects

Create and organise projects, distinguish local and server copies, and check storage status.

1. **Create a project** — Choose New project in Projects, enter a name and description, then open the Viewer.
2. **Organise the list** — Create folders and move projects. Local / Server badges distinguish storage locations. An unpublished project's save status reads このPCのみ・未公開 (This PC only, unpublished).
3. **Open the required copy** — Use Open to edit local data. On another PC, first retrieve the server list and choose Open (master) to import the published content. For viewing, open the shared URL.
4. **Check the shared version** — For a local project linked to a share, choose 共有の最新版を確認 (Check the latest shared version) and compare this PC's publication revision and section count with the server. Choose このプロジェクトに反映 (Apply to this project) or 別コピーで取得 (Get a separate copy). If local changes are unpublished or a publish result is unresolved, only the separate-copy option is available.
5. **Back up before deleting** — Save an Export ZIP and read the deletion confirmation. Removing a local project and deleting server data are separate operations.

![Projects list with creation and MRM management controls](docs/help/images/projects-en.png)

Project manager

**Effect on results**

Folders and names do not change measurements. Local copies on different computers are independent.

**Save and share**

When a storage conflict appears, review reload or recovery draft options before continuing. Automatic recovery drafts are optional.

Export ZIP backups regularly to another location in case browser storage is cleared or a device fails.

A successful application updates the same local project and retains its previous version as a separate Projects entry named サーバー版取り込み前 ... (Before server import). This backup is detached from the share and is created even when automatic recovery drafts are OFF.

In the online app, select Review unpublished changes in Projects or Unpublished changes in the master viewer. The list identifies the section, item and how it differs from the published version. If a save omits an existing group alignment, the warning identifies the affected section, image layer and coordinate group.

Application stops without replacing the existing project if a source or ROI cannot be retrieved, another tab changes the local record, or the server publication revision changes during retrieval. Signing in with the same Google account does not automatically synchronise local projects between PCs or browsers.

### Import sections and data

Register HE / IF images and numerical MSI data in the matching section.

1. **Prepare the section** — Add a section and check its name and order. Authors can rename sections and compounds.
2. **Select HE / IF images** — Import images into their section. Use Align after import to register them with MSI.
3. **Check MSI columns and format** — For numerical xlsx / txt / CSV data, select X, Y and signal columns. Waters .raw requires a supported conversion environment.
4. **Review the result** — Check Method / Compound, orientation and MSI pixel size. For Parquet additions or replacements, review the listed sections and compounds.

![ZIP restoration review dialog](docs/help/images/import-en.png)

Review restoration of a project with source data

**Effect on results**

Ratios and ROI quantification require source numerical data. Signal values cannot be recovered from a coloured MSI image alone.

Preserve source coordinates and row correspondence. Do not assume incompatible acquisitions represent the same pixels.

**Save and share**

After import, save the local project and export a ZIP containing numerical sources and images.

### Compare sections and molecules

Use Free / Compound modes, section visibility and layers to compare images consistently.

1. **Choose a View mode** — Free lets each section show a different compound. Compound aligns the selected compound across sections. The example below switches between Malate-1 and Glutamate in the same section.
2. **Choose visible sections** — Use section visibility to keep the relevant sections. Hidden sections are not deleted and can be shown again.
3. **Combine layers** — Toggle HE / IF / MSI and use layer settings for opacity, Grayscale and Apply opacity. A TIC background may be used when HE is absent.
4. **Check orientation and scale** — Inspect zoom, pan, Rotation and the scale bar. Authors can change a section's Flip H / V.
5. **Explore series in the KMD plot** — Choose KMD in ANALYSIS and select CH₂, H₂ or O. Click a point to display its molecule; drag a rectangle to filter the Method table. Use Overlay for a series, and clear the filter with ⟲ or KMD selection in the Method table.

#### Switch molecules to compare signal distributions

Select Malate-1 and Glutamate in the Method molecule list. Different molecules can show different distributions within the same section.

**Malate-1**

MRM 133.101 → 115

![Measured Malate-1 signals in the brain section: HotMetal, None, Range 0–448,206.855.](docs/help/images/brain-malate.png)

Malate-1: re-rendered from the registered source

**Display range: 0 - 448,206.855 Signal intensity**

**Glutamate**

MRM 146 → 102

![Measured Glutamate signals in the same brain section: HotMetal, None, Range 0–1,116,827.345.](docs/help/images/brain-glutamate.png)

Glutamate: re-rendered from the registered source

**Display range: 0 - 1,116,827.345 Signal intensity**

> HotMetal / Smoothing: None / Each molecule uses a Range from 0 to the 99.5th percentile of its original signals. Background exclusion is off.

> Colour represents signal intensity. Each image has a different upper limit, so matching colours across these images do not imply matching signal intensities or concentrations.

**Source and settings**: 261030_Hirabayashi_13C_Brain / Ctrl(+/+)_13C_A. These images are re-rendered from the same registered source section. Registered pixel size: 30 × 30 µm.

![Actual non-target table and KMD panel showing 12 synthetic molecules in two CH₂ series](docs/help/images/kmd-en.png)

ANALYSIS KMD plot: units, series list, overlay and reset

**Effect on results**

Layer visibility, opacity, zoom and section visibility do not change source signals. Check the export dialog for whether hidden sections are included.

KMD plots Kendrick mass defect calculated from m/z, using precursor mass for MRM. Entries without m/z are counted and excluded. This is separate from X / Y ratios and does not change source signals or ROI statistics.

The non-target table displays m/z, Adduct, Formula, Mean and Max. Search, m/z bounds and column headings filter or sort candidates. Use Build TIC and statistics when Mean has not been calculated. Per-source TIC and the display-only TIC backdrop serve different purposes.

**Save and share**

Persistence depends on the setting and your permissions. Temporary display changes in a shared view do not change the published source data.

KMD selection, Method filtering and series overlays are temporary. They do not add ratio definitions or saved overlays to the project. Switching projects clears the selection.

### Adjust colour, Range and smoothing

Make distributions easier to inspect with display-only adjustments. Median and Linear each have levels 1–10.

1. **Choose style and colour** — Choose MSI style and colour map. Physical aspect display uses the specified MSI pixel size. Hide background (Otsu) and outlier clipping can also adjust the display.
2. **Set the Range** — Adjust the displayed intensity range. Same uses a common scale; Individual adapts to each image. For the Malate-1 example below, enter a lower bound of 0 and an upper bound of 448206.855. Review the upper bound when bright regions reach the maximum colour.
3. **Choose smoothing and strength** — None disables smoothing. Median is a display filter using neighbourhood medians. Linear ranges from nearly un-interpolated at 1 to the original Linear appearance at 10.
4. **Inspect the ROI display** — ROI-only display focuses on visible ROIs. Its automatic Range uses the displayed ROI area, so brightness may differ from the full image.

#### Lower the Range upper limit to reveal weaker signals

Only the Range changes between these Malate-1 images. Entering an upper limit of 448206.855 changes how the signals map to colours.

**Upper limit covering all measurements**

Upper limit = maximum original signal

![Malate-1 with the Range upper limit set to the maximum original signal, 1,026,290.](docs/help/images/brain-range-max.png)

Range 0–1,026,290: re-rendered from the source

**Display range: 0 - 1,026,290 Signal intensity**

**Example revealing weaker signals**

Upper limit = 99.5th percentile of original signals

![Measured Malate-1 signals in the brain section: HotMetal, None, Range 0–448,206.855.](docs/help/images/brain-malate.png)

Malate-1: re-rendered from the registered source

**Display range: 0 - 448,206.855 Signal intensity**

> Source data and ROI statistics are unchanged. In the lower-limit image, 182 measurements above the limit use the maximum colour. A brighter appearance does not mean the measured signals increased.

> The 99.5th percentile was calculated from the source for this example; this is not an automatic-setting button. Colour map, magnification and Smoothing: None are identical.

**Source and settings**: 261030_Hirabayashi_13C_Brain / Ctrl(+/+)_13C_A. These images are re-rendered from the same registered source section. Registered pixel size: 30 × 30 µm.

#### Compare smoothness and detail in the same enlarged area

Choose a Smoothing method and adjust its strength slider. These comparisons use the same enlarged area and the same Range.

**None**

No interpolation or median filtering

![The 90 × 75-pixel Malate-1 comparison area enlarged without smoothing.](docs/help/images/brain-detail-none.png)

None: enlarged re-rendering of the same area

**Display range: 0 - 448,206.855 Signal intensity**

##### Display to compare

**Linear 10 / 10**

Linear interpolates colours between pixels. Level 1 is close to no interpolation; level 10 matches the original Linear strength.

**Linear 10 / 10**

Maximum interpolation, matching the original Linear

![The same Malate-1 area displayed with Linear 10 / 10.](docs/help/images/brain-detail-linear.png)

Linear 10 / 10: display-only interpolation

**Display range: 0 - 448,206.855 Signal intensity**

**Median 3 / 10**

Median uses the median of neighbouring display values. This example is level 3 / 10, a 7 × 7 window. Small spots and thin structures can change, so compare with None when choosing the strength.

**Median 3 / 10**

Display using the median of a 7 × 7 neighbourhood

![The same Malate-1 area displayed with Median 3 / 10, a 7 × 7 neighbourhood.](docs/help/images/brain-detail-median.png)

Median 3 / 10: display-only filtering

**Display range: 0 - 448,206.855 Signal intensity**

> Source data and ROI statistics do not change. Stronger smoothing may make thin structures harder to see.

> HotMetal, Range 0–448,206.855. Each enlarged image covers the same 90 × 75 source-pixel area.

**Locate the enlarged area**

![Whole brain section with the area enlarged for the Smoothing comparison marked.](docs/help/images/brain-detail-locator.png)

Enlarged area: marked on a source-data re-rendering

**Source and settings**: 261030_Hirabayashi_13C_Brain / Ctrl(+/+)_13C_A. These images are re-rendered from the same registered source section. Registered pixel size: 30 × 30 µm.

**Effect on results**

Median, Linear, Range, colour map and physical aspect do not alter source data or ROI statistics. Quantification uses unsmoothed numerical values.

Median levels select display smoothness. The same number in another instrument or application does not imply identical processing.

Automatic Range changes in ROI-only display do not change ROI geometry or its source measurements.

Hide background (Otsu) classifies background from the TIC histogram. Adjust its threshold in ANALYSIS and apply to all sections when needed. It does not change source intensities, coordinates, ROI quantification or numerical outputs.

**Save and share**

Author display settings are carried by project saving, ZIP and publication. Shared colour, Median / Linear and physical aspect preferences are personal to this tab. Every project opening starts Range with Maximum and Same. Viewer and Admin preferences are separate. The published source remains unchanged.

Range lasts while a project is open; reopening starts with Maximum and Same. Record the bounds and Same / Individual mode when comparisons require fixed conditions.

### Display a ratio (X / Y)

Create a ratio image from two molecules in the same section, for example oxidised / non-oxidised molecules or any other X / Y pair.

1. **Open Ratio** — Open Ratio in a project containing numerical sources. Existing definitions can be selected from the list.
2. **Select molecules X and Y** — Choose X and Y for each section and name the ratio. This example uses X = Malate-1 and Y = Glutamate. Search to narrow candidates; distinguish identical names by file, column and acquisition conditions. For different files, confirm matching coordinate units and origin.
3. **Review the denominator threshold** — The default denominator threshold is 0. Y at or below the threshold, missing values and negative signals do not produce valid ratios. Invalid positions are excluded, not replaced with zero.
4. **Display and compare the ratio** — Use Save and display to inspect the ratio image and ROI statistics. ROI summary CSV saves metrics; measurement-point CSV saves per-position values, validity and exclusion reasons.

#### Including weak denominator signals changes the ratio image

In Ratio, select Malate-1 for X and Glutamate for Y. This example divides original signals X by Y at matching measurement positions in the same RAW file and function 1.

**Denominator threshold: 0**

Include positions with Glutamate > 0

![Malate-1 / Glutamate signal ratio, denominator threshold 0, Range 0–1.5. Invalid positions are gray in this comparison image.](docs/help/images/brain-ratio-zero.png)

Threshold 0: re-rendered signal ratios from source values

**Display range: 0 - 1.5 Signal ratio**

Valid: 35,267 / 36,354 positions (97.0%)

**Denominator threshold: 10,000**

Include positions with Glutamate > 10,000

![Malate-1 / Glutamate signal ratio with illustrative denominator threshold 10,000 and Range 0–1.5. Invalid positions are gray in this comparison image.](docs/help/images/brain-ratio-threshold.png)

Threshold 10,000: re-rendered signal ratios from source values

**Display range: 0 - 1.5 Signal ratio**

Valid: 23,512 / 36,354 positions (64.7%)

> In these comparison images, invalid positions are shown in gray. These are explanatory re-renderings; the actual Viewer background depends on its display settings. Both use HotMetal, Range 0–1.5, None and no Otsu.

> 10,000 is an arbitrary setting for the demonstration, not a detection limit or recommended threshold. A denominator of zero or at or below the threshold is excluded from the ratio display and statistics, not replaced with zero. The thresholds 0 and 10,000 exclude 1,087 and 12,842 positions, respectively.

> Ratios above the display limit of 1.5 use the maximum colour: 8,715 positions at threshold 0 and 99 at threshold 10,000. Changing the display Range does not change calculated ratios.

> This is a measured-signal ratio. The image alone does not establish a concentration ratio or biological difference. The denominator threshold changes valid positions and ratio statistics, but not the source or original single-molecule ROI statistics.

**Source and settings**: 261030_Hirabayashi_13C_Brain / Ctrl(+/+)_13C_A. These images are re-rendered from the same registered source section. Registered pixel size: 30 × 30 µm.

![Actual ratio settings with measured source data: controls for X = Malate-1, Y = Glutamate and the denominator threshold.](docs/help/images/brain-ratio-settings.png)

Actual application screenshot: configure a signal ratio from the same acquisition file

**Effect on results**

Ratios use corresponding source values, not rendered colours or images processed with Median / Linear. X = 0 with Y above the threshold is a valid zero.

ROI total-signal ratio = sum of X / sum of Y over the same valid positions. Mean of individual ratios averages each X / Y; median of individual ratios takes their median. These are different metrics.

Example: X = 2, 8 and Y = 1, 2 gives a total-signal ratio of 10 / 3 ≈ 3.33, while the mean of individual ratios is (2 + 4) / 2 = 3.

Interpret results with valid count, valid fraction, exclusion reasons and denominator threshold. Original molecule ROI statistics and ratio ROI statistics are separate results.

**Save and share**

Author ratio definitions are included in the project, ZIP and publication. They record X / Y and the denominator threshold without rewriting source signals.

Ratio edits by shared viewers and shared administrators are personal to this tab. They survive reloads in the same tab and are lost when the tab closes. Published definitions and other viewers’ settings remain unchanged.

Save ratio ROI results using the dedicated output. Record the metrics and conditions alongside ratio images or PPT reports.

### Align HE / IF with MSI

Use Align to register matching tissue positions and inspect their overlay.

1. **Open Align for a section** — Select the section and open Align. Choose HE / IF, Source and the comparison MSI.
2. **Adjust scale and position** — Check MSI pixel size, then use manual translation, rotation and scale controls for an initial match.
3. **Use landmarks or automatic alignment** — Landmarks pair corresponding positions in the two images. Review silhouette-based automatic alignment visually before accepting it.
4. **Review the overlay and save** — Use the overlay and MSI opacity to inspect registration. Save accepts the change; Cancel discards the current adjustment.

![HE and MSI Align dialog](docs/help/images/align-en.png)

Review images, scale and landmarks

**Effect on results**

Alignment defines coordinate correspondence; it does not rewrite MSI signals. ROI geometry retains its coordinate reference.

**Save and share**

Author Save writes to the project. In shared views, check required write permissions and locks. Cancel does not commit the adjustment.

### Draw and quantify ROIs

Draw regions of interest and quantify their source signals. Keep ratio statistics distinct from single-molecule results.

1. **Check ROI and editing access** — Check ROI names, colours and visibility. Acquire the required write lock before drawing or deleting in a shared view.
2. **Draw the region** — Choose ROI drawing and outline the region. When extending the same ROI to another section, verify that section's geometry.
3. **Review visibility and scope** — Use ROI visibility and ROI-only display to inspect the intended area. Confirm the target ROI before deleting.
4. **Review and export results** — Review source-signal results. For a ratio, also inspect the metric, valid count, exclusion reasons and denominator threshold.

#### Read ROI statistics from original measurements

Two temporary ROIs of equal size, A and B, mark the example locations. These illustrative ROIs were not saved to the source, project or shared data.

**Malate-1 with temporary ROIs**

None / Each ROI: 30 × 25 pixels

![Measured Malate-1 signals with temporary ROI A and B outlines and labels. Each covers 30 × 25 pixels and 750 measurements.](docs/help/images/brain-roi.png)

Temporary ROI A and B: illustrative outlines on a source-data re-rendering

**Display range: 0 - 448,206.855 Signal intensity**

ROI A and B are illustrative labels, not anatomical region names.

**Original Malate-1 signal statistics**

| Temporary ROI | Measurement count | Mean signal |
| --- | --- | --- |
| ROI A | 750 | 307,293.13 |
| ROI B | 750 | 177,911.67 |

> Range, Linear and Median leave these selected measurements and source signals unchanged. Statistics use original measurements inside the ROI, not image colours.

> Ratio ROI statistics use only valid positions meeting the denominator condition. Distinguish them from single-molecule ROI statistics and check metric names such as total-signal ratio and mean of individual ratios.

**Source and settings**: 261030_Hirabayashi_13C_Brain / Ctrl(+/+)_13C_A. These images are re-rendered from the same registered source section. Registered pixel size: 30 × 30 µm.

**Effect on results**

ROI quantification uses source numerical data. Median / Linear, colour and Range do not change results.

A ratio's total-signal ratio differs from its mean of individual ratios. Consult the formulas in the Ratio chapter and compare like metrics.

**Save and share**

Author ROIs are saved with the project and ZIP. Shared ROI writes follow sharing permissions and locks. Hiding is not deletion.

ZIP keeps source data and ROI information separate. Save dedicated ratio results with names that identify the measurement conditions.

### Attach microscopy images to ROIs

Attach microscopy images to an ROI and inspect them alongside MSI.

1. **Open images for the ROI** — Open the ROI image controls and confirm the section and ROI. Multiple microscopy images can belong to one ROI.
2. **Add images and descriptions** — Select image files and enter titles or descriptions. Record position or magnification so readers can understand the correspondence.
3. **Compare with MSI** — Zoom into the microscopy image and compare it with ROI MSI. Check the selected molecule or ratio and display settings.
4. **Organise and save** — Organise image order and descriptions; confirm before deletion. When sharing, check that the published or exported result contains the images.

![ROI microscopy image manager](docs/help/images/microscope-en.png)

Microscopy images associated with an ROI

**Effect on results**

Microscopy images document the ROI. Attaching them does not change MSI source signals or ROI statistics.

**Save and share**

Images and descriptions are stored with their ROI and carried by ZIP and sharing. Editing follows local or shared permissions.

### Preview, overlays and PPT

Compare images in a grid, create multicolour molecule overlays and produce PPT reports.

1. **Open Preview** — Open Preview to view molecule or ratio images across sections. Before publishing, inspect the recipient's view.
2. **Match comparison settings** — Select sections and molecules, then check Range, Same / Individual, colour and ROI visibility.
3. **Overlay molecules** — Assign colours to multiple molecules in an overlay. Review brightness normalisation before comparing distributions. Multicolour ratio overlays are not supported.
4. **Create a PPT report** — PPT reports initially include every section independently. Choose output sections and assign comparisons to named groups. Each group shares an automatic Range per strictly matched molecule; independent sections use their own automatic Range. Viewer Same/Individual and manual Range do not determine report windows. Add, rename or delete groups, assign checked rows in bulk, or reset all assignments to independent. Unregistered molecules are omitted; registered load failures remain visible. Check group labels and raw ranges in the exported slides.

![Preview image grid](docs/help/images/preview-en.png)

Compare sections and molecules in a grid

![PPT report export settings](docs/help/images/report-en.png)

Review report export conditions

**Effect on results**

Overlay colours and brightness are display settings. Colour mixtures are not numerical ratios or source-signal statistics.

**Save and share**

PPT contains images captured at export time. Later project edits do not automatically update an existing PPT.

If a shared view uses personal settings, document those conditions in the report.

In supported sharing environments, overlays created by recipients are shared with users of the same URL. Published author overlays are read-only. Follow the on-screen notice if shared saving is unavailable.

### Save, ZIP, share and Memo

Choose browser saving, file backup or server publication according to your needs.

1. **Check Memo and save status** — Record conditions and observations in Memo and check storage status. このPCのみ・未公開 means browser-only, unpublished data; このPCに保存・公開待ち means saved on this PC and awaiting publication. Review any save error before closing the page.
2. **Back up with Export ZIP** — Use Export ZIP to save sources, ROIs, microscopy images and ratio definitions. ZIP export is independent of publication.
3. **Restore with Import** — Import the saved ZIP, review its contents and confirm restoration. A compatible app on another computer can restore it.
4. **Review and publish** — Authors use Publish to share after Preview. Verify completion and Sync status, then share the URL and required password.

![Viewer saving, ZIP and Memo controls](docs/help/images/save-en.png)

Backup and note controls

**Effect on results**

Saving, ZIP and publication do not replace source signals with display colours. Sources, ROI information and ratio definitions remain distinct.

**Save and share**

Local saving uses this browser; Export ZIP creates a file you save; Publish updates shared server content. These are separate destinations.

✓ 公開版 vN を保存済み identifies the publication revision saved as this PC's baseline. It does not guarantee that this copy matches the latest changes published from another PC. Use 共有の最新版を確認 to retrieve shared content.

Auto-publish sends local edits from a published project to its share. It stops when the shared revision conflicts or the baseline is unknown. Local saving alone does not resume publication; explicitly compare and republish. Review the effect on the share and monitor large uploads until completion.

Local data remains separate on each PC and browser, even with the same Google account. On another PC, import through the server list with Open (master), or open the shared URL for viewing. Transfer unpublished work with Export ZIP / Import.

Shared display settings and personal ratio changes do not save back to the published source. Shared ROI, alignment and overlay saves follow their permissions and locks. Shared-view Memo edits are temporary and discarded on reload.

### MRM library and .exp editing

Organise MRM transitions by compound and tag, and review acquisition history and .exp files.

1. **Open MRM management** — Open MRM management from Projects. Switch between the validated library and usage archive, then search and filter.
2. **Register transitions** — Add compounds, enter or paste table rows, or bulk import Excel. Check precursor / product, CE / CV, tags and provenance.
3. **Organise history and method sets** — Reconcile unregistered acquisition history. Save or load method sets and select transitions for output.
4. **Review and export .exp** — Export selected transitions using a template, or open an existing .exp for editing. Review changes and validation, then save a separate output file.

![MRM shelves, search, bulk entry and exp editing](docs/help/images/mrm-en.png)

MRM library

![The actual exp editor](docs/help/images/exp-en.png)

Review exp content and changes

**Effect on results**

Editing the MRM library does not rewrite imported MSI signals or ROI statistics. Acquisition method management and image analysis are separate operations.

**Save and share**

The offline library is local. For an online shared library, check the destination and permissions.

.exp output does not directly overwrite the source file. Review the saved file on the instrument side, including unsupported settings and validation messages.

### Troubleshooting and shortcuts

Diagnose display issues, missing sources, storage problems, sharing and offline startup.

1. **Check the current view** — If an image is missing, check the section, Method / Compound, layer toggles, Opacity, Range and ROI-only display.
2. **Check numerical sources** — If ratio or ROI calculations are unavailable, check source availability, X / Y correspondence and whether the denominator threshold excludes all positions.
3. **Check storage and permissions** — Read storage conflict, capacity and shared-lock messages. Preserve unsaved work with ZIP or recovery drafts before reloading.
4. **Retry with the recorded conditions** — In the Method table, ↑ / ↓ moves between molecules. During ROI drawing, Enter finishes and Esc cancels. For support, record build version, action, input format and error text.

![Projects list with creation and MRM management controls](docs/help/images/projects-en.png)

Project manager

**Effect on results**

Do not interpret an unavailable result as zero. Check missing values, denominator conditions and unsupported data, and distinguish them from valid measurements.

**Save and share**

Fully extract the offline ZIP and run START_OFFLINE.bat. Closing its window stops the local server. Browser data and ZIP backups are separate.

Print / PDF prints all chapters for the current audience and language. Click a screenshot to enlarge it.

<!-- GUIDED_HELP_END -->
