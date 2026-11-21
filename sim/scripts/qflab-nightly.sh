#!/bin/bash
cd "/Users/chandra/AI/Quantum Forge/sim"; echo "== $(date) =="
"/opt/homebrew/bin/node" --no-warnings tools/qf-short-search.mjs
"/Users/chandra/AI/Quantum Forge/sim/.venv/bin/python" tools/qf-optuna.py 300
"/opt/homebrew/bin/node" --no-warnings tools/qf-gap.mjs 30
"/opt/homebrew/bin/node" --no-warnings tools/qf-accuracy-monitor.mjs
