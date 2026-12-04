# ZIP recovery, source files, and provenance

[日本語](ARCHIVE_COMPATIBILITY.md)

Export ZIP captures the registered images, numeric sources, ROI photographs, and metadata at the start of the operation. If any required original, including HE/IF, is unavailable, export lists the affected files and stops. It never downloads a partial archive as a successful backup. Changes to registered data, ROIs, or alignment during export require a retry. Aligned PNGs are derived outputs, separate from the originals.

Import ZIP validates file references, sections, and ROI relationships before storing data. The review shows provenance counts. Recovery creates an independent project; it does not overwrite an existing project. Cancel stops at the next checkpoint. Failed or cancelled recovery cleans up only the temporary files created by that recovery operation.

## Archive inventory and AI reading guide

Both ordinary Export ZIP and each project ZIP downloaded from a shared collection automatically include two UTF-8 text files:

| File | Contents |
|---|---|
| `README_FOR_AI.md` | A Japanese starting guide with the actual file inventory, section relationships, locations of CSV/MRM/source/image/ROI information, and task-specific reading directions. |
| `Documentation/FILE_INDEX.json` | A machine-readable index generated from the same information, with exact archive paths and relationships between sections, layers, CSV columns, and source files. |

The guide uses the completed export metadata and the files actually bundled. The project manifest remains `<project name>.json` at the archive root. The supplementary index lives in its own directory to avoid project-name collisions. Older archives without a guide remain importable.

Ordinary numeric CSVs retain registered source values without applying Otsu or other display processing during export. This does not establish upstream preprocessing, unrecorded units, or molecular identity. Follow the guide to `compoundMeta` and source files rather than identifying MRM transitions from a column name alone. Consult the matching `.source-cells.json` for original cell states and the distinction between blanks and zero. The CSV ROI field contains the first matching resolved ROI name; a blank alone does not identify background or normal tissue.

Parquet layers retain their source file and selectors without numeric CSV conversion. Shared-collection project archives also retain saved originals and settings without generating numeric CSVs or aligned PNGs. To generate those derivatives, import the project and use Export ZIP. The outer collection's `README.txt` identifies the project archives included in that part and directs readers to their guides.

The inventory describes data without duplicating or correcting measurements or upgrading unknown provenance. It does not reread large RAW files or per-cell arrays; guide size follows the number of registered files and layers rather than the number of numeric rows.

## v3 ZIP archives with corrected alignment

Projects containing the corrected HE/IF–MSI rendering contract use `desi_data_share_v3`. Images, numeric sources, and ROIs retain the v2 layout. Alignment keeps its original matrix and coordinate frame; a general affine transform is not replaced with a uniform scale and rotation. Import validates the rendering contract, contract version, coordinate frame, and matrix before writing originals or a project. Unknown contracts and invalid matrices stop recovery.

Applications supporting only v1/v2 reject v3 archives, preventing them from displaying corrected alignments with the old rendering rules. Open v3 archives in a compatible release. Projects without the corrected contract can still be exported as v2, and existing v1/v2 archives remain importable. Changing a corrected archive's format label to v2 does not make it acceptable to the new importer.

## Older formats

- Initial v1 archives with `project.json` and per-section `atlas.json` are supported. Identical per-molecule copies share one restored original. Different byte sequences under one historical source ID are preserved as separate source variants.
- When variants are separated, the importer does not guess which source an old ROI or alignment belongs to. Original polygons and metadata remain available, but unverified legacy ROI quantification is withheld.
- Later v1 archives, v2 RAW/Parquet originals, and current original-source archives are supported. A declared file missing from an archive stops recovery in both online and offline modes.

## Provenance categories

| Category | Meaning |
|---|---|
| Registered source | The file supplied by the user in a provenance-aware version is retained. This does not certify that it was never processed outside this application. |
| Legacy archived file | The file contained in an old archive is retained. An old XLSX exporter could append ROI columns, so original registration bytes cannot be certified. |
| Legacy CSV reference values | Only the older exporter's derived CSV is available for this layer. |
| Unverified provenance | Existing records do not establish the file's origin. Saving again does not upgrade this status. |

Some old CSV exports converted missing cells to zero. Recovery does not guess which zeros were missing and does not invent missing rows. A recorded background `drop` setting is preserved, but the number of removed rows is unknown unless the source row count is available. `flag` denotes background flags. Statistics derived from these CSVs are reference statistics for the archived values.

Provenance is retained per layer through ZIP round trips. A new `originalSeries` entry or statistics algorithm marker does not turn a legacy CSV back into its registration original. PPT reports carry a short quality note on the existing MSI detail slide. No Project information page or hidden acquisition conditions are added. Existing CE/CV permissions and choices are unchanged.

If the original file is available separately, register it as a separate source for comparison instead of editing zeros in the old CSV. Automatic TXT/XLSX source rebinding is not provided. Similar values alone cannot establish measurement identity.

## Recovery protection and limits

Operation journals protect originals during import and export. In browsers with Web Locks, startup cleans up abandoned operations while leaving work active in another tab alone. Without Web Locks, uncertain active-operation records are retained conservatively. Originals referenced by an existing project or recovery copy are protected from deletion.

Completeness refers to the references registered when this export starts. Files omitted by a historical exporter, lost missing-cell states, and deleted rows cannot be recovered from an archive that never contained them. Keep the original archive: reopening and exporting in an older application can discard provenance information.
