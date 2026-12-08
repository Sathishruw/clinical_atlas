# Classic Atlas

Classic Atlas is a standalone, interactive 3D reference for adult anatomy. The app opens directly to the atlas and runs in the browser.

## Run locally

Use Node.js 22.18 or later.

```sh
npm ci
npm run dev
```

Open [Classic Atlas](http://localhost:5198/). Set `CLASSIC_ATLAS_PORT` to use a different port.

## Explore

- Switch between the male and female reference bodies. Combine the **Skin**, **Bones**, **Muscles**, and **Organs** layers or adjust skin opacity.
- Use **Detailed references** for the skeleton, internal organs, whole-body muscle study, and regional joints and ligaments. Open **Structures** to search, focus, or isolate a named part.
- Drag to rotate, scroll to zoom, and use **Front**, **Back**, or **Reset view** to reorient.
- Open **Data tools** to paste ICD-10-CM codes or import a synthetic FHIR R4 Condition or Bundle. Select a problem to highlight mapped anatomy and read its explanation. [Example FHIR bundle](examples/synthetic-condition-bundle.json)

## Build and verify

```sh
npm test
npm run build
npm run preview
```

The production build is written to `dist/` and can be served from the root of a static web host. The atlas is an educational reference, and anatomy coverage varies by model.

## Anatomy sources

The anatomy files retain the license of each source. The notices describe attribution, changes, and model coverage.

- [Adult reference anatomy](public/anatomy/NOTICE.txt) and [fitted arm bones](public/anatomy/clinical-arm-bones-NOTICE.txt)
- [CT skeletons](public/anatomy/skeleton-NOTICE.txt), [joints and ligaments](public/anatomy/joint-reference-NOTICE.txt), [elbow](public/anatomy/elbow-NOTICE.txt), and [wrist](public/anatomy/wrist-NOTICE.txt)
- [Whole-body muscles](public/anatomy/muscle-body-NOTICE.txt) and [upper-arm study](public/anatomy/upper-limb-NOTICE.txt)
