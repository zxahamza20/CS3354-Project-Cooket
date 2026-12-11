# Build and Runtime Verification — P3 Section 3.1

Author: Raagavika Govindarajan
Machine: MacBook Pro M1, macOS

## Verification History

- December 9, 2026: Initial clean-clone verification at commit 4fa28f1.
- December 11, 2026: Updated repository verification at commit e6b8537.

## Prerequisites

- Node.js 22.9 or newer
- npm
- Git
- Playwright Chromium
- Tavily API key
- Supabase project URL and authentication keys
- Optional NVIDIA API key

## Build Instructions

From the repository root:

- npm ci --prefix backend
- cd backend
- npx playwright install chromium
- cd ../frontend
- npm ci
- npm run build

## Runtime Instructions

Backend:
- cd backend
- npm start

Frontend (separate terminal, from repository root):
- cd frontend
- npm run dev

Backend: http://localhost:3000
Frontend: http://localhost:5173

## Verification Results — December 11

| Check | Result |
|---|---|
| Backend dependency installation | Passed |
| Playwright Chromium setup | Passed |
| Frontend dependency installation | Passed |
| Frontend production build | Passed (592 ms) |
| Frontend automated tests | 37/37 passed |
| Backend automated tests | 91/91 passed |
| QR-03 ingredient matching | 100% on 100 labeled comparisons |
| Backend startup | Passed |
| Backend health endpoint | Passed |
| Frontend homepage | Passed |
| Signed-out search restriction | Passed |

## Test Commands

Backend:
npm test

Frontend:
node --experimental-strip-types --test test/*.test.mjs

The frontend npm test command did not display results,
so its underlying test command was executed directly.

Total automated tests: 128 passed, 0 failed.

## Configuration and Limitations

Backend credentials belong in backend/.env.local.
Frontend configuration belongs in frontend/.env.local.
Credentials must not be committed to GitHub.

Live recipe retrieval, Google authentication, NVIDIA
integration and Supabase storage were not independently
verified because team credentials were unavailable.

The backend started using the local catalog fallback.
The frontend correctly blocked signed-out searches.

No frontend or backend source code was modified
during this verification.
