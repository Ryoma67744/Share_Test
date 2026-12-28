# DESI Data Share — Viewer's Guide

This guide is written for **users opening DESI Data Share via a share URL**.
Master-side operations (creating projects, registering layers, publishing, etc.) are out of scope here.

> For password-protected shared URLs, enter the **viewer password** supplied by the sender. Public links may open without a password.

---

## Table of Contents

1. [What you can do as a viewer](#1-what-you-can-do-as-a-viewer)
2. [Open the URL & enter the password](#2-open-the-url--enter-the-password)
3. [Screen layout](#3-screen-layout)
4. [Showing and adding ROIs](#4-showing-and-adding-rois)
5. [View modes: Free vs Compound](#5-view-modes-free-vs-compound)
6. [Method (MRM) and switching compounds](#6-method-mrm-and-switching-compounds)
7. [Range / Opacity / Rotation tweaks](#7-range--opacity--rotation-tweaks) / [Per-layer settings (gear ⚙)](#7-bis-per-layer-display-settings-gear-) / [MSI scale bar](#7-tris-msi-scale-bar)
8. [Editing the Memo](#8-editing-the-memo)
9. [Preview overlay (image grid)](#9-preview-overlay-image-grid)
10. [Export ZIP for local download](#10-export-zip-for-local-download)
10-report. [PowerPoint report](#powerpoint-report)
11. [What gets saved vs discarded](#11-what-gets-saved-vs-discarded)
12. [Keyboard shortcuts](#12-keyboard-shortcuts)

---

## 1. What you can do as a viewer

- Browse section images (HE / IF / MSI) layered per compound
- Switch and compare compounds (Free / Compound mode)
- Toggle existing ROIs on/off / **clip MSI to visible ROIs and adjust Range from their values** (ROI-only)
- Add new ROIs and delete existing ones — **only while holding the write lock** (one editor at a time)
- Compare mean intensity across sections × compounds in the ANALYSIS bar chart
- **Choose displayed sections freely** (organ groups, individual checkboxes and name search)
- Make **temporary** display adjustments (Range / Opacity / Rotation / Pan / Zoom)
- **Temporarily** edit the Memo
- Download the entire project as a ZIP

---

## 2. Open the URL & enter the password

1. Open the URL you received in your browser (e.g. `https://.../viewer/index.html#share=<slug>`)
2. The "共有プロジェクト" (Shared project) dialog appears — enter the **viewer password** that was shared with you
3. Click **Unlock** to load the project
4. A 🔒 **Share view** badge appears in the header and the editing-related buttons are hidden automatically

The session expires after **12 hours**. Closing the tab is fine — re-opening the URL with the same password logs you back in.

> Use **🔑 Admin** in the top bar and enter the publisher's **admin password** to unlock the additional Method (MRM) columns **CE / CV**. **Precursor / Fragment** are also visible with a regular viewer password.

### Initial view

Every project opening starts the main view and Preview with the entire image fitted inside its frame, without restoring earlier pan or zoom. When MRM data is available, Compound mode selects the first usable MRM in Method order. A share link that explicitly names an MRM takes precedence.

Manual Range bounds are cleared and automatic Maximum and Same scaling is used. Later pan, zoom and Range adjustments survive redraws and Preview open/close operations while the project remains open. Sources, ROIs, image registration, saved rotations/flips and physical calibration are retained.

---

## 3. Screen layout

<div style="border:1px solid #475569;border-radius:6px;overflow:hidden;font-size:11px;margin:10px 0;background:#fff;">
  <div style="background:#1e293b;color:#fff;padding:6px 10px;font-weight:600;letter-spacing:0.02em;">
    Top Bar &nbsp;—&nbsp; 🔒 Share view / Free / Compound / Export ZIP / PPTレポート / Help
  </div>
  <div style="display:grid;grid-template-columns:170px 1fr 220px;">
    <div style="background:#f8fafc;padding:8px;border-right:1px solid #cbd5e1;">
      <div style="font-weight:600;color:#0f172a;">ROI LIST</div>
      <ul style="margin:6px 0 0 1em;padding:0;color:#475569;font-size:11px;line-height:1.5;">
        <li>+ New (requires lock)</li>
        <li>Show toggle</li>
        <li>Per-row checkbox &amp; delete</li>
      </ul>
    </div>
    <div style="padding:8px;background:#fff;">
      <div style="font-weight:600;color:#0f172a;margin-bottom:4px;">Sections Grid</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;">
        <div style="border:1px solid #cbd5e1;padding:6px;border-radius:4px;background:#f8fafc;">
          <div style="font-weight:600;font-size:11px;">Section 1</div>
          <div style="color:#64748b;font-size:11px;">canvas (pan/zoom)</div>
          <div style="color:#64748b;font-size:11px;">thumbs (on/off)</div>
        </div>
        <div style="border:1px solid #cbd5e1;padding:6px;border-radius:4px;background:#f8fafc;">
          <div style="font-weight:600;font-size:11px;">Section 2</div>
          <div style="color:#64748b;font-size:11px;">canvas</div>
          <div style="color:#64748b;font-size:11px;">thumbs</div>
        </div>
        <div style="border:1px solid #cbd5e1;padding:6px;border-radius:4px;background:#f8fafc;">
          <div style="font-weight:600;font-size:11px;">Section 3</div>
          <div style="color:#64748b;font-size:11px;">canvas</div>
          <div style="color:#64748b;font-size:11px;">thumbs</div>
        </div>
      </div>
      <div style="margin-top:8px;padding:6px;border:1px dashed #cbd5e1;border-radius:4px;background:#fafafa;">
        <div style="font-weight:600;color:#0f172a;font-size:11px;">Method (MRM)</div>
        <div style="color:#64748b;font-size:11px;">Compound / Precursor / Product / CE / CV / Range</div>
      </div>
    </div>
    <div style="background:#f8fafc;padding:8px;border-left:1px solid #cbd5e1;">
      <div style="font-weight:600;color:#0f172a;">ANALYSIS</div>
      <ul style="margin:6px 0 8px 1em;padding:0;color:#475569;font-size:11px;line-height:1.5;">
        <li>Section-parallel bar chart</li>
        <li>Up to 3 compound dropdowns</li>
      </ul>
      <div style="font-weight:600;color:#0f172a;">Memo</div>
      <ul style="margin:6px 0 0 1em;padding:0;color:#475569;font-size:11px;line-height:1.5;">
        <li>Sample / Machine / Matrix …</li>
      </ul>
    </div>
  </div>
</div>

| Region | Role |
| --- | --- |
| Top Bar | View mode toggle (Free / Compound), Preview, Export ZIP, PPTレポート, 🔑 Admin, Help |
| ROI LIST | Project-wide ROI list. Show toggle, draw new, draw on extra section |
| Sections Grid | Section panels. Click to activate (blue outline); drag to pan; wheel to zoom |
| Method (MRM) | MSI layer table for the active section. Click / ↑↓ keys to switch |
| ANALYSIS | Bar chart of the selected ROI across sections × compounds |
| Memo | Sample / Machine / Matrix / Google Keep / +α … (temporary edits) |

> **Where ANALYSIS numbers come from**: Mean Intensity uses valid original measurement rows inside the ROI. Every duplicate-coordinate row is retained; neither the display's representative pixel average nor the 8-bit image is used for quantification. **Range, colour, outlier clipping, Otsu, rotation, flips and section visibility do not change the numbers for the same ROI.** Rows hidden by Otsu still contribute when their original coordinates are inside the ROI.
>
> **n counts valid original measurement rows**, not unique coordinates or biological samples. SD uses denominator n. Missing values are not replaced by measured zero. With no valid values, n=0 and Mean/SD/Max are unavailable. Missing sources or unsupported numeric precision are reported as unavailable; values are not inferred from a PNG.

> **Switching what ANALYSIS shows**: the dropdown at the top of the panel selects
> **ROI強度 (ROI intensity) / 背景を非表示（Otsu） / KMD図**. It starts on **背景を非表示（Otsu）**, but
> **finishing a ROI switches it to ROI強度 automatically**. Merely selecting a different ROI in
> the list leaves the mode alone, so if the bar chart is missing, pick **ROI強度** in the dropdown.

> Each section panel's top-left **section-name label** also shows the **Pixel pitch (μm/px)** when the publisher set MSI pixel size (e.g. `Section 1 · 20×20 μm/px`). Both axes are always written out (`50×60 μm/px` for anisotropic, `20×20 μm/px` for isotropic) so the label is unambiguous.

> **Displayed sections**: click **"表示切片"** in the Sections header to open the floating list. Check individual sections across multiple organ groups. A group checkbox controls all sections in that organ and shows an intermediate state when only some are selected. Search filters the list only. **"すべて表示" (Show all)** restores every section; at least one section stays visible. The list also works with one organ and includes unclassified sections. Organ names inferred from section names are display groups, not confirmed biological annotations.
>
> Main view and Preview share the selection, retained in this tab separately for each project/share URL. Checking a box keeps the panel open; click outside or press Esc to close it. Hiding sections does not change ROI analysis, numerical export or another viewer's selection. Hiding a section during ROI drawing is deferred until the drawing is finished or cancelled.

---

## 4. Showing and adding ROIs

### 4-1. Showing or hiding existing ROIs

- Per-row **checkbox** toggles a single ROI on/off
- The **Show** toggle in the ROI LIST header toggles all ROIs

These toggles affect only your local view — they are not sent to the server.

### 4-2. Drawing a new ROI (write lock required)

The ROI scope selector defaults to **同じ座標のMSIで共通** (share with matching-coordinate MSI). Within the same section, a new ROI applies to every verified member of that coordinate group, while each source retains its own intensity values and statistics. Choose **この測定のみ** (this measurement only) for an individual ROI. Different coordinate origins or layouts are excluded even when pixel pitch matches. Shared viewing requires coordinate groups published by the owner and the server migration described in [supabase/README.md](supabase/README.md).

Existing ROIs keep their original scope. Use the row's **共通化** button or **既存ROIを共通化** in the header to explicitly convert compatible ROIs. Conversion checks original source-row membership before saving; an unresolved ROI is left unchanged.

In share mode, **acquiring the write lock is required** to add or modify ROIs (one writer at a time).

1. Click the section panel you want to draw on (it gets a blue outline)
2. Click **`+ 新規`** (New) on ROI LIST → the lock is requested automatically
3. Once you hold the lock, drop ≥ 3 vertices on the canvas
4. Finish by either:
   - Clicking the first vertex again
   - Double-clicking
   - Pressing **Enter**
5. Type an ROI name → **saved to the server immediately**, visible to other viewers after they reload

> If the lock is held by someone else, you'll see "ロック中: \<name\>" (Locked by …). After 30 s without a heartbeat from the holder, anyone can take it over.
> The lock is released automatically once you finish the drawing.

### 4-3. Drawing the same ROI on another section

- Click **`+ draw`** next to the ROI in the list → drawing mode for the active section
- The same ROI now spans multiple sections
- The right-side `2/3` badge means "drawn on / total sections"

### 4-4. Deleting an ROI

- The **`×`** on each row removes the ROI everywhere — propagated to the server immediately
- Deletion also requires the write lock

> While drawing you cannot switch sections. Press **Escape** to cancel (in-flight vertices are dropped).

### 4-4b. Aligning HE/IF onto MSI (Align)

> Overlay and Blink use the MSI orientation shown in the main view and Preview. Fine adjustment moves HE / IF over MSI. The left pane keeps the original photograph for landmark selection. For aligned HE / IF in an individual ZIP, use `__display.png` for the viewer orientation and `__aligned.png` for the original registration grid.

Recipients can re-align HE/IF onto MSI with **`Align`** too. **The master's alignment is never lost** — the toolbar's **`位置合わせ:`** selector switches between them.

| Choice | What it is |
| --- | --- |
| **master** | the alignment the master published (always kept) |
| **共有 (合わせ直し)** | alignments made by recipients — visible to **everyone on this share URL** (within ~12 s) |

- `Align` takes the **write lock** (one person at a time). If someone else is editing, it says so and does not open. Closing releases the lock.
- Saving switches the view to **共有** automatically. Sections you did not re-align keep the master's alignment.
- **Which one you look at** is your own choice, remembered on this device only (the alignments themselves are shared).
- If two people re-align the same section at once, the later save is told "someone updated this first" instead of silently overwriting.
- The **`×`** button deletes that section's shared alignment and returns it to the master's. It takes the lock first, then asks.
- If the server side has not been migrated yet (re-run `supabase/share_locks.sql`), re-aligning does not reach anyone else and the page says so.

**Workflow**

1. Open `Align`, choose the HE/IF layer and Source, then select a molecule or TIC from the MSI menu. A registered TIC can be selected directly. **Combined display intensities** builds a reference image from the normalized channel intensities at matching coordinates.
2. **左右比較 (Side by side)** opens with the entire original HE/IF image fitted to the left pane. Drag to pan, use the wheel or ± to zoom, and **全体表示 (Fit)** to fit them in their panes. **左右の表示を同期 (Sync views)** links the display controls when the coordinate basis is confirmed.
3. Select a point tool and add corresponding landmarks. **Changing from molecule A to B in the same measurement coordinate frame retains the points, pairing, transform and view.** Add points on B and use them together in `Solve`. Returning to a measurement or HE/IF image restores its own draft.
4. **重ね合わせ (Overlay)** fits the registered HE/IF and MSI together, including tissue outside the MSI field. Select **Hide background (Otsu)** to reveal the HE/IF image outside the tissue mask derived from each acquisition’s TIC. A composite TIC retains tissue identified in any contributing acquisition. Automatic silhouette alignment uses the same mask. Adjust the opacity to check the fit. Open **詳細設定・対応点一覧 (Details and points)** for Manual adjustments and point removal.
5. **Save** commits all changed targets from this workspace. Shared saves check the version captured at editing start and refuse conflicting overwrites. A failed save retains the draft. **Cancel / Esc / Close** discard unsaved changes and release the editing lock.

New work defaults to a published coordinate group whose original origin, layout and extent have been verified within the same section. Existing individual and all-source selections are retained. **同じ座標の測定に共通 (N 件)** in Source shows the group targets. Choose an individual Source to correct just that measurement; ordinary group edits retain its correction. **同じ座標へ再適用** clears the affected individual corrections and restores the common setting. Equal image dimensions alone do not justify reusing old landmarks. Unconfirmed legacy records remain stored; point addition and Save are blocked until the frame can be confirmed. Saving group settings requires the corresponding server update.

Display zoom and pan do not change point coordinates. Original MSI intensities, coordinates, missingness, row order, existing MSI-coordinate ROI statistics and numerical exports are unchanged. **Physical pitch (μm/px) is read-only in Align**; calibration changes belong to the separate MSI pixel size dialog.

**You can also bring your own HE/IF image.** Register a TIFF / PNG / JPEG with **`+ HE/IF`** in the toolbar: it becomes visible to **everyone on this share URL** and you can align it to the MSI straight away.

- The master's images are never touched. Picking a layer name they already use auto-renames yours to e.g. `HE_Stain_shared`.
- Registering switches the view to **共有** automatically. **Switching back to master drops recipient-added images entirely**, so master's view is exactly what they published.
- Delete with the layer's **`×`**: it takes the lock, asks, and removes the image from the server (everyone loses it). Layers the master registered cannot be deleted by recipients.

### 4-5. ROI-only view (clip MSI to the ROI shape)

Turning on the **"ROIのみ" (ROI only)** checkbox in the ROI LIST header clips **only the MSI layers** to the **union of visible ROIs** and **recalculates automatic Range from values inside them**. HE / background stay fully visible, so you can compare the signal inside the ROIs against the surrounding histology.

- Includes every ROI with **Show enabled** in ROI LIST. Overlapping areas count once; sections without an applicable visible ROI show no MSI.
- **Same** shares the largest ROI ceiling across displayed sections; **Individual** uses each section's own ROI range. The maximum/percentile setting is retained.
- Whole-view and ROI-view manual Ranges are stored separately. Manual values entered in ROI view take priority there; `Reset` restores the ROI-based automatic Range.
- Editing an ROI or changing Show updates automatic Range. Rotation / flip still apply; **turning ROI-only off restores the full view and its original Range**.
- ROI quantification, Method/Preview whole-section statistics, source data and numerical CSVs are unchanged. Smoothing method and level are retained.

---

## 5. View modes: Free vs Compound

The **Free / Compound** toggle in the top-right of the header switches between two display modes. The same ROIs and sections look very different in each, so pick whichever fits your task.

<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:10px 0;">
  <div style="border:1px solid #cbd5e1;border-radius:6px;padding:8px;background:#f8fafc;">
    <div style="font-weight:700;color:#0f172a;margin-bottom:4px;">🔵 Free</div>
    <div style="color:#475569;font-size:12px;">Each section has its <b>own combination of layers</b> turned on/off. Use it when you want HE and MSI overlaid, or when different sections should show different compounds.</div>
    <div style="margin-top:8px;display:flex;gap:4px;justify-content:space-around;">
      <div style="border:1px solid #94a3b8;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 1</div>
        <div style="color:#64748b;">[A, B]</div>
      </div>
      <div style="border:1px solid #94a3b8;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 2</div>
        <div style="color:#64748b;">[C, D]</div>
      </div>
      <div style="border:1px solid #94a3b8;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 3</div>
        <div style="color:#64748b;">[B]</div>
      </div>
    </div>
  </div>
  <div style="border:1px solid #2563eb;border-radius:6px;padding:8px;background:#eff6ff;">
    <div style="font-weight:700;color:#1d4ed8;margin-bottom:4px;">🟦 Compound</div>
    <div style="color:#475569;font-size:12px;"><b>One compound is shown across every section</b>. Use it when you want to compare the same molecule's distribution from slice to slice. Click a row in the Method table to change the focus compound.</div>
    <div style="margin-top:8px;display:flex;gap:4px;justify-content:space-around;">
      <div style="border:1px solid #2563eb;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 1</div>
        <div style="color:#1d4ed8;">[X]</div>
      </div>
      <div style="border:1px solid #2563eb;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 2</div>
        <div style="color:#1d4ed8;">[X]</div>
      </div>
      <div style="border:1px solid #2563eb;padding:4px 6px;border-radius:3px;font-size:10px;background:#fff;">
        <div style="font-weight:600;">Section 3</div>
        <div style="color:#1d4ed8;">[X]</div>
      </div>
    </div>
  </div>
</div>

### When to pick which

| Goal | Mode |
| --- | --- |
| Overlay HE on top of MSI to confirm position | **Free** (turn HE and MSI on together) |
| Show different compounds per section | **Free** |
| Compare compound X across sections 1–10 | **Compound** + select X in the Method table |
| Hunt for an interesting compound in the ANALYSIS bar chart | **Compound** + click rows in the Method table to switch focus |

### Switching modes

- Click **Free / Compound** in the header
- In Compound mode, **clicking a row in the Method table** sets the new focus compound and re-renders every section
- In Compound mode, **clicking an MSI thumbnail in the bottom thumbnail list** does the same — it sets the focus compound and applies to every section
- In Free mode, the same row click toggles a single layer on/off

---

## 6. Method (MRM) and switching compounds

The **Method (MRM)** table at the bottom-left lists every MSI layer in the active section.

| Column | Meaning | Visible when |
| --- | --- | --- |
| Compound | Compound name | Always |
| Precursor | Precursor m/z | Always |
| Fragment | Fragment (product) m/z | Always |
| CE | Collision Energy | **Admin only** |
| CV | Collision Voltage / Compensation Voltage | **Admin only** |
| Mean | Mean of valid original rows for this section and molecule | Always (`—` when unavailable) |
| Max | Maximum of valid original rows for this section and molecule | Always (`—` when unavailable) |

> Regular viewers can see **Precursor / Fragment**. **CE / CV** are visible only in the admin view, opened with the admin password.

Clicking a row:
- **Compound mode** focuses that compound across every section (handy for cross-section comparison)
- **Free mode** simply toggles that single layer on/off

> **Click a column header to sort**: Click any of the **Compound / Precursor / Fragment / CE / CV / Mean / Max** headers to reorder the table.
> - 1st click: Compound = A→Z / numeric columns = High→Low (the column-specific default).
> - 2nd click: reverse direction (Z→A / Low→High).
> - 3rd click: clears the sort and falls back to the source-file → name order.
> - The active header shows ▲ / ▼ for direction. Rows with empty values (`—`) always sink to the bottom regardless of direction. Sort state is session-only — reload reverts to the default order.

> **Keyboard navigation**: With focus inside the Method table, **↑/↓** move focus to the previous / next compound (Compound mode applies it to every section instantly, following the current sort order).

> **Compound title format**: Each row title reads `<display name>_<precursor> > <product>` (e.g. `DHA-NEG_327.4 > 283.4`). The same format appears at the top of the screen in Compound mode. Compounds without precursor / product show only the display name.

> **Distinguishing duplicate names**: When `.raw` data is added with a name already used in the same section, Method, the top compound title and Preview show labels such as `Foo (POS)`, `Foo (NEG)` and `Foo (POS, 2)`. The first `Foo` keeps its name. A number in parentheses identifies a name collision; it is not an acquisition count. Saved compound names and MRM library registration names stay the same, and you can still search by the original compound name. A compound originally named `Foo_POS` retains that name. Existing `.raw` registrations use these labels without re-importing.

> **TIC (Total Ion Current)**: A synthetic per-source map that sums every MSI layer in that source can be exposed as `__TIC__` / `TIC_<filename>`. Sections with multiple sources can switch TIC per source.

> Whole-file actions like `[all on]` / `[delete file]` live on the **thumbnail dropdown summary** (`▶ <filename>`). Recipients don't see `delete file`.

---

## 7. Range / Opacity / Rotation tweaks

Three groups in each section's toolbar:

| Field | Input | Meaning |
| --- | --- | --- |
| **Range** | min — max | Display intensity window. Manual values are shared for the same MRM. Automatic Same uses a common range for displayed sections; Individual uses each section's own range |
| **Opacity** | 0–100 % | Transparency of the active MSI layer |
| **Rotation** | -180°–180° | Canvas rotation (combines with pan and zoom). The **target selector to its left (Both / HE only / MSI only)** chooses which layer is rotated |

**About syncing**: manual Range values are shared for the same MRM. **Opacity** and **Rotation (Both)** sync across sections only while their **🔗** icon is ON. The **`↻`** button resets translate / rotate / zoom for the panel (HE/MSI-only rotation is reset too).

> If the Opacity input is greyed out, the active MSI layer has **Apply opacity** disabled in its gear ⚙ popover. Re-enable the checkbox there and the toolbar input becomes editable again.

> These tweaks are **temporary** — they revert to the server state on reload, and other viewers don't see them.

> **Automatic Range and highlights**: with outlier clipping on, automatic Range uses **p99.9 (the 99.9th percentile)** as its upper reference. Values above the ceiling share the upper colour. The number of saturated positions depends on sample size and ties; it is not always exactly 0.1%. Lower the ceiling manually if the image is too dark. Manual values take priority; `Reset` restores automatic Range. **Changing displayed sections or opening/closing Preview does not delete manual Range.**

> **Range lasts while a project is open**: every project opening clears whole-view and ROI-view manual bounds and starts with Maximum (source maximum) and Same (a common range across displayed sections). This also applies when switching A → B → A in one tab. Subsequent manual adjustments remain while that project is open. Resetting or adjusting Range does not change original measurements or ROI statistics and is not automatically saved as a published setting.

> **Range stays the same window — same width — across sections of one compound**: changing the Range min or max on one section snaps the min/max of **every section showing the same MRM (compound)** to the same values (so the widths match too). Editing via the gear ⚙ Intensity range does the same. Other compounds are unaffected. This lets you compare several sections on one identical scale.

> Pan: drag without modifier. Zoom: mouse wheel. Rotation: the input field, optionally synced with 🔗.

> **Image and ROI orientation**: new and unadjusted MSI images use the native raster orientation (X right, raster Y down). The main view, thumbnails, Align and Preview use the same display transform, and ROIs follow it. Explicitly saved rotations, flips and share-preview angles are retained. Resetting rotation returns to this MSI baseline while retaining flip settings. Original coordinates, intensities, saved ROIs and HE alignment remain unchanged. An existing ROI with an unresolved source-coordinate mapping needs review before quantification.

> **Rotate HE only / MSI only**: pick "HE only" or "MSI only" in the **target selector** left of Rotation to rotate **just one layer** on that section. Use it when HE and MSI were imported at different orientations and don't line up — rotate one of them to match. "Both" rotates the whole canvas as before. HE/MSI-only rotation is per-section and is not affected by the 🔗 sync.

> **Colormap dropdown**: Choose Plasma / Viridis / Inferno / Hot / HotMetal (HDI) / Jet / Grayscale. Shared-view choices stay in this tab and do not modify the master's settings. Palette changes made inside Preview revert when Preview closes.

**表示 → HDIに近い表示** selects HotMetal, a linear 0-to-maximum intensity window, Same scaling across displayed sections of each molecule, interpolation None and Otsu OFF. It does not normalize or rewrite measurements. **従来** restores Plasma and p99.9. Selecting a preset clears manual Range; subsequent manual Range takes priority.

**画素サイズを反映** applies the registered X/Y pixel sizes to the image aspect ratio: 100×100 pixels at 30×60 µm occupy 3×6 mm. Rotation follows this correction without changing stored ROI or HE coordinates. New projects enable this; older projects without settings retain their previous display. Unknown pixel size or source dimensions retain legacy geometry. Shared overrides are tab-local and separated by viewer/Admin role.

---

## 7-bis. Per-layer display settings (gear ⚙)

Choose **None / Linear / Median** in the toolbar's **Smoothing** selector, then use **強さ** (strength) to select one of ten levels, 1–10.

- **None** applies neither interpolation nor median filtering. The slider is disabled, but each method retains its level.
- **Linear** starts with a small interpolation amount at level 1; **level 10 matches the original Linear display**. These levels affect resampling, so they may look identical when the image is displayed at its native pixel size.
- **Median** uses neighboring median values to reduce speckled noise while retaining boundaries. Level 1 uses 3×3 pixels, level 2 uses 5×5, and level 10 uses 21×21. This extends the SCiLS-style median approach to ten custom levels. Missing, transparent and Otsu-hidden pixels are excluded.

Linear and Median retain separate levels. Large images update when you release the slider. Display presets reset the mode to None, Median to 1 and Linear to 10. Original measurements, ROI membership/mean/maximum/count and numerical CSV exports do not change. Shared choices apply only to this tab and viewer/Admin role. Select **表示スタイルを使う** to include the selected method and level in a PPT report.

Click the **gear ⚙** at the right edge of any layer chip to open a per-layer popover. **Right-clicking** the layer thumbnail opens the same settings popover (in Compound mode, a **left-click** switches the focus compound instead).

<div style="border:1px solid #cbd5e1;border-radius:6px;padding:10px;background:#fff;margin:10px 0;font-size:12px;display:grid;grid-template-columns:1fr 1fr;gap:10px;">
  <div style="border:1px solid #94a3b8;border-radius:4px;padding:8px;background:#f8fafc;">
    <div style="font-weight:600;color:#0f172a;margin-bottom:4px;">MSI layer</div>
    <ul style="margin:4px 0 0 1.2em;padding:0;color:#475569;font-size:11px;line-height:1.6;">
      <li><b>Apply opacity</b> ✓ (default ON)</li>
      <li>Opacity (0–100%)</li>
      <li>Intensity range (vmin / vmax)</li>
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

| Field | Effect |
| --- | --- |
| **Apply opacity** | When unchecked, the Opacity slider is ignored and the layer always renders at 100 %. HE/IF defaults to OFF so the histology stays as a solid backdrop; MSI defaults to ON to match the previous behaviour. |
| **Grayscale** (HE/IF only) | Render the histology as monochrome — useful when you want MSI's Plasma overlay to pop at maximum contrast. |
| **Intensity range** (MSI only) | The MSI intensity window (vmin / vmax). Linked to the toolbar Range input; changes are **shared across every section showing the same MRM** (same width). |

> The draw order is fixed: **HE/IF → others → MSI (additive blend)**. No matter the order layers were toggled, the MSI heatmap always sits on top of HE.

> All settings here persist across reloads (stored under `sec.meta.layerDisplay`).

---

## 7-tris. MSI scale bar

When an MSI layer is visible and its registered **MSI pixel size (μm/px)** can be resolved against source coordinates, the main canvas shows a **scale bar at the bottom-left**. It is omitted while geometry is loading or calibration/nonuniform legacy coordinates cannot establish a physical scale. The pixel-pitch label shows registered values; it does not guarantee a drawable scale bar.

Legacy numeric strings such as `"70"` are accepted without rewriting source data, ROIs or alignment. The main image, individual Preview images and PPT use the same calibration decision. Preview uses per-image bars instead of an unrelated common header bar.

<div style="display:inline-block;background:rgba(255,255,255,0.88);padding:4px 8px;border-radius:4px;font-size:11px;font-weight:600;color:#0f172a;box-shadow:0 1px 3px rgba(0,0,0,0.25);margin:6px 0;">
  <span style="display:inline-block;height:4px;width:80px;background:#0f172a;box-shadow:0 0 0 1px #fff;vertical-align:middle;margin-right:6px;"></span>200 μm
</div>

- The unit shrinks as you zoom in (e.g. 500 μm → 200 μm → 100 μm) and grows as you zoom out (100 μm → 500 μm → 1 mm). The values come from a NICE round-number set: 10 / 20 / 50 / 100 / 200 / 500 / 1000 / …
- Pan (drag) and Rotation never move the bar — it stays anchored to the bottom-left of the panel.
- The bar is hidden on sections with no MSI layer or where the publisher hasn't set a pixel size.
- The same pitch is also rendered into each section's top-left label (e.g. `Section 1 · 20×20 μm/px`).

---

## 7-quart. TIC backdrop (auto)

When a section has **no HE staining registered** and 2+ MSI series are loaded, the Viewer automatically renders a **synthetic TIC** (a grayscale image built by averaging luminance across every MSI layer) as the section's backdrop. The TIC takes the place of the missing HE image, giving you an anatomical reference even without histology.

| Case | TIC backdrop |
| --- | --- |
| HE present (with or without IF/IHC) | **Not created** — HE serves as the backdrop |
| No HE & 2+ MSI (with or without IF/IHC) | **Auto-created** |
| No HE & only 1 MSI series | **Not created** — TIC would equal that single layer |

- Draw order: **TIC (bottom) → IF/IHC (middle) → MSI (top)**. Lowering the MSI Opacity reveals TIC (and IF/IHC) underneath.
- The Layer panel shows a **`TIC backdrop (auto)`** chip. Click to toggle visibility; the on/off state is preserved across reloads via `sec.meta.visibleLayers`.
- The TIC image is the per-pixel mean luminance, normalised to 0–255 and rendered grayscale. Pixels with no MSI data stay transparent so grid-edge gaps remain visible.

---

## 8. Editing the Memo

The **Memo** form on the bottom-right lets you edit Sample / Machine / Google Keep / +α / Matrix / Derivatization.

> Memo edits are **temporary** — they're discarded on reload and never sent to the server.

---

## 9. Preview overlay (image grid)

The header **Preview** button opens a side-by-side overlay of the displayed sections for one compound. It is useful for slide-deck screenshots and quick cross-section comparison.

| Region | Role |
| --- | --- |
| **Method panel (left)** | Compound list. Click or ↑↓ keys to change focus. The right-edge splitter is **draggable** — pull it horizontally to resize the panel; the chosen width is remembered on next open. |
| **Image grid (center)** | One MSI cell per displayed section, with a dynamic scalebar and Section name + Pixel pitch. Drag to pan; wheel to zoom. |
| **Displayed sections** | The floating list shared with the main view. Hidden cells leave the grid; use this list to restore them. Selection changes retain each section's viewpoint and rotation. |
| **Range (top)** | Shared with the main view. Manual values persist; automatic Same uses the displayed sections. **Reset** returns the selected MRM to automatic Range. |
| **背景を非表示（Otsu）(top)** | Builds a display mask from total signal. It is shared with the main view and persists when Preview closes. ROI statistics and CSV rows are unchanged. Adjust the threshold in the main view's Otsu histogram. |
| **Stats / Colorbar (right)** | Statistics for the focus compound + the colour bar. **In overlay mode this becomes a molecule-to-colour legend.** |
| **🔑 Admin (top-right)** | When opened with a viewer password, this **escalates** to admin without closing Preview — the admin password modal now appears on top of the overlay. |

> **Overlays (multi-molecule colour composites)**: overlays registered by the master are listed **at the right edge of the screen**; click one to display it. **You can build your own too**, via `＋重ね合わせ` — what you build appears **in every viewer's list for this share URL** (stored server-side; other people see it within ~12 s). Recipient-built overlays can be edited (✎) or deleted (×) by **anyone** on the share; the master's stay read-only and switchable. If two people edit the same one at once, the later save is told "someone updated this first" rather than silently overwriting. If the server side has not been migrated yet (re-run `supabase/share_locks.sql`), overlays fall back to **this device only** and the page says so. While one is shown, `単一表示へ戻る` under the list returns to a single compound. The blend is an **additive light-sum**, so **a pure colour = only that molecule, white = the overlaid molecules co-localise**. The defaults are magenta then green — two colours that share no light component, so "only this one" and "both" are separable by colour alone. (Red + green is not the default because it is the pair the most common colour-vision type cannot separate.) Additive blending stops being readable past about **three molecules**.

> **Sets with brightness matching on**: for the same signal, green looks about 2.5x brighter than magenta (human eye sensitivity), so the master can register a set **for comparing amounts** with brightness matching enabled. In such a set **every colour is dimmed down to the darkest one**, so equal signal looks equally bright. Co-localisation is then **a pale colour rather than pure white**, and the legend note says so. The legend swatches always show **the colours as actually drawn**. Only the master can toggle this; viewers cannot change it. Matching **never changes the Stats numbers or ROI statistics**.

> Preview Range and the main toolbar share separate whole-view and ROI-view values. Closing Preview restores the ROI-only state used before opening it and the Range for that view. Reloading restores automatic Range.
> Sections with multiple sources can flip between `TIC_<filename>` rows to inspect each source's TIC separately.

---

## 10. Export ZIP for local download

The header's **Export ZIP** packages the entire viewable project into a single zip on your machine:

| ZIP entry | Content |
| --- | --- |
| `<projectName>.json` | All sections, ROIs, memo, alignment and source references |
| `HE_IF/` | HE/IF originals and aligned images |
| `Data/` | Numerical CSVs aligned to original measurement rows; only verified column matches are combined |
| `Source/` | Registered source files. Parquet is bundled in its original format without generating a huge all-compound CSV |

### Highlights

- **Root JSON is named after the project** (non-ASCII / unsafe chars replaced with `_`)
- **Data is separate from display**: original X/Y, intensities, row order and duplicate rows are retained. Otsu, Range, colour, rotation and section visibility do not alter numerical CSVs. There is no Otsu row-removal/background-flag export choice. Image exports may reflect the current appearance.
- **No guessed column joins**: combine only columns sharing original rows or a verified complete unique-coordinate match. Same section or same row count is insufficient; ambiguous sources are exported separately.
- **Keep originals**: source files are not rewritten; ROI information belongs in project JSON/derived output. Keep the original and accompanying metadata for decimal text and blank/null/invalid states that a CSV alone cannot fully represent.

Each CSV has a `.source-cells.json` sidecar recording source row IDs, coordinates, cell types/states/tokens and related metadata. Use the complete ZIP, including originals in `Source/`, for exact source restoration.

### What recipients can do

- ZIP is **local backup / offline distribution** (no share URL is created)
- Receiving viewer reloads it via **Import ZIP** — same machine or a different one
- Recipients **cannot re-upload or publish** from share mode (those buttons are hidden)

> Current v2 and supported legacy v1 ZIPs can be imported. Still older per-compound `msi_<layerKey>__` ZIPs are unsupported. Without original sources, precision and missing-state information already lost in old exports cannot be recovered from PNGs or derived CSVs.


### Shared-folder ZIP downloads

A `#folder=...` share URL opens the project list reviewed by the manager when sharing. Each `#share=...` link opens one project. Unknown placements and unpublished projects excluded in the manager are not part of this shared list. If an intended project is absent, ask the manager to [review the sharing targets](USER_GUIDE.manage.en.md#7-bis-share-a-complete-folder).

From this list, you can download all or selected projects, including subfolders. Check the displayed project count before starting. A project appearing in more than one location is fetched only once per share ID.

Projects are fetched sequentially with progress and failure details. Password-protected projects require their own viewer passwords. You can cancel an operation and retry failed items. A failed project is never counted as a successful complete backup.

The collection contains one restorable ZIP per project, plus a list of membership, folder paths, published revisions and results. It preserves original images, MSI originals, ROIs and attached photographs, alignment and saved ratio definitions. The batch operation does not regenerate derived CSVs or aligned PNGs that depend on the open viewer; open an individual project and use Export ZIP when those outputs are needed.

Saved shared HE/IF additions, overlays and registrations are included. When shared registration exists, it is active on restoration, with the published master registration retained as a backup. Personal display choices stored only in this browser are excluded. If the published originals, ROIs or shared edits change during retrieval, that project is marked for retry rather than reported as successfully downloaded.

To restore, extract the outer ZIP and use Import ZIP for each inner project ZIP. The outer ZIP is not a bulk-import format. Large collections are split at project boundaries around 256 MiB to limit memory usage; a single project is not split. Check the results and save every generated part.

Supported browsers also offer “Choose folder and save ZIP” to write completed parts directly to a chosen directory. If the browser blocks automatic downloads, click each displayed ZIP link. A retry creates additional ZIPs for items that were not obtained; keep the ZIPs from the first successful downloads as well. If a single project reaches the ZIP32 limit, that project's export stops with an explicit explanation.


---

## PowerPoint report

Select **PPTレポート** beside **Export ZIP** at the top of the shared view, then **作成** (Create) in the options dialog to download the current project as a `.pptx`. **Regular viewers can choose the display style, but never see the CV/CE option and cannot include CV/CE. No Admin login is required.**

The report uses molecule and section names, precursor/product values and other viewable image labels. It contains only black-background section-by-molecule image matrices and white-background molecule detail pages. Project information pages, Memo, detailed instrument acquisition conditions and source filenames are omitted. Each detail page has an editable Max/Mean table at the top, up to two section images below, and a vertical color bar on the right.

To choose whether to include CV/CE, first sign in using the existing **🔑 Admin** button and the project's Admin password. Then select **PPTレポート** to open the options dialog. **CV・CEを含める** (include CV/CE) starts OFF for every export; turn it ON only when needed and select **作成** (Create). **No additional password is requested when creating a PowerPoint.** **キャンセル** (Cancel) produces no report.

Public and viewer reports omit CV/CE. Admins can turn the option ON to include the registered transition's CV/CE in the molecule detail subtitle. Passwords and authentication tokens are never included in the PowerPoint file.

By default, every section is included as an **independent** output. Choose included sections with **出力** and assign sections you want to compare to the same **comparison group**. Groups can be added, renamed and deleted; checked rows can be assigned in bulk. **すべて独立** returns all assignments to independent output. Each comparison group shares an automatic Range per strictly matched molecule and measurement condition; each independent section uses its own automatic Range. Matching names alone never combine different MRM conditions. Viewer visibility and Method filters do not choose report membership.

The standard palette uses p99.8 calculated within each output group. **表示スタイルを使う** (use display style), initially OFF, captures the palette, automatic upper-limit policy, Smoothing method/level and available Otsu masks. **Neither comparison nor independent output uses the Viewer Same/Individual choice or manual Range.** PowerPoint labels each comparison group or independent section and shows raw intensity or ratio ranges. Confirmed assignments remain only for the same loaded project in the same tab; Cancel discards dialog edits. Source measurements, ROI statistics and saved display settings remain unchanged.

Both colour modes capture orientation and aspect settings at generation start. Physical aspect uses registered X/Y pitch and the source image footprint; turning it OFF preserves the legacy raster ratio. Calibrated detail images receive individual scale bars; unknown dimensions omit them. Screen zoom and pan are not exported. Later setting changes do not alter an export already in progress.

Max/Mean use original measurement-row statistics. Display p99.8 uses raster representatives, including the display's averaging of duplicate coordinates. Missing sources or images are marked as unavailable rather than measured zero. **ROI statistical charts are not included.** Generation shows progress and supports cancellation.

---

## 11. What gets saved vs discarded

| Action | Where it persists | Visible to others | Survives reload |
| --- | --- | --- | --- |
| Add / edit / delete ROI | **Server** | ✅ (after their reload) | ✅ |
| Range / Opacity / Rotation tweaks | (local cache only) | ❌ | ❌ |
| Pan position / zoom level | (same) | ❌ | ❌ |
| Marker colour / layer on-off | (same) | ❌ | ❌ |
| View mode (Free / Compound) | localStorage | ❌ | ✅ |
| MSI style, colour and Median / Linear strength | sessionStorage (this tab and role) | ❌ | ✅ (until the tab closes) |
| Personal ratio settings | sessionStorage (this tab) | ❌ | ✅ (until the tab closes) |
| Memo edits | (local cache only) | ❌ | ❌ |
| Vertices in flight (Escape / leave) | discarded | — | — |

Bottom line:

- **ROIs, shared alignments and recipient-created overlays** persist on the server according to each feature’s permissions and supported environment.
- Range, pan, zoom and the selected MRM reset on every project opening. Colour, Median / Linear strength, physical aspect and personal ratios remain tab preferences; viewer and Admin preferences are separate. Shared-view Memo edits are temporary.
- The session itself (12 h) lives in sessionStorage. Closing the tab clears it.
- ROI edits require the **write lock** — others have to wait while you hold it.

---

## 12. Keyboard shortcuts

| Key | Action |
| --- | --- |
| `↑` / `↓` | Method (MRM) table: move focus to previous / next compound |
| `Enter` | Drawing mode: commit the ROI at the current vertex set |
| `Escape` | Drawing mode: cancel (in-flight vertices are dropped) |
| `Ctrl + F5` / `Cmd + Shift + R` | Browser hard reload |

---

## Troubleshooting

| Symptom | Check |
| --- | --- |
| "Wrong password" | Make sure the viewer password matches exactly (case-sensitive) |
| `+ 新規` shows "Locked by …" | Someone else is editing. Wait ~30 s and try again |
| My ROI changes don't appear for others | Other viewers must **reload** to see them |
| Zoom / colour tweaks disappeared next time | By design — display tweaks are session-only |
| Images don't show up | The publisher's Storage settings may have changed. Contact them |

For bug reports or requests, contact the publisher or open a GitHub Issue.

<!-- GUIDED_HELP_START -->

## Step-by-step guide with actual screenshots

[Open guided Help](help.html?role=viewer&lang=en&mode=online)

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

> Ratios edited in this shared view are personal. Published source data remains unchanged.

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

> Microscopy images are read-only in shared views. Add, edit and delete them in the local author workspace.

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

> Shared viewers do not publish the author's source project. Use the available exports and personal settings.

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
