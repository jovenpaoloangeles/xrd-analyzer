# Technology Stack

## Core Frontend
- **React (TypeScript):** Primary framework for building the user interface with strong typing for scientific data structures.
- **Vite:** Modern build tool and development server for fast iteration.

## UI & Styling
- **Tailwind CSS:** Utility-first CSS framework for responsive and consistent layout.
- **shadcn/ui on Base UI:** Accessible components, styled to match the portfolio site (Cabinet Grotesk, Geist, Geist Mono, monochrome palette, light and dark themes).
- **Lucide React:** Icon set for clear visual communication.

## Data Visualization & Processing
- **Plotly.js (basic bundle):** Interactive charts, loaded on demand through a small wrapper.
- **`src/core/`:** Smoothing, background, fitting, crystallography and refinement written in TypeScript, run in a Web Worker.
- **gemmi (Python, build time only):** Source of the space-group and scattering tables.
- **fflate:** Opens Bruker BRML archives.
- **React Dropzone:** For efficient drag-and-drop file handling.

## Deployment & Infrastructure
- **GitHub Pages:** Platform for hosting the static web application.
- **GitHub Actions:** Automated deployment pipeline.

## Changes
- **2026-12-26:** Removed MUI, Radix menus, Chart.js, react-plotly.js, react-router and the ml.js packages. The fitting code needs bounds, standard errors and shared parameters that `ml-levenberg-marquardt` did not provide, and the rest were unused or replaced.
