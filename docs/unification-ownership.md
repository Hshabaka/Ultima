# Ultima unification: where each rule lives

`build/ownership.json` maps the review rules to the files and checks that own them. It is a maintenance record, not a runtime registry. Update it when a rule moves. Tests in `build/ownership.test.mjs` guard file anchors, the different lifecycle namespaces, and the load order of the shared rules.

| Review | Owner and consumers | Keep separate |
| --- | --- | --- |
| R01: Theme | CSS owns the palette; `theme.js` applies it before paint and Settings changes the selection. | Intentional theme variants and Android/theme packaging. |
| R02: Source | Tree supplies true page source to Search, Tasks, Graph, Alerts and page paths. | Legacy navigation may fall back to a displayed route without claiming it as provenance. |
| R03: Labels | Page label rules distinguish a real name, no name, and a missing reference. Search, Tasks, Graph, Alerts, path and references render that result for their surface. | The stored title, attachment name and cloud-file name are distinct. |
| R04: Rename | Fields own shared inp
