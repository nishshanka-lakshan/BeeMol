#!/bin/zsh
cd -- "${0:A:h}" || exit 1
python3 ai/start_beemol.py --live-server || read "?Press Enter to close."
