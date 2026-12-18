# Run inside a remote login bash. Stay attached for the lifetime of the tunnel.
set -e
umask 077
if command -v nvidia-smi >/dev/null; then
  gpu=$(timeout 5 nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -n 1)
  [[ -z $gpu ]] || echo "BEEMOL_GPU $gpu"
fi
echo BEEMOL_READY
read -r action || exit
if [[ $action == start ]]; then
  if [[ -n $3 ]] && ! type module >/dev/null 2>&1; then
    for init in /etc/profile.d/modules.sh /etc/profile.d/lmod.sh; do
      if [[ -r $init ]]; then source "$init"; break; fi
    done
  fi
  if [[ -n $3 ]]; then module load "$3"; fi
  cd "$1"
  hook=$(conda shell.bash hook)
  eval "$hook"
  conda activate ./env
  command -v ollama
  command -v curl
  command -v flock
  export OLLAMA_MODELS="$PWD/env/models/ollama"
  test -r "$OLLAMA_MODELS" && test -d "$OLLAMA_MODELS" || exit 1
  export OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NUM_PARALLEL="$2" OLLAMA_NO_CLOUD=1
  (
    flock -w 60 9
    if ! curl --noproxy '*' -fsS --max-time 3 http://127.0.0.1:11434/api/version >/dev/null; then
      nohup ollama serve </dev/null >>beemol-ollama.log 2>&1 9>&- &
      pid=$!
      for i in {1..60}; do
        kill -0 "$pid" || exit 1
        if curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
          echo "$pid" >beemol-ollama.pid
          break
        fi
        sleep 1
      done
    fi
  ) 9>beemol-ollama.lock
  echo BEEMOL_STARTED
fi
read -r finish || :
