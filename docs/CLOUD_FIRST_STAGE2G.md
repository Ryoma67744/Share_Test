# Stage 2G — real IndexedDB preflight regression

Extends the existing Chromium two-tab lease harness with development-only preflight modules. Synthetic project and original bytes are written to the isolated test browser database; the test checks borrowed pins, concurrent edit rejection, original retention and lease cleanup using the production ProjectStorage wrapper. No production code, real research data, network save, or migration is changed. CI must pass before this is considered verified. Large-file hashing, durable receipt recovery and authenticated staging remain open.
