#!/bin/zsh
# Double-click this file on macOS to start the local AI backend.
cd -- "${0:A:h}" || exit 1
if [[ -x .venv/bin/python ]]; then
    .venv/bin/python ai/start_beemol.py
else
    python3 ai/start_beemol.py
fi
echo
read "?Backend stopped. Press Enter to close."
