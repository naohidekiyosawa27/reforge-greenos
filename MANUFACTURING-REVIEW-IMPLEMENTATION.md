# REFORGE GreenOS · Manufacturing Review P0

Manufacturing Review connects a reviewed Design Studio snapshot to a local CNC process study. The supplied Neuro-Symbolic Manufacturing Intelligence Upgrade specification defines the scope. The implementation uses a deterministic baseline and physics models. The black, charcoal, and silver workspace, existing navigation and modules were retained. The static bundle runs locally in the browser.

## Reproduce the study

1. Open **Design Studio**, select **DI-01 · Rectangular plate / four holes** or **DI-12 · Pocket block**, then select **Load benchmark**.
2. Enter a reviewer name, choose **Drawing** authority, confirm links, and approve each requirement. Approve the design snapshot, select **Use synthetic CAPP inputs**, then choose **Send review to Manufacturing Review**.
3. Compare **Baseline** and **Candidate**, inspect the fixture inputs and scrub the Z-map timeline. For a rejected plan, switch to the obstructed fixture envelope. For an unknown fixture gate, choose **Unknown** friction.
4. Export the review JSON. It records the exact revision and both source hashes, rule and model versions, requirements, setup contacts, operation DAG, event sequences, metrics, modeled gates and rejected orders. Machine execution export stays disabled.
5. Change the drawing requirement and return to Manufacturing Review to observe that the stale report is removed.

Run locally with `Buka-GreenOS.html`, or run `npm ci`, `npm run build`, and `npm run preview` with Node 24. Use `?view=manufacturing&lang=en` to open the new tab directly. Hosted static files are in `dist`.

## Implementation and scope

| Module | Status | Evidence and limits |
| --- | --- | --- |
| Design Intelligence | Implemented subset | Existing PDF/DXF/STEP/STL readers; source-bound milling accepts the original DI-01 and DI-12 pair hashes, reviewed face bindings and unchanged structured requirements. Other CAD cases remain available for Design Studio review. No arbitrary CAD-to-CAM conversion. |
| Manufacturing Memory | Implemented subset | Searches bundled synthetic pairs. Active-job ranking uses normalized envelope difference and feature-type overlap, with process and material compatibility indicated separately. Retrieval never transfers approval. |
| CAPP and CNC | Implemented subset | Rule IDs, datum preparation before feature operations, bounded ready-operation beam and independent Z-map replay of baseline and candidates. Existing CNC engine generates tool trajectories, tool changes, acceleration-limited timing, and swept-tool stock changes. 1 mm Z-map does not prove GD&T or tool-holder clearance. |
| Setup | Partial | Synthetic 3-2-1 locator contacts, locating rank, friction, clamp rating, overturning moment approximation, linear cantilever reference and adjustable obstruction. The envelope models are hypothetical and do not establish physical force closure. |
| Resource and quality | Implemented subset | Shared event integration recomputes time, energy and stock. Specific energy is undefined without an assumed nonzero accepted count. No measured acceptance rate, Cpk, energy uncertainty or measured savings. Setup and rework are outside the displayed energy boundary. |
| Laser and Circular | Partial | One nested interior/exterior rectangular contour example with piercing, cutting, and gas-off travel events. Existing Path and Circular modules remain available. Polygon nesting, quantified kerf and thermal qualification remain deferred. |
| Welding | Partial | Existing fixed-seam playback and TIG consumable model are preserved. New heat and argon references are illustrative. No machine-specific IK, WPS recommendation, automated seam qualification or thermal distortion calibration. |
| Universal and Edge | Partial | Existing explicit NC subset and synthetic Edge replay preserved. The review exports versioned event records and reconciliation, with no controller-specific postprocessor or live read/write channel. |
| Neural models, advanced solvers | Deferred | No approved training data or verified pilot profile. AAGNet, OCR/VLM, residual XGBoost, production PMI, multi-axis collision, CP-SAT scheduling, tinyML and MPC have no reported performance. |

The new TypeScript engine is in `manufacturingEngine.ts`; the worker isolates simulation from the interface. `ManufacturingReview.tsx` consumes the same operations, stock, events and measurements. Existing CAD and CNC modules are reused. [Dataset and model registry](manufacturing-datasets.json) records what was bundled and what was only referenced. Third-party notices remain in `THIRD-PARTY.txt` and `design-licenses/`. No dependencies were added.

## Verification

The later CAPP replay verifies that Manufacturing Review consumes the reviewed operations and rejects blocked handoffs. [CAPP results](docs/handover/W02_CAPP.md)

Baseline before editing: 62 repository tests passed. The test suite now contains 76 tests, including the 14 specification acceptance tests below.

| Test | Executed result |
| --- | --- |
| T01 | PASS. An inch-declared STEP cube normalized to 25.4 mm on all three axes through OCCT. |
| T02 | PASS. Drawing diameter 25 mm versus CAD 20 mm adds a conflict. |
| T03 | PASS. Beam preserves drill-before-ream order and rejects an infeasible DAG. |
| T04 | PASS. Sweeping 2 mm off the 10 mm cube leaves 800 mm³. |
| T05 | PASS. 2.8284 and 1.4000 s within 1 ms. |
| T06 | PASS. 6000 mm³/min, 0.15 kW, independently 0.05 kWh. |
| T07 | PASS. Deflection ratio 8 with the ideal model. |
| T08 | PASS. 0.025833 Nm³ assumption case and zero gas-off volume. |
| T09 | PASS. 320 J/mm and 6 L. |
| T10 | PASS. Equal weld output gives equal filler and tungsten use. |
| T11 | PASS. Undefined specific energy at zero accepted parts. Unsupported G81 rejected. |
| T12 | PASS. Unknown friction and controller, stale approval removal, obstructed candidate rejection. |
| T13 | PASS. DI-01 and DI-12 preserve the same requirement set and final stock across both replays. Energy/time reconcile from events. |
| T14 | PASS. Synthetic provenance and availability limits are present, with no training or accuracy claim. |

Use `npm test` for all numerical tests, `npm run test:manufacturing -- --static` for the source-to-review browser flow, and `npm run test:design -- --static` plus `npm run test:regression` for the existing module coverage. Release authority for first use on a physical machine remains with the qualified engineering reviewer and the operator.

Edge verification passed for both source-bound CNC benchmarks, the fixture rejection and stale-snapshot paths, timeline, JSON export, and mobile width. Design Studio's existing suite and the general legacy smoke test also passed.
