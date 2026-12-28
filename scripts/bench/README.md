# Measuring Vio (Linux)

Everything runs on the packaged app (`npm run build && npx electron-builder --linux dir`) and a throwaway profile.

`BENCH_DIR` needs `key.pem` and `cert.pem` (any self-signed pair) and, for Speedometer, a clone of
WebKit/Speedometer (branch `release/3.1`) as `speedometer`.

    node prep.cjs <vio> $BENCH_DIR/template   # profile past the welcome screen, once
    node serve.cjs &                          # local test pages
    node app.cjs <label> <vio>                # startup, memory, CPU, tabs, 5000 bookmarks and visits
    node sm.cjs <label> <browser>             # Speedometer 3.1

Compare two builds in turns on the same computer. Numbers from different computers say nothing.
