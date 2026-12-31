# Foto-redactor (Nativ)

Editor foto RAW local pentru Windows (Sony, Canon, Nikon), cu flux de lucru în stilul Capture NX 2. Fără cont, fără internet, fără licență.

- `main.js`, `preload.js` – fereastra, fișierele, pornirea decodorului
- `src/match.js` – reproducerea culorilor aparatului (matrice + curbă + LUT 3D, calculate din JPEG-ul încorporat în RAW)
- `src/nx2.js` – citește ajustările făcute în Capture NX 2 (expunere, contrast, umbre, lumini, saturație, curbă, vinietare, balans de alb)
- `src/quickfix.js` – umbre, lumini, contrast și saturație, măsurate din Capture NX 2 cu o imagine de test pe 16 biți
- `src/sharp.js` – măsoară cât a ascuțit aparatul propriul JPEG și aplică la fel pe RAW
- `src/hints.js` – perechi de culori pentru D700, folosite când se schimbă balansul de alb
- `src/engine.js` – procesarea pe placa video (WebGL2)
- `src/app.js` – interfața; `src/i18n.js` – română / engleză
- `native/rawdec.cpp` – decodorul RAW, peste LibRaw (snapshot b2065d2, https://github.com/LibRaw/LibRaw)

Ajustările se salvează lângă poză, în `NUME.EXT.nativ`. RAW-ul nu este modificat niciodată.

## Construire
1. Compilează LibRaw + `native/rawdec.cpp` cu MinGW (`-O3 -fopenmp -DLIBRAW_NODLL -static`, plus `-lws2_32 -lshell32`) în `bin/rawdec.exe`.
2. `npm install`, apoi `npm run dist` (pe Linux e nevoie de Wine 32+64 bit).

## Instalator prin GitHub
Actions → „Instalator Windows” → Run workflow. GitHub construiește, instalează și pornește aplicația pe Windows; dacă totul trece, instalatorul apare la [Releases](../../releases/latest).

## Teste
`node test/colour.js poza.NEF` măsoară diferența față de culorile aparatului. `test/smoke.js` rulează scenariile `test/case-*.js` în aplicație (`NATIV_TEST`, `CASE`, `PHOTOS`, `SHOTS`).
