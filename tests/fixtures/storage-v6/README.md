# Frozen DB v6 client fixture

Source: Share_Test commit `ed327edbd52943d20be19118515588bbdc32e6fb` (the main/base of PR #295 when Stage 2W was implemented). `manifest.json` records the source and fixture SHA-256 values. The safety module is copied verbatim. Manager/viewer files are the exact `ProjectStorage` closure extracted from their source HTML, without rewriting version or write behavior.

These files run only against disposable synthetic IndexedDB databases served by `project_database_connection_browser_regression.cjs`; they are not application assets and must not be updated to new runtime behavior. The regression first proves the legacy client can write/delete a synthetic v6 project before testing its rejection after v7 upgrade.
