# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Academic / portfolio project. The people who use and evaluate it are professors, an examining panel and recruiters, who judge both the product and the engineering. Inside the product there are two roles:

- **Usuário (user):** works on a desktop. Uploads documents for analysis several times a session, then goes back to the history and search to find past analyses.
- **Administrador (admin):** creates accounts, follows usage statistics and reads the operation logs.

## Product Purpose

WorkFlow AI receives a document (PDF, image, spreadsheet, text, YAML) and returns a structured analysis made by Google Gemini:

- document type and category
- summary
- main information
- insights
- recommendations
- keywords
- alerts
- a confidence score

Success means the analysis is quick to read, easy to trust and easy to find again later.

## Positioning

Direct analysis: the file goes straight to the AI during the request, and the original is never stored. Only the structured result is kept. An optional instruction from the user steers what the analysis focuses on.

## Operating Context

Desktop at work, in sessions of several analyses each. Analysis takes roughly 5–20 seconds per file. Results are later found again through the per-user history and through search, which covers the file name, keywords, insights, summary and type. Admins work in a separate panel that shows stats charts, user management and logs.

## Capabilities and Constraints

- Vanilla HTML/CSS/JS served by FastAPI (`frontend/`). There is no build step. ApexCharts is loaded from a CDN on the admin page.
- Firebase Firestore for data. Login uses JWT kept in sessionStorage. The UI is in pt-BR.
- File limit: 10 MB. Accepted formats: PDF, PNG, JPG/JPEG, WEBP, BMP, GIF, TIFF, TXT, CSV, YAML/YML, XLS/XLSX/XLSM.
- Document status: RECEBIDO → ANALISANDO → ANALISADO | ERRO.
- Optional instruction of up to 1,000 characters.
- There is no public sign-up in the UI. Accounts are created by an admin.

## Brand Commitments

- Name: **WorkFlow AI**.
- Brand colors **blue and gold** must be kept.

## Evidence on Hand

There are no real testimonials, metrics or customer logos, so none should be invented.

## Product Principles

1. The analysis is the product: the reader should get the summary and the alerts first.
2. Nothing is lost: every past analysis can be found again in a few seconds.
3. Be honest about the AI: show confidence and errors plainly, and never overstate certainty.
4. The same language on every screen: login, dashboard and admin read as one product.

## Accessibility & Inclusion

Respect `prefers-reduced-motion`, keep keyboard access to every action, and meet WCAG AA contrast.
